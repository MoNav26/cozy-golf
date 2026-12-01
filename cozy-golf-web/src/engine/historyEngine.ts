import type { GameState } from '../types';
import { recalculateAllHoles } from './mapEngine';

const MAX_HISTORY = 30;
const undoStack: string[] = [];
const redoStack: string[] = [];

export function captureSnapshot(state: GameState): string {
  return JSON.stringify({
    tiles: state.tiles,
    holes: state.holes,
    buildings: state.buildings,
    staff: state.staff,
    economy: {
      cash: state.economy.cash,
      greensFee: state.economy.greensFee,
      reputation: state.economy.reputation,
      courseRating: state.economy.courseRating,
      unlockedParcels: state.economy.unlockedParcels,
    },
  });
}

export function applySnapshot(state: GameState, snapJson: string): void {
  const snap = JSON.parse(snapJson) as {
    tiles: GameState['tiles'];
    holes: GameState['holes'];
    buildings: GameState['buildings'];
    staff?: GameState['staff'];
    economy: {
      cash: number;
      greensFee: number;
      reputation: number;
      courseRating: number;
      unlockedParcels?: GameState['economy']['unlockedParcels'];
    };
  };
  state.tiles = snap.tiles;
  state.holes = snap.holes;
  state.buildings = snap.buildings;
  state.staff = snap.staff || state.staff;
  state.economy.cash = snap.economy.cash;
  state.economy.greensFee = snap.economy.greensFee;
  state.economy.reputation = snap.economy.reputation;
  state.economy.courseRating = snap.economy.courseRating;
  state.economy.unlockedParcels = snap.economy.unlockedParcels || state.economy.unlockedParcels;
  state.selectedEntityId = null;
  state.selectedStaffId = null;
  state.movingBuildingId = null;
  state.assigningStaffZoneId = null;
  state.pendingTee = null;
  state.uiFanOpen = false;
  recalculateAllHoles(state);
}

export function pushUndoSnapshot(snap: string): void {
  if (!snap || undoStack[undoStack.length - 1] === snap) return;
  undoStack.push(snap);
  if (undoStack.length > MAX_HISTORY) undoStack.shift();
  redoStack.length = 0;
}

export function clearHistory(): void {
  undoStack.length = 0;
  redoStack.length = 0;
}

export function canUndo(): boolean {
  return undoStack.length > 0;
}

export function canRedo(): boolean {
  return redoStack.length > 0;
}

export function undoState(state: GameState): boolean {
  if (!undoStack.length) return false;
  redoStack.push(captureSnapshot(state));
  const prev = undoStack.pop();
  if (!prev) return false;
  applySnapshot(state, prev);
  window.__cozyGolfDirty = true;
  return true;
}

export function redoState(state: GameState): boolean {
  if (!redoStack.length) return false;
  undoStack.push(captureSnapshot(state));
  const next = redoStack.pop();
  if (!next) return false;
  applySnapshot(state, next);
  window.__cozyGolfDirty = true;
  return true;
}
