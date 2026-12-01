import type { BiomeTheme, TerrainType } from '../types';
import { TILE_H, TILE_W } from './isoMath';

export interface AnimFrameRect {
  img: HTMLImageElement;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export class OriginalAssetStore {
  sprites = new Map<string, HTMLImageElement>();
  animStrips = new Map<string, HTMLImageElement>();
  textures = new Map<string, HTMLImageElement>();
  patterns = new Map<string, CanvasPattern>();
  diamondTiles = new Map<string, HTMLCanvasElement>();
  loaded = false;

  loadAll(): void {
    // Cozy Golf runs 100% procedurally with zero external asset dependencies.
    this.loaded = true;
  }

  buildDiamondTile(theme: BiomeTheme, texKey: string, img: HTMLImageElement): void {
    const c = document.createElement('canvas');
    c.width = TILE_W + 2;
    c.height = TILE_H + 2;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    const cx = c.width / 2;
    const cy = c.height / 2;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx, cy - TILE_H / 2 - 0.5);
    ctx.lineTo(cx + TILE_W / 2 + 0.5, cy);
    ctx.lineTo(cx, cy + TILE_H / 2 + 0.5);
    ctx.lineTo(cx - TILE_W / 2 - 0.5, cy);
    ctx.closePath();
    ctx.clip();

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    ctx.restore();

    this.diamondTiles.set(`${theme}:${texKey}`, c);
  }

  getSprite(key: string): HTMLImageElement | null {
    return this.sprites.get(key) ?? null;
  }

  getAnimFrame(key: string, frameIdx: number, totalFrames = 8): AnimFrameRect | null {
    const img = this.animStrips.get(key);
    if (!img || img.width === 0 || img.height === 0) return null;
    const sw = Math.floor(img.width / totalFrames);
    const sh = img.height;
    const idx = ((frameIdx % totalFrames) + totalFrames) % totalFrames;
    return {
      img,
      sx: idx * sw,
      sy: 0,
      sw,
      sh,
    };
  }

  getTexturePattern(
    ctx: CanvasRenderingContext2D,
    theme: BiomeTheme,
    terrain: TerrainType | 'cliff',
    alt: boolean
  ): CanvasPattern | null {
    let texKey: string = terrain;
    if (terrain === 'fairway' && alt) texKey = 'fairway_alt';
    else if (terrain === 'water' && alt) texKey = 'water_deep';

    const cacheKey = `${theme}:${texKey}`;
    const existing = this.patterns.get(cacheKey);
    if (existing) return existing;

    const img = this.textures.get(cacheKey) ?? this.textures.get(`${theme}:${terrain}`);
    if (!img) return null;
    const pat = ctx.createPattern(img, 'repeat');
    if (pat) {
      this.patterns.set(cacheKey, pat);
    }
    return pat;
  }

  getDiamondTile(theme: BiomeTheme, terrain: TerrainType, alt: boolean): HTMLCanvasElement | null {
    if (terrain === 'fairway' && alt) {
      return this.diamondTiles.get(`${theme}:fairway_alt`) ?? this.diamondTiles.get(`${theme}:fairway`) ?? null;
    }
    if (terrain === 'water' && alt) {
      return this.diamondTiles.get(`${theme}:water_deep`) ?? this.diamondTiles.get(`${theme}:water`) ?? null;
    }
    return this.diamondTiles.get(`${theme}:${terrain}`) ?? null;
  }
}

export const originalAssets = new OriginalAssetStore();
