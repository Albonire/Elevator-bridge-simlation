import * as THREE from 'three';
import {
  BRIDGE_CONFIG,
  getWinchCenterX,
  type BridgeSimulationState,
  type CableKinematics,
} from '../sim/bridgePhysics';
import type { BridgeMaterialLibrary } from './textures';

export interface AnimatedCableRig {
  side: -1 | 1;
  zSign: -1 | 1;
  upperSheaveWheel: THREE.Group;
  lowerWinchDrum: THREE.Group;
  outerFlywheel: THREE.Group;
  pinionGear: THREE.Group;
  diagonalCableMesh: THREE.Mesh;
  verticalCableMesh: THREE.Mesh;
  turnbuckleMesh: THREE.Mesh;
}

export interface TrafficGateRig {
  barrierPivot: THREE.Group;
  barrierLamps: THREE.MeshStandardMaterial[];
  redSignalMat: THREE.MeshStandardMaterial;
  amberSignalMat: THREE.MeshStandardMaterial;
  greenSignalMat: THREE.MeshStandardMaterial;
}

export interface DrawbridgeAssembly {
  root: THREE.Group;
  westLeafPivot: THREE.Group;
  eastLeafPivot: THREE.Group;
  cableRigs: AnimatedCableRig[];
  gates: TrafficGateRig[];
  aviationBeacons: THREE.MeshStandardMaterial[];
  updateFromState: (state: BridgeSimulationState) => void;
}

const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();

/** Builds a detailed extruded involute-style spur gear for the winch reduction drive. */
function buildSpurGear(
  pitchRadius: number,
  teethCount: number,
  thickness: number,
  mat: THREE.Material,
  hubMat: THREE.Material,
): THREE.Group {
  const group = new THREE.Group();
  const shape = new THREE.Shape();
  const outerR = pitchRadius * 1.12;
  const rootR = pitchRadius * 0.88;
  const step = (Math.PI * 2) / teethCount;

  for (let i = 0; i < teethCount; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.22;
    const a2 = a0 + step * 0.34;
    const a3 = a0 + step * 0.66;
    const a4 = a0 + step * 0.78;
    if (i === 0) {
      shape.moveTo(Math.cos(a0) * rootR, Math.sin(a0) * rootR);
    } else {
      shape.lineTo(Math.cos(a0) * rootR, Math.sin(a0) * rootR);
    }
    shape.lineTo(Math.cos(a1) * rootR, Math.sin(a1) * rootR);
    shape.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
    shape.lineTo(Math.cos(a3) * outerR, Math.sin(a3) * outerR);
    shape.lineTo(Math.cos(a4) * rootR, Math.sin(a4) * rootR);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.012,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -thickness * 0.5);
  const gearMesh = new THREE.Mesh(geo, mat);
  gearMesh.castShadow = true;
  group.add(gearMesh);

  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(pitchRadius * 0.34, pitchRadius * 0.34, thickness * 1.4, 14).rotateX(
      Math.PI / 2,
    ),
    hubMat,
  );
  group.add(hub);

  return group;
}

/** Builds a detailed grooved pulley sheave with 6 spokes, flange walls, hub bolts, and machined axle. */
function buildGroovedSheave(
  radius: number,
  thickness: number,
  mats: BridgeMaterialLibrary,
): THREE.Group {
  const group = new THREE.Group();

  const rimProfile = [
    new THREE.Vector2(radius * 0.72, -thickness * 0.5),
    new THREE.Vector2(radius * 1.12, -thickness * 0.5),
    new THREE.Vector2(radius * 1.12, -thickness * 0.28),
    new THREE.Vector2(radius * 0.96, -thickness * 0.1),
    new THREE.Vector2(radius * 0.96, thickness * 0.1),
    new THREE.Vector2(radius * 1.12, thickness * 0.28),
    new THREE.Vector2(radius * 1.12, thickness * 0.5),
    new THREE.Vector2(radius * 0.72, thickness * 0.5),
    new THREE.Vector2(radius * 0.72, -thickness * 0.5),
  ];
  const rimGeo = new THREE.LatheGeometry(rimProfile, 32);
  rimGeo.rotateX(Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, mats.pulleyOrange);
  rim.castShadow = true;
  rim.receiveShadow = true;
  group.add(rim);

  const spokeGeo = new THREE.BoxGeometry(radius * 1.48, radius * 0.14, thickness * 0.42);
  for (let i = 0; i < 3; i++) {
    const spoke = new THREE.Mesh(spokeGeo, mats.pulleyOrange);
    spoke.rotation.z = (i * Math.PI) / 3;
    spoke.castShadow = true;
    group.add(spoke);
  }

  const hubGeo = new THREE.CylinderGeometry(radius * 0.26, radius * 0.26, thickness * 1.15, 20);
  hubGeo.rotateX(Math.PI / 2);
  const hub = new THREE.Mesh(hubGeo, mats.steelDarkCharcoal);
  group.add(hub);

  const pinGeo = new THREE.CylinderGeometry(radius * 0.12, radius * 0.12, thickness * 1.45, 16);
  pinGeo.rotateX(Math.PI / 2);
  const pin = new THREE.Mesh(pinGeo, mats.steelMachined);
  group.add(pin);

  const boltGeo = new THREE.CylinderGeometry(0.032, 0.032, thickness * 1.24, 6);
  boltGeo.rotateX(Math.PI / 2);
  const boltsMesh = new THREE.InstancedMesh(boltGeo, mats.steelGalvanized, 6);
  const boltM = new THREE.Matrix4();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    boltM.makeTranslation(Math.cos(a) * radius * 0.19, Math.sin(a) * radius * 0.19, 0);
    boltsMesh.setMatrixAt(i, boltM);
  }
  boltsMesh.instanceMatrix.needsUpdate = true;
  group.add(boltsMesh);

  return group;
}

/** Builds a detailed structural H-beam column with stiffener plates and riveted splice plates. */
function buildHBeamColumn(
  height: number,
  width: number,
  depth: number,
  mat: THREE.Material,
  boltMat: THREE.Material,
): THREE.Group {
  const group = new THREE.Group();
  const flangeT = width * 0.18;
  const webT = depth * 0.22;

  const flangeGeo = new THREE.BoxGeometry(flangeT, height, depth);
  const f1 = new THREE.Mesh(flangeGeo, mat);
  f1.position.x = -(width - flangeT) / 2;
  f1.castShadow = true;
  f1.receiveShadow = true;
  group.add(f1);

  const f2 = new THREE.Mesh(flangeGeo, mat);
  f2.position.x = (width - flangeT) / 2;
  f2.castShadow = true;
  f2.receiveShadow = true;
  group.add(f2);

  const webGeo = new THREE.BoxGeometry(width - flangeT * 1.8, height, webT);
  const web = new THREE.Mesh(webGeo, mat);
  web.castShadow = true;
  web.receiveShadow = true;
  group.add(web);

  const stiffGeo = new THREE.BoxGeometry(width * 0.96, 0.075, depth * 0.94);
  const count = Math.max(2, Math.floor(height / 2.0));
  for (let i = 1; i < count; i++) {
    const stiff = new THREE.Mesh(stiffGeo, mat);
    stiff.position.y = -height / 2 + (i * height) / count;
    group.add(stiff);
  }

  // Mid-height structural bolted splice plates
  const spliceGeo = new THREE.BoxGeometry(width * 1.06, 0.56, depth * 0.65);
  const splice = new THREE.Mesh(spliceGeo, boltMat);
  splice.position.y = -height * 0.08;
  group.add(splice);

  return group;
}

function buildStrutBetween(
  a: THREE.Vector3,
  b: THREE.Vector3,
  thickness: number,
  mat: THREE.Material,
): THREE.Mesh {
  const dist = a.distanceTo(b);
  const geo = new THREE.BoxGeometry(thickness, dist, thickness);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  const dir = _dir.copy(b).sub(a).normalize();
  mesh.quaternion.setFromUnitVectors(_up, dir);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Builds one pivoting drawbridge leaf with asphalt deck, raised diamond-plate walkways,
 * yellow Warren under-deck steel trusses with sway bracing, riveted gussets,
 * steel finger expansion joints, bolted guardrails, and forged cable anchor clevises.
 */
function buildDrawbridgeLeaf(side: -1 | 1, mats: BridgeMaterialLibrary): THREE.Group {
  const leafGroup = new THREE.Group();
  const { HALF_SPAN, DECK_Y, HINGE_Y, ANCHOR_DIST, ANCHOR_DY, CABLE_Z } = BRIDGE_CONFIG;
  const dirSign = -side;
  const deckRelY = DECK_Y - HINGE_Y; // +0.48m above pivot

  // 1. Structural steel box deck girder slab
  const slabThickness = 0.36;
  const deckWidth = 8.72;
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(HALF_SPAN - 0.06, slabThickness, deckWidth),
    mats.steelDarkCharcoal,
  );
  slab.position.set(dirSign * (HALF_SPAN * 0.5), deckRelY - slabThickness * 0.5 - 0.02, 0);
  slab.castShadow = true;
  slab.receiveShadow = true;
  leafGroup.add(slab);

  // 2. Asphalt roadway wearing surface
  const roadGeo = new THREE.PlaneGeometry(HALF_SPAN - 0.08, 6.4);
  roadGeo.rotateX(-Math.PI / 2);
  const road = new THREE.Mesh(roadGeo, mats.asphaltRoad);
  road.position.set(dirSign * (HALF_SPAN * 0.5), deckRelY + 0.012, 0);
  road.receiveShadow = true;
  leafGroup.add(road);

  // 3. Raised steel checkerplate pedestrian sidewalks + yellow safety curbs (zero overlap)
  const sidewalkGeo = new THREE.BoxGeometry(HALF_SPAN - 0.08, 0.16, 1.09);
  const curbGeo = new THREE.BoxGeometry(HALF_SPAN - 0.1, 0.18, 0.1);
  for (const zSign of [-1, 1] as const) {
    const sw = new THREE.Mesh(sidewalkGeo, mats.walkwayPlate);
    sw.position.set(dirSign * (HALF_SPAN * 0.5), deckRelY + 0.08, zSign * 3.815);
    sw.castShadow = true;
    sw.receiveShadow = true;
    leafGroup.add(sw);

    const curb = new THREE.Mesh(curbGeo, mats.steelTrussYellow);
    curb.position.set(dirSign * (HALF_SPAN * 0.5), deckRelY + 0.09, zSign * 3.22);
    leafGroup.add(curb);
  }

  // 4. Interlocking steel finger expansion joint (instanced for 1 draw call per leaf)
  const fingerGeo = new THREE.BoxGeometry(0.24, 0.06, 0.22);
  const fingerZs: number[] = [];
  for (let z = -3.0; z <= 3.0; z += 0.52) fingerZs.push(z);
  const fingerInst = new THREE.InstancedMesh(fingerGeo, mats.steelGalvanized, fingerZs.length);
  const fMat4 = new THREE.Matrix4();
  fingerZs.forEach((z, idx) => {
    const zOff = side === -1 ? z : z + 0.26;
    fMat4.makeTranslation(dirSign * (HALF_SPAN - 0.04), deckRelY + 0.006, zOff);
    fingerInst.setMatrixAt(idx, fMat4);
  });
  fingerInst.instanceMatrix.needsUpdate = true;
  leafGroup.add(fingerInst);
  const endPlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.34, 8.6),
    mats.steelDarkCharcoal,
  );
  endPlate.position.set(dirSign * (HALF_SPAN - 0.08), deckRelY - 0.2, 0);
  leafGroup.add(endPlate);

  // 5. Recessed heavy trunnion hinge axle
  const axleGeo = new THREE.CylinderGeometry(0.16, 0.16, 9.4, 18);
  axleGeo.rotateX(Math.PI / 2);
  const axle = new THREE.Mesh(axleGeo, mats.steelMachined);
  axle.castShadow = true;
  leafGroup.add(axle);

  // 6. Signature Safety-Yellow Inverted Warren Under-Deck Steel Trusses with cross & diagonal sway bracing
  const trussBottomY = deckRelY - 2.12;
  const trussTopY = deckRelY - 0.36;
  const trussStart = 1.05;
  const trussEnd = HALF_SPAN - 0.72;
  const bays = 4;
  const bayLen = (trussEnd - trussStart) / bays;

  for (const zSign of [-1, 1] as const) {
    const tz = zSign * 4.18;

    const topChord = new THREE.Mesh(
      new THREE.BoxGeometry(trussEnd - trussStart + 0.9, 0.24, 0.24),
      mats.steelTrussYellow,
    );
    topChord.position.set(dirSign * ((trussStart + trussEnd) * 0.5), trussTopY, tz);
    topChord.castShadow = true;
    leafGroup.add(topChord);

    const botStart = trussStart + bayLen * 0.45;
    const botEnd = trussEnd - bayLen * 0.45;
    const botChord = new THREE.Mesh(
      new THREE.BoxGeometry(botEnd - botStart + 0.22, 0.25, 0.25),
      mats.steelTrussYellow,
    );
    botChord.position.set(dirSign * ((botStart + botEnd) * 0.5), trussBottomY, tz);
    botChord.castShadow = true;
    leafGroup.add(botChord);

    for (let i = 0; i < bays; i++) {
      const xTop0 = dirSign * (trussStart + i * bayLen);
      const xTop1 = dirSign * (trussStart + (i + 1) * bayLen);
      const xBotMid = dirSign * (trussStart + (i + 0.5) * bayLen);

      const pT0 = new THREE.Vector3(xTop0, trussTopY, tz);
      const pT1 = new THREE.Vector3(xTop1, trussTopY, tz);
      const pBM = new THREE.Vector3(xBotMid, trussBottomY, tz);

      leafGroup.add(buildStrutBetween(pT0, pBM, 0.18, mats.steelTrussYellow));
      leafGroup.add(buildStrutBetween(pBM, pT1, 0.18, mats.steelTrussYellow));

      const pTMid = new THREE.Vector3(xBotMid, trussTopY, tz);
      leafGroup.add(buildStrutBetween(pBM, pTMid, 0.14, mats.steelTrussYellow));

      // Riveted gusset plates at bottom & top truss nodes
      const gusset = new THREE.Mesh(
        new THREE.BoxGeometry(0.48, 0.36, 0.3),
        mats.steelTrussYellow,
      );
      gusset.position.set(xBotMid, trussBottomY + 0.08, tz);
      leafGroup.add(gusset);
    }
  }

  // Transverse floorbeams & diagonal lateral sway bracing underneath the leaf
  for (let i = 0; i < bays; i++) {
    const xBotMid = dirSign * (trussStart + (i + 0.5) * bayLen);
    const crossBeam = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.22, 8.36),
      mats.steelDarkCharcoal,
    );
    crossBeam.position.set(xBotMid, trussBottomY + 0.02, 0);
    leafGroup.add(crossBeam);

    // K-brace diagonals up to deck underside
    leafGroup.add(
      buildStrutBetween(
        new THREE.Vector3(xBotMid, trussBottomY + 0.04, -4.0),
        new THREE.Vector3(xBotMid, trussTopY - 0.04, 0),
        0.11,
        mats.steelDarkCharcoal,
      ),
    );
    leafGroup.add(
      buildStrutBetween(
        new THREE.Vector3(xBotMid, trussBottomY + 0.04, 4.0),
        new THREE.Vector3(xBotMid, trussTopY - 0.04, 0),
        0.11,
        mats.steelDarkCharcoal,
      ),
    );
  }

  // 7. Detailed Safety-Yellow Guardrails with bolted baseplates & toe kickboard
  const railHeight = 1.14;
  const railSpan = HALF_SPAN - 1.1;
  const postGeo = new THREE.BoxGeometry(0.11, railHeight, 0.11);
  const footGeo = new THREE.BoxGeometry(0.22, 0.05, 0.22);
  const topRailGeo = new THREE.BoxGeometry(railSpan, 0.12, 0.14);
  const midRailGeo = new THREE.BoxGeometry(railSpan, 0.075, 0.09);
  const kickGeo = new THREE.BoxGeometry(railSpan, 0.14, 0.04);

  for (const zSign of [-1, 1] as const) {
    const rz = zSign * 4.28;
    const midX = dirSign * (0.75 + railSpan * 0.5);

    const topRail = new THREE.Mesh(topRailGeo, mats.steelTrussYellow);
    topRail.position.set(midX, deckRelY + railHeight, rz);
    topRail.castShadow = true;
    leafGroup.add(topRail);

    const midRail = new THREE.Mesh(midRailGeo, mats.steelTrussYellow);
    midRail.position.set(midX, deckRelY + railHeight * 0.58, rz);
    leafGroup.add(midRail);

    const kick = new THREE.Mesh(kickGeo, mats.steelDarkCharcoal);
    kick.position.set(midX, deckRelY + 0.2, rz);
    leafGroup.add(kick);

    const postCount = 7;
    const postInst = new THREE.InstancedMesh(postGeo, mats.steelTrussYellow, postCount + 1);
    const footInst = new THREE.InstancedMesh(footGeo, mats.steelDarkCharcoal, postCount + 1);
    postInst.castShadow = true;
    const pMat4 = new THREE.Matrix4();
    for (let p = 0; p <= postCount; p++) {
      const px = dirSign * (0.85 + (p * (railSpan - 0.2)) / postCount);
      pMat4.makeTranslation(px, deckRelY + railHeight * 0.5, rz);
      postInst.setMatrixAt(p, pMat4);
      pMat4.makeTranslation(px, deckRelY + 0.16, rz);
      footInst.setMatrixAt(p, pMat4);
    }
    postInst.instanceMatrix.needsUpdate = true;
    footInst.instanceMatrix.needsUpdate = true;
    leafGroup.add(postInst, footInst);

    // Forged steel cable anchor bracket, cheek plates & machined clevis pin
    const anchorBracket = new THREE.Group();
    anchorBracket.position.set(dirSign * ANCHOR_DIST, ANCHOR_DY, zSign * CABLE_Z);

    const baseLug = new THREE.Mesh(
      new THREE.BoxGeometry(0.88, 0.44, 0.64),
      mats.steelDarkCharcoal,
    );
    baseLug.position.set(0, -0.18, -zSign * 0.22);
    anchorBracket.add(baseLug);

    const cheekGeo = new THREE.BoxGeometry(0.48, 0.5, 0.08);
    for (const cOff of [-0.12, 0.12]) {
      const cheek = new THREE.Mesh(cheekGeo, mats.steelDarkCharcoal);
      cheek.position.set(0, 0.04, cOff);
      anchorBracket.add(cheek);
    }

    const clevisPin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.09, 0.42, 14).rotateX(Math.PI / 2),
      mats.steelMachined,
    );
    anchorBracket.add(clevisPin);

    leafGroup.add(anchorBracket);
  }

  return leafGroup;
}

/** Builds concrete river pier with cutwaters, waterline algae plinth, elastomeric shock pads, and hinge trunnion blocks. */
function buildRiverPier(side: -1 | 1, mats: BridgeMaterialLibrary): THREE.Group {
  const group = new THREE.Group();
  const { HALF_SPAN, HINGE_Y, TOWER_X } = BRIDGE_CONFIG;
  const pierCenterX = side * (TOWER_X + 1.25);

  const pierBody = new THREE.Mesh(
    new THREE.BoxGeometry(5.6, 4.7, 11.4),
    mats.concretePier,
  );
  pierBody.position.set(pierCenterX, 2.35, 0);
  pierBody.castShadow = true;
  pierBody.receiveShadow = true;
  group.add(pierBody);

  const waterBase = new THREE.Mesh(
    new THREE.BoxGeometry(6.2, 1.45, 12.2),
    mats.concreteWetBase,
  );
  waterBase.position.set(pierCenterX, 0.45, 0);
  waterBase.receiveShadow = true;
  group.add(waterBase);

  // Triangular river ice-breaker cutwaters (properly oriented without negative scale, seated cleanly below pier cap)
  const cwShape = new THREE.Shape();
  cwShape.moveTo(-2.65, 0);
  cwShape.lineTo(0, 2.35);
  cwShape.lineTo(2.65, 0);
  cwShape.closePath();
  const cwExtrude = new THREE.ExtrudeGeometry(cwShape, {
    depth: 4.3,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.08,
    bevelSegments: 1,
  });
  cwExtrude.rotateX(-Math.PI / 2);

  const cwNorth = new THREE.Mesh(cwExtrude, mats.concretePier);
  cwNorth.position.set(pierCenterX, 0.0, -5.65);
  cwNorth.rotation.y = Math.PI;
  cwNorth.castShadow = true;
  cwNorth.receiveShadow = true;
  group.add(cwNorth);

  const cwSouth = new THREE.Mesh(cwExtrude, mats.concretePier);
  cwSouth.position.set(pierCenterX, 0.0, 5.65);
  cwSouth.castShadow = true;
  cwSouth.receiveShadow = true;
  group.add(cwSouth);

  const cap = new THREE.Mesh(
    new THREE.BoxGeometry(6.2, 0.52, 12.2),
    mats.concretePier,
  );
  cap.position.set(pierCenterX, 4.65, 0);
  cap.castShadow = true;
  cap.receiveShadow = true;
  group.add(cap);

  // Recessed stone cornice molding & vertical pier pilaster ribs (elaborate masonry silhouette)
  const corniceBand = new THREE.Mesh(
    new THREE.BoxGeometry(5.96, 0.22, 11.88),
    mats.concretePier,
  );
  corniceBand.position.set(pierCenterX, 4.3, 0);
  group.add(corniceBand);

  const pilasterGeo = new THREE.BoxGeometry(5.84, 3.1, 0.62);
  const pilasterInst = new THREE.InstancedMesh(pilasterGeo, mats.concretePier, 4);
  const pilM = new THREE.Matrix4();
  [-4.2, -1.45, 1.45, 4.2].forEach((pz, idx) => {
    pilM.makeTranslation(pierCenterX, 2.75, pz);
    pilasterInst.setMatrixAt(idx, pilM);
  });
  pilasterInst.instanceMatrix.needsUpdate = true;
  group.add(pilasterInst);

  // Rubberized elastomeric bumper pads & steel trunnion bearings
  for (const zSign of [-1, 1] as const) {
    const pedestal = new THREE.Mesh(
      new THREE.BoxGeometry(1.12, 0.9, 0.74),
      mats.steelDarkCharcoal,
    );
    pedestal.position.set(side * HALF_SPAN, HINGE_Y - 0.32, zSign * 4.45);
    pedestal.castShadow = true;
    group.add(pedestal);

    const bearingHousing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.46, 0.66, 18).rotateX(Math.PI / 2),
      mats.steelDarkCharcoal,
    );
    bearingHousing.position.set(side * HALF_SPAN, HINGE_Y, zSign * 4.45);
    group.add(bearingHousing);

    const bronzeBushing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.28, 0.74, 16).rotateX(Math.PI / 2),
      mats.pulleyOrange,
    );
    bronzeBushing.position.set(side * HALF_SPAN, HINGE_Y, zSign * 4.45);
    group.add(bronzeBushing);

    // Steel pier navigation fender bumpers facing the river channel
    const fender = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 3.6, 1.4),
      mats.timberWood,
    );
    fender.position.set(side * (HALF_SPAN - 0.62), 2.1, zSign * 3.8);
    group.add(fender);
  }

  return group;
}

/**
 * Builds one Portal Tower + Upper Grooved Sheaves + Detailed Lower Winch Assembly
 * (grooved cable drum, outer orange flywheel, meshing spur & pinion gear train,
 * hydraulic disc brake rotor + red caliper, ribbed electric motor, and portal clearance signage).
 */
function buildPortalTowerAndWinches(
  side: -1 | 1,
  mats: BridgeMaterialLibrary,
  cableRigs: AnimatedCableRig[],
  aviationBeacons: THREE.MeshStandardMaterial[],
): THREE.Group {
  const group = new THREE.Group();
  const { TOWER_X, CABLE_Z, SHEAVE_Y, SHEAVE_RADIUS, WINCH_Y, WINCH_DRUM_RADIUS, DECK_Y } =
    BRIDGE_CONFIG;
  const towerX = side * TOWER_X;
  const winchX = getWinchCenterX(side);
  const towerBaseY = 4.9;
  const towerTopY = 17.5;
  const towerHeight = towerTopY - towerBaseY;

  for (const zSign of [-1, 1] as const) {
    const legZ = zSign * CABLE_Z;
    const leg = buildHBeamColumn(
      towerHeight,
      0.8,
      0.8,
      mats.steelTowerBlue,
      mats.steelDarkCharcoal,
    );
    leg.position.set(towerX, towerBaseY + towerHeight * 0.5, legZ);
    group.add(leg);

    const basePlate = new THREE.Mesh(
      new THREE.BoxGeometry(1.36, 0.18, 1.36),
      mats.steelDarkCharcoal,
    );
    basePlate.position.set(towerX, towerBaseY + 0.09, legZ);
    group.add(basePlate);

    // 4 heavy anchor bolts on baseplate corners (instanced)
    const anchorBoltGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.24, 6);
    const anchorBoltInst = new THREE.InstancedMesh(anchorBoltGeo, mats.steelGalvanized, 4);
    const abMat4 = new THREE.Matrix4();
    let abIdx = 0;
    for (const bx of [-0.52, 0.52]) {
      for (const bz of [-0.52, 0.52]) {
        abMat4.makeTranslation(towerX + bx, towerBaseY + 0.2, legZ + bz);
        anchorBoltInst.setMatrixAt(abIdx++, abMat4);
      }
    }
    anchorBoltInst.instanceMatrix.needsUpdate = true;
    group.add(anchorBoltInst);

    const haunch = new THREE.Mesh(
      new THREE.BoxGeometry(0.7, 1.35, 1.15),
      mats.steelTowerBlue,
    );
    haunch.position.set(towerX, towerTopY - 0.95, legZ - zSign * 0.65);
    haunch.rotation.x = zSign * 0.55;
    group.add(haunch);

    // Compact steel bearing journal for upper grooved sheave
    const sheaveBracket = new THREE.Group();
    sheaveBracket.position.set(towerX, SHEAVE_Y, legZ);
    for (const zOff of [-0.3, 0.3]) {
      const journal = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.46, 0.08),
        mats.steelDarkCharcoal,
      );
      journal.position.set(0, 0, zOff);
      journal.castShadow = true;
      sheaveBracket.add(journal);
    }
    group.add(sheaveBracket);

    const upperSheaveWheel = buildGroovedSheave(SHEAVE_RADIUS, 0.44, mats);
    upperSheaveWheel.position.set(towerX, SHEAVE_Y, legZ);
    group.add(upperSheaveWheel);

    // Lower Winch Machinery Pedestal & Detailed Drive Train
    const winchFrame = new THREE.Group();
    winchFrame.position.set(winchX, DECK_Y, legZ);

    const platform = new THREE.Mesh(
      new THREE.BoxGeometry(3.6, 0.18, 2.3),
      mats.walkwayPlate,
    );
    platform.position.set(side * 0.48, -0.05, zSign * 0.55);
    platform.receiveShadow = true;
    winchFrame.add(platform);

    // Safety yellow inspection guardrail around outer edge of winch platform
    const wRail = new THREE.Mesh(
      new THREE.BoxGeometry(3.5, 0.08, 0.08),
      mats.steelTrussYellow,
    );
    wRail.position.set(side * 0.48, 0.98, zSign * 1.62);
    winchFrame.add(wRail);
    for (const rx of [-1.1, 0.48, 2.05]) {
      const wp = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.98, 0.08),
        mats.steelTrussYellow,
      );
      wp.position.set(side * rx, 0.49, zSign * 1.62);
      winchFrame.add(wp);
    }

    const standHeight = WINCH_Y - DECK_Y;
    for (const zOff of [-0.52, 0.52]) {
      const stand = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, standHeight + 0.26, 0.14),
        mats.steelDarkCharcoal,
      );
      stand.position.set(0, standHeight * 0.5, zOff);
      stand.castShadow = true;
      winchFrame.add(stand);
    }

    // Ribbed electric-hydraulic drive motor with cooling fins
    const motorHousing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.32, 0.96, 18).rotateZ(Math.PI / 2),
      mats.steelTowerBlue,
    );
    motorHousing.position.set(side * 1.15, standHeight - 0.24, -zSign * 0.22);
    motorHousing.castShadow = true;
    winchFrame.add(motorHousing);

    const finGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.04, 16).rotateZ(Math.PI / 2);
    const finInst = new THREE.InstancedMesh(finGeo, mats.steelDarkCharcoal, 7);
    const finMat4 = new THREE.Matrix4();
    for (let f = -3; f <= 3; f++) {
      finMat4.makeTranslation(side * (1.15 + f * 0.12), standHeight - 0.24, -zSign * 0.22);
      finInst.setMatrixAt(f + 3, finMat4);
    }
    finInst.instanceMatrix.needsUpdate = true;
    winchFrame.add(finInst);

    // Hydraulic red disc brake caliper clamping the drum brake rotor
    const caliper = new THREE.Mesh(
      new THREE.BoxGeometry(0.26, 0.32, 0.22),
      mats.steelBrakeRed,
    );
    caliper.position.set(-side * 0.46, standHeight + 0.16, zSign * 0.44);
    winchFrame.add(caliper);

    group.add(winchFrame);

    // Rotating Lower Winch Drum + Helical Cable Coils + Main Bull Gear + Brake Disc
    const lowerWinchDrum = new THREE.Group();
    lowerWinchDrum.position.set(winchX, WINCH_Y, legZ);

    const drumCore = new THREE.Mesh(
      new THREE.CylinderGeometry(WINCH_DRUM_RADIUS, WINCH_DRUM_RADIUS, 0.72, 24).rotateX(
        Math.PI / 2,
      ),
      mats.steelDarkCharcoal,
    );
    drumCore.castShadow = true;
    lowerWinchDrum.add(drumCore);

    for (const zOff of [-0.38, 0.38]) {
      const flange = new THREE.Mesh(
        new THREE.CylinderGeometry(
          WINCH_DRUM_RADIUS * 1.42,
          WINCH_DRUM_RADIUS * 1.42,
          0.08,
          24,
        ).rotateX(Math.PI / 2),
        mats.steelDarkCharcoal,
      );
      flange.position.z = zOff;
      lowerWinchDrum.add(flange);
    }

    // Machined steel brake rotor disc
    const brakeRotor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.5, 0.05, 24).rotateX(Math.PI / 2),
      mats.steelMachined,
    );
    brakeRotor.position.z = zSign * 0.44;
    lowerWinchDrum.add(brakeRotor);

    // Large main spur bull gear attached to winch drum shaft
    const bullGear = buildSpurGear(0.56, 20, 0.12, mats.steelGalvanized, mats.steelDarkCharcoal);
    bullGear.position.z = -zSign * 0.44;
    lowerWinchDrum.add(bullGear);

    // Helical wire rope wraps on the drum (instanced for 1 draw call)
    const coilGeo = new THREE.TorusGeometry(WINCH_DRUM_RADIUS + 0.035, 0.04, 8, 24);
    const coilInst = new THREE.InstancedMesh(coilGeo, mats.cableWireRope, 7);
    const coilMat4 = new THREE.Matrix4();
    for (let c = -3; c <= 3; c++) {
      coilMat4.makeTranslation(0, 0, c * 0.088);
      coilInst.setMatrixAt(c + 3, coilMat4);
    }
    coilInst.instanceMatrix.needsUpdate = true;
    lowerWinchDrum.add(coilInst);

    const driveShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, 1.75, 16).rotateX(Math.PI / 2),
      mats.steelMachined,
    );
    driveShaft.position.z = zSign * 0.32;
    lowerWinchDrum.add(driveShaft);

    group.add(lowerWinchDrum);

    // High-speed meshing Pinion Gear driven at 3.5x speed ratio!
    const pinionGear = buildSpurGear(0.22, 10, 0.14, mats.steelMachined, mats.steelDarkCharcoal);
    pinionGear.position.set(winchX + side * 0.72, WINCH_Y - 0.24, legZ - zSign * 0.44);
    group.add(pinionGear);

    // Outer Industrial Orange-Amber Winch Flywheel (exact visual signature of Reference Images 1 & 2)
    const outerFlywheel = buildGroovedSheave(0.84, 0.24, mats);
    outerFlywheel.position.set(winchX, WINCH_Y, legZ + zSign * 0.85);
    group.add(outerFlywheel);

    // Dynamic Braided Steel Cables & Turnbuckle
    const cableGeo = new THREE.CylinderGeometry(0.055, 0.055, 1.0, 10, 1);
    const diagonalCableMesh = new THREE.Mesh(cableGeo, mats.cableWireRope);
    diagonalCableMesh.castShadow = true;
    group.add(diagonalCableMesh);

    const verticalCableMesh = new THREE.Mesh(cableGeo, mats.cableWireRope);
    verticalCableMesh.castShadow = true;
    group.add(verticalCableMesh);

    const turnbuckleMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.095, 0.095, 0.85, 10),
      mats.steelGalvanized,
    );
    group.add(turnbuckleMesh);

    cableRigs.push({
      side,
      zSign,
      upperSheaveWheel,
      lowerWinchDrum,
      outerFlywheel,
      pinionGear,
      diagonalCableMesh,
      verticalCableMesh,
      turnbuckleMesh,
    });
  }

  // Overhead Portal Crosshead Box Girder + Hazard Clearance Sign
  const crossheadSpan = CABLE_Z * 2 + 0.9;
  const crosshead = new THREE.Mesh(
    new THREE.BoxGeometry(0.88, 0.94, crossheadSpan),
    mats.steelTowerBlue,
  );
  crosshead.position.set(towerX, towerTopY, 0);
  crosshead.castShadow = true;
  crosshead.receiveShadow = true;
  group.add(crosshead);

  // Stepped architectural steel crown cornice & marigold accent trim atop portal crosshead
  const crownCap = new THREE.Mesh(
    new THREE.BoxGeometry(1.06, 0.18, crossheadSpan + 0.34),
    mats.steelTowerBlue,
  );
  crownCap.position.set(towerX, towerTopY + 0.54, 0);
  crownCap.castShadow = true;
  group.add(crownCap);

  const crownAccent = new THREE.Mesh(
    new THREE.BoxGeometry(0.96, 0.1, crossheadSpan + 0.16),
    mats.steelTrussYellow,
  );
  crownAccent.position.set(towerX, towerTopY + 0.42, 0);
  group.add(crownAccent);

  // Ornamental tower column capitals atop each vertical leg
  for (const zSign of [-1, 1] as const) {
    const finialBase = new THREE.Mesh(
      new THREE.BoxGeometry(1.18, 0.24, 1.18),
      mats.steelTowerBlue,
    );
    finialBase.position.set(towerX, towerTopY + 0.68, zSign * CABLE_Z);
    group.add(finialBase);
  }

  // Clearance sign board facing approaching traffic on the portal crosshead
  const signMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.74, 3.2),
    mats.clearanceSign,
  );
  signMesh.position.set(towerX + side * 0.47, towerTopY, 0);
  group.add(signMesh);

  const lowerStrut = new THREE.Mesh(
    new THREE.BoxGeometry(0.45, 0.36, CABLE_Z * 2 - 0.6),
    mats.steelTowerBlue,
  );
  lowerStrut.position.set(towerX, towerTopY - 1.55, 0);
  group.add(lowerStrut);

  const pTL = new THREE.Vector3(towerX, towerTopY - 0.35, -CABLE_Z + 0.45);
  const pTR = new THREE.Vector3(towerX, towerTopY - 0.35, CABLE_Z - 0.45);
  const pBL = new THREE.Vector3(towerX, towerTopY - 1.55, -CABLE_Z + 0.45);
  const pBR = new THREE.Vector3(towerX, towerTopY - 1.55, CABLE_Z - 0.45);
  const pMidB = new THREE.Vector3(towerX, towerTopY - 1.55, 0);
  group.add(buildStrutBetween(pTL, pMidB, 0.16, mats.steelTowerBlue));
  group.add(buildStrutBetween(pTR, pMidB, 0.16, mats.steelTowerBlue));
  group.add(
    buildStrutBetween(
      pBL,
      new THREE.Vector3(towerX, towerTopY - 0.35, 0),
      0.14,
      mats.steelTowerBlue,
    ),
  );
  group.add(
    buildStrutBetween(
      pBR,
      new THREE.Vector3(towerX, towerTopY - 0.35, 0),
      0.14,
      mats.steelTowerBlue,
    ),
  );

  // Synchronizing under-deck drive shaft safely tucked below concrete slab
  const syncShaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.09, CABLE_Z * 2, 12).rotateX(Math.PI / 2),
    mats.steelMachined,
  );
  syncShaft.position.set(winchX, DECK_Y - 1.15, 0);
  group.add(syncShaft);

  // Maintenance access ladder with safety hoops
  const ladderX = towerX + side * 0.46;
  const ladderZ = -CABLE_Z;
  for (const zOff of [-0.18, 0.18]) {
    const rail = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, towerHeight - 1.2, 0.04),
      mats.steelGalvanized,
    );
    rail.position.set(ladderX, towerBaseY + towerHeight * 0.5, ladderZ + zOff);
    group.add(rail);
  }
  const rungYs: number[] = [];
  for (let y = towerBaseY + 1.0; y < towerTopY - 0.8; y += 0.48) rungYs.push(y);
  const rungGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.36, 6).rotateX(Math.PI / 2);
  const rungInst = new THREE.InstancedMesh(rungGeo, mats.steelGalvanized, rungYs.length);
  const rungMat4 = new THREE.Matrix4();
  rungYs.forEach((y, idx) => {
    rungMat4.makeTranslation(ladderX, y, ladderZ);
    rungInst.setMatrixAt(idx, rungMat4);
  });
  rungInst.instanceMatrix.needsUpdate = true;
  group.add(rungInst);

  // Red aviation obstruction beacons atop tower peaks
  for (const zSign of [-1, 1] as const) {
    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xcc2222,
      emissive: 0xff2222,
      emissiveIntensity: 0.45,
      roughness: 0.2,
    });
    aviationBeacons.push(beaconMat);
    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.05, 0.68, 8),
      mats.steelDarkCharcoal,
    );
    mast.position.set(towerX, towerTopY + 0.74, zSign * CABLE_Z);
    group.add(mast);

    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 12), beaconMat);
    bulb.position.set(towerX, towerTopY + 1.12, zSign * CABLE_Z);
    group.add(bulb);
  }

  return group;
}

/** Builds fixed approach deck, yellow guardrails, automated traffic gate, dark-lens signal gantry & bell, and outer streetlamps. */
function buildApproachAndTrafficControls(
  side: -1 | 1,
  mats: BridgeMaterialLibrary,
  gates: TrafficGateRig[],
): THREE.Group {
  const group = new THREE.Group();
  const { HALF_SPAN, DECK_Y, BARRIER_X, ROAD_EXTENT_X } = BRIDGE_CONFIG;
  const approachStart = HALF_SPAN + 0.08;
  const approachLen = ROAD_EXTENT_X - approachStart;
  const centerX = side * (approachStart + approachLen * 0.5);

  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(approachLen, 0.72, 9.2),
    mats.concretePier,
  );
  slab.position.set(centerX, DECK_Y - 0.38, 0);
  slab.receiveShadow = true;
  group.add(slab);

  const roadGeo = new THREE.PlaneGeometry(approachLen, 6.4);
  roadGeo.rotateX(-Math.PI / 2);
  const road = new THREE.Mesh(roadGeo, mats.asphaltApproach);
  road.position.set(centerX, DECK_Y + 0.012, 0);
  road.receiveShadow = true;
  group.add(road);

  // Steel hinge transition armor plate across the abutment joint
  const transitionPlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.56, 0.05, 6.45),
    mats.steelGalvanized,
  );
  transitionPlate.position.set(side * (HALF_SPAN + 0.34), DECK_Y + 0.008, 0);
  group.add(transitionPlate);

  // Stop-line bar + painted amber pre-gate caution bar before barrier gate
  const stopLine = new THREE.Mesh(
    new THREE.PlaneGeometry(0.45, 3.0).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.75 }),
  );
  stopLine.position.set(side * (BARRIER_X + 1.85), DECK_Y + 0.025, side === -1 ? 1.85 : -1.85);
  group.add(stopLine);

  const cautionBar = new THREE.Mesh(
    new THREE.PlaneGeometry(0.24, 2.85).rotateX(-Math.PI / 2),
    mats.steelTrussYellow,
  );
  cautionBar.position.set(side * (BARRIER_X + 2.55), DECK_Y + 0.024, side === -1 ? 1.85 : -1.85);
  group.add(cautionBar);

  // Raised pedestrian sidewalks + yellow curbs (clean non-overlapping edge)
  const swGeo = new THREE.BoxGeometry(approachLen, 0.16, 1.32);
  const curbGeo = new THREE.BoxGeometry(approachLen, 0.18, 0.1);
  for (const zSign of [-1, 1] as const) {
    const sw = new THREE.Mesh(swGeo, mats.walkwayPlate);
    sw.position.set(centerX, DECK_Y + 0.08, zSign * 3.93);
    sw.receiveShadow = true;
    group.add(sw);

    const curb = new THREE.Mesh(curbGeo, mats.steelTrussYellow);
    curb.position.set(centerX, DECK_Y + 0.09, zSign * 3.22);
    group.add(curb);
  }

  // Approach Safety-Yellow Guardrails
  const railStart = 16.5;
  const railLen = ROAD_EXTENT_X - railStart - 2;
  const railCenterX = side * (railStart + railLen * 0.5);
  for (const zSign of [-1, 1] as const) {
    const rz = zSign * 4.5;
    const topRail = new THREE.Mesh(
      new THREE.BoxGeometry(railLen, 0.12, 0.14),
      mats.steelTrussYellow,
    );
    topRail.position.set(railCenterX, DECK_Y + 1.08, rz);
    group.add(topRail);

    const midRail = new THREE.Mesh(
      new THREE.BoxGeometry(railLen, 0.08, 0.1),
      mats.steelTrussYellow,
    );
    midRail.position.set(railCenterX, DECK_Y + 0.62, rz);
    group.add(midRail);

    const postGeo = new THREE.BoxGeometry(0.11, 1.08, 0.11);
    const postXs: number[] = [];
    for (let x = railStart + 0.6; x < ROAD_EXTENT_X - 2; x += 3.2) postXs.push(x);
    const approachPostInst = new THREE.InstancedMesh(postGeo, mats.steelTrussYellow, postXs.length);
    const apMat4 = new THREE.Matrix4();
    postXs.forEach((x, idx) => {
      apMat4.makeTranslation(side * x, DECK_Y + 0.54, rz);
      approachPostInst.setMatrixAt(idx, apMat4);
    });
    approachPostInst.instanceMatrix.needsUpdate = true;
    group.add(approachPostInst);
  }

  // Concrete embankment support columns under approach
  for (let x = 23; x <= 56; x += 11) {
    const col = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, DECK_Y - 0.4, 8.2),
      mats.concretePier,
    );
    col.position.set(side * x, (DECK_Y - 0.4) * 0.5, 0);
    col.receiveShadow = true;
    group.add(col);
  }

  // Automated Traffic Boom Barrier Gate positioned cleanly at outer edge of sidewalk (z = +/-4.18)
  const gateZSign = side === -1 ? 1 : -1;
  const gateGroup = new THREE.Group();
  gateGroup.position.set(side * BARRIER_X, DECK_Y + 0.15, gateZSign * 4.18);

  const housing = new THREE.Mesh(
    new THREE.BoxGeometry(0.56, 1.28, 0.56),
    mats.pulleyOrange,
  );
  housing.position.y = 0.64;
  housing.castShadow = true;
  gateGroup.add(housing);

  const capTop = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.14, 0.62),
    mats.steelDarkCharcoal,
  );
  capTop.position.y = 1.32;
  gateGroup.add(capTop);

  const barrierPivot = new THREE.Group();
  barrierPivot.position.set(0, 1.02, -gateZSign * 0.16);

  const boomLen = 4.45;
  const boom = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, 0.16, boomLen),
    mats.barrierStripes,
  );
  boom.position.set(0, 0, -gateZSign * (boomLen * 0.5));
  boom.castShadow = true;
  barrierPivot.add(boom);

  const counterWeight = new THREE.Mesh(
    new THREE.BoxGeometry(0.26, 0.34, 0.58),
    mats.steelDarkCharcoal,
  );
  counterWeight.position.set(0, 0, gateZSign * 0.52);
  barrierPivot.add(counterWeight);

  const barrierLamps: THREE.MeshStandardMaterial[] = [];
  for (let i = 1; i <= 3; i++) {
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0x3a1010,
      emissive: 0xff241a,
      emissiveIntensity: 0,
      roughness: 0.22,
    });
    barrierLamps.push(lampMat);
    const pod = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 10), lampMat);
    pod.position.set(0, 0.12, -gateZSign * (i * 1.22));
    barrierPivot.add(pod);
  }

  gateGroup.add(barrierPivot);
  group.add(gateGroup);

  // Traffic Signal Pole + Metallic Warning Bell Dome mounted cleanly on outer parapet (leaves sidewalk clear!)
  const sigPole = new THREE.Group();
  sigPole.position.set(side * (BARRIER_X + 0.85), DECK_Y + 0.15, gateZSign * 4.55);

  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.085, 0.11, 4.5, 12),
    mats.steelDarkCharcoal,
  );
  pole.position.y = 2.25;
  sigPole.add(pole);

  // Metallic warning bell gong atop the signal post
  const bellDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.65),
    mats.steelGalvanized,
  );
  bellDome.position.set(0, 4.55, 0);
  sigPole.add(bellDome);

  const sigBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.38, 1.16, 0.44),
    mats.steelDarkCharcoal,
  );
  sigBox.position.set(0, 3.78, -gateZSign * 0.22);
  sigPole.add(sigBox);

  // Realistic dark-tinted lenses that glow brightly only when active
  const makeLens = (yOff: number, unlitHex: number, emissiveHex: number) => {
    const mat = new THREE.MeshStandardMaterial({
      color: unlitHex,
      emissive: emissiveHex,
      emissiveIntensity: 0.0,
      roughness: 0.16,
    });
    const lens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, 0.08, 14).rotateZ(Math.PI / 2),
      mat,
    );
    lens.position.set(side * 0.19, 3.78 + yOff, -gateZSign * 0.22);
    sigPole.add(lens);

    // Crisp protective top hood visor over each signal lens
    const visorTop = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.035, 0.24),
      mats.steelDarkCharcoal,
    );
    visorTop.position.set(side * 0.26, 3.78 + yOff + 0.115, -gateZSign * 0.22);
    sigPole.add(visorTop);
    return mat;
  };

  const redSignalMat = makeLens(0.34, 0x2b0d0d, 0xef4444);
  const amberSignalMat = makeLens(0.0, 0x2b2009, 0xf59e0b);
  const greenSignalMat = makeLens(-0.34, 0x0b2615, 0x22c55e);

  group.add(sigPole);

  gates.push({
    barrierPivot,
    barrierLamps,
    redSignalMat,
    amberSignalMat,
    greenSignalMat,
  });

  // Architectural outer-edge LED streetlamps (keep pedestrian walkway 100% clear)
  for (const lx of [22, 36, 50]) {
    for (const zSign of [-1, 1] as const) {
      const lampPost = new THREE.Group();
      lampPost.position.set(side * lx, DECK_Y + 0.12, zSign * 4.62);

      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.15, 0.19, 0.55, 10),
        mats.steelDarkCharcoal,
      );
      base.position.y = 0.27;
      lampPost.add(base);

      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.068, 0.1, 6.4, 10),
        mats.steelDarkCharcoal,
      );
      shaft.position.y = 3.2;
      lampPost.add(shaft);

      const arm = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.1, 1.55),
        mats.steelDarkCharcoal,
      );
      arm.position.set(0, 6.32, -zSign * 0.7);
      lampPost.add(arm);

      const fixture = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.12, 0.66),
        mats.steelDarkCharcoal,
      );
      fixture.position.set(0, 6.26, -zSign * 1.35);
      lampPost.add(fixture);

      const bulb = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.05, 0.48),
        new THREE.MeshStandardMaterial({
          color: 0xfff8e6,
          emissive: 0xffe4b3,
          emissiveIntensity: 0.25,
          roughness: 0.2,
        }),
      );
      bulb.position.set(0, 6.19, -zSign * 1.35);
      lampPost.add(bulb);

      group.add(lampPost);
    }
  }

  return group;
}

/** Builds a detailed two-tone glass-and-steel Bridge Operator Control Tower beside the west pier. */
function buildOperatorControlCabin(mats: BridgeMaterialLibrary): THREE.Group {
  const group = new THREE.Group();
  group.position.set(-16.2, BRIDGE_CONFIG.DECK_Y, -7.85);

  const leg = new THREE.Mesh(
    new THREE.BoxGeometry(3.5, BRIDGE_CONFIG.DECK_Y + 0.2, 3.3),
    mats.concretePier,
  );
  leg.position.y = -(BRIDGE_CONFIG.DECK_Y * 0.5) + 0.1;
  leg.castShadow = true;
  leg.receiveShadow = true;
  group.add(leg);

  // Lower blue steel cladding + crisp white architectural trim band
  const lowerWall = new THREE.Mesh(
    new THREE.BoxGeometry(4.0, 1.15, 3.6),
    mats.steelTowerBlue,
  );
  lowerWall.position.y = 0.65;
  lowerWall.castShadow = true;
  group.add(lowerWall);

  const trimBand = new THREE.Mesh(
    new THREE.BoxGeometry(4.1, 0.14, 3.7),
    mats.steelGalvanized,
  );
  trimBand.position.y = 1.24;
  group.add(trimBand);

  // Panoramic tinted operator windows (inset slightly inside mullions to prevent Z-fighting)
  const glassWalls = new THREE.Mesh(
    new THREE.BoxGeometry(3.72, 1.48, 3.32),
    mats.glassCabin,
  );
  glassWalls.position.y = 1.98;
  glassWalls.renderOrder = 3;
  group.add(glassWalls);

  const mullionGeo = new THREE.BoxGeometry(0.14, 1.52, 0.14);
  for (const mx of [-1.92, 0, 1.92]) {
    for (const mz of [-1.72, 1.72]) {
      const m = new THREE.Mesh(mullionGeo, mats.steelDarkCharcoal);
      m.position.set(mx, 1.98, mz);
      group.add(m);
    }
  }

  // Interior operator console desk + glowing telemetry display screens
  const desk = new THREE.Mesh(
    new THREE.BoxGeometry(2.2, 0.85, 1.15),
    mats.steelDarkCharcoal,
  );
  desk.position.set(0.35, 1.25, 0.45);
  group.add(desk);

  const monitorMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.9,
    roughness: 0.2,
  });
  for (const mx of [-0.1, 0.75]) {
    const mon = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.42, 0.08), monitorMat);
    mon.position.set(mx, 1.88, 0.45);
    mon.rotation.x = -0.18;
    group.add(mon);
  }

  // Pitched standing-seam overhanging steel roof + rooftop VHF radio antenna
  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(4.7, 0.26, 4.3),
    mats.steelDarkCharcoal,
  );
  roof.position.y = 2.82;
  roof.castShadow = true;
  group.add(roof);

  const roofCap = new THREE.Mesh(
    new THREE.BoxGeometry(3.8, 0.22, 3.4),
    mats.steelTowerBlue,
  );
  roofCap.position.y = 3.04;
  group.add(roofCap);

  const antenna = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.04, 2.2, 8),
    mats.steelGalvanized,
  );
  antenna.position.set(-1.1, 4.1, -0.9);
  group.add(antenna);

  // Steel access footbridge cleanly bridging cabin wall (z=+1.80) to west approach edge (z=+3.28) with zero coplanar overlap
  const catwalk = new THREE.Mesh(
    new THREE.BoxGeometry(1.6, 0.14, 1.54),
    mats.walkwayPlate,
  );
  catwalk.position.set(0.2, 0.06, 2.55);
  group.add(catwalk);

  for (const cx of [-0.55, 0.95]) {
    const rail = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.08, 1.52),
      mats.steelTrussYellow,
    );
    rail.position.set(cx, 1.04, 2.55);
    group.add(rail);
  }

  return group;
}

function orientCylinderBetween(
  mesh: THREE.Mesh,
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
): void {
  _pA.set(x1, y1, z1);
  _pB.set(x2, y2, z2);
  const len = _pA.distanceTo(_pB);
  _mid.copy(_pA).add(_pB).multiplyScalar(0.5);
  _dir.copy(_pB).sub(_pA).normalize();
  _quat.setFromUnitVectors(_up, _dir);

  mesh.position.copy(_mid);
  mesh.quaternion.copy(_quat);
  mesh.scale.set(1, Math.max(0.05, len), 1);
}

export function buildDrawbridgeAssembly(mats: BridgeMaterialLibrary): DrawbridgeAssembly {
  const root = new THREE.Group();
  const cableRigs: AnimatedCableRig[] = [];
  const gates: TrafficGateRig[] = [];
  const aviationBeacons: THREE.MeshStandardMaterial[] = [];

  const staticBridgeGroup = new THREE.Group();
  staticBridgeGroup.add(buildRiverPier(-1, mats));
  staticBridgeGroup.add(buildRiverPier(1, mats));

  staticBridgeGroup.add(buildPortalTowerAndWinches(-1, mats, cableRigs, aviationBeacons));
  staticBridgeGroup.add(buildPortalTowerAndWinches(1, mats, cableRigs, aviationBeacons));

  staticBridgeGroup.add(buildApproachAndTrafficControls(-1, mats, gates));
  staticBridgeGroup.add(buildApproachAndTrafficControls(1, mats, gates));

  staticBridgeGroup.add(buildOperatorControlCabin(mats));
  root.add(staticBridgeGroup);

  const westLeafPivot = buildDrawbridgeLeaf(-1, mats);
  westLeafPivot.position.set(-BRIDGE_CONFIG.HALF_SPAN, BRIDGE_CONFIG.HINGE_Y, 0);
  root.add(westLeafPivot);

  const eastLeafPivot = buildDrawbridgeLeaf(1, mats);
  eastLeafPivot.position.set(BRIDGE_CONFIG.HALF_SPAN, BRIDGE_CONFIG.HINGE_Y, 0);
  root.add(eastLeafPivot);

  const applyCableRig = (rig: AnimatedCableRig, kin: CableKinematics) => {
    const z = rig.zSign * BRIDGE_CONFIG.CABLE_Z;

    rig.upperSheaveWheel.rotation.z = kin.sheaveRotationZ;
    rig.lowerWinchDrum.rotation.z = kin.drumRotationZ;
    rig.outerFlywheel.rotation.z = kin.drumRotationZ;
    rig.pinionGear.rotation.z = kin.pinionRotationZ;

    orientCylinderBetween(
      rig.diagonalCableMesh,
      kin.sheaveDiagTangent.x,
      kin.sheaveDiagTangent.y,
      z,
      kin.anchor.x,
      kin.anchor.y,
      z,
    );

    _pA.set(kin.anchor.x, kin.anchor.y, z);
    _pB.set(kin.sheaveDiagTangent.x, kin.sheaveDiagTangent.y, z);
    _dir.copy(_pB).sub(_pA).normalize();
    rig.turnbuckleMesh.position.copy(_pA).addScaledVector(_dir, 1.05);
    rig.turnbuckleMesh.quaternion.setFromUnitVectors(_up, _dir);

    orientCylinderBetween(
      rig.verticalCableMesh,
      kin.sheaveVertTangent.x,
      kin.sheaveVertTangent.y,
      z,
      kin.winchTangent.x,
      kin.winchTangent.y,
      z,
    );
  };

  const updateFromState = (state: BridgeSimulationState) => {
    // Include subtle elastomeric seating bounce when landing flush at 0 deg
    const effectiveAngle = Math.max(0, state.angleRad + state.seatBounce * 0.25);
    westLeafPivot.rotation.z = effectiveAngle;
    eastLeafPivot.rotation.z = -effectiveAngle;

    mats.cableTexture.offset.y = state.westCable.woundLength * 0.42;

    for (const rig of cableRigs) {
      applyCableRig(rig, rig.side === -1 ? state.westCable : state.eastCable);
    }

    const flashOn = state.warningActive && Math.sin(state.warningClock * 8.0) > 0;
    const altFlashOn = state.warningActive && Math.sin(state.warningClock * 8.0 + Math.PI) > 0;

    gates.forEach((gate, idx) => {
      const gateZSign = idx === 0 ? 1 : -1;
      const raisedRad = (1 - state.barrierProgress) * ((84 * Math.PI) / 180);
      gate.barrierPivot.rotation.x = gateZSign * raisedRad;

      gate.barrierLamps.forEach((mat, i) => {
        const active = i % 2 === 0 ? flashOn : altFlashOn;
        mat.emissiveIntensity = active ? 2.6 : 0.0;
      });

      const isStopped = state.barrierProgress > 0.25 || state.angleRad > 0.01;
      const isCaution = state.warningActive && !isStopped;
      gate.redSignalMat.emissiveIntensity = isStopped ? 2.8 : 0.0;
      gate.amberSignalMat.emissiveIntensity = isCaution && flashOn ? 2.6 : 0.0;
      gate.greenSignalMat.emissiveIntensity = !state.warningActive ? 2.2 : 0.0;
    });

    const beaconPulse = 0.55 + 0.45 * Math.sin(state.elapsedTime * 3.1);
    for (const b of aviationBeacons) {
      b.emissiveIntensity = 0.3 + 0.9 * beaconPulse;
    }
  };

  return {
    root,
    westLeafPivot,
    eastLeafPivot,
    cableRigs,
    gates,
    aviationBeacons,
    updateFromState,
  };
}
