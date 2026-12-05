(() => {
  'use strict';

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function computePinchTransform(startCam, p1Start, p2Start, p1Now, p2Now, viewW, viewH) {
    const startDist = Math.hypot(p2Start.x - p1Start.x, p2Start.y - p1Start.y);
    const nowDist = Math.hypot(p2Now.x - p1Now.x, p2Now.y - p1Now.y);
    const ratio = startDist > 1e-6 ? nowDist / startDist : 1;
    const nextScale = clamp(startCam.camScale * ratio, 0.35, 320);

    const startMidX = (p1Start.x + p2Start.x) * 0.5;
    const startMidY = (p1Start.y + p2Start.y) * 0.5;
    const nowMidX = (p1Now.x + p2Now.x) * 0.5;
    const nowMidY = (p1Now.y + p2Now.y) * 0.5;

    const worldMidX = startCam.camX + (startMidX - viewW * 0.5) / startCam.camScale;
    const worldMidY = startCam.camY + (startMidY - viewH * 0.5) / startCam.camScale;

    return {
      camScale: nextScale,
      camX: worldMidX - (nowMidX - viewW * 0.5) / nextScale,
      camY: worldMidY - (nowMidY - viewH * 0.5) / nextScale
    };
  }

  function attachCameraInput(canvas, cam, onManualMove, onAutoFit) {
    const pointers = new Map();
    let dragStart = null;
    let pinchStart = null;

    function snapshotSingle() {
      const first = pointers.values().next().value;
      dragStart = {
        x: first.x,
        y: first.y,
        camX: cam.camX,
        camY: cam.camY
      };
      pinchStart = null;
    }

    function snapshotPinch() {
      const iter = pointers.values();
      const a = iter.next().value;
      const b = iter.next().value;
      pinchStart = {
        p1: { x: a.x, y: a.y },
        p2: { x: b.x, y: b.y },
        cam: { camX: cam.camX, camY: cam.camY, camScale: cam.camScale }
      };
      dragStart = null;
    }

    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch (_) {}

      if (pointers.size === 1) {
        snapshotSingle();
      } else if (pointers.size === 2) {
        onManualMove();
        snapshotPinch();
      }
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (pointers.size === 2 && pinchStart) {
        const iter = pointers.values();
        const a = iter.next().value;
        const b = iter.next().value;
        const next = computePinchTransform(
          pinchStart.cam,
          pinchStart.p1,
          pinchStart.p2,
          a,
          b,
          cam.viewW,
          cam.viewH
        );
        cam.camScale = next.camScale;
        cam.camX = next.camX;
        cam.camY = next.camY;
        return;
      }

      if (pointers.size === 1 && dragStart) {
        const dx = e.clientX - dragStart.x;
        const dy = e.clientY - dragStart.y;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
          onManualMove();
          cam.camX = dragStart.camX - dx / cam.camScale;
          cam.camY = dragStart.camY - dy / cam.camScale;
        }
      }
    });

    function releasePointer(e) {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch (_) {}

      if (pointers.size === 1) {
        snapshotSingle();
      } else if (pointers.size === 0) {
        dragStart = null;
        pinchStart = null;
      }
    }

    canvas.addEventListener('pointerup', releasePointer);
    canvas.addEventListener('pointercancel', releasePointer);

    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      onManualMove();
      const factor = Math.exp(-e.deltaY * 0.0014);
      const nextScale = clamp(cam.camScale * factor, 0.35, 320);

      const wx = cam.camX + (e.clientX - cam.viewW * 0.5) / cam.camScale;
      const wy = cam.camY + (e.clientY - cam.viewH * 0.5) / cam.camScale;

      cam.camScale = nextScale;
      cam.camX = wx - (e.clientX - cam.viewW * 0.5) / cam.camScale;
      cam.camY = wy - (e.clientY - cam.viewH * 0.5) / cam.camScale;
    }, { passive: false });

    canvas.addEventListener('dblclick', onAutoFit);
  }

  const api = { computePinchTransform, attachCameraInput };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (typeof window !== 'undefined') {
    window.WalkCamera = api;
  }
})();
