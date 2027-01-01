import { memo, useMemo } from 'react';
import {
  ArenaId,
  getActiveArena,
  getActiveBoostPads,
  getTrackMetadata,
  sampleTrackArray,
  sampleTrackAt,
  setActiveArena,
} from '../scene/trackMath';

export interface TrackPreviewStats {
  lengthKm: string;
  elevationMeters: number;
  boostPadCount: number;
}

interface TrackOutlineData {
  pathD: string;
  startPt: { x: number; y: number };
  padPts: Array<{ id: string; x: number; y: number }>;
  stats: TrackPreviewStats;
}

const VIEW_W = 200;
const VIEW_H = 128;
const PAD = 16;

const OUTLINE_CACHE = new Map<ArenaId, TrackOutlineData>();

export function getTrackOutlineData(arenaId: ArenaId): TrackOutlineData {
  const cached = OUTLINE_CACHE.get(arenaId);
  if (cached) return cached;

  const prev = getActiveArena();
  try {
    setActiveArena(arenaId);
    const frames = sampleTrackArray(140);
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const f of frames) {
      if (f.position.x < minX) minX = f.position.x;
      if (f.position.x > maxX) maxX = f.position.x;
      if (f.position.z < minZ) minZ = f.position.z;
      if (f.position.z > maxZ) maxZ = f.position.z;
    }
    const spanX = Math.max(1, maxX - minX);
    const spanZ = Math.max(1, maxZ - minZ);
    const scale = Math.min((VIEW_W - PAD * 2) / spanX, (VIEW_H - PAD * 2) / spanZ);
    const offsetX = (VIEW_W - spanX * scale) * 0.5;
    const offsetY = (VIEW_H - spanZ * scale) * 0.5;

    const proj = (x: number, z: number) => ({
      x: offsetX + (x - minX) * scale,
      y: offsetY + (z - minZ) * scale,
    });

    const pathD =
      frames
        .map((f, idx) => {
          const p = proj(f.position.x, f.position.z);
          return `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        })
        .join(' ') + ' Z';

    const sFrame = sampleTrackAt(0.04);
    const startPt = proj(sFrame.position.x, sFrame.position.z);

    const pads = getActiveBoostPads();
    const padPts = pads.map((pad) => {
      const pf = sampleTrackAt(pad.t);
      return {
        id: pad.id,
        ...proj(
          pf.position.x + pf.binormal.x * pad.lateralCenter,
          pf.position.z + pf.binormal.z * pad.lateralCenter
        ),
      };
    });

    const meta = getTrackMetadata(arenaId);
    const data: TrackOutlineData = {
      pathD,
      startPt,
      padPts,
      stats: {
        lengthKm: (meta.totalLengthMeters / 1000).toFixed(2),
        elevationMeters: Math.round(meta.elevationSpanMeters),
        boostPadCount: pads.length,
      },
    };
    OUTLINE_CACHE.set(arenaId, data);
    return data;
  } finally {
    setActiveArena(prev);
  }
}

interface TrackOutlineSvgProps {
  arenaId: ArenaId;
  accent: string;
  compact?: boolean;
  className?: string;
}

export const TrackOutlineSvg = memo(function TrackOutlineSvg({
  arenaId,
  accent,
  compact = false,
  className = '',
}: TrackOutlineSvgProps) {
  const { pathD, startPt, padPts } = useMemo(() => getTrackOutlineData(arenaId), [arenaId]);

  return (
    <svg
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      className={`h-full w-full overflow-visible ${className}`}
      role="img"
      aria-hidden="true"
    >
      {/* Subtle track shadow casing */}
      <path
        d={pathD}
        fill="none"
        stroke="rgba(4, 10, 24, 0.85)"
        strokeWidth={compact ? 11 : 10}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {/* Accent glow */}
      <path
        d={pathD}
        fill="none"
        stroke={accent}
        strokeOpacity={compact ? 0.82 : 0.92}
        strokeWidth={compact ? 5.2 : 4.2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {/* Bright inner core on spotlight view */}
      {!compact && (
        <path
          d={pathD}
          fill="none"
          stroke="rgba(255, 255, 255, 0.45)"
          strokeWidth={1.3}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      )}
      {/* Boost pad markers */}
      {!compact &&
        padPts.map((pt) => (
          <circle key={pt.id} cx={pt.x} cy={pt.y} r="3.2" fill="#fbbf24" stroke="#071022" strokeWidth="1" />
        ))}
      {/* Start / finish gate */}
      <circle
        cx={startPt.x}
        cy={startPt.y}
        r={compact ? 5.5 : 5}
        fill="#f8fafc"
        stroke="#071022"
        strokeWidth="1.6"
      />
    </svg>
  );
});
