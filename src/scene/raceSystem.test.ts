import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addPickupToInventory,
  BOLT_MAX_CHARGES,
  consumeSelectedPowerUp,
  chooseAiPowerUpSlot,
  createAiRacers,
  createInitialPickups,
  cycleInventorySlot,
  getAiPersonality,
  getAiStyle,
  getCollisionPunch,
  getSlotCharges,
  MAX_INVENTORY_SLOTS,
  POWER_UP_ORDER,
  POWER_UPS,
  sortRaceStandings,
  stepAiRacer,
} from './raceSystem';
import { getTrackMetadata, TRACK_WIDTH } from './trackMath';

const TOTAL_LEN = getTrackMetadata().totalLengthMeters;

test('all 7 Blur-style power-ups exist and spawn cleanly across the 3.5 km circuit', () => {
  assert.equal(POWER_UP_ORDER.length, 7);
  const pickups = createInitialPickups();
  assert.ok(pickups.length >= 36, `expected rich pickup coverage, got ${pickups.length}`);
  const seen = new Set(pickups.map((p) => p.type));
  for (const type of POWER_UP_ORDER) {
    assert.ok(POWER_UPS[type], `missing metadata for ${type}`);
    assert.ok(seen.has(type), `power-up ${type} should spawn on track`);
  }
  for (const pk of pickups) {
    assert.ok(pk.t >= 0 && pk.t < 1, `pickup t out of range: ${pk.t}`);
    assert.ok(Math.abs(pk.lateral) < TRACK_WIDTH * 0.5 - 1.0, `pickup too close to wall: ${pk.lateral}`);
  }
});

test('3-slot Blur power-up inventory adds, cycles, caps at 3, and consumes cleanly', () => {
  const inv = { slots: [], selectedIndex: 0 };
  assert.equal(addPickupToInventory(inv, 'nitro'), true);
  assert.equal(addPickupToInventory(inv, 'shunt'), true);
  assert.equal(addPickupToInventory(inv, 'shield'), true);
  assert.equal(addPickupToInventory(inv, 'bolt'), false, 'inventory must cap at 3 slots');
  assert.equal(inv.slots.length, MAX_INVENTORY_SLOTS);

  cycleInventorySlot(inv, 1);
  assert.equal(inv.selectedIndex, 1);
  assert.equal(consumeSelectedPowerUp(inv), 'shunt');
  assert.equal(inv.slots.length, 2);
  assert.deepEqual(inv.slots, ['nitro', 'shield']);
});

test('Bolt holds 3 separate charges and retains remaining count across slot cycling', () => {
  const inv = { slots: [], selectedIndex: 0 };
  assert.equal(addPickupToInventory(inv, 'bolt'), true);
  assert.equal(addPickupToInventory(inv, 'nitro'), true);
  assert.equal(getSlotCharges(inv, 0), BOLT_MAX_CHARGES);
  assert.equal(getSlotCharges(inv, 1), 1);

  // Fire first Bolt charge -> 2 left in slot 0
  assert.equal(consumeSelectedPowerUp(inv), 'bolt');
  assert.equal(inv.slots[0], 'bolt');
  assert.equal(getSlotCharges(inv, 0), 2);

  // Cycle to Nitro, fire it, verify Bolt still has 2 charges
  cycleInventorySlot(inv, 1);
  assert.equal(consumeSelectedPowerUp(inv), 'nitro');
  assert.equal(inv.slots.length, 1);
  assert.equal(inv.slots[0], 'bolt');
  assert.equal(getSlotCharges(inv, 0), 2);

  // Fire remaining 2 Bolt shots -> slot clears on final shot
  assert.equal(consumeSelectedPowerUp(inv), 'bolt');
  assert.equal(getSlotCharges(inv, 0), 1);
  assert.equal(consumeSelectedPowerUp(inv), 'bolt');
  assert.equal(inv.slots.length, 0);
});

test('AI racers never duplicate player driver, stay inside road bounds, and rank accurately', () => {
  const roster = [
    { driverId: 'rally-coupe', name: 'Rally Coupe', primaryColor: 0xeaecef },
    { driverId: 'compact-hatch', name: 'Compact Hatch', primaryColor: 0x3ba4e6 },
    { driverId: 'street-kart', name: 'Street Kart', primaryColor: 0xf28c38 },
    { driverId: 'beach-buggy', name: 'Beach Buggy', primaryColor: 0x35c4b8 },
    { driverId: 'police-sedan', name: 'Police Sedan', primaryColor: 0x383d46 },
    { driverId: 'taxi-sedan', name: 'Taxi Sedan', primaryColor: 0xeea544 },
    { driverId: 'micro-kei', name: 'Micro Kei', primaryColor: 0x8cc248 },
    { driverId: 'pink-lowrider', name: 'Pink Lowrider', primaryColor: 0xe85f9d },
  ];
  const ais = createAiRacers(roster, 'rally-coupe');
  assert.equal(ais.length, 7);
  assert.ok(ais.every((a) => a.driverId !== 'rally-coupe'));
  assert.equal(new Set(ais.map((a) => a.driverId)).size, 7);

  const pickups = createInitialPickups();
  for (let i = 0; i < 120; i++) {
    for (const ai of ais) {
      stepAiRacer(ai, 0.05, [], pickups, 1 / 60, TOTAL_LEN, true);
      assert.ok(Math.abs(ai.lateral) <= TRACK_WIDTH * 0.5, `AI escaped road: ${ai.lateral}`);
    }
  }
  assert.ok(ais[0].speed > 20, 'AI should accelerate smoothly onto circuit');

  const sorted = sortRaceStandings(
    ais.map((a) => ({
      id: a.id,
      isPlayer: false,
      t: a.t,
      lateral: a.lateral,
      lapProgress: a.lapProgress,
      speed: a.speed,
      shieldTimer: a.shieldTimer,
      primaryColor: a.primaryColor,
      name: a.name,
    }))
  );
  assert.ok(sorted[0].lapProgress >= sorted[sorted.length - 1].lapProgress);
});

test('AI personalities assign deterministically and support drafting, blocking, and open-edge knockoffs', () => {
  const roster = [
    { driverId: 'mini-tractor', name: 'Mini Tractor', primaryColor: 0xf0bd32 },
    { driverId: 'police-sedan', name: 'Police Sedan', primaryColor: 0x383d46 },
    { driverId: 'rally-coupe', name: 'Rally Coupe', primaryColor: 0xeaecef },
    { driverId: 'compact-hatch', name: 'Compact Hatch', primaryColor: 0x3ba4e6 },
    { driverId: 'taxi-sedan', name: 'Taxi Sedan', primaryColor: 0xeea544 },
    { driverId: 'beach-buggy', name: 'Beach Buggy', primaryColor: 0x35c4b8 },
  ];
  const ais = createAiRacers(roster, 'beach-buggy');
  assert.equal(ais[0].personality, 'brawler');
  assert.equal(ais[1].personality, 'blocker');
  assert.equal(ais[2].personality, 'apex');
  assert.equal(ais[3].personality, 'apex');

  // Drafting: hunter tucked behind player gets drafting flag
  const hunter = createAiRacers(
    [
      { driverId: 'street-kart', name: 'Street Kart', primaryColor: 0xf28c38 },
      { driverId: 'beach-buggy', name: 'Beach Buggy', primaryColor: 0x35c4b8 },
    ],
    'beach-buggy'
  )[0];
  hunter.t = 0.2;
  hunter.lateral = 1.0;
  hunter.speed = 55;
  hunter.laneTimer = 5;
  const playerAhead = [
    {
      id: 'player',
      isPlayer: true,
      t: 0.2 + 16 / TOTAL_LEN,
      lateral: 2.0,
      lapProgress: 0.2,
      speed: 60,
      shieldTimer: 0,
      primaryColor: 0x35c4b8,
      name: 'Beach Buggy',
    },
  ];
  stepAiRacer(hunter, 0.2, [], [], 1 / 60, TOTAL_LEN, true, playerAhead);
  assert.equal(hunter.drafting, true, 'hunter should engage slipstream when directly behind a rival');

  // Blocking: blocker ahead gently defends against a fast-closing player behind
  const blocker = ais[1];
  blocker.t = 0.3;
  blocker.lateral = 0;
  blocker.speed = 54;
  blocker.laneTimer = 5;
  blocker.targetLateral = 0;
  const playerBehind = [
    {
      id: 'player',
      isPlayer: true,
      t: 0.3 - 14 / TOTAL_LEN,
      lateral: 5.5,
      lapProgress: 0.29,
      speed: 62,
      shieldTimer: 0,
      primaryColor: 0x35c4b8,
      name: 'Beach Buggy',
    },
  ];
  stepAiRacer(blocker, 0.29, [], [], 1 / 60, TOTAL_LEN, true, playerBehind);
  assert.ok(blocker.targetLateral > 1.8 && blocker.targetLateral < 4.5, `blocker should gently defend line, got ${blocker.targetLateral}`);

  // Clean overtake: bot pulls out to pass a car closely ahead instead of rear-ending
  const apex = ais[3];
  apex.t = 0.35;
  apex.lateral = 0;
  apex.speed = 60;
  apex.laneTimer = 5;
  apex.targetLateral = 0;
  apex.attackCooldown = 0;
  const slowAhead = [
    {
      id: 'player',
      isPlayer: true,
      t: 0.35 + 8 / TOTAL_LEN,
      lateral: 0.5,
      lapProgress: 0.35,
      speed: 45,
      shieldTimer: 0,
      primaryColor: 0x35c4b8,
      name: 'Beach Buggy',
    },
  ];
  stepAiRacer(apex, 0.35, [], [], 1 / 60, TOTAL_LEN, true, slowAhead);
  assert.ok(Math.abs(apex.targetLateral) > 2.5, `bot should pull out cleanly to overtake, got ${apex.targetLateral}`);

  // Non-brawler bots do not start unprovoked side-swipes
  apex.t = 0.36;
  apex.lateral = 0;
  apex.attackCooldown = 0;
  apex.lastHitBy = null;
  apex.lastHitTimer = 0;
  const sideBySide = [
    {
      id: 'player',
      isPlayer: true,
      t: 0.36,
      lateral: 3.0,
      lapProgress: 0.36,
      speed: 60,
      shieldTimer: 0,
      primaryColor: 0x35c4b8,
      name: 'Beach Buggy',
    },
  ];
  for (let i = 0; i < 30; i++) {
    stepAiRacer(apex, 0.36, [], [], 1 / 60, TOTAL_LEN, true, sideBySide);
  }
  assert.equal(apex.swerveTimer ?? 0, 0, 'apex bot should never start unprovoked side-swipes');

  // Open-edge knockoff & respawn cycle: hard slam shoves bot over edge, then respawns cleanly
  const brawler = ais[0];
  brawler.t = 0.4;
  brawler.lateral = TRACK_WIDTH * 0.5 - 1.2;
  brawler.bumpLatVel = 18;
  brawler.bumpRecoveryTimer = 0.5;
  brawler.lastHitBy = 'player';
  brawler.lastHitTimer = 2.0;
  for (let i = 0; i < 30; i++) {
    stepAiRacer(brawler, 0.4, [], [], 1 / 60, TOTAL_LEN, true);
    if ((brawler.fallTimer ?? 0) > 0) break;
  }
  assert.ok((brawler.fallTimer ?? 0) > 0, 'hard slam near open edge should knock bot off');
  assert.equal(brawler.fallOutCounter, 1);

  for (let i = 0; i < 120; i++) {
    stepAiRacer(brawler, 0.4, [], [], 1 / 60, TOTAL_LEN, true);
    if ((brawler.fallTimer ?? 0) === 0) break;
  }
  assert.equal(brawler.fallTimer, 0, 'falling bot should respawn back on track');
  assert.equal(brawler.lateral, 0, 'respawned bot should reset to center lane');
  assert.ok((brawler.respawnDropTimer ?? 0) > 0, 'respawned bot should animate sky drop-in');
  assert.ok(brawler.shieldTimer > 0, 'respawned bot should receive brief spawn shield');
});

test('AI steering, heading, and drift slip interpolate smoothly without single-frame snaps', () => {
  const roster = [
    { driverId: 'surfer-van', name: 'Surfer Van', primaryColor: 0x3b849b },
    { driverId: 'rally-coupe', name: 'Rally Coupe', primaryColor: 0xeaecef },
  ];
  const [ai] = createAiRacers(roster, 'rally-coupe');
  ai.t = 0.05;
  ai.lateral = -5.0;
  ai.targetLateral = 6.0;
  ai.laneTimer = 10;
  ai.launchHoldTimer = 0;
  ai.speed = 55;
  ai.steerLatVel = 0;
  ai.headingOffset = 0;
  ai.driftSlip = 0;

  stepAiRacer(ai, 0.05, [], [], 1 / 60, TOTAL_LEN, true);
  assert.ok(
    Math.abs(ai.steerLatVel ?? 0) > 0 && Math.abs(ai.steerLatVel ?? 0) < 2.5,
    `lateral velocity should ramp smoothly on frame 1 instead of snapping, got ${ai.steerLatVel}`
  );
  assert.ok(
    Math.abs(ai.headingOffset) < 0.03,
    `nose heading should ease in smoothly instead of flicking, got ${ai.headingOffset}`
  );
  assert.ok(
    Math.abs(ai.driftSlip ?? 0) < 0.05,
    `drift slip should ramp smoothly instead of popping to 0.2, got ${ai.driftSlip}`
  );

  // Over several frames, lateral velocity builds smoothly toward the new lane
  for (let i = 0; i < 20; i++) {
    stepAiRacer(ai, 0.05, [], [], 1 / 60, TOTAL_LEN, true);
  }
  assert.ok(ai.lateral > -3.0, `bot should smoothly glide toward target lane, got ${ai.lateral}`);
});

test('garage cars keep a fixed racing personality', () => {
  assert.equal(getAiPersonality('pizza-pickup', 0), 'hunter');
  assert.equal(getAiPersonality('surfer-van', 1), 'apex');
  assert.equal(getAiPersonality('taco-van', 2), 'blocker');
  assert.equal(getAiPersonality('ice-cream-truck', 3), 'brawler');
});

test('every drift car keeps a locked style, and heavy hits land harder than light ones', () => {
  const ids = [
    'street-kart',
    'micro-kei',
    'beach-buggy',
    'pizza-pickup',
    'rally-coupe',
    'compact-hatch',
    'pink-lowrider',
    'surfer-van',
    'police-sedan',
    'taxi-sedan',
    'taco-van',
    'mini-ambulance',
    'mini-tractor',
    'short-school-bus',
    'mini-firetruck',
    'ice-cream-truck',
  ];
  const seen = new Set(ids.map((id) => getAiPersonality(id, 0)));
  assert.equal(seen.size, 4, 'the roster should cover hunter, apex, blocker, and brawler');
  for (const id of ids) {
    assert.equal(getAiPersonality(id, 3), getAiPersonality(id, 0), `${id} personality should ignore grid slot`);
  }
  assert.ok(getAiStyle('hunter').draftBlend > getAiStyle('apex').draftBlend);
  assert.ok(getAiStyle('apex').cornerSlowScale > getAiStyle('hunter').cornerSlowScale);
  assert.ok(getAiStyle('brawler').brawlChance > getAiStyle('apex').brawlChance);
  assert.ok(getCollisionPunch(1.44) > getCollisionPunch(0.8) + 0.25, 'a school bus should shove harder than a street kart');
});

test('apex racers save nitro for a real gap while hunters spend it to chase', () => {
  const roster = [
    { driverId: 'rally-coupe', name: 'Rally Coupe', primaryColor: 0xeaecef },
    { driverId: 'street-kart', name: 'Street Kart', primaryColor: 0xf28c38 },
    { driverId: 'compact-hatch', name: 'Compact Hatch', primaryColor: 0x3ba4e6 },
  ];
  const ais = createAiRacers(roster, 'compact-hatch');
  const apex = ais.find((ai) => ai.driverId === 'rally-coupe');
  const hunter = ais.find((ai) => ai.driverId === 'street-kart');
  assert.ok(apex && hunter);
  for (const ai of [apex, hunter]) {
    ai.t = 0.24;
    ai.lapProgress = 0.24;
    ai.inventory = { slots: ['nitro'], selectedIndex: 0 };
  }
  const rivalAhead = [
    {
      id: 'player',
      isPlayer: true,
      t: 0.24 + 24 / TOTAL_LEN,
      lateral: 0.4,
      lapProgress: 0.24 + 16 / TOTAL_LEN,
      speed: 60,
      shieldTimer: 0,
      primaryColor: 0x3ba4e6,
      name: 'Compact Hatch',
    },
  ];
  assert.equal(
    chooseAiPowerUpSlot(apex, rivalAhead, [], TOTAL_LEN, rivalAhead[0].lapProgress),
    null,
    'apex should hold nitro when the gap is still small'
  );
  assert.equal(
    chooseAiPowerUpSlot(hunter, rivalAhead, [], TOTAL_LEN, rivalAhead[0].lapProgress),
    0,
    'hunter should nitro to chase a rival ahead'
  );
});

test('AI holds a racing line instead of diving across the road for a far pickup', () => {
  const roster = [
    { driverId: 'rally-coupe', name: 'Rally Coupe', primaryColor: 0xeaecef },
    { driverId: 'compact-hatch', name: 'Compact Hatch', primaryColor: 0x3ba4e6 },
  ];
  const [ai] = createAiRacers(roster, 'rally-coupe');
  ai.t = 0.18;
  ai.lateral = 0;
  ai.targetLateral = 0;
  ai.laneTimer = 8;
  ai.speed = 55;
  const farPickup = [
    { id: 'far', t: 0.18 + 18 / TOTAL_LEN, lateral: 6.6, type: 'nitro' as const, respawnTimer: 0 },
  ];
  stepAiRacer(ai, 0.18, [], farPickup, 1 / 60, TOTAL_LEN, true);
  assert.ok(Math.abs(ai.targetLateral) < 1.2, `far pickup should not yank the lane, got ${ai.targetLateral}`);

  const nearPickup = [
    { id: 'near', t: 0.18 + 16 / TOTAL_LEN, lateral: 1.6, type: 'nitro' as const, respawnTimer: 0 },
  ];
  stepAiRacer(ai, 0.18, [], nearPickup, 1 / 60, TOTAL_LEN, true);
  assert.ok(Math.abs(ai.targetLateral - 1.6) < 0.2, `near pickup should stay collectible, got ${ai.targetLateral}`);
});

test('trailing rivals catch up and leading rivals ease off', () => {
  const roster = [
    { driverId: 'police-sedan', name: 'Police Sedan', primaryColor: 0x383d46 },
    { driverId: 'taxi-sedan', name: 'Taxi Sedan', primaryColor: 0xeea544 },
    { driverId: 'rally-coupe', name: 'Rally Coupe', primaryColor: 0xeaecef },
  ];
  const ais = createAiRacers(roster, 'rally-coupe');
  const chaser = ais[0];
  const leader = ais[1];
  for (const ai of [chaser, leader]) {
    ai.t = 0.12;
    ai.lateral = 0;
    ai.targetLateral = 0;
    ai.laneTimer = 10;
    ai.speed = 58;
    ai.basePace = 1.04;
    ai.formBias = 0;
    ai.formTarget = 0;
    ai.formPhase = 0;
    ai.formTimer = 30;
    ai.boostTimer = 0;
    ai.driftDir = 0;
  }
  chaser.lapProgress = 0.2;
  leader.lapProgress = 0.2 + 90 / TOTAL_LEN;
  const playerProgress = 0.2 + 70 / TOTAL_LEN;

  for (let i = 0; i < 90; i++) {
    stepAiRacer(chaser, playerProgress, [], [], 1 / 60, TOTAL_LEN, true);
    stepAiRacer(leader, playerProgress, [], [], 1 / 60, TOTAL_LEN, true);
    chaser.formBias = 0;
    leader.formBias = 0;
    chaser.boostTimer = 0;
    leader.boostTimer = 0;
  }
  assert.ok(
    chaser.speed > leader.speed + 2.5,
    `trailing rival should run faster than the leader, chaser ${chaser.speed.toFixed(1)} leader ${leader.speed.toFixed(1)}`
  );
});

test('AI item choice shields incoming fire, nitros a gap, and holds when nothing is useful', () => {
  const roster = [
    { driverId: 'compact-hatch', name: 'Compact Hatch', primaryColor: 0x3ba4e6 },
    { driverId: 'rally-coupe', name: 'Rally Coupe', primaryColor: 0xeaecef },
  ];
  const [ai] = createAiRacers(roster, 'rally-coupe');
  ai.t = 0.22;
  ai.lateral = 0;
  ai.lapProgress = 0.22;
  ai.shieldTimer = 0;
  ai.inventory = { slots: ['shield', 'nitro', 'mine'], selectedIndex: 0 };

  const playerAhead = [
    {
      id: 'player',
      isPlayer: true,
      t: 0.22 + 40 / TOTAL_LEN,
      lateral: 0,
      lapProgress: 0.22 + 40 / TOTAL_LEN,
      speed: 60,
      shieldTimer: 0,
      primaryColor: 0xeaecef,
      name: 'Rally Coupe',
    },
  ];
  const incomingBolt = [
    { ownerId: 'player', kind: 'bolt' as const, t: 0.22 - 18 / TOTAL_LEN, lateral: 0.4 },
  ];
  assert.equal(
    chooseAiPowerUpSlot(ai, playerAhead, incomingBolt, TOTAL_LEN, playerAhead[0].lapProgress),
    0,
    'incoming bolt should trigger shield'
  );

  ai.inventory = { slots: ['nitro', 'mine'], selectedIndex: 0 };
  assert.equal(
    chooseAiPowerUpSlot(ai, playerAhead, [], TOTAL_LEN, playerAhead[0].lapProgress),
    0,
    'nitro should fire when the player is well ahead'
  );

  ai.t = 0.3;
  ai.lapProgress = 0.3;
  ai.inventory = { slots: ['mine', 'shield'], selectedIndex: 0 };
  const playerBehind = [
    {
      id: 'player',
      isPlayer: true,
      t: 0.3 - 14 / TOTAL_LEN,
      lateral: 0.5,
      lapProgress: 0.3 - 14 / TOTAL_LEN,
      speed: 60,
      shieldTimer: 0,
      primaryColor: 0xeaecef,
      name: 'Rally Coupe',
    },
  ];
  assert.equal(
    chooseAiPowerUpSlot(ai, playerBehind, [], TOTAL_LEN, playerBehind[0].lapProgress),
    0,
    'mine should drop when a rival is close behind'
  );

  ai.t = 0.31;
  ai.lapProgress = 0.31;
  ai.inventory = { slots: ['shield'], selectedIndex: 0 };
  const lonely = [
    {
      id: 'player',
      isPlayer: true,
      t: 0.31 + 180 / TOTAL_LEN,
      lateral: 0,
      lapProgress: 0.31 + 180 / TOTAL_LEN,
      speed: 60,
      shieldTimer: 0,
      primaryColor: 0xeaecef,
      name: 'Rally Coupe',
    },
  ];
  assert.equal(
    chooseAiPowerUpSlot(ai, lonely, [], TOTAL_LEN, lonely[0].lapProgress),
    null,
    'shield should stay held when nobody is threatening'
  );

  ai.lapProgress = 0.12;
  ai.t = 0.12;
  ai.inventory = { slots: ['barge'], selectedIndex: 0 };
  const alongside = [
    {
      id: 'player',
      isPlayer: true,
      t: 0.12 + 4 / TOTAL_LEN,
      lateral: 3.2,
      lapProgress: 0.12,
      speed: 60,
      shieldTimer: 0,
      primaryColor: 0xeaecef,
      name: 'Rally Coupe',
    },
  ];
  assert.equal(
    chooseAiPowerUpSlot(ai, alongside, [], TOTAL_LEN, alongside[0].lapProgress),
    null,
    'barge should stay held through the opening pack'
  );
  ai.lapProgress = 0.28;
  ai.t = 0.28;
  alongside[0].t = 0.28 + 4 / TOTAL_LEN;
  alongside[0].lapProgress = 0.28;
  assert.equal(
    chooseAiPowerUpSlot(ai, alongside, [], TOTAL_LEN, alongside[0].lapProgress),
    0,
    'barge should fire later when a rival is alongside'
  );
});

test('start grid holds separate lanes instead of collapsing into the first items', () => {
  const roster = [
    { driverId: 'rally-coupe', name: 'Rally Coupe', primaryColor: 0xeaecef },
    { driverId: 'compact-hatch', name: 'Compact Hatch', primaryColor: 0x3ba4e6 },
    { driverId: 'street-kart', name: 'Street Kart', primaryColor: 0xf28c38 },
    { driverId: 'beach-buggy', name: 'Beach Buggy', primaryColor: 0x35c4b8 },
    { driverId: 'police-sedan', name: 'Police Sedan', primaryColor: 0x383d46 },
    { driverId: 'taxi-sedan', name: 'Taxi Sedan', primaryColor: 0xeea544 },
    { driverId: 'micro-kei', name: 'Micro Kei', primaryColor: 0x8cc248 },
    { driverId: 'pink-lowrider', name: 'Pink Lowrider', primaryColor: 0xe85f9d },
  ];
  const ais = createAiRacers(roster, 'rally-coupe');
  const pickups = createInitialPickups();
  const firstPickupT = pickups[0].t;

  assert.equal(ais.length, 7);
  for (let i = 0; i < ais.length; i++) {
    assert.ok(ais[i].t < firstPickupT - 8 / TOTAL_LEN, `grid car ${i} should start behind the first pickup row`);
    assert.equal(ais[i].targetLateral, ais[i].lateral);
    assert.ok(ais[i].fireCooldown > 8.5, `rival ${i} should hold items through the opening, cooldown ${ais[i].fireCooldown}`);
  }
  for (let i = 0; i < ais.length; i++) {
    for (let j = i + 1; j < ais.length; j++) {
      if (Math.abs(ais[i].lateral - ais[j].lateral) < 1.0) {
        const gapM = Math.abs(ais[i].t - ais[j].t) * TOTAL_LEN;
        assert.ok(gapM > 15, `same-lane grid gap should clear the overtake window, got ${gapM.toFixed(1)}m`);
      }
    }
  }

  const startLaterals = ais.map((ai) => ai.lateral);
  for (let step = 0; step < 210; step++) {
    const rivals = [
      {
        id: 'player',
        isPlayer: true,
        t: 0.015,
        lateral: 0,
        lapProgress: 0,
        speed: 40,
        shieldTimer: 0,
        primaryColor: 1,
        name: 'Player',
      },
      ...ais.map((ai) => ({
        id: ai.id,
        isPlayer: false,
        t: ai.t,
        lateral: ai.lateral,
        lapProgress: ai.lapProgress,
        speed: ai.speed,
        shieldTimer: ai.shieldTimer,
        primaryColor: ai.primaryColor,
        name: ai.name,
      })),
    ];
    for (const ai of ais) {
      stepAiRacer(ai, 0.02, [], pickups, 1 / 60, TOTAL_LEN, true, rivals);
    }
  }

  const held = ais.filter((ai, i) => Math.abs(ai.lateral - startLaterals[i]) < 1.6).length;
  assert.ok(held >= 5, `most rivals should still be near their start lane after the launch, held ${held}`);
  const nearCenter = ais.filter((ai) => Math.abs(ai.lateral) < 1.8).length;
  assert.ok(nearCenter <= 2, `launch should not funnel the pack into the center, ${nearCenter} cars sat on the centerline`);

  const speeds = ais.map((ai) => ai.speed);
  const spread = Math.max(...speeds) - Math.min(...speeds);
  assert.ok(spread > 1.5, `launch speeds should spread with pace and chassis, got ${spread.toFixed(2)} m/s`);
  assert.ok(
    ais.every((ai) => ai.fireCooldown > 1.5),
    'rivals should still be holding items just after the launch'
  );
});

test('a trailing rival leaves a pickup for the car already closer to it', () => {
  const roster = [
    { driverId: 'rally-coupe', name: 'Rally Coupe', primaryColor: 0xeaecef },
    { driverId: 'compact-hatch', name: 'Compact Hatch', primaryColor: 0x3ba4e6 },
    { driverId: 'taxi-sedan', name: 'Taxi Sedan', primaryColor: 0xeea544 },
  ];
  const ais = createAiRacers(roster, 'rally-coupe');
  const leader = ais[0];
  const trailer = ais[1];
  for (const ai of [leader, trailer]) {
    ai.lateral = 5.4;
    ai.targetLateral = 5.4;
    ai.laneTimer = 8;
    ai.speed = 55;
    ai.launchHoldTimer = 0;
    ai.inventory = { slots: [], selectedIndex: 0 };
  }
  leader.t = 0.2;
  leader.lapProgress = 0.2;
  trailer.t = 0.2 - 18 / TOTAL_LEN;
  trailer.lapProgress = trailer.t;
  const pickup = [{ id: 'right', t: 0.2 + 10 / TOTAL_LEN, lateral: 6.2, type: 'nitro' as const, respawnTimer: 0 }];
  const rivals = [leader, trailer].map((ai) => ({
    id: ai.id,
    isPlayer: false,
    t: ai.t,
    lateral: ai.lateral,
    lapProgress: ai.lapProgress,
    speed: ai.speed,
    shieldTimer: 0,
    primaryColor: ai.primaryColor,
    name: ai.name,
  }));
  stepAiRacer(leader, 0.2, [], pickup, 1 / 60, TOTAL_LEN, true, rivals);
  stepAiRacer(trailer, 0.2, [], pickup, 1 / 60, TOTAL_LEN, true, rivals);
  assert.ok(Math.abs(leader.targetLateral - 6.2) < 0.2, `closer car should take the pickup lane, got ${leader.targetLateral}`);
  assert.ok(
    Math.abs(trailer.targetLateral - 5.4) < 0.4,
    `trailing car should leave the claimed pickup, got ${trailer.targetLateral}`
  );
});
