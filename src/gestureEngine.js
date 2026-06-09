/**
 * gestureEngine.js
 * Browser-based ASL gesture recognition using MediaPipe HandLandmarker.
 * Supports built-in ASL gestures + user-defined custom gestures.
 * Custom gestures are stored in localStorage and matched by finger state signatures.
 */

import { HandLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";

let handLandmarker = null;
let lastVideoTime = -1;

// ─── MediaPipe Hand Landmark indices ───
const WRIST = 0;
const THUMB_CMC = 1,
  THUMB_MCP = 2,
  THUMB_IP = 3,
  THUMB_TIP = 4;
const INDEX_MCP = 5,
  INDEX_PIP = 6,
  INDEX_DIP = 7,
  INDEX_TIP = 8;
const MIDDLE_MCP = 9,
  MIDDLE_PIP = 10,
  MIDDLE_DIP = 11,
  MIDDLE_TIP = 12;
const RING_MCP = 13,
  RING_PIP = 14,
  RING_DIP = 15,
  RING_TIP = 16;
const PINKY_MCP = 17,
  PINKY_PIP = 18,
  PINKY_DIP = 19,
  PINKY_TIP = 20;

// ═══════════════════════════════════════════
//  Custom Gesture Storage (localStorage)
// ═══════════════════════════════════════════

const CUSTOM_GESTURES_KEY = "signspeakai_custom_gestures";

/**
 * Load custom gestures from localStorage.
 * Each gesture: { id, name, fingerStates: [bool x5], angles: [num x5], tipDistances: {...}, timestamp }
 */
export function loadCustomGestures() {
  try {
    const stored = localStorage.getItem(CUSTOM_GESTURES_KEY);
    return stored ? JSON.parse(stored) : [];
  } catch {
    return [];
  }
}

/**
 * Save custom gestures to localStorage.
 */
export function saveCustomGestures(gestures) {
  localStorage.setItem(CUSTOM_GESTURES_KEY, JSON.stringify(gestures));
}

/**
 * Add a new custom gesture from recorded landmark samples.
 * Averages multiple frames to create a stable signature.
 */
export function addCustomGesture(name, landmarkSamples) {
  if (!landmarkSamples || landmarkSamples.length === 0) return null;

  // Compute average finger signature from all samples
  const signatures = landmarkSamples.map((lm) => extractSignature(lm));

  // Average the signatures
  const avgSignature = averageSignatures(signatures);

  const gesture = {
    id: Date.now().toString(36) + Math.random().toString(36).substr(2, 4),
    name: name.trim(),
    fingerStates: avgSignature.fingerStates,
    fingerAngles: avgSignature.fingerAngles,
    tipDistances: avgSignature.tipDistances,
    thumbDirection: avgSignature.thumbDirection,
    palmFacing: avgSignature.palmFacing,
    sampleCount: landmarkSamples.length,
    timestamp: Date.now(),
  };

  const gestures = loadCustomGestures();
  gestures.push(gesture);
  saveCustomGestures(gestures);

  return gesture;
}

/**
 * Remove a custom gesture by id.
 */
export function removeCustomGesture(id) {
  const gestures = loadCustomGestures().filter((g) => g.id !== id);
  saveCustomGestures(gestures);
  return gestures;
}

/**
 * Extract a pose signature from landmarks for custom gesture matching.
 */
function extractSignature(lm) {
  const handedness = "Right"; // Normalized
  const fingerStates = getFingerStates(lm, handedness);

  // Get raw angles for each finger (more granular than just extended/curled)
  const fingerAngles = [
    angleBetween(lm[THUMB_CMC], lm[THUMB_MCP], lm[THUMB_TIP]),
    angleBetween(lm[INDEX_MCP], lm[INDEX_PIP], lm[INDEX_TIP]),
    angleBetween(lm[MIDDLE_MCP], lm[MIDDLE_PIP], lm[MIDDLE_TIP]),
    angleBetween(lm[RING_MCP], lm[RING_PIP], lm[RING_TIP]),
    angleBetween(lm[PINKY_MCP], lm[PINKY_PIP], lm[PINKY_TIP]),
  ];

  // Key tip-to-tip distances (normalized by palm size)
  const refDist = dist(lm[WRIST], lm[MIDDLE_MCP]) || 0.001;
  const tipDistances = {
    thumbIndex: dist(lm[THUMB_TIP], lm[INDEX_TIP]) / refDist,
    thumbMiddle: dist(lm[THUMB_TIP], lm[MIDDLE_TIP]) / refDist,
    thumbPinky: dist(lm[THUMB_TIP], lm[PINKY_TIP]) / refDist,
    indexMiddle: dist(lm[INDEX_TIP], lm[MIDDLE_TIP]) / refDist,
    indexPinky: dist(lm[INDEX_TIP], lm[PINKY_TIP]) / refDist,
  };

  const thumbDirection = lm[THUMB_TIP].y < lm[THUMB_MCP].y ? "up" : "down";
  const palmFacing = lm[MIDDLE_MCP].z < lm[WRIST].z;

  return {
    fingerStates,
    fingerAngles,
    tipDistances,
    thumbDirection,
    palmFacing,
  };
}

/**
 * Average multiple signatures into one stable signature.
 */
function averageSignatures(sigs) {
  const n = sigs.length;

  // Majority vote for finger states
  const fingerStates = [0, 1, 2, 3, 4].map((i) => {
    const trueCount = sigs.filter((s) => s.fingerStates[i]).length;
    return trueCount > n / 2;
  });

  // Average angles
  const fingerAngles = [0, 1, 2, 3, 4].map((i) => {
    return sigs.reduce((sum, s) => sum + s.fingerAngles[i], 0) / n;
  });

  // Average tip distances
  const distKeys = [
    "thumbIndex",
    "thumbMiddle",
    "thumbPinky",
    "indexMiddle",
    "indexPinky",
  ];
  const tipDistances = {};
  distKeys.forEach((key) => {
    tipDistances[key] =
      sigs.reduce((sum, s) => sum + s.tipDistances[key], 0) / n;
  });

  // Majority for thumb direction and palm facing
  const thumbUpCount = sigs.filter((s) => s.thumbDirection === "up").length;
  const thumbDirection = thumbUpCount > n / 2 ? "up" : "down";

  const palmFacingCount = sigs.filter((s) => s.palmFacing).length;
  const palmFacing = palmFacingCount > n / 2;

  return {
    fingerStates,
    fingerAngles,
    tipDistances,
    thumbDirection,
    palmFacing,
  };
}

/**
 * Match current landmarks against a custom gesture signature.
 * Returns a similarity score from 0 to 1.
 */
function matchCustomGesture(lm, customGesture) {
  const currentSig = extractSignature(lm);

  let score = 0;
  let maxScore = 0;

  // 1. Finger states match (highest weight: 50 points)
  for (let i = 0; i < 5; i++) {
    maxScore += 10;
    if (currentSig.fingerStates[i] === customGesture.fingerStates[i]) {
      score += 10;
    }
  }

  // 2. Finger angle similarity (30 points)
  for (let i = 0; i < 5; i++) {
    maxScore += 6;
    const diff = Math.abs(
      currentSig.fingerAngles[i] - customGesture.fingerAngles[i],
    );
    if (diff < 15) score += 6;
    else if (diff < 30) score += 4;
    else if (diff < 50) score += 2;
  }

  // 3. Tip distance similarity (15 points)
  const distKeys = [
    "thumbIndex",
    "thumbMiddle",
    "thumbPinky",
    "indexMiddle",
    "indexPinky",
  ];
  for (const key of distKeys) {
    maxScore += 3;
    const diff = Math.abs(
      currentSig.tipDistances[key] - customGesture.tipDistances[key],
    );
    if (diff < 0.3) score += 3;
    else if (diff < 0.6) score += 2;
    else if (diff < 1.0) score += 1;
  }

  // 4. Thumb direction (5 points)
  maxScore += 5;
  if (currentSig.thumbDirection === customGesture.thumbDirection) score += 5;

  return score / maxScore;
}

// ═══════════════════════════════════════════
//  Engine Initialization & Detection
// ═══════════════════════════════════════════

/**
 * Initialize the MediaPipe HandLandmarker engine.
 */
export async function initGestureEngine() {
  const vision = await FilesetResolver.forVisionTasks(
    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm",
  );

  handLandmarker = await HandLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath:
        "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
      delegate: "GPU",
    },
    runningMode: "VIDEO",
    numHands: 1,
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });

  return true;
}

/**
 * Detect gesture from a video element.
 * Checks custom gestures first, then falls back to built-in ASL.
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
  const handedness = results.handednesses?.[0]?.[0]?.categoryName || "Right";

  // 1. Check custom gestures first (higher priority)
  const customGestures = loadCustomGestures();
  if (customGestures.length > 0) {
    let bestMatch = null;
    let bestScore = 0;

    for (const cg of customGestures) {
      const score = matchCustomGesture(landmarks, cg);
      if (score > bestScore) {
        bestScore = score;
        bestMatch = cg;
      }
    }

    // Threshold: 80% match → accept custom gesture
    if (bestMatch && bestScore >= 0.8) {
      return {
        gesture: bestMatch.name,
        confidence: bestScore,
        landmarks,
        handedness,
        isCustom: true,
      };
    }
  }

  // 2. Fall back to built-in ASL classification
  const { gesture, confidence } = classifyASL(landmarks, handedness);

  return { gesture, confidence, landmarks, handedness, isCustom: false };
}

let lastTrainerVideoTime = -1;

/**
 * Detect raw landmarks only (for recording custom gestures without classification).
 */
export function detectLandmarksOnly(video) {
  if (!handLandmarker || !video || video.readyState < 2) return null;

  const now = performance.now();
  if (video.currentTime === lastTrainerVideoTime) return null;
  lastTrainerVideoTime = video.currentTime;

  const results = handLandmarker.detectForVideo(video, now);

  if (!results.landmarks || results.landmarks.length === 0) {
    return null;
  }

  return results.landmarks[0];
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
    canvasCtx.strokeStyle = "rgba(120, 200, 255, 0.7)";
    canvasCtx.lineWidth = 3;
    canvasCtx.stroke();
  }

  // Draw landmark points
  for (let i = 0; i < landmarks.length; i++) {
    const lm = landmarks[i];
    const x = lm.x * canvas.width;
    const y = lm.y * canvas.height;

    let color = "#ffffff";
    if (i <= 4)
      color = "#ff6b9d"; // Thumb — pink
    else if (i <= 8)
      color = "#c084fc"; // Index — purple
    else if (i <= 12)
      color = "#60a5fa"; // Middle — blue
    else if (i <= 16)
      color = "#34d399"; // Ring — green
    else color = "#fbbf24"; // Pinky — yellow

    // Glow
    canvasCtx.beginPath();
    canvasCtx.arc(x, y, 7, 0, 2 * Math.PI);
    canvasCtx.fillStyle = color + "40";
    canvasCtx.fill();

    // Core dot
    canvasCtx.beginPath();
    canvasCtx.arc(x, y, 4, 0, 2 * Math.PI);
    canvasCtx.fillStyle = color;
    canvasCtx.fill();
    canvasCtx.strokeStyle = "#00000060";
    canvasCtx.lineWidth = 1;
    canvasCtx.stroke();
  }

  canvasCtx.restore();
}

export function isEngineReady() {
  return handLandmarker !== null;
}

// ═══════════════════════════════════════════
//  Geometry Helpers
// ═══════════════════════════════════════════

function dist(a, b) {
  return Math.sqrt(
    (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + ((a.z || 0) - (b.z || 0)) ** 2,
  );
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

function isFingerExtended(lm, mcp, pip, dip, tip) {
  const angle = angleBetween(lm[mcp], lm[pip], lm[tip]);
  return angle > 150;
}

function isThumbExtended(lm, handedness) {
  const angle = angleBetween(lm[THUMB_CMC], lm[THUMB_MCP], lm[THUMB_TIP]);
  if (angle > 140) return true;

  const palmCenter = {
    x: (lm[WRIST].x + lm[MIDDLE_MCP].x) / 2,
    y: (lm[WRIST].y + lm[MIDDLE_MCP].y) / 2,
  };
  const thumbDist = dist2D(lm[THUMB_TIP], palmCenter);
  const refDist = dist2D(lm[WRIST], lm[MIDDLE_MCP]);
  return thumbDist > refDist * 0.7;
}

function getFingerStates(lm, handedness) {
  return [
    isThumbExtended(lm, handedness),
    isFingerExtended(lm, INDEX_MCP, INDEX_PIP, INDEX_DIP, INDEX_TIP),
    isFingerExtended(lm, MIDDLE_MCP, MIDDLE_PIP, MIDDLE_DIP, MIDDLE_TIP),
    isFingerExtended(lm, RING_MCP, RING_PIP, RING_DIP, RING_TIP),
    isFingerExtended(lm, PINKY_MCP, PINKY_PIP, PINKY_DIP, PINKY_TIP),
  ];
}

function tipsTouching(lm, tip1, tip2, threshold = 0.06) {
  return dist(lm[tip1], lm[tip2]) < threshold;
}

function indexMiddleSpread(lm) {
  return dist2D(lm[INDEX_TIP], lm[MIDDLE_TIP]) > 0.06;
}

// ═══════════════════════════════════════════
//  Built-in ASL Classification
// ═══════════════════════════════════════════

function classifyASL(lm, handedness) {
  const [thumb, index, middle, ring, pinky] = getFingerStates(lm, handedness);
  const fingerCount = [thumb, index, middle, ring, pinky].filter(
    Boolean,
  ).length;
  const palmFacing = lm[MIDDLE_MCP].z < lm[WRIST].z;

  // ── PHRASE GESTURES ──
  if (thumb && index && !middle && !ring && pinky) {
    return { gesture: "I Love You 🤟", confidence: 0.92 };
  }

  if (thumb && !index && !middle && !ring && !pinky) {
    if (lm[THUMB_TIP].y < lm[THUMB_MCP].y) {
      return { gesture: "Like 👍", confidence: 0.9 };
    }
  }

  if (tipsTouching(lm, THUMB_TIP, INDEX_TIP, 0.07) && middle && ring && pinky) {
    return { gesture: "OK 👌", confidence: 0.88 };
  }

  if (!thumb && index && middle && !ring && !pinky && indexMiddleSpread(lm)) {
    return { gesture: "Peace ✌️", confidence: 0.88 };
  }

  if (!thumb && index && !middle && !ring && pinky) {
    return { gesture: "Rock On 🤘", confidence: 0.85 };
  }

  if (fingerCount === 5 && palmFacing) {
    return { gesture: "Hello 👋", confidence: 0.9 };
  }

  // ── ASL LETTERS ──
  if (thumb && !index && !middle && !ring && !pinky) {
    if (lm[THUMB_TIP].y >= lm[THUMB_MCP].y) {
      return { gesture: "A", confidence: 0.82 };
    }
  }

  if (!thumb && index && middle && ring && pinky) {
    const spread = dist2D(lm[INDEX_TIP], lm[PINKY_TIP]);
    if (spread < 0.15) {
      return { gesture: "B", confidence: 0.82 };
    }
  }

  if (fingerCount >= 3 && fingerCount <= 5) {
    const thumbIndexDist = dist2D(lm[THUMB_TIP], lm[INDEX_TIP]);
    const thumbPinkyDist = dist2D(lm[THUMB_TIP], lm[PINKY_TIP]);
    if (
      thumbIndexDist > 0.08 &&
      thumbIndexDist < 0.18 &&
      thumbPinkyDist > 0.1
    ) {
      const curvature = angleBetween(lm[THUMB_TIP], lm[WRIST], lm[PINKY_TIP]);
      if (curvature > 40 && curvature < 120) {
        const midAngle = angleBetween(
          lm[MIDDLE_MCP],
          lm[MIDDLE_PIP],
          lm[MIDDLE_TIP],
        );
        if (midAngle > 100 && midAngle < 160) {
          return { gesture: "C", confidence: 0.75 };
        }
      }
    }
  }

  if (index && !middle && !ring && !pinky) {
    if (tipsTouching(lm, THUMB_TIP, MIDDLE_TIP, 0.08)) {
      return { gesture: "D", confidence: 0.8 };
    }
  }

  if (!thumb && !index && !middle && !ring && !pinky) {
    return { gesture: "E", confidence: 0.75 };
  }

  if (tipsTouching(lm, THUMB_TIP, INDEX_TIP, 0.07) && middle && ring && pinky) {
    return { gesture: "F", confidence: 0.82 };
  }

  if (index && !middle && !ring && !pinky && thumb) {
    const indexDir = lm[INDEX_TIP].x - lm[INDEX_MCP].x;
    if (
      Math.abs(indexDir) > 0.05 &&
      Math.abs(lm[INDEX_TIP].y - lm[INDEX_MCP].y) < 0.08
    ) {
      return { gesture: "G", confidence: 0.78 };
    }
  }

  if (index && middle && !ring && !pinky) {
    const pointingRight = Math.abs(lm[INDEX_TIP].y - lm[INDEX_MCP].y) < 0.1;
    if (pointingRight && !indexMiddleSpread(lm)) {
      return { gesture: "H", confidence: 0.76 };
    }
  }

  if (!thumb && !index && !middle && !ring && pinky) {
    return { gesture: "I", confidence: 0.85 };
  }

  if (index && middle && !ring && !pinky && indexMiddleSpread(lm)) {
    return { gesture: "K", confidence: 0.78 };
  }

  if (thumb && index && !middle && !ring && !pinky) {
    const angle = angleBetween(lm[THUMB_TIP], lm[THUMB_CMC], lm[INDEX_TIP]);
    if (angle > 60 && angle < 120) {
      return { gesture: "L", confidence: 0.85 };
    }
  }

  if (fingerCount <= 2) {
    if (
      tipsTouching(lm, THUMB_TIP, INDEX_TIP, 0.08) &&
      tipsTouching(lm, THUMB_TIP, MIDDLE_TIP, 0.12)
    ) {
      return { gesture: "O", confidence: 0.78 };
    }
  }

  if (index && middle && !ring && !pinky && !indexMiddleSpread(lm)) {
    return { gesture: "U", confidence: 0.78 };
  }

  if (index && middle && !ring && !pinky && indexMiddleSpread(lm)) {
    return { gesture: "V", confidence: 0.8 };
  }

  if (index && middle && ring && !pinky && !thumb) {
    return { gesture: "W", confidence: 0.82 };
  }

  if (thumb && !index && !middle && !ring && pinky) {
    return { gesture: "Y", confidence: 0.85 };
  }

  // J — Pinky extended, swooped sideways (horizontal pinky)
  if (!thumb && !index && !middle && !ring && pinky) {
    const pinkyDirX = Math.abs(lm[PINKY_TIP].x - lm[PINKY_MCP].x);
    if (pinkyDirX > 0.05) {
      return { gesture: "J", confidence: 0.8 };
    }
  }

  // N — Index + middle over thumb, ring + pinky curled
  if (!thumb && !index && !middle && !ring && !pinky) {
    const indexDown = lm[INDEX_TIP].y > lm[INDEX_PIP].y;
    const middleDown = lm[MIDDLE_TIP].y > lm[MIDDLE_PIP].y;
    const ringCurled = lm[RING_TIP].y < lm[RING_PIP].y;
    if (indexDown && middleDown && ringCurled) {
      return { gesture: "N", confidence: 0.65 };
    }
  }

  // P — Like K but pointing down (Index + middle + thumb extended down)
  if (thumb && index && middle && !ring && !pinky) {
    if (lm[INDEX_TIP].y > lm[WRIST].y) {
      return { gesture: "P", confidence: 0.8 };
    }
  }

  // Q — Like G but pointing down (Index + thumb extended down)
  if (thumb && index && !middle && !ring && !pinky) {
    if (lm[INDEX_TIP].y > lm[WRIST].y) {
      return { gesture: "Q", confidence: 0.8 };
    }
  }

  // R — Index and middle crossed (extended, tips close together or crossed)
  if (index && middle && !ring && !pinky) {
    if (!indexMiddleSpread(lm) && dist2D(lm[INDEX_TIP], lm[MIDDLE_TIP]) < 0.04) {
      return { gesture: "R", confidence: 0.75 };
    }
  }

  // S — Fist, thumb over middle finger
  if (!index && !middle && !ring && !pinky) {
    if (tipsTouching(lm, THUMB_TIP, MIDDLE_PIP, 0.08) || tipsTouching(lm, THUMB_TIP, RING_PIP, 0.08)) {
      return { gesture: "S", confidence: 0.75 };
    }
  }

  // T — Fist, thumb under index finger
  if (!index && !middle && !ring && !pinky) {
    if (tipsTouching(lm, THUMB_TIP, INDEX_PIP, 0.08)) {
      return { gesture: "T", confidence: 0.75 };
    }
  }

  // X — Index hooked (partially bent)
  if (!thumb && !middle && !ring && !pinky) {
    const indexAngle = angleBetween(lm[INDEX_MCP], lm[INDEX_PIP], lm[INDEX_TIP]);
    if (indexAngle > 80 && indexAngle < 150) {
      return { gesture: "X", confidence: 0.75 };
    }
  }

  // Z — Index extended, tracing Z (static approx: index extended sideways)
  if (!thumb && index && !middle && !ring && !pinky) {
    const indexDirX = Math.abs(lm[INDEX_TIP].x - lm[INDEX_MCP].x);
    if (indexDirX > 0.05) {
      return { gesture: "Z", confidence: 0.75 };
    }
  }
  if (!thumb && index && !middle && !ring && !pinky) {
    return { gesture: "1", confidence: 0.85 };
  }

  if (thumb && index && middle && !ring && !pinky) {
    return { gesture: "3", confidence: 0.82 };
  }

  if (!thumb && index && middle && ring && pinky) {
    return { gesture: "4", confidence: 0.82 };
  }

  if (fingerCount === 5) {
    return { gesture: "5", confidence: 0.82 };
  }

  if (fingerCount === 0) {
    return { gesture: "Fist ✊", confidence: 0.8 };
  }

  return { gesture: `${fingerCount} fingers`, confidence: 0.5 };
}
