import os
import pickle
import sqlite3
import cv2
import numpy as np
import base64
import json
import asyncio
import subprocess
import threading
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from tensorflow.keras.models import load_model

# Force TF to avoid some logs
os.environ['TF_CPP_MIN_LOG_LEVEL'] = '3'

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

MODEL_PATH = "cnn_model_keras2.h5"
HIST_PATH = "hist"
DB_PATH = "gesture_db.db"
PRED_THRESH = 0.70

# Global variables to store loaded models/data
model = None
hist = None
gesture_id_map = []
image_x, image_y = 50, 50

@app.on_event("startup")
def startup_event():
    global model, hist, gesture_id_map, image_x, image_y
    print("Loading models and data...")

    # load model
    if os.path.exists(MODEL_PATH):
        model = load_model(MODEL_PATH, compile=False)
        print("Model loaded.")
    else:
        print(f"ERROR: Model file not found: {MODEL_PATH}")

    # load histogram
    if os.path.exists(HIST_PATH):
        with open(HIST_PATH, "rb") as f:
            hist = pickle.load(f)
        print("Histogram loaded.")
    else:
        print(f"ERROR: Histogram file not found: {HIST_PATH}")

    # load gesture map
    if os.path.exists("gestures"):
        gesture_folders = sorted(
            [f for f in os.listdir("gestures") if os.path.isdir(os.path.join("gestures", f)) and f.isdigit()],
            key=lambda x: int(x)
        )
        gesture_id_map = [int(x) for x in gesture_folders]
        print("Gesture map loaded:", {i:gesture_id_map[i] for i in range(len(gesture_id_map))})
        
        # Get image size
        if gesture_folders:
            first_folder = gesture_folders[0]
            files = sorted([f for f in os.listdir(os.path.join("gestures", first_folder)) if f.endswith(".jpg")],
                           key=lambda x: int(os.path.splitext(x)[0]) if os.path.splitext(x)[0].isdigit() else x)
            if files:
                sample = cv2.imread(os.path.join("gestures", first_folder, files[0]), 0)
                if sample is not None:
                    image_x, image_y = sample.shape
                    print(f"Model image size: {(image_x, image_y)}")
    else:
        print("ERROR: 'gestures' folder not found.")


def get_pred_text_from_db(gesture_id):
    if not os.path.exists(DB_PATH):
        return ""
    try:
        conn = sqlite3.connect(DB_PATH)
        cmd = "SELECT g_name FROM gesture WHERE g_id = ?"
        cursor = conn.execute(cmd, (int(gesture_id),))
        row = cursor.fetchone()
        conn.close()
        return row[0] if row else ""
    except Exception as e:
        print("DB error:", e)
        return ""


def keras_process_image(img):
    img = cv2.resize(img, (image_x, image_y))
    img = np.array(img, dtype=np.float32) / 255.0
    img = np.reshape(img, (1, image_x, image_y, 1))
    return img

def keras_predict(processed):
    if model is None:
        return 0.0, 0
    pred_probab = model.predict(processed, verbose=0)[0]
    pred_class = int(np.argmax(pred_probab))
    return float(np.max(pred_probab)), pred_class

def find_contours(thresh):
    cnts = cv2.findContours(thresh.copy(), cv2.RETR_TREE, cv2.CHAIN_APPROX_NONE)
    cnts = cnts[0] if len(cnts) == 2 else cnts[1]
    return cnts

# We will expect the frontend to crop the ROI and send just the ROI image, 
# or we process the full image and crop here.
# Let's crop here to keep logic similar to original.
x_roi, y_roi, w_roi, h_roi = 300, 100, 300, 300

def get_skin_mask_fallback(img_hsv):
    # Standard human skin HSV range
    lower1 = np.array([0, 20, 70], dtype=np.uint8)
    upper1 = np.array([20, 150, 255], dtype=np.uint8)
    
    lower2 = np.array([170, 20, 70], dtype=np.uint8)
    upper2 = np.array([180, 150, 255], dtype=np.uint8)
    
    mask1 = cv2.inRange(img_hsv, lower1, upper1)
    mask2 = cv2.inRange(img_hsv, lower2, upper2)
    mask = cv2.add(mask1, mask2)
    
    # Clean up mask
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    mask = cv2.dilate(mask, kernel, iterations=2)
    mask = cv2.erode(mask, kernel, iterations=1)
    
    blur = cv2.GaussianBlur(mask, (11, 11), 0)
    _, thresh = cv2.threshold(blur, 128, 255, cv2.THRESH_BINARY)
    return thresh

def get_img_contour_thresh(img):
    # Flip the image horizontally (mirror) since user normally sees mirrored webcam
    img = cv2.flip(img, 1)
    imgHSV = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    
    # 1. Get binary mask for the entire frame using skin mask fallback (very robust)
    thresh_full = get_skin_mask_fallback(imgHSV)
    
    # Combine with backprojection if histogram calibration file exists
    if hist is not None:
        try:
            dst = cv2.calcBackProject([imgHSV], [0, 1], hist, [0, 180, 0, 256], 1)
            disc = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (10, 10))
            cv2.filter2D(dst, -1, disc, dst)
            blur = cv2.GaussianBlur(dst, (11, 11), 0)
            blur = cv2.medianBlur(blur, 15)
            _, thresh_bp = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
            thresh_full = cv2.bitwise_or(thresh_full, thresh_bp)
        except Exception as e:
            print("Backproject calculation skipped:", e)
            
    # 2. Find contours on the full image to locate the hand bounding box
    contours_full = find_contours(thresh_full)
    
    # Default centered ROI parameters
    x_roi, y_roi, w_roi, h_roi = 170, 90, 300, 300
    
    if len(contours_full) > 0:
        largest_cnt = max(contours_full, key=cv2.contourArea)
        # Verify if largest contour looks like a valid hand segment size (e.g. > 2000 pixels)
        if cv2.contourArea(largest_cnt) > 2000:
            cx, cy, cw, ch = cv2.boundingRect(largest_cnt)
            center_x = cx + cw // 2
            center_y = cy + ch // 2
            
            # Dynamic box size based on hand size, clamped between 180 and 300
            roi_size = max(180, min(300, max(cw, ch) + 60))
            
            # Center the dynamic ROI box around the hand bounding box center
            x_roi = max(0, min(center_x - roi_size // 2, 640 - roi_size))
            y_roi = max(0, min(center_y - roi_size // 2, 480 - roi_size))
            w_roi = roi_size
            h_roi = roi_size

    # 3. Crop thresholded image to our auto-calculated dynamic ROI
    thresh_roi = thresh_full[y_roi:y_roi+h_roi, x_roi:x_roi+w_roi]
    contours_roi = find_contours(thresh_roi)
    
    # Guarantee we return at least a zero mask if crop failed
    if thresh_roi is None or thresh_roi.size == 0:
        thresh_roi = np.zeros((h_roi, w_roi), dtype=np.uint8)
        
    return img, contours_roi, thresh_roi, (x_roi, y_roi, w_roi, h_roi)

def get_pred_text_from_contour(contour, thresh):
    x1, y1, w1, h1 = cv2.boundingRect(contour)
    save_img = thresh[y1:y1+h1, x1:x1+w1]
    size = max(w1, h1)
    if size == 0:
        return "", 0.0
    sq = np.zeros((size, size), dtype=np.uint8)
    sq[0:h1, 0:w1] = save_img
    
    pred_probab, pred_class = keras_predict(keras_process_image(sq))
    if pred_probab >= PRED_THRESH and pred_class < len(gesture_id_map):
        gesture_id = gesture_id_map[pred_class]
        word = get_pred_text_from_db(gesture_id)
        return word, pred_probab
    return "", pred_probab


@app.websocket("/ws/infer")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    print("WebSocket accepted!", flush=True)
    try:
        while True:
            # Receive raw base64 frame from client
            data = await websocket.receive_text()
            
            # Handle both JSON payloads and raw base64 data for backward compatibility
            img_data = ""
            if data.startswith("{"):
                try:
                    payload = json.loads(data)
                    img_data = payload.get("image", "")
                except Exception as json_err:
                    print("JSON parsing error:", json_err, flush=True)
                    continue
            else:
                img_data = data
            
            if img_data.startswith("data:image"):
                header, encoded = img_data.split(",", 1)
                img_bytes = base64.b64decode(encoded)
                nparr = np.frombuffer(img_bytes, np.uint8)
                img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
                
                if img is None:
                    print("Failed to decode image", flush=True)
                    continue
                
                # Resize image to expected 640x480 resolution
                img = cv2.resize(img, (640, 480))
                
                # Locate hand and extract ROI dynamically
                _, contours, thresh, roi_coords = get_img_contour_thresh(img)
                x_roi, y_roi, w_roi, h_roi = roi_coords
                
                # Convert thresholded crop to base64 for real-time visualization
                _, thresh_jpg = cv2.imencode('.jpg', thresh)
                thresh_base64 = "data:image/jpeg;base64," + base64.b64encode(thresh_jpg).decode('utf-8')
                
                roi_payload = { "x": x_roi, "y": y_roi, "w": w_roi, "h": h_roi }
                
                if len(contours) > 0:
                    contour = max(contours, key=cv2.contourArea)
                    if cv2.contourArea(contour) > 3000:
                        word, conf = get_pred_text_from_contour(contour, thresh)
                        if word:
                            await websocket.send_json({
                                "status": "success",
                                "word": word,
                                "confidence": conf,
                                "thresh_img": thresh_base64,
                                "roi": roi_payload
                            })
                            continue
                        else:
                            # Hand detected, but confidence is below PRED_THRESH threshold (Not a Word)
                            await websocket.send_json({
                                "status": "unrecognized",
                                "word": "Not a Word",
                                "confidence": conf,
                                "thresh_img": thresh_base64,
                                "roi": roi_payload
                            })
                            continue
                
                # Default response if no hand contour is detected at all
                await websocket.send_json({
                    "status": "waiting",
                    "word": "",
                    "confidence": 0.0,
                    "thresh_img": thresh_base64,
                    "roi": roi_payload
                })
    except WebSocketDisconnect:
        print("Client disconnected", flush=True)
    except Exception as e:
        print("Error in websocket:", e, flush=True)
        try:
            await websocket.close()
        except:
            pass

# API endpoints to fetch, create, and train new gestures
training_active = False

@app.get("/api/gestures")
def get_gestures():
    if not os.path.exists(DB_PATH):
        return []
    try:
        conn = sqlite3.connect(DB_PATH)
        cur = conn.cursor()
        cur.execute("SELECT g_id, g_name FROM gesture ORDER BY g_id ASC")
        rows = cur.fetchall()
        conn.close()
        
        result = []
        for r in rows:
            g_id = r[0]
            g_name = r[1]
            folder_path = os.path.join("gestures", str(g_id))
            img_count = 0
            if os.path.exists(folder_path):
                img_count = len([f for f in os.listdir(folder_path) if f.endswith(".jpg")])
            result.append({
                "g_id": g_id,
                "g_name": g_name,
                "img_count": img_count
            })
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/gestures/create")
async def create_gesture_api(payload: dict):
    g_id = payload.get("g_id")
    g_name = payload.get("g_name")
    
    if g_id is None or not g_name:
        raise HTTPException(status_code=400, detail="Missing g_id or g_name")
        
    try:
        # Create folder
        os.makedirs(os.path.join("gestures", str(g_id)), exist_ok=True)
        # Store in db
        conn = sqlite3.connect(DB_PATH)
        cmd = "INSERT OR REPLACE INTO gesture (g_id, g_name) VALUES (?, ?)"
        conn.execute(cmd, (int(g_id), g_name))
        conn.commit()
        conn.close()
        return {"status": "success", "message": f"Gesture {g_name} (ID {g_id}) created."}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/gestures/train")
async def train_model_api():
    global training_active
    if training_active:
        return {"status": "running", "message": "Training is already in progress!"}
        
    training_active = True
    
    def run_training():
        global training_active, model, gesture_id_map
        try:
            print("🚀 Running dataset pickles generator...", flush=True)
            res1 = subprocess.run(["python", "load_images.py"], capture_output=True, text=True)
            print("load_images output:", res1.stdout, flush=True)
            if res1.returncode != 0:
                print("load_images error:", res1.stderr, flush=True)
                training_active = False
                return
                
            print("🚀 Running CNN trainer...", flush=True)
            res2 = subprocess.run(["python", "cnn_model_train.py"], capture_output=True, text=True)
            print("cnn_model_train output:", res2.stdout, flush=True)
            if res2.returncode != 0:
                print("cnn_model_train error:", res2.stderr, flush=True)
                training_active = False
                return
                
            print("✅ Training complete! Reloading model...", flush=True)
            startup_event()
            print("✅ Model successfully reloaded!", flush=True)
        except Exception as e:
            print("Training exception:", e, flush=True)
        finally:
            training_active = False
            
    threading.Thread(target=run_training, daemon=True).start()
    return {"status": "started", "message": "Retraining started in the background."}

@app.get("/api/gestures/train/status")
def get_train_status():
    global training_active
    return {"status": "training" if training_active else "idle"}


@app.websocket("/ws/record")
async def websocket_record_endpoint(websocket: WebSocket, g_id: int):
    await websocket.accept()
    print(f"WebSocket record accepted for gesture {g_id}", flush=True)
    
    # Ensure folder exists
    os.makedirs(os.path.join("gestures", str(g_id)), exist_ok=True)
    
    pic_no = 0
    max_pics = 150
    
    try:
        while pic_no < max_pics:
            # Receive base64 frame
            data = await websocket.receive_text()
            if data.startswith("data:image"):
                header, encoded = data.split(",", 1)
                img_bytes = base64.b64decode(encoded)
                nparr = np.frombuffer(img_bytes, np.uint8)
                img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
                
                if img is None:
                    continue
                
                img = cv2.resize(img, (640, 480))
                _, _, thresh, _ = get_img_contour_thresh(img)
                
                # Reshape to 50x50 like model expects
                resized = cv2.resize(thresh, (image_x, image_y))
                
                save_path = os.path.join("gestures", str(g_id), f"{pic_no + 1}.jpg")
                cv2.imwrite(save_path, resized)
                
                pic_no += 1
                
                await websocket.send_json({
                    "status": "recording",
                    "pic_no": pic_no,
                    "max_pics": max_pics
                })
        
        await websocket.send_json({
            "status": "complete",
            "message": "Capture completed successfully!"
        })
    except Exception as e:
        print("Error in recording WebSocket:", e, flush=True)
    finally:
        try:
            await websocket.close()
        except:
            pass

if __name__ == "__main__":
    import uvicorn
    # run from Code dir
    uvicorn.run("server:app", host="0.0.0.0", port=8000, reload=True)
