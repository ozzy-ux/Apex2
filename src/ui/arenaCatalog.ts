import type { ArenaId } from '../scene/trackMath';
import { getArenaDisplayName } from '../scene/trackMath';

export const ARENA_ORDER: ArenaId[] = ['glacier', 'aether', 'canyon', 'granite', 'sanctum'];

export interface ArenaCardInfo {
  id: ArenaId;
  name: string;
  blurb: string;
  accent: string;
}

const ARENA_BLURBS: Record<ArenaId, string> = {
  glacier: 'Crisp Alpine Ice Pass',
  aether: 'Low-Poly Sky Circuit',
  canyon: 'Sci-Fi Canyon Circuit',
  granite: 'Golden-Hour Mountain Pass',
  sanctum: 'Sunlit Temple Sanctuary',
};

const ARENA_ACCENTS: Record<ArenaId, string> = {
  glacier: '#7dd3fc',
  aether: '#22d3ee',
  canyon: '#fbbf24',
  granite: '#fb923c',
  sanctum: '#2dd4bf',
};

export function getArenaCard(id: ArenaId): ArenaCardInfo {
  return {
    id,
    name: getArenaDisplayName(id),
    blurb: ARENA_BLURBS[id],
    accent: ARENA_ACCENTS[id],
  };
}

export function getNextArena(id: ArenaId): ArenaId {
  const idx = ARENA_ORDER.indexOf(id);
  return ARENA_ORDER[(idx + 1) % ARENA_ORDER.length];
}

export function pickRandomArena(exclude?: ArenaId): ArenaId {
  const pool = exclude ? ARENA_ORDER.filter((id) => id !== exclude) : ARENA_ORDER;
  return pool[Math.floor(Math.random() * pool.length)] ?? 'glacier';
}

export function isArenaId(value: string | null): value is ArenaId {
  return value === 'glacier' || value === 'canyon' || value === 'aether' || value === 'granite' || value === 'sanctum';
}
