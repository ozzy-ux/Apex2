import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Gauge, OctagonAlert } from 'lucide-react';
import type { CarHudSnapshot } from '../scene/CircuitViewer';

interface DrivingControlsProps {
  hud: CarHudSnapshot | null;
  onTouchInputChange: (patch: {
    left?: boolean;
    right?: boolean;
    gas?: boolean;
    brake?: boolean;
  }) => void;
}

function formatLapTime(ms: number): string {
  const totalSec = Math.max(0, ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const tenths = Math.floor((totalSec * 10) % 10);
  return `${mins}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function DrivingControls({ hud, onTouchInputChange }: DrivingControlsProps) {
  const [isTouch, setIsTouch] = useState(false);

  useEffect(() => {
    const check = () => {
      const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
      setIsTouch(coarse || navigator.maxTouchPoints > 0);
    };
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  const speed = hud?.speedKmh ?? 0;
  const gearLabel = !hud || hud.gear === 0 ? 'N' : hud.gear < 0 ? 'R' : String(hud.gear);
  const rpmPct = Math.round((hud?.rpm ?? 0.12) * 100);
  const offTrack = hud?.offTrack ?? false;

  const bindPad = (key: 'left' | 'right' | 'gas' | 'brake') => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      onTouchInputChange({ [key]: true });
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      onTouchInputChange({ [key]: false });
    },
    onPointerCancel: () => onTouchInputChange({ [key]: false }),
    onPointerLeave: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.buttons === 0) onTouchInputChange({ [key]: false });
    },
  });

  return (
    <>
      {/* Top-center compact lap counter & timer */}
      {hud ? (
        <div className="pointer-events-none fixed left-1/2 top-3 z-10 flex -translate-x-1/2 items-center gap-3 rounded-md border border-white/15 bg-[#0e1116]/90 px-3 py-1.5">
          <div className="flex items-baseline gap-1.5">
            <span className="font-mono-tech text-[10px] uppercase tracking-wider text-zinc-400">
              Lap
            </span>
            <span className="font-mono-tech text-sm font-semibold text-white">
              {hud.lap}
            </span>
          </div>
          <span className="h-3.5 w-px bg-white/15" aria-hidden="true" />
          <span className="font-mono-tech text-sm font-medium tabular-nums text-zinc-100">
            {formatLapTime(hud.lapTimeMs)}
          </span>
          {hud.bestLapMs !== null ? (
            <>
              <span className="hidden h-3.5 w-px bg-white/15 sm:inline-block" aria-hidden="true" />
              <span className="font-mono-tech hidden text-[11px] tabular-nums text-[#e06553] sm:inline">
                BEST {formatLapTime(hud.bestLapMs)}
              </span>
            </>
          ) : null}
        </div>
      ) : null}

      {/* Compact speedometer / gear / RPM bar */}
      <div className="pointer-events-none fixed bottom-3 left-1/2 z-10 flex -translate-x-1/2 flex-col gap-1.5 rounded-md border border-white/15 bg-[#0e1116]/92 px-3.5 py-2">
        <div className="flex items-baseline gap-3">
          <div className="flex items-baseline gap-1.5">
            <span className="font-mono-tech text-2xl font-bold leading-none tabular-nums text-white">
              {String(speed).padStart(3, ' ')}
            </span>
            <span className="font-mono-tech text-[10px] uppercase tracking-wider text-zinc-400">
              km/h
            </span>
          </div>
          <div className="flex h-7 w-7 items-center justify-center rounded border border-white/15 bg-white/5 font-mono-tech text-sm font-bold text-[#e06553]">
            {gearLabel}
          </div>
          {offTrack ? (
            <span className="flex items-center gap-1 font-mono-tech text-[10px] font-semibold uppercase tracking-wider text-amber-400">
              <OctagonAlert className="h-3 w-3" />
              {hud?.surface}
            </span>
          ) : (
            <Gauge className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" />
          )}
        </div>
        <div className="h-1.5 w-40 overflow-hidden rounded-sm bg-white/10">
          <div
            className="h-full w-full origin-left will-change-transform"
            style={{
              transform: `scaleX(${rpmPct / 100})`,
              backgroundColor: rpmPct > 86 ? '#e04f3d' : rpmPct > 65 ? '#f0a23b' : '#f4f6f8',
            }}
          />
        </div>
      </div>

      {/* Desktop keyboard hint */}
      {!isTouch ? (
        <div className="pointer-events-none fixed bottom-4 left-4 z-10 hidden text-[11px] text-zinc-200/80 drop-shadow md:block">
          WASD / Arrows drive · Space brake · R reset · C inspect
        </div>
      ) : null}

      {/* Touch landscape controls (multi-touch pointer events) */}
      {isTouch ? (
        <>
          <div className="fixed bottom-4 left-4 z-20 flex items-center gap-2.5 touch-none select-none">
            <button
              type="button"
              aria-label="Steer left"
              className="flex h-14 w-16 items-center justify-center rounded-lg border border-white/20 bg-[#0e1116]/75 text-white active:bg-[#d94b38]/85"
              {...bindPad('left')}
            >
              <ArrowLeft className="h-6 w-6" />
            </button>
            <button
              type="button"
              aria-label="Steer right"
              className="flex h-14 w-16 items-center justify-center rounded-lg border border-white/20 bg-[#0e1116]/75 text-white active:bg-[#d94b38]/85"
              {...bindPad('right')}
            >
              <ArrowRight className="h-6 w-6" />
            </button>
          </div>

          <div className="fixed bottom-4 right-4 z-20 flex items-end gap-2.5 touch-none select-none">
            <button
              type="button"
              aria-label="Brake or reverse"
              className="flex h-14 w-16 items-center justify-center rounded-lg border border-white/20 bg-[#0e1116]/75 font-mono-tech text-[11px] font-semibold uppercase tracking-wider text-zinc-200 active:bg-red-600/85 active:text-white"
              {...bindPad('brake')}
            >
              Brake
            </button>
            <button
              type="button"
              aria-label="Accelerate"
              className="flex h-16 w-20 items-center justify-center rounded-lg border border-emerald-400/40 bg-emerald-600/75 font-mono-tech text-xs font-bold uppercase tracking-wider text-white active:bg-emerald-500"
              {...bindPad('gas')}
            >
              Gas
            </button>
          </div>
        </>
      ) : null}
    </>
  );
}
