import { memo } from 'react';

interface ControlHintsProps {
  isTouchDevice: boolean;
}

export const ControlHints = memo(function ControlHints({ isTouchDevice }: ControlHintsProps) {
  const hints = isTouchDevice
    ? [
        { key: 'Arrows', action: 'Steer' },
        { key: 'Gas', action: 'Accelerate' },
        { key: 'Drift', action: 'Slide' },
        { key: 'Use', action: 'Fire item' },
      ]
    : [
        { key: 'W', action: 'Accelerate' },
        { key: 'A D', action: 'Steer' },
        { key: 'Space', action: 'Drift' },
        { key: 'E', action: 'Fire item' },
      ];

  return (
    <div className="pointer-events-none fixed top-[4.75rem] left-1/2 z-30 flex -translate-x-1/2 flex-wrap items-center justify-center gap-2 px-3 sm:top-20">
      {hints.map((hint) => (
        <div
          key={hint.key}
          className="flex items-center gap-2 rounded-xl border border-white/16 bg-[#0b1224]/88 px-2.5 py-1.5"
        >
          <span className="rounded-md bg-white/12 px-2 py-0.5 font-display text-xs font-bold text-white">
            {hint.key}
          </span>
          <span className="text-[11px] font-medium text-slate-200">{hint.action}</span>
        </div>
      ))}
    </div>
  );
});
