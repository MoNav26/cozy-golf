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
      for (let i = 0; i < 38; i++) {
        const cx = hash2d(i, 41, v + 3) * S;
        const cy = hash2d(i, 42, v + 7) * S;
        const rad = 20 + hash2d(i, 43, v + 11) * 46;
        const mCol = i % 2 === 0 ? shadeHex(baseCol, 12) : shadeHex(baseCol, -12);
        const grad = tctx.createRadialGradient(cx, cy, 2, cx, cy, rad);
        grad.addColorStop(0, mCol);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        tctx.globalAlpha = terrain === 'green' ? 0.16 : 0.24;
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
      const light = shadeHex(baseCol, 18);
      const mid = shadeHex(baseCol, 9);
      const dark = shadeHex(baseCol, -16);
      // Soft roller-sheen bands + subtle cross-cut plaid sheen on greens
      tctx.globalAlpha = terrain === 'green' ? 0.1 : 0.12;
      for (let y = 0; y < S; y += 8) {
        tctx.fillStyle = (y / 8) % 2 === 0 ? '#ffffff' : '#08200d';
        tctx.fillRect(0, y, S, 3);
      }
      if (terrain === 'green') {
        tctx.globalAlpha = 0.055;
        for (let x = 0; x < S; x += 16) {
          tctx.fillStyle = (x / 16) % 2 === 0 ? '#ffffff' : '#0b2612';
          tctx.fillRect(x, 0, 8, S);
        }
      }
      const bladeCount = terrain === 'green' ? 1800 : 1500;
      for (let i = 0; i < bladeCount; i++) {
        const bx = hash2d(i, 1, v + 11) * S;
        const by = hash2d(i, 2, v + 17) * S;
        const bh = (terrain === 'green' ? 2.1 : 3.2) + hash2d(i, 4, v) * 1.4;
        const lean = (hash2d(i, 3, v + 23) - 0.5) * 1.8;
        tctx.strokeStyle = i % 4 === 0 ? light : i % 4 === 1 ? mid : dark;
        tctx.globalAlpha = terrain === 'green' ? 0.17 : 0.24;
        tctx.lineWidth = 1;
        tctx.beginPath();
        tctx.moveTo(bx, by);
        tctx.lineTo(bx + lean, by - bh);
        tctx.stroke();
        if (i % 19 === 0) {
          tctx.fillStyle = '#f5ffdc';
          tctx.globalAlpha = terrain === 'green' ? 0.24 : 0.16;
          tctx.fillRect(bx + lean, by - bh, 1.1, 1.1);
        }
      }
      tctx.globalAlpha = 1;
    } else if (terrain === 'rough' || terrain === 'deep_rough') {
      const dark = shadeHex(baseCol, -24);
      const shadow = shadeHex(baseCol, -36);
      const tip = shadeHex(baseCol, 20);
      const dryTip = theme === 'links' ? '#d4c372' : theme === 'desert' ? '#e5c188' : shadeHex(baseCol, 30);
      const tufts = terrain === 'deep_rough' ? 680 : 480;
      for (let i = 0; i < tufts; i++) {
        const bx = hash2d(i, 3, v + 31) * S;
        const by = hash2d(i, 4, v + 37) * S;
        const h = (terrain === 'deep_rough' ? 6.8 : 4.6) + hash2d(i, 5, v) * 3.8;
        tctx.fillStyle = shadow;
        tctx.globalAlpha = 0.26;
        tctx.beginPath();
        tctx.ellipse(bx, by + 1, 3.6, 1.6, 0, 0, Math.PI * 2);
        tctx.fill();
        tctx.lineWidth = 1.15;
        for (let k = -1; k <= 1; k++) {
          tctx.strokeStyle = k === 0 ? tip : i % 4 === 0 ? dryTip : dark;
          tctx.globalAlpha = terrain === 'deep_rough' ? 0.44 : 0.34;
          tctx.beginPath();
          tctx.moveTo(bx + k * 1.1, by);
          tctx.quadraticCurveTo(bx + k * 2.5, by - h * 0.58, bx + k * 3.8 + (hash2d(i, k + 9, 5) - 0.5) * 2.2, by - h);
          tctx.stroke();
        }
      }
      // Biome-specific micro ground flora & pebbles
      for (let i = 0; i < 68; i++) {
        const px = hash2d(i, 61, v + 5) * S;
        const py = hash2d(i, 62, v + 9) * S;
        tctx.globalAlpha = 0.38;
        if (theme === 'desert') {
          tctx.fillStyle = i % 3 === 0 ? '#a87c52' : i % 3 === 1 ? '#ebd0a4' : '#7d6245';
          tctx.beginPath();
          tctx.ellipse(px, py, 2.4, 1.4, hash2d(i, 63, 2) * 2, 0, Math.PI * 2);
          tctx.fill();
        } else if (theme === 'links') {
          tctx.fillStyle = i % 3 === 0 ? '#b27fd4' : i % 3 === 1 ? '#e2cb74' : '#7ea862';
          tctx.beginPath();
          tctx.arc(px, py, 1.4, 0, Math.PI * 2);
          tctx.fill();
        } else if (theme === 'tropical') {
          tctx.fillStyle = i % 4 === 0 ? '#fff3b0' : i % 3 === 0 ? '#ff7b9c' : '#58c963';
          tctx.beginPath();
          tctx.arc(px, py, 1.3, 0, Math.PI * 2);
          tctx.fill();
        } else {
          tctx.fillStyle = i % 5 === 0 ? '#fffbe6' : i % 3 === 0 ? '#ffe066' : '#c9eb86';
          tctx.beginPath();
          tctx.arc(px, py, 1.25, 0, Math.PI * 2);
          tctx.fill();
        }
      }
      tctx.globalAlpha = 1;
    } else if (terrain === 'sand') {
      const hi = shadeHex(baseCol, 24);
      const lo = shadeHex(baseCol, -24);
      const grain = shadeHex(baseCol, -36);
      for (let y = 4; y < S; y += 7) {
        tctx.strokeStyle = lo;
        tctx.globalAlpha = 0.28;
        tctx.lineWidth = 1.5;
        tctx.beginPath();
        tctx.moveTo(0, y);
        tctx.bezierCurveTo(S * 0.25, y + 3.2, S * 0.75, y - 3.2, S, y);
        tctx.stroke();
        tctx.strokeStyle = hi;
        tctx.globalAlpha = 0.34;
        tctx.lineWidth = 1.15;
        tctx.beginPath();
        tctx.moveTo(0, y - 1.5);
        tctx.bezierCurveTo(S * 0.25, y + 1.7, S * 0.75, y - 4.7, S, y - 1.5);
        tctx.stroke();
      }
      for (let i = 0; i < 1250; i++) {
        const sx = hash2d(i, 7, v + 53) * S;
        const sy = hash2d(i, 8, v + 59) * S;
        tctx.fillStyle = i % 7 === 0 ? '#ffffff' : i % 2 === 0 ? hi : grain;
        tctx.globalAlpha = i % 7 === 0 ? 0.32 : 0.24;
        tctx.fillRect(sx, sy, 1.4, 1.4);
      }
      tctx.globalAlpha = 1;
    } else if (terrain === 'path') {
      const mortar = shadeHex(baseCol, -34);
      const pebbleLight = shadeHex(baseCol, 18);
      const pebbleDark = shadeHex(baseCol, -46);
      tctx.fillStyle = mortar;
      tctx.fillRect(0, 0, S, S);
      // Flagstone cobble grid with staggered seamless courses
      const rows = 12;
      const rowH = S / rows;
      for (let r = 0; r < rows; r++) {
        const cols = 10;
        const colW = S / cols;
        const rowOff = (r & 1) * (colW * 0.5);
        for (let cIdx = -1; cIdx <= cols; cIdx++) {
          const sx = cIdx * colW + rowOff + (hash2d(cIdx + 4, r, 1) - 0.5) * 2.2;
          const sy = r * rowH + (hash2d(cIdx + 4, r, 2) - 0.5) * 1.4;
          const sw = colW - 2.6;
          const sh = rowH - 2.4;
          const tone = Math.round((hash2d(cIdx + 9, r, v + 3) - 0.5) * 24);
          tctx.fillStyle = shadeHex(baseCol, tone);
          tctx.globalAlpha = 0.92;
          tctx.beginPath();
          tctx.roundRect(sx + 1.2, sy + 1.1, sw, sh, 3.2);
          tctx.fill();
          tctx.strokeStyle = pebbleLight;
          tctx.globalAlpha = 0.35;
          tctx.lineWidth = 0.9;
          tctx.beginPath();
          tctx.moveTo(sx + 2.5, sy + sh);
          tctx.lineTo(sx + 2.5, sy + 2.2);
          tctx.lineTo(sx + sw, sy + 2.2);
          tctx.stroke();
        }
      }
      for (let i = 0; i < 650; i++) {
        const gx = hash2d(i, 17, v + 71) * S;
        const gy = hash2d(i, 18, v + 79) * S;
        const gr = 0.7 + hash2d(i, 19, v + 83) * 1.4;
        tctx.fillStyle = i % 3 === 0 ? pebbleLight : i % 3 === 1 ? pebbleDark : 'rgba(255,255,255,0.22)';
        tctx.globalAlpha = 0.22;
        tctx.beginPath();
        tctx.ellipse(gx, gy, gr, gr * 0.62, hash2d(i, 21, 3) * 3, 0, Math.PI * 2);
        tctx.fill();
      }
      tctx.globalAlpha = 1;
    } else if (terrain === 'flower') {
      tctx.fillStyle = '#38281b';
      tctx.globalAlpha = 0.52;
      tctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 620; i++) {
        const lx = hash2d(i, 13, 3) * S;
        const ly = hash2d(i, 14, 7) * S;
        tctx.fillStyle = i % 4 === 0 ? '#275c24' : i % 4 === 1 ? '#3c8033' : i % 4 === 2 ? '#59a648' : '#4a3521';
        tctx.globalAlpha = 0.48;
        tctx.beginPath();
        tctx.ellipse(lx, ly, 3.6, 2.2, hash2d(i, 15, 2) * 3, 0, Math.PI * 2);
        tctx.fill();
      }
      const petals = ['#ff5d8f', '#ffd166', '#ff9f43', '#c77dff', '#ffffff'];
      for (let i = 0; i < 95; i++) {
        const fx = hash2d(i, 31, v + 2) * S;
        const fy = hash2d(i, 32, v + 5) * S;
        tctx.globalAlpha = 0.72;
        tctx.fillStyle = petals[i % petals.length];
        tctx.beginPath();
        tctx.arc(fx, fy, 1.8, 0, Math.PI * 2);
        tctx.fill();
      }
      tctx.globalAlpha = 1;
    } else if (terrain === 'rock') {
      for (let i = 0; i < 320; i++) {
        const rx = hash2d(i, 15, 19) * S;
        const ry = hash2d(i, 16, 23) * S;
        const rw = 6 + hash2d(i, 17, 29) * 15;
        const rh = 4 + hash2d(i, 18, 31) * 10;
        tctx.fillStyle = i % 3 === 0 ? shadeHex(baseCol, 22) : i % 3 === 1 ? shadeHex(baseCol, -26) : '#576b4c';
        tctx.globalAlpha = i % 3 === 2 ? 0.16 : 0.32;
        tctx.beginPath();
        tctx.moveTo(rx, ry);
        tctx.lineTo(rx + rw, ry + 2);
        tctx.lineTo(rx + rw * 0.72, ry + rh);
        tctx.closePath();
        tctx.fill();
        if (i % 4 === 0) {
          tctx.strokeStyle = shadeHex(baseCol, 34);
          tctx.lineWidth = 0.8;
          tctx.beginPath();
          tctx.moveTo(rx, ry);
          tctx.lineTo(rx + rw, ry + 2);
          tctx.stroke();
        }
      }
      tctx.globalAlpha = 1;
    } else if (terrain === 'water') {
      const hi = shadeHex(baseCol, 28);
      const lo = shadeHex(baseCol, -22);
      for (let i = 0; i < 72; i++) {
        const wx = hash2d(i, 81, v + 13) * S;
        const wy = hash2d(i, 82, v + 19) * S;
        const rx = 10 + hash2d(i, 83, v) * 22;
        const ry = rx * 0.44;
        tctx.strokeStyle = i % 2 === 0 ? hi : lo;
        tctx.lineWidth = 1.4;
        tctx.globalAlpha = 0.2;
        tctx.beginPath();
        tctx.ellipse(wx, wy, rx, ry, (hash2d(i, 84, v) - 0.5) * 0.55, 0, Math.PI * 2);
        tctx.stroke();
        if (i % 6 === 0) {
          tctx.fillStyle = '#e8fcff';
          tctx.globalAlpha = 0.26;
          tctx.beginPath();
          tctx.arc(wx + rx * 0.35, wy - ry * 0.2, 1.3, 0, Math.PI * 2);
          tctx.fill();
        }
      }
      tctx.globalAlpha = 1;
    } else if (terrain === 'fescue') {
      const dark = shadeHex(baseCol, -28);
      const golden = '#d9c66a';
      const tip = '#efe08d';
      for (let i = 0; i < 620; i++) {
        const fx = hash2d(i, 41, v + 11) * S;
        const fy = hash2d(i, 42, v + 17) * S;
        const h = 6 + hash2d(i, 43, v) * 6;
        const lean = (hash2d(i, 44, v) - 0.35) * 4.5;
        tctx.strokeStyle = i % 4 === 0 ? tip : i % 2 === 0 ? golden : dark;
        tctx.lineWidth = 1.1;
        tctx.globalAlpha = i % 4 === 0 ? 0.5 : 0.38;
        tctx.beginPath();
        tctx.moveTo(fx, fy);
        tctx.quadraticCurveTo(fx + lean * 0.4, fy - h * 0.6, fx + lean, fy - h);
        tctx.stroke();
        if (i % 6 === 0) {
          tctx.fillStyle = tip;
          tctx.globalAlpha = 0.55;
          tctx.fillRect(fx + lean - 1, fy - h - 1, 2.2, 2.2);
        }
      }
      tctx.globalAlpha = 1;
    } else if (terrain === 'pine_straw') {
      const nA = shadeHex(baseCol, 22);
      const nB = shadeHex(baseCol, -22);
      const nC = '#c98842';
      for (let i = 0; i < 980; i++) {
        const px = hash2d(i, 51, v + 3) * S;
        const py = hash2d(i, 52, v + 7) * S;
        const ang = hash2d(i, 53, v) * Math.PI * 2;
        const len = 4 + hash2d(i, 54, v) * 5.5;
        tctx.strokeStyle = i % 5 === 0 ? nC : i % 2 === 0 ? nA : nB;
        tctx.lineWidth = 1.15;
        tctx.globalAlpha = 0.48;
        tctx.beginPath();
        tctx.moveTo(px, py);
        tctx.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len * 0.65);
        tctx.stroke();
      }
      for (let i = 0; i < 42; i++) {
        const cx = hash2d(i, 55, v) * S;
        const cy = hash2d(i, 56, v) * S;
        tctx.fillStyle = '#5c3b1e';
        tctx.globalAlpha = 0.42;
        tctx.beginPath();
        tctx.ellipse(cx, cy, 2.5, 1.6, hash2d(i, 57, v) * 3, 0, Math.PI * 2);
        tctx.fill();
      }
      tctx.globalAlpha = 1;
    } else if (terrain === 'marsh') {
      tctx.fillStyle = '#24453a';
      tctx.globalAlpha = 0.38;
      tctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 65; i++) {
        const px = hash2d(i, 61, v + 13) * S;
        const py = hash2d(i, 62, v + 19) * S;
        tctx.fillStyle = i % 2 === 0 ? '#2b6f75' : '#3d8f92';
        tctx.globalAlpha = 0.34;
        tctx.beginPath();
        tctx.ellipse(px, py, 7 + hash2d(i, 63, v) * 9, 3.5 + hash2d(i, 64, v) * 4, 0.2, 0, Math.PI * 2);
        tctx.fill();
      }
      for (let i = 0; i < 380; i++) {
        const rx = hash2d(i, 65, v) * S;
        const ry = hash2d(i, 66, v) * S;
        tctx.strokeStyle = i % 3 === 0 ? '#6ca862' : '#264d2b';
        tctx.lineWidth = 1.2;
        tctx.globalAlpha = 0.45;
        tctx.beginPath();
        tctx.moveTo(rx, ry);
        tctx.lineTo(rx + (hash2d(i, 67, v) - 0.5) * 3, ry - 6 - hash2d(i, 68, v) * 5);
        tctx.stroke();
      }
      tctx.globalAlpha = 1;
    } else if (terrain === 'retaining_wall') {
      const mortar = shadeHex(baseCol, -38);
      const hi = shadeHex(baseCol, 24);
      tctx.fillStyle = mortar;
      tctx.fillRect(0, 0, S, S);
      const rows = 10;
      const rowH = S / rows;
      for (let r = 0; r < rows; r++) {
        const cols = 8;
        const colW = S / cols;
        const off = (r & 1) * (colW * 0.5);
        for (let ci = -1; ci <= cols; ci++) {
          const sx = ci * colW + off + 1;
          const sy = r * rowH + 1;
          const sw = colW - 2.2;
          const sh = rowH - 2.2;
          const shade = Math.round((hash2d(ci + 5, r, v + 3) - 0.5) * 20);
          tctx.fillStyle = shadeHex(baseCol, shade);
          tctx.globalAlpha = 0.95;
          tctx.fillRect(sx, sy, sw, sh);
          tctx.strokeStyle = hi;
          tctx.globalAlpha = 0.35;
          tctx.lineWidth = 0.9;
          tctx.beginPath();
          tctx.moveTo(sx, sy + sh);
          tctx.lineTo(sx, sy);
          tctx.lineTo(sx + sw, sy);
          tctx.stroke();
        }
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
      ctx.save();
      if (v % 2 === 1) {
        ctx.translate(PROP_W, 0);
        ctx.scale(-1, 1);
      }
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
      const isWood = prop === 'bridge_wood';
      const isRope = prop === 'bridge_rope';
      const isCovered = prop === 'bridge_covered';
      const pal = isWood || isCovered
        ? { a: '#8b5a32', b: '#c98d52', c: '#e0b47c', d: '#7e512d', e: '#5b3a1e' }
        : isRope
        ? { a: '#6f4a28', b: '#ad7c4b', c: '#d0a36b', d: '#82552f', e: '#4e341e' }
        : { a: '#8b806e', b: '#cfc2a8', c: '#e8dec5', d: '#7d7261', e: '#5c5243' };

      drawShadow(54, 24, 4, 8);
      // Back parapet / rail
      if (!isRope) {
        ctx.fillStyle = pal.a;
        ctx.beginPath();
        ctx.moveTo(cx - 46, gy - 2);
        ctx.quadraticCurveTo(cx - 4, gy - 38, cx + 38, gy - 16);
        ctx.lineTo(cx + 38, gy - 6);
        ctx.quadraticCurveTo(cx - 4, gy - 26, cx - 46, gy + 8);
        ctx.closePath();
        ctx.fill();
      }

      // Deck
      const deckG = ctx.createLinearGradient(cx - 48, gy - 16, cx + 48, gy + 14);
      deckG.addColorStop(0, pal.b);
      deckG.addColorStop(0.5, pal.c);
      deckG.addColorStop(1, pal.d);
      ctx.fillStyle = deckG;
      ctx.beginPath();
      ctx.moveTo(cx - 48, gy + 2);
      ctx.quadraticCurveTo(cx - 6, gy - (isRope ? 22 : 30), cx + 38, gy - 10);
      ctx.lineTo(cx + 50, gy + 6);
      ctx.quadraticCurveTo(cx + 4, gy - (isRope ? 8 : 14), cx - 36, gy + 18);
      ctx.closePath();
      ctx.fill();

      // Extruded side skirt
      ctx.fillStyle = pal.d;
      ctx.beginPath();
      ctx.moveTo(cx - 36, gy + 18);
      ctx.quadraticCurveTo(cx + 4, gy - (isRope ? 8 : 14), cx + 50, gy + 6);
      ctx.lineTo(cx + 50, gy + (isRope ? 12 : 18));
      ctx.quadraticCurveTo(cx + 6, gy - (isRope ? 2 : 2), cx - 36, gy + (isRope ? 23 : 26));
      ctx.closePath();
      ctx.fill();

      // Deck plank / stone joint seams
      ctx.strokeStyle = isWood || isRope ? 'rgba(65,38,16,0.55)' : 'rgba(65,55,42,0.42)';
      ctx.lineWidth = 1.2;
      const joints = isRope ? 10 : 8;
      for (let i = 1; i < joints; i++) {
        const t = i / joints;
        const ax = cx - 46 + 84 * t;
        const ay = gy + 2 - Math.sin(t * Math.PI) * (isRope ? 14 : 18) - 12 * t;
        const bx = cx - 36 + 86 * t;
        const by = gy + 16 - Math.sin(t * Math.PI) * (isRope ? 14 : 18) - 12 * t;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }

      if (isCovered) {
        // Barn-red timber covered bridge housing & shingled gable roof
        poly([[cx - 42, gy + 2], [cx - 42, gy - 22], [cx + 32, gy - 34], [cx + 32, gy - 10]], '#8c2c24', '#4d1814', 1);
        poly([[cx - 32, gy + 16], [cx - 32, gy - 8], [cx + 42, gy - 20], [cx + 42, gy + 4]], '#b5382e', '#4d1814', 1);
        poly([[cx - 42, gy + 2], [cx - 32, gy + 16], [cx - 32, gy - 6], [cx - 42, gy - 20]], '#3b2416', '#f2e8d2', 1.1);
        poly([[cx - 46, gy - 20], [cx - 37, gy - 33], [cx + 37, gy - 45], [cx + 28, gy - 32]], '#634f45', '#362b25', 1);
        poly([[cx - 37, gy - 33], [cx - 28, gy - 6], [cx + 46, gy - 18], [cx + 37, gy - 45]], '#4a3a32', '#362b25', 1);
      } else if (isRope) {
        // Wooden corner stakes + sagging twin catenary ropes
        ctx.strokeStyle = '#5b3a1e';
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        for (const [px, py] of [[cx - 46, gy + 2], [cx + 38, gy - 10], [cx - 36, gy + 18], [cx + 50, gy + 6]] as const) {
          ctx.beginPath();
          ctx.moveTo(px, py + 2);
          ctx.lineTo(px, py - 18);
          ctx.stroke();
        }
        ctx.strokeStyle = '#e6c58a';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(cx - 46, gy - 15);
        ctx.quadraticCurveTo(cx - 4, gy - 10, cx + 38, gy - 27);
        ctx.moveTo(cx - 36, gy + 1);
        ctx.quadraticCurveTo(cx + 7, gy + 6, cx + 50, gy - 11);
        ctx.stroke();
      } else if (isWood) {
        // Vertical timber posts + top handrail
        ctx.strokeStyle = pal.e;
        ctx.lineWidth = 2.6;
        for (let i = 0; i <= 4; i++) {
          const t = i / 4;
          const px = cx - 36 + 86 * t;
          const py = gy + 16 - Math.sin(t * Math.PI) * 18 - 12 * t;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px, py - 14);
          ctx.stroke();
        }
        ctx.strokeStyle = pal.c;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(cx - 36, gy + 2);
        ctx.quadraticCurveTo(cx + 4, gy - 30, cx + 50, gy - 10);
        ctx.stroke();
      } else {
        // Cut stone parapet coping & arch keystone
        ctx.strokeStyle = pal.c;
        ctx.lineWidth = 4.2;
        ctx.beginPath();
        ctx.moveTo(cx - 36, gy + 12);
        ctx.quadraticCurveTo(cx + 4, gy - 20, cx + 50, gy);
        ctx.stroke();
        ctx.strokeStyle = pal.e;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        // Stone keystone cap at center of arch
        ctx.fillStyle = '#efe6cf';
        ctx.fillRect(cx + 3, gy - 10, 7, 6);
        ctx.strokeStyle = pal.e;
        ctx.lineWidth = 0.9;
        ctx.strokeRect(cx + 3, gy - 10, 7, 6);
      }
      this.propSprites.set(key, c);
      return c;
    }

    if (prop === 'shrub') {
      drawShadow(26, 12, 6, 4);
      const cols = ['#1b4d25', '#2a7034', '#429c48', '#68c463'];
      const puffs: Array<[number, number, number, number]> = [
        [cx - 12, gy - 8, 12, 0],
        [cx + 12, gy - 9, 12, 1],
        [cx, gy - 14, 15, 2],
        [cx - 6, gy - 20, 11, 3],
        [cx + 7, gy - 18, 10, 2],
      ];
      for (const [px, py, pr, ci] of puffs) {
        ctx.fillStyle = cols[Math.max(0, ci - 1)];
        ctx.beginPath();
        ctx.arc(px + 1, py + 2, pr, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = cols[ci];
        ctx.beginPath();
        ctx.arc(px - 1, py - 1, pr * 0.88, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const [fx, fy, fc] of [
        [cx - 8, gy - 16, '#ff6b9d'],
        [cx + 6, gy - 20, '#ffe066'],
        [cx + 12, gy - 12, '#ff6b9d'],
        [cx - 1, gy - 24, '#fff7cc'],
      ] as const) {
        ctx.fillStyle = fc;
        ctx.beginPath();
        ctx.arc(fx, fy, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      this.propSprites.set(key, c);
      return c;
    }

    if (prop === 'stone_wall') {
      drawShadow(34, 15, 6, 4);
      poly([[cx - 32, gy - 2], [cx + 12, gy - 24], [cx + 28, gy - 16], [cx - 16, gy + 6]], '#9e9585', '#5c5549', 0.9);
      poly([[cx - 32, gy - 2], [cx - 16, gy + 6], [cx - 16, gy + 20], [cx - 32, gy + 12]], '#7d7567', '#4a453c', 0.9);
      poly([[cx - 16, gy + 6], [cx + 28, gy - 16], [cx + 28, gy - 2], [cx - 16, gy + 20]], '#686155', '#4a453c', 0.9);
      poly([[cx - 34, gy - 5], [cx + 12, gy - 28], [cx + 30, gy - 19], [cx - 16, gy + 4]], '#bfb6a4', '#6b6457', 0.9);
      ctx.strokeStyle = 'rgba(54, 48, 38, 0.5)';
      ctx.lineWidth = 1.1;
      for (let i = 1; i <= 4; i++) {
        const t = i / 5;
        const bx = cx - 16 + 44 * t;
        const by = gy + 5 - 22 * t;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx, by + 13);
        ctx.stroke();
      }
      this.propSprites.set(key, c);
      return c;
    }

    if (prop === 'lantern') {
      drawShadow(18, 8, 5, 3);
      poly([[cx - 7, gy], [cx, gy + 4], [cx + 7, gy], [cx, gy - 4]], '#8c8578', '#4f4a40', 0.9);
      ctx.strokeStyle = '#1f2622';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(cx, gy);
      ctx.lineTo(cx, gy - 56);
      ctx.stroke();
      ctx.strokeStyle = '#d4a644';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx - 5, gy - 44);
      ctx.lineTo(cx + 5, gy - 44);
      ctx.stroke();
      const lanG = ctx.createRadialGradient(cx, gy - 61, 1, cx, gy - 61, 10);
      lanG.addColorStop(0, '#fffce0');
      lanG.addColorStop(0.6, '#ffd666');
      lanG.addColorStop(1, '#c98820');
      ctx.fillStyle = lanG;
      ctx.fillRect(cx - 5.5, gy - 67, 11, 12);
      ctx.strokeStyle = '#1f2622';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(cx - 5.5, gy - 67, 11, 12);
      poly([[cx - 8, gy - 67], [cx, gy - 75], [cx + 8, gy - 67]], '#1f2622');
      this.propSprites.set(key, c);
      return c;
    }

    if (prop === 'yardage_marker') {
      drawShadow(18, 9, 4, 3);
      poly([[cx - 10, gy + 2], [cx, gy + 7], [cx + 10, gy + 2], [cx + 10, gy - 14], [cx, gy - 9], [cx - 10, gy - 14]], '#b0aaa0', '#5e5a52', 1);
      poly([[cx - 10, gy - 14], [cx, gy - 9], [cx + 10, gy - 14], [cx, gy - 19]], '#d8d2c6', '#6b675e', 0.9);
      ctx.strokeStyle = '#f2efe6';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(cx + 8, gy);
      ctx.lineTo(cx + 8, gy - 32);
      ctx.stroke();
      ctx.fillStyle = '#1f5e34';
      ctx.fillRect(cx + 6.4, gy - 26, 3.2, 6);
      ctx.fillRect(cx + 6.4, gy - 14, 3.2, 6);
      ctx.fillStyle = '#f0cf6b';
      ctx.beginPath();
      ctx.arc(cx + 8, gy - 33.5, 2.5, 0, Math.PI * 2);
      ctx.fill();
      this.propSprites.set(key, c);
      return c;
    }

    if (prop === 'ob_stake') {
      drawShadow(14, 6, 4, 3);
      ctx.strokeStyle = '#d4d0c4';
      ctx.lineWidth = 3.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 2, gy + 1);
      ctx.lineTo(cx + 4, gy - 34);
      ctx.stroke();
      ctx.strokeStyle = '#e03c38';
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.moveTo(cx + 2.4, gy - 24.5);
      ctx.lineTo(cx + 4, gy - 34);
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(cx + 4, gy - 35, 2.1, 0, Math.PI * 2);
      ctx.fill();
      this.propSprites.set(key, c);
      return c;
    }

    if (prop === 'fountain') {
      drawShadow(38, 18, 6, 4);
      ctx.fillStyle = '#a89f8e';
      ctx.beginPath();
      ctx.ellipse(cx, gy - 2, 30, 14.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#dfd7c5';
      ctx.beginPath();
      ctx.ellipse(cx, gy - 6, 30, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#33a3c4';
      ctx.beginPath();
      ctx.ellipse(cx, gy - 6, 23, 10.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#c4bba8';
      ctx.fillRect(cx - 4.5, gy - 28, 9, 22);
      ctx.fillStyle = '#e8e0cf';
      ctx.beginPath();
      ctx.ellipse(cx, gy - 28, 14, 6.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#4ec4e0';
      ctx.beginPath();
      ctx.ellipse(cx, gy - 28.5, 10.5, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(224, 252, 255, 0.85)';
      ctx.lineWidth = 1.6;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx, gy - 30);
        ctx.quadraticCurveTo(cx + s * 6, gy - 44, cx + s * 10, gy - 28);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(cx, gy - 30);
      ctx.lineTo(cx, gy - 48);
      ctx.stroke();
      this.propSprites.set(key, c);
      return c;
    }

    if (prop === 'statue') {
      drawShadow(28, 13, 6, 4);
      poly([[cx - 18, gy + 1], [cx, gy + 10], [cx + 18, gy + 1], [cx, gy - 8]], '#cfc7b6', '#6b6457', 0.9);
      poly([[cx - 12, gy - 1], [cx, gy + 5], [cx, gy - 22], [cx - 12, gy - 28]], '#dfd8c7', '#756e61', 0.9);
      poly([[cx, gy + 5], [cx + 12, gy - 1], [cx + 12, gy - 28], [cx, gy - 22]], '#b8b0a0', '#635c50', 0.9);
      poly([[cx - 12, gy - 28], [cx, gy - 22], [cx + 12, gy - 28], [cx, gy - 34]], '#ede6d5', '#6b6457', 0.9);
      ctx.strokeStyle = '#6e4e24';
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 4, gy - 29);
      ctx.lineTo(cx - 1, gy - 45);
      ctx.lineTo(cx + 4, gy - 29);
      ctx.moveTo(cx - 1, gy - 45);
      ctx.lineTo(cx, gy - 59);
      ctx.moveTo(cx, gy - 56);
      ctx.lineTo(cx - 10, gy - 68);
      ctx.stroke();
      ctx.strokeStyle = '#c99b42';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx - 10, gy - 68);
      ctx.lineTo(cx + 8, gy - 78);
      ctx.stroke();
      ctx.fillStyle = '#9e7332';
      ctx.beginPath();
      ctx.arc(cx, gy - 62, 4, 0, Math.PI * 2);
      ctx.fill();
      this.propSprites.set(key, c);
      return c;
    }

    if (prop === 'gazebo') {
      drawShadow(42, 19, 8, 5);
      poly([[cx - 32, gy], [cx, gy + 16], [cx + 32, gy], [cx, gy - 16]], '#dfd5bc', '#73654e', 1);
      for (const [px, py] of [[cx - 26, gy], [cx - 13, gy + 8], [cx + 13, gy + 8], [cx + 26, gy], [cx - 14, gy - 8], [cx + 14, gy - 8]] as const) {
        ctx.strokeStyle = '#f7f2e4';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px, py - 34);
        ctx.stroke();
      }
      ctx.strokeStyle = '#ebe4d1';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - 26, gy - 12);
      ctx.lineTo(cx - 13, gy - 4);
      ctx.lineTo(cx + 13, gy - 4);
      ctx.lineTo(cx + 26, gy - 12);
      ctx.stroke();
      poly([[cx - 36, gy - 34], [cx, gy - 18], [cx, gy - 64]], '#3f7d6e', '#264f45', 1);
      poly([[cx, gy - 18], [cx + 36, gy - 34], [cx, gy - 64]], '#2d6155', '#21453c', 1);
      poly([[cx - 36, gy - 34], [cx, gy - 50], [cx, gy - 64]], '#4d9180', '#264f45', 0.9);
      poly([[cx, gy - 50], [cx + 36, gy - 34], [cx, gy - 64]], '#356b5e', '#21453c', 0.9);
      ctx.strokeStyle = '#e6c253';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, gy - 64);
      ctx.lineTo(cx, gy - 74);
      ctx.stroke();
      this.propSprites.set(key, c);
      return c;
    }

    if (prop === 'sailboat') {
      ctx.strokeStyle = 'rgba(220, 250, 255, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(cx, gy + 3, 28, 10, 0, 0, Math.PI * 2);
      ctx.stroke();
      poly([[cx - 24, gy - 3], [cx + 24, gy - 3], [cx + 16, gy + 6], [cx - 18, gy + 6]], '#ffffff', '#223859', 1.2);
      poly([[cx - 18, gy + 3], [cx + 18, gy + 3], [cx + 15, gy + 7], [cx - 15, gy + 7]], '#244775');
      ctx.strokeStyle = '#735030';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(cx - 2, gy - 2);
      ctx.lineTo(cx - 2, gy - 66);
      ctx.stroke();
      poly([[cx - 1, gy - 64], [cx - 1, gy - 12], [cx + 22, gy - 14]], '#fffcf2', '#cfd6dc', 1);
      poly([[cx - 3, gy - 58], [cx - 3, gy - 14], [cx - 20, gy - 9]], '#f0f6fa', '#cfd6dc', 0.9);
      poly([[cx - 2, gy - 66], [cx + 8, gy - 63], [cx - 2, gy - 60]], '#e0483e');
      this.propSprites.set(key, c);
      return c;
    }

    if (prop === 'grandstand') {
      drawShadow(52, 23, 8, 5);
      poly([[cx - 42, gy - 2], [cx + 14, gy - 30], [cx + 42, gy - 16], [cx - 14, gy + 12]], '#475059', '#252a30', 1);
      const colors = ['#d9413b', '#3b82d9', '#e6b83c', '#45b864', '#f2e8cf'];
      for (let tier = 0; tier < 4; tier++) {
        const yOff = -tier * 8;
        const xOff = tier * 5;
        poly(
          [[cx - 36 + xOff, gy + yOff], [cx + 12 + xOff, gy - 24 + yOff], [cx + 18 + xOff, gy - 21 + yOff], [cx - 30 + xOff, gy + 3 + yOff]],
          tier % 2 ? '#c49058' : '#a87642',
          '#54391c',
          0.8
        );
        for (let sp = 0; sp < 6; sp++) {
          const sx = cx - 30 + xOff + sp * 7.5;
          const sy = gy + yOff - sp * 3.8 - 4;
          ctx.fillStyle = colors[(tier + sp) % colors.length];
          ctx.beginPath();
          ctx.arc(sx, sy, 2.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      poly([[cx - 24, gy - 54], [cx + 28, gy - 80], [cx + 44, gy - 44], [cx - 8, gy - 18]], '#1e5e34', '#f2d16b', 1.3);
      this.propSprites.set(key, c);
      return c;
    }

    if (prop === 'ruins') {
      drawShadow(44, 20, 8, 5);
      poly([[cx - 30, gy], [cx, gy + 15], [cx + 30, gy], [cx, gy - 15]], '#8f8b80', '#545149', 1);
      for (const [colX, colY, colH] of [[cx - 14, gy - 1, 56], [cx + 14, gy - 1, 46]] as const) {
        poly([[colX - 6, colY], [colX + 6, colY], [colX + 5, colY - colH], [colX - 5, colY - colH]], '#b5b0a4', '#636057', 1);
        poly([[colX - 8, colY - colH], [colX + 8, colY - colH], [colX + 8, colY - colH - 5], [colX - 8, colY - colH - 5]], '#cfc9bc', '#636057', 0.9);
      }
      poly([[cx - 24, gy - 58], [cx + 10, gy - 52], [cx + 8, gy - 62], [cx - 26, gy - 68]], '#a6a194', '#57544c', 1);
      ctx.fillStyle = '#4c803b';
      for (const [mx, my, mr] of [[cx - 14, gy - 32, 4.5], [cx + 13, gy - 18, 4], [cx - 6, gy - 62, 5]] as const) {
        ctx.beginPath();
        ctx.ellipse(mx, my, mr, mr * 0.6, 0.2, 0, Math.PI * 2);
        ctx.fill();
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

      ctx.strokeStyle = 'rgba(92, 72, 48, 0.34)';
      ctx.lineWidth = 1;
      for (let y = 12; y < 88; y += 9) {
        const w = 26 - (y / 92) * 11;
        ctx.beginPath();
        ctx.ellipse(cx, gy - y, w, w * 0.28, 0, 0, Math.PI);
        ctx.stroke();
      }
      // Stone masonry joint ticks
      for (let row = 0; row < 7; row++) {
        const yy = gy - 16 - row * 10;
        const ww = 23 - row * 1.4;
        for (let b = -2; b <= 2; b++) {
          const bx = cx + b * (ww * 0.34) + (row % 2 ? 3 : -2);
          ctx.beginPath();
          ctx.moveTo(bx, yy);
          ctx.lineTo(bx, yy + 6);
          ctx.stroke();
        }
      }

      ctx.fillStyle = '#785231';
      ctx.beginPath();
      ctx.ellipse(cx, gy - 40, 26, 10, 0, 0, Math.PI);
      ctx.lineTo(cx - 26, gy - 45);
      ctx.ellipse(cx, gy - 45, 26, 10, 0, Math.PI, 0, true);
      ctx.closePath();
      ctx.fill();
      // Gallery railing spindles
      ctx.strokeStyle = '#d9c096';
      ctx.lineWidth = 1.1;
      for (let bx = -22; bx <= 22; bx += 6) {
        const by = gy - 46 + Math.cos((bx / 26) * 1.2) * 5;
        ctx.beginPath();
        ctx.moveTo(cx + bx, by + 3);
        ctx.lineTo(cx + bx, by - 4);
        ctx.stroke();
      }
      ctx.strokeStyle = '#e8d2ab';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(cx, gy - 49, 25, 9.5, 0, 0.1, Math.PI - 0.1);
      ctx.stroke();

      ctx.fillStyle = '#3d2718';
      ctx.beginPath();
      ctx.roundRect(cx - 6.5, gy - 23, 13, 24, [6, 6, 0, 0]);
      ctx.fill();
      ctx.strokeStyle = '#c4a678';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.strokeStyle = '#5c3c24';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, gy - 21);
      ctx.lineTo(cx, gy + 1);
      ctx.stroke();

      ctx.fillStyle = '#2d3f4a';
      ctx.fillRect(cx - 4.5, gy - 69, 9, 12);
      ctx.fillStyle = 'rgba(255, 224, 130, 0.45)';
      ctx.fillRect(cx - 3.5, gy - 68, 7, 10);
      ctx.strokeStyle = '#f2ead8';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(cx - 4.5, gy - 69, 9, 12);
      ctx.beginPath();
      ctx.moveTo(cx, gy - 69);
      ctx.lineTo(cx, gy - 57);
      ctx.moveTo(cx - 4.5, gy - 63);
      ctx.lineTo(cx + 4.5, gy - 63);
      ctx.stroke();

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

      ctx.strokeStyle = '#d8a648';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(cx, gy - 114, 16, 6.5, 0, 0, Math.PI);
      ctx.stroke();

      const lanG = ctx.createRadialGradient(cx, gy - 120, 2, cx, gy - 120, 12);
      lanG.addColorStop(0, '#fffce0');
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
      ctx.moveTo(cx - 9, gy - 118.5);
      ctx.lineTo(cx + 9, gy - 118.5);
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
      ctx.fillStyle = '#ffe588';
      ctx.beginPath();
      ctx.arc(cx, gy - 152, 2.2, 0, Math.PI * 2);
      ctx.fill();

      this.propSprites.set(key, c);
      return c;
    }

    if (prop === 'pagoda') {
      drawShadow(44, 19, 9, 5);
      // Extruded 3D stone foundation plinth centered squarely under tier 0
      const plW = 30;
      const plY = gy + 2;
      poly([[cx - plW, plY], [cx, plY + plW * 0.5], [cx, plY + plW * 0.5 + 7], [cx - plW, plY + 7]], '#8a8274', '#524d44', 0.9);
      poly([[cx, plY + plW * 0.5], [cx + plW, plY], [cx + plW, plY + 7], [cx, plY + plW * 0.5 + 7]], '#6b6458', '#47423a', 0.9);
      poly([[cx, plY + plW * 0.5], [cx - plW, plY], [cx, plY - plW * 0.5], [cx + plW, plY]], '#b5ad9c', '#635d52', 0.9);

      // 3 stepped architectural tiers with true 4-sided isometric curved hip roofs
      let topApexY = gy - 110;
      for (let tier = 0; tier < 3; tier++) {
        const baseY = gy + 9 - tier * 33;
        const w = 22 - tier * 3.8;
        const h = 21 - tier * 2.2;

        // Left (sunlit) and right (shaded) isometric walls seated flush on base
        poly([[cx - w, baseY - w * 0.5], [cx, baseY], [cx, baseY - h], [cx - w, baseY - w * 0.5 - h]], '#f5edd8', '#b8a88a', 0.7);
        poly([[cx, baseY], [cx + w, baseY - w * 0.5], [cx + w, baseY - w * 0.5 - h], [cx, baseY - h]], '#d8cbb0', '#9c8f76', 0.7);

        // Warm wood/shoji windows & crimson ground doorway
        if (tier === 0) {
          poly(
            [[cx - 12, baseY - 6], [cx - 4, baseY - 2], [cx - 4, baseY - 15], [cx - 12, baseY - 19]],
            '#4a2216',
            '#b82e28',
            1.2
          );
          ctx.fillStyle = 'rgba(255, 224, 138, 0.9)';
          ctx.beginPath();
          ctx.arc(cx - 8, baseY - 14.5, 1.7, 0, Math.PI * 2);
          ctx.fill();
          poly(
            [[cx + 5, baseY - 2.5], [cx + 15, baseY - 7.5], [cx + 15, baseY - 15.5], [cx + 5, baseY - 10.5]],
            'rgba(255, 226, 150, 0.75)',
            '#6e472b',
            1
          );
        } else {
          poly(
            [[cx - w * 0.72, baseY - w * 0.36 - 3], [cx - w * 0.24, baseY - w * 0.12 - 3], [cx - w * 0.24, baseY - w * 0.12 - h * 0.68], [cx - w * 0.72, baseY - w * 0.36 - h * 0.68]],
            'rgba(255, 228, 156, 0.75)',
            '#7a4e2d',
            0.9
          );
          poly(
            [[cx + w * 0.24, baseY - w * 0.12 - 3], [cx + w * 0.72, baseY - w * 0.36 - 3], [cx + w * 0.72, baseY - w * 0.36 - h * 0.68], [cx + w * 0.24, baseY - w * 0.12 - h * 0.68]],
            'rgba(255, 218, 136, 0.58)',
            '#6e472b',
            0.9
          );
        }

        // Crimson corner pillars & upper eave beam
        ctx.strokeStyle = '#b82e28';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(cx - w, baseY - w * 0.5);
        ctx.lineTo(cx - w, baseY - w * 0.5 - h);
        ctx.moveTo(cx, baseY);
        ctx.lineTo(cx, baseY - h);
        ctx.moveTo(cx + w, baseY - w * 0.5);
        ctx.lineTo(cx + w, baseY - w * 0.5 - h);
        ctx.stroke();

        // True 4-sided isometric hip pagoda roof with subtle upturned eaves
        const rw = w + 11;
        const eaveY = baseY - h + 2;
        const tipLift = 4.2;
        const apexY = eaveY - rw * 0.5 - (tier === 2 ? 15 : 12);
        topApexY = apexY;
        const ptL: [number, number] = [cx - rw, eaveY - rw * 0.5 - tipLift];
        const ptF: [number, number] = [cx, eaveY + 1];
        const ptR: [number, number] = [cx + rw, eaveY - rw * 0.5 - tipLift];
        const ptB: [number, number] = [cx, eaveY - rw];
        const ptA: [number, number] = [cx, apexY];

        // Dark crimson/wood under-eave fascia shadow strip
        poly([ptL, ptF, [ptF[0], ptF[1] + 3.2], [ptL[0] + 2, ptL[1] + 3.2]], '#6b1d19');
        poly([ptF, ptR, [ptR[0] - 2, ptR[1] + 3.2], [ptF[0], ptF[1] + 3.2]], '#4d1411');

        // Back roof slopes (subtle silhouette behind apex)
        poly([ptL, ptB, ptA], '#2b3640');
        poly([ptB, ptR, ptA], '#202930');

        // Front-left sunlit curved roof slope
        ctx.fillStyle = '#475968';
        ctx.beginPath();
        ctx.moveTo(ptL[0], ptL[1]);
        ctx.quadraticCurveTo(cx - rw * 0.45, eaveY - 1, ptF[0], ptF[1]);
        ctx.lineTo(ptA[0], ptA[1]);
        ctx.quadraticCurveTo(cx - rw * 0.48, apexY + 8, ptL[0], ptL[1]);
        ctx.closePath();
        ctx.fill();

        // Front-right shaded curved roof slope
        ctx.fillStyle = '#2d3944';
        ctx.beginPath();
        ctx.moveTo(ptF[0], ptF[1]);
        ctx.quadraticCurveTo(cx + rw * 0.45, eaveY - 1, ptR[0], ptR[1]);
        ctx.quadraticCurveTo(cx + rw * 0.48, apexY + 8, ptA[0], ptA[1]);
        ctx.closePath();
        ctx.fill();

        // Gold ridge & eave trim lines
        ctx.strokeStyle = '#d9ae52';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(ptL[0], ptL[1]);
        ctx.quadraticCurveTo(cx - rw * 0.45, eaveY - 1, ptF[0], ptF[1]);
        ctx.quadraticCurveTo(cx + rw * 0.45, eaveY - 1, ptR[0], ptR[1]);
        ctx.moveTo(ptA[0], ptA[1]);
        ctx.lineTo(ptF[0], ptF[1]);
        ctx.stroke();
      }

      // Solidly anchored golden sorin finial atop tier-2 roof apex
      ctx.fillStyle = '#c99b38';
      ctx.beginPath();
      ctx.ellipse(cx, topApexY + 1, 5, 2.3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#e6bd53';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(cx, topApexY + 1);
      ctx.lineTo(cx, topApexY - 22);
      ctx.stroke();
      ctx.strokeStyle = '#ffe285';
      ctx.lineWidth = 1.2;
      for (const ryOff of [5, 9.5, 14]) {
        ctx.beginPath();
        ctx.moveTo(cx - 3.2 + ryOff * 0.1, topApexY - ryOff);
        ctx.lineTo(cx + 3.2 - ryOff * 0.1, topApexY - ryOff);
        ctx.stroke();
      }
      ctx.fillStyle = '#ffe588';
      ctx.beginPath();
      ctx.arc(cx, topApexY - 23.5, 2.5, 0, Math.PI * 2);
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

      // White barn doors with X cross-bracing
      poly([[cx + 10, gy + 8], [cx + 26, gy], [cx + 26, gy - 22], [cx + 10, gy - 14]], '#75211b', '#f5efe0', 1.8);
      ctx.strokeStyle = '#f5efe0';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(cx + 10, gy + 8);
      ctx.lineTo(cx + 26, gy - 22);
      ctx.moveTo(cx + 26, gy);
      ctx.lineTo(cx + 10, gy - 14);
      ctx.stroke();

      // Hay-loft window properly seated on the right gable wall
      poly([[cx + 13, gy - 40], [cx + 23, gy - 45], [cx + 23, gy - 55], [cx + 13, gy - 50]], '#402418', '#f5efe0', 1.3);
      ctx.strokeStyle = '#f5efe0';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(cx + 18, gy - 42.5);
      ctx.lineTo(cx + 18, gy - 52.5);
      ctx.moveTo(cx + 13, gy - 45);
      ctx.lineTo(cx + 23, gy - 50);
      ctx.stroke();

      // Cupola & copper weathervane
      poly([[cx - 10, gy - 76], [cx - 2, gy - 72], [cx - 2, gy - 82], [cx - 10, gy - 86]], '#f2ebd9');
      poly([[cx - 2, gy - 72], [cx + 6, gy - 76], [cx + 6, gy - 86], [cx - 2, gy - 82]], '#d6ceba');
      poly([[cx - 12, gy - 86], [cx - 2, gy - 81], [cx + 8, gy - 86], [cx - 2, gy - 95]], '#574942');
      ctx.strokeStyle = '#e6c253';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(cx - 2, gy - 95);
      ctx.lineTo(cx - 2, gy - 105);
      ctx.moveTo(cx - 7, gy - 101);
      ctx.lineTo(cx + 4, gy - 101);
      ctx.stroke();

      this.propSprites.set(key, c);
      return c;
    }

    if (prop === 'tree_cactus') {
      drawShadow(26, 11, 12, 4);
      // Small desert pebbles around base
      for (const [rx, ry, rr] of [[-12, 3, 3.2], [11, 4, 2.8], [-5, 6, 2.2]] as const) {
        ctx.fillStyle = '#9c7858';
        ctx.beginPath();
        ctx.ellipse(cx + rx, gy + ry, rr, rr * 0.55, 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
      const drawSeg = (x: number, y: number, w: number, h: number, r: number) => {
        const grad = ctx.createLinearGradient(x, y, x + w, y);
        grad.addColorStop(0, '#69bd73');
        grad.addColorStop(0.45, '#377d42');
        grad.addColorStop(1, '#1c4a24');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, r);
        ctx.fill();
        ctx.strokeStyle = 'rgba(20, 56, 26, 0.42)';
        ctx.lineWidth = 1.1;
        for (let rx = x + 4; rx < x + w - 2; rx += 4) {
          ctx.beginPath();
          ctx.moveTo(rx, y + 3);
          ctx.lineTo(rx, y + h - 3);
          ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(235, 250, 210, 0.42)';
        ctx.lineWidth = 0.8;
        for (let sy = y + 8; sy < y + h - 6; sy += 9) {
          ctx.beginPath();
          ctx.moveTo(x - 1.5, sy);
          ctx.lineTo(x + 1.5, sy - 1);
          ctx.moveTo(x + w - 1.5, sy + 2);
          ctx.lineTo(x + w + 1.5, sy + 1);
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
      const frondCount = 11;
      for (let f = 0; f < frondCount; f++) {
        const ang = (f / frondCount) * Math.PI * 2 + v * 0.28 + 0.15;
        const reach = 48 + (f % 3) * 8;
        const midX = topX + Math.cos(ang) * reach * 0.55;
        const midY = topY + Math.sin(ang) * reach * 0.25 - 25;
        const endX = topX + Math.cos(ang) * reach;
        const endY = topY + Math.sin(ang) * reach * 0.45 + 17;
        const isBack = Math.sin(ang) < 0;
        const colDark = isBack ? '#1e5c29' : f % 3 === 0 ? '#277333' : '#369442';
        const colLight = isBack ? '#358542' : f % 3 === 0 ? '#4cb556' : '#7ae371';

        for (let k = 2; k <= 17; k++) {
          const t = k / 18;
          const fx = (1 - t) * (1 - t) * topX + 2 * (1 - t) * t * midX + t * t * endX;
          const fy = (1 - t) * (1 - t) * topY + 2 * (1 - t) * t * midY + t * t * endY;
          const leafLen = Math.sin(t * Math.PI) * 14 + 4;
          const drop = 7 + t * 8;
          ctx.strokeStyle = t > 0.58 ? colLight : colDark;
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.moveTo(fx, fy);
          ctx.lineTo(fx + Math.cos(ang + 1.1) * leafLen * 0.62, fy + drop);
          ctx.moveTo(fx, fy);
          ctx.lineTo(fx + Math.cos(ang - 1.1) * leafLen * 0.62, fy + drop);
          ctx.stroke();
        }
        ctx.strokeStyle = '#7cd15c';
        ctx.lineWidth = 2.1;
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

      // Tapered trunk with buttress flare & highlight
      const pineTrunkG = ctx.createLinearGradient(cx - 8, gy, cx + 8, gy);
      pineTrunkG.addColorStop(0, '#855836');
      pineTrunkG.addColorStop(0.55, '#593922');
      pineTrunkG.addColorStop(1, '#362011');
      ctx.fillStyle = pineTrunkG;
      ctx.beginPath();
      ctx.moveTo(cx - 9, gy + 4);
      ctx.quadraticCurveTo(cx - 5.5, gy - 10, cx - 5, gy - 30);
      ctx.lineTo(cx + 5, gy - 30);
      ctx.quadraticCurveTo(cx + 6, gy - 10, cx + 9.5, gy + 4);
      ctx.closePath();
      ctx.fill();

      const isCypress = prop === 'tree_cypress';
      const cols = isCypress
        ? ['#13301d', '#1e4a2e', '#2e6b43', '#468f5d', '#62b377']
        : ['#102e18', '#1b4a28', '#2a693b', '#3f8c50', '#63b572'];
      const tiers = isCypress ? 8 : 6;
      for (let t = 0; t < tiers; t++) {
        const ty = gy - 22 - t * (isCypress ? 14 : 18.5);
        const tw = isCypress ? 17 - t * 1.65 : 37 - t * 5.2;
        const puffs = isCypress ? 9 : 13;
        for (let p = 0; p < puffs; p++) {
          const u = p / (puffs - 1) - 0.5;
          const jitterX = (hash2d(t * 17 + p, 3, v) - 0.5) * 4.5;
          const jitterY = (hash2d(t * 17 + p, 7, v) - 0.5) * 4.5;
          const px = cx + u * tw * 1.85 + jitterX;
          const py = ty + Math.abs(u) * (isCypress ? 4.5 : 10.5) - (1 - Math.abs(u) * 2) * 7 + jitterY;
          const pr = (isCypress ? 7.2 : 10.2) - t * 0.65 + hash2d(t, p, v) * 2.2;
          ctx.fillStyle = cols[0];
          ctx.beginPath();
          ctx.ellipse(px + 1.6, py + 3.2, pr * 1.05, pr * 0.78, 0, 0, Math.PI * 2);
          ctx.fill();
          const ci = u < -0.22 ? 4 : u < 0.02 ? 3 : u < 0.25 ? 2 : 1;
          ctx.fillStyle = cols[ci];
          ctx.beginPath();
          ctx.ellipse(px, py, pr * 0.94, pr * 0.72, u * 0.35, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Soft feathered evergreen tip
      const topY = gy - 22 - tiers * (isCypress ? 14 : 18.5);
      for (let k = 0; k < 5; k++) {
        const ky = topY + 6 - k * 3.8;
        const kr = Math.max(2.2, 6.2 - k * 1.0);
        ctx.fillStyle = k > 2 ? cols[4] : cols[3];
        ctx.beginPath();
        ctx.ellipse(cx - 0.6, ky, kr * 0.8, kr, 0, 0, Math.PI * 2);
        ctx.fill();
      }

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

    // Broadleaf Maple (Green & Autumn Red) — 5-layer botanical canopy & buttress roots
    drawShadow(48, 22, 14, 5);
    const trunkG = ctx.createLinearGradient(cx - 10, gy, cx + 10, gy);
    trunkG.addColorStop(0, '#996d46');
    trunkG.addColorStop(0.5, '#664428');
    trunkG.addColorStop(1, '#3b2514');
    ctx.fillStyle = trunkG;
    ctx.beginPath();
    ctx.moveTo(cx - 16, gy + 5);
    ctx.quadraticCurveTo(cx - 8, gy - 12, cx - 6.5, gy - 54);
    ctx.lineTo(cx + 6.5, gy - 54);
    ctx.quadraticCurveTo(cx + 9, gy - 12, cx + 17, gy + 5);
    ctx.closePath();
    ctx.fill();

    // Bark furrow highlights
    ctx.strokeStyle = '#b5885c';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - 4, gy + 1);
    ctx.quadraticCurveTo(cx - 3.5, gy - 22, cx - 3, gy - 46);
    ctx.stroke();

    ctx.strokeStyle = '#573a22';
    ctx.lineWidth = 4.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 2, gy - 46);
    ctx.lineTo(cx - 20, gy - 69);
    ctx.moveTo(cx + 2, gy - 48);
    ctx.lineTo(cx + 20, gy - 67);
    ctx.stroke();

    const isRed = prop === 'tree_maple_red';
    const pal = isRed
      ? ['#5c170e', '#942816', '#c94320', '#eb7328', '#ffba49']
      : ['#103618', '#1b5425', '#2d7d37', '#48ab4e', '#84db6e'];

    if (isRed) {
      for (let i = 0; i < 20; i++) {
        const lx = cx + (hash2d(i, 71, v) - 0.5) * 68;
        const ly = gy + 2 + (hash2d(i, 72, v) - 0.5) * 20;
        ctx.fillStyle = i % 3 === 0 ? '#ffad42' : i % 2 === 0 ? '#eb7328' : '#b8391a';
        ctx.beginPath();
        ctx.ellipse(lx, ly, 2.7, 1.4, hash2d(i, 73, v) * 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const canY = gy - 82;
    const blobs = 84;
    for (let i = 0; i < blobs; i++) {
      const ang = hash2d(i, 1, v + 5) * Math.PI * 2;
      const rad = Math.pow(hash2d(i, 2, v + 9), 0.65) * 40;
      const bx = cx + Math.cos(ang) * rad;
      const by = canY + Math.sin(ang) * rad * 0.72 - (i / blobs) * 20;
      const br = 8.5 + hash2d(i, 3, v + 13) * 9.5;
      const light = (cx - bx) * 0.016 + (canY - by) * 0.019 + (i / blobs) * 0.72;
      const ci = light < 0.06 ? 0 : light < 0.36 ? 1 : light < 0.68 ? 2 : light < 0.96 ? 3 : 4;
      ctx.fillStyle = pal[ci];
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 38; i++) {
      const lx = cx - 34 + hash2d(i, 21, v) * 52;
      const ly = canY - 38 + hash2d(i, 22, v) * 40;
      ctx.fillStyle = i % 3 === 0 ? pal[4] : pal[3];
      ctx.beginPath();
      ctx.ellipse(lx, ly, 3.6, 2.3, hash2d(i, 23, v) * 3, 0, Math.PI * 2);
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
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(cx - 23.5, y);
      ctx.lineTo(cx, y - 11.6);
      ctx.lineTo(cx + 23.5, y);
      ctx.stroke();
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
      } else if (terrain === 'water' || terrain === 'marsh') {
        ctx.strokeStyle = terrain === 'marsh' ? 'rgba(130,220,165,0.6)' : 'rgba(255,255,255,0.6)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(cx - 8, cy);
        ctx.quadraticCurveTo(cx, cy - 3, cx + 8, cy);
        ctx.stroke();
      } else if (terrain === 'fescue') {
        ctx.strokeStyle = '#efe08d';
        ctx.lineWidth = 1.3;
        for (const ox of [-6, 0, 6]) {
          ctx.beginPath();
          ctx.moveTo(cx + ox, cy + 3);
          ctx.lineTo(cx + ox + 2, cy - 6);
          ctx.stroke();
        }
      } else if (terrain === 'pine_straw') {
        ctx.strokeStyle = '#693c1e';
        ctx.lineWidth = 1.3;
        for (const [ox, oy] of [[-5, 0], [3, -2], [1, 4]] as const) {
          ctx.beginPath();
          ctx.moveTo(cx + ox - 4, cy + oy);
          ctx.lineTo(cx + ox + 4, cy + oy + 2);
          ctx.stroke();
        }
      } else if (terrain === 'retaining_wall') {
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.lineWidth = 1;
        ctx.strokeRect(cx - 8, cy - 3, 16, 6);
      }
    } else if (toolId === 'hole_move_pin') {
      drawIsoDiamond(biome.green[0], biome.cliffLeft, biome.cliffRight);
      ctx.strokeStyle = '#ffe57f';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - 10, cy + 2);
      ctx.lineTo(cx + 10, cy + 2);
      ctx.stroke();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy + 1);
      ctx.lineTo(cx, cy - 19);
      ctx.stroke();
      ctx.fillStyle = '#e63946';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 19);
      ctx.lineTo(cx + 11, cy - 14.5);
      ctx.lineTo(cx, cy - 10);
      ctx.closePath();
      ctx.fill();
    } else if (toolId === 'hole_pro_tee') {
      drawIsoDiamond(biome.tee[0], biome.cliffLeft, biome.cliffRight);
      for (const [ox, fc] of [[-6, '#1c1f24'], [6, '#f2d16b']] as const) {
        ctx.fillStyle = fc;
        ctx.beginPath();
        ctx.arc(cx + ox, cy, 3.2, 0, Math.PI * 2);
        ctx.fill();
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
    } else if (toolId === 'hole_double_dogleg') {
      drawIsoDiamond(biome.rough[0], biome.cliffLeft, biome.cliffRight);
      ctx.strokeStyle = '#78e05a';
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 7, cy + 7);
      ctx.bezierCurveTo(cx + 13, cy + 5, cx - 13, cy - 5, cx + 6, cy - 8);
      ctx.stroke();
      ctx.fillStyle = '#e63946';
      ctx.beginPath();
      ctx.arc(cx + 6, cy - 8, 2.8, 0, Math.PI * 2);
      ctx.fill();
    } else if (toolId === 'hole_peninsula_green') {
      drawIsoDiamond(biome.water[0], biome.cliffLeft, biome.cliffRight);
      ctx.strokeStyle = '#78e05a';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 10, cy + 5);
      ctx.lineTo(cx + 1, cy - 1);
      ctx.stroke();
      ctx.fillStyle = biome.green[0];
      ctx.beginPath();
      ctx.ellipse(cx + 2, cy - 1, 8.5, 4.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx + 2, cy - 1);
      ctx.lineTo(cx + 2, cy - 16);
      ctx.stroke();
      ctx.fillStyle = '#e63946';
      ctx.fillRect(cx + 2, cy - 16, 7, 5);
    } else if (toolId === 'hole_water_carry') {
      drawIsoDiamond(biome.rough[0], biome.cliffLeft, biome.cliffRight);
      ctx.strokeStyle = '#2da8dc';
      ctx.lineWidth = 6.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 13, cy - 4);
      ctx.quadraticCurveTo(cx, cy + 1, cx + 13, cy + 4);
      ctx.stroke();
      ctx.fillStyle = biome.fairway[0];
      ctx.beginPath();
      ctx.ellipse(cx - 5, cy + 6, 6, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = biome.green[0];
      ctx.beginPath();
      ctx.ellipse(cx + 6, cy - 6, 6.5, 3.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx + 6, cy - 6);
      ctx.lineTo(cx + 6, cy - 19);
      ctx.stroke();
      ctx.fillStyle = '#e63946';
      ctx.fillRect(cx + 6, cy - 19, 6, 4.5);
    } else if (toolId === 'hole_bunker_gauntlet') {
      drawIsoDiamond(biome.rough[0], biome.cliffLeft, biome.cliffRight);
      ctx.strokeStyle = '#78e05a';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 7, cy + 6);
      ctx.lineTo(cx + 7, cy - 6);
      ctx.stroke();
      ctx.fillStyle = biome.sand[0];
      for (const [bx, by] of [
        [-6, -1],
        [4, 4],
        [-1, -5],
        [9, 0],
      ] as const) {
        ctx.beginPath();
        ctx.ellipse(cx + bx, cy + by, 3.8, 2.2, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#e63946';
      ctx.beginPath();
      ctx.arc(cx + 7, cy - 6, 2.6, 0, Math.PI * 2);
      ctx.fill();
    } else if (toolId === 'hole_elevated_ridge') {
      drawIsoDiamond(biome.fairway[0], biome.cliffLeft, biome.cliffRight, 3);
      drawIsoDiamond(biome.tee[0], biome.cliffLeft, biome.cliffRight, -6);
      ctx.fillStyle = '#ffe57f';
      ctx.font = 'bold 11px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText('▲', cx - 6, cy - 8);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx + 7, cy + 2);
      ctx.lineTo(cx + 7, cy - 12);
      ctx.stroke();
      ctx.fillStyle = '#e63946';
      ctx.fillRect(cx + 7, cy - 12, 6, 4.5);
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
    } else if (toolId.startsWith('prop_') || toolId.startsWith('bldg_')) {
      const sp = toolId.startsWith('prop_')
        ? this.getModernPropSprite(
            toolId === 'prop_tree_auto' ? biome.defaultTree : (toolId.replace('prop_', '') as PropType),
            propRot
          )
        : this.getModernBuildingSprite(toolId.replace('bldg_', '') as BuildingType, theme, rot, style, 1);

      let sx = toolId.startsWith('prop_') ? 10 : 40;
      let sy = toolId.startsWith('prop_') ? 12 : 0;
      let sw = toolId.startsWith('prop_') ? sp.width - 20 : 280;
      let sh = toolId.startsWith('prop_') ? sp.height - 16 : 260;

      try {
        const spCtx = sp.getContext('2d');
        if (spCtx && typeof spCtx.getImageData === 'function') {
          const data = spCtx.getImageData(0, 0, sp.width, sp.height).data;
          let minX = sp.width;
          let minY = sp.height;
          let maxX = 0;
          let maxY = 0;
          for (let y = 0; y < sp.height; y += 2) {
            for (let x = 0; x < sp.width; x += 2) {
              if (data[(y * sp.width + x) * 4 + 3] > 18) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
              }
            }
          }
          if (maxX > minX && maxY > minY) {
            const pad = 4;
            sx = Math.max(0, minX - pad);
            sy = Math.max(0, minY - pad);
            sw = Math.min(sp.width - sx, maxX - minX + pad * 2);
            sh = Math.min(sp.height - sy, maxY - minY + pad * 2);
          }
        }
      } catch {
        // Fallback to default crop bounds
      }

      const maxW = 62;
      const maxH = 50;
      const fit = Math.min(maxW / Math.max(1, sw), maxH / Math.max(1, sh));
      const dw = sw * fit;
      const dh = sh * fit;
      ctx.drawImage(sp, sx, sy, sw, sh, (c.width - dw) / 2, (c.height - dh) / 2 + 1, dw, dh);
    }

    const url = c.toDataURL();
    this.toolThumbs.set(key, url);
    return url;
  }
}

export const proceduralSprites = new ProceduralSpriteStore();
