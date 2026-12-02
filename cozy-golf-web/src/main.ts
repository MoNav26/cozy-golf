import './style.css';
import { BIOMES, BUILDING_INFO, CLUBS, getUnlockMessage, isToolLocked, PROP_INFO, TERRAIN_INFO, TOURNAMENTS, YARDS_PER_TILE } from './data/catalog';
import { originalAssets } from './engine/assetLoader';
import { audioEngine, type BgmMood } from './engine/audioEngine';
import {
  applyBuilderTool,
  buyLandParcel,
  demolishBuilding,
  fireStaff,
  getBuildingUpgradeCost,
  getStaffRoleLabel,
  getStaffUpgradeCost,
  hireStaff,
  lowerTerrainBrush,
  removeTerrainBrush,
  switchBiomeTheme,
  upgradeBuilding,
  upgradeStaff,
} from './engine/builderEngine';
import { isStandaloneEmbeddedBuild, safeStorageSet } from './engine/embeddedAssets';
import { canRedo, canUndo, captureSnapshot, clearHistory, pushUndoSnapshot, redoState, undoState } from './engine/historyEngine';
import { getInterpolatedElevation, gridToScreen, rotateGridForView, screenToGrid, syncIsoView } from './engine/isoMath';
import {
  createBlankResortState,
  createInitialGameState,
  createRandomResortState,
  deserializeState,
  getDailyUpkeepBreakdown,
  getMaxGolferCapacity,
  getTile,
  serializeState,
} from './engine/mapEngine';
import {
  advanceToNextPlayHole,
  exitPlayMode,
  getPlayerEffectiveLie,
  getPlayerPowerMult,
  getPlayerSweetSpotHalfWidth,
  quickHitShot,
  setPlayAim,
  setPlayClub,
  setPlayShotShape,
  startPlayMode,
  stepPlayMode,
  takeDrivingRangeLesson,
  triggerSwingStep,
  upgradePlayerSkill,
} from './engine/playModeEngine';
import { clearProceduralBuildingCache } from './engine/proceduralBuildings';
import { proceduralSprites } from './engine/proceduralSprites';
import { renderGame, renderMinimapCanvas, resolveVisualMode } from './engine/renderer';
import {
  deleteAutosave,
  deleteSlot,
  formatSaveTime,
  getAutosaveSummary,
  getSlotSummary,
  hasAnySave,
  MAX_SAVE_SLOTS,
  readAutosaveRaw,
  readSlotRaw,
  SAVE_KEY,
  saveToSlot,
  writeAutosave,
} from './engine/saveManager';
import { pickBestClub, scaleSkillWithSoftCap, stepSimulation } from './engine/simulationEngine';
import { vfxEngine } from './engine/vfxEngine';
import type {
  AssetMode,
  BiomeTheme,
  CameraState,
  GameState,
  PlayerSkillKey,
  ShotShape,
  StaffRole,
  ToolCategory,
  ToolId,
  UiTheme,
} from './types';
import { liePreviewSvg, SVG_ICONS, windCompassSvg } from './ui/icons';
import { renderTutorialOverlay, TUTORIAL_STEPS, type TutorialStepId } from './ui/tutorial';

type ModalId = 'none' | 'welcome' | 'settings' | 'resort' | 'tournaments' | 'skills' | 'save' | 'load';

let state: GameState = createInitialGameState('parkland', 'Emerald Valley Golf Resort');
syncIsoView(state);
let modal: ModalId = 'welcome';
let hoverTile: { x: number; y: number } | null = null;
let hoverToolId: ToolId | null = null;
let drawerCollapsed = false;
let mobileDrawerOpen = false;
let isPanning = false;
let isMinimapDragging = false;
let isAimDragging = false;
let isPainting = false;
let desktopSelectClickPending = false;
let rightDragMoved = false;
let rightDownX = 0;
let rightDownY = 0;
let lastRightClickMs = 0;
let lastRightClickX = 0;
let lastRightClickY = 0;
let needsModalBgRender = true;
let panStartX = 0;
let panStartY = 0;
let panCamStartX = 0;
let panCamStartY = 0;
let lastPaintedKey = '';
let lastHudTick = 0;
let lastWindDialKey = '';
let lastNewsKey = '';
let lastScKey = '';
let lastLbKey = '';
let swingNeedleEl: HTMLElement | null = null;
let dragModified = false;
let lastSwingPointerMs = 0;
let toastTimer: number | null = null;
let lastRenderedModal: ModalId = 'none';
type HoleSortMode = 'order' | 'rating' | 'par' | 'yards' | 'name';
let holeSortMode: HoleSortMode = 'order';
const expandedHoleIds = new Set<string>();
let renamingHoleId: string | null = null;
let lastHoleListKey = '';
const expandedStaffIds = new Set<string>();
const expandedBuildingIds = new Set<string>();
const collapsedResortGroups = new Set<string>();
let dockCollapsed = false;
let dockFocused = false;
let staffDockFilter: 'all' | StaffRole = 'all';
let tutorialActive = false;
let tutorialMinimized = false;
let tutorialStepIdx = 0;
const tutorialCompletedSteps = new Set<TutorialStepId>();
let tutorialAutoAdvTimer: number | null = null;
let tutorialStartCam = { x: 0, y: 0, zoom: 1, rot: 0 };
let tutorialStartHoles = 0;
let tutorialStartBuildings = 0;
let tutorialStartStaff = 0;
const selectedSubcat: Record<ToolCategory, string> = {
  terrain: 'all',
  holes: 'all',
  sculpt: 'all',
  scenery: 'all',
  buildings: 'all',
  staff: 'all',
};

const DOCK_SUBCATS: Partial<Record<ToolCategory, ReadonlyArray<readonly [string, string]>>> = {
  terrain: [
    ['all', 'All'],
    ['turf', 'Turf'],
    ['hazards', 'Hazards'],
    ['paths', 'Paths & Decor'],
  ],
  holes: [
    ['all', 'All'],
    ['layouts', 'Fairways'],
    ['signature', 'Signature'],
    ['edit', 'Hole Tools'],
  ],
  scenery: [
    ['all', 'All'],
    ['trees', 'Trees'],
    ['course', 'Course & Borders'],
    ['water', 'Bridges & Water'],
    ['landmarks', 'Landmarks'],
  ],
  buildings: [
    ['all', 'All'],
    ['club', 'Club & Dining'],
    ['play', 'Practice & Play'],
    ['resort', 'Resort & VIP'],
  ],
};

function readUiPref(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeUiPref(key: string, val: string): void {
  try {
    window.localStorage.setItem(key, val);
  } catch {
    // Ignore storage error
  }
}

const UI_THEME_LIST: ReadonlyArray<{ id: UiTheme; label: string; short: string; isLight: boolean; swatch: string }> = [
  { id: 'dark', label: 'Dark Emerald', short: 'Dark Green', isLight: false, swatch: '#1c6b41' },
  { id: 'dark_blue', label: 'Dark Blue', short: 'Dark Blue', isLight: false, swatch: '#20518c' },
  { id: 'light', label: 'Light Blue', short: 'Light Blue', isLight: true, swatch: '#86c5ff' },
  { id: 'light_green', label: 'Light Green', short: 'Light Green', isLight: true, swatch: '#7ee0a6' },
];

function normalizeUiTheme(raw: unknown): UiTheme {
  return raw === 'dark_blue' || raw === 'light' || raw === 'light_green' ? raw : 'dark';
}

function getUiThemeMeta(theme: UiTheme) {
  return UI_THEME_LIST.find((t) => t.id === theme) || UI_THEME_LIST[0];
}

function isLightUiTheme(theme: unknown): boolean {
  return getUiThemeMeta(normalizeUiTheme(theme)).isLight;
}

function syncUiTheme(): void {
  const theme = state.settings.uiTheme
    ? normalizeUiTheme(state.settings.uiTheme)
    : normalizeUiTheme(readUiPref('cozy_golf_ui_theme'));
  state.settings.uiTheme = theme;
  if (typeof state.settings.dockPinned !== 'boolean') {
    const savedPin = readUiPref('cozy_golf_dock_pinned');
    state.settings.dockPinned = savedPin === '1';
  }
  appEl.setAttribute('data-theme', theme);
}

function applyUiTheme(next: UiTheme, rerenderSettings = false): void {
  const meta = getUiThemeMeta(next);
  state.settings.uiTheme = meta.id;
  writeUiPref('cozy_golf_ui_theme', meta.id);
  syncUiTheme();
  audioEngine.playSfx(meta.isLight ? 'ui_toggle_on' : 'ui_toggle_off', state.settings);
  renderHud();
  if (rerenderSettings && (modal === 'settings' || modal === 'welcome')) renderModal();
  showToast(`${meta.label} theme enabled.`);
}

function cycleUiTheme(rerenderSettings = false): void {
  const cur = normalizeUiTheme(state.settings.uiTheme);
  const idx = UI_THEME_LIST.findIndex((t) => t.id === cur);
  const next = UI_THEME_LIST[(idx + 1) % UI_THEME_LIST.length].id;
  applyUiTheme(next, rerenderSettings);
}

function isTutorialDonePref(): boolean {
  return readUiPref('cozy_golf_tutorial_done') === '1';
}

function clearTutorialAutoAdvTimer(): void {
  if (tutorialAutoAdvTimer !== null) {
    window.clearTimeout(tutorialAutoAdvTimer);
    tutorialAutoAdvTimer = null;
  }
}

function syncTutorialHighlight(): void {
  hudRoot.querySelectorAll('.tutorial-highlight').forEach((el) => el.classList.remove('tutorial-highlight'));
  if (!tutorialActive || tutorialMinimized || modal !== 'none') return;
  const step = TUTORIAL_STEPS[tutorialStepIdx];
  if (!step?.highlightSelector) return;
  const target = hudRoot.querySelector(step.highlightSelector);
  if (target) target.classList.add('tutorial-highlight');
}

function startTutorial(): void {
  clearTutorialAutoAdvTimer();
  if (state.playMode.active) {
    exitPlayMode(state);
    centerCameraOnGrid(state.mapWidth / 2, state.mapHeight / 2);
  }
  modal = 'none';
  mobileDrawerOpen = false;
  state.uiFanOpen = false;
  cancelPlacementModes(true);
  tutorialActive = true;
  tutorialMinimized = false;
  tutorialStepIdx = 0;
  tutorialCompletedSteps.clear();
  tutorialStartCam = {
    x: cam.x,
    y: cam.y,
    zoom: cam.zoom,
    rot: state.settings.mapRotation || 0,
  };
  tutorialStartHoles = state.holes.length;
  tutorialStartBuildings = state.buildings.length;
  tutorialStartStaff = state.staff.length;
  audioEngine.playSfx('ui_modal_open', state.settings);
  syncAudioMood();
  renderModal();
  renderHud();
  showToast('Interactive Tutorial started! Complete goals or click Next anytime.');
}

function closeTutorial(completed = false): void {
  clearTutorialAutoAdvTimer();
  tutorialActive = false;
  tutorialMinimized = false;
  hudRoot.querySelectorAll('.tutorial-highlight').forEach((el) => el.classList.remove('tutorial-highlight'));
  writeUiPref('cozy_golf_tutorial_done', '1');
  if (completed) audioEngine.playSfx('ui_toggle_on', state.settings);
  else audioEngine.playSfx('ui_cancel', state.settings);
  renderHud();
  if (completed) {
    showToast('Tutorial complete! Replay anytime from the ? button or Settings.');
  }
}

function markTutorialStepDone(id: TutorialStepId): void {
  if (!tutorialActive || tutorialCompletedSteps.has(id)) return;
  tutorialCompletedSteps.add(id);
  const current = TUTORIAL_STEPS[tutorialStepIdx];
  if (current && current.id === id && id !== 'finish') {
    audioEngine.playSfx('ui_toggle_on', state.settings, { volumeScale: 0.7 });
    renderHud();
    clearTutorialAutoAdvTimer();
    const expectedIdx = tutorialStepIdx;
    tutorialAutoAdvTimer = window.setTimeout(() => {
      tutorialAutoAdvTimer = null;
      if (tutorialActive && tutorialStepIdx === expectedIdx && tutorialStepIdx < TUTORIAL_STEPS.length - 1) {
        tutorialStepIdx++;
        renderHud();
      }
    }, 1600);
  } else {
    renderHud();
  }
}

function noteTutorialBuilderChange(tool: ToolId): void {
  if (!tutorialActive) return;
  if (tool.startsWith('terrain_') || tool.startsWith('sculpt_')) {
    markTutorialStepDone('terrain');
  } else if (tool.startsWith('prop_') || tool.startsWith('bldg_')) {
    markTutorialStepDone('buildings');
  } else if (tool === 'hole_tee' || tool.startsWith('hole_')) {
    if (state.holes.length > tutorialStartHoles) {
      markTutorialStepDone('hole');
    }
  }
}

function checkTutorialObjectives(): void {
  if (!tutorialActive) return;
  if (
    Math.hypot(cam.x - tutorialStartCam.x, cam.y - tutorialStartCam.y) > 28 ||
    Math.abs(cam.zoom - tutorialStartCam.zoom) > 0.08 ||
    (state.settings.mapRotation || 0) !== tutorialStartCam.rot
  ) {
    markTutorialStepDone('camera');
  }
  if (isDockOpen() || Boolean(state.settings.dockPinned)) {
    markTutorialStepDone('dock');
  }
  if (state.holes.length > tutorialStartHoles) {
    markTutorialStepDone('hole');
  }
  if (state.buildings.length > tutorialStartBuildings) {
    markTutorialStepDone('buildings');
  }
  if (state.staff.length > tutorialStartStaff) {
    markTutorialStepDone('staff');
  }
  if (state.playMode.active) {
    markTutorialStepDone('play');
  }
}

function isDockOpen(): boolean {
  const pinned = Boolean(state.settings.dockPinned);
  return (pinned && !dockCollapsed) || (!pinned && dockFocused && !dockCollapsed);
}

function syncDockOpenDom(): void {
  const pinned = Boolean(state.settings.dockPinned);
  const open = !state.playMode.active && isDockOpen();
  appEl.setAttribute('data-dock-open', open ? '1' : '0');
  const shell = hudRoot.querySelector('.bottom-dock-shell') as HTMLElement | null;
  if (!shell) return;
  shell.classList.toggle('pinned', pinned);
  shell.classList.toggle('unpinned', !pinned);
  shell.classList.toggle('focused', dockFocused);
  shell.classList.toggle('force-collapsed', dockCollapsed);
  const handle = shell.querySelector('.dock-tab-handle') as HTMLButtonElement | null;
  if (handle) {
    handle.title = open ? 'Hide Build Menu (B)' : 'Open Build Menu (B)';
    handle.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  const pinBtn = shell.querySelector('.dock-tab-pin') as HTMLButtonElement | null;
  if (pinBtn) {
    pinBtn.classList.toggle('active', pinned);
    pinBtn.title = pinned ? 'Pinned open — tap to auto-hide (P)' : 'Auto-hide behind tab — tap to pin open (P)';
  }
  syncBottomDockMetrics();
}

function handleToggleDockPin(): void {
  const next = !state.settings.dockPinned;
  state.settings.dockPinned = next;
  dockCollapsed = false;
  dockFocused = next;
  if (!next) {
    const ae = document.activeElement as HTMLElement | null;
    if (ae && ae.closest('.bottom-dock-shell')) ae.blur();
  }
  writeUiPref('cozy_golf_dock_pinned', next ? '1' : '0');
  audioEngine.playSfx(next ? 'ui_toggle_on' : 'ui_toggle_off', state.settings);
  renderHud();
  showToast(next ? 'Bottom menu pinned open.' : 'Auto-hide enabled — menu tucks behind tab when unfocused.');
}

function handleToggleDockCollapse(): void {
  const pinned = Boolean(state.settings.dockPinned);
  const currentlyOpen = isDockOpen();
  if (currentlyOpen) {
    dockFocused = false;
    dockCollapsed = pinned;
    const ae = document.activeElement as HTMLElement | null;
    if (ae && ae.closest('.bottom-dock-shell')) ae.blur();
    audioEngine.playSfx('ui_toggle_off', state.settings);
  } else {
    dockCollapsed = false;
    dockFocused = true;
    audioEngine.playSfx('ui_toggle_on', state.settings);
  }
  syncDockOpenDom();
}

interface ActivePointer {
  x: number;
  y: number;
  startX: number;
  startY: number;
  maxMove: number;
  pointerType: string;
}
const activePointers = new Map<number, ActivePointer>();
let pinchStartDist = 0;
let pinchLastMidX = 0;
let pinchLastMidY = 0;
let hadPinchGesture = false;
let twoFingerTapCandidate = false;
let twoFingerTapStartMs = 0;
let twoFingerInitDist = 0;
let touchPaintTimer: number | null = null;

const cam: CameraState = { x: 0, y: 360, zoom: 0.92 };

function getMinZoom(): number {
  return window.innerWidth < 640 ? 0.32 : 0.42;
}

function isCoarseDevice(): boolean {
  return Boolean(window.matchMedia?.('(pointer: coarse)').matches);
}

const appEl = document.getElementById('app')!;
const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d', { alpha: false })!;
const hudRoot = document.getElementById('hud-root')!;
const modalRoot = document.getElementById('modal-root')!;
const toastRoot = document.getElementById('toast-root')!;

originalAssets.loadAll();

function syncTopBarMetrics(): void {
  const bar = hudRoot.querySelector('.top-bar') as HTMLElement | null;
  if (!bar) return;
  const rect = bar.getBoundingClientRect();
  if (rect.height > 0) {
    appEl.style.setProperty('--top-bar-bottom', `${Math.ceil(rect.bottom + 6)}px`);
  }
}

function syncBottomDockMetrics(): void {
  if (state.playMode.active) {
    const playDock = hudRoot.querySelector('.play-dock') as HTMLElement | null;
    if (playDock) {
      const rect = playDock.getBoundingClientRect();
      const offset = rect.height > 0 ? Math.ceil(window.innerHeight - rect.top + 10) : 196;
      appEl.style.setProperty('--bottom-dock-offset', `${offset}px`);
    }
    return;
  }
  const shell = hudRoot.querySelector('.bottom-dock-shell') as HTMLElement | null;
  if (!shell) return;
  const tab = shell.querySelector('.dock-tab-bar') as HTMLElement | null;
  const dock = shell.querySelector('.bottom-dock') as HTMLElement | null;
  const tabH = tab ? Math.ceil(tab.getBoundingClientRect().height) : 36;
  const open = isDockOpen();
  const dockH = open && dock ? Math.min(dock.scrollHeight || 168, Math.max(120, window.innerHeight - 58)) : 0;
  appEl.style.setProperty('--bottom-dock-offset', `${tabH + dockH + 10}px`);
}

function resizeCanvas(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, isCoarseDevice() ? 1.5 : 2);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  needsModalBgRender = true;
  syncTopBarMetrics();
  syncBottomDockMetrics();
}
window.addEventListener('resize', resizeCanvas);
window.addEventListener('orientationchange', resizeCanvas);
window.visualViewport?.addEventListener('resize', resizeCanvas);
resizeCanvas();

function centerCameraOnGrid(gx: number, gy: number): void {
  syncIsoView(state);
  const [rx, ry] = rotateGridForView(gx, gy);
  cam.x = (rx - ry) * 32;
  cam.y = (rx + ry) * 16 - 20;
}
centerCameraOnGrid(20, 22);

function showToast(msg: string): void {
  toastRoot.innerHTML = `<div class="toast">${escapeHtml(msg)}</div>`;
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastRoot.innerHTML = '';
  }, 2800);
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function formatClock(tod: number): string {
  const totalMins = Math.floor(360 + tod * 14 * 60);
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m.toString().padStart(2, '0')} ${ampm}`;
}

function windDirLabel(rad: number): string {
  const dirs = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
  const idx = Math.round((((rad % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8;
  return dirs[idx];
}

function getScreenWindAngle(windAngle: number, mapRotation: number): number {
  const rotAngle = windAngle + ((mapRotation || 0) * Math.PI) / 2;
  const gx = Math.cos(rotAngle);
  const gy = Math.sin(rotAngle);
  return Math.atan2((gx + gy) * 0.5, gx - gy);
}

function getBgmMood(): BgmMood {
  if (modal === 'welcome') return 'title';
  if (state.playMode.active) {
    return state.tournament.active || state.playMode.mode === 'tournament' ? 'tournament' : 'play';
  }
  return 'build';
}

function syncAudioMood(): void {
  audioEngine.syncMusic(state.theme, state.settings, getBgmMood());
  audioEngine.updateAmbience(state.theme, state.windSpeed, state.economy.timeOfDay, state.settings);
}

function applyAssetMode(mode: AssetMode): void {
  state.settings.assetMode = mode;
  appEl.setAttribute('data-mode', resolveVisualMode(state));
  syncAudioMood();
  audioEngine.playSfx('ui_click', state.settings);
  renderHud();
  if (modal !== 'none') renderModal();
  showToast('Modern stylized mode is always on.');
}

interface ToolItem {
  id: ToolId;
  cat: ToolCategory;
  subcat?: string;
  label: string;
  cost: string;
  desc: string;
}

const TOOL_CATALOG: ToolItem[] = [
  { id: 'terrain_fairway', cat: 'terrain', subcat: 'turf', label: 'Fairway', cost: `$${TERRAIN_INFO.fairway.cost}`, desc: 'Mowed fairway turf — clean lie (100%) and smooth roll.' },
  { id: 'terrain_rough', cat: 'terrain', subcat: 'turf', label: 'Rough', cost: `$${TERRAIN_INFO.rough.cost}`, desc: 'Standard grass rough — slight 82% lie penalty.' },
  { id: 'terrain_deep_rough', cat: 'terrain', subcat: 'turf', label: 'Deep Rough', cost: `$${TERRAIN_INFO.deep_rough.cost}`, desc: 'Thick tall rough — 65% lie penalty & raises hole difficulty.' },
  { id: 'terrain_fescue', cat: 'terrain', subcat: 'turf', label: 'Fescue', cost: `$${TERRAIN_INFO.fescue.cost}`, desc: 'Golden windswept links fescue — harsh 56% lie & deep hazard.' },
  { id: 'terrain_pine_straw', cat: 'terrain', subcat: 'turf', label: 'Pine Straw', cost: `$${TERRAIN_INFO.pine_straw.cost}`, desc: 'Packed pine-needle floor — fast roll (86%) with 78% lie.' },
  { id: 'terrain_sand', cat: 'terrain', subcat: 'hazards', label: 'Bunker', cost: `$${TERRAIN_INFO.sand.cost}`, desc: 'Auto-connecting sand trap — boosts Difficulty & Imaginativeness.' },
  { id: 'terrain_water', cat: 'terrain', subcat: 'hazards', label: 'Water', cost: `$${TERRAIN_INFO.water.cost}`, desc: 'Scenic pond/lake — +3.5 Beauty & +1 penalty hazard.' },
  { id: 'terrain_marsh', cat: 'terrain', subcat: 'hazards', label: 'Marsh', cost: `$${TERRAIN_INFO.marsh.cost}`, desc: 'Reedy marsh edge — walkable wetland with steep 38% recovery.' },
  { id: 'terrain_path', cat: 'terrain', subcat: 'paths', label: 'Cart Path', cost: `$${TERRAIN_INFO.path.cost}`, desc: 'Curved stone path — +45% walking speed (keeps trees intact!).' },
  { id: 'terrain_flower', cat: 'terrain', subcat: 'paths', label: 'Flowers', cost: `$${TERRAIN_INFO.flower.cost}`, desc: 'Botanical garden bed — huge +5.5 Beauty rating boost!' },
  { id: 'terrain_rock', cat: 'terrain', subcat: 'paths', label: 'Rocks', cost: `$${TERRAIN_INFO.rock.cost}`, desc: 'Natural rock outcrop — +2.2 Beauty & tough recovery lie.' },
  { id: 'terrain_retaining_wall', cat: 'terrain', subcat: 'paths', label: 'Retain Wall', cost: `$${TERRAIN_INFO.retaining_wall.cost}`, desc: 'Carved ashlar stone retaining wall (+3.0 Beauty).' },
  { id: 'hole_tee', cat: 'holes', subcat: 'layouts', label: 'Classic Hole', cost: '$450', desc: 'Classic Straight Hole — click Tee, then click Green & Flag (4+ tiles away).' },
  { id: 'hole_dogleg_l', cat: 'holes', subcat: 'layouts', label: 'Dogleg L', cost: '$650', desc: 'Dogleg Left — auto-routes a curving left fairway with corner bunker & trees!' },
  { id: 'hole_dogleg_r', cat: 'holes', subcat: 'layouts', label: 'Dogleg R', cost: '$650', desc: 'Dogleg Right — auto-routes a curving right fairway with corner bunker & trees!' },
  { id: 'hole_double_dogleg', cat: 'holes', subcat: 'layouts', label: 'S-Curve', cost: '$750', desc: 'Double Dogleg — sweeping S-curve fairway bending left then right with corner hazards!' },
  { id: 'hole_split', cat: 'holes', subcat: 'layouts', label: 'Split Fairway', cost: '$650', desc: 'Risk/Reward Split Fairway — two routes divided by a central hazard!' },
  { id: 'hole_island', cat: 'holes', subcat: 'signature', label: 'Island Green', cost: '$850', desc: 'Signature Island Green — surrounds the green with a lake & Stone Bridge!' },
  { id: 'hole_peninsula_green', cat: 'holes', subcat: 'signature', label: 'Peninsula', cost: '$800', desc: 'Peninsula Green — water wraps 3 sides leaving a dramatic guarded land neck!' },
  { id: 'hole_water_carry', cat: 'holes', subcat: 'signature', label: 'Water Carry', cost: '$750', desc: 'Forced Water Carry — lake channel across the landing zone with a side timber bridge!' },
  { id: 'hole_bunker_gauntlet', cat: 'holes', subcat: 'signature', label: 'Links Gauntlet', cost: '$700', desc: 'Bunker Gauntlet — staggered fairway sand traps, twin green bunkers & fescue borders!' },
  { id: 'hole_elevated_ridge', cat: 'holes', subcat: 'signature', label: 'Elevated Vista', cost: '$700', desc: 'Elevated Tee Vista — raises a +2 terraced cliffside tee overlooking the green below!' },
  { id: 'hole_move_pin', cat: 'holes', subcat: 'edit', label: 'Move Pin', cost: 'Free', desc: 'Move Flagstick — click any tile on an existing green to set cup location!' },
  { id: 'hole_pro_tee', cat: 'holes', subcat: 'edit', label: 'Back Tee', cost: '$180', desc: 'Championship Back Tee — click behind any hole tee to extend yards & par!' },
  { id: 'hole_delete', cat: 'holes', subcat: 'edit', label: 'Remove Hole', cost: 'Free', desc: 'Click a Tee or Green to remove that hole.' },
  { id: 'sculpt_raise', cat: 'sculpt', label: 'Raise Hill', cost: '$35', desc: 'Elevates smooth hillside terrain (+1 level) for dramatic shots.' },
  { id: 'sculpt_lower', cat: 'sculpt', label: 'Lower Land', cost: '$35', desc: 'Carves valleys & basins (-1 level).' },
  { id: 'sculpt_level', cat: 'sculpt', label: 'Flatten', cost: '$35', desc: 'Levels the brush area to its average elevation (1×1 flattens a 3×3 patch).' },
  { id: 'prop_tree_auto', cat: 'scenery', subcat: 'trees', label: 'Biome Tree', cost: '$70–$110', desc: 'Plants a random biome-matched tree (+4 Beauty, blocks low shots).' },
  { id: 'prop_tree_maple', cat: 'scenery', subcat: 'trees', label: 'Maple', cost: `$${PROP_INFO.tree_maple.cost}`, desc: 'Lush broadleaf maple (+3.5 Beauty).' },
  { id: 'prop_tree_maple_red', cat: 'scenery', subcat: 'trees', label: 'Red Maple', cost: `$${PROP_INFO.tree_maple_red.cost}`, desc: 'Vibrant autumn maple (+4.5 Beauty).' },
  { id: 'prop_tree_pine', cat: 'scenery', subcat: 'trees', label: 'Tall Pine', cost: `$${PROP_INFO.tree_pine.cost}`, desc: 'Tall evergreen pine (+3.8 Beauty).' },
  { id: 'prop_tree_scots', cat: 'scenery', subcat: 'trees', label: 'Scots Pine', cost: `$${PROP_INFO.tree_scots.cost}`, desc: 'Windswept coastal Scots pine (+4.0 Beauty).' },
  { id: 'prop_tree_cypress', cat: 'scenery', subcat: 'trees', label: 'Cypress', cost: `$${PROP_INFO.tree_cypress.cost}`, desc: 'Slender coastal cypress (+4.8 Beauty).' },
  { id: 'prop_tree_willow', cat: 'scenery', subcat: 'trees', label: 'Willow', cost: `$${PROP_INFO.tree_willow.cost}`, desc: 'Graceful weeping willow (+5.0 Beauty).' },
  { id: 'prop_tree_palm', cat: 'scenery', subcat: 'trees', label: 'Palm', cost: `$${PROP_INFO.tree_palm.cost}`, desc: 'Swaying tropical palm (+4.2 Beauty).' },
  { id: 'prop_tree_joshua', cat: 'scenery', subcat: 'trees', label: 'Joshua Tree', cost: `$${PROP_INFO.tree_joshua.cost}`, desc: 'Sculptural Mojave Joshua tree (+4.0 Beauty).' },
  { id: 'prop_tree_cactus', cat: 'scenery', subcat: 'trees', label: 'Cactus', cost: `$${PROP_INFO.tree_cactus.cost}`, desc: 'Desert saguaro cactus (+3.6 Beauty).' },
  { id: 'prop_shrub', cat: 'scenery', subcat: 'course', label: 'Shrub', cost: `$${PROP_INFO.shrub.cost}`, desc: 'Flowering topiary hedge shrub (+2.2 Beauty).' },
  { id: 'prop_stone_wall', cat: 'scenery', subcat: 'course', label: 'Stone Wall', cost: `$${PROP_INFO.stone_wall.cost}`, desc: 'Classic dry-stone border wall (+2.5 Beauty).' },
  { id: 'prop_bench', cat: 'scenery', subcat: 'course', label: 'Bench', cost: `$${PROP_INFO.bench.cost}`, desc: 'Course-side rest bench (+2.0 Beauty).' },
  { id: 'prop_lantern', cat: 'scenery', subcat: 'course', label: 'Lantern', cost: `$${PROP_INFO.lantern.cost}`, desc: 'Wrought-iron lantern post with warm glow (+3.2 Beauty).' },
  { id: 'prop_yardage_marker', cat: 'scenery', subcat: 'course', label: '150y Post', cost: `$${PROP_INFO.yardage_marker.cost}`, desc: 'Fairway yardage marker post & distance stone (+1.5 Beauty).' },
  { id: 'prop_ob_stake', cat: 'scenery', subcat: 'course', label: 'OB Stake', cost: `$${PROP_INFO.ob_stake.cost}`, desc: 'Out-of-Bounds marker — balls stopping here trigger a +1 OB penalty!' },
  { id: 'prop_bridge', cat: 'scenery', subcat: 'water', label: 'Stone Bridge', cost: `$${PROP_INFO.bridge.cost}`, desc: 'Auto-created where a path crosses water. Manual placement also works on water.' },
  { id: 'prop_bridge_wood', cat: 'scenery', subcat: 'water', label: 'Wooden Bridge', cost: `$${PROP_INFO.bridge_wood.cost}`, desc: 'Warm timber bridge for water crossings.' },
  { id: 'prop_bridge_rope', cat: 'scenery', subcat: 'water', label: 'Rope Bridge', cost: `$${PROP_INFO.bridge_rope.cost}`, desc: 'Simple rope-and-plank bridge for water crossings.' },
  { id: 'prop_bridge_covered', cat: 'scenery', subcat: 'water', label: 'Covered Bridge', cost: `$${PROP_INFO.bridge_covered.cost}`, desc: 'Classic covered wooden bridge across water (+6.2 Beauty!).' },
  { id: 'prop_sailboat', cat: 'scenery', subcat: 'water', label: 'Sailboat', cost: `$${PROP_INFO.sailboat.cost}`, desc: 'Bobbing resort sailboat on water tiles (+6.5 Beauty).' },
  { id: 'prop_fountain', cat: 'scenery', subcat: 'landmarks', label: 'Fountain', cost: `$${PROP_INFO.fountain.cost}`, desc: 'Animated tiered marble courtyard fountain (+8.5 Beauty).' },
  { id: 'prop_statue', cat: 'scenery', subcat: 'landmarks', label: 'Statue', cost: `$${PROP_INFO.statue.cost}`, desc: 'Bronze golfer monument on marble plinth (+7.5 Beauty).' },
  { id: 'prop_gazebo', cat: 'scenery', subcat: 'landmarks', label: 'Gazebo', cost: `$${PROP_INFO.gazebo.cost}`, desc: 'Octagonal garden pavilion (+9.0 Beauty landmark).' },
  { id: 'prop_grandstand', cat: 'scenery', subcat: 'landmarks', label: 'Bleachers', cost: `$${PROP_INFO.grandstand.cost}`, desc: 'Tournament spectator grandstand — huge hole rating & prestige boost!' },
  { id: 'prop_ruins', cat: 'scenery', subcat: 'landmarks', label: 'Ruins', cost: `$${PROP_INFO.ruins.cost}`, desc: 'Moss-covered ancient stone ruins (+12.5 Beauty landmark).' },
  { id: 'prop_windmill', cat: 'scenery', subcat: 'landmarks', label: 'Windmill', cost: `$${PROP_INFO.windmill.cost}`, desc: 'Animated classic Windmill landmark (+14 Beauty!).' },
  { id: 'prop_lighthouse', cat: 'scenery', subcat: 'landmarks', label: 'Lighthouse', cost: `$${PROP_INFO.lighthouse.cost}`, desc: 'Coastal Lighthouse with beacon (+18 Beauty!).' },
  { id: 'prop_pagoda', cat: 'scenery', subcat: 'landmarks', label: 'Pagoda', cost: `$${PROP_INFO.pagoda.cost}`, desc: 'Zen Pagoda landmark (+16 Beauty!).' },
  { id: 'prop_barn', cat: 'scenery', subcat: 'landmarks', label: 'Barn', cost: `$${PROP_INFO.barn.cost}`, desc: 'Heritage Barn landmark (+11 Beauty!).' },
  { id: 'bldg_snackbar', cat: 'buildings', subcat: 'club', label: 'Snack Bar', cost: `$${BUILDING_INFO.snackbar.cost}`, desc: BUILDING_INFO.snackbar.description },
  { id: 'bldg_halfway_house', cat: 'buildings', subcat: 'club', label: 'Halfway', cost: `$${BUILDING_INFO.halfway_house.cost}`, desc: BUILDING_INFO.halfway_house.description },
  { id: 'bldg_proshop', cat: 'buildings', subcat: 'club', label: 'Pro Shop', cost: `$${BUILDING_INFO.proshop.cost}`, desc: BUILDING_INFO.proshop.description },
  { id: 'bldg_clubhouse', cat: 'buildings', subcat: 'club', label: 'Clubhouse', cost: `$${BUILDING_INFO.clubhouse.cost}`, desc: BUILDING_INFO.clubhouse.description },
  { id: 'bldg_practice_green', cat: 'buildings', subcat: 'play', label: 'Putts Green', cost: `$${BUILDING_INFO.practice_green.cost}`, desc: BUILDING_INFO.practice_green.description },
  { id: 'bldg_cart_garage', cat: 'buildings', subcat: 'play', label: 'Cart Barn', cost: `$${BUILDING_INFO.cart_garage.cost}`, desc: BUILDING_INFO.cart_garage.description },
  { id: 'bldg_driving_range', cat: 'buildings', subcat: 'play', label: 'Range', cost: `$${BUILDING_INFO.driving_range.cost}`, desc: BUILDING_INFO.driving_range.description },
  { id: 'bldg_tennis_court', cat: 'buildings', subcat: 'play', label: 'Tennis', cost: `$${BUILDING_INFO.tennis_court.cost}`, desc: BUILDING_INFO.tennis_court.description },
  { id: 'bldg_country_home', cat: 'buildings', subcat: 'resort', label: 'Villa', cost: `$${BUILDING_INFO.country_home.cost}`, desc: BUILDING_INFO.country_home.description },
  { id: 'bldg_pool_spa', cat: 'buildings', subcat: 'resort', label: 'Pool & Spa', cost: `$${BUILDING_INFO.pool_spa.cost}`, desc: BUILDING_INFO.pool_spa.description },
  { id: 'bldg_marina', cat: 'buildings', subcat: 'resort', label: 'Marina', cost: `$${BUILDING_INFO.marina.cost}`, desc: BUILDING_INFO.marina.description },
  { id: 'bldg_hotel', cat: 'buildings', subcat: 'resort', label: 'Hotel', cost: `$${BUILDING_INFO.hotel.cost}`, desc: BUILDING_INFO.hotel.description },
  { id: 'bldg_helipad', cat: 'buildings', subcat: 'resort', label: 'Helipad', cost: `$${BUILDING_INFO.helipad.cost}`, desc: BUILDING_INFO.helipad.description },
  { id: 'bldg_castle', cat: 'buildings', subcat: 'resort', label: 'Manor', cost: `$${BUILDING_INFO.castle.cost}`, desc: BUILDING_INFO.castle.description },
  { id: 'bldg_casino', cat: 'buildings', subcat: 'resort', label: 'Casino', cost: `$${BUILDING_INFO.casino.cost}`, desc: BUILDING_INFO.casino.description },
];

function getToolDescription(toolId: ToolId): string {
  if (toolId === 'select') {
    return isCoarseDevice()
      ? 'Base navigation — drag to pan, pinch to zoom, tap buildings/staff to inspect (2-finger tap clears tool).'
      : 'Base navigation — pan, inspect buildings/staff, or press R to rotate selected (2× R-Click clears tool).';
  }
  if (toolId === 'rotate') {
    return 'Rotate Building — Click or tap any placed building to spin it 90° through all 4 isometric views.';
  }
  if (toolId === 'bulldoze') {
    return 'Bulldoze — Clear trees/buildings (50% refund) or restore rough terrain.';
  }
  const item = TOOL_CATALOG.find((t) => t.id === toolId);
  if (item && toolId.startsWith('bldg_')) {
    return `${item.label} (${item.cost}, ${state.buildingRotation * 90}° • Style ${state.buildingStyle + 1}) — ${item.desc} [R Rotate • T Style]`;
  }
  if (item && toolId.startsWith('prop_')) {
    return `${item.label} (${item.cost}, ${state.buildingRotation * 90}°) — ${item.desc} [Press R to rotate]`;
  }
  if (item) {
    return `${item.label} (${item.cost}) — ${item.desc}`;
  }
  return 'Select a tool to sculpt your resort.';
}

function handleUndoAction(): void {
  if (!undoState(state)) {
    audioEngine.playSfx('ui_wrong', state.settings);
    showToast('Nothing to undo.');
    return;
  }
  window.__cozyGolfDirty = true;
  audioEngine.playSfx('ui_undo', state.settings);
  renderHud();
  showToast('Undo.');
}

function handleRedoAction(): void {
  if (!redoState(state)) {
    audioEngine.playSfx('ui_wrong', state.settings);
    showToast('Nothing to redo.');
    return;
  }
  window.__cozyGolfDirty = true;
  audioEngine.playSfx('ui_redo', state.settings);
  renderHud();
  showToast('Redo.');
}

function resetUiPanelStates(): void {
  clearTutorialAutoAdvTimer();
  tutorialActive = false;
  tutorialMinimized = false;
  hoverToolId = null;
  mobileDrawerOpen = false;
  dockFocused = false;
  lastHoleListKey = '';
  lastNewsKey = '';
  lastScKey = '';
  lastLbKey = '';
  renamingHoleId = null;
  expandedHoleIds.clear();
  expandedStaffIds.clear();
  expandedBuildingIds.clear();
  collapsedResortGroups.clear();
}

function cancelPlacementModes(clearSelection = false): void {
  state.pendingTee = null;
  state.movingBuildingId = null;
  state.assigningStaffZoneId = null;
  clearTouchPaintTimer();
  isPainting = false;
  dragModified = false;
  if (clearSelection) {
    state.selectedEntityId = null;
    state.selectedStaffId = null;
  }
}

function returnToNavigateMode(opts?: { silent?: boolean; closeDockIfUnpinned?: boolean }): boolean {
  const hadActive =
    state.selectedTool !== 'select' ||
    Boolean(state.pendingTee || state.movingBuildingId || state.assigningStaffZoneId);
  cancelPlacementModes();
  state.selectedTool = 'select';
  hoverTile = null;
  canvas.style.cursor = 'grab';
  if (opts?.closeDockIfUnpinned && !state.settings.dockPinned) {
    const ae = document.activeElement as HTMLElement | null;
    if (ae && ae.closest('.bottom-dock-shell')) ae.blur();
    dockFocused = false;
  }
  if (!opts?.silent && hadActive) {
    audioEngine.playSfx('ui_cancel', state.settings);
    showToast('Navigation mode — no tool active.');
  }
  renderHud();
  return hadActive;
}

function handleSwingWithAutoCenter(): void {
  const prevPhase = state.playMode.phase;
  const prevIdx = state.playMode.currentIdx;
  triggerSwingStep(state);
  if (prevPhase === 'hole_complete' && state.playMode.active && state.playMode.currentIdx !== prevIdx) {
    const nextHole = state.holes[state.playMode.holeIndices[state.playMode.currentIdx]];
    if (nextHole) centerCameraOnGrid(nextHole.teeX, nextHole.teeY);
  }
}

const keysHeld = new Set<string>();
window.addEventListener('keydown', (e) => {
  const tgt = e.target as HTMLElement | null;
  if (
    tgt &&
    ((tgt.tagName === 'INPUT' && (tgt as HTMLInputElement).type !== 'range') ||
      tgt.tagName === 'TEXTAREA' ||
      tgt.isContentEditable)
  ) {
    return;
  }

  audioEngine.unlock();

  if (e.key === 'Escape') {
    if (modal !== 'none') {
      modal = 'none';
      audioEngine.playSfx('ui_modal_close', state.settings);
      syncAudioMood();
      renderModal();
    } else if (state.assigningStaffZoneId || state.movingBuildingId || state.pendingTee) {
      cancelPlacementModes();
      audioEngine.playSfx('ui_cancel', state.settings);
      showToast('Placement cancelled.');
      renderHud();
    } else if (state.selectedEntityId || state.selectedStaffId) {
      state.selectedEntityId = null;
      state.selectedStaffId = null;
      audioEngine.playSfx('ui_cancel', state.settings);
      renderHud();
    } else if (state.uiFanOpen) {
      state.uiFanOpen = false;
      audioEngine.playSfx('ui_toggle_off', state.settings);
      renderHud();
    } else if (mobileDrawerOpen) {
      mobileDrawerOpen = false;
      audioEngine.playSfx('ui_toggle_off', state.settings);
      renderHud();
    } else if (tutorialActive && !tutorialMinimized) {
      tutorialMinimized = true;
      audioEngine.playSfx('ui_tick', state.settings);
      renderHud();
    } else {
      returnToNavigateMode();
    }
    return;
  }

  if (modal === 'none') {
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 's') {
        e.preventDefault();
        if (state.playMode.active) {
          showToast('Exit Play Mode before opening Save Slots.');
          return;
        }
        cancelPlacementModes();
        mobileDrawerOpen = false;
        modal = 'save';
        audioEngine.playSfx('ui_modal_open', state.settings);
        renderModal();
        return;
      }
      if (!state.playMode.active) {
        if (k === 'z' && !e.shiftKey) {
          e.preventDefault();
          cancelPlacementModes(true);
          handleUndoAction();
          return;
        }
        if (k === 'y' || (k === 'z' && e.shiftKey)) {
          e.preventDefault();
          cancelPlacementModes(true);
          handleRedoAction();
          return;
        }
      }
    }

    if (e.ctrlKey || e.metaKey || e.altKey) return;
    keysHeld.add(e.key.toLowerCase());
    const lk = e.key.toLowerCase();

    if (e.code === 'Space') {
      if (state.playMode.active) {
        e.preventDefault();
        handleSwingWithAutoCenter();
        renderHud();
      } else {
        e.preventDefault();
        if (state.settings.simSpeed === 0) {
          state.settings.simSpeed = state.settings.lastSimSpeed || 1;
          audioEngine.playSfx('ui_toggle_on', state.settings);
        } else {
          state.settings.lastSimSpeed = state.settings.simSpeed as 1 | 2 | 3;
          state.settings.simSpeed = 0;
          audioEngine.playSfx('ui_toggle_off', state.settings);
        }
        renderHud();
      }
      return;
    }

    // Shared Camera / Display Hotkeys (non-conflicting with WASD/Arrows)
    if (e.key === '+' || e.key === '=') {
      cam.zoom = Math.min(1.85, cam.zoom * 1.16);
      return;
    } else if (e.key === '-' || e.key === '_') {
      cam.zoom = Math.max(getMinZoom(), cam.zoom * 0.86);
      return;
    } else if (lk === 'c' || e.key === 'Home') {
      if (state.playMode.active) centerCameraOnGrid(state.playMode.ballX, state.playMode.ballY);
      else centerCameraOnGrid(20, 22);
      audioEngine.playSfx('ui_click', state.settings);
      return;
    } else if (lk === 'm') {
      state.settings.mapRotation = (((state.settings.mapRotation || 0) + 1) % 4) as 0 | 1 | 2 | 3;
      centerCameraOnGrid(state.mapWidth / 2, state.mapHeight / 2);
      audioEngine.playSfx('ui_rotate', state.settings);
      renderHud();
      showToast(`Map rotated ${state.settings.mapRotation * 90}°.`);
      return;
    } else if (lk === 'g') {
      state.settings.showGrid = !state.settings.showGrid;
      audioEngine.playSfx(state.settings.showGrid ? 'ui_toggle_on' : 'ui_toggle_off', state.settings);
      renderHud();
      return;
    } else if (lk === 'f') {
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      else document.documentElement.requestFullscreen?.().catch(() => {});
      return;
    } else if (lk === 'l') {
      cycleUiTheme(false);
      return;
    } else if (e.key === '?' || e.key === '/') {
      e.preventDefault();
      cancelPlacementModes();
      mobileDrawerOpen = false;
      modal = 'settings';
      audioEngine.playSfx('ui_modal_open', state.settings);
      renderModal();
      return;
    }

    if (state.playMode.active) {
      const pm = state.playMode;
      if (e.key === 'Enter') {
        e.preventDefault();
        handleSwingWithAutoCenter();
        renderHud();
      } else if (lk === '1' || lk === '2' || lk === '3' || lk === '4' || lk === '5') {
        const shapes: ShotShape[] = ['normal', 'fade_l', 'fade_r', 'loft', 'punch'];
        setPlayShotShape(state, shapes[Number(lk) - 1]);
        renderHud();
      } else if (lk === 'q' || e.key === '[') {
        setPlayClub(state, pm.selectedClubIndex - 1);
        renderHud();
      } else if (lk === 'e' || e.key === ']') {
        setPlayClub(state, pm.selectedClubIndex + 1);
        renderHud();
      } else if (lk === 'z') {
        quickHitShot(state);
        window.__cozyGolfDirty = true;
        renderHud();
      }
      return;
    }

    // Build & Management Mode Hotkeys
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      if (state.selectedEntityId) {
        const snap = captureSnapshot(state);
        const delId = state.selectedEntityId;
        const res = demolishBuilding(state, delId);
        if (res.ok) {
          cancelPlacementModes(true);
          pushUndoSnapshot(snap);
          window.__cozyGolfDirty = true;
        }
        showToast(res.message);
        updateHudTick();
        renderHud();
      } else {
        cancelPlacementModes(true);
        state.selectedTool = 'bulldoze';
        audioEngine.playSfx('ui_click', state.settings);
        showToast('Bulldoze / Demolish active (click trees, props, buildings, or reset turf).');
        renderHud();
      }
    } else if (lk === 'x') {
      cancelPlacementModes(true);
      state.selectedTool = 'bulldoze';
      audioEngine.playSfx('ui_click', state.settings);
      showToast('Bulldoze / Demolish tool active.');
      renderHud();
    } else if (lk === 'v' || lk === 'q') {
      returnToNavigateMode();
    } else if (lk === 'r') {
      triggerRotateAction();
    } else if (lk === 't') {
      state.buildingStyle = (state.buildingStyle + 1) % 3;
      audioEngine.playSfx('ui_tick', state.settings);
      showToast(`Building style ${state.buildingStyle + 1} selected.`);
      renderHud();
    } else if (e.key === '[') {
      state.brushSize = Math.max(1, state.brushSize - 1) as 1 | 2 | 3;
      audioEngine.playSfx('ui_tick', state.settings);
      renderHud();
    } else if (e.key === ']') {
      state.brushSize = Math.min(3, state.brushSize + 1) as 1 | 2 | 3;
      audioEngine.playSfx('ui_tick', state.settings);
      renderHud();
    } else if (e.key === 'Tab') {
      const subcatDefs = DOCK_SUBCATS[state.selectedCategory];
      if (subcatDefs && subcatDefs.length > 0) {
        e.preventDefault();
        dockCollapsed = false;
        dockFocused = true;
        const cur = selectedSubcat[state.selectedCategory] || 'all';
        const idx = subcatDefs.findIndex(([sid]) => sid === cur);
        const step = e.shiftKey ? -1 : 1;
        const nextIdx = (Math.max(0, idx) + step + subcatDefs.length) % subcatDefs.length;
        const nextSub = subcatDefs[nextIdx][0];
        selectedSubcat[state.selectedCategory] = nextSub;
        const matching = TOOL_CATALOG.filter(
          (t) => t.cat === state.selectedCategory && (nextSub === 'all' || t.subcat === nextSub)
        );
        if (state.selectedTool !== 'select' && matching.length > 0 && !matching.some((t) => t.id === state.selectedTool)) {
          const first = matching.find((t) => !isToolLocked(state, t.id));
          if (first) state.selectedTool = first.id;
        }
        audioEngine.playSfx('ui_tick', state.settings);
        renderHud();
      }
    } else if (['1', '2', '3', '4', '5', '6'].includes(e.key)) {
      const cats: ToolCategory[] = ['terrain', 'holes', 'sculpt', 'scenery', 'buildings', 'staff'];
      const cat = cats[Number(e.key) - 1];
      if (cat) {
        dockCollapsed = false;
        dockFocused = true;
        state.selectedCategory = cat;
        cancelPlacementModes();
        if (state.selectedTool !== 'select') {
          const activeSub = DOCK_SUBCATS[cat] ? selectedSubcat[cat] || 'all' : 'all';
          const first = TOOL_CATALOG.find(
            (t) => t.cat === cat && (activeSub === 'all' || t.subcat === activeSub) && !isToolLocked(state, t.id)
          );
          state.selectedTool = first ? first.id : 'select';
        }
        audioEngine.playSfx('ui_click', state.settings);
        renderHud();
      }
    } else if (e.key === '0') {
      if (state.settings.simSpeed === 0) {
        state.settings.simSpeed = state.settings.lastSimSpeed || 1;
        audioEngine.playSfx('ui_toggle_on', state.settings);
      } else {
        state.settings.lastSimSpeed = state.settings.simSpeed as 1 | 2 | 3;
        state.settings.simSpeed = 0;
        audioEngine.playSfx('ui_toggle_off', state.settings);
      }
      renderHud();
    } else if (e.key === '.' || e.key === '>') {
      const cur = state.settings.simSpeed;
      const nxt = Math.min(3, cur + 1) as 0 | 1 | 2 | 3;
      state.settings.simSpeed = nxt;
      if (nxt > 0) state.settings.lastSimSpeed = nxt as 1 | 2 | 3;
      audioEngine.playSfx('ui_tick', state.settings);
      renderHud();
    } else if (e.key === ',' || e.key === '<') {
      const cur = state.settings.simSpeed;
      const nxt = Math.max(0, cur - 1) as 0 | 1 | 2 | 3;
      state.settings.simSpeed = nxt;
      if (nxt > 0) state.settings.lastSimSpeed = nxt as 1 | 2 | 3;
      audioEngine.playSfx('ui_tick', state.settings);
      renderHud();
    } else if (lk === 'p') {
      handleToggleDockPin();
    } else if (lk === 'b') {
      handleToggleDockCollapse();
    } else if (lk === 'h') {
      drawerCollapsed = !drawerCollapsed;
      audioEngine.playSfx(drawerCollapsed ? 'ui_toggle_off' : 'ui_toggle_on', state.settings);
      renderHud();
    } else if (lk === 'u') {
      if (state.selectedEntityId) {
        const snap = captureSnapshot(state);
        const res = upgradeBuilding(state, state.selectedEntityId);
        if (res.ok) {
          pushUndoSnapshot(snap);
          window.__cozyGolfDirty = true;
        }
        showToast(res.message);
        renderHud();
      } else if (state.selectedStaffId) {
        const snap = captureSnapshot(state);
        const res = upgradeStaff(state, state.selectedStaffId);
        if (res.ok) {
          pushUndoSnapshot(snap);
          window.__cozyGolfDirty = true;
        }
        showToast(res.message);
        renderHud();
      }
    } else if (lk === 'n') {
      if (state.selectedEntityId) {
        state.movingBuildingId = state.movingBuildingId === state.selectedEntityId ? null : state.selectedEntityId;
        state.selectedTool = 'select';
        audioEngine.playSfx('ui_click', state.settings);
        renderHud();
      } else if (state.selectedStaffId) {
        state.assigningStaffZoneId =
          state.assigningStaffZoneId === state.selectedStaffId ? null : state.selectedStaffId;
        state.selectedTool = 'select';
        audioEngine.playSfx('ui_click', state.settings);
        renderHud();
      }
    } else if (lk === 'j') {
      cancelPlacementModes();
      mobileDrawerOpen = false;
      modal = 'resort';
      audioEngine.playSfx('ui_modal_open', state.settings);
      renderModal();
    } else if (lk === 'k') {
      cancelPlacementModes();
      mobileDrawerOpen = false;
      modal = 'skills';
      audioEngine.playSfx('ui_modal_open', state.settings);
      renderModal();
    } else if (lk === 'o') {
      cancelPlacementModes();
      mobileDrawerOpen = false;
      modal = 'tournaments';
      audioEngine.playSfx('ui_modal_open', state.settings);
      renderModal();
    } else if (lk === 'i') {
      cancelPlacementModes(true);
      mobileDrawerOpen = false;
      const res = startPlayMode(state, 'full_round');
      if (!res.ok && res.message) showToast(res.message);
      else if (state.holes[0]) {
        centerCameraOnGrid(state.holes[0].teeX, state.holes[0].teeY);
        syncAudioMood();
      }
      renderHud();
    }
  } else {
    const lk = e.key.toLowerCase();
    if (
      (modal === 'resort' && lk === 'j') ||
      (modal === 'skills' && lk === 'k') ||
      (modal === 'tournaments' && lk === 'o') ||
      (modal === 'settings' && (e.key === '?' || e.key === '/'))
    ) {
      e.preventDefault();
      modal = 'none';
      audioEngine.playSfx('ui_modal_close', state.settings);
      renderModal();
    }
  }
});

window.addEventListener('blur', () => keysHeld.clear());

function triggerRotateAction(): void {
  if (state.selectedTool.startsWith('prop_')) {
    state.buildingRotation = ((state.buildingRotation + 1) % 4) as 0 | 1 | 2 | 3;
    audioEngine.playSfx('ui_rotate', state.settings);
    showToast(`Placement facing: ${state.buildingRotation * 90}°`);
    renderHud();
    return;
  }
  if (state.selectedTool.startsWith('bldg_')) {
    state.buildingRotation = ((state.buildingRotation + 1) % 4) as 0 | 1 | 2 | 3;
    audioEngine.playSfx('ui_rotate', state.settings);
    showToast(`Building facing: ${state.buildingRotation * 90}°`);
    renderHud();
    return;
  }
  if (state.selectedEntityId) {
    const b = state.buildings.find((x) => x.id === state.selectedEntityId);
    if (b) {
      const snap = captureSnapshot(state);
      b.rotation = (((b.rotation ?? 0) + 1) % 4) as 0 | 1 | 2 | 3;
      pushUndoSnapshot(snap);
      window.__cozyGolfDirty = true;
      audioEngine.playSfx('ui_rotate', state.settings);
      showToast(`Rotated ${BUILDING_INFO[b.type].label} (${b.rotation * 90}°).`);
      renderHud();
      return;
    }
  }
  state.selectedTool = 'rotate';
  audioEngine.playSfx('ui_rotate', state.settings);
  showToast('Rotate Tool active — tap or click any building to rotate it 90°!');
  renderHud();
}

window.addEventListener('keyup', (e) => {
  keysHeld.delete(e.key.toLowerCase());
});

canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (rightDragMoved) {
    rightDragMoved = false;
    lastRightClickMs = 0;
    return;
  }
  if (modal !== 'none' || state.playMode.active) return;

  const now = performance.now();
  const isDoubleRight =
    now - lastRightClickMs <= 380 && Math.hypot(e.clientX - lastRightClickX, e.clientY - lastRightClickY) <= 28;
  if (isDoubleRight) {
    lastRightClickMs = 0;
    returnToNavigateMode({ closeDockIfUnpinned: true });
    return;
  }
  lastRightClickMs = now;
  lastRightClickX = e.clientX;
  lastRightClickY = e.clientY;

  if (state.pendingTee || state.movingBuildingId || state.assigningStaffZoneId) {
    cancelPlacementModes();
    audioEngine.playSfx('ui_cancel', state.settings);
    showToast('Cancelled.');
    renderHud();
    return;
  }
  const pick = screenToGrid(e.clientX, e.clientY, cam, window.innerWidth, window.innerHeight, state);
  if (state.selectedTool.startsWith('terrain_')) {
    const res = removeTerrainBrush(state, pick.tileX, pick.tileY);
    if (res.changed) {
      updateHudTick();
      renderHud();
    }
    showToast(res.message);
  } else if (state.selectedTool.startsWith('sculpt_')) {
    const res = lowerTerrainBrush(state, pick.tileX, pick.tileY);
    if (res.changed) {
      updateHudTick();
      renderHud();
    }
    showToast(res.message);
  }
});

function clearTouchPaintTimer(): void {
  if (touchPaintTimer !== null) {
    window.clearTimeout(touchPaintTimer);
    touchPaintTimer = null;
  }
}

function isDraggableTool(tool: ToolId): boolean {
  return tool.startsWith('terrain_') || tool.startsWith('sculpt_') || tool === 'bulldoze';
}

function isNearAimMarker(sx: number, sy: number, hitRadius: number): boolean {
  if (!state.playMode.active || state.playMode.phase !== 'aiming') return false;
  syncIsoView(state);
  const aimE = getInterpolatedElevation(state, state.playMode.aimX, state.playMode.aimY);
  const pos = gridToScreen(state.playMode.aimX, state.playMode.aimY, aimE, cam, window.innerWidth, window.innerHeight);
  return Math.hypot(sx - pos.sx, sy - pos.sy) <= hitRadius;
}

function pickEntityAtScreen(
  s: GameState,
  sx: number,
  sy: number
): { kind: 'building' | 'staff'; id: string; name: string; area: number } | null {
  if (s.playMode.active || s.selectedTool !== 'select' || s.movingBuildingId || s.assigningStaffZoneId) return null;
  syncIsoView(s);
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const z = cam.zoom;
  let best: { kind: 'building' | 'staff'; id: string; name: string; area: number } | null = null;

  const pick = screenToGrid(sx, sy, cam, vw, vh, s);
  const pickTile = getTile(s, pick.tileX, pick.tileY);

  for (const b of s.buildings) {
    const cx = b.x + b.size / 2;
    const cy = b.y + b.size / 2;
    const elev = getInterpolatedElevation(s, cx, cy);
    const p = gridToScreen(cx, cy, elev, cam, vw, vh);
    const halfW = (b.size === 2 ? 78 : 54) * z;
    const topH = (b.size === 2 ? 96 : 68) * z;
    const botH = (b.size === 2 ? 32 : 22) * z;
    const x0 = p.sx - halfW;
    const x1 = p.sx + halfW;
    const y0 = p.sy - topH;
    const y1 = p.sy + botH;
    const inFootprint = pickTile?.buildingId === b.id;
    if (inFootprint || (sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1)) {
      const area = (x1 - x0) * (y1 - y0);
      if (!best || area < best.area) {
        best = { kind: 'building', id: b.id, name: BUILDING_INFO[b.type].label, area };
      }
    }
  }

  for (const st of s.staff) {
    const elev = getInterpolatedElevation(s, st.x, st.y);
    const p = gridToScreen(st.x, st.y, elev, cam, vw, vh);
    const x0 = p.sx - 20 * z;
    const x1 = p.sx + 20 * z;
    const y0 = p.sy - 52 * z;
    const y1 = p.sy + 8 * z;
    if (sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1) {
      const area = (x1 - x0) * (y1 - y0);
      if (!best || area < best.area) {
        best = { kind: 'staff', id: st.id, name: st.name, area };
      }
    }
  }

  return best;
}

canvas.addEventListener('pointerdown', (e) => {
  audioEngine.unlock();
  if (modal !== 'none') return;

  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {
    // Ignore unsupported pointer capture
  }

  activePointers.set(e.pointerId, {
    x: e.clientX,
    y: e.clientY,
    startX: e.clientX,
    startY: e.clientY,
    maxMove: 0,
    pointerType: e.pointerType,
  });

  if (activePointers.size >= 2) {
    clearTouchPaintTimer();
    isPainting = false;
    isPanning = false;
    isAimDragging = false;
    hadPinchGesture = true;
    const pts = Array.from(activePointers.values());
    pinchStartDist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
    pinchLastMidX = (pts[0].x + pts[1].x) * 0.5;
    pinchLastMidY = (pts[0].y + pts[1].y) * 0.5;
    if (
      activePointers.size === 2 &&
      !state.playMode.active &&
      modal === 'none' &&
      pts.every((p) => p.pointerType === 'touch')
    ) {
      twoFingerTapCandidate = true;
      twoFingerTapStartMs = performance.now();
      twoFingerInitDist = pinchStartDist;
    } else {
      twoFingerTapCandidate = false;
    }
    return;
  }

  hadPinchGesture = false;

  if (e.pointerType !== 'touch' && (e.button === 2 || e.button === 1 || (e.button === 0 && e.shiftKey))) {
    if (e.button === 2) {
      rightDragMoved = false;
      rightDownX = e.clientX;
      rightDownY = e.clientY;
    }
    isPanning = true;
    panStartX = e.clientX;
    panStartY = e.clientY;
    panCamStartX = cam.x;
    panCamStartY = cam.y;
    canvas.style.cursor = 'grabbing';
    return;
  }

  if (e.pointerType !== 'touch' && e.button !== 0) return;

  const pick = screenToGrid(e.clientX, e.clientY, cam, window.innerWidth, window.innerHeight, state);

  if (state.playMode.active) {
    if (state.playMode.phase === 'swing_power' || state.playMode.phase === 'swing_accuracy') {
      triggerSwingStep(state);
      renderHud();
      return;
    }
    if (state.playMode.phase === 'aiming') {
      if (e.pointerType === 'touch') {
        if (isNearAimMarker(e.clientX, e.clientY, 52)) {
          isAimDragging = true;
          setPlayAim(state, pick.gx, pick.gy);
        } else {
          panStartX = e.clientX;
          panStartY = e.clientY;
          panCamStartX = cam.x;
          panCamStartY = cam.y;
        }
      } else {
        setPlayAim(state, pick.gx, pick.gy);
        isAimDragging = true;
        renderHud();
      }
    }
    return;
  }

  if (e.pointerType === 'touch') {
    panStartX = e.clientX;
    panStartY = e.clientY;
    panCamStartX = cam.x;
    panCamStartY = cam.y;
    if (state.selectedTool === 'select') {
      return;
    }
    if (isDraggableTool(state.selectedTool)) {
      const tx = pick.tileX;
      const ty = pick.tileY;
      clearTouchPaintTimer();
      touchPaintTimer = window.setTimeout(() => {
        touchPaintTimer = null;
        if (activePointers.size === 1 && !hadPinchGesture && !state.playMode.active) {
          isPainting = true;
          lastPaintedKey = `${tx},${ty}`;
          const res = applyBuilderTool(state, tx, ty);
          if (res.message) showToast(res.message);
          if (res.changed) {
            dragModified = true;
            noteTutorialBuilderChange(state.selectedTool);
            updateHudTick();
          }
        }
      }, 130);
      return;
    }
    hoverTile =
      pick.tileX >= 0 && pick.tileY >= 0 && pick.tileX < state.mapWidth && pick.tileY < state.mapHeight
        ? { x: pick.tileX, y: pick.tileY }
        : null;
    return;
  }

  if (state.selectedTool === 'select') {
    isPanning = true;
    desktopSelectClickPending = true;
    panStartX = e.clientX;
    panStartY = e.clientY;
    panCamStartX = cam.x;
    panCamStartY = cam.y;
    return;
  }

  isPainting = true;
  lastPaintedKey = `${pick.tileX},${pick.tileY}`;
  const res = applyBuilderTool(state, pick.tileX, pick.tileY);
  if (res.message) showToast(res.message);
  if (res.changed) {
    noteTutorialBuilderChange(state.selectedTool);
    if (isDraggableTool(state.selectedTool)) {
      dragModified = true;
      updateHudTick();
    } else {
      renderHud();
    }
  }
});

canvas.addEventListener('pointermove', (e) => {
  const ptr = activePointers.get(e.pointerId);
  if (ptr) {
    ptr.x = e.clientX;
    ptr.y = e.clientY;
    ptr.maxMove = Math.max(ptr.maxMove, Math.hypot(e.clientX - ptr.startX, e.clientY - ptr.startY));
    if (twoFingerTapCandidate && ptr.maxMove > 18) twoFingerTapCandidate = false;
  }

  if (activePointers.size >= 2) {
    const pts = Array.from(activePointers.values());
    const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
    if (twoFingerTapCandidate && (activePointers.size > 2 || Math.abs(dist - twoFingerInitDist) > 16)) {
      twoFingerTapCandidate = false;
    }
    const midX = (pts[0].x + pts[1].x) * 0.5;
    const midY = (pts[0].y + pts[1].y) * 0.5;

    cam.x -= (midX - pinchLastMidX) / cam.zoom;
    cam.y -= (midY - pinchLastMidY) / cam.zoom;

    const prevZoom = cam.zoom;
    const nextZoom = Math.max(getMinZoom(), Math.min(1.85, prevZoom * (dist / pinchStartDist)));
    if (Math.abs(nextZoom - prevZoom) > 0.0005) {
      const worldX = (midX - window.innerWidth / 2) / prevZoom + cam.x;
      const worldY = (midY - window.innerHeight / 2) / prevZoom + cam.y;
      cam.zoom = nextZoom;
      cam.x = worldX - (midX - window.innerWidth / 2) / nextZoom;
      cam.y = worldY - (midY - window.innerHeight / 2) / nextZoom;
    }

    pinchStartDist = dist;
    pinchLastMidX = midX;
    pinchLastMidY = midY;
    return;
  }

  if (isAimDragging && state.playMode.active && state.playMode.phase === 'aiming') {
    const pick = screenToGrid(e.clientX, e.clientY, cam, window.innerWidth, window.innerHeight, state);
    setPlayAim(state, pick.gx, pick.gy);
    return;
  }

  if (ptr && ptr.pointerType === 'touch' && !isPainting && !isPanning && ptr.maxMove > 11) {
    if (state.playMode.active || !isDraggableTool(state.selectedTool)) {
      clearTouchPaintTimer();
      panStartX = e.clientX;
      panStartY = e.clientY;
      panCamStartX = cam.x;
      panCamStartY = cam.y;
      isPanning = true;
    }
  }

  if (isPanning) {
    if (!rightDragMoved && (e.buttons & 2) && Math.hypot(e.clientX - rightDownX, e.clientY - rightDownY) > 6) {
      rightDragMoved = true;
    }
    cam.x = panCamStartX - (e.clientX - panStartX) / cam.zoom;
    cam.y = panCamStartY - (e.clientY - panStartY) / cam.zoom;
    return;
  }

  const pick = screenToGrid(e.clientX, e.clientY, cam, window.innerWidth, window.innerHeight, state);
  hoverTile =
    pick.tileX >= 0 && pick.tileY >= 0 && pick.tileX < state.mapWidth && pick.tileY < state.mapHeight
      ? { x: pick.tileX, y: pick.tileY }
      : null;

  if (isPainting && hoverTile && !state.playMode.active) {
    const key = `${hoverTile.x},${hoverTile.y}`;
    if (key !== lastPaintedKey && isDraggableTool(state.selectedTool)) {
      lastPaintedKey = key;
      if (applyBuilderTool(state, hoverTile.x, hoverTile.y).changed) {
        dragModified = true;
        noteTutorialBuilderChange(state.selectedTool);
        updateHudTick();
      }
    }
  }
});

function handlePointerFinish(e: PointerEvent): void {
  const ptr = activePointers.get(e.pointerId);
  activePointers.delete(e.pointerId);
  clearTouchPaintTimer();

  if (dragModified) {
    dragModified = false;
    renderHud();
  }

  if (desktopSelectClickPending && ptr && ptr.pointerType !== 'touch') {
    desktopSelectClickPending = false;
    if (ptr.maxMove <= 6 && !state.playMode.active && modal === 'none') {
      const pick = screenToGrid(e.clientX, e.clientY, cam, window.innerWidth, window.innerHeight, state);
      const hit = pickEntityAtScreen(state, e.clientX, e.clientY);
      if (hit) {
        if (hit.kind === 'building') {
          state.selectedEntityId = hit.id;
          state.selectedStaffId = null;
        } else {
          state.selectedStaffId = hit.id;
          state.selectedEntityId = null;
        }
        audioEngine.playSfx('ui_select', state.settings);
        showToast(`${hit.name} selected.`);
        updateHudTick();
        renderHud();
      } else {
        const res = applyBuilderTool(state, pick.tileX, pick.tileY);
        if (res.message) showToast(res.message);
        if (res.changed) {
          noteTutorialBuilderChange(state.selectedTool);
          updateHudTick();
          renderHud();
        }
      }
    }
  }

  if (ptr && ptr.pointerType === 'touch' && !hadPinchGesture && !isPanning && activePointers.size === 0 && ptr.maxMove <= 11) {
    const pick = screenToGrid(e.clientX, e.clientY, cam, window.innerWidth, window.innerHeight, state);
    if (state.playMode.active && state.playMode.phase === 'aiming') {
      setPlayAim(state, pick.gx, pick.gy);
      renderHud();
    } else if (!state.playMode.active && !isPainting) {
      const hit = pickEntityAtScreen(state, e.clientX, e.clientY);
      if (hit) {
        if (hit.kind === 'building') {
          state.selectedEntityId = hit.id;
          state.selectedStaffId = null;
        } else {
          state.selectedStaffId = hit.id;
          state.selectedEntityId = null;
        }
        audioEngine.playSfx('ui_select', state.settings);
        showToast(`${hit.name} selected.`);
        updateHudTick();
        renderHud();
      } else {
        const res = applyBuilderTool(state, pick.tileX, pick.tileY);
        if (res.message) showToast(res.message);
        if (res.changed) {
          noteTutorialBuilderChange(state.selectedTool);
          updateHudTick();
          renderHud();
        }
      }
    }
  }

  if (activePointers.size < 2) {
    isPanning = false;
    isMinimapDragging = false;
    isAimDragging = false;
    isPainting = false;
    canvas.style.cursor = state.selectedTool === 'select' ? 'grab' : 'crosshair';
  }
  if (activePointers.size === 0) {
    hadPinchGesture = false;
    if (twoFingerTapCandidate) {
      twoFingerTapCandidate = false;
      if (performance.now() - twoFingerTapStartMs <= 340 && !state.playMode.active && modal === 'none') {
        returnToNavigateMode({ closeDockIfUnpinned: true });
        return;
      }
    }
  }
}

window.addEventListener('pointerup', handlePointerFinish);
window.addEventListener('pointercancel', handlePointerFinish);

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    cam.zoom = Math.max(getMinZoom(), Math.min(1.85, cam.zoom * factor));
  },
  { passive: false }
);

let lastRenderedPlayPhase = '';
let lastRenderedPlayIdx = -1;

function styleLabel(style?: number): string {
  return ['Classic', 'Modern', 'Luxury'][((Number(style) || 0) % 3 + 3) % 3];
}

function staffIconKey(role: StaffRole): string {
  return role === 'drinkcart' ? 'drink' : role === 'marshal' ? 'marshal' : role === 'caddy' ? 'caddy' : 'groundskeeper';
}

function renderLevelPips(cur: number, max: number): string {
  return `<span class="level-pips" aria-label="Level ${cur} of ${max}">${Array.from(
    { length: max },
    (_, i) => `<span class="level-pip ${i < cur ? 'on' : ''}"></span>`
  ).join('')}</span>`;
}

function renderSelectionCard(): string {
  if (state.playMode.active || state.movingBuildingId || state.assigningStaffZoneId) return '';
  const b = state.selectedEntityId ? state.buildings.find((x) => x.id === state.selectedEntityId) : null;
  const s = state.selectedStaffId ? state.staff.find((x) => x.id === state.selectedStaffId) : null;
  if (!b && !s) return '';

  const undoDisabled = canUndo() ? '' : 'disabled';
  const redoDisabled = canRedo() ? '' : 'disabled';

  if (b) {
    const info = BUILDING_INFO[b.type];
    const lv = b.level || 1;
    const stName = styleLabel(b.style);
    const refund = Math.round(info.cost * 0.5);
    const upgCost = lv < 6 ? getBuildingUpgradeCost(b.type, lv) : 0;
    const scaledFee = Math.round(info.visitFee * (1 + (lv - 1) * 0.3));
    const scaledUpkeep = Math.round(info.upkeep * (1 + (lv - 1) * 0.18));
    const scaledCap = Math.round(info.capacityBonus * (1 + (lv - 1) * 0.3));
    const scaledPrestige = Math.round(info.prestigeBonus * (1 + (lv - 1) * 0.25));
    return `<div class="selection-card" data-selection="building" role="dialog" aria-label="${escapeHtml(info.label)} details">
      <div class="selection-head">
        ${SVG_ICONS.catBuildings}
        <div class="selection-title"><strong>${escapeHtml(info.label)}${renderLevelPips(lv, 6)}</strong><span>Level ${lv} • ${stName} style • ${b.rotation * 90}°</span></div>
        <button class="btn sq-btn-xs" data-action="close-selection" title="Close selection">${SVG_ICONS.close}</button>
      </div>
      <div class="selection-desc">${escapeHtml(info.description)}</div>
      <div class="selection-stats">
        <div><span>Income / visit</span><strong>+$${scaledFee.toLocaleString()}</strong></div>
        <div><span>Upkeep</span><strong class="stat-cost">-$${scaledUpkeep.toLocaleString()}/day</strong></div>
        <div><span>Capacity</span><strong>+${scaledCap}</strong></div>
        <div><span>Beauty</span><strong>+${info.beauty}</strong></div>
        <div><span>Prestige</span><strong>+${scaledPrestige}</strong></div>
        <div><span>Footprint</span><strong>${b.size}×${b.size}</strong></div>
      </div>
      <div class="selection-history">
        <button class="btn dock-history-btn" data-action="undo" ${undoDisabled}>${SVG_ICONS.undo} Undo</button>
        <button class="btn dock-history-btn" data-action="redo" ${redoDisabled}>${SVG_ICONS.redo} Redo</button>
      </div>
      <div class="selection-actions">
        ${lv < 6 ? `<button class="btn btn-primary" data-action="upgrade-building" data-val="${escapeHtml(b.id)}">${SVG_ICONS.facility} Upgrade · $${upgCost.toLocaleString()}</button>` : '<span class="selection-max">MAX LEVEL</span>'}
        <button class="btn" data-action="rotate-building" data-val="${escapeHtml(b.id)}">${SVG_ICONS.rotatePlacement} Rotate</button>
        <button class="btn" data-action="move-building" data-val="${escapeHtml(b.id)}">${SVG_ICONS.pan} ${state.movingBuildingId === b.id ? 'Cancel Move' : 'Move'}</button>
        <button class="btn btn-danger" data-action="demolish-building" data-val="${escapeHtml(b.id)}">${SVG_ICONS.trash} Sell +$${refund.toLocaleString()}</button>
        <button class="btn" data-action="close-selection">${SVG_ICONS.close} Done</button>
      </div>
    </div>`;
  }

  if (s) {
    const lv = s.level || 1;
    const rev =
      s.role === 'drinkcart'
        ? Math.round(14 * (1 + (lv - 1) * 0.25))
        : s.role === 'caddy'
        ? Math.round(18 * (1 + (lv - 1) * 0.25))
        : 0;
    const desc =
      s.role === 'groundskeeper'
        ? 'Maintains turf wear in a 5-tile radius.'
        : s.role === 'drinkcart'
        ? 'Serves hungry/tired golfers; +10 mood.'
        : s.role === 'caddy'
        ? 'Reads greens & carries bags; boosts skill, mood & tips.'
        : 'Calms nearby golfers; improves pace & mood.';
    const hasZone = typeof s.patrolX === 'number' && typeof s.patrolY === 'number';
    const curRad = s.patrolRadius ?? 7;
    return `<div class="selection-card" data-selection="staff" role="dialog" aria-label="${escapeHtml(s.name)} details">
    <div class="selection-head">
      ${SVG_ICONS[staffIconKey(s.role)]}
      <div class="selection-title"><strong>${escapeHtml(s.name)}${renderLevelPips(lv, 5)}</strong><span>${getStaffRoleLabel(s.role)} • Level ${lv} • ${hasZone ? `Area r=${curRad}` : 'Free Roam'}</span></div>
      <button class="btn sq-btn-xs" data-action="close-selection" title="Close selection">${SVG_ICONS.close}</button>
    </div>
    <div class="selection-desc">${desc}</div>
    <div class="selection-stats">
      <div><span>Income</span><strong>${rev ? `+$${rev} / service` : 'None'}</strong></div>
      <div><span>Wage</span><strong class="stat-cost">-$${s.wage.toLocaleString()}/day</strong></div>
      <div><span>Level</span><strong>${lv} / 5</strong></div>
      <div><span>Mode</span><strong>${hasZone ? `Area r=${curRad}` : 'Free Roam'}</strong></div>
    </div>
    <div class="selection-history">
      <button class="btn dock-history-btn" data-action="undo" ${undoDisabled}>${SVG_ICONS.undo} Undo</button>
      <button class="btn dock-history-btn" data-action="redo" ${redoDisabled}>${SVG_ICONS.redo} Redo</button>
    </div>
    <div class="selection-actions">
      ${lv < 5 ? `<button class="btn btn-primary" data-action="upgrade-staff" data-val="${escapeHtml(s.id)}">${SVG_ICONS.staff} Upgrade · $${getStaffUpgradeCost(s.role, lv).toLocaleString()}</button>` : '<span class="selection-max">MAX LEVEL</span>'}
      <button class="btn ${state.assigningStaffZoneId === s.id ? 'btn-gold' : ''}" data-action="assign-staff-zone" data-val="${escapeHtml(s.id)}">⌖ Set Area</button>
      <button class="btn" data-action="clear-staff-zone" data-val="${escapeHtml(s.id)}" ${hasZone ? '' : 'disabled'}>🌐 Free Roam</button>
      ${
        hasZone
          ? `<div class="seg-group" title="Patrol Area Radius">${[5, 7, 10]
              .map(
                (r) =>
                  `<button class="seg-btn sq-seg ${curRad === r ? 'active' : ''}" data-action="set-staff-radius" data-val="${escapeHtml(s.id)}:${r}" title="Radius ${r} tiles">${r === 5 ? 'S' : r === 7 ? 'M' : 'L'}</button>`
              )
              .join('')}</div>`
          : ''
      }
      <button class="btn btn-danger" data-action="fire" data-val="${escapeHtml(s.id)}">${SVG_ICONS.fire} Fire</button>
      <button class="btn" data-action="close-selection">${SVG_ICONS.close} Done</button>
    </div>
  </div>`;
  }

  return '';
}

function renderMoveBanner(): string {
  if (state.assigningStaffZoneId) {
    const s = state.staff.find((x) => x.id === state.assigningStaffZoneId);
    if (!s) return '';
    return `<div class="move-banner">⌖<strong>Set Patrol Area: ${escapeHtml(s.name)}</strong><span>Click on the course to assign patrol center</span><button class="btn" data-action="cancel-staff-zone">Cancel</button></div>`;
  }
  if (state.movingBuildingId) {
    const b = state.buildings.find((x) => x.id === state.movingBuildingId);
    if (!b) return '';
    return `<div class="move-banner">${SVG_ICONS.pan}<strong>Move ${escapeHtml(BUILDING_INFO[b.type].label)}</strong><span>Tap a new location</span><button class="btn" data-action="cancel-move">Cancel</button></div>`;
  }
  if (state.pendingTee) {
    return `<div class="move-banner">${SVG_ICONS.catHoles}<strong>Hole Tee Placed</strong><span>Tap or click Green location</span><button class="btn" data-action="cancel-pending-tee">Cancel</button></div>`;
  }
  return '';
}

function renderFanMenu(): string {
  if (state.selectedEntityId || state.selectedStaffId || mobileDrawerOpen) return '';
  if (state.playMode.active) {
    return `<div class="fan-menu${state.uiFanOpen ? ' open' : ''}">
      <button class="fan-fab" data-action="toggle-fan" title="Quick actions" aria-label="Quick actions">${SVG_ICONS.menu}</button>
      <div class="fan-items">
        <button class="fan-item" data-action="toggle-mute" title="${state.settings.muted ? 'Unmute Audio' : 'Mute Audio'}">${state.settings.muted ? SVG_ICONS.speakerOff : SVG_ICONS.speaker}<span>${state.settings.muted ? 'Unmute' : 'Mute'}</span></button>
        <button class="fan-item" data-action="start-tutorial" title="Interactive Tutorial">${SVG_ICONS.tutorial}<span>Tutorial</span></button>
        <button class="fan-item" data-action="open-modal" data-val="settings" title="Settings">${SVG_ICONS.settings}<span>Settings</span></button>
        <button class="fan-item" data-action="title-screen" title="Title Screen">${SVG_ICONS.home}<span>Title</span></button>
      </div>
    </div>`;
  }
  return `<div class="fan-menu${state.uiFanOpen ? ' open' : ''}">
    <button class="fan-fab" data-action="toggle-fan" title="Quick actions" aria-label="Quick actions">${SVG_ICONS.menu}</button>
    <div class="fan-items">
      <button class="fan-item" data-action="toggle-mute" title="${state.settings.muted ? 'Unmute Audio' : 'Mute Audio'}">${state.settings.muted ? SVG_ICONS.speakerOff : SVG_ICONS.speaker}<span>${state.settings.muted ? 'Unmute' : 'Mute'}</span></button>
      <button class="fan-item" data-action="start-tutorial" title="Interactive Tutorial">${SVG_ICONS.tutorial}<span>Tutorial</span></button>
      <button class="fan-item" data-action="title-screen" title="Title Screen">${SVG_ICONS.home}<span>Title</span></button>
      <button class="fan-item" data-action="save-local" title="Save">${SVG_ICONS.save}<span>Save</span></button>
      <button class="fan-item" data-action="load-local" title="Load">${SVG_ICONS.folder}<span>Load</span></button>
      <button class="fan-item" data-action="open-modal" data-val="settings" title="Settings">${SVG_ICONS.settings}<span>Settings</span></button>
    </div>
  </div>`;
}

function renderHud(): void {
  const prevDrawerScroll = (hudRoot.querySelector('.right-drawer') as HTMLElement | null)?.scrollTop ?? 0;
  const prevHoleScroll = document.getElementById('hole-list-body')?.scrollTop ?? 0;
  if (state.selectedEntityId && !state.buildings.some((x) => x.id === state.selectedEntityId)) {
    state.selectedEntityId = null;
  }
  if (state.selectedStaffId && !state.staff.some((x) => x.id === state.selectedStaffId)) {
    state.selectedStaffId = null;
  }
  swingNeedleEl = null;
  lastNewsKey = '';
  lastScKey = '';
  lastLbKey = '';
  lastWindDialKey = '';
  const mode = resolveVisualMode(state);
  appEl.setAttribute('data-mode', mode);
  syncUiTheme();
  lastRenderedPlayPhase = state.playMode.active ? state.playMode.phase : '';
  lastRenderedPlayIdx = state.playMode.active ? state.playMode.currentIdx : -1;

  const initTotalPar = state.holes.reduce((a, h) => a + h.ratings.par, 0);
  const initCap = getMaxGolferCapacity(state);
  const initTod = state.economy.timeOfDay;
  const initTodDotCls = initTod > 0.85 ? 'tod-dot night' : initTod > 0.65 ? 'tod-dot dusk' : 'tod-dot';
  const initWindRad = getScreenWindAngle(state.windAngle, state.settings.mapRotation || 0);
  const spNow = state.playerProfile.skillPoints;
  const lvlNow = state.playerProfile.level;

  const topBar = `
    <div class="top-bar">
      <div class="brand-group" title="${escapeHtml(state.courseName)}">
        ${SVG_ICONS.crest}
        <span class="biome-pill" id="stat-biome">${BIOMES[state.theme].name}</span>
      </div>

      <div class="stats-strip">
        <div class="stat-chip" title="Resort Funds">
          ${SVG_ICONS.coins}
          <span class="val cash" id="stat-cash">$${Math.round(state.economy.cash).toLocaleString()}</span>
        </div>
        <div class="stat-chip" title="Course Star Rating">
          ${SVG_ICONS.star}
          <span class="val gold" id="stat-rating">${state.economy.courseRating.toFixed(1)}★</span>
        </div>
        <div class="stat-chip" title="Holes & Total Par">
          ${SVG_ICONS.course}
          <span class="val" id="stat-course">${state.holes.length}H P${initTotalPar}</span>
        </div>
        <div class="stat-chip" title="Active Golfers / Capacity">
          ${SVG_ICONS.golfers}
          <span class="val" id="stat-golfers">${state.golfers.length}/${initCap}</span>
        </div>
        <div class="stat-chip" title="Day & Time of Day">
          ${SVG_ICONS.clock}
          <span class="${initTodDotCls}" id="stat-tod-dot"></span>
          <span class="val"><span id="stat-day">D${state.economy.day}</span> <span id="stat-clock">${formatClock(initTod)}</span></span>
        </div>
        <div class="stat-chip stat-chip-wind" title="Wind Speed & Direction">
          <div id="stat-wind-dial">${windCompassSvg(initWindRad)}</div>
          <span class="val" id="stat-wind">${state.windSpeed} ${windDirLabel(initWindRad)}</span>
        </div>
      </div>

      <div class="controls-strip">
        ${
          state.playMode.active
            ? `<button class="btn sq-btn ${spNow > 0 ? 'btn-skill-ready' : ''}" id="btn-top-skills" data-action="open-modal" data-val="skills" title="Pro Golfer Skills (${escapeHtml(state.playerProfile.name)} • Lvl ${lvlNow}${spNow > 0 ? ` • ${spNow} Skill Pts!` : ''})">${SVG_ICONS.golfer}<span class="sq-badge ${spNow > 0 ? 'badge-green' : ''}" id="badge-top-skills">${spNow > 0 ? `+${spNow}` : `L${lvlNow}`}</span></button><button class="btn sq-btn btn-danger" data-action="exit-play" title="Exit Play Mode">${SVG_ICONS.close}</button>`
            : `
          <button class="btn sq-btn speed-btn" data-action="cycle-speed" title="Simulation Speed (Space to Pause)">${state.settings.simSpeed === 0 ? '0×' : `${state.settings.simSpeed}×`}</button><button class="btn sq-btn pause-btn ${state.settings.simSpeed === 0 ? 'btn-gold' : ''}" data-action="toggle-pause" title="${state.settings.simSpeed === 0 ? 'Resume Simulation' : 'Pause Simulation'}">${state.settings.simSpeed === 0 ? SVG_ICONS.play : SVG_ICONS.pause}</button>
          <button class="btn sq-btn btn-primary" data-action="play-course" title="Play Your Course">${SVG_ICONS.play}</button>
          <button class="btn sq-btn ${spNow > 0 ? 'btn-skill-ready' : ''}" id="btn-top-skills" data-action="open-modal" data-val="skills" title="Pro Golfer Skills (${escapeHtml(state.playerProfile.name)} • Lvl ${lvlNow}${spNow > 0 ? ` • ${spNow} Skill Pts!` : ''})">
            ${SVG_ICONS.golfer}<span class="sq-badge ${spNow > 0 ? 'badge-green' : ''}" id="badge-top-skills">${spNow > 0 ? `+${spNow}` : `L${lvlNow}`}</span>
          </button>
          <button class="btn sq-btn btn-gold" data-action="open-modal" data-val="tournaments" title="Championship Tournaments">${SVG_ICONS.trophy}</button>
          <button class="btn sq-btn" data-action="open-modal" data-val="resort" title="Resort Finances, Land & Staff">${SVG_ICONS.resort}</button>
        `
        }
        <div class="bar-divider" aria-hidden="true"></div>
        <button class="btn sq-btn" data-action="save-local" title="Save Resort">${SVG_ICONS.save}<span class="dirty-dot ${window.__cozyGolfDirty ? 'active' : ''}" id="btn-dirty-dot"></span></button>
        <button class="btn sq-btn" data-action="load-local" title="Load Saved Resort">${SVG_ICONS.folder}</button>
        <button class="btn sq-btn ${state.settings.muted ? 'btn-danger' : ''}" data-action="toggle-mute" title="${state.settings.muted ? 'Unmute Audio' : 'Mute Audio'}">${state.settings.muted ? SVG_ICONS.speakerOff : SVG_ICONS.speaker}</button>
        <button class="btn sq-btn" data-action="rotate-map" title="Rotate Map 90° (M)">${SVG_ICONS.rotateMap}<span class="sq-badge">${(state.settings.mapRotation || 0) * 90}°</span></button>
        <button class="btn sq-btn ${isLightUiTheme(state.settings.uiTheme) ? 'btn-gold' : ''}" data-action="toggle-ui-theme" title="Cycle UI Theme (${escapeHtml(getUiThemeMeta(normalizeUiTheme(state.settings.uiTheme)).label)} • L)">${isLightUiTheme(state.settings.uiTheme) ? SVG_ICONS.moon : SVG_ICONS.sun}</button>
        <button class="btn sq-btn" data-action="title-screen" title="Title Screen — New or Blank Resort">${SVG_ICONS.home}</button>
        <button class="btn sq-btn ${tutorialActive ? 'btn-gold' : ''}" data-action="start-tutorial" title="Interactive Tutorial">${SVG_ICONS.tutorial}</button>
        <button class="btn sq-btn" data-action="open-modal" data-val="settings" title="Settings & Save/Load">${SVG_ICONS.settings}</button>
      </div>
    </div>
    ${renderMoveBanner()}${renderFanMenu()}${renderSelectionCard()}${
      modal === 'none'
        ? renderTutorialOverlay({
            active: tutorialActive,
            minimized: tutorialMinimized,
            stepIndex: tutorialStepIdx,
            completedSteps: tutorialCompletedSteps,
            isMobile: isCoarseDevice() || window.innerWidth <= 760,
            inPlayMode: state.playMode.active,
            iconHtml: SVG_ICONS.tutorial,
            closeIconHtml: SVG_ICONS.close,
            escapeHtml,
          })
        : ''
    }
  `;

  let holeBug = '';
  if (state.playMode.active) {
    const pm = state.playMode;
    const hole = state.holes[pm.holeIndices[pm.currentIdx]];
    if (hole) {
      const doneStrokes = pm.scores.reduce((a, s) => a + s.strokes, 0);
      const donePar = pm.scores.reduce((a, s) => a + s.par, 0);
      const toPar = doneStrokes - donePar;
      const scoreCls = toPar < 0 ? 'score-under' : toPar > 0 ? 'score-over' : '';
      const scoreLabel = pm.scores.length === 0 ? 'E' : toPar === 0 ? 'E' : toPar > 0 ? `+${toPar}` : `${toPar}`;
      holeBug = `
        <div class="play-hole-bug">
          <div class="bug-hole-num">${hole.number}</div>
          <div>
            <div style="font-size:13px;font-weight:800;color:var(--accent-gold)">${escapeHtml(hole.name)}</div>
            <div class="play-bug-meta">
              <span>PAR ${hole.ratings.par} • ${hole.ratings.yards} YDS • ${hole.ratings.overall.toFixed(1)}★</span>
              <span id="play-bug-stroke" style="color:var(--text-main);font-weight:700">Stroke ${pm.strokesOnHole + 1}</span>
              <span class="score-pill ${scoreCls}" id="play-bug-score" title="Round Score to Par">${scoreLabel}</span>
            </div>
          </div>
        </div>
      `;
    }
  }

  const mOpen = mobileDrawerOpen ? ' mobile-open' : '';
  let rightDrawer = '';
  if (state.playMode.active && state.tournament.active) {
    rightDrawer = `
      <div class="right-drawer${mOpen}">
        <div class="drawer-card">
          <div class="drawer-header">
            <span>${SVG_ICONS.trophy} ${escapeHtml(state.tournament.def?.name ?? 'Leaderboard')}</span>
            <div style="display:flex;align-items:center;gap:4px">
              <span>$${state.tournament.def?.purse.toLocaleString()}</span>
              <button class="btn sq-btn-xs mobile-only-btn" data-action="toggle-mobile-drawer" title="Close">${SVG_ICONS.close}</button>
            </div>
          </div>
          <div class="hole-list" id="leaderboard-body"></div>
        </div>
        <div class="drawer-card">
          <div class="drawer-header"><span>📋 Scorecard</span><span id="scorecard-total">In Progress</span></div>
          <div class="hole-list" id="scorecard-body"></div>
        </div>
      </div>
    `;
  } else if (state.playMode.active) {
    rightDrawer = `
      <div class="right-drawer${mOpen}">
        <div class="drawer-card">
          <div class="drawer-header">
            <span>📋 Scorecard</span>
            <div style="display:flex;align-items:center;gap:4px">
              <span id="scorecard-total">In Progress</span>
              <button class="btn sq-btn-xs mobile-only-btn" data-action="toggle-mobile-drawer" title="Close">${SVG_ICONS.close}</button>
            </div>
          </div>
          <div class="hole-list" id="scorecard-body"></div>
        </div>
      </div>
    `;
  } else if (drawerCollapsed) {
    rightDrawer = `
      <div class="right-drawer collapsed${mOpen}">
        <button class="quick-pad-btn" data-action="toggle-drawer" title="Expand Course Map & Holes">${SVG_ICONS.map}</button>
      </div>
    `;
  } else {
    rightDrawer = `
      <div class="right-drawer${mOpen}">
        <div class="drawer-card">
          <div class="drawer-header">
            <span>${SVG_ICONS.map} Map</span>
            <button class="btn sq-btn-xs" data-action="toggle-drawer" title="Collapse Panel">${SVG_ICONS.close}</button>
          </div>
          <div class="minimap-wrap"><canvas id="minimap-canvas" width="136" height="136"></canvas></div>
        </div>
        <div class="drawer-card">
          <div class="drawer-header">
            <span id="holes-header">Holes (${state.holes.length}/18)</span>
            <div style="display:flex;align-items:center;gap:4px">
              <span id="holes-par-total">P0</span>
              <button class="btn btn-mini" data-action="expand-all-holes" title="Expand All Hole Details">▾ All</button>
              <button class="btn btn-mini" data-action="collapse-all-holes" title="Collapse All Hole Details">▴ All</button>
            </div>
          </div>
          <div class="hole-sort-bar" aria-label="Sort holes">
            ${(
              [
                ['order', '#'],
                ['rating', '★'],
                ['par', 'Par'],
                ['yards', 'Yds'],
                ['name', 'A-Z'],
              ] as const
            )
              .map(
                ([m, lbl]) =>
                  `<button class="hole-sort-btn ${holeSortMode === m ? 'active' : ''}" data-action="sort-holes" data-val="${m}" title="Sort holes by ${m}">${lbl}</button>`
              )
              .join('')}
          </div>
          <div class="hole-list" id="hole-list-body"></div>
        </div>

        <div class="drawer-card">
          <div class="drawer-header">
            <span>📰 Ticker</span>
            <span id="ticker-rep">R28</span>
          </div>
          <div class="news-list" id="news-list-body"></div>
        </div>
      </div>
    `;
  }

  let bottomDock = '';
  if (state.playMode.active) {
    bottomDock = renderPlayDock();
  } else {
    const catTools = TOOL_CATALOG.filter((t) => t.cat === state.selectedCategory);
    const subcatDefs = DOCK_SUBCATS[state.selectedCategory];
    const activeSubcat = subcatDefs ? selectedSubcat[state.selectedCategory] || 'all' : 'all';
    const tools = activeSubcat === 'all' ? catTools : catTools.filter((t) => t.subcat === activeSubcat);
    const isStaffTab = state.selectedCategory === 'staff';
    const desc = getToolDescription(hoverToolId ?? state.selectedTool);
    const isPinned = Boolean(state.settings.dockPinned);
    const openNow = isDockOpen();
    const catNames: Record<ToolCategory, string> = {
      terrain: 'Terrain',
      holes: 'Holes',
      sculpt: 'Sculpt',
      scenery: 'Scenery',
      buildings: 'Buildings',
      staff: 'Staff',
    };
    const catLabel = catNames[state.selectedCategory] || state.selectedCategory;
    const hasPendingPlacement = Boolean(state.pendingTee || state.movingBuildingId || state.assigningStaffZoneId);
    const hasActiveTool = state.selectedTool !== 'select' || hasPendingPlacement;
    const toolLabel = isStaffTab
      ? `Staff (${state.staff.length})`
      : !hasActiveTool
      ? `Build · ${catLabel}`
      : state.selectedTool === 'rotate'
      ? `${catLabel} · Rotate`
      : state.selectedTool === 'bulldoze'
      ? `${catLabel} · Bulldoze`
      : `${catLabel} · ${TOOL_CATALOG.find((t) => t.id === state.selectedTool)?.label ?? 'Select'}`;
    const filteredStaff = state.staff.filter((s) => staffDockFilter === 'all' || s.role === staffDockFilter);
    const subtabsHtml =
      !isStaffTab && subcatDefs
        ? `<div class="dock-subtabs" role="tablist" aria-label="${escapeHtml(state.selectedCategory)} sub-categories">
            ${subcatDefs
              .map(([sid, slabel]) => {
                const cnt = sid === 'all' ? catTools.length : catTools.filter((t) => t.subcat === sid).length;
                return `<button class="dock-subtab ${activeSubcat === sid ? 'active' : ''}" data-action="subcat" data-val="${sid}">${escapeHtml(slabel)} <span class="subtab-cnt">${cnt}</span></button>`;
              })
              .join('')}
          </div>`
        : '';

    const staffDockHtml = `
      <div class="staff-dock-wrap">
        <div class="staff-hire-group">
          <button class="tool-btn sq-tile ${state.economy.cash < 400 ? 'unaffordable' : ''}" data-action="hire" data-val="groundskeeper" title="Hire Groundskeeper ($400 • $75/d)">
            <span class="tool-emoji">${SVG_ICONS.groundskeeper}</span><span class="t-name">Grounds</span><span class="t-cost">$400</span>
          </button>
          <button class="tool-btn sq-tile ${state.economy.cash < 600 ? 'unaffordable' : ''}" data-action="hire" data-val="drinkcart" title="Hire Drink Cart ($600 • $95/d)">
            <span class="tool-emoji">${SVG_ICONS.drink}</span><span class="t-name">Drink Cart</span><span class="t-cost">$600</span>
          </button>
          <button class="tool-btn sq-tile ${state.economy.cash < 500 ? 'unaffordable' : ''}" data-action="hire" data-val="marshal" title="Hire Course Marshal ($500 • $85/d)">
            <span class="tool-emoji">${SVG_ICONS.marshal}</span><span class="t-name">Marshal</span><span class="t-cost">$500</span>
          </button>
          <button class="tool-btn sq-tile ${state.economy.cash < 550 ? 'unaffordable' : ''}" data-action="hire" data-val="caddy" title="Hire Pro Caddy ($550 • $90/d)">
            <span class="tool-emoji">${SVG_ICONS.caddy}</span><span class="t-name">Pro Caddy</span><span class="t-cost">$550</span>
          </button>
        </div>
        <div class="bar-divider" aria-hidden="true" style="height:auto"></div>
        <div class="staff-roster-panel">
          <div class="staff-filter-pills">
            ${(
              [
                ['all', `All (${state.staff.length})`],
                ['groundskeeper', 'Grounds'],
                ['drinkcart', 'Carts'],
                ['marshal', 'Marshals'],
                ['caddy', 'Caddies'],
              ] as const
            )
              .map(
                ([rf, lbl]) =>
                  `<button class="hole-sort-btn ${staffDockFilter === rf ? 'active' : ''}" style="flex:0 0 auto;padding:2px 7px" data-action="staff-dock-filter" data-val="${rf}">${lbl}</button>`
              )
              .join('')}
          </div>
          <div class="staff-roster-strip">
            ${
              filteredStaff.length === 0
                ? `<div style="font-size:11px;color:var(--text-muted);display:flex;align-items:center;padding:6px 4px">${
                    state.staff.length === 0
                      ? 'Hire staff on the left to manage individuals & patrol zones.'
                      : 'No employees match this role filter.'
                  }</div>`
                : filteredStaff
                    .map((st) => {
                      const lv = st.level || 1;
                      const upgCost = lv < 5 ? getStaffUpgradeCost(st.role, lv) : 0;
                      const canUpg = lv < 5 && state.economy.cash >= upgCost;
                      const hasZone = typeof st.patrolX === 'number' && typeof st.patrolY === 'number';
                      return `
                <div class="staff-card ${state.selectedStaffId === st.id ? 'active' : ''}" data-action="select-staff-dock" data-val="${escapeHtml(st.id)}" title="Click to select & locate ${escapeHtml(st.name)}">
                  <div class="staff-card-top">
                    <span class="staff-card-name">${SVG_ICONS[staffIconKey(st.role)]} ${escapeHtml(st.name)}</span>
                    <span class="score-pill" style="font-size:9px;padding:1px 5px">Lv.${lv}</span>
                  </div>
                  <div class="staff-card-sub">
                    <span>${hasZone ? `⌖ r=${st.patrolRadius ?? 7}` : '🌐 Roam'}</span>
                    <span>$${st.wage}/d</span>
                  </div>
                  <div class="staff-card-actions">
                    <button class="btn btn-mini" data-action="assign-staff-zone" data-val="${escapeHtml(st.id)}" title="Set Patrol Area">⌖ Area</button>
                    ${
                      hasZone
                        ? `<button class="btn btn-mini" data-action="clear-staff-zone" data-val="${escapeHtml(st.id)}" title="Switch to Free Roam">🌐</button>`
                        : ''
                    }
                    ${
                      lv < 5
                        ? `<button class="btn btn-mini ${canUpg ? 'btn-primary' : ''}" data-action="upgrade-staff" data-val="${escapeHtml(st.id)}" ${canUpg ? '' : 'disabled'} title="Upgrade to Lv.${lv + 1} ($${upgCost.toLocaleString()})">⬆ $${upgCost}</button>`
                        : '<span style="font-size:9px;font-weight:800;color:var(--accent-gold);margin-left:auto">MAX</span>'
                    }
                  </div>
                </div>`;
                    })
                    .join('')
            }
          </div>
        </div>
      </div>
    `;

    bottomDock = `
      <div class="bottom-dock-shell ${isPinned ? 'pinned' : 'unpinned'}${dockFocused ? ' focused' : ''}${dockCollapsed ? ' force-collapsed' : ''}">
        <div class="dock-tab-bar">
          <button class="dock-tab-handle" data-action="toggle-dock-collapse" aria-expanded="${openNow ? 'true' : 'false'}" title="${openNow ? 'Hide Build Menu (B)' : 'Open Build Menu (B)'}">
            <span class="dock-tab-chevron" aria-hidden="true">▲</span>
            <span class="dock-tab-label">${escapeHtml(toolLabel)}</span>
          </button>
          ${
            hasActiveTool
              ? `<button class="dock-tab-clear" data-action="clear-tool" title="Clear active tool &amp; navigate (2-Finger Tap / 2× R-Click)" aria-label="Clear active tool">${SVG_ICONS.close}</button>`
              : ''
          }
          <button class="dock-tab-pin dock-pin-btn ${isPinned ? 'active' : ''}" data-action="toggle-dock-pin" title="${isPinned ? 'Pinned open — tap to auto-hide (P)' : 'Auto-hide behind tab — tap to pin open (P)'}">
            ${SVG_ICONS.pin}
          </button>
        </div>
        <div class="dock-collapse-wrap">
          <div class="bottom-dock">
            <div class="dock-top">
              <div class="cat-tabs">
                ${(
                  [
                    ['terrain', SVG_ICONS.catTerrain, 'Terrain'],
                    ['holes', SVG_ICONS.catHoles, 'Holes'],
                    ['sculpt', SVG_ICONS.catSculpt, 'Sculpt'],
                    ['scenery', SVG_ICONS.catScenery, 'Scenery'],
                    ['buildings', SVG_ICONS.catBuildings, 'Buildings'],
                    ['staff', SVG_ICONS.catStaff, 'Staff'],
                  ] as const
                )
                  .map(
                    ([cat, icon, label]) => `
                  <button class="cat-tab sq-tab ${state.selectedCategory === cat ? 'active' : ''}" data-action="cat" data-val="${cat}" title="${label}">
                    ${icon}<span class="cat-label">${label}</span>
                  </button>`
                  )
                  .join('')}
              </div>

              <div class="dock-sep"></div>

              <div class="controls-strip">
                <button class="btn sq-btn dock-history-btn" id="btn-dock-undo" data-action="undo" title="Undo (Ctrl+Z)" ${canUndo() ? '' : 'disabled'}>${SVG_ICONS.undo}</button>
                <button class="btn sq-btn dock-history-btn" id="btn-dock-redo" data-action="redo" title="Redo (Ctrl+Y)" ${canRedo() ? '' : 'disabled'}>${SVG_ICONS.redo}</button>
                <div class="bar-divider" aria-hidden="true"></div>
                <button class="btn sq-btn" data-action="tool" data-val="select" title="Clear Tool / Base Navigation (V • 2× R-Click • 2-Finger Tap)">${SVG_ICONS.pan}<span class="btn-label-mobile">Navigate</span></button>
                <button class="btn sq-btn ${state.selectedTool === 'rotate' ? 'btn-gold' : ''}" data-action="rotate-btn" title="Rotate Placement (R) — Current: ${state.buildingRotation * 90}°">
                  ${SVG_ICONS.rotatePlacement}<span class="sq-badge">${state.buildingRotation * 90}°</span>
                </button>
                <button class="btn sq-btn ${state.selectedTool === 'bulldoze' ? 'btn-danger' : ''}" data-action="tool" data-val="bulldoze" title="Clear / Bulldoze (X or Del)">${SVG_ICONS.trash}</button>
                <button class="btn sq-btn" data-action="cycle-style" title="Building Style ${state.buildingStyle + 1} (T)">${SVG_ICONS.palette}<span class="sq-badge">${state.buildingStyle + 1}</span></button>
                <div class="seg-group" title="Terrain Brush — square footprint ([ / ])">
                  <button class="seg-btn sq-seg ${state.brushSize === 1 ? 'active' : ''}" data-action="brush" data-val="1" title="Single grid square (1×1)">1×1</button>
                  <button class="seg-btn sq-seg ${state.brushSize === 2 ? 'active' : ''}" data-action="brush" data-val="2" title="3×3 square">3×3</button>
                  <button class="seg-btn sq-seg ${state.brushSize === 3 ? 'active' : ''}" data-action="brush" data-val="3" title="5×5 square">5×5</button>
                </div>
              </div>
            </div>

            ${subtabsHtml}

            <div class="tool-tooltip-bar">
              <span id="tool-tooltip-text">${isStaffTab ? `Course Staff Roster (${state.staff.length}) — click any employee card to inspect, assign Patrol Area, or upgrade.` : escapeHtml(desc)}</span>
            </div>

            <div class="tool-strip">
              ${
                isStaffTab
                  ? staffDockHtml
                  : tools
                      .map((t) => {
                        const locked = isToolLocked(state, t.id);
                        const minCost = Number(t.cost.split('–')[0].replace(/[^0-9]/g, '')) || 0;
                        const unaffordable = !locked && minCost > 0 && state.economy.cash < minCost;
                        return `
                <button class="tool-btn sq-tile ${state.selectedTool === t.id ? 'active' : ''} ${locked ? 'locked' : ''} ${unaffordable ? 'unaffordable' : ''}" data-action="tool" data-val="${t.id}" data-tool-hover="${t.id}" ${locked ? 'aria-disabled="true"' : ''} title="${locked ? getUnlockMessage(t.id) : `${t.label} (${t.cost})`}">
                  <img class="tool-thumb" src="${proceduralSprites.getToolThumbnailUrl(t.id, state.theme, state.buildingRotation, state.buildingStyle)}" alt="${t.label}" />
                  <span class="t-name">${escapeHtml(t.label)}</span>
                  <span class="t-cost">${locked ? '🔒' : t.cost}</span>
                </button>`;
                      })
                      .join('')
              }
            </div>
          </div>
        </div>
      </div>
    `;
  }

  const quickPad = `
    <div class="touch-quick-pad" aria-label="Camera and Touch Controls">
      <button class="quick-pad-btn" data-action="zoom-in" title="Zoom In">＋</button>
      <button class="quick-pad-btn" data-action="zoom-out" title="Zoom Out">－</button>
      <button class="quick-pad-btn" data-action="recenter" title="Center Course">⌖</button>
      <button class="quick-pad-btn" data-action="fullscreen" title="Toggle Fullscreen">⛶</button>
      <button class="quick-pad-btn mobile-only-btn ${mobileDrawerOpen ? 'active' : ''}" data-action="toggle-mobile-drawer" title="Course Map & Holes">${SVG_ICONS.map}</button>
    </div>
  `;

  hudRoot.innerHTML = topBar + holeBug + quickPad + rightDrawer + bottomDock;

  const minimap = document.getElementById('minimap-canvas') as HTMLCanvasElement | null;
  if (minimap) {
    const jumpMinimap = (ev: PointerEvent) => {
      const r = minimap.getBoundingClientRect();
      let fx = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
      let fy = Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height));
      const mRot = (state.settings?.mapRotation || 0) % 4;
      if (mRot) {
        const dx = fx - 0.5;
        const dy = fy - 0.5;
        const c = Math.cos((-mRot * Math.PI) / 2);
        const s = Math.sin((-mRot * Math.PI) / 2);
        fx = 0.5 + dx * c - dy * s;
        fy = 0.5 + dx * s + dy * c;
      }
      centerCameraOnGrid(fx * state.mapWidth, fy * state.mapHeight);
    };
    minimap.addEventListener('pointerdown', (ev) => {
      isMinimapDragging = true;
      try {
        minimap.setPointerCapture(ev.pointerId);
      } catch {
        // Ignore unsupported pointer capture
      }
      jumpMinimap(ev);
    });
    minimap.addEventListener('pointermove', (ev) => {
      if (isMinimapDragging) jumpMinimap(ev);
    });
  }

  updateHudTick();
  syncDockOpenDom();
  syncTutorialHighlight();
  syncTopBarMetrics();
  syncBottomDockMetrics();
  requestAnimationFrame(() => {
    syncTopBarMetrics();
    syncBottomDockMetrics();
  });
  const dockShell = hudRoot.querySelector('.bottom-dock-shell') as HTMLElement | null;
  if (dockShell) {
    dockShell.addEventListener('pointerleave', (ev) => {
      if (ev.pointerType !== 'mouse' || state.settings.dockPinned) return;
      const ae = document.activeElement as HTMLElement | null;
      if (ae && dockShell.contains(ae)) ae.blur();
      if (dockFocused) {
        dockFocused = false;
        syncDockOpenDom();
      }
    });
  }
  const nextDrawer = hudRoot.querySelector('.right-drawer') as HTMLElement | null;
  if (nextDrawer && prevDrawerScroll > 0) nextDrawer.scrollTop = prevDrawerScroll;
  const nextHoleList = document.getElementById('hole-list-body');
  if (nextHoleList && prevHoleScroll > 0) nextHoleList.scrollTop = prevHoleScroll;
}

function renderPlayDock(): string {
  const pm = state.playMode;
  const hole = state.holes[pm.holeIndices[pm.currentIdx]];
  if (!hole) return '';

  const distTiles = Math.hypot(hole.flagX - pm.ballX, hole.flagY - pm.ballY);
  const distYds = Math.round(distTiles * YARDS_PER_TILE);
  const ballTile = getTile(state, pm.ballX, pm.ballY);
  const terrain = ballTile?.terrain ?? 'rough';
  const tinfo = TERRAIN_INFO[terrain];
  const liePct = Math.round(getPlayerEffectiveLie(state, tinfo.liePenalty) * 100);
  const club = CLUBS[pm.selectedClubIndex];
  const recClubIdx = pickBestClub(distTiles, terrain === 'green', terrain === 'sand');
  const pwrMult = getPlayerPowerMult(state);
  const sweetPct = Math.round(getPlayerSweetSpotHalfWidth(state) * 100);
  const sweetLeft = 50 - sweetPct / 2;

  if (pm.phase === 'round_complete') {
    const totalStrokes = pm.scores.reduce((a, s) => a + s.strokes, 0);
    const totalPar = pm.scores.reduce((a, s) => a + s.par, 0);
    const toPar = totalStrokes - totalPar;
    const toParCls = toPar < 0 ? 'score-under' : toPar > 0 ? 'score-over' : '';
    const toParTxt = toPar === 0 ? 'E' : toPar > 0 ? `+${toPar}` : `${toPar}`;
    const res = state.tournament.lastResult;

    return `
      <div class="play-dock">
        <div class="play-header">
          <div>
            <strong style="font-size:17px;color:var(--accent-gold)">
              ${res ? `${SVG_ICONS.trophy} ${escapeHtml(res.tournamentName)} — Finished #${res.place}!` : `${SVG_ICONS.crest} Round Complete!`}
            </strong>
            <div style="font-size:13px;margin-top:4px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <span>Final Score: <strong>${totalStrokes}</strong></span>
              <span class="score-pill ${toParCls}">${toParTxt}</span>
              ${res ? `<span>• Prize Won: <strong style="color:var(--accent-green)">$${res.prize.toLocaleString()}</strong></span>` : ''}
            </div>
          </div>
          <button class="btn btn-primary" data-action="exit-play">Return to Course Designer</button>
        </div>
      </div>
    `;
  }

  if (pm.phase === 'hole_complete') {
    const hasMore = pm.currentIdx + 1 < pm.holeIndices.length;
    const lastScore = pm.scores[pm.scores.length - 1];
    const holeDiff = lastScore ? lastScore.strokes - lastScore.par : 0;
    const holeCls = holeDiff < 0 ? 'score-under' : holeDiff > 0 ? 'score-over' : '';
    const holeLabel = holeDiff === 0 ? 'Par' : holeDiff > 0 ? `+${holeDiff}` : `${holeDiff}`;
    return `
      <div class="play-dock">
        <div class="play-header">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <strong style="font-size:16px;color:var(--accent-green)">${escapeHtml(pm.lastShotSummary)}</strong>
            ${lastScore ? `<span class="score-pill ${holeCls}">${lastScore.strokes} (${holeLabel})</span>` : ''}
          </div>
          <button class="btn btn-gold" data-action="next-hole">
            ${hasMore ? `Next Hole (#${state.holes[pm.holeIndices[pm.currentIdx + 1]].number}) →` : `Finish Round ${SVG_ICONS.trophy}`}
          </button>
        </div>
      </div>
    `;
  }

  const isSwinging = pm.phase === 'swing_power' || pm.phase === 'swing_accuracy';
  const swingBtnText =
    pm.phase === 'aiming'
      ? `${SVG_ICONS.golfer} SWING (Space)`
      : pm.phase === 'swing_power'
      ? '⚡ LOCK POWER!'
      : pm.phase === 'swing_accuracy'
      ? '🎯 LOCK ACCURACY!'
      : 'Ball in Flight...';

  return `
    <div class="play-dock">
      <div class="play-header">
        <div style="font-size:12.5px;color:var(--text-muted)">
          Stroke <strong style="color:var(--text-main)">${pm.strokesOnHole + 1}</strong> •
          Pin: <strong style="color:var(--accent-gold)">${distYds} yds</strong> •
          ${escapeHtml(pm.lastShotSummary)}
        </div>
        <div class="seg-group" title="Shot Shape">
          ${(
            [
              ['normal', '● Straight', 'Normal straight shot (1)'],
              ['fade_l', '↱ Fade', 'Fade: Starts Left → Curves Right • Higher, Soft Landing (2)'],
              ['fade_r', '↰ Draw', 'Draw: Starts Right → Curves Left • Lower, +Distance & Roll (3)'],
              ['loft', '↑ Loft', 'High Loft: Clears trees & checks up fast (4)'],
              ['punch', '↓ Punch', 'Low Punch: Stays under branches & runs far (5)'],
            ] as const
          )
            .map(
              ([id, txt, tip]) => `
            <button class="seg-btn sq-seg ${pm.shotShape === id ? 'active' : ''}" data-action="shape" data-val="${id}" title="${tip}">
              ${txt}
            </button>`
            )
            .join('')}
        </div>
      </div>

      <div class="play-caddie-row">
        <div class="lie-badge">
          ${liePreviewSvg(terrain)}
          <div>
            <div style="font-weight:800;color:var(--text-main)">${tinfo.label}</div>
            <div style="font-size:10px;color:${liePct >= 95 ? 'var(--accent-green)' : 'var(--accent-gold)'}">Lie: ${liePct}%</div>
            <div class="lie-bar-track"><div class="lie-bar-fill" style="width:${Math.min(100, liePct)}%"></div></div>
          </div>
        </div>

        <div class="club-strip">
          ${CLUBS.map((c, idx) => {
            const yds = Math.round(c.maxYards * (c.isPutter ? 1 : pwrMult));
            const isRec = idx === recClubIdx;
            return `
            <button class="club-btn ${pm.selectedClubIndex === idx ? 'active' : ''}" style="position:relative" data-action="club" data-val="${idx}" title="${c.name} (${yds}y with Power ${state.playerProfile.skills.power}/20)${isRec ? ' • Caddie Pick' : ''}">
              ${isRec ? '<span style="position:absolute;top:2px;right:4px;font-size:7px;color:var(--accent-green);line-height:1" aria-hidden="true">●</span>' : ''}
              <span>${c.shortName}</span>
              <span class="club-yds">${yds}y</span>
            </button>`;
          }).join('')}
        </div>
      </div>

      <div class="play-caddie-row">
        <div class="swing-meter-wrap">
          <div style="font-size:11.5px;font-weight:800;min-width:96px;color:var(--accent-gold)">
            ${pm.phase === 'swing_accuracy' ? 'SWEET SPOT:' : pm.phase === 'swing_power' ? 'POWER:' : `${club.name}:`}
          </div>
          <div class="swing-bar ${pm.phase === 'swing_accuracy' ? 'accuracy' : ''}">
            <div class="swing-ticks"></div>
            ${
              pm.phase === 'swing_accuracy'
                ? `<div class="swing-sweetspot" style="left:${sweetLeft.toFixed(1)}%;width:${sweetPct.toFixed(1)}%"></div>`
                : ''
            }
            <div class="swing-needle" style="left:${(pm.swingMeter * 100).toFixed(1)}%"></div>
          </div>
        </div>
        <div class="controls-strip">
          <button class="btn ${isSwinging ? 'btn-gold' : 'btn-primary'}" data-action="swing" ${pm.phase === 'ball_in_motion' ? 'disabled' : ''}>
            ${swingBtnText}
          </button>
          ${pm.phase === 'aiming' ? '<button class="btn" data-action="quick-hit" title="Instant shot without meter">⚡ Quick Hit</button>' : ''}
        </div>
      </div>
    </div>
  `;
}

function updateHudTick(): void {
  const totalPar = state.holes.reduce((a, h) => a + h.ratings.par, 0);
  const cap = getMaxGolferCapacity(state);

  const setText = (id: string, txt: string) => {
    const el = document.getElementById(id);
    if (el && el.textContent !== txt) el.textContent = txt;
  };

  setText('stat-biome', BIOMES[state.theme].name);
  setText('stat-cash', `$${Math.round(state.economy.cash).toLocaleString()}`);
  setText('stat-rating', `${state.economy.courseRating.toFixed(1)}★`);
  setText('stat-course', `${state.holes.length}H P${totalPar}`);
  setText('stat-golfers', `${state.golfers.length}/${cap}`);
  setText('stat-day', `D${state.economy.day}`);
  setText('stat-clock', formatClock(state.economy.timeOfDay));

  const todDot = document.getElementById('stat-tod-dot');
  if (todDot) {
    const tod = state.economy.timeOfDay;
    const nextCls = tod > 0.85 ? 'tod-dot night' : tod > 0.65 ? 'tod-dot dusk' : 'tod-dot';
    if (todDot.className !== nextCls) todDot.className = nextCls;
  }

  const dirtyDot = document.getElementById('btn-dirty-dot');
  if (dirtyDot) {
    dirtyDot.classList.toggle('active', Boolean(window.__cozyGolfDirty));
  }

  const undoDisabledNow = !canUndo();
  const redoDisabledNow = !canRedo();
  const undoBtn = document.getElementById('btn-dock-undo') as HTMLButtonElement | null;
  if (undoBtn) undoBtn.disabled = undoDisabledNow;
  const redoBtn = document.getElementById('btn-dock-redo') as HTMLButtonElement | null;
  if (redoBtn) redoBtn.disabled = redoDisabledNow;
  document.querySelectorAll<HTMLButtonElement>('.dock-history-btn[data-action="undo"]').forEach((btn) => {
    btn.disabled = undoDisabledNow;
  });
  document.querySelectorAll<HTMLButtonElement>('.dock-history-btn[data-action="redo"]').forEach((btn) => {
    btn.disabled = redoDisabledNow;
  });

  const sp = state.playerProfile.skillPoints;
  const lvl = state.playerProfile.level;
  const skillBtn = document.getElementById('btn-top-skills') as HTMLButtonElement | null;
  if (skillBtn) {
    skillBtn.classList.toggle('btn-skill-ready', sp > 0);
    const nextTitle = `Pro Golfer Skills (${state.playerProfile.name} • Lvl ${lvl}${sp > 0 ? ` • ${sp} Skill Pts!` : ''})`;
    if (skillBtn.title !== nextTitle) skillBtn.title = nextTitle;
  }
  const skillBadge = document.getElementById('badge-top-skills');
  if (skillBadge) {
    skillBadge.classList.toggle('badge-green', sp > 0);
    const badgeTxt = sp > 0 ? `+${sp}` : `L${lvl}`;
    if (skillBadge.textContent !== badgeTxt) skillBadge.textContent = badgeTxt;
  }

  const windRad = getScreenWindAngle(state.windAngle, state.settings.mapRotation || 0);
  setText('stat-wind', `${state.windSpeed} ${windDirLabel(windRad)}`);
  const windDialKey = `${windRad.toFixed(3)}`;
  if (windDialKey !== lastWindDialKey) {
    const dial = document.getElementById('stat-wind-dial');
    if (dial) {
      const needle = dial.querySelector('.wind-compass-needle');
      if (needle) {
        const deg = Math.round((windRad * 180) / Math.PI) + 90;
        needle.setAttribute('transform', `rotate(${deg} 12 12)`);
      } else {
        dial.innerHTML = windCompassSvg(windRad);
      }
      lastWindDialKey = windDialKey;
    }
  }
  setText('staff-count-inline', String(state.staff.length));
  audioEngine.updateAmbience(state.theme, state.windSpeed, state.economy.timeOfDay, state.settings);
  checkTutorialObjectives();

  if (state.playMode.active) {
    const pm = state.playMode;
    const total = pm.scores.reduce((a, s) => a + s.strokes, 0);
    const par = pm.scores.reduce((a, s) => a + s.par, 0);
    const diff = total - par;
    setText('scorecard-total', pm.scores.length > 0 ? `${total} (${diff === 0 ? 'E' : diff > 0 ? '+' + diff : diff})` : 'In Progress');
    setText('play-bug-stroke', `Stroke ${pm.strokesOnHole + 1}`);
    const bugScore = document.getElementById('play-bug-score');
    if (bugScore) {
      const lbl = pm.scores.length === 0 ? 'E' : diff === 0 ? 'E' : diff > 0 ? `+${diff}` : `${diff}`;
      const cls = `score-pill ${diff < 0 ? 'score-under' : diff > 0 ? 'score-over' : ''}`.trim();
      if (bugScore.textContent !== lbl) bugScore.textContent = lbl;
      if (bugScore.className !== cls) bugScore.className = cls;
    }

    const scBody = document.getElementById('scorecard-body');
    if (scBody) {
      const scKey = pm.scores.map((s) => `${s.holeNumber}:${s.par}:${s.strokes}`).join('|');
      if (scKey !== lastScKey || scBody.innerHTML === '') {
        lastScKey = scKey;
        scBody.innerHTML =
          pm.scores.length === 0
            ? '<div style="font-size:11px;color:var(--text-muted)">Click the map to aim, select club & shape, then hit SWING!</div>'
            : pm.scores
                .map((s) => {
                  const d = s.strokes - s.par;
                  const col = d < 0 ? 'var(--accent-green)' : d > 0 ? 'var(--accent-danger)' : 'var(--text-main)';
                  return `<div class="hole-row"><div class="hole-row-top"><span>Hole #${s.holeNumber} (P${s.par})</span><span style="color:${col}">${s.strokes}</span></div></div>`;
                })
                .join('');
      }
    }

    const lbBody = document.getElementById('leaderboard-body');
    if (lbBody && state.tournament.active) {
      const lbKey = state.tournament.competitors
        .map((c) => `${c.name}:${c.scoreToPar}:${c.holesFinished}`)
        .join('|');
      if (lbKey !== lastLbKey || lbBody.innerHTML === '') {
        lastLbKey = lbKey;
        lbBody.innerHTML = state.tournament.competitors
          .map(
            (c, i) => `
          <div class="hole-row" style="${c.isPlayer ? 'border-color: var(--accent-gold); background: rgba(240,207,107,0.16);' : ''}">
            <div class="hole-row-top">
              <span>#${i + 1} ${escapeHtml(c.name)}</span>
              <span style="color:${c.scoreToPar < 0 ? 'var(--accent-green)' : c.scoreToPar > 0 ? 'var(--accent-danger)' : 'var(--text-main)'}">
                ${c.scoreToPar === 0 ? 'E' : c.scoreToPar > 0 ? '+' + c.scoreToPar : c.scoreToPar}
              </span>
            </div>
            <div style="font-size:10px;color:var(--text-muted)">Thru ${c.holesFinished} hole(s)</div>
          </div>`
          )
          .join('');
      }
    }
    return;
  }

  // Live tool, selection card & staff dock affordability updates
  const cashNow = state.economy.cash;
  document.querySelectorAll<HTMLButtonElement>('.selection-card [data-action="upgrade-building"]').forEach((btn) => {
    const b = state.buildings.find((x) => x.id === btn.dataset.val);
    if (!b) return;
    const lv = b.level || 1;
    const ok = lv < 6 && cashNow >= getBuildingUpgradeCost(b.type, lv);
    btn.disabled = !ok;
    btn.classList.toggle('btn-primary', ok);
  });
  document.querySelectorAll<HTMLButtonElement>('.selection-card [data-action="upgrade-staff"]').forEach((btn) => {
    const st = state.staff.find((x) => x.id === btn.dataset.val);
    if (!st) return;
    const lv = st.level || 1;
    const ok = lv < 5 && cashNow >= getStaffUpgradeCost(st.role, lv);
    btn.disabled = !ok;
    btn.classList.toggle('btn-primary', ok);
  });
  document.querySelectorAll<HTMLElement>('.tool-btn[data-tool-hover]').forEach((btn) => {
    const tid = btn.dataset.toolHover as ToolId | undefined;
    if (!tid) return;
    const item = TOOL_CATALOG.find((x) => x.id === tid);
    if (!item || btn.classList.contains('locked')) return;
    const minCost = Number(item.cost.split('–')[0].replace(/[^0-9]/g, '')) || 0;
    btn.classList.toggle('unaffordable', minCost > 0 && cashNow < minCost);
  });
  if (state.selectedCategory === 'staff') {
    const hireCosts: Record<string, number> = { groundskeeper: 400, drinkcart: 600, marshal: 500, caddy: 550 };
    document.querySelectorAll<HTMLElement>('.staff-hire-group [data-action="hire"]').forEach((btn) => {
      const role = btn.dataset.val || '';
      const hc = hireCosts[role] || 0;
      btn.classList.toggle('unaffordable', cashNow < hc);
    });
    document.querySelectorAll<HTMLButtonElement>('.staff-card [data-action="upgrade-staff"]').forEach((btn) => {
      const st = state.staff.find((x) => x.id === btn.dataset.val);
      if (!st) return;
      const lv = st.level || 1;
      const upgCost = getStaffUpgradeCost(st.role, lv);
      const ok = lv < 5 && cashNow >= upgCost;
      btn.disabled = !ok;
      btn.classList.toggle('btn-primary', ok);
    });
  }

  setText('holes-header', `Holes (${state.holes.length}/18)`);
  setText('holes-par-total', `P${totalPar}`);
  setText('ticker-rep', `R${Math.round(state.economy.reputation)}`);

  const holeList = document.getElementById('hole-list-body');
  if (holeList) {
    const activeEl = document.activeElement as HTMLElement | null;
    const editingHoleInput = Boolean(activeEl && activeEl.id === 'hole-rename-input' && holeList.contains(activeEl));
    if (!editingHoleInput) {
      const holeKey = `${holeSortMode}|${renamingHoleId || ''}|${Array.from(expandedHoleIds).join(',')}|${state.holes
        .map(
          (h) =>
            `${h.id}:${h.number}:${h.name}:${h.ratings.par}:${h.ratings.yards}:${h.ratings.overall.toFixed(1)}:${h.ratings.lengthScore}:${h.ratings.difficulty}:${h.ratings.imagination}:${h.ratings.beauty}:${h.ratings.archetypeLabel}:${h.playsToday}:${h.totalStrokes}:${h.isSignature ? 1 : 0}`
        )
        .join(';')}`;
      if (holeKey !== lastHoleListKey || holeList.innerHTML === '') {
        lastHoleListKey = holeKey;
        const prevScroll = holeList.scrollTop;
        if (state.holes.length === 0) {
          holeList.innerHTML = '<div style="font-size:11.5px;color:var(--text-muted)">No holes yet! Use Holes → New Hole below.</div>';
        } else {
          const indexed = state.holes.map((h, i) => ({ h, i }));
          if (holeSortMode === 'rating') indexed.sort((a, b) => b.h.ratings.overall - a.h.ratings.overall);
          else if (holeSortMode === 'par') indexed.sort((a, b) => b.h.ratings.par - a.h.ratings.par || a.i - b.i);
          else if (holeSortMode === 'yards') indexed.sort((a, b) => b.h.ratings.yards - a.h.ratings.yards);
          else if (holeSortMode === 'name') indexed.sort((a, b) => a.h.name.localeCompare(b.h.name));

          holeList.innerHTML = indexed
            .map(({ h, i }) => {
              const hid = String(h.id);
              const isOpen = expandedHoleIds.has(hid) || renamingHoleId === hid;
              const avg = h.playsToday > 0 ? ` • Avg ${(h.totalStrokes / h.playsToday).toFixed(1)}` : '';
              const renameHtml =
                renamingHoleId === hid
                  ? `<div class="hole-rename-row">
                      <input type="text" class="hole-rename-input" id="hole-rename-input" value="${escapeHtml(h.name)}" maxlength="36" data-hole-id="${escapeHtml(hid)}" />
                      <button class="btn btn-primary btn-mini" data-action="save-rename-hole" data-val="${escapeHtml(hid)}" title="Save Name">✓</button>
                      <button class="btn btn-mini" data-action="cancel-rename-hole" title="Cancel">✕</button>
                    </div>`
                  : '';
              const detailsHtml = isOpen
                ? `<div class="hole-details">
                    ${renameHtml}
                    <div style="font-size:9.5px;color:var(--text-muted);margin-bottom:4px">
                      <span style="color:var(--accent-green);font-weight:700">${escapeHtml(h.ratings.archetypeLabel)}</span> • ${h.ratings.yards}y${avg}
                    </div>
                    <div class="mini-bars">
                      <div>Len<div class="mini-bar-track"><div class="mini-bar-fill" style="width:${h.ratings.lengthScore}%;background:#59c987"></div></div></div>
                      <div>Dif<div class="mini-bar-track"><div class="mini-bar-fill" style="width:${h.ratings.difficulty}%;background:#f08a5d"></div></div></div>
                      <div>Img<div class="mini-bar-track"><div class="mini-bar-fill" style="width:${h.ratings.imagination}%;background:#6ec1e4"></div></div></div>
                      <div>Bty<div class="mini-bar-track"><div class="mini-bar-fill" style="width:${h.ratings.beauty}%;background:#e88cd4"></div></div></div>
                    </div>
                    <div class="hole-detail-actions">
                      <button class="btn btn-mini" data-action="move-hole-up" data-val="${i}" ${i === 0 ? 'disabled' : ''} title="Move Hole Earlier">▲</button>
                      <button class="btn btn-mini" data-action="move-hole-down" data-val="${i}" ${i === state.holes.length - 1 ? 'disabled' : ''} title="Move Hole Later">▼</button>
                      <button class="btn btn-mini" data-action="start-rename-hole" data-val="${escapeHtml(hid)}" title="Rename Hole">✎ Rename</button>
                      <button class="btn btn-mini" data-action="focus-hole" data-val="${i}" title="Center Camera on Hole">⌖ Focus</button>
                    </div>
                  </div>`
                : '';
              return `
              <div class="hole-row ${isOpen ? 'expanded' : 'compact'}">
                <div class="hole-row-summary" data-action="toggle-hole-expand" data-val="${escapeHtml(hid)}">
                  <span class="hole-row-name" title="${escapeHtml(h.name)}">${h.isSignature ? '⭐ ' : ''}#${h.number} ${escapeHtml(h.name)}</span>
                  <div class="hole-row-meta">
                    <span>P${h.ratings.par} • ${h.ratings.overall.toFixed(1)}★</span>
                    <button class="btn btn-primary btn-mini" data-action="play-single-hole" data-val="${i}" title="Play Hole #${h.number}">▶</button>
                    <span class="chevron-btn" aria-hidden="true">${isOpen ? '▴' : '▾'}</span>
                  </div>
                </div>
                ${detailsHtml}
              </div>`;
            })
            .join('');
        }
        holeList.scrollTop = prevScroll;
      }
    }
  }

  const newsBody = document.getElementById('news-list-body');
  if (newsBody) {
    const newsKey = state.news
      .slice(0, 6)
      .map((n) => `${n.day}:${n.kind}:${n.text}`)
      .join('|');
    if (newsKey !== lastNewsKey || newsBody.innerHTML === '') {
      lastNewsKey = newsKey;
      newsBody.innerHTML = state.news
        .slice(0, 6)
        .map((n) => `<div class="news-item ${n.kind}"><strong>D${n.day}:</strong> ${escapeHtml(n.text)}</div>`)
        .join('');
    }
  }

  const mm = document.getElementById('minimap-canvas') as HTMLCanvasElement | null;
  if (mm && mm.offsetParent !== null) {
    renderMinimapCanvas(mm, state, cam, window.innerWidth, window.innerHeight);
  }
}

function renderSaveLoadModal(modeKind: 'save' | 'load'): string {
  const isSave = modeKind === 'save';
  const slotsHtml = Array.from({ length: MAX_SAVE_SLOTS }, (_, i) => {
    const slot = i + 1;
    const sum = getSlotSummary(slot);
    const biomeName = sum ? BIOMES[sum.theme as BiomeTheme]?.name || sum.theme : '';
    return `
      <div class="save-slot ${sum ? 'filled' : 'empty'}">
        <div class="save-slot-info">
          <div class="save-slot-title">Slot ${slot}${sum ? ` <span class="save-slot-tag">${escapeHtml(biomeName)}</span>` : ''}</div>
          <div class="save-slot-meta">${sum ? `${escapeHtml(sum.courseName)} • ${sum.holes} holes • $${sum.cash.toLocaleString()} • ${formatSaveTime(sum.savedAt)}` : 'Empty slot'}</div>
        </div>
        <div class="save-slot-actions">
          ${
            isSave
              ? `<button class="btn ${sum ? '' : 'btn-primary'}" data-action="save-slot" data-val="${slot}">${sum ? 'Overwrite' : 'Save Here'}</button>`
              : `<button class="btn ${sum ? 'btn-primary' : ''}" ${sum ? '' : 'disabled'} data-action="load-slot" data-val="${slot}">${sum ? 'Load' : 'Empty'}</button>`
          }
          ${sum ? `<button class="btn btn-danger save-slot-delete" data-action="delete-slot" data-val="${slot}" title="Delete Slot ${slot}">${SVG_ICONS.trash}</button>` : ''}
        </div>
      </div>`;
  }).join('');

  const auto = getAutosaveSummary();
  const autoHtml = auto
    ? `
      <div class="save-slot autosave">
        <div class="save-slot-info">
          <div class="save-slot-title">Autosave <span class="save-slot-tag">Safety copy</span></div>
          <div class="save-slot-meta">${escapeHtml(auto.courseName)} • ${auto.holes} holes • $${auto.cash.toLocaleString()} • ${formatSaveTime(auto.savedAt)}</div>
        </div>
        <div class="save-slot-actions">
          <button class="btn" data-action="load-autosave">Load</button>
          <button class="btn btn-danger save-slot-delete" data-action="delete-autosave" title="Delete Autosave">${SVG_ICONS.trash}</button>
        </div>
      </div>`
    : '';

  return `
    <div class="modal-backdrop" data-action="backdrop-close">
      <div class="modal-card save-modal">
        <div class="modal-title-row">
          <h3 class="modal-title">${isSave ? `${SVG_ICONS.save} Save Resort` : `${SVG_ICONS.folder} Load Resort`}</h3>
          <button class="btn" data-action="close-modal">${SVG_ICONS.close} Close</button>
        </div>
        <p style="margin:0 0 10px;color:var(--text-muted);font-size:12.5px;line-height:1.45">
          ${isSave ? 'Choose a slot to save the current resort. Overwriting replaces that slot.' : 'Choose a save slot to load. Your current unsaved course will be replaced.'}
        </p>
        <div class="save-slots">${slotsHtml}</div>
        ${autoHtml}
        <div style="display:flex;justify-content:flex-end;margin-top:12px">
          <button class="btn" data-action="close-modal">Done</button>
        </div>
      </div>
    </div>`;
}

function renderWelcomeBannerSvg(theme: UiTheme): string {
  const palettes: Record<
    UiTheme,
    {
      skyTop: string;
      skyMid: string;
      skyBot: string;
      sunCore: string;
      sunGlow: string;
      cloud: string;
      ridgeFar: string;
      ridgeMid: string;
      ground: string;
      fairwayA: string;
      fairwayB: string;
      green: string;
      greenRim: string;
      bunker: string;
      bunkerRim: string;
      waterTop: string;
      waterBot: string;
      waterGlint: string;
      clubWall: string;
      clubRoof: string;
      clubWin: string;
      treeDark: string;
      treeLight: string;
      flag: string;
      pole: string;
    }
  > = {
    dark: {
      skyTop: '#0d231b',
      skyMid: '#1a4731',
      skyBot: '#c79b52',
      sunCore: '#fff0b8',
      sunGlow: '#f2c166',
      cloud: 'rgba(255,244,218,.14)',
      ridgeFar: '#163928',
      ridgeMid: '#1f4f34',
      ground: '#163c27',
      fairwayA: '#358e4c',
      fairwayB: '#44a85c',
      green: '#57c96d',
      greenRim: '#2e7d42',
      bunker: '#ebd6a0',
      bunkerRim: '#c7aa6c',
      waterTop: '#2f8fae',
      waterBot: '#1c5e7a',
      waterGlint: 'rgba(220,247,255,.35)',
      clubWall: '#254e37',
      clubRoof: '#153022',
      clubWin: '#ffe08a',
      treeDark: '#123320',
      treeLight: '#28643f',
      flag: '#f05a54',
      pole: '#f4f8f4'
    },
    dark_blue: {
      skyTop: '#091833',
      skyMid: '#173b69',
      skyBot: '#5ba2db',
      sunCore: '#e6f4ff',
      sunGlow: '#7ec4ff',
      cloud: 'rgba(216,238,255,.16)',
      ridgeFar: '#133154',
      ridgeMid: '#1b486b',
      ground: '#143852',
      fairwayA: '#2c846f',
      fairwayB: '#3a9d82',
      green: '#4ec49a',
      greenRim: '#256e5c',
      bunker: '#dde5ee',
      bunkerRim: '#9fb4ca',
      waterTop: '#4aa9e8',
      waterBot: '#2167a1',
      waterGlint: 'rgba(224,244,255,.42)',
      clubWall: '#214772',
      clubRoof: '#122947',
      clubWin: '#bfe4ff',
      treeDark: '#112f48',
      treeLight: '#245d6d',
      flag: '#ff7f66',
      pole: '#eef7ff'
    },
    light: {
      skyTop: '#7ec1ff',
      skyMid: '#bde2ff',
      skyBot: '#eef8ff',
      sunCore: '#fff9d6',
      sunGlow: '#ffe08a',
      cloud: 'rgba(255,255,255,.72)',
      ridgeFar: '#8bc4db',
      ridgeMid: '#6db99c',
      ground: '#6ec485',
      fairwayA: '#5bc872',
      fairwayB: '#73da86',
      green: '#82e692',
      greenRim: '#4aa85f',
      bunker: '#faefc8',
      bunkerRim: '#dfca8f',
      waterTop: '#6ec8f7',
      waterBot: '#46a3db',
      waterGlint: 'rgba(255,255,255,.68)',
      clubWall: '#ffffff',
      clubRoof: '#4d8bc9',
      clubWin: '#9ed3ff',
      treeDark: '#479c64',
      treeLight: '#66bf7f',
      flag: '#e8534a',
      pole: '#ffffff'
    },
    light_green: {
      skyTop: '#9be0b5',
      skyMid: '#cef3db',
      skyBot: '#f3fcf6',
      sunCore: '#fff9d6',
      sunGlow: '#ffe290',
      cloud: 'rgba(255,255,255,.74)',
      ridgeFar: '#8fd0a8',
      ridgeMid: '#6ec28b',
      ground: '#65bf7a',
      fairwayA: '#55c46a',
      fairwayB: '#6ed67f',
      green: '#7fe38c',
      greenRim: '#45a658',
      bunker: '#faefc6',
      bunkerRim: '#dcc68b',
      waterTop: '#6bd1c9',
      waterBot: '#43aaa3',
      waterGlint: 'rgba(255,255,255,.68)',
      clubWall: '#ffffff',
      clubRoof: '#3d995c',
      clubWin: '#a8ebbf',
      treeDark: '#41965b',
      treeLight: '#62ba78',
      flag: '#e8534a',
      pole: '#ffffff'
    }
  };
  const p = palettes[theme];
  return `<svg class="welcome-banner-svg" viewBox="0 0 680 220" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="wg-sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${p.skyTop}"/>
        <stop offset="56%" stop-color="${p.skyMid}"/>
        <stop offset="100%" stop-color="${p.skyBot}"/>
      </linearGradient>
      <radialGradient id="wg-sun" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="${p.sunCore}" stop-opacity=".95"/>
        <stop offset="45%" stop-color="${p.sunGlow}" stop-opacity=".42"/>
        <stop offset="100%" stop-color="${p.sunGlow}" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="wg-pond" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${p.waterTop}"/>
        <stop offset="100%" stop-color="${p.waterBot}"/>
      </linearGradient>
    </defs>
    <rect width="680" height="220" fill="url(#wg-sky)"/>
    <circle cx="516" cy="76" r="88" fill="url(#wg-sun)"/>
    <circle cx="516" cy="76" r="24" fill="${p.sunCore}" opacity=".92"/>
    <g fill="${p.cloud}">
      <path d="M126 52c0-7 7-13 16-13 4 0 8 1 11 4 4-6 12-10 21-10 13 0 23 8 24 19 8 1 14 6 14 12 0 7-7 12-16 12h-56c-8 0-14-5-14-12 0-5 4-10 10-12z"/>
      <path d="M366 40c0-6 6-10 13-10 3 0 6 1 9 3 4-5 10-8 17-8 10 0 19 7 20 15 6 1 11 5 11 10 0 6-6 10-13 10h-46c-7 0-11-4-11-10z"/>
    </g>
    <path d="M0 126 Q110 88 232 114 T472 104 T680 122 L680 220 L0 220 Z" fill="${p.ridgeFar}"/>
    <path d="M0 144 Q158 112 328 136 T680 126 L680 220 L0 220 Z" fill="${p.ridgeMid}"/>
    <g transform="translate(68,94)">
      <rect x="8" y="20" width="76" height="26" rx="2" fill="${p.clubWall}"/>
      <polygon points="2,21 46,5 90,21" fill="${p.clubRoof}"/>
      <rect x="38" y="2" width="16" height="10" rx="1.5" fill="${p.clubWall}"/>
      <polygon points="35,3 46,-5 57,3" fill="${p.clubRoof}"/>
      <rect x="45" y="-10" width="2" height="6" fill="${p.pole}"/>
      <rect x="16" y="26" width="9" height="10" rx="1" fill="${p.clubWin}"/>
      <rect x="30" y="26" width="9" height="10" rx="1" fill="${p.clubWin}"/>
      <rect x="44" y="27" width="8" height="19" rx="1" fill="${p.clubRoof}" opacity=".68"/>
      <rect x="57" y="26" width="9" height="10" rx="1" fill="${p.clubWin}"/>
      <rect x="70" y="26" width="8" height="10" rx="1" fill="${p.clubWin}"/>
    </g>
    <path d="M0 162 Q190 134 390 152 T680 144 L680 220 L0 220 Z" fill="${p.ground}"/>
    <path d="M124 220 C168 184 246 156 346 156 C432 156 486 172 560 220 Z" fill="${p.fairwayA}"/>
    <path d="M174 220 C214 190 272 168 346 168 C406 168 456 182 508 220 Z" fill="${p.fairwayB}" opacity=".85"/>
    <ellipse cx="136" cy="202" rx="88" ry="26" fill="url(#wg-pond)"/>
    <path d="M92 198h42 M138 206h34 M110 212h26" stroke="${p.waterGlint}" stroke-width="2" stroke-linecap="round"/>
    <ellipse cx="446" cy="188" rx="34" ry="12" fill="${p.bunker}" stroke="${p.bunkerRim}" stroke-width="1.5"/>
    <ellipse cx="526" cy="176" rx="76" ry="24" fill="${p.green}" stroke="${p.greenRim}" stroke-width="2"/>
    <ellipse cx="524" cy="175" rx="4.5" ry="2" fill="${p.greenRim}"/>
    <line x1="524" y1="124" x2="524" y2="175" stroke="${p.pole}" stroke-width="2.4" stroke-linecap="round"/>
    <polygon class="welcome-flag" points="525,125 552,132 525,140" fill="${p.flag}"/>
    <g>
      <ellipse cx="34" cy="144" rx="16" ry="22" fill="${p.treeDark}"/>
      <ellipse cx="48" cy="150" rx="14" ry="17" fill="${p.treeLight}"/>
      <ellipse cx="182" cy="142" rx="12" ry="16" fill="${p.treeDark}"/>
      <ellipse cx="195" cy="147" rx="10" ry="13" fill="${p.treeLight}"/>
      <ellipse cx="628" cy="144" rx="18" ry="24" fill="${p.treeDark}"/>
      <ellipse cx="648" cy="152" rx="15" ry="19" fill="${p.treeLight}"/>
      <ellipse cx="604" cy="154" rx="11" ry="14" fill="${p.treeLight}"/>
    </g>
  </svg>`;
}

function renderModal(): void {
  const prevCard = modalRoot.querySelector('.modal-card') as HTMLElement | null;
  const preserveScroll = prevCard && modal === lastRenderedModal ? prevCard.scrollTop : 0;
  const preservedInnerScrolls: Record<string, number> = {};
  if (modal === lastRenderedModal) {
    modalRoot.querySelectorAll<HTMLElement>('[data-scroll-id]').forEach((el) => {
      const id = el.dataset.scrollId;
      if (id) preservedInnerScrolls[id] = el.scrollTop;
    });
  }
  lastRenderedModal = modal;

  const setModalHtml = (html: string) => {
    modalRoot.innerHTML = html;
    if (preserveScroll > 0) {
      const nextCard = modalRoot.querySelector('.modal-card') as HTMLElement | null;
      if (nextCard) nextCard.scrollTop = preserveScroll;
    }
    for (const [id, st] of Object.entries(preservedInnerScrolls)) {
      if (st > 0) {
        const el = modalRoot.querySelector<HTMLElement>(`[data-scroll-id="${id}"]`);
        if (el) el.scrollTop = st;
      }
    }
  };

  if (modal === 'none') {
    modalRoot.innerHTML = '';
    return;
  }

  if (modal === 'welcome') {
    const activeTheme = normalizeUiTheme(state.settings.uiTheme);
    const biomeName = BIOMES[state.theme]?.name || 'Parkland';
    const hasSave = hasAnySave();
    const tutorialDone = isTutorialDonePref();
    const shortcutsHtml = isCoarseDevice()
      ? `<span class="welcome-shortcut-item"><kbd>Drag</kbd> Pan</span>
         <span class="welcome-shortcut-item"><kbd>Pinch</kbd> Zoom</span>
         <span class="welcome-shortcut-item"><kbd>2-Finger Tap</kbd> Navigate</span>
         <span class="welcome-shortcut-item"><kbd>Long-Press</kbd> Paint</span>
         <span class="welcome-shortcut-item"><kbd>Tap Meter</kbd> Swing</span>`
      : `<span class="welcome-shortcut-item"><kbd>WASD / Drag</kbd> Pan</span>
         <span class="welcome-shortcut-item"><kbd>Scroll</kbd> Zoom</span>
         <span class="welcome-shortcut-item"><kbd>R</kbd> Rotate</span>
         <span class="welcome-shortcut-item"><kbd>M</kbd> Compass</span>
         <span class="welcome-shortcut-item"><kbd>Ctrl+Z</kbd> Undo</span>
         <span class="welcome-shortcut-item"><kbd>Space</kbd> Pause / Swing</span>`;
    const themeDotsHtml = UI_THEME_LIST.map(
      (t) =>
        `<button class="welcome-theme-dot ${activeTheme === t.id ? 'active' : ''}" data-action="set-ui-theme" data-val="${t.id}" data-swatch="${t.id}" title="${t.label} Theme" aria-label="${t.label} Theme"></button>`
    ).join('');
    setModalHtml(`
      <div class="modal-backdrop">
        <div class="modal-card welcome-hero">
          <div class="welcome-banner">
            ${renderWelcomeBannerSvg(activeTheme)}
            <div class="welcome-banner-scrim"></div>
            <div class="welcome-banner-bar">
              <span class="welcome-status-pill">${escapeHtml(biomeName)} &bull; ${state.holes.length}H &bull; ${state.economy.courseRating.toFixed(1)}&#9733; &bull; $${state.economy.cash.toLocaleString()}</span>
              <div class="welcome-theme-dots" role="group" aria-label="UI Theme">${themeDotsHtml}</div>
            </div>
            <div class="welcome-hero-lockup">
              <div class="welcome-crest-badge">${SVG_ICONS.crest}</div>
              <h2 class="welcome-title">Cozy Golf</h2>
              <p class="welcome-eyebrow">Resort Designer &amp; Championship Sim</p>
            </div>
          </div>
          <div class="welcome-body">
            <p class="welcome-subtitle">
              Sculpt rolling fairways, craft signature holes, manage a thriving 5-star country club, and tee off across championship tours.
            </p>
            <div class="welcome-primary-row">
              <button class="btn btn-primary welcome-card-btn welcome-card-primary" data-action="close-modal">
                <span class="welcome-card-icon">${SVG_ICONS.crest}</span>
                <span class="welcome-card-copy">
                  <strong>Continue Resort</strong>
                  <span>Resume ${escapeHtml(state.courseName)} (${state.holes.length} holes)</span>
                </span>
                <span class="welcome-card-arrow" aria-hidden="true">&#8594;</span>
              </button>
              <button class="btn btn-gold welcome-card-btn welcome-card-gold" data-action="welcome-play">
                <span class="welcome-card-icon">${SVG_ICONS.golfer}</span>
                <span class="welcome-card-copy">
                  <strong>Play Course Now</strong>
                  <span>Tee off &amp; earn Pro Skill XP</span>
                </span>
                <span class="welcome-card-arrow" aria-hidden="true">&#8594;</span>
              </button>
            </div>
            <div class="welcome-secondary-row${hasSave ? ' has-save' : ''}">
              <button class="btn welcome-mini-btn welcome-mini-accent" data-action="start-tutorial">
                ${SVG_ICONS.tutorial}
                <strong>Tutorial</strong>
                <span class="welcome-mini-tag">${tutorialDone ? 'Replay' : 'Start Here'}</span>
              </button>
              <button class="btn welcome-mini-btn" data-action="new-resort">
                ${SVG_ICONS.sprout}
                <strong>New Resort</strong>
                <span>Fresh generated holes</span>
              </button>
              <button class="btn welcome-mini-btn" data-action="new-blank-resort">
                ${SVG_ICONS.blank}
                <strong>Blank Canvas</strong>
                <span>Build from scratch</span>
              </button>
              ${
                hasSave
                  ? `<button class="btn welcome-mini-btn" data-action="load-local">
                      ${SVG_ICONS.folder}
                      <strong>Load Save</strong>
                      <span>Resume saved slot</span>
                    </button>`
                  : ''
              }
            </div>
            <div class="welcome-shortcuts">${shortcutsHtml}</div>
          </div>
        </div>
      </div>
    `);
    return;
  }

  if (modal === 'save' || modal === 'load') {
    setModalHtml(renderSaveLoadModal(modal));
    return;
  }

  if (modal === 'settings') {
    const s = state.settings;
    const biomeColors: Record<BiomeTheme, string> = {
      parkland: '#3da35d',
      desert: '#d8a85a',
      links: '#5b8c74',
      tropical: '#20b2aa',
    };
    setModalHtml(`
      <div class="modal-backdrop" data-action="backdrop-close">
        <div class="modal-card">
          <div class="modal-title-row">
            <h3 class="modal-title">${SVG_ICONS.settings} Settings &amp; Resort Setup</h3>
            <button class="btn" data-action="close-modal">${SVG_ICONS.close} Close</button>
          </div>

          <div class="settings-section">
            <div class="settings-section-title">Audio &amp; Simulation</div>
            <div class="setting-row">
              <span data-label="sfx-vol">Sound Effects Volume (${Math.round(s.sfxVolume * 100)}%)</span>
              <input type="range" min="0" max="100" value="${Math.round(s.sfxVolume * 100)}" data-input="sfx-vol" />
            </div>
            <div class="setting-row">
              <span data-label="music-vol">Music Volume (${Math.round(s.musicVolume * 100)}%)</span>
              <input type="range" min="0" max="100" value="${Math.round(s.musicVolume * 100)}" data-input="music-vol" />
            </div>
            <div class="setting-row">
              <span data-label="amb-vol">Nature Ambience (${Math.round((s.ambientVolume ?? 0.45) * 100)}%)</span>
              <input type="range" min="0" max="100" value="${Math.round((s.ambientVolume ?? 0.45) * 100)}" data-input="amb-vol" />
            </div>
            <div class="setting-row mobile-speed-setting" style="border-bottom:none">
              <span>Simulation Speed</span>
              <div class="seg-group">
                ${['0', '1', '2', '3']
                  .map(
                    (v) =>
                      `<button class="seg-btn ${s.simSpeed === Number(v) ? 'active' : ''}" data-action="speed" data-val="${v}" title="${v === '0' ? 'Pause' : `Speed ${v}×`}">${v === '0' ? '⏸' : `${v}×`}</button>`
                  )
                  .join('')}
              </div>
            </div>
          </div>

          <div class="settings-section">
            <div class="settings-section-title">Visual Overlays &amp; Biome</div>
            <div class="setting-row">
              <span>UI Theme (L)</span>
              <div class="seg-group">
                ${UI_THEME_LIST.map(
                  (t) =>
                    `<button class="seg-btn ${normalizeUiTheme(s.uiTheme) === t.id ? 'active' : ''}" data-action="set-ui-theme" data-val="${t.id}"><span class="biome-swatch" style="background:${t.swatch}"></span>${t.short}</button>`
                ).join('')}
              </div>
            </div>
            <div class="setting-row">
              <span>Display Options</span>
              <div class="controls-strip">
                <button class="btn" data-action="start-tutorial">${SVG_ICONS.tutorial} Interactive Tutorial</button>
                <button class="btn ${s.muted ? 'btn-danger' : ''}" data-action="toggle-mute">${s.muted ? `${SVG_ICONS.speakerOff} Muted` : `${SVG_ICONS.speaker} Sound On`}</button>
                <button class="btn ${s.showGrid ? 'btn-gold' : ''}" data-action="toggle-grid">Grid: ${s.showGrid ? 'ON' : 'OFF'}</button>
                <button class="btn ${s.showHoleLines ? 'btn-gold' : ''}" data-action="toggle-lines">Hole Arcs: ${s.showHoleLines ? 'ON' : 'OFF'}</button>
                <button class="btn ${s.showBubbles ? 'btn-gold' : ''}" data-action="toggle-bubbles">Bubbles: ${s.showBubbles ? 'ON' : 'OFF'}</button>
                <button class="btn ${s.showGuests !== false ? 'btn-gold' : ''}" data-action="toggle-guests">Guests: ${s.showGuests !== false ? 'ON' : 'OFF'}</button>
              </div>
            </div>
            <div class="setting-row" style="border-bottom:none">
              <span>Resort Biome</span>
              <div class="seg-group">
                ${(['parkland', 'desert', 'links', 'tropical'] as const)
                  .map(
                    (b) =>
                      `<button class="seg-btn ${state.theme === b ? 'active' : ''}" data-action="biome" data-val="${b}"><span class="biome-swatch" style="background:${biomeColors[b]}"></span>${BIOMES[b].name.split(' ')[0]}</button>`
                  )
                  .join('')}
              </div>
            </div>
          </div>

          <div class="settings-section">
            <div class="settings-section-title">Save Slots, History &amp; Backup</div>
            <div class="setting-row" style="border-bottom:none;padding-top:4px">
              <div class="controls-strip">
                <button class="btn btn-primary" data-action="save-local">${SVG_ICONS.save} Save Game</button>
                <button class="btn" data-action="load-local">${SVG_ICONS.folder} Load Save</button>
                <button class="btn" data-action="undo" title="Undo (Ctrl+Z)">${SVG_ICONS.undo} Undo</button>
                <button class="btn" data-action="redo" title="Redo (Ctrl+Y)">${SVG_ICONS.redo} Redo</button>
                <button class="btn" data-action="export-json">${SVG_ICONS.download} Export JSON</button>
                <button class="btn" data-action="import-json">${SVG_ICONS.upload} Import JSON</button>
                <button class="btn" data-action="title-screen">${SVG_ICONS.home} Title Screen</button>
                <button class="btn btn-danger" data-action="new-resort">${SVG_ICONS.sprout} New Resort</button>
                <button class="btn" data-action="new-blank-resort" title="Start from clear, generated-free land">${SVG_ICONS.blank} Blank Resort</button>
              </div>
            </div>
          </div>

          <div class="settings-section" style="margin-bottom:0">
            <div class="settings-section-title">Keyboard Shortcuts &amp; Hotkeys</div>
            <div class="hotkeys-grid">
              <div><kbd>1–6</kbd> Dock Tabs</div>
              <div><kbd>Tab</kbd> Sub-Category</div>
              <div><kbd>X / Del</kbd> Bulldoze / Sell</div>
              <div><kbd>V / Q</kbd> Navigate (No Tool)</div>
              <div><kbd>2× R-Click / 2-Finger Tap</kbd> Clear Tool</div>
              <div><kbd>R / T</kbd> Rotate / Style</div>
              <div><kbd>[ / ]</kbd> Brush Size</div>
              <div><kbd>U / N</kbd> Upgrade / Move</div>
              <div><kbd>P / B</kbd> Pin / Hide Dock</div>
              <div><kbd>H / L</kbd> Panel / Theme</div>
              <div><kbd>M / G</kbd> Compass / Grid</div>
              <div><kbd>Space</kbd> Pause / Swing</div>
              <div><kbd>0 / , / .</kbd> Sim Speed</div>
              <div><kbd>J / K / O</kbd> Resort/Skills/Tour</div>
              <div><kbd>I</kbd> Play Course</div>
              <div><kbd>WASD</kbd> Pan • <kbd>+/-</kbd> Zoom</div>
              <div><kbd>1–5 (Play)</kbd> Shot Shape</div>
              <div><kbd>Q / E (Play)</kbd> Club Select</div>
              <div><kbd>Z (Play)</kbd> Quick Hit</div>
            </div>
          </div>
        </div>
      </div>
    `);
    return;
  }

  if (modal === 'resort') {
    const { buildingUpkeep, staffWages, turfUpkeep } = getDailyUpkeepBreakdown(state);
    const totalCosts = buildingUpkeep + staffWages + turfUpkeep;
    const fairFee = Math.round(35 + state.economy.courseRating * 26 + state.holes.length * 4);
    const cap = getMaxGolferCapacity(state);
    const feeDiff = state.economy.greensFee - fairFee;
    const demandCls = feeDiff > 25 ? 'bad' : feeDiff > 10 ? 'warn' : '';
    const demandText = feeDiff > 25 ? 'Overpriced' : feeDiff > 10 ? 'Pricey' : feeDiff < -15 ? 'Bargain' : 'Fair Value';
    const parcels = state.economy.unlockedParcels;

    const calcBatchStaff = (list: typeof state.staff) => {
      let avail = state.economy.cash;
      let count = 0;
      let total = 0;
      const cands = list
        .filter((s) => (s.level || 1) < 5)
        .map((s) => ({ s, cost: getStaffUpgradeCost(s.role, s.level || 1) }))
        .sort((a, b) => a.cost - b.cost);
      for (const c of cands) {
        if (avail >= c.cost) {
          avail -= c.cost;
          total += c.cost;
          count++;
        }
      }
      return { count, total, upgradeable: cands.length };
    };

    const calcBatchBuildings = (list: typeof state.buildings) => {
      let avail = state.economy.cash;
      let count = 0;
      let total = 0;
      const cands = list
        .filter((b) => (b.level || 1) < 6)
        .map((b) => ({ b, cost: getBuildingUpgradeCost(b.type, b.level || 1) }))
        .sort((a, b) => a.cost - b.cost);
      for (const c of cands) {
        if (avail >= c.cost) {
          avail -= c.cost;
          total += c.cost;
          count++;
        }
      }
      return { count, total, upgradeable: cands.length };
    };

    const allStaffBatch = calcBatchStaff(state.staff);
    const allBldgBatch = calcBatchBuildings(state.buildings);

    const staffRoles: StaffRole[] = ['groundskeeper', 'drinkcart', 'marshal', 'caddy'];
    const staffGroupsHtml = staffRoles
      .map((role) => {
        const members = state.staff.filter((s) => s.role === role);
        if (members.length === 0) return '';
        const grpKey = `staff:${role}`;
        const grpCollapsed = collapsedResortGroups.has(grpKey);
        const batch = calcBatchStaff(members);
        const roleLabel = getStaffRoleLabel(role);
        return `
          <div class="resort-group">
            <div class="resort-group-head">
              <div class="resort-group-title" style="cursor:pointer" data-action="toggle-resort-group" data-val="${grpKey}">
                <span>${grpCollapsed ? '▸' : '▾'}</span>
                <span>${roleLabel}s</span>
                <span class="resort-group-count">${members.length}</span>
              </div>
              ${
                batch.upgradeable > 0
                  ? `<button class="btn ${batch.count > 0 ? 'btn-primary' : ''}" data-action="upgrade-role-staff" data-val="${role}" ${batch.count === 0 ? 'disabled' : ''} title="Upgrade affordable ${roleLabel}s by 1 level">⬆ All ${roleLabel}s (${batch.count}/${batch.upgradeable} · $${batch.total.toLocaleString()})</button>`
                  : '<span style="color:var(--accent-gold);font-size:10.5px;font-weight:700">ALL MAX</span>'
              }
            </div>
            ${
              grpCollapsed
                ? ''
                : members
                    .map((s) => {
                      const lv = s.level || 1;
                      const isOpen = expandedStaffIds.has(s.id);
                      const cost = lv < 5 ? getStaffUpgradeCost(s.role, lv) : 0;
                      const canAfford = lv < 5 && state.economy.cash >= cost;
                      const rev =
                        s.role === 'drinkcart'
                          ? Math.round(14 * (1 + (lv - 1) * 0.25))
                          : s.role === 'caddy'
                          ? Math.round(18 * (1 + (lv - 1) * 0.25))
                          : 0;
                      const curRad = s.patrolRadius ?? 7;
                      return `
                <div class="resort-list-row">
                  <div class="resort-row-top">
                    <div class="resort-row-main" data-action="toggle-staff-expand" data-val="${escapeHtml(s.id)}">
                      <span class="chevron-btn">${isOpen ? '▴' : '▾'}</span>
                      <strong style="font-size:12px">${escapeHtml(s.name)}</strong>
                      ${renderLevelPips(lv, 5)}
                      <span style="font-size:10.5px;color:var(--text-muted)">Lv.${lv} • $${s.wage}/d</span>
                    </div>
                    <div style="display:flex;gap:5px;align-items:center">
                      ${
                        lv < 5
                          ? `<button class="btn ${canAfford ? 'btn-primary' : ''}" data-action="upgrade-staff" data-val="${escapeHtml(s.id)}" ${canAfford ? '' : 'disabled'}>⬆ Lv.${lv + 1} ($${cost.toLocaleString()})</button>`
                          : '<span style="color:var(--accent-gold);font-size:10.5px;font-weight:700">MAX</span>'
                      }
                    </div>
                  </div>
                  ${
                    isOpen
                      ? `<div class="resort-row-details">
                          <span>Wage: <strong class="theme-bad">-$${s.wage}/d</strong> • ${rev ? `Service: <strong class="theme-ok">+$${rev}</strong>` : 'Course Support'} • <strong>${typeof s.patrolX === 'number' ? `Area r=${curRad}` : 'Free Roam'}</strong></span>
                          <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center">
                            <button class="btn btn-mini" data-action="assign-staff-zone" data-val="${escapeHtml(s.id)}">⌖ Set Area</button>
                            ${
                              typeof s.patrolX === 'number'
                                ? `${[5, 7, 10]
                                    .map(
                                      (r) =>
                                        `<button class="btn btn-mini ${curRad === r ? 'btn-gold' : ''}" data-action="set-staff-radius" data-val="${escapeHtml(s.id)}:${r}" title="Set Radius ${r}">${r === 5 ? 'S' : r === 7 ? 'M' : 'L'}</button>`
                                    )
                                    .join('')}<button class="btn btn-mini" data-action="clear-staff-zone" data-val="${escapeHtml(s.id)}">🌐 Free Roam</button>`
                                : ''
                            }
                            <button class="btn btn-mini" data-action="focus-staff" data-val="${escapeHtml(s.id)}">Locate</button>
                            <button class="btn btn-danger btn-mini" data-action="fire" data-val="${escapeHtml(s.id)}">Fire</button>
                          </div>
                        </div>`
                      : ''
                  }
                </div>`;
                    })
                    .join('')
            }
          </div>`;
      })
      .join('');

    const bldgByType = new Map<string, typeof state.buildings>();
    for (const b of state.buildings) {
      const arr = bldgByType.get(b.type) || [];
      arr.push(b);
      bldgByType.set(b.type, arr);
    }
    const bldgGroupsHtml = Array.from(bldgByType.entries())
      .map(([btype, list]) => {
        const info = BUILDING_INFO[btype as keyof typeof BUILDING_INFO];
        const grpKey = `bldg:${btype}`;
        const grpCollapsed = collapsedResortGroups.has(grpKey);
        const batch = calcBatchBuildings(list);
        return `
          <div class="resort-group">
            <div class="resort-group-head">
              <div class="resort-group-title" style="cursor:pointer" data-action="toggle-resort-group" data-val="${grpKey}">
                <span>${grpCollapsed ? '▸' : '▾'}</span>
                <span>${info.label}</span>
                <span class="resort-group-count">${list.length}</span>
              </div>
              ${
                batch.upgradeable > 0
                  ? `<button class="btn ${batch.count > 0 ? 'btn-primary' : ''}" data-action="upgrade-type-buildings" data-val="${btype}" ${batch.count === 0 ? 'disabled' : ''} title="Upgrade affordable ${info.label}s by 1 level">⬆ All ${info.label}s (${batch.count}/${batch.upgradeable} · $${batch.total.toLocaleString()})</button>`
                  : '<span style="color:var(--accent-gold);font-size:10.5px;font-weight:700">ALL MAX</span>'
              }
            </div>
            ${
              grpCollapsed
                ? ''
                : list
                    .map((b, idx) => {
                      const lv = b.level || 1;
                      const isOpen = expandedBuildingIds.has(b.id);
                      const cost = lv < 6 ? getBuildingUpgradeCost(b.type, lv) : 0;
                      const canAfford = lv < 6 && state.economy.cash >= cost;
                      const scaledFee = Math.round(info.visitFee * (1 + (lv - 1) * 0.3));
                      const scaledUpkeep = Math.round(info.upkeep * (1 + (lv - 1) * 0.18));
                      const scaledCap = Math.round(info.capacityBonus * (1 + (lv - 1) * 0.3));
                      const refund = Math.round(info.cost * 0.5);
                      return `
                <div class="resort-list-row">
                  <div class="resort-row-top">
                    <div class="resort-row-main" data-action="toggle-bldg-expand" data-val="${escapeHtml(b.id)}">
                      <span class="chevron-btn">${isOpen ? '▴' : '▾'}</span>
                      <strong style="font-size:12px">${info.label}${list.length > 1 ? ` #${idx + 1}` : ''}</strong>
                      ${renderLevelPips(lv, 6)}
                      <span style="font-size:10.5px;color:var(--text-muted)">Lv.${lv} • ${styleLabel(b.style)}</span>
                    </div>
                    <div style="display:flex;gap:5px;align-items:center">
                      ${
                        lv < 6
                          ? `<button class="btn ${canAfford ? 'btn-primary' : ''}" data-action="upgrade-building" data-val="${escapeHtml(b.id)}" ${canAfford ? '' : 'disabled'}>⬆ Lv.${lv + 1} ($${cost.toLocaleString()})</button>`
                          : '<span style="color:var(--accent-gold);font-size:10.5px;font-weight:700">MAX</span>'
                      }
                    </div>
                  </div>
                  ${
                    isOpen
                      ? `<div class="resort-row-details">
                          <span>Fee: <strong class="theme-ok">+$${scaledFee}</strong> • Upkeep: <strong class="theme-bad">-$${scaledUpkeep}/d</strong> • Cap: <strong>+${scaledCap}</strong></span>
                          <div style="display:flex;gap:5px">
                            <button class="btn btn-mini" data-action="focus-building" data-val="${escapeHtml(b.id)}">⌖ Locate</button>
                            <button class="btn btn-danger btn-mini" data-action="demolish-building" data-val="${escapeHtml(b.id)}">Sell +$${refund.toLocaleString()}</button>
                          </div>
                        </div>`
                      : ''
                  }
                </div>`;
                    })
                    .join('')
            }
          </div>`;
      })
      .join('');

    setModalHtml(`
      <div class="modal-backdrop" data-action="backdrop-close">
        <div class="modal-card">
          <div class="modal-title-row">
            <h3 class="modal-title">${SVG_ICONS.resort} Resort Management &amp; Finances</h3>
            <button class="btn" data-action="close-modal">${SVG_ICONS.close} Close</button>
          </div>

          <div class="kpi-strip">
            <div class="kpi-card"><span>Funds</span><strong class="theme-ok">$${Math.round(state.economy.cash).toLocaleString()}</strong></div>
            <div class="kpi-card"><span>Course Rating</span><strong style="color:var(--accent-gold)">${state.economy.courseRating.toFixed(1)}★</strong></div>
            <div class="kpi-card"><span>Golfers / Cap</span><strong>${state.golfers.length} / ${cap}</strong></div>
            <div class="kpi-card"><span>Daily Costs</span><strong class="theme-bad">-$${totalCosts.toLocaleString()}/d</strong></div>
          </div>

          <div class="setting-row">
            <div>
              <strong data-label="greens-fee">Greens Fee: $${state.economy.greensFee}</strong>
              <span class="demand-pill ${demandCls}">${demandText}</span>
              <div style="font-size:11px;color:var(--text-muted)">Suggested fair price for ${state.economy.courseRating.toFixed(1)}★ (${state.holes.length} holes): ~$${fairFee}</div>
            </div>
            <input type="range" min="20" max="240" step="5" value="${state.economy.greensFee}" data-input="greens-fee" />
          </div>

          <div class="setting-row">
            <span>Operating Breakdown</span>
            <span>Buildings: $${buildingUpkeep} • Staff: $${staffWages} • Turf: $${turfUpkeep} (<strong>$${totalCosts}/day</strong>)</span>
          </div>

          <h4 style="color:var(--accent-gold);margin:14px 0 6px 0">${SVG_ICONS.land} Expand Resort Land ($12,000 per parcel)</h4>
          <div class="parcel-grid">
            ${(['north', 'south', 'east', 'west'] as const)
              .map(
                (side) => `
              <button class="btn ${parcels[side] ? 'btn-primary' : ''}" data-action="buy-parcel" data-val="${side}" ${parcels[side] ? 'disabled' : ''}>
                ${parcels[side] ? `✅ ${side.toUpperCase()} Owned` : `➕ Buy ${side.toUpperCase()} Parcel ($12,000)`}
              </button>`
              )
              .join('')}
          </div>

          <div class="resort-list-container">
            <div class="resort-container-head">
              <h4>${SVG_ICONS.staff} Employees Roster (${state.staff.length})</h4>
              <div class="resort-container-actions">
                ${
                  state.staff.length > 0
                    ? `<button class="btn btn-mini" data-action="expand-all-staff" title="Expand all roles and employees">▾ Expand All</button>
                       <button class="btn btn-mini" data-action="collapse-all-staff" title="Collapse all roles and employees">▴ Collapse All</button>`
                    : ''
                }
                ${
                  allStaffBatch.upgradeable > 0
                    ? `<button class="btn btn-mini ${allStaffBatch.count > 0 ? 'btn-gold' : ''}" data-action="upgrade-all-staff" ${allStaffBatch.count === 0 ? 'disabled' : ''}>⬆ Upgrade All (${allStaffBatch.count}/${allStaffBatch.upgradeable} · $${allStaffBatch.total.toLocaleString()})</button>`
                    : ''
                }
              </div>
            </div>
            <div class="resort-hire-bar">
              <button class="btn btn-mini" data-action="hire" data-val="groundskeeper">+ Groundskeeper ($400)</button>
              <button class="btn btn-mini" data-action="hire" data-val="drinkcart">+ Drink Cart ($600)</button>
              <button class="btn btn-mini" data-action="hire" data-val="marshal">+ Marshal ($500)</button>
              <button class="btn btn-mini" data-action="hire" data-val="caddy">+ Pro Caddy ($550)</button>
            </div>
            <div class="resort-container-body" data-scroll-id="staff-list">
              ${state.staff.length === 0 ? '<div class="resort-empty-msg">No staff hired yet.</div>' : staffGroupsHtml}
            </div>
          </div>

          <div class="resort-list-container">
            <div class="resort-container-head">
              <h4>${SVG_ICONS.facility} Facilities &amp; Buildings (${state.buildings.length})</h4>
              <div class="resort-container-actions">
                ${
                  state.buildings.length > 0
                    ? `<button class="btn btn-mini" data-action="expand-all-buildings" title="Expand all building groups and units">▾ Expand All</button>
                       <button class="btn btn-mini" data-action="collapse-all-buildings" title="Collapse all building groups and units">▴ Collapse All</button>`
                    : ''
                }
                ${
                  allBldgBatch.upgradeable > 0
                    ? `<button class="btn btn-mini ${allBldgBatch.count > 0 ? 'btn-gold' : ''}" data-action="upgrade-all-buildings" ${allBldgBatch.count === 0 ? 'disabled' : ''}>⬆ Upgrade All (${allBldgBatch.count}/${allBldgBatch.upgradeable} · $${allBldgBatch.total.toLocaleString()})</button>`
                    : ''
                }
              </div>
            </div>
            <div class="resort-container-body" data-scroll-id="bldg-list">
              ${state.buildings.length === 0 ? '<div class="resort-empty-msg">No buildings placed yet.</div>' : bldgGroupsHtml}
            </div>
          </div>

          <h4 style="color:var(--accent-gold);margin:14px 0 6px 0">${SVG_ICONS.ledger} Daily Financial Ledger</h4>
          ${
            state.economy.ledger.length === 0
              ? '<div style="font-size:12px;color:var(--text-muted)">Ledger updates at the end of Day 1.</div>'
              : `
            <div class="ledger-scroll"><table class="ledger-table">
              <thead><tr><th>Day</th><th>Golfers</th><th>Greens</th><th>Amenities</th><th>Costs</th><th>Net</th></tr></thead>
              <tbody>
                ${state.economy.ledger
                  .slice(0, 8)
                  .map(
                    (l) => `
                  <tr>
                    <td>Day ${l.day}</td>
                    <td>${l.golfersServed}</td>
                    <td>$${l.greensFees.toLocaleString()}</td>
                    <td>$${l.amenityIncome.toLocaleString()}</td>
                    <td>-$${(l.upkeep + l.staffWages).toLocaleString()}</td>
                    <td style="font-weight:700;color:${l.net >= 0 ? 'var(--accent-green)' : 'var(--accent-danger)'}">${l.net >= 0 ? '+' : '-'}$${Math.abs(l.net).toLocaleString()}</td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table></div>`
          }
        </div>
      </div>
    `);
    return;
  }

  if (modal === 'tournaments') {
    const wonIds = state.tournament.completedTrophies;
    setModalHtml(`
      <div class="modal-backdrop" data-action="backdrop-close">
        <div class="modal-card">
          <div class="modal-title-row">
            <h3 class="modal-title">${SVG_ICONS.trophy} Championship Tournaments</h3>
            <button class="btn" data-action="close-modal">${SVG_ICONS.close} Close</button>
          </div>
          <p style="font-size:12.5px;color:var(--text-muted);margin-top:0">
            Host prestigious events on your course! Compete across all your holes against touring pros for huge cash purses, reputation, and trophies.
          </p>
          <div class="trophy-shelf">
            <strong style="color:var(--accent-gold);margin-right:4px">Trophy Case:</strong>
            ${
              wonIds.length === 0
                ? '<span style="color:var(--text-muted)">No championship trophies won yet — host an event below!</span>'
                : wonIds
                    .map((id) => {
                      const def = TOURNAMENTS.find((t) => t.id === id);
                      return def ? `<span class="trophy-pill">${def.trophyIcon} ${def.name}</span>` : '';
                    })
                    .join('')
            }
          </div>
          ${TOURNAMENTS.map((t) => {
            const okHoles = state.holes.length >= t.minHoles;
            const okRating = state.economy.courseRating >= t.minRating;
            const okCash = state.economy.cash >= t.entryFee;
            const canHost = okHoles && okRating && okCash;
            const won = wonIds.includes(t.id);
            return `
              <div class="tournament-card">
                <div>
                  <div style="font-weight:800;font-size:14px;color:var(--accent-gold)">
                    ${t.trophyIcon} ${t.name} ${won ? '<span class="theme-ok" style="font-size:11px">★ CHAMPION</span>' : ''}
                  </div>
                  <div style="font-size:11.5px;color:var(--text-muted);margin-top:3px">
                    Req: <span style="color:${okHoles ? 'var(--accent-green)' : 'var(--accent-danger)'}">${t.minHoles}+ Holes</span> •
                    <span style="color:${okRating ? 'var(--accent-green)' : 'var(--accent-danger)'}">${t.minRating.toFixed(1)}★ Rating</span> •
                    Host Fee: $${t.entryFee.toLocaleString()}
                  </div>
                  <div style="font-size:12px;margin-top:2px">
                    1st Prize Purse: <strong class="theme-ok">$${t.purse.toLocaleString()}</strong> • +${t.reputationReward} Reputation
                  </div>
                </div>
                <button class="btn ${canHost ? 'btn-gold' : ''}" data-action="host-tournament" data-val="${t.id}" ${canHost ? '' : 'disabled'}>
                  ${canHost ? 'Host & Play →' : 'Locked'}
                </button>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `);
  } else if (modal === 'skills') {
    const prof = state.playerProfile;
    const hasRange = state.buildings.some((b) => b.type === 'driving_range');
    const skillList: Array<{ key: PlayerSkillKey; icon: string; label: string; desc: string; bonus: string }> = [
      {
        key: 'power',
        icon: '💪',
        label: 'Power',
        desc: 'Increases maximum carry distance across all woods, irons, and wedges.',
        bonus: `${Math.round((getPlayerPowerMult(state) - 1) * 100) >= 0 ? '+' : ''}${Math.round((getPlayerPowerMult(state) - 1) * 100)}% Carry`,
      },
      {
        key: 'accuracy',
        icon: '🎯',
        label: 'Accuracy',
        desc: 'Tightens landing dispersion cone and widens the swing meter sweet spot.',
        bonus: `Sweet Spot ${Math.round(getPlayerSweetSpotHalfWidth(state) * 100)}%`,
      },
      {
        key: 'putting',
        icon: '⛳',
        label: 'Putting',
        desc: 'Steadies the putting meter and improves cup capture & tap-in range.',
        bonus: `-${Math.round(scaleSkillWithSoftCap(prof.skills.putting) * 3.8)}% Meter Spd`,
      },
      {
        key: 'recovery',
        icon: '🏜️',
        label: 'Recovery',
        desc: 'Cuts rough, deep rough, and sand bunker lie penalties.',
        bonus: `-${Math.round(Math.min(75, scaleSkillWithSoftCap(prof.skills.recovery) * 5.5))}% Lie Penalty`,
      },
      {
        key: 'spin',
        icon: '🌀',
        label: 'Spin & Shape',
        desc: 'Enhances Fade / Draw shot shaping and green-holding backspin.',
        bonus: `+${Math.round((scaleSkillWithSoftCap(prof.skills.spin) - 1) * 7)}% Curve & Bite`,
      },
    ];

    setModalHtml(`
      <div class="modal-backdrop" data-action="backdrop-close">
        <div class="modal-card">
          <div class="modal-title-row">
            <h2 class="modal-title">${SVG_ICONS.golfer} Pro Golfer Skills — ${escapeHtml(prof.name)}</h2>
            <button class="btn sq-btn-xs" data-action="close-modal">${SVG_ICONS.close}</button>
          </div>

          <div class="skill-hero-bar">
            <div style="display:flex;align-items:center;gap:12px">
              <div class="skill-lvl-badge">LVL ${prof.level}</div>
              <div>
                <div style="font-size:13px;font-weight:800">XP: ${prof.xp} / 100 <span style="color:var(--text-muted);font-weight:600;margin-left:6px">• Rounds: ${prof.careerRounds} • Birdies: ${prof.careerBirdies} • Eagles: ${prof.careerEagles} • Wins: ${prof.careerWins}</span></div>
                <div class="skill-xp-track"><div class="skill-xp-fill" style="width:${Math.min(100, prof.xp)}%"></div></div>
              </div>
            </div>
            <div class="skill-pts-pill ${prof.skillPoints > 0 ? 'has-pts' : ''}">
              ${prof.skillPoints} Skill Pt${prof.skillPoints === 1 ? '' : 's'}
            </div>
          </div>

          <div class="skill-list">
            ${skillList
              .map((sk) => {
                const lv = prof.skills[sk.key];
                const canUp = prof.skillPoints > 0 && lv < 20;
                const pips = Array.from({ length: 20 }, (_, i) => `<span class="skill-pip ${i < lv ? `filled${i >= 10 ? ' mastery' : ''}` : ''}"></span>`).join('');
                return `
                  <div class="skill-row">
                    <div class="skill-row-info">
                      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
                        <strong>${sk.icon} ${sk.label} <span style="color:var(--accent-gold);margin-left:4px">${lv}/20</span></strong>
                        <span class="skill-bonus-tag">${sk.bonus}</span>
                      </div>
                      <div class="skill-pips">${pips}</div>
                      <div style="font-size:11px;color:var(--text-muted)">${sk.desc}</div>
                    </div>
                    <button class="btn sq-btn ${canUp ? 'btn-primary' : ''}" data-action="upgrade-skill" data-val="${sk.key}" ${canUp ? '' : 'disabled'} title="Spend 1 Skill Point">＋</button>
                  </div>
                `;
              })
              .join('')}
          </div>

          <div class="tournament-card" style="margin-top:12px;margin-bottom:0">
            <div>
              <strong style="color:var(--accent-gold)">🎯 Driving Range Pro Coaching</strong>
              <div style="font-size:11.5px;color:var(--text-muted);margin-top:2px">
                ${hasRange ? 'Take a coaching session at your Driving Range to gain +45 Pro XP immediately!' : 'Build a Driving Range on your course to unlock Pro Coaching sessions (+45 XP).'}
              </div>
            </div>
            <button class="btn ${hasRange && state.economy.cash >= 300 ? 'btn-gold' : ''}" data-action="practice-lesson" ${hasRange && state.economy.cash >= 300 ? '' : 'disabled'}>
              Train ($300)
            </button>
          </div>
        </div>
      </div>
    `);
  }
}

hudRoot.addEventListener('keydown', (e) => {
  const inp = e.target as HTMLInputElement | null;
  if (!inp || inp.id !== 'hole-rename-input') return;
  if (e.key === 'Enter') {
    e.preventDefault();
    const holeId = inp.dataset.holeId || '';
    const hole = state.holes.find((h) => String(h.id) === holeId);
    const nextName = inp.value.trim();
    if (hole && nextName) {
      const snap = captureSnapshot(state);
      hole.name = nextName;
      pushUndoSnapshot(snap);
      window.__cozyGolfDirty = true;
      showToast(`Renamed Hole #${hole.number} to "${nextName}".`);
    }
    renamingHoleId = null;
    lastHoleListKey = '';
    updateHudTick();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    renamingHoleId = null;
    lastHoleListKey = '';
    updateHudTick();
  }
});

hudRoot.addEventListener('mouseover', (e) => {
  const el = (e.target as HTMLElement).closest('[data-tool-hover]') as HTMLElement | null;
  if (el) {
    const id = el.dataset.toolHover as ToolId;
    if (hoverToolId !== id) {
      hoverToolId = id;
      const tip = document.getElementById('tool-tooltip-text');
      if (tip) tip.textContent = getToolDescription(id);
    }
  }
});

hudRoot.addEventListener('mouseout', (e) => {
  if ((e.target as HTMLElement).closest('[data-tool-hover]') && hoverToolId) {
    hoverToolId = null;
    const tip = document.getElementById('tool-tooltip-text');
    if (tip) tip.textContent = getToolDescription(state.selectedTool);
  }
});

document.addEventListener(
  'pointerdown',
  (e) => {
    const tgt = e.target as HTMLElement | null;
    if (tgt && state.playMode.active && modal === 'none') {
      const swingEl = tgt.closest('[data-action="swing"], .swing-bar') as HTMLButtonElement | null;
      if (swingEl && !swingEl.disabled && state.playMode.phase !== 'ball_in_motion') {
        lastSwingPointerMs = performance.now();
        audioEngine.unlock();
        handleSwingWithAutoCenter();
        window.__cozyGolfDirty = true;
        renderHud();
        return;
      }
    }
    if (!state.playMode.active && modal === 'none' && !state.settings.dockPinned) {
      const inDockShell = Boolean(tgt && tgt.closest('.bottom-dock-shell'));
      const inTabCtl = Boolean(tgt && tgt.closest('.dock-tab-handle, .dock-tab-pin'));
      if (!inDockShell) {
        const ae = document.activeElement as HTMLElement | null;
        if (ae && ae.closest('.bottom-dock-shell')) ae.blur();
        if (dockFocused) {
          dockFocused = false;
          syncDockOpenDom();
        }
      } else if (!inTabCtl) {
        if (!dockFocused || dockCollapsed) {
          dockFocused = true;
          dockCollapsed = false;
          syncDockOpenDom();
        }
      }
    }
    if (state.uiFanOpen && (!tgt || !tgt.closest('.fan-menu'))) {
      state.uiFanOpen = false;
      renderHud();
    }
  },
  true
);

document.addEventListener('click', (e) => {
  audioEngine.unlock();
  const el = (e.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
  if (!el) return;

  const action = el.dataset.action!;
  const val = el.dataset.val ?? '';

  if (state.uiFanOpen && action !== 'toggle-fan') {
    state.uiFanOpen = false;
  }

  if (action === 'backdrop-close') {
    if (e.target === el) {
      modal = 'none';
      audioEngine.playSfx('ui_modal_close', state.settings);
      syncAudioMood();
      renderModal();
    }
    return;
  }

  switch (action) {
    case 'mode':
      applyAssetMode(val as AssetMode);
      break;
    case 'vis-override':
      state.settings.visualModeOverride = val as AssetMode | 'auto';
      appEl.setAttribute('data-mode', resolveVisualMode(state));
      audioEngine.playSfx('ui_tick', state.settings);
      renderHud();
      renderModal();
      break;
    case 'aud-override':
      state.settings.audioModeOverride = val as AssetMode | 'auto';
      syncAudioMood();
      audioEngine.playSfx('ui_tick', state.settings);
      renderModal();
      break;
    case 'rotate-map': {
      const nextRot = ((Number(state.settings.mapRotation) + 1) % 4) as 0 | 1 | 2 | 3;
      state.settings.mapRotation = nextRot;
      audioEngine.playSfx('ui_rotate', state.settings);
      centerCameraOnGrid(state.mapWidth / 2, state.mapHeight / 2);
      renderHud();
      if (modal === 'settings') renderModal();
      showToast(`Map rotated ${nextRot * 90}°.`);
      break;
    }
    case 'speed':
      state.settings.simSpeed = Number(val) as 0 | 1 | 2 | 3;
      if (Number(val) > 0) state.settings.lastSimSpeed = Number(val) as 1 | 2 | 3;
      audioEngine.playSfx('ui_click', state.settings);
      renderHud();
      if (modal === 'settings') renderModal();
      break;
    case 'toggle-drawer':
      if (mobileDrawerOpen) {
        mobileDrawerOpen = false;
      } else {
        drawerCollapsed = !drawerCollapsed;
      }
      audioEngine.playSfx('ui_click', state.settings);
      renderHud();
      break;
    case 'toggle-mobile-drawer':
      mobileDrawerOpen = !mobileDrawerOpen;
      audioEngine.playSfx('ui_click', state.settings);
      renderHud();
      break;
    case 'zoom-in':
      cam.zoom = Math.min(1.85, cam.zoom * 1.18);
      audioEngine.playSfx('ui_click', state.settings);
      break;
    case 'zoom-out':
      cam.zoom = Math.max(getMinZoom(), cam.zoom * 0.85);
      audioEngine.playSfx('ui_click', state.settings);
      break;
    case 'recenter':
      if (state.playMode.active) {
        centerCameraOnGrid(state.playMode.ballX, state.playMode.ballY);
      } else {
        centerCameraOnGrid(20, 22);
      }
      audioEngine.playSfx('ui_click', state.settings);
      break;
    case 'fullscreen':
      if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      } else {
        document.documentElement.requestFullscreen?.().catch(() => {});
      }
      break;
    case 'cat': {
      const cat = val as ToolCategory;
      state.selectedCategory = cat;
      dockCollapsed = false;
      dockFocused = true;
      cancelPlacementModes();
      if (state.selectedTool !== 'select') {
        const activeSub = DOCK_SUBCATS[cat] ? selectedSubcat[cat] || 'all' : 'all';
        const first = TOOL_CATALOG.find(
          (t) => t.cat === cat && (activeSub === 'all' || t.subcat === activeSub) && !isToolLocked(state, t.id)
        );
        state.selectedTool = first ? first.id : 'select';
      }
      audioEngine.playSfx('ui_click', state.settings);
      renderHud();
      break;
    }
    case 'subcat': {
      const nextSub = val || 'all';
      selectedSubcat[state.selectedCategory] = nextSub;
      dockCollapsed = false;
      dockFocused = true;
      cancelPlacementModes();
      const matching = TOOL_CATALOG.filter(
        (t) => t.cat === state.selectedCategory && (nextSub === 'all' || t.subcat === nextSub)
      );
      if (state.selectedTool !== 'select' && matching.length > 0 && !matching.some((t) => t.id === state.selectedTool)) {
        const first = matching.find((t) => !isToolLocked(state, t.id));
        if (first) state.selectedTool = first.id;
      }
      audioEngine.playSfx('ui_click', state.settings);
      renderHud();
      break;
    }
    case 'tool': {
      const toolId = val as ToolId;
      if (toolId === 'select' || state.selectedTool === toolId) {
        returnToNavigateMode();
        break;
      }
      if (isToolLocked(state, toolId)) {
        showToast(getUnlockMessage(toolId));
        audioEngine.playSfx('ui_wrong', state.settings);
        break;
      }
      cancelPlacementModes();
      state.selectedTool = toolId;
      audioEngine.playSfx('ui_click', state.settings);
      renderHud();
      break;
    }
    case 'clear-tool':
      returnToNavigateMode({ closeDockIfUnpinned: true });
      break;
    case 'cycle-style':
      state.buildingStyle = (state.buildingStyle + 1) % 3;
      audioEngine.playSfx('ui_tick', state.settings);
      showToast(`Building style ${state.buildingStyle + 1} selected.`);
      renderHud();
      break;
    case 'rotate-btn':
      triggerRotateAction();
      break;
    case 'brush':
      state.brushSize = Number(val) as 1 | 2 | 3;
      audioEngine.playSfx('ui_click', state.settings);
      renderHud();
      break;
    case 'open-modal':
      cancelPlacementModes();
      mobileDrawerOpen = false;
      modal = val as ModalId;
      audioEngine.playSfx('ui_modal_open', state.settings);
      renderModal();
      break;
    case 'undo':
      if (state.playMode.active) showToast('Exit play before undoing.');
      else {
        cancelPlacementModes(true);
        handleUndoAction();
      }
      break;
    case 'redo':
      if (state.playMode.active) showToast('Exit play before redoing.');
      else {
        cancelPlacementModes(true);
        handleRedoAction();
      }
      break;
    case 'title-screen':
      cancelPlacementModes();
      mobileDrawerOpen = false;
      modal = 'welcome';
      syncAudioMood();
      audioEngine.playSfx('ui_modal_open', state.settings);
      renderModal();
      break;
    case 'close-modal':
      modal = 'none';
      syncAudioMood();
      audioEngine.playSfx('ui_modal_close', state.settings);
      renderModal();
      break;
    case 'welcome-play': {
      cancelPlacementModes(true);
      mobileDrawerOpen = false;
      const res = startPlayMode(state, 'full_round');
      modal = 'none';
      syncAudioMood();
      renderModal();
      if (res.ok && state.holes[0]) {
        centerCameraOnGrid(state.holes[0].teeX, state.holes[0].teeY);
      }
      renderHud();
      if (!res.ok) showToast(res.message || 'Build at least 1 hole first!');
      break;
    }
    case 'play-course': {
      cancelPlacementModes(true);
      mobileDrawerOpen = false;
      const res = startPlayMode(state, 'full_round');
      if (!res.ok && res.message) showToast(res.message);
      else if (state.holes[0]) {
        centerCameraOnGrid(state.holes[0].teeX, state.holes[0].teeY);
        syncAudioMood();
        showToast('Play Mode! Click the map to aim, pick club & shot shape, then hit SWING!');
      }
      renderHud();
      break;
    }
    case 'play-single-hole': {
      e.stopPropagation();
      cancelPlacementModes(true);
      mobileDrawerOpen = false;
      const idx = Number(val);
      const res = startPlayMode(state, 'single_hole', idx);
      if (res.ok && state.holes[idx]) {
        centerCameraOnGrid(state.holes[idx].teeX, state.holes[idx].teeY);
        syncAudioMood();
        showToast(`Playing Hole #${state.holes[idx].number}!`);
      }
      renderHud();
      break;
    }
    case 'exit-play':
      exitPlayMode(state);
      mobileDrawerOpen = false;
      syncAudioMood();
      renderHud();
      break;
    case 'cancel-pending-tee':
      state.pendingTee = null;
      audioEngine.playSfx('ui_cancel', state.settings);
      showToast('Hole placement cancelled.');
      renderHud();
      break;
    case 'focus-hole': {
      e.stopPropagation();
      const idx = Number(val);
      const hole = state.holes[idx];
      if (hole) {
        centerCameraOnGrid((hole.teeX + hole.greenX) / 2, (hole.teeY + hole.greenY) / 2);
        audioEngine.playSfx('ui_click', state.settings);
      }
      break;
    }
    case 'sort-holes': {
      holeSortMode = (val as HoleSortMode) || 'order';
      lastHoleListKey = '';
      audioEngine.playSfx('ui_tick', state.settings);
      renderHud();
      break;
    }
    case 'toggle-hole-expand': {
      if (expandedHoleIds.has(val)) {
        expandedHoleIds.delete(val);
        if (renamingHoleId === val) renamingHoleId = null;
      } else {
        expandedHoleIds.add(val);
      }
      lastHoleListKey = '';
      audioEngine.playSfx('ui_tick', state.settings);
      updateHudTick();
      break;
    }
    case 'start-rename-hole': {
      e.stopPropagation();
      renamingHoleId = val;
      expandedHoleIds.add(val);
      lastHoleListKey = '';
      updateHudTick();
      const inp = document.getElementById('hole-rename-input') as HTMLInputElement | null;
      if (inp) {
        inp.focus();
        inp.select();
      }
      break;
    }
    case 'save-rename-hole': {
      e.stopPropagation();
      const inp = document.getElementById('hole-rename-input') as HTMLInputElement | null;
      const hole = state.holes.find((h) => String(h.id) === val);
      const nextName = inp?.value.trim();
      if (hole && nextName) {
        const snap = captureSnapshot(state);
        hole.name = nextName;
        pushUndoSnapshot(snap);
        window.__cozyGolfDirty = true;
        showToast(`Renamed Hole #${hole.number} to "${nextName}".`);
      }
      renamingHoleId = null;
      lastHoleListKey = '';
      updateHudTick();
      break;
    }
    case 'cancel-rename-hole': {
      e.stopPropagation();
      renamingHoleId = null;
      lastHoleListKey = '';
      updateHudTick();
      break;
    }
    case 'move-hole-up':
    case 'move-hole-down': {
      e.stopPropagation();
      const idx = Number(val);
      const targetIdx = action === 'move-hole-up' ? idx - 1 : idx + 1;
      if (idx >= 0 && targetIdx >= 0 && idx < state.holes.length && targetIdx < state.holes.length) {
        const snap = captureSnapshot(state);
        const [moved] = state.holes.splice(idx, 1);
        state.holes.splice(targetIdx, 0, moved);
        state.holes.forEach((h, i) => {
          h.number = i + 1;
        });
        for (const g of state.golfers) {
          if (g.currentHoleIndex === idx) g.currentHoleIndex = targetIdx;
          else if (g.currentHoleIndex === targetIdx) g.currentHoleIndex = idx;
        }
        holeSortMode = 'order';
        pushUndoSnapshot(snap);
        window.__cozyGolfDirty = true;
        lastHoleListKey = '';
        renderHud();
        showToast(`Moved "${moved.name}" to Hole #${moved.number}.`);
      }
      break;
    }
    case 'club':
      setPlayClub(state, Number(val));
      renderHud();
      break;
    case 'shape':
      setPlayShotShape(state, val as ShotShape);
      renderHud();
      break;
    case 'swing':
      if (performance.now() - lastSwingPointerMs < 400) break;
      handleSwingWithAutoCenter();
      window.__cozyGolfDirty = true;
      renderHud();
      break;
    case 'quick-hit':
      quickHitShot(state);
      window.__cozyGolfDirty = true;
      renderHud();
      break;
    case 'next-hole':
      advanceToNextPlayHole(state);
      if (state.playMode.active) {
        const nextH = state.holes[state.playMode.holeIndices[state.playMode.currentIdx]];
        if (nextH) centerCameraOnGrid(nextH.teeX, nextH.teeY);
      }
      window.__cozyGolfDirty = true;
      renderHud();
      break;
    case 'upgrade-skill': {
      const res = upgradePlayerSkill(state, val as PlayerSkillKey);
      if (res.ok) window.__cozyGolfDirty = true;
      showToast(res.message);
      renderModal();
      renderHud();
      break;
    }
    case 'practice-lesson': {
      const res = takeDrivingRangeLesson(state);
      if (res.ok) window.__cozyGolfDirty = true;
      showToast(res.message);
      renderModal();
      renderHud();
      break;
    }
    case 'host-tournament': {
      const def = TOURNAMENTS.find((t) => t.id === val);
      if (!def) break;
      cancelPlacementModes(true);
      mobileDrawerOpen = false;
      const res = startPlayMode(state, 'tournament', 0, def);
      if (!res.ok && res.message) {
        showToast(res.message);
      } else {
        modal = 'none';
        renderModal();
        if (state.holes[0]) centerCameraOnGrid(state.holes[0].teeX, state.holes[0].teeY);
        syncAudioMood();
        showToast(`${def.name} has begun — good luck!`);
        renderHud();
      }
      break;
    }
    case 'hire': {
      const snap = captureSnapshot(state);
      const res = hireStaff(state, val as StaffRole);
      if (res.ok) {
        pushUndoSnapshot(snap);
        window.__cozyGolfDirty = true;
      }
      showToast(res.message);
      updateHudTick();
      renderHud();
      if (modal === 'resort') renderModal();
      break;
    }
    case 'upgrade-staff': {
      e.stopPropagation();
      const snap = captureSnapshot(state);
      const res = upgradeStaff(state, val);
      if (res.ok) {
        pushUndoSnapshot(snap);
        window.__cozyGolfDirty = true;
      }
      showToast(res.message);
      updateHudTick();
      renderHud();
      if (modal === 'resort') renderModal();
      break;
    }
    case 'upgrade-all-staff':
    case 'upgrade-role-staff': {
      const snap = captureSnapshot(state);
      const targets = state.staff
        .filter((s) => (s.level || 1) < 5 && (action === 'upgrade-all-staff' || s.role === val))
        .sort((a, b) => getStaffUpgradeCost(a.role, a.level || 1) - getStaffUpgradeCost(b.role, b.level || 1));
      let count = 0;
      let spent = 0;
      for (const s of targets) {
        const cost = getStaffUpgradeCost(s.role, s.level || 1);
        if (state.economy.cash < cost) break;
        const res = upgradeStaff(state, s.id, true);
        if (res.ok) {
          count++;
          spent += cost;
        }
      }
      if (count > 0) {
        pushUndoSnapshot(snap);
        window.__cozyGolfDirty = true;
        audioEngine.playSfx('upgrade_staff', state.settings);
        showToast(`Upgraded ${count} staff member${count === 1 ? '' : 's'} for $${spent.toLocaleString()}!`);
      } else {
        audioEngine.playSfx('ui_wrong', state.settings);
        showToast('Not enough funds to upgrade staff.');
      }
      updateHudTick();
      renderHud();
      if (modal === 'resort') renderModal();
      break;
    }
    case 'upgrade-building': {
      const snap = captureSnapshot(state);
      const res = upgradeBuilding(state, val);
      if (res.ok) {
        pushUndoSnapshot(snap);
        window.__cozyGolfDirty = true;
      }
      showToast(res.message);
      updateHudTick();
      renderHud();
      if (modal === 'resort') renderModal();
      break;
    }
    case 'upgrade-all-buildings':
    case 'upgrade-type-buildings': {
      const snap = captureSnapshot(state);
      const targets = state.buildings
        .filter((b) => (b.level || 1) < 6 && (action === 'upgrade-all-buildings' || b.type === val))
        .sort((a, b) => getBuildingUpgradeCost(a.type, a.level || 1) - getBuildingUpgradeCost(b.type, b.level || 1));
      let count = 0;
      let spent = 0;
      for (const b of targets) {
        const cost = getBuildingUpgradeCost(b.type, b.level || 1);
        if (state.economy.cash < cost) break;
        const res = upgradeBuilding(state, b.id, true);
        if (res.ok) {
          count++;
          spent += cost;
        }
      }
      if (count > 0) {
        pushUndoSnapshot(snap);
        window.__cozyGolfDirty = true;
        audioEngine.playSfx('upgrade_building', state.settings);
        showToast(`Upgraded ${count} facilit${count === 1 ? 'y' : 'ies'} for $${spent.toLocaleString()}!`);
      } else {
        audioEngine.playSfx('ui_wrong', state.settings);
        showToast('Not enough funds to upgrade facilities.');
      }
      updateHudTick();
      renderHud();
      if (modal === 'resort') renderModal();
      break;
    }
    case 'toggle-staff-expand': {
      if (expandedStaffIds.has(val)) expandedStaffIds.delete(val);
      else expandedStaffIds.add(val);
      if (modal === 'resort') renderModal();
      break;
    }
    case 'toggle-bldg-expand': {
      if (expandedBuildingIds.has(val)) expandedBuildingIds.delete(val);
      else expandedBuildingIds.add(val);
      if (modal === 'resort') renderModal();
      break;
    }
    case 'toggle-resort-group': {
      if (collapsedResortGroups.has(val)) collapsedResortGroups.delete(val);
      else collapsedResortGroups.add(val);
      if (modal === 'resort') renderModal();
      break;
    }
    case 'expand-all-staff': {
      for (const role of ['groundskeeper', 'drinkcart', 'marshal', 'caddy'] as const) {
        collapsedResortGroups.delete(`staff:${role}`);
      }
      for (const s of state.staff) expandedStaffIds.add(s.id);
      if (modal === 'resort') renderModal();
      break;
    }
    case 'collapse-all-staff': {
      for (const role of ['groundskeeper', 'drinkcart', 'marshal', 'caddy'] as const) {
        collapsedResortGroups.add(`staff:${role}`);
      }
      expandedStaffIds.clear();
      if (modal === 'resort') renderModal();
      break;
    }
    case 'expand-all-buildings': {
      for (const b of state.buildings) {
        collapsedResortGroups.delete(`bldg:${b.type}`);
        expandedBuildingIds.add(b.id);
      }
      if (modal === 'resort') renderModal();
      break;
    }
    case 'collapse-all-buildings': {
      for (const b of state.buildings) {
        collapsedResortGroups.add(`bldg:${b.type}`);
      }
      expandedBuildingIds.clear();
      if (modal === 'resort') renderModal();
      break;
    }
    case 'expand-all-holes': {
      for (const h of state.holes) expandedHoleIds.add(String(h.id));
      lastHoleListKey = '';
      updateHudTick();
      break;
    }
    case 'collapse-all-holes': {
      expandedHoleIds.clear();
      renamingHoleId = null;
      lastHoleListKey = '';
      updateHudTick();
      break;
    }
    case 'focus-staff': {
      const s = state.staff.find((x) => x.id === val);
      if (s) {
        state.selectedStaffId = s.id;
        state.selectedEntityId = null;
        centerCameraOnGrid(s.x, s.y);
        modal = 'none';
        renderModal();
        renderHud();
      }
      break;
    }
    case 'assign-staff-zone': {
      e.stopPropagation();
      const s = state.staff.find((x) => x.id === val);
      if (s) {
        state.assigningStaffZoneId = s.id;
        state.movingBuildingId = null;
        state.selectedStaffId = s.id;
        state.selectedEntityId = null;
        state.selectedTool = 'select';
        if (!state.settings.dockPinned) dockFocused = false;
        if (modal !== 'none') {
          modal = 'none';
          renderModal();
        }
        renderHud();
        showToast(`Click on the course to assign patrol area for ${s.name}.`);
      }
      break;
    }
    case 'clear-staff-zone': {
      e.stopPropagation();
      const s = state.staff.find((x) => x.id === val);
      if (s) {
        const snap = captureSnapshot(state);
        s.patrolX = undefined;
        s.patrolY = undefined;
        s.patrolRadius = undefined;
        s.waypoints = undefined;
        if (state.assigningStaffZoneId === s.id) state.assigningStaffZoneId = null;
        pushUndoSnapshot(snap);
        window.__cozyGolfDirty = true;
        showToast(`${s.name} switched to Free Roam.`);
        renderHud();
        if (modal === 'resort') renderModal();
      }
      break;
    }
    case 'select-staff-dock': {
      const s = state.staff.find((x) => x.id === val);
      if (s) {
        state.selectedStaffId = s.id;
        state.selectedEntityId = null;
        state.selectedTool = 'select';
        if (!state.settings.dockPinned) dockFocused = false;
        centerCameraOnGrid(s.x, s.y);
        audioEngine.playSfx('ui_select', state.settings);
        renderHud();
        showToast(`${s.name} (${getStaffRoleLabel(s.role)}) selected.`);
      }
      break;
    }
    case 'staff-dock-filter':
      staffDockFilter = (val as 'all' | StaffRole) || 'all';
      dockCollapsed = false;
      dockFocused = true;
      audioEngine.playSfx('ui_tick', state.settings);
      renderHud();
      break;
    case 'toggle-ui-theme':
      cycleUiTheme(true);
      break;
    case 'set-ui-theme':
      applyUiTheme(normalizeUiTheme(val), true);
      break;
    case 'toggle-dock-pin':
      handleToggleDockPin();
      break;
    case 'toggle-dock-collapse':
      handleToggleDockCollapse();
      break;
    case 'start-tutorial':
      startTutorial();
      break;
    case 'tutorial-next':
      clearTutorialAutoAdvTimer();
      if (tutorialStepIdx < TUTORIAL_STEPS.length - 1) {
        tutorialStepIdx++;
        audioEngine.playSfx('ui_click', state.settings);
        renderHud();
      } else {
        closeTutorial(true);
      }
      break;
    case 'tutorial-prev':
      clearTutorialAutoAdvTimer();
      if (tutorialStepIdx > 0) {
        tutorialStepIdx--;
        audioEngine.playSfx('ui_click', state.settings);
        renderHud();
      }
      break;
    case 'tutorial-minimize':
      clearTutorialAutoAdvTimer();
      tutorialMinimized = !tutorialMinimized;
      audioEngine.playSfx('ui_tick', state.settings);
      renderHud();
      break;
    case 'tutorial-close':
      closeTutorial(false);
      break;
    case 'tutorial-focus-tool': {
      clearTutorialAutoAdvTimer();
      const [catStr, toolStr] = val.split(':');
      const cat = (catStr as ToolCategory) || 'terrain';
      state.selectedCategory = cat;
      if (toolStr) state.selectedTool = toolStr as ToolId;
      selectedSubcat[cat] = 'all';
      dockCollapsed = false;
      dockFocused = true;
      audioEngine.playSfx('ui_click', state.settings);
      renderHud();
      break;
    }
    case 'cancel-staff-zone':
      state.assigningStaffZoneId = null;
      audioEngine.playSfx('ui_cancel', state.settings);
      showToast('Patrol area assignment cancelled.');
      renderHud();
      break;
    case 'set-staff-radius': {
      const [id, radStr] = val.split(':');
      const r = Number(radStr);
      const s = state.staff.find((x) => x.id === id);
      if (s && (r === 5 || r === 7 || r === 10)) {
        const snap = captureSnapshot(state);
        s.patrolRadius = r;
        pushUndoSnapshot(snap);
        window.__cozyGolfDirty = true;
        showToast(`${s.name} patrol radius set to ${r} tiles.`);
        renderHud();
        if (modal === 'resort') renderModal();
      }
      break;
    }
    case 'focus-building': {
      const b = state.buildings.find((x) => x.id === val);
      if (b) {
        state.selectedEntityId = b.id;
        state.selectedStaffId = null;
        centerCameraOnGrid(b.x + b.size / 2, b.y + b.size / 2);
        modal = 'none';
        renderModal();
        renderHud();
      }
      break;
    }
    case 'fire': {
      const snap = captureSnapshot(state);
      const prevLen = state.staff.length;
      fireStaff(state, val);
      if (state.staff.length !== prevLen) {
        if (state.assigningStaffZoneId === val) state.assigningStaffZoneId = null;
        if (state.selectedStaffId === val) state.selectedStaffId = null;
        pushUndoSnapshot(snap);
        window.__cozyGolfDirty = true;
      }
      updateHudTick();
      renderHud();
      if (modal === 'resort') renderModal();
      break;
    }
    case 'buy-parcel': {
      const snap = captureSnapshot(state);
      const res = buyLandParcel(state, val as 'north' | 'south' | 'east' | 'west');
      if (res.ok) {
        pushUndoSnapshot(snap);
        window.__cozyGolfDirty = true;
        needsModalBgRender = true;
      }
      showToast(res.message);
      updateHudTick();
      renderModal();
      break;
    }
    case 'biome':
      switchBiomeTheme(state, val as BiomeTheme);
      window.__cozyGolfDirty = true;
      needsModalBgRender = true;
      renderHud();
      renderModal();
      break;
    case 'toggle-mute':
      state.settings.muted = !state.settings.muted;
      syncAudioMood();
      if (!state.settings.muted) audioEngine.playSfx('ui_toggle_on', state.settings);
      renderHud();
      if (modal === 'settings') renderModal();
      break;
    case 'toggle-pause':
      if (!state.playMode.active) {
        if (state.settings.simSpeed === 0) {
          state.settings.simSpeed = state.settings.lastSimSpeed || 1;
        } else {
          state.settings.lastSimSpeed = state.settings.simSpeed as 1 | 2 | 3;
          state.settings.simSpeed = 0;
        }
        showToast(state.settings.simSpeed === 0 ? 'Simulation paused.' : 'Simulation resumed.');
        audioEngine.playSfx(state.settings.simSpeed === 0 ? 'ui_toggle_off' : 'ui_toggle_on', state.settings);
        renderHud();
        if (modal === 'settings') renderModal();
      }
      break;
    case 'close-selection':
      state.selectedEntityId = null;
      state.selectedStaffId = null;
      state.movingBuildingId = null;
      audioEngine.playSfx('ui_cancel', state.settings);
      renderHud();
      break;
    case 'toggle-fan':
      state.uiFanOpen = !state.uiFanOpen;
      audioEngine.playSfx(state.uiFanOpen ? 'ui_toggle_on' : 'ui_toggle_off', state.settings);
      renderHud();
      break;
    case 'move-building':
      if (state.movingBuildingId === val) {
        state.movingBuildingId = null;
        audioEngine.playSfx('ui_cancel', state.settings);
        showToast('Move cancelled.');
      } else {
        state.movingBuildingId = val;
        state.selectedTool = 'select';
        if (!state.settings.dockPinned) dockFocused = false;
        audioEngine.playSfx('ui_click', state.settings);
        showToast('Move mode: tap a new location. Use Cancel to stop.');
      }
      renderHud();
      break;
    case 'cancel-move':
      state.movingBuildingId = null;
      audioEngine.playSfx('ui_cancel', state.settings);
      showToast('Move cancelled.');
      renderHud();
      break;
    case 'rotate-building': {
      const b = state.buildings.find((x) => x.id === val);
      if (b) {
        const snap = captureSnapshot(state);
        b.rotation = (((b.rotation ?? 0) + 1) % 4) as 0 | 1 | 2 | 3;
        pushUndoSnapshot(snap);
        window.__cozyGolfDirty = true;
        audioEngine.playSfx('ui_rotate', state.settings);
        showToast(`${BUILDING_INFO[b.type].label} rotated ${b.rotation * 90}°.`);
        updateHudTick();
        renderHud();
      }
      break;
    }
    case 'demolish-building': {
      const snap = captureSnapshot(state);
      const res = demolishBuilding(state, val);
      if (res.ok) {
        if (state.selectedEntityId === val) state.selectedEntityId = null;
        if (state.movingBuildingId === val) state.movingBuildingId = null;
        pushUndoSnapshot(snap);
        window.__cozyGolfDirty = true;
      }
      showToast(res.message);
      updateHudTick();
      renderHud();
      if (modal === 'resort') renderModal();
      break;
    }
    case 'cycle-speed': {
      const cur = state.settings.simSpeed;
      const nxt: 1 | 2 | 3 = cur === 1 ? 2 : cur === 2 ? 3 : 1;
      state.settings.simSpeed = nxt;
      state.settings.lastSimSpeed = nxt;
      showToast(`${nxt}× simulation speed.`);
      audioEngine.playSfx('ui_click', state.settings);
      renderHud();
      if (modal === 'settings') renderModal();
      break;
    }
    case 'toggle-grid':
      state.settings.showGrid = !state.settings.showGrid;
      audioEngine.playSfx(state.settings.showGrid ? 'ui_toggle_on' : 'ui_toggle_off', state.settings);
      renderModal();
      break;
    case 'toggle-lines':
      state.settings.showHoleLines = !state.settings.showHoleLines;
      audioEngine.playSfx(state.settings.showHoleLines ? 'ui_toggle_on' : 'ui_toggle_off', state.settings);
      renderModal();
      break;
    case 'toggle-bubbles':
      state.settings.showBubbles = !state.settings.showBubbles;
      audioEngine.playSfx(state.settings.showBubbles ? 'ui_toggle_on' : 'ui_toggle_off', state.settings);
      renderModal();
      break;
    case 'toggle-guests':
      state.settings.showGuests = state.settings.showGuests === false;
      audioEngine.playSfx(state.settings.showGuests ? 'ui_toggle_on' : 'ui_toggle_off', state.settings);
      showToast(`Guests ${state.settings.showGuests ? 'shown' : 'hidden'}.`);
      renderModal();
      renderHud();
      break;
    case 'save-local':
      if (state.playMode.active) {
        audioEngine.playSfx('ui_wrong', state.settings);
        showToast('Finish or exit the current round before saving the resort.');
      } else {
        modal = 'save';
        audioEngine.playSfx('ui_modal_open', state.settings);
        renderModal();
      }
      break;
    case 'load-local':
      if (state.playMode.active) {
        audioEngine.playSfx('ui_wrong', state.settings);
        showToast('Finish or exit the current round before loading.');
        break;
      }
      if (hasAnySave()) {
        modal = 'load';
        audioEngine.playSfx('ui_modal_open', state.settings);
        renderModal();
      } else {
        audioEngine.playSfx('ui_wrong', state.settings);
        showToast('No saved resorts found.');
      }
      break;
    case 'save-slot': {
      if (state.playMode.active) {
        audioEngine.playSfx('ui_wrong', state.settings);
        showToast('Finish or exit the current round before saving the resort.');
        break;
      }
      const slot = Number(val);
      if (!Number.isInteger(slot) || slot < 1 || slot > MAX_SAVE_SLOTS) break;
      if (saveToSlot(slot, serializeState(state))) {
        window.__cozyGolfDirty = false;
        audioEngine.playSfx('ui_save', state.settings);
        modal = 'none';
        renderModal();
        renderHud();
        showToast(`Saved resort to Slot ${slot}.`);
      } else {
        audioEngine.playSfx('ui_wrong', state.settings);
        showToast('Could not write browser storage — kept in memory only.');
      }
      break;
    }
    case 'load-slot': {
      if (state.playMode.active) {
        audioEngine.playSfx('ui_wrong', state.settings);
        showToast('Finish or exit the current round before loading.');
        break;
      }
      if (window.__cozyGolfDirty && !window.confirm('Load a saved resort? Unsaved changes will be lost.')) break;
      const slot = Number(val);
      const raw = readSlotRaw(slot);
      const loaded = raw ? deserializeState(raw) : null;
      if (!loaded) {
        audioEngine.playSfx('ui_wrong', state.settings);
        showToast('That save slot is empty or invalid.');
        break;
      }
      applyLoadedResortState(loaded, `Loaded "${loaded.courseName}" from Slot ${slot}!`);
      break;
    }
    case 'delete-slot': {
      const slot = Number(val);
      if (!Number.isInteger(slot) || slot < 1 || slot > MAX_SAVE_SLOTS) break;
      deleteSlot(slot);
      audioEngine.playSfx('clear_turf', state.settings);
      renderModal();
      showToast(`Deleted Slot ${slot}.`);
      break;
    }
    case 'load-autosave': {
      if (state.playMode.active) {
        audioEngine.playSfx('ui_wrong', state.settings);
        showToast('Finish or exit the current round before loading.');
        break;
      }
      if (window.__cozyGolfDirty && !window.confirm('Load autosave? Unsaved changes will be lost.')) break;
      const raw = readAutosaveRaw();
      const loaded = raw ? deserializeState(raw) : null;
      if (!loaded) {
        audioEngine.playSfx('ui_wrong', state.settings);
        showToast('No autosave found.');
        break;
      }
      applyLoadedResortState(loaded, `Loaded autosave "${loaded.courseName}"!`);
      break;
    }
    case 'delete-autosave':
      deleteAutosave();
      audioEngine.playSfx('clear_turf', state.settings);
      renderModal();
      showToast('Deleted autosave.');
      break;
    case 'export-json': {
      const blob = new Blob([serializeState(state)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${state.courseName.toLowerCase().replace(/\s+/g, '_')}.cozy-golf.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      audioEngine.playSfx('ui_save', state.settings);
      showToast('Exported course JSON!');
      break;
    }
    case 'import-json': {
      if (state.playMode.active) {
        audioEngine.playSfx('ui_wrong', state.settings);
        showToast('Finish or exit the current round before importing.');
        break;
      }
      if (window.__cozyGolfDirty && !window.confirm('Import a resort file? Unsaved changes will be lost.')) break;
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = '.json,application/json';
      inp.onchange = () => {
        const f = inp.files?.[0];
        if (!f) return;
        const rdr = new FileReader();
        rdr.onload = () => {
          const loaded = deserializeState(String(rdr.result ?? ''));
          if (loaded) {
            applyLoadedResortState(loaded, `Imported "${loaded.courseName}"!`);
          } else {
            audioEngine.playSfx('ui_wrong', state.settings);
            showToast('Invalid Cozy Golf save file.');
          }
        };
        rdr.readAsText(f);
      };
      inp.click();
      break;
    }
    case 'new-blank-resort': {
      if (
        !window.confirm(
          'Start a blank resort? All current terrain, holes and buildings will be cleared. A backup is kept in browser storage.'
        )
      ) {
        break;
      }
      safeStorageSet(`${SAVE_KEY}_backup`, serializeState(state));
      const themes: BiomeTheme[] = ['parkland', 'desert', 'links', 'tropical'];
      const nextTheme = themes[(themes.indexOf(state.theme) + 1) % themes.length];
      const names: Record<BiomeTheme, string> = {
        parkland: 'Emerald Valley Golf Resort',
        desert: 'Red Canyon Oasis Club',
        links: 'Highland Dunes Links',
        tropical: 'Coral Cove Island Resort',
      };
      const prevSettings = { ...state.settings };
      const prevProfile = state.playerProfile;
      const prevTrophies = state.tournament.completedTrophies;
      proceduralSprites.evictThemeCaches();
      clearProceduralBuildingCache();
      state = createBlankResortState(nextTheme, names[nextTheme]);
      clearHistory();
      cancelPlacementModes(true);
      resetUiPanelStates();
      state.settings = prevSettings;
      state.playerProfile = prevProfile;
      state.tournament.completedTrophies = prevTrophies;
      state.selectedTool = 'select';
      syncIsoView(state);
      centerCameraOnGrid(20, 22);
      modal = 'none';
      needsModalBgRender = true;
      lastAutosaveDay = state.economy.day;
      window.__cozyGolfDirty = true;
      audioEngine.playSfx('hole_created', state.settings);
      syncAudioMood();
      renderModal();
      renderHud();
      showToast(`Blank ${BIOMES[nextTheme].name} resort ready — build from scratch!`);
      break;
    }
    case 'new-resort': {
      if (
        !window.confirm(
          'Start a new resort? Unsaved changes to the current course will be lost. A backup of the current resort is kept in browser storage.'
        )
      ) {
        break;
      }
      safeStorageSet(`${SAVE_KEY}_backup`, serializeState(state));
      const themes: BiomeTheme[] = ['parkland', 'desert', 'links', 'tropical'];
      const nextTheme = themes[(themes.indexOf(state.theme) + 1) % themes.length];
      const names: Record<BiomeTheme, string> = {
        parkland: 'Emerald Valley Golf Resort',
        desert: 'Red Canyon Oasis Club',
        links: 'Highland Dunes Links',
        tropical: 'Coral Cove Island Resort',
      };
      const prevSettings = { ...state.settings };
      const prevProfile = state.playerProfile;
      const prevTrophies = state.tournament.completedTrophies;
      proceduralSprites.evictThemeCaches();
      clearProceduralBuildingCache();
      state = createRandomResortState(nextTheme, names[nextTheme]);
      clearHistory();
      cancelPlacementModes(true);
      resetUiPanelStates();
      state.settings = prevSettings;
      state.playerProfile = prevProfile;
      state.tournament.completedTrophies = prevTrophies;
      syncIsoView(state);
      centerCameraOnGrid(20, 22);
      modal = 'none';
      needsModalBgRender = true;
      lastAutosaveDay = state.economy.day;
      window.__cozyGolfDirty = true;
      audioEngine.playSfx('hole_created', state.settings);
      syncAudioMood();
      renderModal();
      renderHud();
      showToast(`Started new ${BIOMES[nextTheme].name} resort! Career profile and trophies kept.`);
      break;
    }
  }
});

function applyLoadedResortState(loaded: GameState, toastMsg: string): void {
  proceduralSprites.evictThemeCaches();
  clearProceduralBuildingCache();
  state = loaded;
  syncIsoView(state);
  clearHistory();
  cancelPlacementModes(true);
  resetUiPanelStates();
  modal = 'none';
  needsModalBgRender = true;
  lastAutosaveDay = state.economy.day;
  window.__cozyGolfDirty = false;
  audioEngine.playSfx('ui_load', state.settings);
  syncAudioMood();
  renderModal();
  renderHud();
  showToast(toastMsg);
}

document.addEventListener('input', (e) => {
  const inp = e.target as HTMLInputElement;
  const kind = inp.dataset.input;
  if (!kind) return;

  if (kind === 'sfx-vol') {
    state.settings.sfxVolume = Number(inp.value) / 100;
    const lbl = document.querySelector('[data-label="sfx-vol"]');
    if (lbl) lbl.textContent = `Sound Effects Volume (${Math.round(state.settings.sfxVolume * 100)}%)`;
    audioEngine.playSfx('ui_tick', state.settings, { cooldownMs: 140 });
  } else if (kind === 'music-vol') {
    state.settings.musicVolume = Number(inp.value) / 100;
    syncAudioMood();
    const lbl = document.querySelector('[data-label="music-vol"]');
    if (lbl) lbl.textContent = `Music Volume (${Math.round(state.settings.musicVolume * 100)}%)`;
  } else if (kind === 'amb-vol') {
    state.settings.ambientVolume = Number(inp.value) / 100;
    audioEngine.updateAmbience(state.theme, state.windSpeed, state.economy.timeOfDay, state.settings);
    const lbl = document.querySelector('[data-label="amb-vol"]');
    if (lbl) lbl.textContent = `Nature Ambience (${Math.round((state.settings.ambientVolume ?? 0.45) * 100)}%)`;
  } else if (kind === 'greens-fee') {
    state.economy.greensFee = Number(inp.value);
    window.__cozyGolfDirty = true;
    const lbl = document.querySelector('[data-label="greens-fee"]');
    if (lbl) lbl.textContent = `Greens Fee: $${state.economy.greensFee}`;
    updateHudTick();
  }
});

let lastFrame = performance.now();
function gameLoop(now: number): void {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  const activePlay = modal === 'none' || state.playMode.active;

  if (activePlay) {
    const panSpd = (420 / cam.zoom) * dt;
    if (keysHeld.has('w') || keysHeld.has('arrowup')) cam.y -= panSpd;
    if (keysHeld.has('s') || keysHeld.has('arrowdown')) cam.y += panSpd;
    if (keysHeld.has('a') || keysHeld.has('arrowleft')) cam.x -= panSpd;
    if (keysHeld.has('d') || keysHeld.has('arrowright')) cam.x += panSpd;

    stepSimulation(state, dt);
    vfxEngine.stepVfx(state, dt);

    if (state.playMode.active) {
      stepPlayMode(state, dt);
      if (state.playMode.phase !== lastRenderedPlayPhase || state.playMode.currentIdx !== lastRenderedPlayIdx) {
        renderHud();
      }
      const pBall = state.balls.find((b) => b.isPlayerBall);
      if (pBall) {
        syncIsoView(state);
        const [rx, ry] = rotateGridForView(pBall.x, pBall.y);
        const targetX = (rx - ry) * 32;
        const targetY = (rx + ry) * 16 - 20;
        cam.x += (targetX - cam.x) * Math.min(1, dt * 4);
        cam.y += (targetY - cam.y) * Math.min(1, dt * 4);
      }
    }
  }

  try {
    if (activePlay || needsModalBgRender) {
      renderGame(ctx, window.innerWidth, window.innerHeight, state, cam, {
        hoverTile,
        timeSec: now / 1000,
      });
      needsModalBgRender = false;
    }
  } catch (err) {
    console.error('Render error', err);
  }

  if (state.playMode.active && (state.playMode.phase === 'swing_power' || state.playMode.phase === 'swing_accuracy')) {
    if (!swingNeedleEl || !swingNeedleEl.isConnected) {
      swingNeedleEl = document.querySelector('.swing-needle') as HTMLElement | null;
    }
    if (swingNeedleEl) swingNeedleEl.style.left = `${(state.playMode.swingMeter * 100).toFixed(1)}%`;
  }

  if (now - lastHudTick > 280) {
    lastHudTick = now;
    try {
      updateHudTick();
    } catch (err) {
      console.error('HUD error', err);
    }
  }

  requestAnimationFrame(gameLoop);
}

window.__cozyGolfDirty = false;

let lastAutosaveDay = state.economy.day;
window.setInterval(() => {
  if (state.economy.day !== lastAutosaveDay) {
    lastAutosaveDay = state.economy.day;
    if (modal === 'none' || state.playMode.active) {
      window.__cozyGolfDirty = true;
    }
  }
}, 1000);

window.addEventListener('beforeunload', () => {
  if (window.__cozyGolfDirty && modal !== 'welcome') {
    try {
      writeAutosave(serializeState(state));
    } catch {
      // Ignore storage error
    }
  }
});

window.setInterval(() => {
  if (window.__cozyGolfDirty && modal !== 'welcome') {
    try {
      writeAutosave(serializeState(state));
    } catch {
      // Ignore storage error
    }
  }
}, 45000);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && window.__cozyGolfDirty && modal !== 'welcome') {
    try {
      writeAutosave(serializeState(state));
    } catch {
      // Ignore storage error
    }
  }
});

renderHud();
renderModal();
syncAudioMood();
requestAnimationFrame(gameLoop);

if (
  !isStandaloneEmbeddedBuild() &&
  (window.location.protocol === 'http:' || window.location.protocol === 'https:') &&
  'serviceWorker' in navigator
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
