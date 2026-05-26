import os
import pickle
import sqlite3
import cv2
import numpy as np
import base64
import json
import asyncio
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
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

def get_img_contour_thresh(img):
    # Flip the image horizontally (mirror) since user normally sees mirrored webcam
    img = cv2.flip(img, 1)
    
    imgHSV = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    if hist is None:
        return img, [], np.zeros_like(imgHSV[:,:,0])
        
    dst = cv2.calcBackProject([imgHSV], [0, 1], hist, [0, 180, 0, 256], 1)
    disc = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (10, 10))
    cv2.filter2D(dst, -1, disc, dst)
    blur = cv2.GaussianBlur(dst, (11, 11), 0)
    blur = cv2.medianBlur(blur, 15)
    ret, thresh = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    
    # Crop to ROI
    h_img, w_img = thresh.shape
    x1 = max(0, min(x_roi, w_img - 1))
    y1 = max(0, min(y_roi, h_img - 1))
    x2 = min(x1 + w_roi, w_img)
    y2 = min(y1 + h_roi, h_img)
    
    thresh_roi = thresh[y1:y2, x1:x2]
    contours = find_contours(thresh_roi)
    return img, contours, thresh_roi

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
            # Receive base64 image
            data = await websocket.receive_text()
            
            if data.startswith("data:image"):
                header, encoded = data.split(",", 1)
                img_bytes = base64.b64decode(encoded)
                nparr = np.frombuffer(img_bytes, np.uint8)
                img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
                
                if img is None:
                    print("Failed to decode image", flush=True)
                    continue
                
                # Resize image to expected 640x480 to match ROI
                img = cv2.resize(img, (640, 480))
                
                _, contours, thresh = get_img_contour_thresh(img)
                
                if len(contours) > 0:
                    contour = max(contours, key=cv2.contourArea)
                    if cv2.contourArea(contour) > 10000:
                        word, conf = get_pred_text_from_contour(contour, thresh)
                        if word:
                            # print(f"Predict: {word} ({conf})", flush=True)
                            await websocket.send_json({
                                "status": "success",
                                "word": word,
                                "confidence": conf
                            })
                            continue
                
                # Default response if no confident contour found
                await websocket.send_json({
                    "status": "waiting",
                    "word": "",
                    "confidence": 0.0
                })
    except WebSocketDisconnect:
        print("Client disconnected", flush=True)
    except Exception as e:
        print("Error in websocket:", e, flush=True)
        try:
            await websocket.close()
        except:
            pass

if __name__ == "__main__":
    import uvicorn
    # run from Code dir
    uvicorn.run("server:app", host="0.0.0.0", port=8000, reload=True)
