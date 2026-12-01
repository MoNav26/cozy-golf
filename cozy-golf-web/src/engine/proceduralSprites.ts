import { BIOMES, PROP_INFO } from '../data/catalog';
import type { BiomeTheme, BuildingType, CameraState, GameState, PropType, TerrainType, ToolId } from '../types';
import { getInterpolatedElevation, gridToScreen } from './isoMath';
import { clearProceduralBuildingCache, renderProceduralBuilding } from './proceduralBuildings';

export const PROP_W = 180;
export const PROP_H = 220;
export const PROP_ANCHOR_Y = 192;

function hash2d(a: number, b: number, c: number): number {
  let n = Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function shadeHex(hex: string, delta: number): string {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  const r = Math.max(0, Math.min(255, ((n >> 16) & 255) + delta));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + delta));
  const b = Math.max(0, Math.min(255, (n & 255) + delta));
  return `rgb(${r},${g},${b})`;
}

class ProceduralSpriteStore {
  private terrainPatterns = new Map<string, CanvasPattern>();
  private propSprites = new Map<string, HTMLCanvasElement>();
  private toolThumbs = new Map<string, string>();
  private patternKey = '';
  private activeCam: CameraState = { x: 0, y: 360, zoom: 0.92 };
  private activeState: GameState | null = null;
  private activeViewportW = 1280;
  private activeViewportH = 720;

  applyTerrainPatternTransform(pat: CanvasPattern | null): void {
    if (!pat || typeof pat.setTransform !== 'function' || typeof DOMMatrix === 'undefined' || !this.activeState) {
      return;
    }
    const rot = (this.activeState.settings?.mapRotation || 0) % 4;
    const origin = gridToScreen(
      0,
      0,
      getInterpolatedElevation(this.activeState, 0, 0),
      this.activeCam,
      this.activeViewportW,
      this.activeViewportH
    );
    const z = this.activeCam.zoom;
    const ang = (rot * Math.PI) / 2;
    const cos = Math.cos(ang) * z;
    const sin = Math.sin(ang) * z;
    pat.setTransform(new DOMMatrix([cos, sin, -sin, cos, origin.sx, origin.sy]));
  }

  refreshTerrainPatternTransforms(cam: CameraState, state: GameState, width: number, height: number): void {
    this.activeCam = cam;
    this.activeState = state;
    this.activeViewportW = width;
    this.activeViewportH = height;
    const key = `${Math.round(cam.x)}:${Math.round(cam.y)}:${cam.zoom.toFixed(3)}:${(state.settings?.mapRotation || 0) % 4}:${width}:${height}`;
    if (this.patternKey !== key) {
      this.patternKey = key;
      for (const pat of this.terrainPatterns.values()) {
        this.applyTerrainPatternTransform(pat);
      }
    }
  }

  evictThemeCaches(): void {
    this.terrainPatterns.clear();
    this.propSprites.clear();
    this.toolThumbs.clear();
    clearProceduralBuildingCache();
  }

  getTerrainPattern(
    ctx: CanvasRenderingContext2D,
    theme: BiomeTheme,
    terrain: TerrainType,
    variant: number
  ): CanvasPattern | null {
    const v = variant & 1;
    const key = `${theme}:${terrain}:${v}`;
    const cached = this.terrainPatterns.get(key);
    if (cached) return cached;

    const S = 256;
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const tctx = c.getContext('2d');
    if (!tctx) return null;

    const baseCol = BIOMES[theme][terrain][v];
    tctx.fillStyle = baseCol;
    tctx.fillRect(0, 0, S, S);

    if (terrain !== 'path') {
      for (let i = 0; i < 28; i++) {
        const cx = hash2d(i, 41, v + 3) * S;
        const cy = hash2d(i, 42, v + 7) * S;
        const rad = 24 + hash2d(i, 43, v + 11) * 44;
        const mCol = i % 2 === 0 ? shadeHex(baseCol, 10) : shadeHex(baseCol, -10);
        const grad = tctx.createRadialGradient(cx, cy, 2, cx, cy, rad);
        grad.addColorStop(0, mCol);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        tctx.globalAlpha = terrain === 'green' ? 0.14 : 0.22;
        tctx.fillStyle = grad;
        for (const ox of [-S, 0, S]) {
          for (const oy of [-S, 0, S]) {
            if (cx + ox + rad >= 0 && cx + ox - rad <= S && cy + oy + rad >= 0 && cy + oy - rad <= S) {
              tctx.beginPath();
              tctx.arc(cx + ox, cy + oy, rad, 0, Math.PI * 2);
              tctx.fill();
            }
          }
        }
      }
      tctx.globalAlpha = 1;
    }

    if (terrain === 'fairway' || terrain === 'green' || terrain === 'tee') {
      const light = shadeHex(baseCol, 16);
      const mid = shadeHex(baseCol, 8);
      const dark = shadeHex(baseCol, -14);
      tctx.globalAlpha = terrain === 'green' ? 0.09 : 0.11;
      for (let y = 0; y < S; y += 6) {
        tctx.fillStyle = (y / 6) % 2 === 0 ? '#ffffff' : '#0b2210';
        tctx.fillRect(0, y, S, 2);
      }
      const bladeCount = terrain === 'green' ? 1100 : 950;
      for (let i = 0; i < bladeCount; i++) {
        const bx = hash2d(i, 1, v + 11) * S;
        const by = hash2d(i, 2, v + 17) * S;
        const bh = terrain === 'green' ? 2.2 : 3.4;
        const lean = (hash2d(i, 3, v + 23) - 0.5) * 1.6;
        tctx.strokeStyle = i % 3 === 0 ? light : i % 3 === 1 ? mid : dark;
        tctx.globalAlpha = terrain === 'green' ? 0.16 : 0.22;
        tctx.lineWidth = 1;
        tctx.beginPath();
        tctx.moveTo(bx, by);
        tctx.lineTo(bx + lean, by - bh);
        tctx.stroke();
      }
      tctx.globalAlpha = 1;
    } else if (terrain === 'rough' || terrain === 'deep_rough') {
      const dark = shadeHex(baseCol, -22);
      const shadow = shadeHex(baseCol, -34);
      const tip = shadeHex(baseCol, 18);
      const dryTip = theme === 'links' ? '#c9b86c' : theme === 'desert' ? '#dfba84' : shadeHex(baseCol, 28);
      const tufts = terrain === 'deep_rough' ? 520 : 360;
      for (let i = 0; i < tufts; i++) {
        const bx = hash2d(i, 3, v + 31) * S;
        const by = hash2d(i, 4, v + 37) * S;
        const h = (terrain === 'deep_rough' ? 6.5 : 4.5) + hash2d(i, 5, v) * 3.5;
        tctx.fillStyle = shadow;
        tctx.globalAlpha = 0.24;
        tctx.beginPath();
        tctx.ellipse(bx, by + 1, 3.2, 1.5, 0, 0, Math.PI * 2);
        tctx.fill();
        tctx.lineWidth = 1.1;
        for (let k = -1; k <= 1; k++) {
          tctx.strokeStyle = k === 0 ? tip : i % 5 === 0 ? dryTip : dark;
          tctx.globalAlpha = terrain === 'deep_rough' ? 0.42 : 0.3;
          tctx.beginPath();
          tctx.moveTo(bx + k * 1.1, by);
          tctx.quadraticCurveTo(bx + k * 2.4, by - h * 0.6, bx + k * 3.6 + (hash2d(i, k + 9, 5) - 0.5) * 2, by - h);
          tctx.stroke();
        }
      }
      for (let i = 0; i < 42; i++) {
        const px = hash2d(i, 61, v + 5) * S;
        const py = hash2d(i, 62, v + 9) * S;
        tctx.globalAlpha = 0.32;
        if (theme === 'desert') {
          tctx.fillStyle = i % 2 === 0 ? '#a87c52' : '#ebd0a4';
          tctx.beginPath();
          tctx.ellipse(px, py, 2.2, 1.3, 0.4, 0, Math.PI * 2);
          tctx.fill();
        } else if (theme === 'links') {
          tctx.fillStyle = i % 3 === 0 ? '#a87bc7' : '#d6c17c';
          tctx.fillRect(px, py, 1.8, 1.8);
        } else {
          tctx.fillStyle = i % 4 === 0 ? '#f7f5dc' : '#d4eb8f';
          tctx.beginPath();
          tctx.arc(px, py, 1.1, 0, Math.PI * 2);
          tctx.fill();
        }
      }
      tctx.globalAlpha = 1;
    } else if (terrain === 'sand') {
      const hi = shadeHex(baseCol, 20);
      const lo = shadeHex(baseCol, -20);
      const grain = shadeHex(baseCol, -32);
      for (let y = 4; y < S; y += 8) {
        tctx.strokeStyle = lo;
        tctx.globalAlpha = 0.24;
        tctx.lineWidth = 1.4;
        tctx.beginPath();
        tctx.moveTo(0, y);
        tctx.bezierCurveTo(S * 0.25, y + 3, S * 0.75, y - 3, S, y);
        tctx.stroke();
        tctx.strokeStyle = hi;
        tctx.globalAlpha = 0.28;
        tctx.lineWidth = 1.1;
        tctx.beginPath();
        tctx.moveTo(0, y - 1.6);
        tctx.bezierCurveTo(S * 0.25, y + 1.4, S * 0.75, y - 4.6, S, y - 1.6);
        tctx.stroke();
      }
      for (let i = 0; i < 900; i++) {
        const sx = hash2d(i, 7, v + 53) * S;
        const sy = hash2d(i, 8, v + 59) * S;
        tctx.fillStyle = i % 5 === 0 ? '#ffffff' : i % 2 === 0 ? hi : grain;
        tctx.globalAlpha = i % 5 === 0 ? 0.26 : 0.22;
        tctx.fillRect(sx, sy, 1.4, 1.4);
      }
      tctx.globalAlpha = 1;
    } else if (terrain === 'path') {
      const mortar = shadeHex(baseCol, -28);
      const pebbleLight = shadeHex(baseCol, 16);
      const pebbleDark = shadeHex(baseCol, -52);
      tctx.fillStyle = mortar;
      tctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 760; i++) {
        const gx = hash2d(i, 17, v + 71) * S;
        const gy = hash2d(i, 18, v + 79) * S;
        const gr = 0.7 + hash2d(i, 19, v + 83) * 1.8;
        tctx.fillStyle = i % 3 === 0 ? pebbleLight : i % 3 === 1 ? pebbleDark : 'rgba(255,255,255,0.22)';
        tctx.globalAlpha = 0.18 + hash2d(i, 20, v + 89) * 0.18;
        tctx.beginPath();
        tctx.ellipse(gx, gy, gr, gr * 0.62, hash2d(i, 21, 3) * 3, 0, Math.PI * 2);
        tctx.fill();
      }
      tctx.globalAlpha = 1;
    } else if (terrain === 'flower') {
      tctx.fillStyle = '#3c2c1e';
      tctx.globalAlpha = 0.45;
      tctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 480; i++) {
        const lx = hash2d(i, 13, 3) * S;
        const ly = hash2d(i, 14, 7) * S;
        tctx.fillStyle = i % 3 === 0 ? '#2b5e28' : i % 3 === 1 ? '#3e7d34' : '#4f3a26';
        tctx.globalAlpha = 0.4;
        tctx.beginPath();
        tctx.ellipse(lx, ly, 3.2, 2, hash2d(i, 15, 2) * 3, 0, Math.PI * 2);
        tctx.fill();
      }
      tctx.globalAlpha = 1;
    } else if (terrain === 'rock') {
      for (let i = 0; i < 240; i++) {
        const rx = hash2d(i, 15, 19) * S;
        const ry = hash2d(i, 16, 23) * S;
        const rw = 6 + hash2d(i, 17, 29) * 14;
        const rh = 4 + hash2d(i, 18, 31) * 9;
        tctx.fillStyle = i % 2 === 0 ? shadeHex(baseCol, 20) : shadeHex(baseCol, -24);
        tctx.globalAlpha = 0.28;
        tctx.beginPath();
        tctx.moveTo(rx, ry);
        tctx.lineTo(rx + rw, ry + 2);
        tctx.lineTo(rx + rw * 0.7, ry + rh);
        tctx.closePath();
        tctx.fill();
      }
      tctx.globalAlpha = 1;
    } else if (terrain === 'water') {
      const hi = shadeHex(baseCol, 24);
      const lo = shadeHex(baseCol, -18);
      for (let i = 0; i < 46; i++) {
        const wx = hash2d(i, 81, v + 13) * S;
        const wy = hash2d(i, 82, v + 19) * S;
        const rx = 10 + hash2d(i, 83, v) * 20;
        const ry = rx * 0.45;
        tctx.strokeStyle = i % 2 === 0 ? hi : lo;
        tctx.lineWidth = 1.4;
        tctx.globalAlpha = 0.16;
        tctx.beginPath();
        tctx.ellipse(wx, wy, rx, ry, (hash2d(i, 84, v) - 0.5) * 0.5, 0, Math.PI * 2);
        tctx.stroke();
      }
      tctx.globalAlpha = 1;
    }

    const pat = ctx.createPattern(c, 'repeat');
    if (pat) {
      this.terrainPatterns.set(key, pat);
      this.applyTerrainPatternTransform(pat);
    }
    return pat;
  }

  getModernBuildingSprite(
    type: BuildingType,
    theme: BiomeTheme = 'parkland',
    rot = 0,
    style = 0,
    level = 1
  ): HTMLCanvasElement {
    return renderProceduralBuilding(type, theme, rot, style, level);
  }

  getModernPropSprite(prop: PropType, variant = 0): HTMLCanvasElement {
    const v = variant & 3;
    const key = `${prop}:${v}`;
    const cached = this.propSprites.get(key);
    if (cached) return cached;

    const c = document.createElement('canvas');
    c.width = PROP_W;
    c.height = PROP_H;
    const ctx = c.getContext('2d')!;
    const cx = PROP_W / 2;
    const gy = PROP_ANCHOR_Y;
    const rotatedBridge = prop.startsWith('bridge') && v > 0;

    const drawShadow = (rx: number, ry: number, ox = 10, oy = 4) => {
      const grad = ctx.createRadialGradient(cx + ox, gy + oy, rx * 0.15, cx + ox, gy + oy, rx);
      grad.addColorStop(0, 'rgba(8, 18, 12, 0.36)');
      grad.addColorStop(0.65, 'rgba(8, 18, 12, 0.18)');
      grad.addColorStop(1, 'rgba(8, 18, 12, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(cx + ox, gy + oy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    };

    const poly = (pts: Array<[number, number]>, fill: string, stroke?: string, lw = 1) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lw;
        ctx.stroke();
      }
    };

    if (v > 0 && !PROP_INFO[prop].isTree && !prop.startsWith('bridge')) {
      const base = this.getModernPropSprite(prop, 0);
      if (v !== 2) {
        ctx.save();
        ctx.translate(PROP_W, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(base, 0, 0);
        ctx.restore();
      } else {
        ctx.drawImage(base, 0, 0);
      }
      this.propSprites.set(key, c);
      return c;
    }

    if (rotatedBridge) {
      const base = this.getModernPropSprite(prop, 0);
      const mats: Array<[number, number, number, number]> = [
        [1, 0, 0, 1],
        [-1, 0.5, -1, -0.5],
        [-1, -0.5, 1, -0.5],
        [1, -0.5, 1, 0.5],
      ];
      const m = mats[v];
      ctx.save();
      ctx.translate(cx, gy);
      ctx.transform(m[0], m[1], m[2], m[3], 0, 0);
      ctx.translate(-cx, -gy);
      ctx.drawImage(base, 0, 0);
      ctx.restore();
      this.propSprites.set(key, c);
      return c;
    }

    if (prop === 'bench') {
      drawShadow(26, 12, 6, 4);
      ctx.strokeStyle = '#252c28';
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      for (const [lx, ly] of [
        [-14, -4],
        [12, 9],
      ]) {
        ctx.beginPath();
        ctx.moveTo(cx + lx - 5, gy + ly + 2);
        ctx.lineTo(cx + lx - 5, gy + ly - 11);
        ctx.lineTo(cx + lx + 4, gy + ly - 15);
        ctx.moveTo(cx + lx + 5, gy + ly - 2);
        ctx.lineTo(cx + lx + 5, gy + ly - 14);
        ctx.stroke();
      }
      for (let i = 0; i < 3; i++) {
        const ox = i * 3;
        const oy = -i * 1.5;
        poly(
          [
            [cx - 18 + ox, gy - 12 + oy],
            [cx + 12 + ox, gy + 3 + oy],
            [cx + 15 + ox, gy + 1 + oy],
            [cx - 15 + ox, gy - 14 + oy],
          ],
          i === 0 ? '#b87642' : '#9e6232',
          '#5e3819',
          0.7
        );
      }
      for (let i = 0; i < 3; i++) {
        const oy = i * 4.5;
        poly(
          [
            [cx - 12, gy - 17 - oy],
            [cx + 18, gy - 2 - oy],
            [cx + 18, gy - 5 - oy],
            [cx - 12, gy - 20 - oy],
          ],
          i === 2 ? '#c7854e' : '#a86938',
          '#5e3819',
          0.7
        );
      }
      this.propSprites.set(key, c);
      return c;
    }

    if (prop === 'bridge_walk') {
      drawShadow(48, 18, 3, 5);
      const by = gy - 9;
      poly(
        [
          [cx - 54, by + 1],
          [cx + 40, by - 11],
          [cx + 52, by - 4],
          [cx - 42, by + 8],
        ],
        '#b9874f',
        '#5b3a1e',
        1.1
      );
      poly(
        [
          [cx - 54, by + 1],
          [cx - 42, by + 8],
          [cx - 42, by + 13],
          [cx - 54, by + 6],
        ],
        '#7d512d',
        '#4e341e',
        0.8
      );
      poly(
        [
          [cx + 40, by - 11],
          [cx + 52, by - 4],
          [cx + 52, by + 1],
          [cx + 40, by - 6],
        ],
        '#946034',
        '#4e341e',
        0.8
      );
      ctx.strokeStyle = 'rgba(68, 42, 20, 0.65)';
      ctx.lineWidth = 1.1;
      for (let i = 0; i < 8; i++) {
        const t = i / 7;
        const px = cx - 50 + 92 * t;
        const py = by + 2 - 9 * t;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px - 12, py + 8);
        ctx.stroke();
      }
      ctx.strokeStyle = '#d8b27b';
      ctx.lineWidth = 2.2;
      for (const pxOff of [-44, -15, 15, 44]) {
        const py = by - 8 - (pxOff / 100) * 8;
        ctx.beginPath();
        ctx.moveTo(cx + pxOff, py - 10);
        ctx.lineTo(cx + pxOff, py + 2);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(235, 206, 145, 0.9)';
      ctx.lineWidth = 1.3;
      for (const ro of [-19, -10]) {
        ctx.beginPath();
        ctx.moveTo(cx - 50, by + ro);
        ctx.lineTo(cx + 40, by + ro - 12);
        ctx.stroke();
      }
      this.propSprites.set(key, c);
      return c;
    }

    if (prop.startsWith('bridge')) {
      const pal =
        prop === 'bridge_wood'
          ? { a: '#8b5a32', b: '#c98d52', c: '#e0b47c', d: '#7e512d', e: '#5b3a1e' }
          : prop === 'bridge_rope'
          ? { a: '#6f4a28', b: '#ad7c4b', c: '#d0a36b', d: '#82552f', e: '#4e341e' }
          : { a: '#8b806e', b: '#cfc2a8', c: '#dfd3ba', d: '#7d7261', e: '#5c5243' };

      drawShadow(54, 24, 4, 8);
      ctx.fillStyle = pal.a;
      ctx.beginPath();
      ctx.moveTo(cx - 46, gy - 2);
      ctx.quadraticCurveTo(cx - 4, gy - 38, cx + 38, gy - 16);
      ctx.lineTo(cx + 38, gy - 6);
      ctx.quadraticCurveTo(cx - 4, gy - 26, cx - 46, gy + 8);
      ctx.closePath();
      ctx.fill();

      const deckG = ctx.createLinearGradient(cx - 48, gy - 16, cx + 48, gy + 14);
      deckG.addColorStop(0, pal.b);
      deckG.addColorStop(0.5, pal.c);
      deckG.addColorStop(1, pal.d);
      ctx.fillStyle = deckG;
      ctx.beginPath();
      ctx.moveTo(cx - 48, gy + 2);
      ctx.quadraticCurveTo(cx - 6, gy - 30, cx + 38, gy - 10);
      ctx.lineTo(cx + 50, gy + 6);
      ctx.quadraticCurveTo(cx + 4, gy - 14, cx - 36, gy + 18);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = pal.d;
      ctx.beginPath();
      ctx.moveTo(cx - 36, gy + 18);
      ctx.quadraticCurveTo(cx + 4, gy - 14, cx + 50, gy + 6);
      ctx.lineTo(cx + 50, gy + 18);
      ctx.quadraticCurveTo(cx + 6, gy - 2, cx - 36, gy + 26);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = pal.c;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(cx - 36, gy + 12);
      ctx.quadraticCurveTo(cx + 4, gy - 20, cx + 50, gy);
      ctx.stroke();
      ctx.strokeStyle = pal.e;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(65,55,42,0.45)';
      ctx.lineWidth = 1.2;
      for (let i = 1; i < 8; i++) {
        const t = i / 8;
        const px = cx - 36 + 86 * t;
        const py = gy + 12 - Math.sin(t * Math.PI) * 18 - 12 * t;
        ctx.beginPath();
        ctx.moveTo(px, py - 2);
        ctx.lineTo(px, py + 8);
        ctx.stroke();
      }
      this.propSprites.set(key, c);
      return c;
    }

    if (prop === 'windmill') {
      drawShadow(44, 20, 14, 5);
      const baseG = ctx.createLinearGradient(cx - 30, gy, cx + 30, gy);
      baseG.addColorStop(0, '#a69e8e');
      baseG.addColorStop(0.55, '#8c8475');
      baseG.addColorStop(1, '#635d52');
      ctx.fillStyle = baseG;
      ctx.beginPath();
      ctx.ellipse(cx, gy + 2, 28, 13, 0, 0, Math.PI * 2);
      ctx.fill();

      const bodyG = ctx.createLinearGradient(cx - 26, gy - 50, cx + 26, gy - 50);
      bodyG.addColorStop(0, '#eee2c8');
      bodyG.addColorStop(0.45, '#d9c6a3');
      bodyG.addColorStop(0.85, '#b09a76');
      bodyG.addColorStop(1, '#8c7858');
      ctx.fillStyle = bodyG;
      ctx.beginPath();
      ctx.moveTo(cx - 26, gy + 2);
      ctx.lineTo(cx - 15, gy - 92);
      ctx.lineTo(cx + 15, gy - 92);
      ctx.lineTo(cx + 26, gy + 2);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(92, 72, 48, 0.25)';
      ctx.lineWidth = 1;
      for (let y = 14; y < 86; y += 12) {
        const w = 26 - (y / 92) * 11;
        ctx.beginPath();
        ctx.ellipse(cx, gy - y, w, w * 0.28, 0, 0, Math.PI);
        ctx.stroke();
      }

      ctx.fillStyle = '#785231';
      ctx.beginPath();
      ctx.ellipse(cx, gy - 40, 26, 10, 0, 0, Math.PI);
      ctx.lineTo(cx - 26, gy - 45);
      ctx.ellipse(cx, gy - 45, 26, 10, 0, Math.PI, 0, true);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#52361d';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(cx, gy - 49, 25, 9.5, 0, 0.1, Math.PI - 0.1);
      ctx.stroke();

      ctx.fillStyle = '#3d2718';
      ctx.beginPath();
      ctx.roundRect(cx - 6, gy - 22, 12, 23, [6, 6, 0, 0]);
      ctx.fill();
      ctx.strokeStyle = '#b59a74';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.fillStyle = '#2d3f4a';
      ctx.fillRect(cx - 4, gy - 68, 8, 11);
      ctx.strokeStyle = '#f2ead8';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(cx - 4, gy - 68, 8, 11);

      const capG = ctx.createLinearGradient(cx - 18, gy - 102, cx + 18, gy - 102);
      capG.addColorStop(0, '#9c5136');
      capG.addColorStop(0.6, '#7a3b24');
      capG.addColorStop(1, '#4f2414');
      ctx.fillStyle = capG;
      ctx.beginPath();
      ctx.moveTo(cx - 18, gy - 90);
      ctx.quadraticCurveTo(cx - 18, gy - 114, cx, gy - 118);
      ctx.quadraticCurveTo(cx + 18, gy - 114, cx + 18, gy - 90);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#3d281a';
      ctx.beginPath();
      ctx.arc(cx, gy - 96, 4.5, 0, Math.PI * 2);
      ctx.fill();

      this.propSprites.set(key, c);
      return c;
    }

    if (prop === 'lighthouse') {
      drawShadow(40, 18, 16, 5);
      ctx.fillStyle = '#737670';
      ctx.beginPath();
      ctx.ellipse(cx, gy + 3, 27, 12, 0, 0, Math.PI * 2);
      ctx.fill();

      const towG = ctx.createLinearGradient(cx - 22, gy - 60, cx + 22, gy - 60);
      towG.addColorStop(0, '#ffffff');
      towG.addColorStop(0.55, '#ece7da');
      towG.addColorStop(1, '#b5afa0');
      ctx.fillStyle = towG;
      ctx.beginPath();
      ctx.moveTo(cx - 22, gy + 2);
      ctx.lineTo(cx - 11, gy - 108);
      ctx.lineTo(cx + 11, gy - 108);
      ctx.lineTo(cx + 22, gy + 2);
      ctx.closePath();
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx - 22, gy + 2);
      ctx.lineTo(cx - 11, gy - 108);
      ctx.lineTo(cx + 11, gy - 108);
      ctx.lineTo(cx + 22, gy + 2);
      ctx.closePath();
      ctx.clip();
      const redG = ctx.createLinearGradient(cx - 20, 0, cx + 20, 0);
      redG.addColorStop(0, '#e34b46');
      redG.addColorStop(0.6, '#c23430');
      redG.addColorStop(1, '#851e1b');
      ctx.fillStyle = redG;
      ctx.fillRect(cx - 24, gy - 46, 48, 19);
      ctx.fillRect(cx - 24, gy - 84, 48, 17);
      ctx.restore();

      ctx.fillStyle = '#243038';
      ctx.beginPath();
      ctx.roundRect(cx - 5, gy - 17, 10, 18, [5, 5, 0, 0]);
      ctx.fill();
      ctx.fillRect(cx - 2.5, gy - 62, 5, 8);
      ctx.fillRect(cx - 2, gy - 96, 4, 7);

      ctx.fillStyle = '#242d33';
      ctx.beginPath();
      ctx.ellipse(cx, gy - 108, 16, 6.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#181f24';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.ellipse(cx, gy - 113, 16, 6.5, 0, 0, Math.PI * 2);
      ctx.stroke();

      const lanG = ctx.createRadialGradient(cx, gy - 120, 2, cx, gy - 120, 12);
      lanG.addColorStop(0, '#fff9c4');
      lanG.addColorStop(0.6, '#ffd859');
      lanG.addColorStop(1, '#c98a1c');
      ctx.fillStyle = lanG;
      ctx.fillRect(cx - 9, gy - 127, 18, 17);
      ctx.strokeStyle = '#242d33';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(cx - 9, gy - 127, 18, 17);
      ctx.beginPath();
      ctx.moveTo(cx - 3, gy - 127);
      ctx.lineTo(cx - 3, gy - 110);
      ctx.moveTo(cx + 3, gy - 127);
      ctx.lineTo(cx + 3, gy - 110);
      ctx.stroke();

      ctx.fillStyle = '#b82e2a';
      ctx.beginPath();
      ctx.moveTo(cx - 13, gy - 127);
      ctx.lineTo(cx, gy - 143);
      ctx.lineTo(cx + 13, gy - 127);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#f2d16b';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(cx, gy - 143);
      ctx.lineTo(cx, gy - 151);
      ctx.stroke();

      this.propSprites.set(key, c);
      return c;
    }

    if (prop === 'pagoda') {
      drawShadow(46, 22, 10, 6);
      poly([[cx, gy + 14], [cx - 30, gy - 1], [cx, gy - 16], [cx + 30, gy - 1]], '#968e80', '#635d52', 1);
      for (let tier = 0; tier < 3; tier++) {
        const ty = gy - 4 - tier * 36;
        const w = 24 - tier * 4.5;
        const h = 23 - tier * 2;
        poly([[cx - w, ty - w * 0.5], [cx, ty], [cx, ty - h], [cx - w, ty - w * 0.5 - h]], '#efe5cd');
        poly([[cx, ty], [cx + w, ty - w * 0.5], [cx + w, ty - w * 0.5 - h], [cx, ty - h]], '#d4c7ab');
        ctx.strokeStyle = '#b82e28';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(cx - w, ty - w * 0.5);
        ctx.lineTo(cx - w, ty - w * 0.5 - h);
        ctx.moveTo(cx, ty);
        ctx.lineTo(cx, ty - h);
        ctx.moveTo(cx + w, ty - w * 0.5);
        ctx.lineTo(cx + w, ty - w * 0.5 - h);
        ctx.stroke();

        const rw = w + 14;
        const ry = ty - h + 3;
        ctx.fillStyle = '#303b45';
        ctx.beginPath();
        ctx.moveTo(cx - rw, ry - rw * 0.34 - 5);
        ctx.quadraticCurveTo(cx - rw * 0.5, ry + 4, cx, ry + 8);
        ctx.quadraticCurveTo(cx + rw * 0.5, ry + 4, cx + rw, ry - rw * 0.34 - 5);
        ctx.quadraticCurveTo(cx + rw * 0.45, ry - 12, cx, ry - 22);
        ctx.quadraticCurveTo(cx - rw * 0.45, ry - 12, cx - rw, ry - rw * 0.34 - 5);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#c99b42';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      ctx.strokeStyle = '#e6bd53';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(cx, gy - 128);
      ctx.lineTo(cx, gy - 148);
      ctx.stroke();
      ctx.fillStyle = '#ffe285';
      ctx.beginPath();
      ctx.arc(cx, gy - 149, 2.8, 0, Math.PI * 2);
      ctx.fill();

      this.propSprites.set(key, c);
      return c;
    }

    if (prop === 'barn') {
      drawShadow(52, 24, 12, 6);
      poly([[cx - 34, gy - 6], [cx + 2, gy + 12], [cx + 2, gy - 26], [cx - 34, gy - 44]], '#b8382e');
      poly([[cx + 2, gy + 12], [cx + 34, gy - 4], [cx + 34, gy - 42], [cx + 2, gy - 26]], '#8f2922');
      poly([[cx + 2, gy - 26], [cx + 34, gy - 42], [cx + 28, gy - 62], [cx + 18, gy - 70], [cx + 8, gy - 52]], '#962c24');
      ctx.strokeStyle = 'rgba(50, 12, 8, 0.25)';
      ctx.lineWidth = 1;
      for (let i = 1; i < 8; i++) {
        const t = i / 8;
        const bx = cx - 34 + 36 * t;
        const by = gy - 6 + 18 * t;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx, by - 38);
        ctx.stroke();
      }
      poly([[cx - 38, gy - 44], [cx + 2, gy - 24], [cx + 8, gy - 52], [cx - 30, gy - 70]], '#574942', '#382e29', 1);
      poly([[cx - 30, gy - 70], [cx + 8, gy - 52], [cx + 18, gy - 70], [cx - 18, gy - 88]], '#6e5d54', '#382e29', 1);

      poly([[cx + 10, gy + 8], [cx + 26, gy], [cx + 26, gy - 22], [cx + 10, gy - 14]], '#75211b', '#f5efe0', 1.8);
      ctx.strokeStyle = '#f5efe0';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(cx + 10, gy + 8);
      ctx.lineTo(cx + 26, gy - 22);
      ctx.moveTo(cx + 26, gy);
      ctx.lineTo(cx + 10, gy - 14);
      ctx.stroke();

      poly([[cx - 10, gy - 76], [cx - 2, gy - 72], [cx - 2, gy - 82], [cx - 10, gy - 86]], '#f2ebd9');
      poly([[cx - 2, gy - 72], [cx + 6, gy - 76], [cx + 6, gy - 86], [cx - 2, gy - 82]], '#d6ceba');
      poly([[cx - 12, gy - 86], [cx - 2, gy - 81], [cx + 8, gy - 86], [cx - 2, gy - 95]], '#574942');

      this.propSprites.set(key, c);
      return c;
    }

    if (prop === 'tree_cactus') {
      drawShadow(24, 10, 12, 4);
      const drawSeg = (x: number, y: number, w: number, h: number, r: number) => {
        const grad = ctx.createLinearGradient(x, y, x + w, y);
        grad.addColorStop(0, '#59a863');
        grad.addColorStop(0.45, '#377d42');
        grad.addColorStop(1, '#205229');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, r);
        ctx.fill();
        ctx.strokeStyle = 'rgba(20, 56, 26, 0.38)';
        ctx.lineWidth = 1.1;
        for (let rx = x + 4; rx < x + w - 2; rx += 4) {
          ctx.beginPath();
          ctx.moveTo(rx, y + 3);
          ctx.lineTo(rx, y + h - 3);
          ctx.stroke();
        }
      };
      drawSeg(cx - 28, gy - 62, 22, 12, 6);
      drawSeg(cx - 28, gy - 86, 12, 34, 6);
      drawSeg(cx + 6, gy - 48, 22, 12, 6);
      drawSeg(cx + 16, gy - 74, 12, 36, 6);
      drawSeg(cx - 9, gy - 98, 18, 101, 9);
      for (const [fx, fy] of [
        [cx, gy - 98],
        [cx - 22, gy - 86],
        [cx + 22, gy - 74],
      ]) {
        ctx.fillStyle = '#ffe066';
        ctx.beginPath();
        ctx.arc(fx, fy, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ff6b6b';
        ctx.beginPath();
        ctx.arc(fx, fy, 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
      this.propSprites.set(key, c);
      return c;
    }

    if (prop === 'tree_palm') {
      drawShadow(44, 18, 18, 5);
      const lean = v === 0 ? 12 : -10;
      const topX = cx + lean;
      const topY = gy - 118;
      const segs = 16;
      for (let i = 0; i < segs; i++) {
        const t0 = i / segs;
        const t1 = (i + 1) / segs;
        const pt = (t: number) => ({
          x: (1 - t) * (1 - t) * (cx - 2) + 2 * (1 - t) * t * (cx - lean * 0.8) + t * t * topX,
          y: (1 - t) * (1 - t) * (gy + 2) + 2 * (1 - t) * t * (gy - 58) + t * t * topY,
        });
        const p0 = pt(t0);
        const p1 = pt(t1);
        const w0 = 7.5 - t0 * 3.8;
        const w1 = 7.5 - t1 * 3.8;
        ctx.fillStyle = i % 2 === 0 ? '#8c6540' : '#735030';
        ctx.beginPath();
        ctx.moveTo(p0.x - w0, p0.y);
        ctx.lineTo(p1.x - w1, p1.y);
        ctx.lineTo(p1.x + w1, p1.y);
        ctx.lineTo(p0.x + w0, p0.y);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#b58a5e';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(p0.x - w0 + 1, p0.y);
        ctx.lineTo(p1.x - w1 + 1, p1.y);
        ctx.stroke();
      }
      for (const [ox, oy] of [
        [-4, 5],
        [4, 4],
        [0, 8],
      ]) {
        ctx.fillStyle = '#4a3019';
        ctx.beginPath();
        ctx.arc(topX + ox, topY + oy, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#734d2c';
        ctx.beginPath();
        ctx.arc(topX + ox - 1.2, topY + oy - 1.2, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      const frondCount = 9;
      for (let f = 0; f < frondCount; f++) {
        const ang = (f / frondCount) * Math.PI * 2 + v * 0.28 + 0.15;
        const reach = 46 + (f % 3) * 8;
        const midX = topX + Math.cos(ang) * reach * 0.55;
        const midY = topY + Math.sin(ang) * reach * 0.25 - 24;
        const endX = topX + Math.cos(ang) * reach;
        const endY = topY + Math.sin(ang) * reach * 0.45 + 16;
        const colDark = f % 3 === 0 ? '#277333' : f % 3 === 1 ? '#369442' : '#4db856';
        const colLight = f % 3 === 0 ? '#3f964b' : '#6fd468';

        for (let k = 2; k <= 14; k++) {
          const t = k / 15;
          const fx = (1 - t) * (1 - t) * topX + 2 * (1 - t) * t * midX + t * t * endX;
          const fy = (1 - t) * (1 - t) * topY + 2 * (1 - t) * t * midY + t * t * endY;
          const leafLen = Math.sin(t * Math.PI) * 14 + 4;
          const drop = 7 + t * 8;
          ctx.strokeStyle = t > 0.6 ? colLight : colDark;
          ctx.lineWidth = 2.1;
          ctx.beginPath();
          ctx.moveTo(fx, fy);
          ctx.lineTo(fx + Math.cos(ang + 1.1) * leafLen * 0.6, fy + drop);
          ctx.moveTo(fx, fy);
          ctx.lineTo(fx + Math.cos(ang - 1.1) * leafLen * 0.6, fy + drop);
          ctx.stroke();
        }
        ctx.strokeStyle = '#6eb854';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(topX, topY);
        ctx.quadraticCurveTo(midX, midY, endX, endY);
        ctx.stroke();
      }
      this.propSprites.set(key, c);
      return c;
    }

    if (prop === 'tree_pine' || prop === 'tree_scots' || prop === 'tree_cypress') {
      drawShadow(prop === 'tree_cypress' ? 24 : 38, prop === 'tree_cypress' ? 11 : 17, 14, 5);
      if (prop === 'tree_scots') {
        ctx.strokeStyle = '#73442a';
        ctx.lineWidth = 9;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx, gy + 2);
        ctx.quadraticCurveTo(cx - 6, gy - 46, cx + 2, gy - 96);
        ctx.stroke();
        ctx.strokeStyle = '#9c6340';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx - 3, gy);
        ctx.quadraticCurveTo(cx - 8, gy - 46, cx - 1, gy - 94);
        ctx.stroke();

        const cols = ['#1d452c', '#295e3c', '#3b7d50', '#549e67'];
        const clouds: Array<[number, number, number, number]> = [
          [cx - 22, gy - 82, 24, 11],
          [cx + 20, gy - 88, 22, 10],
          [cx - 8, gy - 104, 30, 13],
          [cx + 12, gy - 110, 26, 12],
          [cx, gy - 120, 24, 11],
        ];
        for (const [px, py, rx, ry] of clouds) {
          for (let i = 0; i < 14; i++) {
            const ox = (hash2d(i, Math.round(px), v) - 0.5) * rx * 1.4;
            const oy = (hash2d(i, Math.round(py), v + 3) - 0.5) * ry * 1.2;
            const r = 6 + hash2d(i, 7, v) * 6;
            const shade = oy > 2 ? 0 : ox < -4 ? 3 : oy < -2 ? 2 : 1;
            ctx.fillStyle = cols[shade];
            ctx.beginPath();
            ctx.arc(px + ox, py + oy, r, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        this.propSprites.set(key, c);
        return c;
      }

      ctx.fillStyle = '#52341e';
      ctx.fillRect(cx - 6, gy - 26, 12, 29);
      ctx.fillStyle = '#785032';
      ctx.fillRect(cx - 5, gy - 25, 4, 27);

      const isCypress = prop === 'tree_cypress';
      const cols = isCypress
        ? ['#183b24', '#245435', '#347349', '#499460']
        : ['#15381f', '#1f522d', '#2e703f', '#459457'];
      const tiers = isCypress ? 7 : 5;
      for (let t = 0; t < tiers; t++) {
        const ty = gy - 22 - t * (isCypress ? 16 : 22);
        const tw = isCypress ? 18 - t * 1.9 : 38 - t * 6.5;
        const puffs = isCypress ? 7 : 11;
        for (let p = 0; p < puffs; p++) {
          const u = p / (puffs - 1) - 0.5;
          const px = cx + u * tw * 1.9;
          const py = ty + Math.abs(u) * (isCypress ? 4 : 11) - (1 - Math.abs(u) * 2) * 8;
          const pr = (isCypress ? 8 : 11) - t * 0.7;
          ctx.fillStyle = cols[0];
          ctx.beginPath();
          ctx.arc(px + 1.5, py + 3.5, pr, 0, Math.PI * 2);
          ctx.fill();
          const ci = u < -0.1 ? 3 : u < 0.2 ? 2 : 1;
          ctx.fillStyle = cols[ci];
          ctx.beginPath();
          ctx.arc(px, py, pr * 0.92, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.fillStyle = cols[3];
      ctx.beginPath();
      ctx.moveTo(cx - 5, gy - 22 - tiers * (isCypress ? 16 : 22) + 8);
      ctx.lineTo(cx, gy - 22 - tiers * (isCypress ? 16 : 22) - 14);
      ctx.lineTo(cx + 5, gy - 22 - tiers * (isCypress ? 16 : 22) + 8);
      ctx.closePath();
      ctx.fill();

      this.propSprites.set(key, c);
      return c;
    }

    if (prop === 'tree_joshua') {
      drawShadow(32, 14, 12, 4);
      ctx.strokeStyle = '#634d36';
      ctx.lineCap = 'round';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(cx, gy + 2);
      ctx.lineTo(cx - 2, gy - 54);
      ctx.stroke();

      const arms: Array<[number, number, number, number]> = [
        [cx - 2, gy - 46, cx - 26, gy - 76],
        [cx - 2, gy - 54, cx + 24, gy - 80],
        [cx - 2, gy - 54, cx - 6, gy - 94],
        [cx + 12, gy - 68, cx + 30, gy - 62],
      ];
      ctx.lineWidth = 5.5;
      for (const [x0, y0, x1, y1] of arms) {
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo((x0 + x1) * 0.5, y0 - 8, x1, y1);
        ctx.stroke();
        for (let i = 0; i < 14; i++) {
          const ang = (i / 14) * Math.PI * 2;
          const len = 10 + (i % 2) * 4;
          ctx.strokeStyle = i % 3 === 0 ? '#87ab5c' : i % 3 === 1 ? '#5e7d3c' : '#3d5724';
          ctx.lineWidth = 2.1;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x1 + Math.cos(ang) * len, y1 + Math.sin(ang) * len * 0.8);
          ctx.stroke();
        }
        ctx.strokeStyle = '#634d36';
        ctx.lineWidth = 5.5;
      }
      this.propSprites.set(key, c);
      return c;
    }

    if (prop === 'tree_willow') {
      drawShadow(46, 20, 14, 5);
      const trG = ctx.createLinearGradient(cx - 10, gy, cx + 10, gy);
      trG.addColorStop(0, '#856241');
      trG.addColorStop(0.55, '#5e4228');
      trG.addColorStop(1, '#3b2817');
      ctx.fillStyle = trG;
      ctx.beginPath();
      ctx.moveTo(cx - 13, gy + 4);
      ctx.quadraticCurveTo(cx - 7, gy - 22, cx - 6, gy - 56);
      ctx.lineTo(cx + 6, gy - 56);
      ctx.quadraticCurveTo(cx + 8, gy - 22, cx + 14, gy + 4);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#2d521e';
      ctx.beginPath();
      ctx.ellipse(cx, gy - 76, 40, 32, 0, 0, Math.PI * 2);
      ctx.fill();

      const cols = ['#3c6e26', '#548f36', '#72b349', '#99d663'];
      for (let i = 0; i < 46; i++) {
        const u = (i / 45) * 2 - 1;
        const sx = cx + u * 40 + (hash2d(i, 1, v) - 0.5) * 6;
        const sy = gy - 94 + Math.abs(u) * 16 - hash2d(i, 2, v) * 18;
        const len = 44 + hash2d(i, 3, v) * 34;
        const ci = u < -0.15 ? (i % 2 === 0 ? 3 : 2) : u < 0.35 ? 2 : i % 2 === 0 ? 1 : 0;
        ctx.strokeStyle = cols[ci];
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(sx + u * 7, sy + len * 0.55, sx + u * 3, sy + len);
        ctx.stroke();
      }
      for (let i = 0; i < 16; i++) {
        const px = cx - 26 + hash2d(i, 9, v) * 44;
        const py = gy - 108 + hash2d(i, 10, v) * 20;
        ctx.fillStyle = i % 2 === 0 ? '#99d663' : '#72b349';
        ctx.beginPath();
        ctx.arc(px, py, 7 + hash2d(i, 11, v) * 6, 0, Math.PI * 2);
        ctx.fill();
      }
      this.propSprites.set(key, c);
      return c;
    }

    // Broadleaf Maple (Green & Autumn Red)
    drawShadow(46, 20, 14, 5);
    const trunkG = ctx.createLinearGradient(cx - 10, gy, cx + 10, gy);
    trunkG.addColorStop(0, '#8c623d');
    trunkG.addColorStop(0.5, '#634227');
    trunkG.addColorStop(1, '#3d2716');
    ctx.fillStyle = trunkG;
    ctx.beginPath();
    ctx.moveTo(cx - 13, gy + 4);
    ctx.quadraticCurveTo(cx - 7, gy - 14, cx - 6, gy - 52);
    ctx.lineTo(cx + 6, gy - 52);
    ctx.quadraticCurveTo(cx + 8, gy - 14, cx + 14, gy + 4);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#573a22';
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 2, gy - 46);
    ctx.lineTo(cx - 18, gy - 68);
    ctx.moveTo(cx + 2, gy - 48);
    ctx.lineTo(cx + 18, gy - 66);
    ctx.stroke();

    const isRed = prop === 'tree_maple_red';
    const pal = isRed
      ? ['#6b1d12', '#9e2e1a', '#cc4822', '#eb7328', '#ffad42']
      : ['#133d1b', '#1e5928', '#2e7d38', '#46a34c', '#72cc66'];

    if (isRed) {
      for (let i = 0; i < 14; i++) {
        const lx = cx + (hash2d(i, 71, v) - 0.5) * 62;
        const ly = gy + 2 + (hash2d(i, 72, v) - 0.5) * 18;
        ctx.fillStyle = i % 2 === 0 ? '#eb7328' : '#cc4822';
        ctx.beginPath();
        ctx.ellipse(lx, ly, 2.5, 1.3, hash2d(i, 73, v) * 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const canY = gy - 82;
    const blobs = 54;
    for (let i = 0; i < blobs; i++) {
      const ang = hash2d(i, 1, v + 5) * Math.PI * 2;
      const rad = Math.pow(hash2d(i, 2, v + 9), 0.65) * 38;
      const bx = cx + Math.cos(ang) * rad;
      const by = canY + Math.sin(ang) * rad * 0.72 - (i / blobs) * 18;
      const br = 10 + hash2d(i, 3, v + 13) * 10;
      const light = (cx - bx) * 0.015 + (canY - by) * 0.018 + (i / blobs) * 0.7;
      const ci = light < 0.05 ? 0 : light < 0.35 ? 1 : light < 0.68 ? 2 : light < 0.98 ? 3 : 4;
      ctx.fillStyle = pal[ci];
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 24; i++) {
      const lx = cx - 32 + hash2d(i, 21, v) * 48;
      const ly = canY - 36 + hash2d(i, 22, v) * 38;
      ctx.fillStyle = i % 3 === 0 ? pal[4] : pal[3];
      ctx.beginPath();
      ctx.ellipse(lx, ly, 3.8, 2.5, hash2d(i, 23, v) * 3, 0, Math.PI * 2);
      ctx.fill();
    }

    this.propSprites.set(key, c);
    return c;
  }

  getToolThumbnailUrl(toolId: ToolId, theme: BiomeTheme, rot = 0, style = 0): string {
    const propRot = toolId.startsWith('prop_') ? rot : 0;
    const key = `${theme}:${toolId}:${toolId.startsWith('bldg_') ? rot : propRot}:${style}`;
    const existing = this.toolThumbs.get(key);
    if (existing) return existing;

    const c = document.createElement('canvas');
    c.width = 72;
    c.height = 56;
    const ctx = c.getContext('2d')!;
    const cx = 36;
    const cy = 34;

    const drawIsoDiamond = (fill: string, cliffL: string, cliffR: string, elevOffset = 0) => {
      const y = cy + elevOffset;
      ctx.fillStyle = cliffL;
      ctx.beginPath();
      ctx.moveTo(cx - 24, y);
      ctx.lineTo(cx, y + 12);
      ctx.lineTo(cx, y + 12 + 6);
      ctx.lineTo(cx - 24, y + 6);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = cliffR;
      ctx.beginPath();
      ctx.moveTo(cx, y + 12);
      ctx.lineTo(cx + 24, y);
      ctx.lineTo(cx + 24, y + 6);
      ctx.lineTo(cx, y + 12 + 6);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(cx, y - 12);
      ctx.lineTo(cx + 24, y);
      ctx.lineTo(cx, y + 12);
      ctx.lineTo(cx - 24, y);
      ctx.closePath();
      ctx.fill();
    };

    const biome = BIOMES[theme];

    if (toolId.startsWith('terrain_')) {
      const terrain = toolId.replace('terrain_', '') as TerrainType;
      const col = biome[terrain][0];
      drawIsoDiamond(col, biome.cliffLeft, biome.cliffRight);
      if (terrain === 'sand') {
        ctx.fillStyle = shadeHex(col, -25);
        ctx.beginPath();
        ctx.ellipse(cx, cy, 12, 6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.ellipse(cx, cy + 1, 10, 4.5, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (terrain === 'flower') {
        for (const [fx, fy, fc] of [
          [-7, -1, '#ff6b8b'],
          [4, -3, '#ffd166'],
          [0, 3, '#c77dff'],
          [-3, -4, '#fff'],
        ] as const) {
          ctx.fillStyle = fc;
          ctx.beginPath();
          ctx.arc(cx + fx, cy + fy, 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (terrain === 'water') {
        ctx.strokeStyle = 'rgba(255,255,255,0.6)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(cx - 8, cy);
        ctx.quadraticCurveTo(cx, cy - 3, cx + 8, cy);
        ctx.stroke();
      }
    } else if (toolId === 'hole_tee') {
      drawIsoDiamond(biome.green[0], biome.cliffLeft, biome.cliffRight);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, cy - 22);
      ctx.stroke();
      ctx.fillStyle = '#e63946';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 22);
      ctx.lineTo(cx + 12, cy - 17);
      ctx.lineTo(cx, cy - 12);
      ctx.closePath();
      ctx.fill();
    } else if (toolId === 'hole_dogleg_l' || toolId === 'hole_dogleg_r') {
      drawIsoDiamond(biome.rough[0], biome.cliffLeft, biome.cliffRight);
      const s = toolId === 'hole_dogleg_l' ? -1 : 1;
      ctx.strokeStyle = '#78e05a';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - s * 6, cy + 7);
      ctx.quadraticCurveTo(cx + s * 14, cy, cx + s * 3, cy - 8);
      ctx.stroke();
      ctx.fillStyle = '#e63946';
      ctx.beginPath();
      ctx.arc(cx + s * 3, cy - 8, 3, 0, Math.PI * 2);
      ctx.fill();
    } else if (toolId === 'hole_island') {
      drawIsoDiamond(biome.water[0], biome.cliffLeft, biome.cliffRight);
      ctx.fillStyle = biome.green[0];
      ctx.beginPath();
      ctx.ellipse(cx, cy, 10, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, cy - 15);
      ctx.stroke();
      ctx.fillStyle = '#e63946';
      ctx.fillRect(cx, cy - 15, 7, 5);
    } else if (toolId === 'hole_split') {
      drawIsoDiamond(biome.rough[0], biome.cliffLeft, biome.cliffRight);
      ctx.strokeStyle = '#78e05a';
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, cy + 8);
      ctx.quadraticCurveTo(cx - 12, cy, cx, cy - 8);
      ctx.moveTo(cx, cy + 8);
      ctx.quadraticCurveTo(cx + 12, cy, cx, cy - 8);
      ctx.stroke();
      ctx.fillStyle = biome.sand[0];
      ctx.beginPath();
      ctx.ellipse(cx, cy, 4.5, 2.5, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (toolId === 'hole_delete') {
      drawIsoDiamond(biome.rough[0], biome.cliffLeft, biome.cliffRight);
      ctx.strokeStyle = '#ff5a5a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx - 9, cy - 11);
      ctx.lineTo(cx + 9, cy + 7);
      ctx.moveTo(cx + 9, cy - 11);
      ctx.lineTo(cx - 9, cy + 7);
      ctx.stroke();
    } else if (toolId.startsWith('sculpt_')) {
      const off = toolId === 'sculpt_raise' ? -5 : toolId === 'sculpt_lower' ? 5 : 0;
      drawIsoDiamond(biome.fairway[0], biome.cliffLeft, biome.cliffRight, off);
      ctx.fillStyle = '#ffe57f';
      ctx.font = 'bold 14px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(toolId === 'sculpt_raise' ? '▲' : toolId === 'sculpt_lower' ? '▼' : '▬', cx, 16);
    } else if (toolId.startsWith('prop_')) {
      const prop = toolId === 'prop_tree_auto' ? biome.defaultTree : (toolId.replace('prop_', '') as PropType);
      const sp = this.getModernPropSprite(prop, propRot);
      ctx.drawImage(sp, 10, 12, sp.width - 20, sp.height - 16, 10, 0, 52, 54);
    } else if (toolId.startsWith('bldg_')) {
      const btype = toolId.replace('bldg_', '') as BuildingType;
      const sp = this.getModernBuildingSprite(btype, theme, rot, style, 1);
      ctx.drawImage(sp, 40, 0, 280, 260, 6, 0, 60, 55);
    }

    const url = c.toDataURL();
    this.toolThumbs.set(key, url);
    return url;
  }
}

export const proceduralSprites = new ProceduralSpriteStore();
