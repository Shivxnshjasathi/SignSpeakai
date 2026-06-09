import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  loadCustomGestures,
  addCustomGesture,
  removeCustomGesture,
  initGestureEngine,
  detectLandmarksOnly,
  drawLandmarks,
  isEngineReady,
} from "../gestureEngine";

// ─── Built-in gesture reference data ───
const builtInGestures = [
  {
    name: "Hello 👋",
    fingers: "All 5 fingers extended, palm facing camera",
    difficulty: "Easy",
  },
  {
    name: "I Love You 🤟",
    fingers: "Thumb + Index + Pinky extended",
    difficulty: "Easy",
  },
  {
    name: "Like 👍",
    fingers: "Only thumb up, all fingers curled",
    difficulty: "Easy",
  },
  {
    name: "Peace ✌️",
    fingers: "Index + Middle extended & spread",
    difficulty: "Easy",
  },
  {
    name: "OK 👌",
    fingers: "Thumb + Index tips touching, others extended",
    difficulty: "Medium",
  },
  { name: "Rock On 🤘", fingers: "Index + Pinky extended", difficulty: "Easy" },
  { name: "Fist ✊", fingers: "All fingers curled", difficulty: "Easy" },
  // Letters
  { name: "A", fingers: "Fist with thumb resting alongside index finger", difficulty: "Easy" },
  { name: "B", fingers: "Four fingers extended together, thumb tucked", difficulty: "Easy" },
  { name: "C", fingers: "Fingers and thumb curved to form a C shape", difficulty: "Easy" },
  { name: "D", fingers: "Index extended, others form circle with thumb", difficulty: "Easy" },
  { name: "E", fingers: "All fingers curled tight, thumb tucked under", difficulty: "Medium" },
  { name: "F", fingers: "Index & thumb touching, others extended", difficulty: "Medium" },
  { name: "G", fingers: "Index & thumb pointing sideways, parallel", difficulty: "Medium" },
  { name: "H", fingers: "Index & middle pointing sideways together", difficulty: "Medium" },
  { name: "I", fingers: "Only pinky extended upwards", difficulty: "Easy" },
  { name: "J", fingers: "Pinky extended, swoop sideways", difficulty: "Hard" },
  { name: "K", fingers: "Index & middle spread, thumb between them", difficulty: "Medium" },
  { name: "L", fingers: "Thumb & index at right angle", difficulty: "Easy" },
  { name: "M", fingers: "Fist, three fingers over thumb", difficulty: "Hard" },
  { name: "N", fingers: "Fist, two fingers over thumb", difficulty: "Hard" },
  { name: "O", fingers: "Fingers curved touching thumb tip", difficulty: "Easy" },
  { name: "P", fingers: "Like K, but pointing downwards", difficulty: "Hard" },
  { name: "Q", fingers: "Like G, but pointing downwards", difficulty: "Hard" },
  { name: "R", fingers: "Index & middle crossed", difficulty: "Medium" },
  { name: "S", fingers: "Fist, thumb over middle finger", difficulty: "Medium" },
  { name: "T", fingers: "Fist, thumb tucked under index finger", difficulty: "Medium" },
  { name: "U", fingers: "Index & middle extended together (touching)", difficulty: "Easy" },
  { name: "V", fingers: "Index & middle spread (Peace sign)", difficulty: "Easy" },
  { name: "W", fingers: "Index, middle, & ring extended and spread", difficulty: "Easy" },
  { name: "X", fingers: "Index finger hooked/bent", difficulty: "Medium" },
  { name: "Y", fingers: "Thumb & pinky extended", difficulty: "Easy" },
  { name: "Z", fingers: "Index extended, trace a Z", difficulty: "Medium" },

  { name: "1", fingers: "Only index extended", difficulty: "Easy" },
  { name: "3", fingers: "Thumb + Index + Middle extended", difficulty: "Easy" },
  { name: "5", fingers: "All fingers open", difficulty: "Easy" },
];

const REQUIRED_SAMPLES = 30; // Number of frames to capture

function GestureTrainer({ speakText, showToast }) {
  const [customGestures, setCustomGestures] = useState([]);
  const [newGestureName, setNewGestureName] = useState("");

  // Recording state machine
  const [recordingPhase, setRecordingPhase] = useState("idle");
  // 'idle' | 'countdown' | 'recording' | 'saving'
  const [countdown, setCountdown] = useState(0);
  const [samplesCollected, setSamplesCollected] = useState(0);
  const [handVisible, setHandVisible] = useState(false);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const animFrameRef = useRef(null);
  const samplesRef = useRef([]);
  const isMountedRef = useRef(true);
  const isRecordingRef = useRef(false);

  // Search & filter
  const [searchTerm, setSearchTerm] = useState("");
  const [showBuiltIn, setShowBuiltIn] = useState(false);

  // Load custom gestures on mount
  useEffect(() => {
    setCustomGestures(loadCustomGestures());
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      stopCamera();
    };
  }, []);

  // ─── Camera management ───
  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480, facingMode: "user" },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      return true;
    } catch (err) {
      console.error("Camera error:", err);
      showToast("Camera access failed!");
      return false;
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
  };

  // ─── Recording flow ───
  const startRecording = async () => {
    if (!newGestureName.trim()) {
      showToast("Please enter a gesture name first!");
      return;
    }

    if (!isEngineReady()) {
      showToast("AI engine is still loading. Please wait...");
      return;
    }

    const cameraOk = await startCamera();
    if (!cameraOk) return;

    samplesRef.current = [];
    setSamplesCollected(0);
    setHandVisible(false);
    setRecordingPhase("countdown");
    setCountdown(3);
  };

  // Countdown timer
  useEffect(() => {
    if (recordingPhase !== "countdown") return;

    if (countdown > 0) {
      const timer = setTimeout(() => setCountdown((c) => c - 1), 1000);
      return () => clearTimeout(timer);
    } else {
      // Countdown finished → start capturing
      setRecordingPhase("recording");
      isRecordingRef.current = true;
      captureLoop();
    }
  }, [recordingPhase, countdown]);

  // Capture loop for recording gesture samples
  const captureLoop = useCallback(() => {
    if (!isMountedRef.current) return;

    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.readyState < 2) {
      animFrameRef.current = requestAnimationFrame(captureLoop);
      return;
    }

    const landmarks = detectLandmarksOnly(video);
    const ctx = canvas.getContext("2d");

    if (landmarks) {
      setHandVisible(true);
      drawLandmarks(ctx, landmarks, canvas);

      // Collect this sample
      samplesRef.current.push([...landmarks]);
      const count = samplesRef.current.length;
      setSamplesCollected(count);

      if (count >= REQUIRED_SAMPLES) {
        // Done capturing!
        finishRecording();
        return;
      }
    } else {
      setHandVisible(false);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }

    // ~10 FPS
    setTimeout(() => {
      if (isMountedRef.current && isRecordingRef.current) {
        animFrameRef.current = requestAnimationFrame(captureLoop);
      }
    }, 100);
  }, []);

  const finishRecording = () => {
    setRecordingPhase("saving");

    const result = addCustomGesture(newGestureName.trim(), samplesRef.current);

    if (result) {
      setCustomGestures(loadCustomGestures());
      showToast(
        `✅ Gesture "${newGestureName}" saved! Try it in the Live Interpreter.`,
      );
      speakText(`Gesture ${newGestureName} saved successfully`);
    } else {
      showToast("Failed to save gesture. Try again.");
    }

    setNewGestureName("");
    samplesRef.current = [];
    setSamplesCollected(0);
    setRecordingPhase("idle");
    isRecordingRef.current = false;
    stopCamera();
  };

  const cancelRecording = () => {
    setRecordingPhase("idle");
    isRecordingRef.current = false;
    samplesRef.current = [];
    setSamplesCollected(0);
    setCountdown(0);
    stopCamera();
  };

  const handleDeleteGesture = (id, name) => {
    const updated = removeCustomGesture(id);
    setCustomGestures(updated);
    showToast(`Removed gesture "${name}"`);
  };

  // Filtered built-in list
  const filteredBuiltIn = builtInGestures.filter(
    (g) =>
      g.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      g.fingers.toLowerCase().includes(searchTerm.toLowerCase()),
  );

  const isRecording = recordingPhase !== "idle";

  return (
    <div className="gesture-trainer-container">
      {/* ═══ Create Custom Gesture ═══ */}
      <div className="glass-card trainer-hero">
        <div className="trainer-hero-content">
          <h2>🎨 Create Your Own Gesture</h2>
          <p>
            Record any hand pose and assign it a name. Your custom gestures are
            saved locally and will be detected with{" "}
            <strong>higher priority</strong> than built-in gestures.
          </p>
        </div>

        {!isRecording ? (
          <div className="create-gesture-form">
            <input
              type="text"
              className="trainer-search-input"
              placeholder="Enter gesture name (e.g. Stop, Thank You, My Name)..."
              value={newGestureName}
              onChange={(e) => setNewGestureName(e.target.value)}
              maxLength={30}
              onKeyDown={(e) => e.key === "Enter" && startRecording()}
            />
            <button
              className="btn btn-primary record-btn"
              onClick={startRecording}
              disabled={!newGestureName.trim()}
            >
              🎥 Record Gesture
            </button>
          </div>
        ) : (
          /* ─── Recording Viewfinder ─── */
          <div className="recording-viewfinder">
            <div className="recording-video-container">
              {recordingPhase === "countdown" && (
                <div className="countdown-overlay">
                  <span className="countdown-number">{countdown}</span>
                  <span className="countdown-label">
                    Get your hand ready...
                  </span>
                </div>
              )}

              <video
                ref={(el) => {
                  videoRef.current = el;
                  if (el && streamRef.current && el.srcObject !== streamRef.current) {
                    el.srcObject = streamRef.current;
                  }
                }}
                autoPlay
                playsInline
                muted
                className="recording-video"
              />
              <canvas
                ref={canvasRef}
                width={640}
                height={480}
                className="recording-canvas"
              />

              {/* Viewfinder corners */}
              <div className="viewfinder">
                <div className="corner top-left"></div>
                <div className="corner top-right"></div>
                <div className="corner bottom-left"></div>
                <div className="corner bottom-right"></div>
              </div>

              <div className="scanlines"></div>

              {/* Hand status badge */}
              {recordingPhase === "recording" && (
                <div
                  className={`recording-hand-status ${handVisible ? "visible" : "hidden"}`}
                >
                  <span className="hd-dot"></span>
                  {handVisible
                    ? "Hand Detected — Recording"
                    : "Show your hand!"}
                </div>
              )}
            </div>

            {/* Recording info */}
            <div className="recording-info">
              <div className="recording-gesture-name">
                Recording: <strong>"{newGestureName}"</strong>
              </div>

              {recordingPhase === "recording" && (
                <div className="recording-progress-section">
                  <div className="recording-progress-bar">
                    <div
                      className="recording-progress-fill"
                      style={{
                        width: `${(samplesCollected / REQUIRED_SAMPLES) * 100}%`,
                      }}
                    ></div>
                  </div>
                  <span className="recording-progress-text">
                    {samplesCollected} / {REQUIRED_SAMPLES} frames captured
                  </span>
                </div>
              )}

              <button className="btn btn-danger" onClick={cancelRecording}>
                ✖ Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ═══ My Custom Gestures ═══ */}
      <div className="glass-card">
        <div className="custom-gestures-header">
          <h3>🤟 My Custom Gestures</h3>
          <span className="gesture-count-badge">{customGestures.length}</span>
        </div>

        {customGestures.length === 0 ? (
          <div className="empty-state">
            <span className="empty-icon">✨</span>
            <p>No custom gestures yet. Create your first one above!</p>
          </div>
        ) : (
          <div className="custom-gestures-list">
            {customGestures.map((g) => (
              <div key={g.id} className="custom-gesture-item">
                <div className="custom-gesture-info">
                  <div className="custom-gesture-name">{g.name}</div>
                  <div className="custom-gesture-meta">
                    {g.sampleCount} samples · Finger pattern:{" "}
                    {g.fingerStates.map((s) => (s ? "☝️" : "✊")).join("")}
                    <span className="custom-gesture-date">
                      {new Date(g.timestamp).toLocaleDateString()}
                    </span>
                  </div>
                </div>
                <button
                  className="btn btn-danger delete-gesture-btn"
                  onClick={() => handleDeleteGesture(g.id, g.name)}
                  title="Delete this gesture"
                >
                  🗑️
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ═══ Built-in Gesture Reference ═══ */}
      <div className="glass-card">
        <div
          className="trainer-category-header"
          onClick={() => setShowBuiltIn(!showBuiltIn)}
        >
          <div>
            <h3>📖 Built-in Gestures Reference</h3>
            <p className="trainer-category-desc">
              ASL letters, phrases, and digits detected automatically
            </p>
          </div>
          <div className="trainer-category-toggle">
            <span className="gesture-count-badge">
              {builtInGestures.length}
            </span>
            <span
              className={`guide-header-icon ${showBuiltIn ? "expanded" : ""}`}
            >
              ▶
            </span>
          </div>
        </div>

        <div
          className={`trainer-category-content ${showBuiltIn ? "expanded" : ""}`}
        >
          <input
            type="text"
            className="trainer-search-input"
            placeholder="🔍 Search built-in gestures..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{ marginBottom: "0.75rem" }}
          />
          <div className="trainer-gesture-grid">
            {filteredBuiltIn.map((g, i) => (
              <div
                key={i}
                className="trainer-gesture-card"
                onClick={() => {
                  speakText(g.name.replace(/[^\w\s]/g, "").trim());
                  showToast(`"${g.name}" — try it in Live Interpreter!`);
                }}
              >
                <div className="gesture-card-info">
                  <h4>{g.name}</h4>
                  <p>{g.fingers}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ═══ Tips ═══ */}
      <div className="glass-card trainer-tips-card">
        <h3>💡 Tips for Custom Gestures</h3>
        <div className="tips-grid">
          <div className="tip-item">
            <span className="tip-icon">🖐️</span>
            <div>
              <strong>Hold Steady</strong>
              <p>
                Keep your hand still during recording. The system captures 30
                frames.
              </p>
            </div>
          </div>
          <div className="tip-item">
            <span className="tip-icon">💡</span>
            <div>
              <strong>Good Lighting</strong>
              <p>
                Use bright, even lighting so the camera can see your fingers
                clearly.
              </p>
            </div>
          </div>
          <div className="tip-item">
            <span className="tip-icon">🎯</span>
            <div>
              <strong>Unique Poses</strong>
              <p>
                Make your custom gestures distinct from built-in ones for best
                accuracy.
              </p>
            </div>
          </div>
          <div className="tip-item">
            <span className="tip-icon">💾</span>
            <div>
              <strong>Saved Locally</strong>
              <p>
                Custom gestures are stored in your browser. They persist across
                sessions.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default GestureTrainer;
