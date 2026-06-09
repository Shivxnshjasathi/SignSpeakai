import React, { useState } from "react";

function ControlPanel({
  mode,
  setMode,
  voiceEnabled,
  setVoiceEnabled,
  builtText,
  setBuiltText,
  expression,
  setExpression,
  currentWord,
  speakText,
  showToast,
  engineStatus,
}) {
  const [guideExpanded, setGuideExpanded] = useState(false);

  const handleAddWord = () => {
    if (currentWord) {
      setBuiltText((prev) => (prev ? prev + " " + currentWord : currentWord));
      if (voiceEnabled) {
        speakText(currentWord);
      }
      showToast(`Added "${currentWord}"`);
    } else {
      showToast("No active prediction to add!");
    }
  };

  const handleClearText = () => {
    if (builtText) {
      setBuiltText("");
      showToast("Cleared sentence");
    }
  };

  const handleClearExpr = () => {
    if (expression) {
      setExpression("");
      showToast("Cleared expression");
    }
  };

  const handleDeleteLastWord = () => {
    setBuiltText((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return "";
      const words = trimmed.split(/\s+/);
      if (words.length <= 1) {
        showToast("Sentence cleared");
        return "";
      }
      words.pop();
      showToast("Removed last word");
      return words.join(" ");
    });
  };

  const handleCopyText = () => {
    if (builtText) {
      navigator.clipboard.writeText(builtText);
      showToast("Copied to clipboard!");
    } else {
      showToast("Nothing to copy!");
    }
  };

  const handleSpeakSentence = () => {
    if (builtText) {
      speakText(builtText);
    } else {
      showToast("Sentence is empty!");
    }
  };

  const handleKeypadClick = (val) => {
    if (val === "C") {
      setExpression("");
    } else if (val === "=") {
      try {
        const cleanExpr = expression
          .replace(/X/gi, "*")
          .replace(/[^0-9+\-*/.]/g, "");
        const result = new Function("return " + cleanExpr)();
        setExpression(`${expression} = ${result}`);
        if (voiceEnabled) speakText(`Result is ${result}`);
      } catch (e) {
        setExpression("Error");
        if (voiceEnabled) speakText("Error");
      }
    } else {
      if (expression.includes("=")) {
        setExpression(val);
      } else {
        setExpression((prev) => prev + val);
      }
    }
  };

  return (
    <div className="glass-card control-panel">
      <div className="panel-header">
        <h2>Controls</h2>
        <label
          className="toggle-switch"
          title="Speak predicted words out loud automatically"
        >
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
          className={`mode-btn ${mode === "text" ? "active" : ""}`}
          onClick={() => setMode("text")}
        >
          ✏️ Text Mode
        </button>
        <button
          className={`mode-btn ${mode === "calculator" ? "active" : ""}`}
          onClick={() => setMode("calculator")}
        >
          🧮 Calculator Mode
        </button>
      </div>

      {mode === "text" && (
        <div className="mode-content text-mode">
          <div className="actions">
            <button className="btn btn-primary" onClick={handleAddWord}>
              ➕ Add Word
            </button>
            <button
              className="btn btn-secondary"
              onClick={handleDeleteLastWord}
              disabled={!builtText}
            >
              ⬅️ Backspace
            </button>
            <button
              className="btn btn-danger"
              onClick={handleClearText}
              disabled={!builtText}
            >
              🧹 Clear All
            </button>
          </div>

          <div className="result-display">
            <div className="result-display-header">
              <span className="label">Current Sentence:</span>
              {builtText && (
                <div style={{ display: "flex", gap: "0.25rem" }}>
                  <button
                    className="mini-copy-btn"
                    onClick={handleSpeakSentence}
                    title="Speak entire sentence"
                  >
                    🔊 Speak
                  </button>
                  <button
                    className="mini-copy-btn"
                    onClick={handleCopyText}
                    title="Copy sentence to clipboard"
                  >
                    📋 Copy
                  </button>
                </div>
              )}
            </div>
            <div className="text-box">{builtText}</div>
          </div>
        </div>
      )}

      {mode === "calculator" && (
        <div className="mode-content calc-mode">
          <div className="actions">
            <button
              className="btn btn-danger"
              onClick={handleClearExpr}
              disabled={!expression}
            >
              🧹 Clear Expression
            </button>
          </div>

          {/* Virtual calculator keypad for ease of use */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(4, 1fr)",
              gap: "0.5rem",
              marginTop: "0.25rem",
            }}
          >
            {["7", "8", "9", "/"].map((char) => (
              <button
                key={char}
                className="btn btn-secondary"
                style={{ padding: "0.5rem", minWidth: "auto" }}
                onClick={() => handleKeypadClick(char)}
              >
                {char}
              </button>
            ))}
            {["4", "5", "6", "X"].map((char) => (
              <button
                key={char}
                className="btn btn-secondary"
                style={{ padding: "0.5rem", minWidth: "auto" }}
                onClick={() => handleKeypadClick(char)}
              >
                {char}
              </button>
            ))}
            {["1", "2", "3", "-"].map((char) => (
              <button
                key={char}
                className="btn btn-secondary"
                style={{ padding: "0.5rem", minWidth: "auto" }}
                onClick={() => handleKeypadClick(char)}
              >
                {char}
              </button>
            ))}
            {["0", "C", "=", "+"].map((char) => (
              <button
                key={char}
                className={`btn ${char === "=" ? "btn-primary" : char === "C" ? "btn-danger" : "btn-secondary"}`}
                style={{ padding: "0.5rem", minWidth: "auto" }}
                onClick={() => handleKeypadClick(char)}
              >
                {char}
              </button>
            ))}
          </div>

          <div className="result-display">
            <span className="label">Current Expression:</span>
            <div className="text-box mono">{expression}</div>
          </div>
        </div>
      )}

      {/* Collapsible Gesture Cheat Sheet Drawer */}
      <div
        className="glass-card gesture-guide-card"
        style={{ marginTop: "auto", background: "rgba(0, 0, 0, 0.15)" }}
      >
        <div
          className="guide-header"
          onClick={() => setGuideExpanded(!guideExpanded)}
        >
          <h3>📖 Gesture Guide</h3>
          <span
            className={`guide-header-icon ${guideExpanded ? "expanded" : ""}`}
          >
            ▶
          </span>
        </div>

        <div className={`guide-content ${guideExpanded ? "expanded" : ""}`}>
          <div className="guide-section">
            <h4>Common Phrases</h4>
            <div className="guide-grid">
              <div className="guide-item">
                👋 <span>Hello</span>
              </div>
              <div className="guide-item">
                🤟 <span>I Love You</span>
              </div>
              <div className="guide-item">
                👍 <span>Like</span>
              </div>
              <div className="guide-item">
                ✌️ <span>Peace</span>
              </div>
              <div className="guide-item">
                👌 <span>OK</span>
              </div>
              <div className="guide-item">
                🤘 <span>Rock On</span>
              </div>
              <div className="guide-item">
                ✊ <span>Fist</span>
              </div>
              <div className="guide-item">
                🖐️ <span>Five/Hello</span>
              </div>
            </div>
          </div>

          <div className="guide-section">
            <h4>Supported Letters</h4>
            <div className="guide-grid">
              {[
                "A",
                "B",
                "C",
                "D",
                "E",
                "F",
                "G",
                "H",
                "I",
                "K",
                "L",
                "O",
                "R",
                "U",
                "V",
                "W",
                "X",
                "Y",
              ].map((char) => (
                <div key={char} className="guide-item">
                  {char}
                </div>
              ))}
            </div>
          </div>

          <div className="guide-section">
            <h4>Supported Digits</h4>
            <div className="guide-grid">
              {["1", "2", "3", "4", "5"].map((digit) => (
                <div key={digit} className="guide-item">
                  {digit}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default ControlPanel;
