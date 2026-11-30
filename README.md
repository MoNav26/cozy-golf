# Cozy Golf — Portable Edition

A single-file, browser-based isometric golf resort designer and golf game.

Design and sculpt a course, place tees/greens/hazards, build resort facilities, then play your own holes or host championships. Everything runs locally from one HTML file.

## Play online

**https://monav26.github.io/cozy-golf/**

## Play locally

Open `index.html` in a modern browser (Chrome or Edge recommended).

On Windows you can also double-click:

- `Play Cozy Golf (App Window).bat`

The launcher opens the game in a clean app-style browser window.

## Features

- Terrain sculpting, fairways, greens, bunkers, water, paths and trees
- Hole builder with Classic, Dogleg, Island Green and Split Fairway templates
- Full 3D-style isometric resort with elevation and depth sorting
- Play mode with clubs, shot shapes, wind, slopes, putting and scoring
- Resort economy, staff, buildings, tournaments and career progression
- Ten architectural building types with three palettes each (🎨 or `T` while placing), rebuilt from coherent isometric geometry
- Course-growth unlocks: buildings and landmark props unlock at course-rating/hole milestones
- Employee Levels 1–5 and facility Levels 1–3, with paid upgrades that improve output
- Automatic bridges wherever cart paths cross water, in Stone, Wooden and Rope styles
- Random New Resort generator: six spaced holes covering all five hole types, with fresh terrain, clubhouse placement and routing\n- Blank Resort option: naturally populated, ungenerated land with ponds, trees and rolling terrain but no holes or buildings\n- Title screen from the top-bar 🏠 button or Settings, with Continue, New Generated Resort and Blank Resort choices
- 90° map rotation (button or `M` key), including minimap and hit-testing
- Rotate buildings, benches, bridges and other directional props while placing them (`R` or ↻)
- Undo/redo (`Ctrl+Z` / `Ctrl+Y` or `Ctrl+Shift+Z`)
- Right-click terrain tools to delete terrain; right-click terraforming tools to lower land
- Props can be placed on paths, including trees, benches and path-side items
- Move existing buildings with undo support\n- Mobile fan-out quick menu and touch Undo/Redo\n- Touch roof/facade selection, visible Select label and Done action\n- Player skills to 20/20 and buildings to Level 6\n- World selection cards for buildings and staff with income/wage stats and Upgrade/Sell/Fire\n- Dedicated touch Pause/Resume button beside speed\n- Cross-platform inline SVG icon set (no emoji-font dependence)\n- Dynamic menu sizing that stays inside the viewport at all tested phone/tablet/desktop resolutions\n- Guests ON/OFF visibility setting (economy continues either way)\n- Mobile-friendly compact layout
- Six named save slots plus a periodic/on-close autosave safety copy
- JSON export/import for individual course files
- Modern procedural visuals and Web Audio

## Technical

- Single `index.html` (~301 KB)
- No external images, fonts, audio files or network requests
- Progressively drawn isometric terrain, buildings, trees and props
- Procedural sound effects and music via Web Audio
- No build step or server required

## Notes

This is an independent, modern-style golf resort game. It does not include or load any original SimGolf/EA art, audio, fonts or other assets. It is not affiliated with or endorsed by Electronic Arts.

The game's saved data is stored in the browser under `cozy_golf_save_v1`.
