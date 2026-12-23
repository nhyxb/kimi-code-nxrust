import type { AmbientIntensity } from '../bridge/prismBridge';

interface StarParticle {
  x: number;
  y: number;
  r: number;
  baseAlpha: number;
  phase: number;
  speed: number;
  driftX: number;
  driftY: number;
  sparkle: boolean;
}

const STAFF_SVG = `
<svg class="prism-staff-svg" viewBox="0 0 1440 900" preserveAspectRatio="none" aria-hidden="true">
  <defs>
    <linearGradient id="prism-staff-stroke" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="currentColor" stop-opacity="0" />
      <stop offset="22%" stop-color="currentColor" stop-opacity="0.24" />
      <stop offset="58%" stop-color="currentColor" stop-opacity="0.14" />
      <stop offset="85%" stop-color="currentColor" stop-opacity="0.22" />
      <stop offset="100%" stop-color="currentColor" stop-opacity="0" />
    </linearGradient>
    <linearGradient id="prism-ray-stroke" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#f472b6" stop-opacity="0" />
      <stop offset="20%" stop-color="#f472b6" stop-opacity="0.28" />
      <stop offset="40%" stop-color="#fbbf24" stop-opacity="0.25" />
      <stop offset="60%" stop-color="#34d399" stop-opacity="0.25" />
      <stop offset="80%" stop-color="#38bdf8" stop-opacity="0.28" />
      <stop offset="100%" stop-color="#a78bfa" stop-opacity="0" />
    </linearGradient>
  </defs>
  <g fill="none" stroke="url(#prism-staff-stroke)" stroke-width="0.9">
    <path d="M -40 735 Q 340 660 720 715 T 1480 650" />
    <path d="M -40 749 Q 340 674 720 729 T 1480 664" />
    <path d="M -40 763 Q 340 688 720 743 T 1480 678" />
    <path d="M -40 777 Q 340 702 720 757 T 1480 692" />
    <path d="M -40 791 Q 340 716 720 771 T 1480 706" />
  </g>
  <path class="prism-staff-spectrum-arc" fill="none" stroke="url(#prism-ray-stroke)" stroke-width="1.35" d="M 140 818 Q 520 725 940 768 T 1450 686" />
  <g fill="currentColor" opacity="0.22">
    <path d="M 1220 120 l 3 8 l 8 3 l -8 3 l -3 8 l -3 -8 l -8 -3 l 8 -3 z" />
    <path d="M 1310 176 l 2 5 l 5 2 l -5 2 l -2 5 l -2 -5 l -5 -2 l 5 -2 z" />
    <path d="M 290 142 l 2.2 5.5 l 5.5 2.2 l -5.5 2.2 l -2.2 5.5 l -2.2 -5.5 l -5.5 -2.2 l 5.5 -2.2 z" />
    <circle cx="1185" cy="148" r="1.4" />
    <circle cx="1262" cy="145" r="1.2" />
    <circle cx="1342" cy="128" r="1.6" />
    <path d="M 1185 148 L 1220 120 L 1262 145 L 1310 176 L 1342 128" fill="none" stroke="currentColor" stroke-width="0.6" opacity="0.45" />
  </g>
</svg>
`;

export class AmbientStageController {
  private rootEl: HTMLDivElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private particles: StarParticle[] = [];
  private rafId: number | null = null;
  private intensity: AmbientIntensity = 'subtle';
  private active = true;
  private resizeHandler: (() => void) | null = null;
  private visibilityHandler: (() => void) | null = null;

  mount(parent: HTMLElement): void {
    if (this.rootEl !== null) return;
    const stage = document.createElement('div');
    stage.className = 'prism-ambient-stage';
    stage.setAttribute('aria-hidden', 'true');
    stage.innerHTML = STAFF_SVG;

    const canvas = document.createElement('canvas');
    canvas.className = 'prism-star-canvas';
    stage.appendChild(canvas);
    parent.prepend(stage);

    this.rootEl = stage;
    this.canvas = canvas;
    try {
      this.ctx = canvas.getContext('2d');
    } catch {
      this.ctx = null;
    }
    this.resize();
    this.seedParticles();

    this.resizeHandler = () => {
      this.resize();
      this.seedParticles();
    };
    this.visibilityHandler = () => {
      if (document.hidden) {
        this.stopLoop();
      } else {
        this.startLoop();
      }
    };
    window.addEventListener('resize', this.resizeHandler, { passive: true });
    document.addEventListener('visibilitychange', this.visibilityHandler);
    this.startLoop();
  }

  setState(active: boolean, intensity: AmbientIntensity): void {
    this.active = active;
    this.intensity = intensity;
    if (this.rootEl !== null) {
      this.rootEl.dataset['intensity'] = active ? intensity : 'off';
    }
    if (!active || intensity === 'off') {
      this.stopLoop();
      this.clearCanvas();
    } else {
      this.seedParticles();
      this.startLoop();
    }
  }

  destroy(): void {
    this.stopLoop();
    if (this.resizeHandler !== null) {
      window.removeEventListener('resize', this.resizeHandler);
      this.resizeHandler = null;
    }
    if (this.visibilityHandler !== null) {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
    this.rootEl?.remove();
    this.rootEl = null;
    this.canvas = null;
    this.ctx = null;
  }

  private resize(): void {
    if (this.canvas === null) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(window.innerWidth, 320);
    const height = Math.max(window.innerHeight, 240);
    this.canvas.width = Math.floor(width * dpr);
    this.canvas.height = Math.floor(height * dpr);
    this.ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private seedParticles(): void {
    const count = this.intensity === 'vivid' ? 46 : this.intensity === 'subtle' ? 24 : 0;
    const width = Math.max(window.innerWidth, 320);
    const height = Math.max(window.innerHeight, 240);
    this.particles = Array.from({ length: count }, (_, idx) => ({
      x: ((idx * 197.3) % width),
      y: ((idx * 131.7) % height),
      r: idx % 5 === 0 ? 1.8 : 1.05,
      baseAlpha: idx % 4 === 0 ? 0.42 : 0.24,
      phase: idx * 0.85,
      speed: 0.0007 + (idx % 5) * 0.00025,
      driftX: ((idx % 3) - 1) * 0.04,
      driftY: -0.025 - (idx % 4) * 0.012,
      sparkle: idx % 6 === 0,
    }));
  }

  private reducedMotion(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  private startLoop(): void {
    if (this.rafId !== null || !this.active || this.intensity === 'off' || document.hidden) return;
    if (this.reducedMotion()) {
      this.drawFrame(0);
      return;
    }
    const tick = (now: number) => {
      this.drawFrame(now);
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private clearCanvas(): void {
    if (this.ctx === null || this.canvas === null) return;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  private drawFrame(now: number): void {
    const ctx = this.ctx;
    if (ctx === null || this.canvas === null) return;
    const width = window.innerWidth;
    const height = window.innerHeight;
    ctx.clearRect(0, 0, width, height);

    const isLight = document.documentElement.dataset['prismTheme'] === 'moonlight';
    const boost = this.intensity === 'vivid' ? 1.4 : 0.9;
    const starColor = isLight ? '76, 98, 178' : '198, 212, 255';

    for (const p of this.particles) {
      p.x = (p.x + p.driftX + width) % width;
      p.y = (p.y + p.driftY + height) % height;
      const pulse = 0.55 + 0.45 * Math.sin(now * p.speed + p.phase);
      const alpha = Math.min(0.85, p.baseAlpha * pulse * boost);
      ctx.fillStyle = `rgba(${starColor}, ${alpha.toFixed(3)})`;
      if (p.sparkle) {
        const s = p.r * 2.7;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - s);
        ctx.lineTo(p.x + s * 0.28, p.y - s * 0.28);
        ctx.lineTo(p.x + s, p.y);
        ctx.lineTo(p.x + s * 0.28, p.y + s * 0.28);
        ctx.lineTo(p.x, p.y + s);
        ctx.lineTo(p.x - s * 0.28, p.y + s * 0.28);
        ctx.lineTo(p.x - s, p.y);
        ctx.lineTo(p.x - s * 0.28, p.y - s * 0.28);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}
