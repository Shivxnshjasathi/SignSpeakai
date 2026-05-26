import React, { useRef, useEffect, useState } from 'react';

function CameraView({ onFrame }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [hasCamera, setHasCamera] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let stream = null;
    let animationFrameId;

    const startCamera = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ 
          video: { width: 640, height: 480, facingMode: 'user' } 
        });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          setHasCamera(true);
        }
      } catch (err) {
        console.error("Error accessing camera:", err);
        setError("Camera access denied or unavailable.");
      }
    };

    startCamera();

    const captureFrame = () => {
      if (videoRef.current && canvasRef.current && hasCamera) {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        
        // Draw video frame to canvas
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        
        // Get base64 JPEG image (lower quality to save bandwidth, e.g. 0.7)
        const base64Image = canvas.toDataURL('image/jpeg', 0.7);
        onFrame(base64Image);
      }
      
      // Target around 10 FPS to avoid overloading backend/network
      setTimeout(() => {
        animationFrameId = requestAnimationFrame(captureFrame);
      }, 100);
    };

    if (hasCamera) {
      captureFrame();
    }

    return () => {
      if (stream) {
        stream.getTracks().forEach(track => track.stop());
      }
      if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
      }
    };
  }, [hasCamera, onFrame]);

  return (
    <div className="camera-container">
      {error ? (
        <div className="camera-error">
          <p>{error}</p>
        </div>
      ) : (
        <>
          <video 
            ref={videoRef} 
            autoPlay 
            playsInline 
            muted 
            className="video-feed"
          />
          {/* Hidden canvas for extracting frames */}
          <canvas 
            ref={canvasRef} 
            width={640} 
            height={480} 
            style={{ display: 'none' }}
          />
          
          {/* Viewfinder overlay */}
          <div className="viewfinder">
            <div className="corner top-left"></div>
            <div className="corner top-right"></div>
            <div className="corner bottom-left"></div>
            <div className="corner bottom-right"></div>
            <div className="roi-box">
              <span>ROI</span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default CameraView;
