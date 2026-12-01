import { BIOMES, BUILDING_INFO, getUnlockMessage, isToolLocked, PROP_INFO, TERRAIN_INFO } from '../data/catalog';
import type { BiomeTheme, BuildingType, GameState, HoleDesignTemplate, PropType, StaffRole, TerrainType, ToolId } from '../types';

const HOLE_TOOL_SPECS: Partial<Record<ToolId, { label: string; template: HoleDesignTemplate; cost: number }>> = {
  hole_tee: { label: 'New Hole', template: 'classic', cost: 450 },
  hole_green: { label: 'New Hole', template: 'classic', cost: 450 },
  hole_dogleg_l: { label: 'Dogleg Left', template: 'dogleg_l', cost: 650 },
  hole_dogleg_r: { label: 'Dogleg Right', template: 'dogleg_r', cost: 650 },
  hole_double_dogleg: { label: 'S-Curve Double Dogleg', template: 'double_dogleg', cost: 750 },
  hole_island: { label: 'Island Green', template: 'island_green', cost: 850 },
  hole_peninsula_green: { label: 'Peninsula Green', template: 'peninsula_green', cost: 800 },
  hole_water_carry: { label: 'Water Carry', template: 'water_carry', cost: 750 },
  hole_split: { label: 'Split Fairway', template: 'split_fairway', cost: 650 },
  hole_bunker_gauntlet: { label: 'Links Gauntlet', template: 'bunker_gauntlet', cost: 700 },
  hole_elevated_ridge: { label: 'Elevated Vista', template: 'elevated_ridge', cost: 700 },
};
import { audioEngine, type SfxKey } from './audioEngine';
import { captureSnapshot, pushUndoSnapshot } from './historyEngine';
import {
  addNews,
  canPlacePropAt,
  createHole,
  deleteHoleById,
  getBridgePathOrientation,
  getDefaultBridgeProp,
  getTile,
  placeBuildingOnMap,
  recalculateAllHoles,
  refreshOwnedTiles,
  refundAndClearProp,
} from './mapEngine';
import { proceduralSprites } from './proceduralSprites';

export interface ToolActionResult {
  changed: boolean;
  message?: string;
  skipUndo?: boolean;
}

export function getStaffRoleLabel(role: StaffRole): string {
  return role === 'drinkcart'
    ? 'Drink Cart'
    : role === 'marshal'
    ? 'Course Marshal'
    : role === 'caddy'
    ? 'Pro Caddy'
    : 'Groundskeeper';
}

export function moveBuilding(
  state: GameState,
  buildingId: string,
  targetX: number,
  targetY: number
): { ok: boolean; message: string } {
  const b = state.buildings.find((x) => x.id === buildingId);
  if (!b) return { ok: false, message: 'Building not found.' };

  const size = b.size;
  let touchesWater = false;
  for (let dy = 0; dy < size; dy++) {
    for (let dx = 0; dx < size; dx++) {
      const t = getTile(state, targetX + dx, targetY + dy);
      if (!t || !t.owned) return { ok: false, message: 'Move target must be inside owned land.' };
      if (t.buildingId && t.buildingId !== buildingId) {
        return { ok: false, message: 'That space is occupied by another building.' };
      }
      if (t.terrain === 'water') {
        touchesWater = true;
        if (b.type !== 'marina') {
          return { ok: false, message: 'Cannot move this building onto water.' };
        }
      }
      if (t.terrain === 'tee' || t.terrain === 'green') {
        return { ok: false, message: 'Cannot move a building onto a tee or green.' };
      }
      if (t.holeId) {
        return { ok: false, message: 'Cannot move a building onto a hole.' };
      }
    }
  }
  if (b.type === 'marina' && !touchesWater) {
    for (let dy = -1; dy <= size; dy++) {
      for (let dx = -1; dx <= size; dx++) {
        const nb = getTile(state, targetX + dx, targetY + dy);
        if (nb && nb.terrain === 'water') touchesWater = true;
      }
    }
    if (!touchesWater) {
      return { ok: false, message: 'Marina must be placed on or right beside water.' };
    }
  }

  let elevSum = 0;
  let elevCnt = 0;
  for (let dy = 0; dy < size; dy++) {
    for (let dx = 0; dx < size; dx++) {
      const t = getTile(state, targetX + dx, targetY + dy)!;
      if (t.terrain !== 'water') {
        elevSum += t.elevation;
        elevCnt++;
      }
    }
  }
  const baseElev = elevCnt > 0 ? Math.max(1, Math.round(elevSum / elevCnt)) : 1;

  for (const t of state.tiles) {
    if (t.buildingId === buildingId) t.buildingId = null;
  }

  for (let dy = 0; dy < size; dy++) {
    for (let dx = 0; dx < size; dx++) {
      const t = getTile(state, targetX + dx, targetY + dy)!;
      t.buildingId = buildingId;
      refundAndClearProp(state, t);
      if (t.terrain !== 'water') {
        t.elevation = baseElev;
        t.terrain = 'rough';
      }
    }
  }

  b.x = targetX;
  b.y = targetY;
  recalculateAllHoles(state);
  return { ok: true, message: `${BUILDING_INFO[b.type].label} moved.` };
}

function applyBuilderToolInner(state: GameState, tx: number, ty: number): ToolActionResult {
  const tile = getTile(state, tx, ty);
  if (!tile) return { changed: false };

  const tool = state.selectedTool;

  if (state.assigningStaffZoneId) {
    const s = state.staff.find((x) => x.id === state.assigningStaffZoneId);
    if (!s) {
      state.assigningStaffZoneId = null;
    } else if (!tile.owned || (tile.terrain === 'water' && !tile.prop.startsWith('bridge'))) {
      audioEngine.playSfx('ui_wrong', state.settings);
      return { changed: false, message: 'Click on owned land to assign a patrol area.' };
    } else {
      s.patrolX = tx + 0.5;
      s.patrolY = ty + 0.5;
      s.patrolRadius = s.patrolRadius || 7;
      s.targetX = s.patrolX;
      s.targetY = s.patrolY;
      s.waypoints = undefined;
      state.assigningStaffZoneId = null;
      audioEngine.playSfx('assign_zone', state.settings);
      return { changed: true, message: `Assigned patrol area for ${s.name}.` };
    }
  }

  if (state.movingBuildingId) {
    const b = state.buildings.find((x) => x.id === state.movingBuildingId);
    if (!b) {
      state.movingBuildingId = null;
    } else {
      const res = moveBuilding(state, b.id, tx, ty);
      if (res.ok) {
        state.movingBuildingId = null;
        state.selectedEntityId = b.id;
        state.selectedStaffId = null;
        audioEngine.playSfx('move_building', state.settings);
      } else {
        audioEngine.playSfx('ui_wrong', state.settings);
      }
      return { changed: res.ok, message: res.message };
    }
  }

  if (tool === 'select') {
    const nearStaff = state.staff
      .map((s) => ({ s, d: Math.hypot(s.x - (tx + 0.5), s.y - (ty + 0.5)) }))
      .filter((item) => item.d < 1.6)
      .sort((a, b) => a.d - b.d)[0];
    if (nearStaff) {
      state.selectedStaffId = nearStaff.s.id;
      state.selectedEntityId = null;
      audioEngine.playSfx('ui_select', state.settings);
      return {
        changed: true,
        skipUndo: true,
        message: `${nearStaff.s.name} — ${getStaffRoleLabel(nearStaff.s.role)}, Lv.${nearStaff.s.level || 1} (${nearStaff.s.wage} per day)`,
      };
    }

    if (tile.buildingId) {
      state.selectedEntityId = tile.buildingId;
      state.selectedStaffId = null;
      const b = state.buildings.find((x) => x.id === tile.buildingId);
      if (b) {
        audioEngine.playSfx('ui_select', state.settings);
        return {
          changed: true,
          skipUndo: true,
          message: `${BUILDING_INFO[b.type].label} — ${BUILDING_INFO[b.type].description}`,
        };
      }
    }

    if (tile.holeId) {
      const h = state.holes.find((x) => x.id === tile.holeId);
      if (h) {
        audioEngine.playSfx('ui_select', state.settings);
        return {
          changed: false,
          message: `Hole #${h.number} "${h.name}" — Par ${h.ratings.par}, ${h.ratings.yards} yds (${h.ratings.overall.toFixed(1)}★)`,
        };
      }
    }

    if (state.selectedEntityId || state.selectedStaffId) {
      state.selectedEntityId = null;
      state.selectedStaffId = null;
      return { changed: true, skipUndo: true };
    }
    return { changed: false };
  }

  if (tool === 'rotate') {
    if (tile.buildingId) {
      const b = state.buildings.find((x) => x.id === tile.buildingId);
      if (b) {
        b.rotation = (((b.rotation ?? 0) + 1) % 4) as 0 | 1 | 2 | 3;
        state.selectedEntityId = b.id;
        audioEngine.playSfx('ui_rotate', state.settings);
        return { changed: true, message: `Rotated ${BUILDING_INFO[b.type].label} (${b.rotation * 90}°).` };
      }
    }
    return { changed: false, message: 'Click or tap any building to rotate it 90°.' };
  }

  if (!tile.owned) {
    audioEngine.playSfx('ui_wrong', state.settings);
    return { changed: false, message: 'Outside owned land! Buy expansion parcels in the Resort tab.' };
  }

  if (tool === 'bulldoze') {
    if (tile.buildingId) {
      const idx = state.buildings.findIndex((b) => b.id === tile.buildingId);
      if (idx !== -1) {
        const b = state.buildings[idx];
        if (b.type === 'clubhouse' && state.buildings.filter((x) => x.type === 'clubhouse').length <= 1) {
          audioEngine.playSfx('ui_wrong', state.settings);
          return { changed: false, message: 'Cannot demolish your only Clubhouse!' };
        }
        const refund = Math.round(BUILDING_INFO[b.type].cost * 0.5);
        state.economy.cash += refund;
        for (const t of state.tiles) {
          if (t.buildingId === b.id) {
            t.buildingId = null;
            t.terrain = t.elevation === 0 ? 'water' : 'rough';
          }
        }
        if (state.selectedEntityId === b.id) state.selectedEntityId = null;
        state.buildings.splice(idx, 1);
        recalculateAllHoles(state);
        audioEngine.playSfx('demolish_building', state.settings);
        return { changed: true, message: `Demolished ${BUILDING_INFO[b.type].label} (+$${refund.toLocaleString()}).` };
      }
    }
    if (tile.prop !== 'none') {
      refundAndClearProp(state, tile);
      recalculateAllHoles(state);
      audioEngine.playSfx('clear_turf', state.settings);
      return { changed: true };
    }
    if (tile.holeId) {
      deleteHoleById(state, tile.holeId);
      audioEngine.playSfx('delete_hole', state.settings);
      return { changed: true, message: 'Removed hole.' };
    }
    if (tile.terrain !== 'rough') {
      tile.terrain = 'rough';
      if (tile.elevation === 0) tile.elevation = 1;
      recalculateAllHoles(state);
      audioEngine.playSfx('clear_turf', state.settings);
      return { changed: true };
    }
    return { changed: false };
  }

  const holeSpec = HOLE_TOOL_SPECS[tool];
  if (holeSpec) {
    if (tile.buildingId || tile.terrain === 'water' || tile.holeId) {
      audioEngine.playSfx('ui_wrong', state.settings);
      return { changed: false, message: 'Tee & Green must be placed on clear land.' };
    }
    if (!state.pendingTee) {
      if (state.holes.length >= 18) {
        audioEngine.playSfx('ui_wrong', state.settings);
        return { changed: false, message: 'Maximum 18 holes reached!' };
      }
      state.pendingTee = { x: tx, y: ty };
      audioEngine.playSfx('place_tee', state.settings);
      return {
        changed: true,
        skipUndo: true,
        message: `${holeSpec.label} Tee marked! Now click where you want the Green & Flag (4+ tiles away).`,
      };
    } else {
      const dist = Math.hypot(tx - state.pendingTee.x, ty - state.pendingTee.y);
      if (dist < 4) {
        audioEngine.playSfx('ui_wrong', state.settings);
        return { changed: false, message: 'Place the Green at least 4 tiles away from the Tee.' };
      }
      const { template, cost } = holeSpec;
      if (state.economy.cash < cost) {
        audioEngine.playSfx('ui_wrong', state.settings);
        return { changed: false, message: `Need $${cost} to construct this hole.` };
      }
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const gt = getTile(state, tx + ox, ty + oy);
          if (gt && gt.holeId) {
            audioEngine.playSfx('ui_wrong', state.settings);
            return { changed: false, message: 'The green overlaps an existing hole. Pick another spot.' };
          }
        }
      }
      const hole = createHole(state, state.pendingTee.x, state.pendingTee.y, tx, ty, template);
      state.pendingTee = null;
      if (hole) {
        state.economy.cash -= cost;
        audioEngine.playSfx('hole_created', state.settings);
        addNews(
          state,
          `Opened Hole #${hole.number} "${hole.name}" (${hole.ratings.archetypeLabel}) — Par ${hole.ratings.par}, ${hole.ratings.yards} yds (${hole.ratings.overall.toFixed(1)}★)!`,
          'good'
        );
        return {
          changed: true,
          message: `Created ${hole.ratings.archetypeLabel} Hole #${hole.number} (Par ${hole.ratings.par}, ${hole.ratings.yards} yds)!`,
        };
      }
      return { changed: false };
    }
  }

  if (tool === 'hole_move_pin') {
    if (tile.terrain !== 'green' || !tile.holeId) {
      audioEngine.playSfx('ui_wrong', state.settings);
      return { changed: false, message: 'Click on an existing Putting Green tile to relocate its Pin.' };
    }
    const hole = state.holes.find((h) => String(h.id) === String(tile.holeId));
    if (!hole) return { changed: false, message: 'Could not find hole for this green.' };
    hole.flagX = tx + 0.5;
    hole.flagY = ty + 0.5;
    recalculateAllHoles(state);
    audioEngine.playSfx('move_pin', state.settings);
    return { changed: true, message: `Relocated Hole #${hole.number} Pin to (${tx}, ${ty}).` };
  }

  if (tool === 'hole_pro_tee') {
    if (tile.buildingId || tile.terrain === 'water' || tile.terrain === 'green' || tile.holeId || tile.terrain === 'tee') {
      audioEngine.playSfx('ui_wrong', state.settings);
      return { changed: false, message: 'Place Championship Tee on clear land away from water & existing holes.' };
    }
    if (state.holes.length === 0) {
      audioEngine.playSfx('ui_wrong', state.settings);
      return { changed: false, message: 'Create a hole first before adding a Back Tee!' };
    }
    let nearest = state.holes[0];
    let bestD = Infinity;
    for (const h of state.holes) {
      const d = Math.hypot(h.teeX - tx, h.teeY - ty);
      if (d < bestD) {
        bestD = d;
        nearest = h;
      }
    }
    if (bestD > 14) {
      audioEngine.playSfx('ui_wrong', state.settings);
      return { changed: false, message: `Click within 14 tiles of an existing Tee (nearest is Hole #${nearest.number}).` };
    }
    const cost = 180;
    if (state.economy.cash < cost) {
      audioEngine.playSfx('ui_wrong', state.settings);
      return { changed: false, message: `Need $${cost} to build Championship Back Tee.` };
    }
    state.economy.cash -= cost;
    tile.terrain = 'tee';
    tile.holeId = nearest.id;
    tile.wear = 0;
    refundAndClearProp(state, tile);
    nearest.teeX = tx;
    nearest.teeY = ty;
    recalculateAllHoles(state);
    audioEngine.playSfx('place_tee', state.settings);
    return {
      changed: true,
      message: `Extended Hole #${nearest.number} Back Tee — now Par ${nearest.ratings.par}, ${nearest.ratings.yards} yds!`,
    };
  }

  if (tool === 'hole_delete') {
    if (tile.holeId) {
      deleteHoleById(state, tile.holeId);
      audioEngine.playSfx('delete_hole', state.settings);
      return { changed: true, message: 'Deleted hole.' };
    }
    const near = state.holes.find(
      (h) => Math.hypot(h.teeX - tx, h.teeY - ty) < 2.2 || Math.hypot(h.greenX - tx, h.greenY - ty) < 2.2
    );
    if (near) {
      deleteHoleById(state, near.id);
      audioEngine.playSfx('delete_hole', state.settings);
      return { changed: true, message: `Deleted Hole #${near.number}.` };
    }
    return { changed: false };
  }

  if (tool.startsWith('terrain_')) {
    const terrain = tool.replace('terrain_', '') as TerrainType;
    const tinfo = TERRAIN_INFO[terrain];
    const radius = state.brushSize - 1;
    let painted = 0;
    let placedBridge = false;
    let blockedByCash = false;

    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const ft = getTile(state, tx + dx, ty + dy);
        if (!ft || !ft.owned || ft.buildingId || ft.terrain === 'tee' || ft.terrain === 'green') continue;
        if (ft.terrain === terrain) continue;
        if (terrain === 'path' && ft.terrain === 'water') {
          const nextRot = getBridgePathOrientation(state, ft.x, ft.y);
          if (ft.prop.startsWith('bridge')) {
            if (ft.rot !== nextRot || ft.variant !== nextRot) {
              ft.variant = nextRot;
              ft.rot = nextRot;
              painted++;
              placedBridge = true;
            }
            continue;
          }
          const bridgeProp = getDefaultBridgeProp(state);
          const bridgeCost = PROP_INFO[bridgeProp].cost;
          if (state.economy.cash < bridgeCost) {
            blockedByCash = true;
            break;
          }
          state.economy.cash -= bridgeCost;
          ft.prop = bridgeProp;
          ft.variant = nextRot;
          ft.rot = nextRot;
          painted++;
          placedBridge = true;
          continue;
        }
        if (state.economy.cash < tinfo.cost) {
          blockedByCash = true;
          break;
        }

        ft.terrain = terrain;
        ft.wear = 0;
        if (terrain === 'water') {
          ft.elevation = 0;
          if (!ft.prop.startsWith('bridge')) refundAndClearProp(state, ft);
        } else {
          if (ft.elevation === 0) ft.elevation = 1;
          if (terrain === 'fairway' || terrain === 'sand' || ft.prop.startsWith('bridge') || ft.prop === 'sailboat') {
            refundAndClearProp(state, ft);
          }
        }
        state.economy.cash -= tinfo.cost;
        painted++;
      }
    }

    if (painted > 0) {
      recalculateAllHoles(state);
      audioEngine.playSfx(placedBridge ? 'place_bridge' : (tinfo.soundKey as SfxKey), state.settings);
      return { changed: true };
    }
    if (blockedByCash) {
      audioEngine.playSfx('ui_wrong', state.settings);
      return { changed: false, message: `Need $${tinfo.cost} to paint ${tinfo.label}.` };
    }
    return { changed: false };
  }

  if (tool.startsWith('sculpt_')) {
    const radius = state.brushSize - 1;
    const span = tool === 'sculpt_level' && radius === 0 ? 1 : radius;
    const candidates = [];
    let elevSum = 0;
    let elevCnt = 0;

    for (let dy = -span; dy <= span; dy++) {
      for (let dx = -span; dx <= span; dx++) {
        const ft = getTile(state, tx + dx, ty + dy);
        if (!ft || !ft.owned || ft.buildingId || ft.terrain === 'water') continue;
        candidates.push(ft);
        elevSum += ft.elevation;
        elevCnt++;
      }
    }
    if (!candidates.length) return { changed: false };

    const targetLevel = tool === 'sculpt_level' ? Math.max(1, Math.round(elevSum / Math.max(1, elevCnt))) : 0;
    const costPerTile = 35;
    let sculpted = 0;

    for (const ft of candidates) {
      if (state.economy.cash < costPerTile) break;
      const prev = ft.elevation;
      if (tool === 'sculpt_raise') ft.elevation = Math.min(5, ft.elevation + 1);
      else if (tool === 'sculpt_lower') ft.elevation = Math.max(1, ft.elevation - 1);
      else if (tool === 'sculpt_level') ft.elevation = targetLevel;

      if (ft.elevation !== prev) {
        state.economy.cash -= costPerTile;
        sculpted++;
      }
    }

    if (sculpted > 0) {
      recalculateAllHoles(state);
      const sfx: SfxKey =
        tool === 'sculpt_raise' ? 'sculpt_raise' : tool === 'sculpt_lower' ? 'sculpt_lower' : 'sculpt_level';
      audioEngine.playSfx(sfx, state.settings);
      const verb = tool === 'sculpt_raise' ? 'Raised' : tool === 'sculpt_lower' ? 'Lowered' : 'Flattened';
      const suffix = tool === 'sculpt_level' ? ` to level ${targetLevel}` : '';
      return { changed: true, message: `${verb} ${sculpted} tile${sculpted === 1 ? '' : 's'}${suffix}.` };
    }
    return {
      changed: false,
      message: tool === 'sculpt_level' ? 'That area is already level.' : 'Nothing to change here.',
    };
  }

  if (tool.startsWith('prop_')) {
    if (isToolLocked(state, tool)) {
      audioEngine.playSfx('ui_wrong', state.settings);
      return { changed: false, message: getUnlockMessage(tool) };
    }
    let prop: PropType;
    if (tool === 'prop_tree_auto') {
      const pool = BIOMES[state.theme].treePool;
      prop = pool[Math.floor(Math.random() * pool.length)];
    } else {
      prop = tool.replace('prop_', '') as PropType;
    }

    const check = canPlacePropAt(state, prop, tx, ty, true);
    if (!check.ok) {
      audioEngine.playSfx('ui_wrong', state.settings);
      return { changed: false, message: check.reason };
    }

    const pinfo = PROP_INFO[prop];
    tile.prop = prop;
    if (prop.startsWith('bridge')) {
      const bRot = state.buildingRotation & 1 ? 1 : 2;
      tile.variant = bRot;
      tile.rot = bRot;
    } else {
      tile.variant = state.buildingRotation & 3;
      tile.rot = state.buildingRotation & 3;
    }
    if (pinfo.isLandmark && tile.terrain !== 'water' && tile.terrain !== 'rock') {
      tile.terrain = 'rough';
      if (tile.elevation < 1) tile.elevation = 1;
    }
    state.economy.cash -= pinfo.cost;
    recalculateAllHoles(state);
    const propSfx: SfxKey = prop.startsWith('bridge')
      ? 'place_bridge'
      : prop === 'fountain'
      ? 'place_fountain'
      : prop === 'sailboat'
      ? 'place_water'
      : pinfo.isLandmark
      ? 'place_landmark'
      : pinfo.isTree || prop === 'shrub'
      ? 'tree_sprout'
      : 'place_prop';
    audioEngine.playSfx(propSfx, state.settings);
    return { changed: true };
  }

  if (tool.startsWith('bldg_')) {
    if (isToolLocked(state, tool)) {
      audioEngine.playSfx('ui_wrong', state.settings);
      return { changed: false, message: getUnlockMessage(tool) };
    }
    const btype = tool.replace('bldg_', '') as BuildingType;
    const res = placeBuildingOnMap(state, btype, tx, ty, true, state.buildingRotation);
    if (res.ok) {
      audioEngine.playSfx('place_building', state.settings);
      addNews(state, `Built ${BUILDING_INFO[btype].label}! Course appeal & capacity increased.`, 'good');
      return { changed: true, message: `Built ${BUILDING_INFO[btype].label}!` };
    } else {
      audioEngine.playSfx('ui_wrong', state.settings);
      return { changed: false, message: res.reason };
    }
  }

  return { changed: false };
}

export function applyBuilderTool(state: GameState, tx: number, ty: number): ToolActionResult {
  const snap = captureSnapshot(state);
  const res = applyBuilderToolInner(state, tx, ty);
  if (res && res.changed && !res.skipUndo) {
    pushUndoSnapshot(snap);
    window.__cozyGolfDirty = true;
  }
  return res;
}

export function removeTerrainBrush(state: GameState, tx: number, ty: number): { changed: boolean; message: string } {
  const snap = captureSnapshot(state);
  const radius = state.brushSize - 1;
  let removed = 0;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const t = getTile(state, tx + dx, ty + dy);
      if (!t || !t.owned || t.buildingId || t.holeId || t.terrain === 'tee' || t.terrain === 'green') continue;
      const hadWork = t.terrain !== 'rough' || t.prop !== 'none';
      if (t.prop !== 'none') refundAndClearProp(state, t);
      t.terrain = 'rough';
      t.elevation = Math.max(1, t.elevation);
      t.wear = 0;
      t.prop = 'none';
      if (hadWork) removed++;
    }
  }
  if (!removed) return { changed: false, message: 'Nothing to remove.' };
  pushUndoSnapshot(snap);
  window.__cozyGolfDirty = true;
  recalculateAllHoles(state);
  audioEngine.playSfx('clear_turf', state.settings);
  return { changed: true, message: 'Terrain removed.' };
}

export function lowerTerrainBrush(state: GameState, tx: number, ty: number): { changed: boolean; message: string } {
  const snap = captureSnapshot(state);
  const radius = state.brushSize - 1;
  let lowered = 0;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const t = getTile(state, tx + dx, ty + dy);
      if (!t || !t.owned || t.buildingId || t.terrain === 'water' || t.elevation <= 1) continue;
      t.elevation -= 1;
      lowered++;
    }
  }
  if (!lowered) return { changed: false, message: 'Already at ground level.' };
  pushUndoSnapshot(snap);
  window.__cozyGolfDirty = true;
  recalculateAllHoles(state);
  audioEngine.playSfx('sculpt_lower', state.settings);
  return { changed: true, message: 'Terrain lowered.' };
}

export function hireStaff(state: GameState, role: StaffRole): { ok: boolean; message: string } {
  const hireCost = role === 'groundskeeper' ? 400 : role === 'drinkcart' ? 600 : role === 'caddy' ? 550 : 500;
  const wage = role === 'groundskeeper' ? 75 : role === 'drinkcart' ? 95 : role === 'caddy' ? 90 : 85;
  if (state.economy.cash < hireCost) {
    audioEngine.playSfx('ui_wrong', state.settings);
    return { ok: false, message: `Need $${hireCost} hiring bonus.` };
  }
  const names: Record<StaffRole, string[]> = {
    groundskeeper: ['Carl Turfman', 'Mower Mike', 'Gail Greens', 'Sod Sam'],
    drinkcart: ['Bev Wheels', 'Sunny Sipper', 'Toby Tonic', 'Mina Mixer'],
    marshal: ['Sheriff Pace', 'Ranger Rick', 'Diane Tee', 'Major Par'],
    caddy: ['Caddy Carl', 'Loopy Lou', 'Bagman Ben', 'Ace Annie'],
  };
  const pool = names[role];
  const name = pool[state.staff.length % pool.length];
  const ch = state.buildings.find((b) => b.type === 'clubhouse');
  const sx = ch ? ch.x + 1 : 15;
  const sy = ch ? ch.y + 1 : 28;

  state.economy.cash -= hireCost;
  state.staff.push({
    id: `staff_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    role,
    level: 1,
    name,
    x: sx,
    y: sy,
    targetX: sx + 3,
    targetY: sy - 3,
    wage,
    animPhase: 0,
  });
  audioEngine.playSfx('hire_staff', state.settings);
  addNews(state, `Hired ${name} (${getStaffRoleLabel(role)}) — $${wage}/day.`, 'info');
  return { ok: true, message: `Hired ${name}!` };
}

export function getStaffUpgradeCost(role: StaffRole, currentLevel: number): number {
  const base = role === 'drinkcart' ? 450 : role === 'caddy' ? 400 : role === 'marshal' ? 380 : 320;
  return Math.round(base * Math.max(1, currentLevel));
}

export function upgradeStaff(state: GameState, staffId: string, silent = false): { ok: boolean; message: string } {
  const s = state.staff.find((x) => x.id === staffId);
  if (!s) return { ok: false, message: 'Staff member not found.' };
  const lv = s.level || 1;
  if (lv >= 5) {
    if (!silent) audioEngine.playSfx('ui_wrong', state.settings);
    return { ok: false, message: `${s.name} is already fully upgraded.` };
  }
  const cost = getStaffUpgradeCost(s.role, lv);
  if (state.economy.cash < cost) {
    if (!silent) audioEngine.playSfx('ui_wrong', state.settings);
    return { ok: false, message: `Need $${cost.toLocaleString()} to upgrade ${s.name}.` };
  }
  state.economy.cash -= cost;
  s.level = lv + 1;
  s.wage = Math.round(s.wage * 1.08);
  if (!silent) audioEngine.playSfx('upgrade_staff', state.settings);
  addNews(state, `${s.name} promoted to Level ${s.level}!`, 'good');
  return { ok: true, message: `${s.name} upgraded to Level ${s.level}.` };
}

export function getBuildingUpgradeCost(type: BuildingType, currentLevel: number): number {
  return Math.round(BUILDING_INFO[type].cost * 0.55 * Math.max(1, currentLevel));
}

export function upgradeBuilding(state: GameState, buildingId: string, silent = false): { ok: boolean; message: string } {
  const b = state.buildings.find((x) => x.id === buildingId);
  if (!b) return { ok: false, message: 'Building not found.' };
  const lv = b.level || 1;
  if (lv >= 6) {
    if (!silent) audioEngine.playSfx('ui_wrong', state.settings);
    return { ok: false, message: `${BUILDING_INFO[b.type].label} is already fully upgraded.` };
  }
  const cost = getBuildingUpgradeCost(b.type, lv);
  if (state.economy.cash < cost) {
    if (!silent) audioEngine.playSfx('ui_wrong', state.settings);
    return { ok: false, message: `Need $${cost.toLocaleString()} to upgrade ${BUILDING_INFO[b.type].label}.` };
  }
  state.economy.cash -= cost;
  b.level = lv + 1;
  recalculateAllHoles(state);
  if (!silent) audioEngine.playSfx('upgrade_building', state.settings);
  addNews(state, `${BUILDING_INFO[b.type].label} upgraded to Level ${b.level}!`, 'good');
  return { ok: true, message: `${BUILDING_INFO[b.type].label} upgraded to Level ${b.level}.` };
}

export function demolishBuilding(state: GameState, buildingId: string): { ok: boolean; message: string } {
  const idx = state.buildings.findIndex((b) => b.id === buildingId);
  if (idx === -1) return { ok: false, message: 'Building not found.' };
  const b = state.buildings[idx];
  if (b.type === 'clubhouse' && state.buildings.filter((x) => x.type === 'clubhouse').length <= 1) {
    audioEngine.playSfx('ui_wrong', state.settings);
    return { ok: false, message: 'Cannot demolish your only Clubhouse!' };
  }
  const refund = Math.round(BUILDING_INFO[b.type].cost * 0.5);
  state.economy.cash += refund;
  for (const t of state.tiles) {
    if (t.buildingId === b.id) {
      t.buildingId = null;
      t.terrain = t.elevation === 0 ? 'water' : 'rough';
    }
  }
  state.buildings.splice(idx, 1);
  if (state.selectedEntityId === b.id) state.selectedEntityId = null;
  if (state.movingBuildingId === b.id) state.movingBuildingId = null;
  recalculateAllHoles(state);
  audioEngine.playSfx('demolish_building', state.settings);
  return { ok: true, message: `Sold ${BUILDING_INFO[b.type].label} (+$${refund.toLocaleString()}).` };
}

export function fireStaff(state: GameState, staffId: string): void {
  const idx = state.staff.findIndex((s) => s.id === staffId);
  if (idx !== -1) {
    const [removed] = state.staff.splice(idx, 1);
    addNews(state, `Dismissed ${removed.name}.`, 'info');
    audioEngine.playSfx('fire_staff', state.settings);
  }
}

export function buyLandParcel(
  state: GameState,
  side: 'north' | 'south' | 'east' | 'west'
): { ok: boolean; message: string } {
  const cost = 12000;
  if (state.economy.unlockedParcels[side]) {
    return { ok: false, message: 'Already owned.' };
  }
  if (state.economy.cash < cost) {
    audioEngine.playSfx('ui_wrong', state.settings);
    return { ok: false, message: `Need $${cost.toLocaleString()} to buy the ${side} parcel.` };
  }
  state.economy.cash -= cost;
  state.economy.unlockedParcels[side] = true;
  refreshOwnedTiles(state);
  audioEngine.playSfx('land_expand', state.settings);
  addNews(state, `Expanded resort! Purchased ${side.toUpperCase()} land parcel for $${cost.toLocaleString()}.`, 'good');
  return { ok: true, message: `Unlocked ${side} land parcel!` };
}

export function switchBiomeTheme(state: GameState, newTheme: BiomeTheme): void {
  if (state.theme === newTheme) return;
  const oldPool = new Set(BIOMES[state.theme].treePool);
  const newPool = BIOMES[newTheme].treePool;
  state.theme = newTheme;
  proceduralSprites.evictThemeCaches();

  for (const t of state.tiles) {
    if (oldPool.has(t.prop)) {
      t.prop = newPool[t.variant % newPool.length];
    }
  }
  audioEngine.syncMusic(newTheme, state.settings);
  audioEngine.playSfx('place_flower', state.settings);
  addNews(state, `Switched resort environment to ${BIOMES[newTheme].name}!`, 'info');
}
