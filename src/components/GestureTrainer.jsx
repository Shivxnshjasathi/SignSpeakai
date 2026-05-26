import React, { useState, useEffect, useRef } from 'react';

function GestureTrainer({ speakText, showToast }) {
  const [gestures, setGestures] = useState([]);
  const [newGestureName, setNewGestureName] = useState('');
  const [newGestureId, setNewGestureId] = useState(1);
  const [trainingStatus, setTrainingStatus] = useState('idle'); // 'idle' | 'training'

  // Recording states
  const [recordingGesture, setRecordingGesture] = useState(null); // gesture object being recorded
  const [recordProgress, setRecordProgress] = useState(0);
  const [recordMax, setRecordMax] = useState(150);
  const [isRecordingActive, setIsRecordingActive] = useState(false);
  const [countdown, setCountdown] = useState(0);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const recordingWs = useRef(null);
  const streamRef = useRef(null);
  const animationFrameIdRef = useRef(null);

  // Fetch gestures list
  const fetchGestures = async () => {
    try {
      const res = await fetch('http://localhost:8000/api/gestures');
      if (!res.ok) {
        throw new Error(`Server returned status ${res.status}`);
      }
      const data = await res.json();
      if (Array.isArray(data)) {
        setGestures(data);
        
        // Auto-calculate next gesture ID
        if (data.length > 0) {
          const maxId = Math.max(...data.map(g => g.g_id));
          setNewGestureId(maxId + 1);
        } else {
          setNewGestureId(1);
        }
      } else {
        console.error("Invalid gestures data format, expected array:", data);
        setGestures([]);
      }
    } catch (err) {
      console.error("Error fetching gestures:", err);
      setGestures([]);
    }
  };

  // Check training status
  const checkTrainingStatus = async () => {
    try {
      const res = await fetch('http://localhost:8000/api/gestures/train/status');
      const data = await res.json();
      setTrainingStatus(data.status);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    fetchGestures();
    checkTrainingStatus();
    
    // Poll training status if active
    const interval = setInterval(() => {
      checkTrainingStatus();
    }, 2000);

    return () => {
      clearInterval(interval);
      stopCamera();
      if (recordingWs.current) recordingWs.current.close();
    };
  }, []);

  // Create new gesture DB entry & folder
  const handleCreateGesture = async (e) => {
    e.preventDefault();
    if (!newGestureName.trim()) {
      showToast("Please enter a gesture name!");
      return;
    }
    
    try {
      const res = await fetch('http://localhost:8000/api/gestures/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ g_id: newGestureId, g_name: newGestureName.trim() })
      });
      const data = await res.json();
      if (data.status === 'success') {
        showToast(`Created gesture "${newGestureName}"!`);
        setNewGestureName('');
        fetchGestures();
      }
    } catch (err) {
      showToast("Error creating gesture!");
      console.error(err);
    }
  };

  // Trigger retraining in background
  const handleTrainModel = async () => {
    try {
      const res = await fetch('http://localhost:8000/api/gestures/train', { method: 'POST' });
      const data = await res.json();
      if (data.status === 'started' || data.status === 'running') {
        showToast("Model retraining started! Please wait.");
        setTrainingStatus('training');
      }
    } catch (err) {
      showToast("Failed to start training!");
      console.error(err);
    }
  };

  // Stop camera tracks
  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (animationFrameIdRef.current) {
      cancelAnimationFrame(animationFrameIdRef.current);
      animationFrameIdRef.current = null;
    }
  };

  // Start recording webcam stream
  const startRecordingFlow = (gesture) => {
    setRecordingGesture(gesture);
    setRecordProgress(0);
    setIsRecordingActive(false);
    setCountdown(3); // 3-second countdown
  };

  // Countdown timer effect
  useEffect(() => {
    if (countdown > 0) {
      const timer = setTimeout(() => {
        setCountdown(prev => prev - 1);
      }, 1000);
      return () => clearTimeout(timer);
    } else if (countdown === 0 && recordingGesture && !isRecordingActive) {
      startCameraAndWebSocket();
    }
  }, [countdown, recordingGesture]);

  const startCameraAndWebSocket = async () => {
    try {
      // 1. Start camera
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480, facingMode: 'user' }
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }

      // 2. Open WebSocket
      recordingWs.current = new WebSocket(`ws://localhost:8000/ws/record?g_id=${recordingGesture.g_id}`);
      
      recordingWs.current.onopen = () => {
        setIsRecordingActive(true);
        // Start capture loop
        captureRecordFrame();
      };

      recordingWs.current.onmessage = (event) => {
        const data = JSON.parse(event.data);
        if (data.status === 'recording') {
          setRecordProgress(data.pic_no);
          setRecordMax(data.max_pics);
        } else if (data.status === 'complete') {
          showToast(`Capture complete for "${recordingGesture.g_name}"!`);
          handleCloseRecordModal();
          fetchGestures();
        }
      };

      recordingWs.current.onclose = () => {
        console.log("Record socket closed.");
      };

    } catch (err) {
      console.error(err);
      showToast("Camera access failed!");
      handleCloseRecordModal();
    }
  };

  const captureRecordFrame = () => {
    if (videoRef.current && canvasRef.current && streamRef.current) {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');

      if (video.readyState === video.HAVE_ENOUGH_DATA) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const base64Image = canvas.toDataURL('image/jpeg', 0.7);
        if (recordingWs.current && recordingWs.current.readyState === WebSocket.OPEN) {
          recordingWs.current.send(base64Image);
        }
      }
    }

    // Capture at 10 FPS
    setTimeout(() => {
      if (streamRef.current) {
        animationFrameIdRef.current = requestAnimationFrame(captureRecordFrame);
      }
    }, 100);
  };

  const handleCloseRecordModal = () => {
    stopCamera();
    if (recordingWs.current) {
      try {
        recordingWs.current.close();
      } catch (e) {}
    }
    setRecordingGesture(null);
    setIsRecordingActive(false);
    setCountdown(0);
    setRecordProgress(0);
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr', gap: '1.5rem', alignItems: 'start' }}>
      
      {/* Left Column: Create Gesture & Train Control */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        
        {/* Create Gesture Card */}
        <div className="glass-card">
          <h3 style={{ fontFamily: 'Outfit', fontSize: '1.2rem', marginBottom: '1rem', color: 'var(--text-primary)' }}>
            ➕ Create New Gesture
          </h3>
          <form onSubmit={handleCreateGesture} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div className="slider-group">
              <label>Gesture ID (Auto-incremented)</label>
              <input 
                type="number" 
                value={newGestureId} 
                onChange={(e) => setNewGestureId(parseInt(e.target.value) || 1)}
                className="text-box"
                style={{ minHeight: '44px', padding: '0.5rem 1rem', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '0.75rem', color: 'var(--text-primary)', fontWeight: 'bold' }}
              />
            </div>
            <div className="slider-group">
              <label>Gesture Name / Output Text</label>
              <input 
                type="text" 
                placeholder="e.g. Please, Thank You, A" 
                value={newGestureName} 
                onChange={(e) => setNewGestureName(e.target.value)}
                className="text-box"
                style={{ minHeight: '44px', padding: '0.5rem 1rem', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '0.75rem', color: 'var(--text-primary)' }}
              />
            </div>
            <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
              Add to Database
            </button>
          </form>
        </div>

        {/* Train Model Card */}
        <div className="glass-card" style={{ border: trainingStatus === 'training' ? '1px solid var(--accent-success)' : 'var(--glass-border)' }}>
          <h3 style={{ fontFamily: 'Outfit', fontSize: '1.2rem', marginBottom: '0.5rem', color: 'var(--text-primary)' }}>
            ⚡ Train AI Interpreter
          </h3>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '1rem', lineHeight: '1.4' }}>
            After capturing 150 images for each new gesture, click Retrain to compile the dataset and train the model.
          </p>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem', padding: '0.75rem', background: 'rgba(0,0,0,0.15)', borderRadius: '0.75rem' }}>
            <span className={`pulse-dot ${trainingStatus === 'training' ? 'connecting' : 'connected'}`}></span>
            <span style={{ fontSize: '0.88rem', fontWeight: '700', textTransform: 'uppercase' }}>
              {trainingStatus === 'training' ? '🔄 Training in progress...' : '🟢 System Idle (Ready to Train)'}
            </span>
          </div>

          <button 
            className="btn btn-primary" 
            style={{ width: '100%', background: trainingStatus === 'training' ? 'var(--text-secondary)' : 'var(--accent-success)' }}
            onClick={handleTrainModel}
            disabled={trainingStatus === 'training'}
          >
            {trainingStatus === 'training' ? 'Training...' : '⚡ Retrain AI Model'}
          </button>
        </div>
      </div>

      {/* Right Column: Gestures Database list */}
      <div className="glass-card">
        <h3 style={{ fontFamily: 'Outfit', fontSize: '1.2rem', marginBottom: '1rem', color: 'var(--text-primary)' }}>
          📁 Gesture Catalog
        </h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', maxHeight: '520px', overflowY: 'auto', paddingRight: '0.25rem' }}>
          {gestures.map((g) => {
            const pct = Math.min(100, (g.img_count / 150) * 100);
            return (
              <div 
                key={g.g_id} 
                style={{ 
                  display: 'flex', 
                  alignItems: 'center', 
                  justifyContent: 'space-between', 
                  gap: '1rem', 
                  padding: '0.85rem 1rem', 
                  background: 'var(--bg-secondary)', 
                  border: '1px solid var(--border-color)', 
                  borderRadius: '1rem' 
                }}
              >
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: '700', fontSize: '0.95rem' }}>
                    <span>{g.g_name} <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>(ID {g.g_id})</span></span>
                    <span style={{ color: g.img_count >= 150 ? 'var(--accent-success)' : 'var(--text-secondary)' }}>
                      {g.img_count}/150 imgs
                    </span>
                  </div>
                  
                  {/* Progress bar */}
                  <div style={{ width: '100%', height: '6px', background: 'rgba(255,255,255,0.05)', borderRadius: '3px', overflow: 'hidden' }}>
                    <div style={{ width: `${pct}%`, height: '100%', background: pct >= 100 ? 'var(--accent-success)' : 'var(--accent-primary)', transition: 'width 0.4s ease' }}></div>
                  </div>
                </div>

                <button 
                  className="btn btn-secondary" 
                  style={{ minWidth: '85px', padding: '0.5rem 0.75rem', fontSize: '0.8rem' }}
                  onClick={() => startRecordingFlow(g)}
                  disabled={trainingStatus === 'training'}
                >
                  📷 {g.img_count >= 150 ? 'Recapture' : 'Record'}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Floating Recording Viewfinder Modal Overlay */}
      {recordingGesture && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 1000, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
          <div className="glass-card" style={{ width: '90%', maxWidth: '440px', padding: '1.5rem', textAlign: 'center', border: '1px solid var(--accent-primary)' }}>
            <h3 style={{ fontFamily: 'Outfit', fontSize: '1.25rem', marginBottom: '0.5rem' }}>
              Recording "{recordingGesture.g_name}"
            </h3>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '1.25rem' }}>
              Hold the sign in the camera. We will capture 150 images.
            </p>

            <div style={{ position: 'relative', width: '100%', aspectRatio: '4/3', background: '#000', borderRadius: '1rem', overflow: 'hidden', border: '1px solid var(--border-color)', marginBottom: '1rem' }}>
              {countdown > 0 ? (
                <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.7)', zIndex: 5 }}>
                  <span style={{ fontSize: '3.5rem', fontWeight: '800', color: 'var(--accent-primary)', animation: 'pulse 1s infinite' }}>{countdown}</span>
                  <span style={{ fontSize: '0.85rem', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-secondary)', marginTop: '0.5rem' }}>Get Ready...</span>
                </div>
              ) : null}

              <video 
                ref={videoRef} 
                autoPlay 
                playsInline 
                muted 
                style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }}
              />
              
              <canvas ref={canvasRef} width={640} height={480} style={{ display: 'none' }} />
              
              <div className="scanlines"></div>

              {/* Viewfinder borders */}
              <div className="viewfinder">
                <div className="corner top-left"></div>
                <div className="corner top-right"></div>
                <div className="corner bottom-left"></div>
                <div className="corner bottom-right"></div>
              </div>
            </div>

            {/* Recording Progress Bar */}
            {isRecordingActive && (
              <div style={{ marginBottom: '1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', fontWeight: '700', marginBottom: '0.25rem' }}>
                  <span>Capturing hand frames...</span>
                  <span>{recordProgress} / {recordMax}</span>
                </div>
                <div style={{ width: '100%', height: '8px', background: 'rgba(255,255,255,0.05)', borderRadius: '4px', overflow: 'hidden' }}>
                  <div style={{ width: `${(recordProgress / recordMax) * 100}%`, height: '100%', background: 'var(--accent-primary)', transition: 'width 0.1s linear' }}></div>
                </div>
              </div>
            )}

            <button className="btn btn-danger" style={{ width: '100%' }} onClick={handleCloseRecordModal}>
              Cancel Recording
            </button>
          </div>
        </div>
      )}

    </div>
  );
}

export default GestureTrainer;
