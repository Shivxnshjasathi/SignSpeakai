import React, { useRef, useEffect, useState, useCallback } from "react";
import { drawLandmarks } from "../gestureEngine";

function CameraView({
  onFrame,
  engineStatus,
  isTranslating,
  isCapturing,
  landmarks,
}) {
  const videoRef = useRef(null);
  const overlayCanvasRef = useRef(null);
  const [hasCamera, setHasCamera] = useState(false);
  const [error, setError] = useState(null);
  const streamRef = useRef(null);
  const animationFrameIdRef = useRef(null);
  const isMountedRef = useRef(true);

  // Start camera on mount
  useEffect(() => {
    isMountedRef.current = true;

    const startCamera = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: 640, height: 480, facingMode: "user" },
        });
        if (videoRef.current && isMountedRef.current) {
          videoRef.current.srcObject = stream;
          streamRef.current = stream;
          setHasCamera(true);
        }
      } catch (err) {
        console.error("Error accessing camera:", err);
        if (isMountedRef.current) {
          setError("Camera access denied or unavailable.");
        }
      }
    };

    startCamera();

    return () => {
      isMountedRef.current = false;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
      if (animationFrameIdRef.current) {
        cancelAnimationFrame(animationFrameIdRef.current);
      }
    };
  }, []);

  // Frame capture loop — sends video element directly to gesture engine
  useEffect(() => {
    let running = true;

    const captureLoop = () => {
      if (!running) return;

      if (videoRef.current && videoRef.current.readyState >= 2) {
        // Send the video element directly — MediaPipe processes it
        onFrame(videoRef.current);
      }

      // ~12 FPS for smooth detection without overloading
      setTimeout(() => {
        if (running) {
          animationFrameIdRef.current = requestAnimationFrame(captureLoop);
        }
      }, 83);
    };

    if (hasCamera) {
      captureLoop();
    }

    return () => {
      running = false;
      if (animationFrameIdRef.current) {
        cancelAnimationFrame(animationFrameIdRef.current);
      }
    };
  }, [hasCamera, onFrame]);

  // Draw hand landmarks on the overlay canvas
  useEffect(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");

    if (landmarks && isCapturing) {
      drawLandmarks(ctx, landmarks, canvas);
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }, [landmarks, isCapturing]);

  return (
    <>
      {error ? (
        <div className="camera-error">
          <span className="camera-error-icon">📸</span>
          <p>{error}</p>
          <button
            className="btn btn-secondary"
            onClick={() => window.location.reload()}
            style={{ marginTop: "0.5rem" }}
          >
            🔄 Retry Access
          </button>
        </div>
      ) : (
        <div className="camera-wrapper">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="video-feed"
          />

          {/* Canvas overlay for drawing hand landmarks */}
          <canvas
            ref={overlayCanvasRef}
            width={640}
            height={480}
            className="landmark-canvas"
          />

          {/* Quirky scanning scanline overlay (only when interpreting) */}
          {isCapturing && <div className="scanlines"></div>}

          {/* Viewfinder overlay */}
          <div className="viewfinder">
            <div className="corner top-left"></div>
            <div className="corner top-right"></div>
            <div className="corner bottom-left"></div>
            <div className="corner bottom-right"></div>
          </div>

          {/* Engine Status Indicator */}
          <div className="camera-status-overlay">
            <div className="status-indicator">
              <span
                className={`pulse-dot ${
                  engineStatus === "ready"
                    ? "connected"
                    : engineStatus === "loading"
                      ? "connecting"
                      : "disconnected"
                }`}
              ></span>
              <span>
                {engineStatus === "ready"
                  ? isCapturing
                    ? "DETECTING"
                    : "READY"
                  : engineStatus === "loading"
                    ? "LOADING AI..."
                    : "ERROR"}
              </span>
            </div>
          </div>

          {/* Hand detected indicator */}
          {isCapturing && isTranslating && (
            <div className="hand-detected-badge">
              <span className="hd-dot"></span>
              Hand Detected
            </div>
          )}
        </div>
      )}
    </>
  );
}

export default CameraView;
