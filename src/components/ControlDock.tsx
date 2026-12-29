import { ChevronDown, ChevronUp, Grid3x3, Moon, Sun, Cloud, Camera } from 'lucide-react';
import { CAMERA_PRESETS, type CameraPresetId } from '../scene/CircuitViewer';
import type { LightingMood } from '../scene/lighting';

interface ControlDockProps {
  activePreset: CameraPresetId;
  mood: LightingMood;
  wireframe: boolean;
  collapsed: boolean;
  onSelectPreset: (id: CameraPresetId) => void;
  onSelectMood: (mood: LightingMood) => void;
  onToggleWireframe: () => void;
  onToggleCollapse: () => void;
}

const MOOD_OPTIONS: { id: LightingMood; label: string; icon: typeof Sun }[] = [
  { id: 'golden', label: 'Golden', icon: Sun },
  { id: 'overcast', label: 'Overcast', icon: Cloud },
  { id: 'dusk', label: 'Dusk', icon: Moon },
];

export function ControlDock({
  activePreset,
  mood,
  wireframe,
  collapsed,
  onSelectPreset,
  onSelectMood,
  onToggleWireframe,
  onToggleCollapse,
}: ControlDockProps) {
  return (
    <div
      className="fixed bottom-4 left-1/2 z-20 flex flex-col items-center pointer-events-none"
      style={{
        transform: collapsed
          ? 'translate(-50%, calc(100% - 36px))'
          : 'translate(-50%, 0)',
        transition: 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
        maxWidth: 'min(1080px, 95vw)',
      }}
    >
      <button
        type="button"
        onClick={onToggleCollapse}
        aria-expanded={!collapsed}
        aria-label={collapsed ? 'Show controls' : 'Hide controls'}
        className="pointer-events-auto mb-1.5 flex items-center gap-1.5 rounded-t-md border border-b-0 border-white/15 bg-[#101318]/90 px-3 py-1.5 text-[11px] font-medium tracking-wider uppercase text-zinc-300 transition-colors hover:bg-[#1a1f27] hover:text-white cursor-pointer"
      >
        {collapsed ? (
          <>
            <ChevronUp className="h-3.5 w-3.5" />
            <span>Controls</span>
          </>
        ) : (
          <>
            <ChevronDown className="h-3.5 w-3.5" />
            <span>Hide Controls</span>
          </>
        )}
      </button>

      <nav
        aria-label="Scene inspection controls"
        className="pointer-events-auto flex flex-wrap md:flex-nowrap items-center justify-center gap-x-2.5 gap-y-2 rounded-lg border border-white/15 bg-[#0e1116]/90 px-3 py-2 shadow-2xl whitespace-nowrap"
      >
        {/* Camera presets */}
        <div className="flex flex-wrap md:flex-nowrap items-center gap-1" role="group" aria-label="Camera views">
          <Camera className="mr-1 h-3.5 w-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
          {CAMERA_PRESETS.map((preset) => {
            const isActive = activePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => onSelectPreset(preset.id)}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#d94b38] text-white'
                    : 'text-zinc-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <span className="hidden h-5 w-px bg-white/15 sm:inline-block" aria-hidden="true" />

        {/* Lighting mood */}
        <div className="flex items-center gap-1" role="group" aria-label="Lighting mood">
          {MOOD_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const isActive = mood === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={isActive}
                aria-label={`Set lighting to ${opt.label}`}
                onClick={() => onSelectMood(opt.id)}
                className={`flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-zinc-100 text-zinc-900'
                    : 'text-zinc-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        <span className="hidden h-5 w-px bg-white/15 sm:inline-block" aria-hidden="true" />

        {/* Wireframe mesh inspection toggle */}
        <button
          type="button"
          aria-pressed={wireframe}
          aria-label="Toggle wireframe mesh view"
          onClick={onToggleWireframe}
          className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
            wireframe
              ? 'bg-amber-400/90 text-zinc-950'
              : 'text-zinc-300 hover:bg-white/10 hover:text-white'
          }`}
        >
          <Grid3x3 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Wire</span>
        </button>
      </nav>
    </div>
  );
}
