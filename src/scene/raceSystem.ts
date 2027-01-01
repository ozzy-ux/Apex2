import {
  getActiveBoostPads,
  getActiveTrackGap,
  getActiveTrackSplit,
  getLateralBounds,
  getTrackMetadata,
  getTrackSplitProfileAt,
  getTrackSurfaceOffsetAt,
  getTrackWidthAt,
  isInTrackGap,
  sampleTrackAt,
} from './trackMath';
import { DEFAULT_HANDLING_PROFILE, DRIVE_CONSTANTS, VehicleHandlingProfile } from './drivePhysics';

export type PowerUpType =
  | 'nitro'
  | 'shunt'
  | 'bolt'
  | 'barge'
  | 'mine'
  | 'shield'
  | 'shock';

export interface PowerUpMeta {
  type: PowerUpType;
  label: string;
  color: number;
  hex: string;
  accentHex: string;
}

export const POWER_UPS: Record<PowerUpType, PowerUpMeta> = {
  nitro: { type: 'nitro', label: 'Nitro', color: 0x38e8ff, hex: '#38e8ff', accentHex: '#e0faff' },
  shunt: { type: 'shunt', label: 'Shunt', color: 0xff4d6d, hex: '#ff4d6d', accentHex: '#fecdd3' },
  bolt: { type: 'bolt', label: 'Bolt', color: 0xfbbf24, hex: '#fbbf24', accentHex: '#fef3c7' },
  barge: { type: 'barge', label: 'Barge', color: 0xc084fc, hex: '#c084fc', accentHex: '#f3e8ff' },
  mine: { type: 'mine', label: 'Mine', color: 0xff6b1a, hex: '#ff6b1a', accentHex: '#ffedd5' },
  shield: { type: 'shield', label: 'Shield', color: 0x67e8f9, hex: '#67e8f9', accentHex: '#cffafe' },
  shock: { type: 'shock', label: 'Shock', color: 0x60a5fa, hex: '#60a5fa', accentHex: '#dbeafe' },
};

export const POWER_UP_ORDER: readonly PowerUpType[] = [
  'nitro',
  'shunt',
  'bolt',
  'barge',
  'mine',
  'shield',
  'shock',
];

export const MAX_INVENTORY_SLOTS = 3;
export const PICKUP_RESPAWN_SECONDS = 6.0;
export const TOTAL_LAPS = 3;

export interface PickupNode {
  id: string;
  t: number;
  lateral: number;
  type: PowerUpType;
  respawnTimer: number; // 0 = active & collectible
}

const LANE_FRACS = [-1, 0, 1] as const;

const ROW_LAYOUTS: Array<{ t: number; items: [PowerUpType, PowerUpType, PowerUpType] }> = [
  { t: 0.048, items: ['nitro', 'shunt', 'bolt'] },
  { t: 0.118, items: ['shield', 'nitro', 'barge'] },
  { t: 0.186, items: ['bolt', 'shield', 'mine'] },
  { t: 0.262, items: ['shunt', 'shock', 'nitro'] },
  { t: 0.312, items: ['barge', 'shield', 'bolt'] },
  { t: 0.388, items: ['nitro', 'mine', 'shunt'] },
  { t: 0.468, items: ['shock', 'shunt', 'shield'] },
  { t: 0.542, items: ['bolt', 'nitro', 'barge'] },
  { t: 0.618, items: ['shield', 'shock', 'nitro'] },
  { t: 0.688, items: ['shock', 'shunt', 'mine'] },
  { t: 0.778, items: ['nitro', 'barge', 'bolt'] },
  { t: 0.832, items: ['shunt', 'shield', 'shock'] },
  { t: 0.896, items: ['mine', 'nitro', 'shield'] },
  { t: 0.942, items: ['bolt', 'shunt', 'nitro'] },
];

export function createInitialPickups(): PickupNode[] {
  const nodes: PickupNode[] = [];
  ROW_LAYOUTS.forEach((row, rIdx) => {
    const laneOffset = Math.min(6.2, Math.max(3.4, getTrackWidthAt(row.t) * 0.5 - 2.6));
    row.items.forEach((type, cIdx) => {
      nodes.push({
        id: `pk_${rIdx}_${cIdx}`,
        t: row.t,
        lateral: LANE_FRACS[cIdx] * laneOffset,
        type,
        respawnTimer: 0,
      });
    });
  });
  return nodes;
}

export const BOLT_MAX_CHARGES = 3;

export interface PowerUpInventory {
  slots: PowerUpType[]; // max 3
  charges?: number[]; // remaining charges per slot (Bolt starts with 3)
  selectedIndex: number;
}

export function getInitialCharges(type: PowerUpType): number {
  return type === 'bolt' ? BOLT_MAX_CHARGES : 1;
}

export function getSlotCharges(inv: PowerUpInventory, index: number): number {
  if (index < 0 || index >= inv.slots.length) return 0;
  const val = inv.charges?.[index];
  return typeof val === 'number' && val > 0 ? val : 1;
}

export function ensureInventoryCharges(inv: PowerUpInventory): number[] {
  if (!inv.charges) {
    inv.charges = inv.slots.map((t) => getInitialCharges(t));
  } else {
    while (inv.charges.length < inv.slots.length) {
      inv.charges.push(getInitialCharges(inv.slots[inv.charges.length]));
    }
    if (inv.charges.length > inv.slots.length) {
      inv.charges.length = inv.slots.length;
    }
  }
  return inv.charges;
}

export function addPickupToInventory(inv: PowerUpInventory, type: PowerUpType): boolean {
  if (inv.slots.length >= MAX_INVENTORY_SLOTS) return false;
  const charges = ensureInventoryCharges(inv);
  inv.slots.push(type);
  charges.push(getInitialCharges(type));
  if (inv.slots.length === 1) inv.selectedIndex = 0;
  return true;
}

export function cycleInventorySlot(inv: PowerUpInventory, dir: 1 | -1 = 1): void {
  if (inv.slots.length <= 1) return;
  inv.selectedIndex = (inv.selectedIndex + dir + inv.slots.length) % inv.slots.length;
}

export function consumeSelectedPowerUp(inv: PowerUpInventory): PowerUpType | null {
  if (inv.slots.length === 0) return null;
  const charges = ensureInventoryCharges(inv);
  const idx = Math.max(0, Math.min(inv.slots.length - 1, inv.selectedIndex));
  const used = inv.slots[idx];
  const remaining = charges[idx] ?? 1;
  if (remaining > 1) {
    charges[idx] = remaining - 1;
    return used;
  }
  inv.slots.splice(idx, 1);
  charges.splice(idx, 1);
  if (inv.slots.length === 0) {
    inv.selectedIndex = 0;
  } else {
    inv.selectedIndex = idx % inv.slots.length;
  }
  return used;
}

export type AiPersonality = 'brawler' | 'blocker' | 'hunter' | 'apex';

export interface AiStyleProfile {
  personality: AiPersonality;
  draftLat: number;
  draftBlend: number;
  blockBlend: number;
  brawlChance: number;
  retaliateChance: number;
  cornerSlowScale: number;
  pickupReach: number;
  laneWander: number;
  apexBiasScale: number;
}

export const AI_KNOCKOFF_LAT_VEL = 6.5; // m/s hard slam threshold that can shove a bot off an open edge
export const AI_FALL_DURATION = 1.15;
export const AI_RESPAWN_DROP_DURATION = 0.72;

const PERSONALITY_FALLBACK: readonly AiPersonality[] = ['brawler', 'blocker', 'hunter', 'apex', 'brawler'];

const AI_STYLE_PROFILES: Record<AiPersonality, AiStyleProfile> = {
  hunter: {
    personality: 'hunter',
    draftLat: 5.6,
    draftBlend: 0.72,
    blockBlend: 0,
    brawlChance: 0.05,
    retaliateChance: 0.72,
    cornerSlowScale: 0.82,
    pickupReach: 3.8,
    laneWander: 1.05,
    apexBiasScale: 0.42,
  },
  blocker: {
    personality: 'blocker',
    draftLat: 2.8,
    draftBlend: 0.28,
    blockBlend: 0.62,
    brawlChance: 0.06,
    retaliateChance: 0.58,
    cornerSlowScale: 1.0,
    pickupReach: 3.2,
    laneWander: 0.62,
    apexBiasScale: 0.48,
  },
  brawler: {
    personality: 'brawler',
    draftLat: 3.2,
    draftBlend: 0.22,
    blockBlend: 0.18,
    brawlChance: 0.26,
    retaliateChance: 0.86,
    cornerSlowScale: 0.94,
    pickupReach: 3.3,
    laneWander: 0.88,
    apexBiasScale: 0.4,
  },
  apex: {
    personality: 'apex',
    draftLat: 3.4,
    draftBlend: 0.34,
    blockBlend: 0,
    brawlChance: 0,
    retaliateChance: 0.38,
    cornerSlowScale: 1.18,
    pickupReach: 2.7,
    laneWander: 0.48,
    apexBiasScale: 0.64,
  },
};

export function getAiPersonality(driverId: string, slotIndex: number): AiPersonality {
  switch (driverId) {
    case 'mini-tractor':
    case 'short-school-bus':
    case 'mini-firetruck':
    case 'ice-cream-truck':
      return 'brawler';
    case 'police-sedan':
    case 'taxi-sedan':
    case 'mini-ambulance':
    case 'taco-van':
      return 'blocker';
    case 'street-kart':
    case 'beach-buggy':
    case 'micro-kei':
    case 'pizza-pickup':
      return 'hunter';
    case 'rally-coupe':
    case 'compact-hatch':
    case 'pink-lowrider':
    case 'surfer-van':
      return 'apex';
    default:
      return PERSONALITY_FALLBACK[slotIndex % PERSONALITY_FALLBACK.length];
  }
}

export function getAiStyle(personality: AiPersonality = 'apex'): AiStyleProfile {
  return AI_STYLE_PROFILES[personality] ?? AI_STYLE_PROFILES.apex;
}

/** Heavier cars land a harder shove; light cars trade paint without launching the pack. */
export function getCollisionPunch(attackerMass: number): number {
  return Math.max(0.78, Math.min(1.4, 0.52 + attackerMass * 0.58));
}

export interface AiRacerState {
  id: string;
  racerId?: string;
  racerName?: string;
  driverId: string;
  name: string;
  primaryColor: number;
  personality?: AiPersonality;
  t: number;
  lateral: number;
  targetLateral: number;
  gridLateral?: number; // starting lane held through the launch so the grid does not collapse
  launchHoldTimer?: number; // seconds remaining in the start-lane hold
  speed: number;
  basePace: number; // fraction of player MAX_SPEED
  headingOffset: number;
  steerAngle: number;
  driftDir: -1 | 0 | 1;
  boostTimer: number;
  shieldTimer: number;
  stunTimer: number;
  wallHitTimer: number;
  wheelSpin: number;
  lap: number;
  lapProgress: number;
  inventory: PowerUpInventory;
  fireCooldown: number;
  laneTimer: number;
  padCooldown: number;
  airHeight?: number;
  airVelY?: number;
  airborne?: boolean;
  bumpLatVel?: number; // m/s lateral knockback velocity from car-to-car slams
  bumpRecoveryTimer?: number; // brief steering stagger so AI can't snap back immediately
  headingKick?: number; // transient yaw wobble from side slams or PIT taps
  drafting?: boolean; // true while tucked in another racer's slipstream cone
  attackCooldown?: number; // cooldown before initiating another deliberate side-swipe
  swerveDir?: -1 | 0 | 1; // active intentional side-swipe / door-slam lunge
  swerveTimer?: number;
  fallTimer?: number; // >0 while tumbling off an open edge
  fallVelY?: number;
  respawnDropTimer?: number; // >0 during sky respawn drop-in
  fallOutCounter?: number; // increments every time this bot gets knocked off an edge
  lastHitBy?: string | null; // owner ID of the last racer who shoved/hit this bot
  lastHitTimer?: number;
  steerLatVel?: number; // smoothed lateral steering velocity (m/s) for natural S-curve lane changes
  driftSlip?: number; // spring-damped chassis drift tail angle (rad)
  bodyRoll?: number; // subtle chassis roll into corners and lane changes (rad)
  formBias?: number; // live mid-race momentum swing (hot streak vs slight slump)
  formTimer?: number; // seconds until next form swing target
  formTarget?: number; // target formBias smoothed over time
  formPhase?: number; // slow organic rhythm phase per rival
}

export interface AiRacerDef {
  driverId: string;
  name: string;
  primaryColor: number;
}

export interface AiRivalIdentity {
  id: string;
  name: string;
}

export interface CreateAiRacersOptions {
  /** Randomize rival selection, starting grid slots, and pace tiers (Blur-style). */
  shuffle?: boolean;
  /** Fixed rival driver identities assigned across the 7 AI grid slots. */
  rivals?: readonly AiRivalIdentity[];
}

function shuffleInPlace<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function createAiRacers(
  availableDrivers: readonly AiRacerDef[],
  playerDriverId: string,
  options?: CreateAiRacersOptions
): AiRacerState[] {
  const candidates = availableDrivers.filter((d) => d.driverId !== playerDriverId);
  const shouldShuffle = options?.shuffle === true;
  if (shouldShuffle) {
    shuffleInPlace(candidates);
  }
  // Straight-line pace sits near a boosted player lap; rubber band keeps the pack honest
  const basePaces = [1.09, 1.076, 1.062, 1.048, 1.034, 1.02, 1.006];
  const paces = shouldShuffle ? shuffleInPlace([...basePaces]) : basePaces;
  // Meter-based 2-wide stagger so same-side cars start outside the 15 m overtake window
  // and the front row still sits behind the first pickup line on every arena.
  const trackLen = Math.max(1, getTrackMetadata().totalLengthMeters);
  const playerT = DRIVE_CONSTANTS.START_T;
  const gridSlots: Array<{ t: number; lateral: number }> = [
    { t: playerT + 18 / trackLen, lateral: 5.4 },
    { t: playerT + 26 / trackLen, lateral: -5.4 },
    { t: playerT + 38 / trackLen, lateral: 5.4 },
    { t: playerT + 46 / trackLen, lateral: -5.4 },
    { t: playerT + 58 / trackLen, lateral: 5.4 },
    { t: playerT + 66 / trackLen, lateral: -5.4 },
    { t: playerT + 74 / trackLen, lateral: 0.0 },
  ];

  const rivalList =
    options?.rivals && options.rivals.length > 0 ? [...options.rivals] : null;
  if (rivalList && shouldShuffle) {
    shuffleInPlace(rivalList);
  }

  return gridSlots.map((slot, i) => {
    const driver = candidates[i % candidates.length];
    const rival = rivalList ? rivalList[i % rivalList.length] : null;
    const paceJitter = shouldShuffle ? (Math.random() - 0.5) * 0.024 : 0;
    const initFormTarget = shouldShuffle ? (Math.random() - 0.5) * 0.045 : 0;
    return {
      id: `ai_${i}`,
      racerId: rival?.id,
      racerName: rival?.name,
      driverId: driver.driverId,
      name: driver.name,
      primaryColor: driver.primaryColor,
      personality: getAiPersonality(driver.driverId, i),
      t: slot.t,
      lateral: slot.lateral,
      targetLateral: slot.lateral,
      gridLateral: slot.lateral,
      launchHoldTimer: 3.2,
      speed: 0,
      basePace: paces[i % paces.length] + paceJitter,
      headingOffset: 0,
      steerAngle: 0,
      driftDir: 0,
      boostTimer: 0,
      shieldTimer: 0,
      stunTimer: 0,
      wallHitTimer: 0,
      wheelSpin: 0,
      lap: 1,
      lapProgress: slot.t - 0.015,
      inventory: { slots: [], selectedIndex: 0 },
      fireCooldown: 9.2 + i * 0.4,
      laneTimer: 1.2 + i * 0.3,
      padCooldown: 0,
      airHeight: 0,
      airVelY: 0,
      airborne: false,
      bumpLatVel: 0,
      bumpRecoveryTimer: 0,
      headingKick: 0,
      drafting: false,
      attackCooldown: 1.5 + i * 0.4,
      swerveDir: 0,
      swerveTimer: 0,
      fallTimer: 0,
      fallVelY: 0,
      respawnDropTimer: 0,
      fallOutCounter: 0,
      lastHitBy: null,
      lastHitTimer: 0,
      steerLatVel: 0,
      driftSlip: 0,
      bodyRoll: 0,
      formBias: 0,
      formTarget: initFormTarget,
      formTimer: 6 + Math.random() * 8,
      formPhase: Math.random() * Math.PI * 2,
    };
  });
}

export interface RaceRacerSnapshot {
  id: string;
  isPlayer: boolean;
  t: number;
  lateral: number;
  lapProgress: number;
  speed: number;
  shieldTimer: number;
  primaryColor: number;
  name: string;
}

export interface ActiveProjectile {
  id: number;
  kind: 'shunt' | 'bolt' | 'mine' | 'shock';
  ownerId: string;
  t: number;
  lateral: number;
  speed: number; // m/s along track
  latSpeed: number; // m/s lateral
  targetId: string | null;
  life: number;
  maxLife: number;
  radiusMeters: number;
}

export interface BargeWave {
  id: number;
  ownerId: string;
  t: number;
  lateral: number;
  life: number;
  maxLife: number;
  radiusMeters: number;
}

/**
 * Signed shortest arc-length delta from `fromT` to `toT` in [-0.5, +0.5].
 */
export function wrappedDeltaT(fromT: number, toT: number): number {
  let d = toT - fromT;
  while (d > 0.5) d -= 1;
  while (d < -0.5) d += 1;
  return d;
}

export function stepAiRacer(
  ai: AiRacerState,
  playerLapProgress: number,
  activeMines: readonly ActiveProjectile[],
  pickups: readonly PickupNode[],
  dt: number,
  totalLengthMeters: number,
  racingActive: boolean,
  rivals?: readonly RaceRacerSnapshot[],
  handling: VehicleHandlingProfile = DEFAULT_HANDLING_PROFILE
): void {
  if (!racingActive) {
    ai.speed = Math.max(0, ai.speed - 25 * dt);
    ai.drafting = false;
    return;
  }

  if (ai.boostTimer > 0) ai.boostTimer = Math.max(0, ai.boostTimer - dt);
  if (ai.shieldTimer > 0) ai.shieldTimer = Math.max(0, ai.shieldTimer - dt);
  if (ai.stunTimer > 0) ai.stunTimer = Math.max(0, ai.stunTimer - dt);
  if (ai.wallHitTimer > 0) ai.wallHitTimer = Math.max(0, ai.wallHitTimer - dt);
  if (ai.fireCooldown > 0) ai.fireCooldown = Math.max(0, ai.fireCooldown - dt);
  if (ai.padCooldown > 0) ai.padCooldown = Math.max(0, ai.padCooldown - dt);
  if ((ai.bumpRecoveryTimer ?? 0) > 0) {
    ai.bumpRecoveryTimer = Math.max(0, (ai.bumpRecoveryTimer ?? 0) - dt);
  }
  if ((ai.attackCooldown ?? 0) > 0) {
    ai.attackCooldown = Math.max(0, (ai.attackCooldown ?? 0) - dt);
  }
  if ((ai.swerveTimer ?? 0) > 0) {
    ai.swerveTimer = Math.max(0, (ai.swerveTimer ?? 0) - dt);
    if ((ai.swerveTimer ?? 0) === 0) ai.swerveDir = 0;
  }
  if ((ai.lastHitTimer ?? 0) > 0) {
    ai.lastHitTimer = Math.max(0, (ai.lastHitTimer ?? 0) - dt);
    if ((ai.lastHitTimer ?? 0) === 0) ai.lastHitBy = null;
  }
  if ((ai.respawnDropTimer ?? 0) > 0) {
    ai.respawnDropTimer = Math.max(0, (ai.respawnDropTimer ?? 0) - dt);
  }

  // Tumble off open edge after a heavy knockoff slam, then respawn back on deck
  if ((ai.fallTimer ?? 0) > 0) {
    ai.drafting = false;
    ai.swerveDir = 0;
    ai.swerveTimer = 0;
    ai.fallTimer = Math.max(0, (ai.fallTimer ?? 0) - dt);
    ai.fallVelY = (ai.fallVelY ?? 0) - 44 * dt;
    ai.airHeight = (ai.airHeight ?? 0) + ai.fallVelY * dt;
    const coastDs = ai.speed * 0.42 * dt;
    const coastDt = coastDs / Math.max(1, totalLengthMeters);
    ai.t = ((ai.t + coastDt) % 1 + 1) % 1;
    ai.lapProgress += coastDt;
    ai.lateral += Math.sign(ai.lateral || 1) * 5.2 * dt;
    ai.headingKick = (ai.headingKick ?? 0) + Math.sign(ai.lateral || 1) * 2.2 * dt;
    if ((ai.fallTimer ?? 0) === 0) {
      // Respawn cleanly in center lane with brief drop-in animation & spawn grace shield
      ai.lateral = 0;
      ai.targetLateral = 0;
      ai.speed = DRIVE_CONSTANTS.MAX_SPEED * 0.62;
      ai.airHeight = 0;
      ai.airVelY = 0;
      ai.airborne = false;
      ai.bumpLatVel = 0;
      ai.steerLatVel = 0;
      ai.driftSlip = 0;
      ai.bodyRoll = 0;
      ai.headingKick = 0;
      ai.bumpRecoveryTimer = 0;
      ai.boostTimer = 0;
      ai.respawnDropTimer = AI_RESPAWN_DROP_DURATION;
      ai.shieldTimer = Math.max(ai.shieldTimer, 1.4);
      ai.lastHitBy = null;
      ai.lastHitTimer = 0;
    }
    return;
  }

  ai.laneTimer -= dt;

  const frame = sampleTrackAt(ai.t);
  const personality: AiPersonality = ai.personality ?? 'apex';
  const style = getAiStyle(personality);
  const maxLat = Math.max(2.5, frame.width * 0.5 - 1.9);
  const { fallOffLateral } = getLateralBounds(frame.width);

  // Scan nearby rivals: racing cleanly comes FIRST (overtake, space out, draft), fighting is rare & purposeful!
  let draftTargetLat: number | null = null;
  let draftBestDist = Infinity;
  let overtakeTargetLat: number | null = null;
  let overtakeBestDist = Infinity;
  let blockTargetLat: number | null = null;
  let blockBestDist = Infinity;
  let spaceBias = 0;
  let swipeCandidateDir: -1 | 0 | 1 = 0;
  let swipeCandidateIsRetaliation = false;
  let swipeBestDist = Infinity;
  let launchLeadSpeed: number | null = null;
  let launchLeadDist = Infinity;
  const holdingLaunchLane = (ai.launchHoldTimer ?? 0) > 0 && ai.lap <= 1 && ai.t < 0.12;

  if (rivals && rivals.length > 0 && !ai.airborne) {
    for (let i = 0; i < rivals.length; i++) {
      const rv = rivals[i];
      if (rv.id === ai.id) continue;
      const ds = wrappedDeltaT(ai.t, rv.t) * totalLengthMeters; // >0 = rival is ahead
      const dl = rv.lateral - ai.lateral; // >0 = rival is to bot's right
      const absDl = Math.abs(dl);

      // Launch hold keeps the start lane, so lift instead of closing onto the car ahead
      if (holdingLaunchLane && ds > 3.0 && ds < 14 && absDl < 2.8 && ds < launchLeadDist) {
        launchLeadDist = ds;
        launchLeadSpeed = rv.speed;
      }

      // 1. Clean overtake: if a car is closely ahead in our lane (3.5m..15m), pull out to pass instead of rear-ending!
      if (ds > 3.5 && ds < 15 && absDl < 3.4) {
        if (ds < overtakeBestDist) {
          overtakeBestDist = ds;
          const roomRight = maxLat - 1.2 - rv.lateral;
          const roomLeft = rv.lateral + maxLat - 1.2;
          // Pass on the outside of a wide car so both sides of the grid do not dive into the center together
          const outsideSign: 1 | -1 = Math.abs(rv.lateral) > 1.2 ? (rv.lateral >= 0 ? 1 : -1) : roomRight >= roomLeft ? 1 : -1;
          const roomOutside = outsideSign > 0 ? roomRight : roomLeft;
          const passSign = roomOutside > 3.2 ? outsideSign : ((-outsideSign) as 1 | -1);
          overtakeTargetLat = Math.max(-maxLat + 1.0, Math.min(maxLat - 1.0, rv.lateral + passSign * 4.4));
        }
      } else if (ds >= 12 && ds < 34 && absDl < style.draftLat) {
        // 2. Slipstream draft cone (12m..34m ahead — once closer, switch to overtaking!)
        if (ds < draftBestDist) {
          draftBestDist = ds;
          draftTargetLat = rv.lateral;
        }
      }

      // 3. Soft pack spacing: keep bots from randomly clumping into each other's doors
      if (Math.abs(ds) < 5.5 && absDl < 3.2 && ai.lastHitBy !== rv.id) {
        const pushAway = dl >= 0 ? -1 : 1;
        spaceBias += pushAway * (3.2 - absDl) * 0.65;
      }

      // 4. Defensive line (blockers only, player only, close range — never twitch-mirroring other bots!)
      if (
        (personality === 'blocker' || personality === 'brawler') &&
        rv.isPlayer &&
        ds < -4.0 &&
        ds > -18 &&
        absDl < 7.5 &&
        rv.speed >= ai.speed - 2.0
      ) {
        if (-ds < blockBestDist) {
          blockBestDist = -ds;
          blockTargetLat = Math.max(-maxLat + 1.4, Math.min(maxLat - 1.4, rv.lateral));
        }
      }

      // 5. Intentional side-swipe: primarily RETALIATION after being hit, or a rare brawler nudge on straights
      const isRetaliation = ai.lastHitBy === rv.id && (ai.lastHitTimer ?? 0) > 0;
      const canUnprovokedBrawl =
        style.brawlChance > 0.1 && Math.abs(frame.curvature) < 0.006 && (rv.isPlayer || personality === 'brawler');
      if ((isRetaliation || canUnprovokedBrawl) && Math.abs(ds) < 4.4 && absDl > 1.8 && absDl < 5.2) {
        const swipeDir: -1 | 1 = dl >= 0 ? 1 : -1;
        // Keep generous margin from open edges so bots don't throw themselves off the cliff
        const roomInDir = swipeDir > 0 ? maxLat - 1.4 - ai.lateral : ai.lateral + maxLat - 1.4;
        if (roomInDir > 0.8 && (isRetaliation || !swipeCandidateIsRetaliation) && absDl < swipeBestDist) {
          swipeBestDist = absDl;
          swipeCandidateDir = swipeDir;
          swipeCandidateIsRetaliation = isRetaliation;
        }
      }
    }
  }

  ai.drafting =
    draftTargetLat !== null && draftBestDist >= 12 && draftBestDist < 34 && Math.abs(ai.lateral - draftTargetLat) < 2.8;

  // Mild form swings so pack order still churns without fighting the catch-up band
  ai.formPhase = (ai.formPhase ?? 0) + dt * 0.14;
  ai.formTimer = (ai.formTimer ?? 6) - dt;
  if (ai.formTimer <= 0) {
    ai.formTimer = 6.5 + Math.random() * 8.5;
    ai.formTarget = (Math.random() - 0.48) * 0.042;
  }
  const formTarget = ai.formTarget ?? 0;
  ai.formBias = (ai.formBias ?? 0) + (formTarget - (ai.formBias ?? 0)) * Math.min(1, dt * 0.55);
  const dynamicForm = ai.formBias + Math.sin(ai.formPhase) * 0.01;

  // Meter-based player gap: catch up when trailing, ease off when far ahead
  const playerGapM = (playerLapProgress - ai.lapProgress) * totalLengthMeters;
  let catchUp = 0;
  let easeOff = 0;
  if (playerGapM > 10) {
    catchUp = Math.min(0.22, (playerGapM - 10) * 0.00185);
  } else if (playerGapM < -16) {
    easeOff = Math.min(0.34, (-playerGapM - 16) * 0.00185);
  }

  let packLeaderProg = playerLapProgress;
  if (rivals) {
    for (let i = 0; i < rivals.length; i++) {
      const rv = rivals[i];
      if (rv.id === ai.id) continue;
      if (rv.lapProgress > packLeaderProg) packLeaderProg = rv.lapProgress;
    }
  }
  const packGapM = (packLeaderProg - ai.lapProgress) * totalLengthMeters;
  const packCatch = packGapM > 42 ? Math.min(0.055, (packGapM - 42) * 0.00038) : 0;

  const cornerSlowdown = 1 - Math.min(0.12, Math.abs(frame.curvature) * 7.1 * style.cornerSlowScale);
  const draftBonus = ai.drafting ? 0.06 : 0;
  const maxCruiseSpeed = DRIVE_CONSTANTS.MAX_SPEED * handling.maxSpeedScale;
  const maxBoostSpeed = DRIVE_CONSTANTS.BOOST_MAX_SPEED * handling.boostSpeedScale;
  const desiredMax =
    ai.stunTimer > 0
      ? maxCruiseSpeed * 0.52 * handling.hitSlowRetention
      : ai.boostTimer > 0
        ? maxBoostSpeed * (1 - easeOff * 0.96)
        : maxCruiseSpeed * (ai.basePace + dynamicForm + catchUp - easeOff + packCatch + draftBonus) * cornerSlowdown;

  // Match launch vs top-end pull personality for AI rivals
  const speedRatio = Math.max(0, Math.min(1, ai.speed / Math.max(1, maxCruiseSpeed)));
  const pull = handling.topEndPull;
  const pullShape = Math.max(0.58, 1 - speedRatio * Math.max(0.04, 0.24 - pull * 0.45) + speedRatio * speedRatio * pull * 0.34);
  const launching = (ai.launchHoldTimer ?? 0) > 0 && ai.lap <= 1 && ai.t < 0.12;
  if ((ai.launchHoldTimer ?? 0) > 0) {
    ai.launchHoldTimer = Math.max(0, (ai.launchHoldTimer ?? 0) - dt);
  }
  if (launching) {
    ai.laneTimer = Math.max(ai.laneTimer, 1.4);
  }
  // Pace and chassis already differ; a modest launch spread keeps the grid from leaving as one block
  const launchBias = launching ? 0.975 + (ai.basePace - 1.04) * 0.55 : 1;
  const baseAccel = ai.boostTimer > 0 ? 68 : ai.stunTimer > 0 ? 18 : ai.drafting ? 54 : 46;
  const accel = baseAccel * handling.accelScale * (ai.boostTimer > 0 ? 1.0 : pullShape) * launchBias;
  ai.speed += (desiredMax - ai.speed) * Math.min(1, dt * (accel / 18));
  if (holdingLaunchLane && launchLeadSpeed !== null && ai.speed > launchLeadSpeed + 1.0) {
    ai.speed = launchLeadSpeed + 1.0;
  }
  ai.speed = Math.max(0, Math.min(maxBoostSpeed * 1.04, ai.speed));

  const activePads = getActiveBoostPads();

  // Hold the starting lane through GO, the first pickup row, and the launch pad.
  // Grid neighbors sit in the overtake window, so an early pull-out funnels everyone into the center.
  if (launching) {
    ai.targetLateral = ai.gridLateral ?? ai.lateral;
  } else {
    // Steering intelligence: clean apex line -> boost pads -> pickups -> overtake/draft -> soft spacing -> mine dodge
    if (ai.laneTimer <= 0) {
      ai.laneTimer = 2.8 + Math.random() * 1.7;
      const apexBias =
        Math.abs(frame.curvature) > 0.005 ? Math.sign(frame.curvature) * (maxLat * style.apexBiasScale) : 0;
      ai.targetLateral = apexBias + (Math.random() - 0.5) * (maxLat * 0.38) * style.laneWander;
    }

    // Slipstream: hunters commit to the cone, other styles only tuck in lightly
    if (style.draftBlend > 0.05 && draftTargetLat !== null && draftBestDist >= 12) {
      ai.targetLateral = ai.targetLateral * (1 - style.draftBlend) + draftTargetLat * style.draftBlend;
    }

    // Blockers defend the line when the player closes; heavy brawlers lean on the door a little
    if (blockTargetLat !== null && style.blockBlend > 0.05) {
      ai.targetLateral = ai.targetLateral * (1 - style.blockBlend) + blockTargetLat * style.blockBlend;
    }

    // Target upcoming boost pads only when the car is already close to that lane
    const padLookAheadT = 42 / Math.max(1, totalLengthMeters);
    for (let i = 0; i < activePads.length; i++) {
      const pad = activePads[i];
      const dtAhead = wrappedDeltaT(ai.t, pad.t);
      if (dtAhead > 0 && dtAhead < padLookAheadT) {
        const latGap = Math.abs(pad.lateralCenter - ai.lateral);
        if (latGap < 3.2) {
          ai.targetLateral = pad.lateralCenter;
        }
        break;
      }
    }

    // Collect a pickup only when it is already near the current racing line
    const lookAheadT = 32 / Math.max(1, totalLengthMeters);
    if (ai.inventory.slots.length < MAX_INVENTORY_SLOTS) {
      const reach = ai.inventory.slots.length === 0 ? style.pickupReach : Math.max(2.1, style.pickupReach - 0.9);
      let bestD = Infinity;
      let bestLat: number | null = null;
      for (let i = 0; i < pickups.length; i++) {
        const pk = pickups[i];
        if (pk.respawnTimer > 0) continue;
        const dtAhead = wrappedDeltaT(ai.t, pk.t);
        if (dtAhead > 0 && dtAhead < lookAheadT && Math.abs(pk.lateral - ai.lateral) <= reach) {
          // Leave a pickup for the rival already closer to it so two cars do not dive onto the same item
          let claimed = false;
          if (rivals) {
            for (let r = 0; r < rivals.length; r++) {
              const rv = rivals[r];
              if (rv.id === ai.id) continue;
              const rvAhead = wrappedDeltaT(rv.t, pk.t);
              if (
                rvAhead > 0 &&
                rvAhead + 1.5 / Math.max(1, totalLengthMeters) < dtAhead &&
                Math.abs(rv.lateral - pk.lateral) < 3.2
              ) {
                claimed = true;
                break;
              }
            }
          }
          if (claimed) continue;
          const score = dtAhead * totalLengthMeters + Math.abs(pk.lateral - ai.lateral) * 1.1;
          if (score < bestD) {
            bestD = score;
            bestLat = pk.lateral;
          }
        }
      }
      if (bestLat !== null) ai.targetLateral = bestLat;
    }

    // Clean overtaking overrides cruising/blocking so bots pass AROUND slower cars instead of slamming bumpers
    if (overtakeTargetLat !== null) {
      ai.targetLateral = overtakeTargetLat;
    }

    // Subtle spacing bias so bots fan out naturally side-by-side instead of rubbing doors all lap
    if (Math.abs(spaceBias) > 0.05 && (ai.swerveTimer ?? 0) <= 0) {
      ai.targetLateral += Math.max(-2.6, Math.min(2.6, spaceBias));
    }

    // Rare, purposeful side-swipe: retaliate if just hit, or occasional brawler check on straights
    if (
      (ai.swerveTimer ?? 0) <= 0 &&
      (ai.attackCooldown ?? 0) <= 0 &&
      (ai.bumpRecoveryTimer ?? 0) <= 0 &&
      swipeCandidateDir !== 0 &&
      ai.stunTimer <= 0
    ) {
      const chance = swipeCandidateIsRetaliation ? style.retaliateChance : style.brawlChance;
      if (Math.random() < chance) {
        ai.swerveDir = swipeCandidateDir;
        ai.swerveTimer = swipeCandidateIsRetaliation ? 0.34 : 0.28;
        ai.attackCooldown = swipeCandidateIsRetaliation ? 5.0 : 8.5 + Math.random() * 3.0;
      } else {
        // Long backoff so bots stay calm and racing-focused between checks
        ai.attackCooldown = swipeCandidateIsRetaliation ? 1.1 : 2.2;
      }
    }
    if ((ai.swerveTimer ?? 0) > 0 && (ai.swerveDir ?? 0) !== 0) {
      const safeEdge = maxLat - 1.1;
      ai.targetLateral = Math.max(-safeEdge, Math.min(safeEdge, ai.lateral + (ai.swerveDir ?? 0) * 4.2));
    }

    // Dodge armed mines directly in path (highest safety priority!)
    for (let i = 0; i < activeMines.length; i++) {
      const m = activeMines[i];
      if (m.ownerId === ai.id) continue;
      const dtAhead = wrappedDeltaT(ai.t, m.t);
      if (dtAhead > 0 && dtAhead < 36 / Math.max(1, totalLengthMeters)) {
        if (Math.abs(ai.lateral - m.lateral) < 3.4) {
          ai.targetLateral = m.lateral >= 0 ? -maxLat * 0.65 : maxLat * 0.65;
          ai.swerveDir = 0;
          ai.swerveTimer = 0;
          break;
        }
      }
    }
  }

  // Choose left (safe lower) or right (upper boost) lane on forked split sectors
  const activeSplit = getActiveTrackSplit();
  const splitProfile = getTrackSplitProfileAt(ai.t);
  if (activeSplit) {
    const dtToFork = wrappedDeltaT(ai.t, activeSplit.startT);
    const inForkZone =
      (dtToFork >= 0 && dtToFork < 0.03) ||
      (ai.t >= activeSplit.startT && ai.t <= activeSplit.medianEndT);
    if (inForkZone) {
      const preferredSign = (ai.id.charCodeAt(ai.id.length - 1) % 2 === 0) ? 1 : -1;
      if (splitProfile?.medianActive) {
        const committed = ai.lateral >= 0 ? 1 : -1;
        ai.targetLateral = committed * 9.2;
      } else {
        ai.targetLateral = preferredSign * 9.2;
      }
    }
  }

  // Line up near center when approaching a skybridge / crest jump ramp
  const activeGap = getActiveTrackGap();
  if (activeGap) {
    const dtToJump = wrappedDeltaT(ai.t, activeGap.rampStartT);
    if (dtToJump > 0 && dtToJump < 46 / Math.max(1, totalLengthMeters)) {
      ai.targetLateral *= 0.3;
    }
  }

  // Fight hard inward if shoved dangerously close to an open drop-off
  if (Math.abs(ai.lateral) > maxLat - 0.5) {
    ai.targetLateral = Math.sign(ai.lateral) * (maxLat - 2.2);
  } else {
    ai.targetLateral = Math.max(-maxLat, Math.min(maxLat, ai.targetLateral));
  }

  const latDiff = ai.targetLateral - ai.lateral;
  // Temporarily weaken AI steering authority right after a heavy slam so knockbacks feel real
  const recovery = ai.bumpRecoveryTimer ?? 0;
  const steerScale = recovery > 0 ? Math.max(0.2, 1 - recovery * 2.0) : 1.0;
  const isSwerving = (ai.swerveTimer ?? 0) > 0;
  const maxSteerRate = isSwerving ? 13.8 : 10.2;
  const desiredSteerLatVel = Math.max(-maxSteerRate, Math.min(maxSteerRate, latDiff * 2.4)) * steerScale;
  // Smooth lateral steering inertia so bots ease into and out of lane changes instead of snapping!
  const steerResp = isSwerving ? 9.5 : 5.8;
  let steerLatVel = ai.steerLatVel ?? 0;
  steerLatVel += (desiredSteerLatVel - steerLatVel) * (1 - Math.exp(-steerResp * dt));
  if (Math.abs(steerLatVel) < 0.01 && Math.abs(desiredSteerLatVel) < 0.01) steerLatVel = 0;
  ai.steerLatVel = steerLatVel;

  let bumpLatVel = ai.bumpLatVel ?? 0;
  if (Math.abs(bumpLatVel) > 0.01) {
    bumpLatVel *= Math.exp(-5.0 * dt);
    if (Math.abs(bumpLatVel) < 0.04) bumpLatVel = 0;
  } else {
    bumpLatVel = 0;
  }
  ai.bumpLatVel = bumpLatVel;
  const totalLatVel = steerLatVel + bumpLatVel;
  const prevAiLat = ai.lateral;
  const nextAiLat = ai.lateral + totalLatVel * dt;

  // Hard knockback slams can actually shove a rival off the open edge!
  const knockedHard = Math.abs(bumpLatVel) > AI_KNOCKOFF_LAT_VEL || Math.abs(prevAiLat) > maxLat + 0.1;
  if (knockedHard) {
    ai.lateral = nextAiLat;
    if (Math.abs(ai.lateral) > fallOffLateral) {
      ai.fallTimer = AI_FALL_DURATION;
      ai.fallVelY = 4.5;
      ai.airborne = false;
      ai.boostTimer = 0;
      ai.swerveDir = 0;
      ai.swerveTimer = 0;
      ai.fallOutCounter = (ai.fallOutCounter ?? 0) + 1;
      ai.wallHitTimer = 0.25;
      return;
    }
  } else {
    ai.lateral = Math.max(-maxLat, Math.min(maxLat, nextAiLat));
    // Gentle bumps against edge bounce slightly & scrub speed
    if ((ai.lateral === maxLat && bumpLatVel > 2.5) || (ai.lateral === -maxLat && bumpLatVel < -2.5)) {
      ai.bumpLatVel = -bumpLatVel * 0.35;
      ai.speed *= 0.96;
      ai.wallHitTimer = Math.max(ai.wallHitTimer, 0.16);
    }
  }

  if (splitProfile && splitProfile.medianActive && !ai.airborne) {
    const laneLimit = splitProfile.medianHalfWidth + 1.05;
    if (Math.abs(ai.lateral) < laneLimit) {
      ai.lateral = (prevAiLat >= 0 ? 1 : -1) * laneLimit;
    }
  }

  let headingKick = ai.headingKick ?? 0;
  if (Math.abs(headingKick) > 0.001) {
    headingKick *= Math.exp(-6.5 * dt);
  } else {
    headingKick = 0;
  }
  ai.headingKick = headingKick;

  const targetSteer = Math.max(-0.45, Math.min(0.45, latDiff * 0.075 + frame.curvature * 18));
  ai.steerAngle += (targetSteer - ai.steerAngle) * (1 - Math.exp(-8.5 * dt));

  // Smooth nose heading follow-through (eliminates sudden sideways flicks)
  const targetHeading = Math.max(-0.44, Math.min(0.44, steerLatVel * 0.03 + headingKick));
  ai.headingOffset += (targetHeading - ai.headingOffset) * (1 - Math.exp(-8.2 * dt));

  const wasDrifting = ai.driftDir !== 0;
  ai.driftDir =
    !ai.airborne && Math.abs(frame.curvature) > 0.008 && ai.speed > 34
      ? frame.curvature > 0
        ? 1
        : -1
      : 0;

  // Spring-damped drift slip angle matching the player's kart (zero binary pop!)
  const speedSlipScale = Math.min(1, Math.abs(ai.speed) / 40);
  const targetDriftSlip = ai.driftDir !== 0 ? ai.driftDir * 0.2 * speedSlipScale : 0;
  const slipResp = ai.driftDir !== 0 ? 7.5 : 9.0;
  let driftSlip = ai.driftSlip ?? 0;
  driftSlip += (targetDriftSlip - driftSlip) * (1 - Math.exp(-slipResp * dt));
  if (Math.abs(driftSlip) < 0.001 && ai.driftDir === 0) driftSlip = 0;
  ai.driftSlip = driftSlip;

  // Subtle chassis roll into turns and lane changes for natural driving weight
  const targetRoll = Math.max(-0.11, Math.min(0.11, -steerLatVel * 0.008 - frame.curvature * ai.speed * 0.045));
  let bodyRoll = ai.bodyRoll ?? 0;
  bodyRoll += (targetRoll - bodyRoll) * (1 - Math.exp(-8.0 * dt));
  ai.bodyRoll = bodyRoll;

  // Exit drift mini-turbo boost so rivals accelerate out of corners just like players
  if (wasDrifting && ai.driftDir === 0 && ai.boostTimer <= 0 && ai.stunTimer <= 0) {
    ai.boostTimer = 0.65;
  }

  // Check boost pad overlap for AI too
  if (!ai.airborne && ai.padCooldown <= 0 && ai.speed > 6) {
    for (let i = 0; i < activePads.length; i++) {
      const pad = activePads[i];
      if (Math.abs(wrappedDeltaT(ai.t, pad.t)) <= (pad.lengthMeters * 0.5 + 1.5) / totalLengthMeters) {
        if (Math.abs(ai.lateral - pad.lateralCenter) <= pad.widthMeters * 0.5 + 1.0) {
          ai.boostTimer = Math.max(ai.boostTimer, 1.55);
          ai.speed = Math.max(ai.speed, DRIVE_CONSTANTS.MAX_SPEED * 0.98);
          ai.padCooldown = 0.65;
          break;
        }
      }
    }
  }

  const ds = ai.speed * dt;
  const dT = ds / Math.max(1, totalLengthMeters);
  const prevT = ai.t;
  ai.t = ((ai.t + dT) % 1 + 1) % 1;
  ai.lapProgress += dT;

  // AI skybridge ramp jump arc so rivals fly cleanly across the chasm when arena has one
  if (activeGap && !ai.airborne && prevT <= activeGap.gapStartT && ai.t > activeGap.gapStartT && dT > 0) {
    ai.airborne = true;
    ai.airHeight = activeGap.rampHeightMeters;
    ai.airVelY = Math.max(11.0, Math.min(15.2, ai.speed * 0.16 + 2.2));
  }
  if (ai.airborne) {
    ai.airVelY = (ai.airVelY ?? 0) - DRIVE_CONSTANTS.JUMP_GRAVITY * dt;
    ai.airHeight = (ai.airHeight ?? 0) + ai.airVelY * dt;
    if (!isInTrackGap(ai.t)) {
      const groundH = getTrackSurfaceOffsetAt(ai.t, ai.lateral);
      if (ai.airHeight <= groundH) {
        ai.airHeight = groundH;
        ai.airVelY = 0;
        ai.airborne = false;
      }
    }
  } else {
    ai.airHeight = getTrackSurfaceOffsetAt(ai.t, ai.lateral);
  }

  const finishT = DRIVE_CONSTANTS.FINISH_T;
  if (prevT < finishT && ai.t >= finishT && dT > 0 && ai.lapProgress >= 0.5) {
    ai.lap += 1;
  }
  ai.wheelSpin += (ai.speed * dt) / DRIVE_CONSTANTS.WHEEL_RADIUS;
}

export interface AiThreatSnapshot {
  ownerId: string;
  kind: ActiveProjectile['kind'];
  t: number;
  lateral: number;
}

/**
 * Pick a held item for a deliberate use, or null to keep holding.
 * Shield answers incoming fire, nitro answers a gap, mines cover a close chase.
 */
export function chooseAiPowerUpSlot(
  ai: AiRacerState,
  rivals: readonly RaceRacerSnapshot[],
  threats: readonly AiThreatSnapshot[],
  totalLengthMeters: number,
  playerLapProgress: number
): number | null {
  const slots = ai.inventory.slots;
  if (slots.length === 0) return null;

  const findSlot = (type: PowerUpType): number => slots.indexOf(type);

  const personality: AiPersonality = ai.personality ?? 'apex';
  const shieldRange = personality === 'apex' ? 54 : personality === 'blocker' ? 48 : 42;
  if (ai.shieldTimer <= 0) {
    const shieldIdx = findSlot('shield');
    if (shieldIdx >= 0) {
      for (let i = 0; i < threats.length; i++) {
        const th = threats[i];
        if (th.ownerId === ai.id) continue;
        if (th.kind !== 'bolt' && th.kind !== 'shunt' && th.kind !== 'shock') continue;
        const dist = trackSpaceDistance(ai.t, ai.lateral, th.t, th.lateral, totalLengthMeters);
        if (dist < shieldRange) return shieldIdx;
      }
    }
  }

  let nearestRivalM = Infinity;
  let rivalAheadM = Infinity;
  let rivalAheadLat = Infinity;
  let rivalBehindM = Infinity;
  let rivalBehindLat = Infinity;
  let leading = ai.lapProgress >= playerLapProgress;
  for (let i = 0; i < rivals.length; i++) {
    const rv = rivals[i];
    if (rv.id === ai.id) continue;
    if (rv.lapProgress > ai.lapProgress) leading = false;
    const ds = wrappedDeltaT(ai.t, rv.t) * totalLengthMeters;
    const absDl = Math.abs(rv.lateral - ai.lateral);
    const dist = Math.hypot(ds, rv.lateral - ai.lateral);
    if (dist < nearestRivalM) nearestRivalM = dist;
    if (ds > 0 && ds < rivalAheadM) {
      rivalAheadM = ds;
      rivalAheadLat = absDl;
    }
    if (ds < 0 && -ds < rivalBehindM) {
      rivalBehindM = -ds;
      rivalBehindLat = absDl;
    }
  }

  const bargeIdx = findSlot('barge');
  const bargeRange = personality === 'brawler' ? 11.0 : personality === 'apex' ? 7.4 : 9.0;
  // Barge only a rival that is actually alongside, and not while the opening pack is still shoulder to shoulder
  if (bargeIdx >= 0 && nearestRivalM < bargeRange && ai.lapProgress > 0.22) return bargeIdx;

  const behindPlayerM = (playerLapProgress - ai.lapProgress) * totalLengthMeters;
  const nitroIdx = findSlot('nitro');
  const nitroGap = personality === 'hunter' ? 8 : personality === 'apex' ? 22 : 12;
  const nitroChase = personality === 'hunter' ? 36 : personality === 'apex' ? 18 : 28;
  if (nitroIdx >= 0 && (behindPlayerM > nitroGap || rivalAheadM < nitroChase)) return nitroIdx;

  const boltIdx = findSlot('bolt');
  const boltLat = personality === 'apex' ? 2.4 : 3.1;
  if (boltIdx >= 0 && rivalAheadM > 6 && rivalAheadM < 38 && rivalAheadLat < boltLat) return boltIdx;

  const shuntIdx = findSlot('shunt');
  const shuntMin = personality === 'apex' ? 14 : 8;
  const shuntMax = personality === 'hunter' ? 100 : personality === 'apex' ? 58 : 90;
  if (shuntIdx >= 0 && rivalAheadM > shuntMin && rivalAheadM < shuntMax) return shuntIdx;

  const mineIdx = findSlot('mine');
  const mineNear = personality === 'blocker' ? 4 : 5;
  const mineFar = personality === 'blocker' ? 32 : 26;
  if (mineIdx >= 0 && rivalBehindM > mineNear && rivalBehindM < mineFar && rivalBehindLat < 5) return mineIdx;

  const shockIdx = findSlot('shock');
  const shockRange = personality === 'apex' ? 55 : 80;
  if (shockIdx >= 0 && !leading && nearestRivalM < shockRange) return shockIdx;

  return null;
}

export function sortRaceStandings(racers: readonly RaceRacerSnapshot[]): RaceRacerSnapshot[] {
  return [...racers].sort((a, b) => b.lapProgress - a.lapProgress);
}

export function getPlayerPositionOrdinal(pos: number): string {
  if (pos === 1) return '1st';
  if (pos === 2) return '2nd';
  if (pos === 3) return '3rd';
  return `${pos}th`;
}

/**
 * Pure helper computing world distance between two track-space positions.
 */
export function trackSpaceDistance(
  tA: number,
  latA: number,
  tB: number,
  latB: number,
  totalLengthMeters: number
): number {
  const ds = wrappedDeltaT(tA, tB) * totalLengthMeters;
  const dl = latB - latA;
  return Math.hypot(ds, dl);
}
