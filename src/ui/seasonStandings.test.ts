import assert from 'node:assert/strict';
import test from 'node:test';
import { DRIFT_VEHICLES } from '../scene/driftVehicles';
import { DRIVER_NAMES, PLAYER_RACER_ID, getRivalDriverName, sanitizePlayerName } from './driverRoster';
import {
  SEASON_STORAGE_KEY,
  applyRaceToSeason,
  createEmptySeason,
  loadSeason,
  pointsForPlace,
  rankSeason,
  saveSeason,
  withPlayerName,
} from './seasonStandings';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    getItem(key: string) {
      return data[key] ?? null;
    },
    setItem(key: string, value: string) {
      data[key] = value;
    },
    data,
  };
}

test('every drift car has a unique rival driver name', () => {
  assert.equal(DRIFT_VEHICLES.length, 16);
  const names = DRIFT_VEHICLES.map((vehicle) => getRivalDriverName(vehicle.id));
  assert.equal(new Set(names).size, 16);
  for (const vehicle of DRIFT_VEHICLES) {
    assert.equal(DRIVER_NAMES[vehicle.id], getRivalDriverName(vehicle.id));
  }
});

test('race points run from 8 for first down to 1 for eighth', () => {
  assert.equal(pointsForPlace(1), 8);
  assert.equal(pointsForPlace(2), 7);
  assert.equal(pointsForPlace(8), 1);
  assert.equal(pointsForPlace(0), 0);
  assert.equal(pointsForPlace(9), 0);
});

test('a finished race updates only the drivers who raced', () => {
  const season = applyRaceToSeason(createEmptySeason(), [
    { isPlayer: true, vehicleId: 'rally-coupe', position: 2 },
    { isPlayer: false, vehicleId: 'street-kart', position: 1 },
    { isPlayer: false, vehicleId: 'short-school-bus', position: 8 },
  ]);

  assert.equal(season.records[PLAYER_RACER_ID].points, 7);
  assert.equal(season.records[PLAYER_RACER_ID].races, 1);
  assert.equal(season.records[PLAYER_RACER_ID].podiums, 1);
  assert.equal(season.records[PLAYER_RACER_ID].wins, 0);
  assert.equal(season.records[PLAYER_RACER_ID].lastVehicleId, 'rally-coupe');

  assert.equal(season.records['street-kart'].points, 8);
  assert.equal(season.records['street-kart'].wins, 1);
  assert.equal(season.records['short-school-bus'].points, 1);
  assert.equal(season.records['taxi-sedan'].points, 0);
  assert.equal(season.records['taxi-sedan'].races, 0);
});

test('the player keeps one ranking row after switching cars', () => {
  let season = applyRaceToSeason(createEmptySeason(), [
    { isPlayer: true, vehicleId: 'rally-coupe', position: 1 },
    { isPlayer: false, vehicleId: 'street-kart', position: 2 },
  ]);
  season = applyRaceToSeason(
    season,
    [
      { isPlayer: true, vehicleId: 'mini-tractor', position: 3 },
      { isPlayer: false, vehicleId: 'rally-coupe', position: 1 },
    ],
    'race-2'
  );
  const replayed = applyRaceToSeason(
    season,
    [
      { isPlayer: true, vehicleId: 'mini-tractor', position: 3 },
      { isPlayer: false, vehicleId: 'rally-coupe', position: 1 },
    ],
    'race-2'
  );
  assert.equal(replayed.records.player.races, 2);

  assert.equal(season.records[PLAYER_RACER_ID].races, 2);
  assert.equal(season.records[PLAYER_RACER_ID].points, 8 + 6);
  assert.equal(season.records[PLAYER_RACER_ID].wins, 1);
  assert.equal(season.records[PLAYER_RACER_ID].podiums, 2);
  assert.equal(season.records[PLAYER_RACER_ID].lastVehicleId, 'mini-tractor');
  assert.equal(season.records['rally-coupe'].points, 8);
  assert.equal(season.records['rally-coupe'].wins, 1);
});

test('season ranking sorts by points, then wins, then podiums', () => {
  let season = createEmptySeason();
  season = applyRaceToSeason(season, [
    { isPlayer: true, vehicleId: 'rally-coupe', position: 2 },
    { isPlayer: false, vehicleId: 'street-kart', position: 1 },
    { isPlayer: false, vehicleId: 'taxi-sedan', position: 3 },
  ]);
  season = applyRaceToSeason(season, [
    { isPlayer: true, vehicleId: 'rally-coupe', position: 1 },
    { isPlayer: false, vehicleId: 'street-kart', position: 4 },
    { isPlayer: false, vehicleId: 'taxi-sedan', position: 2 },
  ]);

  const ranked = rankSeason(season, 'rally-coupe');
  assert.equal(ranked[0].racerId, PLAYER_RACER_ID);
  assert.equal(ranked[0].points, 15);
  assert.equal(ranked[0].wins, 1);
  assert.equal(ranked[1].driverName, 'Kenji');
  assert.equal(ranked[1].points, 13);
  assert.equal(ranked[2].driverName, 'Omar');
  assert.equal(ranked[0].rank, 1);
});

test('season storage round-trips and recovers from bad data', () => {
  const storage = memoryStorage();
  const season = withPlayerName(
    applyRaceToSeason(createEmptySeason(), [{ isPlayer: true, vehicleId: 'street-kart', position: 1 }]),
    '  AlexGamer  '
  );
  saveSeason(season, storage);
  const loaded = loadSeason(storage);
  assert.equal(loaded.playerName, 'AlexGamer');
  assert.equal(loaded.records[PLAYER_RACER_ID].wins, 1);

  storage.setItem(SEASON_STORAGE_KEY, '{not json');
  const recovered = loadSeason(storage);
  assert.equal(recovered.playerName, 'You');
  assert.equal(recovered.records[PLAYER_RACER_ID].points, 0);
  assert.equal(sanitizePlayerName(''), 'You');
});
