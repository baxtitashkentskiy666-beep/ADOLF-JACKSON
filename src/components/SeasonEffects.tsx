import {AnimatePresence, motion, useReducedMotion} from 'motion/react';
import {useEffect, useMemo, useRef, useState} from 'react';
import {useLocation} from 'react-router-dom';
import {useAuth} from '../context/AuthContext';
import {useTheme, type SiteStyle} from '../context/ThemeContext';

type ActiveSeason = Exclude<SiteStyle, 'default'>;

interface Particle {
  layer: 0 | 1 | 2;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  opacity: number;
  amp: number;
  freq: number;
  phase: number;
  rotation: number;
  vRot: number;
  tilt: number;
  vTilt: number;
  spiralPhase: number;
  spriteIndex: number;
}

const MAX_FPS_DELTA_MS = 24;
const PERF_WINDOW_MS = 2000;

function getTargetParticleCount(width: number, season: ActiveSeason): number {
  const base = width >= 1024 ? 132 : width >= 640 ? 78 : 42;
  // Halloween dry leaves + dust are deliberately calmer/sparser
  if (season === 'halloween') {
    return Math.round(base * 0.65);
  }
  return base;
}

function createOffscreenSprite(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, half: number) => void,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    draw(ctx, size / 2);
  }
  return canvas;
}

function drawCrystalSnowflake(
  ctx: CanvasRenderingContext2D,
  c: number,
  variant: 0 | 1 | 2,
  isDark: boolean,
) {
  ctx.save();
  ctx.translate(c, c);

  const mainStroke = isDark ? 'rgba(240, 249, 255, 0.98)' : 'rgba(255, 255, 255, 0.98)';
  const rimStroke = isDark ? 'rgba(125, 211, 252, 0.65)' : 'rgba(14, 165, 233, 0.58)';

  const drawArms = (strokeColor: string, extraWidth: number) => {
    ctx.strokeStyle = strokeColor;
    ctx.fillStyle = strokeColor;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const radius = variant === 0 ? 22 : variant === 1 ? 21 : 23;

    for (let arm = 0; arm < 6; arm++) {
      ctx.save();
      ctx.rotate((Math.PI / 3) * arm);

      // Main spine
      ctx.lineWidth = (variant === 1 ? 2.1 : 1.8) + extraWidth;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -radius);
      ctx.stroke();

      if (variant === 0) {
        // Classic dendritic crystal: two V-pairs + diamond tip
        ctx.lineWidth = 1.45 + extraWidth;
        for (const [yOff, len] of [
          [-9, 5.5],
          [-15.5, 6.2],
        ]) {
          ctx.beginPath();
          ctx.moveTo(0, yOff);
          ctx.lineTo(-len, yOff - len * 0.72);
          ctx.moveTo(0, yOff);
          ctx.lineTo(len, yOff - len * 0.72);
          ctx.stroke();
        }
      } else if (variant === 1) {
        // Faceted star crystal: spear tip + mid cross-bar
        ctx.lineWidth = 1.55 + extraWidth;
        ctx.beginPath();
        ctx.moveTo(-4.5, -11);
        ctx.lineTo(0, -15);
        ctx.lineTo(4.5, -11);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(0, -radius - 1);
        ctx.lineTo(2.4, -radius + 3.8);
        ctx.lineTo(0, -radius + 5.5);
        ctx.lineTo(-2.4, -radius + 3.8);
        ctx.closePath();
        ctx.fill();
      } else {
        // Fern crystal: three delicate chevrons along each arm
        ctx.lineWidth = 1.3 + extraWidth;
        for (const [yOff, len] of [
          [-7, 3.8],
          [-12.5, 5.2],
          [-17.5, 3.6],
        ]) {
          ctx.beginPath();
          ctx.moveTo(0, yOff);
          ctx.lineTo(-len, yOff - len * 0.65);
          ctx.moveTo(0, yOff);
          ctx.lineTo(len, yOff - len * 0.65);
          ctx.stroke();
        }
      }

      ctx.restore();
    }

    // Center hexagonal core
    ctx.lineWidth = 1.4 + extraWidth;
    ctx.beginPath();
    const hexR = variant === 1 ? 5.2 : 4.2;
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i;
      const px = Math.cos(a) * hexR;
      const py = Math.sin(a) * hexR;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  };

  // Cool sky-blue contrast halo first, then crisp white crystal on top
  drawArms(rimStroke, 1.9);
  drawArms(mainStroke, 0);

  ctx.restore();
}

function buildSpritesForSeason(
  season: ActiveSeason,
  isDark: boolean,
): HTMLCanvasElement[] {
  if (season === 'winter') {
    // 3 soft radial depth flakes + 3 geometric crystal snowflakes
    const softFlakes = [0, 1, 2].map((variant) =>
      createOffscreenSprite(48, (ctx, c) => {
        const radius = variant === 0 ? 14 : variant === 1 ? 17 : 21;
        const grad = ctx.createRadialGradient(c, c, 0, c, c, radius);
        if (isDark) {
          grad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
          grad.addColorStop(0.42, 'rgba(224, 242, 254, 0.78)');
          grad.addColorStop(0.75, 'rgba(125, 211, 252, 0.28)');
          grad.addColorStop(1, 'rgba(125, 211, 252, 0)');
        } else {
          // Clear ice-blue rim so soft snowflakes read unmistakably on pale winter surfaces
          grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
          grad.addColorStop(0.45, 'rgba(224, 242, 254, 0.92)');
          grad.addColorStop(0.72, 'rgba(56, 189, 248, 0.44)');
          grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(c, c, radius, 0, Math.PI * 2);
        ctx.fill();
      }),
    );

    const crystals = ([0, 1, 2] as const).map((variant) =>
      createOffscreenSprite(64, (ctx, c) => {
        drawCrystalSnowflake(ctx, c, variant, isDark);
      }),
    );

    return [...softFlakes, ...crystals];
  }

  if (season === 'halloween') {
    // 3 dry orange-brown autumn leaf sprites + 1 soft ember mote
    const leafColors = ['#D97706', '#B45309', '#9A3412'];
    const leaves = leafColors.map((color) =>
      createOffscreenSprite(48, (ctx, c) => {
        ctx.save();
        ctx.translate(c, c);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(0, -16);
        ctx.bezierCurveTo(10, -8, 12, 6, 0, 16);
        ctx.bezierCurveTo(-12, 6, -10, -8, 0, -16);
        ctx.closePath();
        ctx.fill();

        // Stem & center vein
        ctx.strokeStyle = 'rgba(255, 237, 213, 0.25)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(0, -13);
        ctx.lineTo(0, 17);
        ctx.stroke();
        ctx.restore();
      }),
    );
    const ember = createOffscreenSprite(32, (ctx, c) => {
      const grad = ctx.createRadialGradient(c, c, 0, c, c, 12);
      grad.addColorStop(0, 'rgba(251, 146, 60, 0.9)');
      grad.addColorStop(0.5, 'rgba(234, 88, 12, 0.45)');
      grad.addColorStop(1, 'rgba(234, 88, 12, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(c, c, 12, 0, Math.PI * 2);
      ctx.fill();
    });
    return [...leaves, ember];
  }

  if (season === 'summer') {
    // Warm golden dust & rising pollen motes
    const colors = [
      ['rgba(254, 243, 199, 0.95)', 'rgba(251, 191, 36, 0.45)', 'rgba(251, 191, 36, 0)'],
      ['rgba(253, 230, 138, 0.9)', 'rgba(245, 158, 11, 0.4)', 'rgba(245, 158, 11, 0)'],
      ['rgba(255, 255, 255, 0.9)', 'rgba(252, 211, 77, 0.42)', 'rgba(252, 211, 77, 0)'],
    ];
    return colors.map(([c0, c1, c2]) =>
      createOffscreenSprite(36, (ctx, c) => {
        const grad = ctx.createRadialGradient(c, c, 0, c, c, 14);
        grad.addColorStop(0, c0);
        grad.addColorStop(0.45, c1);
        grad.addColorStop(1, c2);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(c, c, 14, 0, Math.PI * 2);
        ctx.fill();
      }),
    );
  }

  // Spring: Realistic sakura petals with classic notched tip in 3 pink shades
  const petalShades = [
    ['#FCE7F3', '#F9A8D4'],
    ['#FBCFE8', '#F472B6'],
    ['#FDF2F8', '#EC4899'],
  ];
  return petalShades.map(([lightHex, deepHex]) =>
    createOffscreenSprite(44, (ctx, c) => {
      ctx.save();
      ctx.translate(c, c);
      const grad = ctx.createLinearGradient(0, -14, 0, 14);
      grad.addColorStop(0, lightHex);
      grad.addColorStop(1, deepHex);
      ctx.fillStyle = grad;
      ctx.beginPath();
      // Classic notched sakura petal silhouette
      ctx.moveTo(0, 14);
      ctx.bezierCurveTo(-11, 7, -12, -8, -4, -13);
      ctx.lineTo(0, -9);
      ctx.lineTo(4, -13);
      ctx.bezierCurveTo(12, -8, 11, 7, 0, 14);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }),
  );
}

function createParticle(
  season: ActiveSeason,
  layer: 0 | 1 | 2,
  width: number,
  height: number,
  spriteCount: number,
  randomY = true,
): Particle {
  const depthScale = layer === 0 ? 0.52 : layer === 1 ? 0.88 : 1.32;
  const speedScale = layer === 0 ? 0.44 : layer === 1 ? 0.84 : 1.38;

  let size = 6;
  let vy = 32;
  let vx = 4;
  let opacity = 0.5;
  let spriteIndex = Math.floor(Math.random() * spriteCount);

  if (season === 'winter') {
    // 3 distinct depth layers: far small soft flakes, mid crystals + soft flakes, near large crystals + bokeh
    const isCrystal =
      layer === 0
        ? Math.random() < 0.25
        : layer === 1
          ? Math.random() < 0.58
          : Math.random() < 0.65;

    if (isCrystal) {
      spriteIndex = 3 + Math.floor(Math.random() * 3);
      size =
        layer === 0
          ? 8 + Math.random() * 4
          : layer === 1
            ? 13 + Math.random() * 7
            : 21 + Math.random() * 11;
    } else {
      spriteIndex = layer;
      size =
        layer === 0
          ? 5 + Math.random() * 4
          : layer === 1
            ? 9 + Math.random() * 6
            : 16 + Math.random() * 10;
    }

    vy =
      layer === 0
        ? 15 + Math.random() * 10
        : layer === 1
          ? 30 + Math.random() * 18
          : 54 + Math.random() * 28;
    vx = (Math.random() - 0.5) * (layer === 2 ? 14 : 9);
    opacity =
      layer === 0
        ? 0.44 + Math.random() * 0.2
        : layer === 1
          ? 0.72 + Math.random() * 0.22
          : 0.76 + Math.random() * 0.18;
  } else if (season === 'halloween') {
    const isEmber = Math.random() < 0.35;
    spriteIndex = isEmber ? spriteCount - 1 : Math.floor(Math.random() * Math.max(1, spriteCount - 1));
    size = (isEmber ? 7 : 13) * depthScale * (0.85 + Math.random() * 0.35);
    vy = isEmber ? -(12 + Math.random() * 12) * speedScale : (18 + Math.random() * 16) * speedScale;
    vx = (Math.random() - 0.5) * 10;
    opacity = layer === 0 ? 0.28 : layer === 1 ? 0.5 : 0.68;
  } else if (season === 'summer') {
    // Golden dust motes slowly rising upward
    size = (6 + Math.random() * 6) * depthScale;
    vy = -(10 + Math.random() * 14) * speedScale;
    vx = (Math.random() - 0.5) * 6;
    opacity = layer === 0 ? 0.26 : layer === 1 ? 0.48 : 0.62;
  } else {
    // Spring sakura petals
    size = (11 + Math.random() * 6) * depthScale;
    vy = (24 + Math.random() * 18) * speedScale;
    vx = 8 + Math.random() * 12;
    opacity = layer === 0 ? 0.34 : layer === 1 ? 0.62 : 0.78;
  }

  const startY = randomY
    ? Math.random() * height
    : vy < 0
      ? height + 24
      : -24;

  return {
    layer,
    x: Math.random() * width,
    y: startY,
    vx,
    vy,
    size,
    opacity,
    amp: (8 + Math.random() * 18) * depthScale,
    freq: 0.7 + Math.random() * 1.1,
    phase: Math.random() * Math.PI * 2,
    rotation: Math.random() * Math.PI * 2,
    vRot: (Math.random() - 0.5) * (season === 'spring' ? 1.8 : 1.1),
    tilt: Math.random() * Math.PI * 2,
    vTilt: 1.4 + Math.random() * 2.2,
    spiralPhase: Math.random() * Math.PI * 2,
    spriteIndex,
  };
}

function DualDepthCanvases({
  season,
  isDark,
  showForeground,
}: {
  season: ActiveSeason;
  isDark: boolean;
  showForeground: boolean;
}) {
  const backCanvasRef = useRef<HTMLCanvasElement>(null);
  const frontCanvasRef = useRef<HTMLCanvasElement>(null);
  const showForegroundRef = useRef(showForeground);
  showForegroundRef.current = showForeground;

  useEffect(() => {
    const backCanvas = backCanvasRef.current;
    if (!backCanvas) return;
    const backCtx = backCanvas.getContext('2d');
    if (!backCtx) return;

    const frontCanvas = frontCanvasRef.current;
    const frontCtx = frontCanvas?.getContext('2d') ?? null;

    const sprites = buildSpritesForSeason(season, isDark);
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    let budgetFactor = 1;
    let halvedApplied = false;

    const particles: Particle[] = [];

    const populate = () => {
      const target = Math.max(12, Math.round(getTargetParticleCount(width, season) * budgetFactor));
      particles.length = 0;
      const farCount = Math.round(target * 0.5);
      const midCount = Math.round(target * 0.35);
      const nearCount = Math.max(2, target - farCount - midCount);

      for (let i = 0; i < farCount; i++) {
        particles.push(createParticle(season, 0, width, height, sprites.length, true));
      }
      for (let i = 0; i < midCount; i++) {
        particles.push(createParticle(season, 1, width, height, sprites.length, true));
      }
      for (let i = 0; i < nearCount; i++) {
        particles.push(createParticle(season, 2, width, height, sprites.length, true));
      }
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);

      backCanvas.width = Math.floor(width * dpr);
      backCanvas.height = Math.floor(height * dpr);
      backCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (frontCanvas && frontCtx) {
        frontCanvas.width = Math.floor(width * dpr);
        frontCanvas.height = Math.floor(height * dpr);
        frontCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }

      populate();
    };

    resize();

    let resizeTimer: number | null = null;
    const onResize = () => {
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resize();
        resizeTimer = null;
      }, 150);
    };
    window.addEventListener('resize', onResize, {passive: true});

    // Wind gust state (gusts every 8–15 seconds)
    let windCurrent = season === 'spring' ? 10 : 4;
    let windTarget = windCurrent;
    let nextGustAt = performance.now() + 8000 + Math.random() * 7000;
    let gustEndsAt = 0;

    let rafId: number | null = null;
    let lastTime = performance.now();
    let perfWindowStart = lastTime;
    let perfSampleSum = 0;
    let perfSampleCount = 0;

    const tick = (now: number) => {
      rafId = null;
      if (document.visibilityState === 'hidden') return;

      const rawDtMs = now - lastTime;
      lastTime = now;
      const dt = Math.min(rawDtMs, 50) / 1000;

      // Adaptive performance guard: if avg frame > 24ms for 2s, halve particle count
      if (!halvedApplied && rawDtMs > 0 && rawDtMs < 200) {
        perfSampleSum += rawDtMs;
        perfSampleCount += 1;
        if (now - perfWindowStart >= PERF_WINDOW_MS) {
          const avg = perfSampleSum / Math.max(1, perfSampleCount);
          if (avg > MAX_FPS_DELTA_MS) {
            halvedApplied = true;
            budgetFactor = 0.5;
            const halfLen = Math.max(12, Math.floor(particles.length * 0.5));
            particles.length = halfLen;
          }
          perfWindowStart = now;
          perfSampleSum = 0;
          perfSampleCount = 0;
        }
      }

      // Wind gust scheduler
      if (now >= nextGustAt) {
        const dir = season === 'spring' ? 1 : Math.random() < 0.72 ? 1 : -1;
        windTarget = dir * (28 + Math.random() * 24);
        gustEndsAt = now + 2400 + Math.random() * 1400;
        nextGustAt = now + 8000 + Math.random() * 7000;
      } else if (gustEndsAt > 0 && now >= gustEndsAt) {
        windTarget = season === 'spring' ? 10 : 4;
        gustEndsAt = 0;
      }
      windCurrent += (windTarget - windCurrent) * Math.min(1, dt * 1.6);

      backCtx.clearRect(0, 0, width, height);
      if (frontCtx && frontCanvas) {
        frontCtx.clearRect(0, 0, width, height);
      }

      const elapsedSec = now / 1000;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const depthWind = p.layer === 0 ? 0.45 : p.layer === 1 ? 0.85 : 1.25;
        const swayX = Math.sin(elapsedSec * p.freq + p.phase) * p.amp * dt;
        const spiralX =
          season === 'spring'
            ? Math.cos(elapsedSec * 1.4 + p.spiralPhase) * 16 * dt
            : 0;

        p.x += (p.vx + windCurrent * depthWind) * dt + swayX + spiralX;
        p.y += p.vy * dt;
        p.rotation += p.vRot * dt;
        p.tilt += p.vTilt * dt;

        // Wrap vertically & horizontally cleanly
        if (p.vy > 0 && p.y > height + 30) {
          p.y = -24;
          p.x = Math.random() * width;
        } else if (p.vy < 0 && p.y < -30) {
          p.y = height + 24;
          p.x = Math.random() * width;
        }
        if (p.x > width + 32) {
          p.x = -26;
        } else if (p.x < -32) {
          p.x = width + 26;
        }

        const isFront = p.layer === 2;
        if (isFront && (!showForegroundRef.current || !frontCtx)) {
          continue;
        }

        const ctx = isFront && frontCtx ? frontCtx : backCtx;
        const sprite = sprites[p.spriteIndex] || sprites[0];
        if (!sprite) continue;

        ctx.save();
        ctx.globalAlpha = p.opacity;
        ctx.translate(p.x, p.y);

        if (season === 'spring' || (season === 'halloween' && p.spriteIndex < sprites.length - 1)) {
          ctx.rotate(p.rotation);
          // 3D tumble illusion via horizontal scaling
          const scaleX = 0.25 + 0.75 * Math.abs(Math.cos(p.tilt));
          ctx.scale(scaleX, 1);
        } else if (season === 'winter' && p.spriteIndex >= 3) {
          ctx.rotate(p.rotation);
        }

        ctx.drawImage(sprite, -p.size / 2, -p.size / 2, p.size, p.size);
        ctx.restore();
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (rafId === null && document.visibilityState !== 'hidden') {
        lastTime = performance.now();
        perfWindowStart = lastTime;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else {
        startLoop();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    startLoop();

    return () => {
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [season, isDark]);

  return (
    <>
      <canvas
        ref={backCanvasRef}
        aria-hidden="true"
        className="fixed inset-0 z-[var(--z-content)] pointer-events-none"
      />
      <canvas
        ref={frontCanvasRef}
        aria-hidden="true"
        className={`fixed inset-0 z-[var(--z-season-front)] pointer-events-none ${
          season === 'winter' ? 'opacity-[0.82]' : 'opacity-[0.52]'
        } ${showForeground ? '' : 'hidden'}`}
      />
    </>
  );
}

/* Realistic delicate corner cobweb (low opacity SVG) */
function SubtleCobwebSvg({flip = false}: {flip?: boolean}) {
  return (
    <svg
      width="168"
      height="168"
      viewBox="0 0 168 168"
      fill="none"
      aria-hidden="true"
      className={flip ? '-scale-x-100' : ''}
    >
      <path
        d="M0 0L156 26M0 0L132 76M0 0L88 124M0 0L34 152"
        stroke="currentColor"
        strokeWidth="0.85"
        strokeOpacity="0.65"
      />
      <path
        d="M36 6C32 22 22 33 8 36M72 12C64 46 44 68 15 74M112 18C98 70 66 102 22 114M144 24C126 92 86 132 30 144"
        stroke="currentColor"
        strokeWidth="0.75"
        strokeOpacity="0.55"
      />
    </svg>
  );
}

/* Minimal dark bat silhouette gliding every 10-20s with scaleY wing flap */
function HalloweenBatFlyover({reducedMotion}: {reducedMotion: boolean}) {
  const [flightKey, setFlightKey] = useState(0);
  const [flying, setFlying] = useState(false);

  useEffect(() => {
    if (reducedMotion) return;

    let launchTimer: number | null = null;
    let endTimer: number | null = null;
    let cancelled = false;

    const scheduleNext = (delayMs: number) => {
      launchTimer = window.setTimeout(() => {
        if (cancelled) return;
        if (document.visibilityState === 'hidden') {
          scheduleNext(5000);
          return;
        }
        setFlightKey((k) => k + 1);
        setFlying(true);
        endTimer = window.setTimeout(() => {
          if (cancelled) return;
          setFlying(false);
          scheduleNext(10000 + Math.random() * 10000);
        }, 4800);
      }, delayMs);
    };

    scheduleNext(3500 + Math.random() * 5000);

    return () => {
      cancelled = true;
      if (launchTimer !== null) window.clearTimeout(launchTimer);
      if (endTimer !== null) window.clearTimeout(endTimer);
    };
  }, [reducedMotion]);

  if (reducedMotion || !flying) return null;

  const reverse = flightKey % 2 === 1;

  return (
    <motion.div
      key={flightKey}
      aria-hidden="true"
      initial={{
        x: reverse ? '106vw' : '-8vw',
        y: '14vh',
        opacity: 0,
      }}
      animate={{
        x: reverse ? ['106vw', '55vw', '-10vw'] : ['-8vw', '45vw', '108vw'],
        y: ['16vh', '9vh', '22vh'],
        opacity: [0, 0.72, 0.72, 0],
      }}
      transition={{duration: 4.6, ease: 'easeInOut'}}
      className="fixed top-0 left-0 z-[var(--z-content)] pointer-events-none"
    >
      <motion.svg
        width="44"
        height="22"
        viewBox="0 0 44 22"
        fill="none"
        animate={{scaleY: [1, 0.35, 1, 0.42, 1]}}
        transition={{duration: 0.44, repeat: Infinity, ease: 'easeInOut'}}
        style={{transformOrigin: 'center', transform: reverse ? 'scaleX(-1)' : undefined}}
      >
        <path
          d="M22 12C18 6 10 3 2 7C6 11 8 15 12 16C15 16.5 18 14.5 20 13.5L22 17L24 13.5C26 14.5 29 16.5 32 16C36 15 38 11 42 7C34 3 26 6 22 12Z"
          fill="#090612"
        />
        <ellipse cx="22" cy="11.5" rx="2.5" ry="3.2" fill="#090612" />
      </motion.svg>
    </motion.div>
  );
}

/* Spider on delicate thread swinging gently as a pendulum in top-right */
function PendulumSpider({reducedMotion}: {reducedMotion: boolean}) {
  return (
    <div
      aria-hidden="true"
      className={`fixed top-16 md:top-[68px] right-4 sm:right-7 z-[var(--z-content)] pointer-events-none ${
        reducedMotion ? '' : 'halloween-spider-pendulum'
      }`}
    >
      <svg width="24" height="72" viewBox="0 0 24 72" fill="none">
        <line x1="12" y1="0" x2="12" y2="56" stroke="rgba(226,232,240,0.22)" strokeWidth="0.9" />
        <ellipse cx="12" cy="60" rx="3.2" ry="3.8" fill="#0F0A18" />
        <circle cx="12" cy="64.2" r="2" fill="#0F0A18" />
        <path
          d="M9 59L4 55M9 61L3 61M9 63L4 67M15 59L20 55M15 61L21 61M15 63L20 67"
          stroke="#0F0A18"
          strokeWidth="1"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}

export function SeasonEffects() {
  const {siteStyle, colorMode} = useTheme();
  const {pathname} = useLocation();
  const {authModalOpen} = useAuth();
  const shouldReduceMotion = useReducedMotion() ?? false;

  const isForegroundBlockedRoute = useMemo(() => {
    return (
      authModalOpen ||
      pathname.startsWith('/sell') ||
      pathname.startsWith('/checkout') ||
      pathname.startsWith('/admin') ||
      pathname.startsWith('/login') ||
      pathname.startsWith('/register') ||
      pathname.startsWith('/auth')
    );
  }, [authModalOpen, pathname]);

  const showForeground = !isForegroundBlockedRoute && !shouldReduceMotion;
  const isDark = colorMode === 'dark' || siteStyle === 'halloween';

  return (
    <AnimatePresence mode="sync">
      {siteStyle !== 'default' && (
        <motion.div
          key={siteStyle}
          aria-hidden="true"
          initial={{opacity: 0}}
          animate={{opacity: 1}}
          exit={{opacity: 0}}
          transition={{duration: shouldReduceMotion ? 0.15 : 0.6, ease: 'easeInOut'}}
          className="pointer-events-none select-none"
        >
          {/* Ambient Back & Front Canvas Particles (disabled when prefers-reduced-motion) */}
          {!shouldReduceMotion && (
            <DualDepthCanvases
              season={siteStyle}
              isDark={isDark}
              showForeground={showForeground}
            />
          )}

          {/* WINTER DECOR: Crisp Frost Vignette on Edges */}
          {siteStyle === 'winter' && (
            <div
              className="fixed inset-0 z-[var(--z-content)] pointer-events-none"
              style={{
                background: isDark
                  ? 'radial-gradient(ellipse at center, transparent 54%, rgba(56, 189, 248, 0.14) 100%)'
                  : 'radial-gradient(ellipse at center, transparent 56%, rgba(125, 211, 252, 0.34) 100%)',
                boxShadow: isDark
                  ? 'inset 0 0 96px rgba(14, 165, 233, 0.16)'
                  : 'inset 0 0 90px rgba(186, 230, 253, 0.72)',
              }}
            />
          )}

          {/* HALLOWEEN DECOR: Dual Fog Layers, Flickering Candle Glow, Low-Opacity Cobwebs, Pendulum Spider, Bat Flyover */}
          {siteStyle === 'halloween' && (
            <>
              {/* Two slow horizontal fog layers */}
              <div className="fixed inset-0 z-[var(--z-content)] overflow-hidden pointer-events-none">
                <div
                  className={`absolute -inset-x-[12%] bottom-0 h-[48vh] opacity-65 ${
                    shouldReduceMotion ? '' : 'halloween-fog-a'
                  }`}
                  style={{
                    background:
                      'radial-gradient(ellipse 55% 60% at 24% 85%, rgba(88, 28, 135, 0.24) 0%, transparent 72%), radial-gradient(ellipse 50% 55% at 78% 75%, rgba(124, 45, 18, 0.18) 0%, transparent 70%)',
                    filter: 'blur(36px)',
                  }}
                />
                <div
                  className={`absolute -inset-x-[12%] top-[12vh] h-[44vh] opacity-55 ${
                    shouldReduceMotion ? '' : 'halloween-fog-b'
                  }`}
                  style={{
                    background:
                      'radial-gradient(ellipse 60% 50% at 62% 35%, rgba(67, 20, 102, 0.22) 0%, transparent 72%), radial-gradient(ellipse 48% 52% at 18% 45%, rgba(49, 46, 129, 0.18) 0%, transparent 70%)',
                    filter: 'blur(42px)',
                  }}
                />
                {/* Warm orange candle flicker glow */}
                <div
                  className={`absolute bottom-0 left-[8%] w-[340px] h-[220px] rounded-full ${
                    shouldReduceMotion ? 'opacity-45' : 'halloween-candle-glow'
                  }`}
                  style={{
                    background:
                      'radial-gradient(circle, rgba(234, 88, 12, 0.22) 0%, rgba(245, 158, 11, 0.08) 45%, transparent 75%)',
                    filter: 'blur(28px)',
                  }}
                />
              </div>

              {/* Ultra-subtle corner cobwebs */}
              <div className="fixed top-0 left-0 z-[var(--z-content)] text-slate-300 opacity-[0.14] pointer-events-none">
                <SubtleCobwebSvg />
              </div>
              <div className="fixed top-0 right-0 z-[var(--z-content)] text-slate-300 opacity-[0.14] pointer-events-none">
                <SubtleCobwebSvg flip />
              </div>

              <PendulumSpider reducedMotion={shouldReduceMotion} />
              <HalloweenBatFlyover reducedMotion={shouldReduceMotion} />
            </>
          )}

          {/* SUMMER DECOR: Breathing Top-Right Sun Bloom, Slow 120s Conic Rays <= 0.08, Large Bokeh */}
          {siteStyle === 'summer' && (
            <div className="fixed inset-0 z-[var(--z-content)] overflow-hidden pointer-events-none">
              {/* Soft breathing sun bloom top-right */}
              <div
                className={`absolute -top-24 -right-24 w-[420px] h-[420px] sm:w-[540px] sm:h-[540px] rounded-full ${
                  shouldReduceMotion ? 'opacity-55' : 'summer-sun-breathe'
                }`}
                style={{
                  background: isDark
                    ? 'radial-gradient(circle, rgba(253, 224, 71, 0.16) 0%, rgba(251, 191, 36, 0.06) 45%, transparent 72%)'
                    : 'radial-gradient(circle, rgba(254, 240, 138, 0.55) 0%, rgba(253, 224, 71, 0.22) 44%, transparent 72%)',
                  filter: 'blur(24px)',
                }}
              />

              {/* Slow rotating subtle solar rays (conic-gradient, opacity <= 0.08, 120s spin) */}
              <div
                className={`absolute -top-[340px] -right-[340px] w-[780px] h-[780px] rounded-full ${
                  shouldReduceMotion ? '' : 'summer-sun-rays'
                }`}
                style={{
                  opacity: isDark ? 0.045 : 0.075,
                  background:
                    'conic-gradient(from 0deg, transparent 0deg 18deg, rgba(251, 191, 36, 0.85) 26deg 34deg, transparent 42deg 74deg, rgba(253, 224, 71, 0.85) 82deg 90deg, transparent 98deg 136deg, rgba(251, 191, 36, 0.85) 144deg 152deg, transparent 160deg 204deg, rgba(253, 224, 71, 0.85) 212deg 220deg, transparent 228deg 272deg, rgba(251, 191, 36, 0.85) 280deg 288deg, transparent 296deg 360deg)',
                  maskImage: 'radial-gradient(circle, rgba(0,0,0,0.9) 18%, transparent 72%)',
                  WebkitMaskImage: 'radial-gradient(circle, rgba(0,0,0,0.9) 18%, transparent 72%)',
                }}
              />

              {/* Large drifting bokeh light circles */}
              <div
                className={`absolute top-[18%] left-[10%] w-64 h-64 rounded-full ${
                  shouldReduceMotion ? '' : 'summer-bokeh-a'
                }`}
                style={{
                  background: isDark
                    ? 'radial-gradient(circle, rgba(45, 212, 191, 0.09) 0%, transparent 70%)'
                    : 'radial-gradient(circle, rgba(253, 224, 71, 0.16) 0%, transparent 70%)',
                  filter: 'blur(26px)',
                }}
              />
              <div
                className={`hidden sm:block absolute bottom-[14%] right-[14%] w-72 h-72 rounded-full ${
                  shouldReduceMotion ? '' : 'summer-bokeh-b'
                }`}
                style={{
                  background: isDark
                    ? 'radial-gradient(circle, rgba(251, 191, 36, 0.07) 0%, transparent 70%)'
                    : 'radial-gradient(circle, rgba(20, 184, 166, 0.11) 0%, transparent 70%)',
                  filter: 'blur(30px)',
                }}
              />
            </div>
          )}

          {/* SPRING DECOR: Soft Light Pink-White Mist Haze Along the Top */}
          {siteStyle === 'spring' && (
            <div
              className="fixed inset-x-0 top-0 h-56 z-[var(--z-content)] pointer-events-none"
              style={{
                background: isDark
                  ? 'linear-gradient(180deg, rgba(244, 114, 182, 0.14) 0%, rgba(251, 207, 232, 0.05) 55%, transparent 100%)'
                  : 'linear-gradient(180deg, rgba(255, 245, 250, 0.72) 0%, rgba(252, 231, 243, 0.34) 55%, transparent 100%)',
              }}
            />
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
