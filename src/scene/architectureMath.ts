import { type CircuitData, getTerrainHeight } from './apexTrackMath';

export interface ArchFootprint {
  id: string;
  centerX: number;
  centerZ: number;
  width: number;  // along local X
  depth: number;  // along local Z
  rotationY: number;
  baseY: number;
}

export interface BridgePlacement {
  sampleIndex: number;
  centerX: number;
  centerZ: number;
  spanLength: number;
  rotationY: number;
  baseY: number;
  deckClearanceY: number;
}

export interface ArchitectureLayout {
  pitGarage: ArchFootprint;
  raceControl: ArchFootprint;
  grandstandMain: ArchFootprint;
  grandstandT1: ArchFootprint;
  startGantry: {
    x: number;
    leftZ: number;
    rightZ: number;
    roadY: number;
    clearanceY: number;
  };
  timingStand: {
    startX: number;
    endX: number;
    z: number;
    baseY: number;
  };
  footbridge: BridgePlacement;
}

export function buildArchitectureLayout(circuit: CircuitData): ArchitectureLayout {
  const { samples } = circuit;
  const n = samples.length;

  // Start/Finish sample (index 0 is anchored near x=22, z=92 on main straight)
  const sf = samples[0];

  // 1. Pit Garage Complex (12 bays along paddock apron facing South +Z toward pit lane)
  const pitGarage: ArchFootprint = {
    id: 'pit-garage-complex',
    centerX: -6,
    centerZ: 49.5,
    width: 120,
    depth: 14,
    rotationY: 0,
    baseY: 1.98,
  };

  // 2. Race Control Tower (east flank of pit building overlooking Start/Finish & Turn 1)
  const raceControl: ArchFootprint = {
    id: 'race-control-tower',
    centerX: 67.5,
    centerZ: 50.0,
    width: 15.5,
    depth: 13.5,
    rotationY: 0,
    baseY: 1.98,
  };

  // 3. Main Covered Grandstand outside main straight facing North (-Z)
  const gsMainGroundY = Math.min(
    getTerrainHeight(-35, 118, circuit),
    getTerrainHeight(22, 118, circuit),
    getTerrainHeight(74, 118, circuit)
  );
  const grandstandMain: ArchFootprint = {
    id: 'grandstand-main',
    centerX: 18,
    centerZ: 123.5,
    width: 116,
    depth: 19,
    rotationY: Math.PI, // faces -Z toward main straight & pit complex
    baseY: Math.min(1.9, gsMainGroundY),
  };

  // 4. Turn 1 Spectator Grandstand outside main straight braking zone
  const t1GsX = 144;
  const t1GsZ = 122.5;
  const t1Ground = Math.min(
    getTerrainHeight(t1GsX - 20, t1GsZ, circuit),
    getTerrainHeight(t1GsX + 20, t1GsZ, circuit)
  );
  const grandstandT1: ArchFootprint = {
    id: 'grandstand-turn1',
    centerX: t1GsX,
    centerZ: t1GsZ,
    width: 56,
    depth: 16,
    rotationY: Math.PI - 0.14, // slightly angled toward Turn 1 apex
    baseY: Math.min(2.3, t1Ground),
  };

  // 5. Start/Finish Gantry spanning right over the checkered line (index 0)
  const startGantry = {
    x: sf.position.x,
    leftZ: 77.6,   // aligns right over pit wall concrete footing
    rightZ: 106.8, // anchored cleanly outside right Armco barrier
    roadY: sf.position.y,
    clearanceY: sf.position.y + 7.8,
  };

  // 6. Pit Wall Timing / Race Engineer Stand
  const timingStand = {
    startX: -14,
    endX: 48,
    z: 76.8,
    baseY: 1.98,
  };

  // 7. Signature Arched Pedestrian Crossover Bridge on far side of circuit (no pit lane!)
  // Place cleanly around back downhill crest (~62% around loop) for balanced visual skyline
  const bridgeIdx = Math.floor(n * 0.62) % n;
  const bs = samples[bridgeIdx];
  const bridgeSpan = bs.halfWidth * 2 + 12.6;
  const pierL = {
    x: bs.position.x - bs.right.x * (bridgeSpan * 0.5),
    z: bs.position.z - bs.right.z * (bridgeSpan * 0.5),
  };
  const pierR = {
    x: bs.position.x + bs.right.x * (bridgeSpan * 0.5),
    z: bs.position.z + bs.right.z * (bridgeSpan * 0.5),
  };
  const bridgeBaseY =
    Math.min(
      getTerrainHeight(pierL.x, pierL.z, circuit),
      getTerrainHeight(pierR.x, pierR.z, circuit),
      bs.position.y
    ) - 0.6;
  const highRoadEdgeY =
    bs.position.y + Math.abs(Math.sin(bs.bankAngle)) * (bs.halfWidth + 0.5);
  const deckClearanceY = highRoadEdgeY + 7.8;

  const footbridge: BridgePlacement = {
    sampleIndex: bridgeIdx,
    centerX: bs.position.x,
    centerZ: bs.position.z,
    spanLength: bridgeSpan,
    rotationY: Math.atan2(bs.right.x, bs.right.z), // local +Z spans across road right vector
    baseY: bridgeBaseY,
    deckClearanceY,
  };

  return {
    pitGarage,
    raceControl,
    grandstandMain,
    grandstandT1,
    startGantry,
    timingStand,
    footbridge,
  };
}
