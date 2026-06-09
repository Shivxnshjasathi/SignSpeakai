import React, { useState } from 'react';

const gestureCategories = [
  {
    title: '🖐️ Common Phrases',
    description: 'These gestures are detected based on finger positions and palm orientation.',
    gestures: [
      { name: 'Hello 👋', fingers: 'All 5 fingers extended, palm facing camera', emoji: '👋', difficulty: 'Easy' },
      { name: 'I Love You 🤟', fingers: 'Thumb + Index + Pinky extended, Middle + Ring curled', emoji: '🤟', difficulty: 'Easy' },
      { name: 'Like 👍', fingers: 'Only thumb up, all fingers curled', emoji: '👍', difficulty: 'Easy' },
      { name: 'Peace ✌️', fingers: 'Index + Middle extended & spread, others curled', emoji: '✌️', difficulty: 'Easy' },
      { name: 'OK 👌', fingers: 'Thumb + Index tips touching, others extended', emoji: '👌', difficulty: 'Medium' },
      { name: 'Rock On 🤘', fingers: 'Index + Pinky extended, Middle + Ring curled', emoji: '🤘', difficulty: 'Easy' },
      { name: 'Fist ✊', fingers: 'All fingers curled into a fist', emoji: '✊', difficulty: 'Easy' },
    ]
  },
  {
    title: '🔤 ASL Letters',
    description: 'American Sign Language fingerspelling — hold steady for 1.5 seconds to register.',
    gestures: [
      { name: 'A', fingers: 'Fist with thumb alongside (not tucked)', emoji: '🅰️', difficulty: 'Easy' },
      { name: 'B', fingers: 'Four fingers extended together, thumb curled', emoji: '🅱️', difficulty: 'Easy' },
      { name: 'C', fingers: 'Hand curved in a C shape', emoji: '©️', difficulty: 'Medium' },
      { name: 'D', fingers: 'Index extended, thumb+middle touching to form circle', emoji: '🇩', difficulty: 'Medium' },
      { name: 'E', fingers: 'All fingers curled, thumb tucked', emoji: '📧', difficulty: 'Easy' },
      { name: 'F', fingers: 'Same as OK — thumb+index touching, others extended', emoji: '🇫', difficulty: 'Medium' },
      { name: 'G', fingers: 'Index pointing sideways, thumb parallel', emoji: '🇬', difficulty: 'Medium' },
      { name: 'H', fingers: 'Index + Middle extended sideways together', emoji: '🇭', difficulty: 'Medium' },
      { name: 'I', fingers: 'Only pinky extended', emoji: '🇮', difficulty: 'Easy' },
      { name: 'K', fingers: 'Index + Middle extended & spread, thumb between', emoji: '🇰', difficulty: 'Hard' },
      { name: 'L', fingers: 'Thumb + Index at right angle (L shape)', emoji: '🇱', difficulty: 'Easy' },
      { name: 'O', fingers: 'All fingers curved to form circle with thumb', emoji: '🅾️', difficulty: 'Medium' },
      { name: 'R', fingers: 'Index + Middle crossed', emoji: '🇷', difficulty: 'Hard' },
      { name: 'U', fingers: 'Index + Middle extended together (not spread)', emoji: '🇺', difficulty: 'Easy' },
      { name: 'V', fingers: 'Index + Middle extended & spread (V sign)', emoji: '🇻', difficulty: 'Easy' },
      { name: 'W', fingers: 'Index + Middle + Ring extended, others curled', emoji: '🇼', difficulty: 'Easy' },
      { name: 'X', fingers: 'Index finger hooked/partially bent', emoji: '✖️', difficulty: 'Medium' },
      { name: 'Y', fingers: 'Thumb + Pinky extended, others curled (hang loose)', emoji: '🇾', difficulty: 'Easy' },
    ]
  },
  {
    title: '🔢 Digits',
    description: 'Number gestures from 1 to 5, detected by finger count.',
    gestures: [
      { name: '1', fingers: 'Only index finger extended', emoji: '1️⃣', difficulty: 'Easy' },
      { name: '2', fingers: 'Index + Middle extended (same as V)', emoji: '2️⃣', difficulty: 'Easy' },
      { name: '3', fingers: 'Thumb + Index + Middle extended', emoji: '3️⃣', difficulty: 'Easy' },
      { name: '4', fingers: 'All fingers except thumb extended', emoji: '4️⃣', difficulty: 'Easy' },
      { name: '5', fingers: 'All five fingers extended (open hand)', emoji: '5️⃣', difficulty: 'Easy' },
    ]
  }
];

const difficultyColors = {
  'Easy': '#34d399',
  'Medium': '#fbbf24',
  'Hard': '#f87171'
};

function GestureTrainer({ speakText, showToast }) {
  const [expandedCategory, setExpandedCategory] = useState(0);
  const [searchTerm, setSearchTerm] = useState('');

  const filteredCategories = gestureCategories.map(cat => ({
    ...cat,
    gestures: cat.gestures.filter(g =>
      g.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      g.fingers.toLowerCase().includes(searchTerm.toLowerCase())
    )
  })).filter(cat => cat.gestures.length > 0);

  return (
    <div className="gesture-trainer-container">
      
      {/* Hero section */}
      <div className="glass-card trainer-hero">
        <div className="trainer-hero-content">
          <h2>📖 Gesture Reference Guide</h2>
          <p>
            Learn the hand signs that SignSpeak AI can detect. Each gesture is recognized 
            using <strong>MediaPipe hand tracking</strong> — no external hardware needed!
          </p>
          <div className="trainer-stats">
            <div className="stat-item">
              <span className="stat-number">{gestureCategories.reduce((a, c) => a + c.gestures.length, 0)}</span>
              <span className="stat-label">Total Gestures</span>
            </div>
            <div className="stat-item">
              <span className="stat-number">18</span>
              <span className="stat-label">ASL Letters</span>
            </div>
            <div className="stat-item">
              <span className="stat-number">7</span>
              <span className="stat-label">Phrases</span>
            </div>
            <div className="stat-item">
              <span className="stat-number">5</span>
              <span className="stat-label">Digits</span>
            </div>
          </div>
        </div>
      </div>

      {/* Search */}
      <div className="trainer-search-bar">
        <input
          type="text"
          placeholder="🔍 Search gestures (e.g. 'thumb', 'peace', 'L')..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="trainer-search-input"
        />
      </div>

      {/* Gesture Categories */}
      <div className="trainer-categories">
        {filteredCategories.map((category, catIndex) => (
          <div key={catIndex} className="glass-card trainer-category-card">
            <div 
              className="trainer-category-header" 
              onClick={() => setExpandedCategory(expandedCategory === catIndex ? -1 : catIndex)}
            >
              <div>
                <h3>{category.title}</h3>
                <p className="trainer-category-desc">{category.description}</p>
              </div>
              <div className="trainer-category-toggle">
                <span className="gesture-count-badge">{category.gestures.length}</span>
                <span className={`guide-header-icon ${expandedCategory === catIndex ? 'expanded' : ''}`}>▶</span>
              </div>
            </div>

            <div className={`trainer-category-content ${expandedCategory === catIndex ? 'expanded' : ''}`}>
              <div className="trainer-gesture-grid">
                {category.gestures.map((gesture, gIndex) => (
                  <div 
                    key={gIndex} 
                    className="trainer-gesture-card"
                    onClick={() => {
                      speakText(gesture.name.replace(/[^\w\s]/g, '').trim());
                      showToast(`"${gesture.name}" — try it in the Live Interpreter!`);
                    }}
                  >
                    <div className="gesture-card-emoji">{gesture.emoji}</div>
                    <div className="gesture-card-info">
                      <h4>{gesture.name}</h4>
                      <p>{gesture.fingers}</p>
                      <span 
                        className="difficulty-badge" 
                        style={{ background: difficultyColors[gesture.difficulty] + '25', color: difficultyColors[gesture.difficulty] }}
                      >
                        {gesture.difficulty}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Tips card */}
      <div className="glass-card trainer-tips-card">
        <h3>💡 Tips for Better Detection</h3>
        <div className="tips-grid">
          <div className="tip-item">
            <span className="tip-icon">💡</span>
            <div>
              <strong>Good Lighting</strong>
              <p>Ensure your hand is well-lit. Avoid backlighting.</p>
            </div>
          </div>
          <div className="tip-item">
            <span className="tip-icon">🖐️</span>
            <div>
              <strong>Clear Background</strong>
              <p>Use a plain background for best tracking accuracy.</p>
            </div>
          </div>
          <div className="tip-item">
            <span className="tip-icon">⏱️</span>
            <div>
              <strong>Hold Steady</strong>
              <p>Hold each gesture for ~1.5 seconds to confirm detection.</p>
            </div>
          </div>
          <div className="tip-item">
            <span className="tip-icon">📏</span>
            <div>
              <strong>Proper Distance</strong>
              <p>Keep your hand 30–60cm from the camera for optimal detection.</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default GestureTrainer;
