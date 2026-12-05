(() => {
  'use strict';

  const { computePiDigits, spawnPiWorker, createDirectionMap, createTriggerTracker } = window.PiGenerator;
  const { attachCameraInput } = window.WalkCamera;
  const { renderWalkCanvas } = window.WalkRenderer;
  const dirMap = createDirectionMap();
  const triggers = createTriggerTracker();

  // --- DOM References ---
  const canvas = document.getElementById('walk-canvas');
  const ctx = canvas.getContext('2d', { alpha: false });

  const hudTop = document.getElementById('hud-top');
  const hudBottom = document.getElementById('hud-bottom');
  const digitTapeEl = document.getElementById('digit-tape');
  const statStepEl = document.getElementById('stat-step');
  const statDigitEl = document.getElementById('stat-digit');
  const statAngleEl = document.getElementById('stat-angle');
  const statShufflesEl = document.getElementById('stat-shuffles');

  const btnLegend = document.getElementById('btn-legend');
  const legendPopover = document.getElementById('legend-popover');
  const legendModeEl = document.getElementById('legend-mode');
  const legendGridEl = document.getElementById('legend-grid');

  const btnPlay = document.getElementById('btn-play');
  const iconPlay = document.getElementById('icon-play');
  const iconPause = document.getElementById('icon-pause');
  const btnReset = document.getElementById('btn-reset');
  const btnShuffle = document.getElementById('btn-shuffle');
  const btnMarkers = document.getElementById('btn-markers');
  const btnPulse = document.getElementById('btn-pulse');
  const btnDefaultDirs = document.getElementById('btn-default-dirs');
  const btnTheme = document.getElementById('btn-theme');
  const themeText = document.getElementById('theme-text');
  const speedSlider = document.getElementById('speed-slider');
  const speedReadout = document.getElementById('speed-readout');
  const btnExport = document.getElementById('btn-export');
  const btnRecenter = document.getElementById('btn-recenter');
  const btnHideHud = document.getElementById('btn-hide-hud');
  const btnShowHud = document.getElementById('btn-show-hud');

  // --- State ---
  let piDigits = computePiDigits(4000);
  let workerTarget = 4000;
  let workerBusy = false;

  const piWorker = spawnPiWorker(100000, (str) => {
    if (str.length > piDigits.length) {
      piDigits = str;
    }
    workerBusy = false;
  });
  if (piWorker) {
    workerTarget = 100000;
    workerBusy = true;
  }

  // Typed vertex storage for smooth 60/120fps rendering
  let capacity = 8192;
  let vx = new Float64Array(capacity);
  let vy = new Float64Array(capacity);
  vx[0] = 0;
  vy[0] = 0;
  let committedSteps = 0;

  let minX = 0;
  let maxX = 0;
  let minY = 0;
  let maxY = 0;

  // Walk playback state
  let running = true;
  let progress = 0; // continuous floating step index
  let speed = 15;   // steps per second

  // Theme state (0 = dark/black, 1 = light/white)
  let theme = 'dark';
  let themeMix = 0;
  let targetThemeMix = 0;

  // Camera state
  let dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  let autoFit = true;
  const cam = {
    viewW: window.innerWidth,
    viewH: window.innerHeight,
    camX: 0,
    camY: 0,
    camScale: 48
  };

  // HUD visibility, marker options & UI cache
  let hudHidden = false;
  let legendOpen = false;
  let lastUiStep = -1;
  let showMarkers = false;
  let pulseMarkers = true;

  // --- Helpers ---
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function ensureVertexCapacity(needed) {
    if (needed < capacity) return;
    while (capacity <= needed) capacity *= 2;
    const nextX = new Float64Array(capacity);
    const nextY = new Float64Array(capacity);
    nextX.set(vx);
    nextY.set(vy);
    vx = nextX;
    vy = nextY;
  }

  function ensurePiDigits(neededIndex) {
    if (neededIndex + 15000 >= workerTarget && piWorker && !workerBusy) {
      workerTarget += 100000;
      workerBusy = true;
      piWorker.requestMore(workerTarget);
    }
    if (neededIndex + 10 >= piDigits.length) {
      // Synchronous emergency fallback if worker hasn't finished yet
      const nextLen = Math.max(piDigits.length + 10000, neededIndex + 2000);
      piDigits = computePiDigits(nextLen);
    }
  }

  function commitStepsUpTo(targetStep) {
    if (targetStep <= committedSteps) return;
    ensurePiDigits(targetStep);
    ensureVertexCapacity(targetStep + 2);

    let x = vx[committedSteps];
    let y = vy[committedSteps];

    for (let i = committedSteps; i < targetStep; i++) {
      const digit = piDigits.charCodeAt(i) - 48;
      x += dirMap.getDx(digit);
      y += dirMap.getDy(digit);
      vx[i + 1] = x;
      vy[i + 1] = y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    committedSteps = targetStep;
  }

  // Logarithmic speed mapping: slider 0..1000 -> 0.5..2500 steps/s
  function sliderToSpeed(val) {
    const t = clamp(val / 1000, 0, 1);
    return 0.5 * Math.pow(5000, t);
  }

  function speedToSlider(spd) {
    const clamped = clamp(spd, 0.5, 2500);
    return Math.round((Math.log(clamped / 0.5) / Math.log(5000)) * 1000);
  }

  function formatSpeed(spd) {
    if (spd < 10) return `${spd.toFixed(1)} /s`;
    if (spd < 1000) return `${Math.round(spd)} /s`;
    return `${(spd / 1000).toFixed(2).replace(/\.?0+$/, '')}k /s`;
  }

  function updateSpeedUI() {
    speedReadout.textContent = formatSpeed(speed);
  }

  function setSpeedFromSlider() {
    speed = sliderToSpeed(Number(speedSlider.value));
    updateSpeedUI();
  }

  // Initialize slider to default speed (15 steps/s)
  speedSlider.value = String(speedToSlider(speed));
  updateSpeedUI();

  function setTheme(nextTheme) {
    theme = nextTheme;
    targetThemeMix = theme === 'light' ? 1 : 0;
    document.documentElement.setAttribute('data-theme', theme);
    themeText.textContent = theme === 'light' ? 'WHITE' : 'BLACK';
    btnTheme.setAttribute('aria-pressed', theme === 'light' ? 'true' : 'false');
  }

  function toggleTheme() {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }

  function setRunning(nextRunning) {
    running = nextRunning;
    iconPause.classList.toggle('hidden', !running);
    iconPlay.classList.toggle('hidden', running);
    btnPlay.setAttribute('aria-label', running ? 'Pause walk' : 'Resume walk');
  }

  function resetWalk() {
    progress = 0;
    committedSteps = 0;
    vx[0] = 0;
    vy[0] = 0;
    minX = 0;
    maxX = 0;
    minY = 0;
    maxY = 0;
    autoFit = true;
    btnRecenter.classList.add('hidden');
    cam.camX = 0;
    cam.camY = 0;
    cam.camScale = computeInitialScale();
    dirMap.reset();
    triggers.reset();
    lastUiStep = -1;
    syncDirectionUI();
  }

  function computeInitialScale() {
    const usableW = Math.max(200, cam.viewW - 128);
    const usableH = Math.max(200, cam.viewH - 220);
    return clamp(Math.min(usableW, usableH) / 11, 24, 68);
  }

  function resizeCanvas() {
    cam.viewW = window.innerWidth;
    cam.viewH = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = Math.round(cam.viewW * dpr);
    canvas.height = Math.round(cam.viewH * dpr);
    canvas.style.width = `${cam.viewW}px`;
    canvas.style.height = `${cam.viewH}px`;
  }

  function renderLegend(activeDigit) {
    if (!legendOpen) return;
    legendModeEl.textContent = dirMap.isDefault() ? 'DEFAULT' : 'SHUFFLED';
    let html = '';
    for (let d = 0; d < 10; d++) {
      const deg = dirMap.getAngleDeg(d);
      const isCurrent = d === activeDigit;
      const isRemapped = dirMap.getSpoke(d) !== d;
      const cls = isCurrent
        ? 'legend-cell is-current'
        : isRemapped
          ? 'legend-cell is-remapped'
          : 'legend-cell';
      html += `<div class="${cls}"><span>${d}</span><span>${deg}°</span></div>`;
    }
    legendGridEl.innerHTML = html;
  }

  // --- HUD Readout Updates ---
  function updateReadouts(stepIdx, activeDigit) {
    if (stepIdx === lastUiStep) return;
    lastUiStep = stepIdx;

    statStepEl.textContent = stepIdx.toLocaleString();
    statDigitEl.textContent = String(activeDigit);
    statAngleEl.textContent = `${dirMap.getAngleDeg(activeDigit)}°`;
    renderLegend(activeDigit);

    // Build sliding tape around active digit index
    const beforeCount = 4;
    const afterCount = 5;
    const start = Math.max(0, stepIdx - beforeCount);
    const end = Math.min(piDigits.length - 1, stepIdx + afterCount);

    let prefix = start > 0 ? '…' : '';
    let beforeStr = '';
    for (let i = start; i < stepIdx; i++) {
      beforeStr += piDigits[i];
      if (i === 0) beforeStr += '.';
    }

    const activeChar = piDigits[stepIdx] + (stepIdx === 0 ? '.' : '');

    let afterStr = '';
    for (let i = stepIdx + 1; i <= end; i++) {
      afterStr += piDigits[i];
      if (i === 0) afterStr += '.';
    }

    digitTapeEl.innerHTML =
      `<span class="dim-digit">${prefix}${beforeStr}</span>` +
      `<span class="active-digit">${activeChar}</span>` +
      `<span class="dim-digit">${afterStr}…</span>`;
  }

  // --- Pointer Pan, Wheel Zoom & Pinch ---
  attachCameraInput(
    canvas,
    cam,
    () => {
      if (autoFit) {
        autoFit = false;
        btnRecenter.classList.remove('hidden');
      }
    },
    () => {
      autoFit = true;
      btnRecenter.classList.add('hidden');
    }
  );

  function syncMarkerButtons() {
    btnMarkers.classList.toggle('is-active', showMarkers);
    btnMarkers.setAttribute('aria-pressed', showMarkers ? 'true' : 'false');
    btnPulse.classList.toggle('is-active', pulseMarkers);
    btnPulse.setAttribute('aria-pressed', pulseMarkers ? 'true' : 'false');
  }

  function syncDirectionUI() {
    const shuffled = !dirMap.isDefault();
    btnShuffle.classList.toggle('is-active', shuffled);
    btnShuffle.setAttribute('aria-pressed', shuffled ? 'true' : 'false');
    btnDefaultDirs.classList.toggle('hidden', !shuffled);
    statShufflesEl.textContent = triggers.getCount().toLocaleString();
    lastUiStep = -1;
    const step = Math.floor(progress);
    updateReadouts(step, piDigits.charCodeAt(step) - 48);
  }

  function shuffleDirections() {
    const isExactStep = progress === Math.floor(progress);
    const triggerStep = isExactStep ? Math.floor(progress) : Math.floor(progress) + 1;
    if (isExactStep) {
      committedSteps = triggerStep;
    } else {
      commitStepsUpTo(triggerStep);
    }
    dirMap.shuffle();
    triggers.record(triggerStep, vx[triggerStep], vy[triggerStep], performance.now());
    syncDirectionUI();
  }

  function restoreDefaultDirections() {
    dirMap.reset();
    if (progress === Math.floor(progress)) {
      committedSteps = Math.floor(progress);
    }
    syncDirectionUI();
  }

  function toggleMarkers() {
    showMarkers = !showMarkers;
    syncMarkerButtons();
  }

  function togglePulse() {
    pulseMarkers = !pulseMarkers;
    syncMarkerButtons();
  }

  function toggleLegend() {
    legendOpen = !legendOpen;
    legendPopover.classList.toggle('hidden', !legendOpen);
    btnLegend.setAttribute('aria-expanded', legendOpen ? 'true' : 'false');
    if (legendOpen) {
      const step = Math.floor(progress);
      renderLegend(piDigits.charCodeAt(step) - 48);
    }
  }

  function exportSnapshot() {
    const floorStep = Math.floor(progress);
    const frac = progress - floorStep;
    const activeDigit = piDigits.charCodeAt(floorStep) - 48;
    const tipX = lerp(vx[floorStep], vx[floorStep + 1], frac);
    const tipY = lerp(vy[floorStep], vy[floorStep + 1], frac);

    const exportScale = 2;
    const offscreen = document.createElement('canvas');
    offscreen.width = Math.round(cam.viewW * exportScale);
    offscreen.height = Math.round(cam.viewH * exportScale);
    const offCtx = offscreen.getContext('2d', { alpha: false });

    renderWalkCanvas(offCtx, {
      viewW: cam.viewW,
      viewH: cam.viewH,
      dpr: exportScale,
      camX: cam.camX,
      camY: cam.camY,
      camScale: cam.camScale,
      themeMix: targetThemeMix,
      vx,
      vy,
      floorStep,
      tipX,
      tipY,
      activeDigit,
      dirMap,
      markers: triggers.getMarkers(),
      showMarkers,
      pulseMarkers,
      now: performance.now()
    });

    const link = document.createElement('a');
    link.download = `pi-walk-step-${floorStep}.png`;
    link.href = offscreen.toDataURL('image/png');
    link.click();
  }

  // --- Controls ---
  btnPlay.addEventListener('click', () => setRunning(!running));
  btnReset.addEventListener('click', resetWalk);
  btnShuffle.addEventListener('click', shuffleDirections);
  btnMarkers.addEventListener('click', toggleMarkers);
  btnPulse.addEventListener('click', togglePulse);
  btnDefaultDirs.addEventListener('click', restoreDefaultDirections);
  btnTheme.addEventListener('click', toggleTheme);
  btnLegend.addEventListener('click', toggleLegend);
  btnExport.addEventListener('click', exportSnapshot);
  speedSlider.addEventListener('input', setSpeedFromSlider);
  btnRecenter.addEventListener('click', () => {
    autoFit = true;
    btnRecenter.classList.add('hidden');
  });

  function toggleHud() {
    hudHidden = !hudHidden;
    hudTop.classList.toggle('hud-hidden', hudHidden);
    hudBottom.classList.toggle('hud-hidden', hudHidden);
    btnShowHud.classList.toggle('hidden', !hudHidden);
    if (hudHidden && legendOpen) toggleLegend();
  }

  btnHideHud.addEventListener('click', toggleHud);
  btnShowHud.addEventListener('click', toggleHud);

  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' && e.target.type !== 'range')) return;
    if (e.code === 'Space') {
      e.preventDefault();
      setRunning(!running);
    } else if (e.key === 'i' || e.key === 'I' || e.key === 't' || e.key === 'T') {
      toggleTheme();
    } else if (e.key === 'r' || e.key === 'R') {
      resetWalk();
    } else if (e.key === 's' || e.key === 'S') {
      shuffleDirections();
    } else if (e.key === 'm' || e.key === 'M') {
      toggleMarkers();
    } else if (e.key === 'p' || e.key === 'P') {
      togglePulse();
    } else if (e.key === 'd' || e.key === 'D') {
      restoreDefaultDirections();
    } else if (e.key === 'l' || e.key === 'L') {
      toggleLegend();
    } else if (e.key === 'e' || e.key === 'E') {
      exportSnapshot();
    } else if (e.key === 'c' || e.key === 'C') {
      autoFit = true;
      btnRecenter.classList.add('hidden');
    } else if (e.key === 'h' || e.key === 'H') {
      toggleHud();
    } else if (e.key === 'ArrowUp' || e.key === ']') {
      e.preventDefault();
      speedSlider.value = String(clamp(Number(speedSlider.value) + 35, 0, 1000));
      setSpeedFromSlider();
    } else if (e.key === 'ArrowDown' || e.key === '[') {
      e.preventDefault();
      speedSlider.value = String(clamp(Number(speedSlider.value) - 35, 0, 1000));
      setSpeedFromSlider();
    }
  });

  window.addEventListener('resize', resizeCanvas);

  // --- Init ---
  resizeCanvas();
  cam.camScale = computeInitialScale();
  syncMarkerButtons();
  syncDirectionUI();

  // --- Main Animation Loop ---
  let lastTime = null;

  function renderFrame(now) {
    if (lastTime === null) lastTime = now;
    const dt = clamp((now - lastTime) / 1000, 0, 0.05);
    lastTime = now;

    // 1. Advance walk smoothly
    if (running) {
      progress = Math.max(0, progress + speed * dt);
    }

    const floorStep = Math.floor(progress);
    const frac = progress - floorStep;

    // Commit integer steps up to floorStep + 1 so tip interpolation is always ready
    commitStepsUpTo(floorStep + 1);

    const activeDigit = piDigits.charCodeAt(floorStep) - 48;
    const tipX = lerp(vx[floorStep], vx[floorStep + 1], frac);
    const tipY = lerp(vy[floorStep], vy[floorStep + 1], frac);

    updateReadouts(floorStep, activeDigit);

    // 2. Smoothly blend theme (interchangeable even while running)
    if (Math.abs(targetThemeMix - themeMix) > 0.001) {
      themeMix = lerp(themeMix, targetThemeMix, 1 - Math.exp(-15 * dt));
    } else {
      themeMix = targetThemeMix;
    }

    // 3. Smoothly auto-fit camera to walk bounds
    if (autoFit) {
      const bMinX = Math.min(minX, tipX);
      const bMaxX = Math.max(maxX, tipX);
      const bMinY = Math.min(minY, tipY);
      const bMaxY = Math.max(maxY, tipY);

      const narrow = cam.viewW <= 560;
      const padSide = cam.viewW < 680 ? 32 : 84;
      const padTop = narrow ? 124 : 96;
      const padBottom = narrow ? 136 : 112;
      const availW = Math.max(160, cam.viewW - padSide * 2);
      const availH = Math.max(160, cam.viewH - padTop - padBottom);

      const spanX = Math.max(bMaxX - bMinX, 9.5);
      const spanY = Math.max(bMaxY - bMinY, 9.5);

      const targetScale = clamp(Math.min(availW / spanX, availH / spanY) * 0.86, 0.35, 72);
      const centerX = (bMinX + bMaxX) * 0.5;
      const hudOffsetWorld = (padTop - padBottom) * 0.5 / targetScale;
      const centerY = (bMinY + bMaxY) * 0.5 - hudOffsetWorld;

      const camFollow = 1 - Math.exp(-5.5 * dt);
      cam.camX = lerp(cam.camX, centerX, camFollow);
      cam.camY = lerp(cam.camY, centerY, camFollow);
      cam.camScale = Math.exp(lerp(Math.log(cam.camScale), Math.log(targetScale), camFollow));
    }

    // 4. Delegate canvas drawing to WalkRenderer
    renderWalkCanvas(ctx, {
      viewW: cam.viewW,
      viewH: cam.viewH,
      dpr,
      camX: cam.camX,
      camY: cam.camY,
      camScale: cam.camScale,
      themeMix,
      vx,
      vy,
      floorStep,
      tipX,
      tipY,
      activeDigit,
      dirMap,
      markers: triggers.getMarkers(),
      showMarkers,
      pulseMarkers,
      now
    });

    requestAnimationFrame(renderFrame);
  }

  requestAnimationFrame(renderFrame);
})();
