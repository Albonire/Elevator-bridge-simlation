import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BRIDGE_CONFIG,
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
