import { memo } from 'react';
import { Volume2, VolumeX } from 'lucide-react';

interface MainMenuProps {
  trackName: string;
  kartName: string;
  muted: boolean;
  onQuickRace: () => void;
  onSetup: () => void;
  onRankings: () => void;
  onToggleMute: () => void;
}

export const MainMenu = memo(function MainMenu({
  trackName,
  kartName,
  muted,
  onQuickRace,
  onSetup,
  onRankings,
  onToggleMute,
}: MainMenuProps) {
  return (
    <div className="menu-stage fixed inset-0 z-40 flex flex-col px-5 py-6 sm:px-10 sm:py-8 [@media(max-height:460px)]:py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="hud-text-shadow">
          <p className="font-display text-xs font-semibold uppercase tracking-[0.28em] text-cyan-300">
            Apex Valley Circuit
          </p>
          <h1 className="mt-2 font-display text-4xl font-bold tracking-wide text-white sm:text-6xl [@media(max-height:460px)]:mt-1 [@media(max-height:460px)]:text-3xl">
            Race Ready
          </h1>
          <p className="mt-2 text-sm text-slate-200 sm:text-base [@media(max-height:460px)]:mt-1">
            {trackName} · {kartName}
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? 'Unmute audio' : 'Mute audio'}
          className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/20 bg-[#071228]/55 text-slate-100 backdrop-blur-sm transition-colors hover:bg-[#071228]/75"
        >
          {muted ? <VolumeX className="h-5 w-5" aria-hidden="true" /> : <Volume2 className="h-5 w-5" aria-hidden="true" />}
        </button>
      </div>

      <div className="mt-auto flex w-full max-w-sm flex-col gap-3 pb-[env(safe-area-inset-bottom,0px)] [@media(max-height:460px)]:gap-2">
        <button
          type="button"
          onClick={onQuickRace}
          className="flex h-16 items-center justify-center rounded-2xl bg-cyan-400 font-display text-xl font-bold uppercase tracking-wider text-[#071022] shadow-lg shadow-cyan-500/20 transition-colors hover:bg-cyan-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-200 sm:h-[4.5rem] sm:text-2xl [@media(max-height:460px)]:h-11 [@media(max-height:460px)]:text-base"
        >
          Quick Race
        </button>
        <button
          type="button"
          onClick={onSetup}
          className="flex h-12 items-center justify-center rounded-2xl border border-white/20 bg-[#071228]/55 font-display text-base font-semibold uppercase tracking-wider text-white backdrop-blur-sm transition-colors hover:bg-[#071228]/75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 [@media(max-height:460px)]:h-10 [@media(max-height:460px)]:text-sm"
        >
          Setup
        </button>
        <button
          type="button"
          onClick={onRankings}
          className="flex h-12 items-center justify-center rounded-2xl border border-white/20 bg-[#071228]/55 font-display text-base font-semibold uppercase tracking-wider text-white backdrop-blur-sm transition-colors hover:bg-[#071228]/75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 [@media(max-height:460px)]:h-10 [@media(max-height:460px)]:text-sm"
        >
          Rankings
        </button>
        <p className="hud-text-shadow text-center text-xs text-slate-300 [@media(max-height:460px)]:hidden">Enter or Space starts Quick Race</p>
      </div>
    </div>
  );
});
