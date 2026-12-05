/**
 * Pure mechanical physics, cable-pulley & gear-train kinematics, elastic tension dynamics,
 * vehicular traffic interlock, maritime vessel transit, Traffic Event Log engine,
 * and first-person collision solver for the double-leaf drawbridge.
 * Zero Three.js dependencies so it runs deterministically in unit tests and at runtime.
 */

export type CameraMode = 'orbit' | 'mechanism' | 'firstPerson';
export type BridgePhase =
  | 'closed'
  | 'closingBarriers'
  | 'raising'
  | 'open'
  | 'lowering'
  | 'openingBarriers';

export type TrafficEventSeverity = 'info' | 'active' | 'alert';

export interface TrafficEventEntry {
  id: number;
  /** Formatted simulation timestamp HH:MM:SS */
  timestamp: string;
  /** Concise operational message */
  message: string;
  /** Operational category for subtle visual coding */
  severity: TrafficEventSeverity;
}

export const BRIDGE_CONFIG = {
  /** Length of each drawbridge leaf from hinge to center meet line (meters) */
  HALF_SPAN: 12.0,
  /** Roadway deck top elevation above water surface y=0 (meters) */
  DECK_Y: 5.2,
  /** Hinge trunnion pivot height recessed cleanly beneath structural deck slab (meters) */
  HINGE_Y: 4.72,
  /** Total roadway + sidewalk half-width (meters) */
  DECK_HALF_WIDTH: 4.4,
  /** Distance from center (x=0) to each portal tower centerline (meters) */
  TOWER_X: 12.75,
  /** Lateral distance from centerline (z=0) to tower legs & cables (meters) */
  CABLE_Z: 4.65,
  /** Upper grooved pulley sheave center height (meters) */
  SHEAVE_Y: 16.0,
  /** Upper grooved pulley sheave pitch radius (meters) */
  SHEAVE_RADIUS: 0.88,
  /** Lower winch drum pitch radius (meters) */
  WINCH_DRUM_RADIUS: 0.4,
  /** Lower winch drum center height (meters) */
  WINCH_Y: 6.15,
  /** Reduction gearbox ratio (pinion rotates 3.5x faster than drum) */
  GEAR_RATIO: 3.5,
  /** Cable anchor distance from hinge along the leaf (meters) */
  ANCHOR_DIST: 8.8,
  /** Cable anchor height above hinge local axis (meters) */
  ANCHOR_DY: 0.78,
  /** Maximum leaf opening angle (radians, 72 degrees) */
  MAX_ANGLE_RAD: (72 * Math.PI) / 180,
  /** Mass of a single bridge leaf (kg) for realistic torque & tension calculation */
  LEAF_MASS_KG: 44000,
  /** Center of mass distance from hinge along leaf (meters) */
  LEAF_COM_DIST: 5.9,
  /** Gravity (m/s^2) */
  GRAVITY: 9.81,
  /** High cable tension threshold (kN) that triggers a maintenance alert */
  HIGH_TENSION_ALERT_KN: 182,
  /** Traffic stop line distance from center (meters) */
  BARRIER_X: 17.8,
  /** Approach road end distance from center (meters) */
  ROAD_EXTENT_X: 68.0,
  /** Minimum opening angle (rad) before river ship clears the span */
  BOAT_CLEAR_ANGLE_RAD: (46 * Math.PI) / 180,
  /** Minimum safe holding angle (rad) while a ship is actively crossing under the span */
  BOAT_HOLD_CLEARANCE_RAD: (50 * Math.PI) / 180,
  /** Channel half-length (m) under the bridge protected by the maritime closing interlock */
  BOAT_CHANNEL_LOCK_Z: 18.0,
} as const;

export interface Vec2 {
  x: number;
  y: number;
}

export interface CableKinematics {
  anchor: Vec2;
  sheaveDiagTangent: Vec2;
  sheaveVertTangent: Vec2;
  winchTangent: Vec2;
  diagonalLength: number;
  wrapArcLength: number;
  verticalLength: number;
  totalCableLength: number;
  woundLength: number;
  sheaveRotationZ: number;
  drumRotationZ: number;
  /** High-speed pinion gear rotation driven by exact gear reduction ratio */
  pinionRotationZ: number;
  /** Elastic cable strain elongation (mm) under live load */
  elasticStretchMm: number;
  /** Live cable tension per cable (kN) */
  tensionKN: number;
  wrapStartAngle: number;
  wrapEndAngle: number;
}

export interface VehicleState {
  id: number;
  direction: 1 | -1;
  x: number;
  z: number;
  speed: number;
  cruiseSpeed: number;
  length: number;
  kind: 'sedan' | 'suv' | 'truck';
  color: number;
  wheelAngle: number;
  braking: boolean;
}

export interface BoatState {
  z: number;
  direction: 1 | -1;
  speed: number;
  cruiseSpeed: number;
  waiting: boolean;
}

export interface FirstPersonState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

export interface FirstPersonInput {
  forward: number;
  strafe: number;
  sprint?: boolean;
}

export interface BridgeSimulationState {
  targetOpen: number;
  angleRad: number;
  angularVelocity: number;
  angularAcceleration: number;
  /** Subtle elastic vertical bounce (meters) when leaves seat on elastomeric shock pads */
  seatBounce: number;
  seatBounceVel: number;
  barrierProgress: number;
  warningClock: number;
  warningActive: boolean;
  /** True when closing is actively paused because the cargo ship is crossing under the span */
  boatInterlockActive: boolean;
  phase: BridgePhase;
  westCable: CableKinematics;
  eastCable: CableKinematics;
  vehicles: VehicleState[];
  boat: BoatState;
  elapsedTime: number;
  /** Real-time operational Traffic Event Log (newest first, capped at 24 entries) */
  eventLog: TrafficEventEntry[];
  /** Internal tracker fields for clean event deduplication */
  nextEventId: number;
  lastLoggedPhase: BridgePhase;
  lastBoatWaiting: boolean;
  lastBoatTransiting: boolean;
  lastBoatInterlockActive: boolean;
  lastHighTensionTime: number;
  lastCrossingLogTime: number;
  vehiclesCrossedCount: number;
}

export function getWinchCenterX(side: -1 | 1): number {
  return (
    side *
    (BRIDGE_CONFIG.TOWER_X + BRIDGE_CONFIG.SHEAVE_RADIUS + BRIDGE_CONFIG.WINCH_DRUM_RADIUS)
  );
}

export function formatSimTimestamp(elapsedSec: number): string {
  // Anchor operational clock at 08:15:00 for authentic morning harbor log readability
  const totalSeconds = Math.floor(8 * 3600 + 15 * 60 + elapsedSec);
  const hh = String(Math.floor(totalSeconds / 3600) % 24).padStart(2, '0');
  const mm = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, '0');
  const ss = String(totalSeconds % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function pushTrafficEvent(
  state: BridgeSimulationState,
  message: string,
  severity: TrafficEventSeverity,
): void {
  const entry: TrafficEventEntry = {
    id: state.nextEventId++,
    timestamp: formatSimTimestamp(state.elapsedTime),
    message,
    severity,
  };
  state.eventLog.unshift(entry);
  if (state.eventLog.length > 24) {
    state.eventLog.length = 24;
  }
}

/**
 * Computes exact 2D pulley, cable tangent, gear-train rotation, elastic stretch,
 * and dynamic tension kinematics for West (side = -1) or East (side = +1) leaf.
 */
export function computeCableKinematics(
  angleRad: number,
  side: -1 | 1,
  angularAccel = 0,
  windLoadN = 0,
  closedCableLengthRef?: number,
): CableKinematics {
  const {
    HALF_SPAN,
    HINGE_Y,
    TOWER_X,
    SHEAVE_Y,
    SHEAVE_RADIUS,
    WINCH_DRUM_RADIUS,
    WINCH_Y,
    GEAR_RATIO,
    ANCHOR_DIST,
    ANCHOR_DY,
    LEAF_MASS_KG,
    LEAF_COM_DIST,
    GRAVITY,
  } = BRIDGE_CONFIG;

  const hingeX = side * HALF_SPAN;
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);

  const anchorX = hingeX - side * (ANCHOR_DIST * cosA - ANCHOR_DY * sinA);
  const anchorY = HINGE_Y + (ANCHOR_DIST * sinA + ANCHOR_DY * cosA);

  const sheaveX = side * TOWER_X;
  const sheaveY = SHEAVE_Y;

  const dx = anchorX - sheaveX;
  const dy = anchorY - sheaveY;
  const dist = Math.hypot(dx, dy);
  const safeDist = Math.max(dist, SHEAVE_RADIUS + 0.05);

  const diagonalLength = Math.sqrt(safeDist * safeDist - SHEAVE_RADIUS * SHEAVE_RADIUS);
  const baseAngle = Math.atan2(dy, dx);
  const tangentOffset = Math.acos(SHEAVE_RADIUS / safeDist);

  const diagTangentAngle = side === -1 ? baseAngle + tangentOffset : baseAngle - tangentOffset;
  const sheaveDiagTangent: Vec2 = {
    x: sheaveX + Math.cos(diagTangentAngle) * SHEAVE_RADIUS,
    y: sheaveY + Math.sin(diagTangentAngle) * SHEAVE_RADIUS,
  };

  const vertTangentAngle = side === -1 ? Math.PI : 0;
  const sheaveVertTangent: Vec2 = {
    x: sheaveX + side * SHEAVE_RADIUS,
    y: sheaveY,
  };

  let wrapAngle: number;
  if (side === -1) {
    wrapAngle = Math.PI - diagTangentAngle;
  } else {
    let normalized = diagTangentAngle;
    while (normalized < 0) normalized += Math.PI * 2;
    wrapAngle = normalized;
  }
  wrapAngle = Math.max(0.1, Math.min(Math.PI * 1.5, wrapAngle));
  const wrapArcLength = wrapAngle * SHEAVE_RADIUS;

  const verticalLength = Math.max(0.5, sheaveY - WINCH_Y);
  const winchTangent: Vec2 = {
    x: sheaveVertTangent.x,
    y: WINCH_Y,
  };

  const totalCableLength = diagonalLength + wrapArcLength + verticalLength;

  const closedRef =
    closedCableLengthRef !== undefined
      ? closedCableLengthRef
      : angleRad === 0
        ? totalCableLength
        : computeCableKinematics(0, side, 0, 0, 0).totalCableLength;

  const woundLength = closedRef - totalCableLength;

  const sheaveRotationZ = -side * (woundLength / SHEAVE_RADIUS);
  const drumRotationZ = side * (woundLength / WINCH_DRUM_RADIUS);
  // Meshing spur pinion rotates in opposite direction multiplied by reduction gear ratio
  const pinionRotationZ = -drumRotationZ * GEAR_RATIO;

  // Dynamic moment equilibrium around trunnion hinge:
  // Includes gravitational moment, rotational inertia acceleration torque, and aerodynamic wind pressure on raised deck
  const inertia = (1 / 3) * LEAF_MASS_KG * HALF_SPAN * HALF_SPAN;
  const gravityTorque = LEAF_MASS_KG * GRAVITY * LEAF_COM_DIST * Math.cos(angleRad);
  const windTorque = windLoadN * (HALF_SPAN * 0.5) * Math.sin(angleRad);
  const dynamicTorque = Math.max(0, gravityTorque + inertia * angularAccel + windTorque);

  const ux = (sheaveDiagTangent.x - anchorX) / diagonalLength;
  const uy = (sheaveDiagTangent.y - anchorY) / diagonalLength;
  const rx = anchorX - hingeX;
  const ry = anchorY - HINGE_Y;
  const leverArm = Math.max(0.85, Math.abs(rx * uy - ry * ux));

  // Two parallel wire ropes share the leaf load
  const totalTensionN = dynamicTorque / leverArm;
  const tensionKN = Math.max(14, totalTensionN / 2000);

  // Hooke's law axial elongation (mm) for 52mm braided steel wire rope (EA ~ 260 MN)
  const elasticStretchMm = ((tensionKN * 1000 * totalCableLength) / 260e6) * 1000;

  return {
    anchor: { x: anchorX, y: anchorY },
    sheaveDiagTangent,
    sheaveVertTangent,
    winchTangent,
    diagonalLength,
    wrapArcLength,
    verticalLength,
    totalCableLength,
    woundLength,
    sheaveRotationZ,
    drumRotationZ,
    pinionRotationZ,
    elasticStretchMm,
    tensionKN,
    wrapStartAngle: side === -1 ? diagTangentAngle : vertTangentAngle,
    wrapEndAngle: side === -1 ? vertTangentAngle : diagTangentAngle,
  };
}

const CLOSED_WEST_CABLE_LENGTH = computeCableKinematics(0, -1, 0, 0, 0).totalCableLength;
const CLOSED_EAST_CABLE_LENGTH = computeCableKinematics(0, 1, 0, 0, 0).totalCableLength;

export function createInitialVehicles(): VehicleState[] {
  return [
    {
      id: 1,
      direction: 1,
      x: -36,
      z: 1.85,
      speed: 10.5,
      cruiseSpeed: 11.4,
      length: 4.55,
      kind: 'sedan',
      color: 0xe63946, // Vibrant crimson-coral
      wheelAngle: 0,
      braking: false,
    },
    {
      id: 2,
      direction: 1,
      x: -9,
      z: 1.85,
      speed: 10.4,
      cruiseSpeed: 10.8,
      length: 4.9,
      kind: 'suv',
      color: 0x0eb59c, // Rich sunlit turquoise-emerald
      wheelAngle: 0,
      braking: false,
    },
    {
      id: 3,
      direction: 1,
      x: 24,
      z: 1.85,
      speed: 9.4,
      cruiseSpeed: 9.8,
      length: 6.6,
      kind: 'truck',
      color: 0x1e78e8, // Heroic royal blue cab
      wheelAngle: 0,
      braking: false,
    },
    {
      id: 4,
      direction: -1,
      x: 34,
      z: -1.85,
      speed: 11.2,
      cruiseSpeed: 11.6,
      length: 4.55,
      kind: 'sedan',
      color: 0xf5b800, // Saturated sunlit goldenrod
      wheelAngle: 0,
      braking: false,
    },
    {
      id: 5,
      direction: -1,
      x: 8,
      z: -1.85,
      speed: 10.2,
      cruiseSpeed: 10.6,
      length: 4.9,
      kind: 'suv',
      color: 0x8546e8, // Vibrant royal violet
      wheelAngle: 0,
      braking: false,
    },
    {
      id: 6,
      direction: -1,
      x: -28,
      z: -1.85,
      speed: 9.5,
      cruiseSpeed: 9.8,
      length: 6.6,
      kind: 'truck',
      color: 0xf26716, // Rich tangerine-vermilion cab
      wheelAngle: 0,
      braking: false,
    },
  ];
}

export function createInitialSimulationState(): BridgeSimulationState {
  const initial: BridgeSimulationState = {
    targetOpen: 0,
    angleRad: 0,
    angularVelocity: 0,
    angularAcceleration: 0,
    seatBounce: 0,
    seatBounceVel: 0,
    barrierProgress: 0,
    warningClock: 0,
    warningActive: false,
    boatInterlockActive: false,
    phase: 'closed',
    westCable: computeCableKinematics(0, -1, 0, 0, CLOSED_WEST_CABLE_LENGTH),
    eastCable: computeCableKinematics(0, 1, 0, 0, CLOSED_EAST_CABLE_LENGTH),
    vehicles: createInitialVehicles(),
    boat: {
      z: -42,
      direction: 1,
      speed: 3.6,
      cruiseSpeed: 4.0,
      waiting: false,
    },
    elapsedTime: 0,
    eventLog: [],
    nextEventId: 1,
    lastLoggedPhase: 'closed',
    lastBoatWaiting: false,
    lastBoatTransiting: false,
    lastBoatInterlockActive: false,
    lastHighTensionTime: -10,
    lastCrossingLogTime: 0,
    vehiclesCrossedCount: 0,
  };

  pushTrafficEvent(initial, 'Bridge closed: vehicles crossing both lanes', 'info');
  return initial;
}

export function createInitialFirstPersonState(): FirstPersonState {
  // Spawn on the clear west approach sidewalk looking straight down the deck & portal tower
  return {
    x: -24.8,
    y: BRIDGE_CONFIG.DECK_Y + 1.75,
    z: 3.45,
    yaw: -0.06,
    pitch: 0.08,
  };
}

/**
 * Advances drawbridge mechanics, elastic cable load, traffic interlock, vessel transit,
 * and emits real-time operational events to `state.eventLog`.
 */
export function stepBridgeSimulation(
  state: BridgeSimulationState,
  rawDt: number,
): BridgeSimulationState {
  const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
  state.elapsedTime += dt;

  const clampedTarget = Math.min(1, Math.max(0, state.targetOpen));
  state.targetOpen = clampedTarget;
  const targetAngle = clampedTarget * BRIDGE_CONFIG.MAX_ANGLE_RAD;

  const vehiclesOnSpan = state.vehicles.some(
    (v) => Math.abs(v.x) < BRIDGE_CONFIG.BARRIER_X - 1.2,
  );

  const needsBarriersClosed = clampedTarget > 0.008 || state.angleRad > 0.008;

  const barrierSpeed = 1.25;
  if (needsBarriersClosed) {
    state.barrierProgress = Math.min(1, state.barrierProgress + barrierSpeed * dt);
  } else {
    state.barrierProgress = Math.max(0, state.barrierProgress - barrierSpeed * dt);
  }

  state.warningActive =
    needsBarriersClosed || state.barrierProgress > 0.05 || Math.abs(state.angularVelocity) > 0.005;
  if (state.warningActive) {
    state.warningClock += dt;
  } else {
    state.warningClock = 0;
  }

  const boatUnderSpan = Math.abs(state.boat.z) < BRIDGE_CONFIG.BOAT_CHANNEL_LOCK_Z;
  const maritimeHoldNeeded =
    boatUnderSpan &&
    state.angleRad >= BRIDGE_CONFIG.BOAT_CLEAR_ANGLE_RAD - 0.14 &&
    targetAngle < Math.max(state.angleRad - 0.004, BRIDGE_CONFIG.BOAT_HOLD_CLEARANCE_RAD);

  state.boatInterlockActive = maritimeHoldNeeded;

  const canLift =
    state.angleRad > 0.015 || (state.barrierProgress >= 0.65 && !vehiclesOnSpan);

  let effectiveTargetAngle = targetAngle;
  if (!canLift && targetAngle > 0.001) {
    effectiveTargetAngle = 0;
  }
  if (maritimeHoldNeeded) {
    const safeHoldAngle = Math.min(
      BRIDGE_CONFIG.MAX_ANGLE_RAD,
      Math.max(state.angleRad, BRIDGE_CONFIG.BOAT_HOLD_CLEARANCE_RAD),
    );
    effectiveTargetAngle = Math.max(effectiveTargetAngle, safeHoldAngle);
  }

  const angleError = effectiveTargetAngle - state.angleRad;
  const kp = 3.9;
  const kd = 4.2;
  const maxAngularSpeed = 0.5;
  const maxAngularAccel = 0.78;

  const desiredVel = Math.max(-maxAngularSpeed, Math.min(maxAngularSpeed, angleError * kp));
  let angularAccel = (desiredVel - state.angularVelocity) * kd;

  // Subtle gravitational resistance / assist feel
  const gravityBias = -0.028 * Math.cos(state.angleRad);
  if (Math.abs(angleError) > 0.004) {
    angularAccel += gravityBias * 0.25;
  }
  angularAccel = Math.max(-maxAngularAccel, Math.min(maxAngularAccel, angularAccel));

  const prevAngle = state.angleRad;
  const prevVel = state.angularVelocity;

  state.angularVelocity += angularAccel * dt;
  state.angularVelocity = Math.max(
    -maxAngularSpeed,
    Math.min(maxAngularSpeed, state.angularVelocity),
  );
  state.angleRad += state.angularVelocity * dt;

  // Soft elastomeric shock-absorber seating bounce when landing at 0 deg
  if (state.angleRad <= 0) {
    if (prevAngle > 0.002 && prevVel < -0.04) {
      state.seatBounceVel = prevVel * 0.14;
    }
    state.angleRad = 0;
    if (state.angularVelocity < 0) state.angularVelocity = 0;
  } else if (state.angleRad >= BRIDGE_CONFIG.MAX_ANGLE_RAD) {
    state.angleRad = BRIDGE_CONFIG.MAX_ANGLE_RAD;
    if (state.angularVelocity > 0) state.angularVelocity = 0;
  }

  // Update damped spring oscillation of elastomeric abutment pads
  const bounceAccel = -140 * state.seatBounce - 18 * state.seatBounceVel;
  state.seatBounceVel += bounceAccel * dt;
  state.seatBounce += state.seatBounceVel * dt;
  if (Math.abs(state.seatBounce) < 0.0001 && Math.abs(state.seatBounceVel) < 0.0005) {
    state.seatBounce = 0;
    state.seatBounceVel = 0;
  }

  if (Math.abs(angleError) < 0.0015 && Math.abs(state.angularVelocity) < 0.002) {
    state.angleRad = effectiveTargetAngle;
    state.angularVelocity = 0;
    angularAccel = 0;
  }
  state.angularAcceleration = angularAccel;

  // Compute mechanical phase
  if (state.angleRad < 0.005 && state.barrierProgress < 0.05 && clampedTarget < 0.008) {
    state.phase = 'closed';
  } else if (state.angleRad < 0.005 && needsBarriersClosed && state.barrierProgress < 0.99) {
    state.phase = 'closingBarriers';
  } else if (state.angleRad < 0.005 && !needsBarriersClosed && state.barrierProgress >= 0.05) {
    state.phase = 'openingBarriers';
  } else if (state.angularVelocity > 0.008) {
    state.phase = 'raising';
  } else if (state.angularVelocity < -0.008) {
    state.phase = 'lowering';
  } else if (state.angleRad > 0.02) {
    state.phase = 'open';
  } else {
    state.phase = 'closingBarriers';
  }

  // Gentle variable river-valley wind gust acting on raised deck leaves
  const windGustN = 3200 + 1800 * Math.sin(state.elapsedTime * 0.75);

  state.westCable = computeCableKinematics(
    state.angleRad,
    -1,
    angularAccel,
    windGustN,
    CLOSED_WEST_CABLE_LENGTH,
  );
  state.eastCable = computeCableKinematics(
    state.angleRad,
    1,
    angularAccel,
    windGustN,
    CLOSED_EAST_CABLE_LENGTH,
  );

  // Step vehicles & count center crossings
  const crossedNow = stepVehicles(state, dt, needsBarriersClosed || state.barrierProgress > 0.15);
  state.vehiclesCrossedCount += crossedNow;

  // Step cargo vessel
  stepBoat(state, dt);

  // Emit authentic real-time Traffic Event Log entries on state transitions & thresholds
  emitOperationalEvents(state);

  return state;
}

function emitOperationalEvents(state: BridgeSimulationState): void {
  // 1. Bridge phase transitions
  if (state.phase !== state.lastLoggedPhase) {
    switch (state.phase) {
      case 'closingBarriers':
        pushTrafficEvent(state, 'Barriers lowering: traffic halted at gates', 'active');
        break;
      case 'raising':
        pushTrafficEvent(state, 'Hydraulic winches engaged: raising bridge leaves', 'active');
        break;
      case 'open':
        pushTrafficEvent(
          state,
          `Bridge open (${Math.round((state.angleRad * 180) / Math.PI)}°): marine channel clear`,
          'active',
        );
        break;
      case 'lowering':
        pushTrafficEvent(state, 'Winches unwinding: lowering bridge deck', 'active');
        break;
      case 'openingBarriers':
        pushTrafficEvent(state, 'Span locked flush: raising traffic barriers', 'info');
        break;
      case 'closed':
        pushTrafficEvent(state, 'Bridge closed: vehicles crossing', 'info');
        state.lastCrossingLogTime = state.elapsedTime;
        break;
    }
    state.lastLoggedPhase = state.phase;
  }

  // 2. Maintenance alert when live cable tension surges above threshold during heavy torque
  const peakTension = Math.max(state.westCable.tensionKN, state.eastCable.tensionKN);
  if (
    peakTension >= BRIDGE_CONFIG.HIGH_TENSION_ALERT_KN &&
    state.elapsedTime - state.lastHighTensionTime > 6.0
  ) {
    state.lastHighTensionTime = state.elapsedTime;
    pushTrafficEvent(
      state,
      `Maintenance alert: high tension detected (${Math.round(peakTension)} kN)`,
      'alert',
    );
  }

  // 3. Maritime vessel waiting or transiting channel
  const isTransiting = Math.abs(state.boat.z) < 16 && !state.boat.waiting;
  if (state.boat.waiting && !state.lastBoatWaiting) {
    pushTrafficEvent(state, 'River freighter holding: awaiting bridge clearance', 'active');
  }
  if (isTransiting && !state.lastBoatTransiting) {
    pushTrafficEvent(state, 'Vessel transiting center channel', 'info');
  }
  if (state.boatInterlockActive && !state.lastBoatInterlockActive) {
    pushTrafficEvent(
      state,
      'Safety interlock: holding span until vessel clears channel',
      'alert',
    );
  }
  state.lastBoatWaiting = state.boat.waiting;
  state.lastBoatTransiting = isTransiting;
  state.lastBoatInterlockActive = state.boatInterlockActive;

  // 4. Periodic live roadway flow update while bridge is closed and vehicles actively cross
  if (
    state.phase === 'closed' &&
    state.vehiclesCrossedCount >= 4 &&
    state.elapsedTime - state.lastCrossingLogTime > 9.0
  ) {
    state.lastCrossingLogTime = state.elapsedTime;
    pushTrafficEvent(
      state,
      `Bridge closed: steady traffic (${state.vehiclesCrossedCount} vehicles crossed)`,
      'info',
    );
  }
}

function stepVehicles(
  state: BridgeSimulationState,
  dt: number,
  bridgeBlocked: boolean,
): number {
  const { BARRIER_X, ROAD_EXTENT_X } = BRIDGE_CONFIG;
  const stopMargin = 2.6;
  let crossings = 0;

  for (const v of state.vehicles) {
    let desiredSpeed = v.cruiseSpeed;

    if (bridgeBlocked) {
      if (Math.abs(v.x) < BARRIER_X - 0.5) {
        desiredSpeed = v.cruiseSpeed * 1.4;
      } else if (v.direction === 1) {
        const stopX = -(BARRIER_X + stopMargin + v.length * 0.5);
        const distToStop = stopX - v.x;
        if (distToStop >= -0.8 && distToStop < 24) {
          if (distToStop <= 0.35) {
            desiredSpeed = 0;
          } else {
            desiredSpeed = Math.min(desiredSpeed, Math.sqrt(2 * 4.5 * distToStop));
          }
        }
      } else {
        const stopX = BARRIER_X + stopMargin + v.length * 0.5;
        const distToStop = v.x - stopX;
        if (distToStop >= -0.8 && distToStop < 24) {
          if (distToStop <= 0.35) {
            desiredSpeed = 0;
          } else {
            desiredSpeed = Math.min(desiredSpeed, Math.sqrt(2 * 4.5 * distToStop));
          }
        }
      }
    }

    for (const other of state.vehicles) {
      if (other.id === v.id || other.direction !== v.direction) continue;
      const forwardGap =
        v.direction === 1
          ? other.x - v.x - (other.length + v.length) * 0.5
          : v.x - other.x - (other.length + v.length) * 0.5;
      if (forwardGap > -1.0 && forwardGap < 16.0) {
        const safeGap = Math.max(0, forwardGap - 2.6);
        const followSpeed = safeGap <= 0.15 ? 0 : Math.sqrt(2 * 4.8 * safeGap);
        desiredSpeed = Math.min(desiredSpeed, followSpeed);
      }
    }

    const accelRate = desiredSpeed < v.speed ? 9.8 : 4.4;
    const prevSpeed = v.speed;
    if (v.speed < desiredSpeed) {
      v.speed = Math.min(desiredSpeed, v.speed + accelRate * dt);
    } else if (v.speed > desiredSpeed) {
      v.speed = Math.max(desiredSpeed, v.speed - accelRate * dt);
    }

    v.braking = v.speed < prevSpeed - 0.02 || (bridgeBlocked && v.speed < 0.25);

    const prevX = v.x;
    v.x += v.direction * v.speed * dt;
    v.wheelAngle += (v.speed * dt) / 0.38;

    // Count center-span crossing
    if ((prevX < 0 && v.x >= 0) || (prevX > 0 && v.x <= 0)) {
      crossings++;
    }

    if (v.direction === 1 && v.x > ROAD_EXTENT_X) {
      v.x = -ROAD_EXTENT_X;
    } else if (v.direction === -1 && v.x < -ROAD_EXTENT_X) {
      v.x = ROAD_EXTENT_X;
    }
  }

  return crossings;
}

function stepBoat(state: BridgeSimulationState, dt: number): void {
  const { boat, angleRad } = state;
  const spanClear = angleRad >= BRIDGE_CONFIG.BOAT_CLEAR_ANGLE_RAD;
  const holdZ = 22.0;
  const channelExtent = 86.0;

  let desiredSpeed = state.boatInterlockActive ? boat.cruiseSpeed * 1.38 : boat.cruiseSpeed;
  boat.waiting = false;

  if (!spanClear) {
    if (boat.direction === 1) {
      const distToHold = -holdZ - boat.z;
      if (distToHold >= -1.5 && distToHold < 22) {
        if (distToHold <= 0.4) {
          desiredSpeed = 0;
          boat.waiting = true;
        } else {
          desiredSpeed = Math.min(desiredSpeed, Math.max(0.4, distToHold * 0.28));
        }
      }
    } else {
      const distToHold = boat.z - holdZ;
      if (distToHold >= -1.5 && distToHold < 22) {
        if (distToHold <= 0.4) {
          desiredSpeed = 0;
          boat.waiting = true;
        } else {
          desiredSpeed = Math.min(desiredSpeed, Math.max(0.4, distToHold * 0.28));
        }
      }
    }
  }

  const rate = desiredSpeed < boat.speed ? 1.8 : 1.15;
  if (boat.speed < desiredSpeed) {
    boat.speed = Math.min(desiredSpeed, boat.speed + rate * dt);
  } else {
    boat.speed = Math.max(desiredSpeed, boat.speed - rate * dt);
  }

  boat.z += boat.direction * boat.speed * dt;

  if (boat.direction === 1 && boat.z > channelExtent) {
    boat.direction = -1;
  } else if (boat.direction === -1 && boat.z < -channelExtent) {
    boat.direction = 1;
  }
}

/**
 * Applies pointer drag deltas in First-Person mode with natural non-inverted laterality:
 * dragging right (dx > 0) turns the view right (+yaw -> +Z when facing +X);
 * dragging up (dy < 0) pitches the view upward (+pitch).
 */
export function applyFirstPersonLookDelta(
  player: FirstPersonState,
  dx: number,
  dy: number,
): FirstPersonState {
  player.yaw += dx * 0.0042;
  player.pitch = Math.max(-1.15, Math.min(1.25, player.pitch - dy * 0.0036));
  return player;
}

export function stepFirstPersonPlayer(
  player: FirstPersonState,
  input: FirstPersonInput,
  bridgeAngleRad: number,
  rawDt: number,
): FirstPersonState {
  const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
  const moveSpeed = input.sprint ? 7.2 : 4.4;

  // Forward look unit vector on XZ plane; right-hand screen vector is forward x up = (-fz, +fx)
  const fx = Math.cos(player.yaw);
  const fz = Math.sin(player.yaw);
  const rx = -fz;
  const rz = fx;

  let vx = fx * input.forward + rx * input.strafe;
  let vz = fz * input.forward + rz * input.strafe;
  const mag = Math.hypot(vx, vz);
  if (mag > 1) {
    vx /= mag;
    vz /= mag;
  }

  let nextX = player.x + vx * moveSpeed * dt;
  let nextZ = player.z + vz * moveSpeed * dt;

  nextX = Math.max(-44.0, Math.min(44.0, nextX));

  const nearWinchDeck = Math.abs(nextX) >= 12.1 && Math.abs(nextX) <= 17.5;
  const maxZ = nearWinchDeck ? 5.65 : 4.05;
  nextZ = Math.max(-maxZ, Math.min(maxZ, nextZ));

  const spanClosed = bridgeAngleRad < (2 * Math.PI) / 180;
  const hingeSafetyX = BRIDGE_CONFIG.HALF_SPAN + 0.45;
  if (!spanClosed && Math.abs(nextX) < hingeSafetyX) {
    const bankSign = player.x <= 0 ? -1 : 1;
    nextX = bankSign * hingeSafetyX;
  }

  const towerPositions: Vec2[] = [
    { x: -BRIDGE_CONFIG.TOWER_X, y: BRIDGE_CONFIG.CABLE_Z },
    { x: -BRIDGE_CONFIG.TOWER_X, y: -BRIDGE_CONFIG.CABLE_Z },
    { x: BRIDGE_CONFIG.TOWER_X, y: BRIDGE_CONFIG.CABLE_Z },
    { x: BRIDGE_CONFIG.TOWER_X, y: -BRIDGE_CONFIG.CABLE_Z },
  ];
  const minClearance = 0.85;
  for (const col of towerPositions) {
    const dx = nextX - col.x;
    const dz = nextZ - col.y;
    const d = Math.hypot(dx, dz);
    if (d < minClearance && d > 0.0001) {
      nextX = col.x + (dx / d) * minClearance;
      nextZ = col.y + (dz / d) * minClearance;
    }
  }

  player.x = nextX;
  player.z = nextZ;
  const onSidewalk = Math.abs(player.z) > 3.15;
  player.y = BRIDGE_CONFIG.DECK_Y + (onSidewalk ? 1.78 : 1.65);

  return player;
}

export function getPhaseLabelEs(phase: BridgePhase): string {
  switch (phase) {
    case 'closed':
      return 'Cerrado · Tráfico activo';
    case 'closingBarriers':
      return 'Bajando barreras';
    case 'raising':
      return 'Elevando tableros';
    case 'open':
      return 'Abierto · Paso fluvial';
    case 'lowering':
      return 'Descendiendo tableros';
    case 'openingBarriers':
      return 'Levantando barreras';
  }
}
