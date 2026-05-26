import React, { useState, useEffect, useRef, useCallback } from 'react';
import CameraView from './components/CameraView';
import ControlPanel from './components/ControlPanel';

function App() {
  const [mode, setMode] = useState('text'); // 'text' or 'calculator'
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [currentWord, setCurrentWord] = useState('');
  const [confidence, setConfidence] = useState(0);
  const [builtText, setBuiltText] = useState('');
  const [expression, setExpression] = useState('');
  
  // Ref for the websocket
  const ws = useRef(null);

  useEffect(() => {
    // Connect to WebSocket server
    ws.current = new WebSocket('ws://localhost:8000/ws/infer');
    
    ws.current.onopen = () => {
      console.log("WebSocket Connected");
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
      } else {
        setCurrentWord('');
        setConfidence(0);
        sameFrameCount = 0;
        lastWord = '';
      }
    };

    ws.current.onclose = () => {
      console.log("WebSocket Disconnected");
    };

    return () => {
      if (ws.current) ws.current.close();
    };
  }, []); // Run only once on mount, stateRef handles current state

  // Wrap the logic in a ref if you want to avoid recreating ws connection,
  // but for simplicity, we let the hook depend on state. 
  // Better approach: use a ref for state inside the socket message handler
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
      // In text mode, we append to text
      // In original logic, there was a risk of repeating constantly if gesture is held.
      // We will rely on user clicking "Add" or just auto append with a timeout.
      // For this web version, we let the ControlPanel handle appending manually,
      // but if we want it auto like OpenCV:
      setBuiltText((prev) => prev ? prev + " " + word : word);
    } else {
      // Calculator mode
      if (word === 'C') {
        setExpression('');
      } else if (word === '=') {
        try {
          const result = new Function('return ' + currentExpr.replace('X', '*'))(); // Basic eval
          setExpression(`${currentExpr} = ${result}`);
          if (currentVoice) speakText(`The result is ${result}`);
        } catch (e) {
          console.error("Invalid expression");
        }
      } else {
        setExpression((prev) => prev + word);
      }
    }
  };

  const speakText = (text) => {
    if ('speechSynthesis' in window) {
      // Cancel previous to avoid lag
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.0;
      window.speechSynthesis.speak(utterance);
    }
  };

  const handleFrame = useCallback((base64Image) => {
    if (ws.current && ws.current.readyState === WebSocket.OPEN) {
      ws.current.send(base64Image);
    }
  }, []);

  return (
    <div className="app-container">
      <header className="app-header">
        <h1>SignSpeak AI <span className="badge">Web</span></h1>
        <p>Real-time gesture recognition to text and speech</p>
      </header>
      
      <main className="main-content">
        <div className="left-panel">
          <CameraView onFrame={handleFrame} />
          
          <div className="prediction-box">
            <h3>Current Prediction</h3>
            <div className="prediction-content">
              <span className="pred-word">{currentWord || "Waiting for gesture..."}</span>
              {confidence > 0 && <span className="pred-conf">{(confidence * 100).toFixed(1)}%</span>}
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
          />
        </div>
      </main>
    </div>
  );
}

export default App;
