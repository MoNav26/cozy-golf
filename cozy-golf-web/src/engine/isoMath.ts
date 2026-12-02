import type { CameraState, CameraViewMode, GameState } from '../types';
import { getTile } from './mapEngine';

export const TILE_W = 64;
export const TILE_H = 32;
export const TOPDOWN_TILE = 44;
export const ELEV_STEP = 11;

let activeMapRotation: 0 | 1 | 2 | 3 = 0;
let activeMapWidth = 44;
let activeMapHeight = 44;
let activeCameraView: CameraViewMode = 'iso';

export function syncIsoView(state: Pick<GameState, 'mapWidth' | 'mapHeight' | 'settings'>): void {
  activeMapRotation = ((state.settings?.mapRotation ?? 0) % 4) as 0 | 1 | 2 | 3;
  activeMapWidth = state.mapWidth;
  activeMapHeight = state.mapHeight;
  activeCameraView = state.settings?.cameraView === 'topdown' ? 'topdown' : 'iso';
}

export function getActiveMapRotation(): 0 | 1 | 2 | 3 {
  return activeMapRotation;
}

export function getActiveCameraView(): CameraViewMode {
  return activeCameraView;
}

export function isTopDownView(): boolean {
  return activeCameraView === 'topdown';
}

export function rotateGridForView(gx: number, gy: number): [number, number] {
  const rot = activeMapRotation;
  if (!rot) return [gx, gy];
  const cx = activeMapWidth / 2;
  const cy = activeMapHeight / 2;
  const dx = gx - cx;
  const dy = gy - cy;
  if (rot === 1) return [cx - dy, cy + dx];
  if (rot === 2) return [cx - dx, cy - dy];
  return [cx + dy, cy - dx];
}

export function unrotateGridFromView(vx: number, vy: number): [number, number] {
  const rot = activeMapRotation;
  if (!rot) return [vx, vy];
  const cx = activeMapWidth / 2;
  const cy = activeMapHeight / 2;
  if (rot === 1) return [cx + (vy - cy), cy + (cx - vx)];
  if (rot === 2) return [2 * cx - vx, 2 * cy - vy];
  return [cx + cy - vy, cy + vx - cx];
}

export function getCornerElevation(state: GameState, vx: number, vy: number): number {
  let sum = 0;
  let count = 0;
  for (let dy = -1; dy <= 0; dy++) {
    for (let dx = -1; dx <= 0; dx++) {
      const t = getTile(state, vx + dx, vy + dy);
      if (t) {
        if (t.terrain === 'water') {
          return 0.15;
        }
        sum += t.elevation;
        count++;
      }
    }
  }
  return count > 0 ? sum / count : 1;
}

export function getInterpolatedElevation(state: GameState, gx: number, gy: number): number {
  const ix = Math.max(0, Math.min(state.mapWidth - 1, Math.floor(gx)));
  const iy = Math.max(0, Math.min(state.mapHeight - 1, Math.floor(gy)));
  const fx = Math.max(0, Math.min(1, gx - ix));
  const fy = Math.max(0, Math.min(1, gy - iy));

  const h00 = getCornerElevation(state, ix, iy);
  const h10 = getCornerElevation(state, ix + 1, iy);
  const h01 = getCornerElevation(state, ix, iy + 1);
  const h11 = getCornerElevation(state, ix + 1, iy + 1);

  const top = h00 * (1 - fx) + h10 * fx;
  const bot = h01 * (1 - fx) + h11 * fx;
  return top * (1 - fy) + bot * fy;
}

export function gridToWorld(gx: number, gy: number, elev = 0): { wx: number; wy: number } {
  const [rx, ry] = rotateGridForView(gx, gy);
  if (activeCameraView === 'topdown') {
    return {
      wx: (rx - activeMapWidth / 2) * TOPDOWN_TILE,
      wy: (ry - activeMapHeight / 2) * TOPDOWN_TILE,
    };
  }
  return {
    wx: (rx - ry) * (TILE_W / 2),
    wy: (rx + ry) * (TILE_H / 2) - elev * ELEV_STEP,
  };
}

export function gridToScreen(
  gx: number,
  gy: number,
  elev: number,
  cam: CameraState,
  canvasW: number,
  canvasH: number
): { sx: number; sy: number } {
  const { wx, wy } = gridToWorld(gx, gy, elev);
  return {
    sx: (wx - cam.x) * cam.zoom + canvasW / 2,
    sy: (wy - cam.y) * cam.zoom + canvasH / 2,
  };
}

/**
 * Elevation-aware screen-to-grid picking, respecting active 4-way map rotation and camera view mode.
 */
export function screenToGrid(
  sx: number,
  sy: number,
  cam: CameraState,
  canvasW: number,
  canvasH: number,
  state?: GameState
): { gx: number; gy: number; tileX: number; tileY: number } {
  if (state) syncIsoView(state);
  const worldX = (sx - canvasW / 2) / cam.zoom + cam.x;
  const worldY = (sy - canvasH / 2) / cam.zoom + cam.y;

  if (activeCameraView === 'topdown') {
    const vx = worldX / TOPDOWN_TILE + activeMapWidth / 2;
    const vy = worldY / TOPDOWN_TILE + activeMapHeight / 2;
    const [gx, gy] = unrotateGridFromView(vx, vy);
    return { gx, gy, tileX: Math.floor(gx), tileY: Math.floor(gy) };
  }

  if (state) {
    for (let testElev = 6; testElev >= 0; testElev--) {
      const adjY = worldY + testElev * ELEV_STEP;
      const vx = (worldX / (TILE_W / 2) + adjY / (TILE_H / 2)) / 2;
      const vy = (adjY / (TILE_H / 2) - worldX / (TILE_W / 2)) / 2;
      const [gx, gy] = unrotateGridFromView(vx, vy);
      const tx = Math.floor(gx);
      const ty = Math.floor(gy);
      const tile = getTile(state, tx, ty);
      if (tile && tile.elevation === testElev) {
        return { gx, gy, tileX: tx, tileY: ty };
      }
    }
  }

  const adjY = worldY + 1 * ELEV_STEP;
  const vx = (worldX / (TILE_W / 2) + adjY / (TILE_H / 2)) / 2;
  const vy = (adjY / (TILE_H / 2) - worldX / (TILE_W / 2)) / 2;
  const [gx, gy] = unrotateGridFromView(vx, vy);
  return { gx, gy, tileX: Math.floor(gx), tileY: Math.floor(gy) };
}
