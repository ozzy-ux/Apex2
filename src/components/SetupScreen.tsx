import { memo, useEffect, useMemo } from 'react';
import { Mountain, Route, Shuffle, Warehouse, Zap } from 'lucide-react';
import type { ArenaId } from '../scene/trackMath';
import { ARENA_ORDER, getArenaCard } from '../ui/arenaCatalog';
import { getTrackOutlineData, TrackOutlineSvg } from './TrackOutlineSvg';

interface SetupScreenProps {
  arenaId: ArenaId;
  kartName: string;
  onSelectArena: (id: ArenaId) => void;
  onRandomArena: () => void;
  onOpenGarage: () => void;
  onRace: () => void;
  onBack: () => void;
}

export const SetupScreen = memo(function SetupScreen({
  arenaId,
  kartName,
  onSelectArena,
  onRandomArena,
  onOpenGarage,
  onRace,
  onBack,
}: SetupScreenProps) {
  const activeCard = useMemo(() => getArenaCard(arenaId), [arenaId]);
  const activeStats = useMemo(() => getTrackOutlineData(arenaId).stats, [arenaId]);

  useEffect(() => {
    for (const id of ARENA_ORDER) {
      const img = new Image();
      img.decoding = 'async';
      img.src = getArenaCard(id).imageUrl;
    }
  }, []);

  return (
    <div className="menu-stage fixed inset-0 z-40 flex flex-col overflow-hidden px-4 py-4 sm:px-8 sm:py-6 [@media(max-height:460px)]:px-3 [@media(max-height:460px)]:py-2.5">
      {/* Header */}
      <div className="flex shrink-0 items-start justify-between gap-3">
        <div className="hud-text-shadow">
          <p className="font-display text-xs font-semibold uppercase tracking-[0.28em] text-cyan-300">
            Setup
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-wide text-white sm:text-4xl [@media(max-height:460px)]:mt-0 [@media(max-height:460px)]:text-xl">
            Choose a circuit
          </h1>
          <p className="mt-0.5 text-xs text-slate-200 sm:text-sm [@media(max-height:460px)]:hidden">
            Current kart: <span className="font-semibold text-white">{kartName}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="rounded-xl border border-white/20 bg-[#071228]/60 px-3.5 py-2 text-sm font-medium text-white backdrop-blur-sm transition-colors hover:bg-[#071228]/80 [@media(max-height:460px)]:py-1.5 [@media(max-height:460px)]:text-xs"
        >
          Back
        </button>
      </div>

      {/* Main content: spotlight preview + compact 6-tile selector */}
      <div className="mt-3 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto sm:mt-4 sm:gap-4 [@media(max-height:460px)]:mt-2 [@media(max-height:460px)]:gap-2">
        {/* Selected Track Spotlight */}
        <div className="grid shrink-0 grid-cols-1 overflow-hidden rounded-2xl border border-white/15 bg-[#081326]/78 shadow-2xl shadow-black/40 backdrop-blur-md md:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] [@media(max-height:460px)]:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          {/* Preview image */}
          <div className="relative aspect-[16/9] max-h-[260px] w-full overflow-hidden md:aspect-auto md:max-h-[290px] [@media(max-height:460px)]:aspect-auto [@media(max-height:460px)]:max-h-[155px]">
            <img
              key={activeCard.id}
              src={activeCard.imageUrl}
              alt={`${activeCard.name} circuit preview`}
              decoding="async"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
            <div
              className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#061024]/10 via-[#061024]/20 to-[#061024]/90"
              aria-hidden="true"
            />
            <div className="absolute inset-x-0 bottom-0 p-3 sm:p-5 [@media(max-height:460px)]:p-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="h-2 w-8 rounded-full"
                  style={{ backgroundColor: activeCard.accent }}
                  aria-hidden="true"
                />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-200">
                  {activeCard.feature}
                </span>
              </div>
              <h2 className="mt-1 font-display text-2xl font-bold leading-tight text-white sm:text-3xl [@media(max-height:460px)]:text-lg">
                {activeCard.name}
              </h2>
              <p className="mt-0.5 text-xs text-slate-200 sm:text-sm [@media(max-height:460px)]:hidden">
                {activeCard.blurb}
              </p>
            </div>
          </div>

          {/* Live SVG map & real stats */}
          <div className="flex flex-col justify-between gap-3 border-t border-white/10 p-3 sm:p-4 md:border-t-0 md:border-l [@media(max-height:460px)]:gap-1.5 [@media(max-height:460px)]:border-t-0 [@media(max-height:460px)]:border-l [@media(max-height:460px)]:p-2.5">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-300">
              <span>Circuit Layout</span>
              <span className="flex items-center gap-1.5 text-[10px] text-slate-400">
                <span className="inline-block h-2 w-2 rounded-full bg-amber-400" aria-hidden="true" />
                Boost Pads
              </span>
            </div>
            <div className="mx-auto flex h-24 w-full max-w-[260px] items-center justify-center rounded-xl border border-white/8 bg-[#050c1a]/65 p-2 sm:h-32 md:h-36 [@media(max-height:460px)]:h-20">
              <TrackOutlineSvg arenaId={activeCard.id} accent={activeCard.accent} />
            </div>
            <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
              <div className="rounded-xl border border-white/8 bg-white/[0.04] px-2 py-1.5 text-center [@media(max-height:460px)]:py-1">
                <div className="flex items-center justify-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  <Route className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">Length</span>
                </div>
                <p className="mt-0.5 font-mono-tabular text-xs font-bold text-white sm:text-sm">
                  {activeStats.lengthKm} km
                </p>
              </div>
              <div className="rounded-xl border border-white/8 bg-white/[0.04] px-2 py-1.5 text-center [@media(max-height:460px)]:py-1">
                <div className="flex items-center justify-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  <Mountain className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">Climb</span>
                </div>
                <p className="mt-0.5 font-mono-tabular text-xs font-bold text-white sm:text-sm">
                  {activeStats.elevationMeters} m
                </p>
              </div>
              <div className="rounded-xl border border-white/8 bg-white/[0.04] px-2 py-1.5 text-center [@media(max-height:460px)]:py-1">
                <div className="flex items-center justify-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  <Zap className="h-3 w-3 shrink-0 text-amber-300" aria-hidden="true" />
                  <span className="hidden sm:inline">Boosts</span>
                </div>
                <p className="mt-0.5 font-mono-tabular text-xs font-bold text-white sm:text-sm">
                  {activeStats.boostPadCount}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Track selector strip */}
        <div className="grid shrink-0 grid-cols-2 gap-2 min-[560px]:grid-cols-3 lg:grid-cols-6 sm:gap-2.5 [@media(max-height:460px)]:grid-cols-6 [@media(max-height:460px)]:gap-1.5">
          {ARENA_ORDER.map((id) => {
            const card = getArenaCard(id);
            const active = id === arenaId;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectArena(id)}
                className={`group relative aspect-[16/10] cursor-pointer overflow-hidden rounded-xl border text-left transition-[border-color,box-shadow,transform] duration-100 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 ${
                  active
                    ? 'border-cyan-300 ring-2 ring-cyan-300/45'
                    : 'border-white/15 hover:border-white/40'
                }`}
              >
                <img
                  src={card.imageUrl}
                  alt={card.name}
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                />
                <div
                  className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#061024]/10 via-[#061024]/25 to-[#061024]/92"
                  aria-hidden="true"
                />
                <div className="absolute right-1.5 top-1.5 h-7 w-10 opacity-90 [@media(max-height:460px)]:hidden">
                  <TrackOutlineSvg arenaId={id} accent={card.accent} compact />
                </div>
                <div className="absolute inset-x-0 bottom-0 p-2 [@media(max-height:460px)]:p-1.5">
                  <span
                    className="mb-1 block h-1 w-6 rounded-full"
                    style={{ backgroundColor: card.accent }}
                    aria-hidden="true"
                  />
                  <span className="block truncate font-display text-xs font-bold leading-tight text-white sm:text-sm [@media(max-height:460px)]:text-[11px]">
                    {card.name}
                  </span>
                </div>
              </button>
            );
          })}

          <button
            type="button"
            onClick={onRandomArena}
            className="flex aspect-[16/10] flex-col items-center justify-center gap-1 rounded-xl border border-white/18 bg-[#081326]/72 p-2 text-center backdrop-blur-sm transition-colors hover:border-cyan-300/60 hover:bg-[#0c1d38]/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300"
          >
            <Shuffle className="h-5 w-5 text-cyan-300 [@media(max-height:460px)]:h-4 [@media(max-height:460px)]:w-4" aria-hidden="true" />
            <span className="font-display text-xs font-bold text-white sm:text-sm [@media(max-height:460px)]:text-[11px]">
              Random
            </span>
            <span className="text-[10px] text-slate-300 [@media(max-height:460px)]:hidden">
              Surprise circuit
            </span>
          </button>
        </div>
      </div>

      {/* Bottom action bar */}
      <div className="flex shrink-0 flex-col gap-2 pt-3 pb-[env(safe-area-inset-bottom,0px)] sm:flex-row sm:gap-2.5 sm:pt-4 [@media(max-height:460px)]:flex-row [@media(max-height:460px)]:pt-2">
        <button
          type="button"
          onClick={onOpenGarage}
          className="flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl border border-white/20 bg-[#071228]/60 font-display text-sm font-semibold uppercase tracking-wider text-white backdrop-blur-sm transition-colors hover:bg-[#071228]/80 [@media(max-height:460px)]:h-10 [@media(max-height:460px)]:text-xs"
        >
          <Warehouse className="h-4 w-4" aria-hidden="true" />
          Change Kart
        </button>
        <button
          type="button"
          onClick={onRace}
          className="flex h-12 flex-1 items-center justify-center rounded-2xl bg-cyan-400 font-display text-sm font-bold uppercase tracking-wider text-[#071022] shadow-lg shadow-cyan-500/20 transition-colors hover:bg-cyan-300 [@media(max-height:460px)]:h-10 [@media(max-height:460px)]:text-xs"
        >
          Race {activeCard.name}
        </button>
      </div>
    </div>
  );
});
