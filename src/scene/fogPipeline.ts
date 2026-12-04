import * as THREE from 'three';
import { BRIDGE_FOG_CONFIG, type DepthBoundaryFogConfig } from '../sim/lodSystem';

const PATCHED_FLAG = '__depthBoundaryFogPatched';

/**
 * Patches any Three.js material's shader program (zero extra render passes!) to render
 * smooth, hardware-accelerated depth-based AND world-boundary atmospheric mist.
 *
 * This guarantees BOTH distant view depth AND the map borders / vehicle vanishing points
 * (|x| -> 66.5m, |z| -> 74m) dissolve seamlessly into sunlit mist from any camera angle
 * (Orbit, Mechanism, or First-Person), supporting both regular Mesh and InstancedMesh.
 */
export function applyDepthBoundaryFogToMaterial(
  mat: THREE.Material,
  cfg: DepthBoundaryFogConfig = BRIDGE_FOG_CONFIG,
): void {
  if (!('fog' in mat) || (mat as THREE.MeshStandardMaterial).fog === false) return;
  if ((mat as unknown as Record<string, unknown>)[PATCHED_FLAG]) return;
  (mat as unknown as Record<string, unknown>)[PATCHED_FLAG] = true;

  const prevCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) {
      prevCompile(shader, renderer);
    }

    shader.uniforms.uFogWorldXNear = { value: cfg.worldXNear };
    shader.uniforms.uFogWorldXFar = { value: cfg.worldXFar };
    shader.uniforms.uFogWorldZNear = { value: cfg.worldZNear };
    shader.uniforms.uFogWorldZFar = { value: cfg.worldZFar };

    // Vertex shader: pass world-space XZ coordinate (handling InstancedMesh cleanly)
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <fog_pars_vertex>',
        `
        #include <fog_pars_vertex>
        varying vec3 vFogWorldPos;
        `,
      )
      .replace(
        '#include <fog_vertex>',
        `
        #include <fog_vertex>
        vec4 fogWp = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          fogWp = instanceMatrix * fogWp;
        #endif
        vFogWorldPos = ( modelMatrix * fogWp ).xyz;
        `,
      );

    // Fragment shader: combine smooth cubic depth fog with world-boundary vanishing fog
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <fog_pars_fragment>',
        `
        #include <fog_pars_fragment>
        varying vec3 vFogWorldPos;
        uniform float uFogWorldXNear;
        uniform float uFogWorldXFar;
        uniform float uFogWorldZNear;
        uniform float uFogWorldZFar;
        `,
      )
      .replace(
        '#include <fog_fragment>',
        `
        #ifdef USE_FOG
          float depthFog = smoothstep( fogNear, fogFar, vFogDepth );
          float xBoundaryFog = smoothstep( uFogWorldXNear, uFogWorldXFar, abs( vFogWorldPos.x ) );
          float zBoundaryFog = smoothstep( uFogWorldZNear, uFogWorldZFar, abs( vFogWorldPos.z ) );
          float fogFactor = clamp( max( depthFog, max( xBoundaryFog, zBoundaryFog ) ), 0.0, 1.0 );
          gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
        #endif
        `,
      );
  };

  // Ensure deterministic shader program cache key for patched materials
  const prevCacheKey = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () =>
    `${prevCacheKey ? prevCacheKey() : ''}|depth-boundary-fog-v1`;
  mat.needsUpdate = true;
}

/**
 * Traverses an entire scene subtree and installs the depth-based + boundary fog shader patch
 * on every eligible material (skipping sky dome / fog:false materials).
 */
export function applyDepthBoundaryFogToObject(
  root: THREE.Object3D,
  cfg: DepthBoundaryFogConfig = BRIDGE_FOG_CONFIG,
): void {
  const seen = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.material) return;
    if (Array.isArray(mesh.material)) {
      for (const m of mesh.material) {
        if (!seen.has(m)) {
          seen.add(m);
          applyDepthBoundaryFogToMaterial(m, cfg);
        }
      }
    } else if (!seen.has(mesh.material)) {
      seen.add(mesh.material);
      applyDepthBoundaryFogToMaterial(mesh.material, cfg);
    }
  });
}
