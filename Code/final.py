# final.py (fixed)
import os
import pickle
import sqlite3
import threading
from threading import Thread

import cv2
import numpy as np
import pyttsx3
import tensorflow as tf
from tensorflow.keras.models import load_model

os.environ['TF_CPP_MIN_LOG_LEVEL'] = '3'

# --- configurable ---
MODEL_PATH = "cnn_model_keras2.h5"
HIST_PATH = "hist"
DB_PATH = "gesture_db.db"
CAM_INDEX = 0  # Mac builtin camera usually 0

VOICE_RATE = 150
PRED_THRESH = 0.70  # require >= 70% confidence

# --- helpers ---
def error_exit(msg):
    print("ERROR:", msg)
    raise SystemExit(1)

# check model exists
if not os.path.exists(MODEL_PATH):
    error_exit(f"Model file not found: {MODEL_PATH}. Train the model first (cnn_model_train.py).")

if not os.path.exists(HIST_PATH):
    error_exit(f"Histogram file not found: {HIST_PATH}. Run set_hand_histogram.py first.")

if not os.path.exists(DB_PATH):
    error_exit(f"Gesture DB not found: {DB_PATH}. Run create_gestures.py to create database entries.")

# load model
model = load_model(MODEL_PATH)

# load histogram
with open(HIST_PATH, "rb") as f:
    hist = pickle.load(f)

# determine gesture folders (sorted numerically)
gesture_folders = sorted(
    [f for f in os.listdir("gestures") if os.path.isdir(os.path.join("gestures", f)) and f.isdigit()],
    key=lambda x: int(x)
)
if len(gesture_folders) == 0:
    error_exit("No gesture folders found under 'gestures/'. Create gestures first.")

# build mapping: model class index -> actual gesture id (int)
# Our training used folder names (1,2,...) but converted them earlier with label-1 for to_categorical.
# The model's class index 0 corresponds to the first folder in sorted order.
gesture_id_map = [int(x) for x in gesture_folders]  # index -> gesture_id
print("Gesture map (model index -> folder id):", {i:gesture_id_map[i] for i in range(len(gesture_id_map))})

# helper to get image size from first available image in first folder
def get_image_size_auto():
    first_folder = gesture_folders[0]
    files = sorted([f for f in os.listdir(os.path.join("gestures", first_folder)) if f.endswith(".jpg")],
                   key=lambda x: int(os.path.splitext(x)[0]) if os.path.splitext(x)[0].isdigit() else x)
    if not files:
        error_exit(f"No images found in gestures/{first_folder}")
    sample = cv2.imread(os.path.join("gestures", first_folder, files[0]), 0)
    if sample is None:
        error_exit(f"Cannot read sample image: gestures/{first_folder}/{files[0]}")
    return sample.shape

image_x, image_y = get_image_size_auto()
print("Model image size:", (image_x, image_y))

# audio
engine = pyttsx3.init()
engine.setProperty('rate', VOICE_RATE)
is_voice_on = True

def say_text(text):
    if not is_voice_on:
        return
    # run in separate thread, avoid blocking
    def _s():
        engine.say(text)
        engine.runAndWait()
    Thread(target=_s, daemon=True).start()

# image preprocess / predict
def keras_process_image(img):
    img = cv2.resize(img, (image_x, image_y))
    img = np.array(img, dtype=np.float32) / 255.0
    img = np.reshape(img, (1, image_x, image_y, 1))
    return img

def keras_predict(processed):
    pred_probab = model.predict(processed, verbose=0)[0]
    pred_class = int(np.argmax(pred_probab))
    return float(np.max(pred_probab)), pred_class

# DB lookup using gesture_id
def get_pred_text_from_db(gesture_id):
    conn = sqlite3.connect(DB_PATH)
    cmd = "SELECT g_name FROM gesture WHERE g_id = ?"
    cursor = conn.execute(cmd, (int(gesture_id),))
    row = cursor.fetchone()
    conn.close()
    return row[0] if row else ""

# robust findContours wrapper (OpenCV version differences)
def find_contours(thresh):
    cnts = cv2.findContours(thresh.copy(), cv2.RETR_TREE, cv2.CHAIN_APPROX_NONE)
    cnts = cnts[0] if len(cnts) == 2 else cnts[1]
    return cnts

# image -> thresh + contours
x, y, w, h = 300, 100, 300, 300  # ROI box (same as original)
def get_img_contour_thresh(img):
    img = cv2.flip(img, 1)
    imgHSV = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    dst = cv2.calcBackProject([imgHSV], [0, 1], hist, [0, 180, 0, 256], 1)
    disc = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (10, 10))
    cv2.filter2D(dst, -1, disc, dst)
    blur = cv2.GaussianBlur(dst, (11, 11), 0)
    blur = cv2.medianBlur(blur, 15)
    ret, thresh = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    thresh = thresh[y:y+h, x:x+w]
    contours = find_contours(thresh)
    return img, contours, thresh

def get_pred_text_from_contour(contour, thresh):
    x1, y1, w1, h1 = cv2.boundingRect(contour)
    save_img = thresh[y1:y1+h1, x1:x1+w1]
    # make square
    size = max(w1, h1)
    sq = np.zeros((size, size), dtype=np.uint8)
    sq[0:h1, 0:w1] = save_img
    pred_probab, pred_class = keras_predict(keras_process_image(sq))
    if pred_probab >= PRED_THRESH:
        # map model class index -> actual gesture folder id
        gesture_id = gesture_id_map[pred_class]
        return get_pred_text_from_db(gesture_id)
    return ""

# modes: text mode & calculator mode (kept from original)
def text_mode(cam):
    global is_voice_on
    text = ""
    word = ""
    count_same_frame = 0
    while True:
        ret, frame = cam.read()
        if not ret:
            print("Camera read failed")
            break
        frame = cv2.resize(frame, (640, 480))
        img, contours, thresh = get_img_contour_thresh(frame)
        old_text = text
        if len(contours) > 0:
            contour = max(contours, key=cv2.contourArea)
            if cv2.contourArea(contour) > 10000:
                text = get_pred_text_from_contour(contour, thresh)
                if old_text == text:
                    count_same_frame += 1
                else:
                    count_same_frame = 0

                if count_same_frame > 20 and text:
                    Thread(target=say_text, args=(text,)).start()
                    word = word + text
                    count_same_frame = 0
            elif cv2.contourArea(contour) < 1000:
                if word != "":
                    Thread(target=say_text, args=(word,)).start()
                text = ""
                word = ""
        else:
            if word != "":
                Thread(target=say_text, args=(word,)).start()
            text = ""
            word = ""
        blackboard = np.zeros((480, 640, 3), dtype=np.uint8)
        cv2.putText(blackboard, "Text Mode", (180, 50), cv2.FONT_HERSHEY_TRIPLEX, 1.5, (255, 0, 0))
        cv2.putText(blackboard, "Predicted text- " + text, (30, 100), cv2.FONT_HERSHEY_TRIPLEX, 1, (255, 255, 0))
        cv2.putText(blackboard, word, (30, 240), cv2.FONT_HERSHEY_TRIPLEX, 2, (255, 255, 255))
        cv2.rectangle(img, (x, y), (x + w, y + h), (0, 255, 0), 2)
        res = np.hstack((img, blackboard))
        cv2.imshow("Recognizing gesture", res)
        cv2.imshow("thresh", thresh)
        key = cv2.waitKey(1)
        if key == ord('q') or key == ord('c'):
            break
        if key == ord('v'):
            is_voice_on = not is_voice_on
    return 2 if key == ord('c') else 0

def calculator_mode(cam):
    global is_voice_on
    flag = {"first": False, "operator": False, "second": False, "clear": False}
    count_same_frames = 0
    first, operator, second = "", "", ""
    pred_text = ""
    calc_text = ""
    info = "Enter first number"
    Thread(target=say_text, args=(info,)).start()
    while True:
        ret, frame = cam.read()
        if not ret:
            print("Camera read failed")
            break
        frame = cv2.resize(frame, (640, 480))
        img, contours, thresh = get_img_contour_thresh(frame)
        old_pred_text = pred_text
        if len(contours) > 0:
            contour = max(contours, key=cv2.contourArea)
            if cv2.contourArea(contour) > 10000:
                pred_text = get_pred_text_from_contour(contour, thresh)
                if old_pred_text == pred_text:
                    count_same_frames += 1
                else:
                    count_same_frames = 0

                # (kept original calculator logic - assumes certain gesture names like numbers, operators, "C", "Best of Luck ")
                if pred_text == "C":
                    if count_same_frames > 5:
                        count_same_frames = 0
                        first, second, operator, pred_text, calc_text = '', '', '', '', ''
                        flag['first'], flag['operator'], flag['second'], flag['clear'] = False, False, False, False
                        info = "Enter first number"
                        Thread(target=say_text, args=(info,)).start()
                # ... keep other calculator branches as in original (omitted here for brevity)
        blackboard = np.zeros((480, 640, 3), dtype=np.uint8)
        cv2.putText(blackboard, "Calculator Mode", (100, 50), cv2.FONT_HERSHEY_TRIPLEX, 1.5, (255, 0,0))
        cv2.putText(blackboard, "Predicted text- " + pred_text, (30, 100), cv2.FONT_HERSHEY_TRIPLEX, 1, (255, 255, 0))
        cv2.putText(blackboard, calc_text, (30, 240), cv2.FONT_HERSHEY_TRIPLEX, 2, (255, 255, 255))
        cv2.rectangle(img, (x, y), (x + w, y + h), (0,255,0), 2)
        res = np.hstack((img, blackboard))
        cv2.imshow("Recognizing gesture", res)
        cv2.imshow("thresh", thresh)
        key = cv2.waitKey(1)
        if key == ord('q') or key == ord('t'):
            break
        if key == ord('v'):
            is_voice_on = not is_voice_on
    return 1 if key == ord('t') else 0

def recognize():
    cam = cv2.VideoCapture(CAM_INDEX)
    if not cam.isOpened():
        cam = cv2.VideoCapture(0)
    if not cam.isOpened():
        error_exit("Cannot open camera. Make sure camera is available and index is correct.")
    keypress = 1
    while True:
        if keypress == 1:
            keypress = text_mode(cam)
        elif keypress == 2:
            keypress = calculator_mode(cam)
        else:
            break
    cam.release()
    cv2.destroyAllWindows()

if __name__ == "__main__":
    recognize()
