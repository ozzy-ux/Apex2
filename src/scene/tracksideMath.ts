import {
  type CircuitData,
  getTerrainHeight,
  queryNearestPit,
  queryNearestTrack,
} from './apexTrackMath';
import {
  buildSafetyLayout,
  getBarrierOffsetAt,
  isPitCorridorSideLeft,
} from './safetyMath';
import { buildArchitectureLayout, type ArchFootprint } from './architectureMath';

export interface SponsorBoardSpec {
  id: string;
  x: number;
  y: number;
  z: number;
  rotationY: number;
  width: number;
  height: number;
  brandIndex: number;
  kind: 'trackside' | 'pitwall';
}

export interface FloodlightMastSpec {
  id: string;
  x: number;
  y: number;
  z: number;
  aimX: number;
  aimZ: number;
  height: number;
  rotationY: number;
}

export interface TimingPylonSpec {
  x: number;
  y: number;
  z: number;
  rotationY: number;
  height: number;
}

export interface BroadcastTowerSpec {
  id: string;
  x: number;
  y: number;
  z: number;
  aimX: number;
  aimZ: number;
  height: number;
  rotationY: number;
}

export interface FlagpoleSpec {
  id: string;
  x: number;
  y: number;
  z: number;
  height: number;
  rotationY: number;
  designIndex: number;
}

export interface WindsockSpec {
  id: string;
  x: number;
  y: number;
  z: number;
  height: number;
  rotationY: number;
}

export interface TracksideLayout {
  sponsorBoards: SponsorBoardSpec[];
  floodlights: FloodlightMastSpec[];
  timingPylon: TimingPylonSpec;
  broadcastTowers: BroadcastTowerSpec[];
  flagpoles: FlagpoleSpec[];
  windsocks: WindsockSpec[];
}

function isInsideFootprint(x: number, z: number, fp: ArchFootprint, margin = 2.0): boolean {
  const dx = x - fp.centerX;
  const dz = z - fp.centerZ;
  const cos = Math.cos(-fp.rotationY);
  const sin = Math.sin(-fp.rotationY);
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  return (
    Math.abs(lx) < fp.width * 0.5 + margin &&
    Math.abs(lz) < fp.depth * 0.5 + margin
  );
}

function isClearOfBuildings(
  x: number,
  z: number,
  buildings: ArchFootprint[],
  margin = 2.5
): boolean {
  return buildings.every((fp) => !isInsideFootprint(x, z, fp, margin));
}

function pushOutClearOfRoadAndPit(
  x: number,
  z: number,
  circuit: CircuitData,
  minTrackMargin: number,
  minPitMargin: number
): { x: number; z: number } {
  let outX = x;
  let outZ = z;
  const nearest = queryNearestTrack(outX, outZ, circuit);
  const reqTrack = nearest.sample.halfWidth + minTrackMargin;
  if (nearest.distance < reqTrack) {
    const dir = nearest.signedOffset >= 0 ? 1 : -1;
    outX = nearest.sample.position.x + nearest.sample.right.x * dir * reqTrack;
    outZ = nearest.sample.position.z + nearest.sample.right.z * dir * reqTrack;
  }
  const pit = queryNearestPit(outX, outZ, circuit);
  const reqPit = pit.halfWidth + minPitMargin;
  if (pit.distance < reqPit) {
    outZ -= reqPit - pit.distance + 1.5;
  }
  return { x: outX, z: outZ };
}

export interface TracksidePrebuiltLayouts {
  safety?: ReturnType<typeof buildSafetyLayout>;
  arch?: ReturnType<typeof buildArchitectureLayout>;
}

/**
 * Deterministic layout generator for Step 4 trackside props:
 * sponsor hoardings, pit-wall branding panels, floodlight masts,
 * digital timing pylon, broadcast camera towers, flagpoles, and windsocks.
 */
export function buildTracksideLayout(
  circuit: CircuitData,
  prebuilt?: TracksidePrebuiltLayouts
): TracksideLayout {
  const { samples } = circuit;
  const n = samples.length;
  const safety = prebuilt?.safety ?? buildSafetyLayout(circuit);
  const arch = prebuilt?.arch ?? buildArchitectureLayout(circuit);
  const buildings = [
    arch.pitGarage,
    arch.raceControl,
    arch.grandstandMain,
    arch.grandstandT1,
  ];

  // 1. Trackside & Pit-Wall Sponsor Boards (8 original fictional brands)
  const sponsorBoards: SponsorBoardSpec[] = [];
  const boardFractions: Array<{ frac: number; side: -1 | 1; brand: number; width?: number }> = [
    { frac: 0.05, side: 1, brand: 0, width: 10 },
    { frac: 0.08, side: 1, brand: 1, width: 10 },
    { frac: 0.13, side: 1, brand: 2, width: 12 },
    { frac: 0.18, side: 1, brand: 3, width: 10 },
    { frac: 0.23, side: -1, brand: 4, width: 10 },
    { frac: 0.30, side: 1, brand: 5, width: 10 },
    { frac: 0.35, side: -1, brand: 6, width: 10 },
    { frac: 0.40, side: 1, brand: 7, width: 10 },
    { frac: 0.46, side: -1, brand: 0, width: 10 },
    { frac: 0.51, side: 1, brand: 3, width: 12 },
    { frac: 0.56, side: 1, brand: 1, width: 10 },
    { frac: 0.66, side: -1, brand: 2, width: 10 },
    { frac: 0.71, side: 1, brand: 4, width: 10 },
    { frac: 0.78, side: -1, brand: 5, width: 10 },
    { frac: 0.83, side: 1, brand: 6, width: 12 },
    { frac: 0.88, side: 1, brand: 7, width: 10 },
    { frac: 0.93, side: -1, brand: 0, width: 10 },
  ];

  boardFractions.forEach((bf, idx) => {
    const sIdx = Math.floor(bf.frac * n) % n;
    const s = samples[sIdx];
    if (bf.side === -1 && isPitCorridorSideLeft(s)) return;
    const barrierOff = getBarrierOffsetAt(sIdx, bf.side, n, safety.gravelTraps);
    const lat = bf.side * (s.halfWidth + barrierOff + 2.2);
    const x = s.position.x + s.right.x * lat;
    const z = s.position.z + s.right.z * lat;
    if (!isClearOfBuildings(x, z, buildings, 2.2)) return;

    const groundY = getTerrainHeight(x, z, circuit);
    const inwardX = -s.right.x * bf.side;
    const inwardZ = -s.right.z * bf.side;
    const rotationY = Math.atan2(inwardX, inwardZ);

    sponsorBoards.push({
      id: `sponsor-${idx + 1}`,
      x,
      y: groundY,
      z,
      rotationY,
      width: bf.width ?? 10,
      height: 1.95,
      brandIndex: bf.brand % 8,
      kind: 'trackside',
    });
  });

  // Low branding panels bolted onto the track-facing side of the concrete Pit Wall
  const pitWallPanelCount = 12;
  const startWallX = safety.pitWallRange.startX + 10;
  const endWallX = safety.pitWallRange.endX - 12;
  for (let i = 0; i < pitWallPanelCount; i++) {
    const u = i / (pitWallPanelCount - 1);
    const px = startWallX + u * (endWallX - startWallX);
    // Keep clear right beneath start/finish gantry steel column
    if (Math.abs(px - arch.startGantry.x) < 4.5) continue;
    const nearest = queryNearestTrack(px, safety.pitWallRange.z, circuit);
    sponsorBoards.push({
      id: `pitwall-sponsor-${i + 1}`,
      x: px,
      y: nearest.roadY + 0.56,
      z: safety.pitWallRange.z + 0.34,
      rotationY: 0, // faces +Z straight toward Main Straight & Grandstand
      width: 11.2,
      height: 0.72,
      brandIndex: i % 8,
      kind: 'pitwall',
    });
  }

  // 2. Tall Stadium Floodlight Masts aiming toward key zones
  const floodlights: FloodlightMastSpec[] = [];
  const rawMasts: Array<{
    id: string;
    x: number;
    z: number;
    aimX: number;
    aimZ: number;
    height: number;
  }> = [
    // Paddock rear flanks (west & east of Pit Garage / Race Control)
    { id: 'flood-paddock-west', x: -78, z: 40, aimX: -32, aimZ: 88, height: 21 },
    { id: 'flood-paddock-mid', x: -6, z: 36, aimX: -2, aimZ: 88, height: 22 },
    { id: 'flood-paddock-east', x: 78, z: 37, aimX: 55, aimZ: 88, height: 22 },
    // Behind Main Grandstand & T1 Grandstand concourses
    { id: 'flood-gs-west', x: -34, z: 134, aimX: -12, aimZ: 92, height: 22 },
    { id: 'flood-gs-east', x: 72, z: 134, aimX: 56, aimZ: 92, height: 22 },
    { id: 'flood-t1-gs', x: 170, z: 133, aimX: 162, aimZ: 90, height: 21 },
    // Outer circuit strategic masts sampled dynamically along the 3 km loop
    ...([
      { id: 'flood-t1-apex', frac: 0.09, side: 1 as const, height: 20 },
      { id: 'flood-east-loop', frac: 0.27, side: 1 as const, height: 19 },
      { id: 'flood-scurves', frac: 0.44, side: -1 as const, height: 19 },
      { id: 'flood-crest', frac: 0.62, side: 1 as const, height: 19 },
      { id: 'flood-final', frac: 0.86, side: 1 as const, height: 20 },
    ].map((o) => {
      const s = samples[Math.floor(o.frac * n) % n];
      const lat = o.side * (s.halfWidth + 24);
      return {
        id: o.id,
        x: s.position.x + s.right.x * lat,
        z: s.position.z + s.right.z * lat,
        aimX: s.position.x,
        aimZ: s.position.z,
        height: o.height,
      };
    })),
  ];

  rawMasts.forEach((m) => {
    const safe = pushOutClearOfRoadAndPit(m.x, m.z, circuit, 11.5, 9.0);
    const groundY = getTerrainHeight(safe.x, safe.z, circuit);
    const rotationY = Math.atan2(m.aimX - safe.x, m.aimZ - safe.z);
    floodlights.push({
      id: m.id,
      x: safe.x,
      y: groundY,
      z: safe.z,
      aimX: m.aimX,
      aimZ: m.aimZ,
      height: m.height,
      rotationY,
    });
  });

  // 3. Signature Digital Timing / Scoring Pylon cleanly east of Race Control Tower
  const pylonX = 89.5;
  const pylonZ = 54.0;
  const timingPylon: TimingPylonSpec = {
    x: pylonX,
    y: 1.98, // sits cleanly on paddock concrete apron level!
    z: pylonZ,
    rotationY: Math.atan2(-46, 34), // angled clearly toward Start Grid & Main Grandstand
    height: 23.0,
  };

  // 4. Broadcast TV Camera Towers (clear sightlines to major apexes!)
  const broadcastTowers: BroadcastTowerSpec[] = [];
  const towerSpecs: Array<{ frac: number; side: -1 | 1; height: number }> = [
    { frac: 0.12, side: 1, height: 9.2 },  // Turn 1 braking/apex
    { frac: 0.37, side: -1, height: 8.6 }, // S-curves infield vantage
    { frac: 0.54, side: 1, height: 8.8 },  // Ridge crest downhill
    { frac: 0.89, side: 1, height: 8.6 },  // Final corner exit (west, clear of Main Grandstand)
  ];
  towerSpecs.forEach((ts, idx) => {
    const sIdx = Math.floor(ts.frac * n) % n;
    const s = samples[sIdx];
    const extra = getBarrierOffsetAt(sIdx, ts.side, n, safety.gravelTraps) + 4.4;
    const lat = ts.side * (s.halfWidth + extra);
    const rawX = s.position.x + s.right.x * lat;
    const rawZ = s.position.z + s.right.z * lat;
    const safe = pushOutClearOfRoadAndPit(rawX, rawZ, circuit, 10.0, 8.0);
    if (!isClearOfBuildings(safe.x, safe.z, buildings, 3.0)) return;
    const groundY = getTerrainHeight(safe.x, safe.z, circuit);
    const rotationY = Math.atan2(s.position.x - safe.x, s.position.z - safe.z);

    broadcastTowers.push({
      id: `broadcast-tower-${idx + 1}`,
      x: safe.x,
      y: groundY,
      z: safe.z,
      aimX: s.position.x,
      aimZ: s.position.z,
      height: ts.height,
      rotationY,
    });
  });

  // 5. Ceremonial Flagpoles along east paddock lawn & north crest overlook
  const flagpoles: FlagpoleSpec[] = [];
  const windDir = 0.65; // prevailing west-southwest breeze across valley
  // 5 paddock terrace flags flanking east of Race Control / Timing Pylon
  for (let i = 0; i < 5; i++) {
    const fx = 94 + i * 5.2;
    const fz = 44.0 + i * 0.4;
    flagpoles.push({
      id: `flag-paddock-${i + 1}`,
      x: fx,
      y: getTerrainHeight(fx, fz, circuit),
      z: fz,
      height: 11.2,
      rotationY: windDir,
      designIndex: i % 5,
    });
  }
  // 4 scenic hillside crest flags overlooking the S-curves
  const crestFrac = [0.47, 0.482, 0.494, 0.506];
  crestFrac.forEach((frac, i) => {
    const sIdx = Math.floor(frac * n) % n;
    const s = samples[sIdx];
    const lat = s.halfWidth + 16.5;
    const fx = s.position.x + s.right.x * lat;
    const fz = s.position.z + s.right.z * lat;
    flagpoles.push({
      id: `flag-crest-${i + 1}`,
      x: fx,
      y: getTerrainHeight(fx, fz, circuit),
      z: fz,
      height: 10.6,
      rotationY: windDir,
      designIndex: (i + 2) % 5,
    });
  });

  // 6. Aviation Windsocks at exposed wind points (Paddock edge, Turn 1, highest Ridge Crest)
  const windsocks: WindsockSpec[] = [];
  let crestSample = samples[Math.floor(n * 0.65)];
  for (let i = 0; i < n; i++) {
    if (samples[i].position.y > crestSample.position.y) crestSample = samples[i];
  }
  const sockSpecs: Array<{ x: number; z: number; height: number }> = [
    { x: 102, z: 58, height: 7.4 },   // East paddock near pit exit
    { x: 268, z: 86, height: 7.8 },   // Turn 1 exposed outer crest
    {
      x: crestSample.position.x + crestSample.right.x * (crestSample.halfWidth + 18),
      z: crestSample.position.z + crestSample.right.z * (crestSample.halfWidth + 18),
      height: 8.2,
    },
  ];
  sockSpecs.forEach((ws, idx) => {
    const safe = pushOutClearOfRoadAndPit(ws.x, ws.z, circuit, 10.5, 6.0);
    windsocks.push({
      id: `windsock-${idx + 1}`,
      x: safe.x,
      y: getTerrainHeight(safe.x, safe.z, circuit),
      z: safe.z,
      height: ws.height,
      rotationY: windDir,
    });
  });

  return {
    sponsorBoards,
    floodlights,
    timingPylon,
    broadcastTowers,
    flagpoles,
    windsocks,
  };
}
