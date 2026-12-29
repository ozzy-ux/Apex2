import { useEffect, useState } from 'react';
import { RotateCw, Smartphone } from 'lucide-react';

export function RotatePrompt() {
  const [isPortraitMobile, setIsPortraitMobile] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const check = () => {
      const portrait = window.innerHeight > window.innerWidth;
      const smallViewport = Math.min(window.innerWidth, window.innerHeight) <= 900;
      const touch =
        (window.matchMedia?.('(pointer: coarse)').matches ?? false) ||
        navigator.maxTouchPoints > 0;
      const active = portrait && (smallViewport && touch);
      setIsPortraitMobile(active);
      if (!active) {
        setDismissed(false);
      }
    };

    check();
    window.addEventListener('resize', check);
    window.addEventListener('orientationchange', check);
    return () => {
      window.removeEventListener('resize', check);
      window.removeEventListener('orientationchange', check);
    };
  }, []);

  if (!isPortraitMobile || dismissed) return null;

  const tryLockLandscape = async () => {
    try {
      const orient = screen.orientation as ScreenOrientation & {
        lock?: (orientation: string) => Promise<void>;
      };
      if (orient?.lock) {
        await orient.lock('landscape');
      }
    } catch {
      // iOS Safari and non-fullscreen browsers reject lock() — keep guidance visible
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0e1116]/96 px-6 text-center"
      role="dialog"
      aria-modal="true"
      aria-label="Rotate device to landscape"
    >
      <div className="relative mb-6 flex h-20 w-20 items-center justify-center rounded-2xl border border-white/15 bg-white/5">
        <Smartphone className="h-10 w-10 text-zinc-200 transition-transform duration-700 rotate-90" />
        <RotateCw className="absolute -right-2 -top-2 h-6 w-6 animate-spin text-[#e06553]" style={{ animationDuration: '3.2s' }} />
      </div>
      <h2 className="text-lg font-semibold tracking-wide text-white">
        Rotate Your Phone to Landscape
      </h2>
      <p className="mt-2 max-w-xs text-xs leading-relaxed text-zinc-300">
        Turn your device sideways for a wide track view and comfortable steering controls.
      </p>
      <div className="mt-6 flex items-center gap-3">
        <button
          type="button"
          onClick={tryLockLandscape}
          className="cursor-pointer rounded-md bg-[#d94b38] px-4 py-2 text-xs font-semibold uppercase tracking-wider text-white transition-colors hover:bg-[#e55945]"
        >
          Lock Landscape
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="cursor-pointer rounded-md border border-white/15 px-3.5 py-2 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
        >
          Continue
        </button>
      </div>
    </div>
  );
}
