import { DRIFT_VEHICLES, getRacerMeta } from '../scene/driftVehicles';

export const PLAYER_RACER_ID = 'player';
export const DEFAULT_PLAYER_NAME = 'You';
export const MAX_PLAYER_NAME_LENGTH = 16;

/** Each car keeps one rival driver, even when that car sits out a race. */
export const DRIVER_NAMES: Record<string, string> = {
  'compact-hatch': 'Nia',
  'rally-coupe': 'Rex',
  'street-kart': 'Kenji',
  'beach-buggy': 'Sol',
  'police-sedan': 'Vale',
  'taxi-sedan': 'Omar',
  'micro-kei': 'Pip',
  'pink-lowrider': 'Lola',
  'pizza-pickup': 'Marco',
  'surfer-van': 'Kai',
  'taco-van': 'Rosa',
  'short-school-bus': 'Mira',
  'mini-firetruck': 'Blaze',
  'ice-cream-truck': 'Sunny',
  'mini-ambulance': 'Quinn',
  'mini-tractor': 'Hank',
};

export function getRivalDriverName(vehicleId: string): string {
  return DRIVER_NAMES[vehicleId] ?? getRacerMeta(vehicleId).name;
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

export function rosterVehicleIds(): string[] {
  return DRIFT_VEHICLES.map((vehicle) => vehicle.id);
}
