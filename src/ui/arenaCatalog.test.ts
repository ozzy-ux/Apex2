import assert from 'node:assert/strict';
import test from 'node:test';
import { ARENA_ORDER, getNextArena, isArenaId, pickRandomArena } from './arenaCatalog';

test('cycles to the next arena and wraps', () => {
  assert.equal(getNextArena('glacier'), 'aether');
  assert.equal(getNextArena('sanctum'), 'glacier');
});

test('random pick stays inside the arena list', () => {
  const picked = pickRandomArena('glacier');
  assert.equal(ARENA_ORDER.includes(picked), true);
  assert.notEqual(picked, 'glacier');
});

test('validates arena ids', () => {
  assert.equal(isArenaId('canyon'), true);
  assert.equal(isArenaId('menu'), false);
  assert.equal(isArenaId(null), false);
});
