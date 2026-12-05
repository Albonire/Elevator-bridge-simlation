import { useCallback, useEffect, useRef, useState } from 'react';
import { MinimalHud } from './components/MinimalHud';
import { DrawbridgeViewport, type TelemetrySnapshot } from './scene/DrawbridgeViewport';
import type { CameraMode, FirstPersonInput } from './sim/bridgePhysics';

export default function App() {
  const [targetOpen, setTargetOpen] = useState(0);
  const [cameraMode, setCameraMode] = useState<CameraMode>('orbit');
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>({
    angleDeg: 0,
    openPercent: 0,
    tensionKN: 166,
    elasticStretchMm: 6.1,
    phase: 'closed',
    barrierProgress: 0,
    boatInterlockActive: false,
    eventLog: [],
  });

  const fpTouchMoveRef = useRef<FirstPersonInput>({ forward: 0, strafe: 0 });

  const handleTelemetry = useCallback((snapshot: TelemetrySnapshot) => {
    setTelemetry(snapshot);
  }, []);

  // Keyboard shortcut: 'H' toggles Cinema / Zen HUD visibility
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <main
      className="relative w-screen h-[100dvh] overflow-hidden bg-[#d9eefb]"
      data-camera={cameraMode}
      data-phase={telemetry.phase}
    >
      <DrawbridgeViewport
        targetOpen={targetOpen}
        cameraMode={cameraMode}
        audioEnabled={audioEnabled}
        fpTouchMoveRef={fpTouchMoveRef}
        onTelemetry={handleTelemetry}
      />

      <MinimalHud
        targetOpen={targetOpen}
        onTargetOpenChange={setTargetOpen}
        cameraMode={cameraMode}
        onCameraModeChange={setCameraMode}
        audioEnabled={audioEnabled}
        onToggleAudio={() => setAudioEnabled((prev) => !prev)}
        dockCollapsed={dockCollapsed}
        onToggleDock={() => setDockCollapsed((prev) => !prev)}
        telemetry={telemetry}
        fpTouchMoveRef={fpTouchMoveRef}
      />
    </main>
  );
}
