import test from 'node:test';
import assert from 'node:assert/strict';
import { getCircuitData, queryNearestPit, queryNearestTrack } from './apexTrackMath.ts';
import { buildArchitectureLayout } from './architectureMath.ts';
import { buildFoliageLayout } from './foliageMath.ts';

const circuit = getCircuitData();
const arch = buildArchitectureLayout(circuit);
const layout = buildFoliageLayout(circuit);

const buildings = [arch.pitGarage, arch.raceControl, arch.grandstandMain, arch.grandstandT1];

function insideArch(x: number, z: number, fp: { centerX: number; centerZ: number; width: number; depth: number; rotationY: number }) {
  const dx = x - fp.centerX;
  const dz = z - fp.centerZ;
  const cos = Math.cos(-fp.rotationY);
  const sin = Math.sin(-fp.rotationY);
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  return Math.abs(lx) < fp.width * 0.5 && Math.abs(lz) < fp.depth * 0.5;
}

test('foliage layout populates dense pines, broadleafs, bushes, grass tufts, and rocks', () => {
  assert.ok(layout.pines.length >= 400, `expected >= 400 pines, got ${layout.pines.length}`);
  assert.ok(layout.broadleafs.length >= 80, `expected >= 80 broadleafs, got ${layout.broadleafs.length}`);
  assert.ok(layout.bushes.length >= 150, `expected >= 150 bushes, got ${layout.bushes.length}`);
  assert.ok(layout.grassTufts.length >= 100, `expected >= 100 grass tufts, got ${layout.grassTufts.length}`);
  assert.ok(layout.rocks.length >= 60, `expected >= 60 rocks, got ${layout.rocks.length}`);

  for (const item of [
    ...layout.pines,
    ...layout.broadleafs,
    ...layout.bushes,
    ...layout.grassTufts,
    ...layout.rocks,
  ]) {
    assert.ok(Number.isFinite(item.x) && Number.isFinite(item.y) && Number.isFinite(item.z));
  }
});

test('no tree, bush, or rock intrudes on asphalt road surface, pit lane, or buildings', () => {
  for (const tree of [...layout.pines, ...layout.broadleafs]) {
    const nt = queryNearestTrack(tree.x, tree.z, circuit);
    assert.ok(
      nt.distance >= nt.sample.halfWidth + 8.0,
      `tree too close to track: ${nt.distance.toFixed(2)}m at (${tree.x.toFixed(1)}, ${tree.z.toFixed(1)})`
    );
    const pit = queryNearestPit(tree.x, tree.z, circuit);
    assert.ok(pit.distance >= pit.halfWidth + 6.0, 'tree too close to pit lane');
    for (const b of buildings) {
      assert.ok(!insideArch(tree.x, tree.z, b), `tree overlaps building ${b.id}`);
    }
  }

  for (const rock of layout.rocks) {
    const nt = queryNearestTrack(rock.x, rock.z, circuit);
    assert.ok(nt.distance >= nt.sample.halfWidth + 6.0, 'rock too close to track');
    for (const b of buildings) {
      assert.ok(!insideArch(rock.x, rock.z, b), `rock overlaps building ${b.id}`);
    }
  }
});

test('paddock apron and grandstand viewing concourses remain completely clear of trees', () => {
  for (const tree of [...layout.pines, ...layout.broadleafs]) {
    const inPaddock = tree.x > -95 && tree.x < 102 && tree.z > 35 && tree.z < 73;
    const inMainGs = tree.x > -48 && tree.x < 84 && tree.z > 98 && tree.z < 134;
    assert.ok(!inPaddock, `tree inside paddock apron at (${tree.x.toFixed(1)}, ${tree.z.toFixed(1)})`);
    assert.ok(!inMainGs, `tree inside main grandstand concourse at (${tree.x.toFixed(1)}, ${tree.z.toFixed(1)})`);
  }
});
