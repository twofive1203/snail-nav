(function (global) {
  const VALID_MODES = ["constellation", "warp", "matrix", "static"];
  const BASE_FRAME_MS = 1000 / 60;
  const DEFAULT_INTERVAL_MS = 1000 / 30;
  const MATRIX_INTERVAL_MS = 1000 / 20;

  const CONSTELLATION_DIST = 130;
  const CONSTELLATION_DIST_SQ = CONSTELLATION_DIST * CONSTELLATION_DIST;
  const MOUSE_DIST = 165;
  const MOUSE_DIST_SQ = MOUSE_DIST * MOUSE_DIST;

  const LINE_BUCKETS = [
    { style: "rgba(79, 172, 254, 0.09)", width: 0.9 },
    { style: "rgba(79, 172, 254, 0.17)", width: 1.0 },
    { style: "rgba(79, 172, 254, 0.27)", width: 1.1 }
  ];

  const MOUSE_BUCKETS = [
    { style: "rgba(0, 242, 254, 0.24)", width: 1.0 },
    { style: "rgba(0, 242, 254, 0.48)", width: 1.25 }
  ];

  const WARP_BUCKETS = [
    { style: "rgba(140, 225, 255, 0.28)", width: 0.8 },
    { style: "rgba(140, 225, 255, 0.58)", width: 1.5 },
    { style: "rgba(180, 240, 255, 0.92)", width: 2.3 }
  ];

  const MATRIX_CHARS = "01アイウエオカキクケコSNAIL✦";
  const MATRIX_COL_WIDTH = 24;

  function initNebulaBg(canvasId, initialMode = "constellation") {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return { setMode() {} };
    const ctx = canvas.getContext("2d");
    if (!ctx) return { setMode() {} };

    let mode = VALID_MODES.includes(initialMode) ? initialMode : "constellation";
    let W = 0;
    let H = 0;
    const mouse = { x: -9999, y: -9999 };
    let particles = [];
    let stars = [];
    let matrixDrops = [];

    let rafId = 0;
    let lastDrawTime = 0;
    let windowFocused = document.hasFocus ? document.hasFocus() : true;
    let resizeTimer = null;

    const motionQuery = global.matchMedia
      ? global.matchMedia("(prefers-reduced-motion: reduce)")
      : null;

    function isReducedMotion() {
      return !!(motionQuery && motionQuery.matches);
    }

    function shouldAnimate() {
      return mode !== "static" && !document.hidden && windowFocused && !isReducedMotion();
    }

    function syncBodyState() {
      if (!document.body) return;
      document.body.classList.toggle("bg-static", mode === "static");
      document.body.classList.toggle("bg-paused", document.hidden || !windowFocused);
    }

    function initEffects() {
      if (W <= 0 || H <= 0) {
        particles = [];
        stars = [];
        matrixDrops = [];
        return;
      }

      const count = Math.min(60, Math.max(18, Math.floor((W * H) / 24000)));
      particles = Array.from({ length: count }, (_, idx) => ({
        x: Math.random() * W,
        y: Math.random() * H,
        vx: (Math.random() - 0.5) * 0.6,
        vy: (Math.random() - 0.5) * 0.6,
        r: Math.random() * 1.8 + 1.0,
        group: idx & 1
      }));

      stars = Array.from({ length: 140 }, () => ({
        x: (Math.random() - 0.5) * W,
        y: (Math.random() - 0.5) * H,
        z: Math.random() * W + 1
      }));

      const cols = Math.floor(W / MATRIX_COL_WIDTH);
      matrixDrops = Array.from({ length: cols }, () => Math.random() * -40);
      ctx.font = "15px monospace";
    }

    function drawConstellation(dtScale) {
      ctx.clearRect(0, 0, W, H);
      const len = particles.length;
      if (len === 0) return;

      for (let i = 0; i < len; i++) {
        const p = particles[i];
        p.x += p.vx * dtScale;
        p.y += p.vy * dtScale;
        if (p.x < 0) { p.x = 0; p.vx *= -1; }
        else if (p.x > W) { p.x = W; p.vx *= -1; }
        if (p.y < 0) { p.y = 0; p.vy *= -1; }
        else if (p.y > H) { p.y = H; p.vy *= -1; }
      }

      // 分桶批量绘制连线，避免每条线段单独 beginPath / stroke / 字符串拼接
      const lineSegs = [[], [], []];
      const mouseSegs = [[], []];
      const hasMouse = mouse.x > -9000 && mouse.y > -9000;

      for (let i = 0; i < len; i++) {
        const p = particles[i];
        for (let j = i + 1; j < len; j++) {
          const p2 = particles[j];
          const dx = p.x - p2.x;
          const dy = p.y - p2.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < CONSTELLATION_DIST_SQ) {
            const ratio = distSq / CONSTELLATION_DIST_SQ;
            const bucket = ratio < 0.28 ? 2 : (ratio < 0.62 ? 1 : 0);
            lineSegs[bucket].push(p.x, p.y, p2.x, p2.y);
          }
        }

        if (hasMouse) {
          const mdx = p.x - mouse.x;
          const mdy = p.y - mouse.y;
          const mdSq = mdx * mdx + mdy * mdy;
          if (mdSq < MOUSE_DIST_SQ) {
            const bucket = mdSq < MOUSE_DIST_SQ * 0.4 ? 1 : 0;
            mouseSegs[bucket].push(p.x, p.y, mouse.x, mouse.y);
          }
        }
      }

      for (let b = 0; b < LINE_BUCKETS.length; b++) {
        const segs = lineSegs[b];
        if (segs.length === 0) continue;
        ctx.beginPath();
        for (let k = 0; k < segs.length; k += 4) {
          ctx.moveTo(segs[k], segs[k + 1]);
          ctx.lineTo(segs[k + 2], segs[k + 3]);
        }
        ctx.strokeStyle = LINE_BUCKETS[b].style;
        ctx.lineWidth = LINE_BUCKETS[b].width;
        ctx.stroke();
      }

      for (let b = 0; b < MOUSE_BUCKETS.length; b++) {
        const segs = mouseSegs[b];
        if (segs.length === 0) continue;
        ctx.beginPath();
        for (let k = 0; k < segs.length; k += 4) {
          ctx.moveTo(segs[k], segs[k + 1]);
          ctx.lineTo(segs[k + 2], segs[k + 3]);
        }
        ctx.strokeStyle = MOUSE_BUCKETS[b].style;
        ctx.lineWidth = MOUSE_BUCKETS[b].width;
        ctx.stroke();
      }

      // 按颜色合并绘制全部粒子（仅 2 次 fill）
      for (let g = 0; g < 2; g++) {
        ctx.beginPath();
        for (let i = 0; i < len; i++) {
          const p = particles[i];
          if (p.group !== g) continue;
          ctx.moveTo(p.x + p.r, p.y);
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        }
        ctx.fillStyle = g === 0 ? "rgba(0, 242, 254, 0.85)" : "rgba(168, 85, 247, 0.85)";
        ctx.fill();
      }
    }

    function drawWarp(dtScale) {
      ctx.fillStyle = "rgba(6, 9, 19, 0.34)";
      ctx.fillRect(0, 0, W, H);
      const cx = W / 2;
      const cy = H / 2;
      const step = 5 * dtScale;
      const segs = [[], [], []];

      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        const prevZ = s.z;
        s.z -= step;
        if (s.z <= 1) {
          s.x = (Math.random() - 0.5) * W;
          s.y = (Math.random() - 0.5) * H;
          s.z = W;
          continue;
        }
        const sx = (s.x / s.z) * W + cx;
        const sy = (s.y / s.z) * H + cy;
        const px = (s.x / prevZ) * W + cx;
        const py = (s.y / prevZ) * H + cy;

        const progress = 1 - s.z / W;
        const bucket = progress > 0.68 ? 2 : (progress > 0.35 ? 1 : 0);
        segs[bucket].push(px, py, sx, sy);
      }

      for (let b = 0; b < WARP_BUCKETS.length; b++) {
        const list = segs[b];
        if (list.length === 0) continue;
        ctx.beginPath();
        for (let k = 0; k < list.length; k += 4) {
          ctx.moveTo(list[k], list[k + 1]);
          ctx.lineTo(list[k + 2], list[k + 3]);
        }
        ctx.strokeStyle = WARP_BUCKETS[b].style;
        ctx.lineWidth = WARP_BUCKETS[b].width;
        ctx.stroke();
      }
    }

    function drawMatrix(dtScale) {
      ctx.fillStyle = "rgba(6, 10, 20, 0.12)";
      ctx.fillRect(0, 0, W, H);

      const cyanDraws = [];
      const purpleDraws = [];
      const advance = 0.58 * dtScale;
      const charsLen = MATRIX_CHARS.length;

      for (let i = 0; i < matrixDrops.length; i++) {
        const text = MATRIX_CHARS[(Math.random() * charsLen) | 0];
        const x = i * MATRIX_COL_WIDTH;
        const y = matrixDrops[i] * MATRIX_COL_WIDTH;
        if (Math.random() > 0.85) purpleDraws.push(text, x, y);
        else cyanDraws.push(text, x, y);

        if (y > H && Math.random() > 0.965) matrixDrops[i] = 0;
        matrixDrops[i] += advance;
      }

      ctx.fillStyle = "#00f2fe";
      for (let k = 0; k < cyanDraws.length; k += 3) {
        ctx.fillText(cyanDraws[k], cyanDraws[k + 1], cyanDraws[k + 2]);
      }

      ctx.fillStyle = "#a855f7";
      for (let k = 0; k < purpleDraws.length; k += 3) {
        ctx.fillText(purpleDraws[k], purpleDraws[k + 1], purpleDraws[k + 2]);
      }
    }

    function renderFrame(dtScale) {
      if (mode === "static") {
        ctx.clearRect(0, 0, W, H);
        return;
      }
      if (mode === "warp") drawWarp(dtScale);
      else if (mode === "matrix") drawMatrix(dtScale);
      else drawConstellation(dtScale);
    }

    function stopLoop() {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    function animate(now) {
      rafId = 0;
      if (!shouldAnimate()) return;

      const interval = mode === "matrix" ? MATRIX_INTERVAL_MS : DEFAULT_INTERVAL_MS;
      const elapsed = lastDrawTime ? now - lastDrawTime : interval;
      if (elapsed >= interval) {
        lastDrawTime = now - (elapsed % interval);
        const dtScale = Math.min(2.5, Math.max(0.5, elapsed / BASE_FRAME_MS));
        renderFrame(dtScale);
      }

      rafId = requestAnimationFrame(animate);
    }

    function syncLoop() {
      syncBodyState();
      if (shouldAnimate()) {
        if (!rafId) {
          lastDrawTime = 0;
          rafId = requestAnimationFrame(animate);
        }
      } else {
        stopLoop();
      }
    }

    function resize() {
      const nextW = global.innerWidth;
      const nextH = global.innerHeight;
      if (nextW === W && nextH === H) return;
      W = canvas.width = nextW;
      H = canvas.height = nextH;
      initEffects();
      renderFrame(1);
    }

    global.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(resize, 120);
    }, { passive: true });

    global.addEventListener("mousemove", (e) => {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
    }, { passive: true });

    global.addEventListener("mouseleave", () => {
      mouse.x = -9999;
      mouse.y = -9999;
    }, { passive: true });

    document.addEventListener("visibilitychange", syncLoop);
    global.addEventListener("focus", () => {
      windowFocused = true;
      syncLoop();
    });
    global.addEventListener("blur", () => {
      windowFocused = false;
      syncLoop();
    });

    if (motionQuery) {
      const onMotionChange = () => {
        if (mode !== "static") renderFrame(1);
        syncLoop();
      };
      if (motionQuery.addEventListener) motionQuery.addEventListener("change", onMotionChange);
      else if (motionQuery.addListener) motionQuery.addListener(onMotionChange);
    }

    resize();
    syncLoop();

    return {
      setMode(newMode) {
        if (!VALID_MODES.includes(newMode) || newMode === mode) return;
        mode = newMode;
        ctx.clearRect(0, 0, W, H);
        if (mode === "matrix") ctx.font = "15px monospace";
        renderFrame(1);
        syncLoop();
      }
    };
  }

  global.initNebulaBg = initNebulaBg;
})(window);