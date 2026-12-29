import { useCallback, useEffect, useRef, useState } from 'react';
import { CarFront, Cloud, Eye, Maximize2, Minimize2, Moon, RotateCcw, Sun } from 'lucide-react';
import {
  CircuitViewer,
  type CameraPresetId,
  type CarHudSnapshot,
  type CircuitStats,
  type ViewerMode,
} from './scene/CircuitViewer';
import type { LightingMood } from './scene/lighting';
import { ControlDock } from './components/ControlDock';
import { DrivingControls } from './components/DrivingControls';
import { RotatePrompt } from './components/RotatePrompt';

interface InputFlags {
  gas: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  handbrake: boolean;
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<CircuitViewer | null>(null);
  const modeRef = useRef<ViewerMode>('drive');
  const keyInputRef = useRef<InputFlags>({
    gas: false,
    brake: false,
    left: false,
    right: false,
    handbrake: false,
  });
  const touchInputRef = useRef<InputFlags>({
    gas: false,
    brake: false,
    left: false,
    right: false,
    handbrake: false,
  });

  const [mode, setMode] = useState<ViewerMode>('drive');
  const [activePreset, setActivePreset] = useState<CameraPresetId>('overview');
  const [mood, setMood] = useState<LightingMood>('golden');
  const [wireframe, setWireframe] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [stats, setStats] = useState<CircuitStats | null>(null);
  const [hud, setHud] = useState<CarHudSnapshot | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [canFullscreen, setCanFullscreen] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);

  const handleToggleFullscreen = useCallback(async () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    try {
      const current = document.fullscreenElement || doc.webkitFullscreenElement;
      if (current) {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      } else {
        if (root.requestFullscreen) {
          await root.requestFullscreen();
        } else if (root.webkitRequestFullscreen) {
          await root.webkitRequestFullscreen();
        }
        // Android Chrome allows locking landscape right after entering fullscreen
        const orient = screen.orientation as ScreenOrientation & {
          lock?: (orientation: string) => Promise<void>;
        };
        if (orient?.lock && navigator.maxTouchPoints > 0) {
          orient.lock('landscape').catch(() => {});
        }
      }
    } catch {
      // Gracefully ignore when browser or iframe blocks fullscreen
    }
  }, []);

  useEffect(() => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitFullscreenEnabled?: boolean;
    };
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    const supported = Boolean(
      (document.fullscreenEnabled || doc.webkitFullscreenEnabled) &&
        (root.requestFullscreen || root.webkitRequestFullscreen)
    );
    setCanFullscreen(supported);

    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement || doc.webkitFullscreenElement));
    };
    onFsChange();
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange as EventListener);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange as EventListener);
    };
  }, []);

  const syncCarInput = useCallback(() => {
    const k = keyInputRef.current;
    const t = touchInputRef.current;
    const throttle = k.gas || t.gas ? 1 : 0;
    const brake = k.brake || t.brake ? 1 : 0;
    const left = k.left || t.left ? 1 : 0;
    const right = k.right || t.right ? 1 : 0;
    viewerRef.current?.setCarInput({
      throttle,
      brake,
      steer: right - left,
      handbrake: k.handbrake || t.handbrake,
    });
  }, []);

  const handleTouchInputChange = useCallback(
    (patch: Partial<Pick<InputFlags, 'left' | 'right' | 'gas' | 'brake'>>) => {
      touchInputRef.current = { ...touchInputRef.current, ...patch };
      syncCarInput();
    },
    [syncCarInput]
  );

  const handleToggleMode = useCallback(() => {
    const next: ViewerMode = modeRef.current === 'drive' ? 'inspect' : 'drive';
    modeRef.current = next;
    setMode(next);
    viewerRef.current?.setMode(next);
  }, []);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const viewer = new CircuitViewer(
      el,
      (nextHud) => setHud(nextHud),
      () => setSceneReady(true)
    );
    const readyTimer = window.setTimeout(() => setSceneReady(true), 3500);
    viewerRef.current = viewer;
    setStats(viewer.getStats());

    const clearInputs = () => {
      keyInputRef.current = { gas: false, brake: false, left: false, right: false, handbrake: false };
      touchInputRef.current = { gas: false, brake: false, left: false, right: false, handbrake: false };
      syncCarInput();
    };

    const setKeyFlag = (code: string, key: string, pressed: boolean): boolean => {
      if (key === 'w' || code === 'ArrowUp') {
        keyInputRef.current.gas = pressed;
        return true;
      }
      if (key === 's' || code === 'ArrowDown') {
        keyInputRef.current.brake = pressed;
        return true;
      }
      if (key === 'a' || code === 'ArrowLeft') {
        keyInputRef.current.left = pressed;
        return true;
      }
      if (key === 'd' || code === 'ArrowRight') {
        keyInputRef.current.right = pressed;
        return true;
      }
      if (code === 'Space') {
        keyInputRef.current.handbrake = pressed;
        return true;
      }
      return false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const key = e.key.toLowerCase();

      if (setKeyFlag(e.code, key, true)) {
        if (modeRef.current === 'drive') {
          e.preventDefault();
          syncCarInput();
        }
        return;
      }

      if (key === 'c') {
        handleToggleMode();
      } else if (key === 'f') {
        handleToggleFullscreen();
      } else if (key === 'h') {
        setCollapsed((prev) => !prev);
      } else if (key === 'r') {
        if (modeRef.current === 'drive') {
          viewer.resetCar();
        } else {
          setActivePreset('overview');
          viewer.resetCamera();
        }
      } else if (key === '1') {
        modeRef.current = 'inspect';
        setMode('inspect');
        setActivePreset('overview');
        viewer.setCameraPreset('overview');
      } else if (key === '2') {
        modeRef.current = 'inspect';
        setMode('inspect');
        setActivePreset('grid');
        viewer.setCameraPreset('grid');
      } else if (key === '3') {
        modeRef.current = 'inspect';
        setMode('inspect');
        setActivePreset('turn1');
        viewer.setCameraPreset('turn1');
      } else if (key === '4') {
        modeRef.current = 'inspect';
        setMode('inspect');
        setActivePreset('scurves');
        viewer.setCameraPreset('scurves');
      } else if (key === '5') {
        modeRef.current = 'inspect';
        setMode('inspect');
        setActivePreset('pitlane');
        viewer.setCameraPreset('pitlane');
      } else if (key === '6') {
        modeRef.current = 'inspect';
        setMode('inspect');
        setActivePreset('asphalt');
        viewer.setCameraPreset('asphalt');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (setKeyFlag(e.code, key, false)) {
        syncCarInput();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearInputs);

    return () => {
      window.clearTimeout(readyTimer);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearInputs);
      viewer.dispose();
      viewerRef.current = null;
    };
  }, [handleToggleFullscreen, handleToggleMode, syncCarInput]);

  const handleSelectPreset = (id: CameraPresetId) => {
    modeRef.current = 'inspect';
    setMode('inspect');
    setActivePreset(id);
    viewerRef.current?.setCameraPreset(id);
  };

  const handleSelectMood = (nextMood: LightingMood) => {
    setMood(nextMood);
    viewerRef.current?.setMood(nextMood);
  };

  const handleToggleWireframe = () => {
    setWireframe((prev) => {
      const next = !prev;
      viewerRef.current?.setWireframe(next);
      return next;
    });
  };

  return (
    <main
      className="relative h-screen w-screen overflow-hidden bg-[#0e1116]"
      data-preset={activePreset}
      data-mood={mood}
      data-mode={mode}
    >
      {/* Isolated WebGL canvas mount */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      {/* Minimal top-left editorial spec badge */}
      <header className="pointer-events-none fixed left-3 top-3 z-10 flex flex-col gap-0.5 rounded-md border border-white/15 bg-[#0e1116]/90 px-3 py-2">
        <div className="flex items-baseline gap-2">
          <h1 className="text-xs font-semibold tracking-wide text-white sm:text-sm">
            Apex Valley Circuit
          </h1>
          <span className="font-mono-tech text-[10px] font-medium uppercase tracking-widest text-[#e06553]">
            Test Drive
          </span>
        </div>
        <p className="text-[10px] text-zinc-300 sm:text-[11px]">
          {stats ? (
            <span className="font-mono-tech text-zinc-300">
              {(stats.totalLengthMeters / 1000).toFixed(2)} km · Δ{stats.elevationGainMeters}m
            </span>
          ) : (
            'Procedural 3D Circuit'
          )}
        </p>
      </header>

      {/* Top-right compact mode / reset / mood actions */}
      <div className="fixed right-3 top-3 z-20 flex items-center gap-1.5 rounded-md border border-white/15 bg-[#0e1116]/90 p-1">
        <button
          type="button"
          onClick={handleToggleMode}
          className={`flex cursor-pointer items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
            mode === 'drive'
              ? 'bg-[#d94b38] text-white'
              : 'text-zinc-200 hover:bg-white/10 hover:text-white'
          }`}
        >
          {mode === 'drive' ? <Eye className="h-3.5 w-3.5" /> : <CarFront className="h-3.5 w-3.5" />}
          <span>{mode === 'drive' ? 'Inspect' : 'Drive'}</span>
        </button>

        {mode === 'drive' ? (
          <>
            <button
              type="button"
              onClick={() => viewerRef.current?.resetCar()}
              aria-label="Reset car to start grid"
              className="flex cursor-pointer items-center rounded p-1.5 text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <span className="h-4 w-px bg-white/15" aria-hidden="true" />
            {(
              [
                ['golden', Sun, 'Golden'],
                ['overcast', Cloud, 'Overcast'],
                ['dusk', Moon, 'Dusk'],
              ] as const
            ).map(([m, Icon, label]) => (
              <button
                key={m}
                type="button"
                aria-label={`Set lighting to ${label}`}
                aria-pressed={mood === m}
                onClick={() => handleSelectMood(m)}
                className={`cursor-pointer rounded p-1.5 transition-colors ${
                  mood === m
                    ? 'bg-zinc-100 text-zinc-900'
                    : 'text-zinc-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
              </button>
            ))}
          </>
        ) : null}

        {canFullscreen ? (
          <>
            <span className="h-4 w-px bg-white/15" aria-hidden="true" />
            <button
              type="button"
              onClick={handleToggleFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              aria-pressed={isFullscreen}
              title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
              className="flex cursor-pointer items-center rounded p-1.5 text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
            >
              {isFullscreen ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </button>
          </>
        ) : null}
      </div>

      {/* Mode-specific controls */}
      {mode === 'drive' ? (
        <DrivingControls hud={hud} onTouchInputChange={handleTouchInputChange} />
      ) : (
        <>
          <div className="pointer-events-none fixed bottom-4 left-4 z-10 hidden text-[11px] text-zinc-200/80 drop-shadow md:block">
            Drag to orbit · Scroll to zoom · C drive · H toggle dock
          </div>
          <ControlDock
            activePreset={activePreset}
            mood={mood}
            wireframe={wireframe}
            collapsed={collapsed}
            onSelectPreset={handleSelectPreset}
            onSelectMood={handleSelectMood}
            onToggleWireframe={handleToggleWireframe}
            onToggleCollapse={() => setCollapsed((prev) => !prev)}
          />
        </>
      )}

      {/* Brief loading curtain until foliage WebP textures finish */}
      <div
        className={`fixed inset-0 z-40 flex flex-col items-center justify-center bg-[#0e1116] transition-opacity duration-300 ${
          sceneReady ? 'pointer-events-none opacity-0' : 'opacity-100'
        }`}
        aria-hidden={sceneReady}
      >
        <div className="flex flex-col items-center gap-3">
          <div className="text-sm font-semibold tracking-wider text-white">
            Apex Valley Circuit
          </div>
          <div className="h-1 w-36 overflow-hidden rounded-sm bg-white/10">
            <div className="h-full w-1/2 animate-pulse rounded-sm bg-[#d94b38]" />
          </div>
          <span className="font-mono-tech text-[10px] uppercase tracking-widest text-zinc-400">
            Loading track &amp; foliage
          </span>
        </div>
      </div>

      {/* Portrait mobile rotate guidance */}
      <RotatePrompt />
    </main>
  );
}
