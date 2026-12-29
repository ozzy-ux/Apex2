import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assignLodWithHysteresis,
  buildAtlasViewDirs,
  computeAtlasCameraBasis,
  computeTrimmedStripsFromAlpha,
  dirToHemiOct,
  hemiOctToDir,
  normalizeVec3,
  TRACK_LOD_DEFAULTS,
} from './impostorMath';

test('hemi-octahedral encode/decode round-trips upper hemisphere directions accurately', () => {
  const dirs = [
    { x: 0, y: 1, z: 0 },
    { x: 1, y: 0.08, z: 0 },
    { x: -0.7, y: 0.5, z: 0.5 },
    { x: 0.25, y: 0.65, z: -0.72 },
  ];
  for (const raw of dirs) {
    const d = normalizeVec3(raw);
    const uv = dirToHemiOct(d);
    const out = hemiOctToDir(uv.u, uv.v);
    assert.ok(uv.u >= 0 && uv.u <= 1 && uv.v >= 0 && uv.v <= 1);
    assert.ok(d.x * out.x + d.y * out.y + d.z * out.z > 0.9999);
  }
});

test('even 6x6 hemi-octahedral atlas grid avoids zenith singularity and produces orthogonal frames', () => {
  const dirs = buildAtlasViewDirs(6);
  assert.equal(dirs.length, 36);
  for (const d of dirs) {
    assert.ok(Math.abs(d.y) < 0.995);
    const { right, up, forward } = computeAtlasCameraBasis(d);
    assert.ok(Math.abs(right.x * forward.x + right.y * forward.y + right.z * forward.z) < 1e-5);
    assert.ok(Math.abs(up.x * forward.x + up.y * forward.y + up.z * forward.z) < 1e-5);
    assert.ok(Math.abs(right.x * up.x + right.y * up.y + right.z * up.z) < 1e-5);
  }
});

test('trimmed horizontal strips hug a tree silhouette and cut empty air waste', () => {
  const w = 64;
  const h = 64;
  const mask = new Uint8Array(w * h);
  for (let y = 4; y < 26; y++) for (let x = 29; x <= 34; x++) mask[y * w + x] = 255;
  for (let y = 26; y < 58; y++) {
    for (let x = 0; x < w; x++) {
      if ((x - 31.5) ** 2 + (y - 42) ** 2 <= 18 ** 2) mask[y * w + x] = 255;
    }
  }
  const hull = computeTrimmedStripsFromAlpha(mask, w, h, 8, 20, 1);
  assert.ok(hull.strips.length >= 6 && hull.strips.length <= 8);
  assert.ok(hull.emptyAirSaved > 0.45);
  assert.ok(hull.wasteReduction > 0.5);
});

test('track LOD hysteresis produces smooth cross-fade weights and guards cutoffs', () => {
  const mid = assignLodWithHysteresis(
    TRACK_LOD_DEFAULTS.fullMaxDist,
    'full',
    0,
    0,
    TRACK_LOD_DEFAULTS,
  );
  assert.ok(Math.abs(mid.fullWeight - 0.5) < 0.05);
  assert.ok(Math.abs(mid.lightWeight - 0.5) < 0.05);
  assert.equal(mid.farWeight, 0);

  const discreteCfg = { ...TRACK_LOD_DEFAULTS, ditherFade: false, hysteresis: 6 };
  const probe = TRACK_LOD_DEFAULTS.fullMaxDist + 3;
  assert.equal(assignLodWithHysteresis(probe, 'full', 0, 0, discreteCfg).tier, 'full');
  assert.equal(assignLodWithHysteresis(probe, 'light', 0, 0, discreteCfg).tier, 'light');
});
