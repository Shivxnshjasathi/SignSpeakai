import numpy as np
import pickle
import cv2, os
import tensorflow as tf
from glob import glob
from tensorflow.keras import optimizers
from tensorflow.keras.models import Sequential
from tensorflow.keras.layers import Dense, Dropout, Flatten, Conv2D, MaxPooling2D
from tensorflow.keras.callbacks import ModelCheckpoint

os.environ['TF_CPP_MIN_LOG_LEVEL'] = '3'


### ---- COUNT CLASSES ---- ###
def get_num_of_classes():
    folders = [f for f in os.listdir("gestures")
               if os.path.isdir(os.path.join("gestures", f)) and f.isdigit()]
    print("Detected gesture folders:", folders)
    return len(folders)


### ---- GET IMAGE SIZE ---- ###
def get_image_size():
    img = cv2.imread('gestures/1/1.jpg', 0)
    if img is None:
        raise Exception("❌ ERROR: gestures/1/1.jpg not found. Check dataset.")
    return img.shape


image_x, image_y = get_image_size()


### ---- FIXED CNN MODEL ---- ###
def cnn_model(num_classes):
    model = Sequential([
        tf.keras.layers.Input(shape=(image_x, image_y, 1)),

        Conv2D(16, (3,3), activation='relu', padding="same"),
        MaxPooling2D((2,2)),

        Conv2D(32, (3,3), activation='relu', padding="same"),
        MaxPooling2D((2,2)),

        Conv2D(64, (3,3), activation='relu', padding="same"),
        MaxPooling2D((2,2)),       # SAFE — never goes negative

        Flatten(),
        Dense(128, activation='relu'),
        Dropout(0.3),
        Dense(num_classes, activation='softmax')
    ])

    model.compile(
        loss='categorical_crossentropy',
        optimizer=optimizers.Adam(learning_rate=0.001),
        metrics=['accuracy']
    )

    checkpoint = ModelCheckpoint(
        "cnn_model_keras2.h5",
        monitor='val_accuracy',
        save_best_only=True,
        mode='max'
    )

    return model, [checkpoint]


### ---- TRAIN MODEL ---- ###
def train():

    ### Load dataset
    with open("train_images", "rb") as f:
        train_images = np.array(pickle.load(f))

    with open("train_labels", "rb") as f:
        train_labels = np.array(pickle.load(f), dtype=np.int32)

    with open("val_images", "rb") as f:
        val_images = np.array(pickle.load(f))

    with open("val_labels", "rb") as f:
        val_labels = np.array(pickle.load(f), dtype=np.int32)

    ### Reshape images
    train_images = train_images.reshape(-1, image_x, image_y, 1)
    val_images   = val_images.reshape(-1, image_x, image_y, 1)

    ### One-hot labels
    num_classes = get_num_of_classes()
    print("Number of gesture classes:", num_classes)

    train_labels = tf.keras.utils.to_categorical(train_labels - 1, num_classes)
    val_labels   = tf.keras.utils.to_categorical(val_labels - 1, num_classes)

    print("train_labels one-hot:", train_labels.shape)
    print("val_labels one-hot:", val_labels.shape)

    ### Train
    model, callbacks = cnn_model(num_classes)
    model.summary()

    model.fit(
        train_images,
        train_labels,
        validation_data=(val_images, val_labels),
        epochs=15,
        batch_size=64,
        callbacks=callbacks
    )

train()
