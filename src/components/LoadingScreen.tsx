import { memo } from 'react';

interface LoadingScreenProps {
  progress: number;
  label?: string;
}

export const LoadingScreen = memo(function LoadingScreen({
  progress,
  label = 'Preparing the circuit',
}: LoadingScreenProps) {
  const pct = Math.max(0, Math.min(100, Math.round(progress)));

  return (
    <div
      className="menu-stage fixed inset-0 z-50 flex flex-col items-center justify-center px-6 text-center"
      role="status"
      aria-live="polite"
      aria-label="Loading Apex Valley Circuit"
    >
      <p className="font-display text-xs font-semibold uppercase tracking-[0.28em] text-cyan-300">
        Apex Valley Circuit
      </p>
      <h1 className="mt-3 font-display text-4xl font-bold tracking-wide text-white sm:text-5xl">
        Loading
      </h1>
      <p className="mt-2 text-sm text-slate-300">{label}</p>

      <div className="mt-8 h-2 w-full max-w-sm overflow-hidden rounded-full bg-white/12">
        <div
          className="h-full rounded-full bg-cyan-400 transition-[width] duration-200 ease-out"
          style={{ width: `${pct}%` }}
        />
      </div>
      <p className="mt-2 font-mono-tabular text-xs text-slate-400">{pct}%</p>
    </div>
  );
});
