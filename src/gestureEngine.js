/**
 * gestureEngine.js
 * Browser-based ASL gesture recognition using MediaPipe HandLandmarker.
 * Detects hand landmarks and classifies hand poses into ASL letters,
 * digits, and common phrases.
 */

import { HandLandmarker, FilesetResolver, DrawingUtils } from '@mediapipe/tasks-vision';

let handLandmarker = null;
let drawingUtils = null;
let lastVideoTime = -1;

// ─── MediaPipe Hand Landmark indices ───
const WRIST = 0;
const THUMB_CMC = 1, THUMB_MCP = 2, THUMB_IP = 3, THUMB_TIP = 4;
const INDEX_MCP = 5, INDEX_PIP = 6, INDEX_DIP = 7, INDEX_TIP = 8;
const MIDDLE_MCP = 9, MIDDLE_PIP = 10, MIDDLE_DIP = 11, MIDDLE_TIP = 12;
const RING_MCP = 13, RING_PIP = 14, RING_DIP = 15, RING_TIP = 16;
const PINKY_MCP = 17, PINKY_PIP = 18, PINKY_DIP = 19, PINKY_TIP = 20;

/**
 * Initialize the MediaPipe HandLandmarker engine.
 * Downloads WASM + model from CDN on first call.
 */
export async function initGestureEngine() {
  const vision = await FilesetResolver.forVisionTasks(
    'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm'
  );

  handLandmarker = await HandLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
      delegate: 'GPU'
    },
    runningMode: 'VIDEO',
    numHands: 1,
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5
  });

  return true;
}

/**
 * Detect gesture from a video element.
 * @param {HTMLVideoElement} video
 * @returns {{ gesture: string, confidence: number, landmarks: Array, handedness: string } | null}
 */
export function detectGesture(video) {
  if (!handLandmarker || !video || video.readyState < 2) return null;

  const now = performance.now();
  if (video.currentTime === lastVideoTime) return null;
  lastVideoTime = video.currentTime;

  const results = handLandmarker.detectForVideo(video, now);

  if (!results.landmarks || results.landmarks.length === 0) {
    return null;
  }

  const landmarks = results.landmarks[0];
  const handedness = results.handednesses?.[0]?.[0]?.categoryName || 'Right';

  // Classify the hand pose
  const { gesture, confidence } = classifyASL(landmarks, handedness);

  return { gesture, confidence, landmarks, handedness };
}

/**
 * Draw hand landmarks + connections on a canvas overlay.
 */
export function drawLandmarks(canvasCtx, landmarks, canvas) {
  if (!landmarks || !canvasCtx) return;

  canvasCtx.clearRect(0, 0, canvas.width, canvas.height);
  canvasCtx.save();

  // Draw connections
  const connections = HandLandmarker.HAND_CONNECTIONS;
  for (const conn of connections) {
    const from = landmarks[conn.start];
    const to = landmarks[conn.end];
    canvasCtx.beginPath();
    canvasCtx.moveTo(from.x * canvas.width, from.y * canvas.height);
    canvasCtx.lineTo(to.x * canvas.width, to.y * canvas.height);
    canvasCtx.strokeStyle = 'rgba(120, 200, 255, 0.7)';
    canvasCtx.lineWidth = 3;
    canvasCtx.stroke();
  }

  // Draw landmark points
  for (let i = 0; i < landmarks.length; i++) {
    const lm = landmarks[i];
    const x = lm.x * canvas.width;
    const y = lm.y * canvas.height;

    // Color code by finger
    let color = '#ffffff';
    if (i <= 4) color = '#ff6b9d';       // Thumb — pink
    else if (i <= 8) color = '#c084fc';   // Index — purple
    else if (i <= 12) color = '#60a5fa';  // Middle — blue
    else if (i <= 16) color = '#34d399';  // Ring — green
    else color = '#fbbf24';               // Pinky — yellow

    // Glow effect
    canvasCtx.beginPath();
    canvasCtx.arc(x, y, 7, 0, 2 * Math.PI);
    canvasCtx.fillStyle = color + '40';
    canvasCtx.fill();

    // Core dot
    canvasCtx.beginPath();
    canvasCtx.arc(x, y, 4, 0, 2 * Math.PI);
    canvasCtx.fillStyle = color;
    canvasCtx.fill();
    canvasCtx.strokeStyle = '#00000060';
    canvasCtx.lineWidth = 1;
    canvasCtx.stroke();
  }

  canvasCtx.restore();
}

// ═══════════════════════════════════════════
//  ASL Classification from Landmarks
// ═══════════════════════════════════════════

function dist(a, b) {
  return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2 + ((a.z || 0) - (b.z || 0)) ** 2);
}

function dist2D(a, b) {
  return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
}

function angleBetween(a, b, c) {
  const ab = { x: a.x - b.x, y: a.y - b.y, z: (a.z || 0) - (b.z || 0) };
  const cb = { x: c.x - b.x, y: c.y - b.y, z: (c.z || 0) - (b.z || 0) };
  const dot = ab.x * cb.x + ab.y * cb.y + ab.z * cb.z;
  const magAB = Math.sqrt(ab.x ** 2 + ab.y ** 2 + ab.z ** 2);
  const magCB = Math.sqrt(cb.x ** 2 + cb.y ** 2 + cb.z ** 2);
  if (magAB === 0 || magCB === 0) return 0;
  const cosAngle = Math.max(-1, Math.min(1, dot / (magAB * magCB)));
  return Math.acos(cosAngle) * (180 / Math.PI);
}

/**
 * Check if a finger is extended based on its landmarks.
 * Uses angle at PIP joint — extended if angle > 160°
 */
function isFingerExtended(lm, mcp, pip, dip, tip) {
  const angle = angleBetween(lm[mcp], lm[pip], lm[tip]);
  return angle > 150;
}

/**
 * Check if thumb is extended (uses different geometry since thumb bends differently)
 */
function isThumbExtended(lm, handedness) {
  // Thumb is extended if tip is far from index MCP laterally
  const thumbTip = lm[THUMB_TIP];
  const thumbIP = lm[THUMB_IP];
  const thumbMCP = lm[THUMB_MCP];
  const indexMCP = lm[INDEX_MCP];

  // Angle-based check
  const angle = angleBetween(lm[THUMB_CMC], lm[THUMB_MCP], lm[THUMB_TIP]);
  if (angle > 140) return true;

  // Distance-based: thumb tip should be far from palm center
  const palmCenter = {
    x: (lm[WRIST].x + lm[MIDDLE_MCP].x) / 2,
    y: (lm[WRIST].y + lm[MIDDLE_MCP].y) / 2,
  };
  const thumbDist = dist2D(thumbTip, palmCenter);
  const refDist = dist2D(lm[WRIST], lm[MIDDLE_MCP]);

  return thumbDist > refDist * 0.7;
}

/**
 * Check if finger is curled tightly (tip near MCP or palm)
 */
function isFingerCurled(lm, mcp, pip, dip, tip) {
  const angle = angleBetween(lm[mcp], lm[pip], lm[tip]);
  return angle < 100;
}

/**
 * Get finger states array: [thumb, index, middle, ring, pinky]
 * Each: true = extended, false = curled
 */
function getFingerStates(lm, handedness) {
  return [
    isThumbExtended(lm, handedness),
    isFingerExtended(lm, INDEX_MCP, INDEX_PIP, INDEX_DIP, INDEX_TIP),
    isFingerExtended(lm, MIDDLE_MCP, MIDDLE_PIP, MIDDLE_DIP, MIDDLE_TIP),
    isFingerExtended(lm, RING_MCP, RING_PIP, RING_DIP, RING_TIP),
    isFingerExtended(lm, PINKY_MCP, PINKY_PIP, PINKY_DIP, PINKY_TIP),
  ];
}

/**
 * Check if two finger tips are touching (close together)
 */
function tipsTouching(lm, tip1, tip2, threshold = 0.06) {
  return dist(lm[tip1], lm[tip2]) < threshold;
}

/**
 * Determine if index and middle fingers are spread apart or together
 */
function indexMiddleSpread(lm) {
  return dist2D(lm[INDEX_TIP], lm[MIDDLE_TIP]) > 0.06;
}

/**
 * Main ASL classification function.
 * Maps 21 hand landmarks to ASL letters, digits, and common phrases.
 */
function classifyASL(lm, handedness) {
  const [thumb, index, middle, ring, pinky] = getFingerStates(lm, handedness);
  const fingerCount = [thumb, index, middle, ring, pinky].filter(Boolean).length;

  // Palm direction: check if palm faces camera (z of middle MCP vs wrist)
  const palmFacing = lm[MIDDLE_MCP].z < lm[WRIST].z;

  // Wrist angle (hand tilted?)
  const wristAngle = Math.atan2(
    lm[MIDDLE_MCP].y - lm[WRIST].y,
    lm[MIDDLE_MCP].x - lm[WRIST].x
  ) * (180 / Math.PI);

  // Reference distance for relative measurements
  const refDist = dist(lm[WRIST], lm[MIDDLE_MCP]);

  // ── PHRASE GESTURES (check first, higher priority) ──

  // "I Love You" 🤟 — thumb + index + pinky extended, middle + ring curled
  if (thumb && index && !middle && !ring && pinky) {
    return { gesture: 'I Love You 🤟', confidence: 0.92 };
  }

  // "Thumbs Up" 👍 — only thumb extended, hand roughly vertical
  if (thumb && !index && !middle && !ring && !pinky) {
    // Thumb should be pointing up
    if (lm[THUMB_TIP].y < lm[THUMB_MCP].y) {
      return { gesture: 'Like 👍', confidence: 0.90 };
    }
  }

  // "OK" / "Perfect" 👌 — thumb and index tips touching, others extended
  if (tipsTouching(lm, THUMB_TIP, INDEX_TIP, 0.07) && middle && ring && pinky) {
    return { gesture: 'OK 👌', confidence: 0.88 };
  }

  // "Peace" / V-sign ✌️ — index + middle extended and spread, others curled
  if (!thumb && index && middle && !ring && !pinky && indexMiddleSpread(lm)) {
    return { gesture: 'Peace ✌️', confidence: 0.88 };
  }

  // "Rock On" 🤘 — index + pinky extended, middle + ring curled, thumb curled
  if (!thumb && index && !middle && !ring && pinky) {
    return { gesture: 'Rock On 🤘', confidence: 0.85 };
  }

  // "Hello / Wave" — all five fingers extended, palm facing camera
  if (fingerCount === 5 && palmFacing) {
    return { gesture: 'Hello 👋', confidence: 0.90 };
  }

  // ── ASL LETTER CLASSIFICATION ──

  // A — Fist with thumb alongside (thumb extended sideways, all fingers curled)
  if (thumb && !index && !middle && !ring && !pinky) {
    if (lm[THUMB_TIP].y >= lm[THUMB_MCP].y) { // thumb not pointing up
      return { gesture: 'A', confidence: 0.82 };
    }
  }

  // B — All four fingers extended, thumb curled across palm
  if (!thumb && index && middle && ring && pinky) {
    // Fingers should be together (not spread)
    const spread = dist2D(lm[INDEX_TIP], lm[PINKY_TIP]);
    if (spread < 0.15) {
      return { gesture: 'B', confidence: 0.82 };
    }
  }

  // C — Curved hand forming a C shape
  if (fingerCount >= 3 && fingerCount <= 5) {
    const thumbIndexDist = dist2D(lm[THUMB_TIP], lm[INDEX_TIP]);
    const thumbPinkyDist = dist2D(lm[THUMB_TIP], lm[PINKY_TIP]);
    if (thumbIndexDist > 0.08 && thumbIndexDist < 0.18 && thumbPinkyDist > 0.1) {
      const curvature = angleBetween(lm[THUMB_TIP], lm[WRIST], lm[PINKY_TIP]);
      if (curvature > 40 && curvature < 120) {
        // Check fingers are curved, not fully extended
        const midAngle = angleBetween(lm[MIDDLE_MCP], lm[MIDDLE_PIP], lm[MIDDLE_TIP]);
        if (midAngle > 100 && midAngle < 160) {
          return { gesture: 'C', confidence: 0.75 };
        }
      }
    }
  }

  // D — Index extended, others form circle with thumb
  if (index && !middle && !ring && !pinky) {
    if (tipsTouching(lm, THUMB_TIP, MIDDLE_TIP, 0.08)) {
      return { gesture: 'D', confidence: 0.80 };
    }
  }

  // E — All fingers curled, thumb tucked
  if (!thumb && !index && !middle && !ring && !pinky) {
    // Fingertips should be near the palm, curled position
    return { gesture: 'E', confidence: 0.75 };
  }

  // F — Index+thumb touching (OK sign), middle+ring+pinky extended
  if (tipsTouching(lm, THUMB_TIP, INDEX_TIP, 0.07) && middle && ring && pinky) {
    return { gesture: 'F', confidence: 0.82 };
  }

  // G — Index pointing sideways, thumb parallel
  if (index && !middle && !ring && !pinky && thumb) {
    const indexDir = lm[INDEX_TIP].x - lm[INDEX_MCP].x;
    if (Math.abs(indexDir) > 0.05 && Math.abs(lm[INDEX_TIP].y - lm[INDEX_MCP].y) < 0.08) {
      return { gesture: 'G', confidence: 0.78 };
    }
  }

  // H — Index + middle extended sideways
  if (index && middle && !ring && !pinky) {
    const pointingRight = Math.abs(lm[INDEX_TIP].y - lm[INDEX_MCP].y) < 0.1;
    if (pointingRight && !indexMiddleSpread(lm)) {
      return { gesture: 'H', confidence: 0.76 };
    }
  }

  // I — Only pinky extended
  if (!thumb && !index && !middle && !ring && pinky) {
    return { gesture: 'I', confidence: 0.85 };
  }

  // K — Index + middle extended and spread, thumb between them
  if (index && middle && !ring && !pinky && indexMiddleSpread(lm)) {
    return { gesture: 'K', confidence: 0.78 };
  }

  // L — Thumb + index extended at right angle, others curled
  if (thumb && index && !middle && !ring && !pinky) {
    const angle = angleBetween(lm[THUMB_TIP], lm[THUMB_CMC], lm[INDEX_TIP]);
    if (angle > 60 && angle < 120) {
      return { gesture: 'L', confidence: 0.85 };
    }
  }

  // M — Three fingers over thumb (fist with 3 fingers showing)
  if (!thumb && !index && !middle && !ring && !pinky) {
    // Similar to E but with specific finger positioning
    const indexDown = lm[INDEX_TIP].y > lm[INDEX_PIP].y;
    const middleDown = lm[MIDDLE_TIP].y > lm[MIDDLE_PIP].y;
    const ringDown = lm[RING_TIP].y > lm[RING_PIP].y;
    if (indexDown && middleDown && ringDown) {
      return { gesture: 'M', confidence: 0.65 };
    }
  }

  // O — All fingers curved to form circle with thumb
  if (fingerCount <= 2) {
    if (tipsTouching(lm, THUMB_TIP, INDEX_TIP, 0.08) &&
        tipsTouching(lm, THUMB_TIP, MIDDLE_TIP, 0.12)) {
      return { gesture: 'O', confidence: 0.78 };
    }
  }

  // R — Index + middle crossed
  if (index && middle && !ring && !pinky) {
    const crossed = lm[INDEX_TIP].x > lm[MIDDLE_TIP].x; // For right hand
    if (crossed && !indexMiddleSpread(lm)) {
      return { gesture: 'R', confidence: 0.72 };
    }
  }

  // U — Index + middle extended together (not spread)
  if (index && middle && !ring && !pinky && !indexMiddleSpread(lm)) {
    return { gesture: 'U', confidence: 0.78 };
  }

  // V — Index + middle extended and spread (same as Peace)
  if (index && middle && !ring && !pinky && indexMiddleSpread(lm)) {
    return { gesture: 'V', confidence: 0.80 };
  }

  // W — Index + middle + ring extended and spread
  if (index && middle && ring && !pinky && !thumb) {
    return { gesture: 'W', confidence: 0.82 };
  }

  // X — Index finger hooked (partially bent)
  if (!thumb && !middle && !ring && !pinky) {
    const indexAngle = angleBetween(lm[INDEX_MCP], lm[INDEX_PIP], lm[INDEX_TIP]);
    if (indexAngle > 80 && indexAngle < 150) {
      return { gesture: 'X', confidence: 0.72 };
    }
  }

  // Y — Thumb + pinky extended, others curled
  if (thumb && !index && !middle && !ring && pinky) {
    return { gesture: 'Y', confidence: 0.85 };
  }

  // ── DIGIT CLASSIFICATION ──

  // 0 — Same as O (circle)
  // 1 — Only index extended (pointing up)
  if (!thumb && index && !middle && !ring && !pinky) {
    return { gesture: '1', confidence: 0.85 };
  }

  // 2 — Index + middle extended (same as V)
  // 3 — Thumb + index + middle extended
  if (thumb && index && middle && !ring && !pinky) {
    return { gesture: '3', confidence: 0.82 };
  }

  // 4 — All except thumb
  if (!thumb && index && middle && ring && pinky) {
    return { gesture: '4', confidence: 0.82 };
  }

  // 5 — All fingers extended (same as Hello)
  if (fingerCount === 5) {
    return { gesture: '5', confidence: 0.82 };
  }

  // Fist (no fingers)
  if (fingerCount === 0) {
    return { gesture: 'Fist ✊', confidence: 0.80 };
  }

  // Fallback
  return { gesture: `${fingerCount} fingers`, confidence: 0.50 };
}

/**
 * Check if the engine is ready
 */
export function isEngineReady() {
  return handLandmarker !== null;
}
