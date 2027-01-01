import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PLAYER_RACER_ID,
  RIVAL_DRIVERS,
  getRivalDriverName,
  sanitizePlayerName,
} from './driverRoster';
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

test('season roster has exactly 7 fixed rival drivers plus the player (8 total)', () => {
  assert.equal(RIVAL_DRIVERS.length, 7);
  const ids = RIVAL_DRIVERS.map((driver) => driver.id);
  const names = RIVAL_DRIVERS.map((driver) => driver.name);
  assert.equal(new Set(ids).size, 7);
  assert.equal(new Set(names).size, 7);
  for (const driver of RIVAL_DRIVERS) {
    assert.equal(getRivalDriverName(driver.id), driver.name);
  }
  assert.equal(rankSeason(createEmptySeason()).length, 8);
});

test('race points run from 8 for first down to 1 for eighth', () => {
  assert.equal(pointsForPlace(1), 8);
  assert.equal(pointsForPlace(2), 7);
  assert.equal(pointsForPlace(8), 1);
  assert.equal(pointsForPlace(0), 0);
  assert.equal(pointsForPlace(9), 0);
});

test('a finished race updates each racer by identity and records their last vehicle', () => {
  const season = applyRaceToSeason(createEmptySeason(), [
    { isPlayer: true, racerId: PLAYER_RACER_ID, vehicleId: 'rally-coupe', position: 2 },
    { isPlayer: false, racerId: 'rival-kenji', vehicleId: 'ice-cream-truck', position: 1 },
    { isPlayer: false, racerId: 'rival-pip', vehicleId: 'short-school-bus', position: 8 },
  ]);

  assert.equal(season.records[PLAYER_RACER_ID].points, 7);
  assert.equal(season.records[PLAYER_RACER_ID].races, 1);
  assert.equal(season.records[PLAYER_RACER_ID].podiums, 1);
  assert.equal(season.records[PLAYER_RACER_ID].wins, 0);
  assert.equal(season.records[PLAYER_RACER_ID].lastVehicleId, 'rally-coupe');

  assert.equal(season.records['rival-kenji'].points, 8);
  assert.equal(season.records['rival-kenji'].wins, 1);
  assert.equal(season.records['rival-kenji'].lastVehicleId, 'ice-cream-truck');
  assert.equal(season.records['rival-pip'].points, 1);
  assert.equal(season.records['rival-pip'].lastVehicleId, 'short-school-bus');
  assert.equal(season.records['rival-omar'].points, 0);
  assert.equal(season.records['rival-omar'].races, 0);
});

test('racers keep one ranking row when switching cars across races', () => {
  let season = applyRaceToSeason(createEmptySeason(), [
    { isPlayer: true, racerId: PLAYER_RACER_ID, vehicleId: 'rally-coupe', position: 1 },
    { isPlayer: false, racerId: 'rival-kenji', vehicleId: 'street-kart', position: 2 },
  ]);
  season = applyRaceToSeason(
    season,
    [
      { isPlayer: true, racerId: PLAYER_RACER_ID, vehicleId: 'mini-tractor', position: 3 },
      { isPlayer: false, racerId: 'rival-kenji', vehicleId: 'rally-coupe', position: 1 },
    ],
    'race-2'
  );
  const replayed = applyRaceToSeason(
    season,
    [
      { isPlayer: true, racerId: PLAYER_RACER_ID, vehicleId: 'mini-tractor', position: 3 },
      { isPlayer: false, racerId: 'rival-kenji', vehicleId: 'rally-coupe', position: 1 },
    ],
    'race-2'
  );
  assert.equal(replayed.records[PLAYER_RACER_ID].races, 2);

  assert.equal(season.records[PLAYER_RACER_ID].races, 2);
  assert.equal(season.records[PLAYER_RACER_ID].points, 8 + 6);
  assert.equal(season.records[PLAYER_RACER_ID].wins, 1);
  assert.equal(season.records[PLAYER_RACER_ID].podiums, 2);
  assert.equal(season.records[PLAYER_RACER_ID].lastVehicleId, 'mini-tractor');
  assert.equal(season.records['rival-kenji'].points, 7 + 8);
  assert.equal(season.records['rival-kenji'].wins, 1);
  assert.equal(season.records['rival-kenji'].lastVehicleId, 'rally-coupe');
});

test('season ranking sorts by points, then wins, then podiums', () => {
  let season = createEmptySeason();
  season = applyRaceToSeason(season, [
    { isPlayer: true, racerId: PLAYER_RACER_ID, vehicleId: 'rally-coupe', position: 2 },
    { isPlayer: false, racerId: 'rival-kenji', vehicleId: 'street-kart', position: 1 },
    { isPlayer: false, racerId: 'rival-omar', vehicleId: 'taxi-sedan', position: 3 },
  ]);
  season = applyRaceToSeason(season, [
    { isPlayer: true, racerId: PLAYER_RACER_ID, vehicleId: 'rally-coupe', position: 1 },
    { isPlayer: false, racerId: 'rival-kenji', vehicleId: 'surfer-van', position: 4 },
    { isPlayer: false, racerId: 'rival-omar', vehicleId: 'pink-lowrider', position: 2 },
  ]);

  const ranked = rankSeason(season, 'rally-coupe');
  assert.equal(ranked.length, 8);
  assert.equal(ranked[0].racerId, PLAYER_RACER_ID);
  assert.equal(ranked[0].points, 15);
  assert.equal(ranked[0].wins, 1);
  assert.equal(ranked[1].driverName, 'Kenji');
  assert.equal(ranked[1].vehicleId, 'surfer-van');
  assert.equal(ranked[1].points, 13);
  assert.equal(ranked[2].driverName, 'Omar');
  assert.equal(ranked[2].vehicleId, 'pink-lowrider');
  assert.equal(ranked[0].rank, 1);
});

test('season storage round-trips, migrates v1 to fresh v2 keeping playerName, and recovers from bad data', () => {
  const storage = memoryStorage();
  const season = withPlayerName(
    applyRaceToSeason(createEmptySeason(), [
      { isPlayer: true, racerId: PLAYER_RACER_ID, vehicleId: 'street-kart', position: 1 },
    ]),
    '  AlexGamer  '
  );
  saveSeason(season, storage);
  const loaded = loadSeason(storage);
  assert.equal(loaded.version, 2);
  assert.equal(loaded.playerName, 'AlexGamer');
  assert.equal(loaded.records[PLAYER_RACER_ID].wins, 1);

  // Old v1 17-entry save resets cleanly to 8 racers while keeping player name
  storage.setItem(
    SEASON_STORAGE_KEY,
    JSON.stringify({
      version: 1,
      playerName: 'DriftKing',
      records: { player: { racerId: 'player', points: 42, wins: 5, podiums: 5, races: 6 } },
    })
  );
  const migrated = loadSeason(storage);
  assert.equal(migrated.version, 2);
  assert.equal(migrated.playerName, 'DriftKing');
  assert.equal(migrated.records[PLAYER_RACER_ID].points, 0);
  assert.equal(Object.keys(migrated.records).length, 8);

  storage.setItem(SEASON_STORAGE_KEY, '{not json');
  const recovered = loadSeason(storage);
  assert.equal(recovered.playerName, 'You');
  assert.equal(recovered.records[PLAYER_RACER_ID].points, 0);
  assert.equal(sanitizePlayerName(''), 'You');
});
