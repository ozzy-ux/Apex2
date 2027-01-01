import {
  DEFAULT_PLAYER_NAME,
  PLAYER_RACER_ID,
  RIVAL_DRIVERS,
  getRivalDriver,
  getRivalDriverName,
  getVehicleDisplayName,
  rivalDriverIds,
  sanitizePlayerName,
} from './driverRoster';

export const SEASON_STORAGE_KEY = 'aether_circuit_season_standings';
export const RACE_FIELD_SIZE = 8;

export interface SeasonRaceResult {
  isPlayer: boolean;
  racerId: string;
  vehicleId: string;
  position: number;
}

export interface SeasonDriverRecord {
  racerId: string;
  points: number;
  wins: number;
  podiums: number;
  races: number;
  lastVehicleId: string | null;
}

export interface SeasonState {
  version: 2;
  playerName: string;
  lastRaceKey: string | null;
  records: Record<string, SeasonDriverRecord>;
}

export interface RankedSeasonRow {
  rank: number;
  racerId: string;
  driverName: string;
  vehicleId: string | null;
  vehicleName: string;
  points: number;
  wins: number;
  podiums: number;
  races: number;
  isPlayer: boolean;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function emptyRecord(racerId: string, lastVehicleId: string | null): SeasonDriverRecord {
  return {
    racerId,
    points: 0,
    wins: 0,
    podiums: 0,
    races: 0,
    lastVehicleId,
  };
}

export function pointsForPlace(position: number, fieldSize = RACE_FIELD_SIZE): number {
  if (!Number.isInteger(position) || position < 1 || position > fieldSize) return 0;
  return fieldSize - position + 1;
}

export function createEmptySeason(playerName = DEFAULT_PLAYER_NAME): SeasonState {
  const records: Record<string, SeasonDriverRecord> = {
    [PLAYER_RACER_ID]: emptyRecord(PLAYER_RACER_ID, null),
  };
  for (const rival of RIVAL_DRIVERS) {
    records[rival.id] = emptyRecord(rival.id, null);
  }
  return {
    version: 2,
    playerName: sanitizePlayerName(playerName),
    lastRaceKey: null,
    records,
  };
}

function readCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

function normalizeRecord(
  racerId: string,
  raw: unknown,
  fallbackVehicleId: string | null
): SeasonDriverRecord {
  const source = raw && typeof raw === 'object' ? (raw as Partial<SeasonDriverRecord>) : {};
  const lastVehicleId =
    typeof source.lastVehicleId === 'string' && source.lastVehicleId.length > 0
      ? source.lastVehicleId
      : fallbackVehicleId;
  return {
    racerId,
    points: readCount(source.points),
    wins: readCount(source.wins),
    podiums: readCount(source.podiums),
    races: readCount(source.races),
    lastVehicleId,
  };
}

export function normalizeSeason(raw: unknown): SeasonState {
  const empty = createEmptySeason();
  if (!raw || typeof raw !== 'object') return empty;
  const source = raw as Partial<SeasonState> & { version?: number };
  const playerName = sanitizePlayerName(
    typeof source.playerName === 'string' ? source.playerName : DEFAULT_PLAYER_NAME
  );

  // Older v1 saves stored 17 vehicle-keyed records; start fresh at 8 racers while preserving playerName.
  if (source.version !== 2) {
    return createEmptySeason(playerName);
  }

  const records = { ...empty.records };
  const incoming = source.records && typeof source.records === 'object' ? source.records : {};
  records[PLAYER_RACER_ID] = normalizeRecord(PLAYER_RACER_ID, incoming[PLAYER_RACER_ID], null);
  for (const racerId of rivalDriverIds()) {
    records[racerId] = normalizeRecord(racerId, incoming[racerId], null);
  }
  return {
    version: 2,
    playerName,
    lastRaceKey: typeof source.lastRaceKey === 'string' ? source.lastRaceKey : null,
    records,
  };
}

export function raceResultKey(
  results: readonly SeasonRaceResult[],
  totalRaceTimeMs: number
): string {
  const order = results
    .map((result) => `${result.isPlayer ? 'player' : result.racerId}:${result.position}`)
    .join(',');
  return `${Math.round(totalRaceTimeMs)}|${order}`;
}

export function applyRaceToSeason(
  season: SeasonState,
  results: readonly SeasonRaceResult[],
  raceKey?: string
): SeasonState {
  const next = normalizeSeason(season);
  if (raceKey && next.lastRaceKey === raceKey) return next;
  const seen = new Set<string>();

  for (const result of results) {
    const racerId = result.isPlayer ? PLAYER_RACER_ID : result.racerId;
    if (!racerId || seen.has(racerId) || !next.records[racerId]) continue;
    seen.add(racerId);
    const record = next.records[racerId];
    const points = pointsForPlace(result.position);
    record.points += points;
    record.races += 1;
    if (result.position === 1) record.wins += 1;
    if (result.position >= 1 && result.position <= 3) record.podiums += 1;
    if (result.vehicleId) record.lastVehicleId = result.vehicleId;
  }

  if (raceKey) next.lastRaceKey = raceKey;
  return next;
}

function rosterIndex(racerId: string): number {
  if (racerId === PLAYER_RACER_ID) return -1;
  const index = RIVAL_DRIVERS.findIndex((rival) => rival.id === racerId);
  return index === -1 ? RIVAL_DRIVERS.length : index;
}

export function rankSeason(season: SeasonState, playerVehicleId?: string): RankedSeasonRow[] {
  const normalized = normalizeSeason(season);
  const rows = Object.values(normalized.records).map((record) => {
    const isPlayer = record.racerId === PLAYER_RACER_ID;
    const rival = isPlayer ? undefined : getRivalDriver(record.racerId);
    const vehicleId = isPlayer
      ? record.lastVehicleId ?? playerVehicleId ?? null
      : record.lastVehicleId ?? rival?.defaultVehicleId ?? null;
    return {
      racerId: record.racerId,
      driverName: isPlayer ? normalized.playerName : getRivalDriverName(record.racerId),
      vehicleId,
      vehicleName: vehicleId ? getVehicleDisplayName(vehicleId) : 'No races yet',
      points: record.points,
      wins: record.wins,
      podiums: record.podiums,
      races: record.races,
      isPlayer,
    };
  });

  rows.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.podiums !== a.podiums) return b.podiums - a.podiums;
    if (b.races !== a.races) return b.races - a.races;
    return rosterIndex(a.racerId) - rosterIndex(b.racerId);
  });

  return rows.map((row, index) => ({ ...row, rank: index + 1 }));
}

function browserStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadSeason(storage: StorageLike | null = browserStorage()): SeasonState {
  if (!storage) return createEmptySeason();
  try {
    const raw = storage.getItem(SEASON_STORAGE_KEY);
    if (!raw) return createEmptySeason();
    return normalizeSeason(JSON.parse(raw));
  } catch {
    return createEmptySeason();
  }
}

export function saveSeason(
  season: SeasonState,
  storage: StorageLike | null = browserStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(SEASON_STORAGE_KEY, JSON.stringify(normalizeSeason(season)));
  } catch {
    // Ignore storage errors
  }
}

export function withPlayerName(season: SeasonState, playerName: string): SeasonState {
  const next = normalizeSeason(season);
  next.playerName = sanitizePlayerName(playerName);
  return next;
}
