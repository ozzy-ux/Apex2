import test from 'node:test';
import assert from 'node:assert/strict';
import { getCircuitData, queryNearestTrack } from './apexTrackMath.ts';
import { buildSafetyLayout, getBarrierOffsetAt } from './safetyMath.ts';
import { createInitialCarState, stepCarPhysics } from './carPhysics.ts';

const circuit = getCircuitData();
const safety = buildSafetyLayout(circuit);

test('test car spawns grounded on main straight asphalt facing forward', () => {
  const car = createInitialCarState(circuit);
  const nearest = queryNearestTrack(car.x, car.z, circuit);
  assert.ok(nearest.distance < 1.0, `car should spawn near centerline, got ${nearest.distance.toFixed(2)}m`);
  assert.ok(Math.abs(car.y - nearest.roadY) < 0.15, 'car height must sit flush with road surface');
  assert.equal(car.surface, 'asphalt');
  assert.equal(car.lap, 1);
});

test('test car accelerates smoothly and shifts gears under throttle', () => {
  let car = createInitialCarState(circuit);
  for (let i = 0; i < 180; i++) {
    car = stepCarPhysics(car, { throttle: 1, brake: 0, steer: 0, handbrake: false }, 1 / 60, circuit, safety);
  }
  assert.ok(car.speed > 35, `expected brisk acceleration > 35 m/s after 3s, got ${car.speed.toFixed(2)}`);
  assert.ok(car.gear >= 3, `expected gear >= 3, got ${car.gear}`);
  assert.ok(car.wheelSpin > 50, 'wheels should spin forward');
});

test('test car steers reliably and remains inside safety barriers when turning into walls', () => {
  let car = createInitialCarState(circuit);
  const n = circuit.samples.length;
  for (let i = 0; i < 360; i++) {
    car = stepCarPhysics(car, { throttle: 1, brake: 0, steer: 1, handbrake: false }, 1 / 60, circuit, safety);
    const nearest = queryNearestTrack(car.x, car.z, circuit);
    const side: -1 | 1 = nearest.signedOffset >= 0 ? 1 : -1;
    const maxLat = nearest.sample.halfWidth + getBarrierOffsetAt(nearest.index, side, n, safety.gravelTraps);
    assert.ok(
      Math.abs(nearest.signedOffset) <= maxLat + 0.5,
      `car escaped barrier at step ${i}: offset=${nearest.signedOffset.toFixed(2)} max=${maxLat.toFixed(2)}`
    );
    assert.ok(Number.isFinite(car.x) && Number.isFinite(car.y) && Number.isFinite(car.z));
  }
});

test('test car slows down and stops cleanly under braking', () => {
  let car = createInitialCarState(circuit);
  for (let i = 0; i < 120; i++) {
    car = stepCarPhysics(car, { throttle: 1, brake: 0, steer: 0, handbrake: false }, 1 / 60, circuit, safety);
  }
  const peak = car.speed;
  for (let i = 0; i < 30; i++) {
    car = stepCarPhysics(car, { throttle: 0, brake: 1, steer: 0, handbrake: false }, 1 / 60, circuit, safety);
  }
  assert.ok(car.speed < peak * 0.65, `expected heavy braking deceleration from ${peak.toFixed(1)}, got ${car.speed.toFixed(1)}`);
  assert.equal(car.braking, true);
});

test('hitting the fence while driving wrong-way keeps the car heading wrong-way instead of flipping forward', () => {
  const start = createInitialCarState(circuit);
  const wrongWayHeading = start.heading + Math.PI;
  const nearest = queryNearestTrack(start.x, start.z, circuit);
  // Place car right beside the right wall angled slightly into it while moving wrong-way
  const maxLat =
    nearest.sample.halfWidth +
    getBarrierOffsetAt(nearest.index, 1, circuit.samples.length, safety.gravelTraps) -
    1.05;
  let car = {
    ...start,
    x: nearest.sample.position.x + nearest.sample.right.x * (maxLat + 0.1),
    z: nearest.sample.position.z + nearest.sample.right.z * (maxLat + 0.1),
    heading: wrongWayHeading - 0.35,
    speed: 18,
  };
  const fwdXBefore = Math.sin(car.heading);
  const fwdZBefore = Math.cos(car.heading);
  const dotBefore = fwdXBefore * nearest.sample.tangent.x + fwdZBefore * nearest.sample.tangent.z;
  assert.ok(dotBefore < -0.5, 'test setup should point against track forward tangent');

  for (let i = 0; i < 45; i++) {
    car = stepCarPhysics(car, { throttle: 0.5, brake: 0, steer: 0, handbrake: false }, 1 / 60, circuit, safety);
  }
  const fwdXAfter = Math.sin(car.heading);
  const fwdZAfter = Math.cos(car.heading);
  const afterNearest = queryNearestTrack(car.x, car.z, circuit);
  const dotAfter = fwdXAfter * afterNearest.sample.tangent.x + fwdZAfter * afterNearest.sample.tangent.z;
  assert.ok(
    dotAfter < -0.5,
    `expected wrong-way car to stay aligned against forward tangent after barrier scrape, got dot=${dotAfter.toFixed(2)}`
  );
});

test('direct head-on fence hit rebounds or stops without rotating the car forward', () => {
  const start = createInitialCarState(circuit);
  const nearest = queryNearestTrack(start.x, start.z, circuit);
  const trackYaw = Math.atan2(nearest.sample.tangent.x, nearest.sample.tangent.z);
  const maxLat =
    nearest.sample.halfWidth +
    getBarrierOffsetAt(nearest.index, 1, circuit.samples.length, safety.gravelTraps) -
    1.05;
  let car = {
    ...start,
    x: nearest.sample.position.x + nearest.sample.right.x * (maxLat + 0.1),
    z: nearest.sample.position.z + nearest.sample.right.z * (maxLat + 0.1),
    heading: trackYaw - Math.PI / 2, // dead straight 90° into the right fence
    speed: 30,
  };
  const initialHeading = car.heading;
  // First impact frame should rebound slightly backward instead of slipping forward
  car = stepCarPhysics(car, { throttle: 0, brake: 0, steer: 0, handbrake: false }, 1 / 60, circuit, safety);
  assert.ok(car.speed < 0, `expected head-on rebound speed < 0, got ${car.speed.toFixed(2)}`);
  assert.ok(
    Math.abs(car.heading - initialHeading) < 0.01,
    `expected head-on hit not to rotate heading, delta=${Math.abs(car.heading - initialHeading).toFixed(4)}`
  );
});

test('shallow glancing fence scrape preserves momentum and glides along wall', () => {
  const start = createInitialCarState(circuit);
  const nearest = queryNearestTrack(start.x, start.z, circuit);
  const trackYaw = Math.atan2(nearest.sample.tangent.x, nearest.sample.tangent.z);
  const maxLat =
    nearest.sample.halfWidth +
    getBarrierOffsetAt(nearest.index, 1, circuit.samples.length, safety.gravelTraps) -
    1.05;
  let car = {
    ...start,
    x: nearest.sample.position.x + nearest.sample.right.x * (maxLat + 0.1),
    z: nearest.sample.position.z + nearest.sample.right.z * (maxLat + 0.1),
    heading: trackYaw - 0.24, // shallow ~14° forward graze
    speed: 30,
  };
  for (let i = 0; i < 30; i++) {
    car = stepCarPhysics(car, { throttle: 0, brake: 0, steer: 0, handbrake: false }, 1 / 60, circuit, safety);
  }
  const afterNearest = queryNearestTrack(car.x, car.z, circuit);
  const dotAfter = Math.sin(car.heading) * afterNearest.sample.tangent.x + Math.cos(car.heading) * afterNearest.sample.tangent.z;
  assert.ok(car.speed > 13, `expected glancing scrape to retain speed > 13 m/s, got ${car.speed.toFixed(2)}`);
  assert.ok(dotAfter > 0.9, `expected glancing scrape to glide forward along rail, got dot=${dotAfter.toFixed(2)}`);
});


