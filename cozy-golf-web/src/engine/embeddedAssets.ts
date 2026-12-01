declare global {
  interface Window {
    __COZY_GOLF_ASSETS__?: Record<string, string>;
    __cozyGolfDirty?: boolean;
  }
}

const TRANSPARENT_PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
const blobUrlCache = new Map<string, string>();
const memoryStorage = new Map<string, string>();

/**
 * Resolves any legacy asset path against window.__COZY_GOLF_ASSETS__, returning a
 * self-contained data URI fallback so zero external asset requests are ever made.
 */
export function resolveOriginalAssetUrl(relPath: string): string {
  const clean = relPath
    .replace(/\\/g, '/')
    .replace(/^\.?\/?/, '')
    .replace(/^assets\/original\//, '');

  const embedded = window.__COZY_GOLF_ASSETS__?.[clean];
  if (!embedded) {
    return TRANSPARENT_PIXEL;
  }

  if (clean.startsWith('sounds/')) {
    const cached = blobUrlCache.get(clean);
    if (cached) return cached;
    try {
      const comma = embedded.indexOf(',');
      if (comma !== -1) {
        const b64 = embedded.slice(comma + 1);
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
          bytes[i] = bin.charCodeAt(i);
        }
        const mime = embedded.slice(5, embedded.indexOf(';')) || 'audio/wav';
        const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
        blobUrlCache.set(clean, url);
        return url;
      }
    } catch {
      return embedded;
    }
  }

  return embedded;
}

export function isStandaloneEmbeddedBuild(): boolean {
  return Boolean(window.__COZY_GOLF_ASSETS__);
}

export function safeStorageGet(key: string): string | null {
  if (memoryStorage.has(key)) {
    return memoryStorage.get(key) ?? null;
  }
  try {
    return window.localStorage.getItem(key);
  } catch {
    return memoryStorage.get(key) ?? null;
  }
}

export function safeStorageSet(key: string, val: string): boolean {
  try {
    window.localStorage.setItem(key, val);
    memoryStorage.delete(key);
    return true;
  } catch {
    memoryStorage.set(key, val);
    return false;
  }
}

export function safeStorageRemove(key: string): void {
  memoryStorage.delete(key);
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore storage errors
  }
}
