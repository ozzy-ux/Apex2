import test from 'node:test';
import assert from 'node:assert/strict';
import { getCircuitData, queryNearestTrack } from './trackMath.ts';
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

test('all gravel traps stay level with road edge and keep car grounded on gravel surface', async () => {
  const { getTerrainHeight } = await import('./trackMath.ts');
  const { getGravelMeshSurfaceOffset, circularSpanLength } = await import('./safetyMath.ts');
  const n = circuit.samples.length;

  for (const gt of safety.gravelTraps) {
    const len = circularSpanLength(gt.startIndex, gt.endIndex, n);
    const midIdx = (gt.startIndex + Math.floor(len / 2)) % n;
    const s = circuit.samples[midIdx];

    for (const frac of [0.25, 0.5, 0.75]) {
      const distOut = gt.innerOffsetFromEdge + frac * gt.depthMeters;
      const lat = gt.side * (s.halfWidth + distOut);
      const x = s.position.x + s.right.x * lat;
      const z = s.position.z + s.right.z * lat;
      const nr = queryNearestTrack(x, z, circuit);
      const terrainY = getTerrainHeight(x, z, circuit);
      const gravelY = terrainY + getGravelMeshSurfaceOffset(frac);

      assert.ok(
        Math.abs(terrainY - (nr.roadY - 0.14)) < 0.08,
        `${gt.id} frac=${frac} dropped off road level: terrainY=${terrainY.toFixed(2)} vs roadY-0.14=${(nr.roadY - 0.14).toFixed(2)}`
      );

      let car = createInitialCarState(circuit);
      car = { ...car, x, y: gravelY, z, heading: Math.atan2(s.tangent.x, s.tangent.z), speed: 0 };
      car = stepCarPhysics(car, { throttle: 0, brake: 0, steer: 0, handbrake: false }, 1 / 60, circuit, safety);

      assert.equal(car.surface, 'gravel', `${gt.id} frac=${frac} should classify as gravel`);
      assert.ok(
        Math.abs(car.y - gravelY) < 0.08,
        `${gt.id} frac=${frac} car floated/sank: carY=${car.y.toFixed(3)} vs gravelY=${gravelY.toFixed(3)}`
      );
    }
  }
});
