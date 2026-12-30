import {
  getTerrainHeight,
  queryNearestPit,
  queryNearestTrack,
  type CircuitData,
  type TrackSample,
  type Vec3,
} from './apexTrackMath';
import {
  getBarrierOffsetAt,
  isPitCorridorSideLeft,
  queryGravelTrapAt,
  queryKerbAt,
  type SafetyLayout,
} from './safetyMath';

export type TrackSurface = 'asphalt' | 'kerb' | 'gravel' | 'grass';

export interface CarInput {
  throttle: number; // 0..1
  brake: number;    // 0..1
  steer: number;    // -1 (left) .. +1 (right)
  handbrake: boolean;
}

export interface CarState {
  x: number;
  y: number;
  z: number;
  /** World-space yaw angle in radians; forward vector is (sin(heading), 0, cos(heading)) */
  heading: number;
  /** Forward speed in m/s (negative when reversing) */
  speed: number;
  /** Visual front wheel steer angle in radians */
  steerAngle: number;
  /** Cumulative wheel rotation in radians */
  wheelSpin: number;
  /** Chassis forward pitch (rad) following terrain slope + accel/brake squat */
  pitch: number;
  /** Chassis roll (rad) following track banking + cornering body roll */
  roll: number;
  /** Exact road-plane pitch (rad) aligning wheels & contact shadow to slope */
  roadPitch: number;
  /** Exact road-plane roll (rad) aligning wheels & contact shadow to banking */
  roadRoll: number;
  braking: boolean;
  gear: number; // -1 = R, 0 = N, 1..6
  rpm: number;  // 0..1 normalized
  surface: TrackSurface;
  offTrack: boolean;
  lap: number;
  lapTimeMs: number;
  lastLapMs: number | null;
  bestLapMs: number | null;
  checkpointMask: number; // bitmask of sectors 1..3 passed
  trackIndex: number;
  trackProgress: number; // 0..1
}

export interface InterpolatedTrackPoint {
  position: Vec3;
  tangent: Vec3;
  right: Vec3;
  up: Vec3;
  halfWidth: number;
  bankAngle: number;
}

const CAR_HALF_WIDTH = 1.05;
const MAX_FORWARD_SPEED = 68; // ~245 km/h
const MAX_REVERSE_SPEED = -16; // ~58 km/h
const WHEEL_RADIUS = 0.34;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function normalizeAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

function lerpAngle(a: number, b: number, t: number): number {
  return a + normalizeAngle(b - a) * t;
}

function lerpVec(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

function normVec(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/**
 * Smoothly interpolates track frame properties at arc length `s` along the closed loop.
 */
export function sampleTrackInterpolated(s: number, circuit: CircuitData): InterpolatedTrackPoint {
  const { samples, totalLength } = circuit;
  const n = samples.length;
  const wrapped = ((s % totalLength) + totalLength) % totalLength;

  // Approximate index then refine locally
  let idx = Math.floor((wrapped / totalLength) * n) % n;
  let safety = 0;
  while (safety++ < n) {
    const cur = samples[idx];
    const nxt = samples[(idx + 1) % n];
    const segLen = nxt.s >= cur.s ? nxt.s - cur.s : totalLength - cur.s + nxt.s;
    const dist = wrapped >= cur.s ? wrapped - cur.s : totalLength - cur.s + wrapped;
    if (dist <= segLen || segLen <= 1e-5) {
      const u = segLen > 1e-5 ? clamp(dist / segLen, 0, 1) : 0;
      return {
        position: lerpVec(cur.position, nxt.position, u),
        tangent: normVec(lerpVec(cur.tangent, nxt.tangent, u)),
        right: normVec(lerpVec(cur.right, nxt.right, u)),
        up: normVec(lerpVec(cur.up, nxt.up, u)),
        halfWidth: cur.halfWidth + (nxt.halfWidth - cur.halfWidth) * u,
        bankAngle: cur.bankAngle + (nxt.bankAngle - cur.bankAngle) * u,
      };
    }
    idx = (idx + 1) % n;
  }

  const f = samples[0];
  return {
    position: { ...f.position },
    tangent: { ...f.tangent },
    right: { ...f.right },
    up: { ...f.up },
    halfWidth: f.halfWidth,
    bankAngle: f.bankAngle,
  };
}

/**
 * Computes interpolated road Y, slope pitch, and banking roll at world (x, z)
 * using the nearest pair of track samples so the car hugs crests and banking smoothly.
 */
function sampleGroundHeight(
  x: number,
  z: number,
  nearestIdx: number,
  circuit: CircuitData,
  safetyLayout: SafetyLayout
): {
  y: number;
  tangent: Vec3;
  right: Vec3;
  up: Vec3;
  halfWidth: number;
  signedOffset: number;
  s: number;
  bankAngle: number;
  offRoadBlend: number;
} {
  const { samples, totalLength } = circuit;
  const n = samples.length;
  const cur: TrackSample = samples[nearestIdx];
  const prev = samples[(nearestIdx - 1 + n) % n];
  const next = samples[(nearestIdx + 1) % n];

  const dx = x - cur.position.x;
  const dz = z - cur.position.z;
  const along = dx * cur.tangent.x + dz * cur.tangent.z;

  let a = cur;
  let b = next;
  if (along < 0) {
    a = prev;
    b = cur;
  }

  const segDx = b.position.x - a.position.x;
  const segDz = b.position.z - a.position.z;
  const segLen2 = Math.max(1e-5, segDx * segDx + segDz * segDz);
  const u = clamp(((x - a.position.x) * segDx + (z - a.position.z) * segDz) / segLen2, 0, 1);

  const pos = lerpVec(a.position, b.position, u);
  const tangent = normVec(lerpVec(a.tangent, b.tangent, u));
  const right = normVec(lerpVec(a.right, b.right, u));
  const up = normVec(lerpVec(a.up, b.up, u));
  const halfWidth = a.halfWidth + (b.halfWidth - a.halfWidth) * u;
  const bankAngle = a.bankAngle + (b.bankAngle - a.bankAngle) * u;
  const segLenS = b.s >= a.s ? b.s - a.s : totalLength - a.s + b.s;
  const s = (a.s + segLenS * u) % totalLength;

  const offX = x - pos.x;
  const offZ = z - pos.z;
  const signedOffset = offX * right.x + offZ * right.z;
  const roadEdgeClamped = clamp(signedOffset, -(halfWidth + 2.5), halfWidth + 2.5);
  const roadY = pos.y + roadEdgeClamped * Math.sin(bankAngle);

  const distFromCenter = Math.abs(signedOffset);
  const side: -1 | 1 = signedOffset >= 0 ? 1 : -1;
  const distFromEdge = distFromCenter - halfWidth;
  // Match rendered asphalt crown cross-section (+0.032 m at center tapering to ~0 at edges)
  const crownRatio = clamp(distFromCenter / Math.max(0.1, halfWidth), 0, 1);
  const crownY = distFromCenter <= halfWidth ? 0.032 * (1 - crownRatio * 0.55) : 0;
  // Match rendered gentle shoulder runoff (-0.012 m at edge to -0.085 m at fence) so cars never drop into a trench
  const shoulderDrop =
    distFromEdge > 0 ? clamp(0.012 + (distFromEdge / 3.9) * 0.073, 0.012, 0.085) : 0;
  const kerb = queryKerbAt(nearestIdx, side, distFromEdge, n, safetyLayout.kerbs);
  let y = roadY + (kerb.onKerb ? kerb.liftY + kerb.sausageLift : crownY - shoulderDrop);
  let offRoadBlend = 0;
  if (distFromEdge > 3.9 && !kerb.onKerb) {
    // Only blend toward raw recessed terrain behind the fence line
    const gravel = queryGravelTrapAt(nearestIdx, side, distFromEdge, n, safetyLayout.gravelTraps);
    const terrainY = getTerrainHeight(x, z, circuit) + (gravel.inGravel ? gravel.moundOffset : 0);
    offRoadBlend = clamp((distFromEdge - 3.9) / 1.4, 0, 1);
    y = y + (terrainY - y) * offRoadBlend;
  } else if (distFromEdge > 0 && !kerb.onKerb) {
    // Slight chassis compliance on grass shoulder while staying flush with the gentle slope
    offRoadBlend = clamp(distFromEdge / 2.0, 0, 0.35);
  }

  return { y, tangent, right, up, halfWidth, signedOffset, s, bankAngle, offRoadBlend };
}

function samplePointSurfaceY(
  x: number,
  z: number,
  circuit: CircuitData,
  safetyLayout: SafetyLayout
): number {
  const nearest = queryNearestTrack(x, z, circuit);
  return sampleGroundHeight(x, z, nearest.index, circuit, safetyLayout).y;
}

function computeGearAndRpm(speedMs: number): { gear: number; rpm: number } {
  if (speedMs < -0.5) {
    return { gear: -1, rpm: clamp(Math.abs(speedMs) / 16, 0.2, 1) };
  }
  if (Math.abs(speedMs) < 0.6) {
    return { gear: 1, rpm: 0.12 };
  }
  const speedKmh = speedMs * 3.6;
  const thresholds = [0, 48, 86, 128, 172, 212, 255];
  let gear = 1;
  for (let g = 1; g <= 6; g++) {
    if (speedKmh >= thresholds[g - 1]) gear = g;
  }
  const low = thresholds[gear - 1];
  const high = thresholds[gear];
  const ratio = clamp((speedKmh - low) / Math.max(1, high - low), 0, 1);
  return { gear, rpm: clamp(0.28 + ratio * 0.68, 0.15, 0.99) };
}

export function createInitialCarState(circuit: CircuitData): CarState {
  // Park just behind the start/finish line centered cleanly under the gantry
  const startS = circuit.totalLength - 8.5;
  const pt = sampleTrackInterpolated(startS, circuit);
  const heading = Math.atan2(pt.tangent.x, pt.tangent.z);
  const slopePitch = -Math.asin(clamp(pt.tangent.y, -0.45, 0.45));
  return {
    x: pt.position.x,
    y: pt.position.y,
    z: pt.position.z,
    heading,
    speed: 0,
    steerAngle: 0,
    wheelSpin: 0,
    pitch: slopePitch,
    roll: -pt.bankAngle,
    roadPitch: slopePitch,
    roadRoll: -pt.bankAngle,
    braking: false,
    gear: 1,
    rpm: 0.12,
    surface: 'asphalt',
    offTrack: false,
    lap: 1,
    lapTimeMs: 0,
    lastLapMs: null,
    bestLapMs: null,
    checkpointMask: 0,
    trackIndex: circuit.samples.length - 4,
    trackProgress: startS / circuit.totalLength,
  };
}

function classifySurface(
  absOffset: number,
  halfWidth: number,
  onKerb: boolean,
  inGravel: boolean
): TrackSurface {
  if (onKerb) return 'kerb';
  if (absOffset <= halfWidth + 0.15) return 'asphalt';
  if (inGravel) return 'gravel';
  return 'grass';
}

export function stepCarPhysics(
  state: CarState,
  input: CarInput,
  rawDt: number,
  circuit: CircuitData,
  safetyLayout: SafetyLayout
): CarState {
  const dt = clamp(rawDt, 0.001, 0.05);
  const n = circuit.samples.length;

  const prevNearest = queryNearestTrack(state.x, state.z, circuit);
  const prevProgress = prevNearest.sample.t;
  const absOffPrev = Math.abs(prevNearest.signedOffset);
  const sidePrev: -1 | 1 = prevNearest.signedOffset >= 0 ? 1 : -1;
  const prevDistFromEdge = absOffPrev - prevNearest.sample.halfWidth;

  const prevKerb = queryKerbAt(
    prevNearest.index,
    sidePrev,
    prevDistFromEdge,
    n,
    safetyLayout.kerbs
  );
  const prevGravel = queryGravelTrapAt(
    prevNearest.index,
    sidePrev,
    prevDistFromEdge,
    n,
    safetyLayout.gravelTraps
  );
  const surface = classifySurface(
    absOffPrev,
    prevNearest.sample.halfWidth,
    prevKerb.onKerb,
    prevGravel.inGravel
  );
  const offTrack = surface === 'gravel' || surface === 'grass';

  // Longitudinal acceleration, braking & surface drag
  const throttle = clamp(input.throttle, 0, 1);
  const brake = clamp(input.brake, 0, 1);
  const steerInput = clamp(input.steer, -1, 1);

  let accel = 0;
  let braking = false;
  let speed = state.speed;

  // Slightly punchier low-end torque so driving feels lively from a standing start
  const speedRatio = clamp(Math.max(0, speed) / MAX_FORWARD_SPEED, 0, 1);
  const engineForce = 24.5 * (1 - 0.56 * speedRatio * speedRatio);

  if (throttle > 0.01) {
    accel += throttle * engineForce;
  }

  if (brake > 0.01) {
    if (speed > 1.2) {
      accel -= brake * 38.0;
      braking = true;
    } else {
      // Smooth reverse when nearly stopped
      accel -= brake * 12.5;
      if (speed >= -0.2) braking = true;
    }
  }

  if (input.handbrake) {
    const sign = speed >= 0 ? 1 : -1;
    if (Math.abs(speed) > 0.2) {
      accel -= sign * 28.0;
      braking = true;
    } else {
      speed = 0;
    }
  }

  // Rolling & aerodynamic drag scaled by surface
  const baseDrag = 0.24 + 0.0046 * speed * Math.abs(speed);
  const surfaceDrag = surface === 'gravel' ? 2.8 : surface === 'grass' ? 1.85 : surface === 'kerb' ? 0.35 : 0;
  accel -= baseDrag * Math.sign(speed);
  if (Math.abs(speed) > 0.1) {
    accel -= surfaceDrag * Math.sign(speed) * (0.45 + 0.55 * Math.min(1, Math.abs(speed) / 14));
  }

  speed += accel * dt;

  // Gentle coast settle at crawl speed
  if (throttle < 0.01 && brake < 0.01 && Math.abs(speed) < 0.25) {
    speed = 0;
  }

  const maxSpeed = surface === 'gravel' ? 26 : surface === 'grass' ? 32 : MAX_FORWARD_SPEED;
  speed = clamp(speed, MAX_REVERSE_SPEED, maxSpeed);

  // Speed-sensitive steering (note: positive steerInput = right turn -> decreases yaw heading in (sin, cos)!)
  const absSpeed = Math.abs(speed);
  const speedSteerFactor = clamp(1 - (absSpeed / MAX_FORWARD_SPEED) * 0.52, 0.48, 1.0);
  const targetSteerAngle = -steerInput * 0.46 * speedSteerFactor;
  const steerAngle = state.steerAngle + (targetSteerAngle - state.steerAngle) * Math.min(1, dt * 11);

  const grip = surface === 'gravel' ? 0.62 : surface === 'grass' ? 0.72 : input.handbrake ? 1.28 : 1.0;
  const turnDir = speed >= 0 ? 1 : -1;
  // Bicycle-style yaw rate clamped so high speed stays crisp & controllable on mobile touch buttons
  const lowSpeedRamp = clamp(absSpeed / 5.5, 0, 1);
  const yawRate = steerAngle * (2.65 * grip) * lowSpeedRamp * (0.55 + 0.45 * clamp(absSpeed / 22, 0, 1)) * turnDir;
  let heading = normalizeAngle(state.heading + yawRate * dt);

  // Advance world position
  let x = state.x + Math.sin(heading) * speed * dt;
  let z = state.z + Math.cos(heading) * speed * dt;

  // Soft barrier containment matching actual Armco wall offsets from safetyMath
  const nearest = queryNearestTrack(x, z, circuit);
  const side: -1 | 1 = nearest.signedOffset >= 0 ? 1 : -1;
  let maxLateral =
    nearest.sample.halfWidth +
    getBarrierOffsetAt(nearest.index, side, n, safetyLayout.gravelTraps) -
    CAR_HALF_WIDTH;

  // Respect pit wall corridor on left side of main straight
  if (side === -1 && isPitCorridorSideLeft(nearest.sample)) {
    const pit = queryNearestPit(x, z, circuit);
    if (pit.distance < pit.halfWidth + 4.5) {
      maxLateral = Math.max(maxLateral, Math.abs(nearest.signedOffset) + 1.0);
    } else {
      maxLateral = nearest.sample.halfWidth + 2.8 - CAR_HALF_WIDTH;
    }
  }

  let lat = nearest.signedOffset;
  let impactPitch = 0;
  let impactRoll = 0;
  if (Math.abs(lat) > maxLateral) {
    const clampedLat = Math.sign(lat) * maxLateral;
    const push = clampedLat - lat;
    x += nearest.sample.right.x * push;
    z += nearest.sample.right.z * push;
    lat = clampedLat;
    // Realistic angle-dependent barrier response using horizontal velocity relative to wall
    const rLenH = Math.hypot(nearest.sample.right.x, nearest.sample.right.z) || 1;
    const nX = (side * nearest.sample.right.x) / rLenH;
    const nZ = (side * nearest.sample.right.z) / rLenH;
    const tLenH = Math.hypot(nearest.sample.tangent.x, nearest.sample.tangent.z) || 1;
    const tX = nearest.sample.tangent.x / tLenH;
    const tZ = nearest.sample.tangent.z / tLenH;
    const moveSign = speed >= 0 ? 1 : -1;
    const velDirX = Math.sin(heading) * moveSign;
    const velDirZ = Math.cos(heading) * moveSign;
    const intoWall = velDirX * nX + velDirZ * nZ;

    if (intoWall > 0.02) {
      const alongWall = velDirX * tX + velDirZ * tZ;
      const shockScale = Math.min(1, absSpeed / 25);

      if (intoWall >= 0.85) {
        // Direct / steep head-on impact: absorb energy and rebound straight back without turning forward
        if (absSpeed > 5.0) {
          speed = -moveSign * Math.min(3.8, absSpeed * 0.16);
          const rebound = Math.min(0.24, absSpeed * 0.008);
          x -= nX * rebound;
          z -= nZ * rebound;
          lat -= side * rebound;
        } else {
          speed *= 0.25;
          if (Math.abs(speed) < 0.4) speed = 0;
        }
        impactPitch = moveSign * intoWall * shockScale * 0.065;
      } else if (intoWall >= 0.38) {
        // Medium angled crash: heavy speed scrub, small bounce clear of rail, gentle deflection only if clearly angled
        if (absSpeed > 0.35) {
          speed *= Math.max(0.7, 1 - intoWall * 0.28);
          const bounce = Math.min(0.18, intoWall * absSpeed * 0.004);
          x -= nX * bounce;
          z -= nZ * bounce;
          lat -= side * bounce;
          if (Math.abs(alongWall) > 0.18) {
            const wallSign = alongWall > 0 ? 1 : -1;
            const trackYaw = Math.atan2(tX, tZ);
            const travelYaw = wallSign === 1 ? trackYaw : normalizeAngle(trackYaw + Math.PI);
            const alignTarget = moveSign === 1 ? travelYaw : normalizeAngle(travelYaw + Math.PI);
            const deflectRate = 1.6 + Math.abs(alongWall) * 3.8;
            heading = lerpAngle(heading, alignTarget, Math.min(1, dt * deflectRate));
          }
        } else {
          speed *= 0.4;
        }
        impactPitch = moveSign * intoWall * shockScale * 0.04;
        impactRoll = side * shockScale * 0.045;
      } else {
        // Shallow glancing scrape: brush smoothly along the rail keeping most speed and travel direction
        if (absSpeed > 0.35) {
          speed *= Math.max(0.88, 1 - intoWall * 0.16);
          const wallSign = alongWall >= 0 ? 1 : -1;
          const trackYaw = Math.atan2(tX, tZ);
          const travelYaw = wallSign === 1 ? trackYaw : normalizeAngle(trackYaw + Math.PI);
          const alignTarget = moveSign === 1 ? travelYaw : normalizeAngle(travelYaw + Math.PI);
          const deflectRate = 2.0 + intoWall * 4.5;
          heading = lerpAngle(heading, alignTarget, Math.min(1, dt * deflectRate));
        }
        impactRoll = side * shockScale * 0.028;
      }
    }
  }

  // Kerb & apex sausage-curb collision check across car body + wheels
  const kerbCheck = queryKerbAt(
    nearest.index,
    side,
    Math.abs(lat) - nearest.sample.halfWidth,
    n,
    safetyLayout.kerbs
  );
  if (kerbCheck.isSausage && absSpeed > 3) {
    // Solid bump deflection nudges the car gently back toward the track when cutting deep over a sausage curb
    const inward = -side * 0.14;
    x += nearest.sample.right.x * inward;
    z += nearest.sample.right.z * inward;
    lat += inward;
    speed *= 0.94;
  }

  // Ground car height, slope pitch, and roll to asphalt, raised kerbs, or off-track grass
  const ground = sampleGroundHeight(x, z, nearest.index, circuit, safetyLayout);
  const forwardX = Math.sin(heading);
  const forwardZ = Math.cos(heading);
  // With forward = (sin(h), 0, cos(h)) and up = +Y, local left (+X at h=0) is (cos(h), 0, -sin(h))
  const leftCarX = Math.cos(heading);
  const leftCarZ = -Math.sin(heading);

  // Exact road-plane pitch & roll projected onto car heading (handles diagonal/drifting angles smoothly)
  const ny = Math.max(0.25, ground.up.y);
  const dotForwardN = ground.up.x * forwardX + ground.up.z * forwardZ;
  const dotLeftN = ground.up.x * leftCarX + ground.up.z * leftCarZ;
  let slopePitch = clamp(Math.atan2(dotForwardN, ny), -0.45, 0.45);
  let groundRoll = clamp(Math.atan2(-dotLeftN, ny), -0.45, 0.45);

  if (ground.offRoadBlend > 0.01 || kerbCheck.onKerb) {
    // Sample surface height across the car's footprint so chassis hugs sloped grass & raised beveled kerbs
    const halfLen = 1.45;
    const halfTrack = 0.85;
    const yFront = samplePointSurfaceY(x + forwardX * halfLen, z + forwardZ * halfLen, circuit, safetyLayout);
    const yBack = samplePointSurfaceY(x - forwardX * halfLen, z - forwardZ * halfLen, circuit, safetyLayout);
    const yLeft = samplePointSurfaceY(x + leftCarX * halfTrack, z + leftCarZ * halfTrack, circuit, safetyLayout);
    const yRight = samplePointSurfaceY(x - leftCarX * halfTrack, z - leftCarZ * halfTrack, circuit, safetyLayout);
    const terrainPitch = -Math.atan2(yFront - yBack, halfLen * 2);
    // Positive Z rotation lifts local left (+X at h=0) upward
    const terrainRoll = Math.atan2(yLeft - yRight, halfTrack * 2);
    const w = kerbCheck.onKerb ? Math.max(ground.offRoadBlend, 0.92) : ground.offRoadBlend;
    slopePitch = slopePitch + (clamp(terrainPitch, -0.45, 0.45) - slopePitch) * w;
    groundRoll = groundRoll + (clamp(terrainRoll, -0.45, 0.45) - groundRoll) * w;
  }

  // Tactile rumble vibration on kerbs and sharp kick on apex sausage curbs
  let rumblePitch = 0;
  let rumbleRoll = 0;
  if (kerbCheck.onKerb && absSpeed > 1.5) {
    const rumbleSpeed = clamp(absSpeed / 30, 0.15, 1.0);
    const phase = ground.s * 3.8;
    rumblePitch = Math.sin(phase) * 0.018 * kerbCheck.rumbleFactor * rumbleSpeed;
    rumbleRoll = Math.cos(phase * 1.15) * 0.028 * kerbCheck.rumbleFactor * rumbleSpeed;
    if (kerbCheck.isSausage) {
      rumblePitch += 0.055 * rumbleSpeed;
      rumbleRoll += side * 0.065 * rumbleSpeed;
    }
  }

  const accelPitch = clamp(-accel * 0.0022, -0.045, 0.045);
  const lateralG = clamp(yawRate * absSpeed * 0.0038, -0.08, 0.08);
  const targetPitch = slopePitch + accelPitch + rumblePitch + impactPitch;
  const targetRoll = groundRoll - lateralG + rumbleRoll + impactRoll;

  const roadTiltRate = kerbCheck.onKerb ? 24 : 18;
  const roadTiltAlpha = 1 - Math.exp(-roadTiltRate * dt);
  const roadPitch = state.roadPitch + (slopePitch - state.roadPitch) * roadTiltAlpha;
  const roadRoll = state.roadRoll + (groundRoll - state.roadRoll) * roadTiltAlpha;

  const tiltRate = kerbCheck.onKerb ? 18 : offTrack ? 6.5 : 10;
  const tiltAlpha = 1 - Math.exp(-tiltRate * dt);
  const pitch = state.pitch + (targetPitch - state.pitch) * tiltAlpha;
  const roll = state.roll + (targetRoll - state.roll) * tiltAlpha;
  const yRate = kerbCheck.onKerb ? 26 : ground.offRoadBlend > 0.01 || offTrack ? 8.5 : 20;
  const yAlpha = 1 - Math.exp(-yRate * dt);
  const maxYOffset = ground.offRoadBlend > 0.01 || offTrack ? 0.45 : 0.35;
  const y = clamp(state.y + (ground.y - state.y) * yAlpha, ground.y - maxYOffset, ground.y + maxYOffset);
  const wheelSpin = state.wheelSpin + (speed / WHEEL_RADIUS) * dt;

  // Lap & checkpoint tracking (4 sectors)
  const progress = ground.s / circuit.totalLength;
  let checkpointMask = state.checkpointMask;
  if (progress >= 0.2 && progress < 0.45) checkpointMask |= 1;
  else if (progress >= 0.45 && progress < 0.72) checkpointMask |= 2;
  else if (progress >= 0.72 && progress < 0.96) checkpointMask |= 4;

  let lap = state.lap;
  let lapTimeMs = state.lapTimeMs + dt * 1000;
  let lastLapMs = state.lastLapMs;
  let bestLapMs = state.bestLapMs;

  // Crossed start/finish line forward after hitting all 3 sector checkpoints
  if (prevProgress > 0.85 && progress < 0.15 && checkpointMask === 7) {
    lastLapMs = lapTimeMs;
    bestLapMs = bestLapMs === null ? lapTimeMs : Math.min(bestLapMs, lapTimeMs);
    lap += 1;
    lapTimeMs = 0;
    checkpointMask = 0;
  }

  const { gear, rpm } = computeGearAndRpm(speed);

  return {
    x,
    y,
    z,
    heading,
    speed,
    steerAngle,
    wheelSpin,
    pitch,
    roll,
    roadPitch,
    roadRoll,
    braking,
    gear,
    rpm,
    surface,
    offTrack,
    lap,
    lapTimeMs,
    lastLapMs,
    bestLapMs,
    checkpointMask,
    trackIndex: nearest.index,
    trackProgress: progress,
  };
}
