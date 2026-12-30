import {
  type CircuitData,
  fbm2D,
  getTerrainHeight,
  queryNearestPit,
  queryNearestTrack,
} from './apexTrackMath';
import { buildSafetyLayout, getBarrierOffsetAt } from './safetyMath';
import { buildArchitectureLayout, type ArchFootprint } from './architectureMath';
import { buildTracksideLayout } from './tracksideMath';

export interface PineSpec {
  x: number;
  y: number;
  z: number;
  height: number;
  radius: number;
  rotationY: number;
  tiltX: number;
  tiltZ: number;
  colorHex: number;
}

export interface BroadleafSpec {
  x: number;
  y: number;
  z: number;
  height: number;
  crownRadius: number;
  rotationY: number;
  tiltX: number;
  tiltZ: number;
  colorHex: number;
}

export interface BushSpec {
  x: number;
  y: number;
  z: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  rotationY: number;
  colorHex: number;
}

export interface GrassTuftSpec {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotationY: number;
  colorHex: number;
}

export interface RockSpec {
  x: number;
  y: number;
  z: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  rotationX: number;
  rotationY: number;
  rotationZ: number;
  colorHex: number;
}

export interface FoliageLayout {
  pines: PineSpec[];
  broadleafs: BroadleafSpec[];
  bushes: BushSpec[];
  grassTufts: GrassTuftSpec[];
  rocks: RockSpec[];
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function isInsideFootprint(x: number, z: number, fp: ArchFootprint, margin: number): boolean {
  const dx = x - fp.centerX;
  const dz = z - fp.centerZ;
  const cos = Math.cos(-fp.rotationY);
  const sin = Math.sin(-fp.rotationY);
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  return Math.abs(lx) < fp.width * 0.5 + margin && Math.abs(lz) < fp.depth * 0.5 + margin;
}

function isInPaddockOrConcourse(x: number, z: number): boolean {
  // Paddock asphalt apron + pit garage + race control + timing pylon east lawn buffer
  if (x > -95 && x < 106 && z > 35 && z < 73) return true;
  // Main Grandstand + front/side viewing concourse corridor
  if (x > -52 && x < 88 && z > 98 && z < 142) return true;
  // Turn 1 Grandstand + viewing apron
  if (x > 106 && x < 182 && z > 98 && z < 141) return true;
  // Keep Overview camera sightline corridor open right in front of grandstands
  if (x > -240 && x < -45 && z > 102 && z < 360) {
    return true;
  }
  return false;
}

function isNearKeyCamera(x: number, z: number): boolean {
  const cams: Array<[number, number, number]> = [
    [-148, 342, 42], // overview
    [-56, 94.8, 18], // grid
    [195, 118, 22],  // turn1
    [130, 42, 18],   // scurves
    [-94, 69.5, 16], // pitlane
    [168, 97, 16],   // asphalt
  ];
  for (const [cx, cz, r] of cams) {
    if (Math.hypot(x - cx, z - cz) < r) return true;
  }
  return false;
}

// Subtle near-white multiplicative tints so photorealistic botanical textures stay crisp & vivid
const PINE_PALETTE = [
  0xeef4eb,
  0xe2ece0,
  0xf2f5ee,
  0xd7e4d5,
  0xe8efe2,
  0xdde7dc,
  0xedf2e3,
];

const BROADLEAF_PALETTE = [
  0xf2f5ec,
  0xe8efe0,
  0xf6f8ef,
  0xdfebd8,
  0xedf2e4,
  0xefe6cc, // subtle late-summer warm olive tint
  0xe6dec2,
];

const BUSH_PALETTE = [0xe8efe2, 0xf2f5ec, 0xdce6d6, 0xedf2e3, 0xe2e8d4];
const TUFT_PALETTE = [0x596e35, 0x67793a, 0x73803f, 0x4c6230, 0x808142];
const ROCK_PALETTE = [0x787b7d, 0x6a6e72, 0x868580, 0x5f6368, 0x7e7a72];

export interface FoliagePrebuiltLayouts {
  safety?: ReturnType<typeof buildSafetyLayout>;
  arch?: ReturnType<typeof buildArchitectureLayout>;
  trackside?: ReturnType<typeof buildTracksideLayout>;
}

/**
 * Generates deterministic, clearance-safe placements for Step 5 natural foliage:
 * multi-species 3D conifers, broadleaf trees, shrubs, barrier-seam grass tufts, and rocks.
 */
export function buildFoliageLayout(
  circuit: CircuitData,
  prebuilt?: FoliagePrebuiltLayouts
): FoliageLayout {
  const rng = mulberry32(42026);
  const { samples } = circuit;
  const n = samples.length;
  const safety = prebuilt?.safety ?? buildSafetyLayout(circuit);
  const arch = prebuilt?.arch ?? buildArchitectureLayout(circuit);
  const trackside = prebuilt?.trackside ?? buildTracksideLayout(circuit, { safety, arch });
  const buildings = [
    arch.pitGarage,
    arch.raceControl,
    arch.grandstandMain,
    arch.grandstandT1,
  ];

  // Collect tall vertical props to keep trees from clipping right into floodlights/pylon/towers
  const tallProps: Array<[number, number, number]> = [
    [trackside.timingPylon.x, trackside.timingPylon.z, 7.5],
    ...trackside.floodlights.map((f): [number, number, number] => [f.x, f.z, 6.0]),
    ...trackside.broadcastTowers.map((b): [number, number, number] => [b.x, b.z, 7.0]),
    ...trackside.flagpoles.map((f): [number, number, number] => [f.x, f.z, 3.8]),
  ];

  const isClearOfPropsAndBuildings = (x: number, z: number, margin: number): boolean => {
    if (isInPaddockOrConcourse(x, z)) return false;
    if (isNearKeyCamera(x, z)) return false;
    if (buildings.some((fp) => isInsideFootprint(x, z, fp, margin))) return false;
    for (const [px, pz, pr] of tallProps) {
      if (Math.hypot(x - px, z - pz) < pr) return false;
    }
    return true;
  };

  const pines: PineSpec[] = [];
  const broadleafs: BroadleafSpec[] = [];
  const bushes: BushSpec[] = [];
  const grassTufts: GrassTuftSpec[] = [];
  const rocks: RockSpec[] = [];

  // 1. Primary Grove & Plume trees wrapping valley ridges, back loop & distant hills
  let pineAttempts = 0;
  const targetPines = 1580;
  while (pines.length < targetPines && pineAttempts < 32000) {
    pineAttempts++;
    const isOuter = rng() < 0.56;
    let x: number;
    let z: number;

    // 48% buddy-spawn near an existing tree to build tight, layered *Witness* groves instead of polka dots
    if (pines.length > 24 && rng() < 0.48) {
      const anchor = pines[Math.floor(rng() * pines.length)];
      const a = rng() * Math.PI * 2;
      const d = 6.2 + rng() * 11.5;
      x = anchor.x + Math.cos(a) * d;
      z = anchor.z + Math.sin(a) * d;
    } else {
      const angle = rng() * Math.PI * 2;
      const radius = isOuter ? 410 + rng() * 460 : 95 + rng() * 390;
      x = Math.cos(angle) * radius * 1.18;
      z = -195 + Math.sin(angle) * radius * 0.92;

      // Organic woodland grove noise mask so meadows and forests breathe naturally
      const forestMask = fbm2D(x * 0.0058 + 5.2, z * 0.0058 + 8.7, 3);
      if (!isOuter && forestMask < 0.40) continue;
      if (isOuter && forestMask < 0.24) continue;
    }

    // Keep the immediate infield meadow south of the mid-valley S-curves partially open for grand sightlines
    if (x > -175 && x < 145 && z > -65 && z < 35 && rng() < 0.80) continue;

    if (!isClearOfPropsAndBuildings(x, z, 6.5)) continue;

    const nearest = queryNearestTrack(x, z, circuit);
    const barrierClear = getBarrierOffsetAt(nearest.index, nearest.signedOffset >= 0 ? 1 : -1, n, safety.gravelTraps);
    const reqDist = nearest.sample.halfWidth + barrierClear + 7.2;
    if (nearest.distance < reqDist) continue;

    const pit = queryNearestPit(x, z, circuit);
    if (pit.distance < pit.halfWidth + 8.5) continue;

    // Tighter spacing so neighboring canopies softly interlock into lush woodland masses
    const minSpace = isOuter ? 5.6 : 6.2;
    let tooClose = false;
    for (let i = Math.max(0, pines.length - 260); i < pines.length; i++) {
      if (Math.hypot(x - pines[i].x, z - pines[i].z) < minSpace) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const y = getTerrainHeight(x, z, circuit);
    // Mix tall canopy trees with shorter young understory siblings for natural height stepping
    const isSubTree = rng() < 0.28;
    const baseH = isOuter ? 13.5 : 10.2;
    const height = isSubTree
      ? (baseH * 0.62) + rng() * 3.8
      : baseH + rng() * 9.8;
    pines.push({
      x,
      y: y - 0.35, // seat trunk firmly into sloped hillsides
      z,
      height,
      radius: height * (0.24 + rng() * 0.06),
      rotationY: rng() * Math.PI * 2,
      tiltX: (rng() - 0.5) * 0.055,
      tiltZ: (rng() - 0.5) * 0.055,
      colorHex: PINE_PALETTE[Math.floor(rng() * PINE_PALETTE.length)],
    });
  }

  // 2. Broadleaf / Deciduous Trees (lower valley groves, grandstand flanks, paddock edge accents)
  let oakAttempts = 0;
  const targetOaks = 340;
  while (broadleafs.length < targetOaks && oakAttempts < 11000) {
    oakAttempts++;
    let x: number;
    let z: number;

    if (broadleafs.length > 10 && rng() < 0.44) {
      const anchor = broadleafs[Math.floor(rng() * broadleafs.length)];
      const a = rng() * Math.PI * 2;
      const d = 6.5 + rng() * 12.0;
      x = anchor.x + Math.cos(a) * d;
      z = anchor.z + Math.sin(a) * d;
    } else {
      x = (rng() - 0.5) * 1240;
      z = -195 + (rng() - 0.5) * 860;
      const groveMask = fbm2D(x * 0.0072 - 11.4, z * 0.0072 + 3.1, 3);
      if (groveMask < 0.38) continue;
    }
    const radial = Math.hypot(x * 0.80, (z + 195) * 0.94);
    if (radial > 620) continue;

    if (!isClearOfPropsAndBuildings(x, z, 7.0)) continue;

    const nearest = queryNearestTrack(x, z, circuit);
    const barrierClear = getBarrierOffsetAt(nearest.index, nearest.signedOffset >= 0 ? 1 : -1, n, safety.gravelTraps);
    if (nearest.distance < nearest.sample.halfWidth + barrierClear + 7.5) continue;

    const pit = queryNearestPit(x, z, circuit);
    if (pit.distance < pit.halfWidth + 8.5) continue;

    let tooClose = false;
    for (const p of pines) {
      if (Math.hypot(x - p.x, z - p.z) < 5.8) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;
    for (const o of broadleafs) {
      if (Math.hypot(x - o.x, z - o.z) < 6.4) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const y = getTerrainHeight(x, z, circuit);
    const height = 7.4 + rng() * 6.8;
    broadleafs.push({
      x,
      y: y - 0.3,
      z,
      height,
      crownRadius: 3.1 + rng() * 2.0,
      rotationY: rng() * Math.PI * 2,
      tiltX: (rng() - 0.5) * 0.05,
      tiltZ: (rng() - 0.5) * 0.05,
      colorHex: BROADLEAF_PALETTE[Math.floor(rng() * BROADLEAF_PALETTE.length)],
    });
  }

  // Add curated framing broadleaf trees behind the east & west edges of the paddock complex
  const accentSpots: Array<[number, number, number]> = [
    [-98, 42, 0xf2f5ec],
    [-106, 52, 0xefe6cc],
    [104, 42, 0xe8efe0],
    [114, 48, 0xe6dec2],
    [88, 134, 0xf2f5ec],
    [100, 132, 0xedf2e4],
    [-56, 133, 0xefe6cc],
    [186, 132, 0xe8efe0],
  ];
  for (const [ax, az, col] of accentSpots) {
    const nt = queryNearestTrack(ax, az, circuit);
    const pit = queryNearestPit(ax, az, circuit);
    if (nt.distance < nt.sample.halfWidth + 8 || pit.distance < pit.halfWidth + 8) continue;
    broadleafs.push({
      x: ax,
      y: getTerrainHeight(ax, az, circuit) - 0.25,
      z: az,
      height: 8.8 + rng() * 2.5,
      crownRadius: 3.3 + rng() * 0.9,
      rotationY: rng() * Math.PI * 2,
      tiltX: 0,
      tiltZ: 0,
      colorHex: col,
    });
  }

  // 3. Bushes / Shrubs tucked at forest edges, trunk bases & trackside banks (never blocking asphalt/gravel!)
  let bushAttempts = 0;
  while (bushes.length < 560 && bushAttempts < 8200) {
    bushAttempts++;
    let bx = (rng() - 0.5) * 1240;
    let bz = -195 + (rng() - 0.5) * 880;
    if (Math.hypot(bx * 0.80, (bz + 195) * 0.94) > 640) continue;

    // 72% tuck right around tree trunks & grove perimeters to ground trees into the meadow
    const allTreesCount = pines.length + broadleafs.length;
    if (rng() < 0.72 && allTreesCount > 0) {
      const pickIdx = Math.floor(rng() * allTreesCount);
      const src = pickIdx < pines.length ? pines[pickIdx] : broadleafs[pickIdx - pines.length];
      const a = rng() * Math.PI * 2;
      const d = 1.6 + rng() * 4.8;
      bx = src.x + Math.cos(a) * d;
      bz = src.z + Math.sin(a) * d;
    }

    if (isInPaddockOrConcourse(bx, bz)) continue;
    if (buildings.some((fp) => isInsideFootprint(bx, bz, fp, 2.2))) continue;

    const nearest = queryNearestTrack(bx, bz, circuit);
    const barrierClear = getBarrierOffsetAt(nearest.index, nearest.signedOffset >= 0 ? 1 : -1, n, safety.gravelTraps);
    if (nearest.distance < nearest.sample.halfWidth + barrierClear + 2.6) continue;
    const pit = queryNearestPit(bx, bz, circuit);
    if (pit.distance < pit.halfWidth + 4.2) continue;

    const s = 0.82 + rng() * 1.32;
    bushes.push({
      x: bx,
      y: getTerrainHeight(bx, bz, circuit) - 0.16,
      z: bz,
      scaleX: s * (0.9 + rng() * 0.38),
      scaleY: s * (0.64 + rng() * 0.38),
      scaleZ: s * (0.9 + rng() * 0.38),
      rotationY: rng() * Math.PI * 2,
      colorHex: BUSH_PALETTE[Math.floor(rng() * BUSH_PALETTE.length)],
    });
  }

  // 4. Grass Tufts placed directly along Armco barrier bases to hide crisp wall-to-ground seams!
  for (let i = 0; i < n; i += 2) {
    const s = samples[i];
    for (const side of [-1, 1] as const) {
      if (rng() > 0.44) continue;
      if (side === -1 && s.position.z > 74 && s.position.x > -168 && s.position.x < 176) continue;
      const barOff = getBarrierOffsetAt(i, side, n, safety.gravelTraps);
      const lat = side * (s.halfWidth + barOff + (rng() < 0.5 ? -0.35 : 0.75));
      const gx = s.position.x + s.right.x * lat;
      const gz = s.position.z + s.right.z * lat;
      const gy = getTerrainHeight(gx, gz, circuit);
      grassTufts.push({
        x: gx,
        y: gy - 0.04,
        z: gz,
        scale: 0.75 + rng() * 0.65,
        rotationY: rng() * Math.PI * 2,
        colorHex: TUFT_PALETTE[Math.floor(rng() * TUFT_PALETTE.length)],
      });
    }
  }

  // 5. Hillside Rocks & Outcrop Boulders (north ridge & outer hillside slopes)
  let rockAttempts = 0;
  while (rocks.length < 160 && rockAttempts < 2600) {
    rockAttempts++;
    const x = (rng() - 0.5) * 1280;
    const z = -195 + (rng() - 0.5) * 900;
    const radial = Math.hypot(x * 0.80, (z + 195) * 0.94);
    if (radial > 690) continue;
    // Favor steeper hillside zones (north ridge & outer edges)
    const isHill = z < -280 || radial > 440;
    if (!isHill && rng() < 0.78) continue;

    if (isInPaddockOrConcourse(x, z)) continue;
    if (buildings.some((fp) => isInsideFootprint(x, z, fp, 3.5))) continue;

    const nearest = queryNearestTrack(x, z, circuit);
    const barrierClear = getBarrierOffsetAt(nearest.index, nearest.signedOffset >= 0 ? 1 : -1, n, safety.gravelTraps);
    if (nearest.distance < nearest.sample.halfWidth + barrierClear + 4.0) continue;
    const pit = queryNearestPit(x, z, circuit);
    if (pit.distance < pit.halfWidth + 5.5) continue;

    const baseScale = 0.8 + rng() * 2.4;
    const y = getTerrainHeight(x, z, circuit);
    rocks.push({
      x,
      y: y - baseScale * 0.34, // firmly embedded into soil slope
      z,
      scaleX: baseScale * (0.9 + rng() * 0.6),
      scaleY: baseScale * (0.48 + rng() * 0.42),
      scaleZ: baseScale * (0.85 + rng() * 0.55),
      rotationX: (rng() - 0.5) * 0.35,
      rotationY: rng() * Math.PI * 2,
      rotationZ: (rng() - 0.5) * 0.35,
      colorHex: ROCK_PALETTE[Math.floor(rng() * ROCK_PALETTE.length)],
    });
  }

  return { pines, broadleafs, bushes, grassTufts, rocks };
}
