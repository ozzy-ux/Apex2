import { getRacerMeta } from '../scene/driftVehicles';

export const PLAYER_RACER_ID = 'player';
export const DEFAULT_PLAYER_NAME = 'You';
export const MAX_PLAYER_NAME_LENGTH = 16;

export interface RivalDriverProfile {
  id: string;
  name: string;
  defaultVehicleId: string;
}

/** Fixed 7 rival drivers who race alongside the player in every 8-car round. */
export const RIVAL_DRIVERS: readonly RivalDriverProfile[] = [
  { id: 'rival-nia', name: 'Nia', defaultVehicleId: 'compact-hatch' },
  { id: 'rival-rex', name: 'Rex', defaultVehicleId: 'rally-coupe' },
  { id: 'rival-kenji', name: 'Kenji', defaultVehicleId: 'street-kart' },
  { id: 'rival-sol', name: 'Sol', defaultVehicleId: 'beach-buggy' },
  { id: 'rival-vale', name: 'Vale', defaultVehicleId: 'police-sedan' },
  { id: 'rival-omar', name: 'Omar', defaultVehicleId: 'taxi-sedan' },
  { id: 'rival-pip', name: 'Pip', defaultVehicleId: 'micro-kei' },
];

const RIVAL_BY_ID = new Map<string, RivalDriverProfile>(
  RIVAL_DRIVERS.map((driver) => [driver.id, driver])
);

export function getRivalDriver(racerId: string): RivalDriverProfile | undefined {
  return RIVAL_BY_ID.get(racerId);
}

export function getRivalDriverName(racerId: string, fallback?: string): string {
  return RIVAL_BY_ID.get(racerId)?.name ?? fallback ?? getRacerMeta(racerId).name;
}

export function getVehicleDisplayName(vehicleId: string): string {
  return getRacerMeta(vehicleId).name;
}

export function formatRacerLabel(driverName: string, vehicleName: string): string {
  return `${driverName} · ${vehicleName}`;
}

export function sanitizePlayerName(raw: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_PLAYER_NAME_LENGTH);
  return cleaned.length > 0 ? cleaned : DEFAULT_PLAYER_NAME;
}

export function rivalDriverIds(): string[] {
  return RIVAL_DRIVERS.map((driver) => driver.id);
}
