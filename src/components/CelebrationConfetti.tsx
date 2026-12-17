import {useEffect, useRef} from 'react';

interface ConfettiPiece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  rotation: number;
  rotationSpeed: number;
  color: string;
  opacity: number;
  kind: 'ribbon' | 'sparkle';
  twinklePhase: number;
}

const CONFETTI_COLORS = [
  '#10B981',
  '#0064D2',
  '#F59E0B',
  '#EC4899',
  '#3B82F6',
  '#8B5CF6',
  '#34D399',
];

const SPARKLE_COLORS = ['#FBBF24', '#34D399', '#60A5FA', '#FDE68A', '#FFFFFF'];

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  outerRadius: number,
  rotation: number,
) {
  const innerRadius = outerRadius * 0.34;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerRadius : innerRadius;
    const angle = (i * Math.PI) / 4;
    if (i === 0) ctx.moveTo(Math.cos(angle) * r, Math.sin(angle) * r);
    else ctx.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function CelebrationConfetti() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const originX = window.innerWidth / 2;
    const originY = Math.min(window.innerHeight * 0.34, 280);

    const particles: ConfettiPiece[] = [];
    // Burst of confetti ribbons
    for (let i = 0; i < 95; i++) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.4;
      const speed = 4 + Math.random() * 11;
      particles.push({
        x: originX + (Math.random() - 0.5) * 60,
        y: originY + (Math.random() - 0.5) * 30,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - Math.random() * 3,
        w: 6 + Math.random() * 6,
        h: 4 + Math.random() * 5,
        rotation: Math.random() * Math.PI * 2,
        rotationSpeed: (Math.random() - 0.5) * 0.25,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        opacity: 1,
        kind: 'ribbon',
        twinklePhase: Math.random() * Math.PI * 2,
      });
    }

    // Burst of twinkling sparkles (блёстки)
    for (let i = 0; i < 45; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 2.2 + Math.random() * 7.5;
      particles.push({
        x: originX + (Math.random() - 0.5) * 40,
        y: originY + (Math.random() - 0.5) * 40,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 2.2,
        w: 6 + Math.random() * 8,
        h: 6 + Math.random() * 8,
        rotation: Math.random() * Math.PI,
        rotationSpeed: (Math.random() - 0.5) * 0.14,
        color: SPARKLE_COLORS[i % SPARKLE_COLORS.length],
        opacity: 1,
        kind: 'sparkle',
        twinklePhase: Math.random() * Math.PI * 2,
      });
    }

    let rafId = 0;
    const startTime = performance.now();
    const durationMs = 4200;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      let aliveCount = 0;
      const fadeProgress = elapsed > durationMs * 0.6 ? (elapsed - durationMs * 0.6) / (durationMs * 0.4) : 0;

      for (const p of particles) {
        if (p.kind === 'ribbon') {
          p.vy += 0.24;
          p.vx *= 0.986;
          p.x += p.vx;
          p.y += p.vy;
          p.rotation += p.rotationSpeed;
        } else {
          p.vy += 0.08;
          p.vx *= 0.975;
          p.x += p.vx;
          p.y += p.vy;
          p.rotation += p.rotationSpeed;
          p.twinklePhase += 0.22;
        }

        const alpha =
          p.kind === 'sparkle'
            ? Math.max(0, (1 - fadeProgress) * (0.45 + 0.55 * Math.abs(Math.sin(p.twinklePhase))))
            : Math.max(0, 1 - fadeProgress);

        if (alpha <= 0.01 || p.y > window.innerHeight + 60) continue;
        aliveCount++;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;

        if (p.kind === 'ribbon') {
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        } else {
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 8;
          drawFourPointStar(ctx, p.x, p.y, p.w, p.rotation);
        }
        ctx.restore();
      }

      if (elapsed < durationMs && aliveCount > 0) {
        rafId = requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-[1]"
    />
  );
}
