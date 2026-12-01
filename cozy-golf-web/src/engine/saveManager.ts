import type { AutosaveSummary, SaveSlotSummary } from '../types';
import { safeStorageGet, safeStorageRemove, safeStorageSet } from './embeddedAssets';

export const SAVE_KEY = 'cozy_golf_save_v1';
export const MAX_SAVE_SLOTS = 6;
export const SLOT_PREFIX = 'cozy_golf_save_v1_slot_';
export const AUTOSAVE_KEY = 'cozy_golf_autosave_v1';

export function slotStorageKey(slot: number): string {
  return `${SLOT_PREFIX}${slot}`;
}

export function wrapSaveEnvelope(rawStateJson: string): string {
  return JSON.stringify({ version: 1, savedAt: Date.now(), data: rawStateJson });
}

export function readSlotRaw(slot: number): string | null {
  const stored = safeStorageGet(slotStorageKey(slot));
  if (stored) {
    try {
      const parsed = JSON.parse(stored) as { data?: unknown } | null;
      if (parsed && typeof parsed.data === 'string') return parsed.data;
    } catch {
      // Legacy un-enveloped string
    }
    return stored;
  }
  if (slot === 1) {
    return safeStorageGet(SAVE_KEY) || null;
  }
  return null;
}

export function getSlotSummary(slot: number): SaveSlotSummary | null {
  const raw = readSlotRaw(slot);
  if (!raw) return null;

  let savedAt = 0;
  try {
    const env = JSON.parse(safeStorageGet(slotStorageKey(slot)) || 'null') as { savedAt?: unknown } | null;
    if (env && Number.isFinite(Number(env.savedAt))) {
      savedAt = Number(env.savedAt);
    }
  } catch {
    // Ignore envelope timestamp parse error
  }

  try {
    const parsed = JSON.parse(raw) as {
      courseName?: string;
      theme?: string;
      holes?: unknown[];
      economy?: { cash?: unknown };
    };
    return {
      n: slot,
      savedAt,
      courseName: parsed.courseName || 'Untitled Course',
      theme: parsed.theme || 'parkland',
      holes: Array.isArray(parsed.holes) ? parsed.holes.length : 0,
      cash: Number(parsed.economy?.cash || 0),
      raw,
    };
  } catch {
    return null;
  }
}

export function readAutosaveRaw(): string | null {
  const stored = safeStorageGet(AUTOSAVE_KEY);
  if (!stored) return null;
  try {
    const parsed = JSON.parse(stored) as { data?: unknown } | null;
    if (parsed && typeof parsed.data === 'string') return parsed.data;
  } catch {
    // Legacy un-enveloped string
  }
  return stored;
}

export function getAutosaveSummary(): AutosaveSummary | null {
  const raw = readAutosaveRaw();
  if (!raw) return null;

  let savedAt = 0;
  try {
    const env = JSON.parse(safeStorageGet(AUTOSAVE_KEY) || 'null') as { savedAt?: unknown } | null;
    if (env && Number.isFinite(Number(env.savedAt))) {
      savedAt = Number(env.savedAt);
    }
  } catch {
    // Ignore envelope timestamp parse error
  }

  try {
    const parsed = JSON.parse(raw) as {
      courseName?: string;
      theme?: string;
      holes?: unknown[];
      economy?: { cash?: unknown };
    };
    return {
      savedAt,
      courseName: parsed.courseName || 'Untitled Course',
      theme: parsed.theme || 'parkland',
      holes: Array.isArray(parsed.holes) ? parsed.holes.length : 0,
      cash: Number(parsed.economy?.cash || 0),
      raw,
    };
  } catch {
    return null;
  }
}

export function saveToSlot(slot: number, rawStateJson: string): boolean {
  return safeStorageSet(slotStorageKey(slot), wrapSaveEnvelope(rawStateJson));
}

export function writeAutosave(rawStateJson: string): boolean {
  return safeStorageSet(AUTOSAVE_KEY, wrapSaveEnvelope(rawStateJson));
}

export function hasAnySave(): boolean {
  if (readAutosaveRaw()) return true;
  for (let slot = 1; slot <= MAX_SAVE_SLOTS; slot++) {
    if (readSlotRaw(slot)) return true;
  }
  return false;
}

export function deleteSlot(slot: number): void {
  safeStorageRemove(slotStorageKey(slot));
  if (slot === 1) {
    safeStorageRemove(SAVE_KEY);
  }
}

export function deleteAutosave(): void {
  safeStorageRemove(AUTOSAVE_KEY);
}

export function formatSaveTime(ts: number): string {
  if (!ts) return 'legacy save';
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}
