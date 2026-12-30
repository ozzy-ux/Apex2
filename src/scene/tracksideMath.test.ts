import test from 'node:test';
import assert from 'node:assert/strict';
import { getCircuitData, queryNearestPit, queryNearestTrack } from './apexTrackMath.ts';
import { buildArchitectureLayout } from './architectureMath.ts';
import { buildTracksideLayout } from './tracksideMath.ts';

const circuit = getCircuitData();
const arch = buildArchitectureLayout(circuit);
const layout = buildTracksideLayout(circuit);

function insideArch(x: number, z: number, fp: { centerX: number; centerZ: number; width: number; depth: number; rotationY: number }) {
  const dx = x - fp.centerX;
  const dz = z - fp.centerZ;
  const cos = Math.cos(-fp.rotationY);
  const sin = Math.sin(-fp.rotationY);
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  return Math.abs(lx) < fp.width * 0.5 && Math.abs(lz) < fp.depth * 0.5;
}

const buildings = [arch.pitGarage, arch.raceControl, arch.grandstandMain, arch.grandstandT1];

test('trackside layout populates all prop categories with finite coordinates', () => {
  assert.ok(layout.sponsorBoards.length >= 20, 'should have trackside + pit-wall sponsor boards');
  assert.ok(layout.floodlights.length >= 8, 'should have stadium floodlight masts');
  assert.ok(layout.broadcastTowers.length >= 3, 'should have broadcast TV towers');
  assert.ok(layout.flagpoles.length >= 8, 'should have ceremonial flagpoles');
  assert.ok(layout.windsocks.length >= 3, 'should have aviation windsocks');

  const allPoints = [
    ...layout.sponsorBoards,
    ...layout.floodlights,
    ...layout.broadcastTowers,
    ...layout.flagpoles,
    ...layout.windsocks,
    layout.timingPylon,
  ];
  for (const pt of allPoints) {
    assert.ok(Number.isFinite(pt.x) && Number.isFinite(pt.y) && Number.isFinite(pt.z));
  }
});

test('all sponsor boards stay clear of track asphalt and pit lane surface', () => {
  for (const sb of layout.sponsorBoards) {
    if (sb.kind === 'pitwall') {
      assert.ok(sb.z > 77.0 && sb.z < 80.5, 'pitwall boards mount directly along pit wall');
      continue;
    }
    const nt = queryNearestTrack(sb.x, sb.z, circuit);
    assert.ok(
      nt.distance >= nt.sample.halfWidth + 4.0,
      `${sb.id} too close to asphalt: ${nt.distance.toFixed(2)}m`
    );
    const pit = queryNearestPit(sb.x, sb.z, circuit);
    assert.ok(
      pit.distance >= pit.halfWidth + 2.0,
      `${sb.id} intrudes on pit lane: ${pit.distance.toFixed(2)}m`
    );
    for (const b of buildings) {
      assert.ok(!insideArch(sb.x, sb.z, b), `${sb.id} overlaps building ${b.id}`);
    }
  }
});

test('floodlight masts and broadcast towers stay well clear of track, pit lane, and buildings', () => {
  for (const item of [...layout.floodlights, ...layout.broadcastTowers]) {
    const nt = queryNearestTrack(item.x, item.z, circuit);
    assert.ok(
      nt.distance >= nt.sample.halfWidth + 8.5,
      `${item.id} too close to road: ${nt.distance.toFixed(2)}m`
    );
    const pit = queryNearestPit(item.x, item.z, circuit);
    assert.ok(
      pit.distance >= pit.halfWidth + 5.0,
      `${item.id} too close to pit lane: ${pit.distance.toFixed(2)}m`
    );
    for (const b of buildings) {
      assert.ok(!insideArch(item.x, item.z, b), `${item.id} overlaps building ${b.id}`);
    }
  }
});

test('digital timing pylon stands cleanly east of race control clear of pit lane and main straight', () => {
  const p = layout.timingPylon;
  const nt = queryNearestTrack(p.x, p.z, circuit);
  const pit = queryNearestPit(p.x, p.z, circuit);
  assert.ok(nt.distance >= nt.sample.halfWidth + 20, 'pylon clear of main straight');
  assert.ok(pit.distance >= pit.halfWidth + 10, 'pylon clear of pit lane');
  for (const b of buildings) {
    assert.ok(!insideArch(p.x, p.z, b), `timing pylon overlaps ${b.id}`);
  }
});
