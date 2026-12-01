# Cozy Golf — Source & Portable Build

TypeScript + Vite source project for **Cozy Golf**, producing the single-click, zero-external-dependency portable build at `../Play Cozy Golf.html`.

## Architecture

- `src/types.ts` — Core game state, tiles, holes, buildings, staff, golfer/ball simulation, and save metadata types.
- `src/data/catalog.ts` — Biomes, terrain definitions, scenery/bridge props, buildings, golf clubs, tournaments, golfer presets, and hole names.
- `src/engine/` — Simulation, physics, procedural buildings/sprites, isometric math (with 4-way map rotation), 30-step undo/redo history, 6-slot + autosave persistence, procedural Web Audio SFX/music, VFX, and Canvas 2D renderer.
- `src/ui/icons.ts` & `src/style.css` — Inline SVG UI icon set and responsive desktop/mobile HUD styles.
- `src/main.ts` — HUD, selection card, mobile radial fan menu, modals, input handling, and game loop.
- `scripts/build_standalone.py` — Pure-stdlib bundler that inlines `dist/assets/*.css` and `dist/assets/*.js` into `../Play Cozy Golf.html` and verifies zero external dependencies.

## Commands

Run from `cozy-golf-web/`:

```bash
npm run dev      # Start Vite dev server
npm run build    # Type-check (tsc), bundle (vite build), and regenerate ../Play Cozy Golf.html
```
