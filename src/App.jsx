import React, { useState, useEffect, useRef, useCallback } from "react";
import CameraView from "./components/CameraView";
import ControlPanel from "./components/ControlPanel";
import GestureTrainer from "./components/GestureTrainer";
import {
  initGestureEngine,
  detectGesture,
  drawLandmarks,
  isEngineReady,
} from "./gestureEngine";

function App() {
  const [mode, setMode] = useState("text"); // 'text' or 'calculator'
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [currentWord, setCurrentWord] = useState("");
  const [confidence, setConfidence] = useState(0);
  const [builtText, setBuiltText] = useState("");
  const [expression, setExpression] = useState("");
  const [toastMessage, setToastMessage] = useState("");

  // Engine & UI states
  const [activeTab, setActiveTab] = useState("interpreter"); // 'interpreter' | 'training'
  const [isCapturing, setIsCapturing] = useState(false);
  const [engineStatus, setEngineStatus] = useState("loading"); // 'loading' | 'ready' | 'error'
  const [currentLandmarks, setCurrentLandmarks] = useState(null);

  // Light/Dark Theme Setup
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem("theme");
    if (saved) return saved;
    const media = window.matchMedia("(prefers-color-scheme: light)");
    return media.matches ? "light" : "dark";
  });

  useEffect(() => {
    localStorage.setItem("theme", theme);
    if (theme === "light") {
      document.body.classList.add("light-theme");
    } else {
      document.body.classList.remove("light-theme");
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === "light" ? "dark" : "light"));
  };

  // Debounce state for gesture recognition
  const sameFrameCountRef = useRef(0);
  const lastWordRef = useRef("");

  // Initialize MediaPipe engine
  useEffect(() => {
    let cancelled = false;
    setEngineStatus("loading");

    initGestureEngine()
      .then(() => {
        if (!cancelled) {
          setEngineStatus("ready");
          console.log("✅ MediaPipe HandLandmarker ready!");
        }
      })
      .catch((err) => {
        console.error("Failed to initialize gesture engine:", err);
        if (!cancelled) {
          setEngineStatus("error");
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Wrap state in ref for stable access from frame loop
  const stateRef = useRef({ mode, builtText, expression, voiceEnabled });
  useEffect(() => {
    stateRef.current = { mode, builtText, expression, voiceEnabled };
  }, [mode, builtText, expression, voiceEnabled]);

  const handleRecognizedWord = (word) => {
    const {
      mode: currentMode,
      builtText: currentText,
      expression: currentExpr,
      voiceEnabled: currentVoice,
    } = stateRef.current;

    if (currentVoice) {
      speakText(word);
    }

    if (currentMode === "text") {
      setBuiltText((prev) => (prev ? prev + " " + word : word));
    } else {
      // Calculator mode
      if (word === "C") {
        setExpression("");
      } else if (word === "=") {
        try {
          const cleanExpr = currentExpr
            .replace(/X/gi, "*")
            .replace(/[^0-9+\-*/.]/g, "");
          const result = new Function("return " + cleanExpr)();
          setExpression(`${currentExpr} = ${result}`);
          if (currentVoice) speakText(`Result is ${result}`);
        } catch (e) {
          console.error("Invalid expression");
          setExpression("Error");
          if (currentVoice) speakText("Error");
        }
      } else {
        if (currentExpr.includes("=")) {
          setExpression(word);
        } else {
          setExpression((prev) => prev + word);
        }
      }
    }
  };

  const speakText = (text) => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      // Strip emojis from text so they aren't spoken out loud
      const textToSpeak = text.replace(
        /[\u{1F300}-\u{1F9FF}]|[\u{2600}-\u{26FF}]|[\u{2700}-\u{27BF}]/gu,
        '',
      ).trim();
      const utterance = new SpeechSynthesisUtterance(textToSpeak);
      utterance.rate = 1.0;
      window.speechSynthesis.speak(utterance);
    }
  };

  /**
   * Called by CameraView on each video frame.
   * Runs MediaPipe detection and classifies the gesture.
   */
  const handleFrame = useCallback(
    (video) => {
      if (!isCapturing || !isEngineReady()) return;

      const result = detectGesture(video);

      if (result && result.gesture) {
        setCurrentLandmarks(result.landmarks);

        // Clean gesture name (remove emojis for debounce matching)
        const cleanGesture = result.gesture
          .replace(/[\u{1F600}-\u{1F9FF}]/gu, "")
          .trim();
        setCurrentWord(result.gesture);
        setConfidence(result.confidence);

        if (cleanGesture === lastWordRef.current) {
          sameFrameCountRef.current++;
        } else {
          sameFrameCountRef.current = 0;
          lastWordRef.current = cleanGesture;
        }

        // Debounce: accept word after 15 consistent frames (~1.5s at 10fps)
        if (sameFrameCountRef.current > 15) {
          handleRecognizedWord(result.gesture);
          sameFrameCountRef.current = 0;
        }
      } else {
        setCurrentLandmarks(null);
        setCurrentWord("");
        setConfidence(0);
        sameFrameCountRef.current = 0;
        lastWordRef.current = "";
      }
    },
    [isCapturing],
  );

  const showToast = (message) => {
    setToastMessage(message);
    setTimeout(() => {
      setToastMessage("");
    }, 2500);
  };

  // Toggle start and stop
  const toggleCapturing = () => {
    setIsCapturing((prev) => {
      const next = !prev;
      if (!next) {
        setCurrentWord("");
        setConfidence(0);
        setCurrentLandmarks(null);
      }
      showToast(
        next ? "Interpreter active! Start signing." : "Interpreter paused.",
      );
      return next;
    });
  };

  // Generate reactive Mascot messages
  const mascot = (() => {
    if (engineStatus === "loading") {
      return {
        avatar: "🤖",
        title: "Signy is waking up...",
        text: "Loading MediaPipe AI model. This only takes a moment!",
      };
    }
    if (engineStatus === "error") {
      return {
        avatar: "⚠️",
        title: "Engine Error",
        text: "Failed to load the AI model. Please refresh the page and ensure you have internet access.",
      };
    }
    if (!isCapturing) {
      return {
        avatar: "⏸️",
        title: "Interpreter Paused",
        text: 'Click the green "Start Interpreter" button to begin detecting gestures!',
      };
    }
    if (currentWord) {
      return {
        avatar: "✨",
        title: "Signy detects a gesture!",
        text: `Awesome! I see "${currentWord}" with ${(confidence * 100).toFixed(0)}% confidence.`,
      };
    }
    if (mode === "calculator") {
      return {
        avatar: "🧮",
        title: "Calculator Mode Active",
        text: "Show digit gestures (1-5) or use the keypad. Hold steady for 1.5 seconds to register!",
      };
    }
    return {
      avatar: "👋",
      title: "Signy is Listening",
      text: 'Show a hand gesture to the camera. I detect ASL letters, digits, and phrases like "I Love You" 🤟!',
    };
  })();

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="header-title-area">
          <h1>
            <span className="title-gradient">SignSpeak AI</span>
            <span className="badge">v2.0</span>
          </h1>
          <p>Real-time translation of sign language to speech & text</p>
        </div>

        {/* Tab switcher */}
        <div className="tab-switcher">
          <button
            className={`tab-btn ${activeTab === "interpreter" ? "active" : ""}`}
            onClick={() => {
              setActiveTab("interpreter");
            }}
          >
            🎥 Live Interpreter
          </button>
          <button
            className={`tab-btn ${activeTab === "training" ? "active" : ""}`}
            onClick={() => {
              setActiveTab("training");
              setIsCapturing(false);
            }}
          >
            📖 Gesture Guide
          </button>
        </div>

        <button
          className="theme-toggle-btn"
          onClick={toggleTheme}
          title={`Switch to ${theme === "light" ? "Dark" : "Light"} Mode`}
          aria-label="Toggle Theme"
        >
          {theme === "light" ? "🌙" : "☀️"}
        </button>
      </header>

      <main className="main-content">
        {activeTab === "interpreter" ? (
          <>
            <div className="left-panel">
              <button
                className={`interpreter-toggle-btn ${isCapturing ? "active" : "paused"}`}
                onClick={toggleCapturing}
                disabled={engineStatus !== "ready"}
              >
                {engineStatus === "loading"
                  ? "⏳ Loading AI..."
                  : engineStatus === "error"
                    ? "❌ Engine Error"
                    : isCapturing
                      ? "🔴 Pause Interpreter"
                      : "🟢 Start Interpreter"}
              </button>

              <div className="glass-card camera-card">
                <CameraView
                  onFrame={handleFrame}
                  engineStatus={engineStatus}
                  isTranslating={!!currentWord}
                  isCapturing={isCapturing}
                  landmarks={currentLandmarks}
                />
              </div>

              <div className="glass-card prediction-box">
                <h3>Current Recognition</h3>
                <div className="prediction-content">
                  <span
                    className={`pred-word ${!currentWord ? "waiting" : ""}`}
                  >
                    {currentWord || "Waiting for gesture..."}
                  </span>
                  {confidence > 0 && (
                    <span className="pred-conf">
                      {(confidence * 100).toFixed(1)}%
                    </span>
                  )}
                </div>
                {isCapturing && currentWord && (
                  <div className="debounce-bar">
                    <div
                      className="debounce-fill"
                      style={{
                        width: `${Math.min(100, (sameFrameCountRef.current / 15) * 100)}%`,
                      }}
                    ></div>
                    <span className="debounce-label">
                      Hold steady to confirm...
                    </span>
                  </div>
                )}
              </div>

              <div className="mascot-container" style={{ cursor: "default" }}>
                <div className="mascot-avatar">{mascot.avatar}</div>
                <div className="mascot-bubble">
                  <h4>{mascot.title}</h4>
                  <p className="mascot-text">{mascot.text}</p>
                </div>
              </div>
            </div>

            <div className="right-panel">
              <ControlPanel
                mode={mode}
                setMode={setMode}
                voiceEnabled={voiceEnabled}
                setVoiceEnabled={setVoiceEnabled}
                builtText={builtText}
                setBuiltText={setBuiltText}
                expression={expression}
                setExpression={setExpression}
                currentWord={currentWord}
                speakText={speakText}
                showToast={showToast}
                engineStatus={engineStatus}
              />
            </div>
          </>
        ) : (
          <div style={{ gridColumn: "span 2" }}>
            <GestureTrainer speakText={speakText} showToast={showToast} />
          </div>
        )}
      </main>

      {/* Copy Toast Success Alert */}
      <div className={`toast-alert ${toastMessage ? "show" : ""}`}>
        <span>✅</span> {toastMessage}
      </div>
    </div>
  );
}

export default App;
