import { memo } from 'react';

interface PauseMenuProps {
  muted: boolean;
  showControls: boolean;
  onResume: () => void;
  onRestart: () => void;
  onSetup: () => void;
  onToggleMute: () => void;
  onToggleControls: () => void;
}

export const PauseMenu = memo(function PauseMenu({
  muted,
  showControls,
  onResume,
  onRestart,
  onSetup,
  onToggleMute,
  onToggleControls,
}: PauseMenuProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Paused"
      className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#060b18]/72 p-4"
    >
      <div className="flex w-full max-w-sm flex-col gap-2.5 rounded-2xl border border-white/16 bg-[#0b1224]/96 p-5 shadow-2xl shadow-black/70">
        <h2 className="font-display text-3xl font-bold text-white">Paused</h2>
        <button
          type="button"
          onClick={onResume}
          className="mt-1 flex h-12 items-center justify-center rounded-xl bg-cyan-400 font-display text-sm font-bold uppercase tracking-wider text-[#071022] transition-colors hover:bg-cyan-300"
        >
          Resume
        </button>
        <button
          type="button"
          onClick={onRestart}
          className="flex h-11 items-center justify-center rounded-xl border border-white/16 bg-white/8 text-sm font-semibold text-white transition-colors hover:bg-white/14"
        >
          Restart
        </button>
        <button
          type="button"
          onClick={onSetup}
          className="flex h-11 items-center justify-center rounded-xl border border-white/16 bg-white/8 text-sm font-semibold text-white transition-colors hover:bg-white/14"
        >
          Setup
        </button>
        <button
          type="button"
          onClick={onToggleMute}
          className="flex h-11 items-center justify-center rounded-xl border border-white/16 bg-white/8 text-sm font-semibold text-white transition-colors hover:bg-white/14"
        >
          {muted ? 'Unmute' : 'Mute'}
        </button>
        <button
          type="button"
          onClick={onToggleControls}
          className="flex h-11 items-center justify-center rounded-xl border border-white/16 bg-white/8 text-sm font-semibold text-white transition-colors hover:bg-white/14"
        >
          {showControls ? 'Hide Controls' : 'Controls'}
        </button>

        {showControls && (
          <div className="mt-1 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-xs leading-relaxed text-slate-200">
            <p>Desktop: WASD or Arrows drive, Space drift, E fire, Q cycle, R reset.</p>
            <p className="mt-1">Mobile: left arrows steer, Gas accelerates, Brake / Drift slides, Use fires the item.</p>
          </div>
        )}
      </div>
    </div>
  );
});
