'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { computePiDigits, createDirectionMap, createTriggerTracker } = require('./pi.js');
const { drawTriggerMarkers } = require('./renderer.js');
const { computePinchTransform } = require('./camera.js');

test('default direction map assigns digit d to spoke d and angle d * 36', () => {
  const map = createDirectionMap();
  assert.equal(map.isDefault(), true);
  for (let d = 0; d < 10; d++) {
    assert.equal(map.getSpoke(d), d);
    assert.equal(map.getAngleDeg(d), d * 36);
  }
  const north = map.getVector(0);
  assert.ok(Math.abs(north.dx - 0) < 1e-12);
  assert.ok(Math.abs(north.dy - -1) < 1e-12);
});

test('shuffle creates a non-identity bijection of all 10 spokes and reset restores default', () => {
  const map = createDirectionMap();
  // Deterministic RNG returning 0 forces swap fallback if Fisher-Yates stays identity
  map.shuffle(() => 0.42);

  assert.equal(map.isDefault(), false);
  const spokes = new Set();
  for (let d = 0; d < 10; d++) {
    const spoke = map.getSpoke(d);
    assert.ok(Number.isInteger(spoke) && spoke >= 0 && spoke <= 9);
    spokes.add(spoke);
    assert.equal(map.getAngleDeg(d), spoke * 36);
  }
  assert.equal(spokes.size, 10);

  map.reset();
  assert.equal(map.isDefault(), true);
  assert.equal(map.getAngleDeg(3), 108);
});

test('trigger tracker counts shuffles, deduplicates same-step markers, and clears on reset', () => {
  const tracker = createTriggerTracker();
  assert.equal(tracker.getCount(), 0);
  assert.deepEqual(tracker.getMarkers(), []);

  tracker.record(12, 3.5, -2.0, 1000);
  assert.equal(tracker.getCount(), 1);
  assert.equal(tracker.getMarkers().length, 1);
  assert.deepEqual(tracker.getMarkers()[0], { step: 12, x: 3.5, y: -2.0, triggeredAt: 1000 });

  // Triggering again before advancing past step 12 increments count but updates same-step marker
  tracker.record(12, 3.5, -2.0, 1500);
  assert.equal(tracker.getCount(), 2);
  assert.equal(tracker.getMarkers().length, 1);
  assert.equal(tracker.getMarkers()[0].triggeredAt, 1500);

  tracker.record(48, -1.2, 4.4, 2200);
  assert.equal(tracker.getCount(), 3);
  assert.equal(tracker.getMarkers().length, 2);

  tracker.reset();
  assert.equal(tracker.getCount(), 0);
  assert.deepEqual(tracker.getMarkers(), []);
});

test('drawTriggerMarkers renders pulse without crosshair when showCrosshair is false and pulseEnabled is true', () => {
  const ops = [];
  const mockCtx = {
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 0,
    beginPath() { ops.push('beginPath'); },
    arc() { ops.push('arc'); },
    moveTo() { ops.push('moveTo'); },
    lineTo() { ops.push('lineTo'); },
    stroke() { ops.push('stroke'); },
    fill() { ops.push('fill'); }
  };

  drawTriggerMarkers(mockCtx, [{ step: 10, x: 1, y: 2, triggeredAt: 100 }], 255, 0.05, 500, false, true);
  assert.ok(ops.includes('arc'), 'expected pulse ring/dot arcs to render');
  assert.ok(!ops.includes('lineTo'), 'expected no crosshair lines when showCrosshair is false');
});

test('computePiDigits produces accurate Chudnovsky prefix and suffix digits', () => {
  const pi100 = computePiDigits(100);
  assert.equal(
    pi100,
    '31415926535897932384626433832795028841971693993751058209749445923078164062862089986280348253421170679'
  );
});

test('computePinchTransform scales proportionally and keeps pinch midpoint anchored in world space', () => {
  const startCam = { camX: 0, camY: 0, camScale: 40 };
  const p1 = { x: 400, y: 300 };
  const p2 = { x: 600, y: 300 }; // dist = 200, mid = (500, 300)
  // Double finger separation and shift midpoint right by 50px
  const q1 = { x: 350, y: 300 };
  const q2 = { x: 750, y: 300 }; // dist = 400, mid = (550, 300)

  const next = computePinchTransform(startCam, p1, p2, q1, q2, 1000, 600);
  assert.equal(next.camScale, 80);
  // Old midpoint was at screen center (500,300) -> world (0,0).
  // New midpoint at (550,300) must also map to world (0,0):
  // camX + (550 - 500) / 80 = 0 => camX = -50 / 80 = -0.625
  assert.ok(Math.abs(next.camX - (-0.625)) < 1e-9);
  assert.ok(Math.abs(next.camY - 0) < 1e-9);
});
