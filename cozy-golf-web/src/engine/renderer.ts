import { BIOMES, BUILDING_INFO, CLUBS, PROP_INFO, YARDS_PER_TILE } from '../data/catalog';
import type {
  AssetMode,
  BiomeTheme,
  BuildingInstance,
  BuildingType,
  CameraState,
  GameState,
  GolfBall,
  Golfer,
  GolferPersonality,
  Hole,
  PlayModeState,
  PropType,
  StaffMember,
  TerrainType,
  Tile,
} from '../types';
import { originalAssets } from './assetLoader';
import {
  ELEV_STEP,
  getCornerElevation,
  getInterpolatedElevation,
  gridToScreen,
  isTopDownView,
  rotateGridForView,
  screenToGrid,
  syncIsoView,
  TILE_H,
  TILE_W,
  TOPDOWN_TILE,
} from './isoMath';
import {
  canPlaceBuildingAt,
  canPlacePropAt,
  getTile,
  resolveBridgeRotation,
} from './mapEngine';
import { BLDG_ANCHOR_X, BLDG_ANCHOR_Y, drawCasinoRouletteWheel } from './proceduralBuildings';
import { PROP_ANCHOR_Y, proceduralSprites } from './proceduralSprites';
import { computeShotCurvePhysics, scaleSkillWithSoftCap } from './simulationEngine';
import { vfxEngine } from './vfxEngine';

export interface RenderOptions {
  hoverTile: { x: number; y: number } | null;
  timeSec: number;
}

export function resolveVisualMode(_state: GameState): AssetMode {
  return 'modern';
}

function getIsoDepth(gx: number, gy: number): number {
  const [rx, ry] = rotateGridForView(gx, gy);
  return isTopDownView() ? ry : rx + ry;
}

const sortListCache: Array<{ depth: number; draw: () => void }> = [];

interface CachedGradient {
  key: string;
  grad: CanvasGradient;
}
let cachedBgGrad: CachedGradient | null = null;
let cachedSunGrad: CachedGradient | null = null;
let cachedVigGrad: CachedGradient | null = null;

const isCoarseRenderPointer =
  typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches);

function getPathSideAxis(
  state: GameState,
  tx: number,
  ty: number,
  tileRot: number
): { sx: number; sy: number } {
  const pN = getTile(state, tx, ty - 1)?.terrain === 'path';
  const pS = getTile(state, tx, ty + 1)?.terrain === 'path';
  const pW = getTile(state, tx - 1, ty)?.terrain === 'path';
  const pE = getTile(state, tx + 1, ty)?.terrain === 'path';
  const ns = pN || pS;
  const we = pW || pE;
  if (ns && !we) return { sx: 1, sy: 0 };
  if (we && !ns) return { sx: 0, sy: 1 };
  if ((pN && pE) || (pS && pW)) return { sx: 0.707, sy: 0.707 };
  if ((pN && pW) || (pS && pE)) return { sx: 0.707, sy: -0.707 };
  return (tileRot & 1) === 0 ? { sx: 0, sy: 1 } : { sx: 1, sy: 0 };
}

function getInwardBenchVariant(sideSx: number, sideSy: number, sgn: number, mapRot: number): number {
  const tx = -sideSx * sgn;
  const ty = -sideSy * sgn;
  const [vx, vy] =
    mapRot === 1 ? [-ty, tx] : mapRot === 2 ? [-tx, -ty] : mapRot === 3 ? [ty, -tx] : [tx, ty];
  const dsx = vx - vy;
  const dsy = vx + vy;
  if (dsx >= 0) return dsy >= 0 ? 0 : 3;
  return dsy >= 0 ? 1 : 2;
}

interface BunkerCacheEntry {
  groups: Tile[][];
  rev: number;
  w: number;
  h: number;
}
const bunkerGroupCache = new WeakMap<GameState, BunkerCacheEntry>();

function getBunkerGroups(state: GameState): Tile[][] {
  const rev = state.__rev ?? -1;
  const cached = bunkerGroupCache.get(state);
  if (cached && cached.rev === rev && cached.w === state.mapWidth && cached.h === state.mapHeight) {
    return cached.groups;
  }
  const W = state.mapWidth;
  const visited = new Uint8Array(state.tiles.length);
  const groups: Tile[][] = [];
  for (let i = 0; i < state.tiles.length; i++) {
    const startTile = state.tiles[i];
    if (!startTile || startTile.terrain !== 'sand' || visited[i]) continue;
    const stack = [i];
    const group: Tile[] = [];
    visited[i] = 1;
    while (stack.length > 0) {
      const cur = stack.pop()!;
      const t = state.tiles[cur];
      group.push(t);
      for (const [dx, dy] of [
        [0, -1],
        [1, 0],
        [0, 1],
        [-1, 0],
      ]) {
        const nb = getTile(state, t.x + dx, t.y + dy);
        if (!nb || nb.terrain !== 'sand') continue;
        const ni = nb.y * W + nb.x;
        if (!visited[ni]) {
          visited[ni] = 1;
          stack.push(ni);
        }
      }
    }
    groups.push(group);
  }
  bunkerGroupCache.set(state, { groups, rev, w: state.mapWidth, h: state.mapHeight });
  return groups;
}

function renderConnectedBunkers(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  cam: CameraState,
  w: number,
  h: number,
  zoom: number,
  mode: AssetMode
): void {
  const groups = getBunkerGroups(state);
  if (groups.length === 0) return;

  const pat =
    mode === 'original'
      ? originalAssets.getTexturePattern(ctx, state.theme, 'sand', false)
      : proceduralSprites.getTerrainPattern(ctx, state.theme, 'sand', 0);
  const fillStyle = pat ?? BIOMES[state.theme].sand[0];
  const expand = 1.025;
  const marginX = Math.max(TILE_W, TOPDOWN_TILE) * zoom * 2.5;
  const marginY = Math.max(TILE_H, TOPDOWN_TILE) * zoom * 4.5;
  const cornerPt = (cx: number, cy: number) => gridToScreen(cx, cy, getInterpolatedElevation(state, cx, cy), cam, w, h);

  ctx.save();
  for (const group of groups) {
    for (const t of group) {
      const mid = gridToScreen(t.x + 0.5, t.y + 0.5, getInterpolatedElevation(state, t.x + 0.5, t.y + 0.5), cam, w, h);
      if (mid.sx < -marginX || mid.sx > w + marginX || mid.sy < -marginY || mid.sy > h + marginY) {
        continue;
      }
      const nSand = getTile(state, t.x, t.y - 1)?.terrain === 'sand';
      const eSand = getTile(state, t.x + 1, t.y)?.terrain === 'sand';
      const sSand = getTile(state, t.x, t.y + 1)?.terrain === 'sand';
      const wSand = getTile(state, t.x - 1, t.y)?.terrain === 'sand';

      const pushOut = (pt: { sx: number; sy: number }) => ({
        sx: mid.sx + (pt.sx - mid.sx) * expand,
        sy: mid.sy + (pt.sy - mid.sy) * expand,
      });

      const pN = pushOut(cornerPt(t.x, t.y));
      const pE = pushOut(cornerPt(t.x + 1, t.y));
      const pS = pushOut(cornerPt(t.x + 1, t.y + 1));
      const pW = pushOut(cornerPt(t.x, t.y + 1));
      const seg = (a: { sx: number; sy: number }, b: { sx: number; sy: number }) => {
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
      };

      ctx.strokeStyle = 'rgba(60, 45, 22, 0.28)';
      ctx.lineWidth = Math.max(3, 4.5 * zoom);
      ctx.lineJoin = 'round';
      ctx.beginPath();
      if (!nSand) seg(pN, pE);
      if (!eSand) seg(pE, pS);
      if (!sSand) seg(pS, pW);
      if (!wSand) seg(pW, pN);
      ctx.stroke();

      ctx.fillStyle = fillStyle;
      ctx.beginPath();
      ctx.moveTo(pN.sx, pN.sy);
      ctx.lineTo(pE.sx, pE.sy);
      ctx.lineTo(pS.sx, pS.sy);
      ctx.lineTo(pW.sx, pW.sy);
      ctx.closePath();
      ctx.fill();

      // Inner sculpted shadow bowl + gentle sand rake arc
      const inset = 0.16;
      const inPt = (pt: { sx: number; sy: number }) => ({
        sx: pt.sx + (mid.sx - pt.sx) * inset,
        sy: pt.sy + (mid.sy - pt.sy) * inset,
      });
      const iN = inPt(pN);
      const iE = inPt(pE);
      const iS = inPt(pS);
      const iW = inPt(pW);
      ctx.strokeStyle = 'rgba(135, 104, 54, 0.22)';
      ctx.lineWidth = Math.max(0.9, 1.3 * zoom);
      ctx.beginPath();
      if (!nSand) seg(iN, iE);
      if (!wSand) seg(iW, iN);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 248, 224, 0.28)';
      ctx.beginPath();
      if (!sSand) seg(iS, iW);
      if (!eSand) seg(iE, iS);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(128, 98, 48, 0.16)';
      ctx.lineWidth = Math.max(0.8, 1.1 * zoom);
      ctx.beginPath();
      ctx.ellipse(mid.sx, mid.sy + 1 * zoom, 11 * zoom, 5 * zoom, 0.2, 0.2, Math.PI - 0.2);
      ctx.stroke();

      // Overhanging grassy bunker turf lip on outer edge
      ctx.strokeStyle = 'rgba(42, 86, 36, 0.48)';
      ctx.lineWidth = Math.max(1.8, 3.1 * zoom);
      ctx.lineJoin = 'round';
      ctx.beginPath();
      if (!nSand) seg(pN, pE);
      if (!eSand) seg(pE, pS);
      if (!sSand) seg(pS, pW);
      if (!wSand) seg(pW, pN);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(104, 78, 38, 0.5)';
      ctx.lineWidth = Math.max(1, 1.8 * zoom);
      ctx.beginPath();
      if (!nSand) seg(pN, pE);
      if (!eSand) seg(pE, pS);
      if (!sSand) seg(pS, pW);
      if (!wSand) seg(pW, pN);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function renderGame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: GameState,
  cam: CameraState,
  opts: RenderOptions
): void {
  syncIsoView(state);
  proceduralSprites.refreshTerrainPatternTransforms(cam, state, w, h);

  const mode = resolveVisualMode(state);
  const biome = BIOMES[state.theme];

  const bgKey = `${w}x${h}:${mode}:${state.theme}`;
  if (!cachedBgGrad || cachedBgGrad.key !== bgKey) {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    if (mode === 'original') {
      bg.addColorStop(0, '#18241d');
      bg.addColorStop(1, '#0e1712');
    } else {
      bg.addColorStop(0, biome.skyBg);
      bg.addColorStop(1, '#0b1411');
    }
    cachedBgGrad = { key: bgKey, grad: bg };
  }
  ctx.fillStyle = cachedBgGrad.grad;
  ctx.fillRect(0, 0, w, h);

  const mw = state.mapWidth;
  const mh = state.mapHeight;
  let geomH = state.__geomH;
  if (!geomH || state.__geomW !== mw || state.__geomHt !== mh || state.__geomRev !== state.__rev) {
    geomH = new Float32Array((mw + 1) * (mh + 1));
    for (let gy = 0; gy <= mh; gy++) {
      for (let gx = 0; gx <= mw; gx++) {
        geomH[gy * (mw + 1) + gx] = getCornerElevation(state, gx, gy);
      }
    }
    state.__geomH = geomH;
    state.__geomW = mw;
    state.__geomHt = mh;
    state.__geomRev = state.__rev;
  }

  const topDown = isTopDownView();
  const cornerScreen = (vx: number, vy: number) => {
    const [rx, ry] = rotateGridForView(vx, vy);
    if (topDown) {
      return {
        sx: ((rx - mw / 2) * TOPDOWN_TILE - cam.x) * cam.zoom + w / 2,
        sy: ((ry - mh / 2) * TOPDOWN_TILE - cam.y) * cam.zoom + h / 2,
      };
    }
    const elev = geomH![vy * (mw + 1) + vx];
    return {
      sx: ((rx - ry) * (TILE_W / 2) - cam.x) * cam.zoom + w / 2,
      sy: ((rx + ry) * (TILE_H / 2) - elev * ELEV_STEP - cam.y) * cam.zoom + h / 2,
    };
  };

  const zoom = cam.zoom;
  const marginX = Math.max(TILE_W, TOPDOWN_TILE) * zoom * 2.5;
  const marginY = Math.max(TILE_H, TOPDOWN_TILE) * zoom * 4.5;
  const mRot = ((state.settings?.mapRotation || 0) % 4 + 4) % 4;
  const yStart = mRot === 1 || mRot === 2 ? mh - 1 : 0;
  const yEnd = mRot === 1 || mRot === 2 ? -1 : mh;
  const yStep = mRot === 1 || mRot === 2 ? -1 : 1;
  const xStart = mRot === 2 || mRot === 3 ? mw - 1 : 0;
  const xEnd = mRot === 2 || mRot === 3 ? -1 : mw;
  const xStep = mRot === 2 || mRot === 3 ? -1 : 1;

  for (let ty = yStart; ty !== yEnd; ty += yStep) {
    for (let tx = xStart; tx !== xEnd; tx += xStep) {
      const tile = state.tiles[ty * mw + tx];
      const pN = cornerScreen(tx, ty);
      const pE = cornerScreen(tx + 1, ty);
      const pS = cornerScreen(tx + 1, ty + 1);
      const pW = cornerScreen(tx, ty + 1);

      const minX = Math.min(pN.sx, pE.sx, pS.sx, pW.sx);
      const maxX = Math.max(pN.sx, pE.sx, pS.sx, pW.sx);
      const minY = Math.min(pN.sy, pE.sy, pS.sy, pW.sy);
      const maxY = Math.max(pN.sy, pE.sy, pS.sy, pW.sy);
      if (maxX < -marginX || minX > w + marginX || maxY < -marginY || minY > h + marginY) {
        continue;
      }

      const hN = geomH[ty * (mw + 1) + tx];
      const hE = geomH[ty * (mw + 1) + tx + 1];
      const hS = geomH[(ty + 1) * (mw + 1) + tx + 1];
      const hW = geomH[(ty + 1) * (mw + 1) + tx];

      drawTileTerrain(ctx, state, tile, pN, pE, pS, pW, hN, hE, hS, hW, zoom, mode, opts.timeSec);

      if (!topDown) {
        if (mRot === 0) {
          if (ty === mh - 1) drawBorderCliff(ctx, pW, pS, biome.cliffLeft, zoom, mode, state.theme);
          if (tx === mw - 1) drawBorderCliff(ctx, pS, pE, biome.cliffRight, zoom, mode, state.theme);
        } else if (mRot === 1) {
          if (tx === mw - 1) drawBorderCliff(ctx, pS, pE, biome.cliffLeft, zoom, mode, state.theme);
          if (ty === 0) drawBorderCliff(ctx, pE, pN, biome.cliffRight, zoom, mode, state.theme);
        } else if (mRot === 2) {
          if (ty === 0) drawBorderCliff(ctx, pE, pN, biome.cliffLeft, zoom, mode, state.theme);
          if (tx === 0) drawBorderCliff(ctx, pN, pW, biome.cliffRight, zoom, mode, state.theme);
        } else {
          if (tx === 0) drawBorderCliff(ctx, pN, pW, biome.cliffLeft, zoom, mode, state.theme);
          if (ty === mh - 1) drawBorderCliff(ctx, pW, pS, biome.cliffRight, zoom, mode, state.theme);
        }
      }

      if (tile.owned) {
        const nE = getTile(state, tx + 1, ty);
        const nS = getTile(state, tx, ty + 1);
        const nW = getTile(state, tx - 1, ty);
        const nN = getTile(state, tx, ty - 1);
        ctx.strokeStyle = 'rgba(255, 236, 158, 0.58)';
        ctx.lineWidth = Math.max(1.2, 1.8 * zoom);
        if (nE && !nE.owned) strokeEdge(ctx, pE, pS);
        if (nS && !nS.owned) strokeEdge(ctx, pS, pW);
        if (nW && !nW.owned) strokeEdge(ctx, pW, pN);
        if (nN && !nN.owned) strokeEdge(ctx, pN, pE);
      }
    }
  }

  renderConnectedBunkers(ctx, state, cam, w, h, zoom, mode);
  vfxEngine.renderWorldVfxUnder(ctx, state, cam, w, h);

  if (state.settings.showHoleLines) {
    drawHoleLines(ctx, state, cam, w, h, mode);
  }

  const mapRot = (((state.settings?.mapRotation || 0) % 4) + 4) % 4;
  sortListCache.length = 0;

  for (let ty = 0; ty < mh; ty++) {
    for (let tx = 0; tx < mw; tx++) {
      const tile = state.tiles[ty * mw + tx];
      if (tile.prop === 'none') continue;
      const elev = getInterpolatedElevation(state, tx + 0.5, ty + 0.5);
      const pos = gridToScreen(tx + 0.5, ty + 0.5, elev, cam, w, h);
      if (pos.sx < -marginX * 2 || pos.sx > w + marginX * 2 || pos.sy < -marginY * 3 || pos.sy > h + marginY * 2) {
        continue;
      }
      const prop = tile.prop;
      const propRot = tile.rot ?? 0;
      const onPath = tile.terrain === 'path' && !prop.startsWith('bridge');
      const pinfo = PROP_INFO[prop];

      if (onPath && prop === 'bench') {
        const side = getPathSideAxis(state, tx, ty, propRot);
        for (const sgn of [-1, 1] as const) {
          const benchVar = getInwardBenchVariant(side.sx, side.sy, sgn, mapRot);
          const wx = tx + 0.5 + side.sx * 0.37 * sgn;
          const wy = ty + 0.5 + side.sy * 0.37 * sgn;
          const bElev = getInterpolatedElevation(state, wx, wy);
          const bPos = gridToScreen(wx, wy, bElev, cam, w, h);
          sortListCache.push({
            depth: getIsoDepth(wx, wy),
            draw: () => drawProp(ctx, prop, bPos.sx, bPos.sy, zoom, mode, opts.timeSec, benchVar, tx * 7 + ty * 13),
          });
        }
      } else if (
        onPath &&
        (pinfo.isTree || prop === 'lantern' || prop === 'shrub' || prop === 'yardage_marker')
      ) {
        const side = getPathSideAxis(state, tx, ty, propRot);
        const sideSign = ((tx * 7 + ty * 13 + propRot) & 1) === 0 ? 1 : -1;
        const mag = pinfo.isTree ? 0.42 : 0.36;
        const wx = tx + 0.5 + side.sx * mag * sideSign;
        const wy = ty + 0.5 + side.sy * mag * sideSign;
        const sElev = getInterpolatedElevation(state, wx, wy);
        const sPos = gridToScreen(wx, wy, sElev, cam, w, h);
        sortListCache.push({
          depth: getIsoDepth(wx, wy),
          draw: () =>
            drawProp(ctx, prop, sPos.sx, sPos.sy, zoom, mode, opts.timeSec, (propRot + mapRot) & 3, tx * 7 + ty * 13),
        });
      } else {
        sortListCache.push({
          depth: getIsoDepth(tx + 0.5, ty + 0.5),
          draw: () => {
            if (prop.startsWith('bridge')) {
              drawIsoBridge(ctx, state, tile, cam, w, h, zoom);
            } else {
              drawProp(ctx, prop, pos.sx, pos.sy, zoom, mode, opts.timeSec, (propRot + mapRot) & 3, tx * 7 + ty * 13);
            }
          },
        });
      }
    }
  }

  for (const b of state.buildings) {
    const cx = b.x + b.size / 2;
    const cy = b.y + b.size / 2;
    const elev = getInterpolatedElevation(state, cx, cy);
    const pos = gridToScreen(cx, cy, elev, cam, w, h);
    if (pos.sx < -marginX * 3 || pos.sx > w + marginX * 3 || pos.sy < -marginY * 4 || pos.sy > h + marginY * 3) {
      continue;
    }
    const depth =
      b.size > 1
        ? getIsoDepth(cx, cy) + 0.1
        : Math.max(
            getIsoDepth(b.x, b.y),
            getIsoDepth(b.x + b.size, b.y),
            getIsoDepth(b.x, b.y + b.size),
            getIsoDepth(b.x + b.size, b.y + b.size)
          ) - 0.1;
    sortListCache.push({
      depth,
      draw: () => drawBuilding(ctx, state, b, pos.sx, pos.sy, zoom, mode, opts.timeSec),
    });
  }

  for (const hole of state.holes) {
    const gElev = getInterpolatedElevation(state, hole.greenX + 0.5, hole.greenY + 0.5);
    const gPos = gridToScreen(hole.greenX + 0.5, hole.greenY + 0.5, gElev, cam, w, h);
    if (gPos.sx >= -marginX * 2 && gPos.sx <= w + marginX * 2 && gPos.sy >= -marginY * 3 && gPos.sy <= h + marginY * 2) {
      sortListCache.push({
        depth: getIsoDepth(hole.greenX + 0.5, hole.greenY + 0.5) + 0.05,
        draw: () => drawFlag(ctx, state, hole, gPos.sx, gPos.sy, zoom, mode, opts.timeSec),
      });
    }

    const tElev = getInterpolatedElevation(state, hole.teeX + 0.5, hole.teeY + 0.5);
    const tPos = gridToScreen(hole.teeX + 0.5, hole.teeY + 0.5, tElev, cam, w, h);
    if (tPos.sx >= -marginX * 2 && tPos.sx <= w + marginX * 2 && tPos.sy >= -marginY * 3 && tPos.sy <= h + marginY * 2) {
      sortListCache.push({
        depth: getIsoDepth(hole.teeX + 0.5, hole.teeY + 0.5) - 0.05,
        draw: () => drawTeeMarkers(ctx, hole, tPos.sx, tPos.sy, zoom),
      });
    }
  }

  for (const s of state.staff) {
    const elev = getInterpolatedElevation(state, s.x, s.y);
    const pos = gridToScreen(s.x, s.y, elev, cam, w, h);
    if (pos.sx < -marginX * 2 || pos.sx > w + marginX * 2 || pos.sy < -marginY * 3 || pos.sy > h + marginY * 2) {
      continue;
    }
    sortListCache.push({
      depth: getIsoDepth(s.x, s.y),
      draw: () => drawStaff(ctx, state, s, pos.sx, pos.sy, zoom),
    });
  }

  if (state.settings.showGuests !== false) {
    for (const g of state.golfers) {
      const elev = getInterpolatedElevation(state, g.x, g.y);
      const pos = gridToScreen(g.x, g.y, elev, cam, w, h);
      if (pos.sx < -marginX * 2 || pos.sx > w + marginX * 2 || pos.sy < -marginY * 3 || pos.sy > h + marginY * 2) {
        continue;
      }
      sortListCache.push({
        depth: getIsoDepth(g.x, g.y),
        draw: () => drawGolfer(ctx, state, g, pos.sx, pos.sy, zoom, mode, state.settings.showBubbles),
      });
    }
  }

  for (const ball of state.balls) {
    sortListCache.push({
      depth: getIsoDepth(ball.x, ball.y) + 0.08 + Math.max(0, ball.z || 0) * 0.35,
      draw: () => drawBall(ctx, state, ball, cam, w, h, mode),
    });
  }

  sortListCache.sort((a, b) => a.depth - b.depth);
  for (const item of sortListCache) item.draw();

  drawSelectionOverlay(ctx, state, cam, w, h);

  if (state.playMode.active) {
    drawPlayModeOverlay(ctx, state, cam, w, h, opts.timeSec);
  } else {
    lastPmPhase = null;
  }

  vfxEngine.renderWorldVfxOver(ctx, state, cam, w, h);

  if (state.windSpeed >= 5) {
    drawWindWisps(ctx, state, w, h, state.windAngle, state.windSpeed, opts.timeSec);
  }

  if (!state.playMode.active) {
    drawHoverCursor(ctx, state, cam, w, h, opts.hoverTile);
  }

  const tod = state.economy.timeOfDay;
  if (tod > 0.76) {
    const dusk = Math.min(0.16, (tod - 0.76) * 0.65);
    ctx.fillStyle = `rgba(255, 165, 90, ${dusk * 0.5})`;
    ctx.fillRect(0, 0, w, h);
    const night = Math.min(0.24, (tod - 0.82) * 1.1);
    if (night > 0) {
      ctx.fillStyle = `rgba(18, 22, 48, ${night})`;
      ctx.fillRect(0, 0, w, h);
    }
  } else if (tod < 0.1) {
    ctx.fillStyle = `rgba(255, 220, 175, ${(0.1 - tod) * 0.45})`;
    ctx.fillRect(0, 0, w, h);
  }

  if (mode !== 'original' && !isCoarseRenderPointer) {
    // Subtle directional sunbeam glow from top-left + atmospheric vignette
    const sunBucket = tod > 0.72 ? 'dusk' : 'day';
    const sunKey = `${w}x${h}:${sunBucket}`;
    if (!cachedSunGrad || cachedSunGrad.key !== sunKey) {
      const sunG = ctx.createRadialGradient(w * 0.16, h * 0.12, 20, w * 0.24, h * 0.18, Math.max(w, h) * 0.65);
      sunG.addColorStop(0, sunBucket === 'dusk' ? 'rgba(255, 188, 118, 0.08)' : 'rgba(255, 246, 205, 0.065)');
      sunG.addColorStop(1, 'rgba(255, 246, 205, 0)');
      cachedSunGrad = { key: sunKey, grad: sunG };
    }
    ctx.fillStyle = cachedSunGrad.grad;
    ctx.fillRect(0, 0, w, h);

    const vigKey = `${w}x${h}`;
    if (!cachedVigGrad || cachedVigGrad.key !== vigKey) {
      const vig = ctx.createRadialGradient(w * 0.5, h * 0.48, Math.min(w, h) * 0.36, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vig.addColorStop(1, 'rgba(5, 12, 9, 0.3)');
      cachedVigGrad = { key: vigKey, grad: vig };
    }
    ctx.fillStyle = cachedVigGrad.grad;
    ctx.fillRect(0, 0, w, h);
  }
}

function strokeEdge(ctx: CanvasRenderingContext2D, a: { sx: number; sy: number }, b: { sx: number; sy: number }): void {
  ctx.beginPath();
  ctx.moveTo(a.sx, a.sy);
  ctx.lineTo(b.sx, b.sy);
  ctx.stroke();
}

function fillQuad(
  ctx: CanvasRenderingContext2D,
  pN: { sx: number; sy: number },
  pE: { sx: number; sy: number },
  pS: { sx: number; sy: number },
  pW: { sx: number; sy: number },
  fill: string | CanvasPattern,
  bleed = 0.45
): void {
  const cx = (pN.sx + pE.sx + pS.sx + pW.sx) * 0.25;
  const cy = (pN.sy + pE.sy + pS.sy + pW.sy) * 0.25;
  const expandPt = (p: { sx: number; sy: number }) => {
    const dx = p.sx - cx;
    const dy = p.sy - cy;
    const d = Math.hypot(dx, dy) || 1;
    return { x: p.sx + (dx / d) * bleed, y: p.sy + (dy / d) * bleed };
  };
  const a = expandPt(pN);
  const b = expandPt(pE);
  const c = expandPt(pS);
  const d = expandPt(pW);
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.lineTo(c.x, c.y);
  ctx.lineTo(d.x, d.y);
  ctx.closePath();
  ctx.fill();
}

function drawBorderCliff(
  ctx: CanvasRenderingContext2D,
  a: { sx: number; sy: number },
  b: { sx: number; sy: number },
  color: string,
  zoom: number,
  mode: AssetMode,
  theme: BiomeTheme
): void {
  const drop = 26 * zoom;
  const pat = mode === 'original' ? originalAssets.getTexturePattern(ctx, theme, 'cliff', false) : null;
  if (pat) {
    ctx.fillStyle = pat;
    ctx.beginPath();
    ctx.moveTo(a.sx, a.sy);
    ctx.lineTo(b.sx, b.sy);
    ctx.lineTo(b.sx, b.sy + drop);
    ctx.lineTo(a.sx, a.sy + drop);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fill();
    return;
  }

  const grad = ctx.createLinearGradient(0, a.sy, 0, a.sy + drop);
  grad.addColorStop(0, color);
  grad.addColorStop(0.28, color);
  grad.addColorStop(1, '#16110d');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(a.sx, a.sy);
  ctx.lineTo(b.sx, b.sy);
  ctx.lineTo(b.sx, b.sy + drop);
  ctx.lineTo(a.sx, a.sy + drop);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 240, 210, 0.14)';
  ctx.lineWidth = Math.max(1, 1.3 * zoom);
  for (const frac of [0.24, 0.48, 0.72]) {
    ctx.beginPath();
    ctx.moveTo(a.sx, a.sy + drop * frac);
    ctx.lineTo(b.sx, b.sy + drop * frac);
    ctx.stroke();
  }
  const mx = (a.sx + b.sx) * 0.5;
  const my = (a.sy + b.sy) * 0.5;
  ctx.strokeStyle = 'rgba(18, 12, 8, 0.25)';
  ctx.lineWidth = Math.max(0.8, 1 * zoom);
  ctx.beginPath();
  ctx.moveTo(mx, my + 4 * zoom);
  ctx.lineTo(mx, my + drop * 0.75);
  ctx.stroke();
  const rimCol = theme === 'desert' ? '#c9945d' : theme === 'links' ? '#587039' : '#3a732f';
  ctx.strokeStyle = rimCol;
  ctx.lineWidth = Math.max(2.2, 4 * zoom);
  ctx.beginPath();
  ctx.moveTo(a.sx, a.sy + 1.2 * zoom);
  ctx.lineTo(b.sx, b.sy + 1.2 * zoom);
  ctx.stroke();
}

function drawTileTerrain(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  tile: Tile,
  pN: { sx: number; sy: number },
  pE: { sx: number; sy: number },
  pS: { sx: number; sy: number },
  pW: { sx: number; sy: number },
  hN: number,
  hE: number,
  hS: number,
  hW: number,
  zoom: number,
  mode: AssetMode,
  timeSec: number
): void {
  const biome = BIOMES[state.theme];
  const stripeAlt = (tile.x & 1) === 0;
  const checker = ((tile.x + tile.y) & 1) === 0;
  const cx = (pN.sx + pE.sx + pS.sx + pW.sx) * 0.25;
  const cy = (pN.sy + pE.sy + pS.sy + pW.sy) * 0.25;

  const baseTerrain: TerrainType = tile.terrain === 'sand' || tile.terrain === 'path' ? 'rough' : tile.terrain;

  if (mode === 'original') {
    const pat = originalAssets.getTexturePattern(ctx, state.theme, baseTerrain, baseTerrain === 'fairway' ? stripeAlt : checker);
    fillQuad(ctx, pN, pE, pS, pW, pat ?? biome[baseTerrain][checker ? 0 : 1]);
  } else if (baseTerrain === 'water') {
    const nW = getTile(state, tile.x, tile.y - 1)?.terrain === 'water';
    const eW = getTile(state, tile.x + 1, tile.y)?.terrain === 'water';
    const sW = getTile(state, tile.x, tile.y + 1)?.terrain === 'water';
    const wW = getTile(state, tile.x - 1, tile.y)?.terrain === 'water';
    const deep = nW && eW && sW && wW;
    const pat = proceduralSprites.getTerrainPattern(ctx, state.theme, 'water', deep ? 1 : 0);
    fillQuad(ctx, pN, pE, pS, pW, pat ?? (deep ? biome.water[1] : biome.water[0]));
    if (!deep) fillQuad(ctx, pN, pE, pS, pW, 'rgba(130, 235, 245, 0.16)', 0.1);
  } else {
    const variant =
      baseTerrain === 'fairway'
        ? stripeAlt
          ? 0
          : 1
        : baseTerrain === 'green'
        ? checker
          ? 0
          : 1
        : baseTerrain === 'rough' || baseTerrain === 'deep_rough'
        ? 0
        : tile.variant;
    const pat = proceduralSprites.getTerrainPattern(ctx, state.theme, baseTerrain, variant);
    fillQuad(ctx, pN, pE, pS, pW, pat ?? biome[baseTerrain][0]);
  }

  const slope = (hW - hE) * 0.55 + (hN - hS) * 0.45;
  if (Math.abs(slope) > 0.04) {
    if (slope > 0) {
      fillQuad(ctx, pN, pE, pS, pW, `rgba(255, 248, 205, ${Math.min(0.24, slope * 0.14)})`, 0.2);
    } else {
      fillQuad(ctx, pN, pE, pS, pW, `rgba(10, 24, 34, ${Math.min(0.28, -slope * 0.16)})`, 0.2);
    }
  }

  if (isTopDownView() && tile.terrain !== 'water') {
    if (tile.elevation > 1) {
      fillQuad(ctx, pN, pE, pS, pW, `rgba(255, 250, 224, ${Math.min(0.16, (tile.elevation - 1) * 0.035)})`, 0.1);
    } else if (tile.elevation === 0) {
      fillQuad(ctx, pN, pE, pS, pW, 'rgba(12, 28, 36, 0.10)', 0.1);
    }
    const elevEdges: Array<[number, number, { sx: number; sy: number }, { sx: number; sy: number }]> = [
      [0, -1, pN, pE],
      [1, 0, pE, pS],
      [0, 1, pS, pW],
      [-1, 0, pW, pN],
    ];
    ctx.strokeStyle = 'rgba(10, 26, 20, 0.28)';
    ctx.lineWidth = Math.max(1.2, 2 * zoom);
    for (const [dx, dy, a, b] of elevEdges) {
      const nb = getTile(state, tile.x + dx, tile.y + dy);
      if (nb && nb.elevation < tile.elevation) {
        strokeEdge(ctx, a, b);
      }
    }
  }

  if (tile.terrain === 'water') {
    ctx.save();
    const edges: Array<[number, number, { sx: number; sy: number }, { sx: number; sy: number }]> = [
      [0, -1, pN, pE],
      [1, 0, pE, pS],
      [0, 1, pS, pW],
      [-1, 0, pW, pN],
    ];
    for (const [dx, dy, a, b] of edges) {
      const nb = getTile(state, tile.x + dx, tile.y + dy);
      if (nb && nb.terrain !== 'water') {
        ctx.strokeStyle = biome.sand[1];
        ctx.lineWidth = Math.max(2.2, 4.2 * zoom);
        ctx.lineCap = 'round';
        strokeEdge(ctx, a, b);

        const lap = (Math.sin(timeSec * 2.2 + tile.x + tile.y) * 0.5 + 0.5) * 2.4 * zoom;
        const fA = { x: a.sx + (cx - a.sx) * 0.12, y: a.sy + (cy - a.sy) * 0.12 };
        const fB = { x: b.sx + (cx - b.sx) * 0.12, y: b.sy + (cy - b.sy) * 0.12 };
        ctx.strokeStyle = `rgba(235, 252, 255, ${0.32 + Math.sin(timeSec * 3 + tile.x) * 0.14})`;
        ctx.lineWidth = Math.max(1, 1.6 * zoom);
        ctx.beginPath();
        ctx.moveTo(fA.x, fA.y + lap * 0.3);
        ctx.lineTo(fB.x, fB.y + lap * 0.3);
        ctx.stroke();
      }
    }

    const wave = Math.sin(timeSec * 2.6 + tile.x * 1.1 + tile.y * 0.7) * 0.5 + 0.5;
    ctx.strokeStyle = `rgba(225, 252, 255, ${0.18 + wave * 0.28})`;
    ctx.lineWidth = Math.max(1, 1.35 * zoom);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 10 * zoom, cy - 1 * zoom);
    ctx.quadraticCurveTo(cx, cy - 3.6 * zoom + wave * 2 * zoom, cx + 10 * zoom, cy - 1 * zoom);
    ctx.stroke();

    const glint = Math.sin(timeSec * 4.2 + tile.x * 2.3 + tile.y * 1.7);
    if (glint > 0.68) {
      ctx.fillStyle = `rgba(255, 255, 245, ${(glint - 0.68) * 2.2})`;
      ctx.beginPath();
      ctx.arc(cx + ((tile.x % 3) - 1) * 5 * zoom, cy - 2 * zoom, 1.7 * zoom, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  if (tile.terrain === 'marsh') {
    const sway = Math.sin(timeSec * 1.8 + tile.x + tile.y) * 1.4 * zoom;
    ctx.strokeStyle = '#335e2c';
    ctx.lineWidth = Math.max(1, 1.3 * zoom);
    for (const [ox, oy] of [[-8, 1], [6, -2]] as const) {
      ctx.beginPath();
      ctx.moveTo(cx + ox * zoom, cy + oy * zoom);
      ctx.lineTo(cx + ox * zoom + sway, cy + (oy - 7) * zoom);
      ctx.stroke();
      ctx.fillStyle = '#5c3c22';
      ctx.beginPath();
      ctx.ellipse(cx + ox * zoom + sway, cy + (oy - 6) * zoom, 1.1 * zoom, 2.2 * zoom, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (tile.terrain === 'retaining_wall') {
    ctx.strokeStyle = 'rgba(245, 238, 222, 0.35)';
    ctx.lineWidth = Math.max(1, 1.4 * zoom);
    ctx.beginPath();
    ctx.moveTo(pW.sx, pW.sy);
    ctx.lineTo(pN.sx, pN.sy);
    ctx.lineTo(pE.sx, pE.sy);
    ctx.stroke();
  }

  if (tile.terrain === 'path') {
    ctx.save();
    const isPathConn = (dx: number, dy: number) => {
      const nb = getTile(state, tile.x + dx, tile.y + dy);
      return Boolean(nb && (nb.terrain === 'path' || nb.prop.startsWith('bridge') || nb.buildingId));
    };
    const midN = { sx: (pN.sx + pE.sx) * 0.5, sy: (pN.sy + pE.sy) * 0.5 };
    const midE = { sx: (pE.sx + pS.sx) * 0.5, sy: (pE.sy + pS.sy) * 0.5 };
    const midS = { sx: (pS.sx + pW.sx) * 0.5, sy: (pS.sy + pW.sy) * 0.5 };
    const midW = { sx: (pW.sx + pN.sx) * 0.5, sy: (pW.sy + pN.sy) * 0.5 };
    const pathPat = proceduralSprites.getTerrainPattern(ctx, state.theme, 'path', tile.variant);

    const drawRibbon = (stroke: string | CanvasPattern, width: number) => {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const dirs: Array<[boolean, { sx: number; sy: number }]> = [
        [isPathConn(0, -1), midN],
        [isPathConn(1, 0), midE],
        [isPathConn(0, 1), midS],
        [isPathConn(-1, 0), midW],
      ];
      let any = false;
      for (const [ok, pt] of dirs) {
        if (ok) {
          any = true;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(pt.sx, pt.sy);
          ctx.stroke();
        }
      }
      if (!any) {
        ctx.fillStyle = stroke;
        ctx.beginPath();
        const ry = isTopDownView() ? width * 0.52 : width * 0.34;
        const rx = isTopDownView() ? width * 0.52 : width * 0.62;
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    drawRibbon('rgba(46, 38, 28, 0.55)', Math.max(4.5, 13.8 * zoom));
    drawRibbon('rgba(232, 220, 194, 0.32)', Math.max(3.6, 11.2 * zoom));
    drawRibbon(pathPat ?? biome.path[0], Math.max(3, 9.6 * zoom));
    ctx.restore();
  }

  if (tile.terrain === 'fairway') {
    const edges: Array<[number, number, { sx: number; sy: number }, { sx: number; sy: number }]> = [
      [0, -1, pN, pE],
      [1, 0, pE, pS],
      [0, 1, pS, pW],
      [-1, 0, pW, pN],
    ];
    ctx.strokeStyle = 'rgba(40, 108, 42, 0.34)';
    ctx.lineWidth = Math.max(1, 2.2 * zoom);
    for (const [dx, dy, a, b] of edges) {
      const nb = getTile(state, tile.x + dx, tile.y + dy);
      if (nb && (nb.terrain === 'rough' || nb.terrain === 'deep_rough')) {
        strokeEdge(ctx, a, b);
      }
    }
  }

  if (tile.terrain === 'green') {
    const edges: Array<[number, number, { sx: number; sy: number }, { sx: number; sy: number }]> = [
      [0, -1, pN, pE],
      [1, 0, pE, pS],
      [0, 1, pS, pW],
      [-1, 0, pW, pN],
    ];
    ctx.strokeStyle = 'rgba(48, 128, 52, 0.55)';
    ctx.lineWidth = Math.max(1.8, 3.6 * zoom);
    for (const [dx, dy, a, b] of edges) {
      const nb = getTile(state, tile.x + dx, tile.y + dy);
      if (nb && nb.terrain !== 'green') {
        strokeEdge(ctx, a, b);
      }
    }
    ctx.strokeStyle = 'rgba(205, 255, 170, 0.5)';
    ctx.lineWidth = Math.max(1, 1.8 * zoom);
    for (const [dx, dy, a, b] of edges) {
      const nb = getTile(state, tile.x + dx, tile.y + dy);
      if (nb && nb.terrain !== 'green') {
        strokeEdge(ctx, a, b);
      }
    }
  }

  if (tile.terrain === 'flower' && mode !== 'original') {
    const flowerCols = ['#ff5d8f', '#ffd166', '#ff9f43', '#c77dff', '#ffffff'];
    for (let i = 0; i < 9; i++) {
      const a = (i * 2.399 + tile.variant) % (Math.PI * 2);
      const r = 3.5 + (i % 4) * 3.5;
      const fx = cx + Math.cos(a) * r * 1.48 * zoom;
      const fy = cy + Math.sin(a) * r * 0.72 * zoom;
      ctx.fillStyle = '#25612c';
      ctx.beginPath();
      ctx.ellipse(fx, fy + 1.2 * zoom, 2.7 * zoom, 1.6 * zoom, a, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = flowerCols[(i + tile.variant) % flowerCols.length];
      ctx.beginPath();
      ctx.arc(fx, fy, 2.2 * zoom, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffe566';
      ctx.beginPath();
      ctx.arc(fx, fy, 0.85 * zoom, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (tile.terrain === 'rock' && mode !== 'original') {
    ctx.fillStyle = 'rgba(0,0,0,0.26)';
    ctx.beginPath();
    ctx.ellipse(cx + 2 * zoom, cy + 2.5 * zoom, 15 * zoom, 7.4 * zoom, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#585e5c';
    ctx.beginPath();
    ctx.moveTo(cx - 13 * zoom, cy + 2 * zoom);
    ctx.lineTo(cx - 5.5 * zoom, cy - 10.5 * zoom);
    ctx.lineTo(cx + 6.5 * zoom, cy - 8.5 * zoom);
    ctx.lineTo(cx + 13 * zoom, cy + 2 * zoom);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#9aa3a0';
    ctx.beginPath();
    ctx.moveTo(cx - 5.5 * zoom, cy - 10.5 * zoom);
    ctx.lineTo(cx + 4 * zoom, cy - 7 * zoom);
    ctx.lineTo(cx, cy + 0.5 * zoom);
    ctx.lineTo(cx - 10 * zoom, cy + 0.5 * zoom);
    ctx.closePath();
    ctx.fill();
    // Side companion boulder & moss patch
    ctx.fillStyle = '#6f7572';
    ctx.beginPath();
    ctx.ellipse(cx + 9 * zoom, cy + 2.5 * zoom, 5.2 * zoom, 3.4 * zoom, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(92, 138, 66, 0.58)';
    ctx.beginPath();
    ctx.arc(cx - 3 * zoom, cy - 2 * zoom, 2.2 * zoom, 0, Math.PI * 2);
    ctx.fill();
  }

  if (tile.wear > 0.25 && (tile.terrain === 'fairway' || tile.terrain === 'green')) {
    fillQuad(ctx, pN, pE, pS, pW, `rgba(138, 108, 56, ${Math.min(0.38, (tile.wear - 0.25) * 0.5)})`, 0);
  }

  if (!tile.owned) {
    fillQuad(ctx, pN, pE, pS, pW, 'rgba(8, 16, 13, 0.45)', 0.4);
  }

  if (state.settings.showGrid) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(pN.sx, pN.sy);
    ctx.lineTo(pE.sx, pE.sy);
    ctx.lineTo(pS.sx, pS.sy);
    ctx.lineTo(pW.sx, pW.sy);
    ctx.closePath();
    ctx.stroke();
  }
}

function drawIsoBridge(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  tile: Tile,
  cam: CameraState,
  w: number,
  h: number,
  zoom: number,
  useTileRot = false
): void {
  const rot = resolveBridgeRotation(state, tile.x, tile.y, useTileRot ? tile.rot : undefined);
  const cx = tile.x + 0.5;
  const cy = tile.y + 0.5;
  const elev = getInterpolatedElevation(state, cx, cy) + 0.08;
  const alongX = (rot & 1) === 0;
  const len = 0.58;
  const hw = 0.27;
  const x0 = alongX ? cx - len : cx - hw;
  const x1 = alongX ? cx + len : cx + hw;
  const y0 = alongX ? cy - hw : cy - len;
  const y1 = alongX ? cy + hw : cy + len;

  const isStone = tile.prop === 'bridge';
  const isWood = tile.prop === 'bridge_wood';
  const isRope = tile.prop === 'bridge_rope';
  const isCovered = tile.prop === 'bridge_covered';
  const isWalk = tile.prop === 'bridge_walk';

  const deckCol = isStone ? '#cfc2a8' : isRope ? '#a47742' : isWalk ? '#d8ba88' : '#b9874f';
  const sideCol = isStone ? '#8b806e' : isWalk ? '#566066' : '#6b4524';
  const railCol = isStone ? '#dfd3ba' : isWalk ? '#9aa6ad' : isRope ? '#d8bd84' : '#d8b27b';

  const pt = (gx: number, gy: number, gz: number) => gridToScreen(gx, gy, gz, cam, w, h);
  const top = [pt(x0, y0, elev), pt(x1, y0, elev), pt(x1, y1, elev), pt(x0, y1, elev)];
  const bot = [pt(x0, y0, elev - 0.09), pt(x1, y0, elev - 0.09), pt(x1, y1, elev - 0.09), pt(x0, y1, elev - 0.09)];
  const shd = [pt(x0, y0, elev - 0.14), pt(x1, y0, elev - 0.14), pt(x1, y1, elev - 0.14), pt(x0, y1, elev - 0.14)];

  const centerSx = (top[0].sx + top[1].sx + top[2].sx + top[3].sx) * 0.25;
  const centerSy = (top[0].sy + top[1].sy + top[2].sy + top[3].sy) * 0.25;

  const sideMid0 = alongX ? pt(cx, y0 + 0.03, elev) : pt(x0 + 0.03, cy, elev);
  const sideMid1 = alongX ? pt(cx, y1 - 0.03, elev) : pt(x1 - 0.03, cy, elev);
  const farSide = sideMid0.sy <= sideMid1.sy ? 0 : 1;
  const nearSide = 1 - farSide;

  ctx.save();
  ctx.fillStyle = 'rgba(12, 26, 24, 0.24)';
  ctx.beginPath();
  ctx.moveTo(shd[0].sx, shd[0].sy);
  for (let i = 1; i < 4; i++) ctx.lineTo(shd[i].sx, shd[i].sy);
  ctx.closePath();
  ctx.fill();

  if (!isTopDownView()) {
    // Dynamic isometric extruded skirts (draw the 2 screen-front edges regardless of mapRotation)
    const skirtEdges: Array<[number, number, number]> = [];
    for (const [a, b] of [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
    ] as const) {
      const midSy = (top[a].sy + top[b].sy) * 0.5;
      if (midSy >= centerSy) skirtEdges.push([a, b, midSy]);
    }
    skirtEdges.sort((p, q) => p[2] - q[2]);
    for (const [a, b] of skirtEdges) {
      const midSx = (top[a].sx + top[b].sx) * 0.5;
      const isRight = midSx >= centerSx;
      ctx.fillStyle = isRight ? (isStone ? '#6e6454' : isWalk ? '#414a50' : '#523318') : sideCol;
      ctx.beginPath();
      ctx.moveTo(top[a].sx, top[a].sy);
      ctx.lineTo(top[b].sx, top[b].sy);
      ctx.lineTo(bot[b].sx, bot[b].sy);
      ctx.lineTo(bot[a].sx, bot[a].sy);
      ctx.closePath();
      ctx.fill();
    }
  }

  ctx.fillStyle = sideCol;
  ctx.beginPath();
  ctx.moveTo(top[0].sx, top[0].sy);
  for (let i = 1; i < 4; i++) ctx.lineTo(top[i].sx, top[i].sy);
  ctx.closePath();
  ctx.fill();

  const postCol = isStone ? '#5c5243' : isWalk ? '#3e474d' : '#5b3a1e';
  const railZ = elev + (isStone ? 0.3 : isRope ? 0.42 : isWalk ? 0.32 : 0.35);

  const drawSideRailing = (side: number) => {
    const sidePx = (f: number) => (alongX ? x0 + (x1 - x0) * f : side ? x1 - 0.03 : x0 + 0.03);
    const sidePy = (f: number) => (alongX ? (side ? y1 - 0.03 : y0 + 0.03) : y0 + (y1 - y0) * f);

    if (isCovered) {
      const wallTopZ = elev + 0.56;
      const a = alongX ? pt(x0 + 0.04, sidePy(0), elev + 0.03) : pt(sidePx(0), y0 + 0.04, elev + 0.03);
      const b = alongX ? pt(x1 - 0.04, sidePy(1), elev + 0.03) : pt(sidePx(1), y1 - 0.04, elev + 0.03);
      const c = alongX ? pt(x1 - 0.04, sidePy(1), wallTopZ) : pt(sidePx(1), y1 - 0.04, wallTopZ);
      const d = alongX ? pt(x0 + 0.04, sidePy(0), wallTopZ) : pt(sidePx(0), y0 + 0.04, wallTopZ);
      ctx.fillStyle = side ? '#b3382e' : '#852820';
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.lineTo(c.sx, c.sy);
      ctx.lineTo(d.sx, d.sy);
      ctx.closePath();
      ctx.fill();
      return;
    }

    const postFs = isRope ? [0, 1] : [0, 0.5, 1];
    for (const f of postFs) {
      const px = sidePx(f);
      const py = sidePy(f);
      const p0 = pt(px, py, elev);
      const p1 = pt(px, py, railZ);
      ctx.strokeStyle = postCol;
      ctx.lineWidth = Math.max(1.3, (isRope ? 2.4 : isWalk ? 1.7 : 2.0) * zoom);
      ctx.beginPath();
      ctx.moveTo(p0.sx, p0.sy);
      ctx.lineTo(p1.sx, p1.sy);
      ctx.stroke();
      if (isStone) {
        ctx.fillStyle = '#e8dec5';
        ctx.beginPath();
        ctx.arc(p1.sx, p1.sy, 1.9 * zoom, 0, Math.PI * 2);
        ctx.fill();
      } else if (isWalk) {
        ctx.fillStyle = '#dce4e8';
        ctx.beginPath();
        ctx.arc(p1.sx, p1.sy, 1.3 * zoom, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Cross-bracing on wooden bridge bays
    if (isWood) {
      ctx.strokeStyle = '#996d40';
      ctx.lineWidth = Math.max(0.9, 1.15 * zoom);
      for (const [fA, fB] of [
        [0, 0.5],
        [0.5, 1],
      ] as const) {
        const a0 = pt(sidePx(fA), sidePy(fA), elev + 0.06);
        const a1 = pt(sidePx(fB), sidePy(fB), railZ - 0.03);
        const b0 = pt(sidePx(fB), sidePy(fB), elev + 0.06);
        const b1 = pt(sidePx(fA), sidePy(fA), railZ - 0.03);
        ctx.beginPath();
        ctx.moveTo(a0.sx, a0.sy);
        ctx.lineTo(a1.sx, a1.sy);
        ctx.moveTo(b0.sx, b0.sy);
        ctx.lineTo(b1.sx, b1.sy);
        ctx.stroke();
      }
    }

    // Vertical suspension droppers + concave cable sag on rope bridge
    const r0 = pt(sidePx(0), sidePy(0), railZ);
    const rMid = pt(sidePx(0.5), sidePy(0.5), isRope ? railZ - 0.14 : railZ);
    const r1 = pt(sidePx(1), sidePy(1), railZ);
    if (isRope) {
      ctx.strokeStyle = '#c4a66a';
      ctx.lineWidth = Math.max(0.8, 1.0 * zoom);
      for (const f of [0.22, 0.5, 0.78]) {
        const dip = 4 * f * (1 - f);
        const topZ = railZ - 0.07 * dip;
        const deckZ = elev + 0.03 - 0.06 * dip;
        const dTop = pt(sidePx(f), sidePy(f), topZ);
        const dBot = pt(sidePx(f), sidePy(f), deckZ);
        ctx.beginPath();
        ctx.moveTo(dTop.sx, dTop.sy);
        ctx.lineTo(dBot.sx, dBot.sy);
        ctx.stroke();
      }
    } else if (isWalk) {
      ctx.strokeStyle = '#b9c4ca';
      ctx.lineWidth = Math.max(0.8, 1.0 * zoom);
      for (const hFrac of [0.42, 0.72]) {
        const c0 = pt(sidePx(0), sidePy(0), elev + (railZ - elev) * hFrac);
        const c1 = pt(sidePx(1), sidePy(1), elev + (railZ - elev) * hFrac);
        ctx.beginPath();
        ctx.moveTo(c0.sx, c0.sy);
        ctx.lineTo(c1.sx, c1.sy);
        ctx.stroke();
      }
    }

    ctx.strokeStyle = railCol;
    ctx.lineWidth = Math.max(1.1, (isRope ? 1.4 : isWalk ? 1.5 : 1.7) * zoom);
    ctx.beginPath();
    ctx.moveTo(r0.sx, r0.sy);
    if (isRope) {
      ctx.quadraticCurveTo(rMid.sx, rMid.sy, r1.sx, r1.sy);
    } else {
      ctx.lineTo(r1.sx, r1.sy);
    }
    ctx.stroke();
  };

  // 1. Far side posts/rail/wall (drawn BEHIND deck)
  drawSideRailing(farSide);

  // 2. Deck surface + planks (for bridge_rope draw concave sagging slats; otherwise flat deck)
  if (isRope) {
    const slats = 8;
    for (let i = 0; i < slats; i++) {
      const f0 = i / slats + 0.015;
      const f1 = (i + 1) / slats - 0.015;
      const fc = (f0 + f1) * 0.5;
      const zSlat = elev + 0.035 - 0.065 * (4 * fc * (1 - fc));
      const sPts = alongX
        ? [
            pt(x0 + (x1 - x0) * f0, y0 + 0.04, zSlat),
            pt(x0 + (x1 - x0) * f1, y0 + 0.04, zSlat),
            pt(x0 + (x1 - x0) * f1, y1 - 0.04, zSlat),
            pt(x0 + (x1 - x0) * f0, y1 - 0.04, zSlat),
          ]
        : [
            pt(x0 + 0.04, y0 + (y1 - y0) * f0, zSlat),
            pt(x1 - 0.04, y0 + (y1 - y0) * f0, zSlat),
            pt(x1 - 0.04, y0 + (y1 - y0) * f1, zSlat),
            pt(x0 + 0.04, y0 + (y1 - y0) * f1, zSlat),
          ];
      ctx.fillStyle = i % 2 === 0 ? '#b2824a' : '#9c6e3b';
      ctx.beginPath();
      ctx.moveTo(sPts[0].sx, sPts[0].sy);
      for (let k = 1; k < 4; k++) ctx.lineTo(sPts[k].sx, sPts[k].sy);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    const inner = [
      pt(x0 + 0.035, y0 + 0.035, elev + 0.03),
      pt(x1 - 0.035, y0 + 0.035, elev + 0.03),
      pt(x1 - 0.035, y1 - 0.035, elev + 0.03),
      pt(x0 + 0.035, y1 - 0.035, elev + 0.03),
    ];
    ctx.fillStyle = deckCol;
    ctx.beginPath();
    ctx.moveTo(inner[0].sx, inner[0].sy);
    for (let i = 1; i < 4; i++) ctx.lineTo(inner[i].sx, inner[i].sy);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = isStone ? 'rgba(110, 98, 82, 0.45)' : isWalk ? 'rgba(120, 96, 60, 0.35)' : 'rgba(65, 38, 16, 0.58)';
    ctx.lineWidth = Math.max(1, 1.25 * zoom);
    const planks = isWalk ? 9 : 7;
    for (let i = 1; i < planks; i++) {
      const f = i / planks;
      const pA = alongX ? pt(x0 + (x1 - x0) * f, y0 + 0.035, elev + 0.04) : pt(x0 + 0.035, y0 + (y1 - y0) * f, elev + 0.04);
      const pB = alongX ? pt(x0 + (x1 - x0) * f, y1 - 0.035, elev + 0.04) : pt(x1 - 0.035, y0 + (y1 - y0) * f, elev + 0.04);
      ctx.beginPath();
      ctx.moveTo(pA.sx, pA.sy);
      ctx.lineTo(pB.sx, pB.sy);
      ctx.stroke();
    }
  }

  // 3. Near side posts/rail/wall (drawn IN FRONT OF deck)
  drawSideRailing(nearSide);

  // 4. Covered bridge roof slopes sorted far-to-near
  if (isCovered) {
    const wallTopZ = elev + 0.56;
    const ridgeZ = elev + 0.84;
    const rRidge0 = alongX ? pt(x0, cy, ridgeZ) : pt(cx, y0, ridgeZ);
    const rRidge1 = alongX ? pt(x1, cy, ridgeZ) : pt(cx, y1, ridgeZ);
    for (const side of [farSide, nearSide]) {
      const col = side === farSide ? '#544339' : '#6b564a';
      const e0 = alongX
        ? pt(x0, side ? y1 + 0.03 : y0 - 0.03, wallTopZ - 0.03)
        : pt(side ? x1 + 0.03 : x0 - 0.03, y0, wallTopZ - 0.03);
      const e1 = alongX
        ? pt(x1, side ? y1 + 0.03 : y0 - 0.03, wallTopZ - 0.03)
        : pt(side ? x1 + 0.03 : x0 - 0.03, y1, wallTopZ - 0.03);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(e0.sx, e0.sy);
      ctx.lineTo(e1.sx, e1.sy);
      ctx.lineTo(rRidge1.sx, rRidge1.sy);
      ctx.lineTo(rRidge0.sx, rRidge0.sy);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = '#d6c1a3';
    ctx.lineWidth = Math.max(1, 1.4 * zoom);
    ctx.beginPath();
    ctx.moveTo(rRidge0.sx, rRidge0.sy);
    ctx.lineTo(rRidge1.sx, rRidge1.sy);
    ctx.stroke();
  }
  ctx.restore();
}

function drawProp(
  ctx: CanvasRenderingContext2D,
  prop: PropType,
  sx: number,
  sy: number,
  zoom: number,
  mode: AssetMode,
  timeSec: number,
  variant: number,
  swayPhase: number
): void {
  const pinfo = PROP_INFO[prop];

  if (mode === 'original' || mode === 'mixed') {
    if (prop === 'windmill') {
      const frameIdx = Math.floor(timeSec * 6) % 8;
      const frame = originalAssets.getAnimFrame('anim_windmill', frameIdx, 8);
      if (frame) {
        const scale = 1.15 * zoom;
        const dw = frame.sw * scale;
        const dh = frame.sh * scale;
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.beginPath();
        ctx.ellipse(sx + 4 * zoom, sy + 2 * zoom, dw * 0.34, dh * 0.14, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.imageSmoothingEnabled = mode === 'mixed';
        ctx.drawImage(frame.img, frame.sx, frame.sy, frame.sw, frame.sh, sx - dw / 2, sy - dh + 7 * zoom, dw, dh);
        ctx.restore();
        return;
      }
    }

    if (pinfo.spriteKey) {
      const img = originalAssets.getSprite(pinfo.spriteKey);
      if (img) {
        const scale = (pinfo.isLandmark ? 1.15 : prop === 'bridge' ? 0.95 : 0.88) * zoom;
        const dw = img.width * scale;
        const dh = img.height * scale;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
        ctx.beginPath();
        ctx.ellipse(sx + 4 * zoom, sy + 2 * zoom, dw * 0.34, dh * 0.14, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.imageSmoothingEnabled = mode === 'mixed';
        ctx.drawImage(img, sx - dw / 2, sy - dh + 7 * zoom, dw, dh);
        ctx.restore();
        return;
      }
    }
  }

  const sp = proceduralSprites.getModernPropSprite(prop, variant);
  const scale = (pinfo.isLandmark ? 0.56 : prop.startsWith('bridge') ? 0.54 : 0.48) * zoom;
  const dw = sp.width * scale;
  const dh = sp.height * scale;
  const anchorY = PROP_ANCHOR_Y * scale;

  ctx.save();
  if (pinfo.isTree) {
    const sway = Math.sin(timeSec * 1.5 + swayPhase) * 0.03;
    ctx.translate(sx, sy + 1.5 * zoom);
    ctx.transform(1, 0, sway, 1, 0, 0);
    ctx.drawImage(sp, -dw / 2, -anchorY, dw, dh);
  } else if (prop === 'sailboat') {
    const bob = Math.sin(timeSec * 1.9 + swayPhase) * 1.8 * zoom;
    const tilt = Math.sin(timeSec * 1.3 + swayPhase) * 0.025;
    ctx.translate(sx, sy + 1.5 * zoom + bob);
    ctx.rotate(tilt);
    ctx.drawImage(sp, -dw / 2, -anchorY, dw, dh);
  } else {
    ctx.drawImage(sp, sx - dw / 2, sy + 1.5 * zoom - anchorY, dw, dh);
  }
  ctx.restore();

  if (prop === 'lantern') {
    const ly = sy + 1.5 * zoom - 61 * scale;
    const pulse = 0.24 + Math.sin(timeSec * 3.1 + swayPhase) * 0.05;
    const halo = ctx.createRadialGradient(sx, ly, 1 * zoom, sx, ly, 14 * zoom);
    halo.addColorStop(0, `rgba(255, 232, 130, ${pulse + 0.25})`);
    halo.addColorStop(1, 'rgba(255, 220, 100, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(sx, ly, 14 * zoom, 0, Math.PI * 2);
    ctx.fill();
  } else if (prop === 'fountain') {
    const fy = sy + 1.5 * zoom - 38 * scale;
    for (let i = 0; i < 4; i++) {
      const a = timeSec * 4 + i * 1.6;
      const sxp = sx + Math.cos(a) * 8 * scale;
      const syp = fy + Math.sin(a * 1.5) * 6 * scale;
      ctx.fillStyle = 'rgba(235, 252, 255, 0.78)';
      ctx.beginPath();
      ctx.arc(sxp, syp, 1.4 * zoom, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (prop === 'windmill') {
    const hubY = sy + 1.5 * zoom - 96 * scale;
    const bladeLen = 48 * scale;
    const sailW = 11.5 * scale;
    const sailH = 34 * scale;
    const sailTop = -46 * scale;
    ctx.save();
    ctx.translate(sx, hubY);
    ctx.rotate(timeSec * 1.1);
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.strokeStyle = '#5c3c24';
      ctx.lineWidth = Math.max(1, 3.8 * scale);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -bladeLen);
      ctx.stroke();
      ctx.fillStyle = 'rgba(250, 244, 226, 0.92)';
      ctx.fillRect(1.6 * scale, sailTop, sailW, sailH);
      ctx.strokeStyle = '#8b6a46';
      ctx.lineWidth = Math.max(0.7, 1.4 * scale);
      ctx.strokeRect(1.6 * scale, sailTop, sailW, sailH);
      for (let r = 1; r <= 3; r++) {
        const ry = sailTop + r * (sailH * 0.25);
        ctx.beginPath();
        ctx.moveTo(1.6 * scale, ry);
        ctx.lineTo(1.6 * scale + sailW, ry);
        ctx.stroke();
      }
    }
    ctx.fillStyle = '#4a2f1b';
    ctx.beginPath();
    ctx.arc(0, 0, 5.2 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e6c253';
    ctx.beginPath();
    ctx.arc(0, 0, 2.5 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (prop === 'lighthouse') {
    const lanY = sy + 1.5 * zoom - 118.5 * scale;
    const beamAngle = timeSec * 1.2;
    ctx.save();
    ctx.translate(sx, lanY);
    const haloG = ctx.createRadialGradient(0, 0, 1 * zoom, 0, 0, 16 * zoom);
    haloG.addColorStop(0, 'rgba(255, 248, 190, 0.72)');
    haloG.addColorStop(1, 'rgba(255, 242, 150, 0)');
    ctx.fillStyle = haloG;
    ctx.beginPath();
    ctx.arc(0, 0, 16 * zoom, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(beamAngle);
    const beamG = ctx.createLinearGradient(0, 0, 74 * zoom, 0);
    beamG.addColorStop(0, 'rgba(255, 242, 150, 0.54)');
    beamG.addColorStop(1, 'rgba(255, 242, 150, 0)');
    ctx.fillStyle = beamG;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(74 * zoom, -15 * zoom);
    ctx.lineTo(74 * zoom, 15 * zoom);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

function drawBuilding(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  b: BuildingInstance,
  sx: number,
  sy: number,
  zoom: number,
  mode: AssetMode,
  timeSec: number
): void {
  const binfo = BUILDING_INFO[b.type];
  const rot = b.rotation ?? 0;

  if (mode === 'original' || mode === 'mixed') {
    const img = originalAssets.getSprite(binfo.spriteKey);
    if (img) {
      const targetW = b.size * 52 * zoom;
      const scale = targetW / img.width;
      const dw = targetW;
      const dh = img.height * scale;
      ctx.save();
      ctx.imageSmoothingEnabled = mode === 'mixed';
      ctx.drawImage(img, sx - dw / 2, sy - dh + 9 * zoom, dw, dh);
      ctx.restore();
      return;
    }
  }

  const sp = proceduralSprites.getModernBuildingSprite(
    b.type,
    state.theme,
    (rot + (state.settings?.mapRotation || 0)) & 3,
    b.style ?? 0,
    b.level ?? 1
  );
  const scale = (b.size === 2 ? 0.56 : 0.48) * zoom;
  const dw = sp.width * scale;
  const dh = sp.height * scale;
  const anchorY = BLDG_ANCHOR_Y * scale;

  ctx.save();
  ctx.imageSmoothingEnabled = mode !== 'original';
  ctx.drawImage(sp, sx - BLDG_ANCHOR_X * scale, sy - anchorY, dw, dh);
  ctx.restore();

  if (b.type === 'casino') {
    const wheelY = sy - 102 * scale;
    drawCasinoRouletteWheel(ctx, sx, wheelY, 18 * scale, timeSec * 0.75);
  }

  if (mode === 'modern' && zoom >= 0.72) {
    const lv = b.level || 1;
    const roofHeights: Record<BuildingType, number> = {
      snackbar: 82,
      halfway_house: 84,
      practice_green: 60,
      tennis_court: 52,
      pool_spa: 78,
      helipad: 68,
      driving_range: 78,
      cart_garage: 94,
      country_home: 92,
      proshop: 102,
      castle: 118,
      marina: 118,
      clubhouse: 146,
      casino: 128,
      hotel: 158,
    };
    const topPx = (roofHeights[b.type] + (lv >= 2 ? 26 : 0)) * scale;
    const stars = lv > 1 ? ` ${'★'.repeat(Math.min(5, lv - 1))}` : '';
    ctx.font = `700 ${Math.round(9.5 * zoom)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    const label = `${binfo.label}${stars}`;
    const lw = ctx.measureText(label).width + 13 * zoom;
    const ly = sy - topPx - 16 * zoom;
    ctx.fillStyle = 'rgba(13, 25, 19, 0.88)';
    ctx.beginPath();
    ctx.roundRect(sx - lw / 2, ly, lw, 15.5 * zoom, 5 * zoom);
    ctx.fill();
    ctx.strokeStyle = 'rgba(240, 207, 107, 0.58)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#f8f5e8';
    ctx.fillText(label, sx, ly + 11 * zoom);
  }
}

function drawFlag(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  hole: Hole,
  sx: number,
  sy: number,
  zoom: number,
  mode: AssetMode,
  timeSec: number
): void {
  const topDown = isTopDownView();
  ctx.fillStyle = '#f0efe8';
  ctx.beginPath();
  ctx.ellipse(sx, sy, 4.4 * zoom, (topDown ? 4.0 : 2.4) * zoom, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#18201b';
  ctx.beginPath();
  ctx.ellipse(sx, sy, 3.2 * zoom, (topDown ? 3.0 : 1.7) * zoom, 0, 0, Math.PI * 2);
  ctx.fill();

  if (mode === 'original' || mode === 'mixed') {
    const frameIdx = Math.floor(timeSec * 8 + hole.number) % 8;
    const key = `anim_flag_${state.theme}`;
    const frame = originalAssets.getAnimFrame(key, frameIdx, 8);
    if (frame) {
      const scale = 1.05 * zoom;
      const dw = frame.sw * scale;
      const dh = frame.sh * scale;
      ctx.save();
      ctx.imageSmoothingEnabled = mode === 'mixed';
      ctx.drawImage(frame.img, frame.sx, frame.sy, frame.sw, frame.sh, sx - dw * 0.25, sy - dh + 2 * zoom, dw, dh);
      ctx.restore();
      drawHoleNumberBadge(ctx, hole.number, sx, sy - dh - 5 * zoom, zoom);
      return;
    }
  }

  const poleH = 31 * zoom;
  const wAng = state.windAngle + ((state.settings?.mapRotation || 0) * Math.PI) / 2;
  const windDirX = (topDown ? Math.cos(wAng) : Math.cos(wAng) - Math.sin(wAng)) >= 0 ? 1 : -1;
  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  ctx.lineWidth = Math.max(1.5, 2 * zoom);
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx + 16 * zoom, sy - 6 * zoom);
  ctx.stroke();

  ctx.strokeStyle = '#f8f5eb';
  ctx.lineWidth = Math.max(1.4, 2 * zoom);
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx, sy - poleH);
  ctx.stroke();
  ctx.fillStyle = '#f2d16b';
  ctx.beginPath();
  ctx.arc(sx, sy - poleH - 1 * zoom, 1.7 * zoom, 0, Math.PI * 2);
  ctx.fill();

  const flutter = 0.8 + Math.min(0.6, state.windSpeed * 0.04);
  const wave1 = Math.sin(timeSec * 6.4 * flutter + hole.number) * 2.5 * zoom;
  const wave2 = Math.cos(timeSec * 6.4 * flutter + hole.number) * 1.6 * zoom;
  ctx.fillStyle = '#e63946';
  ctx.beginPath();
  ctx.moveTo(sx, sy - poleH);
  ctx.quadraticCurveTo(
    sx + windDirX * 8 * zoom,
    sy - poleH + 1 * zoom + wave1,
    sx + windDirX * 17 * zoom,
    sy - poleH + 4 * zoom + wave2
  );
  ctx.quadraticCurveTo(sx + windDirX * 8 * zoom, sy - poleH + 7.5 * zoom + wave1, sx, sy - poleH + 10.5 * zoom);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.beginPath();
  ctx.moveTo(sx, sy - poleH);
  ctx.lineTo(sx + windDirX * 12 * zoom, sy - poleH + 3.5 * zoom + wave1 * 0.6);
  ctx.lineTo(sx, sy - poleH + 5 * zoom);
  ctx.closePath();
  ctx.fill();

  drawHoleNumberBadge(ctx, hole.number, sx, sy - poleH - 8 * zoom, zoom);
}

function drawHoleNumberBadge(ctx: CanvasRenderingContext2D, num: number, x: number, y: number, zoom: number): void {
  const r = Math.max(7.5, 9 * zoom);
  ctx.fillStyle = '#153322';
  ctx.strokeStyle = '#f2d16b';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${Math.round(9.5 * zoom)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(num), x, y + 0.5);
  ctx.textBaseline = 'alphabetic';
}

function drawTeeMarkers(ctx: CanvasRenderingContext2D, hole: Hole, sx: number, sy: number, zoom: number): void {
  // Subtle freshly-cut tee pad highlight
  ctx.fillStyle = 'rgba(195, 245, 145, 0.14)';
  ctx.beginPath();
  ctx.ellipse(sx, sy, 15 * zoom, (isTopDownView() ? 11.5 : 7.6) * zoom, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = Math.max(1, 1.2 * zoom);
  ctx.stroke();

  // Miniature tee sign post next to markers
  const sxSign = sx + 16 * zoom;
  const sySign = sy - 2 * zoom;
  ctx.strokeStyle = '#6b4726';
  ctx.lineWidth = Math.max(1.2, 1.5 * zoom);
  ctx.beginPath();
  ctx.moveTo(sxSign, sySign + 2 * zoom);
  ctx.lineTo(sxSign, sySign - 6 * zoom);
  ctx.stroke();
  ctx.fillStyle = '#183d26';
  ctx.fillRect(sxSign - 3 * zoom, sySign - 9 * zoom, 6 * zoom, 4 * zoom);
  ctx.strokeStyle = '#f2d16b';
  ctx.lineWidth = 0.7;
  ctx.strokeRect(sxSign - 3 * zoom, sySign - 9 * zoom, 6 * zoom, 4 * zoom);

  for (const off of [-10, 10]) {
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.beginPath();
    ctx.ellipse(sx + off * zoom + 1.5 * zoom, sy + 1.5 * zoom, 3.6 * zoom, 1.9 * zoom, 0, 0, Math.PI * 2);
    ctx.fill();
    const g = ctx.createRadialGradient(sx + off * zoom - 1 * zoom, sy - 1.5 * zoom, 0.5 * zoom, sx + off * zoom, sy, 3.5 * zoom);
    g.addColorStop(0, '#ff8585');
    g.addColorStop(0.55, '#d92b36');
    g.addColorStop(1, '#7a1118');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(sx + off * zoom, sy - 0.8 * zoom, 3.4 * zoom, 0, Math.PI * 2);
    ctx.fill();
  }

  const px = sx - 16 * zoom;
  const py = sy - 3 * zoom;
  ctx.strokeStyle = '#d9d4c4';
  ctx.lineWidth = Math.max(1.2, 1.6 * zoom);
  ctx.beginPath();
  ctx.moveTo(px, py + 3 * zoom);
  ctx.lineTo(px, py - 7 * zoom);
  ctx.stroke();
  ctx.fillStyle = '#1f6e3f';
  ctx.beginPath();
  ctx.roundRect(px - 2.4 * zoom, py - 10 * zoom, 4.8 * zoom, 5 * zoom, 1.2 * zoom);
  ctx.fill();

  if (zoom >= 0.65) {
    ctx.font = `700 ${Math.round(8.5 * zoom)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(13, 27, 20, 0.9)';
    ctx.beginPath();
    ctx.roundRect(sx - 23 * zoom, sy + 6 * zoom, 46 * zoom, 13.5 * zoom, 4.5 * zoom);
    ctx.fill();
    ctx.strokeStyle = 'rgba(240, 207, 107, 0.55)';
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.fillStyle = '#f5df86';
    ctx.fillText(`H${hole.number} P${hole.ratings.par}`, sx, sy + 15.5 * zoom);
  }
}

function drawHoleLines(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  cam: CameraState,
  w: number,
  h: number,
  mode: AssetMode
): void {
  for (const hole of state.holes) {
    const tE = getInterpolatedElevation(state, hole.teeX + 0.5, hole.teeY + 0.5);
    const gE = getInterpolatedElevation(state, hole.greenX + 0.5, hole.greenY + 0.5);
    const a = gridToScreen(hole.teeX + 0.5, hole.teeY + 0.5, tE, cam, w, h);
    const b = gridToScreen(hole.greenX + 0.5, hole.greenY + 0.5, gE, cam, w, h);

    ctx.save();
    ctx.strokeStyle = mode === 'original' ? 'rgba(255, 240, 120, 0.52)' : 'rgba(255, 245, 180, 0.36)';
    ctx.lineWidth = Math.max(1.5, 2 * cam.zoom);
    ctx.setLineDash([6 * cam.zoom, 5 * cam.zoom]);
    ctx.beginPath();
    ctx.moveTo(a.sx, a.sy);
    if (hole.waypointX !== undefined && hole.waypointY !== undefined) {
      const wE = getInterpolatedElevation(state, hole.waypointX + 0.5, hole.waypointY + 0.5);
      const mid = gridToScreen(hole.waypointX + 0.5, hole.waypointY + 0.5, wE, cam, w, h);
      ctx.quadraticCurveTo(mid.sx, mid.sy, b.sx, b.sy);
    } else {
      ctx.lineTo(b.sx, b.sy);
    }
    ctx.stroke();
    ctx.restore();
  }
}

const shadeHexCache = new Map<string, string>();
function shadeHex(hex: string, pct: number): string {
  const key = `${hex}_${pct}`;
  const hit = shadeHexCache.get(key);
  if (hit) return hit;
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  if (clean.length !== 6) return hex;
  const num = parseInt(clean, 16);
  if (Number.isNaN(num)) return hex;
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const factor = pct >= 0 ? pct : 1 + pct;
  const r = pct >= 0 ? clampByte(((num >> 16) & 255) + (255 - ((num >> 16) & 255)) * factor) : clampByte(((num >> 16) & 255) * factor);
  const g = pct >= 0 ? clampByte(((num >> 8) & 255) + (255 - ((num >> 8) & 255)) * factor) : clampByte(((num >> 8) & 255) * factor);
  const b = pct >= 0 ? clampByte((num & 255) + (255 - (num & 255)) * factor) : clampByte((num & 255) * factor);
  const res = `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
  if (shadeHexCache.size < 400) shadeHexCache.set(key, res);
  return res;
}

function hashId(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const smoothstep = (t: number) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};
const lerpNum = (a: number, b: number, t: number) => a + (b - a) * t;

interface GolferCharacterSpec {
  id: string;
  name: string;
  gender: 'male' | 'female';
  personality: GolferPersonality;
  shirtColor: string;
  pantsColor: string;
  skinColor: string;
  hatColor: string;
  isPlayerHero?: boolean;
}

interface GolferPose {
  bodyY: number; // px (scaled by zoom or unscaled * zoom inside draw)
  torsoLean: number;
  torsoTwist: number;
  headPitch: number;
  headTurn: number;
  backFootX: number;
  backFootY: number;
  backKneeX: number;
  backKneeY: number;
  backToeLift: number;
  frontFootX: number;
  frontFootY: number;
  frontKneeX: number;
  frontKneeY: number;
  frontToeLift: number;
  frontArmAng: number;
  frontElbowBend: number;
  backArmAng: number;
  backElbowBend: number;
  twoHandGrip: boolean;
  clubMode: 'grip' | 'carry_trail' | 'in_bag' | 'raise_celebrate';
  clubAng: number;
  clubType: 'wood' | 'iron' | 'wedge' | 'putter';
  bagMode: 'shoulder' | 'ground_stand' | 'none';
  sway: number;
  swingBlur?: { radius: number; startAng: number; endAng: number; alpha: number; perfect?: boolean };
  celebrateSparkles?: number;
}

function drawSpokedWheel(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  angle: number,
  zoom: number,
  rimColor = '#dce3de',
  spokes = 5
): void {
  ctx.fillStyle = '#191e1c';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#323a36';
  ctx.lineWidth = Math.max(0.65, 0.75 * zoom);
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.82, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = rimColor;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.56, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#48524d';
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.45, 0, Math.PI * 2);
  ctx.fill();

  if (r >= 2.2 * zoom) {
    ctx.strokeStyle = rimColor;
    ctx.lineWidth = Math.max(0.65, 0.78 * zoom);
    ctx.beginPath();
    for (let i = 0; i < spokes; i++) {
      const a = angle + (i * Math.PI * 2) / spokes;
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * r * 0.48, cy + Math.sin(a) * r * 0.48);
    }
    ctx.stroke();
  }

  ctx.fillStyle = '#eef4f0';
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.19, 0, Math.PI * 2);
  ctx.fill();
}

function drawVehicleLights(
  ctx: CanvasRenderingContext2D,
  fx: number,
  fy: number,
  rx: number,
  ry: number,
  zoom: number,
  tod: number,
  coneLen = 16
): void {
  const dusk = tod > 0.65 ? Math.min(1, (tod - 0.65) / 0.25) : 0;
  if (dusk > 0.03) {
    const reach = coneLen * zoom * (0.65 + 0.55 * dusk);
    const spreadTop = (3.4 + 2.6 * dusk) * zoom;
    const spreadBot = (2.8 + 2.4 * dusk) * zoom;
    const g = ctx.createLinearGradient(fx, fy, fx + reach, fy);
    g.addColorStop(0, `rgba(255, 244, 178, ${(0.08 + dusk * 0.34).toFixed(3)})`);
    g.addColorStop(1, 'rgba(255, 232, 140, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(fx, fy - 1.2 * zoom);
    ctx.lineTo(fx + reach, fy - spreadTop);
    ctx.lineTo(fx + reach, fy + spreadBot);
    ctx.lineTo(fx, fy + 1.2 * zoom);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = '#75807a';
  ctx.beginPath();
  ctx.ellipse(fx, fy, 1.45 * zoom, 1.85 * zoom, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = dusk > 0.15 ? '#fff8cc' : '#fff2ad';
  ctx.beginPath();
  ctx.ellipse(fx + 0.25 * zoom, fy, 1.05 * zoom, 1.45 * zoom, 0, 0, Math.PI * 2);
  ctx.fill();
  if (dusk > 0.08) {
    ctx.fillStyle = `rgba(255, 236, 145, ${(0.12 + dusk * 0.32).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(fx + 0.5 * zoom, fy, (2.4 + dusk * 3.0) * zoom, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = '#382020';
  ctx.fillRect(rx - 0.8 * zoom, ry - 1.3 * zoom, 1.4 * zoom, 2.6 * zoom);
  ctx.fillStyle = dusk > 0.1 ? '#ff4444' : '#bd2828';
  ctx.fillRect(rx - 0.55 * zoom, ry - 0.9 * zoom, 1.0 * zoom, 1.8 * zoom);
  if (dusk > 0.08) {
    ctx.fillStyle = `rgba(255, 58, 58, ${(0.1 + dusk * 0.36).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(rx - 0.5 * zoom, ry, (2.0 + dusk * 2.6) * zoom, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawMotionPuffs(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  phase: number,
  zoom: number,
  colorRgb = '234, 226, 204',
  count = 3
): void {
  for (let i = 0; i < count; i++) {
    const t = ((phase + i / count) % 1 + 1) % 1;
    const px = ox - t * 11.2 * zoom;
    const py = oy - Math.sin(t * Math.PI * 0.85) * 2.6 * zoom - t * 1.6 * zoom;
    const pr = (1.05 + t * 2.1) * zoom;
    const alpha = (1 - t) * (1 - t) * 0.4;
    ctx.fillStyle = `rgba(${colorRgb}, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }
}

const HAIR_PALETTE = ['#2b1e16', '#5a3822', '#8f5b2e', '#d6a656', '#3d261a', '#b55233', '#7a7f86'];
const BAG_COLORS: Record<GolferPersonality, string> = {
  Pro: '#1c2633',
  Wealthy: '#4b2630',
  Celebrity: '#2e1f3d',
  Critic: '#2f3a32',
  Architect: '#5e4328',
  Weekend: '#25382e',
};

function getGolferTraits(spec: GolferCharacterSpec) {
  const h = hashId(spec.name || spec.id);
  const hairColor = HAIR_PALETTE[h % HAIR_PALETTE.length];
  const femaleStyle = spec.personality === 'Wealthy' ? 1 : h % 3;
  const wearsSkirt = spec.gender === 'female' && (spec.personality !== 'Architect' || (h & 1) === 0);
  const bagColor = spec.isPlayerHero ? '#1a4f30' : BAG_COLORS[spec.personality] || '#25382e';
  const coverColor = spec.isPlayerHero
    ? '#c93838'
    : spec.personality === 'Wealthy'
    ? '#d4a33b'
    : spec.shirtColor;
  return { h, hairColor, femaleStyle, wearsSkirt, bagColor, coverColor };
}

function drawGolfBag(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  zoom: number,
  bagColor: string,
  accentColor: string,
  isStand: boolean,
  isArchitect: boolean,
  hasTowel: boolean,
  sway: number
): void {
  ctx.save();
  ctx.translate(x, y);

  if (isStand) {
    // Tripod aluminum stand legs planted cleanly on ground (x,y is base center when stand)
    ctx.strokeStyle = '#c8d2d8';
    ctx.lineWidth = Math.max(0.9, 1.15 * zoom);
    ctx.beginPath();
    ctx.moveTo(-1.2 * zoom, -9.5 * zoom);
    ctx.lineTo(-4.4 * zoom, 0);
    ctx.moveTo(0.8 * zoom, -9.5 * zoom);
    ctx.lineTo(3.2 * zoom, 0);
    ctx.stroke();
    ctx.translate(0, -6.2 * zoom);
    ctx.rotate(-0.22);
  } else {
    ctx.rotate(angle);
  }

  // Clubs peeking from divider collar
  ctx.strokeStyle = '#dde5ea';
  ctx.lineWidth = Math.max(0.85, 0.95 * zoom);
  ctx.beginPath();
  ctx.moveTo(-1.4 * zoom, -5.2 * zoom);
  ctx.lineTo(-2.7 * zoom, -11.4 * zoom);
  ctx.moveTo(0.0, -5.2 * zoom);
  ctx.lineTo(-0.3 * zoom, -10.5 * zoom);
  ctx.moveTo(1.3 * zoom, -5.2 * zoom);
  ctx.lineTo(2.1 * zoom, -9.6 * zoom);
  ctx.stroke();

  // Driver headcover sock + iron blades
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.ellipse(-2.8 * zoom, -11.4 * zoom, 1.65 * zoom, 1.25 * zoom, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(-3.5 * zoom, -12.3 * zoom, 0.55 * zoom, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#cfd8df';
  ctx.fillRect(-0.8 * zoom, -10.9 * zoom, 1.7 * zoom, 0.75 * zoom);
  ctx.fillRect(1.5 * zoom, -10.0 * zoom, 1.6 * zoom, 0.75 * zoom);

  // Architect blueprint roll sticking out of bag
  if (isArchitect) {
    ctx.save();
    ctx.translate(1.4 * zoom, -8.5 * zoom);
    ctx.rotate(0.28);
    ctx.fillStyle = '#eef8fc';
    ctx.fillRect(-0.9 * zoom, -3.6 * zoom, 1.9 * zoom, 6.2 * zoom);
    ctx.fillStyle = '#2b82c9';
    ctx.fillRect(-0.9 * zoom, -3.4 * zoom, 1.9 * zoom, 0.9 * zoom);
    ctx.fillRect(-0.9 * zoom, -0.5 * zoom, 1.9 * zoom, 0.55 * zoom);
    ctx.restore();
  }

  // Main bag body + shade
  ctx.fillStyle = bagColor;
  ctx.beginPath();
  ctx.roundRect(-2.5 * zoom, -5.2 * zoom, 5.0 * zoom, 11.4 * zoom, 1.6 * zoom);
  ctx.fill();
  ctx.fillStyle = shadeHex(bagColor, -0.25);
  ctx.fillRect(-2.5 * zoom, -4.6 * zoom, 1.7 * zoom, 10.2 * zoom);

  // Side ball pocket & divider cuff
  ctx.fillStyle = shadeHex(bagColor, 0.14);
  ctx.beginPath();
  ctx.roundRect(0.9 * zoom, -0.6 * zoom, 1.8 * zoom, 5.2 * zoom, 0.7 * zoom);
  ctx.fill();
  ctx.fillStyle = '#181c20';
  ctx.fillRect(-2.6 * zoom, -5.5 * zoom, 5.2 * zoom, 1.2 * zoom);
  ctx.fillStyle = '#f0cf6b';
  ctx.fillRect(-2.4 * zoom, -1.8 * zoom, 4.8 * zoom, 1.1 * zoom);

  // Draped caddie/player towel
  if (hasTowel) {
    ctx.save();
    ctx.translate(-2.4 * zoom, -3.5 * zoom);
    ctx.rotate(sway * 0.45);
    ctx.fillStyle = '#f7f4e8';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-1.5 * zoom, 4.6 * zoom);
    ctx.lineTo(0.4 * zoom, 4.8 * zoom);
    ctx.lineTo(0.7 * zoom, 0.4 * zoom);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#245938';
    ctx.fillRect(-1.3 * zoom, 3.6 * zoom, 1.6 * zoom, 0.65 * zoom);
    ctx.restore();
  }

  ctx.restore();
}

function drawGolferHead(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  zoom: number,
  spec: GolferCharacterSpec,
  sway: number,
  headTurn: number,
  showMid: boolean,
  showFine: boolean,
  inCart = false
): void {
  const { hairColor, femaleStyle, h } = getGolferTraits(spec);
  const lookShift = headTurn * 0.65 * zoom;

  // Back hair & female ponytail behind head
  if (spec.gender === 'female') {
    if (femaleStyle !== 1) {
      ctx.save();
      ctx.translate(cx - r * 0.72, cy - r * 0.08);
      const ponySway = sway * 0.55;
      ctx.fillStyle = hairColor;
      ctx.beginPath();
      ctx.moveTo(0, -0.4 * zoom);
      ctx.quadraticCurveTo(-2.8 * zoom + ponySway, 1.4 * zoom, -2.5 * zoom + ponySway * 1.4, 4.4 * zoom);
      ctx.quadraticCurveTo(-0.5 * zoom + ponySway * 0.8, 3.2 * zoom, 0.4 * zoom, 0.8 * zoom);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = spec.shirtColor;
      ctx.beginPath();
      ctx.arc(-0.1 * zoom, 0, 0.8 * zoom, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      ctx.fillStyle = hairColor;
      ctx.beginPath();
      ctx.arc(cx - 0.5 * zoom, cy + 0.6 * zoom, r * 1.02, 0.1 * Math.PI, 1.15 * Math.PI);
      ctx.fill();
    }
  } else {
    ctx.fillStyle = hairColor;
    ctx.beginPath();
    ctx.arc(cx - 0.4 * zoom, cy + 0.2 * zoom, r * 0.98, Math.PI * 0.72, Math.PI * 1.32);
    ctx.fill();
  }

  // Head skin + jaw shade + ear
  ctx.fillStyle = spec.skinColor;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(110, 55, 30, 0.15)';
  ctx.beginPath();
  ctx.arc(cx, cy, r, Math.PI * 0.45, Math.PI * 1.15);
  ctx.fill();

  if (showFine) {
    ctx.fillStyle = shadeHex(spec.skinColor, -0.1);
    ctx.beginPath();
    ctx.arc(cx - r * 0.48, cy + 0.25 * zoom, 0.75 * zoom, 0, Math.PI * 2);
    ctx.fill();
  }

  // Facial eye/blush hints or sunglasses/spectacles
  if (spec.personality === 'Celebrity' || spec.personality === 'Wealthy') {
    ctx.fillStyle = spec.personality === 'Celebrity' ? '#1c1824' : '#2b1e16';
    ctx.fillRect(cx + 0.6 * zoom + lookShift, cy - 0.75 * zoom, 2.3 * zoom, 1.15 * zoom);
    if (spec.personality === 'Celebrity' && showMid) {
      ctx.strokeStyle = '#e8c052';
      ctx.lineWidth = 0.55 * zoom;
      ctx.strokeRect(cx + 0.6 * zoom + lookShift, cy - 0.75 * zoom, 2.3 * zoom, 1.15 * zoom);
    }
    if (showFine) {
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fillRect(cx + 1.0 * zoom + lookShift, cy - 0.55 * zoom, 0.8 * zoom, 0.35 * zoom);
    }
  } else if (showFine) {
    ctx.fillStyle = '#1f1c18';
    ctx.beginPath();
    ctx.arc(cx + 1.8 * zoom + lookShift, cy - 0.25 * zoom, 0.48 * zoom, 0, Math.PI * 2);
    ctx.fill();
    if (spec.personality === 'Critic') {
      ctx.strokeStyle = '#332f2a';
      ctx.lineWidth = 0.45 * zoom;
      ctx.beginPath();
      ctx.arc(cx + 1.75 * zoom + lookShift, cy - 0.25 * zoom, 0.9 * zoom, 0, Math.PI * 2);
      ctx.stroke();
    } else if (spec.gender === 'female') {
      ctx.fillStyle = 'rgba(235, 118, 102, 0.22)';
      ctx.beginPath();
      ctx.arc(cx + 1.4 * zoom + lookShift, cy + 0.85 * zoom, 0.75 * zoom, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Headwear by personality & gender
  if (spec.personality === 'Critic' && !inCart) {
    // Classic wool beret
    ctx.save();
    ctx.translate(cx - 0.3 * zoom, cy - r * 0.78);
    ctx.rotate(-0.18);
    ctx.fillStyle = spec.hatColor;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.18, r * 0.54, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = shadeHex(spec.hatColor, -0.25);
    ctx.fillRect(-0.35 * zoom, -r * 0.65, 0.7 * zoom, 0.8 * zoom);
    ctx.restore();
  } else if (spec.personality === 'Wealthy' && spec.gender === 'female') {
    // Wide-brimmed straw sunhat
    ctx.fillStyle = '#ecd59c';
    ctx.beginPath();
    ctx.ellipse(cx + 0.1 * zoom, cy - r * 0.45, r * 1.58, r * 0.4, 0.04, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.45, r * 0.9, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = spec.shirtColor;
    ctx.fillRect(cx - r * 0.88, cy - r * 0.62, r * 1.76, 0.8 * zoom);
  } else if (spec.personality === 'Celebrity') {
    // Open-top star visor showing hair crown
    ctx.fillStyle = hairColor;
    ctx.beginPath();
    ctx.arc(cx - 0.1 * zoom, cy - r * 0.22, r * 0.98, Math.PI * 1.05, Math.PI * -0.05);
    ctx.fill();
    ctx.fillStyle = spec.hatColor;
    ctx.fillRect(cx - r * 0.98, cy - r * 0.52, r * 1.96, 1.35 * zoom);
    ctx.beginPath();
    ctx.ellipse(cx + r * 0.72, cy - r * 0.24, r * 0.88, 0.9 * zoom, 0.08, 0, Math.PI * 2);
    ctx.fill();
    if (showMid) {
      ctx.fillStyle = '#ffd84d';
      ctx.beginPath();
      ctx.arc(cx + r * 0.42, cy - r * 0.4, 0.65 * zoom, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (spec.personality === 'Architect' || (spec.personality === 'Wealthy' && spec.gender === 'male')) {
    // Neat tweed / country-club flat cap
    ctx.fillStyle = spec.hatColor;
    ctx.beginPath();
    ctx.ellipse(cx - 0.2 * zoom, cy - r * 0.62, r * 1.12, r * 0.52, -0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = shadeHex(spec.hatColor, -0.2);
    ctx.beginPath();
    ctx.ellipse(cx + r * 0.74, cy - r * 0.36, r * 0.68, 0.78 * zoom, 0.06, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Tour / Classic Baseball Cap (Weekend 1-in-3 can flip cap backwards)
    const capBack = !spec.isPlayerHero && spec.personality === 'Weekend' && h % 3 === 0 && !inCart;
    const hatTopY = cy - r * 0.26;
    ctx.fillStyle = spec.hatColor;
    ctx.beginPath();
    ctx.arc(cx - 0.1 * zoom, hatTopY, r * 1.04, Math.PI * 0.96, Math.PI * 0.04);
    ctx.fill();
    ctx.fillStyle = shadeHex(spec.hatColor, 0.14);
    ctx.beginPath();
    ctx.arc(cx + 0.3 * zoom, hatTopY - 0.8 * zoom, r * 0.58, Math.PI * 1.1, Math.PI * -0.15);
    ctx.fill();
    ctx.fillStyle = spec.hatColor;
    ctx.beginPath();
    ctx.ellipse(cx + (capBack ? -r * 0.72 : r * 0.74), hatTopY + 0.25 * zoom, r * 0.82, 0.85 * zoom, capBack ? -0.08 : 0.08, 0, Math.PI * 2);
    ctx.fill();
    if ((spec.personality === 'Pro' || spec.isPlayerHero) && showMid && !capBack) {
      ctx.fillStyle = spec.isPlayerHero ? '#f0cf6b' : '#ffffff';
      ctx.fillRect(cx + r * 0.28, hatTopY - r * 0.62, 1.3 * zoom, 0.95 * zoom);
    }
  }
}

function drawGolferCharacter(
  ctx: CanvasRenderingContext2D,
  spec: GolferCharacterSpec,
  pose: GolferPose,
  zoom: number
): void {
  const showMid = zoom >= 0.68;
  const showFine = zoom >= 1.05;
  const { wearsSkirt, bagColor, coverColor } = getGolferTraits(spec);
  const by = pose.bodyY;

  if (pose.bagMode === 'ground_stand') {
    drawGolfBag(
      ctx,
      -9.8 * zoom,
      0.4 * zoom,
      0,
      zoom,
      bagColor,
      coverColor,
      true,
      spec.personality === 'Architect',
      spec.personality === 'Pro' || spec.personality === 'Wealthy' || Boolean(spec.isPlayerHero),
      pose.sway
    );
  } else if (pose.bagMode === 'shoulder') {
    drawGolfBag(
      ctx,
      -3.8 * zoom,
      by - 12.6 * zoom,
      -0.25 + pose.sway * 0.08,
      zoom,
      bagColor,
      coverColor,
      false,
      spec.personality === 'Architect',
      spec.personality === 'Pro' || Boolean(spec.isPlayerHero),
      pose.sway
    );
  }

  const drawLimb = (x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, color: string, w1: number, w2: number) => {
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = w1;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.lineWidth = w2;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };

  const drawFootwear = (fx: number, fy: number, toeLift: number, isBack: boolean) => {
    const shoeBase =
      spec.personality === 'Critic' || (spec.personality === 'Wealthy' && spec.gender === 'male')
        ? '#5c3b22'
        : '#f7f6f0';
    const bodyCol = isBack ? shadeHex(shoeBase, -0.18) : shoeBase;
    ctx.save();
    ctx.translate(fx, fy);
    if (toeLift > 0.05) ctx.rotate(-toeLift * 0.35);
    ctx.fillStyle = bodyCol;
    ctx.beginPath();
    ctx.roundRect(-1.4 * zoom, -1.55 * zoom, 4.1 * zoom, 1.35 * zoom, 0.6 * zoom);
    ctx.fill();
    if (showMid) {
      ctx.fillStyle = spec.isPlayerHero ? '#1b6e3f' : isBack ? shadeHex(spec.shirtColor, -0.2) : '#2c353d';
      ctx.fillRect(-0.2 * zoom, -1.45 * zoom, 1.6 * zoom, 0.95 * zoom);
    }
    ctx.fillStyle = '#202629';
    ctx.fillRect(-1.4 * zoom, -0.35 * zoom, 4.2 * zoom, 0.72 * zoom);
    if (showFine && toeLift > 0.2) {
      ctx.fillStyle = '#d4dce0';
      ctx.fillRect(-1.0 * zoom, 0.25 * zoom, 0.55 * zoom, 0.45 * zoom);
      ctx.fillRect(0.5 * zoom, 0.25 * zoom, 0.55 * zoom, 0.45 * zoom);
      ctx.fillRect(1.9 * zoom, 0.25 * zoom, 0.55 * zoom, 0.45 * zoom);
    }
    ctx.restore();
  };

  // Upper body kinematics
  const leanX = Math.sin(pose.torsoLean) * 8.4 * zoom;
  const torsoTopY = by - (spec.gender === 'female' ? 18.0 : 18.5) * zoom;
  const hipY = by - 9.8 * zoom;

  const shBackX = (-2.6 + pose.torsoTwist * 1.6) * zoom + leanX * 0.75;
  const shBackY = torsoTopY + 1.8 * zoom;
  const shFrontX = (2.5 - pose.torsoTwist * 1.1) * zoom + leanX * 0.75;
  const shFrontY = torsoTopY + 1.8 * zoom;

  const solveArm = (sx: number, sy: number, ang: number, bend: number) => {
    const upperL = 3.2 * zoom;
    const foreL = 3.1 * zoom;
    const ex = sx + Math.cos(ang) * upperL;
    const ey = sy + Math.sin(ang) * upperL;
    const fa = ang + bend;
    const hx = ex + Math.cos(fa) * foreL;
    const hy = ey + Math.sin(fa) * foreL;
    return { ex, ey, hx, hy };
  };

  const frontArm = solveArm(shFrontX, shFrontY, pose.frontArmAng, pose.frontElbowBend);
  const backArm = pose.twoHandGrip
    ? solveArm(shBackX, shBackY, Math.atan2(frontArm.hy - shBackY, frontArm.hx - shBackX) - 0.12, 0.16)
    : solveArm(shBackX, shBackY, pose.backArmAng, pose.backElbowBend);

  // Back arm behind torso (when not wrapping front in twoHandGrip)
  if (!pose.twoHandGrip) {
    drawLimb(
      shBackX,
      shBackY,
      backArm.ex,
      backArm.ey,
      backArm.hx,
      backArm.hy,
      shadeHex(spec.skinColor, -0.16),
      2.0 * zoom,
      1.75 * zoom
    );
    ctx.strokeStyle = shadeHex(spec.shirtColor, -0.22);
    ctx.lineWidth = 2.4 * zoom;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(shBackX, shBackY);
    ctx.lineTo((shBackX + backArm.ex) * 0.5, (shBackY + backArm.ey) * 0.5);
    ctx.stroke();
  }

  // Legs (back then front)
  const legW = (spec.gender === 'female' ? 2.4 : 2.8) * zoom;
  const calfW = (spec.gender === 'female' ? 2.0 : 2.3) * zoom;
  const backLegCol = wearsSkirt ? shadeHex(spec.skinColor, -0.16) : shadeHex(spec.pantsColor, -0.2);
  const frontLegCol = wearsSkirt ? spec.skinColor : spec.pantsColor;

  drawLimb(
    -1.5 * zoom,
    hipY,
    pose.backKneeX * zoom,
    by + pose.backKneeY * zoom,
    pose.backFootX * zoom,
    by + (pose.backFootY - 1.1) * zoom,
    backLegCol,
    legW,
    calfW
  );
  if (wearsSkirt) {
    ctx.strokeStyle = '#f2f0e6';
    ctx.lineWidth = calfW * 1.05;
    ctx.beginPath();
    ctx.moveTo(pose.backFootX * zoom, by + (pose.backFootY - 2.3) * zoom);
    ctx.lineTo(pose.backFootX * zoom, by + (pose.backFootY - 1.1) * zoom);
    ctx.stroke();
  }
  drawFootwear(pose.backFootX * zoom, by + pose.backFootY * zoom, pose.backToeLift, true);

  drawLimb(
    1.5 * zoom,
    hipY,
    pose.frontKneeX * zoom,
    by + pose.frontKneeY * zoom,
    pose.frontFootX * zoom,
    by + (pose.frontFootY - 1.1) * zoom,
    frontLegCol,
    legW,
    calfW
  );
  if (wearsSkirt) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = calfW * 1.05;
    ctx.beginPath();
    ctx.moveTo(pose.frontFootX * zoom, by + (pose.frontFootY - 2.3) * zoom);
    ctx.lineTo(pose.frontFootX * zoom, by + (pose.frontFootY - 1.1) * zoom);
    ctx.stroke();
  } else if (showMid) {
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 0.75 * zoom;
    ctx.beginPath();
    ctx.moveTo(1.9 * zoom, hipY + 0.6 * zoom);
    ctx.lineTo(pose.frontKneeX * zoom + 0.5 * zoom, by + pose.frontKneeY * zoom);
    ctx.stroke();
  }
  drawFootwear(pose.frontFootX * zoom, by + pose.frontFootY * zoom, pose.frontToeLift, false);

  // Female pleated skort / skirt over hips
  if (wearsSkirt) {
    const skColor = spec.pantsColor;
    ctx.fillStyle = skColor;
    ctx.beginPath();
    ctx.moveTo(-3.2 * zoom + leanX * 0.2, by - 10.6 * zoom);
    ctx.lineTo(3.2 * zoom + leanX * 0.2, by - 10.6 * zoom);
    ctx.lineTo(4.3 * zoom, by - 6.3 * zoom);
    ctx.lineTo(-4.3 * zoom, by - 6.3 * zoom);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = shadeHex(skColor, -0.2);
    ctx.fillRect(-4.1 * zoom, by - 7.1 * zoom, 2.8 * zoom, 0.8 * zoom);
    if (showMid) {
      ctx.strokeStyle = shadeHex(skColor, -0.28);
      ctx.lineWidth = 0.7 * zoom;
      ctx.beginPath();
      ctx.moveTo(-1.1 * zoom, by - 10.2 * zoom);
      ctx.lineTo(-1.5 * zoom, by - 6.5 * zoom);
      ctx.moveTo(1.2 * zoom, by - 10.2 * zoom);
      ctx.lineTo(1.6 * zoom, by - 6.5 * zoom);
      ctx.stroke();
    }
  }

  // Torso silhouette + 3-tone shading
  const topHalfW = (spec.gender === 'female' ? 3.8 : 4.5) * zoom;
  const waistHalfW = (spec.gender === 'female' ? 3.0 : 3.5) * zoom;
  const untuck = spec.personality === 'Weekend' && !spec.isPlayerHero ? 0.8 * zoom : 0;

  ctx.fillStyle = spec.shirtColor;
  ctx.beginPath();
  ctx.moveTo(-topHalfW + leanX, torsoTopY + 1.2 * zoom);
  ctx.quadraticCurveTo(leanX, torsoTopY - 0.6 * zoom, topHalfW + leanX, torsoTopY + 1.2 * zoom);
  ctx.lineTo(waistHalfW, hipY + untuck);
  ctx.lineTo(-waistHalfW, hipY + untuck);
  ctx.closePath();
  ctx.fill();

  // Shading strip shifted subtly by torsoTwist
  const shadeW = clamp01(0.36 - pose.torsoTwist * 0.16) * (topHalfW * 2);
  ctx.fillStyle = shadeHex(spec.shirtColor, -0.22);
  ctx.beginPath();
  ctx.moveTo(-topHalfW + leanX, torsoTopY + 1.0 * zoom);
  ctx.lineTo(-topHalfW + leanX + shadeW, torsoTopY + 0.6 * zoom);
  ctx.lineTo(-waistHalfW + shadeW * 0.85, hipY + untuck);
  ctx.lineTo(-waistHalfW, hipY + untuck);
  ctx.closePath();
  ctx.fill();

  // Sunlit front highlight rim
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.lineWidth = 0.9 * zoom;
  ctx.beginPath();
  ctx.moveTo(topHalfW * 0.35 + leanX, torsoTopY + 0.6 * zoom);
  ctx.lineTo(topHalfW + leanX, torsoTopY + 1.4 * zoom);
  ctx.stroke();

  // Personality torso details
  if (spec.personality === 'Weekend' && !spec.isPlayerHero) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.fillRect(-waistHalfW + 0.2 * zoom, torsoTopY + 3.2 * zoom, waistHalfW * 2 - 0.4 * zoom, 1.5 * zoom);
  } else if (spec.personality === 'Critic') {
    ctx.fillStyle = 'rgba(20, 26, 22, 0.22)';
    ctx.beginPath();
    ctx.roundRect(-waistHalfW + 0.4 * zoom, torsoTopY + 2.2 * zoom, waistHalfW * 2 - 0.8 * zoom, 5.8 * zoom, 1.0 * zoom);
    ctx.fill();
  } else if (spec.personality === 'Wealthy') {
    // Knotted preppy sweater draped over shoulders
    const swCol = spec.shirtColor === '#ffffff' || spec.shirtColor === '#f0cf6b' ? '#245938' : '#f5eed8';
    ctx.strokeStyle = swCol;
    ctx.lineWidth = 1.9 * zoom;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-topHalfW * 0.78 + leanX, torsoTopY + 1.0 * zoom);
    ctx.quadraticCurveTo(0.8 * zoom + leanX, torsoTopY + 4.0 * zoom, topHalfW * 0.65 + leanX, torsoTopY + 1.2 * zoom);
    ctx.stroke();
    ctx.fillStyle = swCol;
    ctx.fillRect(0.2 * zoom + leanX * 0.6, torsoTopY + 3.2 * zoom, 1.3 * zoom, 2.6 * zoom);
    ctx.fillRect(1.8 * zoom + leanX * 0.6, torsoTopY + 3.0 * zoom, 1.2 * zoom, 2.3 * zoom);
  } else if ((spec.personality === 'Pro' || spec.isPlayerHero) && showMid) {
    ctx.fillStyle = spec.isPlayerHero ? '#f0cf6b' : 'rgba(255,255,255,0.65)';
    ctx.fillRect(1.2 * zoom + leanX * 0.6, torsoTopY + 2.9 * zoom, 1.15 * zoom, 1.15 * zoom);
  }

  // Collar & placket + Critic bowtie
  ctx.fillStyle = spec.isPlayerHero ? '#f0cf6b' : '#ffffff';
  ctx.beginPath();
  ctx.moveTo(-1.3 * zoom + leanX, torsoTopY + 0.1 * zoom);
  ctx.lineTo(0.8 * zoom + leanX * 0.9, torsoTopY + 2.2 * zoom);
  ctx.lineTo(2.4 * zoom + leanX, torsoTopY + 0.1 * zoom);
  ctx.closePath();
  ctx.fill();

  if (spec.personality === 'Critic') {
    ctx.fillStyle = '#c43242';
    ctx.beginPath();
    ctx.moveTo(-0.3 * zoom + leanX, torsoTopY + 0.4 * zoom);
    ctx.lineTo(1.0 * zoom + leanX, torsoTopY + 1.1 * zoom);
    ctx.lineTo(-0.3 * zoom + leanX, torsoTopY + 1.8 * zoom);
    ctx.moveTo(2.3 * zoom + leanX, torsoTopY + 0.4 * zoom);
    ctx.lineTo(1.0 * zoom + leanX, torsoTopY + 1.1 * zoom);
    ctx.lineTo(2.3 * zoom + leanX, torsoTopY + 1.8 * zoom);
    ctx.fill();
  }

  // Belt & buckle
  if (untuck === 0) {
    ctx.fillStyle = spec.personality === 'Pro' || spec.personality === 'Celebrity' || spec.isPlayerHero ? '#f5f2ea' : '#2c231b';
    ctx.fillRect(-waistHalfW, hipY - 0.8 * zoom, waistHalfW * 2, 1.25 * zoom);
    if (showMid) {
      ctx.fillStyle = '#f0cf6b';
      ctx.fillRect(0.2 * zoom, hipY - 0.75 * zoom, 1.15 * zoom, 1.15 * zoom);
    }
  }

  // Neck + Head
  ctx.fillStyle = shadeHex(spec.skinColor, -0.1);
  ctx.fillRect(-0.5 * zoom + leanX * 0.95, torsoTopY - 1.6 * zoom, 1.9 * zoom, 2.0 * zoom);

  const headX = 0.45 * zoom + leanX * 1.05;
  const headY = torsoTopY - (spec.gender === 'female' ? 3.25 : 3.45) * zoom + Math.sin(pose.headPitch) * 0.6 * zoom;
  const headR = (spec.gender === 'female' ? 3.25 : 3.48) * zoom;
  drawGolferHead(ctx, headX, headY, headR, zoom, spec, pose.sway, pose.headTurn, showMid, showFine, false);

  // Swing motion-blur arc behind club impact
  if (pose.swingBlur && pose.swingBlur.alpha > 0.02) {
    const { radius, startAng, endAng, alpha, perfect } = pose.swingBlur;
    const a0 = Math.min(startAng, endAng);
    const a1 = Math.max(startAng, endAng);
    ctx.strokeStyle = perfect
      ? `rgba(255, 224, 92, ${alpha.toFixed(3)})`
      : `rgba(255, 246, 175, ${(alpha * 0.85).toFixed(3)})`;
    ctx.lineWidth = 3.5 * zoom;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(shFrontX, shFrontY, radius, a0, a1);
    ctx.stroke();

    ctx.strokeStyle = `rgba(255, 255, 255, ${(alpha * 0.65).toFixed(3)})`;
    ctx.lineWidth = 1.4 * zoom;
    ctx.beginPath();
    ctx.arc(shFrontX, shFrontY, radius * 0.96, a0 + 0.08, a1);
    ctx.stroke();
  }

  // Two-hand grip back arm bridging cleanly into front hands
  if (pose.twoHandGrip) {
    drawLimb(
      shBackX,
      shBackY,
      backArm.ex,
      backArm.ey,
      frontArm.hx,
      frontArm.hy,
      shadeHex(spec.skinColor, -0.14),
      1.9 * zoom,
      1.7 * zoom
    );
    ctx.strokeStyle = shadeHex(spec.shirtColor, -0.2);
    ctx.lineWidth = 2.3 * zoom;
    ctx.beginPath();
    ctx.moveTo(shBackX, shBackY);
    ctx.lineTo((shBackX + backArm.ex) * 0.55, (shBackY + backArm.ey) * 0.55);
    ctx.stroke();
  }

  // Held Golf Club (drawn at hand position)
  const drawHeldClub = (hx: number, hy: number, ang: number) => {
    const shaftLen =
      pose.clubType === 'wood'
        ? 13.4 * zoom
        : pose.clubType === 'iron'
        ? 11.8 * zoom
        : pose.clubType === 'wedge'
        ? 10.8 * zoom
        : 10.0 * zoom;
    const tx = hx + Math.cos(ang) * shaftLen;
    const ty = hy + Math.sin(ang) * shaftLen;

    ctx.strokeStyle = '#252a2e';
    ctx.lineWidth = Math.max(1.3, 1.9 * zoom);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(hx + Math.cos(ang) * 2.4 * zoom, hy + Math.sin(ang) * 2.4 * zoom);
    ctx.stroke();

    ctx.strokeStyle = pose.clubType === 'wood' ? '#3b4248' : '#e4ecf2';
    ctx.lineWidth = Math.max(1.15, 1.55 * zoom);
    ctx.beginPath();
    ctx.moveTo(hx + Math.cos(ang) * 2.2 * zoom, hy + Math.sin(ang) * 2.2 * zoom);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    if (pose.clubType === 'wood') {
      ctx.fillStyle = '#1f252b';
      ctx.beginPath();
      ctx.ellipse(tx, ty, 2.5 * zoom, 1.45 * zoom, ang, 0, Math.PI * 2);
      ctx.fill();
      if (showMid) {
        ctx.fillStyle = '#9aa8b2';
        ctx.beginPath();
        ctx.arc(tx + Math.cos(ang + 0.5) * 0.7 * zoom, ty + Math.sin(ang + 0.5) * 0.7 * zoom, 0.7 * zoom, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (pose.clubType === 'putter') {
      ctx.fillStyle = '#2b333a';
      ctx.beginPath();
      ctx.roundRect(tx - 1.1 * zoom, ty - 0.65 * zoom, 2.3 * zoom, 1.25 * zoom, 0.4 * zoom);
      ctx.fill();
      if (showFine) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(tx - 0.25 * zoom, ty - 0.3 * zoom, 0.65 * zoom, 0.65 * zoom);
      }
    } else {
      ctx.fillStyle = '#cfd8df';
      ctx.beginPath();
      ctx.ellipse(tx, ty, 2.0 * zoom, 0.9 * zoom, ang + 0.15, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  if (pose.clubMode === 'grip') {
    drawHeldClub(frontArm.hx, frontArm.hy, pose.clubAng);
  } else if (pose.clubMode === 'carry_trail') {
    drawHeldClub(backArm.hx, backArm.hy, pose.clubAng);
  } else if (pose.clubMode === 'raise_celebrate') {
    drawHeldClub(backArm.hx, backArm.hy, pose.clubAng);
  }

  // Front arm + sleeve + golf glove hand
  drawLimb(shFrontX, shFrontY, frontArm.ex, frontArm.ey, frontArm.hx, frontArm.hy, spec.skinColor, 2.1 * zoom, 1.85 * zoom);
  ctx.strokeStyle = spec.shirtColor;
  ctx.lineWidth = 2.6 * zoom;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(shFrontX, shFrontY);
  ctx.lineTo((shFrontX + frontArm.ex) * 0.55, (shFrontY + frontArm.ey) * 0.55);
  ctx.stroke();

  const hasGlove = pose.twoHandGrip || spec.personality === 'Pro' || spec.personality === 'Celebrity' || Boolean(spec.isPlayerHero);
  ctx.fillStyle = hasGlove ? '#f8fafc' : spec.skinColor;
  ctx.beginPath();
  ctx.arc(frontArm.hx, frontArm.hy, 1.25 * zoom, 0, Math.PI * 2);
  ctx.fill();

  if (spec.personality === 'Celebrity' && showFine) {
    ctx.strokeStyle = '#ffd84d';
    ctx.lineWidth = 0.75 * zoom;
    ctx.beginPath();
    ctx.arc(frontArm.hx - 0.7 * zoom, frontArm.hy - 0.3 * zoom, 0.85 * zoom, 0, Math.PI);
    ctx.stroke();
  }

  // Celebratory star sparkles for big wins
  if (pose.celebrateSparkles && pose.celebrateSparkles > 0.05 && showMid) {
    ctx.fillStyle = `rgba(255, 224, 96, ${pose.celebrateSparkles.toFixed(3)})`;
    for (let i = 0; i < 3; i++) {
      const a = pose.sway * 1.4 + i * 2.1;
      const sxp = frontArm.hx + Math.cos(a) * (4.2 + (i % 2) * 2.2) * zoom;
      const syp = frontArm.hy - 2.5 * zoom + Math.sin(a * 1.5) * 3.0 * zoom;
      ctx.fillRect(sxp - 1.1 * zoom, syp - 0.35 * zoom, 2.2 * zoom, 0.7 * zoom);
      ctx.fillRect(sxp - 0.35 * zoom, syp - 1.1 * zoom, 0.7 * zoom, 2.2 * zoom);
    }
  }
}

function drawGolfer(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  g: Golfer,
  sx: number,
  sy: number,
  zoom: number,
  mode: AssetMode,
  showBubbles: boolean
): void {
  const hole = state.holes[g.currentHoleIndex];
  const distToTee = hole ? Math.hypot(hole.teeX + 0.5 - g.x, hole.teeY + 0.5 - g.y) : 99;
  const isQueuedAtTee =
    g.state === 'walking_to_tee' &&
    (Boolean(g.queuedAtTee) ||
      (g.stateTimer > 0.12 && (!g.waypoints || g.waypoints.length === 0 || distToTee < 0.9)));
  const isSeated = g.state === 'resting' && g.stateTimer > 0;
  const isWalking =
    g.state === 'walking_to_ball' ||
    (g.state === 'walking_to_tee' && !isQueuedAtTee) ||
    g.state === 'entering' ||
    g.state === 'leaving' ||
    g.state === 'visiting_amenity' ||
    (g.state === 'resting' && g.stateTimer <= 0);
  const rotAng = g.facing + ((state.settings.mapRotation || 0) * Math.PI) / 2;
  const dir = (isTopDownView() ? Math.cos(rotAng) : Math.cos(rotAng) - Math.sin(rotAng)) >= 0 ? 1 : -1;
  const showMid = zoom >= 0.68;
  const showFine = zoom >= 1.05;
  const tod = state.economy.timeOfDay;
  const spec: GolferCharacterSpec = {
    id: g.id,
    name: g.name,
    gender: g.gender,
    personality: g.personality,
    shirtColor: g.shirtColor,
    pantsColor: g.pantsColor,
    skinColor: g.skinColor,
    hatColor: g.hatColor,
  };

  const stridePhase = g.animPhase * 9.5;
  const strideSin = Math.sin(stridePhase);
  const walkBob = isWalking ? Math.abs(strideSin) * 1.9 * zoom : 0;
  const isHappyCeleb =
    g.state === 'celebrating' &&
    (g.mood >= 48 ||
      g.bubble?.icon === 'birdie' ||
      g.bubble?.icon === 'happy' ||
      g.bubble?.icon === 'trophy');
  const celebHop = isHappyCeleb ? Math.abs(Math.sin(g.animPhase * 11)) * 4.4 * zoom : 0;

  // Ground shadow
  const hopScale = isHappyCeleb ? 1 - (celebHop / (4.4 * Math.max(0.01, zoom))) * 0.22 : 1;
  ctx.fillStyle = 'rgba(6, 16, 10, 0.34)';
  ctx.beginPath();
  if (g.hasCart && isWalking) {
    ctx.ellipse(sx + 2 * zoom, sy + 2.2 * zoom, 16.5 * zoom, 7.0 * zoom, 0, 0, Math.PI * 2);
  } else {
    ctx.ellipse(
      sx + 1.5 * zoom,
      sy + 2.0 * zoom,
      7.4 * zoom * hopScale,
      3.2 * zoom * hopScale,
      0,
      0,
      Math.PI * 2
    );
  }
  ctx.fill();

  let bubbleBaseOffsetY = walkBob;

  if (g.hasCart && isWalking) {
    const bounce = Math.sin(g.animPhase * 18) * 0.85 * zoom;
    const wheelAng = g.animPhase * 14;
    const sway = Math.sin(g.animPhase * 9);
    const { bagColor, coverColor } = getGolferTraits(spec);
    bubbleBaseOffsetY = bounce;

    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(dir, 1);

    if (showMid) {
      drawMotionPuffs(ctx, -13.5 * zoom, -1.6 * zoom, g.animPhase * 2.2, zoom, '232, 224, 200', 3);
    }

    drawSpokedWheel(ctx, -8.8 * zoom, -2.8 * zoom, 3.4 * zoom, wheelAng, zoom);
    drawSpokedWheel(ctx, 8.2 * zoom, -2.8 * zoom, 3.4 * zoom, wheelAng, zoom);

    ctx.translate(0, -bounce);

    // Two-tone contoured cream/ivory cart body
    const bodyG = ctx.createLinearGradient(0, -12.2 * zoom, 0, -2.8 * zoom);
    bodyG.addColorStop(0, '#fcfaf2');
    bodyG.addColorStop(1, '#d9d2be');
    ctx.fillStyle = bodyG;
    ctx.beginPath();
    ctx.roundRect(-13.2 * zoom, -11.8 * zoom, 26.4 * zoom, 9.2 * zoom, [
      3 * zoom,
      5.2 * zoom,
      2 * zoom,
      2 * zoom,
    ]);
    ctx.fill();

    // Front & rear bumpers and separate wheel-arch fender flares
    ctx.fillStyle = '#242a27';
    ctx.beginPath();
    ctx.roundRect(-14.2 * zoom, -5.2 * zoom, 2.2 * zoom, 2.4 * zoom, 0.8 * zoom);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(12.2 * zoom, -5.2 * zoom, 2.2 * zoom, 2.4 * zoom, 0.8 * zoom);
    ctx.fill();
    ctx.fillStyle = '#303834';
    ctx.beginPath();
    ctx.arc(-8.8 * zoom, -3.1 * zoom, 4.1 * zoom, Math.PI * 1.05, Math.PI * 1.95);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(8.2 * zoom, -3.1 * zoom, 4.1 * zoom, Math.PI * 1.05, Math.PI * 1.95);
    ctx.fill();

    // Forest-green pinstripe & gold trim
    ctx.strokeStyle = '#245938';
    ctx.lineWidth = 1.6 * zoom;
    ctx.beginPath();
    ctx.moveTo(-12.2 * zoom, -7.6 * zoom);
    ctx.lineTo(12.0 * zoom, -7.6 * zoom);
    ctx.stroke();
    if (showMid) {
      ctx.strokeStyle = '#e6c35a';
      ctx.lineWidth = 0.65 * zoom;
      ctx.beginPath();
      ctx.moveTo(-11.8 * zoom, -6.2 * zoom);
      ctx.lineTo(11.6 * zoom, -6.2 * zoom);
      ctx.stroke();
    }

    // Twin golf bags on rear rack
    drawGolfBag(
      ctx,
      -10.8 * zoom,
      -13.4 * zoom,
      -0.18,
      zoom * 0.82,
      shadeHex(bagColor, -0.15),
      '#d9483b',
      false,
      false,
      false,
      sway * 0.6
    );
    drawGolfBag(
      ctx,
      -9.3 * zoom,
      -13.2 * zoom,
      -0.08,
      zoom * 0.86,
      bagColor,
      coverColor,
      false,
      g.personality === 'Architect',
      true,
      sway * 0.8
    );

    // Tufted tan leather seat, backrest & armrest
    ctx.fillStyle = '#8a633b';
    ctx.beginPath();
    ctx.roundRect(-5.4 * zoom, -14.8 * zoom, 2.4 * zoom, 4.4 * zoom, 1.0 * zoom);
    ctx.fill();
    ctx.fillStyle = '#a87d4f';
    ctx.beginPath();
    ctx.roundRect(-4.8 * zoom, -13.2 * zoom, 8.6 * zoom, 3.0 * zoom, 1.1 * zoom);
    ctx.fill();
    if (showMid) {
      ctx.fillStyle = '#6f4e2d';
      ctx.fillRect(-2.6 * zoom, -12.6 * zoom, 5.2 * zoom, 0.9 * zoom);
    }

    // Steering column & wheel
    ctx.strokeStyle = '#222826';
    ctx.lineWidth = 1.3 * zoom;
    ctx.beginPath();
    ctx.moveTo(7.4 * zoom, -10.8 * zoom);
    ctx.lineTo(5.0 * zoom, -15.6 * zoom);
    ctx.stroke();
    ctx.lineWidth = 1.1 * zoom;
    ctx.beginPath();
    ctx.ellipse(4.8 * zoom, -15.8 * zoom, 1.8 * zoom, 0.9 * zoom, -0.45, 0, Math.PI * 2);
    ctx.stroke();

    // Seated golfer torso, hands on wheel, & detailed head
    ctx.fillStyle = g.shirtColor;
    ctx.beginPath();
    ctx.roundRect(-3.4 * zoom, -17.6 * zoom, 6.8 * zoom, 6.4 * zoom, 2.0 * zoom);
    ctx.fill();
    ctx.fillStyle = shadeHex(g.shirtColor, -0.2);
    ctx.beginPath();
    ctx.roundRect(-3.4 * zoom, -17.6 * zoom, 2.2 * zoom, 6.4 * zoom, [2 * zoom, 0, 0, 2 * zoom]);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(-0.8 * zoom, -17.5 * zoom);
    ctx.lineTo(0.8 * zoom, -15.8 * zoom);
    ctx.lineTo(2.1 * zoom, -17.5 * zoom);
    ctx.closePath();
    ctx.fill();

    // Arms gripping wheel
    ctx.strokeStyle = g.skinColor;
    ctx.lineWidth = 1.7 * zoom;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(1.8 * zoom, -15.9 * zoom);
    ctx.lineTo(4.7 * zoom, -15.6 * zoom);
    ctx.stroke();

    drawGolferHead(ctx, 0.5 * zoom, -19.6 * zoom, 2.85 * zoom, zoom, spec, sway * 0.6, 0.15, showMid, showFine, true);

    // Roof struts & slanted windshield
    ctx.strokeStyle = '#303834';
    ctx.lineWidth = 1.3 * zoom;
    ctx.beginPath();
    ctx.moveTo(-9.2 * zoom, -11.0 * zoom);
    ctx.lineTo(-9.4 * zoom, -21.2 * zoom);
    ctx.moveTo(8.0 * zoom, -11.0 * zoom);
    ctx.lineTo(10.0 * zoom, -21.2 * zoom);
    ctx.stroke();

    ctx.fillStyle = 'rgba(165, 224, 245, 0.36)';
    ctx.beginPath();
    ctx.moveTo(7.4 * zoom, -11.6 * zoom);
    ctx.lineTo(9.4 * zoom, -20.6 * zoom);
    ctx.lineTo(7.3 * zoom, -20.6 * zoom);
    ctx.lineTo(5.3 * zoom, -11.6 * zoom);
    ctx.closePath();
    ctx.fill();
    if (showMid) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 0.8 * zoom;
      ctx.beginPath();
      ctx.moveTo(6.4 * zoom, -13.0 * zoom);
      ctx.lineTo(8.4 * zoom, -19.2 * zoom);
      ctx.stroke();
    }

    // Contoured canopy roof + top highlight rim
    const roofG = ctx.createLinearGradient(0, -23.6 * zoom, 0, -20.1 * zoom);
    roofG.addColorStop(0, '#367d4f');
    roofG.addColorStop(1, '#1d4d2e');
    ctx.fillStyle = roofG;
    ctx.beginPath();
    ctx.roundRect(-12.2 * zoom, -23.2 * zoom, 24.4 * zoom, 3.3 * zoom, 1.7 * zoom);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 0.85 * zoom;
    ctx.beginPath();
    ctx.moveTo(-10.8 * zoom, -22.9 * zoom);
    ctx.lineTo(10.8 * zoom, -22.9 * zoom);
    ctx.stroke();

    drawVehicleLights(ctx, 12.6 * zoom, -8.4 * zoom, -13.0 * zoom, -8.0 * zoom, zoom, tod, 18);

    ctx.restore();
  } else {
    const ballTile = getTile(state, g.ballX, g.ballY);
    const flagDist = hole ? Math.hypot(hole.flagX - g.ballX, hole.flagY - g.ballY) : 5;
    const clubType: GolferPose['clubType'] =
      ballTile?.terrain === 'green'
        ? 'putter'
        : ballTile?.terrain === 'tee' && (!hole || hole.ratings.par >= 4)
        ? 'wood'
        : ballTile?.terrain === 'sand' || flagDist < 3.5
        ? 'wedge'
        : 'iron';
    const bagModeBase: GolferPose['bagMode'] = g.hasCart ? 'none' : 'ground_stand';

    let pose: GolferPose = {
      bodyY: 0,
      torsoLean: 0.03,
      torsoTwist: 0,
      headPitch: 0,
      headTurn: 0,
      backFootX: -1.8,
      backFootY: 0,
      backKneeX: -1.3,
      backKneeY: -4.8,
      backToeLift: 0,
      frontFootX: 1.9,
      frontFootY: 0,
      frontKneeX: 2.3,
      frontKneeY: -4.8,
      frontToeLift: 0,
      frontArmAng: 1.38,
      frontElbowBend: 0.22,
      backArmAng: 1.72,
      backElbowBend: 0.2,
      twoHandGrip: false,
      clubMode: 'carry_trail',
      clubAng: 1.32,
      clubType,
      bagMode: bagModeBase,
      sway: 0,
    };

    if (isWalking) {
      const s = strideSin;
      const sway = s;
      const bLift = Math.max(0, -s);
      const fLift = Math.max(0, s);
      pose = {
        ...pose,
        bodyY: -walkBob,
        torsoLean: 0.06,
        torsoTwist: s * 0.14,
        backFootX: -1.8 - s * 2.4,
        backFootY: -bLift * 1.15,
        backKneeX: -1.3 - s * 1.3 + bLift * 0.8,
        backKneeY: -4.8 - bLift * 0.6,
        backToeLift: bLift * 0.55,
        frontFootX: 1.8 + s * 2.4,
        frontFootY: -fLift * 1.15,
        frontKneeX: 2.3 + s * 1.3 + fLift * 0.8,
        frontKneeY: -4.8 - fLift * 0.6,
        frontToeLift: fLift * 0.55,
        frontArmAng: 1.48 - s * 0.42,
        frontElbowBend: 0.25,
        backArmAng: 1.52 + s * 0.42,
        backElbowBend: 0.22,
        twoHandGrip: false,
        clubMode: 'carry_trail',
        clubAng: 0.92 + s * 0.25,
        bagMode: g.hasCart ? 'none' : 'shoulder',
        sway,
      };
    } else if (isQueuedAtTee) {
      const breath = Math.sin(g.animPhase * 2.4);
      pose = {
        ...pose,
        bodyY: breath * 0.35 * zoom,
        headTurn: Math.sin(g.animPhase * 1.1) * 0.5,
        frontArmAng: 1.18,
        frontElbowBend: 0.28,
        backArmAng: 1.55,
        backElbowBend: 0.22,
        twoHandGrip: true,
        clubMode: 'grip',
        clubAng: 1.48,
        bagMode: bagModeBase,
        sway: breath * 0.25,
      };
    } else if (g.state === 'preparing_shot') {
      const waggle = Math.sin(g.animPhase * 9);
      const glance = Math.sin(g.animPhase * 3.2);
      pose = {
        ...pose,
        torsoLean: 0.14,
        backFootX: -2.4,
        backKneeX: -1.7,
        frontFootX: 2.5,
        frontKneeX: 2.6,
        headPitch: 0.22,
        headTurn: glance * 0.45,
        frontArmAng: 1.12,
        frontElbowBend: 0.22,
        twoHandGrip: true,
        clubMode: 'grip',
        clubAng: 0.92 + waggle * 0.14,
        bagMode: bagModeBase,
        sway: waggle * 0.2,
      };
    } else if (g.state === 'swinging') {
      const p = clamp01(1 - g.stateTimer / 0.45);
      const isPutt = clubType === 'putter';
      const topAng = isPutt ? 1.55 : 3.65;
      const impAng = isPutt ? 0.65 : 0.65;
      const finAng = isPutt ? 0.28 : -1.45;
      let clubAng = 0.95;
      let torsoTwist = 0;
      let backToeLift = 0;
      let headPitch = isPutt ? 0.28 : 0.24;
      let torsoLean = isPutt ? 0.16 : 0.12;
      let frontElbowBend = 0.18;
      let swingBlur: GolferPose['swingBlur'];

      const impArm = clamp01((impAng - 0.3) / 3.4) * 1.65 + 0.75;
      let frontArmAng = impArm;

      if (p < 0.48) {
        const t = smoothstep(p / 0.48);
        clubAng = lerpNum(0.95, topAng, t);
        torsoTwist = lerpNum(0, isPutt ? -0.18 : -0.7, t);
        backToeLift = isPutt ? 0 : t * 0.14;
        frontArmAng = clamp01((clubAng - 0.3) / 3.4) * 1.65 + (clubAng < 0 ? clubAng * 0.85 : 0.75);
      } else if (p < 0.66) {
        const t = smoothstep((p - 0.48) / 0.18);
        clubAng = lerpNum(topAng, impAng, t);
        torsoTwist = lerpNum(isPutt ? -0.18 : -0.7, isPutt ? 0.12 : 0.45, t);
        frontArmAng = clamp01((clubAng - 0.3) / 3.4) * 1.65 + (clubAng < 0 ? clubAng * 0.85 : 0.75);
        if (!isPutt) {
          swingBlur = {
            radius: 15 * zoom,
            startAng: clubAng,
            endAng: clubAng + 0.95,
            alpha: Math.sin(t * Math.PI) * 0.72,
          };
        }
      } else {
        const t = smoothstep((p - 0.66) / 0.34);
        clubAng = lerpNum(impAng, finAng, t);
        torsoTwist = lerpNum(isPutt ? 0.12 : 0.45, isPutt ? 0.22 : 0.85, t);
        torsoLean = lerpNum(torsoLean, isPutt ? 0.14 : 0.02, t);
        backToeLift = isPutt ? 0 : 0.75 * t;
        headPitch = lerpNum(isPutt ? 0.28 : 0.2, isPutt ? 0.1 : -0.35, t);
        frontArmAng = lerpNum(impArm, isPutt ? 0.44 : -1.1, t);
        frontElbowBend = lerpNum(0.18, isPutt ? 0.22 : 0.45, t);
        if (!isPutt && t < 0.3) {
          swingBlur = {
            radius: 15 * zoom,
            startAng: clubAng,
            endAng: clubAng + 0.85,
            alpha: (1 - t / 0.3) * 0.4,
          };
        }
      }

      pose = {
        ...pose,
        torsoLean,
        torsoTwist,
        headPitch,
        backFootX: -2.4,
        backKneeX: -1.6 + backToeLift * 0.9,
        backToeLift,
        frontFootX: 2.5,
        frontKneeX: 2.6,
        frontArmAng,
        frontElbowBend,
        twoHandGrip: true,
        clubMode: 'grip',
        clubAng,
        bagMode: bagModeBase,
        sway: torsoTwist * 0.4,
        swingBlur,
      };
    } else if (g.state === 'watching_ball') {
      const isPutt = clubType === 'putter';
      const elapsedWatch = Math.max(0, (g.stateTimer > 3.5 ? 7.5 : 3.2) - g.stateTimer);
      const relax = smoothstep(clamp01((elapsedWatch - 0.55) / 0.7));
      const sway = Math.sin(g.animPhase * 2.2) * 0.2;
      pose = {
        ...pose,
        torsoLean: lerpNum(isPutt ? 0.14 : -0.02, 0.02, relax),
        torsoTwist: lerpNum(isPutt ? 0.22 : 0.85, 0.15, relax),
        headPitch: lerpNum(isPutt ? 0.1 : -0.3, -0.22, relax),
        headTurn: lerpNum(0.25, 0.55, relax),
        backFootX: -2.2,
        backToeLift: lerpNum(isPutt ? 0 : 0.75, 0.05, relax),
        frontFootX: 2.4,
        frontArmAng: lerpNum(isPutt ? 0.44 : -1.1, -1.75, relax),
        frontElbowBend: lerpNum(isPutt ? 0.22 : 0.45, 1.4, relax),
        backArmAng: lerpNum(isPutt ? 0.65 : -0.85, 1.38, relax),
        backElbowBend: 0.24,
        twoHandGrip: relax < 0.35,
        clubMode: relax < 0.35 ? 'grip' : 'carry_trail',
        clubAng: lerpNum(isPutt ? 0.28 : -1.45, 1.26, relax),
        bagMode: bagModeBase,
        sway,
      };
    } else if (g.state === 'celebrating') {
      if (isHappyCeleb) {
        const sway = Math.sin(g.animPhase * 11);
        pose = {
          ...pose,
          bodyY: -celebHop,
          torsoLean: -0.05,
          headPitch: -0.25,
          backFootX: -2.0,
          frontFootX: 2.1,
          frontArmAng: -1.65 + sway * 0.18,
          frontElbowBend: 0.38,
          backArmAng: -2.05 - sway * 0.14,
          backElbowBend: 0.26,
          twoHandGrip: false,
          clubMode: 'raise_celebrate',
          clubAng: -1.35 + sway * 0.12,
          bagMode: bagModeBase,
          sway,
          celebrateSparkles: 0.85,
        };
      } else {
        const shake = Math.sin(g.animPhase * 6) * 0.35;
        pose = {
          ...pose,
          torsoLean: 0.24,
          headPitch: 0.45,
          headTurn: shake,
          frontArmAng: 1.48,
          frontElbowBend: 0.28,
          backArmAng: 1.62,
          backElbowBend: 0.22,
          twoHandGrip: false,
          clubMode: 'carry_trail',
          clubAng: 1.45,
          bagMode: bagModeBase,
          sway: shake * 0.3,
        };
      }
    } else if (isSeated) {
      const breath = Math.sin(g.animPhase * 2);
      bubbleBaseOffsetY = -2.6 * zoom;
      pose = {
        ...pose,
        bodyY: 2.6 * zoom,
        torsoLean: -0.06,
        headPitch: breath * 0.06,
        backFootX: 2.4,
        backFootY: -0.6,
        backKneeX: 2.0,
        backKneeY: -5.8,
        frontFootX: 5.0,
        frontFootY: -0.4,
        frontKneeX: 4.4,
        frontKneeY: -5.6,
        frontArmAng: 1.1,
        frontElbowBend: 0.55,
        backArmAng: 1.25,
        backElbowBend: 0.45,
        twoHandGrip: false,
        clubMode: 'in_bag',
        bagMode: bagModeBase,
        sway: breath * 0.15,
      };
    }

    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(dir, 1);

    drawGolferCharacter(ctx, spec, pose, zoom);

    ctx.restore();
  }

  const bubbleYBase = sy - bubbleBaseOffsetY;
  const bubbleLift =
    g.hasCart && isWalking
      ? 48
      : g.state === 'celebrating'
      ? 52
      : g.personality === 'Wealthy' && g.gender === 'female'
      ? 49
      : 46;
  if (showBubbles && g.bubble && g.bubble.ttl > 0 && zoom >= 0.55) {
    const iconMap: Record<string, string> = {
      happy: '😄',
      sad: '😞',
      birdie: '🦅',
      hungry: '🍔',
      tired: '💤',
      beauty: '✨',
      money: '💵',
      trophy: '🏆',
      angry: '😠',
    };
    const label = `${iconMap[g.bubble.icon] ?? '⛳'} ${g.bubble.text}`;
    ctx.font = `700 ${Math.round(9.5 * zoom)}px system-ui, sans-serif`;
    const bw = ctx.measureText(label).width + 14 * zoom;
    const bh = 17 * zoom;
    const bx = sx - bw / 2;
    const by = bubbleYBase - bubbleLift * zoom;

    ctx.fillStyle = 'rgba(255, 253, 245, 0.96)';
    ctx.strokeStyle = '#264531';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 7 * zoom);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(sx - 3 * zoom, by + bh);
    ctx.lineTo(sx, by + bh + 4.5 * zoom);
    ctx.lineTo(sx + 3 * zoom, by + bh);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#18291e';
    ctx.textAlign = 'center';
    ctx.fillText(label, sx, by + 12 * zoom);
  }
}

function drawStaff(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  s: StaffMember,
  sx: number,
  sy: number,
  zoom: number
): void {
  const nxt = s.waypoints && s.waypoints.length > 0 ? s.waypoints[0] : { x: s.targetX, y: s.targetY };
  const dx = nxt.x - s.x;
  const dy = nxt.y - s.y;
  const dist = Math.hypot(s.targetX - s.x, s.targetY - s.y);
  const moving = dist > 0.42;
  const facingAng = Math.hypot(dx, dy) > 0.01 ? Math.atan2(dy, dx) + ((state.settings.mapRotation || 0) * Math.PI) / 2 : 0;
  const dir = (isTopDownView() ? Math.cos(facingAng) : Math.cos(facingAng) - Math.sin(facingAng)) >= 0 ? 1 : -1;
  const phase = (s.animPhase || 0) * 6.5;
  const stride = moving ? Math.sin(phase) * 3.8 * zoom : 0;
  const bob = moving ? Math.abs(Math.sin(phase)) * 1.9 * zoom : 0;
  const showMid = zoom >= 0.68;
  const showFine = zoom >= 1.05;
  const tod = state.economy.timeOfDay;
  const wheelPhase = s.wheelPhase ?? 0;
  const wheelAng = wheelPhase * 13;

  ctx.save();
  ctx.translate(sx, sy);

  const shadowRx =
    s.role === 'drinkcart' ? 16.0 : s.role === 'groundskeeper' ? 15.5 : s.role === 'marshal' ? 14.5 : 7.5;
  const shadowRy =
    s.role === 'drinkcart' ? 6.8 : s.role === 'groundskeeper' ? 6.5 : s.role === 'marshal' ? 6.2 : 3.4;
  ctx.fillStyle = 'rgba(6, 16, 10, 0.34)';
  ctx.beginPath();
  ctx.ellipse(2 * zoom, 2 * zoom, shadowRx * zoom, shadowRy * zoom, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(dir, 1);

  if (s.role === 'drinkcart') {
    const bounce = moving ? Math.sin(phase * 2) * 0.85 * zoom : 0;
    if (moving && showMid) {
      drawMotionPuffs(ctx, -13.2 * zoom, -1.6 * zoom, (s.animPhase || 0) * 2.2, zoom, '232, 224, 200', 3);
    }

    drawSpokedWheel(ctx, -8.5 * zoom, -2.7 * zoom, 3.3 * zoom, wheelAng, zoom);
    drawSpokedWheel(ctx, 8.0 * zoom, -2.7 * zoom, 3.3 * zoom, wheelAng, zoom);
    ctx.translate(0, -bounce);

    // Bumpers & fender flares
    ctx.fillStyle = '#242a27';
    ctx.beginPath();
    ctx.roundRect(-13.8 * zoom, -5.0 * zoom, 2.0 * zoom, 2.3 * zoom, 0.7 * zoom);
    ctx.roundRect(12.0 * zoom, -5.0 * zoom, 2.0 * zoom, 2.3 * zoom, 0.7 * zoom);
    ctx.fill();

    // Two-tone ivory/cream body + crimson stripe & gold piping
    const bodyG = ctx.createLinearGradient(0, -12 * zoom, 0, -2.8 * zoom);
    bodyG.addColorStop(0, '#fffdf5');
    bodyG.addColorStop(1, '#dfd6be');
    ctx.fillStyle = bodyG;
    ctx.beginPath();
    ctx.roundRect(-12.8 * zoom, -11.6 * zoom, 25.6 * zoom, 9.0 * zoom, [
      3 * zoom,
      5 * zoom,
      2 * zoom,
      2 * zoom,
    ]);
    ctx.fill();
    ctx.fillStyle = '#d93838';
    ctx.fillRect(-12.2 * zoom, -7.9 * zoom, 24.4 * zoom, 1.8 * zoom);
    if (showMid) {
      ctx.fillStyle = '#e8c14a';
      ctx.fillRect(-12.0 * zoom, -6.1 * zoom, 24.0 * zoom, 0.65 * zoom);
    }

    // Stainless ice chest & stocked glass display case
    ctx.fillStyle = '#b8c9d4';
    ctx.beginPath();
    ctx.roundRect(-11.8 * zoom, -16.6 * zoom, 10.6 * zoom, 5.4 * zoom, 1.4 * zoom);
    ctx.fill();
    ctx.fillStyle = '#92a8b5';
    ctx.fillRect(-11.4 * zoom, -12.6 * zoom, 9.8 * zoom, 1.2 * zoom);

    ctx.fillStyle = 'rgba(190, 232, 248, 0.36)';
    ctx.strokeStyle = '#d6e4ec';
    ctx.lineWidth = Math.max(0.7, 0.85 * zoom);
    ctx.beginPath();
    ctx.roundRect(-11.4 * zoom, -20.2 * zoom, 9.6 * zoom, 3.8 * zoom, 0.9 * zoom);
    ctx.fill();
    ctx.stroke();

    // Colorful bottles/cans inside glass case
    ctx.fillStyle = '#ff9f43';
    ctx.fillRect(-10.2 * zoom, -19.2 * zoom, 1.7 * zoom, 2.6 * zoom);
    ctx.fillStyle = '#4cd97b';
    ctx.fillRect(-7.9 * zoom, -19.5 * zoom, 1.7 * zoom, 2.9 * zoom);
    ctx.fillStyle = '#4ea8de';
    ctx.fillRect(-5.6 * zoom, -19.0 * zoom, 1.7 * zoom, 2.4 * zoom);
    ctx.fillStyle = '#d64550';
    ctx.fillRect(-3.4 * zoom, -19.3 * zoom, 1.4 * zoom, 2.7 * zoom);
    if (showMid) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.lineWidth = 0.7 * zoom;
      ctx.beginPath();
      ctx.moveTo(-10.6 * zoom, -17.0 * zoom);
      ctx.lineTo(-8.2 * zoom, -19.6 * zoom);
      ctx.moveTo(-5.2 * zoom, -17.0 * zoom);
      ctx.lineTo(-3.0 * zoom, -19.6 * zoom);
      ctx.stroke();
    }

    // Steering wheel
    ctx.strokeStyle = '#252c29';
    ctx.lineWidth = 1.2 * zoom;
    ctx.beginPath();
    ctx.moveTo(7.4 * zoom, -10.8 * zoom);
    ctx.lineTo(5.4 * zoom, -15.4 * zoom);
    ctx.stroke();

    // Aproned beverage server gripping wheel
    ctx.fillStyle = '#e88b2c';
    ctx.beginPath();
    ctx.roundRect(-0.2 * zoom, -17.6 * zoom, 6.8 * zoom, 6.6 * zoom, 2.0 * zoom);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(1.0 * zoom, -16.8 * zoom, 4.4 * zoom, 5.4 * zoom);
    ctx.strokeStyle = '#f5cfa8';
    ctx.lineWidth = 1.65 * zoom;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(3.8 * zoom, -15.6 * zoom);
    ctx.lineTo(5.6 * zoom, -15.2 * zoom);
    ctx.stroke();

    ctx.fillStyle = '#f5cfa8';
    ctx.beginPath();
    ctx.arc(3.4 * zoom, -20.0 * zoom, 2.85 * zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#d93838';
    ctx.beginPath();
    ctx.arc(3.4 * zoom, -20.8 * zoom, 2.95 * zoom, Math.PI, 0);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(5.5 * zoom, -20.5 * zoom, 2.0 * zoom, 0.7 * zoom, 0.08, 0, Math.PI * 2);
    ctx.fill();

    // Struts & 7-stripe crimson-and-white scalloped awning
    ctx.strokeStyle = '#3c4540';
    ctx.lineWidth = 1.2 * zoom;
    ctx.beginPath();
    ctx.moveTo(-10.2 * zoom, -11.0 * zoom);
    ctx.lineTo(-10.2 * zoom, -23.0 * zoom);
    ctx.moveTo(9.0 * zoom, -11.0 * zoom);
    ctx.lineTo(10.0 * zoom, -23.0 * zoom);
    ctx.stroke();

    const sway = Math.sin(phase * 0.6) * 0.55 * zoom;
    const stripeW = 26.2 / 7;
    for (let i = 0; i < 7; i++) {
      const sxp = (-13.1 + i * stripeW) * zoom;
      const col = i % 2 === 0 ? '#d93838' : '#ffffff';
      ctx.fillStyle = col;
      ctx.fillRect(sxp, -25.8 * zoom + sway * 0.25, stripeW * zoom + 0.35, 3.2 * zoom);
      ctx.beginPath();
      ctx.arc(sxp + stripeW * 0.5 * zoom, -22.6 * zoom + sway * 0.3, stripeW * 0.5 * zoom, 0, Math.PI);
      ctx.fill();
    }

    drawVehicleLights(ctx, 12.6 * zoom, -8.2 * zoom, -12.6 * zoom, -7.8 * zoom, zoom, tod, 17);
  } else if (s.role === 'groundskeeper') {
    const bounce = moving ? Math.sin(phase * 2.6) * 0.75 * zoom : Math.sin(phase * 1.4) * 0.2 * zoom;
    const beaconPulse = 0.55 + 0.45 * Math.sin((s.animPhase || 0) * 10);

    // Oversized knobby rear drive wheel & front caster wheel
    drawSpokedWheel(ctx, -7.2 * zoom, -3.4 * zoom, 4.1 * zoom, wheelAng, zoom, '#f0cf6b', 5);
    drawSpokedWheel(ctx, 8.6 * zoom, -2.2 * zoom, 2.5 * zoom, wheelAng * 1.6, zoom, '#dce3de', 4);

    ctx.translate(0, -bounce);

    // Spinning helical front cutting reel + clippings when moving
    if (moving) {
      ctx.fillStyle = 'rgba(130, 232, 138, 0.28)';
      ctx.fillRect(6.5 * zoom, -1.6 * zoom, 7.6 * zoom, 2.0 * zoom);
    }
    ctx.strokeStyle = '#cfd8de';
    ctx.lineWidth = Math.max(0.8, 1.0 * zoom);
    const reelAng = wheelPhase * 22;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = reelAng + (i * Math.PI) / 2;
      ctx.moveTo(10.6 * zoom + Math.cos(a) * 1.8 * zoom, -1.5 * zoom + Math.sin(a) * 1.5 * zoom);
      ctx.lineTo(10.6 * zoom - Math.cos(a) * 1.8 * zoom, -1.5 * zoom - Math.sin(a) * 1.5 * zoom);
    }
    ctx.stroke();

    // Forest-green & yellow riding turf mower body + engine cowling + front cutting deck shield
    ctx.fillStyle = '#1b5930';
    ctx.beginPath();
    ctx.roundRect(-11.4 * zoom, -10.8 * zoom, 19.6 * zoom, 7.4 * zoom, [2.4 * zoom, 2.8 * zoom, 1.5 * zoom, 1.5 * zoom]);
    ctx.fill();
    ctx.fillStyle = '#257a42';
    ctx.beginPath();
    ctx.roundRect(-10.8 * zoom, -10.5 * zoom, 14.5 * zoom, 4.5 * zoom, 1.6 * zoom);
    ctx.fill();
    ctx.fillStyle = '#f0cf6b';
    ctx.fillRect(-10.8 * zoom, -6.2 * zoom, 18.2 * zoom, 1.5 * zoom);

    // Front cutting deck shield
    ctx.fillStyle = '#257a42';
    ctx.beginPath();
    ctx.roundRect(6.2 * zoom, -4.6 * zoom, 7.4 * zoom, 3.0 * zoom, 1.2 * zoom);
    ctx.fill();

    // Engine cowling vents
    if (showMid) {
      ctx.strokeStyle = '#10361d';
      ctx.lineWidth = 0.85 * zoom;
      ctx.beginPath();
      for (let v = 0; v < 3; v++) {
        ctx.moveTo((-9.4 + v * 1.6) * zoom, -9.4 * zoom);
        ctx.lineTo((-9.4 + v * 1.6) * zoom, -7.2 * zoom);
      }
      ctx.stroke();
    }

    // Protective black ROPS rollbar + pulsing amber beacon
    ctx.strokeStyle = '#202623';
    ctx.lineWidth = 1.6 * zoom;
    ctx.beginPath();
    ctx.moveTo(-6.6 * zoom, -10.4 * zoom);
    ctx.lineTo(-6.6 * zoom, -22.2 * zoom);
    ctx.lineTo(-2.8 * zoom, -22.2 * zoom);
    ctx.stroke();

    const duskBoost = tod > 0.65 ? 0.25 : 0;
    ctx.fillStyle = `rgba(255, 190, 20, ${(0.18 + beaconPulse * 0.26 + duskBoost).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(-5.6 * zoom, -23.0 * zoom, (2.6 + beaconPulse * 1.4) * zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffbe14';
    ctx.beginPath();
    ctx.roundRect(-6.4 * zoom, -23.8 * zoom, 1.6 * zoom, 1.6 * zoom, 0.5 * zoom);
    ctx.fill();

    // Twin hydraulic drive levers
    ctx.strokeStyle = '#2b332f';
    ctx.lineWidth = 1.15 * zoom;
    ctx.beginPath();
    ctx.moveTo(2.4 * zoom, -9.8 * zoom);
    ctx.lineTo(1.2 * zoom, -14.8 * zoom);
    ctx.moveTo(3.8 * zoom, -9.8 * zoom);
    ctx.lineTo(2.8 * zoom, -14.6 * zoom);
    ctx.stroke();

    // Seated operator in denim overalls, green polo & straw sunhat
    ctx.fillStyle = '#2d7a47';
    ctx.beginPath();
    ctx.roundRect(-4.6 * zoom, -17.4 * zoom, 6.4 * zoom, 6.6 * zoom, 2.0 * zoom);
    ctx.fill();
    ctx.fillStyle = '#355380';
    ctx.fillRect(-3.8 * zoom, -16.6 * zoom, 1.5 * zoom, 5.6 * zoom);
    ctx.fillRect(-1.0 * zoom, -16.6 * zoom, 1.5 * zoom, 5.6 * zoom);
    ctx.fillRect(-4.2 * zoom, -13.2 * zoom, 5.8 * zoom, 2.4 * zoom);

    // Hands on levers
    ctx.strokeStyle = '#f2c6a0';
    ctx.lineWidth = 1.75 * zoom;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-0.4 * zoom, -15.4 * zoom);
    ctx.lineTo(2.2 * zoom, -14.2 * zoom);
    ctx.stroke();

    ctx.fillStyle = '#f2c6a0';
    ctx.beginPath();
    ctx.arc(-1.0 * zoom, -19.8 * zoom, 2.9 * zoom, 0, Math.PI * 2);
    ctx.fill();

    // Wide-brim straw sunhat + green band
    ctx.fillStyle = '#e6cf8b';
    ctx.beginPath();
    ctx.ellipse(-0.9 * zoom, -21.0 * zoom, 4.9 * zoom, 1.15 * zoom, 0.04, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(-0.9 * zoom, -21.0 * zoom, 2.75 * zoom, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#257a42';
    ctx.fillRect(-3.5 * zoom, -21.7 * zoom, 5.2 * zoom, 0.75 * zoom);

    if (moving) {
      ctx.fillStyle = '#a3f78b';
      for (let i = 0; i < 4; i++) {
        const ft = ((s.animPhase || 0) * 4.5 + i * 0.25) % 1;
        const cx = (10.2 - ft * 7.2) * zoom;
        const cy = (-2.6 - Math.sin(ft * Math.PI) * 4.4) * zoom;
        ctx.globalAlpha = 1 - ft;
        ctx.fillRect(cx, cy, 1.5 * zoom, 1.5 * zoom);
      }
      ctx.globalAlpha = 1;
    }

    drawVehicleLights(ctx, 8.1 * zoom, -6.8 * zoom, -11.5 * zoom, -6.8 * zoom, zoom, tod, 15);
  } else if (s.role === 'caddy') {
    const gy = -bob;
    const bagSway = moving ? Math.sin(phase) * 0.7 : Math.sin(phase * 0.4) * 0.15;

    const drawLeg = (hx: number, fx: number, dark: boolean) => {
      ctx.strokeStyle = dark ? '#dcd8ca' : '#f4f1e6';
      ctx.lineWidth = 2.6 * zoom;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(hx, gy - 9 * zoom);
      ctx.lineTo((hx + fx) * 0.5 + 0.5 * zoom, gy - 4.4 * zoom);
      ctx.lineTo(fx, gy - 1.1 * zoom);
      ctx.stroke();
      ctx.fillStyle = '#2b332d';
      ctx.beginPath();
      ctx.ellipse(fx + 0.8 * zoom, gy - 0.65 * zoom, 2.2 * zoom, 1.05 * zoom, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(fx - 1.2 * zoom, gy - 0.25 * zoom, 4.0 * zoom, 0.55 * zoom);
    };
    drawLeg(-1.6 * zoom, -1.6 * zoom - stride * 0.65, true);
    drawLeg(1.6 * zoom, 1.6 * zoom + stride * 0.65, false);

    // Oversized Masters tour staff bag slung diagonally across back
    drawGolfBag(
      ctx,
      -4.4 * zoom,
      gy - 12.8 * zoom,
      -0.3 + bagSway * 0.08,
      zoom * 1.12,
      '#1c5432',
      '#d93838',
      false,
      false,
      true,
      bagSway
    );

    // White jumpsuit torso + forest-green numbered bib with gold trim
    ctx.fillStyle = '#f4f1e6';
    ctx.beginPath();
    ctx.roundRect(-4.2 * zoom, gy - 17.6 * zoom, 8.4 * zoom, 9.0 * zoom, 2.5 * zoom);
    ctx.fill();
    ctx.fillStyle = '#1f6639';
    ctx.fillRect(-3.5 * zoom, gy - 16.0 * zoom, 7.0 * zoom, 5.5 * zoom);
    if (showMid) {
      ctx.strokeStyle = '#e8c456';
      ctx.lineWidth = 0.7 * zoom;
      ctx.strokeRect(-3.5 * zoom, gy - 16.0 * zoom, 7.0 * zoom, 5.5 * zoom);

      // Un-mirrored bib number (never flipped horizontally when dir === -1)
      const bibNum = String(10 + (hashId(s.id || s.name) % 89));
      ctx.save();
      ctx.translate(0.2 * zoom, gy - 12.1 * zoom);
      ctx.scale(dir, 1);
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${Math.max(5, Math.round(4.6 * zoom))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(bibNum, 0, 0);
      ctx.restore();
    }

    // Swinging front arm holding strap / yardage book
    const armSw = moving ? -stride * 0.45 : 0;
    const hx = 2.6 * zoom + armSw;
    const hy = gy - 11.4 * zoom;
    ctx.strokeStyle = '#f4f1e6';
    ctx.lineWidth = 2.1 * zoom;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(2.4 * zoom, gy - 15.6 * zoom);
    ctx.lineTo(hx, hy);
    ctx.stroke();
    ctx.fillStyle = '#f5cfa8';
    ctx.beginPath();
    ctx.arc(hx, hy, 1.15 * zoom, 0, Math.PI * 2);
    ctx.fill();
    if (showFine) {
      ctx.fillStyle = '#255e3b';
      ctx.fillRect(hx - 0.5 * zoom, hy + 0.2 * zoom, 1.8 * zoom, 2.4 * zoom);
    }

    // Head + Masters green brimmed cap
    ctx.fillStyle = '#f5cfa8';
    ctx.beginPath();
    ctx.arc(0.4 * zoom, gy - 20.8 * zoom, 3.3 * zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1f6639';
    ctx.beginPath();
    ctx.arc(0.4 * zoom, gy - 21.6 * zoom, 3.4 * zoom, Math.PI, 0);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(2.7 * zoom, gy - 21.4 * zoom, 2.5 * zoom, 0.8 * zoom, 0.08, 0, Math.PI * 2);
    ctx.fill();
    if (showMid) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(1.2 * zoom, gy - 23.0 * zoom, 1.2 * zoom, 0.9 * zoom);
    }
  } else {
    // Course Marshal: Sleek Open-Top Course Patrol Cart
    const bounce = moving ? Math.sin(phase * 2.2) * 0.75 * zoom : 0;
    if (moving && showMid) {
      drawMotionPuffs(ctx, -12.5 * zoom, -1.6 * zoom, (s.animPhase || 0) * 2.2, zoom, '228, 222, 204', 2);
    }

    drawSpokedWheel(ctx, -8.0 * zoom, -2.6 * zoom, 3.2 * zoom, wheelAng, zoom, '#e6eef5', 5);
    drawSpokedWheel(ctx, 7.6 * zoom, -2.6 * zoom, 3.2 * zoom, wheelAng, zoom, '#e6eef5', 5);

    ctx.translate(0, -bounce);

    // Rear whip antenna pole & fluttering yellow/black checkered pace flag
    const flagWave = Math.sin(phase * 1.8) * 1.1 * zoom;
    ctx.strokeStyle = '#d4dce2';
    ctx.lineWidth = Math.max(0.85, 0.95 * zoom);
    ctx.beginPath();
    ctx.moveTo(-10.8 * zoom, -9.8 * zoom);
    ctx.lineTo(-11.4 * zoom, -24.5 * zoom);
    ctx.stroke();

    ctx.fillStyle = '#ffd12e';
    ctx.beginPath();
    ctx.moveTo(-11.4 * zoom, -24.3 * zoom);
    ctx.quadraticCurveTo(-14.2 * zoom, -24.6 * zoom + flagWave, -16.8 * zoom, -23.6 * zoom - flagWave * 0.6);
    ctx.lineTo(-16.5 * zoom, -20.6 * zoom - flagWave * 0.4);
    ctx.quadraticCurveTo(-13.8 * zoom, -21.2 * zoom + flagWave * 0.7, -11.4 * zoom, -20.8 * zoom);
    ctx.closePath();
    ctx.fill();
    if (showMid) {
      ctx.fillStyle = '#1f2428';
      ctx.fillRect(-13.4 * zoom, -23.9 * zoom + flagWave * 0.3, 1.5 * zoom, 1.4 * zoom);
      ctx.fillRect(-15.1 * zoom, -22.4 * zoom + flagWave * 0.1, 1.5 * zoom, 1.4 * zoom);
    }

    // Sleek navy & ivory open-top patrol body
    ctx.fillStyle = '#1e3a6e';
    ctx.beginPath();
    ctx.roundRect(-12.2 * zoom, -10.8 * zoom, 24.4 * zoom, 8.2 * zoom, [2.5 * zoom, 4.5 * zoom, 2 * zoom, 2 * zoom]);
    ctx.fill();
    ctx.fillStyle = '#f5f2e8';
    ctx.beginPath();
    ctx.roundRect(-11.6 * zoom, -10.8 * zoom, 23.2 * zoom, 3.2 * zoom, [2 * zoom, 4 * zoom, 0, 0]);
    ctx.fill();

    // Gold marshal shield crest
    if (showMid) {
      ctx.fillStyle = '#f2d16b';
      ctx.beginPath();
      ctx.moveTo(-1.0 * zoom, -7.2 * zoom);
      ctx.lineTo(1.4 * zoom, -7.2 * zoom);
      ctx.lineTo(1.2 * zoom, -5.0 * zoom);
      ctx.lineTo(0.2 * zoom, -4.1 * zoom);
      ctx.lineTo(-0.8 * zoom, -5.0 * zoom);
      ctx.closePath();
      ctx.fill();
    }

    // Seat backrest & dash steering wheel
    ctx.fillStyle = '#283142';
    ctx.beginPath();
    ctx.roundRect(-5.2 * zoom, -14.2 * zoom, 2.2 * zoom, 3.8 * zoom, 0.8 * zoom);
    ctx.fill();
    ctx.strokeStyle = '#222a33';
    ctx.lineWidth = 1.2 * zoom;
    ctx.beginPath();
    ctx.moveTo(6.8 * zoom, -10.4 * zoom);
    ctx.lineTo(4.6 * zoom, -15.0 * zoom);
    ctx.stroke();

    // Short smoked sport windshield + glare + dash clipboard mount
    ctx.fillStyle = 'rgba(40, 62, 88, 0.55)';
    ctx.beginPath();
    ctx.moveTo(7.4 * zoom, -10.8 * zoom);
    ctx.lineTo(5.6 * zoom, -16.8 * zoom);
    ctx.lineTo(4.2 * zoom, -16.8 * zoom);
    ctx.lineTo(5.8 * zoom, -10.8 * zoom);
    ctx.closePath();
    ctx.fill();
    if (showMid) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = 0.7 * zoom;
      ctx.beginPath();
      ctx.moveTo(6.4 * zoom, -12.0 * zoom);
      ctx.lineTo(5.2 * zoom, -15.8 * zoom);
      ctx.stroke();
      ctx.fillStyle = '#c99352';
      ctx.fillRect(6.4 * zoom, -12.6 * zoom, 2.1 * zoom, 1.5 * zoom);
    }

    // Uniformed marshal seated inside: navy blazer, crisp white collar, badge, binoculars
    ctx.fillStyle = '#1e3a6e';
    ctx.beginPath();
    ctx.roundRect(-3.6 * zoom, -17.4 * zoom, 6.8 * zoom, 6.8 * zoom, 2.0 * zoom);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(-0.8 * zoom, -17.3 * zoom);
    ctx.lineTo(0.8 * zoom, -15.0 * zoom);
    ctx.lineTo(2.2 * zoom, -17.3 * zoom);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f2d16b';
    ctx.beginPath();
    ctx.arc(-1.6 * zoom, -14.2 * zoom, 0.75 * zoom, 0, Math.PI * 2);
    ctx.fill();
    if (showMid) {
      ctx.fillStyle = '#1c2126';
      ctx.fillRect(0.2 * zoom, -14.6 * zoom, 1.2 * zoom, 1.8 * zoom);
      ctx.fillRect(1.6 * zoom, -14.6 * zoom, 1.2 * zoom, 1.8 * zoom);
    }

    // Left arm on wheel + right arm holding pace baton waving gently when idle/patrolling
    ctx.strokeStyle = '#1e3a6e';
    ctx.lineWidth = 1.65 * zoom;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(2.0 * zoom, -15.6 * zoom);
    ctx.lineTo(4.6 * zoom, -14.8 * zoom);
    ctx.stroke();

    const waveAng = moving ? 0.35 + Math.sin(phase * 1.4) * 0.25 : -0.55 + Math.sin((s.animPhase || 0) * 5.2) * 0.45;
    const handX = 0.6 * zoom + Math.cos(waveAng) * 3.8 * zoom;
    const handY = -15.2 * zoom + Math.sin(waveAng) * 3.8 * zoom;
    ctx.strokeStyle = '#244580';
    ctx.beginPath();
    ctx.moveTo(-0.2 * zoom, -15.6 * zoom);
    ctx.lineTo(handX, handY);
    ctx.stroke();
    ctx.strokeStyle = '#ffdf6b';
    ctx.lineWidth = Math.max(0.95, 1.15 * zoom);
    ctx.beginPath();
    ctx.moveTo(handX, handY);
    ctx.lineTo(handX + Math.cos(waveAng - 0.3) * 2.8 * zoom, handY + Math.sin(waveAng - 0.3) * 2.8 * zoom);
    ctx.stroke();

    // Head + peaked white-top marshal cap with dark brim
    ctx.fillStyle = '#f5cfa8';
    ctx.beginPath();
    ctx.arc(0.1 * zoom, -19.8 * zoom, 2.95 * zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0.1 * zoom, -20.6 * zoom, 3.1 * zoom, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#1e2c44';
    ctx.fillRect(-2.9 * zoom, -20.9 * zoom, 6.0 * zoom, 0.8 * zoom);
    ctx.beginPath();
    ctx.ellipse(2.4 * zoom, -20.4 * zoom, 2.3 * zoom, 0.75 * zoom, 0.08, 0, Math.PI * 2);
    ctx.fill();

    drawVehicleLights(ctx, 12.0 * zoom, -7.6 * zoom, -12.0 * zoom, -7.4 * zoom, zoom, tod, 17);
  }

  ctx.restore();
}

function drawBall(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  ball: GolfBall,
  cam: CameraState,
  w: number,
  h: number,
  mode: AssetMode
): void {
  const topDown = isTopDownView();
  const groundE = getInterpolatedElevation(state, ball.x, ball.y);
  const gPos = gridToScreen(ball.x, ball.y, groundE, cam, w, h);
  const bPosRaw = gridToScreen(ball.x, ball.y, groundE + ball.z * 2.2, cam, w, h);
  const bPos = topDown ? { sx: gPos.sx, sy: gPos.sy - ball.z * 5.2 * cam.zoom } : bPosRaw;

  if (ball.trail.length > 1) {
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 1; i < ball.trail.length; i++) {
      const p0 = ball.trail[i - 1];
      const p1 = ball.trail[i];
      const e0 = getInterpolatedElevation(state, p0.x, p0.y);
      const e1 = getInterpolatedElevation(state, p1.x, p1.y);
      const s0g = gridToScreen(p0.x, p0.y, e0 + (topDown ? 0 : p0.z * 2.2), cam, w, h);
      const s1g = gridToScreen(p1.x, p1.y, e1 + (topDown ? 0 : p1.z * 2.2), cam, w, h);
      const s0 = topDown ? { sx: s0g.sx, sy: s0g.sy - p0.z * 5.2 * cam.zoom } : s0g;
      const s1 = topDown ? { sx: s1g.sx, sy: s1g.sy - p1.z * 5.2 * cam.zoom } : s1g;
      const alpha = (i / ball.trail.length) * (ball.isPlayerBall ? 0.92 : 0.68);
      ctx.strokeStyle = ball.isPlayerBall
        ? `rgba(255, 232, 95, ${alpha})`
        : mode === 'original'
        ? `rgba(255, 255, 255, ${alpha})`
        : `rgba(220, 248, 255, ${alpha})`;
      ctx.lineWidth = (ball.isPlayerBall ? 3.2 : 1.9) * cam.zoom * (0.4 + 0.6 * (i / ball.trail.length));
      ctx.beginPath();
      ctx.moveTo(s0.sx, s0.sy);
      ctx.lineTo(s1.sx, s1.sy);
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  if (topDown) {
    const shOff = ball.z * 4.5 * cam.zoom;
    ctx.ellipse(gPos.sx + shOff, gPos.sy + shOff, 3.0 * cam.zoom, 3.0 * cam.zoom, 0, 0, Math.PI * 2);
  } else {
    ctx.ellipse(gPos.sx, gPos.sy, 3.2 * cam.zoom, 1.7 * cam.zoom, 0, 0, Math.PI * 2);
  }
  ctx.fill();

  const baseR = Math.max(2.6, (ball.isPlayerBall ? 4.2 : 3.0) * cam.zoom);
  const r = topDown ? baseR * (1 + Math.min(0.65, (ball.z || 0) * 0.14)) : baseR;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = ball.isPlayerBall ? '#f7b801' : '#333';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.arc(bPos.sx, bPos.sy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function drawSelectionOverlay(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  cam: CameraState,
  w: number,
  h: number
): void {
  if (state.playMode.active) return;
  const b = state.selectedEntityId ? state.buildings.find((x) => x.id === state.selectedEntityId) : null;
  const s = state.selectedStaffId ? state.staff.find((x) => x.id === state.selectedStaffId) : null;

  ctx.save();
  ctx.lineWidth = Math.max(1.5, 2 * cam.zoom);
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = '#f0cf6b';
  ctx.fillStyle = 'rgba(240, 207, 107, 0.12)';
  if (b) {
    const elev = getInterpolatedElevation(state, b.x + b.size / 2, b.y + b.size / 2);
    const pts = [
      [b.x, b.y],
      [b.x + b.size, b.y],
      [b.x + b.size, b.y + b.size],
      [b.x, b.y + b.size],
    ].map(([gx, gy]) => gridToScreen(gx, gy, elev, cam, w, h));
    ctx.beginPath();
    ctx.moveTo(pts[0].sx, pts[0].sy);
    for (let i = 1; i < 4; i++) ctx.lineTo(pts[i].sx, pts[i].sy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (s) {
    const topDown = isTopDownView();
    const elev = getInterpolatedElevation(state, s.x, s.y);
    const pos = gridToScreen(s.x, s.y, elev, cam, w, h);
    const r = Math.max(12, 17 * cam.zoom);
    ctx.beginPath();
    ctx.ellipse(pos.sx, pos.sy, r, topDown ? r : r * 0.48, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (typeof s.patrolX === 'number' && typeof s.patrolY === 'number') {
      const zElev = getInterpolatedElevation(state, s.patrolX, s.patrolY);
      const zPos = gridToScreen(s.patrolX, s.patrolY, zElev, cam, w, h);
      const rad = (s.patrolRadius ?? 7) * (topDown ? TOPDOWN_TILE : 32) * cam.zoom;
      ctx.strokeStyle = '#6ce89c';
      ctx.fillStyle = 'rgba(70, 220, 126, 0.1)';
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.ellipse(zPos.sx, zPos.sy, rad, topDown ? rad : rad * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#8effb4';
      ctx.beginPath();
      ctx.arc(zPos.sx, zPos.sy, 4 * cam.zoom, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

let lastPmPhase: PlayModeState['phase'] | null = null;
let pmPhaseStartSec = 0;

function drawPlayModeOverlay(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  cam: CameraState,
  w: number,
  h: number,
  timeSec: number
): void {
  const pm = state.playMode;
  if (pm.phase !== lastPmPhase) {
    lastPmPhase = pm.phase;
    pmPhaseStartSec = timeSec;
  } else if (timeSec < pmPhaseStartSec) {
    pmPhaseStartSec = timeSec;
  }
  const phaseAge = Math.max(0, timeSec - pmPhaseStartSec);
  const club = CLUBS[pm.selectedClubIndex] ?? CLUBS[0];
  const ballE = getInterpolatedElevation(state, pm.ballX, pm.ballY);
  const aimE = getInterpolatedElevation(state, pm.aimX, pm.aimY);
  const bPos = gridToScreen(pm.ballX, pm.ballY, ballE, cam, w, h);
  const aPos = gridToScreen(pm.aimX, pm.aimY, aimE, cam, w, h);

  {
    const zoom = cam.zoom;
    const dir = aPos.sx >= bPos.sx ? 1 : -1;
    const px = bPos.sx - dir * 10 * zoom;
    const py = bPos.sy - 2 * zoom;
    const heroSpec: GolferCharacterSpec = {
      id: 'player_hero',
      name: state.playerProfile.name || 'Tour Pro',
      gender: 'male',
      personality: 'Pro',
      shirtColor: '#1b6e3f',
      pantsColor: '#e2dac4',
      skinColor: '#f2c8a2',
      hatColor: '#ffffff',
      isPlayerHero: true,
    };
    const heroClubType: GolferPose['clubType'] = club.isPutter
      ? 'putter'
      : club.id === 'driver' || club.id === '3wood'
      ? 'wood'
      : club.id === 'pw' || club.id === 'sw'
      ? 'wedge'
      : 'iron';
    const isPutt = heroClubType === 'putter';

    let heroPose: GolferPose = {
      bodyY: 0,
      torsoLean: 0.14,
      torsoTwist: 0,
      headPitch: 0.22,
      headTurn: 0,
      backFootX: -2.5,
      backFootY: 0,
      backKneeX: -1.7,
      backKneeY: -4.8,
      backToeLift: 0,
      frontFootX: 2.5,
      frontFootY: 0,
      frontKneeX: 2.6,
      frontKneeY: -4.8,
      frontToeLift: 0,
      frontArmAng: 1.12,
      frontElbowBend: 0.22,
      backArmAng: 1.48,
      backElbowBend: 0.2,
      twoHandGrip: true,
      clubMode: 'grip',
      clubAng: 0.94,
      clubType: heroClubType,
      bagMode: 'ground_stand',
      sway: 0,
    };

    const lastScore = pm.scores[pm.scores.length - 1];
    const underOrPar = !lastScore || lastScore.strokes <= lastScore.par;
    const isCelebHop =
      (pm.phase === 'hole_complete' || pm.phase === 'round_complete') && underOrPar;
    const celebHop = isCelebHop ? Math.abs(Math.sin(timeSec * 8.5)) * 4.5 * zoom : 0;

    if (pm.phase === 'aiming') {
      const waggle = Math.sin(timeSec * 5.2);
      heroPose = {
        ...heroPose,
        bodyY: Math.sin(timeSec * 2.1) * 0.25 * zoom,
        headTurn: Math.max(0, Math.sin(timeSec * 1.4)) * 0.55,
        clubAng: 0.94 + waggle * 0.08,
        sway: waggle * 0.14,
      };
    } else if (pm.phase === 'swing_power') {
      const m = clamp01(pm.swingMeter);
      const topAng = isPutt ? 1.9 : 3.75;
      const clubAng = lerpNum(0.95, topAng, m);
      const armAng = clamp01((clubAng - 0.3) / 3.4) * 1.65 + 0.75;
      heroPose = {
        ...heroPose,
        torsoLean: 0.13,
        torsoTwist: -0.78 * m,
        headPitch: 0.26,
        frontFootY: m > 0.75 ? -0.45 * ((m - 0.75) / 0.25) : 0,
        frontToeLift: m > 0.75 ? 0.25 * ((m - 0.75) / 0.25) : 0,
        frontArmAng: armAng,
        frontElbowBend: 0.16,
        clubAng,
        sway: -m * 0.3,
      };
    } else if (pm.phase === 'swing_accuracy') {
      const lp = clamp01((pm.lockedPower - 0.3) / 0.8);
      const topAng = isPutt ? 1.85 : lerpNum(2.2, 3.75, lp);
      const slotShift = Math.abs(pm.swingMeter - 0.5) * 0.35;
      const clubAng = topAng - (1 - Math.abs(pm.swingMeter - 0.5) * 2) * (isPutt ? 0.3 : 0.65);
      const armAng = clamp01((clubAng - 0.3) / 3.4) * 1.65 + 0.75;
      heroPose = {
        ...heroPose,
        torsoLean: 0.13,
        torsoTwist: -0.78 * lp + (1 - slotShift) * 0.18,
        headPitch: 0.28,
        frontArmAng: armAng,
        frontElbowBend: 0.18,
        clubAng,
        sway: -0.22,
      };
    } else if (pm.phase === 'ball_in_motion') {
      const lp = clamp01((pm.lockedPower - 0.3) / 0.8);
      const topAng = isPutt ? 1.55 : lerpNum(2.4, 3.55, lp);
      const finAng = isPutt ? 0.28 : -1.55;
      const isPerfect = Math.abs(pm.lockedAccuracy) < 0.14;
      const endTwist = isPutt ? 0.22 : 0.85;
      const endLean = isPutt ? 0.14 : -0.02;
      const endHeadPitch = isPutt ? 0.1 : -0.32;
      const endToeLift = isPutt ? 0 : 0.85;
      const endFrontArm = isPutt ? 0.44 : -1.15;
      const endBackArm = isPutt ? 0.68 : -0.9;
      const endElbow = isPutt ? 0.22 : 0.48;

      if (phaseAge < 0.16) {
        const t = smoothstep(phaseAge / 0.16);
        const clubAng = lerpNum(topAng, finAng, t);
        const torsoTwist = lerpNum(isPutt ? -0.18 : -0.7, endTwist, t);
        heroPose = {
          ...heroPose,
          torsoLean: lerpNum(0.13, endLean, t),
          torsoTwist,
          headPitch: lerpNum(0.24, endHeadPitch, t),
          backKneeX: isPutt ? -1.7 : lerpNum(-1.7, -0.8, t),
          backToeLift: endToeLift * t,
          frontArmAng: lerpNum(isPutt ? 1.05 : 1.75, endFrontArm, t),
          backArmAng: lerpNum(1.48, endBackArm, t),
          frontElbowBend: lerpNum(0.18, endElbow, t),
          clubAng,
          sway: torsoTwist * 0.4,
          swingBlur: isPutt
            ? undefined
            : {
                radius: 15.5 * zoom,
                startAng: clubAng,
                endAng: clubAng + 1.0,
                alpha: Math.sin(t * Math.PI) * 0.88,
                perfect: isPerfect,
              },
        };
      } else if (phaseAge < 0.95) {
        heroPose = {
          ...heroPose,
          torsoLean: endLean,
          torsoTwist: endTwist,
          headPitch: endHeadPitch,
          headTurn: 0.35,
          backKneeX: isPutt ? -1.7 : -0.8,
          backToeLift: endToeLift,
          frontArmAng: endFrontArm,
          backArmAng: endBackArm,
          frontElbowBend: endElbow,
          clubAng: finAng,
          sway: isPutt ? 0.1 : 0.28,
          swingBlur:
            !isPutt && phaseAge < 0.24
              ? {
                  radius: 15.5 * zoom,
                  startAng: finAng,
                  endAng: finAng + 0.9,
                  alpha: (1 - (phaseAge - 0.16) / 0.08) * 0.45,
                  perfect: isPerfect,
                }
              : undefined,
        };
      } else {
        const rt = smoothstep((phaseAge - 0.95) / 0.45);
        heroPose = {
          ...heroPose,
          torsoLean: lerpNum(endLean, 0.02, rt),
          torsoTwist: lerpNum(endTwist, 0.16, rt),
          headPitch: lerpNum(endHeadPitch, -0.24, rt),
          headTurn: lerpNum(0.35, 0.62, rt),
          backKneeX: isPutt ? lerpNum(-1.7, -1.3, rt) : lerpNum(-0.8, -1.3, rt),
          backToeLift: lerpNum(endToeLift, 0.06, rt),
          frontArmAng: lerpNum(endFrontArm, -1.78, rt),
          frontElbowBend: lerpNum(endElbow, 1.4, rt),
          backArmAng: lerpNum(endBackArm, 1.4, rt),
          backElbowBend: 0.22,
          twoHandGrip: rt < 0.4,
          clubMode: rt < 0.4 ? 'grip' : 'carry_trail',
          clubAng: lerpNum(finAng, 1.25, rt),
          sway: Math.sin(timeSec * 2.1) * 0.15,
        };
      }
    } else if (pm.phase === 'hole_complete' || pm.phase === 'round_complete') {
      if (underOrPar) {
        const sway = Math.sin(timeSec * 8.5);
        heroPose = {
          ...heroPose,
          bodyY: -celebHop,
          torsoLean: -0.05,
          headPitch: -0.24,
          frontArmAng: -1.68 + sway * 0.18,
          frontElbowBend: 0.36,
          backArmAng: -2.08 - sway * 0.14,
          backElbowBend: 0.25,
          twoHandGrip: false,
          clubMode: 'raise_celebrate',
          clubAng: -1.38 + sway * 0.12,
          sway,
          celebrateSparkles: 0.9,
        };
      } else {
        const shake = Math.sin(timeSec * 5.2) * 0.35;
        heroPose = {
          ...heroPose,
          torsoLean: 0.16,
          headPitch: 0.3,
          headTurn: shake,
          frontArmAng: 1.42,
          frontElbowBend: 0.26,
          backArmAng: 1.62,
          backElbowBend: 0.22,
          twoHandGrip: false,
          clubMode: 'carry_trail',
          clubAng: 1.42,
          sway: shake * 0.25,
        };
      }
    }

    ctx.save();
    const hopScale = isCelebHop ? 1 - (celebHop / (4.5 * Math.max(0.01, zoom))) * 0.22 : 1;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
    ctx.beginPath();
    ctx.ellipse(px + 1.2 * zoom, py + 2.0 * zoom, 8.2 * zoom * hopScale, 3.6 * zoom * hopScale, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(px, py);
    ctx.scale(dir, 1);
    drawGolferCharacter(ctx, heroSpec, heroPose, zoom);
    ctx.restore();

    if (pm.phase === 'aiming' || pm.phase === 'swing_power' || pm.phase === 'swing_accuracy') {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#ffbe0b';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(bPos.sx, bPos.sy, Math.max(4.5, 5.2 * cam.zoom), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  if (pm.phase === 'aiming' || pm.phase === 'swing_power' || pm.phase === 'swing_accuracy') {
    const dx = pm.aimX - pm.ballX;
    const dy = pm.aimY - pm.ballY;
    const dist = Math.hypot(dx, dy);
    const ballTile = getTile(state, pm.ballX, pm.ballY);
    const rawLie = ballTile ? (ballTile.terrain === 'deep_rough' ? 0.65 : ballTile.terrain === 'sand' ? 0.72 : 1.0) : 1.0;
    const pwrMult = 1 + (scaleSkillWithSoftCap(state.playerProfile.skills.power) - 3) * 0.006;
    const phys = computeShotCurvePhysics({
      startX: pm.ballX,
      startY: pm.ballY,
      targetX: pm.aimX,
      targetY: pm.aimY,
      club,
      shotShape: pm.shotShape,
      spinSkill: state.playerProfile.skills.spin,
      powerFactor: 1.0,
      lieFactor: rawLie,
      powerMult: pwrMult,
    });

    const arcColor =
      pm.shotShape === 'fade_r'
        ? 'rgba(110, 255, 184, 0.96)'
        : pm.shotShape === 'fade_l'
        ? 'rgba(126, 227, 255, 0.96)'
        : pm.shotShape === 'loft'
        ? 'rgba(255, 198, 232, 0.94)'
        : pm.shotShape === 'punch'
        ? 'rgba(255, 178, 102, 0.94)'
        : 'rgba(255, 224, 96, 0.94)';

    const topDown = isTopDownView();
    const segs = 26;
    ctx.save();
    if (!club.isPutter) {
      // Projected ground-shadow path directly underneath the exact parabolic flight curve
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.lineWidth = 2 * cam.zoom;
      ctx.beginPath();
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const lat = 4 * t * (1 - t) * phys.signedBow;
        const wx = pm.ballX + phys.ux * (phys.carryDist * t) + phys.rx * lat;
        const wy = pm.ballY + phys.uy * (phys.carryDist * t) + phys.ry * lat;
        const ge = getInterpolatedElevation(state, wx, wy);
        const sp = gridToScreen(wx, wy, ge, cam, w, h);
        if (i === 0) ctx.moveTo(sp.sx, sp.sy);
        else ctx.lineTo(sp.sx, sp.sy);
      }
      ctx.stroke();

      // Exact elevated ball flight trajectory matching launchBall() & stepBalls()
      ctx.strokeStyle = arcColor;
      ctx.lineWidth = 2.6 * cam.zoom;
      ctx.setLineDash([6 * cam.zoom, 4 * cam.zoom]);
      ctx.lineDashOffset = -timeSec * 22;
      ctx.beginPath();
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const lat = 4 * t * (1 - t) * phys.signedBow;
        const wx = pm.ballX + phys.ux * (phys.carryDist * t) + phys.rx * lat;
        const wy = pm.ballY + phys.uy * (phys.carryDist * t) + phys.ry * lat;
        const wz = 4 * t * (1 - t) * phys.peakZ;
        const ge = getInterpolatedElevation(state, wx, wy);
        const sp = topDown
          ? gridToScreen(wx, wy, ge, cam, w, h)
          : gridToScreen(wx, wy, ge + wz * 1.5, cam, w, h);
        const syAdj = topDown ? sp.sy - wz * 5.2 * cam.zoom : sp.sy;
        if (i === 0) ctx.moveTo(sp.sx, syAdj);
        else ctx.lineTo(sp.sx, syAdj);
      }
      ctx.stroke();

      // Carry landing ring & rollout tail showing Draw extra run vs Fade soft stop
      const carryX = pm.ballX + phys.ux * phys.carryDist;
      const carryY = pm.ballY + phys.uy * phys.carryDist;
      const cElev = getInterpolatedElevation(state, carryX, carryY);
      const cPos = gridToScreen(carryX, carryY, cElev, cam, w, h);
      const endX = pm.ballX + phys.ux * phys.totalDist;
      const endY = pm.ballY + phys.uy * phys.totalDist;
      const eElev = getInterpolatedElevation(state, endX, endY);
      const ePos = gridToScreen(endX, endY, eElev, cam, w, h);

      ctx.setLineDash([]);
      ctx.strokeStyle = arcColor;
      ctx.lineWidth = 1.6 * cam.zoom;
      ctx.beginPath();
      ctx.ellipse(cPos.sx, cPos.sy, 4.5 * cam.zoom, (topDown ? 4.5 : 2.3) * cam.zoom, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = arcColor;
      ctx.globalAlpha = 0.65;
      ctx.setLineDash([3 * cam.zoom, 3 * cam.zoom]);
      ctx.beginPath();
      ctx.moveTo(cPos.sx, cPos.sy);
      ctx.lineTo(ePos.sx, ePos.sy);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else {
      ctx.strokeStyle = 'rgba(255, 224, 96, 0.94)';
      ctx.lineWidth = 2.4 * cam.zoom;
      ctx.setLineDash([5 * cam.zoom, 4 * cam.zoom]);
      ctx.lineDashOffset = -timeSec * 18;
      ctx.beginPath();
      ctx.moveTo(bPos.sx, bPos.sy);
      ctx.lineTo(aPos.sx, aPos.sy);
      ctx.stroke();
    }
    ctx.restore();

    const accMult = Math.max(0.35, 1.18 - scaleSkillWithSoftCap(state.playerProfile.skills.accuracy) * 0.06);
    const spreadRad = Math.max(0.28, (1.02 - club.accuracy) * Math.max(1.5, dist) * 0.62 * accMult);
    const pulse = 1 + Math.sin(timeSec * 5) * 0.08;
    const spreadRx = spreadRad * (topDown ? TOPDOWN_TILE * 0.65 : 26) * cam.zoom;
    const spreadRy = spreadRad * (topDown ? TOPDOWN_TILE * 0.65 : 13) * cam.zoom;
    ctx.save();
    ctx.fillStyle = 'rgba(255, 217, 74, 0.18)';
    ctx.strokeStyle = 'rgba(255, 226, 98, 0.95)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(aPos.sx, aPos.sy, spreadRx * pulse, spreadRy * pulse, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(aPos.sx, aPos.sy, spreadRx * 0.5, spreadRy * 0.5, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Precision crosshair ticks on target reticle
    const tick = 6.5 * cam.zoom;
    ctx.strokeStyle = 'rgba(255, 238, 150, 0.85)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(aPos.sx - tick * 1.6, aPos.sy);
    ctx.lineTo(aPos.sx - tick * 0.7, aPos.sy);
    ctx.moveTo(aPos.sx + tick * 0.7, aPos.sy);
    ctx.lineTo(aPos.sx + tick * 1.6, aPos.sy);
    ctx.moveTo(aPos.sx, aPos.sy - tick);
    ctx.lineTo(aPos.sx, aPos.sy - tick * 0.45);
    ctx.moveTo(aPos.sx, aPos.sy + tick * 0.45);
    ctx.lineTo(aPos.sx, aPos.sy + tick);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(aPos.sx, aPos.sy, 4 * cam.zoom, 0, Math.PI * 2);
    ctx.fillStyle = '#ff4d4d';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    const yds = Math.round(dist * YARDS_PER_TILE);
    const elevDiff = Math.round((aimE - ballE) * 8);
    const elevTag = elevDiff === 0 ? '' : elevDiff > 0 ? ` ▲${elevDiff}ft` : ` ▼${Math.abs(elevDiff)}ft`;
    const label = `${yds} yds${elevTag}`;
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const bw = ctx.measureText(label).width + 16;
    ctx.fillStyle = 'rgba(13, 25, 19, 0.9)';
    ctx.beginPath();
    ctx.roundRect(aPos.sx - bw / 2, aPos.sy - 34, bw, 21, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(240, 207, 107, 0.75)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#ffe57f';
    ctx.fillText(label, aPos.sx, aPos.sy - 19.5);
    ctx.restore();
  }
}

function drawWindWisps(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  w: number,
  h: number,
  angle: number,
  speed: number,
  timeSec: number
): void {
  const rotOffset = ((state.settings.mapRotation || 0) * Math.PI) / 2;
  const gx = Math.cos(angle + rotOffset);
  const gy = Math.sin(angle + rotOffset);
  const topDown = isTopDownView();
  const ix = topDown ? gx : gx - gy;
  const iy = topDown ? gy : (gx + gy) * 0.5;
  const ilen = Math.hypot(ix, iy) || 1;
  const wx = ix / ilen;
  const wy = iy / ilen;
  ctx.save();
  ctx.strokeStyle = `rgba(235, 250, 255, ${Math.min(0.16, speed * 0.01)})`;
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 12; i++) {
    const t = (timeSec * (0.18 + speed * 0.015) + i * 0.23) % 1;
    const rawX = ((i * 197) % w) + wx * t * 180;
    const rawY = ((i * 131) % h) + wy * t * 180;
    const sx = ((rawX % w) + w) % w;
    const sy = ((rawY % h) + h) % h;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + wx * 26, sy + wy * 26);
    ctx.stroke();
  }
  ctx.restore();
}

function drawHoverCursor(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  cam: CameraState,
  w: number,
  h: number,
  hoverTile: { x: number; y: number } | null
): void {
  if (state.pendingTee && hoverTile) {
    const tE = getInterpolatedElevation(state, state.pendingTee.x + 0.5, state.pendingTee.y + 0.5);
    const gE = getInterpolatedElevation(state, hoverTile.x + 0.5, hoverTile.y + 0.5);
    const a = gridToScreen(state.pendingTee.x + 0.5, state.pendingTee.y + 0.5, tE, cam, w, h);
    const b = gridToScreen(hoverTile.x + 0.5, hoverTile.y + 0.5, gE, cam, w, h);
    const dx = hoverTile.x - state.pendingTee.x;
    const dy = hoverTile.y - state.pendingTee.y;
    const straightDist = Math.hypot(dx, dy);

    ctx.save();
    ctx.strokeStyle = '#6bff95';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 5]);
    ctx.beginPath();
    ctx.moveTo(a.sx, a.sy);

    let routedDist = straightDist;
    let labelX = (a.sx + b.sx) / 2;
    let labelY = (a.sy + b.sy) / 2;
    if ((state.selectedTool === 'hole_dogleg_l' || state.selectedTool === 'hole_dogleg_r') && straightDist >= 3.5) {
      const sign = state.selectedTool === 'hole_dogleg_l' ? -1 : 1;
      const bend = Math.min(5.2, Math.max(2.6, straightDist * 0.38));
      const wx = state.pendingTee.x + dx * 0.54 + (-dy / straightDist) * bend * sign;
      const wy = state.pendingTee.y + dy * 0.54 + (dx / straightDist) * bend * sign;
      const wE = getInterpolatedElevation(state, wx + 0.5, wy + 0.5);
      const mid = gridToScreen(wx + 0.5, wy + 0.5, wE, cam, w, h);
      ctx.quadraticCurveTo(mid.sx, mid.sy, b.sx, b.sy);
      routedDist = Math.hypot(wx - state.pendingTee.x, wy - state.pendingTee.y) + Math.hypot(hoverTile.x - wx, hoverTile.y - wy);
      labelX = mid.sx;
      labelY = mid.sy;
    } else if (state.selectedTool === 'hole_double_dogleg' && straightDist >= 3.5) {
      const bend = Math.min(4.6, Math.max(2.2, straightDist * 0.32));
      const perpX = -dy / straightDist;
      const perpY = dx / straightDist;
      const p1x = state.pendingTee.x + dx * 0.34 + perpX * bend;
      const p1y = state.pendingTee.y + dy * 0.34 + perpY * bend;
      const p2x = state.pendingTee.x + dx * 0.68 - perpX * bend;
      const p2y = state.pendingTee.y + dy * 0.68 - perpY * bend;
      const e1 = getInterpolatedElevation(state, p1x + 0.5, p1y + 0.5);
      const e2 = getInterpolatedElevation(state, p2x + 0.5, p2y + 0.5);
      const m1 = gridToScreen(p1x + 0.5, p1y + 0.5, e1, cam, w, h);
      const m2 = gridToScreen(p2x + 0.5, p2y + 0.5, e2, cam, w, h);
      ctx.bezierCurveTo(m1.sx, m1.sy, m2.sx, m2.sy, b.sx, b.sy);
      routedDist =
        Math.hypot(p1x - state.pendingTee.x, p1y - state.pendingTee.y) +
        Math.hypot(p2x - p1x, p2y - p1y) +
        Math.hypot(hoverTile.x - p2x, hoverTile.y - p2y);
      labelX = (m1.sx + m2.sx) / 2;
      labelY = (m1.sy + m2.sy) / 2;
    } else {
      ctx.lineTo(b.sx, b.sy);
    }
    ctx.stroke();

    const yds = Math.round(routedDist * YARDS_PER_TILE);
    const par = yds <= 245 ? 3 : yds <= 455 ? 4 : 5;
    ctx.fillStyle = 'rgba(15, 34, 22, 0.92)';
    ctx.beginPath();
    ctx.roundRect(labelX - 62, labelY - 18, 124, 24, 6);
    ctx.fill();
    ctx.fillStyle = '#8ef5a8';
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`Par ${par} • ${yds} yds`, labelX, labelY - 2);
    ctx.restore();
  }

  if (!hoverTile || !getTile(state, hoverTile.x, hoverTile.y)) return;

  const drawTileOutline = (tx: number, ty: number, strokeCol: string, fillCol?: string) => {
    const pN = gridToScreen(tx, ty, getCornerElevation(state, tx, ty), cam, w, h);
    const pE = gridToScreen(tx + 1, ty, getCornerElevation(state, tx + 1, ty), cam, w, h);
    const pS = gridToScreen(tx + 1, ty + 1, getCornerElevation(state, tx + 1, ty + 1), cam, w, h);
    const pW = gridToScreen(tx, ty + 1, getCornerElevation(state, tx, ty + 1), cam, w, h);
    if (fillCol) fillQuad(ctx, pN, pE, pS, pW, fillCol, 0);
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pN.sx, pN.sy);
    ctx.lineTo(pE.sx, pE.sy);
    ctx.lineTo(pS.sx, pS.sy);
    ctx.lineTo(pW.sx, pW.sy);
    ctx.closePath();
    ctx.stroke();
  };

  if (state.assigningStaffZoneId) {
    const s = state.staff.find((x) => x.id === state.assigningStaffZoneId);
    if (s) {
      const t = getTile(state, hoverTile.x, hoverTile.y);
      const ok = Boolean(t && t.owned && (t.terrain !== 'water' || t.prop.startsWith('bridge')));
      const elev = getInterpolatedElevation(state, hoverTile.x + 0.5, hoverTile.y + 0.5);
      const pos = gridToScreen(hoverTile.x + 0.5, hoverTile.y + 0.5, elev, cam, w, h);
      const rad = (s.patrolRadius ?? 7) * 32 * cam.zoom;
      ctx.save();
      ctx.strokeStyle = ok ? '#6ce89c' : '#ff6b6b';
      ctx.fillStyle = ok ? 'rgba(70, 220, 126, 0.14)' : 'rgba(235, 72, 72, 0.18)';
      ctx.lineWidth = Math.max(1.5, 2 * cam.zoom);
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.ellipse(pos.sx, pos.sy, rad, rad * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }
  }

  if (state.movingBuildingId) {
    const mb = state.buildings.find((x) => x.id === state.movingBuildingId);
    if (mb) {
      let ok = true;
      let touchesWater = false;
      for (let dy = 0; dy < mb.size; dy++) {
        for (let dx = 0; dx < mb.size; dx++) {
          const t = getTile(state, hoverTile.x + dx, hoverTile.y + dy);
          if (!t || !t.owned || (t.buildingId && t.buildingId !== mb.id) || t.terrain === 'tee' || t.terrain === 'green' || t.holeId) {
            ok = false;
          }
          if (t?.terrain === 'water') {
            touchesWater = true;
            if (mb.type !== 'marina') ok = false;
          }
        }
      }
      if (mb.type === 'marina' && !touchesWater) {
        for (let dy = -1; dy <= mb.size; dy++) {
          for (let dx = -1; dx <= mb.size; dx++) {
            const nb = getTile(state, hoverTile.x + dx, hoverTile.y + dy);
            if (nb && nb.terrain === 'water') touchesWater = true;
          }
        }
        if (!touchesWater) ok = false;
      }
      for (let dy = 0; dy < mb.size; dy++) {
        for (let dx = 0; dx < mb.size; dx++) {
          const t = getTile(state, hoverTile.x + dx, hoverTile.y + dy);
          if (t) {
            drawTileOutline(
              t.x,
              t.y,
              ok ? '#6ce89c' : '#ff6b6b',
              ok ? 'rgba(92, 232, 134, 0.35)' : 'rgba(235, 72, 72, 0.42)'
            );
          }
        }
      }
      const cx = hoverTile.x + mb.size / 2;
      const cy = hoverTile.y + mb.size / 2;
      const elev = getInterpolatedElevation(state, cx, cy);
      const pos = gridToScreen(cx, cy, elev, cam, w, h);
      const rot = ((mb.rotation ?? 0) + (state.settings?.mapRotation || 0)) & 3;
      const sp = proceduralSprites.getModernBuildingSprite(mb.type, state.theme, rot, mb.style ?? 0, mb.level ?? 1);
      const scale = (mb.size === 2 ? 0.56 : 0.48) * cam.zoom;
      const dw = sp.width * scale;
      const dh = sp.height * scale;
      ctx.save();
      ctx.globalAlpha = ok ? 0.78 : 0.42;
      ctx.drawImage(sp, pos.sx - dw / 2, pos.sy - BLDG_ANCHOR_Y * scale, dw, dh);
      ctx.restore();
      return;
    }
  }

  const tool = state.selectedTool;
  if (tool.startsWith('bldg_')) {
    const btype = tool.replace('bldg_', '') as BuildingType;
    const binfo = BUILDING_INFO[btype];
    if (binfo) {
      const ok = canPlaceBuildingAt(state, btype, hoverTile.x, hoverTile.y, true).ok;
      for (let dy = 0; dy < binfo.size; dy++) {
        for (let dx = 0; dx < binfo.size; dx++) {
          const t = getTile(state, hoverTile.x + dx, hoverTile.y + dy);
          if (t) {
            drawTileOutline(
              t.x,
              t.y,
              ok ? '#6ce89c' : '#ff6b6b',
              ok ? 'rgba(92, 232, 134, 0.35)' : 'rgba(235, 72, 72, 0.42)'
            );
          }
        }
      }
      const cx = hoverTile.x + binfo.size / 2;
      const cy = hoverTile.y + binfo.size / 2;
      const elev = getInterpolatedElevation(state, cx, cy);
      const pos = gridToScreen(cx, cy, elev, cam, w, h);
      const rot = (state.buildingRotation + (state.settings?.mapRotation || 0)) & 3;
      const sp = proceduralSprites.getModernBuildingSprite(btype, state.theme, rot, state.buildingStyle ?? 0);
      const scale = (binfo.size === 2 ? 0.56 : 0.48) * cam.zoom;
      const dw = sp.width * scale;
      const dh = sp.height * scale;
      ctx.save();
      ctx.globalAlpha = ok ? 0.78 : 0.42;
      ctx.drawImage(sp, pos.sx - dw / 2, pos.sy - BLDG_ANCHOR_Y * scale, dw, dh);
      ctx.restore();
      return;
    }
  }

  if (tool.startsWith('prop_')) {
    const prop = tool === 'prop_tree_auto' ? BIOMES[state.theme].defaultTree : (tool.replace('prop_', '') as PropType);
    const ok = canPlacePropAt(state, prop, hoverTile.x, hoverTile.y, true).ok;
    drawTileOutline(
      hoverTile.x,
      hoverTile.y,
      ok ? '#6ce89c' : '#ff6b6b',
      ok ? 'rgba(92, 232, 134, 0.3)' : 'rgba(235, 72, 72, 0.42)'
    );
    const baseTile = getTile(state, hoverTile.x, hoverTile.y)!;
    if (prop.startsWith('bridge')) {
      const bRot = state.buildingRotation & 1 ? 1 : 2;
      ctx.save();
      ctx.globalAlpha = ok ? 0.8 : 0.44;
      drawIsoBridge(
        ctx,
        state,
        { ...baseTile, prop, rot: bRot, variant: bRot },
        cam,
        w,
        h,
        cam.zoom,
        true
      );
      ctx.restore();
      return;
    }
    const mapRot = (((state.settings?.mapRotation || 0) % 4) + 4) % 4;
    const pinfo = PROP_INFO[prop];
    const propRot = state.buildingRotation & 3;
    const onPath = baseTile.terrain === 'path' && !prop.startsWith('bridge');
    const scale = (pinfo.isLandmark ? 0.56 : 0.48) * cam.zoom;
    ctx.save();
    ctx.globalAlpha = ok ? 0.78 : 0.4;
    if (onPath && prop === 'bench') {
      const side = getPathSideAxis(state, hoverTile.x, hoverTile.y, propRot);
      for (const sgn of [-1, 1] as const) {
        const benchVar = getInwardBenchVariant(side.sx, side.sy, sgn, mapRot);
        const wx = hoverTile.x + 0.5 + side.sx * 0.37 * sgn;
        const wy = hoverTile.y + 0.5 + side.sy * 0.37 * sgn;
        const pos = gridToScreen(wx, wy, getInterpolatedElevation(state, wx, wy), cam, w, h);
        const sp = proceduralSprites.getModernPropSprite(prop, benchVar);
        ctx.drawImage(sp, pos.sx - (sp.width * scale) / 2, pos.sy + 1.5 * cam.zoom - PROP_ANCHOR_Y * scale, sp.width * scale, sp.height * scale);
      }
    } else if (
      onPath &&
      (pinfo.isTree || prop === 'lantern' || prop === 'shrub' || prop === 'yardage_marker')
    ) {
      const side = getPathSideAxis(state, hoverTile.x, hoverTile.y, propRot);
      const sideSign = ((hoverTile.x * 7 + hoverTile.y * 13 + propRot) & 1) === 0 ? 1 : -1;
      const mag = pinfo.isTree ? 0.42 : 0.36;
      const wx = hoverTile.x + 0.5 + side.sx * mag * sideSign;
      const wy = hoverTile.y + 0.5 + side.sy * mag * sideSign;
      const pos = gridToScreen(wx, wy, getInterpolatedElevation(state, wx, wy), cam, w, h);
      const sp = proceduralSprites.getModernPropSprite(prop, (propRot + mapRot) & 3);
      ctx.drawImage(sp, pos.sx - (sp.width * scale) / 2, pos.sy + 1.5 * cam.zoom - PROP_ANCHOR_Y * scale, sp.width * scale, sp.height * scale);
    } else {
      const elev = getInterpolatedElevation(state, hoverTile.x + 0.5, hoverTile.y + 0.5);
      const pos = gridToScreen(hoverTile.x + 0.5, hoverTile.y + 0.5, elev, cam, w, h);
      const sp = proceduralSprites.getModernPropSprite(prop, (propRot + mapRot) & 3);
      const dw = sp.width * scale;
      const dh = sp.height * scale;
      ctx.drawImage(sp, pos.sx - dw / 2, pos.sy + 1.5 * cam.zoom - PROP_ANCHOR_Y * scale, dw, dh);
    }
    ctx.restore();
    return;
  }

  if (tool === 'select') return;

  const radius = tool.startsWith('terrain_') || tool.startsWith('sculpt_') ? state.brushSize - 1 : 0;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const t = getTile(state, hoverTile.x + dx, hoverTile.y + dy);
      if (t) {
        drawTileOutline(t.x, t.y, t.owned ? '#ffe875' : '#ff6b6b');
      }
    }
  }
}

let cachedMinimapTerrainCanvas: HTMLCanvasElement | null = null;
let cachedMinimapTerrainKey = '';

export function renderMinimapCanvas(
  canvas: HTMLCanvasElement,
  state: GameState,
  cam: CameraState,
  viewportW: number,
  viewportH: number
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const cw = w / state.mapWidth;
  const ch = h / state.mapHeight;
  const biome = BIOMES[state.theme];
  const mapRot = (((state.settings.mapRotation || 0) % 4) + 4) % 4;
  ctx.clearRect(0, 0, w, h);

  const terrainKey = `${w}x${h}:${state.__rev ?? 0}:${state.theme}:${mapRot}`;
  if (!cachedMinimapTerrainCanvas || cachedMinimapTerrainKey !== terrainKey) {
    if (!cachedMinimapTerrainCanvas && typeof document !== 'undefined') {
      cachedMinimapTerrainCanvas = document.createElement('canvas');
    }
    if (cachedMinimapTerrainCanvas) {
      cachedMinimapTerrainCanvas.width = w;
      cachedMinimapTerrainCanvas.height = h;
      const tctx = cachedMinimapTerrainCanvas.getContext('2d');
      if (tctx) {
        tctx.clearRect(0, 0, w, h);
        tctx.save();
        if (mapRot) {
          tctx.translate(w / 2, h / 2);
          tctx.rotate((mapRot * Math.PI) / 2);
          tctx.translate(-w / 2, -h / 2);
        }
        for (let y = 0; y < state.mapHeight; y++) {
          for (let x = 0; x < state.mapWidth; x++) {
            const t = state.tiles[y * state.mapWidth + x];
            tctx.fillStyle = t.buildingId ? '#f0cf6b' : biome[t.terrain][0];
            tctx.fillRect(x * cw, y * ch, cw + 0.5, ch + 0.5);
            if (t.elevation > 1 && t.terrain !== 'water') {
              tctx.fillStyle = `rgba(255, 255, 225, ${Math.min(0.24, (t.elevation - 1) * 0.05)})`;
              tctx.fillRect(x * cw, y * ch, cw + 0.5, ch + 0.5);
            }
            if (!t.owned) {
              tctx.fillStyle = 'rgba(0,0,0,0.44)';
              tctx.fillRect(x * cw, y * ch, cw + 0.5, ch + 0.5);
            }
          }
        }
        tctx.restore();
        cachedMinimapTerrainKey = terrainKey;
      }
    }
  }

  if (cachedMinimapTerrainCanvas && cachedMinimapTerrainKey === terrainKey) {
    ctx.drawImage(cachedMinimapTerrainCanvas, 0, 0);
  }

  if (mapRot) {
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate((mapRot * Math.PI) / 2);
    ctx.translate(-w / 2, -h / 2);
  }

  ctx.lineWidth = 1.1;
  const activeHoleIdx = state.playMode.active ? state.playMode.holeIndices[state.playMode.currentIdx] : -1;
  for (let hi = 0; hi < state.holes.length; hi++) {
    const hole = state.holes[hi];
    const isAct = hi === activeHoleIdx;
    ctx.strokeStyle = isAct ? '#ffe57f' : 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = isAct ? 1.8 : 1;
    ctx.beginPath();
    ctx.moveTo((hole.teeX + 0.5) * cw, (hole.teeY + 0.5) * ch);
    ctx.lineTo((hole.greenX + 0.5) * cw, (hole.greenY + 0.5) * ch);
    ctx.stroke();
    ctx.fillStyle = isAct ? '#7ef2a4' : 'rgba(255,255,255,0.75)';
    ctx.fillRect(hole.teeX * cw, hole.teeY * ch, Math.max(2, cw), Math.max(2, ch));
    ctx.fillStyle = isAct ? '#ffe57f' : '#e63946';
    ctx.beginPath();
    ctx.arc((hole.greenX + 0.5) * cw, (hole.greenY + 0.5) * ch, isAct ? 3.2 : 2.3, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = '#ffffff';
  for (const g of state.golfers) {
    ctx.fillRect(g.x * cw - 1, g.y * ch - 1, 2.2, 2.2);
  }

  const center = screenToGrid(viewportW / 2, viewportH / 2, cam, viewportW, viewportH, state);
  const cx = Math.max(0, Math.min(state.mapWidth, center.gx)) * cw;
  const cy = Math.max(0, Math.min(state.mapHeight, center.gy)) * ch;
  const box = Math.max(10, (isTopDownView() ? 18 : 22) / cam.zoom);
  ctx.strokeStyle = '#ffe57f';
  ctx.lineWidth = 1.4;
  ctx.strokeRect(cx - box, cy - box, box * 2, box * 2);

  if (mapRot) ctx.restore();
}
