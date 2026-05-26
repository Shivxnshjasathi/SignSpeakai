import tensorflow as tf
from tensorflow.keras.models import load_model

print("TensorFlow version:", tf.__version__)

try:
    model = load_model("cnn_model_keras2.h5", compile=False)
    print("Model loaded successfully!")
    model.summary()
except Exception as e:
    print("Error while loading model:")
    print(e)
