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
  Hole,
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
  rotateGridForView,
  screenToGrid,
  syncIsoView,
  TILE_H,
  TILE_W,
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
  return rx + ry;
}

const sortListCache: Array<{ depth: number; draw: () => void }> = [];

function renderConnectedBunkers(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  cam: CameraState,
  w: number,
  h: number,
  zoom: number,
  mode: AssetMode
): void {
  const W = state.mapWidth;
  const visited = new Set<number>();
  const pat =
    mode === 'original'
      ? originalAssets.getTexturePattern(ctx, state.theme, 'sand', false)
      : proceduralSprites.getTerrainPattern(ctx, state.theme, 'sand', 0);
  const fillStyle = pat ?? BIOMES[state.theme].sand[0];
  const expand = 1.025;
  const cornerPt = (cx: number, cy: number) => gridToScreen(cx, cy, getInterpolatedElevation(state, cx, cy), cam, w, h);

  for (let i = 0; i < state.tiles.length; i++) {
    const startTile = state.tiles[i];
    if (!startTile || startTile.terrain !== 'sand' || visited.has(i)) continue;

    const stack = [i];
    const group: Tile[] = [];
    visited.add(i);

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
        if (!visited.has(ni)) {
          visited.add(ni);
          stack.push(ni);
        }
      }
    }

    for (const t of group) {
      const nSand = getTile(state, t.x, t.y - 1)?.terrain === 'sand';
      const eSand = getTile(state, t.x + 1, t.y)?.terrain === 'sand';
      const sSand = getTile(state, t.x, t.y + 1)?.terrain === 'sand';
      const wSand = getTile(state, t.x - 1, t.y)?.terrain === 'sand';

      const mid = gridToScreen(t.x + 0.5, t.y + 0.5, getInterpolatedElevation(state, t.x + 0.5, t.y + 0.5), cam, w, h);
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

  if (mode === 'original') {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#18241d');
    bg.addColorStop(1, '#0e1712');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
  } else {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, biome.skyBg);
    bg.addColorStop(1, '#0b1411');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
  }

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

  const cornerScreen = (vx: number, vy: number) => {
    const [rx, ry] = rotateGridForView(vx, vy);
    const elev = geomH![vy * (mw + 1) + vx];
    return {
      sx: ((rx - ry) * (TILE_W / 2) - cam.x) * cam.zoom + w / 2,
      sy: ((rx + ry) * (TILE_H / 2) - elev * ELEV_STEP - cam.y) * cam.zoom + h / 2,
    };
  };

  const zoom = cam.zoom;
  const marginX = TILE_W * zoom * 2.5;
  const marginY = TILE_H * zoom * 4.5;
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

  const mapRot = (state.settings?.mapRotation || 0) % 4;
  sortListCache.length = 0;

  const getPathSideAxis = (tx: number, ty: number, tileRot: number): { sx: number; sy: number; benchRot: number } => {
    const pN = getTile(state, tx, ty - 1)?.terrain === 'path';
    const pS = getTile(state, tx, ty + 1)?.terrain === 'path';
    const pW = getTile(state, tx - 1, ty)?.terrain === 'path';
    const pE = getTile(state, tx + 1, ty)?.terrain === 'path';
    const ns = pN || pS;
    const we = pW || pE;
    if (ns && !we) return { sx: 1, sy: 0, benchRot: 1 };
    if (we && !ns) return { sx: 0, sy: 1, benchRot: 0 };
    if ((pN && pE) || (pS && pW)) return { sx: 0.707, sy: 0.707, benchRot: (tileRot & 1) };
    if ((pN && pW) || (pS && pE)) return { sx: 0.707, sy: -0.707, benchRot: (tileRot & 1) };
    return (tileRot & 1) === 0 ? { sx: 0, sy: 1, benchRot: 0 } : { sx: 1, sy: 0, benchRot: 1 };
  };

  for (let ty = 0; ty < mh; ty++) {
    for (let tx = 0; tx < mw; tx++) {
      const tile = state.tiles[ty * mw + tx];
      const elev = getInterpolatedElevation(state, tx + 0.5, ty + 0.5);
      const pos = gridToScreen(tx + 0.5, ty + 0.5, elev, cam, w, h);
      if (pos.sx < -marginX * 2 || pos.sx > w + marginX * 2 || pos.sy < -marginY * 3 || pos.sy > h + marginY * 2) {
        continue;
      }
      if (tile.prop !== 'none') {
        const prop = tile.prop;
        const propRot = tile.rot ?? 0;
        const onPath = tile.terrain === 'path' && !prop.startsWith('bridge');
        const pinfo = PROP_INFO[prop];

        if (onPath && prop === 'bench') {
          const side = getPathSideAxis(tx, ty, propRot);
          const benchVar = (side.benchRot + mapRot) & 3;
          for (const sgn of [-1, 1] as const) {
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
          const side = getPathSideAxis(tx, ty, propRot);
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
  }

  for (const b of state.buildings) {
    const cx = b.x + b.size / 2;
    const cy = b.y + b.size / 2;
    const elev = getInterpolatedElevation(state, cx, cy);
    const pos = gridToScreen(cx, cy, elev, cam, w, h);
    const depth =
      Math.max(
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
    sortListCache.push({
      depth: getIsoDepth(hole.greenX + 0.5, hole.greenY + 0.5) + 0.05,
      draw: () => drawFlag(ctx, state, hole, gPos.sx, gPos.sy, zoom, mode, opts.timeSec),
    });

    const tElev = getInterpolatedElevation(state, hole.teeX + 0.5, hole.teeY + 0.5);
    const tPos = gridToScreen(hole.teeX + 0.5, hole.teeY + 0.5, tElev, cam, w, h);
    sortListCache.push({
      depth: getIsoDepth(hole.teeX + 0.5, hole.teeY + 0.5) - 0.05,
      draw: () => drawTeeMarkers(ctx, hole, tPos.sx, tPos.sy, zoom),
    });
  }

  for (const s of state.staff) {
    const elev = getInterpolatedElevation(state, s.x, s.y);
    const pos = gridToScreen(s.x, s.y, elev, cam, w, h);
    sortListCache.push({
      depth: getIsoDepth(s.x, s.y),
      draw: () => drawStaff(ctx, state, s, pos.sx, pos.sy, zoom),
    });
  }

  if (state.settings.showGuests !== false) {
    for (const g of state.golfers) {
      const elev = getInterpolatedElevation(state, g.x, g.y);
      const pos = gridToScreen(g.x, g.y, elev, cam, w, h);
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

  if (mode !== 'original') {
    // Subtle directional sunbeam glow from top-left + atmospheric vignette
    const sunG = ctx.createRadialGradient(w * 0.16, h * 0.12, 20, w * 0.24, h * 0.18, Math.max(w, h) * 0.65);
    sunG.addColorStop(0, tod > 0.72 ? 'rgba(255, 188, 118, 0.08)' : 'rgba(255, 246, 205, 0.065)');
    sunG.addColorStop(1, 'rgba(255, 246, 205, 0)');
    ctx.fillStyle = sunG;
    ctx.fillRect(0, 0, w, h);

    const vig = ctx.createRadialGradient(w * 0.5, h * 0.48, Math.min(w, h) * 0.36, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, 'rgba(5, 12, 9, 0.3)');
    ctx.fillStyle = vig;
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

  if (tile.terrain === 'water') {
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
        ctx.ellipse(cx, cy, width * 0.62, width * 0.34, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    drawRibbon('rgba(46, 38, 28, 0.55)', Math.max(4.5, 13.8 * zoom));
    drawRibbon('rgba(232, 220, 194, 0.32)', Math.max(3.6, 11.2 * zoom));
    drawRibbon(pathPat ?? biome.path[0], Math.max(3, 9.6 * zoom));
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
  const alongX = rot === 2;
  const len = 0.58;
  const hw = 0.27;
  const x0 = alongX ? cx - len : cx - hw;
  const x1 = alongX ? cx + len : cx + hw;
  const y0 = alongX ? cy - hw : cy - len;
  const y1 = alongX ? cy + hw : cy + len;

  const isStone = tile.prop === 'bridge';
  const isRope = tile.prop === 'bridge_rope';
  const isCovered = tile.prop === 'bridge_covered';
  const deckCol = isStone ? '#cfc2a8' : isRope ? '#a47742' : '#b9874f';
  const sideCol = isStone ? '#8b806e' : '#6b4524';
  const railCol = isStone ? '#dfd3ba' : '#d8b27b';

  const pt = (gx: number, gy: number, gz: number) => gridToScreen(gx, gy, gz, cam, w, h);
  const top = [pt(x0, y0, elev), pt(x1, y0, elev), pt(x1, y1, elev), pt(x0, y1, elev)];
  const bot = [pt(x0, y0, elev - 0.08), pt(x1, y0, elev - 0.08), pt(x1, y1, elev - 0.08), pt(x0, y1, elev - 0.08)];
  const shd = [pt(x0, y0, elev - 0.14), pt(x1, y0, elev - 0.14), pt(x1, y1, elev - 0.14), pt(x0, y1, elev - 0.14)];

  ctx.save();
  ctx.fillStyle = 'rgba(12, 26, 24, 0.24)';
  ctx.beginPath();
  ctx.moveTo(shd[0].sx, shd[0].sy);
  for (let i = 1; i < 4; i++) ctx.lineTo(shd[i].sx, shd[i].sy);
  ctx.closePath();
  ctx.fill();

  // Extruded isometric side skirts
  for (const [a, b, shade] of [
    [1, 2, isStone ? '#6e6454' : '#523318'],
    [2, 3, sideCol],
  ] as const) {
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.moveTo(top[a].sx, top[a].sy);
    ctx.lineTo(top[b].sx, top[b].sy);
    ctx.lineTo(bot[b].sx, bot[b].sy);
    ctx.lineTo(bot[a].sx, bot[a].sy);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = sideCol;
  ctx.beginPath();
  ctx.moveTo(top[0].sx, top[0].sy);
  for (let i = 1; i < 4; i++) ctx.lineTo(top[i].sx, top[i].sy);
  ctx.closePath();
  ctx.fill();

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

  ctx.strokeStyle = isStone ? 'rgba(110, 98, 82, 0.45)' : 'rgba(65, 38, 16, 0.58)';
  ctx.lineWidth = Math.max(1, 1.25 * zoom);
  const planks = isRope ? 9 : 7;
  for (let i = 1; i < planks; i++) {
    const f = i / planks;
    const pA = alongX ? pt(x0 + (x1 - x0) * f, y0 + 0.035, elev + 0.04) : pt(x0 + 0.035, y0 + (y1 - y0) * f, elev + 0.04);
    const pB = alongX ? pt(x0 + (x1 - x0) * f, y1 - 0.035, elev + 0.04) : pt(x1 - 0.035, y0 + (y1 - y0) * f, elev + 0.04);
    ctx.beginPath();
    ctx.moveTo(pA.sx, pA.sy);
    ctx.lineTo(pB.sx, pB.sy);
    ctx.stroke();
  }

  const postCol = isStone ? '#5c5243' : '#5b3a1e';
  const railZ = elev + (isStone ? 0.3 : 0.35);
  for (const f of [0, 0.5, 1]) {
    for (const side of [0, 1]) {
      const px = alongX ? x0 + (x1 - x0) * f : side ? x1 - 0.03 : x0 + 0.03;
      const py = alongX ? (side ? y1 - 0.03 : y0 + 0.03) : y0 + (y1 - y0) * f;
      const p0 = pt(px, py, elev);
      const p1 = pt(px, py, railZ);
      ctx.strokeStyle = postCol;
      ctx.lineWidth = Math.max(1.3, 2.0 * zoom);
      ctx.beginPath();
      ctx.moveTo(p0.sx, p0.sy);
      ctx.lineTo(p1.sx, p1.sy);
      ctx.stroke();
      if (isStone) {
        ctx.fillStyle = '#e8dec5';
        ctx.beginPath();
        ctx.arc(p1.sx, p1.sy, 1.9 * zoom, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  ctx.strokeStyle = railCol;
  ctx.lineWidth = Math.max(1.1, (isRope ? 1.3 : 1.7) * zoom);
  for (const side of [0, 1]) {
    const r0 = alongX ? pt(x0, side ? y1 - 0.03 : y0 + 0.03, railZ) : pt(side ? x1 - 0.03 : x0 + 0.03, y0, railZ);
    const rMid = alongX
      ? pt((x0 + x1) * 0.5, side ? y1 - 0.03 : y0 + 0.03, isRope ? railZ - 0.09 : railZ)
      : pt(side ? x1 - 0.03 : x0 + 0.03, (y0 + y1) * 0.5, isRope ? railZ - 0.09 : railZ);
    const r1 = alongX ? pt(x1, side ? y1 - 0.03 : y0 + 0.03, railZ) : pt(side ? x1 - 0.03 : x0 + 0.03, y1, railZ);
    ctx.beginPath();
    ctx.moveTo(r0.sx, r0.sy);
    if (isRope) {
      ctx.quadraticCurveTo(rMid.sx, rMid.sy, r1.sx, r1.sy);
    } else {
      ctx.lineTo(r1.sx, r1.sy);
    }
    ctx.stroke();
  }
  if (isCovered) {
    const wallTopZ = elev + 0.56;
    const ridgeZ = elev + 0.84;
    for (const side of [0, 1]) {
      const a = alongX ? pt(x0 + 0.04, side ? y1 - 0.03 : y0 + 0.03, elev + 0.03) : pt(side ? x1 - 0.03 : x0 + 0.03, y0 + 0.04, elev + 0.03);
      const b = alongX ? pt(x1 - 0.04, side ? y1 - 0.03 : y0 + 0.03, elev + 0.03) : pt(side ? x1 - 0.03 : x0 + 0.03, y1 - 0.04, elev + 0.03);
      const c = alongX ? pt(x1 - 0.04, side ? y1 - 0.03 : y0 + 0.03, wallTopZ) : pt(side ? x1 - 0.03 : x0 + 0.03, y1 - 0.04, wallTopZ);
      const d = alongX ? pt(x0 + 0.04, side ? y1 - 0.03 : y0 + 0.03, wallTopZ) : pt(side ? x1 - 0.03 : x0 + 0.03, y0 + 0.04, wallTopZ);
      ctx.fillStyle = side ? '#b3382e' : '#852820';
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.lineTo(c.sx, c.sy);
      ctx.lineTo(d.sx, d.sy);
      ctx.closePath();
      ctx.fill();
    }
    const rRidge0 = alongX ? pt(x0, cy, ridgeZ) : pt(cx, y0, ridgeZ);
    const rRidge1 = alongX ? pt(x1, cy, ridgeZ) : pt(cx, y1, ridgeZ);
    for (const [side, col] of [[0, '#544339'], [1, '#6b564a']] as const) {
      const e0 = alongX ? pt(x0, side ? y1 + 0.03 : y0 - 0.03, wallTopZ - 0.03) : pt(side ? x1 + 0.03 : x0 - 0.03, y0, wallTopZ - 0.03);
      const e1 = alongX ? pt(x1, side ? y1 + 0.03 : y0 - 0.03, wallTopZ - 0.03) : pt(side ? x1 + 0.03 : x0 - 0.03, y1, wallTopZ - 0.03);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(e0.sx, e0.sy);
      ctx.lineTo(e1.sx, e1.sy);
      ctx.lineTo(rRidge1.sx, rRidge1.sy);
      ctx.lineTo(rRidge0.sx, rRidge0.sy);
      ctx.closePath();
      ctx.fill();
    }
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
    ctx.save();
    ctx.translate(sx, hubY);
    ctx.rotate(timeSec * 1.1);
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.strokeStyle = '#5c3c24';
      ctx.lineWidth = 2.4 * zoom;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -30 * zoom);
      ctx.stroke();
      ctx.fillStyle = 'rgba(250, 244, 226, 0.92)';
      ctx.fillRect(1 * zoom, -29 * zoom, 7.2 * zoom, 21 * zoom);
      ctx.strokeStyle = '#8b6a46';
      ctx.lineWidth = 0.85 * zoom;
      ctx.strokeRect(1 * zoom, -29 * zoom, 7.2 * zoom, 21 * zoom);
      for (let r = 1; r <= 3; r++) {
        const ry = (-29 + r * 5.25) * zoom;
        ctx.beginPath();
        ctx.moveTo(1 * zoom, ry);
        ctx.lineTo(8.2 * zoom, ry);
        ctx.stroke();
      }
    }
    ctx.fillStyle = '#4a2f1b';
    ctx.beginPath();
    ctx.arc(0, 0, 3.1 * zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e6c253';
    ctx.beginPath();
    ctx.arc(0, 0, 1.5 * zoom, 0, Math.PI * 2);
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
    const wheelY = sy - 118 * scale;
    drawCasinoRouletteWheel(ctx, sx, wheelY, 22 * scale, timeSec * 0.75);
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
      cart_garage: 86,
      country_home: 92,
      proshop: 102,
      castle: 108,
      marina: 118,
      clubhouse: 146,
      casino: 152,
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
  ctx.fillStyle = '#f0efe8';
  ctx.beginPath();
  ctx.ellipse(sx, sy, 4.4 * zoom, 2.4 * zoom, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#18201b';
  ctx.beginPath();
  ctx.ellipse(sx, sy, 3.2 * zoom, 1.7 * zoom, 0, 0, Math.PI * 2);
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
  const windDirX = Math.cos(wAng) - Math.sin(wAng) >= 0 ? 1 : -1;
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
  ctx.ellipse(sx, sy, 15 * zoom, 7.6 * zoom, 0, 0, Math.PI * 2);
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
  const isSeated = g.state === 'resting' && g.stateTimer > 0;
  const isWalking =
    g.state === 'walking_to_ball' ||
    g.state === 'walking_to_tee' ||
    g.state === 'entering' ||
    g.state === 'leaving' ||
    g.state === 'visiting_amenity' ||
    (g.state === 'resting' && g.stateTimer <= 0);
  const isSwinging = g.state === 'swinging';
  const rotAng = g.facing + ((state.settings.mapRotation || 0) * Math.PI) / 2;
  const dir = Math.cos(rotAng) - Math.sin(rotAng) >= 0 ? 1 : -1;

  ctx.fillStyle = 'rgba(6, 16, 10, 0.34)';
  ctx.beginPath();
  ctx.ellipse(
    sx + 2 * zoom,
    sy + 2.2 * zoom,
    (g.hasCart && isWalking ? 15 : 7.2) * zoom,
    (g.hasCart && isWalking ? 6.8 : 3.2) * zoom,
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();

  const stride = isWalking ? Math.sin(g.animPhase * 9.5) * 3.8 * zoom : 0;
  const bob = isWalking ? Math.abs(Math.sin(g.animPhase * 9.5)) * 2 * zoom : 0;

  if (g.hasCart && isWalking) {
    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(dir, 1);

    for (const wx of [-8.5, 7.5]) {
      ctx.fillStyle = '#181c1a';
      ctx.beginPath();
      ctx.arc(wx * zoom, -2.5 * zoom, 3.2 * zoom, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d4d8d5';
      ctx.beginPath();
      ctx.arc(wx * zoom, -2.5 * zoom, 1.3 * zoom, 0, Math.PI * 2);
      ctx.fill();
    }

    const bodyG = ctx.createLinearGradient(0, -12 * zoom, 0, -3 * zoom);
    bodyG.addColorStop(0, '#fcfaf2');
    bodyG.addColorStop(1, '#d9d2be');
    ctx.fillStyle = bodyG;
    ctx.beginPath();
    ctx.roundRect(-13 * zoom, -11.5 * zoom, 26 * zoom, 9 * zoom, [3 * zoom, 5 * zoom, 2 * zoom, 2 * zoom]);
    ctx.fill();

    ctx.strokeStyle = '#245938';
    ctx.lineWidth = 1.6 * zoom;
    ctx.beginPath();
    ctx.moveTo(-12 * zoom, -7.5 * zoom);
    ctx.lineTo(12 * zoom, -7.5 * zoom);
    ctx.stroke();

    ctx.fillStyle = '#fff5b8';
    ctx.beginPath();
    ctx.ellipse(12.2 * zoom, -8.5 * zoom, 1.3 * zoom, 1.8 * zoom, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#a87d4f';
    ctx.fillRect(-5 * zoom, -13.5 * zoom, 8 * zoom, 3 * zoom);
    ctx.strokeStyle = '#252b27';
    ctx.lineWidth = 1.3 * zoom;
    ctx.beginPath();
    ctx.moveTo(7 * zoom, -11 * zoom);
    ctx.lineTo(5 * zoom, -16 * zoom);
    ctx.stroke();

    ctx.fillStyle = g.shirtColor;
    ctx.beginPath();
    ctx.roundRect(-13.5 * zoom, -17.5 * zoom, 4.5 * zoom, 8.5 * zoom, 1.5 * zoom);
    ctx.fill();
    ctx.strokeStyle = '#c8d0d6';
    ctx.lineWidth = 1 * zoom;
    ctx.beginPath();
    ctx.moveTo(-12.5 * zoom, -17.5 * zoom);
    ctx.lineTo(-14 * zoom, -20.5 * zoom);
    ctx.moveTo(-10.5 * zoom, -17.5 * zoom);
    ctx.lineTo(-11 * zoom, -20.8 * zoom);
    ctx.stroke();

    ctx.strokeStyle = '#333b36';
    ctx.lineWidth = 1.3 * zoom;
    ctx.beginPath();
    ctx.moveTo(-9 * zoom, -11 * zoom);
    ctx.lineTo(-9 * zoom, -21 * zoom);
    ctx.moveTo(8 * zoom, -11 * zoom);
    ctx.lineTo(10 * zoom, -21 * zoom);
    ctx.stroke();
    ctx.fillStyle = 'rgba(170, 222, 240, 0.32)';
    ctx.beginPath();
    ctx.moveTo(7.5 * zoom, -11.5 * zoom);
    ctx.lineTo(9.5 * zoom, -20.5 * zoom);
    ctx.lineTo(7.5 * zoom, -20.5 * zoom);
    ctx.lineTo(5.5 * zoom, -11.5 * zoom);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = g.shirtColor;
    ctx.beginPath();
    ctx.roundRect(-3.2 * zoom, -17.5 * zoom, 6.6 * zoom, 6.2 * zoom, 2 * zoom);
    ctx.fill();
    ctx.fillStyle = g.skinColor;
    ctx.beginPath();
    ctx.arc(0.5 * zoom, -19.5 * zoom, 2.8 * zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = g.hatColor;
    ctx.beginPath();
    ctx.arc(0.5 * zoom, -20.3 * zoom, 2.9 * zoom, Math.PI, 0);
    ctx.fill();

    const roofG = ctx.createLinearGradient(0, -23.5 * zoom, 0, -20 * zoom);
    roofG.addColorStop(0, '#367d4f');
    roofG.addColorStop(1, '#1d4d2e');
    ctx.fillStyle = roofG;
    ctx.beginPath();
    ctx.roundRect(-12 * zoom, -23 * zoom, 24 * zoom, 3.4 * zoom, 1.8 * zoom);
    ctx.fill();

    ctx.restore();
  } else {
    const gy = sy + (isSeated ? 2.8 * zoom : -bob);
    ctx.save();
    ctx.translate(sx, gy);
    ctx.scale(dir, 1);

    ctx.save();
    ctx.translate(-3.5 * zoom, -12.5 * zoom);
    ctx.rotate(-0.24);
    ctx.fillStyle = '#25332b';
    ctx.beginPath();
    ctx.roundRect(-2.4 * zoom, -4.5 * zoom, 4.6 * zoom, 11 * zoom, 1.6 * zoom);
    ctx.fill();
    ctx.fillStyle = '#f0cf6b';
    ctx.fillRect(-2.2 * zoom, -1.5 * zoom, 4.2 * zoom, 1.4 * zoom);
    ctx.strokeStyle = '#d4dce0';
    ctx.lineWidth = 0.9 * zoom;
    ctx.beginPath();
    ctx.moveTo(-1.2 * zoom, -4.5 * zoom);
    ctx.lineTo(-2.2 * zoom, -8.5 * zoom);
    ctx.moveTo(0.8 * zoom, -4.5 * zoom);
    ctx.lineTo(1.2 * zoom, -8.8 * zoom);
    ctx.stroke();
    ctx.fillStyle = '#1b1f24';
    ctx.beginPath();
    ctx.arc(-2.2 * zoom, -8.8 * zoom, 1.4 * zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const drawLeg = (hipX: number, footX: number) => {
      ctx.lineWidth = 2.6 * zoom;
      ctx.lineCap = 'round';
      ctx.strokeStyle = g.pantsColor;
      ctx.beginPath();
      ctx.moveTo(hipX, -9.2 * zoom);
      ctx.lineTo((hipX + footX) * 0.5 + 0.6 * zoom, -4.6 * zoom);
      ctx.lineTo(footX, -1.2 * zoom);
      ctx.stroke();
      ctx.fillStyle = '#f8f8f5';
      ctx.beginPath();
      ctx.ellipse(footX + 0.8 * zoom, -0.7 * zoom, 2.2 * zoom, 1.2 * zoom, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#222';
      ctx.fillRect(footX - 1.2 * zoom, 0, 4 * zoom, 0.7 * zoom);
    };
    drawLeg(-1.6 * zoom, (isSeated ? 1.8 : -1.8) * zoom - stride * 0.65);
    drawLeg(1.6 * zoom, (isSeated ? 4.4 : 1.8) * zoom + stride * 0.65);

    ctx.fillStyle = '#2c231b';
    ctx.fillRect(-3.6 * zoom, -10.2 * zoom, 7.2 * zoom, 1.4 * zoom);

    ctx.fillStyle = g.shirtColor;
    ctx.beginPath();
    ctx.roundRect(-4.3 * zoom, -18.2 * zoom, 8.6 * zoom, 8.5 * zoom, [3 * zoom, 3 * zoom, 1.4 * zoom, 1.4 * zoom]);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath();
    ctx.roundRect(-4.3 * zoom, -18.2 * zoom, 3 * zoom, 8.5 * zoom, [3 * zoom, 0, 0, 1.4 * zoom]);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(-1.4 * zoom, -18.1 * zoom);
    ctx.lineTo(0.8 * zoom, -16.1 * zoom);
    ctx.lineTo(2.4 * zoom, -18.1 * zoom);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = g.skinColor;
    ctx.beginPath();
    ctx.arc(0.3 * zoom, -21.6 * zoom, 3.5 * zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = g.hatColor;
    ctx.beginPath();
    ctx.arc(0.2 * zoom, -22.5 * zoom, 3.6 * zoom, Math.PI * 0.95, Math.PI * 0.05);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(2.6 * zoom, -22.2 * zoom, 2.8 * zoom, 0.9 * zoom, 0.08, 0, Math.PI * 2);
    ctx.fill();

    const shX = 2.4 * zoom;
    const shY = -16.2 * zoom;
    if (isSwinging) {
      const sw = Math.sin(g.animPhase * 12);
      const ang = -Math.PI * 0.72 + sw * 1.55;
      const handX = shX + Math.cos(ang) * 5.2 * zoom;
      const handY = shY + Math.sin(ang) * 5.2 * zoom;
      const clubX = handX + Math.cos(ang) * 12.5 * zoom;
      const clubY = handY + Math.sin(ang) * 12.5 * zoom;

      ctx.strokeStyle = 'rgba(255, 244, 158, 0.52)';
      ctx.lineWidth = 3.2 * zoom;
      ctx.beginPath();
      ctx.arc(shX, shY, 15.5 * zoom, Math.min(ang - 0.7, ang), Math.max(ang - 0.7, ang));
      ctx.stroke();

      ctx.strokeStyle = g.skinColor;
      ctx.lineWidth = 2.1 * zoom;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(shX, shY);
      ctx.lineTo(handX, handY);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(handX, handY, 1.3 * zoom, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#e8eef2';
      ctx.lineWidth = Math.max(1.2, 1.6 * zoom);
      ctx.beginPath();
      ctx.moveTo(handX, handY);
      ctx.lineTo(clubX, clubY);
      ctx.stroke();
      ctx.fillStyle = '#252b30';
      ctx.beginPath();
      ctx.ellipse(clubX, clubY, 2.2 * zoom, 1.2 * zoom, ang, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const swing = isWalking ? -stride * 0.5 : 0;
      const handX = shX + 1.8 * zoom + swing;
      const handY = shY + 5.8 * zoom;
      ctx.strokeStyle = g.skinColor;
      ctx.lineWidth = 2 * zoom;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(shX, shY);
      ctx.lineTo(handX, handY);
      ctx.stroke();
      ctx.strokeStyle = '#dde5eb';
      ctx.lineWidth = Math.max(1.1, 1.4 * zoom);
      ctx.beginPath();
      ctx.moveTo(handX, handY);
      ctx.lineTo(handX + 4.8 * zoom, -1.2 * zoom);
      ctx.stroke();
    }

    if (mode === 'original') {
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 0.85;
      ctx.strokeRect(-4.3 * zoom, -18.2 * zoom, 8.6 * zoom, 18.2 * zoom);
    }

    ctx.restore();
  }

  const bubbleYBase = sy - bob;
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
    const by = bubbleYBase - 46 * zoom;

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
  const dir = Math.cos(facingAng) - Math.sin(facingAng) >= 0 ? 1 : -1;
  const phase = (s.animPhase || 0) * 6.5;
  const stride = moving ? Math.sin(phase) * 3.8 * zoom : 0;
  const bob = moving ? Math.abs(Math.sin(phase)) * 1.9 * zoom : 0;

  ctx.save();
  ctx.translate(sx, sy);

  ctx.fillStyle = 'rgba(6, 16, 10, 0.34)';
  ctx.beginPath();
  ctx.ellipse(
    2 * zoom,
    2 * zoom,
    (s.role === 'drinkcart' ? 15 : s.role === 'groundskeeper' ? 11.5 : 7) * zoom,
    (s.role === 'drinkcart' ? 6.5 : 4.2) * zoom,
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();

  ctx.scale(dir, 1);

  if (s.role === 'drinkcart') {
    const bounce = moving ? Math.sin(phase * 2) * 0.9 * zoom : 0;
    const wheelAng = s.animPhase * 12;
    for (const wx of [-8, 7.5]) {
      ctx.fillStyle = '#181c1a';
      ctx.beginPath();
      ctx.arc(wx * zoom, -2.5 * zoom, 3.1 * zoom, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#d4dad6';
      ctx.lineWidth = 1.1 * zoom;
      ctx.beginPath();
      ctx.moveTo(wx * zoom + Math.cos(wheelAng) * 1.9 * zoom, -2.5 * zoom + Math.sin(wheelAng) * 1.9 * zoom);
      ctx.lineTo(wx * zoom - Math.cos(wheelAng) * 1.9 * zoom, -2.5 * zoom - Math.sin(wheelAng) * 1.9 * zoom);
      ctx.stroke();
    }
    ctx.translate(0, -bounce);

    const bodyG = ctx.createLinearGradient(0, -12 * zoom, 0, -3 * zoom);
    bodyG.addColorStop(0, '#fffdf5');
    bodyG.addColorStop(1, '#dfd6be');
    ctx.fillStyle = bodyG;
    ctx.beginPath();
    ctx.roundRect(-12.5 * zoom, -11.5 * zoom, 25 * zoom, 9 * zoom, [3 * zoom, 5 * zoom, 2 * zoom, 2 * zoom]);
    ctx.fill();
    ctx.fillStyle = '#d93838';
    ctx.fillRect(-12 * zoom, -7.8 * zoom, 24 * zoom, 1.8 * zoom);

    ctx.fillStyle = '#bcccd6';
    ctx.beginPath();
    ctx.roundRect(-11.5 * zoom, -16.5 * zoom, 10 * zoom, 5.5 * zoom, 1.5 * zoom);
    ctx.fill();
    ctx.fillStyle = '#ff9f43';
    ctx.fillRect(-10 * zoom, -18.5 * zoom, 2 * zoom, 2.5 * zoom);
    ctx.fillStyle = '#4cd97b';
    ctx.fillRect(-7.2 * zoom, -18.8 * zoom, 2 * zoom, 2.8 * zoom);
    ctx.fillStyle = '#4ea8de';
    ctx.fillRect(-4.5 * zoom, -18.3 * zoom, 2 * zoom, 2.3 * zoom);

    ctx.fillStyle = '#e88b2c';
    ctx.beginPath();
    ctx.roundRect(0.2 * zoom, -17.5 * zoom, 6.8 * zoom, 6.8 * zoom, 2.2 * zoom);
    ctx.fill();
    ctx.fillStyle = '#f5cfa8';
    ctx.beginPath();
    ctx.arc(3.6 * zoom, -20 * zoom, 2.9 * zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#d93838';
    ctx.beginPath();
    ctx.arc(3.6 * zoom, -20.8 * zoom, 3 * zoom, Math.PI, 0);
    ctx.fill();

    ctx.strokeStyle = '#3c4540';
    ctx.lineWidth = 1.2 * zoom;
    ctx.beginPath();
    ctx.moveTo(-10 * zoom, -11 * zoom);
    ctx.lineTo(-10 * zoom, -23 * zoom);
    ctx.moveTo(9 * zoom, -11 * zoom);
    ctx.lineTo(10 * zoom, -23 * zoom);
    ctx.stroke();

    const sway = Math.sin(phase * 0.6) * 0.5 * zoom;
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#d93838' : '#ffffff';
      ctx.fillRect((-12.5 + i * 4.2) * zoom, -25.5 * zoom + sway * 0.3, 4.25 * zoom, 3.4 * zoom);
    }
  } else if (s.role === 'groundskeeper') {
    const gy = -bob;
    const drawLeg = (hx: number, fx: number, dark: boolean) => {
      ctx.strokeStyle = dark ? '#243a5c' : '#355380';
      ctx.lineWidth = 2.6 * zoom;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(hx - 2 * zoom, gy - 8.5 * zoom);
      ctx.lineTo((hx + fx) * 0.5 - 1 * zoom, gy - 4.2 * zoom);
      ctx.lineTo(fx - 2 * zoom, gy - 1 * zoom);
      ctx.stroke();
      ctx.fillStyle = '#4a321d';
      ctx.beginPath();
      ctx.ellipse(fx - 1.2 * zoom, gy - 0.5 * zoom, 2.2 * zoom, 1.2 * zoom, 0, 0, Math.PI * 2);
      ctx.fill();
    };
    drawLeg(-1.5 * zoom, -1.6 * zoom - stride * 0.65, true);
    drawLeg(1.4 * zoom, 1.5 * zoom + stride * 0.65, false);

    ctx.fillStyle = '#2d7a47';
    ctx.beginPath();
    ctx.roundRect(-5.8 * zoom, gy - 16.5 * zoom, 8.2 * zoom, 8.5 * zoom, 2.4 * zoom);
    ctx.fill();
    ctx.fillStyle = '#355380';
    ctx.fillRect(-4.6 * zoom, gy - 15.5 * zoom, 1.6 * zoom, 7.2 * zoom);
    ctx.fillRect(-1.4 * zoom, gy - 15.5 * zoom, 1.6 * zoom, 7.2 * zoom);

    ctx.fillStyle = '#f2c6a0';
    ctx.beginPath();
    ctx.arc(-1.4 * zoom, gy - 19.8 * zoom, 3.3 * zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1f5e34';
    ctx.beginPath();
    ctx.arc(-1.4 * zoom, gy - 20.6 * zoom, 3.4 * zoom, Math.PI, 0);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(1.1 * zoom, gy - 20.4 * zoom, 2.4 * zoom, 0.8 * zoom, 0.08, 0, Math.PI * 2);
    ctx.fill();

    const vib = moving ? Math.sin(phase * 3.5) * 0.5 * zoom : 0;
    const hx = 3.2 * zoom;
    const hy = gy - 11.5 * zoom + vib;
    ctx.strokeStyle = '#f2c6a0';
    ctx.lineWidth = 2 * zoom;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0.2 * zoom, gy - 14.5 * zoom);
    ctx.lineTo(hx, hy);
    ctx.stroke();

    ctx.strokeStyle = '#cfd8de';
    ctx.lineWidth = 1.5 * zoom;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(9.5 * zoom, -3.5 * zoom + vib * 0.5);
    ctx.stroke();
    ctx.fillStyle = '#252b28';
    ctx.beginPath();
    ctx.roundRect(4.2 * zoom, -7.8 * zoom + vib * 0.4, 4.6 * zoom, 3.8 * zoom, 1.2 * zoom);
    ctx.fill();
    ctx.fillStyle = '#cf342b';
    ctx.beginPath();
    ctx.roundRect(7.5 * zoom, -5.2 * zoom + vib * 0.4, 8.2 * zoom, 3.8 * zoom, 1.4 * zoom);
    ctx.fill();
    ctx.fillStyle = '#1a1f1c';
    ctx.beginPath();
    ctx.arc(8.6 * zoom, -1.6 * zoom, 1.8 * zoom, 0, Math.PI * 2);
    ctx.arc(14.5 * zoom, -1.6 * zoom, 1.8 * zoom, 0, Math.PI * 2);
    ctx.fill();

    if (moving) {
      ctx.fillStyle = '#7ef28d';
      for (let i = 0; i < 4; i++) {
        const ft = (s.animPhase * 4.5 + i * 0.25) % 1;
        const cx = (7.2 - ft * 6.5) * zoom;
        const cy = (-3.2 - Math.sin(ft * Math.PI) * 4.2) * zoom;
        ctx.globalAlpha = 1 - ft;
        ctx.fillRect(cx, cy, 1.5 * zoom, 1.5 * zoom);
      }
      ctx.globalAlpha = 1;
    }
  } else if (s.role === 'caddy') {
    const gy = -bob;
    const drawLeg = (hx: number, fx: number, dark: boolean) => {
      ctx.strokeStyle = dark ? '#bfb69b' : '#ded6be';
      ctx.lineWidth = 2.6 * zoom;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(hx, gy - 9 * zoom);
      ctx.lineTo((hx + fx) * 0.5 + 0.5 * zoom, gy - 4.4 * zoom);
      ctx.lineTo(fx, gy - 1 * zoom);
      ctx.stroke();
      ctx.fillStyle = '#2b332d';
      ctx.beginPath();
      ctx.ellipse(fx + 0.8 * zoom, gy - 0.5 * zoom, 2.2 * zoom, 1.1 * zoom, 0, 0, Math.PI * 2);
      ctx.fill();
    };
    drawLeg(-1.6 * zoom, -1.6 * zoom - stride * 0.65, true);
    drawLeg(1.6 * zoom, 1.6 * zoom + stride * 0.65, false);

    ctx.fillStyle = '#f2efe4';
    ctx.beginPath();
    ctx.roundRect(-4.2 * zoom, gy - 17.5 * zoom, 8.4 * zoom, 8.8 * zoom, 2.5 * zoom);
    ctx.fill();
    ctx.fillStyle = '#246b3e';
    ctx.fillRect(-3.6 * zoom, gy - 16 * zoom, 7.2 * zoom, 5.2 * zoom);

    ctx.strokeStyle = '#7d4b24';
    ctx.lineWidth = 3.4 * zoom;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-4.8 * zoom, gy - 9 * zoom);
    ctx.lineTo(-1.8 * zoom, gy - 20.5 * zoom);
    ctx.stroke();
    ctx.strokeStyle = '#d4dde0';
    ctx.lineWidth = 1.2 * zoom;
    ctx.beginPath();
    ctx.moveTo(-1.8 * zoom, gy - 20.5 * zoom);
    ctx.lineTo(-0.5 * zoom, gy - 23.2 * zoom);
    ctx.moveTo(-2.4 * zoom, gy - 20.5 * zoom);
    ctx.lineTo(-3.2 * zoom, gy - 23.5 * zoom);
    ctx.stroke();

    ctx.fillStyle = '#f5cfa8';
    ctx.beginPath();
    ctx.arc(0.4 * zoom, gy - 20.8 * zoom, 3.3 * zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#246b3e';
    ctx.beginPath();
    ctx.arc(0.4 * zoom, gy - 21.6 * zoom, 3.4 * zoom, Math.PI, 0);
    ctx.fill();
  } else {
    const gy = -bob;
    const drawLeg = (hx: number, fx: number, dark: boolean) => {
      ctx.strokeStyle = dark ? '#bfb69b' : '#ded6be';
      ctx.lineWidth = 2.6 * zoom;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(hx, gy - 9 * zoom);
      ctx.lineTo((hx + fx) * 0.5 + 0.5 * zoom, gy - 4.4 * zoom);
      ctx.lineTo(fx, gy - 1 * zoom);
      ctx.stroke();
      ctx.fillStyle = '#241c15';
      ctx.beginPath();
      ctx.ellipse(fx + 0.8 * zoom, gy - 0.5 * zoom, 2.2 * zoom, 1.1 * zoom, 0, 0, Math.PI * 2);
      ctx.fill();
    };
    drawLeg(-1.6 * zoom, -1.6 * zoom - stride * 0.65, true);
    drawLeg(1.6 * zoom, 1.6 * zoom + stride * 0.65, false);

    ctx.fillStyle = '#1f3e78';
    ctx.beginPath();
    ctx.roundRect(-4.2 * zoom, gy - 17.5 * zoom, 8.4 * zoom, 8.8 * zoom, 2.5 * zoom);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(-1.2 * zoom, gy - 17.4 * zoom);
    ctx.lineTo(0.8 * zoom, gy - 14.5 * zoom);
    ctx.lineTo(2.4 * zoom, gy - 17.4 * zoom);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f2d16b';
    ctx.beginPath();
    ctx.arc(0.8 * zoom, gy - 12.2 * zoom, 0.8 * zoom, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f5cfa8';
    ctx.beginPath();
    ctx.arc(0.3 * zoom, gy - 20.8 * zoom, 3.4 * zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0.3 * zoom, gy - 21.6 * zoom, 3.5 * zoom, Math.PI, 0);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(2.7 * zoom, gy - 21.4 * zoom, 2.6 * zoom, 0.85 * zoom, 0.08, 0, Math.PI * 2);
    ctx.fill();

    const swing = moving ? -stride * 0.45 : 0;
    const hx = 3.2 * zoom + swing;
    const hy = gy - 11 * zoom;
    ctx.strokeStyle = '#1f3e78';
    ctx.lineWidth = 2 * zoom;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(2.4 * zoom, gy - 15.5 * zoom);
    ctx.lineTo(hx, hy);
    ctx.stroke();

    ctx.fillStyle = '#c99352';
    ctx.fillRect(hx - 0.5 * zoom, hy - 1.5 * zoom, 3.2 * zoom, 4 * zoom);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(hx, hy - 0.8 * zoom, 2.2 * zoom, 2.6 * zoom);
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
  const groundE = getInterpolatedElevation(state, ball.x, ball.y);
  const gPos = gridToScreen(ball.x, ball.y, groundE, cam, w, h);
  const bPos = gridToScreen(ball.x, ball.y, groundE + ball.z * 2.2, cam, w, h);

  if (ball.trail.length > 1) {
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 1; i < ball.trail.length; i++) {
      const p0 = ball.trail[i - 1];
      const p1 = ball.trail[i];
      const e0 = getInterpolatedElevation(state, p0.x, p0.y);
      const e1 = getInterpolatedElevation(state, p1.x, p1.y);
      const s0 = gridToScreen(p0.x, p0.y, e0 + p0.z * 2.2, cam, w, h);
      const s1 = gridToScreen(p1.x, p1.y, e1 + p1.z * 2.2, cam, w, h);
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
  ctx.ellipse(gPos.sx, gPos.sy, 3.2 * cam.zoom, 1.7 * cam.zoom, 0, 0, Math.PI * 2);
  ctx.fill();

  const r = Math.max(2.6, (ball.isPlayerBall ? 4.2 : 3.0) * cam.zoom);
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
    const elev = getInterpolatedElevation(state, s.x, s.y);
    const pos = gridToScreen(s.x, s.y, elev, cam, w, h);
    const r = Math.max(12, 17 * cam.zoom);
    ctx.beginPath();
    ctx.ellipse(pos.sx, pos.sy, r, r * 0.48, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (typeof s.patrolX === 'number' && typeof s.patrolY === 'number') {
      const zElev = getInterpolatedElevation(state, s.patrolX, s.patrolY);
      const zPos = gridToScreen(s.patrolX, s.patrolY, zElev, cam, w, h);
      const rad = (s.patrolRadius ?? 7) * 32 * cam.zoom;
      ctx.strokeStyle = '#6ce89c';
      ctx.fillStyle = 'rgba(70, 220, 126, 0.1)';
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.ellipse(zPos.sx, zPos.sy, rad, rad * 0.5, 0, 0, Math.PI * 2);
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

function drawPlayModeOverlay(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  cam: CameraState,
  w: number,
  h: number,
  timeSec: number
): void {
  const pm = state.playMode;
  const club = CLUBS[pm.selectedClubIndex];
  const ballE = getInterpolatedElevation(state, pm.ballX, pm.ballY);
  const aimE = getInterpolatedElevation(state, pm.aimX, pm.aimY);
  const bPos = gridToScreen(pm.ballX, pm.ballY, ballE, cam, w, h);
  const aPos = gridToScreen(pm.aimX, pm.aimY, aimE, cam, w, h);

  if (pm.phase !== 'ball_in_motion') {
    const zoom = cam.zoom;
    const dir = aPos.sx >= bPos.sx ? 1 : -1;
    const px = bPos.sx - dir * 10 * zoom;
    const py = bPos.sy - 2 * zoom;

    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
    ctx.beginPath();
    ctx.ellipse(px, py + 2 * zoom, 8 * zoom, 3.6 * zoom, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(px, py);
    ctx.scale(dir, 1);

    ctx.fillStyle = '#dcd4bd';
    ctx.fillRect(-3.4 * zoom, -10.5 * zoom, 2.8 * zoom, 10 * zoom);
    ctx.fillRect(0.8 * zoom, -10.5 * zoom, 2.8 * zoom, 10 * zoom);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-3.8 * zoom, -1.2 * zoom, 3.6 * zoom, 1.8 * zoom);
    ctx.fillRect(0.6 * zoom, -1.2 * zoom, 3.6 * zoom, 1.8 * zoom);

    ctx.fillStyle = '#1b6e3f';
    ctx.beginPath();
    ctx.roundRect(-4.6 * zoom, -19.5 * zoom, 9.2 * zoom, 9.4 * zoom, 2.5 * zoom);
    ctx.fill();
    ctx.fillStyle = '#f0cf6b';
    ctx.fillRect(-2 * zoom, -19.5 * zoom, 4 * zoom, 1.8 * zoom);

    ctx.fillStyle = '#f2c8a2';
    ctx.beginPath();
    ctx.arc(0.4 * zoom, -23 * zoom, 3.8 * zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0.4 * zoom, -23.8 * zoom, 3.9 * zoom, Math.PI, 0);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(3 * zoom, -23.6 * zoom, 3.2 * zoom, 1 * zoom, 0.08, 0, Math.PI * 2);
    ctx.fill();

    const clubAng =
      pm.phase === 'swing_power'
        ? 0.55 - pm.swingMeter * 2.4
        : pm.phase === 'swing_accuracy'
        ? -1.85 + (1 - Math.abs(pm.swingMeter - 0.5) * 2) * 2.5
        : 0.55;
    const shX = 2.6 * zoom;
    const shY = -17 * zoom;
    const handX = shX + Math.cos(clubAng) * 5.8 * zoom;
    const handY = shY + Math.sin(clubAng) * 5.8 * zoom;
    const headX = handX + Math.cos(clubAng) * 14 * zoom;
    const headY = handY + Math.sin(clubAng) * 14 * zoom;
    ctx.strokeStyle = '#f2c8a2';
    ctx.lineWidth = 2.2 * zoom;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(shX, shY);
    ctx.lineTo(handX, handY);
    ctx.stroke();
    ctx.strokeStyle = '#e8eef2';
    ctx.lineWidth = Math.max(1.4, 1.8 * zoom);
    ctx.beginPath();
    ctx.moveTo(handX, handY);
    ctx.lineTo(headX, headY);
    ctx.stroke();
    ctx.fillStyle = '#20262b';
    ctx.beginPath();
    ctx.ellipse(headX, headY, 2.5 * zoom, 1.3 * zoom, clubAng, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#ffbe0b';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(bPos.sx, bPos.sy, Math.max(4.5, 5.2 * cam.zoom), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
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
        const sp = gridToScreen(wx, wy, ge + wz * 1.5, cam, w, h);
        if (i === 0) ctx.moveTo(sp.sx, sp.sy);
        else ctx.lineTo(sp.sx, sp.sy);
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
      ctx.ellipse(cPos.sx, cPos.sy, 4.5 * cam.zoom, 2.3 * cam.zoom, 0, 0, Math.PI * 2);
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
    ctx.save();
    ctx.fillStyle = 'rgba(255, 217, 74, 0.18)';
    ctx.strokeStyle = 'rgba(255, 226, 98, 0.95)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(aPos.sx, aPos.sy, spreadRad * 26 * cam.zoom * pulse, spreadRad * 13 * cam.zoom * pulse, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(aPos.sx, aPos.sy, spreadRad * 13 * cam.zoom, spreadRad * 6.5 * cam.zoom, 0, 0, Math.PI * 2);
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
  const ix = gx - gy;
  const iy = (gx + gy) * 0.5;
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
    if (prop.startsWith('bridge')) {
      const baseTile = getTile(state, hoverTile.x, hoverTile.y)!;
      ctx.save();
      ctx.globalAlpha = ok ? 0.8 : 0.44;
      drawIsoBridge(
        ctx,
        state,
        { ...baseTile, prop, rot: state.buildingRotation & 3, variant: state.buildingRotation & 3 },
        cam,
        w,
        h,
        cam.zoom,
        true
      );
      ctx.restore();
      return;
    }
    const elev = getInterpolatedElevation(state, hoverTile.x + 0.5, hoverTile.y + 0.5);
    const pos = gridToScreen(hoverTile.x + 0.5, hoverTile.y + 0.5, elev, cam, w, h);
    const pinfo = PROP_INFO[prop];
    const rot = (state.buildingRotation + (state.settings?.mapRotation || 0)) & 3;
    const sp = proceduralSprites.getModernPropSprite(prop, rot);
    const scale = (pinfo.isLandmark ? 0.56 : 0.48) * cam.zoom;
    const dw = sp.width * scale;
    const dh = sp.height * scale;
    ctx.save();
    ctx.globalAlpha = ok ? 0.78 : 0.4;
    ctx.drawImage(sp, pos.sx - dw / 2, pos.sy + 1.5 * cam.zoom - PROP_ANCHOR_Y * scale, dw, dh);
    ctx.restore();
    return;
  }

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
  ctx.clearRect(0, 0, w, h);

  const mapRot = (state.settings.mapRotation || 0) % 4;
  if (mapRot) {
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate((mapRot * Math.PI) / 2);
    ctx.translate(-w / 2, -h / 2);
  }

  for (let y = 0; y < state.mapHeight; y++) {
    for (let x = 0; x < state.mapWidth; x++) {
      const t = state.tiles[y * state.mapWidth + x];
      ctx.fillStyle = t.buildingId ? '#f0cf6b' : biome[t.terrain][0];
      ctx.fillRect(x * cw, y * ch, cw + 0.5, ch + 0.5);
      if (t.elevation > 1 && t.terrain !== 'water') {
        ctx.fillStyle = `rgba(255, 255, 225, ${Math.min(0.24, (t.elevation - 1) * 0.05)})`;
        ctx.fillRect(x * cw, y * ch, cw + 0.5, ch + 0.5);
      }
      if (!t.owned) {
        ctx.fillStyle = 'rgba(0,0,0,0.44)';
        ctx.fillRect(x * cw, y * ch, cw + 0.5, ch + 0.5);
      }
    }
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

  const center = screenToGrid(viewportW / 2, viewportH / 2, cam, viewportW, viewportH);
  const cx = Math.max(0, Math.min(state.mapWidth, center.gx)) * cw;
  const cy = Math.max(0, Math.min(state.mapHeight, center.gy)) * ch;
  const box = Math.max(10, 22 / cam.zoom);
  ctx.strokeStyle = '#ffe57f';
  ctx.lineWidth = 1.4;
  ctx.strokeRect(cx - box, cy - box, box * 2, box * 2);

  if (mapRot) ctx.restore();
}
