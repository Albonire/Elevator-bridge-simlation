import type { MutableRefObject } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Cog,
  Compass,
  Footprints,
  Ship,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { CameraMode, FirstPersonInput } from '../sim/bridgePhysics';
import type { TelemetrySnapshot } from '../scene/DrawbridgeViewport';

export interface MinimalHudProps {
  targetOpen: number;
  onTargetOpenChange: (next: number) => void;
  cameraMode: CameraMode;
  onCameraModeChange: (next: CameraMode) => void;
  audioEnabled: boolean;
  onToggleAudio: () => void;
  dockCollapsed: boolean;
  onToggleDock: () => void;
  telemetry: TelemetrySnapshot;
  fpTouchMoveRef: MutableRefObject<FirstPersonInput>;
}

const CAMERA_OPTIONS: Array<{ id: CameraMode; label: string; icon: typeof Compass }> = [
  { id: 'orbit', label: 'Orbital', icon: Compass },
  { id: 'mechanism', label: 'Mecanismo', icon: Cog },
  { id: 'firstPerson', label: '1ª Persona', icon: Footprints },
];

const DEGREE_TICKS = ['0°', '18°', '36°', '54°', '72°'];

export function MinimalHud({
  targetOpen,
  onTargetOpenChange,
  cameraMode,
  onCameraModeChange,
  audioEnabled,
  onToggleAudio,
  dockCollapsed,
  onToggleDock,
  telemetry,
  fpTouchMoveRef,
}: MinimalHudProps) {
  const sliderPct = Math.round(targetOpen * 100);

  const setFpAxis = (axis: 'forward' | 'strafe', value: number) => {
    fpTouchMoveRef.current[axis] = value;
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-end">
      {/* Bottom Area: First-Person Walk Pad (Cleanly above console on mobile, bottom-right on desktop) + Manual Elevation Console */}
      <div className="relative flex flex-col items-center px-2 sm:px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-4">
        {cameraMode === 'firstPerson' && (
          <div
            className={`pointer-events-auto fixed right-2.5 sm:right-5 z-20 flex flex-col items-end gap-1.5 transition-all duration-200 ${
              dockCollapsed
                ? 'bottom-[max(3.4rem,calc(env(safe-area-inset-bottom)+2.75rem))] sm:bottom-5'
                : 'bottom-[max(11.2rem,calc(env(safe-area-inset-bottom)+10.5rem))] sm:bottom-5'
            }`}
            aria-label="Controles de movimiento en primera persona"
          >
            <div
              className="border border-[#171a20]/20 px-2.5 py-1 text-[11px] font-medium text-[#2c3340] whitespace-nowrap"
              style={{
                backgroundColor: 'rgba(245, 243, 237, 0.94)',
                borderRadius: '3px',
              }}
            >
              <span className="hidden sm:inline">WASD caminar · </span>
              <span>Arrastra para mirar</span>
            </div>
            <div
              className="grid grid-cols-3 gap-1 border border-[#171a20]/20 p-1.5"
              style={{
                backgroundColor: 'rgba(245, 243, 237, 0.94)',
                borderRadius: '3px',
              }}
            >
              <span />
              <button
                type="button"
                aria-label="Avanzar"
                onPointerDown={() => setFpAxis('forward', 1)}
                onPointerUp={() => setFpAxis('forward', 0)}
                onPointerLeave={() => setFpAxis('forward', 0)}
                onPointerCancel={() => setFpAxis('forward', 0)}
                className="flex h-10 w-10 sm:h-9 sm:w-9 touch-none select-none items-center justify-center border border-[#171a20]/18 bg-white text-[#171a20] hover:bg-[#171a20] hover:text-[#f5f3ed] active:bg-[#c84619] active:text-white transition-colors"
                style={{ borderRadius: '2px' }}
              >
                <ArrowUp className="h-4 w-4" />
              </button>
              <span />
              <button
                type="button"
                aria-label="Izquierda"
                onPointerDown={() => setFpAxis('strafe', -1)}
                onPointerUp={() => setFpAxis('strafe', 0)}
                onPointerLeave={() => setFpAxis('strafe', 0)}
                onPointerCancel={() => setFpAxis('strafe', 0)}
                className="flex h-10 w-10 sm:h-9 sm:w-9 touch-none select-none items-center justify-center border border-[#171a20]/18 bg-white text-[#171a20] hover:bg-[#171a20] hover:text-[#f5f3ed] active:bg-[#c84619] active:text-white transition-colors"
                style={{ borderRadius: '2px' }}
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Retroceder"
                onPointerDown={() => setFpAxis('forward', -1)}
                onPointerUp={() => setFpAxis('forward', 0)}
                onPointerLeave={() => setFpAxis('forward', 0)}
                onPointerCancel={() => setFpAxis('forward', 0)}
                className="flex h-10 w-10 sm:h-9 sm:w-9 touch-none select-none items-center justify-center border border-[#171a20]/18 bg-white text-[#171a20] hover:bg-[#171a20] hover:text-[#f5f3ed] active:bg-[#c84619] active:text-white transition-colors"
                style={{ borderRadius: '2px' }}
              >
                <ArrowDown className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Derecha"
                onPointerDown={() => setFpAxis('strafe', 1)}
                onPointerUp={() => setFpAxis('strafe', 0)}
                onPointerLeave={() => setFpAxis('strafe', 0)}
                onPointerCancel={() => setFpAxis('strafe', 0)}
                className="flex h-10 w-10 sm:h-9 sm:w-9 touch-none select-none items-center justify-center border border-[#171a20]/18 bg-white text-[#171a20] hover:bg-[#171a20] hover:text-[#f5f3ed] active:bg-[#c84619] active:text-white transition-colors"
                style={{ borderRadius: '2px' }}
              >
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Maritime Safety Interlock Notice (appears only while closing is paused for passing ship) */}
        {telemetry.boatInterlockActive && (
          <div
            role="status"
            aria-live="polite"
            data-testid="maritime-interlock-alert"
            className="pointer-events-none mb-1.5 inline-flex items-center gap-1.5 border border-[#b45309]/45 px-2.5 py-1 text-[11px] font-semibold tracking-[0.02em] text-[#78350f] shadow-sm max-w-[calc(100vw-1rem)]"
            style={{
              backgroundColor: 'rgba(254, 243, 199, 0.96)',
              borderRadius: '3px',
            }}
          >
            <Ship className="h-3.5 w-3.5 text-[#c84619] shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Enclavamiento fluvial · </span>
            <span>Esperando paso del barco</span>
          </div>
        )}

        {/* Drawer Collapse / Expand Handle */}
        <button
          type="button"
          onClick={onToggleDock}
          aria-expanded={!dockCollapsed}
          aria-label={dockCollapsed ? 'Mostrar controles' : 'Ocultar controles'}
          className="pointer-events-auto mb-1 inline-flex items-center gap-1.5 border border-[#171a20]/20 px-3 py-1 text-[11px] font-semibold tracking-[0.04em] uppercase text-[#171a20] hover:bg-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#c84619]"
          style={{
            backgroundColor: 'rgba(245, 243, 237, 0.94)',
            borderRadius: '3px',
          }}
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="h-3.5 w-3.5 text-[#c84619]" />
              <span>Controles</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5 text-[#545d6b]" />
              <span>Ocultar</span>
            </>
          )}
        </button>

        {/* Main Tactile Elevation Console — Swiss Industrial Instrument */}
        <section
          aria-label="Panel de control del puente elevadizo"
          className={`pointer-events-auto w-full max-w-[min(660px,calc(100vw-1rem))] transition-all duration-200 ease-out ${
            dockCollapsed
              ? 'translate-y-4 opacity-0 pointer-events-none h-0 overflow-hidden py-0 border-0'
              : 'translate-y-0 opacity-100 border border-[#171a20]/22 px-2.5 sm:px-3.5 py-2 sm:py-2.5'
          }`}
          style={{
            backgroundColor: 'rgba(245, 243, 237, 0.95)',
            borderRadius: '3px',
          }}
        >
          {/* Row 1: Manual Elevation Tactile Linear Fader + Direct Close / Open Detents */}
          <div className="flex items-center gap-1.5 sm:gap-2.5">
            <button
              type="button"
              onClick={() => onTargetOpenChange(0)}
              className={`h-10 px-2.5 sm:px-3.5 text-[11px] sm:text-xs font-semibold tracking-[0.03em] uppercase border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#c84619] ${
                sliderPct <= 2
                  ? 'bg-[#171a20] text-[#f5f3ed] border-[#171a20]'
                  : 'bg-white text-[#171a20] border-[#171a20]/22 hover:border-[#171a20]'
              }`}
              style={{ borderRadius: '2px' }}
            >
              Cerrar
            </button>

            <div className="flex-1 min-w-0 flex flex-col">
              <div className="flex items-baseline justify-between text-[11px] mb-0.5">
                <label
                  htmlFor="bridge-elevation-slider"
                  className="font-semibold tracking-[0.04em] uppercase text-[#434b57] whitespace-nowrap"
                >
                  Elevación
                </label>
                <span
                  data-testid="bridge-telemetry"
                  className="font-mono-tabular font-semibold text-[#171a20] whitespace-nowrap"
                >
                  {sliderPct}% · {telemetry.angleDeg.toFixed(0)}°
                </span>
              </div>

              <input
                id="bridge-elevation-slider"
                type="range"
                min={0}
                max={100}
                step={1}
                value={sliderPct}
                aria-label="Control manual de elevación"
                onChange={(e) => onTargetOpenChange(Number(e.target.value) / 100)}
                className="bridge-slider"
                style={{ '--slider-fill': `${sliderPct}%` } as React.CSSProperties}
              />

              {/* Engraved architectural degree scale ticks */}
              <div
                aria-hidden="true"
                className="flex items-center justify-between -mt-1.5 px-0.5 text-[9px] font-mono-tabular text-[#67707e]"
              >
                {DEGREE_TICKS.map((tick) => (
                  <span key={tick}>{tick}</span>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onTargetOpenChange(1)}
              className={`h-10 px-2.5 sm:px-3.5 text-[11px] sm:text-xs font-semibold tracking-[0.03em] uppercase border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#c84619] ${
                sliderPct >= 98
                  ? 'bg-[#c84619] text-white border-[#c84619]'
                  : 'bg-white text-[#c84619] border-[#c84619]/50 hover:bg-[#c84619] hover:text-white'
              }`}
              style={{ borderRadius: '2px' }}
            >
              Abrir
            </button>
          </div>

          {/* Row 2: Camera Perspective Tabs + Audio Toggle */}
          <div className="mt-2 pt-2 border-t border-[#171a20]/12 flex items-center justify-between gap-1.5 sm:gap-2">
            <div
              role="group"
              aria-label="Modo de cámara"
              className="flex flex-1 sm:flex-none items-center border border-[#171a20]/18 divide-x divide-[#171a20]/18 bg-white/80 min-w-0"
              style={{ borderRadius: '2px' }}
            >
              {CAMERA_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = cameraMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onCameraModeChange(opt.id)}
                    className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1 sm:gap-1.5 h-9 sm:h-8 px-1.5 sm:px-3 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#c84619] ${
                      active
                        ? 'bg-[#171a20] text-[#f5f3ed]'
                        : 'text-[#39414d] hover:bg-[#171a20]/[0.06] hover:text-[#171a20]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onToggleAudio}
              aria-pressed={audioEnabled}
              aria-label={audioEnabled ? 'Silenciar sonido' : 'Activar sonido'}
              className={`inline-flex h-9 sm:h-8 px-2.5 items-center justify-center gap-1.5 border text-[11px] font-semibold transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-[#c84619] ${
                audioEnabled
                  ? 'bg-[#1f5fa6] border-[#1f5fa6] text-white'
                  : 'bg-white/80 border-[#171a20]/18 text-[#39414d] hover:text-[#171a20] hover:bg-white'
              }`}
              style={{ borderRadius: '2px' }}
            >
              {audioEnabled ? (
                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">{audioEnabled ? 'Audio' : 'Silencio'}</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
