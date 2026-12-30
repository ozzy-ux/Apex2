import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCircuitData } from './apexTrackMath';
import { buildSafetyLayout, isPitCorridorSideLeft, getBarrierOffsetAt } from './safetyMath';

const circuit = buildCircuitData();
const layout = buildSafetyLayout(circuit);
const n = circuit.samples.length;

test('layout generates apex kerbs with gravel traps removed', () => {
  assert.ok(layout.kerbs.length >= 6, `Expected >= 6 kerb spans, got ${layout.kerbs.length}`);
  assert.equal(layout.gravelTraps.length, 0);
});

test('no left-side barrier blocks the pit lane corridor', () => {
  for (const span of layout.barrierSpans) {
    if (span.side !== -1) continue;
    assert.equal(isPitCorridorSideLeft(circuit.samples[span.startIndex]), false);
    assert.equal(isPitCorridorSideLeft(circuit.samples[span.endIndex]), false);
  }
});

test('barrier offsets stay tight along the 3.8m track shoulder', () => {
  for (let i = 0; i < n; i += 25) {
    assert.equal(getBarrierOffsetAt(i, 1, n, layout.gravelTraps), 3.8);
    assert.equal(getBarrierOffsetAt(i, -1, n, layout.gravelTraps), 3.8);
  }
});

test('braking boards and marshal posts sit cleanly outside asphalt width', () => {
  assert.ok(layout.brakingBoards.length >= 4, `Expected braking boards, got ${layout.brakingBoards.length}`);
  assert.equal(layout.marshalPosts.length, 6);
  for (const bb of layout.brakingBoards) {
    assert.ok(bb.lateralOffset > circuit.samples[bb.sampleIndex].halfWidth + 1.5);
  }
  for (const mp of layout.marshalPosts) {
    assert.ok(mp.lateralOffset > circuit.samples[mp.sampleIndex].halfWidth + 4.0);
  }
});
