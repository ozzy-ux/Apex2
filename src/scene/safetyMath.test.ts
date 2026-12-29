import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCircuitData } from './trackMath';
import { buildSafetyLayout, isPitCorridorSideLeft, getBarrierOffsetAt } from './safetyMath';

const circuit = buildCircuitData();
const layout = buildSafetyLayout(circuit);
const n = circuit.samples.length;

test('layout generates apex kerbs and gravel traps around the circuit', () => {
  assert.ok(layout.kerbs.length >= 6, `Expected >= 6 kerb spans, got ${layout.kerbs.length}`);
  assert.ok(layout.gravelTraps.length >= 2, `Expected >= 2 gravel traps, got ${layout.gravelTraps.length}`);
});

test('no left-side barrier or gravel trap blocks the pit lane corridor', () => {
  for (const gt of layout.gravelTraps) {
    if (gt.side !== -1) continue;
    const mid = (gt.startIndex + 5) % n;
    assert.equal(isPitCorridorSideLeft(circuit.samples[mid]), false);
  }
  for (const span of layout.barrierSpans) {
    if (span.side !== -1) continue;
    assert.equal(isPitCorridorSideLeft(circuit.samples[span.startIndex]), false);
    assert.equal(isPitCorridorSideLeft(circuit.samples[span.endIndex]), false);
  }
});

test('barrier offsets curve outward cleanly behind gravel traps', () => {
  const gt = layout.gravelTraps[0];
  const midOffset = getBarrierOffsetAt(
    (gt.startIndex + Math.floor(((gt.endIndex - gt.startIndex + n) % n) / 2)) % n,
    gt.side,
    n,
    layout.gravelTraps
  );
  assert.ok(midOffset > gt.innerOffsetFromEdge + gt.depthMeters * 0.8, `Offset did not clear gravel trap: ${midOffset}`);
});

test('Turn 1 left hairpin places gravel trap on true outside (+1 right) side', () => {
  const t1Trap = layout.gravelTraps.find((gt) => {
    const mid = circuit.samples[(gt.startIndex + 10) % n].position;
    return mid.x > 180 && mid.z > -40;
  });
  assert.ok(t1Trap, 'Expected a Turn 1 gravel trap');
  assert.equal(t1Trap!.side, 1, 'Turn 1 turns left, so outside gravel trap must be side +1 (right)');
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
