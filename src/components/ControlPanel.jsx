import React from 'react';

function ControlPanel({ 
  mode, setMode, 
  voiceEnabled, setVoiceEnabled, 
  builtText, setBuiltText, 
  expression, setExpression,
  currentWord, speakText
}) {
  
  const handleAddWord = () => {
    if (currentWord) {
      setBuiltText(prev => prev ? prev + " " + currentWord : currentWord);
      if (voiceEnabled) {
        speakText(currentWord);
      }
    }
  };

  const handleClearText = () => {
    setBuiltText('');
  };

  const handleClearExpr = () => {
    setExpression('');
  };

  return (
    <div className="control-panel">
      <div className="panel-header">
        <h2>Controls</h2>
        <label className="toggle-switch">
          <input 
            type="checkbox" 
            checked={voiceEnabled}
            onChange={(e) => setVoiceEnabled(e.target.checked)}
          />
          <span className="slider"></span>
          <span className="label-text">Voice Output</span>
        </label>
      </div>

      <div className="mode-selector">
        <button 
          className={`mode-btn ${mode === 'text' ? 'active' : ''}`}
          onClick={() => setMode('text')}
        >
          ✏️ Text Mode
        </button>
        <button 
          className={`mode-btn ${mode === 'calculator' ? 'active' : ''}`}
          onClick={() => setMode('calculator')}
        >
          🧮 Calculator Mode
        </button>
      </div>

      {mode === 'text' && (
        <div className="mode-content text-mode">
          <div className="actions">
            <button className="btn btn-primary" onClick={handleAddWord}>
              ➕ Add Word
            </button>
            <button className="btn btn-secondary" onClick={handleClearText}>
              🧹 Clear Sentence
            </button>
          </div>
          
          <div className="result-display">
            <span className="label">Current Sentence:</span>
            <div className="text-box">{builtText || "—"}</div>
          </div>
        </div>
      )}

      {mode === 'calculator' && (
        <div className="mode-content calc-mode">
          <p className="hint">
            Use gestures for digits (0-9) and operators (+, -, *, /, =, C).
          </p>
          <div className="actions">
            <button className="btn btn-secondary" onClick={handleClearExpr}>
              🧹 Clear Expression
            </button>
          </div>
          
          <div className="result-display">
            <span className="label">Current Expression:</span>
            <div className="text-box mono">{expression || "—"}</div>
          </div>
        </div>
      )}
    </div>
  );
}

export default ControlPanel;
