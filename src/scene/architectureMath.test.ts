import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCircuitData, queryNearestPit, queryNearestTrack } from './apexTrackMath';
import { buildArchitectureLayout } from './architectureMath';

const circuit = buildCircuitData();
const arch = buildArchitectureLayout(circuit);

test('pit garage complex and race control tower sit clear of pit lane and main straight', () => {
  const pitCheck = queryNearestPit(arch.pitGarage.centerX, arch.pitGarage.centerZ, circuit);
  const trackCheck = queryNearestTrack(arch.pitGarage.centerX, arch.pitGarage.centerZ, circuit);
  assert.ok(pitCheck.distance >= arch.pitGarage.depth * 0.5 + 4.0, `Pit garage too close to pit lane: ${pitCheck.distance}`);
  assert.ok(trackCheck.distance >= 30, `Pit garage too close to track: ${trackCheck.distance}`);

  const rcPit = queryNearestPit(arch.raceControl.centerX, arch.raceControl.centerZ, circuit);
  assert.ok(rcPit.distance >= arch.raceControl.depth * 0.5 + 4.0, `Race control too close to pit lane: ${rcPit.distance}`);
  // Ensure tower doesn't overlap pit garage complex horizontally
  const gap =
    (arch.raceControl.centerX - arch.raceControl.width * 0.5) -
    (arch.pitGarage.centerX + arch.pitGarage.width * 0.5);
  assert.ok(gap >= 2.0, `Race control overlaps pit garage: gap=${gap}`);
});

test('main grandstand and T1 grandstand stay completely outside track asphalt', () => {
  for (const gs of [arch.grandstandMain, arch.grandstandT1]) {
    const tr = queryNearestTrack(gs.centerX, gs.centerZ, circuit);
    assert.ok(
      tr.distance >= tr.sample.halfWidth + gs.depth * 0.5 + 2.0,
      `${gs.id} encroaches on track: dist=${tr.distance}`
    );
  }
});

test('start gantry spans cleanly across the entire checkered line width with FIA clearance', () => {
  const span = arch.startGantry.rightZ - arch.startGantry.leftZ;
  assert.ok(span >= 22, `Gantry span too narrow: ${span}`);
  assert.ok(arch.startGantry.clearanceY - arch.startGantry.roadY >= 7.0);
});

test('pedestrian crossover bridge clears road width and sits away from pit corridor', () => {
  const s = circuit.samples[arch.footbridge.sampleIndex];
  assert.ok(arch.footbridge.spanLength >= s.halfWidth * 2 + 10);
  assert.ok(s.position.z < 40, 'Bridge should span non-pit section of circuit');
});
