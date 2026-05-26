import React, { useRef, useEffect, useState } from 'react';

function CameraView({ onFrame, wsState, onReconnect, isTranslating, isCapturing, roi }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [hasCamera, setHasCamera] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let stream = null;
    let animationFrameId;
    let isMounted = true;

    const startCamera = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ 
          video: { width: 640, height: 480, facingMode: 'user' } 
        });
        if (videoRef.current && isMounted) {
          videoRef.current.srcObject = stream;
          setHasCamera(true);
          // Start the frame capture loop
          captureFrame();
        }
      } catch (err) {
        console.error("Error accessing camera:", err);
        if (isMounted) {
          setError("Camera access denied or unavailable.");
        }
      }
    };

    const captureFrame = () => {
      if (videoRef.current && canvasRef.current && isMounted) {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        
        // Ensure video has loaded enough data to be drawn
        if (video.readyState === video.HAVE_ENOUGH_DATA) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const base64Image = canvas.toDataURL('image/jpeg', 0.7);
          onFrame(base64Image);
        }
      }
      
      // Target around 10 FPS to avoid overloading backend/network
      setTimeout(() => {
        if (isMounted) {
          animationFrameId = requestAnimationFrame(captureFrame);
        }
      }, 100);
    };

    startCamera();

    return () => {
      isMounted = false;
      if (stream) {
        stream.getTracks().forEach(track => track.stop());
      }
      if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
      }
    };
  }, [onFrame]);

  const roiStyle = roi ? {
    left: `${(roi.x / 640) * 100}%`,
    top: `${(roi.y / 480) * 100}%`,
    width: `${(roi.w / 640) * 100}%`,
    height: `${(roi.h / 480) * 100}%`
  } : {};

  return (
    <>
      {error ? (
        <div className="camera-error">
          <span className="camera-error-icon">📸</span>
          <p>{error}</p>
          <button className="btn btn-secondary" onClick={() => window.location.reload()} style={{ marginTop: '0.5rem' }}>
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
          {/* Hidden canvas for extracting frames */}
          <canvas 
            ref={canvasRef} 
            width={640} 
            height={480} 
            style={{ display: 'none' }}
          />
          
          {/* Quirky scanning scanline overlay (only when interpreting) */}
          {isCapturing && <div className="scanlines"></div>}
          
          {/* Viewfinder overlay */}
          <div className="viewfinder">
            <div className="corner top-left"></div>
            <div className="corner top-right"></div>
            <div className="corner bottom-left"></div>
            <div className="corner bottom-right"></div>
            
            <div 
              className={`roi-box ${isTranslating ? 'active' : ''}`}
              style={roiStyle}
            >
              <span className="roi-label">ROI SCANNER</span>
            </div>
          </div>

          {/* Connection Status Indicator dot */}
          <div className="camera-status-overlay">
            <button 
              className="status-indicator" 
              onClick={onReconnect}
              title={wsState === 'disconnected' ? "Click to Reconnect" : "Websocket Status"}
            >
              <span className={`pulse-dot ${wsState}`}></span>
              <span>
                {wsState === 'connected' ? 'LIVE' : wsState === 'connecting' ? 'SYNCING...' : 'OFFLINE'}
              </span>
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export default CameraView;
