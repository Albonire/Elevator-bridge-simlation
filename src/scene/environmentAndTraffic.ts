import * as THREE from 'three';
import { BRIDGE_CONFIG, type BoatState, type VehicleState } from '../sim/bridgePhysics';
import {
  BRIDGE_FOG_CONFIG,
  TREE_LOD_THRESHOLDS,
  VEHICLE_LOD_THRESHOLDS,
  computeLodLevel,
  type LodLevel,
} from '../sim/lodSystem';
import { applyDepthBoundaryFogToObject } from './fogPipeline';
import type { BridgeMaterialLibrary } from './textures';

export interface VehicleRig {
  group: THREE.Group;
  lodHigh: THREE.Group;
  lodMed: THREE.Group;
  lodLow: THREE.Group;
  wheelsHigh: THREE.Object3D[];
  wheelsMed: THREE.Object3D[];
  brakeLightMat: THREE.MeshStandardMaterial;
  bodyMat: THREE.MeshPhysicalMaterial;
  currentLod: LodLevel | undefined;
  kind: VehicleState['kind'];
}

export interface BoatRig {
  group: THREE.Group;
  radarBar: THREE.Object3D;
  wakeMesh: THREE.Mesh;
  bowWaveLeft: THREE.Mesh;
  bowWaveRight: THREE.Mesh;
}

export interface LodStatsSnapshot {
  vehiclesByTier: [number, number, number, number];
  treesByTier: [number, number, number, number];
  fogMode: 'depth-and-boundary';
}

export interface WorldEnsemble {
  environmentGroup: THREE.Group;
  updateVehicles: (vehicles: VehicleState[], cameraPos: THREE.Vector3) => void;
  updateTreesLod: (cameraPos: THREE.Vector3, force?: boolean) => void;
  forceReuploadInstancedBuffers: (cameraPos: THREE.Vector3) => void;
  updateBoat: (boat: BoatState, elapsed: number) => void;
  updateWater: (elapsed: number) => void;
  getLodStats: () => LodStatsSnapshot;
  dispose: () => void;
}

function makeDeterministicRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Sunlit BotW cobalt-to-horizon procedural sky dome with drifting stylized cumulus clouds (0 extra draw calls) */
function createSunlitSkyDome(): { mesh: THREE.Mesh; material: THREE.ShaderMaterial } {
  const geo = new THREE.SphereGeometry(165, 24, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      topColor: { value: new THREE.Color(0x1a68d4) },
      midColor: { value: new THREE.Color(0x5ab2f7) },
      horizonColor: { value: new THREE.Color(BRIDGE_FOG_CONFIG.colorHex) },
      sunDir: { value: new THREE.Vector3(0.55, 0.56, 0.42).normalize() },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPosition.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 sunDir;
      varying vec3 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.09, 0.40, h));
        col = mix(col, topColor, smoothstep(0.32, 0.85, h));

        // Stylized painterly BotW drifting cumulus clouds above the horizon mist
        if (dir.y > 0.10) {
          vec2 cloudUv = dir.xz / (dir.y + 0.22) * 1.45 + vec2(uTime * 0.012, uTime * 0.006);
          float n = vnoise(cloudUv) * 0.58 + vnoise(cloudUv * 2.15 + 3.7) * 0.30 + vnoise(cloudUv * 4.4 - 1.2) * 0.12;
          float cloudMask = smoothstep(0.56, 0.68, n) * smoothstep(0.11, 0.26, dir.y) * (1.0 - smoothstep(0.68, 0.94, dir.y));
          // Crisp cream-white cloud tops with soft periwinkle underside tint
          float cloudLit = smoothstep(0.58, 0.78, vnoise(cloudUv + vec2(0.12, 0.12)));
          vec3 cloudCol = mix(vec3(0.86, 0.93, 0.99), vec3(1.0, 0.99, 0.96), cloudLit);
          col = mix(col, cloudCol, cloudMask * 0.86);
        }

        float sunAmt = max(dot(dir, sunDir), 0.0);
        if (sunAmt > 0.001) {
          col += vec3(1.0, 0.93, 0.74) * pow(sunAmt, 14.0) * 0.26;
          col += vec3(1.0, 0.98, 0.90) * pow(sunAmt, 180.0) * 0.85;
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return { mesh, material: mat };
}

/** Shared vehicle materials to reduce GPU memory & shader compilations across all traffic */
interface SharedVehicleAssets {
  darkTrimMat: THREE.MeshStandardMaterial;
  chromeMat: THREE.MeshStandardMaterial;
  tireMat: THREE.MeshStandardMaterial;
  plateMat: THREE.MeshStandardMaterial;
  headLightMat: THREE.MeshStandardMaterial;
  cargoBoxMat: THREE.MeshStandardMaterial;
  wheelSedanHigh: { tire: THREE.CylinderGeometry; rim: THREE.CylinderGeometry; hub: THREE.CylinderGeometry };
  wheelSuvHigh: { tire: THREE.CylinderGeometry; rim: THREE.CylinderGeometry; hub: THREE.CylinderGeometry };
  wheelTruckHigh: { tire: THREE.CylinderGeometry; rim: THREE.CylinderGeometry; hub: THREE.CylinderGeometry };
  wheelSedanMed: THREE.CylinderGeometry;
  wheelSuvMed: THREE.CylinderGeometry;
  wheelTruckMed: THREE.CylinderGeometry;
  dispose: () => void;
}

function createSharedVehicleAssets(mats: BridgeMaterialLibrary): SharedVehicleAssets {
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x2a3345,
    roughness: 0.72,
    metalness: 0.14,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe6eff8,
    roughness: 0.24,
    metalness: 0.72,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x262d3a,
    roughness: 0.88,
    metalness: 0.04,
  });
  const plateMat = new THREE.MeshStandardMaterial({
    color: 0xfffcf5,
    roughness: 0.52,
    metalness: 0.04,
  });
  const headLightMat = new THREE.MeshStandardMaterial({
    color: 0xfffbe8,
    emissive: 0xfff3cc,
    emissiveIntensity: 0.42,
    roughness: 0.14,
    metalness: 0.16,
  });
  const cargoBoxMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: mats.cargoBoxMap,
    bumpMap: mats.containerBump,
    bumpScale: 0.022,
    roughness: 0.42,
    metalness: 0.14,
  });

  const makeHighWheelGeos = (r: number, w: number) => ({
    tire: new THREE.CylinderGeometry(r, r, w, 16).rotateX(Math.PI / 2),
    rim: new THREE.CylinderGeometry(r * 0.62, r * 0.62, w * 1.04, 10).rotateX(Math.PI / 2),
    hub: new THREE.CylinderGeometry(r * 0.24, r * 0.24, w * 1.08, 8).rotateX(Math.PI / 2),
  });

  const wheelSedanHigh = makeHighWheelGeos(0.33, 0.23);
  const wheelSuvHigh = makeHighWheelGeos(0.37, 0.23);
  const wheelTruckHigh = makeHighWheelGeos(0.42, 0.28);

  const wheelSedanMed = new THREE.CylinderGeometry(0.33, 0.33, 0.22, 10).rotateX(Math.PI / 2);
  const wheelSuvMed = new THREE.CylinderGeometry(0.37, 0.37, 0.22, 10).rotateX(Math.PI / 2);
  const wheelTruckMed = new THREE.CylinderGeometry(0.42, 0.42, 0.26, 10).rotateX(Math.PI / 2);

  return {
    darkTrimMat,
    chromeMat,
    tireMat,
    plateMat,
    headLightMat,
    cargoBoxMat,
    wheelSedanHigh,
    wheelSuvHigh,
    wheelTruckHigh,
    wheelSedanMed,
    wheelSuvMed,
    wheelTruckMed,
    dispose: () => {
      darkTrimMat.dispose();
      chromeMat.dispose();
      tireMat.dispose();
      plateMat.dispose();
      headLightMat.dispose();
      cargoBoxMat.dispose();
      [wheelSedanHigh, wheelSuvHigh, wheelTruckHigh].forEach((g) => {
        g.tire.dispose();
        g.rim.dispose();
        g.hub.dispose();
      });
      wheelSedanMed.dispose();
      wheelSuvMed.dispose();
      wheelTruckMed.dispose();
    },
  };
}

function buildHighWheel(
  geos: { tire: THREE.CylinderGeometry; rim: THREE.CylinderGeometry; hub: THREE.CylinderGeometry },
  shared: SharedVehicleAssets,
): THREE.Group {
  const wheel = new THREE.Group();
  wheel.add(new THREE.Mesh(geos.tire, shared.tireMat));
  wheel.add(new THREE.Mesh(geos.rim, shared.chromeMat));
  wheel.add(new THREE.Mesh(geos.hub, shared.darkTrimMat));
  return wheel;
}

/**
 * Builds a 3-tier LOD VehicleRig (LOD 0 High / LOD 1 Medium / LOD 2 Low Silhouette)
 * with strictly non-coplanar, flush-angled windows (fixing the truck lateral window Z-fighting
 * and sedan/SUV corner glass overhang completely).
 */
function createVehicleRig(
  v: VehicleState,
  mats: BridgeMaterialLibrary,
  shared: SharedVehicleAssets,
): VehicleRig {
  const group = new THREE.Group();
  const lodHigh = new THREE.Group();
  const lodMed = new THREE.Group();
  const lodLow = new THREE.Group();
  group.add(lodHigh, lodMed, lodLow);

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: v.color,
    roughness: 0.34,
    metalness: 0.16,
    clearcoat: 0.58,
    clearcoatRoughness: 0.18,
  });

  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    emissive: 0xef2323,
    emissiveIntensity: 0.25,
    roughness: 0.22,
  });

  const wheelsHigh: THREE.Object3D[] = [];
  const wheelsMed: THREE.Object3D[] = [];
  const halfW = v.kind === 'truck' ? 1.05 : v.kind === 'suv' ? 0.96 : 0.91;
  const wheelR = v.kind === 'truck' ? 0.42 : v.kind === 'suv' ? 0.37 : 0.33;

  // Ground contact shadow plane shared across LOD 0 & LOD 1
  const shadowLen = v.kind === 'truck' ? 6.6 : v.kind === 'suv' ? 4.85 : 4.55;
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(shadowLen, halfW * 2.25).rotateX(-Math.PI / 2),
    mats.contactShadowMat,
  );
  contactShadow.position.y = 0.025;
  lodHigh.add(contactShadow);
  lodMed.add(contactShadow.clone());

  if (v.kind === 'truck') {
    // =========================================================================
    // LOD 0 (HIGH DETAIL) — COMMERCIAL DELIVERY TRUCK (ZERO-GLITCH CAB WINDOWS)
    // =========================================================================
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(6.15, 0.26, 1.72), shared.darkTrimMat);
    chassis.position.set(0, 0.52, 0);
    lodHigh.add(chassis);

    // Extruded forward cab: depth=1.84 + bevelThickness=0.07*2 -> total Z span = [-0.99, +0.99]
    const cabShape = new THREE.Shape();
    cabShape.moveTo(1.25, 0.62);
    cabShape.lineTo(3.02, 0.62);
    cabShape.lineTo(3.08, 1.28);
    cabShape.lineTo(2.74, 2.22);
    cabShape.lineTo(1.25, 2.24);
    cabShape.closePath();

    const cabGeo = new THREE.ExtrudeGeometry(cabShape, {
      depth: 1.84,
      bevelEnabled: true,
      bevelThickness: 0.07,
      bevelSize: 0.05,
      bevelSegments: 1,
    });
    cabGeo.translate(0, 0, -0.92);
    const cab = new THREE.Mesh(cabGeo, bodyMat);
    cab.castShadow = true;
    lodHigh.add(cab);

    // Aerodynamic roof wind fairing seated cleanly atop cab
    const fairingShape = new THREE.Shape();
    fairingShape.moveTo(1.26, 2.28);
    fairingShape.lineTo(2.42, 2.28);
    fairingShape.quadraticCurveTo(1.85, 2.75, 1.26, 2.86);
    fairingShape.closePath();
    const fairingGeo = new THREE.ExtrudeGeometry(fairingShape, {
      depth: 1.76,
      bevelEnabled: false,
    });
    fairingGeo.translate(0, 0, -0.88);
    lodHigh.add(new THREE.Mesh(fairingGeo, bodyMat));

    // FIX: Sloped front windshield strictly proud (+0.04m outward normal) of cab front plane (3.08,1.28)->(2.74,2.22)
    // Slope vector = (-0.34, +0.94), angle from vertical = atan2(0.34, 0.94) = 0.347 rad
    // Midpoint on cab front face = (2.91, 1.75), outward normal = (+0.94, +0.34)
    const wsFrame = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.72, 1.68), shared.darkTrimMat);
    wsFrame.position.set(2.965, 1.77, 0);
    wsFrame.rotation.z = 0.347;
    lodHigh.add(wsFrame);

    const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.64, 1.58), mats.glassVehicle);
    windshield.position.set(2.988, 1.778, 0);
    windshield.rotation.z = 0.347;
    lodHigh.add(windshield);

    // FIX: Custom sloped-front cab door windows seated cleanly proud of z = +/-0.99 (zero Z-fighting!)
    // Exact cab side silhouette inset by 0.14m along A-pillar so window never protrudes outside cab!
    const doorWinShape = new THREE.Shape();
    doorWinShape.moveTo(1.56, 1.44);
    doorWinShape.lineTo(2.74, 1.44);
    doorWinShape.lineTo(2.53, 2.04);
    doorWinShape.lineTo(1.56, 2.04);
    doorWinShape.closePath();

    const doorFrameShape = new THREE.Shape();
    doorFrameShape.moveTo(1.51, 1.39);
    doorFrameShape.lineTo(2.81, 1.39);
    doorFrameShape.lineTo(2.58, 2.09);
    doorFrameShape.lineTo(1.51, 2.09);
    doorFrameShape.closePath();

    // Extrude window rubber gasket slightly outside cab face (z = -1.015..+1.015) and glass proud at (-1.03..+1.03)
    const doorFrameGeo = new THREE.ExtrudeGeometry(doorFrameShape, {
      depth: 2.03,
      bevelEnabled: false,
    });
    doorFrameGeo.translate(0, 0, -1.015);
    lodHigh.add(new THREE.Mesh(doorFrameGeo, shared.darkTrimMat));

    const doorGlassGeo = new THREE.ExtrudeGeometry(doorWinShape, {
      depth: 2.06,
      bevelEnabled: false,
    });
    doorGlassGeo.translate(0, 0, -1.03);
    lodHigh.add(new THREE.Mesh(doorGlassGeo, mats.glassVehicle));

    // Side mirrors mounted cleanly on door pillars
    for (const zSide of [-1, 1]) {
      const mirrorArm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.2), shared.darkTrimMat);
      mirrorArm.position.set(2.68, 1.66, zSide * 1.08);
      lodHigh.add(mirrorArm);

      const mirrorHead = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.3, 0.1), shared.darkTrimMat);
      mirrorHead.position.set(2.7, 1.64, zSide * 1.18);
      lodHigh.add(mirrorHead);
    }

    // Front radiator grille, bumper, license plate
    const grilleBg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.52, 1.38), shared.darkTrimMat);
    grilleBg.position.set(3.12, 1.0, 0);
    lodHigh.add(grilleBg);

    const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 2.04), shared.chromeMat);
    frontBumper.position.set(3.14, 0.62, 0);
    lodHigh.add(frontBumper);

    const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.13, 0.42), shared.plateMat);
    frontPlate.position.set(3.26, 0.62, 0);
    lodHigh.add(frontPlate);

    // Corrugated cargo box + matching brand stripe + rear bumper
    const cargoBox = new THREE.Mesh(new THREE.BoxGeometry(4.24, 2.18, 2.08), shared.cargoBoxMat);
    cargoBox.position.set(-1.02, 1.84, 0);
    cargoBox.castShadow = true;
    cargoBox.receiveShadow = true;
    lodHigh.add(cargoBox);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(4.28, 0.28, 2.12), bodyMat);
    stripe.position.set(-1.02, 1.38, 0);
    lodHigh.add(stripe);

    const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 2.06), shared.darkTrimMat);
    rearBumper.position.set(-3.16, 0.56, 0);
    lodHigh.add(rearBumper);

    for (const zSide of [-0.74, 0.74]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 0.34), shared.headLightMat);
      hl.position.set(3.13, 0.94, zSide);
      lodHigh.add(hl);

      const bl = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 0.38), brakeLightMat);
      bl.position.set(-3.16, 0.78, zSide);
      lodHigh.add(bl);
    }

    for (const wx of [-2.12, -1.16, 2.16]) {
      for (const zSide of [-1, 1]) {
        const w = buildHighWheel(shared.wheelTruckHigh, shared);
        w.position.set(wx, wheelR, zSide * halfW);
        lodHigh.add(w);
        wheelsHigh.push(w);
      }
    }

    // =========================================================================
    // LOD 1 (MEDIUM DETAIL, 30–52m) — STREAMLINED TRUCK (~65% FEWER DRAW CALLS)
    // =========================================================================
    const mCargo = new THREE.Mesh(new THREE.BoxGeometry(4.24, 2.18, 2.08), shared.cargoBoxMat);
    mCargo.position.set(-1.02, 1.84, 0);
    lodMed.add(mCargo);

    const mStripe = new THREE.Mesh(new THREE.BoxGeometry(4.28, 0.28, 2.12), bodyMat);
    mStripe.position.set(-1.02, 1.38, 0);
    lodMed.add(mStripe);

    const mCab = new THREE.Mesh(new THREE.BoxGeometry(1.78, 1.62, 1.94), bodyMat);
    mCab.position.set(2.14, 1.44, 0);
    lodMed.add(mCab);

    // Non-coplanar side & front glass band cleanly proud of mCab (z = 1.98 > 1.94, x = 3.05 > 3.03)
    const mGlass = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.62, 1.99), mats.glassVehicle);
    mGlass.position.set(2.38, 1.74, 0);
    lodMed.add(mGlass);

    const mFrontGlass = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.62, 1.64), mats.glassVehicle);
    mFrontGlass.position.set(3.05, 1.74, 0);
    lodMed.add(mFrontGlass);

    const mBrakeBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.18, 1.72), brakeLightMat);
    mBrakeBar.position.set(-3.16, 0.78, 0);
    lodMed.add(mBrakeBar);

    for (const wx of [-1.7, 2.16]) {
      for (const zSide of [-1, 1]) {
        const w = new THREE.Mesh(shared.wheelTruckMed, shared.tireMat);
        w.position.set(wx, wheelR, zSide * halfW);
        lodMed.add(w);
        wheelsMed.push(w);
      }
    }

    // =========================================================================
    // LOD 2 (LOW SILHOUETTE, 52–74m FADING INTO MIST — ONLY 2 DRAW CALLS!)
    // =========================================================================
    const lCargo = new THREE.Mesh(new THREE.BoxGeometry(4.26, 2.24, 2.08), shared.cargoBoxMat);
    lCargo.position.set(-1.02, 1.82, 0);
    lodLow.add(lCargo);

    const lCab = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.68, 1.96), bodyMat);
    lCab.position.set(2.14, 1.44, 0);
    lodLow.add(lCab);
  } else {
    // =========================================================================
    // LOD 0 (HIGH DETAIL) — SCULPTED SEDAN OR SUV (ZERO-GLITCH TRAPEZOIDAL GLASS)
    // =========================================================================
    const isSuv = v.kind === 'suv';
    const halfLen = isSuv ? 2.28 : 2.18;
    const beltY = isSuv ? 1.06 : 0.92;
    const roofY = isSuv ? 1.72 : 1.46;

    const lowerShape = new THREE.Shape();
    lowerShape.moveTo(-halfLen, 0.36);
    lowerShape.lineTo(halfLen, 0.36);
    lowerShape.lineTo(halfLen + 0.05, 0.62);
    lowerShape.quadraticCurveTo(halfLen - 0.04, beltY * 0.96, halfLen - 0.24, beltY * 0.94);
    lowerShape.lineTo(halfLen - 1.12, beltY);
    lowerShape.lineTo(-halfLen + 0.12, beltY + 0.04);
    lowerShape.lineTo(-halfLen - 0.04, 0.66);
    lowerShape.closePath();

    const bodyWidth = (halfW - 0.06) * 2;
    const lowerGeo = new THREE.ExtrudeGeometry(lowerShape, {
      depth: bodyWidth,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 1,
    });
    lowerGeo.translate(0, 0, -bodyWidth * 0.5);
    const lowerMesh = new THREE.Mesh(lowerGeo, bodyMat);
    lowerMesh.castShadow = true;
    lowerMesh.receiveShadow = true;
    lodHigh.add(lowerMesh);

    // Cabin profile coordinates (shared for exact non-overhanging window cutout math)
    const cabBackBotX = isSuv ? -1.82 : -1.46;
    const cabFrontBotX = isSuv ? 1.06 : 1.02;
    const cabFrontTopX = isSuv ? 0.46 : 0.42;
    const cabBackTopX = isSuv ? -1.58 : -0.92;

    const cabinShape = new THREE.Shape();
    cabinShape.moveTo(cabBackBotX, beltY - 0.02);
    cabinShape.lineTo(cabFrontBotX, beltY - 0.02);
    cabinShape.lineTo(cabFrontTopX, roofY);
    cabinShape.lineTo(cabBackTopX, roofY);
    cabinShape.closePath();

    const cabinWidth = (halfW - 0.2) * 2;
    const cabinBevel = 0.05;
    const cabinTotalZ = cabinWidth + cabinBevel * 2; // exact outer Z width of beveled cabin
    const cabinGeo = new THREE.ExtrudeGeometry(cabinShape, {
      depth: cabinWidth,
      bevelEnabled: true,
      bevelThickness: cabinBevel,
      bevelSize: 0.04,
      bevelSegments: 1,
    });
    cabinGeo.translate(0, 0, -cabinWidth * 0.5);
    const cabinMesh = new THREE.Mesh(cabinGeo, bodyMat);
    cabinMesh.castShadow = true;
    lodHigh.add(cabinMesh);

    // FIX: Trapezoidal side glass strictly inset inside A-pillar and C-pillar (never protrudes outside cabin!)
    const winBotY = beltY + 0.05;
    const winTopY = roofY - 0.06;
    const tBot = (winBotY - (beltY - 0.02)) / (roofY - (beltY - 0.02));
    const tTop = (winTopY - (beltY - 0.02)) / (roofY - (beltY - 0.02));
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

    const sideWinShape = new THREE.Shape();
    sideWinShape.moveTo(lerp(cabBackBotX, cabBackTopX, tBot) + 0.14, winBotY);
    sideWinShape.lineTo(lerp(cabFrontBotX, cabFrontTopX, tBot) - 0.14, winBotY);
    sideWinShape.lineTo(lerp(cabFrontBotX, cabFrontTopX, tTop) - 0.14, winTopY);
    sideWinShape.lineTo(lerp(cabBackBotX, cabBackTopX, tTop) + 0.14, winTopY);
    sideWinShape.closePath();

    // Extrude cleanly proud (+0.02m per side) of cabinTotalZ so zero Z-fighting ever occurs!
    const sideGlassDepth = cabinTotalZ + 0.04;
    const sideGlassGeo = new THREE.ExtrudeGeometry(sideWinShape, {
      depth: sideGlassDepth,
      bevelEnabled: false,
    });
    sideGlassGeo.translate(0, 0, -sideGlassDepth * 0.5);
    lodHigh.add(new THREE.Mesh(sideGlassGeo, mats.glassVehicle));

    // Crisp center B-pillar divider proud of side glass
    const bPillar = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, winTopY - winBotY + 0.02, sideGlassDepth + 0.02),
      shared.darkTrimMat,
    );
    bPillar.position.set(isSuv ? -0.32 : -0.18, (winBotY + winTopY) * 0.5, 0);
    lodHigh.add(bPillar);

    // Side mirrors
    for (const zSide of [-1, 1]) {
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.11, 0.2), bodyMat);
      mirror.position.set(0.68, beltY + 0.08, zSide * (halfW + 0.04));
      lodHigh.add(mirror);
    }

    // FIX: Mathematically aligned front windshield & rear glass seated +0.04m proud of A/C-pillar planes
    const fDx = cabFrontTopX - cabFrontBotX;
    const fDy = roofY - (beltY - 0.02);
    const fLen = Math.hypot(fDx, fDy);
    const fAngle = Math.atan2(-fDx, fDy);
    const fNx = fDy / fLen;
    const fNy = -fDx / fLen;
    const frontGlass = new THREE.Mesh(
      new THREE.BoxGeometry(0.035, fLen * 0.78, cabinWidth - 0.12),
      mats.glassVehicle,
    );
    frontGlass.position.set(
      (cabFrontBotX + cabFrontTopX) * 0.5 + fNx * 0.045,
      (beltY - 0.02 + roofY) * 0.5 + fNy * 0.045,
      0,
    );
    frontGlass.rotation.z = fAngle;
    lodHigh.add(frontGlass);

    const rDx = cabBackTopX - cabBackBotX;
    const rDy = roofY - (beltY - 0.02);
    const rLen = Math.hypot(rDx, rDy);
    const rAngle = Math.atan2(-rDx, rDy);
    const rNx = -rDy / rLen;
    const rNy = rDx / rLen;
    const rearGlass = new THREE.Mesh(
      new THREE.BoxGeometry(0.035, rLen * 0.76, cabinWidth - 0.14),
      mats.glassVehicle,
    );
    rearGlass.position.set(
      (cabBackBotX + cabBackTopX) * 0.5 + rNx * 0.045,
      (beltY - 0.02 + roofY) * 0.5 + rNy * 0.045,
      0,
    );
    rearGlass.rotation.z = rAngle;
    lodHigh.add(rearGlass);

    if (isSuv) {
      for (const zSide of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.05, 0.055), shared.chromeMat);
        rail.position.set(-0.56, roofY + 0.08, zSide * 0.56);
        lodHigh.add(rail);
      }
    }

    const grille = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.84), shared.darkTrimMat);
    grille.position.set(halfLen + 0.08, 0.66, 0);
    lodHigh.add(grille);

    const fBumper = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.16, bodyWidth + 0.08),
      shared.darkTrimMat,
    );
    fBumper.position.set(halfLen + 0.05, 0.42, 0);
    lodHigh.add(fBumper);

    const rBumper = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.16, bodyWidth + 0.08),
      shared.darkTrimMat,
    );
    rBumper.position.set(-halfLen - 0.04, 0.42, 0);
    lodHigh.add(rBumper);

    const fPlate = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.11, 0.36), shared.plateMat);
    fPlate.position.set(halfLen + 0.14, 0.46, 0);
    lodHigh.add(fPlate);

    for (const zSide of [-0.62, 0.62]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.15, 0.36), shared.headLightMat);
      hl.position.set(halfLen + 0.06, 0.72, zSide);
      lodHigh.add(hl);

      const bl = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.15, 0.4), brakeLightMat);
      bl.position.set(-halfLen - 0.05, 0.78, zSide);
      lodHigh.add(bl);
    }

    const axleX = isSuv ? 1.44 : 1.36;
    const highWheelGeos = isSuv ? shared.wheelSuvHigh : shared.wheelSedanHigh;
    for (const wx of [-axleX, axleX]) {
      for (const zSide of [-1, 1]) {
        const w = buildHighWheel(highWheelGeos, shared);
        w.position.set(wx, wheelR, zSide * (halfW - 0.04));
        lodHigh.add(w);
        wheelsHigh.push(w);
      }
    }

    // =========================================================================
    // LOD 1 (MEDIUM DETAIL, 30–52m) — STREAMLINED CAR (~65% FEWER DRAW CALLS)
    // =========================================================================
    const mBody = new THREE.Mesh(
      new THREE.BoxGeometry(halfLen * 2, beltY - 0.34, halfW * 1.92),
      bodyMat,
    );
    mBody.position.set(0, 0.34 + (beltY - 0.34) * 0.5, 0);
    lodMed.add(mBody);

    const mCabLen = isSuv ? 2.45 : 1.95;
    const mCabX = isSuv ? -0.42 : -0.22;
    const mCab = new THREE.Mesh(
      new THREE.BoxGeometry(mCabLen, roofY - beltY, cabinTotalZ),
      bodyMat,
    );
    mCab.position.set(mCabX, beltY + (roofY - beltY) * 0.5, 0);
    lodMed.add(mCab);

    // Cleanly proud dark glass band around medium-LOD cabin (zero Z-fighting!)
    const mGlass = new THREE.Mesh(
      new THREE.BoxGeometry(mCabLen + 0.04, (roofY - beltY) * 0.72, cabinTotalZ + 0.04),
      mats.glassVehicle,
    );
    mGlass.position.set(mCabX, beltY + (roofY - beltY) * 0.5, 0);
    lodMed.add(mGlass);

    const mBrakeBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 1.44), brakeLightMat);
    mBrakeBar.position.set(-halfLen - 0.03, 0.76, 0);
    lodMed.add(mBrakeBar);

    const medWheelGeo = isSuv ? shared.wheelSuvMed : shared.wheelSedanMed;
    for (const wx of [-axleX, axleX]) {
      for (const zSide of [-1, 1]) {
        const w = new THREE.Mesh(medWheelGeo, shared.tireMat);
        w.position.set(wx, wheelR, zSide * (halfW - 0.04));
        lodMed.add(w);
        wheelsMed.push(w);
      }
    }

    // =========================================================================
    // LOD 2 (LOW SILHOUETTE, 52–74m FADING INTO MIST — ONLY 2 DRAW CALLS!)
    // =========================================================================
    const lBody = new THREE.Mesh(
      new THREE.BoxGeometry(halfLen * 2, beltY - 0.28, halfW * 1.92),
      bodyMat,
    );
    lBody.position.set(0, 0.28 + (beltY - 0.28) * 0.5, 0);
    lodLow.add(lBody);

    const lCab = new THREE.Mesh(
      new THREE.BoxGeometry(mCabLen, roofY - beltY, cabinTotalZ),
      mats.glassVehicle,
    );
    lCab.position.set(mCabX, beltY + (roofY - beltY) * 0.5, 0);
    lodLow.add(lCab);
  }

  lodHigh.visible = true;
  lodMed.visible = false;
  lodLow.visible = false;

  return {
    group,
    lodHigh,
    lodMed,
    lodLow,
    wheelsHigh,
    wheelsMed,
    brakeLightMat,
    bodyMat,
    currentLod: undefined,
    kind: v.kind,
  };
}

/** Detailed river cargo freighter with clean non-overlapping hull bands, 6 containers,
 *  multi-deck wheelhouse, lifeboats, crane, funnel, rotating radar, and animated wake. */
function buildCargoShip(mats: BridgeMaterialLibrary): BoatRig {
  const group = new THREE.Group();

  const hullNavyMat = new THREE.MeshStandardMaterial({
    color: 0x1e5194,
    roughness: 0.46,
    metalness: 0.22,
  });
  const hullRedMat = new THREE.MeshStandardMaterial({
    color: 0xd9383a,
    roughness: 0.5,
    metalness: 0.14,
  });
  const deckMat = new THREE.MeshStandardMaterial({
    color: 0x3e4d63,
    roughness: 0.72,
    metalness: 0.18,
  });
  const cabinWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xfcf7eb,
    roughness: 0.38,
    metalness: 0.06,
  });
  const lifeboatOrangeMat = new THREE.MeshStandardMaterial({
    color: 0xf26419,
    roughness: 0.36,
    metalness: 0.08,
  });
  const portLightMat = new THREE.MeshStandardMaterial({
    color: 0xff3b30,
    emissive: 0xff2d20,
    emissiveIntensity: 1.5,
  });
  const stbdLightMat = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    emissive: 0x16a34a,
    emissiveIntensity: 1.5,
  });

  const hullShape = new THREE.Shape();
  hullShape.moveTo(-2.65, -8.8);
  hullShape.lineTo(2.65, -8.8);
  hullShape.quadraticCurveTo(3.15, -8.2, 3.15, -6.2);
  hullShape.lineTo(3.15, 5.0);
  hullShape.quadraticCurveTo(2.9, 8.2, 0, 10.6);
  hullShape.quadraticCurveTo(-2.9, 8.2, -3.15, 5.0);
  hullShape.lineTo(-3.15, -6.2);
  hullShape.quadraticCurveTo(-3.15, -8.2, -2.65, -8.8);
  hullShape.closePath();

  // Lower red anti-fouling band (y = -0.35 to +0.76, zero coplanar overlap with upper navy hull)
  const lowerHullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 1.02,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.08,
    bevelSegments: 1,
  });
  lowerHullGeo.rotateX(Math.PI / 2);
  const lowerHull = new THREE.Mesh(lowerHullGeo, hullRedMat);
  lowerHull.position.y = 0.68;
  group.add(lowerHull);

  // Upper deep navy hull freeboard (y = +0.86 to +2.36)
  const upperHullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 1.42,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.07,
    bevelSegments: 1,
  });
  upperHullGeo.rotateX(Math.PI / 2);
  const upperHull = new THREE.Mesh(upperHullGeo, hullNavyMat);
  upperHull.position.y = 2.28;
  upperHull.castShadow = true;
  upperHull.receiveShadow = true;
  group.add(upperHull);

  // Crisp white waterline Plimsoll stripe cleanly wrapping the seam between lower & upper hull
  const stripeGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 0.22,
    bevelEnabled: false,
  });
  stripeGeo.rotateX(Math.PI / 2);
  const waterlineStripe = new THREE.Mesh(stripeGeo, cabinWhiteMat);
  waterlineStripe.scale.set(1.03, 1, 1.015);
  waterlineStripe.position.y = 0.94;
  group.add(waterlineStripe);

  const mainDeck = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.12, 15.0), deckMat);
  mainDeck.position.set(0, 2.38, -0.4);
  mainDeck.receiveShadow = true;
  group.add(mainDeck);

  const forecastle = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.68, 3.6), hullNavyMat);
  forecastle.position.set(0, 2.74, 6.6);
  group.add(forecastle);

  const forecastleCap = new THREE.Mesh(new THREE.BoxGeometry(4.48, 0.1, 3.68), cabinWhiteMat);
  forecastleCap.position.set(0, 3.12, 6.6);
  group.add(forecastleCap);

  const bowMast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 2.8, 8), cabinWhiteMat);
  bowMast.position.set(0, 4.5, 8.0);
  group.add(bowMast);

  for (const xSide of [-2.88, 2.88]) {
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 14.2), cabinWhiteMat);
    topRail.position.set(xSide, 3.18, -0.6);
    group.add(topRail);
    const midRail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 14.2), cabinWhiteMat);
    midRail.position.set(xSide, 2.82, -0.6);
    group.add(midRail);
  }

  const hatchCoaming = new THREE.Mesh(new THREE.BoxGeometry(4.95, 0.54, 8.6), cabinWhiteMat);
  hatchCoaming.position.set(0, 2.72, 0.9);
  group.add(hatchCoaming);

  const containerSpecs = [
    { x: -1.16, y: 3.78, z: 3.05, color: 0xe64a33 },
    { x: 1.16, y: 3.78, z: 3.05, color: 0x1e84de },
    { x: -1.16, y: 3.78, z: -1.15, color: 0x14a87b },
    { x: 1.16, y: 3.78, z: -1.15, color: 0xf2b713 },
    { x: -1.16, y: 5.38, z: 2.85, color: 0x8c47e0 },
    { x: 1.16, y: 5.38, z: -0.95, color: 0xf27121 },
  ];

  for (const c of containerSpecs) {
    const cMat = new THREE.MeshStandardMaterial({
      color: c.color,
      bumpMap: mats.containerBump,
      bumpScale: 0.04,
      roughness: 0.48,
      metalness: 0.14,
    });
    const box = new THREE.Mesh(new THREE.BoxGeometry(2.12, 1.56, 3.95), cMat);
    box.position.set(c.x, c.y, c.z);
    box.castShadow = true;
    box.receiveShadow = true;
    group.add(box);
  }

  // Deck cargo crane
  const cranePedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.4, 2.6, 10),
    mats.steelTrussYellow,
  );
  cranePedestal.position.set(2.38, 3.7, 5.05);
  group.add(cranePedestal);

  const craneCab = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.95, 0.92), mats.steelTrussYellow);
  craneCab.position.set(2.38, 5.15, 5.05);
  group.add(craneCab);

  const craneJib = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 4.9), mats.steelTrussYellow);
  craneJib.position.set(2.05, 5.85, 2.85);
  craneJib.rotation.x = 0.24;
  craneJib.rotation.y = 0.12;
  group.add(craneJib);

  // Multi-deck aft wheelhouse
  const deck1 = new THREE.Mesh(new THREE.BoxGeometry(5.1, 2.22, 3.9), cabinWhiteMat);
  deck1.position.set(0, 3.58, -5.85);
  deck1.castShadow = true;
  group.add(deck1);

  const deck2 = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.84, 3.3), cabinWhiteMat);
  deck2.position.set(0, 5.62, -5.95);
  deck2.castShadow = true;
  group.add(deck2);

  const bridgeMain = new THREE.Mesh(new THREE.BoxGeometry(5.8, 1.52, 2.35), cabinWhiteMat);
  bridgeMain.position.set(0, 7.3, -5.85);
  bridgeMain.castShadow = true;
  group.add(bridgeMain);

  const bridgeRoof = new THREE.Mesh(new THREE.BoxGeometry(6.05, 0.18, 2.65), cabinWhiteMat);
  bridgeRoof.position.set(0, 8.15, -5.85);
  group.add(bridgeRoof);

  const bridgeWindows = new THREE.Mesh(new THREE.BoxGeometry(5.88, 0.7, 2.43), mats.glassCabin);
  bridgeWindows.position.set(0, 7.42, -5.85);
  group.add(bridgeWindows);

  for (const xSide of [-1, 1]) {
    const lifeboat = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.32, 1.35, 5, 10).rotateX(Math.PI / 2),
      lifeboatOrangeMat,
    );
    lifeboat.position.set(xSide * 2.68, 5.42, -6.15);
    group.add(lifeboat);

    const navLamp = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.22, 0.22),
      xSide < 0 ? portLightMat : stbdLightMat,
    );
    navLamp.position.set(xSide * 2.98, 7.48, -5.05);
    group.add(navLamp);
  }

  const funnelBase = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.72, 2.35, 12), hullRedMat);
  funnelBase.position.set(0, 9.25, -6.75);
  group.add(funnelBase);

  const funnelBand = new THREE.Mesh(
    new THREE.CylinderGeometry(0.62, 0.65, 0.45, 12),
    cabinWhiteMat,
  );
  funnelBand.position.set(0, 9.55, -6.75);
  group.add(funnelBand);

  const funnelCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.54, 0.56, 0.36, 12),
    mats.steelDarkCharcoal,
  );
  funnelCap.position.set(0, 10.55, -6.75);
  group.add(funnelCap);

  const radarMast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.14, 2.9, 8),
    cabinWhiteMat,
  );
  radarMast.position.set(0, 9.6, -5.35);
  group.add(radarMast);

  const radarBar = new THREE.Group();
  radarBar.position.set(0, 10.75, -5.35);
  radarBar.add(new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.12, 0.18), cabinWhiteMat));
  group.add(radarBar);

  const wakeMat = new THREE.MeshBasicMaterial({
    color: 0xeef9ff,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  });
  const wakeMesh = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 14.5).rotateX(-Math.PI / 2), wakeMat);
  wakeMesh.position.set(0, 0.06, -15.2);
  group.add(wakeMesh);

  const bowWaveMat = new THREE.MeshBasicMaterial({
    color: 0xf4fcff,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const bowWaveLeft = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 6.8).rotateX(-Math.PI / 2), bowWaveMat);
  bowWaveLeft.position.set(-2.35, 0.07, 6.2);
  bowWaveLeft.rotation.y = 0.42;
  group.add(bowWaveLeft);

  const bowWaveRight = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 6.8).rotateX(-Math.PI / 2), bowWaveMat);
  bowWaveRight.position.set(2.35, 0.07, 6.2);
  bowWaveRight.rotation.y = -0.42;
  group.add(bowWaveRight);

  return { group, radarBar, wakeMesh, bowWaveLeft, bowWaveRight };
}

interface TreeInstanceRecord {
  x: number;
  z: number;
  scale: number;
  rot: number;
  kind: 'conifer' | 'broadleaf';
  colorHex: number;
  currentLod: LodLevel | undefined;
}

export function buildWorldEnsemble(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  mats: BridgeMaterialLibrary,
  initialVehicles: VehicleState[],
  isSoftwareGl: boolean,
): WorldEnsemble {
  const environmentGroup = new THREE.Group();
  environmentGroup.name = 'WorldEnsemble';

  // 1. Sunlit BotW Sky Dome + Boundary-Only Perimeter Atmospheric Fog Wall
  const skyDome = createSunlitSkyDome();
  environmentGroup.add(skyDome.mesh);

  const mistColor = new THREE.Color(BRIDGE_FOG_CONFIG.colorHex);
  scene.background = mistColor;
  scene.fog = new THREE.Fog(
    BRIDGE_FOG_CONFIG.colorHex,
    BRIDGE_FOG_CONFIG.depthNear,
    BRIDGE_FOG_CONFIG.depthFar,
  );
  renderer.toneMappingExposure = 1.04;

  // 2. Vibrant Sun-Drenched Hyrule Daylight Lighting (balanced cleanly without PMREM RoomEnvironment)
  const hemiLight = new THREE.HemisphereLight(0x9ed8ff, 0x56a33e, 1.24);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff4d6, 2.75);
  sunLight.position.set(42, 52, 32);
  if (!isSoftwareGl) {
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 12;
    sunLight.shadow.camera.far = 120;
    const d = 36;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.03;
  }
  scene.add(sunLight);

  const riverBounce = new THREE.DirectionalLight(0x63defa, 0.8);
  riverBounce.position.set(-34, 18, -28);
  scene.add(riverBounce);

  // 3. Lively Animated Turquoise River Channel (subdivided mesh so rolling vertex waves animate smoothly)
  const mapLengthZ = 152;
  const waterGeo = new THREE.PlaneGeometry(36, mapLengthZ, 22, 56).rotateX(-Math.PI / 2);
  const waterMesh = new THREE.Mesh(waterGeo, mats.waterSurface);
  waterMesh.position.set(0, 0, 0);
  waterMesh.receiveShadow = true;
  environmentGroup.add(waterMesh);

  // 4. Sun-Baked Sandstone Quay Walls + Lush Hyrule Meadow Banks
  const bankTopY = BRIDGE_CONFIG.DECK_Y - 0.14;
  const quayGroup = new THREE.Group();
  for (const side of [-1, 1] as const) {
    const quayWall = new THREE.Mesh(
      new THREE.BoxGeometry(1.7, bankTopY + 2.2, mapLengthZ),
      mats.rockEmbankment,
    );
    quayWall.position.set(side * 16.5, (bankTopY - 2.2) * 0.5, 0);
    quayWall.receiveShadow = true;
    quayGroup.add(quayWall);

    const quayCoping = new THREE.Mesh(
      new THREE.BoxGeometry(2.05, 0.34, mapLengthZ),
      mats.concretePier,
    );
    quayCoping.position.set(side * 16.55, bankTopY + 0.05, 0);
    quayCoping.receiveShadow = true;
    quayGroup.add(quayCoping);

    const meadow = new THREE.Mesh(new THREE.BoxGeometry(64, 1.0, mapLengthZ), mats.grassTerrain);
    meadow.position.set(side * 49.2, bankTopY - 0.54, 0);
    meadow.receiveShadow = true;
    environmentGroup.add(meadow);
  }
  environmentGroup.add(quayGroup);

  // Instanced cast-iron nautical mooring bollards along both sandstone quay copings (2 draw calls total!)
  const bollardZs: number[] = [];
  for (let z = -42; z <= 42; z += 12) {
    if (Math.abs(z) < 8.5) continue; // Keep clear of bridge piers & approaches
    bollardZs.push(z);
  }
  const bollardCount = bollardZs.length * 2;
  const bollardPostGeo = new THREE.CylinderGeometry(0.19, 0.25, 0.62, 10);
  const bollardCapGeo = new THREE.CylinderGeometry(0.28, 0.24, 0.14, 10);
  const bollardPosts = new THREE.InstancedMesh(bollardPostGeo, mats.steelDarkCharcoal, bollardCount);
  const bollardCaps = new THREE.InstancedMesh(bollardCapGeo, mats.pulleyOrange, bollardCount);
  const bMat4 = new THREE.Matrix4();
  let bSlot = 0;
  for (const side of [-1, 1] as const) {
    for (const z of bollardZs) {
      bMat4.makeTranslation(side * 16.05, bankTopY + 0.48, z);
      bollardPosts.setMatrixAt(bSlot, bMat4);
      bMat4.makeTranslation(side * 16.05, bankTopY + 0.82, z);
      bollardCaps.setMatrixAt(bSlot, bMat4);
      bSlot++;
    }
  }
  bollardPosts.instanceMatrix.needsUpdate = true;
  bollardCaps.instanceMatrix.needsUpdate = true;
  bollardPosts.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, bankTopY + 1, 0), 90);
  bollardCaps.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, bankTopY + 1, 0), 90);
  environmentGroup.add(bollardPosts, bollardCaps);

  // 5. Dynamic 3-Tier InstancedMesh Tree LOD Manager (Lush BotW Pines, Meadow Trees, Amber & Cherry Blossoms)
  const rand = makeDeterministicRandom(9207);
  const coniferPalette = [0x1c6e38, 0x268540, 0x185c36, 0x2f9946, 0x207a42];
  const broadleafPalette = [0x3ca637, 0x6ac232, 0xe89e1c, 0xd9483b, 0x2a945b, 0xe66488];

  const treeRecords: TreeInstanceRecord[] = [];
  for (let i = 0; i < 84; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const x = side * (20.0 + rand() * 38);
    const zSign = rand() > 0.5 ? 1 : -1;
    const z = zSign * (8.8 + rand() * 54);
    const scale = 0.8 + rand() * 0.62;
    const rot = rand() * Math.PI * 2;
    const isConifer = i % 2 === 0;
    treeRecords.push({
      x,
      z,
      scale,
      rot,
      kind: isConifer ? 'conifer' : 'broadleaf',
      colorHex: isConifer
        ? coniferPalette[i % coniferPalette.length]
        : broadleafPalette[i % broadleafPalette.length],
      currentLod: undefined,
    });
  }

  const maxConifers = treeRecords.filter((t) => t.kind === 'conifer').length;
  const maxBroadleaf = treeRecords.length - maxConifers;

  const barkMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: mats.barkMap,
    roughness: 0.9,
    metalness: 0.02,
  });
  const coniferLeafMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: mats.foliageMap,
    roughness: 0.82,
    metalness: 0.02,
  });
  const broadleafMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: mats.foliageMap,
    roughness: 0.78,
    metalness: 0.02,
  });

  // Organically sculpt broadleaf crown spheres & scalloped conifer skirts (zero extra draw calls!)
  const sculptBroadleafGeo = (radius: number, detail: number, seed: number): THREE.BufferGeometry => {
    const geo = new THREE.IcosahedronGeometry(radius, detail);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const len = Math.hypot(x, y, z) || 1;
      const nx = x / len;
      const ny = y / len;
      const nz = z / len;
      const puff =
        1.0 +
        0.13 * Math.sin(nx * 4.2 + seed) * Math.cos(nz * 4.0 - seed * 0.7) +
        0.08 * Math.sin(ny * 5.0 + nx * 3.1);
      // Slightly flatten canopy underside for authentic BotW painted tree volume
      const yScale = ny < -0.15 ? 0.84 : 1.04;
      pos.setXYZ(i, x * puff, y * puff * yScale, z * puff);
    }
    geo.computeVertexNormals();
    return geo;
  };

  const sculptPineConeGeo = (radius: number, height: number, radialSegs: number): THREE.BufferGeometry => {
    const geo = new THREE.ConeGeometry(radius, height, radialSegs, 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (y < -height * 0.35) {
        const ang = Math.atan2(z, x);
        const flare = 1.0 + 0.1 * Math.cos(ang * (radialSegs * 0.5));
        const droop = -0.14 * Math.abs(Math.sin(ang * (radialSegs * 0.5)));
        pos.setXYZ(i, x * flare, y + droop, z * flare);
      }
    }
    geo.computeVertexNormals();
    return geo;
  };

  // Conifer LOD 0 (High: furrowed trunk + 3 scalloped BotW pine tiers)
  const c0Trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.35, 2.5, 6), barkMat, maxConifers);
  const c0Tier1 = new THREE.InstancedMesh(sculptPineConeGeo(2.12, 3.15, 8), coniferLeafMat, maxConifers);
  const c0Tier2 = new THREE.InstancedMesh(sculptPineConeGeo(1.62, 2.75, 8), coniferLeafMat, maxConifers);
  const c0Tier3 = new THREE.InstancedMesh(sculptPineConeGeo(1.08, 2.25, 7), coniferLeafMat, maxConifers);

  // Conifer LOD 1 (Medium: trunk + 1 clean 6-sided cone — 65% fewer triangles)
  const c1Trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.32, 2.4, 5), barkMat, maxConifers);
  const c1Cone = new THREE.InstancedMesh(new THREE.ConeGeometry(2.0, 5.8, 6), coniferLeafMat, maxConifers);

  // Conifer LOD 2 (Low Silhouette in mist: 1 single 5-sided cone, no trunk)
  const c2Cone = new THREE.InstancedMesh(new THREE.ConeGeometry(1.95, 6.2, 5), coniferLeafMat, maxConifers);

  // Broadleaf LOD 0 (High: trunk + 4 sculpted painterly asymmetric canopy clusters)
  const b0Trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.38, 3.1, 6), barkMat, maxBroadleaf);
  const b0CrownA = new THREE.InstancedMesh(sculptBroadleafGeo(1.88, 1, 1.3), broadleafMat, maxBroadleaf);
  const b0CrownB = new THREE.InstancedMesh(sculptBroadleafGeo(1.46, 1, 2.7), broadleafMat, maxBroadleaf);
  const b0CrownC = new THREE.InstancedMesh(sculptBroadleafGeo(1.38, 1, 4.1), broadleafMat, maxBroadleaf);
  const b0CrownD = new THREE.InstancedMesh(sculptBroadleafGeo(1.18, 1, 5.5), broadleafMat, maxBroadleaf);

  // Broadleaf LOD 1 (Medium: trunk + 1 sculpted rounded canopy — 70% fewer crown tris, organic silhouette)
  const b1Trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.34, 3.0, 5), barkMat, maxBroadleaf);
  const b1Crown = new THREE.InstancedMesh(sculptBroadleafGeo(2.26, 1, 3.2), broadleafMat, maxBroadleaf);

  // Broadleaf LOD 2 (Low Silhouette in mist: grounded 4-sided trunk + rounded dodecahedron crown)
  const b2Trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.34, 3.0, 4), barkMat, maxBroadleaf);
  const b2Crown = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(2.2, 0), broadleafMat, maxBroadleaf);

  const treeMeshSpecs: Array<{ mesh: THREE.InstancedMesh; hasColor: boolean; max: number }> = [
    { mesh: c0Trunk, hasColor: false, max: maxConifers },
    { mesh: c0Tier1, hasColor: true, max: maxConifers },
    { mesh: c0Tier2, hasColor: true, max: maxConifers },
    { mesh: c0Tier3, hasColor: true, max: maxConifers },
    { mesh: c1Trunk, hasColor: false, max: maxConifers },
    { mesh: c1Cone, hasColor: true, max: maxConifers },
    { mesh: c2Cone, hasColor: true, max: maxConifers },
    { mesh: b0Trunk, hasColor: false, max: maxBroadleaf },
    { mesh: b0CrownA, hasColor: true, max: maxBroadleaf },
    { mesh: b0CrownB, hasColor: true, max: maxBroadleaf },
    { mesh: b0CrownC, hasColor: true, max: maxBroadleaf },
    { mesh: b0CrownD, hasColor: true, max: maxBroadleaf },
    { mesh: b1Trunk, hasColor: false, max: maxBroadleaf },
    { mesh: b1Crown, hasColor: true, max: maxBroadleaf },
    { mesh: b2Trunk, hasColor: false, max: maxBroadleaf },
    { mesh: b2Crown, hasColor: true, max: maxBroadleaf },
  ];

  // CRITICAL Chrome/ANGLE bulletproofing:
  // Pre-allocate EVERY instanceMatrix & instanceColor slot upfront so instanceColor is NEVER null
  // on any LOD bucket sharing coniferLeafMat/broadleafMat (prevents intermittent missing trees in Chrome!).
  const initIdentity = new THREE.Matrix4();
  const initWhite = new THREE.Color(0xffffff);
  const treeWorldBounds = new THREE.Sphere(new THREE.Vector3(0, bankTopY + 4, 0), 130);
  for (const spec of treeMeshSpecs) {
    const { mesh, hasColor, max } = spec;
    for (let i = 0; i < max; i++) {
      mesh.setMatrixAt(i, initIdentity);
      if (hasColor) {
        mesh.setColorAt(i, initWhite);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
    mesh.boundingSphere = treeWorldBounds;
    mesh.frustumCulled = false;
    mesh.count = 0;
    environmentGroup.add(mesh);
  }

  // 6. 3-Tier LOD Vehicles with Shared Geometries/Materials
  const sharedVehicleAssets = createSharedVehicleAssets(mats);
  const vehicleRigs = new Map<number, VehicleRig>();
  for (const v of initialVehicles) {
    const rig = createVehicleRig(v, mats, sharedVehicleAssets);
    environmentGroup.add(rig.group);
    vehicleRigs.set(v.id, rig);
  }

  // 7. Detailed Cargo Ship
  const boatRig = buildCargoShip(mats);
  environmentGroup.add(boatRig.group);

  // 8. Install Stylized Cartoon Contour + Depth/World-Boundary Fog Shader Patch on World Materials
  const flatMaterials = new Set<THREE.Material>([
    mats.asphaltRoad,
    mats.asphaltApproach,
    mats.grassTerrain,
    mats.contactShadowMat,
  ]);
  applyDepthBoundaryFogToObject(environmentGroup, BRIDGE_FOG_CONFIG, flatMaterials, 0.78);

  // Reusable scratch objects (zero per-frame heap allocations)
  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();
  const lastTreeCamPos = new THREE.Vector3(1e6, 1e6, 1e6);
  const vehiclesByTier: [number, number, number, number] = [0, 0, 0, 0];
  const treesByTier: [number, number, number, number] = [0, 0, 0, 0];

  const updateTreesLod = (cameraPos: THREE.Vector3, force = false) => {
    if (!force && cameraPos.distanceToSquared(lastTreeCamPos) < 1.5) {
      return;
    }
    lastTreeCamPos.copy(cameraPos);

    let c0Idx = 0;
    let c1Idx = 0;
    let c2Idx = 0;
    let b0Idx = 0;
    let b1Idx = 0;
    let b2Idx = 0;
    treesByTier[0] = 0;
    treesByTier[1] = 0;
    treesByTier[2] = 0;
    treesByTier[3] = 0;

    for (const p of treeRecords) {
      const dx = p.x - cameraPos.x;
      const dy = bankTopY + 3.0 - cameraPos.y;
      const dz = p.z - cameraPos.z;
      const dist = Math.hypot(dx, dy, dz);

      const lod = computeLodLevel(
        dist,
        p.x,
        p.z,
        p.currentLod,
        TREE_LOD_THRESHOLDS,
        BRIDGE_FOG_CONFIG,
      );
      p.currentLod = lod;
      treesByTier[lod]++;

      if (lod === 3) continue; // Fully hidden in fog — culled!

      const baseCol = tmpColor.setHex(p.colorHex);

      if (p.kind === 'conifer') {
        if (lod === 0) {
          dummy.position.set(p.x, bankTopY + 1.15 * p.scale, p.z);
          dummy.rotation.set(0, p.rot, 0);
          dummy.scale.setScalar(p.scale);
          dummy.updateMatrix();
          c0Trunk.setMatrixAt(c0Idx, dummy.matrix);

          const tiers = [
            { mesh: c0Tier1, y: 3.1, brighten: 0.0 },
            { mesh: c0Tier2, y: 4.9, brighten: 0.06 },
            { mesh: c0Tier3, y: 6.45, brighten: 0.12 },
          ];
          for (const t of tiers) {
            dummy.position.set(p.x, bankTopY + t.y * p.scale, p.z);
            dummy.rotation.set(0, p.rot + t.y, 0);
            dummy.scale.setScalar(p.scale);
            dummy.updateMatrix();
            t.mesh.setMatrixAt(c0Idx, dummy.matrix);
            t.mesh.setColorAt(
              c0Idx,
              baseCol.clone().offsetHSL(0.01 * t.brighten, 0.03, t.brighten * 0.45),
            );
          }
          c0Idx++;
        } else if (lod === 1) {
          dummy.position.set(p.x, bankTopY + 1.15 * p.scale, p.z);
          dummy.rotation.set(0, p.rot, 0);
          dummy.scale.setScalar(p.scale);
          dummy.updateMatrix();
          c1Trunk.setMatrixAt(c1Idx, dummy.matrix);

          dummy.position.set(p.x, bankTopY + 4.7 * p.scale, p.z);
          dummy.updateMatrix();
          c1Cone.setMatrixAt(c1Idx, dummy.matrix);
          c1Cone.setColorAt(c1Idx, baseCol);
          c1Idx++;
        } else {
          dummy.position.set(p.x, bankTopY + 4.3 * p.scale, p.z);
          dummy.rotation.set(0, p.rot, 0);
          dummy.scale.setScalar(p.scale);
          dummy.updateMatrix();
          c2Cone.setMatrixAt(c2Idx, dummy.matrix);
          c2Cone.setColorAt(c2Idx, baseCol);
          c2Idx++;
        }
      } else {
        if (lod === 0) {
          dummy.position.set(p.x, bankTopY + 1.5 * p.scale, p.z);
          dummy.rotation.set(0, p.rot, 0);
          dummy.scale.setScalar(p.scale);
          dummy.updateMatrix();
          b0Trunk.setMatrixAt(b0Idx, dummy.matrix);

          const cosR = Math.cos(p.rot);
          const sinR = Math.sin(p.rot);
          const clusters = [
            { mesh: b0CrownA, dx: 0, dy: 4.5, dz: 0, sx: 1.05, sy: 0.92, sz: 1.05, hShift: -0.02, lBoost: 0.08 },
            { mesh: b0CrownB, dx: 1.12, dy: 3.9, dz: 0.6, sx: 1.0, sy: 0.88, sz: 0.95, hShift: 0.0, lBoost: 0.0 },
            { mesh: b0CrownC, dx: -1.08, dy: 4.05, dz: -0.52, sx: 0.95, sy: 0.9, sz: 1.0, hShift: 0.02, lBoost: -0.07 },
            { mesh: b0CrownD, dx: -0.25, dy: 5.45, dz: 0.42, sx: 0.92, sy: 0.86, sz: 0.92, hShift: -0.025, lBoost: 0.13 },
          ];
          for (const c of clusters) {
            const rx = c.dx * cosR - c.dz * sinR;
            const rz = c.dx * sinR + c.dz * cosR;
            dummy.position.set(p.x + rx * p.scale, bankTopY + c.dy * p.scale, p.z + rz * p.scale);
            dummy.rotation.set(0.15, p.rot + c.dy, 0.1);
            dummy.scale.set(p.scale * c.sx, p.scale * c.sy, p.scale * c.sz);
            dummy.updateMatrix();
            c.mesh.setMatrixAt(b0Idx, dummy.matrix);
            c.mesh.setColorAt(b0Idx, baseCol.clone().offsetHSL(c.hShift, 0.05, c.lBoost));
          }
          b0Idx++;
        } else if (lod === 1) {
          dummy.position.set(p.x, bankTopY + 1.5 * p.scale, p.z);
          dummy.rotation.set(0, p.rot, 0);
          dummy.scale.setScalar(p.scale);
          dummy.updateMatrix();
          b1Trunk.setMatrixAt(b1Idx, dummy.matrix);

          dummy.position.set(p.x, bankTopY + 4.35 * p.scale, p.z);
          dummy.scale.set(p.scale * 1.12, p.scale * 0.92, p.scale * 1.12);
          dummy.updateMatrix();
          b1Crown.setMatrixAt(b1Idx, dummy.matrix);
          b1Crown.setColorAt(b1Idx, baseCol);
          b1Idx++;
        } else {
          dummy.position.set(p.x, bankTopY + 1.5 * p.scale, p.z);
          dummy.rotation.set(0, p.rot, 0);
          dummy.scale.setScalar(p.scale);
          dummy.updateMatrix();
          b2Trunk.setMatrixAt(b2Idx, dummy.matrix);

          dummy.position.set(p.x, bankTopY + 4.25 * p.scale, p.z);
          dummy.scale.set(p.scale * 1.12, p.scale * 0.92, p.scale * 1.12);
          dummy.updateMatrix();
          b2Crown.setMatrixAt(b2Idx, dummy.matrix);
          b2Crown.setColorAt(b2Idx, baseCol);
          b2Idx++;
        }
      }
    }

    const syncCount = (mesh: THREE.InstancedMesh, count: number, hasColor = true) => {
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      if (hasColor && mesh.instanceColor) {
        mesh.instanceColor.needsUpdate = true;
      }
    };

    syncCount(c0Trunk, c0Idx, false);
    syncCount(c0Tier1, c0Idx);
    syncCount(c0Tier2, c0Idx);
    syncCount(c0Tier3, c0Idx);
    syncCount(c1Trunk, c1Idx, false);
    syncCount(c1Cone, c1Idx);
    syncCount(c2Cone, c2Idx);

    syncCount(b0Trunk, b0Idx, false);
    syncCount(b0CrownA, b0Idx);
    syncCount(b0CrownB, b0Idx);
    syncCount(b0CrownC, b0Idx);
    syncCount(b0CrownD, b0Idx);
    syncCount(b1Trunk, b1Idx, false);
    syncCount(b1Crown, b1Idx);
    syncCount(b2Trunk, b2Idx, false);
    syncCount(b2Crown, b2Idx);
  };

  const forceReuploadInstancedBuffers = (cameraPos: THREE.Vector3) => {
    updateTreesLod(cameraPos, true);
    for (const spec of treeMeshSpecs) {
      spec.mesh.instanceMatrix.needsUpdate = true;
      if (spec.mesh.instanceColor) {
        spec.mesh.instanceColor.needsUpdate = true;
      }
    }
    bollardPosts.instanceMatrix.needsUpdate = true;
    bollardCaps.instanceMatrix.needsUpdate = true;
  };

  const updateVehicles = (vehicles: VehicleState[], cameraPos: THREE.Vector3) => {
    vehiclesByTier[0] = 0;
    vehiclesByTier[1] = 0;
    vehiclesByTier[2] = 0;
    vehiclesByTier[3] = 0;

    for (const v of vehicles) {
      const rig = vehicleRigs.get(v.id);
      if (!rig) continue;

      const dist = Math.hypot(
        v.x - cameraPos.x,
        BRIDGE_CONFIG.DECK_Y + 1.0 - cameraPos.y,
        v.z - cameraPos.z,
      );
      const lod = computeLodLevel(
        dist,
        v.x,
        v.z,
        rig.currentLod,
        VEHICLE_LOD_THRESHOLDS,
        BRIDGE_FOG_CONFIG,
      );
      rig.currentLod = lod;
      vehiclesByTier[lod]++;

      if (lod === 3) {
        rig.group.visible = false;
        continue;
      }

      rig.group.visible = true;
      rig.lodHigh.visible = lod === 0;
      rig.lodMed.visible = lod === 1;
      rig.lodLow.visible = lod === 2;

      rig.group.position.set(v.x, BRIDGE_CONFIG.DECK_Y, v.z);
      rig.group.rotation.y = v.direction === 1 ? 0 : Math.PI;

      if (lod === 0 && v.speed > 0.2) {
        rig.group.position.y += Math.sin(v.x * 1.4 + v.id) * 0.01;
      }

      // Only spin visible LOD tier wheels
      if (lod === 0) {
        for (const w of rig.wheelsHigh) {
          w.rotation.z = -v.wheelAngle;
        }
      } else if (lod === 1) {
        for (const w of rig.wheelsMed) {
          w.rotation.z = -v.wheelAngle;
        }
      }

      rig.brakeLightMat.emissiveIntensity = v.braking ? 3.2 : 0.25;
    }
  };

  const updateBoat = (boat: BoatState, elapsed: number) => {
    const bobY = Math.sin(elapsed * 1.45) * 0.09;
    const rollZ = Math.sin(elapsed * 1.05 + 0.6) * 0.016;
    const pitchX = Math.cos(elapsed * 1.25) * 0.008;

    boatRig.group.position.set(0, bobY, boat.z);
    boatRig.group.rotation.set(pitchX, boat.direction === 1 ? 0 : Math.PI, rollZ);
    boatRig.radarBar.rotation.y = elapsed * 2.4;

    const wakeFactor = Math.min(1, boat.speed / 4.2);
    const wakeMat = boatRig.wakeMesh.material as THREE.MeshBasicMaterial;
    wakeMat.opacity = 0.06 + wakeFactor * 0.34;
    boatRig.wakeMesh.scale.set(0.85 + wakeFactor * 0.25, 1, 0.55 + wakeFactor * 0.65);

    const bowMat = boatRig.bowWaveLeft.material as THREE.MeshBasicMaterial;
    bowMat.opacity = 0.04 + wakeFactor * 0.44;
  };

  const updateWater = (elapsed: number) => {
    mats.waterSurface.uniforms.uTime.value = elapsed;
    skyDome.material.uniforms.uTime.value = elapsed;
  };

  const getLodStats = (): LodStatsSnapshot => ({
    vehiclesByTier: [...vehiclesByTier] as [number, number, number, number],
    treesByTier: [...treesByTier] as [number, number, number, number],
    fogMode: 'depth-and-boundary',
  });

  const dispose = () => {
    scene.remove(hemiLight);
    scene.remove(sunLight);
    scene.remove(riverBounce);
    sharedVehicleAssets.dispose();
    const sharedMats = new Set<THREE.Material>([
      mats.asphaltRoad,
      mats.asphaltApproach,
      mats.concretePier,
      mats.concreteWetBase,
      mats.steelTowerBlue,
      mats.steelTrussYellow,
      mats.steelDarkCharcoal,
      mats.steelGalvanized,
      mats.steelMachined,
      mats.steelBrakeRed,
      mats.pulleyOrange,
      mats.cableWireRope,
      mats.walkwayPlate,
      mats.barrierStripes,
      mats.clearanceSign,
      mats.glassCabin,
      mats.glassVehicle,
      mats.waterSurface,
      mats.grassTerrain,
      mats.rockEmbankment,
      mats.promenadeCobble,
      mats.timberWood,
      mats.terracottaRoof,
      mats.contactShadowMat,
      sharedVehicleAssets.darkTrimMat,
      sharedVehicleAssets.chromeMat,
      sharedVehicleAssets.tireMat,
      sharedVehicleAssets.plateMat,
      sharedVehicleAssets.headLightMat,
      sharedVehicleAssets.cargoBoxMat,
    ]);
    const sharedGeos = new Set<THREE.BufferGeometry>([
      sharedVehicleAssets.wheelSedanHigh.tire,
      sharedVehicleAssets.wheelSedanHigh.rim,
      sharedVehicleAssets.wheelSedanHigh.hub,
      sharedVehicleAssets.wheelSuvHigh.tire,
      sharedVehicleAssets.wheelSuvHigh.rim,
      sharedVehicleAssets.wheelSuvHigh.hub,
      sharedVehicleAssets.wheelTruckHigh.tire,
      sharedVehicleAssets.wheelTruckHigh.rim,
      sharedVehicleAssets.wheelTruckHigh.hub,
      sharedVehicleAssets.wheelSedanMed,
      sharedVehicleAssets.wheelSuvMed,
      sharedVehicleAssets.wheelTruckMed,
    ]);
    environmentGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
        if (!sharedGeos.has(obj.geometry)) {
          obj.geometry.dispose();
        }
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => {
            if (!sharedMats.has(m)) m.dispose();
          });
        } else if (!sharedMats.has(obj.material)) {
          obj.material.dispose();
        }
      }
    });
  };

  return {
    environmentGroup,
    updateVehicles,
    updateTreesLod,
    forceReuploadInstancedBuffers,
    updateBoat,
    updateWater,
    getLodStats,
    dispose,
  };
}
