export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface TrackSample {
  /** Normalized position [0, 1) around closed loop */
  t: number;
  /** Arc length in meters from start/finish line */
  s: number;
  position: Vec3;
  /** Unit forward tangent */
  tangent: Vec3;
  /** Unit horizontal-ish right vector (cross(tangent, up)) */
  right: Vec3;
  /** Unit surface normal (includes banking tilt) */
  up: Vec3;
  /** Signed horizontal curvature (rad / m). Positive = turning right (+right) */
  curvature: number;
  /** Banking angle in radians (positive tilts left side up, right side down) */
  bankAngle: number;
  /** Half width of asphalt road surface in meters */
  halfWidth: number;
  /** Lateral offset of optimal rubberized racing line from centerline [-halfWidth, halfWidth] */
  racingLineOffset: number;
  /** Braking intensity [0, 1] for darker rubber deposits entering corners */
  brakingIntensity: number;
  /** Extra flat terrain runoff shelf width beyond halfWidth on left (-right) side */
  runoffLeft: number;
  /** Extra flat terrain runoff shelf width beyond halfWidth on right (+right) side */
  runoffRight: number;
}

export interface PitSample {
  t: number;
  s: number;
  position: Vec3;
  tangent: Vec3;
  right: Vec3;
  up: Vec3;
  halfWidth: number;
}

export interface CircuitData {
  samples: TrackSample[];
  totalLength: number;
  pitSamples: PitSample[];
  pitLength: number;
  minElevation: number;
  maxElevation: number;
  startFinishIndex: number;
  bounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  };
}

/**
 * Deterministic closed-loop Catmull-Rom spline in 3D.
 * Control points chosen for a Spa / Red Bull Ring inspired European hillside circuit:
 * - Long flat main straight running West -> East (+X) along z = 92
 * - Heavy-braking Turn 1 climbing left hairpin (aligned with existing grandstands/pit lane)
 * - Sweeping East forest loop (~3.03 km total) climbing across rolling ridges
 * - Mid-valley S-curves dipping south toward the central meadow
 * - High North ridge crest (~26.8 m peak)
 * - Dramatic West autumn-forest downhill double-hairpin back onto the main straight
 */
export const MAIN_CONTROL_POINTS: Vec3[] = [
  // Start / Finish straight (West -> East) — anchored for paddock & grandstands
  { x: -158, y: 2.0, z: 92 },
  { x: -62, y: 2.0, z: 92 },
  { x: 0, y: 2.0, z: 92 },    // Start/Finish anchor area
  { x: 88, y: 2.2, z: 92 },
  { x: 175, y: 3.2, z: 92 },  // Braking zone into T1
  // Turn 1: wide climbing left hairpin
  { x: 254, y: 5.8, z: 72 },
  { x: 304, y: 8.8, z: 2 },
  { x: 274, y: 11.4, z: -76 },
  // Turn 2-3: flowing uphill East forest bend
  { x: 382, y: 13.8, z: -154 },
  { x: 472, y: 16.5, z: -262 },
  { x: 422, y: 19.6, z: -396 },
  { x: 276, y: 21.8, z: -438 },
  // Turn 4-5: swooping mid-valley S-curves dipping south toward the infield ridge
  { x: 178, y: 17.6, z: -312 },
  { x: 132, y: 14.8, z: -168 },
  { x: 32, y: 16.8, z: -194 },
  // Turn 6-7: long climbing back straight to high North crest
  { x: -54, y: 22.0, z: -316 },
  { x: -148, y: 26.2, z: -438 },
  { x: -298, y: 26.8, z: -468 },
  { x: -436, y: 23.0, z: -398 },
  // Turn 8-9: dramatic West autumn-forest downhill double-hairpin
  { x: -482, y: 17.6, z: -264 },
  { x: -376, y: 13.4, z: -172 },
  { x: -454, y: 9.6, z: -86 },
  { x: -432, y: 5.6, z: 22 },
  // Turn 10: valley sweeper onto main straight
  { x: -318, y: 3.2, z: 76 },
  { x: -216, y: 2.3, z: 89 },
];

export const PIT_CONTROL_POINTS: Vec3[] = [
  { x: -144, y: 1.96, z: 82.9 },
  { x: -112, y: 2.00, z: 73.6 },
  { x: -80, y: 2.02, z: 68.5 },
  { x: -22, y: 2.02, z: 68.0 },
  { x: 48, y: 2.04, z: 68.0 },
  { x: 94, y: 2.16, z: 69.2 },
  { x: 122, y: 2.42, z: 76.0 },
  { x: 154, y: 2.74, z: 83.2 },
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function vecSub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function vecAdd(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function vecScale(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

function vecLen(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

function vecNorm(v: Vec3): Vec3 {
  const len = vecLen(v);
  if (len < 1e-8) return { x: 0, y: 1, z: 0 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function vecCross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

/**
 * Centripetal-like Catmull-Rom interpolation (alpha = 0.5 feel via tensioned tangents)
 * for smooth non-looping or closed loops with zero overshoot kinks.
 */
function evalCatmullRomSegment(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number): Vec3 {
  const t2 = t * t;
  const t3 = t2 * t;
  const m1x = 0.5 * (p2.x - p0.x);
  const m1y = 0.5 * (p2.y - p0.y);
  const m1z = 0.5 * (p2.z - p0.z);
  const m2x = 0.5 * (p3.x - p1.x);
  const m2y = 0.5 * (p3.y - p1.y);
  const m2z = 0.5 * (p3.z - p1.z);

  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;

  return {
    x: h00 * p1.x + h10 * m1x + h01 * p2.x + h11 * m2x,
    y: h00 * p1.y + h10 * m1y + h01 * p2.y + h11 * m2y,
    z: h00 * p1.z + h10 * m1z + h01 * p2.z + h11 * m2z,
  };
}

export function sampleClosedSpline(points: Vec3[], t: number): Vec3 {
  const n = points.length;
  const wrapped = ((t % 1) + 1) % 1;
  const scaled = wrapped * n;
  const i = Math.floor(scaled) % n;
  const localT = scaled - Math.floor(scaled);
  const p0 = points[(i - 1 + n) % n];
  const p1 = points[i];
  const p2 = points[(i + 1) % n];
  const p3 = points[(i + 2) % n];
  return evalCatmullRomSegment(p0, p1, p2, p3, localT);
}

export function sampleOpenSpline(points: Vec3[], t: number): Vec3 {
  const n = points.length;
  const clamped = clamp(t, 0, 1);
  const scaled = clamped * (n - 1);
  const i = Math.min(Math.floor(scaled), n - 2);
  const localT = scaled - i;
  const p1 = points[i];
  const p2 = points[i + 1];
  const p0 = i > 0 ? points[i - 1] : vecAdd(p1, vecSub(p1, p2));
  const p3 = i + 2 < n ? points[i + 2] : vecAdd(p2, vecSub(p2, p1));
  return evalCatmullRomSegment(p0, p1, p2, p3, localT);
}

/** Deterministic 2D hash for noise */
function hash2(ix: number, iz: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);

  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
}

export function fbm2D(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

let cachedCircuit: CircuitData | null = null;

export function buildCircuitData(sampleCount = 780, pitSampleCount = 90): CircuitData {
  // First pass: dense oversampling for near-exact arc-length parameterization
  const denseN = sampleCount * 4;
  const densePts: Vec3[] = [];
  const denseArc: number[] = [0];
  let totalLength = 0;

  for (let i = 0; i < denseN; i++) {
    const p = sampleClosedSpline(MAIN_CONTROL_POINTS, i / denseN);
    densePts.push(p);
    if (i > 0) {
      totalLength += vecLen(vecSub(p, densePts[i - 1]));
      denseArc.push(totalLength);
    }
  }
  totalLength += vecLen(vecSub(densePts[0], densePts[denseN - 1]));

  // Resample uniformly by arc length
  const rawPositions: Vec3[] = [];
  let cursor = 0;
  for (let i = 0; i < sampleCount; i++) {
    const targetS = (i / sampleCount) * totalLength;
    while (cursor < denseN - 1 && denseArc[cursor + 1] < targetS) {
      cursor++;
    }
    const nextIdx = (cursor + 1) % denseN;
    const s0 = denseArc[cursor];
    const s1 = nextIdx === 0 ? totalLength : denseArc[nextIdx];
    const frac = s1 > s0 ? clamp((targetS - s0) / (s1 - s0), 0, 1) : 0;
    const p0 = densePts[cursor];
    const p1 = densePts[nextIdx];
    rawPositions.push({
      x: lerp(p0.x, p1.x, frac),
      y: lerp(p0.y, p1.y, frac),
      z: lerp(p0.z, p1.z, frac),
    });
  }

  // Compute tangents & signed horizontal curvature
  const rawCurvature: number[] = [];
  const ds = totalLength / sampleCount;
  for (let i = 0; i < sampleCount; i++) {
    const prev = rawPositions[(i - 1 + sampleCount) % sampleCount];
    const curr = rawPositions[i];
    const next = rawPositions[(i + 1) % sampleCount];
    const d1 = vecNorm({ x: curr.x - prev.x, y: 0, z: curr.z - prev.z });
    const d2 = vecNorm({ x: next.x - curr.x, y: 0, z: next.z - curr.z });
    const crossY = d1.z * d2.x - d1.x * d2.z; // positive => turning LEFT (-right) in right-handed Y-up
    const dot = clamp(d1.x * d2.x + d1.z * d2.z, -1, 1);
    const angle = Math.atan2(crossY, dot);
    rawCurvature.push(angle / ds);
  }

  // Smooth curvature over wide window for natural banking & racing line
  const smoothCurv = new Array<number>(sampleCount).fill(0);
  const wideCurv = new Array<number>(sampleCount).fill(0);
  for (let i = 0; i < sampleCount; i++) {
    let sum = 0;
    let wsum = 0;
    for (let k = -6; k <= 6; k++) {
      const w = 1 - Math.abs(k) / 7;
      sum += rawCurvature[(i + k + sampleCount) % sampleCount] * w;
      wsum += w;
    }
    smoothCurv[i] = sum / wsum;

    // Wider look-ahead for racing line sweeping outside -> apex -> outside
    let s2 = 0;
    let w2 = 0;
    for (let k = -18; k <= 18; k++) {
      const w = Math.exp(-(k * k) / (2 * 9 * 9));
      s2 += rawCurvature[(i + k + sampleCount) % sampleCount] * w;
      w2 += w;
    }
    wideCurv[i] = s2 / w2;
  }

  // Compute braking zones (sharp jump in curvature ahead along driving direction)
  const braking = new Array<number>(sampleCount).fill(0);
  for (let i = 0; i < sampleCount; i++) {
    let aheadMax = 0;
    for (let k = 3; k <= 24; k++) {
      aheadMax = Math.max(aheadMax, Math.abs(smoothCurv[(i + k) % sampleCount]));
    }
    const localAbs = Math.abs(smoothCurv[i]);
    const approach = clamp((aheadMax - localAbs * 0.65) * 48, 0, 1);
    const cornerPeak = clamp((localAbs - 0.008) * 35, 0, 1) * 0.65;
    braking[i] = clamp(Math.max(approach, cornerPeak), 0, 1);
  }

  // Build final TrackSample list
  const worldUp: Vec3 = { x: 0, y: 1, z: 0 };
  const samples: TrackSample[] = [];
  let minElevation = Infinity;
  let maxElevation = -Infinity;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let startFinishIndex = 0;
  let bestSFDist = Infinity;

  for (let i = 0; i < sampleCount; i++) {
    const prev = rawPositions[(i - 1 + sampleCount) % sampleCount];
    const pos = rawPositions[i];
    const next = rawPositions[(i + 1) % sampleCount];

    const tangent = vecNorm(vecSub(next, prev));
    const flatRight = vecNorm(vecCross(tangent, worldUp));

    const curv = smoothCurv[i];
    // Natural motorsport banking: tilt OUTSIDE edge UP (curv > 0 turns LEFT => +right goes UP)
    const bankAngle = clamp(curv * 4.2, -0.115, 0.115);
    const cosB = Math.cos(bankAngle);
    const sinB = Math.sin(bankAngle);

    // Rotate flatRight and up around tangent by bankAngle
    const right: Vec3 = {
      x: flatRight.x * cosB,
      y: sinB,
      z: flatRight.z * cosB,
    };
    const up = vecNorm(vecCross(right, tangent));

    // *Blur*-ready arcade combat width: 19.0 m straights, widening up to 22.0 m in corners
    const halfWidth = 9.5 + clamp(Math.abs(curv) * 65, 0, 1.5);

    // Curvature > 0 (turning LEFT) => inside apex is -right; curvature < 0 (turning RIGHT) => apex is +right
    const apexPull = clamp(-curv * 240, -1, 1);
    const entryDrift = clamp(wideCurv[i] * 140, -1, 1);
    const rawOffset = lerp(entryDrift * (halfWidth - 2.4), apexPull * (halfWidth - 2.05), 0.72);
    const racingLineOffset = clamp(rawOffset, -(halfWidth - 1.9), halfWidth - 1.9);

    minElevation = Math.min(minElevation, pos.y);
    maxElevation = Math.max(maxElevation, pos.y);
    minX = Math.min(minX, pos.x);
    maxX = Math.max(maxX, pos.x);
    minZ = Math.min(minZ, pos.z);
    maxZ = Math.max(maxZ, pos.z);

    // Locate Start/Finish closest to x = 22 on main straight (z > 70)
    if (pos.z > 70) {
      const dist = Math.abs(pos.x - 22);
      if (dist < bestSFDist) {
        bestSFDist = dist;
        startFinishIndex = i;
      }
    }

    samples.push({
      t: i / sampleCount,
      s: i * ds,
      position: pos,
      tangent,
      right,
      up,
      curvature: curv,
      bankAngle,
      halfWidth,
      racingLineOffset,
      brakingIntensity: braking[i],
      runoffLeft: 0,
      runoffRight: 0,
    });
  }

  // Re-index samples so index 0 is right at the Start/Finish line
  const rotated: TrackSample[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const src = samples[(i + startFinishIndex) % sampleCount];
    rotated.push({
      ...src,
      t: i / sampleCount,
      s: i * ds,
    });
  }

  // Precompute smooth outer-corner runoff shelves matching safetyMath gravel trap footprints
  // so gravel traps and tire barriers sit on level, driveable shelves instead of plunging off hillsides.
  const computeSideRunoff = (outsideSide: -1 | 1): number[] => {
    const flags = new Array<boolean>(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      const c = rotated[i].curvature;
      flags[i] = outsideSide === 1 ? c > 0.0092 : c < -0.0092;
    }
    // Fill tiny gaps (<= 4 samples) matching safetyMath.findContiguousSpans
    const filled = flags.slice();
    for (let i = 0; i < sampleCount; i++) {
      if (!flags[i]) {
        let leftTrue = false;
        let rightTrue = false;
        for (let k = 1; k <= 4; k++) {
          if (flags[(i - k + sampleCount) % sampleCount]) leftTrue = true;
          if (flags[(i + k) % sampleCount]) rightTrue = true;
        }
        if (leftTrue && rightTrue) filled[i] = true;
      }
    }

    const raw = new Array<number>(sampleCount).fill(0);
    for (let i = 0; i < sampleCount; i++) {
      if (!filled[i]) continue;
      const p = rotated[i].position;
      // Skip pit lane / paddock side along the main straight
      if (outsideSide === -1 && p.z > 74 && p.x > -168 && p.x < 176) continue;
      const depth = Math.min(14.5, 9.5 + Math.abs(rotated[i].curvature) * 240);
      // Cover gravel innerOffset (1.95) + depth + barrier/tire clearance (~4.0 m margin)
      raw[i] = 1.95 + depth + 4.0;
    }

    // Expand each high-curvature span by [-6, +8] (covering gravel trap entry/exit lead-in)
    // and cosine-taper over ±10 additional samples so the shelf blends naturally into hillside verges.
    const out = new Array<number>(sampleCount).fill(0);
    for (let i = 0; i < sampleCount; i++) {
      if (raw[i] <= 0) continue;
      const target = raw[i];
      for (let d = -16; d <= 18; d++) {
        const idx = (i + d + sampleCount) % sampleCount;
        let w = 1;
        if (d < -6) {
          w = smoothstep(-16, -6, d);
        } else if (d > 8) {
          w = 1 - smoothstep(8, 18, d);
        }
        const val = target * w;
        if (val > out[idx]) out[idx] = val;
      }
    }
    return out;
  };

  const runoffRightArr = computeSideRunoff(1);
  const runoffLeftArr = computeSideRunoff(-1);
  for (let i = 0; i < sampleCount; i++) {
    rotated[i].runoffRight = runoffRightArr[i];
    rotated[i].runoffLeft = runoffLeftArr[i];
  }

  // Build pit lane samples and smoothly conform BOTH junctions to exact main track surface elevation
  const pitRaw: Vec3[] = [];
  for (let i = 0; i < pitSampleCount; i++) {
    pitRaw.push(sampleOpenSpline(PIT_CONTROL_POINTS, i / (pitSampleCount - 1)));
  }

  // Helper to locate exact nearest main track left-edge Y without building full circuit yet
  const findNearestMainSurfaceY = (px: number, pz: number): number => {
    let bestD2 = Infinity;
    let bestSample = rotated[0];
    for (let k = 0; k < rotated.length; k++) {
      const sp = rotated[k].position;
      const d2 = (px - sp.x) * (px - sp.x) + (pz - sp.z) * (pz - sp.z);
      if (d2 < bestD2) {
        bestD2 = d2;
        bestSample = rotated[k];
      }
    }
    const dx = px - bestSample.position.x;
    const dz = pz - bestSample.position.z;
    const lat = clamp(dx * bestSample.right.x + dz * bestSample.right.z, -bestSample.halfWidth, bestSample.halfWidth);
    return bestSample.position.y + lat * Math.sin(bestSample.bankAngle);
  };

  // Conform entry (t in [0, 0.24]) and exit (t in [0.76, 1.0]) exactly to main road height
  const entryTargetY = findNearestMainSurfaceY(pitRaw[0].x, pitRaw[0].z);
  const exitTargetY = findNearestMainSurfaceY(pitRaw[pitSampleCount - 1].x, pitRaw[pitSampleCount - 1].z);
  const entryDelta = entryTargetY - pitRaw[0].y;
  const exitDelta = exitTargetY - pitRaw[pitSampleCount - 1].y;
  for (let i = 0; i < pitSampleCount; i++) {
    const t = i / (pitSampleCount - 1);
    const wEntry = 1 - smoothstep(0.0, 0.24, t);
    const wExit = smoothstep(0.76, 1.0, t);
    pitRaw[i].y += entryDelta * wEntry + exitDelta * wExit;
  }

  let pitLength = 0;
  const pitSamples: PitSample[] = [];
  for (let i = 0; i < pitSampleCount; i++) {
    const pos = pitRaw[i];
    if (i > 0) pitLength += vecLen(vecSub(pos, pitRaw[i - 1]));
    const prev = pitRaw[Math.max(0, i - 1)];
    const next = pitRaw[Math.min(pitSampleCount - 1, i + 1)];
    const tangent = vecNorm(vecSub(next, prev));
    const right = vecNorm(vecCross(tangent, worldUp));
    const up = vecNorm(vecCross(right, tangent));
    const t = i / (pitSampleCount - 1);
    // Gently taper pit lane width at entry/exit tips so merge wedge sits flush alongside main asphalt
    const entryFlare = smoothstep(0.0, 0.14, t);
    const exitFlare = 1 - smoothstep(0.86, 1.0, t);
    const halfWidth = lerp(2.6, 4.4, Math.min(entryFlare, exitFlare));
    pitSamples.push({
      t,
      s: pitLength,
      position: pos,
      tangent,
      right,
      up,
      halfWidth,
    });
  }

  return {
    samples: rotated,
    totalLength,
    pitSamples,
    pitLength,
    minElevation,
    maxElevation,
    startFinishIndex: 0,
    bounds: { minX, maxX, minZ, maxZ },
  };
}

export function getCircuitData(): CircuitData {
  if (!cachedCircuit) {
    cachedCircuit = buildCircuitData();
  }
  return cachedCircuit;
}

export interface NearestTrackResult {
  distance: number;
  signedOffset: number;
  sample: TrackSample;
  roadY: number;
  index: number;
}

/**
 * Finds the nearest point along the main track loop for terrain sculpting and prop grounding.
 */
export function queryNearestTrack(x: number, z: number, circuit = getCircuitData()): NearestTrackResult {
  const { samples } = circuit;
  const n = samples.length;
  // Coarse stride search first for fast terrain generation
  let bestIdx = 0;
  let bestD2 = Infinity;
  const stride = 6;
  for (let i = 0; i < n; i += stride) {
    const p = samples[i].position;
    const dx = x - p.x;
    const dz = z - p.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestIdx = i;
    }
  }
  // Fine local refinement
  let refinedIdx = bestIdx;
  for (let k = -stride; k <= stride; k++) {
    const idx = (bestIdx + k + n) % n;
    const p = samples[idx].position;
    const dx = x - p.x;
    const dz = z - p.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      refinedIdx = idx;
    }
  }

  const s = samples[refinedIdx];
  const dx = x - s.position.x;
  const dz = z - s.position.z;
  const signedOffset = dx * s.right.x + dz * s.right.z;
  const distance = Math.sqrt(bestD2);
  const clampedOffset = clamp(signedOffset, -(s.halfWidth + 2.5), s.halfWidth + 2.5);
  const roadY = s.position.y + clampedOffset * Math.sin(s.bankAngle);

  return {
    distance,
    signedOffset,
    sample: s,
    roadY,
    index: refinedIdx,
  };
}

/**
 * Returns the distance from (x, z) to the nearest pit lane segment.
 */
export function queryNearestPit(x: number, z: number, circuit = getCircuitData()): { distance: number; pitY: number; halfWidth: number } {
  let bestD2 = Infinity;
  let bestY = 2.0;
  let bestHW = 4.4;
  const { pitSamples } = circuit;
  for (let i = 0; i < pitSamples.length; i++) {
    const p = pitSamples[i].position;
    const dx = x - p.x;
    const dz = z - p.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestY = p.y;
      bestHW = pitSamples[i].halfWidth;
    }
  }
  return { distance: Math.sqrt(bestD2), pitY: bestY, halfWidth: bestHW };
}

/**
 * Master procedural terrain height function for Apex Valley Circuit.
 * Smoothly blends track roadbeds, flat pit paddock terrace, infield meadow,
 * and rolling European hills rising into a natural distant mountain valley.
 */
export function getTerrainHeight(x: number, z: number, circuit = getCircuitData()): number {
  const nearest = queryNearestTrack(x, z, circuit);
  const pit = queryNearestPit(x, z, circuit);

  // Rolling base European countryside hills
  const n1 = fbm2D(x * 0.0036 + 12.3, z * 0.0036 - 7.1, 4);
  const n2 = fbm2D(x * 0.0105 - 3.7, z * 0.0105 + 19.4, 3);
  const radial = Math.hypot(x * 0.80, (z + 185) * 0.92);

  // Gently sloped valley basin inside 3 km circuit rising into wooded ridges outside
  const basinRise = smoothstep(560, 1080, radial) * (62 + n1 * 56);
  const distantMountains = smoothstep(820, 1650, radial) * (115 + n1 * 135 + n2 * 28);
  const naturalHeight = 2.6 + (n1 - 0.35) * 18 + (n2 - 0.5) * 4.2 + basinRise + distantMountains;

  // Give the north ridge behind the extended crest a scenic wooded rise
  const northRidge = smoothstep(-410, -680, z) * smoothstep(640, 180, Math.abs(x)) * (18 + n1 * 24);
  let h = naturalHeight + northRidge;

  // Smooth flat paddock terrace beside main straight (ready for Step 3 pit garages & tower)
  const paddockX = smoothstep(168, 125, Math.abs(x));
  const paddockZ = smoothstep(24, 52, z) * smoothstep(102, 78, z);
  const paddockMask = paddockX * paddockZ;
  if (paddockMask > 0) {
    h = lerp(h, 1.92, paddockMask * 0.95);
  }

  // Smooth flat concourse terraces for Main Grandstand & Turn 1 Grandstand (+Z side of main straight)
  const gsMainMask = smoothstep(88, 74, Math.abs(x - 18)) * smoothstep(100, 108, z) * smoothstep(140, 128, z);
  if (gsMainMask > 0) {
    h = lerp(h, 1.88, gsMainMask * 0.98);
  }
  const gsT1Mask = smoothstep(42, 28, Math.abs(x - 144)) * smoothstep(102, 109, z) * smoothstep(138, 126, z);
  if (gsT1Mask > 0) {
    h = lerp(h, 2.25, gsT1Mask * 0.96);
  }

  // Softly blend toward pit lane surface
  const pitEdge = pit.halfWidth + 2.6;
  if (pit.distance < pitEdge + 16) {
    const pitBlend = 1 - smoothstep(pitEdge, pitEdge + 16, pit.distance);
    h = lerp(h, pit.pitY - 0.14, pitBlend);
  }

  // Softly blend toward main track corridor (always stays slightly below road edge so zero Z-fighting).
  // Extend the flat roadbed outward behind gravel traps on the outside of bends so runoffs stay level.
  const sideRunoff =
    nearest.signedOffset >= 0 ? nearest.sample.runoffRight : nearest.sample.runoffLeft;
  const roadEdge = nearest.sample.halfWidth + Math.max(1.85, sideRunoff);
  const shoulderBlend = 1 - smoothstep(roadEdge, roadEdge + 24, nearest.distance);
  const targetRoadbedY = nearest.roadY - 0.14;
  h = lerp(h, targetRoadbedY, shoulderBlend);

  // Guarantee terrain never pokes above asphalt inside road corridor
  if (nearest.distance < nearest.sample.halfWidth + 1.1) {
    h = Math.min(h, nearest.roadY - 0.16);
  }
  if (pit.distance < pit.halfWidth + 0.9) {
    h = Math.min(h, pit.pitY - 0.15);
  }

  return h;
}

/**
 * Computes exact point on the road surface for placing markings, decals, and future trackside props.
 */
export function getRoadSurfacePoint(sample: TrackSample, lateralOffset: number, yOffset = 0): Vec3 {
  return {
    x: sample.position.x + sample.right.x * lateralOffset + sample.up.x * yOffset,
    y: sample.position.y + sample.right.y * lateralOffset + sample.up.y * yOffset,
    z: sample.position.z + sample.right.z * lateralOffset + sample.up.z * yOffset,
  };
}
