import os
import streamlit as st
import cv2
import numpy as np
from PIL import Image
from tensorflow.keras.models import load_model
import sqlite3
import pyttsx3

# ------------------ Cached resources ------------------ #

@st.cache_resource
def load_cnn_model():
    model = load_model("cnn_model_keras2.h5", compile=False)
    return model

@st.cache_resource
def get_db_connection():
    conn = sqlite3.connect("gesture_db.db", check_same_thread=False)
    return conn

@st.cache_resource
def get_tts_engine():
    return pyttsx3.init()

@st.cache_resource
def get_gesture_id_map():
    """
    Map model class index -> actual gesture_id (folder number).
    e.g. folders ['1','2','3','4'] -> [1,2,3,4]
    """
    folders = [
        f for f in os.listdir("gestures")
        if os.path.isdir(os.path.join("gestures", f)) and f.isdigit()
    ]
    folders = sorted(folders, key=lambda x: int(x))
    return [int(f) for f in folders]   # index -> g_id


# ------------------ Helpers ------------------ #

def get_word(cur, gesture_id: int) -> str:
    try:
        cur.execute("SELECT g_name FROM gesture WHERE g_id = ?", (int(gesture_id),))
        row = cur.fetchone()
        return row[0] if row else ""
    except sqlite3.Error as e:
        st.warning(f"Database error: {e}")
        return ""


# Same ROI as you use in capture/final.py
ROI_X, ROI_Y, ROI_W, ROI_H = 300, 100, 300, 300

def preprocess_frame(frame_bgr: np.ndarray):
    """
    Crop the hand ROI, convert to 50x50 gray, normalize.
    Returns (input_tensor, roi_bgr_for_debug)
    """
    h, w, _ = frame_bgr.shape

    x1 = max(0, min(ROI_X, w - 1))
    y1 = max(0, min(ROI_Y, h - 1))
    x2 = min(x1 + ROI_W, w)
    y2 = min(y1 + ROI_H, h)

    roi = frame_bgr[y1:y2, x1:x2]  # BGR
    gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
    resized = cv2.resize(gray, (50, 50))
    reshaped = resized.reshape(1, 50, 50, 1).astype("float32") / 255.0
    return reshaped, roi


def speak_text(engine, text: str):
    try:
        if engine._inLoop:
            # avoid "run loop already started" spam
            return
        engine.say(text)
        engine.runAndWait()
    except Exception as e:
        st.warning(f"TTS error: {e}")


# ------------------ App setup ------------------ #

st.set_page_config(page_title="SignSpeak AI - Streamlit", layout="centered")

st.title("🤟 SignSpeak AI – Streamlit Version")
st.write("Real-time gesture → text → speech (using your trained CNN model).")

mode = st.sidebar.radio("Mode", ["Text Mode", "Calculator Mode"])
voice_enabled = st.sidebar.checkbox("Enable Voice Output", value=True)

model = load_cnn_model()
conn = get_db_connection()
cur = conn.cursor()
engine = get_tts_engine()
gesture_id_map = get_gesture_id_map()

# Debug info sidebar (optional)
st.sidebar.markdown("### Debug")
st.sidebar.write(f"Model output classes: {model.output_shape[-1]}")
st.sidebar.write(f"Gesture ID map: {gesture_id_map}")

if "built_text" not in st.session_state:
    st.session_state.built_text = ""

if "expression" not in st.session_state:
    st.session_state.expression = ""

st.subheader("📷 Show your hand gesture")
camera_image = st.camera_input("Use your webcam")

if camera_image is not None:
    pil_img = Image.open(camera_image)
    frame = np.array(pil_img)  # RGB
    frame_bgr = cv2.cvtColor(frame, cv2.COLOR_RGB2BGR)

    # Preprocess for CNN
    input_img, roi_bgr = preprocess_frame(frame_bgr)

    # Show what the model actually sees
    st.image(cv2.cvtColor(roi_bgr, cv2.COLOR_BGR2RGB), caption="Model Input ROI")

    # Predict
    preds = model.predict(input_img)
    gesture_index = int(np.argmax(preds))
    confidence = float(np.max(preds))

    # Map model index -> gesture_id using folders
    if gesture_index < len(gesture_id_map):
        gesture_id = gesture_id_map[gesture_index]
        word = get_word(cur, gesture_id)
    else:
        gesture_id = None
        word = ""

    # ---------------- Prediction info ---------------- #
    st.subheader("🔍 Prediction")
    st.write(f"**Model class index:** {gesture_index}")
    st.write(f"**Mapped gesture ID (g_id):** {gesture_id}")
    st.write(f"**Meaning (g_name):** `{word}`")
    st.write(f"**Confidence:** {confidence:.2f}")
    st.write(f"**Raw preds:** {preds.tolist()}")

    if voice_enabled and word:
        speak_text(engine, word)

    # ---------------- TEXT MODE ---------------- #
    if mode == "Text Mode":
        st.markdown("### ✏️ Text Mode")
        col1, col2 = st.columns(2)

        with col1:
            if st.button("➕ Add word to sentence"):
                if word:
                    if st.session_state.built_text:
                        st.session_state.built_text += " " + word
                    else:
                        st.session_state.built_text = word

        with col2:
            if st.button("🧹 Clear sentence"):
                st.session_state.built_text = ""

        st.write("Current sentence:")
        st.success(st.session_state.built_text if st.session_state.built_text else "—")

    # ---------------- CALCULATOR MODE ---------------- #
    elif mode == "Calculator Mode":
        st.markdown("### 🧮 Calculator Mode")
        st.write(
            "Use gestures for digits and operators. "
            "(Make sure your DB maps some gestures' g_name to '0'-'9', '+', '-', '*', '/', and '='.)"
        )

        valid_tokens = set(list("0123456789+-*/="))

        if word in valid_tokens:
            if st.button(f"Use gesture: `{word}`"):
                if word == "=":
                    expr = st.session_state.expression
                    try:
                        result = eval(expr)
                        st.success(f"{expr} = {result}")
                        if voice_enabled:
                            speak_text(engine, f"The result is {result}")
                        st.session_state.expression = ""
                    except Exception:
                        st.error("Invalid expression")
                        st.session_state.expression = ""
                else:
                    st.session_state.expression += word

        if st.button("🧹 Clear expression"):
            st.session_state.expression = ""

        st.write("Current expression:")
        st.code(st.session_state.expression if st.session_state.expression else "—")

else:
    st.info("Start by capturing a gesture with the camera above.")
