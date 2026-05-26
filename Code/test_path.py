import os

print("Current Working Directory:", os.getcwd())
print("Files in this folder:", os.listdir("."))

print("Model exists:", os.path.exists("cnn_model_keras2.h5"))
