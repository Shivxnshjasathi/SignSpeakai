import cv2, os

def flip_images():
    gest_folder = "gestures"
    for g_id in os.listdir(gest_folder):
        folder = gest_folder + "/" + g_id
        for i in range(1200):
            path = f"{folder}/{i+1}.jpg"
            if not os.path.exists(path):
                continue

            img = cv2.imread(path, 0)
            if img is None:
                continue

            flipped = cv2.flip(img, 1)
            cv2.imwrite(f"{folder}/{i+1201}.jpg", flipped)

flip_images()
