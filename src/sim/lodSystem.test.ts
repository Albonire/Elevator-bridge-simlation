import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BRIDGE_FOG_CONFIG,
  TREE_LOD_THRESHOLDS,
  VEHICLE_LOD_THRESHOLDS,
  computeDepthBoundaryFogFactor,
  computeLodLevel,
} from './lodSystem';

test('boundary-only thick fog keeps entire bridge & valley 100% clear while obscuring map perimeter & vehicle vanishing points', () => {
  // Entire bridge center, both portal towers (+/-13m), and approaches (+/-30m) have ZERO fog even from orbit distance (45-58m)
  assert.equal(computeDepthBoundaryFogFactor(42, 0, 0, BRIDGE_FOG_CONFIG), 0);
  assert.equal(computeDepthBoundaryFogFactor(56, 13, 4.5, BRIDGE_FOG_CONFIG), 0);
  assert.equal(computeDepthBoundaryFogFactor(48, -30, 2, BRIDGE_FOG_CONFIG), 0);

  // Mid-perimeter transition (|x| = 44m) ramps up thickly into mist
  const midPerimeterFog = computeDepthBoundaryFogFactor(35, 44, 0, BRIDGE_FOG_CONFIG);
  assert.ok(
    midPerimeterFog > 0.4 && midPerimeterFog < 0.9,
    `Expected thick perimeter ramp at 44m, got ${midPerimeterFog}`,
  );

  // Vehicle despawn vanishing points (|x| = 54m..64m) are 100% obscured even if camera is close
  assert.equal(computeDepthBoundaryFogFactor(15, 54, 0, BRIDGE_FOG_CONFIG), 1);
  assert.equal(computeDepthBoundaryFogFactor(20, -64, 0, BRIDGE_FOG_CONFIG), 1);

  // River/map Z boundary (|z| = 54m) and diagonal corners (46, 46) are 100% obscured
  assert.equal(computeDepthBoundaryFogFactor(25, 0, 54, BRIDGE_FOG_CONFIG), 1);
  assert.equal(computeDepthBoundaryFogFactor(25, 46, 46, BRIDGE_FOG_CONFIG), 1);
});

test('vehicle LOD transitions cleanly across High, Medium, Low, and Fog-Culled tiers with hysteresis', () => {
  assert.equal(computeLodLevel(34, 0, 0, undefined, VEHICLE_LOD_THRESHOLDS), 0);
  assert.equal(computeLodLevel(52, 20, 0, undefined, VEHICLE_LOD_THRESHOLDS), 1);
  assert.equal(computeLodLevel(63, 42, 0, undefined, VEHICLE_LOD_THRESHOLDS), 2);
  assert.equal(computeLodLevel(72, 42, 0, undefined, VEHICLE_LOD_THRESHOLDS), 3);

  // Hysteresis prevents rapid popping right on the 46m boundary
  assert.equal(computeLodLevel(47.5, 5, 0, 0, VEHICLE_LOD_THRESHOLDS), 0);
  assert.equal(computeLodLevel(49.0, 5, 0, 0, VEHICLE_LOD_THRESHOLDS), 1);
  assert.equal(computeLodLevel(44.5, 5, 0, 1, VEHICLE_LOD_THRESHOLDS), 1);
  assert.equal(computeLodLevel(43.0, 5, 0, 1, VEHICLE_LOD_THRESHOLDS), 0);

  // Vehicle beyond the road vanishing point is culled even if close to camera
  assert.equal(computeLodLevel(18, 57.5, 0, 0, VEHICLE_LOD_THRESHOLDS), 3);
});

test('tree LOD buckets reduce detail smoothly with distance and cull beyond fog horizon', () => {
  assert.equal(computeLodLevel(24, 24, 15, undefined, TREE_LOD_THRESHOLDS), 0);
  assert.equal(computeLodLevel(44, 28, 30, undefined, TREE_LOD_THRESHOLDS), 1);
  assert.equal(computeLodLevel(62, 38, 45, undefined, TREE_LOD_THRESHOLDS), 2);
  assert.equal(computeLodLevel(74, 42, 48, undefined, TREE_LOD_THRESHOLDS), 3);
  assert.equal(computeLodLevel(30, 24, 62, undefined, TREE_LOD_THRESHOLDS), 3);
});
