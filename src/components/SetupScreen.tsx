import { memo } from 'react';
import { Shuffle, Warehouse } from 'lucide-react';
import type { ArenaId } from '../scene/trackMath';
import { ARENA_ORDER, getArenaCard } from '../ui/arenaCatalog';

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
  return (
    <div className="menu-stage fixed inset-0 z-40 flex flex-col overflow-hidden px-4 py-4 sm:px-8 sm:py-7 [@media(max-height:460px)]:py-3">
      <div className="flex shrink-0 items-start justify-between gap-3">
        <div>
          <p className="font-display text-xs font-semibold uppercase tracking-[0.28em] text-cyan-300">
            Setup
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-wide text-white sm:mt-2 sm:text-4xl [@media(max-height:460px)]:mt-0.5 [@media(max-height:460px)]:text-xl">
            Choose a circuit
          </h1>
          <p className="mt-1 text-sm text-slate-300 [@media(max-height:460px)]:mt-0.5">Current kart: {kartName}</p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="rounded-xl border border-white/16 bg-white/8 px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-white/14"
        >
          Back
        </button>
      </div>

      <div className="mt-3 min-h-0 flex-1 overflow-y-auto sm:mt-5 [@media(max-height:460px)]:mt-2">
        <div className="grid grid-cols-1 gap-2 min-[700px]:grid-cols-3 sm:gap-2.5 [@media(max-height:460px)]:gap-1.5">
          {ARENA_ORDER.map((id) => {
            const card = getArenaCard(id);
            const active = id === arenaId;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectArena(id)}
                className={`rounded-2xl border px-3 py-2 text-left transition-colors sm:px-3.5 sm:py-2.5 [@media(max-height:460px)]:py-1.5 ${
                  active
                    ? 'border-cyan-300 bg-cyan-400/16'
                    : 'border-white/12 bg-white/[0.05] hover:border-white/25 hover:bg-white/[0.09]'
                }`}
              >
                <span
                  className="mb-2 block h-1.5 w-12 rounded-full [@media(max-height:460px)]:mb-1"
                  style={{ backgroundColor: card.accent }}
                  aria-hidden="true"
                />
                <span className="block font-display text-lg font-bold text-white [@media(max-height:460px)]:text-base">{card.name}</span>
                <span className="mt-0.5 block text-xs text-slate-300 [@media(max-height:460px)]:hidden">{card.blurb}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={onRandomArena}
            className="rounded-2xl border border-white/12 bg-white/[0.05] px-3 py-2 text-left transition-colors hover:border-white/25 hover:bg-white/[0.09] sm:px-3.5 sm:py-2.5 [@media(max-height:460px)]:py-1.5"
          >
            <span className="mb-2 flex h-1.5 w-12 items-center text-cyan-300 [@media(max-height:460px)]:mb-1">
              <Shuffle className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="block font-display text-lg font-bold text-white [@media(max-height:460px)]:text-base">Random</span>
            <span className="mt-0.5 block text-xs text-slate-300 [@media(max-height:460px)]:hidden">Pick a circuit for you</span>
          </button>
        </div>
      </div>

      <div className="flex shrink-0 flex-col gap-2 pt-3 pb-[env(safe-area-inset-bottom,0px)] sm:flex-row sm:gap-2.5 sm:pt-5 [@media(max-height:460px)]:pt-2">
        <button
          type="button"
          onClick={onOpenGarage}
          className="flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl border border-white/18 bg-white/8 font-display text-sm font-semibold uppercase tracking-wider text-white transition-colors hover:bg-white/14"
        >
          <Warehouse className="h-4 w-4" aria-hidden="true" />
          Change Kart
        </button>
        <button
          type="button"
          onClick={onRace}
          className="flex h-12 flex-1 items-center justify-center rounded-2xl bg-cyan-400 font-display text-sm font-bold uppercase tracking-wider text-[#071022] transition-colors hover:bg-cyan-300"
        >
          Race
        </button>
      </div>
    </div>
  );
});
