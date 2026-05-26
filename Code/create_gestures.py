import cv2
import numpy as np
import pickle, os, sqlite3, random

image_x, image_y = 50, 50

# ---------- FOLDER & DB SETUP ---------- #

def init_create_folder_database():
    if not os.path.exists("gestures"):
        os.mkdir("gestures")
    if not os.path.exists("gesture_db.db"):
        conn = sqlite3.connect("gesture_db.db")
        create_table_cmd = "CREATE TABLE gesture ( g_id INTEGER PRIMARY KEY, g_name TEXT NOT NULL )"
        conn.execute(create_table_cmd)
        conn.commit()
        conn.close()

def create_folder(folder_name):
    if not os.path.exists(folder_name):
        os.mkdir(folder_name)

def store_in_db(g_id, g_name):
    conn = sqlite3.connect("gesture_db.db")
    cmd = "INSERT OR REPLACE INTO gesture (g_id, g_name) VALUES (?, ?)"
    conn.execute(cmd, (int(g_id), g_name))
    conn.commit()
    conn.close()

# ---------- MAIN CAPTURE FUNCTION (SIMPLIFIED) ---------- #

def store_images(g_id):
    # You can change this number if you want more/less images
    total_pics = 400  

    cam = cv2.VideoCapture(0)
    if not cam.isOpened():
        print("❌ ERROR: Camera not opening")
        return

    # ROI (green box) coordinates
    x, y, w, h = 300, 100, 300, 300
    create_folder(os.path.join("gestures", str(g_id)))

    pic_no = 0
    capturing = False

    print("📷 Camera started.")
    print("➡ Put your hand inside the green box.")
    print("➡ Press 'c' to START/STOP capturing images.")
    print("➡ Press 'q' to QUIT early.")

    while True:
        ret, img = cam.read()
        if not ret:
            print("❌ ERROR: Frame not captured")
            break

        img = cv2.flip(img, 1)

        # Draw ROI
        cv2.rectangle(img, (x, y), (x + w, y + h), (0, 255, 0), 2)
        cv2.putText(
            img,
            f"Images: {pic_no}/{total_pics}",
            (40, 450),
            cv2.FONT_HERSHEY_SIMPLEX,
            1,
            (0, 255, 255),
            2
        )

        # If capturing is ON -> save current ROI
        if capturing and pic_no < total_pics:
            roi = img[y:y + h, x:x + w]
            gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
            resized = cv2.resize(gray, (image_x, image_y))

            save_path = os.path.join("gestures", str(g_id), f"{pic_no + 1}.jpg")
            cv2.imwrite(save_path, resized)
            pic_no += 1

        cv2.imshow("Capture Gesture", img)

        key = cv2.waitKey(1) & 0xFF

        # Toggle capture on/off
        if key == ord('c'):
            capturing = not capturing
            state = "ON" if capturing else "OFF"
            print(f"📸 Capturing {state}")

        # Stop when enough images captured
        if pic_no >= total_pics:
            print("✅ Capture complete")
            break

        # Quit
        if key == ord('q'):
            print("⏹ Quit by user")
            break

    cam.release()
    cv2.destroyAllWindows()

# ---------- RUN SCRIPT ---------- #

if __name__ == "__main__":
    init_create_folder_database()
    g_id = input("Enter gesture no.: ")
    g_name = input("Enter gesture name/text: ")
    store_in_db(g_id, g_name)
    store_images(g_id)
