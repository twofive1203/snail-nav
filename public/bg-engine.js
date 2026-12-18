(function (global) {
  function initNebulaBg(canvasId, initialMode = "constellation") {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return { setMode() {} };
    const ctx = canvas.getContext("2d");

    let mode = initialMode || "constellation";
    let W = 0, H = 0;
    const mouse = { x: -9999, y: -9999 };
    let particles = [];
    let stars = [];
    let matrixDrops = [];
    let matrixFrame = 0;

    function initEffects() {
      const count = Math.min(95, Math.floor((W * H) / 14500));
      particles = Array.from({ length: count }, () => ({
        x: Math.random() * W,
        y: Math.random() * H,
        vx: (Math.random() - 0.5) * 0.65,
        vy: (Math.random() - 0.5) * 0.65,
        r: Math.random() * 2 + 1,
        color: Math.random() > 0.5 ? "rgba(0, 242, 254, 0.85)" : "rgba(168, 85, 247, 0.85)"
      }));

      stars = Array.from({ length: 240 }, () => ({
        x: (Math.random() - 0.5) * W,
        y: (Math.random() - 0.5) * H,
        z: Math.random() * W
      }));

      const cols = Math.floor(W / 22);
      matrixDrops = Array.from({ length: cols }, () => Math.random() * -50);
    }

    function resize() {
      W = canvas.width = window.innerWidth;
      H = canvas.height = window.innerHeight;
      initEffects();
    }

    window.addEventListener("resize", resize);
    window.addEventListener("mousemove", (e) => {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
    });
    window.addEventListener("mouseleave", () => {
      mouse.x = -9999;
      mouse.y = -9999;
    });

    function drawConstellation() {
      ctx.clearRect(0, 0, W, H);
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < 0 || p.x > W) p.vx *= -1;
        if (p.y < 0 || p.y > H) p.vy *= -1;

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.fill();

        for (let j = i + 1; j < particles.length; j++) {
          const p2 = particles[j];
          const dist = Math.hypot(p.x - p2.x, p.y - p2.y);
          if (dist < 135) {
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.strokeStyle = `rgba(79, 172, 254, ${(1 - dist / 135) * 0.28})`;
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }

        const md = Math.hypot(p.x - mouse.x, p.y - mouse.y);
        if (md < 170) {
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(mouse.x, mouse.y);
          ctx.strokeStyle = `rgba(0, 242, 254, ${(1 - md / 170) * 0.55})`;
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      }
    }

    function drawWarp() {
      ctx.fillStyle = "rgba(6, 9, 19, 0.28)";
      ctx.fillRect(0, 0, W, H);
      const cx = W / 2;
      const cy = H / 2;

      for (const s of stars) {
        const prevZ = s.z;
        s.z -= 5;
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

        const alpha = Math.min(1, 1 - s.z / W + 0.15);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(sx, sy);
        ctx.strokeStyle = `rgba(140, 225, 255, ${alpha})`;
        ctx.lineWidth = Math.max(0.6, (1 - s.z / W) * 2.6);
        ctx.stroke();
      }
    }

    function drawMatrix() {
      matrixFrame++;
      if (matrixFrame % 2 !== 0) return;
      ctx.fillStyle = "rgba(6, 10, 20, 0.08)";
      ctx.fillRect(0, 0, W, H);
      ctx.font = "15px monospace";

      const chars = "01アイウエオカキクケコNEBULA✦";
      for (let i = 0; i < matrixDrops.length; i++) {
        const text = chars[Math.floor(Math.random() * chars.length)];
        const x = i * 22;
        const y = matrixDrops[i] * 22;
        ctx.fillStyle = Math.random() > 0.85 ? "#a855f7" : "#00f2fe";
        ctx.fillText(text, x, y);

        if (y > H && Math.random() > 0.975) matrixDrops[i] = 0;
        matrixDrops[i] += 0.85;
      }
    }

    function animate() {
      if (mode === "warp") drawWarp();
      else if (mode === "matrix") drawMatrix();
      else drawConstellation();
      requestAnimationFrame(animate);
    }

    resize();
    animate();

    return {
      setMode(newMode) {
        if (["constellation", "warp", "matrix"].includes(newMode)) {
          mode = newMode;
          ctx.clearRect(0, 0, W, H);
        }
      }
    };
  }

  global.initNebulaBg = initNebulaBg;
})(window);