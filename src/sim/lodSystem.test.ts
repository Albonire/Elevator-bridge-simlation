import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BRIDGE_FOG_CONFIG,
  TREE_LOD_THRESHOLDS,
  VEHICLE_LOD_THRESHOLDS,
  computeDepthBoundaryFogFactor,
  computeLodLevel,
} from './lodSystem';

test('depth-boundary fog keeps bridge center crisp and fully obscures map edges & vehicle vanishing point', () => {
  // Bridge center seen from default orbit camera (~41.4m): virtually 0 fog
  const centerFog = computeDepthBoundaryFogFactor(41.4, 0, 0, BRIDGE_FOG_CONFIG);
  assert.ok(centerFog < 0.05, `Bridge center should stay crystal clear, got ${centerFog}`);

  // Vehicle despawn vanishing point (|x| = 68m) is 100% obscured even if camera is close!
  const vanishFogClose = computeDepthBoundaryFogFactor(15, 68, 0, BRIDGE_FOG_CONFIG);
  assert.equal(vanishFogClose, 1, 'Vehicle vanishing point must be 100% hidden in mist');

  const vanishFogWest = computeDepthBoundaryFogFactor(20, -68, 0, BRIDGE_FOG_CONFIG);
  assert.equal(vanishFogWest, 1, 'West vehicle vanishing point must be 100% hidden in mist');

  // River/map Z boundary (|z| = 75m) is 100% obscured from any camera position
  const mapEdgeZ = computeDepthBoundaryFogFactor(25, 0, 75, BRIDGE_FOG_CONFIG);
  assert.equal(mapEdgeZ, 1, 'River map border must be 100% hidden in mist');

  // Far depth (> 82m) is 100% obscured
  const farDepth = computeDepthBoundaryFogFactor(84, 0, 0, BRIDGE_FOG_CONFIG);
  assert.equal(farDepth, 1, 'Far camera depth must be 100% obscured');
});

test('vehicle LOD transitions cleanly across High, Medium, Low, and Fog-Culled tiers with hysteresis', () => {
  assert.equal(computeLodLevel(36, 0, 0, undefined, VEHICLE_LOD_THRESHOLDS), 0);
  assert.equal(computeLodLevel(56, 20, 0, undefined, VEHICLE_LOD_THRESHOLDS), 1);
  assert.equal(computeLodLevel(70, 42, 0, undefined, VEHICLE_LOD_THRESHOLDS), 2);
  assert.equal(computeLodLevel(82, 42, 0, undefined, VEHICLE_LOD_THRESHOLDS), 3);

  // Hysteresis prevents rapid popping right on the 48m boundary
  assert.equal(computeLodLevel(49.5, 5, 0, 0, VEHICLE_LOD_THRESHOLDS), 0);
  assert.equal(computeLodLevel(51.0, 5, 0, 0, VEHICLE_LOD_THRESHOLDS), 1);
  assert.equal(computeLodLevel(46.5, 5, 0, 1, VEHICLE_LOD_THRESHOLDS), 1);
  assert.equal(computeLodLevel(45.0, 5, 0, 1, VEHICLE_LOD_THRESHOLDS), 0);

  // Vehicle beyond the road vanishing point is culled even if close to camera
  assert.equal(computeLodLevel(18, 67.5, 0, 0, VEHICLE_LOD_THRESHOLDS), 3);
});

test('tree LOD buckets reduce detail smoothly with distance and cull beyond fog horizon', () => {
  assert.equal(computeLodLevel(26, 24, 15, undefined, TREE_LOD_THRESHOLDS), 0);
  assert.equal(computeLodLevel(48, 28, 30, undefined, TREE_LOD_THRESHOLDS), 1);
  assert.equal(computeLodLevel(68, 38, 45, undefined, TREE_LOD_THRESHOLDS), 2);
  assert.equal(computeLodLevel(84, 42, 48, undefined, TREE_LOD_THRESHOLDS), 3);
  assert.equal(computeLodLevel(30, 24, 76, undefined, TREE_LOD_THRESHOLDS), 3);
});
