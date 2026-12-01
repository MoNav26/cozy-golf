import type { CameraState, GameState } from '../types';
import { getInterpolatedElevation, gridToScreen } from './isoMath';

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  gravity: number;
}

interface WaterRipple {
  x: number;
  y: number;
  age: number;
  maxAge: number;
}

interface FloatingText {
  x: number;
  y: number;
  z: number;
  text: string;
  color: string;
  age: number;
  maxAge: number;
}

interface CloudShadow {
  x: number;
  y: number;
  rx: number;
  ry: number;
  alpha: number;
}

interface AmbientBird {
  x: number;
  y: number;
  z: number;
  angle: number;
  speed: number;
  phase: number;
}

interface AmbientMote {
  x: number;
  y: number;
  z: number;
  phase: number;
  spd: number;
  size: number;
}

class VfxEngine {
  private particles: Particle[] = [];
  private ripples: WaterRipple[] = [];
  private texts: FloatingText[] = [];
  private clouds: CloudShadow[] = [
    { x: 8, y: 12, rx: 4.5, ry: 2.6, alpha: 0.13 },
    { x: 24, y: 8, rx: 5.5, ry: 3.1, alpha: 0.11 },
    { x: 16, y: 27, rx: 4.8, ry: 2.8, alpha: 0.12 },
    { x: 34, y: 22, rx: 5.2, ry: 2.9, alpha: 0.1 },
    { x: 28, y: 36, rx: 4.2, ry: 2.4, alpha: 0.12 },
  ];
  private birds: AmbientBird[] = [
    { x: 10, y: 18, z: 3.8, angle: 0.4, speed: 1.6, phase: 0 },
    { x: 12, y: 19, z: 3.9, angle: 0.42, speed: 1.55, phase: 1.2 },
    { x: 28, y: 14, z: 4.2, angle: -2.3, speed: 1.4, phase: 2.4 },
    { x: 22, y: 30, z: 3.6, angle: 1.1, speed: 1.5, phase: 3.8 },
  ];
  private motes: AmbientMote[] = Array.from({ length: 14 }, (_, i) => ({
    x: ((i * 11.7 + 3) % 40) + 2,
    y: ((i * 17.3 + 5) % 40) + 2,
    z: 0.45 + (i % 5) * 0.28,
    phase: i * 1.15,
    spd: 0.24 + (i % 4) * 0.08,
    size: 1.4 + (i % 3) * 0.5,
  }));

  spawnDivot(x: number, y: number, z = 0.02): void {
    const colors = ['#4da644', '#6ec452', '#3d7d34', '#5c462e'];
    for (let i = 0; i < 9; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.6 + Math.random() * 1.4;
      this.particles.push({
        x,
        y,
        z,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        vz: 1.6 + Math.random() * 1.8,
        size: 2.2 + Math.random() * 1.8,
        color: colors[i % colors.length],
        alpha: 0.95,
        life: 0,
        maxLife: 0.55 + Math.random() * 0.25,
        gravity: 7.5,
      });
    }
  }

  spawnSandSplash(x: number, y: number): void {
    const colors = ['#f5e6ba', '#e8d49b', '#d9c082'];
    for (let i = 0; i < 14; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.5 + Math.random() * 1.3;
      this.particles.push({
        x,
        y,
        z: 0.04,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        vz: 1.8 + Math.random() * 2.1,
        size: 2 + Math.random() * 2,
        color: colors[i % colors.length],
        alpha: 0.95,
        life: 0,
        maxLife: 0.65 + Math.random() * 0.25,
        gravity: 7.8,
      });
    }
  }

  spawnWaterSplash(x: number, y: number): void {
    this.ripples.push({ x, y, age: 0, maxAge: 1.25 });
    this.ripples.push({ x, y, age: -0.22, maxAge: 1.25 });
    const colors = ['#ffffff', '#c9f3ff', '#7ed6f5'];
    for (let i = 0; i < 13; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.5 + Math.random() * 1.2;
      this.particles.push({
        x,
        y,
        z: 0.04,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        vz: 2.2 + Math.random() * 2.0,
        size: 2 + Math.random() * 2,
        color: colors[i % colors.length],
        alpha: 0.95,
        life: 0,
        maxLife: 0.65 + Math.random() * 0.2,
        gravity: 8.4,
      });
    }
  }

  spawnHoleCelebration(x: number, y: number, isBig = false): void {
    const count = isBig ? 32 : 20;
    const colors = ['#ffd95a', '#6ce89c', '#ffffff', '#ff7b89', '#7ad9ff'];
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.7 + Math.random() * 1.9;
      this.particles.push({
        x,
        y,
        z: 0.3,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        vz: 2.6 + Math.random() * 2.6,
        size: 2.6 + Math.random() * 2.2,
        color: colors[i % colors.length],
        alpha: 1,
        life: 0,
        maxLife: 0.9 + Math.random() * 0.45,
        gravity: 6.2,
      });
    }
  }

  spawnFloatingText(x: number, y: number, text: string, color = '#82f09e'): void {
    this.texts.push({ x, y, z: 0.85, text, color, age: 0, maxAge: 1.5 });
  }

  stepVfx(state: GameState, rawDt: number): void {
    const dt = Math.min(0.05, rawDt);

    const wSpd = Math.max(0.25, state.windSpeed * 0.08);
    const wx = Math.cos(state.windAngle) * wSpd * dt;
    const wy = Math.sin(state.windAngle) * wSpd * dt;
    for (const c of this.clouds) {
      c.x += wx;
      c.y += wy;
      if (c.x > state.mapWidth + 6) c.x = -6;
      if (c.x < -6) c.x = state.mapWidth + 6;
      if (c.y > state.mapHeight + 6) c.y = -6;
      if (c.y < -6) c.y = state.mapHeight + 6;
    }

    for (const b of this.birds) {
      b.phase += dt * 7.5;
      b.angle += Math.sin(b.phase * 0.06) * 0.12 * dt;
      b.x += Math.cos(b.angle) * b.speed * dt;
      b.y += Math.sin(b.angle) * b.speed * dt;
      if (b.x > state.mapWidth + 4 || b.x < -4 || b.y > state.mapHeight + 4 || b.y < -4) {
        b.angle += Math.PI * 0.75;
        b.x = Math.max(1, Math.min(state.mapWidth - 1, b.x));
        b.y = Math.max(1, Math.min(state.mapHeight - 1, b.y));
      }
    }

    for (const m of this.motes) {
      m.phase += dt * 1.6;
      m.x += (Math.cos(state.windAngle) * m.spd + Math.sin(m.phase) * 0.1) * dt;
      m.y += (Math.sin(state.windAngle) * m.spd + Math.cos(m.phase * 0.8) * 0.1) * dt;
      if (m.x > state.mapWidth) m.x = 1;
      if (m.x < 1) m.x = state.mapWidth - 1;
      if (m.y > state.mapHeight) m.y = 1;
      if (m.y < 1) m.y = state.mapHeight - 1;
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z = Math.max(0, p.z + p.vz * dt);
      p.vz -= p.gravity * dt;
    }

    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.age += dt;
      if (r.age >= r.maxAge) this.ripples.splice(i, 1);
    }

    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.age += dt;
      t.z += dt * 0.9;
      if (t.age >= t.maxAge) this.texts.splice(i, 1);
    }
  }

  renderWorldVfxUnder(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    cam: CameraState,
    w: number,
    h: number
  ): void {
    for (const c of this.clouds) {
      const elev = getInterpolatedElevation(state, c.x, c.y);
      const pos = gridToScreen(c.x, c.y, elev, cam, w, h);
      const rx = c.rx * 38 * cam.zoom;
      const ry = c.ry * 19 * cam.zoom;
      const cg = ctx.createRadialGradient(pos.sx, pos.sy, rx * 0.1, pos.sx, pos.sy, rx);
      cg.addColorStop(0, `rgba(8, 20, 24, ${c.alpha})`);
      cg.addColorStop(0.55, `rgba(8, 20, 24, ${c.alpha * 0.55})`);
      cg.addColorStop(1, 'rgba(8, 20, 24, 0)');
      ctx.save();
      ctx.translate(pos.sx, pos.sy);
      ctx.rotate(-0.22);
      ctx.scale(1, ry / Math.max(1, rx));
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const r of this.ripples) {
      if (r.age < 0) continue;
      const t = r.age / r.maxAge;
      const pos = gridToScreen(r.x, r.y, 0.15, cam, w, h);
      ctx.strokeStyle = `rgba(225, 250, 255, ${(1 - t) * 0.85})`;
      ctx.lineWidth = Math.max(1.2, 2 * cam.zoom * (1 - t * 0.5));
      ctx.beginPath();
      ctx.ellipse(pos.sx, pos.sy, (6 + t * 24) * cam.zoom, (3 + t * 12) * cam.zoom, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  renderWorldVfxOver(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    cam: CameraState,
    w: number,
    h: number
  ): void {
    for (const p of this.particles) {
      const groundElev = getInterpolatedElevation(state, p.x, p.y);
      const pos = gridToScreen(p.x, p.y, groundElev + p.z * 2.1, cam, w, h);
      const fade = 1 - p.life / p.maxLife;
      ctx.globalAlpha = p.alpha * fade;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(pos.sx, pos.sy, p.size * cam.zoom, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    const moteCol =
      state.theme === 'desert'
        ? 'rgba(255, 225, 165, 0.38)'
        : state.theme === 'links'
        ? 'rgba(220, 245, 255, 0.32)'
        : state.theme === 'tropical'
        ? 'rgba(255, 210, 232, 0.45)'
        : 'rgba(255, 248, 198, 0.42)';
    for (const m of this.motes) {
      const ge = getInterpolatedElevation(state, m.x, m.y);
      const mp = gridToScreen(m.x, m.y, ge + m.z + Math.sin(m.phase) * 0.14, cam, w, h);
      if (mp.sx < -10 || mp.sx > w + 10 || mp.sy < -10 || mp.sy > h + 10) continue;
      ctx.globalAlpha = 0.45 + Math.sin(m.phase * 1.4) * 0.35;
      ctx.fillStyle = moteCol;
      ctx.beginPath();
      ctx.arc(mp.sx, mp.sy, m.size * Math.max(0.75, cam.zoom * 0.9), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    for (const b of this.birds) {
      const pos = gridToScreen(b.x, b.y, b.z, cam, w, h);
      const sPos = gridToScreen(b.x, b.y, getInterpolatedElevation(state, b.x, b.y), cam, w, h);
      ctx.fillStyle = 'rgba(0,0,0,0.14)';
      ctx.beginPath();
      ctx.ellipse(sPos.sx, sPos.sy, 4 * cam.zoom, 2 * cam.zoom, 0, 0, Math.PI * 2);
      ctx.fill();

      const flap = Math.sin(b.phase) * 4 * cam.zoom;
      ctx.strokeStyle = 'rgba(245, 248, 250, 0.88)';
      ctx.lineWidth = Math.max(1.2, 1.8 * cam.zoom);
      ctx.beginPath();
      ctx.moveTo(pos.sx - 6 * cam.zoom, pos.sy - flap);
      ctx.quadraticCurveTo(pos.sx - 2 * cam.zoom, pos.sy - 2 * cam.zoom, pos.sx, pos.sy);
      ctx.quadraticCurveTo(pos.sx + 2 * cam.zoom, pos.sy - 2 * cam.zoom, pos.sx + 6 * cam.zoom, pos.sy - flap);
      ctx.stroke();
    }

    for (const t of this.texts) {
      const groundElev = getInterpolatedElevation(state, t.x, t.y);
      const pos = gridToScreen(t.x, t.y, groundElev + t.z * 2.2, cam, w, h);
      const alpha = Math.max(0, 1 - t.age / t.maxAge);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${Math.round(12.5 * Math.max(0.85, cam.zoom))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(10, 20, 14, 0.8)';
      ctx.fillText(t.text, pos.sx + 1, pos.sy + 1);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, pos.sx, pos.sy);
      ctx.restore();
    }
  }
}

export const vfxEngine = new VfxEngine();
