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

const MAX_BUILDING_CACHE = 48;
const buildingCache = new Map<string, HTMLCanvasElement>();

export function clearProceduralBuildingCache(): void {
  for (const c of buildingCache.values()) {
    c.width = 0;
    c.height = 0;
  }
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
  if (cached) {
    buildingCache.delete(key);
    buildingCache.set(key, cached);
    return cached;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 360;
  canvas.height = 300;
  const ctx = canvas.getContext('2d')!;
  const pal = BUILDING_PALETTES[theme];
  const st = ((style % 3) + 3) % 3;

  // Distinct Style 0 (Biome Classic), Style 1 (Sunlit Ivory & Terracotta/Forest), Style 2 (Estate Slate/Timber & Burgundy/Gold)
  const wallMain = st === 1 ? '#f7f2e4' : st === 2 ? tintColor(pal.wallMain, -28) : pal.wallMain;
  const wallAlt = st === 1 ? '#ebe1c8' : st === 2 ? tintColor(pal.wallAlt, -24) : pal.wallAlt;
  const roofMain = st === 1 ? '#9e4736' : st === 2 ? '#34404d' : pal.roofMain;
  const roofAccent = st === 1 ? '#296e4b' : st === 2 ? '#8f2c38' : pal.roofAccent;
  const trim = st === 1 ? '#235c3e' : st === 2 ? '#c99b3b' : pal.trim;
  const wood = st === 1 ? '#b88c58' : st === 2 ? '#61432d' : pal.wood;
  const stone = st === 1 ? '#d9cdb2' : st === 2 ? '#8d9299' : pal.stone;
  const awnA = st === 1 ? '#235c3e' : st === 2 ? '#8f2c38' : pal.awningA;
  const awnB = st === 1 ? '#fffaf0' : st === 2 ? '#f5ecd4' : pal.awningB;
  const windowGlass = pal.windowGlass;
  const windowFrame = st === 2 ? '#ede2c8' : pal.windowFrame;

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

  const makeFaceQuad = (face: WallFaceSpec, u0: number, u1: number, z0: number, z1: number, push = 0.008): Pt3[] => {
    const eps = push * face.normal;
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

  const addShutters = (f: WallFaceSpec, wu: number, wz: number, hw: number, hh: number, col: string) => {
    const sw = hw * 0.42;
    addPoly(makeFaceQuad(f, wu - hw - sw - 0.015, wu - hw - 0.015, wz - hh, wz + hh), col, 0.045, false);
    addPoly(makeFaceQuad(f, wu + hw + 0.015, wu + hw + sw + 0.015, wz - hh, wz + hh), col, 0.045, false);
  };

  const addWindows = (
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    opts: BoxOpts & { shutters?: boolean; flowerboxes?: boolean } = {}
  ) => {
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
            (opts.doors && fi === 0 && fl === 0 && Math.abs(wu - mid) < span * 0.24) ||
            (opts.frontCovered && fi === 0 && wz - hh < (opts.coverHeight || 0.9)) ||
            (opts.frontCovered && fi === 0 && fl === 0)
          ) {
            continue;
          }
          addPoly(makeFaceQuad(f, wu - hw, wu + hw, wz - hh, wz + hh), windowFrame, 0.04, false);
          addPoly(makeFaceQuad(f, wu - hw * 1.12, wu + hw * 1.12, wz - hh - 0.025, wz - hh + 0.015), tintColor(stone, -10), 0.048, false);
          addPoly(makeFaceQuad(f, wu - hw * 1.06, wu + hw * 1.06, wz + hh - 0.012, wz + hh + 0.024), tintColor(trim, -8), 0.048, false);
          addPoly(makeFaceQuad(f, wu - hw * 0.72, wu + hw * 0.72, wz - hh * 0.72, wz + hh * 0.72), windowGlass, 0.052, false);
          addPoly(makeFaceQuad(f, wu - hw * 0.56, wu + hw * 0.56, wz - hh * 0.62, wz - hh * 0.14), 'rgba(255, 212, 128, 0.24)', 0.056, false);
          addPoly(makeFaceQuad(f, wu - hw * 0.62, wu - hw * 0.15, wz + hh * 0.15, wz + hh * 0.62), 'rgba(186, 232, 255, 0.28)', 0.057, false);
          addPoly(makeFaceQuad(f, wu - 0.011, wu + 0.011, wz - hh * 0.72, wz + hh * 0.72), windowFrame, 0.06, false);
          addPoly(makeFaceQuad(f, wu - hw * 0.72, wu + hw * 0.72, wz - 0.011, wz + 0.011), windowFrame, 0.06, false);

          if (opts.shutters && cols <= 3) {
            addShutters(f, wu, wz, hw, hh, tintColor(trim, f.shade - 8));
          }
          if (opts.flowerboxes && fl === 0) {
            addPoly(makeFaceQuad(f, wu - hw * 1.05, wu + hw * 1.05, wz - hh - 0.06, wz - hh, 0.025), tintColor(wood, f.shade), 0.062, false);
            addPoly(makeFaceQuad(f, wu - hw * 0.95, wu + hw * 0.95, wz - hh - 0.01, wz - hh + 0.035, 0.03), pal.foliageCol, 0.066, false);
            addPoly(makeFaceQuad(f, wu - hw * 0.6, wu - hw * 0.25, wz - hh + 0.01, wz - hh + 0.045, 0.035), pal.flowers[0], 0.07, false);
            addPoly(makeFaceQuad(f, wu + hw * 0.2, wu + hw * 0.55, wz - hh + 0.01, wz - hh + 0.045, 0.035), pal.flowers[1] || pal.flowers[0], 0.07, false);
          }
        }
      }
    }
  };

  // Doors render on front face (wallFaces[0]) only — fixes phantom rear door on rot=1,2
  const addDoors = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, rearService = false) => {
    const wallFaces = getWallFaces(x0, x1, y0, y1);
    const doorFaces = rearService ? [wallFaces[0], wallFaces[2]] : [wallFaces[0]];
    for (let di = 0; di < doorFaces.length; di++) {
      const f = doorFaces[di];
      if (!f.visible) continue;
      const mid = (f.a + f.b) / 2;
      const hw = di === 1 ? 0.09 : f.b - f.a > 1 ? 0.17 : 0.12;
      const topZ = Math.min(z1, z0 + (di === 1 ? 0.44 : 0.52));
      const bias = 0.08;
      addPoly(makeFaceQuad(f, mid - hw - 0.07, mid + hw + 0.07, z0, z0 + 0.045), tintColor(stone, f.shade + 6), bias - 0.01, false);
      addPoly(makeFaceQuad(f, mid - hw - 0.04, mid + hw + 0.04, z0 + 0.04, topZ), '#6b4528', bias, false);
      addPoly(makeFaceQuad(f, mid - hw, mid + hw, z0 + 0.04, topZ - 0.04), '#3d291c', bias + 0.02, false);
      if (di === 0) {
        addPoly(makeFaceQuad(f, mid - hw * 0.72, mid + hw * 0.72, topZ - 0.14, topZ - 0.055), 'rgba(255, 224, 150, 0.55)', bias + 0.03, false);
      }
      addPoly(makeFaceQuad(f, mid - 0.01, mid + 0.01, z0 + 0.05, topZ - 0.15), '#593b27', bias + 0.03, false);
      addPoly(makeFaceQuad(f, mid + hw * 0.42, mid + hw * 0.62, z0 + 0.19, z0 + 0.23), '#f2d16b', bias + 0.04, false);
    }
  };

  const addBox = (
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    opts: BoxOpts & { shutters?: boolean; flowerboxes?: boolean } = {}
  ) => {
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

      if (z0 === 0 && hSpan >= 0.65 && f.b - f.a >= 0.45) {
        addPoly(makeFaceQuad(f, f.a, f.b, 0, 0.07), tintColor(stone, f.shade - 8), extra + 0.015, false);
      }
      if (hSpan >= 0.6 && f.b - f.a >= 0.55 && opts.windows !== false) {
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

  const addCorniceBand = (x0: number, x1: number, y0: number, y1: number, z: number, h = 0.055, col = trim) => {
    const pad = 0.022;
    addBox(x0 - pad, x1 + pad, y0 - pad, y1 + pad, z, z + h, {
      wall: col,
      top: tintColor(col, 14),
      windows: false,
      extra: 0.03,
    });
  };

  const addIsoPolyDisc = (
    mx: number,
    my: number,
    rx: number,
    ry: number,
    z: number,
    fill: string,
    bias = 0.18,
    segs = 10,
    stroke = false
  ) => {
    const pts: Pt3[] = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pts.push([mx + Math.cos(a) * rx, my + Math.sin(a) * ry, z]);
    }
    addPoly(pts, fill, bias, stroke);
  };

  const addIsoRing = (
    mx: number,
    my: number,
    rxO: number,
    ryO: number,
    rxI: number,
    ryI: number,
    z: number,
    fill: string,
    bias = 0.2,
    segs = 10
  ) => {
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      addPoly(
        [
          [mx + Math.cos(a0) * rxO, my + Math.sin(a0) * ryO, z],
          [mx + Math.cos(a1) * rxO, my + Math.sin(a1) * ryO, z],
          [mx + Math.cos(a1) * rxI, my + Math.sin(a1) * ryI, z],
          [mx + Math.cos(a0) * rxI, my + Math.sin(a0) * ryI, z],
        ],
        fill,
        bias,
        false
      );
    }
  };

  const addRoofDetail = (p0: Pt3, p1: Pt3, p2: Pt3, p3: Pt3, col: string, slopeShade: number, bias = 0.63) => {
    const lineCol = tintColor(col, slopeShade + (pal.roofKind === 'adobe' ? -24 : -18));
    const rows = pal.roofKind === 'thatch' ? 3 : 4;
    const lerp = (a: Pt3, b: Pt3, t: number): Pt3 => [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t + 0.008,
    ];
    for (let r = 1; r < rows; r++) {
      const t0 = r / rows;
      const t1 = Math.min(0.98, t0 + 0.055);
      addPoly([lerp(p0, p3, t0), lerp(p1, p2, t0), lerp(p1, p2, t1), lerp(p0, p3, t1)], lineCol, bias, false);
    }
  };

  const addTriRoofDetail = (p0: Pt3, p1: Pt3, apex: Pt3, col: string, slopeShade: number, bias = 0.58) => {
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
      addPoly([lerp(p0, apex, t0), lerp(p1, apex, t0), lerp(p1, apex, t1), lerp(p0, apex, t1)], lineCol, bias, false);
    }
  };

  const isSlopeVisible = (nx: number, ny: number): boolean => {
    const rn = rotXY(nx, ny);
    return rn.x + rn.y > -0.35;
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
      if (isSlopeVisible(0, -1)) addRoofDetail(backA, backB, backC, backD, color, shBack);
      if (isSlopeVisible(0, 1)) addRoofDetail(frontA, frontB, backC, backD, color, shFront);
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
      if (isSlopeVisible(-1, 0)) addRoofDetail(leftA, leftB, leftC, leftD, color, shLeft);
      if (isSlopeVisible(1, 0)) addRoofDetail(rightA, rightB, leftC, leftD, color, shRight);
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
    if (isSlopeVisible(0, -1)) addRoofDetail(pBackA, pBackB, r1, r0, color, shBack);
    if (isSlopeVisible(0, 1)) addRoofDetail(pFrontA, pFrontB, r1, r0, color, shFront);
    if (isSlopeVisible(-1, 0)) addTriRoofDetail(pBackA, pFrontA, r0, color, shLeft);
    if (isSlopeVisible(1, 0)) addTriRoofDetail(pBackB, pFrontB, r1, color, shRight);
    addPoly([[xm0, ym - 0.03, zBase + height], [xm1, ym - 0.03, zBase + height], [xm1, ym + 0.03, zBase + height + 0.025], [xm0, ym + 0.03, zBase + height + 0.025]], tintColor(color, 26), 0.68, false);
  };

  const addPyramidRoof = (mx: number, my: number, span: number, zBase: number, height: number, color: string) => {
    const x0 = mx - span / 2;
    const x1 = mx + span / 2;
    const y0 = my - span / 2;
    const y1 = my + span / 2;
    const ap: Pt3 = [mx, my, zBase + height];
    const shB = roofShade(0, -1);
    const shF = roofShade(0, 1);
    const shL = roofShade(-1, 0);
    const shR = roofShade(1, 0);
    addPoly([[x0, y0, zBase], [x1, y0, zBase], ap], tintColor(color, shB), 0.7);
    addPoly([[x0, y1, zBase], [x1, y1, zBase], ap], tintColor(color, shF), 0.7);
    addPoly([[x0, y0, zBase], [x0, y1, zBase], ap], tintColor(color, shL), 0.7);
    addPoly([[x1, y0, zBase], [x1, y1, zBase], ap], tintColor(color, shR), 0.7);
    if (span >= 0.45) {
      if (isSlopeVisible(0, -1)) addTriRoofDetail([x0, y0, zBase], [x1, y0, zBase], ap, color, shB, 0.74);
      if (isSlopeVisible(0, 1)) addTriRoofDetail([x0, y1, zBase], [x1, y1, zBase], ap, color, shF, 0.74);
      if (isSlopeVisible(-1, 0)) addTriRoofDetail([x0, y0, zBase], [x0, y1, zBase], ap, color, shL, 0.74);
      if (isSlopeVisible(1, 0)) addTriRoofDetail([x1, y0, zBase], [x1, y1, zBase], ap, color, shR, 0.74);
    }
  };

  const addDormer = (mx: number, my: number, zBase: number, w = 0.24, h = 0.22, dir: 'front' | 'left' | 'right' = 'front', roofCol = roofMain) => {
    if (dir === 'front') {
      if (!frontFacing) return;
      addBox(mx - w / 2, mx + w / 2, my - 0.14, my + 0.14, zBase, zBase + h, { wall: wallMain, windows: false, extra: 0.72 });
      addGableRoof(mx - w / 2, mx + w / 2, my - 0.14, my + 0.14, zBase + h, 0.14, 'y', 0.04, roofCol);
      addPoly([[mx - w * 0.3, my + 0.15, zBase + 0.04], [mx + w * 0.3, my + 0.15, zBase + 0.04], [mx + w * 0.3, my + 0.15, zBase + h - 0.04], [mx - w * 0.3, my + 0.15, zBase + h - 0.04]], windowGlass, 0.76, false);
    } else {
      const sign = dir === 'right' ? 1 : -1;
      addBox(mx - 0.14, mx + 0.14, my - w / 2, my + w / 2, zBase, zBase + h, { wall: wallMain, windows: false, extra: 0.72 });
      addGableRoof(mx - 0.14, mx + 0.14, my - w / 2, my + w / 2, zBase + h, 0.14, 'x', 0.04, roofCol);
      addPoly([[mx + sign * 0.15, my - w * 0.3, zBase + 0.04], [mx + sign * 0.15, my + w * 0.3, zBase + 0.04], [mx + sign * 0.15, my + w * 0.3, zBase + h - 0.04], [mx + sign * 0.15, my - w * 0.3, zBase + h - 0.04]], windowGlass, 0.76, false);
    }
  };

  const addUmbrella = (mx: number, my: number, zBase: number, r = 0.22, h = 0.42, colA = awnA, colB = awnB) => {
    addBox(mx - 0.015, mx + 0.015, my - 0.015, my + 0.015, zBase, zBase + h, { wall: '#d4dce0', top: '#d4dce0', windows: false, extra: 0.28 });
    const gores = 6;
    const peak: Pt3 = [mx, my, zBase + h + 0.1];
    for (let i = 0; i < gores; i++) {
      const a0 = (i / gores) * Math.PI * 2;
      const a1 = ((i + 1) / gores) * Math.PI * 2;
      const col = i % 2 === 0 ? colA : colB;
      addPoly([[mx + Math.cos(a0) * r, my + Math.sin(a0) * r, zBase + h - 0.02], [mx + Math.cos(a1) * r, my + Math.sin(a1) * r, zBase + h - 0.02], peak], tintColor(col, i % 2 === 0 ? 4 : -6), 0.44);
    }
  };

  const addLantern = (mx: number, my: number, zBase: number) => {
    addPoly([[mx - 0.06, my - 0.06, zBase + 0.04], [mx + 0.06, my - 0.06, zBase + 0.04], [mx + 0.06, my + 0.06, zBase + 0.04], [mx - 0.06, my + 0.06, zBase + 0.04]], 'rgba(255, 224, 120, 0.28)', 0.24, false);
    addBox(mx - 0.028, mx + 0.028, my - 0.028, my + 0.028, zBase, zBase + 0.09, { wall: '#282c30', top: '#ffea94', windows: false, extra: 0.26 });
    addBox(mx - 0.02, mx + 0.02, my - 0.02, my + 0.02, zBase + 0.02, zBase + 0.075, { wall: '#ffdb70', top: '#fff5b8', windows: false, extra: 0.28 });
  };

  const addGolfCart = (mx: number, my: number, zBase: number, bodyCol = '#f7f4e8', roofCol = '#245938') => {
    for (const wx of [-0.09, 0.09]) {
      for (const wy of [-0.11, 0.11]) {
        addBox(mx + wx - 0.025, mx + wx + 0.025, my + wy - 0.03, my + wy + 0.03, zBase, zBase + 0.06, { wall: '#1f2421', top: '#353d38', windows: false, extra: 0.24 });
      }
    }
    addBox(mx - 0.1, mx + 0.1, my - 0.15, my + 0.15, zBase + 0.04, zBase + 0.13, { wall: bodyCol, top: tintColor(bodyCol, 10), windows: false, extra: 0.26 });
    addBox(mx - 0.08, mx + 0.08, my - 0.05, my + 0.06, zBase + 0.13, zBase + 0.19, { wall: '#9e7448', top: '#b88c5c', windows: false, extra: 0.27 });
    addBox(mx - 0.07, mx + 0.07, my - 0.15, my - 0.08, zBase + 0.11, zBase + 0.24, { wall: '#1e3a5f', top: '#d9483b', windows: false, extra: 0.28 });
    for (const px of [-0.08, 0.08]) {
      for (const py of [-0.12, 0.12]) {
        addBox(mx + px - 0.01, mx + px + 0.01, my + py - 0.01, my + py + 0.01, zBase + 0.13, zBase + 0.28, { wall: '#28302c', top: '#28302c', windows: false, extra: 0.28 });
      }
    }
    addBox(mx - 0.1, mx + 0.1, my - 0.14, my + 0.14, zBase + 0.27, zBase + 0.3, { wall: roofCol, top: tintColor(roofCol, 14), windows: false, extra: 0.31 });
  };

  const addMooredBoat = (mx: number, my: number, zBase: number, hullCol = '#f8f5ec', trimCol = '#1f4f7a') => {
    addPoly([[mx - 0.34, my, zBase + 0.02], [mx - 0.16, my - 0.14, zBase + 0.08], [mx + 0.26, my - 0.13, zBase + 0.1], [mx + 0.3, my, zBase + 0.06], [mx + 0.26, my + 0.13, zBase + 0.1], [mx - 0.16, my + 0.14, zBase + 0.08]], hullCol, 0.22);
    addPoly([[mx - 0.26, my, zBase + 0.09], [mx - 0.12, my - 0.1, zBase + 0.09], [mx + 0.22, my - 0.1, zBase + 0.1], [mx + 0.22, my + 0.1, zBase + 0.1], [mx - 0.12, my + 0.1, zBase + 0.09]], tintColor(wood, 12), 0.24);
    addBox(mx - 0.05, mx + 0.16, my - 0.07, my + 0.07, zBase + 0.09, zBase + 0.18, { wall: '#ffffff', top: trimCol, windows: false, extra: 0.26 });
    addBox(mx - 0.02, mx + 0.01, my - 0.015, my + 0.015, zBase + 0.12, zBase + 0.62, { wall: wood, top: '#f2d16b', windows: false, extra: 0.29 });
    addPoly([[mx + 0.01, my, zBase + 0.2], [mx + 0.24, my, zBase + 0.22], [mx + 0.01, my, zBase + 0.58]], '#fffdf4', 0.33);
    addPoly([[mx - 0.02, my, zBase + 0.22], [mx - 0.24, my, zBase + 0.14], [mx - 0.02, my, zBase + 0.56]], '#f5efe0', 0.33);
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

  const addPorch = (x0: number, x1: number, yFront: number, zBase: number, depth: number, postStep: number, balusters = true) => {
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
    if (balusters && frontFacing && x1 - x0 >= 0.8) {
      const mid = (x0 + x1) * 0.5;
      addBox(x0 + 0.06, mid - 0.22, yFront + depth - 0.03, yFront + depth + 0.01, zBase + 0.09, zBase + 0.26, { wall: '#f5f0e1', top: trim, windows: false, extra: pBias + 0.02 });
      addBox(mid + 0.22, x1 - 0.06, yFront + depth - 0.03, yFront + depth + 0.01, zBase + 0.09, zBase + 0.26, { wall: '#f5f0e1', top: trim, windows: false, extra: pBias + 0.02 });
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

  // Striped awning with crisp front scalloped valance
  const addAwning = (x0: number, x1: number, yFront: number, zTop: number, depth: number, colA: string, colB: string) => {
    const segs = Math.max(3, Math.round((x1 - x0) / 0.22));
    for (let i = 0; i < segs; i++) {
      const ax0 = x0 + ((x1 - x0) * i) / segs;
      const ax1 = x0 + ((x1 - x0) * (i + 1)) / segs;
      const c = i % 2 ? colA : colB;
      addPoly(
        [
          [ax0, yFront, zTop],
          [ax1, yFront, zTop],
          [ax1, yFront + depth, zTop - 0.22],
          [ax0, yFront + depth, zTop - 0.22],
        ],
        c,
        frontFacing ? 0.24 : 0.05,
        false
      );
      addPoly(
        [
          [ax0, yFront + depth, zTop - 0.22],
          [ax1, yFront + depth, zTop - 0.22],
          [ax1, yFront + depth, zTop - 0.29],
          [ax0, yFront + depth, zTop - 0.29],
        ],
        tintColor(c, -16),
        frontFacing ? 0.25 : 0.06,
        false
      );
    }
  };

  const addSignage = (mx: number, yFront: number, zBase: number, w: number, h: number, color = trim) => {
    if (frontFacing) {
      addPoly(
        [
          [mx - w / 2, yFront + 0.015, zBase],
          [mx + w / 2, yFront + 0.015, zBase],
          [mx + w / 2, yFront + 0.015, zBase + h],
          [mx - w / 2, yFront + 0.015, zBase + h],
        ],
        '#f7f1de',
        0.27,
        false
      );
      addPoly(
        [
          [mx - w * 0.45, yFront + 0.022, zBase + h * 0.12],
          [mx + w * 0.45, yFront + 0.022, zBase + h * 0.12],
          [mx + w * 0.45, yFront + 0.022, zBase + h * 0.88],
          [mx - w * 0.45, yFront + 0.022, zBase + h * 0.88],
        ],
        color,
        0.29,
        false
      );
      addPoly(
        [
          [mx - w * 0.32, yFront + 0.03, zBase + h * 0.42],
          [mx + w * 0.32, yFront + 0.03, zBase + h * 0.42],
          [mx + w * 0.32, yFront + 0.03, zBase + h * 0.62],
          [mx - w * 0.32, yFront + 0.03, zBase + h * 0.62],
        ],
        '#f2d16b',
        0.31,
        false
      );
    } else {
      addBox(mx - w * 0.18, mx + w * 0.18, yFront - 0.02, yFront + 0.03, zBase, zBase + h, { wall: color, top: '#f2d16b', windows: false, extra: 0.25 });
    }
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

  const drawIsoShadowRect = (x0: number, x1: number, y0: number, y1: number, pad = 0.06) => {
    const drawLayer = (ox: number, oy: number, p: number, alpha: number) => {
      const c0 = proj(x0 - p, y0 - p, 0);
      const c1 = proj(x1 + p, y0 - p, 0);
      const c2 = proj(x1 + p, y1 + p, 0);
      const c3 = proj(x0 - p, y1 + p, 0);
      ctx.fillStyle = `rgba(8, 16, 10, ${alpha})`;
      ctx.beginPath();
      ctx.moveTo(c0.x + ox, c0.y + oy);
      ctx.lineTo(c1.x + ox, c1.y + oy);
      ctx.lineTo(c2.x + ox, c2.y + oy);
      ctx.lineTo(c3.x + ox, c3.y + oy);
      ctx.closePath();
      ctx.fill();
    };
    drawLayer(8, 5, pad * 1.4, 0.15);
    drawLayer(3, 2, pad * 0.4, 0.24);
  };

  const shadowBounds: Record<BuildingType, [number, number, number, number]> = {
    clubhouse: [-1.18, 1.18, -0.74, 1.12],
    proshop: [-0.9, 1.0, -0.6, 0.96],
    snackbar: [-0.62, 0.62, -0.5, 0.62],
    halfway_house: [-0.62, 0.6, -0.48, 0.6],
    practice_green: [-1.18, 1.18, -0.98, 0.98],
    tennis_court: [-1.18, 1.18, -0.98, 0.98],
    pool_spa: [-1.16, 1.16, -0.96, 0.96],
    hotel: [-1.26, 1.26, -0.72, 1.04],
    marina: [-0.96, 1.08, -0.44, 1.12],
    driving_range: [-1.05, 1.05, -0.96, 1.0],
    cart_garage: [-0.84, 0.84, -0.58, 1.04],
    country_home: [-0.64, 0.6, -0.5, 0.64],
    castle: [-1.08, 1.08, -0.88, 0.88],
    casino: [-1.0, 1.0, -0.72, 1.04],
    helipad: [-1.16, 1.16, -0.98, 0.98],
  };
  const sb = shadowBounds[type] || [-1.16, 1.16, -0.96, 0.96];
  drawIsoShadowRect(sb[0], sb[1], sb[2], sb[3]);

  if (type === 'clubhouse') {
    addBox(-0.92, 0.92, -0.7, 0.7, 0, 1.32, { doors: true, frontCovered: true, coverHeight: 0.98, shutters: true });
    addCorniceBand(-0.92, 0.92, -0.7, 0.7, 0.66, 0.05, trim);
    addHipRoof(-0.92, 0.92, -0.7, 0.7, 1.32, 0.55, 0.11, roofMain);
    // Fused wings with low hipped roofs
    addBox(-1.16, -0.9, -0.58, 0.48, 0, 0.95, { wall: wallAlt, windows: true });
    addHipRoof(-1.16, -0.9, -0.58, 0.48, 0.95, 0.22, 0.06, roofMain);
    addBox(0.9, 1.16, -0.58, 0.48, 0, 0.95, { wall: wallAlt, windows: true });
    addHipRoof(0.9, 1.16, -0.58, 0.48, 0.95, 0.22, 0.06, roofMain);
    // Widened clock cupola + louvered clock faces
    addBox(0.3, 0.66, -0.26, 0.1, 1.32, 2.08, { wall: wallAlt, windows: false });
    const cupFaces = getWallFaces(0.3, 0.66, -0.26, 0.1);
    for (const f of cupFaces) {
      if (!f.visible) continue;
      const cm = (f.a + f.b) / 2;
      addPoly(makeFaceQuad(f, cm - 0.11, cm + 0.11, 1.72, 1.94), '#fffdf2', 0.82, false);
      addPoly(makeFaceQuad(f, cm - 0.012, cm + 0.012, 1.82, 1.9), '#1d2420', 0.85, false);
      addPoly(makeFaceQuad(f, cm, cm + 0.075, 1.81, 1.835), '#1d2420', 0.85, false);
    }
    addPyramidRoof(0.48, -0.08, 0.42, 2.08, 0.44, roofMain);
    // Front roof dormers
    addDormer(-0.46, 0.44, 1.32, 0.24, 0.22, 'front', roofMain);
    addDormer(0.05, 0.44, 1.32, 0.24, 0.22, 'front', roofMain);
    // Porch with central gabled pediment & crimson step runner + umbrella tables
    addPorch(-0.82, 0.82, 0.7, 0, 0.34, 0.48, true);
    addGableRoof(-0.34, 0.34, 0.68, 1.06, 0.86, 0.24, 'y', 0.04, roofAccent);
    addBox(-0.14, 0.14, 0.7, 1.08, 0.08, 0.1, { wall: '#a8292b', top: '#c43638', windows: false, extra: 0.2 });
    addSignage(0, 1.04, 0.88, 0.38, 0.14, trim);
    addUmbrella(-1.02, 0.82, 0, 0.18, 0.38, awnA, awnB);
    addUmbrella(1.02, 0.82, 0, 0.18, 0.38, awnA, awnB);
    addGardenBed(-0.88, -0.28, 1.04, 1.16);
    addGardenBed(0.28, 0.88, 1.04, 1.16);
    addChimney(-0.58, -0.18, 1.62, 0.13, 0.5);
  } else if (type === 'proshop') {
    addBox(-0.84, 0.74, -0.55, 0.56, 0, 1.02, { doors: true, frontCovered: true, coverHeight: 0.92, shutters: true });
    addGableRoof(-0.84, 0.74, -0.55, 0.56, 1.02, 0.48, 'x', 0.12, roofMain);
    // Cross-gable right annex
    addBox(0.7, 0.98, -0.44, 0.38, 0, 0.74, { wall: wallAlt, windows: true });
    addGableRoof(0.7, 0.98, -0.44, 0.38, 0.74, 0.24, 'y', 0.06, roofMain);
    // Showcase boutique awning + display windows & outdoor golf-bag rack
    addPorch(-0.76, 0.64, 0.56, 0, 0.28, 0.42, false);
    addAwning(-0.76, 0.64, 0.58, 0.82, 0.3, awnA, awnB);
    addSignage(0, 0.58, 0.92, 0.36, 0.12, trim);
    if (frontFacing) {
      // Wide glass display panes + outdoor 3-bag golf rack
      for (const gx of [-0.5, 0.42]) {
        addPoly([[gx - 0.15, 0.57, 0.22], [gx + 0.15, 0.57, 0.22], [gx + 0.15, 0.57, 0.58], [gx - 0.15, 0.57, 0.58]], windowGlass, 0.18, false);
        addPoly([[gx - 0.12, 0.575, 0.28], [gx + 0.02, 0.575, 0.54], [gx + 0.06, 0.575, 0.54], [gx - 0.08, 0.575, 0.28]], 'rgba(210, 245, 255, 0.32)', 0.19, false);
      }
      for (const [bx, col] of [[-0.62, '#c93838'], [-0.52, '#245938'], [-0.42, '#2466a8']] as const) {
        addBox(bx - 0.03, bx + 0.03, 0.74, 0.82, 0.09, 0.34, { wall: col, top: '#f2d16b', windows: false, extra: 0.22 });
      }
    }
    addDormer(-0.18, 0.34, 1.02, 0.22, 0.2, 'front', roofMain);
    addGardenBed(0.72, 0.98, 0.4, 0.54);
    addChimney(-0.44, 0.1, 1.28, 0.1, 0.4);
  } else if (type === 'snackbar') {
    // Tightened 1x1 footprint with walk-up serving counter window & patio table
    addBox(-0.44, 0.48, -0.38, 0.36, 0, 0.84, { doors: false, windows: false });
    addGableRoof(-0.44, 0.48, -0.38, 0.36, 0.84, 0.34, 'x', 0.1, roofMain);
    addAwning(-0.4, 0.44, 0.38, 0.76, 0.24, awnA, awnB);
    addSignage(0.02, 0.39, 0.84, 0.34, 0.11, trim);
    // Serving counter ledge + pass-through shaded window + chalkboard menu
    const sbFaces = getWallFaces(-0.44, 0.48, -0.38, 0.36);
    if (sbFaces[0].visible) {
      addPoly(makeFaceQuad(sbFaces[0], -0.26, 0.26, 0.34, 0.62), '#242925', 0.08, false);
      addBox(-0.28, 0.28, 0.35, 0.44, 0.3, 0.35, { wall: wood, top: tintColor(wood, 18), windows: false, extra: 0.15 });
      addPoly(makeFaceQuad(sbFaces[0], -0.4, -0.3, 0.38, 0.58), '#1c241e', 0.08, false);
    }
    // Sloped-roof side cooler box + stainless roof vent
    addBox(-0.6, -0.44, -0.22, 0.26, 0, 0.42, { wall: wallAlt, windows: false });
    addPoly([[-0.6, -0.22, 0.42], [-0.44, -0.22, 0.5], [-0.44, 0.26, 0.5], [-0.6, 0.26, 0.42]], tintColor(roofMain, 10), 0.35);
    addBox(0.18, 0.32, -0.14, 0.0, 0.94, 1.06, { wall: '#b8c4cc', top: '#dde6ec', windows: false, extra: 0.72 });
    // Mini patio bistro umbrella + planter
    addUmbrella(0.42, 0.48, 0, 0.14, 0.32, awnA, awnB);
    addGardenBed(-0.42, -0.1, 0.44, 0.56);
  } else if (type === 'hotel') {
    addBox(-0.92, 0.92, -0.7, 0.68, 0, 2.18, { doors: true, frontCovered: true, coverHeight: 0.98, floorH: 0.74, shutters: true });
    addCorniceBand(-0.92, 0.92, -0.7, 0.68, 0.74, 0.055, trim);
    addCorniceBand(-0.92, 0.92, -0.7, 0.68, 1.46, 0.055, trim);
    addHipRoof(-0.92, 0.92, -0.7, 0.68, 2.18, 0.48, 0.12, roofMain);
    // Fused wings inside 2x2 footprint
    addBox(-1.24, -0.92, -0.56, 0.42, 0, 1.38, { wall: wallAlt, windows: true });
    addHipRoof(-1.24, -0.92, -0.56, 0.42, 1.38, 0.34, 0.08, roofMain);
    addBox(0.92, 1.24, -0.56, 0.42, 0, 1.38, { wall: wallAlt, windows: true });
    addHipRoof(0.92, 1.24, -0.56, 0.42, 1.38, 0.34, 0.08, roofMain);
    // Projecting upper guest balconies on front facade
    if (frontFacing) {
      for (const bz of [1.4, 2.02]) {
        addBox(-0.56, 0.56, 0.68, 0.79, bz - 0.66, bz - 0.6, { wall: stone, top: trim, windows: false, extra: 0.12 });
        addBox(-0.56, 0.56, 0.77, 0.79, bz - 0.6, bz - 0.48, { wall: '#28302c', top: '#f2d16b', windows: false, extra: 0.13 });
      }
    }
    // Roof dormers + gilded ridge cresting
    addDormer(-0.46, 0.44, 2.18, 0.22, 0.2, 'front', roofMain);
    addDormer(0.46, 0.44, 2.18, 0.22, 0.2, 'front', roofMain);
    // Grand porte-cochère with carpet runner, paired columns & lanterns
    addBox(-0.36, 0.36, 0.68, 0.98, 0, 0.12, { wall: stone, top: tintColor(stone, 12), windows: false });
    addBox(-0.16, 0.16, 0.68, 1.02, 0.12, 0.14, { wall: '#a8292b', top: '#cf383a', windows: false, extra: 0.1 });
    const hBias = frontFacing ? 0.14 : 0;
    for (const px of [-0.31, 0.31]) {
      addBox(px - 0.04, px + 0.04, 0.88, 0.95, 0.08, 0.74, { wall: '#f7f2e4', top: '#f2d16b', windows: false, extra: hBias });
    }
    addBox(-0.42, 0.42, 0.7, 1.0, 0.72, 0.82, { wall: trim, top: tintColor(roofMain, 12), windows: false, extra: hBias + 0.04 });
    addLantern(-0.4, 0.92, 0.14);
    addLantern(0.4, 0.92, 0.14);
    addSignage(0, 1.015, 0.82, 0.4, 0.13, trim);
    addGardenBed(-0.92, -0.44, 0.71, 0.86);
    addGardenBed(0.44, 0.92, 0.71, 0.86);
    addChimney(-0.5, -0.2, 2.46, 0.13, 0.42);
    addChimney(0.52, -0.22, 2.46, 0.13, 0.42);
  } else if (type === 'marina') {
    addBox(-0.58, 0.55, -0.4, 0.45, 0, 1.12, { doors: true, shutters: true });
    addHipRoof(-0.58, 0.55, -0.4, 0.45, 1.12, 0.38, 0.1, roofMain);
    // Gallery lighthouse tower with warm glowing lantern room
    addBox(0.38, 0.72, -0.35, -0.02, 0, 1.48, { wall: wallAlt, windows: true });
    addBox(0.32, 0.78, -0.41, 0.04, 1.44, 1.52, { wall: trim, top: '#d9d4c4', windows: false });
    addBox(0.41, 0.69, -0.32, -0.05, 1.52, 1.72, { wall: '#ffdf7a', top: '#fff6cc', windows: false });
    addPyramidRoof(0.55, -0.185, 0.36, 1.72, 0.34, '#3c8572');
    // Fused left boathouse annex + striped waterfront awning + lifebuoy
    addBox(-0.94, -0.58, -0.18, 0.44, 0, 0.64, { wall: wallAlt, windows: true });
    addGableRoof(-0.94, -0.58, -0.18, 0.44, 0.64, 0.22, 'x', 0.05, roofMain);
    addAwning(-0.48, 0.3, 0.46, 0.74, 0.22, awnA, awnB);
    if (frontFacing) {
      addPoly([[-0.82, 0.455, 0.26], [-0.7, 0.455, 0.26], [-0.7, 0.455, 0.38], [-0.82, 0.455, 0.38]], '#ffffff', 0.2, false);
      addPoly([[-0.79, 0.46, 0.28], [-0.73, 0.46, 0.28], [-0.73, 0.46, 0.36], [-0.79, 0.46, 0.36]], '#d92b2b', 0.22, false);
    }
    // Planked timber pier, dock pilings & moored sailboat in slip
    addBox(-0.76, 0.38, 0.46, 1.08, 0, 0.1, { wall: wood, top: tintColor(wood, 18), windows: false });
    for (let sx = -0.66; sx <= 0.32; sx += 0.14) {
      addPoly([[sx, 0.47, 0.105], [sx + 0.02, 0.47, 0.105], [sx + 0.02, 1.07, 0.105], [sx, 1.07, 0.105]], 'rgba(42, 26, 12, 0.35)', 0.18, false);
    }
    for (const [px, py] of [[-0.72, 0.5], [-0.72, 1.04], [0.34, 0.5], [0.34, 1.04]] as const) {
      addBox(px - 0.04, px + 0.04, py - 0.04, py + 0.04, 0, 0.44, { wall: '#5e4026', top: '#f2e8cf', windows: false, extra: 0.16 });
    }
    addPoly([[0.38, 0.56, 0.01], [1.06, 0.56, 0.01], [1.06, 1.08, 0.01], [0.38, 1.08, 0.01]], 'rgba(85, 200, 232, 0.32)', 0.05, false);
    addMooredBoat(0.72, 0.82, 0.01, '#faf7ee', trim);
    addSignage(0.0, 0.475, 0.94, 0.32, 0.12, trim);
  } else if (type === 'driving_range') {
    // Rebuilt authentic layout: covered open-front hitting bays along back -> striped outfield turf -> safety net behind/sides
    addBox(-1.02, 1.02, -0.94, 0.98, 0, 0.05, { wall: stone, top: '#5aa842', windows: false });
    // Striped range outfield turf apron + target green + mini flag
    for (let ry = -0.18; ry < 0.88; ry += 0.24) {
      addPoly([[-0.96, ry, 0.054], [0.96, ry, 0.054], [0.96, ry + 0.12, 0.054], [-0.96, ry + 0.12, 0.054]], 'rgba(255,255,255,0.08)', 0.14, false);
    }
    addIsoPolyDisc(0.28, 0.58, 0.32, 0.24, 0.058, '#7de05a', 0.16, 12);
    addIsoRing(0.28, 0.58, 0.22, 0.16, 0.16, 0.11, 0.062, '#ffffff', 0.18, 10);
    addBox(0.265, 0.295, 0.565, 0.595, 0.06, 0.42, { wall: '#ffffff', top: '#ffffff', windows: false, extra: 0.25 });
    addPoly([[0.28, 0.58, 0.32], [0.42, 0.58, 0.37], [0.28, 0.58, 0.42]], '#d93838', 0.32, false);
    // Open-front covered hitting pavilion (y = -0.88..-0.28)
    addBox(-0.98, 0.98, -0.88, -0.28, 0.05, 0.09, { wall: wood, top: tintColor(wood, 12), windows: false });
    addBox(-0.98, 0.98, -0.88, -0.78, 0.09, 0.68, { wall: wallMain, windows: true });
    for (const bx of [-0.94, -0.46, 0.02, 0.5, 0.94]) {
      addBox(bx - 0.028, bx + 0.028, -0.34, -0.28, 0.09, 0.68, { wall: wood, top: trim, windows: false, extra: 0.22 });
    }
    addGableRoof(-0.98, 0.98, -0.88, -0.26, 0.68, 0.28, 'x', 0.1, roofMain);
    // 4 emerald hitting mats + yellow pyramid ball buckets
    for (const mx of [-0.7, -0.22, 0.26, 0.72]) {
      addPoly([[mx - 0.12, -0.5, 0.095], [mx + 0.12, -0.5, 0.095], [mx + 0.12, -0.32, 0.095], [mx - 0.12, -0.32, 0.095]], '#288f46', 0.2, false);
      addBox(mx + 0.12, mx + 0.18, -0.48, -0.42, 0.095, 0.17, { wall: '#f2c138', top: '#ffffff', windows: false, extra: 0.24 });
    }
    // Side ball-dispenser booth & sleek outer boundary netting poles
    addBox(-0.98, -0.72, -0.28, 0.02, 0.05, 0.64, { wall: wallAlt, doors: true });
    for (const [px, py] of [[1.0, -0.2], [1.0, 0.4], [1.0, 0.94], [-1.0, 0.4], [-1.0, 0.94]] as const) {
      addBox(px - 0.02, px + 0.02, py - 0.02, py + 0.02, 0.05, 0.95, { wall: '#38423d', top: '#f2d16b', windows: false, extra: 0.12 });
    }
    addPoly([[1.0, -0.2, 0.12], [1.0, 0.94, 0.12], [1.0, 0.94, 0.9], [1.0, -0.2, 0.9]], 'rgba(235, 240, 215, 0.18)', 0.15, false);
    addSignage(0, -0.24, 0.56, 0.42, 0.11, trim);
  } else if (type === 'cart_garage') {
    // Concrete staging apron + painted bay lines
    addBox(-0.84, 0.84, 0.55, 1.02, 0, 0.04, { wall: '#787e82', top: '#9ca3a8', windows: false });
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
    for (const fi of [1, 3]) {
      const f = cgFaces[fi];
      if (!f.visible) continue;
      for (const wu of [-0.27, 0.2]) {
        addPoly(makeFaceQuad(f, wu - 0.1, wu + 0.1, 0.52, 0.7), windowFrame, 0.045, false);
        addPoly(makeFaceQuad(f, wu - 0.075, wu + 0.075, 0.535, 0.685), windowGlass, 0.055, false);
      }
      // Side charger box & X-braced service door
      addPoly(makeFaceQuad(f, -0.1, 0.06, 0.04, 0.46), '#6b4528', 0.05, false);
      addPoly(makeFaceQuad(f, 0.34, 0.44, 0.18, 0.38), '#3b6ea5', 0.055, false);
    }
    addGableRoof(-0.8, 0.8, -0.55, 0.55, 0.82, 0.38, 'x', 0.1, roofMain);
    // Vented rooftop cupola
    addBox(-0.18, 0.18, -0.18, 0.18, 1.18, 1.38, { wall: wallAlt, windows: false });
    addPyramidRoof(0, 0, 0.42, 1.38, 0.24, roofMain);
    // Front 3 bays: 2 open with interior recess & emerging carts, 1 slatted closed bay
    if (frontFacing) {
      for (const bx of [-0.45, 0, 0.45]) {
        addPoly([[bx - 0.17, 0.562, 0.04], [bx + 0.17, 0.562, 0.04], [bx + 0.17, 0.562, 0.54], [bx - 0.17, 0.562, 0.54]], tintColor(trim, -8), 0.06, false);
        if (bx === -0.45) {
          addPoly([[bx - 0.14, 0.57, 0.06], [bx + 0.14, 0.57, 0.06], [bx + 0.14, 0.57, 0.48], [bx - 0.14, 0.57, 0.48]], tintColor(wood, 8), 0.07, false);
          for (let s = 1; s < 4; s++) {
            const sz = 0.06 + s * 0.1;
            addPoly([[bx - 0.14, 0.575, sz], [bx + 0.14, 0.575, sz], [bx + 0.14, 0.575, sz + 0.012], [bx - 0.14, 0.575, sz + 0.012]], tintColor(wood, -15), 0.08, false);
          }
        } else {
          // Open recessed bay + rolled slat header
          addPoly([[bx - 0.14, 0.568, 0.04], [bx + 0.14, 0.568, 0.04], [bx + 0.14, 0.568, 0.48], [bx - 0.14, 0.568, 0.48]], '#1d2420', 0.07, false);
          addPoly([[bx - 0.14, 0.574, 0.42], [bx + 0.14, 0.574, 0.42], [bx + 0.14, 0.574, 0.49], [bx - 0.14, 0.574, 0.49]], tintColor(wood, 6), 0.08, false);
        }
      }
      for (const wx of [-0.5, 0.5]) {
        addPoly([[wx - 0.1, 0.57, 0.58], [wx + 0.1, 0.57, 0.58], [wx + 0.1, 0.57, 0.72], [wx - 0.1, 0.57, 0.72]], windowFrame, 0.05, false);
        addPoly([[wx - 0.075, 0.576, 0.595], [wx + 0.075, 0.576, 0.595], [wx + 0.075, 0.576, 0.705], [wx - 0.075, 0.576, 0.705]], windowGlass, 0.06, false);
      }
    }
    addGolfCart(0.0, 0.78, 0.04, '#fcfaf2', '#245938');
    addGolfCart(0.45, 0.84, 0.04, '#f5eed8', roofAccent);
    addSignage(0, 0.575, 0.6, 0.34, 0.1, trim);
  } else if (type === 'country_home') {
    // Tightened 1x1 villa with sloped side sunroom, gable attic window, shutters & flowerboxes
    addBox(-0.46, 0.52, -0.44, 0.4, 0, 0.9, { doors: true, frontCovered: true, coverHeight: 0.92, shutters: true, flowerboxes: true });
    addGableRoof(-0.46, 0.52, -0.44, 0.4, 0.9, 0.4, 'y', 0.09, roofMain);
    // Front gable circular attic window + timber verge beams
    if (frontFacing) {
      addPoly([[-0.06, 0.42, 0.98], [0.12, 0.42, 0.98], [0.12, 0.42, 1.14], [-0.06, 0.42, 1.14]], windowFrame, 0.3, false);
      addPoly([[-0.04, 0.426, 1.0], [0.1, 0.426, 1.0], [0.1, 0.426, 1.12], [-0.04, 0.426, 1.12]], windowGlass, 0.32, false);
    }
    // Sloped lean-to sunroom wing inside 1x1 bounds
    addBox(-0.62, -0.46, -0.22, 0.24, 0, 0.56, { wall: wallAlt, windows: true });
    addPoly([[-0.64, -0.24, 0.56], [-0.46, -0.24, 0.68], [-0.46, 0.26, 0.68], [-0.64, 0.26, 0.56]], roofMain, 0.42);
    addPorch(-0.42, 0.46, 0.4, 0, 0.2, 0.4, true);
    addGardenBed(-0.42, -0.1, 0.52, 0.62);
    addGardenBed(0.14, 0.46, 0.52, 0.62);
    addChimney(0.28, -0.12, 1.12, 0.1, 0.42);
  } else if (type === 'castle') {
    addBox(-0.92, 0.92, -0.72, 0.72, 0, 0.6, { wall: stone, top: tintColor(stone, -8), windows: false });
    // 4 Corner turrets with lancet windows, spire roofs & gold pennants
    for (const [tx, ty] of [
      [-0.92, -0.72],
      [0.92, -0.72],
      [-0.92, 0.72],
      [0.92, 0.72],
    ]) {
      addBox(tx - 0.16, tx + 0.16, ty - 0.16, ty + 0.16, 0, 1.18, { wall: tintColor(stone, -6), top: tintColor(stone, 8), windows: false });
      const tf = getWallFaces(tx - 0.16, tx + 0.16, ty - 0.16, ty + 0.16);
      for (const f of tf) {
        if (!f.visible) continue;
        const m = (f.a + f.b) / 2;
        addPoly(makeFaceQuad(f, m - 0.032, m + 0.032, 0.74, 0.98), '#1c242e', 0.06, false);
      }
      addPyramidRoof(tx, ty, 0.38, 1.18, 0.4, roofAccent);
      addPoly([[tx, ty, 1.56], [tx + 0.18, ty, 1.61], [tx, ty, 1.66]], '#f2d16b', 0.85, false);
    }
    // Elevated central chateau keep + hipped roof + dormers
    addBox(-0.46, 0.46, -0.22, 0.36, 0.6, 1.48, { wall: tintColor(stone, 6), windows: true, doors: false, floorH: 0.44 });
    addHipRoof(-0.46, 0.46, -0.22, 0.36, 1.48, 0.38, 0.08, roofMain);
    addDormer(-0.18, 0.24, 1.48, 0.2, 0.18, 'front', roofAccent);
    addDormer(0.18, 0.24, 1.48, 0.2, 0.18, 'front', roofAccent);
    // Cleanly spaced curtain merlons (never overlap corner turrets)
    for (const mx of [-0.54, -0.28, 0, 0.28, 0.54]) {
      for (const my of [-0.72, 0.72]) {
        addBox(mx - 0.055, mx + 0.055, my - 0.055, my + 0.055, 0.6, 0.76, { wall: stone, top: tintColor(stone, -10), windows: false });
      }
    }
    for (const my of [-0.42, -0.14, 0.14, 0.42]) {
      for (const mx of [-0.92, 0.92]) {
        addBox(mx - 0.055, mx + 0.055, my - 0.055, my + 0.055, 0.6, 0.76, { wall: stone, top: tintColor(stone, -10), windows: false });
      }
    }
    addGardenBed(-0.68, -0.24, 0.74, 0.86);
    addGardenBed(0.24, 0.68, 0.74, 0.86);
    // Stone gatehouse arch, drawbridge apron, heraldic banners & twin lanterns
    if (frontFacing) {
      addBox(-0.22, 0.22, 0.72, 0.88, 0, 0.06, { wall: wood, top: tintColor(wood, 12), windows: false, extra: 0.12 });
      addPoly([[-0.2, 0.732, 0], [0.2, 0.732, 0], [0.2, 0.732, 0.55], [-0.2, 0.732, 0.55]], tintColor(stone, -18), 0.07, false);
      addPoly([[-0.13, 0.738, 0], [0.13, 0.738, 0], [0.13, 0.738, 0.48], [-0.13, 0.738, 0.48]], tintColor(wood, -28), 0.09, false);
      for (const gx of [-0.07, 0, 0.07]) {
        addPoly([[gx - 0.008, 0.744, 0.02], [gx + 0.008, 0.744, 0.02], [gx + 0.008, 0.744, 0.47], [gx - 0.008, 0.744, 0.47]], '#26292e', 0.11, false);
      }
      for (const gz of [0.14, 0.28, 0.4]) {
        addPoly([[-0.13, 0.744, gz], [0.13, 0.744, gz], [0.13, 0.744, gz + 0.016], [-0.13, 0.744, gz + 0.016]], '#26292e', 0.11, false);
      }
      for (const bx of [-0.3, 0.3]) {
        addPoly([[bx - 0.045, 0.74, 0.24], [bx + 0.045, 0.74, 0.24], [bx, 0.74, 0.16], [bx - 0.045, 0.74, 0.5], [bx + 0.045, 0.74, 0.5]], trim, 0.12, false);
      }
      addLantern(-0.24, 0.78, 0.06);
      addLantern(0.24, 0.78, 0.06);
    }
  } else if (type === 'casino') {
    addBox(-0.9, 0.9, -0.65, 0.65, 0, 1.58, { doors: true, frontCovered: true, coverHeight: 0.96, floorH: 0.68 });
    addCorniceBand(-0.9, 0.9, -0.65, 0.65, 0.84, 0.05, '#f2d16b');
    addHipRoof(-0.9, 0.9, -0.65, 0.65, 1.58, 0.36, 0.12, tintColor(trim, -8));
    // Centered upper crown (0, 0) + gold octagonal pedestal for dead-center live roulette wheel
    addBox(-0.44, 0.44, -0.44, 0.44, 1.58, 2.06, { wall: roofAccent, top: '#d4a33b', windows: true, floorH: 0.48 });
    addIsoPolyDisc(0, 0, 0.38, 0.38, 2.08, '#f2d16b', 0.68, 8);
    // Fluted gold pilasters on corners
    for (const px of [-0.88, 0.88]) {
      addBox(px - 0.05, px + 0.05, 0.61, 0.68, 0, 1.58, { wall: '#d4a33b', top: '#ffe48f', windows: false, extra: 0.06 });
    }
    const cBias = frontFacing ? 0.14 : 0;
    // VIP Red carpet entrance + flared illuminated marquee canopy + bulb dots
    addBox(-0.26, 0.26, 0.65, 1.0, 0, 0.12, { wall: trim, top: '#b8252b', windows: false });
    for (const px of [-0.22, 0.22]) {
      addBox(px - 0.035, px + 0.035, 0.9, 0.97, 0.08, 0.78, { wall: '#f2d16b', top: '#fff5b8', windows: false, extra: cBias });
    }
    addBox(-0.36, 0.36, 0.67, 1.02, 0.78, 0.88, { wall: trim, top: '#f2d16b', windows: false, extra: cBias + 0.04 });
    if (frontFacing) {
      for (const bx of [-0.28, -0.14, 0, 0.14, 0.28]) {
        addPoly([[bx - 0.025, 1.03, 0.81], [bx + 0.025, 1.03, 0.81], [bx + 0.025, 1.03, 0.85], [bx - 0.025, 1.03, 0.85]], '#fff8b8', 0.28, false);
      }
    }
    addSignage(0, 1.03, 0.89, 0.44, 0.14, '#c92a2a');
    // Twin sparkling front plaza fountains
    for (const fx of [-0.6, 0.6]) {
      addIsoPolyDisc(fx, 0.84, 0.22, 0.16, 0.02, stone, 0.14, 8);
      addIsoPolyDisc(fx, 0.84, 0.16, 0.11, 0.05, '#47c9de', 0.18, 8);
      addIsoPolyDisc(fx, 0.84, 0.06, 0.04, 0.12, '#e6fcff', 0.22, 6);
    }
  } else if (type === 'halfway_house') {
    // Rustic Turn Pavilion: stone wainscot base, timber walls, exterior hearth, wrap-around porch overhang
    addBox(-0.46, 0.46, -0.38, 0.34, 0, 0.82, { wall: wallMain, doors: false, windows: false });
    addBox(-0.48, 0.48, -0.4, 0.36, 0, 0.34, { wall: stone, top: tintColor(stone, 10), windows: false, extra: 0.02 });
    addHipRoof(-0.46, 0.46, -0.38, 0.34, 0.82, 0.4, 0.16, roofMain);
    // Walk-up counter window & side entry inside 1x1 bounds
    const hhFaces = getWallFaces(-0.46, 0.46, -0.38, 0.34);
    if (hhFaces[0].visible) {
      addPoly(makeFaceQuad(hhFaces[0], -0.22, 0.22, 0.34, 0.64), '#222b24', 0.08, false);
      addBox(-0.24, 0.24, 0.35, 0.44, 0.3, 0.35, { wall: wood, top: tintColor(wood, 16), windows: false, extra: 0.14 });
    }
    addPorch(-0.48, 0.48, 0.34, 0, 0.24, 0.46, false);
    addLantern(-0.34, 0.56, 0.09);
    // Exterior stone chimney on -x & clock/sign under eave
    addChimney(-0.52, -0.06, 0, 0.09, 1.24);
    addSignage(0, 0.38, 0.72, 0.28, 0.11, wood);
  } else if (type === 'practice_green') {
    addBox(-1.14, 1.14, -0.94, 0.94, 0, 0.11, { wall: stone, top: '#58aa3e', windows: false });
    // Organic multi-point putting green + fringe collar + alternating mow stripes
    addIsoPolyDisc(0.06, 0.02, 0.96, 0.74, 0.125, '#4c9c35', 0.16, 12);
    addIsoPolyDisc(0.06, 0.02, 0.88, 0.66, 0.145, '#76d455', 0.18, 12);
    for (let si = -3; si <= 3; si += 2) {
      addPoly([[si * 0.22, -0.52, 0.15], [si * 0.22 + 0.12, -0.52, 0.15], [si * 0.22 + 0.12, 0.54, 0.15], [si * 0.22, 0.54, 0.15]], 'rgba(255,255,255,0.09)', 0.19, false);
    }
    // Organic recessed chipping bunker + tiny rake
    addIsoPolyDisc(-0.58, 0.36, 0.28, 0.2, 0.148, '#a68853', 0.21, 9);
    addIsoPolyDisc(-0.56, 0.38, 0.24, 0.17, 0.154, '#e6d39c', 0.23, 9);
    addIsoPolyDisc(-0.54, 0.4, 0.12, 0.08, 0.158, '#f5e7bd', 0.24, 8);
    // 3 practice cups + varied flag colors + scattered balls & ball pyramid tray
    for (const [fx, fy, fcol] of [[-0.36, -0.32, '#d93838'], [0.16, -0.1, '#f2c138'], [0.54, 0.28, '#ffffff']] as const) {
      addIsoPolyDisc(fx, fy, 0.045, 0.045, 0.155, '#ffffff', 0.25, 6);
      addIsoPolyDisc(fx, fy, 0.025, 0.025, 0.158, '#1a201c', 0.26, 6);
      addBox(fx - 0.014, fx + 0.014, fy - 0.014, fy + 0.014, 0.16, 0.56, { wall: '#ffffff', top: '#ffffff', windows: false });
      addPoly([[fx, fy, 0.44], [fx + 0.16, fy, 0.5], [fx, fy, 0.56]], fcol, 0.35, false);
    }
    for (const [bx, by] of [[-0.12, 0.34], [0.22, 0.38], [0.42, -0.26]] as const) {
      addIsoPolyDisc(bx, by, 0.024, 0.024, 0.16, '#ffffff', 0.28, 6);
    }
    // Starter kiosk with awning & bench
    addBox(-0.96, -0.46, -0.92, -0.48, 0.11, 0.76, { wall: wallAlt, doors: true });
    addGableRoof(-0.96, -0.46, -0.92, -0.48, 0.76, 0.28, 'x', 0.08, roofMain);
    addAwning(-0.92, -0.5, -0.46, 0.62, 0.18, awnA, awnB);
    addBox(-0.36, -0.02, -0.84, -0.7, 0.11, 0.22, { wall: wood, top: tintColor(wood, 14), windows: false });
    addGardenBed(0.25, 0.95, 0.78, 0.94);
  } else if (type === 'tennis_court') {
    addBox(-1.16, 1.16, -0.96, 0.96, 0, 0.08, { wall: stone, top: '#2f6e49', windows: false });
    // Style-varied court surface: 0=Clay Terracotta, 1=Blue Hardcourt, 2=Wimbledon Striped Grass
    const surfCol = st === 1 ? '#2e6da6' : st === 2 ? '#54a442' : '#b8593c';
    addPoly([[-0.96, -0.74, 0.09], [0.96, -0.74, 0.09], [0.96, 0.74, 0.09], [-0.96, 0.74, 0.09]], surfCol, 0.15, false);
    if (st === 2) {
      for (let x = -0.84; x < 0.88; x += 0.34) {
        addPoly([[x, -0.74, 0.092], [x + 0.17, -0.74, 0.092], [x + 0.17, 0.74, 0.092], [x, 0.74, 0.092]], 'rgba(255,255,255,0.08)', 0.16, false);
      }
    }
    // Regulation white court lines: baselines, doubles/singles sidelines, service lines & center service line
    const lw = 0.028;
    const courtLines: Pt3[][] = [
      [[-0.96, -0.74, 0.096], [0.96, -0.74, 0.096], [0.96, -0.74 + lw, 0.096], [-0.96, -0.74 + lw, 0.096]],
      [[-0.96, 0.74 - lw, 0.096], [0.96, 0.74 - lw, 0.096], [0.96, 0.74, 0.096], [-0.96, 0.74, 0.096]],
      [[-0.96, -0.56, 0.096], [0.96, -0.56, 0.096], [0.96, -0.56 + lw, 0.096], [-0.96, -0.56 + lw, 0.096]],
      [[-0.96, 0.56 - lw, 0.096], [0.96, 0.56 - lw, 0.096], [0.96, 0.56, 0.096], [-0.96, 0.56, 0.096]],
      [[-0.96, -0.74, 0.096], [-0.96 + lw, -0.74, 0.096], [-0.96 + lw, 0.74, 0.096], [-0.96, 0.74, 0.096]],
      [[0.96 - lw, -0.74, 0.096], [0.96, -0.74, 0.096], [0.96, 0.74, 0.096], [0.96 - lw, 0.74, 0.096]],
      [[-0.48, -0.56, 0.096], [-0.48 + lw, -0.56, 0.096], [-0.48 + lw, 0.56, 0.096], [-0.48, 0.56, 0.096]],
      [[0.48 - lw, -0.56, 0.096], [0.48, -0.56, 0.096], [0.48, 0.56, 0.096], [0.48 - lw, 0.56, 0.096]],
      [[-0.48, -0.015, 0.096], [0.48, -0.015, 0.096], [0.48, 0.015, 0.096], [-0.48, 0.015, 0.096]],
    ];
    for (const ln of courtLines) addPoly(ln, '#ffffff', 0.18, false);
    // Detailed center net + posts + white tape + center strap
    for (const ny of [-0.76, 0.76]) {
      addBox(-0.03, 0.03, ny - 0.03, ny + 0.03, 0.08, 0.4, { wall: '#20452e', top: '#f2d16b', windows: false, extra: 0.26 });
    }
    addPoly([[-0.01, -0.74, 0.12], [-0.01, 0.74, 0.12], [0.01, 0.74, 0.34], [0.01, -0.74, 0.34]], 'rgba(28, 36, 32, 0.55)', 0.27, false);
    addPoly([[-0.012, -0.74, 0.33], [-0.012, 0.74, 0.33], [0.012, 0.74, 0.365], [0.012, -0.74, 0.365]], '#ffffff', 0.29, false);
    addPoly([[-0.02, -0.02, 0.12], [-0.02, 0.02, 0.12], [0.02, 0.02, 0.36], [0.02, -0.02, 0.36]], '#ffffff', 0.3, false);
    // Backstop corner posts + windscreens along back (-y, -x) edges
    addPoly([[-1.12, -0.92, 0.14], [1.12, -0.92, 0.14], [1.12, -0.92, 0.46], [-1.12, -0.92, 0.46]], 'rgba(32, 92, 54, 0.55)', 0.19, false);
    addPoly([[-1.12, -0.92, 0.14], [-1.12, 0.92, 0.14], [-1.12, 0.92, 0.46], [-1.12, -0.92, 0.46]], 'rgba(32, 92, 54, 0.55)', 0.19, false);
    for (const [fx, fy] of [[-1.12, -0.92], [1.12, -0.92], [-1.12, 0.92], [1.12, 0.92]] as const) {
      addBox(fx - 0.03, fx + 0.03, fy - 0.03, fy + 0.03, 0.08, 0.58, { wall: '#2d4a3a', top: '#2d4a3a', windows: false });
    }
    // Elevated umpire chair + players' bench
    addBox(-0.08, 0.08, -0.9, -0.78, 0.08, 0.42, { wall: '#f5f0e1', top: '#245938', windows: false, extra: 0.25 });
    addBox(-0.07, 0.07, -0.89, -0.85, 0.42, 0.54, { wall: '#f5f0e1', top: '#ffffff', windows: false, extra: 0.26 });
    addBox(0.32, 0.66, -0.9, -0.78, 0.08, 0.22, { wall: wood, top: tintColor(wood, 14), windows: false, extra: 0.22 });
  } else if (type === 'pool_spa') {
    addBox(-1.14, 1.14, -0.94, 0.94, 0, 0.1, { wall: stone, top: '#e3dac3', windows: false });
    // Travertine coping border + cobalt recessed inner tile wall + layered aqua water + ripples + steps + ladder + swim ring
    addPoly([[-0.88, -0.24, 0.102], [0.92, -0.24, 0.102], [0.92, 0.74, 0.102], [-0.88, 0.74, 0.102]], '#efe6d0', 0.14, false);
    addPoly([[-0.82, -0.18, 0.105], [0.86, -0.18, 0.105], [0.86, 0.68, 0.105], [-0.82, 0.68, 0.105]], '#1d789e', 0.16, false);
    addPoly([[-0.76, -0.1, 0.108], [0.84, -0.1, 0.108], [0.84, 0.66, 0.108], [-0.76, 0.66, 0.108]], '#28aac7', 0.17, false);
    addPoly([[-0.7, -0.02, 0.112], [0.76, -0.02, 0.112], [0.76, 0.58, 0.112], [-0.7, 0.58, 0.112]], '#4fd2e6', 0.18, false);
    // Caustic ripples & ladder rails
    addPoly([[-0.42, 0.12, 0.115], [-0.12, 0.24, 0.115], [-0.08, 0.28, 0.115], [-0.38, 0.16, 0.115]], 'rgba(255,255,255,0.42)', 0.19, false);
    addPoly([[0.18, 0.34, 0.115], [0.54, 0.22, 0.115], [0.57, 0.26, 0.115], [0.21, 0.38, 0.115]], 'rgba(255,255,255,0.38)', 0.19, false);
    addIsoRing(0.32, 0.32, 0.13, 0.1, 0.06, 0.05, 0.122, '#ff6b6b', 0.22, 8);
    addBox(0.68, 0.72, -0.22, -0.14, 0.1, 0.26, { wall: '#dde6eb', top: '#ffffff', windows: false, extra: 0.22 });
    // Circular stone jacuzzi / hot tub on deck corner
    addIsoPolyDisc(0.76, -0.58, 0.26, 0.22, 0.16, stone, 0.22, 10);
    addIsoPolyDisc(0.76, -0.58, 0.2, 0.16, 0.17, '#5ae0ed', 0.24, 10);
    addIsoPolyDisc(0.72, -0.6, 0.04, 0.03, 0.18, '#ffffff', 0.26, 6);
    addIsoPolyDisc(0.82, -0.55, 0.035, 0.025, 0.18, '#ffffff', 0.26, 6);
    // Cabana with cream drapery + arched doorway + umbrella loungers
    addBox(-0.96, 0.2, -0.88, -0.34, 0.1, 0.96, { wall: wallMain, doors: true });
    addAwning(-0.88, 0.12, -0.32, 0.84, 0.18, awnA, awnB);
    addHipRoof(-0.96, 0.2, -0.88, -0.34, 0.96, 0.36, 0.1, roofMain);
    for (const lx of [0.34, 0.56]) {
      addBox(lx - 0.08, lx + 0.08, -0.78, -0.42, 0.1, 0.18, { wall: '#f7f2e4', top: awnA, windows: false });
      addBox(lx - 0.075, lx + 0.075, -0.78, -0.66, 0.18, 0.28, { wall: '#f7f2e4', top: '#ffffff', windows: false, extra: 0.15 });
    }
    addUmbrella(0.45, -0.6, 0.1, 0.22, 0.42, awnA, awnB);
    addGardenBed(-0.9, -0.35, 0.78, 0.92);
    addGardenBed(0.35, 0.9, 0.78, 0.92);
  } else if (type === 'helipad') {
    addBox(-1.14, 1.14, -0.96, 0.96, 0, 0.14, { wall: '#787d80', top: '#585d61', windows: false });
    addIsoPolyDisc(0, 0.04, 0.86, 0.72, 0.145, '#464b50', 0.16, 12);
    // Yellow octagonal aiming ring + hazard corners
    addIsoRing(0, 0.04, 0.82, 0.68, 0.72, 0.59, 0.15, '#f2c138', 0.18, 12);
    for (const [hx, hy] of [[-0.96, -0.8], [0.96, -0.8], [-0.96, 0.84], [0.96, 0.84]] as const) {
      addPoly([[hx - 0.08, hy - 0.06, 0.148], [hx + 0.08, hy - 0.06, 0.148], [hx + 0.08, hy + 0.06, 0.148], [hx - 0.08, hy + 0.06, 0.148]], '#f2c138', 0.17, false);
    }
    // Painted white H
    addPoly([[-0.36, -0.36, 0.154], [-0.21, -0.36, 0.154], [-0.21, 0.42, 0.154], [-0.36, 0.42, 0.154]], '#f4f6f7', 0.2, false);
    addPoly([[0.21, -0.36, 0.154], [0.36, -0.36, 0.154], [0.36, 0.42, 0.154], [0.21, 0.42, 0.154]], '#f4f6f7', 0.2, false);
    addPoly([[-0.21, -0.04, 0.154], [0.21, -0.04, 0.154], [0.21, 0.1, 0.154], [-0.21, 0.1, 0.154]], '#f4f6f7', 0.2, false);
    // Grounded VIP Charter Helicopter: skids + pad shadow + livery + tail fin/rotor + yellow-tipped rotor blades
    addIsoPolyDisc(-0.04, 0.04, 0.44, 0.24, 0.156, 'rgba(10, 14, 16, 0.34)', 0.22, 10);
    for (const sy of [-0.18, 0.18]) {
      addBox(-0.28, 0.32, sy - 0.018, sy + 0.018, 0.155, 0.19, { wall: '#282d30', top: '#4a5258', windows: false, extra: 0.25 });
      for (const sx of [-0.14, 0.14]) {
        addBox(sx - 0.015, sx + 0.015, sy - 0.015, sy + 0.015, 0.19, 0.25, { wall: '#282d30', top: '#4a5258', windows: false, extra: 0.26 });
      }
    }
    const heliWall = st === 2 ? '#7d2632' : st === 1 ? '#f5f2e6' : '#1f4f38';
    const heliTop = st === 2 ? '#9e3342' : st === 1 ? '#ffffff' : '#2b6e4e';
    addBox(-0.34, 0.28, -0.2, 0.2, 0.23, 0.64, { wall: heliWall, top: heliTop, windows: false, extra: 0.35 });
    addBox(0.18, 0.44, -0.17, 0.17, 0.25, 0.56, { wall: '#89d4eb', top: '#b8ebfa', windows: false, extra: 0.38 });
    addBox(-0.82, -0.34, -0.05, 0.05, 0.38, 0.47, { wall: '#f2d16b', top: '#ffe48f', windows: false, extra: 0.35 });
    addBox(-0.84, -0.72, -0.03, 0.03, 0.47, 0.68, { wall: heliWall, top: '#f2d16b', windows: false, extra: 0.36 });
    addBox(-0.08, 0.04, -0.06, 0.06, 0.64, 0.78, { wall: '#282d30', top: '#e6c253', windows: false, extra: 0.45 });
    addPoly([[-0.76, -0.04, 0.79], [0.76, -0.04, 0.79], [0.76, 0.04, 0.79], [-0.76, 0.04, 0.79]], '#262b2e', 0.52, false);
    addPoly([[-0.04, -0.76, 0.79], [0.04, -0.76, 0.79], [0.04, 0.76, 0.79], [-0.04, 0.76, 0.79]], '#262b2e', 0.52, false);
    addPoly([[0.64, -0.04, 0.795], [0.76, -0.04, 0.795], [0.76, 0.04, 0.795], [0.64, 0.04, 0.795]], '#f2c138', 0.54, false);
    addPoly([[-0.76, -0.04, 0.795], [-0.64, -0.04, 0.795], [-0.64, 0.04, 0.795], [-0.76, 0.04, 0.795]], '#f2c138', 0.54, false);
    // Wrap-glass ATC booth + radar dome + striped windsock + beacons
    addBox(-1.05, -0.72, -0.88, -0.52, 0.14, 0.76, { wall: wallMain, top: trim, windows: true });
    addBox(-0.96, -0.81, -0.77, -0.62, 0.76, 0.88, { wall: '#eef3f5', top: '#ffffff', windows: false });
    addBox(1.0, 1.04, -0.84, -0.8, 0.14, 0.72, { wall: '#d8e0e4', top: '#ffffff', windows: false });
    addPoly([[1.02, -0.82, 0.7], [1.2, -0.82, 0.64], [1.2, -0.82, 0.56], [1.02, -0.82, 0.6]], '#ff6b35', 0.6, false);
    for (const [lx, ly] of [[-1.06, 0.88], [1.06, 0.88], [1.06, -0.88]] as const) {
      addLantern(lx, ly, 0.14);
    }
  }

  // Upgrade flagpole, warm entrance lanterns & gold finial accents for Level 2+ buildings
  const flagAnchors: Record<BuildingType, { x: number; y: number; z: number }> = {
    clubhouse: { x: 0.48, y: -0.08, z: 2.52 },
    proshop: { x: -0.05, y: 0, z: 1.5 },
    snackbar: { x: 0.02, y: -0.01, z: 1.18 },
    halfway_house: { x: 0, y: -0.02, z: 1.22 },
    practice_green: { x: -0.71, y: -0.7, z: 1.04 },
    tennis_court: { x: -1.12, y: -0.92, z: 0.58 },
    pool_spa: { x: -0.38, y: -0.61, z: 1.32 },
    hotel: { x: 0, y: 0, z: 2.66 },
    marina: { x: 0.55, y: -0.18, z: 2.06 },
    driving_range: { x: 0, y: -0.57, z: 0.96 },
    cart_garage: { x: 0, y: 0, z: 1.62 },
    country_home: { x: 0.03, y: -0.02, z: 1.3 },
    castle: { x: 0, y: 0.07, z: 1.86 },
    casino: { x: 0.76, y: -0.52, z: 1.58 },
    helipad: { x: -0.88, y: -0.7, z: 0.88 },
  };

  const anchor = flagAnchors[type];
  if (anchor && level >= 2) {
    const poleH = level >= 3 ? 0.54 : 0.38;
    addBox(anchor.x - 0.018, anchor.x + 0.018, anchor.y - 0.018, anchor.y + 0.018, anchor.z, anchor.z + poleH, {
      wall: trim,
      top: tintColor(trim, 14),
      windows: false,
    });
    addPoly(
      [
        [anchor.x, anchor.y, anchor.z + poleH],
        [anchor.x + 0.28, anchor.y, anchor.z + poleH + 0.085],
        [anchor.x, anchor.y, anchor.z + poleH + 0.17],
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
      const pz = anchor.z + poleH + 0.05 + pi * 0.09;
      addPoly(
        [
          [anchor.x, anchor.y, pz],
          [anchor.x + 0.22, anchor.y, pz + 0.03],
          [anchor.x, anchor.y, pz + 0.08],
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

  if (buildingCache.size >= MAX_BUILDING_CACHE) {
    const oldestKey = buildingCache.keys().next().value;
    if (oldestKey !== undefined) {
      const old = buildingCache.get(oldestKey);
      if (old) {
        old.width = 0;
        old.height = 0;
      }
      buildingCache.delete(oldestKey);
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
