import { BIOMES, BUILDING_INFO, HOLE_NAMES, PROP_INFO, TERRAIN_INFO, YARDS_PER_TILE } from '../data/catalog';
import type {
  BiomeTheme,
  BuildingInstance,
  BuildingType,
  GameState,
  Hole,
  HoleArchetype,
  HoleDesignTemplate,
  HoleRatings,
  PropType,
  StaffMember,
  TerrainType,
  Tile,
} from '../types';

export const MAP_SIZE = 44;
export const PARCEL_MARGIN = 7;

export function tileIndex(x: number, y: number, width = MAP_SIZE): number {
  return y * width + x;
}

export function getTile(state: GameState, x: number, y: number): Tile | null {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= state.mapWidth || iy >= state.mapHeight) return null;
  return state.tiles[iy * state.mapWidth + ix];
}

export function isInOwnedBounds(
  x: number,
  y: number,
  unlocked: { north: boolean; south: boolean; east: boolean; west: boolean },
  size = MAP_SIZE
): boolean {
  const minX = unlocked.west ? 0 : PARCEL_MARGIN;
  const maxX = unlocked.east ? size - 1 : size - 1 - PARCEL_MARGIN;
  const minY = unlocked.north ? 0 : PARCEL_MARGIN;
  const maxY = unlocked.south ? size - 1 : size - 1 - PARCEL_MARGIN;
  return x >= minX && x <= maxX && y >= minY && y <= maxY;
}

export function refreshOwnedTiles(state: GameState): void {
  for (const t of state.tiles) {
    t.owned = isInOwnedBounds(t.x, t.y, state.economy.unlockedParcels, state.mapWidth);
  }
}

export function addNews(
  state: GameState,
  text: string,
  kind: 'info' | 'good' | 'warn' | 'money' | 'trophy' = 'info'
): void {
  state.news.unshift({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    day: state.economy.day,
    text,
    kind,
  });
  if (state.news.length > 24) state.news.length = 24;
}

const ARCHETYPE_LABELS: Record<HoleArchetype, string> = {
  classic: 'Classic',
  dogleg_l: 'Dogleg L',
  dogleg_r: 'Dogleg R',
  double_dogleg: 'S-Curve',
  island_green: 'Island Green',
  peninsula_green: 'Peninsula',
  water_carry: 'Water Carry',
  split_fairway: 'Split Fairway',
  bunker_gauntlet: 'Links Gauntlet',
  elevated: 'Elevated',
};

const TEMPLATE_TO_ARCHETYPE: Record<HoleDesignTemplate, HoleArchetype> = {
  classic: 'classic',
  dogleg_l: 'dogleg_l',
  dogleg_r: 'dogleg_r',
  double_dogleg: 'double_dogleg',
  island_green: 'island_green',
  peninsula_green: 'peninsula_green',
  water_carry: 'water_carry',
  split_fairway: 'split_fairway',
  bunker_gauntlet: 'bunker_gauntlet',
  elevated_ridge: 'elevated',
};

const VALID_HOLE_TEMPLATES = new Set<string>(Object.keys(TEMPLATE_TO_ARCHETYPE));

export function evaluateHole(state: GameState, hole: Hole): HoleRatings {
  const dx = hole.greenX - hole.teeX;
  const dy = hole.greenY - hole.teeY;
  const straightDist = Math.hypot(dx, dy);
  const routedDist =
    hole.waypointX !== undefined && hole.waypointY !== undefined
      ? Math.hypot(hole.waypointX - hole.teeX, hole.waypointY - hole.teeY) +
        Math.hypot(hole.greenX - hole.waypointX, hole.greenY - hole.waypointY)
      : straightDist;
  const yards = Math.max(85, Math.round(routedDist * YARDS_PER_TILE));
  const par: 3 | 4 | 5 = yards <= 245 ? 3 : yards <= 455 ? 4 : 5;

  let fairwayCount = 0;
  let sandCount = 0;
  let waterCount = 0;
  let directWaterCarry = 0;
  let fescueCount = 0;
  let pineStrawCount = 0;
  let marshCount = 0;
  let rockCount = 0;
  let retainingWallCount = 0;
  let treeCount = 0;
  let flowerCount = 0;
  let landmarkCount = 0;
  let scenicPropBeauty = 0;
  let elevVariance = 0;
  const teeElev = getTile(state, hole.teeX, hole.teeY)?.elevation ?? 1;
  const greenElev = getTile(state, hole.greenX, hole.greenY)?.elevation ?? 1;
  let prevElev = teeElev;
  let signedPerpSum = 0;
  let leftFairway = 0;
  let rightFairway = 0;
  let doglegOffset = 0;

  const segments: Array<[number, number, number, number]> =
    hole.waypointX !== undefined && hole.waypointY !== undefined
      ? [
          [hole.teeX, hole.teeY, hole.waypointX, hole.waypointY],
          [hole.waypointX, hole.waypointY, hole.greenX, hole.greenY],
        ]
      : [[hole.teeX, hole.teeY, hole.greenX, hole.greenY]];

  const visited = new Set<number>();
  for (const [sx, sy, ex, ey] of segments) {
    const segDx = ex - sx;
    const segDy = ey - sy;
    const segLen = Math.hypot(segDx, segDy);
    const steps = Math.max(6, Math.ceil(segLen * 2));

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const cx = Math.round(sx + segDx * t);
      const cy = Math.round(sy + segDy * t);
      const centerTile = getTile(state, cx, cy);
      if (centerTile) {
        elevVariance += Math.abs(centerTile.elevation - prevElev);
        prevElev = centerTile.elevation;
        if (centerTile.terrain === 'water') directWaterCarry++;
      }

      let fairwayOffsetSum = 0;
      let fairwayOffsetN = 0;
      for (let oy = -4; oy <= 4; oy++) {
        for (let ox = -4; ox <= 4; ox++) {
          const tile = getTile(state, cx + ox, cy + oy);
          if (!tile) continue;
          const key = tile.y * state.mapWidth + tile.x;
          if (visited.has(key)) continue;
          visited.add(key);

          if (tile.terrain === 'fairway') {
            fairwayCount++;
            if (straightDist > 0.1) {
              const signedPerp = ((tile.y - hole.teeY) * dx - (tile.x - hole.teeX) * dy) / straightDist;
              signedPerpSum += signedPerp;
              if (signedPerp > 1.2) rightFairway++;
              if (signedPerp < -1.2) leftFairway++;
              fairwayOffsetSum += Math.abs(signedPerp);
              fairwayOffsetN++;
            }
          } else if (tile.terrain === 'sand') {
            sandCount++;
          } else if (tile.terrain === 'water') {
            waterCount++;
          } else if (tile.terrain === 'flower') {
            flowerCount++;
          } else if (tile.terrain === 'fescue') {
            fescueCount++;
          } else if (tile.terrain === 'pine_straw') {
            pineStrawCount++;
          } else if (tile.terrain === 'marsh') {
            marshCount++;
          } else if (tile.terrain === 'rock') {
            rockCount++;
          } else if (tile.terrain === 'retaining_wall') {
            retainingWallCount++;
          }

          if (tile.prop !== 'none') {
            const pinfo = PROP_INFO[tile.prop];
            if (pinfo.isTree) treeCount++;
            else if (pinfo.isLandmark) landmarkCount += tile.prop === 'grandstand' ? 1.5 : 1;
            else if (pinfo.beauty > 0) scenicPropBeauty += pinfo.beauty;
          }
        }
      }
      if (fairwayOffsetN > 0) {
        doglegOffset = Math.max(doglegOffset, fairwayOffsetSum / fairwayOffsetN);
      }
    }
  }

  let greenRingWater = 0;
  for (let oy = -2; oy <= 2; oy++) {
    for (let ox = -2; ox <= 2; ox++) {
      if (Math.abs(ox) <= 1 && Math.abs(oy) <= 1) continue;
      const gt = getTile(state, hole.greenX + ox, hole.greenY + oy);
      if (gt && gt.terrain === 'water') greenRingWater++;
    }
  }

  const templateFeatureValid =
    !hole.template || hole.template === 'classic'
      ? false
      : hole.template === 'water_carry'
      ? waterCount > 0 || directWaterCarry > 0
      : hole.template === 'bunker_gauntlet'
      ? sandCount >= 3
      : hole.template === 'elevated_ridge'
      ? Math.abs(teeElev - greenElev) >= 1 || elevVariance >= 2
      : hole.template === 'peninsula_green'
      ? greenRingWater >= 4
      : hole.template === 'island_green'
      ? greenRingWater >= 10
      : fairwayCount >= 3;

  const avgSignedPerp = fairwayCount > 0 ? signedPerpSum / fairwayCount : 0;
  let archetype: HoleArchetype = 'classic';
  if (greenRingWater >= 13 && hole.template !== 'peninsula_green') {
    archetype = 'island_green';
  } else if (templateFeatureValid && hole.template && TEMPLATE_TO_ARCHETYPE[hole.template]) {
    archetype = TEMPLATE_TO_ARCHETYPE[hole.template];
  } else if (greenRingWater >= 6) {
    archetype = 'peninsula_green';
  } else if (leftFairway >= 4 && rightFairway >= 4) {
    archetype = 'split_fairway';
  } else if (avgSignedPerp < -1.05) {
    archetype = 'dogleg_l';
  } else if (avgSignedPerp > 1.05) {
    archetype = 'dogleg_r';
  } else if (directWaterCarry >= 2 || waterCount >= 6) {
    archetype = 'water_carry';
  } else if (sandCount >= 5) {
    archetype = 'bunker_gauntlet';
  } else if (Math.abs(teeElev - greenElev) >= 2 || elevVariance >= 4) {
    archetype = 'elevated';
  }

  const idealYards = par === 3 ? 175 : par === 4 ? 375 : 535;
  const lengthScore = Math.max(25, Math.min(100, Math.round(95 - Math.abs(yards - idealYards) * 0.28)));

  const naturalDiff = Math.min(14, fescueCount * 1.4 + pineStrawCount * 1.1 + marshCount * 2.8 + rockCount * 2.0);
  const rawDiff =
    22 +
    Math.min(26, sandCount * 4.5) +
    Math.min(28, waterCount * 3.8) +
    Math.min(18, treeCount * 1.4) +
    Math.min(16, elevVariance * 4.2) +
    naturalDiff;
  const difficulty = Math.max(15, Math.min(100, Math.round(rawDiff)));

  const hasFairway = fairwayCount >= (par === 3 ? 1 : 5);
  const archBonus =
    archetype === 'classic'
      ? 0
      : archetype === 'island_green' ||
        archetype === 'peninsula_green' ||
        archetype === 'double_dogleg' ||
        archetype === 'split_fairway'
      ? 18
      : archetype === 'water_carry' || archetype === 'bunker_gauntlet' || archetype === 'elevated'
      ? 16
      : 14;
  const varietyBonus =
    (sandCount > 0 ? 12 : 0) +
    (waterCount > 0 ? 14 : 0) +
    (elevVariance >= 2 ? 12 : elevVariance >= 1 ? 7 : 0) +
    (doglegOffset > 1.3 ? 16 : doglegOffset > 0.7 ? 9 : 0) +
    (fescueCount + marshCount + rockCount > 0 ? 6 : 0) +
    archBonus +
    (hasFairway ? 16 : 4);
  const imagination = Math.max(20, Math.min(100, Math.round(16 + varietyBonus + Math.min(14, fairwayCount * 0.6))));

  const naturalBeauty = Math.min(
    18,
    fescueCount * 1.3 + pineStrawCount * 1.1 + marshCount * 1.5 + rockCount * 1.6 + retainingWallCount * 1.5 + scenicPropBeauty * 0.45
  );
  const rawBeauty =
    20 +
    Math.min(28, treeCount * 2.2) +
    Math.min(24, waterCount * 3.0) +
    Math.min(22, flowerCount * 5.0) +
    Math.min(22, landmarkCount * 14) +
    Math.min(10, sandCount * 1.2) +
    naturalBeauty;
  const beauty = Math.max(18, Math.min(100, Math.round(rawBeauty)));

  const weighted = lengthScore * 0.2 + difficulty * 0.22 + imagination * 0.3 + beauty * 0.28;
  const overall = Math.round(Math.max(1.0, Math.min(5.0, 1.0 + (weighted / 100) * 4.0)) * 10) / 10;

  return {
    yards,
    par,
    lengthScore,
    difficulty,
    imagination,
    beauty,
    overall,
    archetype,
    archetypeLabel: ARCHETYPE_LABELS[archetype],
  };
}

export function recalculateAllHoles(state: GameState): void {
  state.__rev = (state.__rev || 0) + 1;
  let starSum = 0;
  let bestIdx = 0;
  let bestStars = -1;
  const archetypes = new Set<HoleArchetype>();
  const pars = new Set<number>();

  for (let i = 0; i < state.holes.length; i++) {
    state.holes[i].number = i + 1;
    state.holes[i].ratings = evaluateHole(state, state.holes[i]);
    state.holes[i].isSignature = false;
    archetypes.add(state.holes[i].ratings.archetype);
    pars.add(state.holes[i].ratings.par);
    starSum += state.holes[i].ratings.overall;
    if (state.holes[i].ratings.overall > bestStars) {
      bestStars = state.holes[i].ratings.overall;
      bestIdx = i;
    }
  }

  if (state.holes[bestIdx]) {
    state.holes[bestIdx].isSignature = true;
  }

  let prestigeBonus = 0;
  for (const b of state.buildings) {
    prestigeBonus += BUILDING_INFO[b.type].prestigeBonus * (1 + ((b.level || 1) - 1) * 0.25);
  }

  if (state.holes.length === 0) {
    state.economy.courseRating = 1.0;
    return;
  }

  const avgHoleStars = starSum / state.holes.length;
  const varietyBoost = Math.min(0.4, (archetypes.size - 1) * 0.1 + (pars.size - 1) * 0.08);
  const holeCountFactor = Math.min(1.0, 0.58 + state.holes.length * 0.05);
  const amenityBoost = Math.min(0.85, prestigeBonus * 0.015);
  const combined = avgHoleStars * holeCountFactor + amenityBoost + varietyBoost;
  state.economy.courseRating = Math.round(Math.max(1.0, Math.min(5.0, combined)) * 10) / 10;
}

export const recalculateCourseRatings = recalculateAllHoles;

export function getMaxGolferCapacity(state: GameState): number {
  let cap = 4 + state.holes.length * 2;
  for (const b of state.buildings) {
    cap += BUILDING_INFO[b.type].capacityBonus * (1 + ((b.level || 1) - 1) * 0.3);
  }
  return Math.min(36, Math.round(cap));
}

export const getCourseCapacity = getMaxGolferCapacity;

export function getDailyUpkeepBreakdown(
  state: GameState
): { buildingUpkeep: number; staffWages: number; turfUpkeep: number } {
  let buildingUpkeep = 0;
  for (const b of state.buildings) {
    buildingUpkeep += Math.round(BUILDING_INFO[b.type].upkeep * (1 + ((b.level || 1) - 1) * 0.18));
  }
  let staffWages = 0;
  for (const s of state.staff) {
    staffWages += s.wage;
  }
  const turfUpkeep = state.holes.length * 35;
  return { buildingUpkeep, staffWages, turfUpkeep };
}

export const getDailyUpkeep = getDailyUpkeepBreakdown;

export function canPlaceBuildingAt(
  state: GameState,
  type: BuildingType,
  x: number,
  y: number,
  checkCash = true
): { ok: boolean; reason?: string } {
  const info = BUILDING_INFO[type];
  if (checkCash && state.economy.cash < info.cost) {
    return { ok: false, reason: `Need $${info.cost.toLocaleString()} to build ${info.label}.` };
  }

  let touchesWater = false;
  for (let dy = 0; dy < info.size; dy++) {
    for (let dx = 0; dx < info.size; dx++) {
      const tile = getTile(state, x + dx, y + dy);
      if (!tile || !tile.owned) return { ok: false, reason: 'Must build inside owned resort land.' };
      if (tile.buildingId) return { ok: false, reason: 'Space is occupied by another building.' };
      if (tile.terrain === 'water') {
        touchesWater = true;
        if (type !== 'marina') return { ok: false, reason: 'Cannot build on water.' };
      }
      if (tile.terrain === 'tee' || tile.terrain === 'green') {
        return { ok: false, reason: 'Cannot build on tee or green.' };
      }
    }
  }

  if (type === 'marina' && !touchesWater) {
    for (let dy = -1; dy <= info.size; dy++) {
      for (let dx = -1; dx <= info.size; dx++) {
        const nb = getTile(state, x + dx, y + dy);
        if (nb && nb.terrain === 'water') touchesWater = true;
      }
    }
    if (!touchesWater) {
      return { ok: false, reason: 'Marina must be placed on or right beside water.' };
    }
  }

  return { ok: true };
}

export function refundAndClearProp(state: GameState, tile: Tile | null): number {
  if (!tile || tile.prop === 'none' || !PROP_INFO[tile.prop]) return 0;
  const refund = Math.round((PROP_INFO[tile.prop].cost || 0) * 0.5);
  tile.prop = 'none';
  if (refund > 0) {
    state.economy.cash += refund;
  }
  return refund;
}

export function canPlacePropAt(
  state: GameState,
  prop: PropType,
  x: number,
  y: number,
  checkCash = true
): { ok: boolean; reason?: string } {
  const tile = getTile(state, x, y);
  if (!tile || !tile.owned) return { ok: false, reason: 'Outside owned resort land.' };
  const pinfo = PROP_INFO[prop];
  if (checkCash && state.economy.cash < pinfo.cost) {
    return { ok: false, reason: `Need $${pinfo.cost.toLocaleString()} for ${pinfo.label}.` };
  }
  if (tile.buildingId || tile.terrain === 'tee' || tile.terrain === 'green') {
    return { ok: false, reason: 'Cannot place scenery on buildings, tees, or greens.' };
  }
  if (tile.prop !== 'none') {
    return { ok: false, reason: 'Tile already has scenery — use Clear first.' };
  }
  if (prop.startsWith('bridge')) {
    if (tile.terrain !== 'water') {
      return { ok: false, reason: 'Place Bridges over Water tiles.' };
    }
    return { ok: true };
  }
  if (prop === 'sailboat') {
    if (tile.terrain !== 'water') {
      return { ok: false, reason: 'Place Sailboats on Water tiles.' };
    }
    return { ok: true };
  }
  if (tile.terrain === 'water') {
    return { ok: false, reason: 'Cannot place this on water.' };
  }
  if (tile.terrain === 'sand') {
    return { ok: false, reason: 'Cannot place scenery inside a sand bunker.' };
  }
  return { ok: true };
}

export function placeBuildingOnMap(
  state: GameState,
  type: BuildingType,
  x: number,
  y: number,
  chargeCost = true,
  rotation?: 0 | 1 | 2 | 3
): { ok: boolean; reason?: string; building?: BuildingInstance } {
  const check = canPlaceBuildingAt(state, type, x, y, chargeCost);
  if (!check.ok) return { ok: false, reason: check.reason };

  const info = BUILDING_INFO[type];
  const id = `bldg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const inst: BuildingInstance = {
    id,
    type,
    x,
    y,
    size: info.size,
    rotation: rotation ?? state.buildingRotation ?? 0,
    style: state.buildingStyle ?? 0,
    level: 1,
    builtDay: state.economy.day,
  };

  let elevSum = 0;
  let elevCnt = 0;
  for (let dy = 0; dy < info.size; dy++) {
    for (let dx = 0; dx < info.size; dx++) {
      const tile = getTile(state, x + dx, y + dy)!;
      if (tile.terrain !== 'water') {
        elevSum += tile.elevation;
        elevCnt++;
      }
    }
  }
  const baseElev = elevCnt > 0 ? Math.max(1, Math.round(elevSum / elevCnt)) : 1;

  for (let dy = 0; dy < info.size; dy++) {
    for (let dx = 0; dx < info.size; dx++) {
      const tile = getTile(state, x + dx, y + dy)!;
      tile.buildingId = id;
      refundAndClearProp(state, tile);
      if (tile.terrain !== 'water') {
        tile.elevation = baseElev;
        tile.terrain = 'rough';
      }
    }
  }

  for (let dy = -1; dy <= info.size; dy++) {
    for (let dx = -1; dx <= info.size; dx++) {
      if (dx >= 0 && dx < info.size && dy >= 0 && dy < info.size) continue;
      const nb = getTile(state, x + dx, y + dy);
      if (!nb || nb.buildingId || nb.terrain === 'water') continue;
      if (Math.abs(nb.elevation - baseElev) > 1) {
        nb.elevation = nb.elevation > baseElev ? baseElev + 1 : Math.max(1, baseElev - 1);
      }
    }
  }

  state.buildings.push(inst);
  if (chargeCost) {
    state.economy.cash -= info.cost;
    state.economy.reputation = Math.min(100, state.economy.reputation + Math.round(info.prestigeBonus * 0.4));
  }
  recalculateAllHoles(state);
  return { ok: true, building: inst };
}

export function getDefaultBridgeProp(state: GameState): PropType {
  return state.theme === 'links' || state.theme === 'tropical' ? 'bridge_wood' : 'bridge';
}

export function rotateBridgeOrientation(rot: number, mapRot: number): number {
  const m = ((Number(mapRot) || 0) % 4 + 4) % 4;
  if (rot === 2 || rot === 0) return [2, 3, 2, 3][m];
  if (rot === 1 || rot === 3) return [1, 2, 3, 2][m];
  return (rot + m) & 3;
}

export function dedupeIslandBridges(state: GameState): void {
  for (const h of state.holes) {
    if (h.template === 'island_green') {
      const bridges = state.tiles.filter(
        (t) =>
          t.prop.startsWith('bridge') &&
          Math.abs(t.x - h.greenX) <= 4 &&
          Math.abs(t.y - h.greenY) <= 4
      );
      if (bridges.length > 1) {
        const keep = bridges.find((t) => t.prop === 'bridge_walk') || bridges[0];
        for (const t of bridges) {
          if (t !== keep) t.prop = 'none';
        }
      }
    }
  }
}

export function getBridgeDirFromDelta(dx: number, dy: number): number {
  return Math.abs(dx) >= Math.abs(dy) ? 2 : 1;
}

export function getAutoBridgeRotation(state: GameState, x: number, y: number): number {
  const isShoreOrBridge = (ox: number, oy: number) => {
    const t = getTile(state, x + ox, y + oy);
    return !t || t.terrain !== 'water' || t.prop.startsWith('bridge');
  };
  const ew = (isShoreOrBridge(-1, 0) ? 1 : 0) + (isShoreOrBridge(1, 0) ? 1 : 0);
  const ns = (isShoreOrBridge(0, -1) ? 1 : 0) + (isShoreOrBridge(0, 1) ? 1 : 0);
  return ew >= ns ? 2 : 1;
}

export function resolveBridgeRotation(state: GameState, x: number, y: number, tileRotOverride?: number): number {
  const tile = getTile(state, x, y);
  const tRot = tileRotOverride !== undefined ? tileRotOverride : tile?.rot;
  if (tRot === 1 || tRot === 2) return tRot;
  const hasPathOrBridge = (ox: number, oy: number) => {
    const t = getTile(state, x + ox, y + oy);
    return !!t && (t.terrain === 'path' || t.prop.startsWith('bridge'));
  };
  const ew = hasPathOrBridge(-1, 0) || hasPathOrBridge(1, 0);
  const ns = hasPathOrBridge(0, -1) || hasPathOrBridge(0, 1);
  if (ew && !ns) return 2;
  if (ns && !ew) return 1;
  return Number.isInteger(tRot) ? (tRot as number) : 2;
}

export function getBridgePathOrientation(state: GameState, x: number, y: number): number {
  const hasPathOrBridge = (tx: number, ty: number) => {
    const t = getTile(state, tx, ty);
    return !!t && (t.terrain === 'path' || t.prop.startsWith('bridge'));
  };
  if (hasPathOrBridge(x - 1, y) || hasPathOrBridge(x + 1, y)) return 2;
  if (hasPathOrBridge(x, y - 1) || hasPathOrBridge(x, y + 1)) return 1;
  return 2;
}

export function isPathOrBridgeTile(state: GameState, x: number, y: number): boolean {
  const t = getTile(state, x, y);
  return !!t && (t.terrain === 'path' || t.prop.startsWith('bridge'));
}

export function createHole(
  state: GameState,
  teeX: number,
  teeY: number,
  greenX: number,
  greenY: number,
  template: HoleDesignTemplate = 'classic'
): Hole | null {
  if (state.holes.length >= 18) return null;
  const dist = Math.hypot(greenX - teeX, greenY - teeY);
  if (dist < 3.5) return null;

  const id = Date.now() + Math.floor(Math.random() * 10000);
  const num = state.holes.length + 1;

  const teeTile = getTile(state, teeX, teeY);
  const greenTile = getTile(state, greenX, greenY);
  if (
    !teeTile ||
    !greenTile ||
    !teeTile.owned ||
    !greenTile.owned ||
    teeTile.buildingId ||
    teeTile.terrain === 'water' ||
    teeTile.holeId
  ) {
    return null;
  }

  teeTile.terrain = 'tee';
  refundAndClearProp(state, teeTile);
  teeTile.holeId = id;

  const greenElev = Math.max(1, greenTile.elevation);
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const gt = getTile(state, greenX + ox, greenY + oy);
      if (gt && gt.owned && !gt.buildingId) {
        gt.terrain = 'green';
        refundAndClearProp(state, gt);
        gt.elevation = greenElev;
        gt.holeId = id;
      }
    }
  }

  const dx = greenX - teeX;
  const dy = greenY - teeY;
  const perpX = -dy / dist;
  const perpY = dx / dist;

  const paintFairwayBrush = (fx: number, fy: number, radius = 1) => {
    for (let oy = -radius; oy <= radius; oy++) {
      for (let ox = -radius; ox <= radius; ox++) {
        if (Math.abs(ox) + Math.abs(oy) > radius) continue;
        const ft = getTile(state, Math.round(fx) + ox, Math.round(fy) + oy);
        if (ft && ft.owned && !ft.buildingId && (ft.terrain === 'rough' || ft.terrain === 'deep_rough')) {
          ft.terrain = 'fairway';
          refundAndClearProp(state, ft);
        }
      }
    }
  };

  let waypointX: number | undefined;
  let waypointY: number | undefined;

  if (template === 'dogleg_l' || template === 'dogleg_r') {
    const sign = template === 'dogleg_l' ? -1 : 1;
    const bend = Math.min(5.2, Math.max(2.6, dist * 0.38));
    waypointX = Math.max(2, Math.min(state.mapWidth - 3, teeX + dx * 0.54 + perpX * bend * sign));
    waypointY = Math.max(2, Math.min(state.mapHeight - 3, teeY + dy * 0.54 + perpY * bend * sign));

    const steps = Math.ceil(dist * 2.5);
    for (let i = 2; i < steps - 2; i++) {
      const t = i / steps;
      const omt = 1 - t;
      const fx = omt * omt * teeX + 2 * omt * t * waypointX + t * t * greenX;
      const fy = omt * omt * teeY + 2 * omt * t * waypointY + t * t * greenY;
      paintFairwayBrush(fx, fy, 1);
    }

    const cornerX = Math.round(teeX + dx * 0.52 - perpX * 1.1 * sign);
    const cornerY = Math.round(teeY + dy * 0.52 - perpY * 1.1 * sign);
    const bt = getTile(state, cornerX, cornerY);
    if (bt && bt.owned && !bt.buildingId && bt.terrain === 'rough') {
      bt.terrain = 'sand';
      refundAndClearProp(state, bt);
    }
    const treeT = getTile(state, Math.round(cornerX - perpX * 1.4 * sign), Math.round(cornerY - perpY * 1.4 * sign));
    if (treeT && treeT.owned && !treeT.buildingId && treeT.terrain === 'rough' && treeT.prop === 'none') {
      treeT.prop = BIOMES[state.theme].defaultTree;
    }
  } else if (template === 'island_green') {
    for (let oy = -2; oy <= 2; oy++) {
      for (let ox = -2; ox <= 2; ox++) {
        if (Math.abs(ox) <= 1 && Math.abs(oy) <= 1) continue;
        const wt = getTile(state, greenX + ox, greenY + oy);
        if (wt && wt.owned && !wt.buildingId && wt.terrain !== 'tee' && wt.terrain !== 'green') {
          wt.terrain = 'water';
          wt.elevation = 0;
          refundAndClearProp(state, wt);
        }
      }
    }
    let oxB = 0;
    let oyB = 0;
    if (Math.abs(dx) >= Math.abs(dy)) {
      oxB = dx >= 0 ? -2 : 2;
      oyB = Math.max(-1, Math.min(1, Math.round(-(dy / (Math.abs(dx) || 1)) * 2)));
    } else {
      oyB = dy >= 0 ? -2 : 2;
      oxB = Math.max(-1, Math.min(1, Math.round(-(dx / (Math.abs(dy) || 1)) * 2)));
    }
    let bridgeT = getTile(state, greenX + oxB, greenY + oyB);
    if (!bridgeT || !bridgeT.owned || bridgeT.buildingId || bridgeT.terrain !== 'water') {
      let bestDist = Infinity;
      let fallback: Tile | null = null;
      for (let oy = -2; oy <= 2; oy++) {
        for (let ox = -2; ox <= 2; ox++) {
          if (Math.max(Math.abs(ox), Math.abs(oy)) !== 2) continue;
          if (Math.abs(ox) === 2 && Math.abs(oy) === 2) continue;
          const wt = getTile(state, greenX + ox, greenY + oy);
          if (!wt || !wt.owned || wt.buildingId || wt.terrain !== 'water') continue;
          const d = Math.hypot(wt.x - teeX, wt.y - teeY);
          if (d < bestDist) {
            bestDist = d;
            fallback = wt;
          }
        }
      }
      bridgeT = fallback;
    }
    if (bridgeT && bridgeT.owned && !bridgeT.buildingId && bridgeT.terrain === 'water') {
      bridgeT.prop = 'bridge_walk';
      bridgeT.rot = getAutoBridgeRotation(state, bridgeT.x, bridgeT.y);
    }
  } else if (template === 'split_fairway') {
    const steps = Math.ceil(dist * 2.2);
    for (let i = 2; i < steps - 2; i++) {
      const t = i / steps;
      const spread = Math.sin(t * Math.PI) * Math.min(2.6, Math.max(1.8, dist * 0.22));
      const baseX = teeX + dx * t;
      const baseY = teeY + dy * t;
      paintFairwayBrush(baseX + perpX * spread, baseY + perpY * spread, 1);
      paintFairwayBrush(baseX - perpX * spread, baseY - perpY * spread, 1);
    }
    const midT = getTile(state, Math.round(teeX + dx * 0.5), Math.round(teeY + dy * 0.5));
    if (midT && midT.owned && !midT.buildingId && midT.terrain !== 'green' && midT.terrain !== 'tee') {
      midT.terrain = 'sand';
      refundAndClearProp(state, midT);
    }
  } else if (template === 'double_dogleg') {
    const bend = Math.min(4.6, Math.max(2.2, dist * 0.32));
    const p1x = Math.max(2, Math.min(state.mapWidth - 3, teeX + dx * 0.34 + perpX * bend));
    const p1y = Math.max(2, Math.min(state.mapHeight - 3, teeY + dy * 0.34 + perpY * bend));
    const p2x = Math.max(2, Math.min(state.mapWidth - 3, teeX + dx * 0.68 - perpX * bend));
    const p2y = Math.max(2, Math.min(state.mapHeight - 3, teeY + dy * 0.68 - perpY * bend));
    waypointX = p1x;
    waypointY = p1y;

    const steps = Math.ceil(dist * 3.0);
    for (let i = 2; i < steps - 2; i++) {
      const t = i / steps;
      const omt = 1 - t;
      const fx =
        omt * omt * omt * teeX +
        3 * omt * omt * t * p1x +
        3 * omt * t * t * p2x +
        t * t * t * greenX;
      const fy =
        omt * omt * omt * teeY +
        3 * omt * omt * t * p1y +
        3 * omt * t * t * p2y +
        t * t * t * greenY;
      paintFairwayBrush(fx, fy, 1);
    }

    for (const [tf, dir] of [
      [0.34, -1],
      [0.68, 1],
    ] as const) {
      const bx = Math.round(teeX + dx * tf + perpX * 1.1 * dir);
      const by = Math.round(teeY + dy * tf + perpY * 1.1 * dir);
      const bt = getTile(state, bx, by);
      if (bt && bt.owned && !bt.buildingId && !bt.holeId && (bt.terrain === 'rough' || bt.terrain === 'deep_rough')) {
        refundAndClearProp(state, bt);
        bt.terrain = 'sand';
      }
      const treeT = getTile(state, Math.round(bx + perpX * 1.4 * dir), Math.round(by + perpY * 1.4 * dir));
      if (treeT && treeT.owned && !treeT.buildingId && !treeT.holeId && treeT.terrain === 'rough' && treeT.prop === 'none') {
        treeT.prop = BIOMES[state.theme].defaultTree;
      }
    }
  } else if (template === 'water_carry') {
    const steps = Math.ceil(dist * 2.0);
    for (let i = 2; i < steps - 2; i++) {
      const t = i / steps;
      if (t >= 0.42 && t <= 0.58) continue;
      paintFairwayBrush(teeX + dx * t, teeY + dy * t, 1);
    }
    const carryMin = 0.45;
    const carryMax = 0.55;
    for (let t = carryMin; t <= carryMax + 0.001; t += 0.04) {
      for (let p = -2.5; p <= 2.5; p += 0.5) {
        const wx = Math.round(teeX + dx * t + perpX * p);
        const wy = Math.round(teeY + dy * t + perpY * p);
        const wt = getTile(state, wx, wy);
        if (wt && wt.owned && !wt.buildingId && !wt.holeId && wt.terrain !== 'tee' && wt.terrain !== 'green') {
          refundAndClearProp(state, wt);
          wt.terrain = 'water';
          wt.elevation = 0;
        }
      }
    }
    let bridged = false;
    for (const edgeP of [2.5, -2.5, 2.0, -2.0]) {
      if (bridged) break;
      const bx = Math.round(teeX + dx * 0.5 + perpX * edgeP);
      const by = Math.round(teeY + dy * 0.5 + perpY * edgeP);
      const bt = getTile(state, bx, by);
      if (bt && bt.owned && !bt.buildingId && bt.terrain === 'water') {
        bt.prop = 'bridge_wood';
        bt.rot = getAutoBridgeRotation(state, bt.x, bt.y);
        bridged = true;
      }
    }
  } else if (template === 'peninsula_green') {
    const steps = Math.ceil(dist * 1.6);
    for (let i = 2; i < steps - 2; i++) {
      const t = i / steps;
      paintFairwayBrush(teeX + dx * t, teeY + dy * t, 1);
    }
    for (let oy = -2; oy <= 2; oy++) {
      for (let ox = -2; ox <= 2; ox++) {
        if (Math.abs(ox) <= 1 && Math.abs(oy) <= 1) continue;
        const pt = getTile(state, greenX + ox, greenY + oy);
        if (!pt || !pt.owned || pt.buildingId || pt.holeId) continue;
        const align = (ox * -dx + oy * -dy) / dist;
        if (align >= 1.15) {
          refundAndClearProp(state, pt);
          pt.terrain = 'fairway';
          pt.elevation = greenElev;
        } else if (pt.terrain !== 'tee' && pt.terrain !== 'green') {
          refundAndClearProp(state, pt);
          pt.terrain = 'water';
          pt.elevation = 0;
        }
      }
    }
    const guardX = Math.round(greenX - (dx / dist) * 3.1 + perpX * 1.5);
    const guardY = Math.round(greenY - (dy / dist) * 3.1 + perpY * 1.5);
    const gt = getTile(state, guardX, guardY);
    if (gt && gt.owned && !gt.buildingId && !gt.holeId && (gt.terrain === 'rough' || gt.terrain === 'deep_rough')) {
      refundAndClearProp(state, gt);
      gt.terrain = 'sand';
    }
  } else if (template === 'bunker_gauntlet') {
    const steps = Math.ceil(dist * 1.8);
    for (let i = 2; i < steps - 2; i++) {
      const t = i / steps;
      paintFairwayBrush(teeX + dx * t, teeY + dy * t, 1);
    }
    for (const [tf, side] of [
      [0.34, 1],
      [0.54, -1],
      [0.74, 1],
    ] as const) {
      const cx = Math.round(teeX + dx * tf + perpX * 2.1 * side);
      const cy = Math.round(teeY + dy * tf + perpY * 2.1 * side);
      for (const [ox, oy] of [
        [0, 0],
        [Math.round(perpX * side), Math.round(perpY * side)],
      ] as const) {
        const bx = cx + ox;
        const by = cy + oy;
        if (Math.hypot(bx - teeX, by - teeY) < 2 || Math.hypot(bx - greenX, by - greenY) < 2) continue;
        const bt = getTile(state, bx, by);
        if (bt && bt.owned && !bt.buildingId && !bt.holeId && bt.terrain !== 'water') {
          refundAndClearProp(state, bt);
          bt.terrain = 'sand';
        }
      }
    }
    for (const side of [-1, 1] as const) {
      const gx = Math.round(greenX - (dx / dist) * 1.8 + perpX * 2.2 * side);
      const gy = Math.round(greenY - (dy / dist) * 1.8 + perpY * 2.2 * side);
      const bt = getTile(state, gx, gy);
      if (bt && bt.owned && !bt.buildingId && !bt.holeId && bt.terrain !== 'water') {
        refundAndClearProp(state, bt);
        bt.terrain = 'sand';
      }
    }
    for (let t = 0.25; t <= 0.82; t += 0.08) {
      for (const side of [-3.0, 3.0]) {
        const fx = Math.round(teeX + dx * t + perpX * side);
        const fy = Math.round(teeY + dy * t + perpY * side);
        const ft = getTile(state, fx, fy);
        if (ft && ft.owned && !ft.buildingId && !ft.holeId && (ft.terrain === 'rough' || ft.terrain === 'deep_rough')) {
          ft.terrain = 'fescue';
        }
      }
    }
  } else if (template === 'elevated_ridge') {
    const targetTeeElev = Math.min(5, Math.max(3, greenElev + 2));
    const targetGreenElev = Math.max(1, Math.min(greenElev, targetTeeElev - 2));
    for (let oy = -2; oy <= 2; oy++) {
      for (let ox = -2; ox <= 2; ox++) {
        const tt = getTile(state, teeX + ox, teeY + oy);
        if (!tt || !tt.owned || tt.buildingId || tt.terrain === 'water') continue;
        if (Math.abs(ox) <= 1 && Math.abs(oy) <= 1) {
          tt.elevation = targetTeeElev;
        } else {
          tt.elevation = Math.max(tt.elevation, targetTeeElev - 1);
        }
      }
    }
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const gt = getTile(state, greenX + ox, greenY + oy);
        if (gt && gt.owned && gt.holeId === id) {
          gt.elevation = targetGreenElev;
        }
      }
    }
    const steps = Math.ceil(dist * 1.6);
    for (let i = 2; i < steps - 2; i++) {
      const t = i / steps;
      paintFairwayBrush(teeX + dx * t, teeY + dy * t, 1);
    }
    const backX = Math.round(greenX + (dx / dist) * 2.2);
    const backY = Math.round(greenY + (dy / dist) * 2.2);
    const bt = getTile(state, backX, backY);
    if (bt && bt.owned && !bt.buildingId && !bt.holeId && (bt.terrain === 'rough' || bt.terrain === 'deep_rough')) {
      refundAndClearProp(state, bt);
      bt.terrain = 'sand';
    }
  } else {
    const steps = Math.ceil(dist * 1.5);
    for (let i = 2; i < steps - 2; i++) {
      const t = i / steps;
      paintFairwayBrush(teeX + dx * t, teeY + dy * t, 1);
    }
  }

  const hole: Hole = {
    id,
    number: num,
    name: HOLE_NAMES[(num - 1) % HOLE_NAMES.length],
    teeX,
    teeY,
    greenX,
    greenY,
    flagX: greenX + 0.5,
    flagY: greenY + 0.5,
    waypointX,
    waypointY,
    template,
    ratings: {
      yards: 300,
      par: 4,
      lengthScore: 70,
      difficulty: 50,
      imagination: 55,
      beauty: 55,
      overall: 3.0,
      archetype: 'classic',
      archetypeLabel: 'Classic',
    },
    playsToday: 0,
    totalStrokes: 0,
  };
  state.holes.push(hole);
  recalculateAllHoles(state);
  return hole;
}

export function deleteHoleById(state: GameState, holeId: number | string): boolean {
  const targetId = String(holeId);
  const idx = state.holes.findIndex((h) => String(h.id) === targetId);
  if (idx === -1) return false;
  state.holes.splice(idx, 1);
  for (const t of state.tiles) {
    if (t.holeId != null && String(t.holeId) === targetId) {
      t.holeId = null;
      if (t.terrain === 'tee' || t.terrain === 'green') {
        t.terrain = 'rough';
      }
    }
  }
  state.balls = state.balls.filter((b) => String(b.holeId) !== targetId);
  for (const g of state.golfers) {
    if (g.currentHoleIndex > idx) {
      g.currentHoleIndex--;
    } else if (g.currentHoleIndex === idx) {
      g.strokesOnHole = 0;
      g.waypoints = undefined;
      g.stateTimer = 0;
      g.queuedAtTee = false;
      if (state.holes.length > 0) {
        g.currentHoleIndex = Math.min(idx, state.holes.length - 1);
        g.state = 'walking_to_tee';
      } else {
        g.currentHoleIndex = 0;
        g.state = 'leaving';
      }
    }
  }
  recalculateAllHoles(state);
  return true;
}

function paintCircle(
  state: GameState,
  cx: number,
  cy: number,
  radius: number,
  terrain: TerrainType,
  clearProp = true,
  preserveWater = false
): void {
  const r2 = radius * radius;
  for (let y = Math.floor(cy - radius); y <= Math.ceil(cy + radius); y++) {
    for (let x = Math.floor(cx - radius); x <= Math.ceil(cx + radius); x++) {
      if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r2) {
        const t = getTile(state, x, y);
        if (t && !t.buildingId && t.terrain !== 'tee' && t.terrain !== 'green') {
          if (preserveWater && t.terrain === 'water' && terrain !== 'water') continue;
          t.terrain = terrain;
          if (clearProp) t.prop = 'none';
          if (terrain === 'water') t.elevation = 0;
        }
      }
    }
  }
}

function paintLine(
  state: GameState,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  terrain: TerrainType
): void {
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
  const bridgeProp = getDefaultBridgeProp(state);
  const bridgeDir = getBridgeDirFromDelta(x1 - x0, y1 - y0);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const fx = x0 + (x1 - x0) * t;
    const fy = y0 + (y1 - y0) * t;
    const ct = getTile(state, Math.round(fx), Math.round(fy));
    if (ct && ct.terrain === 'water' && ct.prop === 'none') {
      ct.prop = bridgeProp;
      ct.elevation = 0;
      ct.wear = 0;
      ct.variant = bridgeDir;
      ct.rot = bridgeDir;
    } else {
      paintCircle(state, fx, fy, width, terrain, true, terrain !== 'water');
    }
  }
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createInitialGameState(
  theme: BiomeTheme = 'parkland',
  courseName = 'Emerald Valley Golf Resort',
  seedOverride?: number
): GameState {
  const rand = seededRand(
    seedOverride ?? (theme === 'parkland' ? 2002 : theme === 'desert' ? 4040 : theme === 'links' ? 7711 : 9090)
  );
  const biome = BIOMES[theme];
  const unlocked = { north: false, south: false, east: false, west: false };

  const tiles: Tile[] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const hVal =
        Math.sin(x * 0.16) * Math.cos(y * 0.15) * 1.4 +
        Math.sin((x + y) * 0.09) * 0.9 +
        1.4;
      const elevation = Math.max(1, Math.min(3, Math.round(hVal)));
      const owned = isInOwnedBounds(x, y, unlocked, MAP_SIZE);
      tiles.push({
        x,
        y,
        terrain: rand() < 0.18 ? 'deep_rough' : 'rough',
        elevation,
        prop: 'none',
        buildingId: null,
        holeId: null,
        owned,
        variant: Math.floor(rand() * 4),
        wear: 0,
      });
    }
  }

  const state: GameState = {
    courseName,
    theme,
    mapWidth: MAP_SIZE,
    mapHeight: MAP_SIZE,
    tiles,
    holes: [],
    buildings: [],
    staff: [
      {
        id: 'staff_gk_1',
        role: 'groundskeeper',
        level: 1,
        name: 'Carl Turfman',
        x: 16,
        y: 22,
        targetX: 20,
        targetY: 20,
        wage: 75,
        animPhase: 0,
      },
    ],
    golfers: [],
    balls: [],
    windAngle: Math.PI * 0.35,
    windSpeed: theme === 'links' ? 11 : 5,
    economy: {
      cash: 18500,
      greensFee: 65,
      day: 1,
      timeOfDay: 0.12,
      reputation: 28,
      courseRating: 2.5,
      totalRoundsPlayed: 0,
      todayGreensFees: 0,
      todayAmenityIncome: 0,
      todayTournamentPrize: 0,
      todayGolfers: 0,
      ledger: [],
      unlockedParcels: unlocked,
    },
    playerProfile: {
      name: 'Gary Golf',
      level: 1,
      xp: 0,
      skillPoints: 3,
      skills: {
        power: 3,
        accuracy: 3,
        putting: 3,
        recovery: 2,
        spin: 2,
      },
      careerRounds: 0,
      careerBirdies: 0,
      careerEagles: 0,
      careerWins: 0,
    },
    playMode: {
      active: false,
      mode: 'full_round',
      holeIndices: [],
      currentIdx: 0,
      ballX: 15,
      ballY: 15,
      strokesOnHole: 0,
      scores: [],
      aimX: 20,
      aimY: 15,
      selectedClubIndex: 0,
      shotShape: 'normal',
      phase: 'aiming',
      swingMeter: 0,
      swingDir: 1,
      lockedPower: 1.0,
      lockedAccuracy: 0,
      lastShotSummary: '',
    },
    tournament: {
      active: false,
      def: null,
      competitors: [],
      completedTrophies: [],
      lastResult: null,
    },
    settings: {
      assetMode: 'modern',
      visualModeOverride: 'modern',
      audioModeOverride: 'modern',
      sfxVolume: 0.72,
      musicVolume: 0.32,
      ambientVolume: 0.45,
      muted: false,
      showGrid: false,
      showHoleLines: true,
      showBubbles: true,
      showGuests: true,
      simSpeed: 1,
      lastSimSpeed: 1,
      mapRotation: 0,
      cameraView: 'iso',
    },
    selectedTool: 'select',
    selectedCategory: 'terrain',
    brushSize: 1,
    buildingRotation: 0,
    buildingStyle: 0,
    pendingTee: null,
    selectedEntityId: null,
    selectedStaffId: null,
    movingBuildingId: null,
    uiFanOpen: false,
    news: [],
  };

  for (let y = 27; y <= 34; y++) {
    for (let x = 11; x <= 19; x++) {
      const t = getTile(state, x, y);
      if (t) {
        t.elevation = 2;
        t.terrain = 'rough';
      }
    }
  }
  placeBuildingOnMap(state, 'clubhouse', 13, 30, false);
  placeBuildingOnMap(state, 'proshop', 16, 31, false);
  placeBuildingOnMap(state, 'snackbar', 11, 30, false);

  paintLine(state, 12, 29, 18, 29, 0.7, 'path');
  for (const [fx, fy] of [
    [12, 32],
    [15, 32],
    [18, 30],
    [15, 29],
  ]) {
    const t = getTile(state, fx, fy);
    if (t && !t.buildingId) t.terrain = 'flower';
  }

  paintCircle(state, 22, 21, 3.1, 'water', true);
  paintCircle(state, 24, 23, 2.2, 'water', true);

  paintLine(state, 14, 26, 13, 19, 1.9, 'fairway');
  paintLine(state, 13, 19, 15, 13, 1.8, 'fairway');
  paintCircle(state, 17, 17, 1.3, 'sand', true);
  paintCircle(state, 13, 12, 1.1, 'sand', true);
  createHole(state, 14, 27, 15, 11);

  paintCircle(state, 22, 14, 2.0, 'water', true);
  paintLine(state, 19, 12, 25, 15, 1.1, 'fairway');
  paintCircle(state, 27, 18, 1.2, 'sand', true);
  const bridgeTile = getTile(state, 22, 12);
  if (bridgeTile) {
    bridgeTile.terrain = 'water';
    bridgeTile.prop = 'bridge_walk';
    bridgeTile.rot = getAutoBridgeRotation(state, bridgeTile.x, bridgeTile.y);
  }
  createHole(state, 18, 11, 26, 16);

  paintLine(state, 29, 19, 31, 27, 2.0, 'fairway');
  paintLine(state, 31, 27, 22, 30, 1.9, 'fairway');
  paintCircle(state, 28, 25, 1.4, 'sand', true);
  paintCircle(state, 23, 28, 1.2, 'sand', true);
  const lmTile = getTile(state, 32, 21);
  if (lmTile && lmTile.terrain !== 'water') {
    lmTile.prop =
      theme === 'tropical'
        ? 'lighthouse'
        : theme === 'links'
        ? 'windmill'
        : theme === 'desert'
        ? 'pagoda'
        : 'windmill';
  }
  createHole(state, 29, 18, 21, 31);

  for (let y = 1; y < MAP_SIZE - 1; y++) {
    for (let x = 1; x < MAP_SIZE - 1; x++) {
      const t = getTile(state, x, y);
      if (!t || t.buildingId || t.prop !== 'none') continue;
      if (t.terrain !== 'rough' && t.terrain !== 'deep_rough') continue;
      const nearHole = state.holes.some(
        (h) => Math.hypot(h.teeX - x, h.teeY - y) < 2.6 || Math.hypot(h.greenX - x, h.greenY - y) < 2.8
      );
      if (nearHole) continue;
      const density = t.owned ? 0.14 : 0.24;
      if (rand() < density) {
        t.prop = biome.treePool[Math.floor(rand() * biome.treePool.length)];
      }
    }
  }

  dedupeIslandBridges(state);
  recalculateAllHoles(state);
  addNews(state, `Welcome to ${courseName}! Your 3-hole ${biome.name} resort is open for business.`, 'good');
  addNews(state, 'Tip: Build more holes, sculpt the terrain, then click "Play Course"!', 'info');

  return state;
}

export const createInitialState = createInitialGameState;

export function createRandomResortState(theme: BiomeTheme, courseName: string): GameState {
  const seed = Math.floor(Math.random() * 1e9);
  const state = createInitialGameState(theme, courseName, seed);
  const W = state.mapWidth;
  const H = state.mapHeight;
  const rnd = (min: number, max: number) => min + Math.random() * (max - min);
  const rndInt = (min: number, max: number) => Math.floor(rnd(min, max + 1));
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const isClearTile = (t: Tile | null) =>
    !!t && t.owned && !t.buildingId && !t.holeId && t.terrain !== 'water';
  const isClearPatch = (cx: number, cy: number, radius: number) => {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const t = getTile(state, Math.round(cx) + dx, Math.round(cy) + dy);
        if (!isClearTile(t)) return false;
      }
    }
    return true;
  };
  const nearAnyHoleEndpoint = (x: number, y: number, minDist: number) =>
    state.holes.some(
      (h) => Math.hypot(h.teeX - x, h.teeY - y) < minDist || Math.hypot(h.greenX - x, h.greenY - y) < minDist
    );
  const corridorClear = (x0: number, y0: number, x1: number, y1: number) => {
    for (let i = 1; i < 14; i++) {
      const tx = Math.round(x0 + ((x1 - x0) * i) / 14);
      const ty = Math.round(y0 + ((y1 - y0) * i) / 14);
      if (!isClearTile(getTile(state, tx, ty))) return false;
    }
    return true;
  };

  for (const t of state.tiles) {
    t.terrain = Math.random() < 0.2 ? 'deep_rough' : 'rough';
    t.prop = 'none';
    t.buildingId = null;
    t.holeId = null;
    t.wear = 0;
  }
  state.holes = [];
  state.buildings = [];
  state.news = [];

  const features: Array<[TerrainType, number, number, number]> = [
    ['water', 2, 1.1, 1.5],
    ['water', 1, 1.7, 2.3],
    ['sand', 2, 0.9, 1.3],
    ['flower', 1, 0.8, 1.1],
  ];
  for (const [terrain, count, minR, maxR] of features) {
    for (let n = 0; n < count; n++) {
      for (let tries = 0; tries < 80; tries++) {
        const x = rndInt(6, W - 7);
        const y = rndInt(6, H - 7);
        if (isClearPatch(x, y, 2)) {
          paintCircle(state, x, y, rnd(minR, maxR), terrain, true);
          break;
        }
      }
    }
  }

  const templates: HoleDesignTemplate[] = [
    'classic',
    'dogleg_l',
    'dogleg_r',
    'double_dogleg',
    'island_green',
    'peninsula_green',
    'water_carry',
    'split_fairway',
    'bunker_gauntlet',
    'elevated_ridge',
  ];
  for (let i = templates.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [templates[i], templates[j]] = [templates[j], templates[i]];
  }

  const tryCreateHole = (tmpl: HoleDesignTemplate, spacing: number, maxTries: number): boolean => {
    for (let tries = 0; tries < maxTries; tries++) {
      const tx = rndInt(5, W - 6);
      const ty = rndInt(5, H - 6);
      const tt = getTile(state, tx, ty);
      if (!isClearTile(tt) || nearAnyHoleEndpoint(tx, ty, spacing)) continue;
      const ang = Math.random() * Math.PI * 2;
      const len = tmpl === 'island_green' || tmpl === 'peninsula_green' ? rnd(7, 10) : rnd(9, 16);
      const gx = Math.round(tx + Math.cos(ang) * len);
      const gy = Math.round(ty + Math.sin(ang) * len);
      if (gx < 4 || gx > W - 5 || gy < 4 || gy > H - 5) continue;
      if (!isClearPatch(gx, gy, tmpl === 'island_green' || tmpl === 'peninsula_green' ? 2 : 1)) continue;
      if (nearAnyHoleEndpoint(gx, gy, spacing) || !corridorClear(tx, ty, gx, gy)) continue;
      if (createHole(state, tx, ty, gx, gy, tmpl)) return true;
    }
    return false;
  };

  for (let i = 0; i < 6; i++) {
    tryCreateHole(templates[i % templates.length], 5.5, 900);
  }
  for (const tmpl of ['classic', 'dogleg_l', 'dogleg_r', 'island_green', 'split_fairway'] as HoleDesignTemplate[]) {
    if (state.holes.length < 7 && !state.holes.some((h) => h.template === tmpl)) {
      tryCreateHole(tmpl, 4.2, 700);
    }
  }

  const firstHole = state.holes[0];
  let clubhouse: BuildingInstance | null = null;
  for (let tries = 0; tries < 300 && !clubhouse; tries++) {
    const ang = Math.random() * Math.PI * 2;
    const rad = rnd(4, 9);
    const bx = clamp(Math.round((firstHole ? firstHole.teeX : W / 2) + Math.cos(ang) * rad), 2, W - 4);
    const by = clamp(Math.round((firstHole ? firstHole.teeY : H / 2) + Math.sin(ang) * rad), 2, H - 4);
    const res = placeBuildingOnMap(state, 'clubhouse', bx, by, false);
    if (res.ok && res.building) clubhouse = res.building;
  }

  for (const btype of ['proshop', 'snackbar'] as BuildingType[]) {
    for (let tries = 0; tries < 220; tries++) {
      const anchor = clubhouse || { x: W / 2, y: H / 2 };
      const bx = clamp(Math.round(anchor.x + rnd(-9, 9)), 2, W - 4);
      const by = clamp(Math.round(anchor.y + rnd(-9, 9)), 2, H - 4);
      if (placeBuildingOnMap(state, btype, bx, by, false).ok) break;
    }
  }

  for (const t of state.tiles) {
    if (
      t.buildingId ||
      t.holeId ||
      t.prop !== 'none' ||
      (t.terrain !== 'rough' && t.terrain !== 'deep_rough') ||
      state.holes.some((h) => Math.hypot(h.teeX - t.x, h.teeY - t.y) < 2.8 || Math.hypot(h.greenX - t.x, h.greenY - t.y) < 3)
    ) {
      continue;
    }
    if (Math.random() < (t.owned ? 0.16 : 0.24)) {
      t.prop = BIOMES[state.theme].treePool[Math.floor(Math.random() * BIOMES[state.theme].treePool.length)];
    }
  }

  for (const t of state.tiles) {
    if (t.prop.startsWith('bridge')) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nb = getTile(state, t.x + dx, t.y + dy);
          if (nb && nb.prop !== 'none' && PROP_INFO[nb.prop]?.isTree) {
            nb.prop = 'none';
          }
        }
      }
    }
  }

  if (clubhouse && state.holes[0]) {
    paintLine(
      state,
      clubhouse.x + clubhouse.size * 0.5,
      clubhouse.y + clubhouse.size * 0.5,
      state.holes[0].teeX + 0.5,
      state.holes[0].teeY + 0.5,
      0.8,
      'path'
    );
  }

  const mix = [...new Set(state.holes.map((h) => h.template))];
  dedupeIslandBridges(state);
  recalculateAllHoles(state);
  for (const h of state.holes) {
    if (h.template) {
      const arch = TEMPLATE_TO_ARCHETYPE[h.template] || 'classic';
      h.ratings.archetype = arch;
      h.ratings.archetypeLabel = ARCHETYPE_LABELS[arch];
    }
  }

  addNews(
    state,
    `Welcome to ${courseName}! A newly generated ${BIOMES[theme].name} layout with ${state.holes.length} holes is ready.`,
    'good'
  );
  addNews(state, `Hole mix: ${mix.length} different hole types, intelligently spaced across the property.`, 'info');
  addNews(state, 'Tip: every New Resort generates fresh terrain, clubhouse placement and hole routing.', 'info');
  return state;
}

export function createBlankResortState(theme: BiomeTheme, courseName: string): GameState {
  const state = createRandomResortState(theme, courseName);
  for (const t of state.tiles) {
    if (!t.owned) continue;
    if (
      t.terrain !== 'water' &&
      t.terrain !== 'deep_rough' &&
      t.terrain !== 'rough' &&
      t.terrain !== 'flower' &&
      t.terrain !== 'rock'
    ) {
      t.terrain = Math.random() < 0.7 ? 'rough' : 'deep_rough';
    }
    t.elevation = t.terrain === 'water' ? 0 : Math.max(1, t.elevation);
    t.buildingId = null;
    t.holeId = null;
    t.wear = 0;
    if (t.prop !== 'none' && !PROP_INFO[t.prop]?.isTree) {
      t.prop = 'none';
    }
    if (t.terrain === 'water' && t.prop !== 'none') {
      t.prop = 'none';
    }
  }
  state.holes = [];
  state.buildings = [];
  state.staff = [];
  state.economy.courseRating = 1;
  state.economy.reputation = 10;
  state.news = [
    {
      id: `${Date.now()}-blank-1`,
      kind: 'good',
      day: 1,
      text: 'Blank resort ready — natural ponds, trees and rolling land, with no holes or buildings.',
    },
    {
      id: `${Date.now()}-blank-2`,
      kind: 'info',
      day: 1,
      text: 'Sculpt the landscape and place your clubhouse and first hole.',
    },
  ];
  recalculateAllHoles(state);
  return state;
}

export function serializeState(state: GameState): string {
  const snapshot = {
    version: 1,
    courseName: state.courseName,
    theme: state.theme,
    mapWidth: state.mapWidth,
    mapHeight: state.mapHeight,
    tiles: state.tiles,
    holes: state.holes,
    buildings: state.buildings,
    staff: state.staff,
    economy: state.economy,
    playerProfile: state.playerProfile,
    completedTrophies: state.tournament.completedTrophies,
    settings: state.settings,
  };
  return JSON.stringify(snapshot);
}

export function deserializeState(raw: string): GameState | null {
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    if (
      !data ||
      typeof data !== 'object' ||
      !Array.isArray(data.tiles) ||
      !data.economy ||
      typeof data.economy !== 'object' ||
      Array.isArray(data.economy) ||
      (data.version != null && Number(data.version) > 1)
    ) {
      return null;
    }

    const w = Number(data.mapWidth ?? MAP_SIZE);
    const h = Number(data.mapHeight ?? MAP_SIZE);
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 8 || h < 8 || w > 64 || h > 64 || data.tiles.length !== w * h) {
      return null;
    }

    const validProps = new Set<string>(['none', ...Object.keys(PROP_INFO)]);
    const tiles: Tile[] = [];
    for (let i = 0; i < data.tiles.length; i++) {
      const rt = data.tiles[i] as Record<string, unknown> | null;
      if (!rt || typeof rt !== 'object') return null;
      const terrain =
        typeof rt.terrain === 'string' && TERRAIN_INFO[rt.terrain as TerrainType]
          ? (rt.terrain as TerrainType)
          : 'rough';
      const prop = typeof rt.prop === 'string' && validProps.has(rt.prop) ? (rt.prop as PropType) : 'none';
      const elevation = Number.isFinite(Number(rt.elevation))
        ? Math.max(0, Math.min(5, Math.round(Number(rt.elevation))))
        : 1;
      tiles.push({
        x: i % w,
        y: Math.floor(i / w),
        terrain,
        elevation,
        prop,
        buildingId: typeof rt.buildingId === 'string' ? rt.buildingId : null,
        holeId: rt.holeId != null ? String(rt.holeId) : null,
        owned: Boolean(rt.owned),
        variant: Number.isInteger(rt.variant) ? (((Number(rt.variant) % 4) + 4) % 4) : i % 4,
        rot: Number.isInteger(rt.rot) ? (((Number(rt.rot) % 4) + 4) % 4) : 0,
        wear: Number.isFinite(Number(rt.wear)) ? Math.max(0, Math.min(1, Number(rt.wear))) : 0,
      });
    }

    if (data.holes != null && !Array.isArray(data.holes)) return null;
    const rawHoles = (data.holes ?? []).slice(0, 18) as Array<Record<string, unknown>>;
    const holeIds = new Set<string>();
    const holes: Hole[] = [];
    for (let i = 0; i < rawHoles.length; i++) {
      const rh = rawHoles[i];
      if (
        !rh ||
        typeof rh !== 'object' ||
        ![rh.teeX, rh.teeY, rh.greenX, rh.greenY].every((v) => typeof v === 'number' && Number.isFinite(v))
      ) {
        return null;
      }
      const teeX = rh.teeX as number;
      const teeY = rh.teeY as number;
      const greenX = rh.greenX as number;
      const greenY = rh.greenY as number;
      if (teeX < 0 || teeY < 0 || greenX < 0 || greenY < 0 || teeX >= w || teeY >= h || greenX >= w || greenY >= h) {
        return null;
      }
      const hid = rh.id != null ? String(rh.id) : `loaded_${i}`;
      if (holeIds.has(hid)) return null;
      holeIds.add(hid);
      const tmpl = typeof rh.template === 'string' && VALID_HOLE_TEMPLATES.has(rh.template)
        ? (rh.template as HoleDesignTemplate)
        : 'classic';
      const holeNum = Number.isFinite(Number(rh.number)) && Number(rh.number) >= 1 ? Math.floor(Number(rh.number)) : i + 1;
      holes.push({
        ...(rh as unknown as Hole),
        id: hid,
        number: holeNum,
        name:
          typeof rh.name === 'string' && rh.name.trim()
            ? rh.name.slice(0, 60)
            : HOLE_NAMES[(holeNum - 1) % HOLE_NAMES.length],
        teeX: Math.round(teeX),
        teeY: Math.round(teeY),
        greenX: Math.round(greenX),
        greenY: Math.round(greenY),
        flagX: Number.isFinite(Number(rh.flagX)) ? Number(rh.flagX) : Math.round(greenX) + 0.5,
        flagY: Number.isFinite(Number(rh.flagY)) ? Number(rh.flagY) : Math.round(greenY) + 0.5,
        template: tmpl,
        playsToday: Number.isFinite(Number(rh.playsToday)) ? Math.max(0, Math.floor(Number(rh.playsToday))) : 0,
        totalStrokes: Number.isFinite(Number(rh.totalStrokes)) ? Math.max(0, Math.floor(Number(rh.totalStrokes))) : 0,
      });
    }

    if (data.buildings != null && !Array.isArray(data.buildings)) return null;
    const bldgIds = new Set<string>();
    const buildings: BuildingInstance[] = ((data.buildings ?? []) as Array<Record<string, unknown>>)
      .filter(
        (rb) =>
          rb &&
          typeof rb === 'object' &&
          typeof rb.type === 'string' &&
          Boolean(BUILDING_INFO[rb.type as BuildingType]) &&
          Number.isFinite(Number(rb.x)) &&
          Number.isFinite(Number(rb.y)) &&
          Number(rb.x) >= 0 &&
          Number(rb.y) >= 0 &&
          Number(rb.x) < w &&
          Number(rb.y) < h
      )
      .map((rb) => {
        const btype = rb.type as BuildingType;
        let bid = typeof rb.id === 'string' ? rb.id : `loaded_bldg_${btype}_${rb.x}_${rb.y}`;
        if (bldgIds.has(bid)) bid = `${bid}_${bldgIds.size}`;
        bldgIds.add(bid);
        return {
          ...(rb as unknown as BuildingInstance),
          type: btype,
          level: Math.max(1, Math.min(6, Math.round(Number(rb.level) || 1))),
          id: bid,
          x: Math.floor(Number(rb.x)),
          y: Math.floor(Number(rb.y)),
          size: BUILDING_INFO[btype].size,
          rotation: (Number.isInteger(rb.rotation) ? (((Number(rb.rotation) % 4) + 4) % 4) : 0) as 0 | 1 | 2 | 3,
        };
      });

    for (const t of tiles) {
      if (t.buildingId && !bldgIds.has(t.buildingId)) t.buildingId = null;
      if (t.holeId != null && !holeIds.has(String(t.holeId))) t.holeId = null;
    }

    if (data.staff != null && !Array.isArray(data.staff)) return null;
    const staff: StaffMember[] = ((data.staff ?? []) as Array<Record<string, unknown>>)
      .filter((rs) => rs && typeof rs === 'object' && Number.isFinite(Number(rs.x)) && Number.isFinite(Number(rs.y)))
      .map((rs, idx) => ({
        ...(rs as unknown as StaffMember),
        id: typeof rs.id === 'string' ? rs.id : `loaded_staff_${idx}`,
        role:
          rs.role === 'drinkcart' || rs.role === 'marshal' || rs.role === 'caddy'
            ? rs.role
            : 'groundskeeper',
        level: Math.max(1, Math.min(5, Math.round(Number(rs.level) || 1))),
        name: String(rs.name ?? 'Staff').slice(0, 40),
        x: Number(rs.x),
        y: Number(rs.y),
        targetX: Number.isFinite(Number(rs.targetX)) ? Number(rs.targetX) : Number(rs.x),
        targetY: Number.isFinite(Number(rs.targetY)) ? Number(rs.targetY) : Number(rs.y),
        wage: Number.isFinite(Number(rs.wage)) ? Math.max(0, Number(rs.wage)) : 75,
        animPhase: Number.isFinite(Number(rs.animPhase)) ? Number(rs.animPhase) : 0,
      }));

    if (
      (data.playerProfile != null && (typeof data.playerProfile !== 'object' || Array.isArray(data.playerProfile))) ||
      (data.settings != null && (typeof data.settings !== 'object' || Array.isArray(data.settings)))
    ) {
      return null;
    }

    const theme: BiomeTheme =
      typeof data.theme === 'string' && BIOMES[data.theme as BiomeTheme]
        ? (data.theme as BiomeTheme)
        : 'parkland';
    const state = createInitialGameState(theme, String(data.courseName ?? 'Loaded Resort').slice(0, 80));
    state.mapWidth = w;
    state.mapHeight = h;
    state.tiles = tiles;
    state.holes = holes;
    state.buildings = buildings;
    state.staff = staff;

    const rawEcon = data.economy as Record<string, unknown>;
    state.economy = { ...state.economy, ...(rawEcon as Partial<GameState['economy']>) };
    const num = (v: unknown, fb: number) => (Number.isFinite(Number(v)) ? Number(v) : fb);

    state.economy.cash = Math.max(-1000000, Math.round(num(state.economy.cash, 18500)));
    state.economy.greensFee = Math.max(20, Math.min(240, Math.round(num(state.economy.greensFee, 65))));
    state.economy.day = Math.max(1, Math.floor(num(state.economy.day, 1)));
    state.economy.timeOfDay = Math.max(0, Math.min(0.99, num(state.economy.timeOfDay, 0.12)));
    state.economy.reputation = Math.max(0, Math.min(100, num(state.economy.reputation, 28)));
    state.economy.courseRating = Math.max(1, Math.min(5, num(state.economy.courseRating, 2.5)));
    state.economy.totalRoundsPlayed = Math.max(0, Math.floor(num(state.economy.totalRoundsPlayed, 0)));
    state.economy.todayGreensFees = Math.max(0, Math.floor(num(state.economy.todayGreensFees, 0)));
    state.economy.todayAmenityIncome = Math.max(0, Math.floor(num(state.economy.todayAmenityIncome, 0)));
    state.economy.todayTournamentPrize = Math.max(0, Math.floor(num(rawEcon.todayTournamentPrize, 0)));
    state.economy.todayGolfers = Math.max(0, Math.floor(num(state.economy.todayGolfers, 0)));

    const rawParcels = rawEcon.unlockedParcels as Record<string, unknown> | undefined;
    state.economy.unlockedParcels = {
      north: Boolean(rawParcels && typeof rawParcels === 'object' && rawParcels.north),
      south: Boolean(rawParcels && typeof rawParcels === 'object' && rawParcels.south),
      east: Boolean(rawParcels && typeof rawParcels === 'object' && rawParcels.east),
      west: Boolean(rawParcels && typeof rawParcels === 'object' && rawParcels.west),
    };

    state.economy.ledger = Array.isArray(state.economy.ledger)
      ? (state.economy.ledger as unknown as Array<Record<string, unknown>>)
          .filter(
            (e) =>
              e &&
              typeof e === 'object' &&
              Number.isFinite(Number(e.day)) &&
              Number.isFinite(Number(e.golfersServed)) &&
              Number.isFinite(Number(e.greensFees)) &&
              Number.isFinite(Number(e.amenityIncome)) &&
              Number.isFinite(Number(e.upkeep)) &&
              Number.isFinite(Number(e.staffWages)) &&
              Number.isFinite(Number(e.net))
          )
          .slice(0, 30)
          .map((e) => ({
            day: Math.floor(Number(e.day)),
            golfersServed: Math.floor(Number(e.golfersServed)),
            greensFees: Number(e.greensFees),
            amenityIncome: Number(e.amenityIncome),
            tournamentPrize: Number(e.tournamentPrize) || 0,
            upkeep: Number(e.upkeep),
            staffWages: Number(e.staffWages),
            net: Number(e.net),
          }))
      : [];

    if (data.playerProfile) {
      const rp = data.playerProfile as Record<string, unknown>;
      const rawSkills = rp.skills && typeof rp.skills === 'object' ? (rp.skills as Record<string, unknown>) : {};
      state.playerProfile = {
        ...state.playerProfile,
        ...(rp as Partial<GameState['playerProfile']>),
        name: String(rp.name ?? state.playerProfile.name).slice(0, 40),
        skills: {
          ...state.playerProfile.skills,
          ...(rawSkills as Partial<GameState['playerProfile']['skills']>),
        },
      };
      for (const sk of Object.keys(state.playerProfile.skills) as Array<keyof GameState['playerProfile']['skills']>) {
        state.playerProfile.skills[sk] = Math.max(1, Math.min(20, Math.floor(num(state.playerProfile.skills[sk], 3))));
      }
      state.playerProfile.level = Math.max(1, Math.floor(num(state.playerProfile.level, 1)));
      state.playerProfile.xp = Math.max(0, Math.min(99, Math.floor(num(state.playerProfile.xp, 0))));
      state.playerProfile.skillPoints = Math.max(0, Math.floor(num(state.playerProfile.skillPoints, 0)));
      state.playerProfile.careerRounds = Math.max(0, Math.floor(num(state.playerProfile.careerRounds, 0)));
      state.playerProfile.careerBirdies = Math.max(0, Math.floor(num(state.playerProfile.careerBirdies, 0)));
      state.playerProfile.careerEagles = Math.max(0, Math.floor(num(state.playerProfile.careerEagles, 0)));
      state.playerProfile.careerWins = Math.max(0, Math.floor(num(state.playerProfile.careerWins, 0)));
    }

    state.tournament.completedTrophies = Array.isArray(data.completedTrophies)
      ? data.completedTrophies.filter((id): id is string => typeof id === 'string')
      : [];

    if (data.settings) {
      state.settings = { ...state.settings, ...(data.settings as Partial<GameState['settings']>) };
    }
    state.settings.assetMode = 'modern';
    state.settings.visualModeOverride = 'modern';
    state.settings.audioModeOverride = 'modern';
    state.settings.sfxVolume = Math.max(0, Math.min(1, num(state.settings.sfxVolume, 0.72)));
    state.settings.musicVolume = Math.max(0, Math.min(1, num(state.settings.musicVolume, 0.32)));
    state.settings.ambientVolume = Math.max(0, Math.min(1, num(state.settings.ambientVolume, 0.45)));
    const simSpd = Number(state.settings.simSpeed);
    state.settings.simSpeed = simSpd === 0 || simSpd === 1 || simSpd === 2 || simSpd === 3 ? simSpd : 1;
    state.settings.muted = Boolean(state.settings.muted);
    const lastSpd = Number(state.settings.lastSimSpeed);
    state.settings.lastSimSpeed = lastSpd === 1 || lastSpd === 2 || lastSpd === 3 ? lastSpd : 1;
    const mRot = Number(state.settings.mapRotation);
    state.settings.mapRotation = mRot === 0 || mRot === 1 || mRot === 2 || mRot === 3 ? mRot : 0;
    state.settings.cameraView = state.settings.cameraView === 'topdown' ? 'topdown' : 'iso';
    state.settings.showGrid = Boolean(state.settings.showGrid);
    state.settings.showHoleLines = state.settings.showHoleLines !== false;
    state.settings.showBubbles = state.settings.showBubbles !== false;
    state.settings.showGuests = state.settings.showGuests !== false;

    refreshOwnedTiles(state);
    recalculateAllHoles(state);
    addNews(state, `Loaded "${state.courseName}" (Day ${state.economy.day}).`, 'good');
    return state;
  } catch {
    return null;
  }
}
