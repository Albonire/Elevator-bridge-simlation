import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BRIDGE_CONFIG,
  applyFirstPersonLookDelta,
  computeCableKinematics,
  createInitialFirstPersonState,
  createInitialSimulationState,
  stepBridgeSimulation,
  stepFirstPersonPlayer,
} from './bridgePhysics';

test('cable length shortens monotonically and sheaves, drums & pinion gears rotate at exact ratios', () => {
  const angles = [0, 0.25, 0.5, 0.85, BRIDGE_CONFIG.MAX_ANGLE_RAD];
  const closedWest = computeCableKinematics(0, -1);
  const closedEast = computeCableKinematics(0, 1);

  let prevWestLen = closedWest.totalCableLength;
  let prevEastLen = closedEast.totalCableLength;

  for (let i = 1; i < angles.length; i++) {
    const a = angles[i];
    const west = computeCableKinematics(a, -1, 0, 0, closedWest.totalCableLength);
    const east = computeCableKinematics(a, 1, 0, 0, closedEast.totalCableLength);

    assert.ok(west.totalCableLength < prevWestLen);
    assert.ok(east.totalCableLength < prevEastLen);
    assert.ok(Math.abs(west.totalCableLength - east.totalCableLength) < 1e-6);

    const expectedWestSheave = west.woundLength / BRIDGE_CONFIG.SHEAVE_RADIUS;
    const expectedWestDrum = -west.woundLength / BRIDGE_CONFIG.WINCH_DRUM_RADIUS;
    assert.ok(Math.abs(west.sheaveRotationZ - expectedWestSheave) < 1e-6);
    assert.ok(Math.abs(west.drumRotationZ - expectedWestDrum) < 1e-6);
    assert.ok(
      Math.abs(west.pinionRotationZ + expectedWestDrum * BRIDGE_CONFIG.GEAR_RATIO) < 1e-6,
      'Pinion gear must counter-rotate at exact GEAR_RATIO',
    );
    assert.ok(west.elasticStretchMm > 0, 'Steel cable must exhibit positive Hookean stretch');

    prevWestLen = west.totalCableLength;
    prevEastLen = east.totalCableLength;
  }
});

test('cable tension decreases at steep angles and emits high-tension maintenance alert under lift torque', () => {
  const closed = computeCableKinematics(0, -1);
  const raised = computeCableKinematics(
    BRIDGE_CONFIG.MAX_ANGLE_RAD,
    -1,
    0,
    0,
    closed.totalCableLength,
  );
  assert.ok(closed.tensionKN > 50);
  assert.ok(raised.tensionKN > 10);
  assert.ok(raised.tensionKN < closed.tensionKN);

  const state = createInitialSimulationState();
  assert.equal(state.eventLog.length, 1);
  assert.match(state.eventLog[0].message, /Bridge closed/i);

  // Command full opening to trigger barrier lowering, lifting, and peak-torque tension alert
  state.targetOpen = 1;
  for (let i = 0; i < 420; i++) {
    stepBridgeSimulation(state, 0.025);
  }

  const messages = state.eventLog.map((e) => e.message);
  assert.ok(
    messages.some((m) => /Barriers lowering/i.test(m)),
    'Traffic Event Log must record barriers lowering',
  );
  assert.ok(
    messages.some((m) => /Hydraulic winches engaged/i.test(m)),
    'Traffic Event Log must record hydraulic winches lifting',
  );
  assert.ok(
    messages.some((m) => /Maintenance alert: high tension detected/i.test(m)),
    'Traffic Event Log must emit high tension maintenance alert during heavy lift torque',
  );
  assert.ok(
    messages.some((m) => /Bridge open/i.test(m)),
    'Traffic Event Log must record open marine channel',
  );
});

test('safety interlock lowers barriers, clears span, raises leaves to 72 deg, and resumes traffic when closed', () => {
  const state = createInitialSimulationState();
  state.targetOpen = 1;

  for (let i = 0; i < 480; i++) {
    stepBridgeSimulation(state, 0.025);
  }
  assert.ok(state.barrierProgress >= 0.99);
  assert.ok(Math.abs(state.angleRad - BRIDGE_CONFIG.MAX_ANGLE_RAD) < 0.02);
  assert.equal(state.phase, 'open');

  for (const v of state.vehicles) {
    assert.ok(Math.abs(v.x) >= BRIDGE_CONFIG.BARRIER_X - 1.5);
  }

  state.targetOpen = 0;
  for (let i = 0; i < 480; i++) {
    stepBridgeSimulation(state, 0.025);
  }
  assert.ok(state.angleRad < 0.005);
  assert.ok(state.barrierProgress < 0.01);
  assert.equal(state.phase, 'closed');
});

test('river freighter waits outside closed span, logs holding event, and transits once bridge opens', () => {
  const state = createInitialSimulationState();
  state.boat.z = -30;
  state.boat.direction = 1;
  state.targetOpen = 0;

  for (let i = 0; i < 400; i++) {
    stepBridgeSimulation(state, 0.025);
  }
  assert.equal(state.boat.waiting, true);
  assert.ok(state.eventLog.some((e) => /freighter holding/i.test(e.message)));

  state.targetOpen = 1;
  for (let i = 0; i < 900; i++) {
    stepBridgeSimulation(state, 0.025);
  }
  assert.equal(state.boat.waiting, false);
  assert.ok(state.boat.z > 5.0);
  assert.ok(state.eventLog.some((e) => /Vessel transiting/i.test(e.message)));
});

test('maritime closing interlock holds leaves safely open while ship crosses under span, then closes once clear', () => {
  const state = createInitialSimulationState();
  // Open bridge fully and place ship directly under the center channel
  state.targetOpen = 1;
  state.angleRad = BRIDGE_CONFIG.MAX_ANGLE_RAD;
  state.barrierProgress = 1;
  state.boat.z = 0;
  state.boat.direction = 1;
  state.boat.speed = 4.0;

  // Operator commands immediate closing while ship is underneath
  state.targetOpen = 0;
  for (let i = 0; i < 60; i++) {
    stepBridgeSimulation(state, 0.025);
    if (Math.abs(state.boat.z) < BRIDGE_CONFIG.BOAT_CHANNEL_LOCK_Z) {
      assert.equal(state.boatInterlockActive, true, 'Interlock must stay active while ship is under span');
      assert.ok(
        state.angleRad >= BRIDGE_CONFIG.BOAT_HOLD_CLEARANCE_RAD - 0.01,
        'Bridge leaves must never descend onto the passing cargo ship',
      );
    }
  }
  assert.ok(
    state.eventLog.some((e) => /Safety interlock: holding span/i.test(e.message)),
    'Interlock activation must be logged',
  );

  // Advance until ship fully clears the channel and bridge automatically finishes closing
  for (let i = 0; i < 420; i++) {
    stepBridgeSimulation(state, 0.025);
  }
  assert.ok(state.boat.z >= BRIDGE_CONFIG.BOAT_CHANNEL_LOCK_Z);
  assert.equal(state.boatInterlockActive, false);
  assert.ok(state.angleRad < 0.01, 'Bridge must automatically finish closing after ship clears');
  assert.equal(state.phase, 'closed');
});

test('first-person observer stays within walkable bounds and cannot walk onto raised leaves', () => {
  const fp = createInitialFirstPersonState();
  const raisedAngle = (45 * Math.PI) / 180;
  for (let i = 0; i < 200; i++) {
    stepFirstPersonPlayer(fp, { forward: 1, strafe: 0 }, raisedAngle, 0.025);
  }
  assert.ok(fp.x <= -(BRIDGE_CONFIG.HALF_SPAN + 0.4));

  for (let i = 0; i < 260; i++) {
    stepFirstPersonPlayer(fp, { forward: 1, strafe: 0 }, 0, 0.025);
  }
  assert.ok(fp.x > 0);
});

test('first-person look and lateral strafe match natural non-inverted screen directions', () => {
  const fp = createInitialFirstPersonState();
  fp.yaw = 0; // Looking straight +X: +Z is screen-right, -Z is screen-left
  fp.pitch = 0;

  // Dragging right (dx > 0) turns view right (+yaw -> +Z)
  applyFirstPersonLookDelta(fp, 100, 0);
  assert.ok(fp.yaw > 0, `Dragging right should turn right (+yaw), got ${fp.yaw}`);
  assert.ok(Math.sin(fp.yaw) > 0, 'Look vector should point toward screen-right (+Z)');

  // Dragging left (dx < 0) turns view back left (-yaw)
  applyFirstPersonLookDelta(fp, -200, 0);
  assert.ok(fp.yaw < 0, `Dragging left should turn left (-yaw), got ${fp.yaw}`);

  // Facing +X (yaw = 0): strafe right (+1) moves toward +Z, strafe left (-1) moves toward -Z
  fp.yaw = 0;
  fp.x = -25;
  fp.z = 0;
  stepFirstPersonPlayer(fp, { forward: 0, strafe: 1 }, 0, 0.05);
  assert.ok(fp.z > 0, `Strafe right should move toward +Z, got ${fp.z}`);

  fp.z = 0;
  stepFirstPersonPlayer(fp, { forward: 0, strafe: -1 }, 0, 0.05);
  assert.ok(fp.z < 0, `Strafe left should move toward -Z, got ${fp.z}`);
});
