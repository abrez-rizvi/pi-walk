(() => {
  'use strict';

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function drawTriggerMarkers(ctx, markers, ink, invScale, now, showCrosshair, pulseEnabled) {
    for (let i = 0; i < markers.length; i++) {
      const m = markers[i];

      if (showCrosshair) {
        const ringR = 6.2 * invScale;
        const tickInner = 3.2 * invScale;
        const tickOuter = 9.2 * invScale;

        ctx.strokeStyle = `rgba(${ink},${ink},${ink},0.72)`;
        ctx.lineWidth = 1.25 * invScale;
        ctx.beginPath();
        ctx.arc(m.x, m.y, ringR, 0, Math.PI * 2);
        ctx.moveTo(m.x - tickOuter, m.y);
        ctx.lineTo(m.x - tickInner, m.y);
        ctx.moveTo(m.x + tickInner, m.y);
        ctx.lineTo(m.x + tickOuter, m.y);
        ctx.moveTo(m.x, m.y - tickOuter);
        ctx.lineTo(m.x, m.y - tickInner);
        ctx.moveTo(m.x, m.y + tickInner);
        ctx.lineTo(m.x, m.y + tickOuter);
        ctx.stroke();

        ctx.fillStyle = `rgba(${ink},${ink},${ink},0.92)`;
        ctx.beginPath();
        ctx.arc(m.x, m.y, 2.0 * invScale, 0, Math.PI * 2);
        ctx.fill();
      }

      if (pulseEnabled) {
        const ageMs = Math.max(0, now - m.triggeredAt);
        const cycle = (ageMs % 1800) / 1800;
        const ease = 1 - Math.pow(1 - cycle, 2);
        const pulseR = (3.5 + ease * 17.5) * invScale;
        const pulseAlpha = (1 - ease) * 0.78;

        ctx.strokeStyle = `rgba(${ink},${ink},${ink},${pulseAlpha.toFixed(3)})`;
        ctx.lineWidth = 1.5 * invScale;
        ctx.beginPath();
        ctx.arc(m.x, m.y, pulseR, 0, Math.PI * 2);
        ctx.stroke();

        const dotAlpha = 0.70 + 0.30 * Math.sin(cycle * Math.PI * 2);
        ctx.fillStyle = `rgba(${ink},${ink},${ink},${dotAlpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(m.x, m.y, 2.5 * invScale, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function renderWalkCanvas(ctx, s) {
    const {
      viewW, viewH, dpr, camX, camY, camScale, themeMix,
      vx, vy, floorStep, tipX, tipY, activeDigit, dirMap,
      markers, showMarkers, pulseMarkers, now
    } = s;

    const bgCenter = Math.round(lerp(9, 255, themeMix));
    const bgEdge = Math.round(lerp(3, 242, themeMix));
    const ink = Math.round(lerp(255, 10, themeMix));

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const grad = ctx.createRadialGradient(
      viewW * 0.5, viewH * 0.5, 0,
      viewW * 0.5, viewH * 0.5, Math.max(viewW, viewH) * 0.72
    );
    grad.addColorStop(0, `rgb(${bgCenter},${bgCenter},${bgCenter})`);
    grad.addColorStop(1, `rgb(${bgEdge},${bgEdge},${bgEdge})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, viewW, viewH);

    ctx.save();
    ctx.translate(viewW * 0.5, viewH * 0.5);
    ctx.scale(camScale, camScale);
    ctx.translate(-camX, -camY);

    const baseStrokePx = clamp(1.05 + Math.log10(Math.max(1, camScale)) * 0.55, 1.0, 2.2);
    const invScale = 1 / camScale;

    // 10-way geometric compass at origin
    const compassFade = clamp((camScale - 3.5) / 14, 0, 1);
    if (compassFade > 0.01) {
      const compassR = 1.6;
      ctx.lineWidth = 1 * invScale;
      ctx.strokeStyle = `rgba(${ink},${ink},${ink},${(0.085 * compassFade).toFixed(4)})`;
      ctx.beginPath();
      ctx.arc(0, 0, compassR, 0, Math.PI * 2);
      for (let i = 0; i < 10; i++) {
        ctx.moveTo(dirMap.SPOKE_DX[i] * 0.35, dirMap.SPOKE_DY[i] * 0.35);
        ctx.lineTo(dirMap.SPOKE_DX[i] * compassR, dirMap.SPOKE_DY[i] * compassR);
      }
      ctx.stroke();

      const activeSpoke = dirMap.getSpoke(activeDigit);
      ctx.strokeStyle = `rgba(${ink},${ink},${ink},${(0.28 * compassFade).toFixed(4)})`;
      ctx.lineWidth = 1.4 * invScale;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(dirMap.SPOKE_DX[activeSpoke] * compassR, dirMap.SPOKE_DY[activeSpoke] * compassR);
      ctx.stroke();
    }

    // Origin dot
    ctx.fillStyle = `rgba(${ink},${ink},${ink},0.35)`;
    ctx.beginPath();
    ctx.arc(0, 0, 2.4 * invScale, 0, Math.PI * 2);
    ctx.fill();

    // Walk path in layered monochrome opacity
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = baseStrokePx * invScale;

    const tailLen = 140;
    const bodyEnd = Math.max(0, floorStep - tailLen);

    if (bodyEnd > 0) {
      const bodyAlpha = clamp(0.46 - Math.log10(Math.max(10, bodyEnd)) * 0.045, 0.28, 0.44);
      ctx.strokeStyle = `rgba(${ink},${ink},${ink},${bodyAlpha.toFixed(3)})`;
      const chunkSize = 2500;
      for (let start = 0; start < bodyEnd; start += chunkSize) {
        const end = Math.min(bodyEnd, start + chunkSize);
        ctx.beginPath();
        ctx.moveTo(vx[start], vy[start]);
        for (let i = start + 1; i <= end; i++) {
          ctx.lineTo(vx[i], vy[i]);
        }
        ctx.stroke();
      }
    }

    if (floorStep > bodyEnd) {
      const bands = [
        { from: bodyEnd, to: Math.max(bodyEnd, floorStep - 90), alpha: 0.50 },
        { from: Math.max(bodyEnd, floorStep - 90), to: Math.max(bodyEnd, floorStep - 45), alpha: 0.66 },
        { from: Math.max(bodyEnd, floorStep - 45), to: Math.max(bodyEnd, floorStep - 15), alpha: 0.82 },
        { from: Math.max(bodyEnd, floorStep - 15), to: floorStep, alpha: 0.94 }
      ];
      for (let b = 0; b < bands.length; b++) {
        const band = bands[b];
        if (band.to <= band.from) continue;
        ctx.strokeStyle = `rgba(${ink},${ink},${ink},${band.alpha})`;
        ctx.beginPath();
        ctx.moveTo(vx[band.from], vy[band.from]);
        for (let i = band.from + 1; i <= band.to; i++) {
          ctx.lineTo(vx[i], vy[i]);
        }
        ctx.stroke();
      }
    }

    // Active smoothly interpolated tip segment
    ctx.strokeStyle = `rgb(${ink},${ink},${ink})`;
    ctx.lineWidth = (baseStrokePx * 1.18) * invScale;
    ctx.beginPath();
    ctx.moveTo(vx[floorStep], vy[floorStep]);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    // Highlighted shuffle trigger points (crosshair and/or pulse, independently)
    if ((showMarkers || pulseMarkers) && markers.length > 0) {
      drawTriggerMarkers(ctx, markers, ink, invScale, now, showMarkers, pulseMarkers);
    }

    // Leading dot + subtle halo
    const haloRadius = 11 * invScale;
    const halo = ctx.createRadialGradient(tipX, tipY, 0, tipX, tipY, haloRadius);
    halo.addColorStop(0, `rgba(${ink},${ink},${ink},0.28)`);
    halo.addColorStop(1, `rgba(${ink},${ink},${ink},0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(tipX, tipY, haloRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = `rgb(${ink},${ink},${ink})`;
    ctx.beginPath();
    ctx.arc(tipX, tipY, 3.1 * invScale, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  const api = { renderWalkCanvas, drawTriggerMarkers };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (typeof window !== 'undefined') {
    window.WalkRenderer = api;
  }
})();
