(() => {
  'use strict';

  function computePiDigits(numDigits) {
    function isqrt(n) {
      if (n < 2n) return n;
      let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
      while (true) {
        const y = (x + n / x) >> 1n;
        if (y >= x) return x;
        x = y;
      }
    }

    const C = 640320n;
    const C3_OVER_24 = (C * C * C) / 24n;

    function bs(a, b) {
      if (b - a === 1n) {
        let Pab;
        let Qab;
        if (a === 0n) {
          Pab = 1n;
          Qab = 1n;
        } else {
          Pab = (6n * a - 5n) * (2n * a - 1n) * (6n * a - 1n);
          Qab = a * a * a * C3_OVER_24;
        }
        let Tab = Pab * (13591409n + 545140134n * a);
        if (a & 1n) Tab = -Tab;
        return [Pab, Qab, Tab];
      }
      const m = (a + b) >> 1n;
      const [Pam, Qam, Tam] = bs(a, m);
      const [Pmb, Qmb, Tmb] = bs(m, b);
      return [Pam * Pmb, Qam * Qmb, Qmb * Tam + Pam * Tmb];
    }

    const guard = 20n;
    const nTerms = BigInt(Math.ceil((numDigits + Number(guard)) / 14.181647462725477) + 2);
    const [, Q, T] = bs(0n, nTerms);
    const scale = 10n ** (BigInt(numDigits) + guard);
    const sqrtC = isqrt(10005n * scale * scale);
    const pi = (Q * 426880n * sqrtC) / T;
    return (pi / (10n ** guard)).toString();
  }

  function spawnPiWorker(targetDigits, onDigits) {
    if (typeof Worker === 'undefined' || typeof Blob === 'undefined') return null;
    const workerSrc = `
      ${computePiDigits.toString()}
      self.onmessage = function(e) {
        self.postMessage(computePiDigits(e.data));
      };
    `;
    try {
      const blob = new Blob([workerSrc], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      const worker = new Worker(url);
      worker.onmessage = (e) => {
        onDigits(e.data);
      };
      worker.postMessage(targetDigits);
      return {
        requestMore(count) {
          worker.postMessage(count);
        },
        terminate() {
          worker.terminate();
          URL.revokeObjectURL(url);
        }
      };
    } catch (_) {
      return null;
    }
  }

  const SPOKE_DX = new Float64Array(10);
  const SPOKE_DY = new Float64Array(10);
  for (let s = 0; s < 10; s++) {
    const angle = -Math.PI / 2 + (s * Math.PI * 2) / 10;
    SPOKE_DX[s] = Math.cos(angle);
    SPOKE_DY[s] = Math.sin(angle);
  }

  function createDirectionMap() {
    const spokes = new Uint8Array(10);

    function reset() {
      for (let d = 0; d < 10; d++) spokes[d] = d;
    }

    function isDefault() {
      for (let d = 0; d < 10; d++) {
        if (spokes[d] !== d) return false;
      }
      return true;
    }

    function shuffle(rng = Math.random) {
      for (let i = 9; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = spokes[i];
        spokes[i] = spokes[j];
        spokes[j] = tmp;
      }
      if (isDefault()) {
        const tmp = spokes[0];
        spokes[0] = spokes[1];
        spokes[1] = tmp;
      }
    }

    reset();

    return {
      SPOKE_DX,
      SPOKE_DY,
      getSpoke(digit) {
        return spokes[digit];
      },
      getAngleDeg(digit) {
        return spokes[digit] * 36;
      },
      getDx(digit) {
        return SPOKE_DX[spokes[digit]];
      },
      getDy(digit) {
        return SPOKE_DY[spokes[digit]];
      },
      getVector(digit) {
        const s = spokes[digit];
        return { dx: SPOKE_DX[s], dy: SPOKE_DY[s] };
      },
      shuffle,
      reset,
      isDefault
    };
  }

  function createTriggerTracker() {
    let count = 0;
    const markers = [];

    return {
      record(step, x, y, triggeredAt = Date.now()) {
        count += 1;
        const last = markers[markers.length - 1];
        if (last && last.step === step) {
          last.x = x;
          last.y = y;
          last.triggeredAt = triggeredAt;
        } else {
          markers.push({ step, x, y, triggeredAt });
        }
      },
      reset() {
        count = 0;
        markers.length = 0;
      },
      getCount() {
        return count;
      },
      getMarkers() {
        return markers;
      }
    };
  }

  const api = { computePiDigits, spawnPiWorker, createDirectionMap, createTriggerTracker };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (typeof window !== 'undefined') {
    window.PiGenerator = api;
  }
})();
