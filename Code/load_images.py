import cv2
import numpy as np
import pickle
import os
from glob import glob
from sklearn.utils import shuffle

def pickle_images_labels():
    images_labels = []
    
    # get gesture folders sorted numerically
    gesture_folders = sorted(
        [f for f in os.listdir("gestures") if f.isdigit()],
        key=lambda x: int(x)
    )
    
    print("Detected gesture folders:", gesture_folders)
    
    for label_str in gesture_folders:
        label = int(label_str)
        folder_path = os.path.join("gestures", label_str)
        
        # read all images from this folder
        images = sorted(glob(f"{folder_path}/*.jpg"), key=lambda x: int(os.path.basename(x).split('.')[0]))
        
        for image_path in images:
            img = cv2.imread(image_path, 0)
            if img is None:
                print("Warning: could not read", image_path)
                continue
            images_labels.append((np.array(img, dtype=np.uint8), label))
    
    return images_labels


# Load & shuffle
images_labels = pickle_images_labels()
images_labels = shuffle(images_labels)
print("Length of images_labels", len(images_labels))

# Split into images and labels
images, labels = zip(*images_labels)
print("Unique labels found:", sorted(set(labels)))


# TRAIN (5/6)
train_end = int(5/6 * len(images))

train_images = images[:train_end]
train_labels = labels[:train_end]

print("Length of train_images", len(train_images))
print("Length of train_labels", len(train_labels))

with open("train_images", "wb") as f:
    pickle.dump(train_images, f)

with open("train_labels", "wb") as f:
    pickle.dump(train_labels, f)

# TEST (1/12)
test_end = int(11/12 * len(images))

test_images = images[train_end:test_end]
test_labels = labels[train_end:test_end]

print("Length of test_images", len(test_images))
print("Length of test_labels", len(test_labels))

with open("test_images", "wb") as f:
    pickle.dump(test_images, f)

with open("test_labels", "wb") as f:
    pickle.dump(test_labels, f)

# VALIDATION (last 1/12)
val_images = images[test_end:]
val_labels = labels[test_end:]

print("Length of val_images", len(val_images))
print("Length of val_labels", len(val_labels))

with open("val_images", "wb") as f:
    pickle.dump(val_images, f)

with open("val_labels", "wb") as f:
    pickle.dump(val_labels, f)
