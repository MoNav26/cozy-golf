import type { BiomeTheme, BuildingType } from '../types';

export const BLDG_ANCHOR_X = 180;
export const BLDG_ANCHOR_Y = 204;

interface BiomeBuildingPalette {
  wallMain: string;
  wallAlt: string;
  wallDark: string;
  roofMain: string;
  roofAccent: string;
  trim: string;
  wood: string;
  stone: string;
  windowGlass: string;
  windowFrame: string;
  awningA: string;
  awningB: string;
  roofKind: string;
  flowers: string[];
  foliageCol: string;
}

const BUILDING_PALETTES: Record<BiomeTheme, BiomeBuildingPalette> = {
  parkland: {
    wallMain: '#efe7cf',
    wallAlt: '#dfd6ba',
    wallDark: '#99a88c',
    roofMain: '#634a3e',
    roofAccent: '#a34f32',
    trim: '#a8292b',
    wood: '#a88c6b',
    stone: '#c9b46d',
    windowGlass: '#32453b',
    windowFrame: '#f5f0e1',
    awningA: '#d92b2b',
    awningB: '#ffffff',
    roofKind: 'gable',
    flowers: ['#e874d4', '#f7a6ea', '#ffffff'],
    foliageCol: '#346b22',
  },
  desert: {
    wallMain: '#e8c49b',
    wallAlt: '#d6ac7e',
    wallDark: '#c29265',
    roofMain: '#b55635',
    roofAccent: '#2b7a9e',
    trim: '#2899a8',
    wood: '#855534',
    stone: '#d4b48a',
    windowGlass: '#2d3a42',
    windowFrame: '#f5dfc4',
    awningA: '#2499a8',
    awningB: '#f5e6cc',
    roofKind: 'adobe',
    flowers: ['#e63946', '#ffd166', '#ff9f43'],
    foliageCol: '#3f7d41',
  },
  links: {
    wallMain: '#b3afa2',
    wallAlt: '#969386',
    wallDark: '#7a786e',
    roofMain: '#474c57',
    roofAccent: '#6e3a32',
    trim: '#5c312b',
    wood: '#6b5642',
    stone: '#8f8c80',
    windowGlass: '#2a343b',
    windowFrame: '#d9d5c8',
    awningA: '#2b5e40',
    awningB: '#ebe6d6',
    roofKind: 'slate',
    flowers: ['#9d6bc4', '#c59ce6', '#e8d7f5'],
    foliageCol: '#3b6633',
  },
  tropical: {
    wallMain: '#f5f1e4',
    wallAlt: '#e3dec8',
    wallDark: '#d4c9a8',
    roofMain: '#c99b4a',
    roofAccent: '#239ca8',
    trim: '#1f8a96',
    wood: '#a87643',
    stone: '#e6dcc2',
    windowGlass: '#264b54',
    windowFrame: '#ffffff',
    awningA: '#20a3b0',
    awningB: '#fff9eb',
    roofKind: 'thatch',
    flowers: ['#ff5d8f', '#ffd166', '#ff7b47'],
    foliageCol: '#2e853c',
  },
};

function tintColor(color: string, delta: number): string {
  if (typeof color !== 'string') return 'rgb(0,0,0)';
  const m = color.match(/^rgba?\(([^)]+)\)$/i);
  let r: number;
  let g: number;
  let b: number;
  if (m) {
    const parts = m[1].split(',').map((s) => parseFloat(s));
    r = parts[0] || 0;
    g = parts[1] || 0;
    b = parts[2] || 0;
  } else {
    const num = parseInt(color.replace('#', ''), 16);
    r = (num >> 16) & 255;
    g = (num >> 8) & 255;
    b = num & 255;
  }
  r = Math.max(0, Math.min(255, r + delta));
  g = Math.max(0, Math.min(255, g + delta));
  b = Math.max(0, Math.min(255, b + delta));
  return `rgb(${r},${g},${b})`;
}

type Pt3 = [number, number, number];
interface Face2D {
  d: number;
  pts: Array<{ x: number; y: number }>;
  fill: string;
  stroke: boolean;
}
interface WallFaceSpec {
  fixed: number;
  normal: number;
  axis: 'x' | 'y';
  a: number;
  b: number;
  shade: number;
  light: number;
  visible: boolean;
}
interface BoxOpts {
  wall?: string;
  top?: string;
  windows?: boolean;
  doors?: boolean;
  frontCovered?: boolean;
  coverHeight?: number;
  floorH?: number;
  extra?: number;
}

const buildingCache = new Map<string, HTMLCanvasElement>();

export function clearProceduralBuildingCache(): void {
  buildingCache.clear();
}

export function renderProceduralBuilding(
  type: BuildingType,
  theme: BiomeTheme = 'parkland',
  rotation = 0,
  style = 0,
  level = 1
): HTMLCanvasElement {
  const key = `${theme}:${type}:${rotation}:${style}:${level}`;
  const cached = buildingCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 360;
  canvas.height = 300;
  const ctx = canvas.getContext('2d')!;
  const pal = BUILDING_PALETTES[theme];
  const styleDelta = style === 1 ? 14 : style === 2 ? -18 : 0;

  const wallMain = tintColor(pal.wallMain, styleDelta);
  const wallAlt = tintColor(pal.wallAlt, styleDelta);
  const roofMain = tintColor(pal.roofMain, style === 1 ? -10 : style === 2 ? 12 : 0);
  const roofAccent = tintColor(pal.roofAccent, styleDelta);
  const trim = tintColor(pal.trim, styleDelta);
  const wood = tintColor(pal.wood, styleDelta);
  const stone = tintColor(pal.stone, styleDelta);
  const windowGlass = pal.windowGlass;
  const windowFrame = pal.windowFrame;

  const isSingleTile = type === 'snackbar' || type === 'country_home' || type === 'halfway_house';
  const tileScale = isSingleTile ? 56 : 46;
  const heightScale = 48;
  const cx = BLDG_ANCHOR_X;
  const cy = BLDG_ANCHOR_Y;
  const faces: Face2D[] = [];
  const rot = ((rotation % 4) + 4) % 4;

  const rotXY = (x: number, y: number) =>
    rot === 0 ? { x, y } : rot === 1 ? { x: -y, y: x } : rot === 2 ? { x: -x, y: -y } : { x: y, y: -x };

  const proj = (x: number, y: number, z: number) => {
    const p = rotXY(x, y);
    return { x: cx + (p.x - p.y) * tileScale, y: cy + (p.x + p.y) * tileScale * 0.5 - z * heightScale };
  };

  const depthOf = (x: number, y: number, z: number) => {
    const p = rotXY(x, y);
    return p.x + p.y + z * 0.8;
  };

  const addPoly = (pts3: Pt3[], fill: string, bias = 0, stroke = true) => {
    let dSum = 0;
    for (const p of pts3) dSum += depthOf(p[0], p[1], p[2]);
    faces.push({
      d: dSum / pts3.length + bias,
      pts: pts3.map((p) => proj(p[0], p[1], p[2])),
      fill,
      stroke,
    });
  };

  const frontFacing = rot === 0 || rot === 3;
  const rightFacing = rot === 0 || rot === 1;

  const roofShade = (nx: number, ny: number): number => {
    const rn = rotXY(nx, ny);
    return Math.round((rn.y - rn.x) * 14 + (rn.x + rn.y) * 5);
  };

  const getWallFaces = (x0: number, x1: number, y0: number, y1: number): WallFaceSpec[] => {
    const raw: Array<{ fixed: number; normal: number; axis: 'x' | 'y'; a: number; b: number; nx: number; ny: number }> = [
      { fixed: y1, normal: 1, axis: 'x', a: x0, b: x1, nx: 0, ny: 1 },
      { fixed: x1, normal: 1, axis: 'y', a: y0, b: y1, nx: 1, ny: 0 },
      { fixed: y0, normal: -1, axis: 'x', a: x0, b: x1, nx: 0, ny: -1 },
      { fixed: x0, normal: -1, axis: 'y', a: y0, b: y1, nx: -1, ny: 0 },
    ];
    return raw.map((r) => {
      const rn = rotXY(r.nx, r.ny);
      const visible = rn.x + rn.y > 0;
      const shade = rn.y > 0 ? 4 : -18;
      return { fixed: r.fixed, normal: r.normal, axis: r.axis, a: r.a, b: r.b, shade, light: shade, visible };
    });
  };

  const makeFaceQuad = (face: WallFaceSpec, u0: number, u1: number, z0: number, z1: number): Pt3[] => {
    const eps = 0.008 * face.normal;
    if (face.axis === 'x') {
      const fy = face.fixed + eps;
      return [
        [u0, fy, z0],
        [u1, fy, z0],
        [u1, fy, z1],
        [u0, fy, z1],
      ];
    }
    const fx = face.fixed + eps;
    return [
      [fx, u0, z0],
      [fx, u1, z0],
      [fx, u1, z1],
      [fx, u0, z1],
    ];
  };

  const addWindows = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, opts: BoxOpts = {}) => {
    const wallFaces = getWallFaces(x0, x1, y0, y1);
    const floors = Math.max(1, Math.round((z1 - z0) / (opts.floorH || 0.72)));
    for (let fi = 0; fi < wallFaces.length; fi++) {
      const f = wallFaces[fi];
      if (!f.visible) continue;
      const span = f.b - f.a;
      if (span < 0.3) continue;
      const cols = Math.max(1, Math.min(4, Math.floor(span / 0.34)));
      for (let fl = 0; fl < floors; fl++) {
        const wz = z0 + ((z1 - z0) * (fl + 0.42)) / floors;
        for (let ci = 0; ci < cols; ci++) {
          const wu = f.a + (span * (ci + 0.5)) / cols;
          const hw = Math.min(0.15, span / (cols * 3.1));
          const hh = Math.min(0.22, (z1 - z0) / (floors * 2.5));
          const mid = (f.a + f.b) / 2;
          if (
            (opts.doors && (fi === 0 || fi === 2) && fl === 0 && Math.abs(wu - mid) < span * 0.24) ||
            (opts.frontCovered && fi === 0 && wz - hh < (opts.coverHeight || 0.9)) ||
            (opts.frontCovered && fi === 0 && fl === 0)
          ) {
            continue;
          }
          // Outer window frame + projecting sill & lintel
          addPoly(makeFaceQuad(f, wu - hw, wu + hw, wz - hh, wz + hh), windowFrame, 0.04, false);
          addPoly(makeFaceQuad(f, wu - hw * 1.12, wu + hw * 1.12, wz - hh - 0.025, wz - hh + 0.015), tintColor(stone, -10), 0.048, false);
          addPoly(makeFaceQuad(f, wu - hw * 1.06, wu + hw * 1.06, wz + hh - 0.012, wz + hh + 0.024), tintColor(trim, -8), 0.048, false);
          // Glass pane with warm glow tint & sky reflection stripe
          addPoly(makeFaceQuad(f, wu - hw * 0.72, wu + hw * 0.72, wz - hh * 0.72, wz + hh * 0.72), windowGlass, 0.052, false);
          addPoly(makeFaceQuad(f, wu - hw * 0.56, wu + hw * 0.56, wz - hh * 0.62, wz - hh * 0.14), 'rgba(255, 212, 128, 0.24)', 0.056, false);
          addPoly(makeFaceQuad(f, wu - hw * 0.62, wu - hw * 0.15, wz + hh * 0.15, wz + hh * 0.62), 'rgba(186, 232, 255, 0.28)', 0.057, false);
          // Cross mullions
          addPoly(makeFaceQuad(f, wu - 0.011, wu + 0.011, wz - hh * 0.72, wz + hh * 0.72), windowFrame, 0.06, false);
          addPoly(makeFaceQuad(f, wu - hw * 0.72, wu + hw * 0.72, wz - 0.011, wz + 0.011), windowFrame, 0.06, false);
        }
      }
    }
  };

  const addDoors = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => {
    const wallFaces = getWallFaces(x0, x1, y0, y1);
    for (const f of [wallFaces[0], wallFaces[2]]) {
      if (!f.visible) continue;
      const mid = (f.a + f.b) / 2;
      const hw = f.b - f.a > 1 ? 0.17 : 0.12;
      const topZ = Math.min(z1, z0 + 0.52);
      const bias = 0.08;
      // Stone entrance step
      addPoly(makeFaceQuad(f, mid - hw - 0.07, mid + hw + 0.07, z0, z0 + 0.045), tintColor(stone, f.shade + 6), bias - 0.01, false);
      // Trim casing, paneled wood door, transom light, and brass handle
      addPoly(makeFaceQuad(f, mid - hw - 0.04, mid + hw + 0.04, z0 + 0.04, topZ), '#6b4528', bias, false);
      addPoly(makeFaceQuad(f, mid - hw, mid + hw, z0 + 0.04, topZ - 0.04), '#3d291c', bias + 0.02, false);
      addPoly(makeFaceQuad(f, mid - hw * 0.72, mid + hw * 0.72, topZ - 0.14, topZ - 0.055), 'rgba(255, 224, 150, 0.55)', bias + 0.03, false);
      addPoly(makeFaceQuad(f, mid - 0.01, mid + 0.01, z0 + 0.05, topZ - 0.15), '#593b27', bias + 0.03, false);
      addPoly(makeFaceQuad(f, mid + hw * 0.42, mid + hw * 0.62, z0 + 0.19, z0 + 0.23), '#f2d16b', bias + 0.04, false);
    }
  };

  const addBox = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, opts: BoxOpts = {}) => {
    const wallCol = opts.wall || wallMain;
    const extra = opts.extra || 0;
    const wallFaces = getWallFaces(x0, x1, y0, y1);
    const hSpan = z1 - z0;
    for (const f of wallFaces) {
      if (!f.visible) continue;
      const pts: Pt3[] =
        f.axis === 'x'
          ? [
              [f.a, f.fixed, z0],
              [f.b, f.fixed, z0],
              [f.b, f.fixed, z1],
              [f.a, f.fixed, z1],
            ]
          : [
              [f.fixed, f.a, z0],
              [f.fixed, f.b, z0],
              [f.fixed, f.b, z1],
              [f.fixed, f.a, z1],
            ];
      addPoly(pts, tintColor(wallCol, f.shade), extra);

      // Grounded stone plinth & top frieze course on main architectural masses
      if (z0 === 0 && hSpan >= 0.65 && f.b - f.a >= 0.45) {
        addPoly(makeFaceQuad(f, f.a, f.b, 0, 0.07), tintColor(stone, f.shade - 8), extra + 0.015, false);
      }
      if (hSpan >= 0.6 && f.b - f.a >= 0.55 && opts.windows !== false) {
        // Subtle under-eave shadow trim strip at roof line
        addPoly(makeFaceQuad(f, f.a, f.b, z1 - 0.035, z1), tintColor(wallCol, f.shade - 18), extra + 0.02, false);
      }
    }
    addPoly(
      [
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
      opts.top || tintColor(wallCol, 12),
      extra + 0.12
    );
    if (opts.windows !== false) addWindows(x0, x1, y0, y1, z0, z1, opts);
    if (opts.doors) addDoors(x0, x1, y0, y1, z0, z1);
  };

  const addRoofDetail = (p0: Pt3, p1: Pt3, p2: Pt3, p3: Pt3, col: string, slopeShade: number) => {
    const lineCol = tintColor(col, slopeShade + (pal.roofKind === 'adobe' ? -24 : -18));
    const rows = pal.roofKind === 'thatch' ? 3 : 4;
    for (let r = 1; r < rows; r++) {
      const t0 = r / rows;
      const t1 = Math.min(0.98, t0 + 0.055);
      const lerp = (a: Pt3, b: Pt3, t: number): Pt3 => [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t + 0.008,
      ];
      addPoly([lerp(p0, p3, t0), lerp(p1, p2, t0), lerp(p1, p2, t1), lerp(p0, p3, t1)], lineCol, 0.63, false);
    }
  };

  const addTriRoofDetail = (p0: Pt3, p1: Pt3, apex: Pt3, col: string, slopeShade: number) => {
    const lineCol = tintColor(col, slopeShade + (pal.roofKind === 'adobe' ? -24 : -18));
    const rows = pal.roofKind === 'thatch' ? 3 : 4;
    const lerp = (a: Pt3, b: Pt3, t: number): Pt3 => [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t + 0.008,
    ];
    for (let r = 1; r < rows; r++) {
      const t0 = r / rows;
      const t1 = Math.min(0.95, t0 + 0.055);
      addPoly([lerp(p0, apex, t0), lerp(p1, apex, t0), lerp(p1, apex, t1), lerp(p0, apex, t1)], lineCol, 0.58, false);
    }
  };

  const addGableRoof = (
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    zBase: number,
    height: number,
    ridgeAxis: 'x' | 'y',
    overhang: number,
    color: string
  ) => {
    const rx0 = x0 - overhang;
    const rx1 = x1 + overhang;
    const ry0 = y0 - overhang;
    const ry1 = y1 + overhang;
    if (ridgeAxis === 'x') {
      const ym = (y0 + y1) / 2;
      const backA: Pt3 = [rx0, ry0, zBase];
      const backB: Pt3 = [rx1, ry0, zBase];
      const backC: Pt3 = [rx1, ym, zBase + height];
      const backD: Pt3 = [rx0, ym, zBase + height];
      const frontA: Pt3 = [rx0, ry1, zBase];
      const frontB: Pt3 = [rx1, ry1, zBase];
      const shBack = roofShade(0, -1);
      const shFront = roofShade(0, 1);
      addPoly([backA, backB, backC, backD], tintColor(color, shBack), 0.6);
      addPoly([frontA, frontB, backC, backD], tintColor(color, shFront), 0.6);
      addRoofDetail(backA, backB, backC, backD, color, shBack);
      addRoofDetail(frontA, frontB, backC, backD, color, shFront);
      addPoly([[rx0, ym - 0.03, zBase + height], [rx1, ym - 0.03, zBase + height], [rx1, ym + 0.03, zBase + height + 0.025], [rx0, ym + 0.03, zBase + height + 0.025]], tintColor(color, 24), 0.68, false);
      const gFaces = getWallFaces(x0, x1, y0, y1);
      if (gFaces[3].visible) addPoly([[x0, y0, zBase], [x0, y1, zBase], [x0, ym, zBase + height]], tintColor(wallAlt, gFaces[3].shade), 0.15);
      if (gFaces[1].visible) addPoly([[x1, y0, zBase], [x1, y1, zBase], [x1, ym, zBase + height]], tintColor(wallAlt, gFaces[1].shade), 0.15);
    } else {
      const xm = (x0 + x1) / 2;
      const leftA: Pt3 = [rx0, ry0, zBase];
      const leftB: Pt3 = [rx0, ry1, zBase];
      const leftC: Pt3 = [xm, ry1, zBase + height];
      const leftD: Pt3 = [xm, ry0, zBase + height];
      const rightA: Pt3 = [rx1, ry0, zBase];
      const rightB: Pt3 = [rx1, ry1, zBase];
      const shLeft = roofShade(-1, 0);
      const shRight = roofShade(1, 0);
      addPoly([leftA, leftB, leftC, leftD], tintColor(color, shLeft), 0.6);
      addPoly([rightA, rightB, leftC, leftD], tintColor(color, shRight), 0.6);
      addRoofDetail(leftA, leftB, leftC, leftD, color, shLeft);
      addRoofDetail(rightA, rightB, leftC, leftD, color, shRight);
      addPoly([[xm - 0.03, ry0, zBase + height], [xm - 0.03, ry1, zBase + height], [xm + 0.03, ry1, zBase + height + 0.025], [xm + 0.03, ry0, zBase + height + 0.025]], tintColor(color, 24), 0.68, false);
      const gFaces = getWallFaces(x0, x1, y0, y1);
      if (gFaces[2].visible) addPoly([[x0, y0, zBase], [x1, y0, zBase], [xm, y0, zBase + height]], tintColor(wallAlt, gFaces[2].shade), 0.15);
      if (gFaces[0].visible) addPoly([[x0, y1, zBase], [x1, y1, zBase], [xm, y1, zBase + height]], tintColor(wallAlt, gFaces[0].shade), 0.15);
    }
  };

  const addHipRoof = (
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    zBase: number,
    height: number,
    overhang: number,
    color: string
  ) => {
    const rx0 = x0 - overhang;
    const rx1 = x1 + overhang;
    const ry0 = y0 - overhang;
    const ry1 = y1 + overhang;
    const xm0 = x0 + (x1 - x0) * 0.26;
    const xm1 = x0 + (x1 - x0) * 0.74;
    const ym = (y0 + y1) / 2;
    const pBackA: Pt3 = [rx0, ry0, zBase];
    const pBackB: Pt3 = [rx1, ry0, zBase];
    const pFrontA: Pt3 = [rx0, ry1, zBase];
    const pFrontB: Pt3 = [rx1, ry1, zBase];
    const r0: Pt3 = [xm0, ym, zBase + height];
    const r1: Pt3 = [xm1, ym, zBase + height];
    const shBack = roofShade(0, -1);
    const shFront = roofShade(0, 1);
    const shLeft = roofShade(-1, 0);
    const shRight = roofShade(1, 0);
    addPoly([pBackA, pBackB, r1, r0], tintColor(color, shBack), 0.6);
    addPoly([pFrontA, pFrontB, r1, r0], tintColor(color, shFront), 0.6);
    addPoly([pBackA, pFrontA, r0], tintColor(color, shLeft), 0.55);
    addPoly([pBackB, pFrontB, r1], tintColor(color, shRight), 0.55);
    addRoofDetail(pBackA, pBackB, r1, r0, color, shBack);
    addRoofDetail(pFrontA, pFrontB, r1, r0, color, shFront);
    addTriRoofDetail(pBackA, pFrontA, r0, color, shLeft);
    addTriRoofDetail(pBackB, pFrontB, r1, color, shRight);
    addPoly([[xm0, ym - 0.03, zBase + height], [xm1, ym - 0.03, zBase + height], [xm1, ym + 0.03, zBase + height + 0.025], [xm0, ym + 0.03, zBase + height + 0.025]], tintColor(color, 26), 0.68, false);
  };

  const addPyramidRoof = (mx: number, my: number, span: number, zBase: number, height: number, color: string) => {
    const x0 = mx - span / 2;
    const x1 = mx + span / 2;
    const y0 = my - span / 2;
    const y1 = my + span / 2;
    addPoly([[x0, y0, zBase], [x1, y0, zBase], [mx, my, zBase + height]], tintColor(color, roofShade(0, -1)), 0.7);
    addPoly([[x0, y1, zBase], [x1, y1, zBase], [mx, my, zBase + height]], tintColor(color, roofShade(0, 1)), 0.7);
    addPoly([[x0, y0, zBase], [x0, y1, zBase], [mx, my, zBase + height]], tintColor(color, roofShade(-1, 0)), 0.7);
    addPoly([[x1, y0, zBase], [x1, y1, zBase], [mx, my, zBase + height]], tintColor(color, roofShade(1, 0)), 0.7);
  };

  const addChimney = (mx: number, my: number, zBase: number, r = 0.14, h = 0.55) => {
    addBox(mx - r, mx + r, my - r, my + r, zBase, zBase + h, { wall: stone, top: tintColor(stone, -14), windows: false });
    addPoly(
      [
        [mx - r * 1.25, my - r * 1.25, zBase + h],
        [mx + r * 1.25, my - r * 1.25, zBase + h],
        [mx + r * 1.25, my + r * 1.25, zBase + h],
        [mx - r * 1.25, my + r * 1.25, zBase + h],
      ],
      tintColor(stone, -24),
      0.8
    );
  };

  const addPorch = (x0: number, x1: number, yFront: number, zBase: number, depth: number, postStep: number) => {
    const pBias = frontFacing ? 0.14 : 0;
    addBox(x0, x1, yFront, yFront + depth, zBase, zBase + 0.09, { wall: wood, top: tintColor(wood, 16), windows: false, extra: pBias * 0.5 });
    const count = Math.max(2, Math.round((x1 - x0) / (postStep || 0.45)));
    for (let i = 0; i <= count; i++) {
      const px = x0 + ((x1 - x0) * i) / count;
      addBox(px - 0.04, px + 0.04, yFront + depth - 0.05, yFront + depth + 0.03, zBase, zBase + 0.72, {
        wall: wood,
        top: trim,
        windows: false,
        extra: pBias,
      });
    }
    addPoly(
      [
        [x0 - 0.08, yFront - 0.02, zBase + 0.88],
        [x1 + 0.08, yFront - 0.02, zBase + 0.88],
        [x1 + 0.08, yFront + depth + 0.1, zBase + 0.72],
        [x0 - 0.08, yFront + depth + 0.1, zBase + 0.72],
      ],
      tintColor(roofMain, roofShade(0, 1)),
      frontFacing ? 0.22 : 0.08
    );
  };

  const addAwning = (x0: number, x1: number, yFront: number, zTop: number, depth: number, colA: string, colB: string) => {
    const segs = Math.max(3, Math.round((x1 - x0) / 0.22));
    for (let i = 0; i < segs; i++) {
      const ax0 = x0 + ((x1 - x0) * i) / segs;
      const ax1 = x0 + ((x1 - x0) * (i + 1)) / segs;
      addPoly(
        [
          [ax0, yFront, zTop],
          [ax1, yFront, zTop],
          [ax1, yFront + depth, zTop - 0.22],
          [ax0, yFront + depth, zTop - 0.22],
        ],
        i % 2 ? colA : colB,
        frontFacing ? 0.24 : 0.05,
        false
      );
    }
  };

  const addSignage = (mx: number, yFront: number, zBase: number, w: number, h: number, color = trim) => {
    if (!frontFacing) return;
    addPoly(
      [
        [mx - w / 2, yFront + 0.015, zBase],
        [mx + w / 2, yFront + 0.015, zBase],
        [mx + w / 2, yFront + 0.015, zBase + h],
        [mx - w / 2, yFront + 0.015, zBase + h],
      ],
      color,
      0.28,
      false
    );
    addPoly(
      [
        [mx - w * 0.36, yFront + 0.024, zBase + h * 0.26],
        [mx + w * 0.36, yFront + 0.024, zBase + h * 0.26],
        [mx + w * 0.36, yFront + 0.024, zBase + h * 0.7],
        [mx - w * 0.36, yFront + 0.024, zBase + h * 0.7],
      ],
      tintColor(color, -25),
      0.3,
      false
    );
  };

  const addGardenBed = (x0: number, x1: number, y0: number, y1: number, zBase = 0) => {
    const gBias = frontFacing ? 0.14 : 0;
    addBox(x0, x1, y0, y1, zBase, zBase + 0.08, { wall: tintColor(stone, -10), top: '#3c2a1b', windows: false, extra: gBias });
    const lenX = x1 - x0;
    const lenY = y1 - y0;
    const alongX = lenX >= lenY;
    const count = Math.max(2, Math.floor((alongX ? lenX : lenY) / 0.14));
    for (let i = 0; i < count; i++) {
      const f = (i + 0.5) / count;
      const hx = alongX ? x0 + lenX * f : (x0 + x1) * 0.5;
      const hy = alongX ? (y0 + y1) * 0.5 : y0 + lenY * f;
      addBox(hx - 0.055, hx + 0.055, hy - 0.055, hy + 0.055, zBase + 0.08, zBase + 0.19, {
        wall: i % 2 ? pal.foliageCol : tintColor(pal.foliageCol, 14),
        top: tintColor(pal.foliageCol, 22),
        windows: false,
        extra: gBias + 0.04,
      });
      const flCol = pal.flowers[i % pal.flowers.length];
      addPoly(
        [
          [hx - 0.025, hy - 0.025, zBase + 0.2],
          [hx + 0.025, hy - 0.025, zBase + 0.2],
          [hx + 0.025, hy + 0.025, zBase + 0.2],
          [hx - 0.025, hy + 0.025, zBase + 0.2],
        ],
        flCol,
        gBias + 0.08,
        false
      );
    }
  };

  // Two-layer isometric footprint contact + ambient directional shadow
  const shR = isSingleTile ? 0.84 : 1.24;
  const drawIsoShadow = (ox: number, oy: number, r: number, alpha: number) => {
    const c0 = proj(-r, -r, 0);
    const c1 = proj(r, -r, 0);
    const c2 = proj(r, r, 0);
    const c3 = proj(-r, r, 0);
    ctx.fillStyle = `rgba(8, 16, 10, ${alpha})`;
    ctx.beginPath();
    ctx.moveTo(c0.x + ox, c0.y + oy);
    ctx.lineTo(c1.x + ox, c1.y + oy);
    ctx.lineTo(c2.x + ox, c2.y + oy);
    ctx.lineTo(c3.x + ox, c3.y + oy);
    ctx.closePath();
    ctx.fill();
  };
  drawIsoShadow(9, 5, shR * 1.07, 0.15);
  drawIsoShadow(3, 2, shR, 0.24);

  if (type === 'clubhouse') {
    addBox(-0.92, 0.92, -0.7, 0.7, 0, 1.32, { doors: true, frontCovered: true, coverHeight: 0.98 });
    addHipRoof(-0.92, 0.92, -0.7, 0.7, 1.32, 0.55, 0.11, roofMain);
    addBox(-1.18, -0.94, -0.6, 0.5, 0, 0.95, { wall: wallAlt, top: roofMain, windows: true });
    addBox(0.94, 1.18, -0.6, 0.5, 0, 0.95, { wall: wallAlt, top: roofMain, windows: true });
    addBox(0.39, 0.57, -0.16, -0.02, 1.32, 1.32 + 0.78, { wall: wallAlt, windows: true });
    addPyramidRoof(0.48, -0.09, 0.28, 1.32 + 0.78, 0.42, roofMain);
    addSignage(0, 0.7 + 0.02, 1.32 - 0.3, 0.36, 0.15, trim);
    addPorch(-0.92 + 0.1, 0.92 - 0.1, 0.7, 0, 0.34, 0.48);
    addGardenBed(-0.88, -0.28, 0.7 + 0.34, 0.7 + 0.48);
    addGardenBed(0.28, 0.88, 0.7 + 0.34, 0.7 + 0.48);
    addChimney(-0.58, -0.18, 1.32 + 0.3, 0.13, 0.5);
  } else if (type === 'proshop') {
    addBox(-0.8, 0.72, -0.55, 0.56, 0, 1.02, { doors: true, frontCovered: true, coverHeight: 0.96 });
    addGableRoof(-0.8, 0.72, -0.55, 0.56, 1.02, 0.48, 'x', 0.12, roofMain);
    addBox(0.68, 0.95, -0.42, 0.34, 0, 0.72, { wall: wallAlt, top: roofMain, windows: true });
    addSignage(0.22, 0.56 + 0.02, 1.02 - 0.12, 0.3, 0.1, trim);
    addPorch(-0.8 + 0.08, 0.72 - 0.12, 0.56, 0, 0.3, 0.4);
    addGardenBed(0.72, 0.96, 0.34, 0.48);
    addChimney(-0.42, 0.12, 1.02 + 0.26, 0.1, 0.4);
  } else if (type === 'snackbar') {
    addBox(-0.52, 0.54, -0.4, 0.4, 0, 0.82, { doors: true, frontCovered: true, coverHeight: 0.84 });
    addGableRoof(-0.52, 0.54, -0.4, 0.4, 0.82, 0.36, 'x', 0.1, roofMain);
    addAwning(-0.52 + 0.04, 0.54 - 0.04, 0.4 + 0.02, 0.82 - 0.12, 0.3, pal.awningA, pal.awningB);
    addSignage(0.02, 0.4 + 0.025, 0.82 - 0.08, 0.32, 0.08, trim);
    addBox(-0.72, -0.54, -0.24, 0.3, 0, 0.45, { wall: wallAlt, top: roofMain, windows: false });
    addGardenBed(-0.5, -0.18, 0.4 + 0.03, 0.4 + 0.16);
  } else if (type === 'hotel') {
    addBox(-0.95, 0.95, -0.7, 0.68, 0, 2.18, { doors: true, frontCovered: true, coverHeight: 0.98, floorH: 0.74 });
    addHipRoof(-0.95, 0.95, -0.7, 0.68, 2.18, 0.48, 0.12, roofMain);
    addBox(-1.3, -0.98, -0.58, 0.42, 0, 1.38, { wall: wallAlt, top: tintColor(roofMain, 8), windows: true });
    addHipRoof(-1.3, -0.98, -0.58, 0.42, 1.38, 0.34, 0.08, roofMain);
    addBox(0.98, 1.3, -0.58, 0.42, 0, 1.38, { wall: wallAlt, top: tintColor(roofMain, 8), windows: true });
    addHipRoof(0.98, 1.3, -0.58, 0.42, 1.38, 0.34, 0.08, roofMain);
    addBox(-0.35, 0.35, 0.68, 0.68 + 0.28, 0, 0.12, { wall: trim, top: tintColor(trim, 8), windows: false });
    const hBias = frontFacing ? 0.14 : 0;
    for (const px of [-0.3, 0.3]) {
      addBox(px - 0.04, px + 0.04, 0.68 + 0.2, 0.68 + 0.27, 0.08, 0.72, {
        wall: trim,
        top: trim,
        windows: false,
        extra: hBias,
      });
    }
    addBox(-0.4, 0.4, 0.68 + 0.02, 0.68 + 0.32, 0.72, 0.8, {
      wall: tintColor(trim, 8),
      top: tintColor(roofMain, 12),
      windows: false,
      extra: hBias + 0.04,
    });
    addSignage(0, 0.68 + 0.335, 0.8, 0.38, 0.12, trim);
    addGardenBed(-0.92, -0.42, 0.68 + 0.03, 0.68 + 0.18);
    addGardenBed(0.42, 0.92, 0.68 + 0.03, 0.68 + 0.18);
    addChimney(-0.5, -0.2, 2.18 + 0.28, 0.13, 0.42);
    addChimney(0.52, -0.22, 2.18 + 0.28, 0.13, 0.42);
  } else if (type === 'marina') {
    addBox(-0.6, 0.55, -0.4, 0.45, 0, 1.12, { doors: true });
    addHipRoof(-0.6, 0.55, -0.4, 0.45, 1.12, 0.38, 0.1, roofMain);
    addBox(0.38, 0.72, -0.35, -0.02, 0, 1.48, { wall: wallAlt, top: roofMain, windows: true });
    addPyramidRoof(0.55, -0.18, 0.3, 1.48, 0.34, roofMain);
    addBox(-0.95, -0.62, -0.18, 0.44, 0, 0.62, { wall: wallAlt, top: roofMain, windows: false });
    addBox(-0.75, 1.05, 0.45 + 0.02, 0.45 + 0.68, 0, 0.1, { wall: wood, top: tintColor(wood, 18), windows: false });
    for (const px of [-0.68, -0.2, 0.3, 0.78]) {
      addBox(px - 0.035, px + 0.035, 0.45 + 0.04, 0.45 + 0.11, 0, 0.42, { wall: wood, top: trim, windows: false });
      addBox(px - 0.035, px + 0.035, 0.45 + 0.58, 0.45 + 0.65, 0, 0.42, { wall: wood, top: trim, windows: false });
    }
    addSignage(0.04, 0.45 + 0.025, 1.12 - 0.42, 0.28, 0.12, trim);
  } else if (type === 'driving_range') {
    addBox(-0.78, 0.78, -0.42, 0.3, 0, 0.64, { doors: true });
    addGableRoof(-0.78, 0.78, -0.42, 0.3, 0.64, 0.3, 'x', 0.1, roofMain);
    addBox(-0.78 - 0.2, 0.78 + 0.2, 0.3 + 0.06, 0.3 + 0.14, 0, 0.06, {
      wall: wood,
      top: tintColor(wood, 14),
      windows: false,
    });
    for (const px of [-0.72, -0.24, 0.24, 0.72]) {
      addBox(px - 0.035, px + 0.035, 0.3 + 0.09, 0.3 + 0.15, 0.06, 0.78, { wall: wood, top: trim, windows: false });
    }
    addBox(-0.78 - 0.2, 0.78 + 0.2, 0.3 + 0.09, 0.3 + 0.15, 0.78, 0.84, {
      wall: wood,
      top: tintColor(wood, 16),
      windows: false,
    });
    for (const px of [-0.52, -0.18, 0.18, 0.52]) {
      addBox(px - 0.09, px + 0.09, 0.3 + 0.2, 0.3 + 0.42, 0, 0.035, {
        wall: tintColor(wood, 6),
        top: tintColor(wood, 20),
        windows: false,
      });
    }
    const netY = -0.42 - 0.53;
    addPoly([[-0.75, netY, 0.06], [0.75, netY, 0.06], [0.75, netY, 1.08], [-0.75, netY, 1.08]], 'rgba(236, 225, 154, 0.17)', 0.04, false);
    for (const px of [-0.7, -0.35, 0, 0.35, 0.7]) {
      addBox(px - 0.025, px + 0.025, netY - 0.025, netY + 0.025, 0, 1.15, { wall: wood, top: trim, windows: false });
    }
    addBox(-0.7, 0.7, netY - 0.035, netY + 0.035, 1.15, 1.2, { wall: wood, top: tintColor(wood, 12), windows: false });
    for (const nz of [0.18, 0.4, 0.62, 0.84, 1.04]) {
      addPoly([[-0.75, netY - 0.004, nz], [0.75, netY - 0.004, nz], [0.75, netY - 0.004, nz + 0.012], [-0.75, netY - 0.004, nz + 0.012]], 'rgba(245, 238, 190, 0.36)', 0.05, false);
    }
    for (const nx of [-0.52, -0.18, 0.18, 0.52]) {
      addPoly([[nx - 0.008, netY - 0.006, 0.08], [nx + 0.008, netY - 0.006, 0.08], [nx + 0.008, netY - 0.006, 1.06], [nx - 0.008, netY - 0.006, 1.06]], 'rgba(245, 238, 190, 0.3)', 0.05, false);
    }
    addSignage(0, 0.3 + 0.025, 0.64 - 0.18, 0.34, 0.1, trim);
  } else if (type === 'cart_garage') {
    addBox(-0.8, 0.8, -0.55, 0.55, 0, 0.82, { doors: false, windows: false });
    const cgFaces = getWallFaces(-0.8, 0.8, -0.55, 0.55);
    if (cgFaces[2].visible) {
      for (const wu of [-0.5, 0, 0.5]) {
        addPoly(makeFaceQuad(cgFaces[2], wu - 0.1, wu + 0.1, 0.58, 0.72), windowFrame, 0.045, false);
        addPoly(makeFaceQuad(cgFaces[2], wu - 0.075, wu + 0.075, 0.595, 0.705), windowGlass, 0.055, false);
      }
      addPoly(makeFaceQuad(cgFaces[2], -0.1, 0.1, 0, 0.5), windowFrame, 0.045, false);
      addPoly(makeFaceQuad(cgFaces[2], -0.075, 0.075, 0, 0.46), tintColor(wood, -16), 0.055, false);
    }
    if (cgFaces[3].visible) {
      for (const wu of [-0.27, 0.2]) {
        addPoly(makeFaceQuad(cgFaces[3], wu - 0.1, wu + 0.1, 0.58, 0.72), windowFrame, 0.045, false);
        addPoly(makeFaceQuad(cgFaces[3], wu - 0.075, wu + 0.075, 0.595, 0.705), windowGlass, 0.055, false);
      }
    }
    addGableRoof(-0.8, 0.8, -0.55, 0.55, 0.82, 0.38, 'x', 0.1, roofMain);
    if (frontFacing) {
      for (const bx of [-0.45, 0, 0.45]) {
        addPoly([[bx - 0.17, 0.55 + 0.012, 0.05], [bx + 0.17, 0.55 + 0.012, 0.05], [bx + 0.17, 0.55 + 0.012, 0.54], [bx - 0.17, 0.55 + 0.012, 0.54]], tintColor(trim, -8), 0.06, false);
        addPoly([[bx - 0.14, 0.55 + 0.02, 0.12], [bx + 0.14, 0.55 + 0.02, 0.12], [bx + 0.14, 0.55 + 0.02, 0.48], [bx - 0.14, 0.55 + 0.02, 0.48]], tintColor(wood, 8), 0.07, false);
        for (let s = 1; s < 4; s++) {
          const sz = 0.12 + s * 0.09;
          addPoly([[bx - 0.14, 0.55 + 0.025, sz], [bx + 0.14, 0.55 + 0.025, sz], [bx + 0.14, 0.55 + 0.025, sz + 0.01], [bx - 0.14, 0.55 + 0.025, sz + 0.01]], tintColor(wood, -15), 0.08, false);
        }
      }
      for (const wx of [-0.5, 0.5]) {
        addPoly([[wx - 0.1, 0.55 + 0.02, 0.58], [wx + 0.1, 0.55 + 0.02, 0.58], [wx + 0.1, 0.55 + 0.02, 0.72], [wx - 0.1, 0.55 + 0.02, 0.72]], windowFrame, 0.05, false);
        addPoly([[wx - 0.075, 0.55 + 0.026, 0.595], [wx + 0.075, 0.55 + 0.026, 0.595], [wx + 0.075, 0.55 + 0.026, 0.705], [wx - 0.075, 0.55 + 0.026, 0.705]], windowGlass, 0.06, false);
      }
    }
    if (rightFacing) {
      for (const by of [-0.27, 0.2]) {
        addPoly([[0.8 + 0.012, by - 0.17, 0.05], [0.8 + 0.012, by + 0.17, 0.05], [0.8 + 0.012, by + 0.17, 0.54], [0.8 + 0.012, by - 0.17, 0.54]], tintColor(trim, -8), 0.06, false);
        addPoly([[0.8 + 0.02, by - 0.14, 0.12], [0.8 + 0.02, by + 0.14, 0.12], [0.8 + 0.02, by + 0.14, 0.48], [0.8 + 0.02, by - 0.14, 0.48]], tintColor(wood, 8), 0.07, false);
        for (let s = 1; s < 4; s++) {
          const sz = 0.12 + s * 0.09;
          addPoly([[0.8 + 0.025, by - 0.14, sz], [0.8 + 0.025, by + 0.14, sz], [0.8 + 0.025, by + 0.14, sz + 0.01], [0.8 + 0.025, by - 0.14, sz + 0.01]], tintColor(wood, -15), 0.08, false);
        }
      }
      for (const wy of [-0.27, 0.2]) {
        addPoly([[0.8 + 0.02, wy - 0.09, 0.58], [0.8 + 0.02, wy + 0.09, 0.58], [0.8 + 0.02, wy + 0.09, 0.72], [0.8 + 0.02, wy - 0.09, 0.72]], windowFrame, 0.05, false);
        addPoly([[0.8 + 0.026, wy - 0.065, 0.595], [0.8 + 0.026, wy + 0.065, 0.595], [0.8 + 0.026, wy + 0.065, 0.705], [0.8 + 0.026, wy - 0.065, 0.705]], windowGlass, 0.06, false);
      }
    }
    addBox(-0.8 + 0.1, 0.8 - 0.1, -0.55 - 0.02, -0.55 + 0.04, 0.8, 0.86, { wall: trim, top: trim, windows: false });
  } else if (type === 'country_home') {
    addBox(-0.58, 0.56, -0.44, 0.42, 0, 0.92, { doors: true, frontCovered: true, coverHeight: 0.96 });
    addGableRoof(-0.58, 0.56, -0.44, 0.42, 0.92, 0.42, 'y', 0.1, roofMain);
    addBox(-0.8, -0.58, -0.22, 0.22, 0, 0.62, { wall: wallAlt, top: roofMain, windows: false });
    addPorch(-0.58 + 0.05, 0.56 - 0.1, 0.42, 0, 0.25, 0.38);
    addGardenBed(-0.52, 0.46, 0.42 + 0.26, 0.42 + 0.38);
    addChimney(0.3, -0.1, 0.92 + 0.24, 0.11, 0.44);
    addBox(-0.54, -0.34, 0.42 + 0.02, 0.42 + 0.1, 0.06, 0.2, { wall: tintColor(wood, 4), top: trim, windows: false });
  } else if (type === 'castle') {
    addBox(-0.92, 0.92, -0.72, 0.72, 0, 0.6, { wall: stone, top: tintColor(stone, -8), windows: false });
    for (const [tx, ty] of [
      [-0.92, -0.72],
      [0.92, -0.72],
      [-0.92, 0.72],
      [0.92, 0.72],
    ]) {
      addBox(tx - 0.16, tx + 0.16, ty - 0.16, ty + 0.16, 0, 1.18, { wall: tintColor(stone, -6), top: tintColor(stone, 6), windows: false });
      for (const [cxOff, cyOff] of [
        [-0.16, -0.16],
        [0.16, -0.16],
        [-0.16, 0.16],
        [0.16, 0.16],
      ]) {
        addBox(tx + cxOff - 0.06, tx + cxOff + 0.06, ty + cyOff - 0.06, ty + cyOff + 0.06, 1.18, 1.34, {
          wall: stone,
          top: tintColor(stone, -10),
          windows: false,
        });
      }
    }
    addBox(-0.45, 0.45, -0.2, 0.35, 0.6, 0.6 + 0.72, { wall: tintColor(stone, 4), top: tintColor(stone, 10), windows: true, doors: false });
    addBox(-0.55, 0.55, -0.28, 0.42, 0.6 + 0.72, 0.6 + 0.82, { wall: trim, top: trim, windows: false });
    for (const mx of [-0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75]) {
      for (const my of [-0.72, 0.72]) {
        addBox(mx - 0.06, mx + 0.06, my - 0.06, my + 0.06, 0.6, 0.6 + 0.18, {
          wall: stone,
          top: tintColor(stone, -10),
          windows: false,
        });
      }
    }
    for (const my of [-0.46, -0.15, 0.15, 0.46]) {
      for (const mx of [-0.92, 0.92]) {
        addBox(mx - 0.06, mx + 0.06, my - 0.06, my + 0.06, 0.6, 0.6 + 0.18, {
          wall: stone,
          top: tintColor(stone, -10),
          windows: false,
        });
      }
    }
    addGardenBed(-0.68, -0.22, 0.72 + 0.02, 0.72 + 0.14);
    addGardenBed(0.22, 0.68, 0.72 + 0.02, 0.72 + 0.14);
    if (frontFacing) {
      addPoly([[-0.18, 0.72 + 0.012, 0], [0.18, 0.72 + 0.012, 0], [0.18, 0.72 + 0.012, 0.52], [-0.18, 0.72 + 0.012, 0.52]], tintColor(stone, -20), 0.07, false);
      addPoly([[-0.13, 0.72 + 0.018, 0], [0.13, 0.72 + 0.018, 0], [0.13, 0.72 + 0.018, 0.47], [-0.13, 0.72 + 0.018, 0.47]], tintColor(wood, -28), 0.09, false);
      for (const gx of [-0.07, 0, 0.07]) {
        addPoly([[gx - 0.008, 0.72 + 0.024, 0.02], [gx + 0.008, 0.72 + 0.024, 0.02], [gx + 0.008, 0.72 + 0.024, 0.46], [gx - 0.008, 0.72 + 0.024, 0.46]], '#26292e', 0.11, false);
      }
      for (const gz of [0.14, 0.28, 0.4]) {
        addPoly([[-0.13, 0.72 + 0.024, gz], [0.13, 0.72 + 0.024, gz], [0.13, 0.72 + 0.024, gz + 0.016], [-0.13, 0.72 + 0.024, gz + 0.016]], '#26292e', 0.11, false);
      }
    }
  } else if (type === 'casino') {
    addBox(-0.9, 0.9, -0.65, 0.65, 0, 1.58, { doors: true, frontCovered: true, coverHeight: 0.96, floorH: 0.68 });
    addHipRoof(-0.9, 0.9, -0.65, 0.65, 1.58, 0.42, 0.12, tintColor(trim, -8));
    addBox(-0.45, 0.45, -0.45, 0.1, 1.58, 1.58 + 0.52, { wall: roofAccent, top: tintColor(roofAccent, 12), windows: false });
    addPyramidRoof(0, -0.18, 0.75, 1.58 + 0.52, 0.5, roofAccent);
    const cBias = frontFacing ? 0.14 : 0;
    addBox(-0.22, 0.22, 0.65 + 0.02, 0.65 + 0.32, 0, 0.12, { wall: trim, top: tintColor(trim, 15), windows: false });
    for (const px of [-0.17, 0.17]) {
      addBox(px - 0.03, px + 0.03, 0.65 + 0.24, 0.65 + 0.31, 0.08, 0.78, { wall: trim, top: trim, windows: false, extra: cBias });
    }
    addBox(-0.3, 0.3, 0.65 + 0.02, 0.65 + 0.35, 0.78, 0.86, { wall: tintColor(trim, 6), top: tintColor(trim, 22), windows: false, extra: cBias + 0.04 });
    addSignage(0, 0.65 + 0.36, 0.86, 0.4, 0.12, tintColor(trim, 6));
    addGardenBed(-0.84, -0.34, 0.65 + 0.02, 0.65 + 0.15);
    addGardenBed(0.34, 0.84, 0.65 + 0.02, 0.65 + 0.15);
    for (const px of [-0.7, 0.7]) {
      addBox(px - 0.05, px + 0.05, 0.65 + 0.02, 0.65 + 0.1, 0, 0.7, { wall: trim, top: tintColor(trim, 15), windows: false });
    }
    addBox(-0.97, 0.97, -0.33, 0.33, 0.01, 0.09, { wall: tintColor(wood, -10), top: tintColor(wood, 22), windows: false });
  } else if (type === 'halfway_house') {
    addBox(-0.5, 0.5, -0.4, 0.38, 0, 0.84, { wall: wallMain, doors: true, frontCovered: true, coverHeight: 0.8 });
    addHipRoof(-0.5, 0.5, -0.4, 0.38, 0.84, 0.42, 0.14, roofMain);
    addAwning(-0.46, 0.46, 0.38 + 0.02, 0.68, 0.28, pal.awningA, pal.awningB);
    addBox(-0.42, 0.42, 0.38, 0.62, 0, 0.26, { wall: wood, top: tintColor(wood, 18), windows: false, extra: frontFacing ? 0.1 : 0 });
    addChimney(-0.26, -0.14, 0.95, 0.1, 0.4);
    addGardenBed(-0.48, -0.14, 0.62, 0.74);
    addGardenBed(0.14, 0.48, 0.62, 0.74);
  } else if (type === 'practice_green') {
    addBox(-1.15, 1.15, -0.95, 0.95, 0, 0.12, { wall: stone, top: '#63b848', windows: false });
    addBox(-0.92, 0.92, -0.72, 0.72, 0.12, 0.16, { wall: '#4d9e38', top: '#78d457', windows: false });
    // Mini sand bunker inset + 3 practice pin flags
    addPoly([[-0.82, 0.18, 0.17], [-0.42, 0.18, 0.17], [-0.42, 0.55, 0.17], [-0.82, 0.55, 0.17]], '#e6d39c', 0.25, false);
    for (const [fx, fy] of [[-0.4, -0.35], [0.15, -0.12], [0.55, 0.32]] as const) {
      addBox(fx - 0.015, fx + 0.015, fy - 0.015, fy + 0.015, 0.16, 0.56, { wall: '#ffffff', top: '#ffffff', windows: false });
      addPoly([[fx, fy, 0.44], [fx + 0.16, fy, 0.5], [fx, fy, 0.56]], trim, 0.35, false);
    }
    // Starter kiosk at back corner
    addBox(-0.95, -0.45, -0.95, -0.5, 0.12, 0.76, { wall: wallAlt, doors: true });
    addGableRoof(-0.95, -0.45, -0.95, -0.5, 0.76, 0.28, 'x', 0.08, roofMain);
    addGardenBed(0.25, 0.95, 0.78, 0.94);
  } else if (type === 'tennis_court') {
    // Elevated stone apron + emerald outdoor hardcourt & terracotta center court
    addBox(-1.16, 1.16, -0.96, 0.96, 0, 0.08, { wall: stone, top: '#2f6e49', windows: false });
    addPoly([[-0.96, -0.74, 0.09], [0.96, -0.74, 0.09], [0.96, 0.74, 0.09], [-0.96, 0.74, 0.09]], '#b5563c', 0.15, false);
    // Crisp white court boundary lines + center service line
    addPoly([[-0.96, -0.74, 0.095], [0.96, -0.74, 0.095], [0.96, -0.7, 0.095], [-0.96, -0.7, 0.095]], '#ffffff', 0.18, false);
    addPoly([[-0.96, 0.7, 0.095], [0.96, 0.7, 0.095], [0.96, 0.74, 0.095], [-0.96, 0.74, 0.095]], '#ffffff', 0.18, false);
    addPoly([[-0.45, -0.02, 0.095], [0.45, -0.02, 0.095], [0.45, 0.02, 0.095], [-0.45, 0.02, 0.095]], '#ffffff', 0.18, false);
    // Center net & umpire stand
    for (const ny of [-0.76, 0.76]) {
      addBox(-0.03, 0.03, ny - 0.03, ny + 0.03, 0.08, 0.42, { wall: '#20452e', top: '#f2d16b', windows: false, extra: 0.25 });
    }
    addPoly([[-0.01, -0.74, 0.14], [-0.01, 0.74, 0.14], [0.01, 0.74, 0.36], [0.01, -0.74, 0.36]], 'rgba(255, 255, 255, 0.78)', 0.28, false);
    for (const [fx, fy] of [[-1.12, -0.92], [1.12, -0.92], [-1.12, 0.92], [1.12, 0.92]] as const) {
      addBox(fx - 0.03, fx + 0.03, fy - 0.03, fy + 0.03, 0.08, 0.56, { wall: '#2d4a3a', top: '#2d4a3a', windows: false });
    }
  } else if (type === 'pool_spa') {
    addBox(-1.14, 1.14, -0.94, 0.94, 0, 0.1, { wall: stone, top: '#e3dac3', windows: false });
    // Shimmering pool basin + underwater step
    addPoly([[-0.82, -0.2, 0.105], [0.88, -0.2, 0.105], [0.88, 0.72, 0.105], [-0.82, 0.72, 0.105]], '#28aac7', 0.16, false);
    addPoly([[-0.74, -0.12, 0.11], [0.8, -0.12, 0.11], [0.8, 0.64, 0.11], [-0.74, 0.64, 0.11]], '#47c9de', 0.18, false);
    // Spa Cabana & Lounge Chairs
    addBox(-0.96, 0.28, -0.88, -0.32, 0.1, 0.96, { wall: wallMain, doors: true });
    addHipRoof(-0.96, 0.28, -0.88, -0.32, 0.96, 0.36, 0.1, roofMain);
    for (const lx of [0.48, 0.82]) {
      addBox(lx - 0.11, lx + 0.11, -0.78, -0.44, 0.1, 0.22, { wall: '#f2e8cf', top: pal.awningA, windows: false });
    }
    addGardenBed(-0.9, -0.35, 0.76, 0.92);
    addGardenBed(0.35, 0.9, 0.76, 0.92);
  } else if (type === 'helipad') {
    // Raised concrete helipad + yellow hazard border + bold H + VIP chopper
    addBox(-1.14, 1.14, -0.96, 0.96, 0, 0.14, { wall: '#787d80', top: '#585d61', windows: false });
    addPoly([[-0.96, -0.8, 0.145], [0.96, -0.8, 0.145], [0.96, 0.8, 0.145], [-0.96, 0.8, 0.145]], '#f2c138', 0.16, false);
    addPoly([[-0.84, -0.68, 0.15], [0.84, -0.68, 0.15], [0.84, 0.68, 0.15], [-0.84, 0.68, 0.15]], '#4a4f54', 0.18, false);
    // Painted white H
    addPoly([[-0.38, -0.42, 0.155], [-0.22, -0.42, 0.155], [-0.22, 0.42, 0.155], [-0.38, 0.42, 0.155]], '#f4f6f7', 0.2, false);
    addPoly([[0.22, -0.42, 0.155], [0.38, -0.42, 0.155], [0.38, 0.42, 0.155], [0.22, 0.42, 0.155]], '#f4f6f7', 0.2, false);
    addPoly([[-0.22, -0.08, 0.155], [0.22, -0.08, 0.155], [0.22, 0.08, 0.155], [-0.22, 0.08, 0.155]], '#f4f6f7', 0.2, false);
    // VIP Charter Helicopter fuselage + cabin glass + tail boom + rotor mast
    addBox(-0.34, 0.26, -0.22, 0.22, 0.22, 0.64, { wall: '#1f4f38', top: '#2b6e4e', windows: false, extra: 0.35 });
    addBox(0.18, 0.44, -0.18, 0.18, 0.24, 0.56, { wall: '#89d4eb', top: '#b8ebfa', windows: false, extra: 0.38 });
    addBox(-0.78, -0.34, -0.06, 0.06, 0.36, 0.46, { wall: '#f2d16b', top: '#ffe48f', windows: false, extra: 0.35 });
    addBox(-0.08, 0.04, -0.06, 0.06, 0.64, 0.78, { wall: '#282d30', top: '#e6c253', windows: false, extra: 0.45 });
    addPoly([[-0.72, -0.04, 0.79], [0.72, -0.04, 0.79], [0.72, 0.04, 0.79], [-0.72, 0.04, 0.79]], '#262b2e', 0.52, false);
    addPoly([[-0.04, -0.72, 0.79], [0.04, -0.72, 0.79], [0.04, 0.72, 0.79], [-0.04, 0.72, 0.79]], '#262b2e', 0.52, false);
    // Control booth & corner beacon lights
    addBox(-1.05, -0.72, -0.88, -0.52, 0.14, 0.76, { wall: wallMain, top: trim, windows: true });
    for (const [lx, ly] of [[-1.06, 0.88], [1.06, 0.88], [1.06, -0.88]] as const) {
      addBox(lx - 0.04, lx + 0.04, ly - 0.04, ly + 0.04, 0.14, 0.28, { wall: '#f2a238', top: '#ffe57f', windows: false });
    }
  }

  // Upgrade flagpole & gold finial accents for Level 2+ buildings
  const flagAnchors: Record<BuildingType, { x: number; y: number; z: number }> = {
    clubhouse: { x: 0.48, y: -0.09, z: 2.52 },
    proshop: { x: 0, y: 0, z: 1.5 },
    snackbar: { x: 0, y: 0, z: 1.18 },
    halfway_house: { x: 0, y: 0, z: 1.26 },
    practice_green: { x: -0.7, y: -0.72, z: 1.04 },
    tennis_court: { x: -0.95, y: -0.75, z: 0.56 },
    pool_spa: { x: -0.34, y: -0.6, z: 1.32 },
    hotel: { x: 0, y: 0, z: 2.66 },
    marina: { x: 0.55, y: -0.18, z: 1.82 },
    driving_range: { x: 0, y: 0, z: 0.94 },
    cart_garage: { x: 0, y: 0, z: 1.2 },
    country_home: { x: 0, y: 0, z: 1.34 },
    castle: { x: 0, y: 0.07, z: 1.42 },
    casino: { x: 0, y: -0.18, z: 2.6 },
    helipad: { x: -0.88, y: -0.7, z: 0.76 },
  };

  const anchor = flagAnchors[type];
  if (anchor && level >= 2) {
    const poleH = level >= 3 ? 0.56 : 0.4;
    addBox(anchor.x - 0.018, anchor.x + 0.018, anchor.y - 0.018, anchor.y + 0.018, anchor.z, anchor.z + poleH, {
      wall: trim,
      top: tintColor(trim, 14),
      windows: false,
    });
    addPoly(
      [
        [anchor.x, anchor.y, anchor.z + poleH],
        [anchor.x + 0.3, anchor.y, anchor.z + poleH + 0.09],
        [anchor.x, anchor.y, anchor.z + poleH + 0.18],
      ],
      level >= 3 ? '#c9a227' : trim,
      1.2,
      false
    );
    if (level >= 3) {
      addBox(anchor.x - 0.035, anchor.x + 0.035, anchor.y - 0.035, anchor.y + 0.035, anchor.z + poleH - 0.07, anchor.z + poleH - 0.02, {
        wall: '#c9a227',
        top: '#f2d16b',
        windows: false,
      });
    }
    const extraPennants = Math.max(0, Math.min(3, level - 3));
    for (let pi = 0; pi < extraPennants; pi++) {
      const pz = anchor.z + poleH + 0.06 + pi * 0.1;
      addPoly(
        [
          [anchor.x, anchor.y, pz],
          [anchor.x + 0.24, anchor.y, pz + 0.035],
          [anchor.x, anchor.y, pz + 0.09],
        ],
        pi % 2 ? trim : '#f2d16b',
        1.25,
        false
      );
    }
  }

  faces.sort((a, b) => a.d - b.d);
  for (const f of faces) {
    ctx.fillStyle = f.fill;
    ctx.beginPath();
    ctx.moveTo(f.pts[0].x, f.pts[0].y);
    for (let i = 1; i < f.pts.length; i++) ctx.lineTo(f.pts[i].x, f.pts[i].y);
    ctx.closePath();
    ctx.fill();
    if (f.stroke) {
      ctx.strokeStyle = 'rgba(24, 22, 18, 0.16)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  buildingCache.set(key, canvas);
  return canvas;
}

export function drawCasinoRouletteWheel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  angle: number
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, 0.86);
  ctx.fillStyle = '#8c4421';
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#c9783e';
  ctx.lineWidth = radius * 0.14;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.88, 0, Math.PI * 2);
  ctx.stroke();

  ctx.save();
  ctx.rotate(angle);
  const slices = 18;
  for (let i = 0; i < slices; i++) {
    const a0 = (i / slices) * Math.PI * 2;
    const a1 = ((i + 1) / slices) * Math.PI * 2;
    ctx.fillStyle = i === 0 ? '#249448' : i % 2 === 0 ? '#d92626' : '#1b1d20';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, radius * 0.78, a0, a1);
    ctx.closePath();
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.72)';
  ctx.lineWidth = Math.max(1, radius * 0.03);
  for (let i = 0; i < slices; i++) {
    const a = (i / slices) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * radius * 0.34, Math.sin(a) * radius * 0.34);
    ctx.lineTo(Math.cos(a) * radius * 0.78, Math.sin(a) * radius * 0.78);
    ctx.stroke();
  }
  ctx.fillStyle = '#f2d99b';
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#8c5a28';
  ctx.lineWidth = Math.max(1, radius * 0.04);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * radius * 0.34, Math.sin(a) * radius * 0.34);
    ctx.stroke();
  }
  ctx.restore();
  ctx.restore();
}
