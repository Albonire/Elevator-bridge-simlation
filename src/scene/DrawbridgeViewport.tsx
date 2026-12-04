import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  applyFirstPersonLookDelta,
  createInitialFirstPersonState,
  createInitialSimulationState,
  stepBridgeSimulation,
  stepFirstPersonPlayer,
  type BridgePhase,
  type CameraMode,
  type FirstPersonInput,
  type TrafficEventEntry,
} from '../sim/bridgePhysics';
import { BridgeAudioEngine } from './audioEngine';
import { buildDrawbridgeAssembly } from './bridgeGeometry';
import { buildWorldEnsemble } from './environmentAndTraffic';
import { applyDepthBoundaryFogToObject } from './fogPipeline';
import { BRIDGE_FOG_CONFIG } from '../sim/lodSystem';
import { createBridgeMaterials } from './textures';

export interface TelemetrySnapshot {
  angleDeg: number;
  openPercent: number;
  tensionKN: number;
  elasticStretchMm: number;
  phase: BridgePhase;
  barrierProgress: number;
  eventLog: TrafficEventEntry[];
}

export interface DrawbridgeViewportProps {
  targetOpen: number;
  cameraMode: CameraMode;
  audioEnabled: boolean;
  fpTouchMoveRef: React.MutableRefObject<FirstPersonInput>;
  onTelemetry: (snapshot: TelemetrySnapshot) => void;
}

const ORBIT_PRESET_POS = new THREE.Vector3(-26.5, 16.2, 30.5);
const ORBIT_PRESET_TARGET = new THREE.Vector3(0, 7.2, 0);

// Close-up framing of the West portal tower winch, meshing gears, brake disc, vertical & diagonal cables, and top grooved sheave
const MECHANISM_PRESET_POS = new THREE.Vector3(-21.2, 11.2, 13.5);
const MECHANISM_PRESET_TARGET = new THREE.Vector3(-12.8, 9.4, 3.9);

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function DrawbridgeViewport({
  targetOpen,
  cameraMode,
  audioEnabled,
  fpTouchMoveRef,
  onTelemetry,
}: DrawbridgeViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [webglUnsupported, setWebglUnsupported] = useState(false);

  const targetOpenRef = useRef(targetOpen);
  const cameraModeRef = useRef(cameraMode);
  const audioEnabledRef = useRef(audioEnabled);
  const onTelemetryRef = useRef(onTelemetry);
  const cameraTransitionRef = useRef<{
    active: boolean;
    desiredPos: THREE.Vector3;
    desiredTarget: THREE.Vector3;
  }>({
    active: false,
    desiredPos: ORBIT_PRESET_POS.clone(),
    desiredTarget: ORBIT_PRESET_TARGET.clone(),
  });

  useEffect(() => {
    targetOpenRef.current = targetOpen;
  }, [targetOpen]);

  useEffect(() => {
    onTelemetryRef.current = onTelemetry;
  }, [onTelemetry]);

  const audioEngineRef = useRef<BridgeAudioEngine | null>(null);
  useEffect(() => {
    audioEnabledRef.current = audioEnabled;
    audioEngineRef.current?.setEnabled(audioEnabled);
  }, [audioEnabled]);

  useEffect(() => {
    const prev = cameraModeRef.current;
    cameraModeRef.current = cameraMode;
    if (prev !== cameraMode) {
      if (cameraMode === 'orbit') {
        cameraTransitionRef.current = {
          active: true,
          desiredPos: ORBIT_PRESET_POS.clone(),
          desiredTarget: ORBIT_PRESET_TARGET.clone(),
        };
      } else if (cameraMode === 'mechanism') {
        cameraTransitionRef.current = {
          active: true,
          desiredPos: MECHANISM_PRESET_POS.clone(),
          desiredTarget: MECHANISM_PRESET_TARGET.clone(),
        };
      } else {
        cameraTransitionRef.current.active = false;
      }
    }
  }, [cameraMode]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: false,
          powerPreference: 'default',
        });
      } catch {
        setWebglUnsupported(true);
        return;
      }
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight,
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    container.appendChild(canvas);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();

    // Studio PBR Environment Map with safe fallback for restricted/older GPU drivers
    let envRT: THREE.WebGLRenderTarget | null = null;
    try {
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      envRT = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
      scene.environment = envRT.texture;
      pmremGenerator.dispose();
    } catch {
      envRT = null;
    }

    const camera = new THREE.PerspectiveCamera(
      46,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.15,
      240,
    );
    camera.position.copy(ORBIT_PRESET_POS);

    const controls = new OrbitControls(camera, canvas);
    controls.target.copy(ORBIT_PRESET_TARGET);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.065;
    controls.maxPolarAngle = Math.PI * 0.485;
    controls.minDistance = 5.0;
    controls.maxDistance = 56;
    controls.update();

    const onOrbitStart = () => {
      cameraTransitionRef.current.active = false;
    };
    controls.addEventListener('start', onOrbitStart);

    // Initialize simulation, PBR textures, drawbridge, sunlit world, traffic & audio
    const simState = createInitialSimulationState();
    const fpState = createInitialFirstPersonState();
    const materials = createBridgeMaterials(renderer, isSoftwareGl);
    const drawbridge = buildDrawbridgeAssembly(materials);
    const flatMaterials = new Set<THREE.Material>([
      materials.asphaltRoad,
      materials.asphaltApproach,
      materials.grassTerrain,
      materials.contactShadowMat,
    ]);
    applyDepthBoundaryFogToObject(drawbridge.root, BRIDGE_FOG_CONFIG, flatMaterials, 0.72);
    scene.add(drawbridge.root);

    const world = buildWorldEnsemble(scene, renderer, materials, simState.vehicles, isSoftwareGl);
    scene.add(world.environmentGroup);
    world.updateTreesLod(camera.position, true);

    const audioEngine = new BridgeAudioEngine();
    audioEngineRef.current = audioEngine;

    if (!isSoftwareGl) {
      try {
        renderer.compile(scene, camera);
      } catch {
        // Fallback: allow lazy shader compilation on first frame
      }
    }

    const keys: Record<string, boolean> = {};
    const onKeyDown = (e: KeyboardEvent) => {
      keys[e.code] = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys[e.code] = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    let fpDragging = false;
    let lastPtrX = 0;
    let lastPtrY = 0;

    const onPointerDown = (e: PointerEvent) => {
      if (cameraModeRef.current !== 'firstPerson') return;
      fpDragging = true;
      lastPtrX = e.clientX;
      lastPtrY = e.clientY;
      canvas.setPointerCapture?.(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (cameraModeRef.current !== 'firstPerson' || !fpDragging) return;
      const dx = e.clientX - lastPtrX;
      const dy = e.clientY - lastPtrY;
      lastPtrX = e.clientX;
      lastPtrY = e.clientY;

      applyFirstPersonLookDelta(fpState, dx, dy);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!fpDragging) return;
      fpDragging = false;
      canvas.releasePointerCapture?.(e.pointerId);
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    const _fpLookTarget = new THREE.Vector3();
    const _fpGoalPos = new THREE.Vector3();
    let lastFrameMs = performance.now();
    let lastHudEmitMs = 0;
    let lastEventId = -1;
    let disposed = false;
    let frameId = 0;

    // Software WebGL GPU-fence pacing per Three.js skill (prevents headless Chromium stalls)
    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
          if (status === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    }

    function tick() {
      if (disposed) return;

      const nowMs = performance.now();
      const frameElapsed = Math.min(0.35, Math.max(0.004, (nowMs - lastFrameMs) / 1000));
      lastFrameMs = nowMs;

      // 1. Fixed-substep physics simulation for accurate 1:1 real-time motion across GPUs & SwiftShader
      simState.targetOpen = targetOpenRef.current;
      const subStep = 0.025;
      let remaining = frameElapsed;
      while (remaining > 0.0001) {
        const stepDt = Math.min(subStep, remaining);
        stepBridgeSimulation(simState, stepDt);
        remaining -= stepDt;
      }

      // 2. Camera controller first so LOD evaluation uses exact current camera position
      const mode = cameraModeRef.current;
      if (mode === 'firstPerson') {
        controls.enabled = false;
        const touchInput = fpTouchMoveRef.current;
        const kbFwd =
          (keys['KeyW'] || keys['ArrowUp'] ? 1 : 0) - (keys['KeyS'] || keys['ArrowDown'] ? 1 : 0);
        const kbStrafe =
          (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0) - (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0);

        stepFirstPersonPlayer(
          fpState,
          {
            forward: THREE.MathUtils.clamp(kbFwd + touchInput.forward, -1, 1),
            strafe: THREE.MathUtils.clamp(kbStrafe + touchInput.strafe, -1, 1),
            sprint: Boolean(keys['ShiftLeft'] || keys['ShiftRight']),
          },
          simState.angleRad,
          frameElapsed,
        );

        _fpGoalPos.set(fpState.x, fpState.y, fpState.z);
        const dampAlpha = 1 - Math.exp(-10.0 * frameElapsed);
        camera.position.lerp(_fpGoalPos, dampAlpha);

        const cosP = Math.cos(fpState.pitch);
        _fpLookTarget.set(
          camera.position.x + Math.cos(fpState.yaw) * cosP,
          camera.position.y + Math.sin(fpState.pitch),
          camera.position.z + Math.sin(fpState.yaw) * cosP,
        );
        camera.lookAt(_fpLookTarget);
      } else {
        controls.enabled = true;
        const tr = cameraTransitionRef.current;
        if (tr.active) {
          const dampAlpha = 1 - Math.exp(-6.0 * frameElapsed);
          camera.position.lerp(tr.desiredPos, dampAlpha);
          controls.target.lerp(tr.desiredTarget, dampAlpha);
          if (
            camera.position.distanceToSquared(tr.desiredPos) < 0.015 &&
            controls.target.distanceToSquared(tr.desiredTarget) < 0.015
          ) {
            camera.position.copy(tr.desiredPos);
            controls.target.copy(tr.desiredTarget);
            tr.active = false;
          }
        }
        controls.update();
      }

      // 3. Sync drawbridge assembly, LOD vehicles & trees, cargo ship, and river surface
      drawbridge.updateFromState(simState);
      world.updateVehicles(simState.vehicles, camera.position);
      world.updateTreesLod(camera.position);
      world.updateBoat(simState.boat, simState.elapsedTime);
      world.updateWater(simState.elapsedTime);

      // 4. Procedural mechanical & river ambience audio
      audioEngine.update(
        Math.abs(simState.angularVelocity),
        simState.warningActive,
        simState.warningClock,
      );

      // 5. Render scene
      renderer.render(scene, camera);

      // 6. Expose non-UI perf/LOD verification hook and throttled HUD telemetry
      const latestEventId = simState.eventLog[0]?.id ?? -1;
      if (nowMs - lastHudEmitMs >= 100 || latestEventId !== lastEventId) {
        lastHudEmitMs = nowMs;
        lastEventId = latestEventId;
        (window as unknown as Record<string, unknown>).__BRIDGE_PERF_STATS__ = {
          drawCalls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
          geometries: renderer.info.memory.geometries,
          textures: renderer.info.memory.textures,
          lod: world.getLodStats(),
          fpYaw: Number(fpState.yaw.toFixed(4)),
          fpPos: [Number(fpState.x.toFixed(2)), Number(fpState.z.toFixed(2))],
        };
        const angleDeg = (simState.angleRad * 180) / Math.PI;
        onTelemetryRef.current({
          angleDeg,
          openPercent: Math.round((simState.angleRad / ((72 * Math.PI) / 180)) * 100),
          tensionKN: Math.round(simState.westCable.tensionKN),
          elasticStretchMm: Number(simState.westCable.elasticStretchMm.toFixed(1)),
          phase: simState.phase,
          barrierProgress: simState.barrierProgress,
          eventLog: simState.eventLog.slice(0, 8),
        });
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = window.requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      controls.removeEventListener('start', onOrbitStart);
      controls.dispose();
      audioEngine.dispose();
      audioEngineRef.current = null;
      world.dispose();
      materials.dispose();
      envRT?.dispose();
      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, [fpTouchMoveRef]);

  return (
    <div className="relative w-full h-full bg-[#d9eefb]">
      <div
        ref={mountRef}
        data-testid="drawbridge-canvas-container"
        className="w-full h-full touch-none"
        style={{ cursor: cameraMode === 'firstPerson' ? 'grab' : 'default' }}
      />
      {(contextLost || webglUnsupported) && (
        <div
          role="alert"
          className="absolute inset-0 z-30 flex items-center justify-center bg-[#f4f2ec] text-[#171a20] p-6 text-center"
        >
          <p className="text-sm font-medium max-w-md">
            {webglUnsupported
              ? 'Tu navegador no tiene WebGL activado. Habilita la aceleración por hardware o prueba con un navegador compatible con WebGL.'
              : 'El contexto WebGL se ha suspendido temporalmente. Restaurando vista 3D...'}
          </p>
        </div>
      )}
    </div>
  );
}
