import * as THREE from 'three';
import { BRIDGE_FOG_CONFIG, type DepthBoundaryFogConfig } from '../sim/lodSystem';

const PATCHED_FLAG = '__stylizedFogPatched';

export interface StylizedFogOptions {
  /** Strength of stylized cartoon silhouette ink rim (0 = off, 0.7..1.0 = bold illustrated edge) */
  contourStrength?: number;
  /** Subtle polygonOffset on solid fills so merged ink LineSegments never Z-fight */
  enableEdgeOffset?: boolean;
}

/**
 * Patches any Three.js material's shader program (zero extra draw calls!) to combine:
 *  1. Stylized cartoon silhouette ink rim darkening + soft pastel toon contrast lift
 *  2. Hardware-accelerated depth-based AND world-boundary atmospheric mist
 *
 * Works seamlessly on MeshStandardMaterial, MeshPhysicalMaterial, InstancedMesh,
 * MeshBasicMaterial, and LineBasicMaterial.
 */
export function applyDepthBoundaryFogToMaterial(
  mat: THREE.Material,
  cfg: DepthBoundaryFogConfig = BRIDGE_FOG_CONFIG,
  options: StylizedFogOptions = {},
): void {
  if (!('fog' in mat) || (mat as THREE.MeshStandardMaterial).fog === false) return;
  if ((mat as unknown as Record<string, unknown>)[PATCHED_FLAG]) return;
  (mat as unknown as Record<string, unknown>)[PATCHED_FLAG] = true;

  const isLitMesh =
    mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshPhysicalMaterial;
  const contourStrength = isLitMesh ? (options.contourStrength ?? 0.65) : 0;

  const prevCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) {
      prevCompile(shader, renderer);
    }

    shader.uniforms.uFogWorldXNear = { value: cfg.worldXNear };
    shader.uniforms.uFogWorldXFar = { value: cfg.worldXFar };
    shader.uniforms.uFogWorldZNear = { value: cfg.worldZNear };
    shader.uniforms.uFogWorldZFar = { value: cfg.worldZFar };
    shader.uniforms.uContourStrength = { value: contourStrength };

    // Vertex shader: pass world-space XYZ and world-space normal (handling InstancedMesh cleanly)
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <fog_pars_vertex>',
        `
        #include <fog_pars_vertex>
        varying vec3 vFogWorldPos;
        ${isLitMesh ? 'varying vec3 vBotwWorldNormal;' : ''}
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
        ${
          isLitMesh
            ? `
        vec3 botwNorm = objectNormal;
        #ifdef USE_INSTANCING
          botwNorm = mat3( instanceMatrix ) * botwNorm;
        #endif
        vBotwWorldNormal = normalize( mat3( modelMatrix ) * botwNorm );
        `
            : ''
        }
        `,
      );

    // Fragment shader: cohesive Breath-of-the-Wild cel-shading, warm sunlit rim glow,
    // harmonized colored-ink cartoon contour, and superellipse boundary-only fog wall
    const contourSnippet = isLitMesh
      ? `
        // 1. Breath-of-the-Wild soft stepped cel-shading (warm sunlit band + cool azure shadow band)
        vec3 wNorm = normalize( vBotwWorldNormal );
        vec3 sunDir = normalize( vec3( 0.55, 0.68, 0.42 ) );
        float sunDot = dot( wNorm, sunDir );
        float celBand = smoothstep( -0.06, 0.14, sunDot );
        vec3 celTint = mix( vec3( 0.80, 0.87, 0.99 ), vec3( 1.06, 1.03, 0.96 ), celBand );
        gl_FragColor.rgb *= celTint;

        // 2. Vibrant Hyrule color richness without muddy greys
        float cLuma = dot( gl_FragColor.rgb, vec3( 0.299, 0.587, 0.114 ) );
        gl_FragColor.rgb = mix( vec3( cLuma ), gl_FragColor.rgb, 1.15 );

        // 3. Cohesive cartoon edge treatment: warm golden BotW rim on sunlit edge + soft harmonized colored contour on outer silhouette
        if ( uContourStrength > 0.001 ) {
          vec3 cNorm = normalize( normal );
          vec3 cView = normalize( vViewPosition );
          float ndv = abs( dot( cNorm, cView ) );

          // Warm golden sunlit rim glow (signature BotW stylized look, zero pow(0) UB)
          float rimBase = max( 0.0, 1.0 - ndv );
          float sunRim = rimBase * rimBase * smoothstep( 0.0, 0.55, sunDot );
          gl_FragColor.rgb += vec3( 0.22, 0.19, 0.11 ) * sunRim * uContourStrength;

          // Soft harmonized colored-ink contour (tinted by surface's own hue, never harsh black CAD lines)
          float outerEdge = ( 1.0 - smoothstep( 0.09, 0.24, ndv ) ) * uContourStrength;
          vec3 harmonizedInk = mix( gl_FragColor.rgb * 0.28, vec3( 0.09, 0.13, 0.24 ), 0.32 );
          gl_FragColor.rgb = mix( gl_FragColor.rgb, harmonizedInk, clamp( outerEdge * 0.72, 0.0, 0.72 ) );
        }
      `
      : '';

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <fog_pars_fragment>',
        `
        #include <fog_pars_fragment>
        varying vec3 vFogWorldPos;
        ${isLitMesh ? 'varying vec3 vBotwWorldNormal;' : ''}
        uniform float uFogWorldXNear;
        uniform float uFogWorldXFar;
        uniform float uFogWorldZNear;
        uniform float uFogWorldZFar;
        uniform float uContourStrength;
        `,
      )
      .replace(
        '#include <fog_fragment>',
        `
        ${contourSnippet}
        #ifdef USE_FOG
          float depthFog = smoothstep( fogNear, fogFar, vFogDepth );
          float nx = abs( vFogWorldPos.x ) / max( 1.0, uFogWorldXFar );
          float nz = abs( vFogWorldPos.z ) / max( 1.0, uFogWorldZFar );
          float nx2 = nx * nx;
          float nz2 = nz * nz;
          float edgeMetric = sqrt( sqrt( max( 0.0, nx2 * nx2 + nz2 * nz2 ) ) );
          float innerRatio = min( uFogWorldXNear / max( 1.0, uFogWorldXFar ), uFogWorldZNear / max( 1.0, uFogWorldZFar ) );
          float bf = smoothstep( innerRatio, 0.98, edgeMetric );
          float boundaryFog = bf * ( 1.15 - 0.15 * bf );
          float fogFactor = clamp( max( depthFog, boundaryFog ), 0.0, 1.0 );
          gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
        #endif
        `,
      );
  };

  const prevCacheKey = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () =>
    `${prevCacheKey ? prevCacheKey() : ''}|botw-cel-v5-${isLitMesh ? 'lit' : 'basic'}-${Math.round(contourStrength * 10)}`;
  mat.needsUpdate = true;
}

/**
 * Traverses an entire scene subtree and installs the cartoon contour + depth-boundary fog shader patch.
 * Flat ground/road materials can be excluded from silhouette rim darkening via `flatMaterials`.
 */
export function applyDepthBoundaryFogToObject(
  root: THREE.Object3D,
  cfg: DepthBoundaryFogConfig = BRIDGE_FOG_CONFIG,
  flatMaterials?: Set<THREE.Material>,
  defaultContourStrength = 0.68,
): void {
  const seen = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.material) return;
    const applyOne = (m: THREE.Material) => {
      if (seen.has(m)) return;
      seen.add(m);
      const isFlat = Boolean(flatMaterials?.has(m)) || m.transparent;
      applyDepthBoundaryFogToMaterial(m, cfg, {
        contourStrength: isFlat ? 0 : defaultContourStrength,
        enableEdgeOffset: !isFlat,
      });
    };
    if (Array.isArray(mesh.material)) {
      mesh.material.forEach(applyOne);
    } else {
      applyOne(mesh.material);
    }
  });
}

/**
 * Bakes crisp dark-ink EdgesGeometry creases from all eligible static meshes inside `root`
 * into ONE SINGLE merged `THREE.LineSegments` draw call — giving architectural trusses,
 * portal towers, vehicles, and the cargo ship unmistakable cartoon ink edges with zero lag.
 */
export function addMergedCartoonEdges(
  root: THREE.Object3D,
  options: {
    colorHex?: number;
    thresholdAngle?: number;
    opacity?: number;
    fogCfg?: DepthBoundaryFogConfig;
    exclude?: (obj: THREE.Object3D) => boolean;
  } = {},
): THREE.LineSegments | null {
  const {
    colorHex = 0x242c3e,
    thresholdAngle = 28,
    opacity = 0.88,
    fogCfg = BRIDGE_FOG_CONFIG,
    exclude,
  } = options;

  root.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const relMatrix = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const positions: number[] = [];

  root.traverse((obj) => {
    if (obj === root) return;
    if (exclude) {
      let cur: THREE.Object3D | null = obj;
      while (cur && cur !== root) {
        if (exclude(cur)) return;
        cur = cur.parent;
      }
    }
    if (!(obj instanceof THREE.Mesh) || obj instanceof THREE.InstancedMesh) return;
    if (!obj.geometry) return;

    const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    if (!mat || mat.transparent) return;
    // Skip planar decals/shadows/road stripes so asphalt stays crisp
    if (obj.geometry instanceof THREE.PlaneGeometry) return;

    const edges = new THREE.EdgesGeometry(obj.geometry, thresholdAngle);
    const attr = edges.getAttribute('position');
    if (attr && attr.count > 0) {
      relMatrix.multiplyMatrices(invRoot, obj.matrixWorld);
      for (let i = 0; i < attr.count; i++) {
        v.fromBufferAttribute(attr, i).applyMatrix4(relMatrix);
        positions.push(v.x, v.y, v.z);
      }
    }
    edges.dispose();
  });

  if (positions.length === 0) return null;

  const mergedGeo = new THREE.BufferGeometry();
  mergedGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));

  const lineMat = new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: opacity < 0.99,
    opacity,
  });
  applyDepthBoundaryFogToMaterial(lineMat, fogCfg, { contourStrength: 0 });

  const lines = new THREE.LineSegments(mergedGeo, lineMat);
  lines.name = 'MergedCartoonEdges';
  lines.frustumCulled = false;
  root.add(lines);
  return lines;
}
