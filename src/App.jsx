import React, { useState, useEffect, useRef, useCallback } from 'react';
import CameraView from './components/CameraView';
import ControlPanel from './components/ControlPanel';
import GestureTrainer from './components/GestureTrainer';

function App() {
  const [mode, setMode] = useState('text'); // 'text' or 'calculator'
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [currentWord, setCurrentWord] = useState('');
  const [confidence, setConfidence] = useState(0);
  const [builtText, setBuiltText] = useState('');
  const [expression, setExpression] = useState('');
  const [wsState, setWsState] = useState('connecting'); // 'connecting' | 'connected' | 'disconnected'
  const [toastMessage, setToastMessage] = useState('');

  // New Usability & Calibration States
  const [activeTab, setActiveTab] = useState('interpreter'); // 'interpreter' | 'training'
  const [isCapturing, setIsCapturing] = useState(false); // Default to false (Start Interpreter via button click)
  const [roi, setRoi] = useState({ x: 300, y: 100, w: 300, h: 300 }); // Dynamic ROI
  const [threshImg, setThreshImg] = useState(null); // B&W hand mask image

  // Light/Dark Theme Setup
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem('theme');
    if (saved) return saved;
    const media = window.matchMedia('(prefers-color-scheme: light)');
    return media.matches ? 'light' : 'dark';
  });

  useEffect(() => {
    localStorage.setItem('theme', theme);
    if (theme === 'light') {
      document.body.classList.add('light-theme');
    } else {
      document.body.classList.remove('light-theme');
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  // Ref for the websocket
  const ws = useRef(null);
  const reconnectTimeoutRef = useRef(null);

  const connectWebSocket = useCallback(() => {
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
    }
    setWsState('connecting');
    if (ws.current) {
      try {
        ws.current.close();
      } catch (e) {
        console.error(e);
      }
    }

    // Connect to WebSocket server
    ws.current = new WebSocket('ws://localhost:8000/ws/infer');

    ws.current.onopen = () => {
      console.log("WebSocket Connected");
      setWsState('connected');
    };

    let sameFrameCount = 0;
    let lastWord = '';

    ws.current.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.status === 'success' && data.word) {
        setCurrentWord(data.word);
        setConfidence(data.confidence);

        if (data.word === lastWord) {
          sameFrameCount++;
        } else {
          sameFrameCount = 0;
          lastWord = data.word;
        }

        // Debounce: accept word after 10 consistent frames
        if (sameFrameCount > 10) {
          handleRecognizedWord(data.word);
          sameFrameCount = 0; // reset
        }
      } else if (data.status === 'unrecognized') {
        setCurrentWord('Not a Word ⚠️');
        setConfidence(data.confidence);
        sameFrameCount = 0;
        lastWord = '';
      } else {
        setCurrentWord('');
        setConfidence(0);
        sameFrameCount = 0;
        lastWord = '';
      }

      // Capture thresholded mask from backend
      if (data.thresh_img) {
        setThreshImg(data.thresh_img);
      }
      // Capture dynamic auto-tracked ROI coordinates
      if (data.roi) {
        setRoi(data.roi);
      }
    };

    ws.current.onerror = (err) => {
      console.error("WebSocket Error:", err);
      setWsState('disconnected');
    };

    ws.current.onclose = () => {
      console.log("WebSocket Disconnected");
      setWsState('disconnected');
      // Auto-reconnect after 5 seconds
      reconnectTimeoutRef.current = setTimeout(() => {
        console.log("Attempting WebSocket auto-reconnection...");
        connectWebSocket();
      }, 5000);
    };
  }, []);

  useEffect(() => {
    connectWebSocket();
    return () => {
      if (ws.current) ws.current.close();
      if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
    };
  }, [connectWebSocket]);

  // Wrap the logic in a ref to avoid recreating ws connection,
  // while keeping state inside the socket message handler
  const stateRef = useRef({ mode, builtText, expression, voiceEnabled });
  useEffect(() => {
    stateRef.current = { mode, builtText, expression, voiceEnabled };
  }, [mode, builtText, expression, voiceEnabled]);

  const handleRecognizedWord = (word) => {
    const { mode: currentMode, builtText: currentText, expression: currentExpr, voiceEnabled: currentVoice } = stateRef.current;

    if (currentVoice) {
      speakText(word);
    }

    if (currentMode === 'text') {
      setBuiltText((prev) => (prev ? prev + ' ' + word : word));
    } else {
      // Calculator mode
      if (word === 'C') {
        setExpression('');
      } else if (word === '=') {
        try {
          // Normalize expression and evaluate safely
          const cleanExpr = currentExpr.replace(/X/gi, '*').replace(/[^0-9+\-*/.]/g, '');
          const result = new Function('return ' + cleanExpr)();
          setExpression(`${currentExpr} = ${result}`);
          if (currentVoice) speakText(`Result is ${result}`);
        } catch (e) {
          console.error("Invalid expression");
          setExpression('Error');
          if (currentVoice) speakText('Error');
        }
      } else {
        // Prevent appending after evaluation shows result (= in expression)
        if (currentExpr.includes('=')) {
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
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.0;
      window.speechSynthesis.speak(utterance);
    }
  };

  const handleFrame = useCallback((base64Image) => {
    // Only send frames if the interpreter is actively turned ON by the user
    if (isCapturing && ws.current && ws.current.readyState === WebSocket.OPEN) {
      ws.current.send(base64Image);
    }
  }, [isCapturing]);

  const showToast = (message) => {
    setToastMessage(message);
    setTimeout(() => {
      setToastMessage('');
    }, 2500);
  };

  // Toggle start and stop
  const toggleCapturing = () => {
    setIsCapturing((prev) => {
      const next = !prev;
      if (!next) {
        setCurrentWord('');
        setConfidence(0);
        setThreshImg(null);
      }
      showToast(next ? "Interpreter active! Start signing." : "Interpreter paused.");
      return next;
    });
  };

  // Generate reactive Mascot messages
  const mascot = (() => {
    if (wsState === 'connecting') {
      return {
        avatar: '🤖',
        title: 'Signy is waking up...',
        text: 'Waking up the neural channels. Get your hands ready!'
      };
    }
    if (wsState === 'disconnected') {
      return {
        avatar: '🔌',
        title: 'Signy is offline',
        text: 'Oh no! The python server is asleep. Start "python Code/server.py" and click the status dot to reconnect!'
      };
    }
    if (!isCapturing) {
      return {
        avatar: '⏸️',
        title: 'Interpreter Paused',
        text: 'Interpreter is asleep. Click the green "Start Interpreter" button to wake me up!'
      };
    }
    if (currentWord) {
      return {
        avatar: '✨',
        title: 'Signy detects a gesture!',
        text: `Awesome! I see "${currentWord}" with ${(confidence * 100).toFixed(0)}% confidence.`
      };
    }
    if (mode === 'calculator') {
      return {
        avatar: '🧮',
        title: 'Calculator Mode Active',
        text: 'Show digits (0-9) or operators (+, -, X, /, =, C) inside the ROI. I will compute it!'
      };
    }
    return {
      avatar: '👋',
      title: 'Signy is Listening',
      text: 'Show a gesture in the dynamic dashed ROI box. I translate letters, numbers, and phrases!'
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
            className={`tab-btn ${activeTab === 'interpreter' ? 'active' : ''}`} 
            onClick={() => {
              setActiveTab('interpreter');
            }}
          >
            🎥 Live Interpreter
          </button>
          <button 
            className={`tab-btn ${activeTab === 'training' ? 'active' : ''}`} 
            onClick={() => {
              setActiveTab('training');
              setIsCapturing(false);
            }}
          >
            🎓 Train AI Model
          </button>
        </div>

        <button 
          className="theme-toggle-btn" 
          onClick={toggleTheme}
          title={`Switch to ${theme === 'light' ? 'Dark' : 'Light'} Mode`}
          aria-label="Toggle Theme"
        >
          {theme === 'light' ? '🌙' : '☀️'}
        </button>
      </header>

      <main className="main-content">
        {activeTab === 'interpreter' ? (
          <>
            <div className="left-panel">
              <button 
                className={`interpreter-toggle-btn ${isCapturing ? 'active' : 'paused'}`}
                onClick={toggleCapturing}
              >
                {isCapturing ? '🔴 Pause Interpreter' : '🟢 Start Interpreter'}
              </button>

              <div className="glass-card camera-card">
                <CameraView 
                  onFrame={handleFrame} 
                  wsState={wsState} 
                  onReconnect={connectWebSocket} 
                  isTranslating={!!currentWord}
                  isCapturing={isCapturing}
                  roi={roi}
                />
              </div>

              {/* Real-time AI binary mask viewer ("capture hand image") */}
              {isCapturing && threshImg && (
                <div className="glass-card mask-preview-card">
                  <h4>🔬 AI Viewfinder (Hand Mask)</h4>
                  <div className="mask-image-container">
                    <img src={threshImg} alt="AI Mask" className="mask-image" />
                  </div>
                </div>
              )}

              <div className="glass-card prediction-box">
                <h3>Current Recognition</h3>
                <div className="prediction-content">
                  <span className={`pred-word ${currentWord === 'Not a Word ⚠️' ? 'waiting' : !currentWord ? 'waiting' : ''}`} style={{ color: currentWord === 'Not a Word ⚠️' ? 'var(--accent-danger)' : '' }}>
                    {currentWord || "Waiting for gesture..."}
                  </span>
                  {confidence > 0 && <span className="pred-conf">{(confidence * 100).toFixed(1)}%</span>}
                </div>
              </div>

              <div className="mascot-container" onClick={wsState === 'disconnected' ? connectWebSocket : undefined} style={{ cursor: wsState === 'disconnected' ? 'pointer' : 'default' }}>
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
                wsState={wsState}
                onReconnect={connectWebSocket}
              />
            </div>
          </>
        ) : (
          <div style={{ gridColumn: 'span 2' }}>
            <GestureTrainer speakText={speakText} showToast={showToast} />
          </div>
        )}
      </main>

      {/* Copy Toast Success Alert */}
      <div className={`toast-alert ${toastMessage ? 'show' : ''}`}>
        <span>✅</span> {toastMessage}
      </div>
    </div>
  );
}

export default App;
