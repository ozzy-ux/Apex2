import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SkyTrackViewport, DriveTelemetry, PowerUpActions, CameraMode } from './scene/SkyTrackViewport';
import { ArenaId, getArenaDisplayName, getTrackMetadata, setActiveArena } from './scene/trackMath';
import { DriveInput } from './scene/drivePhysics';
import { ControlDock } from './components/ControlDock';
import { DriveHud } from './components/DriveHud';
import { GarageModal } from './components/GarageModal';
import { LandscapeGuard } from './components/LandscapeGuard';
import { LoadingScreen } from './components/LoadingScreen';
import { MainMenu } from './components/MainMenu';
import { SetupScreen } from './components/SetupScreen';
import { PauseMenu } from './components/PauseMenu';
import { ControlHints } from './components/ControlHints';
import { RankingsScreen } from './components/RankingsScreen';
import { DEFAULT_PLAYER_VEHICLE_ID, getRacerMeta, isValidRacerId } from './scene/driftVehicles';
import { getNextArena, isArenaId, pickRandomArena } from './ui/arenaCatalog';
import {
  applyRaceToSeason,
  loadSeason,
  raceResultKey,
  rankSeason,
  saveSeason,
  withPlayerName,
  type SeasonState,
} from './ui/seasonStandings';
import { preloadUiAssets } from './ui/assetPreloader';

type GameScreen = 'loading' | 'menu' | 'setup' | 'race' | 'viewer';

function readInitialArena(): ArenaId {
  if (typeof window === 'undefined') return 'glacier';
  const param = new URLSearchParams(window.location.search).get('arena');
  if (isArenaId(param)) return param;
  try {
    const stored = window.localStorage.getItem('aether_circuit_arena_id');
    if (isArenaId(stored)) return stored;
  } catch {
    // Ignore storage errors
  }
  return 'glacier';
}

function readInitialCamera(): CameraMode {
  if (typeof window === 'undefined') return 'drive';
  const param = new URLSearchParams(window.location.search).get('camera');
  if (
    param === 'drive' ||
    param === 'overview' ||
    param === 'flythrough' ||
    param === 'overpass' ||
    param === 'arch' ||
    param === 'waterfall'
  ) {
    return param;
  }
  return 'drive';
}

function readDevTools(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  if (params.get('dev') === '1') return true;
  const camera = params.get('camera');
  return camera !== null && camera !== 'drive';
}

function readInitialDriver(): string {
  if (typeof window === 'undefined') return DEFAULT_PLAYER_VEHICLE_ID;
  const param = new URLSearchParams(window.location.search).get('driver');
  if (param && isValidRacerId(param)) return param;
  try {
    const stored = window.localStorage.getItem('aether_circuit_driver_id');
    if (stored && isValidRacerId(stored)) return stored;
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_PLAYER_VEHICLE_ID;
}

function readInitialPaints(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem('aether_circuit_vehicle_paints');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed as Record<string, string>;
    }
  } catch {
    // Ignore storage errors
  }
  return {};
}

function readHintsSeen(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem('aether_circuit_hints_seen') === '1';
  } catch {
    return false;
  }
}

const TOUR_ORDER: CameraMode[] = ['overview', 'overpass', 'arch', 'waterfall', 'flythrough'];

const INITIAL_TELEMETRY: DriveTelemetry = {
  speedKmh: 0,
  lap: 1,
  totalLaps: 3,
  raceFinished: false,
  totalRaceTimeMs: 0,
  driftCharge: 0,
  boosting: false,
  drifting: false,
  t: 0.015,
  distanceMeters: 0,
  lapTimeMs: 0,
  bestLapTimeMs: null,
  lastLapTimeMs: null,
  lapDeltaMs: null,
  position: 8,
  totalRacers: 8,
  shieldActive: false,
  inventory: [],
  inventoryCharges: [],
  selectedSlot: 0,
  eventToast: null,
  countdownStep: null,
  screenFlash: null,
  flashId: 0,
  shuntLocked: false,
  rivals: [],
  standings: [],
};

export default function App() {
  const devTools = useMemo(() => readDevTools(), []);
  const [arenaId, setArenaId] = useState<ArenaId>(() => {
    const initial = readInitialArena();
    setActiveArena(initial);
    return initial;
  });
  const [loadedArenaId, setLoadedArenaId] = useState<ArenaId>(arenaId);
  const trackMeta = useMemo(() => getTrackMetadata(loadedArenaId), [loadedArenaId]);
  const [cameraMode, setCameraMode] = useState<CameraMode>(readInitialCamera);
  const [driverId, setDriverId] = useState<string>(readInitialDriver);
  const [paintByVehicle, setPaintByVehicle] = useState<Record<string, string>>(readInitialPaints);
  const [garageOpen, setGarageOpen] = useState(false);
  const [isPlaying, setIsPlaying] = useState(true);
  const [autoTour, setAutoTour] = useState(false);
  const [progressT, setProgressT] = useState(0.015);
  const [distanceMeters, setDistanceMeters] = useState(0.015 * trackMeta.totalLengthMeters);
  const [scrubTarget, setScrubTarget] = useState<number | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(
    () => typeof window !== 'undefined' && window.innerHeight < 520
  );
  const [resetCounter, setResetCounter] = useState(0);
  const [muted, setMuted] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('aether_circuit_muted') === '1';
    } catch {
      return false;
    }
  });
  const [telemetry, setTelemetry] = useState<DriveTelemetry>(INITIAL_TELEMETRY);
  const [season, setSeason] = useState<SeasonState>(() => loadSeason());
  const [rankingsOpen, setRankingsOpen] = useState(false);
  const finishRecordedRef = useRef(false);
  const [viewportMounted, setViewportMounted] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  const [assetsReady, setAssetsReady] = useState(devTools);
  const [loadProgress, setLoadProgress] = useState(8);
  const [screen, setScreen] = useState<GameScreen>(devTools ? 'viewer' : 'loading');
  const [paused, setPaused] = useState(false);
  const [pauseControlsOpen, setPauseControlsOpen] = useState(false);
  const [hintsSeen, setHintsSeen] = useState(readHintsSeen);
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const pendingRaceAfterLoad = useRef(false);

  const kartName = getRacerMeta(driverId, paintByVehicle[driverId]).name;
  const raceHeld = !devTools && (screen !== 'race' || !sceneReady);
  const showLoading = !devTools && (!sceneReady || !assetsReady || screen === 'loading');
  const showMenu = !devTools && sceneReady && assetsReady && screen === 'menu' && !rankingsOpen;
  const showSetup = !devTools && sceneReady && assetsReady && screen === 'setup' && !rankingsOpen;
  const showRankings = !devTools && sceneReady && assetsReady && rankingsOpen;
  const seasonRows = useMemo(() => rankSeason(season, driverId), [season, driverId]);
  const showRaceUi = cameraMode === 'drive' && (devTools || screen === 'race') && sceneReady;
  const showHints =
    showRaceUi && !hintsSeen && !paused && telemetry.countdownStep !== null && !telemetry.raceFinished;

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setViewportMounted(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia?.('(pointer: coarse)');
    const check = () => setIsTouchDevice(Boolean(mq?.matches) || navigator.maxTouchPoints > 0);
    check();
    mq?.addEventListener?.('change', check);
    return () => mq?.removeEventListener?.('change', check);
  }, []);

  useEffect(() => {
    if (sceneReady) return;
    const timer = window.setInterval(() => {
      setLoadProgress((prev) => Math.min(90, prev + 5));
    }, 180);
    return () => window.clearInterval(timer);
  }, [sceneReady, loadedArenaId]);

  useEffect(() => {
    let active = true;
    preloadUiAssets().then(() => {
      if (active) setAssetsReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!sceneReady || !assetsReady || devTools) return;
    if (screen === 'loading') {
      setScreen(pendingRaceAfterLoad.current ? 'race' : 'menu');
      pendingRaceAfterLoad.current = false;
      setPaused(false);
    }
  }, [sceneReady, assetsReady, screen, devTools]);

  useEffect(() => {
    if (hintsSeen || telemetry.countdownStep !== 0) return;
    setHintsSeen(true);
    try {
      window.localStorage.setItem('aether_circuit_hints_seen', '1');
    } catch {
      // Ignore storage errors
    }
  }, [hintsSeen, telemetry.countdownStep]);

  const loadArenaScene = useCallback((nextArena: ArenaId) => {
    setSceneReady(false);
    setLoadProgress(8);
    setActiveArena(nextArena);
    setLoadedArenaId(nextArena);
    setTelemetry(INITIAL_TELEMETRY);
    setProgressT(0.015);
    setDistanceMeters(0.015 * getTrackMetadata(nextArena).totalLengthMeters);
    setScrubTarget(null);
  }, []);

  const handleSelectArena = useCallback((nextArena: ArenaId) => {
    if (nextArena === arenaId && (!devTools && screen !== 'viewer' || nextArena === loadedArenaId)) {
      return;
    }
    setArenaId(nextArena);
    try {
      window.localStorage.setItem('aether_circuit_arena_id', nextArena);
    } catch {
      // Ignore storage errors
    }
    // In Setup/Menu, keep the selection instant and defer heavy 3D scene rebuild until Race starts
    if (devTools || screen === 'viewer') {
      loadArenaScene(nextArena);
    }
  }, [arenaId, loadedArenaId, devTools, screen, loadArenaScene]);

  const handleSelectDriver = useCallback((id: string) => {
    setDriverId(id);
    try {
      window.localStorage.setItem('aether_circuit_driver_id', id);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleChangePaint = useCallback((vehicleId: string, hex: string) => {
    setPaintByVehicle((prev) => {
      const next = { ...prev, [vehicleId]: hex };
      try {
        window.localStorage.setItem('aether_circuit_vehicle_paints', JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const handleOpenGarage = useCallback(() => setGarageOpen(true), []);
  const handleCloseGarage = useCallback(() => setGarageOpen(false), []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('aether_circuit_muted', next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const handleSceneReady = useCallback(() => {
    setLoadProgress(100);
    setSceneReady(true);
  }, []);

  const handleLoadProgress = useCallback((progress: number) => {
    setLoadProgress((prev) => Math.max(prev, progress));
  }, []);

  const startRace = useCallback(() => {
    setCameraMode('drive');
    setPaused(false);
    setGarageOpen(false);
    setTelemetry(INITIAL_TELEMETRY);
    setRankingsOpen(false);
    finishRecordedRef.current = false;
    setResetCounter((c) => c + 1);
    if (arenaId !== loadedArenaId) {
      pendingRaceAfterLoad.current = true;
      setScreen('loading');
      loadArenaScene(arenaId);
      return;
    }
    if (!sceneReady) {
      pendingRaceAfterLoad.current = true;
      setScreen('loading');
      return;
    }
    setScreen('race');
  }, [arenaId, loadedArenaId, sceneReady, loadArenaScene]);

  const handleQuickRace = useCallback(() => {
    startRace();
  }, [startRace]);

  const handleOpenSetup = useCallback(() => {
    setPaused(false);
    setGarageOpen(false);
    setRankingsOpen(false);
    setScreen(sceneReady ? 'setup' : 'loading');
  }, [sceneReady]);

  const handleBackToMenu = useCallback(() => {
    setPaused(false);
    setGarageOpen(false);
    setRankingsOpen(false);
    setScreen('menu');
  }, []);

  const handleOpenRankings = useCallback(() => {
    setGarageOpen(false);
    setRankingsOpen(true);
  }, []);

  const handleCloseRankings = useCallback(() => {
    setRankingsOpen(false);
  }, []);

  const handlePlayerNameChange = useCallback((name: string) => {
    setSeason((prev) => {
      const next = withPlayerName(prev, name);
      saveSeason(next);
      return next;
    });
  }, []);

  const handleDriveTelemetry = useCallback((next: DriveTelemetry) => {
    setTelemetry(next);
    if (!next.raceFinished) {
      finishRecordedRef.current = false;
      return;
    }
    if (finishRecordedRef.current || next.standings.length === 0) return;
    finishRecordedRef.current = true;
    setSeason((prev) => {
      const results = next.standings.map((row) => ({
          isPlayer: row.isPlayer,
          racerId: row.racerId,
          vehicleId: row.vehicleId,
          position: row.position,
        }));
      const updated = applyRaceToSeason(prev, results, raceResultKey(results, next.totalRaceTimeMs));
      saveSeason(updated);
      return updated;
    });
  }, []);

  const handleRandomArena = useCallback(() => {
    handleSelectArena(pickRandomArena(arenaId));
  }, [arenaId, handleSelectArena]);

  const handleNextTrack = useCallback(() => {
    const next = getNextArena(arenaId);
    pendingRaceAfterLoad.current = true;
    setScreen('loading');
    setPaused(false);
    setArenaId(next);
    try {
      window.localStorage.setItem('aether_circuit_arena_id', next);
    } catch {
      // Ignore storage errors
    }
    loadArenaScene(next);
  }, [arenaId, loadArenaScene]);

  const handlePause = useCallback(() => {
    if (telemetry.raceFinished) return;
    setPaused(true);
  }, [telemetry.raceFinished]);

  const handleResume = useCallback(() => {
    setPaused(false);
    setPauseControlsOpen(false);
  }, []);

  const handlePauseRestart = useCallback(() => {
    setPaused(false);
    setPauseControlsOpen(false);
    setTelemetry(INITIAL_TELEMETRY);
    setRankingsOpen(false);
    finishRecordedRef.current = false;
    setResetCounter((c) => c + 1);
  }, []);

  const handlePauseSetup = useCallback(() => {
    setPaused(false);
    setPauseControlsOpen(false);
    setScreen('setup');
  }, []);

  // Keep short mobile landscape viewports clear by auto-collapsing the dock on resize
  useEffect(() => {
    const onResize = () => {
      if (window.innerHeight < 520) {
        setDockCollapsed(true);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const touchInputRef = useRef<DriveInput>({
    throttle: 0,
    brake: 0,
    steer: 0,
    drift: false,
  });
  const powerUpActionRef = useRef<PowerUpActions | null>(null);

  useEffect(() => {
    document.body.dataset.arena = arenaId;
    document.body.dataset.cameraMode = cameraMode;
    document.body.dataset.driver = driverId;
    document.body.dataset.trackLength = String(Math.round(trackMeta.totalLengthMeters));
    document.body.dataset.screen = showLoading ? 'loading' : screen;
    document.body.dataset.paused = paused ? '1' : '0';
  }, [arenaId, cameraMode, driverId, trackMeta.totalLengthMeters, screen, showLoading, paused]);

  const handleReset = useCallback(() => {
    setResetCounter((c) => c + 1);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const key = e.key.toLowerCase();

      if (showMenu && (key === 'enter' || key === ' ')) {
        e.preventDefault();
        handleQuickRace();
        return;
      }

      if (rankingsOpen && key === 'escape') {
        handleCloseRankings();
        return;
      }

      if (showSetup && key === 'escape') {
        handleBackToMenu();
        return;
      }

      if (showRaceUi && key === 'escape') {
        e.preventDefault();
        if (garageOpen) {
          setGarageOpen(false);
          return;
        }
        if (telemetry.raceFinished) return;
        setPaused((prev) => !prev);
        return;
      }

      if (key === 'g' && (screen === 'race' || screen === 'setup' || screen === 'viewer' || devTools)) {
        setGarageOpen((prev) => !prev);
      } else if (garageOpen) {
        return;
      } else if (key === 'h' && (devTools || screen === 'viewer')) {
        setDockCollapsed((prev) => !prev);
      } else if (key === 'r' && cameraMode === 'drive' && (screen === 'race' || devTools) && !paused) {
        handleReset();
      } else if (key === ' ' && cameraMode === 'flythrough') {
        e.preventDefault();
        setIsPlaying((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    cameraMode,
    garageOpen,
    handleReset,
    handleQuickRace,
    handleBackToMenu,
    handleCloseRankings,
    rankingsOpen,
    showMenu,
    showSetup,
    showRaceUi,
    screen,
    paused,
    devTools,
    telemetry.raceFinished,
  ]);

  useEffect(() => {
    if (!autoTour) return;
    const delayMs = cameraMode === 'flythrough' ? 11000 : 7500;
    const timer = window.setTimeout(() => {
      setCameraMode((current) => {
        const idx = TOUR_ORDER.indexOf(current);
        const next = TOUR_ORDER[(idx + 1) % TOUR_ORDER.length];
        if (next === 'flythrough') {
          setIsPlaying(true);
        }
        return next;
      });
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [autoTour, cameraMode]);

  const handleUserOrbit = useCallback(() => {
    setAutoTour(false);
    setCameraMode('orbit');
  }, []);

  const handleProgress = useCallback((t: number, meters: number) => {
    setProgressT(t);
    setDistanceMeters(meters);
  }, []);

  const handleScrub = useCallback(
    (t: number) => {
      setProgressT(t);
      setDistanceMeters(t * trackMeta.totalLengthMeters);
      setScrubTarget(t);
    },
    [trackMeta.totalLengthMeters]
  );

  const handleScrubConsumed = useCallback(() => {
    setScrubTarget(null);
  }, []);

  const handleCameraModeChange = useCallback((mode: CameraMode) => {
    setAutoTour(false);
    setCameraMode(mode);
    if (mode === 'flythrough') {
      setIsPlaying(true);
    }
  }, []);

  const handleToggleAutoTour = useCallback(() => {
    setAutoTour((prev) => {
      const next = !prev;
      if (next) {
        setIsPlaying(true);
      }
      return next;
    });
  }, []);

  const handleTogglePlay = useCallback(() => setIsPlaying((p) => !p), []);
  const handleToggleCollapsed = useCallback(() => setDockCollapsed((c) => !c), []);

  const kmLabel = (trackMeta.totalLengthMeters / 1000).toFixed(2);
  const elevLabel = Math.round(trackMeta.elevationSpanMeters);
  const showViewerChrome = devTools || screen === 'viewer';

  const renderSuspended = !devTools && sceneReady && (screen === 'menu' || screen === 'setup' || rankingsOpen || garageOpen);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#090d1e]">
      {viewportMounted && (
        <SkyTrackViewport
          key={loadedArenaId}
          arenaId={loadedArenaId}
          cameraMode={cameraMode}
          driverId={driverId}
          paintColor={paintByVehicle[driverId]}
          garageOpen={garageOpen}
          raceHeld={raceHeld}
          paused={paused}
          renderSuspended={renderSuspended}
          isPlaying={isPlaying}
          scrubTarget={scrubTarget}
          touchInputRef={touchInputRef}
          powerUpActionRef={powerUpActionRef}
          resetCounter={resetCounter}
          muted={muted}
          onUserOrbit={handleUserOrbit}
          onProgress={handleProgress}
          onDriveTelemetry={handleDriveTelemetry}
          onScrubConsumed={handleScrubConsumed}
          onReady={handleSceneReady}
          onLoadProgress={handleLoadProgress}
        />
      )}

      {showViewerChrome && (
        <header className="pointer-events-none fixed left-4 top-4 z-10 max-w-sm pl-[env(safe-area-inset-left,0px)] sm:left-6 sm:top-5">
          <h1 className="hud-text-shadow font-display text-xl font-bold tracking-wide text-white sm:text-3xl">
            {getArenaDisplayName(arenaId)}
          </h1>
          <p className="hud-text-shadow mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-100/95 sm:gap-2 sm:text-xs">
            <span className="font-mono-tabular">{kmLabel} km</span>
            <span aria-hidden="true">·</span>
            <span>{getArenaDisplayName(arenaId)}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">{elevLabel}m elevation</span>
          </p>
        </header>
      )}

      {showRaceUi && !showViewerChrome && (
        <header className="pointer-events-none fixed left-4 top-4 z-10 max-w-sm pl-[env(safe-area-inset-left,0px)] sm:left-6 sm:top-5">
          <h1 className="hud-text-shadow font-display text-lg font-bold tracking-wide text-white sm:text-2xl">
            {getArenaDisplayName(arenaId)}
          </h1>
        </header>
      )}

      {showViewerChrome && cameraMode !== 'drive' && (
        <p className="hud-text-shadow pointer-events-none fixed right-6 top-6 z-10 hidden text-[11px] font-medium text-slate-100/85 sm:block">
          Drag to orbit · Scroll to zoom · G garage · H to hide HUD
        </p>
      )}

      {showRaceUi && (
        <DriveHud
          arenaId={arenaId}
          telemetry={telemetry}
          driverId={driverId}
          paintColor={paintByVehicle[driverId]}
          muted={muted}
          paused={paused}
          touchInputRef={touchInputRef}
          powerUpActionRef={powerUpActionRef}
          onOpenGarage={handleOpenGarage}
          onToggleMute={handleToggleMute}
          onReset={handleReset}
          onPause={handlePause}
          onNextTrack={handleNextTrack}
          onOpenSetup={handleOpenSetup}
          onOpenRankings={handleOpenRankings}
          playerName={season.playerName}
          seasonRows={seasonRows}
          rankingsOpen={rankingsOpen}
        />
      )}

      {showHints && <ControlHints isTouchDevice={isTouchDevice} />}

      {showViewerChrome && (
        <ControlDock
          arenaId={arenaId}
          cameraMode={cameraMode}
          isPlaying={isPlaying}
          autoTour={autoTour}
          progressT={progressT}
          distanceMeters={distanceMeters}
          totalLengthMeters={trackMeta.totalLengthMeters}
          collapsed={dockCollapsed}
          onArenaChange={handleSelectArena}
          onCameraModeChange={handleCameraModeChange}
          onTogglePlay={handleTogglePlay}
          onToggleAutoTour={handleToggleAutoTour}
          onOpenGarage={handleOpenGarage}
          onScrub={handleScrub}
          onToggleCollapsed={handleToggleCollapsed}
        />
      )}

      {showMenu && (
        <MainMenu
          trackName={getArenaDisplayName(arenaId)}
          kartName={kartName}
          muted={muted}
          onQuickRace={handleQuickRace}
          onSetup={handleOpenSetup}
          onRankings={handleOpenRankings}
          onToggleMute={handleToggleMute}
        />
      )}

      {showRankings && (
        <RankingsScreen
          rows={seasonRows}
          playerName={season.playerName}
          onPlayerNameChange={handlePlayerNameChange}
          onBack={handleCloseRankings}
        />
      )}

      {showSetup && (
        <SetupScreen
          arenaId={arenaId}
          kartName={kartName}
          onSelectArena={handleSelectArena}
          onRandomArena={handleRandomArena}
          onOpenGarage={handleOpenGarage}
          onRace={startRace}
          onBack={handleBackToMenu}
        />
      )}

      {paused && showRaceUi && !garageOpen && !telemetry.raceFinished && (
        <PauseMenu
          muted={muted}
          showControls={pauseControlsOpen}
          onResume={handleResume}
          onRestart={handlePauseRestart}
          onSetup={handlePauseSetup}
          onToggleMute={handleToggleMute}
          onToggleControls={() => setPauseControlsOpen((prev) => !prev)}
        />
      )}

      {garageOpen && (
        <GarageModal
          equippedId={driverId}
          paintByVehicle={paintByVehicle}
          onChangePaint={handleChangePaint}
          onEquip={handleSelectDriver}
          onClose={handleCloseGarage}
          inRace={screen === 'race' || screen === 'viewer'}
        />
      )}

      {showLoading && (
        <LoadingScreen
          progress={loadProgress}
          label={sceneReady ? 'Opening the menu' : `Building ${getArenaDisplayName(loadedArenaId)}`}
        />
      )}

      <LandscapeGuard />
    </main>
  );
}
