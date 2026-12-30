import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCircuitData,
  getTerrainHeight,
  queryNearestTrack,
  getRoadSurfacePoint,
} from './apexTrackMath';

const circuit = buildCircuitData();

test('circuit loop length is realistic full-scale (~2.8 to 3.25 km)', () => {
  assert.ok(
    circuit.totalLength >= 2800 && circuit.totalLength <= 3250,
    `Expected length 2800-3250m, got ${circuit.totalLength.toFixed(1)}m`
  );
});

test('all track samples are finite, unit-orthogonal, and within realistic banking', () => {
  for (const s of circuit.samples) {
    assert.ok(Number.isFinite(s.position.x) && Number.isFinite(s.position.y) && Number.isFinite(s.position.z));
    assert.ok(Math.abs(s.bankAngle) <= 0.24, `Bank angle too steep: ${s.bankAngle}`);
    const tLen = Math.hypot(s.tangent.x, s.tangent.y, s.tangent.z);
    const rLen = Math.hypot(s.right.x, s.right.y, s.right.z);
    const uLen = Math.hypot(s.up.x, s.up.y, s.up.z);
    assert.ok(Math.abs(tLen - 1) < 1e-4, `Tangent not unit length: ${tLen}`);
    assert.ok(Math.abs(rLen - 1) < 1e-4, `Right not unit length: ${rLen}`);
    assert.ok(Math.abs(uLen - 1) < 1e-4, `Up not unit length: ${uLen}`);
    assert.ok(
      Math.abs(s.racingLineOffset) < s.halfWidth - 1.2,
      `Racing line too close to edge: ${s.racingLineOffset} vs hw ${s.halfWidth}`
    );
  }
});

test('track loop closes smoothly without seam jump', () => {
  const first = circuit.samples[0];
  const last = circuit.samples[circuit.samples.length - 1];
  const gap = Math.hypot(
    first.position.x - last.position.x,
    first.position.y - last.position.y,
    first.position.z - last.position.z
  );
  const expectedStep = circuit.totalLength / circuit.samples.length;
  assert.ok(gap < expectedStep * 1.35, `Loop seam gap too large: ${gap} vs step ${expectedStep}`);
});

test('track has genuine elevation change (hillside circuit)', () => {
  const deltaY = circuit.maxElevation - circuit.minElevation;
  assert.ok(deltaY >= 30 && deltaY <= 55, `Unexpected elevation range: ${deltaY.toFixed(2)}m`);
});

test('terrain never pokes through the asphalt surface along the entire circuit', () => {
  for (let i = 0; i < circuit.samples.length; i += 4) {
    const s = circuit.samples[i];
    for (const lat of [-s.halfWidth * 0.85, 0, s.halfWidth * 0.85]) {
      const pt = getRoadSurfacePoint(s, lat, 0);
      const th = getTerrainHeight(pt.x, pt.z, circuit);
      assert.ok(
        th <= pt.y - 0.04,
        `Terrain poked above road at sample ${i}, lat ${lat}: terrain=${th.toFixed(3)} road=${pt.y.toFixed(3)}`
      );
    }
  }
});

test('pit lane has positive length and sits cleanly separated from main straight centerline', () => {
  assert.ok(circuit.pitLength > 180 && circuit.pitLength < 420, `Pit length: ${circuit.pitLength}`);
  // Midpoint of pit lane should be well clear of main straight edge
  const mid = circuit.pitSamples[Math.floor(circuit.pitSamples.length / 2)];
  const nearest = queryNearestTrack(mid.position.x, mid.position.z, circuit);
  assert.ok(
    nearest.distance >= 18,
    `Pit lane midpoint too close to main straight: ${nearest.distance.toFixed(1)}m`
  );
});

test('pit lane entry and exit sit flush with main straight asphalt surface', () => {
  const entry = circuit.pitSamples[0];
  const exit = circuit.pitSamples[circuit.pitSamples.length - 1];
  const entryTrack = queryNearestTrack(entry.position.x, entry.position.z, circuit);
  const exitTrack = queryNearestTrack(exit.position.x, exit.position.z, circuit);
  assert.ok(
    Math.abs(entry.position.y - entryTrack.roadY) < 0.03,
    `Pit entry step too large: pitY=${entry.position.y.toFixed(3)} roadY=${entryTrack.roadY.toFixed(3)}`
  );
  assert.ok(
    Math.abs(exit.position.y - exitTrack.roadY) < 0.03,
    `Pit exit step too large: pitY=${exit.position.y.toFixed(3)} roadY=${exitTrack.roadY.toFixed(3)}`
  );
  assert.ok(
    entryTrack.signedOffset < -entryTrack.sample.halfWidth * 0.75,
    `Pit entry overhangs centerline: offset=${entryTrack.signedOffset.toFixed(2)}`
  );
  assert.ok(
    exitTrack.signedOffset < -exitTrack.sample.halfWidth * 0.75,
    `Pit exit overhangs centerline: offset=${exitTrack.signedOffset.toFixed(2)}`
  );
});

test('no road, kerb, barrier, or shoulder edge folds backward on tight hairpins', () => {
  const { samples } = circuit;
  const n = samples.length;
  for (const extra of [0, 1.4, 3.8, 4.95]) {
    for (const side of [-1, 1] as const) {
      for (let i = 0; i < n; i++) {
        const s0 = samples[i];
        const s1 = samples[(i + 1) % n];
        const l0 = side * (s0.halfWidth + extra);
        const l1 = side * (s1.halfWidth + extra);
        const dx = s1.position.x + s1.right.x * l1 - (s0.position.x + s0.right.x * l0);
        const dz = s1.position.z + s1.right.z * l1 - (s0.position.z + s0.right.z * l0);
        const dot = dx * s0.tangent.x + dz * s0.tangent.z;
        assert.ok(
          dot > 0,
          `Edge pinched/folded at sample ${i}, side ${side}, extra ${extra}m (dot=${dot.toFixed(2)})`
        );
      }
    }
  }
});

