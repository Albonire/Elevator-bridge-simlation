/**
 * Pure Level-of-Detail (LOD) tier solver and hybrid depth/world-boundary fog math.
 * Zero Three.js dependencies so it runs deterministically in unit tests and at runtime.
 */

export type LodLevel = 0 | 1 | 2 | 3; // 0=High, 1=Medium, 2=Low Silhouette, 3=Culled in fog

export interface LodThresholds {
  /** Max camera distance (m) for LOD 0 (High detail) */
  highMax: number;
  /** Max camera distance (m) for LOD 1 (Medium detail) */
  medMax: number;
  /** Max camera distance (m) for LOD 2 (Low silhouette); beyond this -> LOD 3 (Culled) */
  lowMax: number;
  /** Hysteresis buffer (m) to prevent visual LOD popping at boundaries */
  hysteresis: number;
}

export const VEHICLE_LOD_THRESHOLDS: LodThresholds = {
  highMax: 48,
  medMax: 64,
  lowMax: 78,
  hysteresis: 2.5,
};

export const TREE_LOD_THRESHOLDS: LodThresholds = {
  highMax: 38,
  medMax: 60,
  lowMax: 78,
  hysteresis: 2.5,
};

export interface DepthBoundaryFogConfig {
  /** Hex color of the atmospheric horizon mist */
  colorHex: number;
  /** Camera view-depth where fog begins (m) */
  depthNear: number;
  /** Camera view-depth where scene reaches 100% mist (m) */
  depthFar: number;
  /** World |X| coordinate where road-end vanishing mist begins (m) */
  worldXNear: number;
  /** World |X| coordinate where vehicle vanishing point reaches 100% mist (m) */
  worldXFar: number;
  /** World |Z| coordinate where river/map boundary mist begins (m) */
  worldZNear: number;
  /** World |Z| coordinate where river/map boundary reaches 100% mist (m) */
  worldZFar: number;
}

export const BRIDGE_FOG_CONFIG: DepthBoundaryFogConfig = {
  colorHex: 0xdbeaf4,
  depthNear: 42,
  depthFar: 82,
  worldXNear: 46,
  worldXFar: 66.5,
  worldZNear: 48,
  worldZFar: 74,
};

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Computes hybrid depth-based + world-boundary fog opacity in [0, 1].
 * Matches the exact GLSL math injected into the Three.js fog rendering pipeline.
 */
export function computeDepthBoundaryFogFactor(
  viewDepth: number,
  worldX: number,
  worldZ: number,
  cfg: DepthBoundaryFogConfig = BRIDGE_FOG_CONFIG,
): number {
  const depthFog = smoothstep(cfg.depthNear, cfg.depthFar, viewDepth);
  const xFog = smoothstep(cfg.worldXNear, cfg.worldXFar, Math.abs(worldX));
  const zFog = smoothstep(cfg.worldZNear, cfg.worldZFar, Math.abs(worldZ));
  return Math.max(depthFog, xFog, zFog);
}

/**
 * Computes the optimal LOD level (0=High, 1=Med, 2=Low, 3=Culled) with hysteresis.
 * Also culls objects that are already completely concealed past the world fog boundary.
 */
export function computeLodLevel(
  cameraDistance: number,
  worldX: number,
  worldZ: number,
  prevLevel: LodLevel | undefined,
  thresholds: LodThresholds,
  fogCfg: DepthBoundaryFogConfig = BRIDGE_FOG_CONFIG,
): LodLevel {
  // Cull immediately once fully buried past the road/river mist boundary
  if (Math.abs(worldX) >= fogCfg.worldXFar + 0.8 || Math.abs(worldZ) >= fogCfg.worldZFar + 1.5) {
    return 3;
  }

  const h = prevLevel === undefined ? 0 : thresholds.hysteresis;
  const t0 = prevLevel === 0 ? thresholds.highMax + h : thresholds.highMax - (prevLevel === 1 ? h : 0);
  const t1 = prevLevel === 1 ? thresholds.medMax + h : thresholds.medMax - (prevLevel === 2 ? h : 0);
  const t2 = prevLevel === 2 ? thresholds.lowMax + h : thresholds.lowMax - (prevLevel === 3 ? h : 0);

  if (cameraDistance <= t0) return 0;
  if (cameraDistance <= t1) return 1;
  if (cameraDistance <= t2) return 2;
  return 3;
}
