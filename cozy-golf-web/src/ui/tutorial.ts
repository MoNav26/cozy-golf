export type TutorialStepId =
  | 'camera'
  | 'dock'
  | 'terrain'
  | 'hole'
  | 'buildings'
  | 'staff'
  | 'play'
  | 'finish';

export interface TutorialStep {
  id: TutorialStepId;
  title: string;
  body: string;
  desktopTip: string;
  mobileTip: string;
  goalText: string;
  highlightSelector: string;
  quickAction?: { label: string; action: string; val?: string };
}

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    id: 'camera',
    title: 'Welcome & Camera Controls',
    body: 'Scout your resort before building. The Top Bar shows Resort Cash, Star Rating, Holes/Par, Golfers, Time, and live Isometric Wind.',
    desktopTip: 'Drag (Right Mouse / Select), use WASD, scroll to zoom, or press M to rotate the map 90°.',
    mobileTip: 'Drag to pan, pinch with two fingers to zoom, or tap the Compass Rotate button.',
    goalText: 'Pan, zoom, or rotate the camera view',
    highlightSelector: '.top-bar',
  },
  {
    id: 'dock',
    title: 'Auto-Hiding Build Menu',
    body: 'Your construction palette tucks cleanly behind the bottom Build Tab so your course stays unobstructed while designing.',
    desktopTip: 'Click/hover the bottom Build Tab or press B to open, and press P to Pin/Unpin it open.',
    mobileTip: 'Tap the bottom Build Tab handle to expand, or tap the Pin icon to keep it open.',
    goalText: 'Open or pin the bottom Build Menu',
    highlightSelector: '.dock-tab-bar',
  },
  {
    id: 'terrain',
    title: 'Paint Turf & Sculpt Hills',
    body: 'Shape strategic fairways, bunkers, ponds, and elevated ridges. Trees along paths offset neatly beside walkways, and changing terrain live-updates hole ratings.',
    desktopTip: 'Choose Turf (1) or Sculpt (3), adjust Brush Size with [ / ], then click or drag to paint.',
    mobileTip: 'Select Fairway below, then long-press and drag across tiles to paint smoothly.',
    goalText: 'Paint terrain or sculpt elevation on the course',
    highlightSelector: '.cat-tabs',
    quickAction: { label: 'Select Fairway', action: 'tutorial-focus-tool', val: 'terrain:terrain_fairway' },
  },
  {
    id: 'hole',
    title: 'Design a Signature Hole',
    body: 'Create custom holes by placing a Tee then a Green (4+ tiles apart), or drop instant templates like Doglegs, Island Greens, S-Curves, Peninsulas, Links Gauntlets, and Elevated Vistas.',
    desktopTip: 'Open Holes (2), click a template or New Hole Tee -> Pin, and use Hole Sort / ▶ Play in the right panel.',
    mobileTip: 'Tap Open Holes Tab below, then tap a hole template or tap Tee and Green locations.',
    goalText: 'Create or place a new golf hole on the resort',
    highlightSelector: '.bottom-dock',
    quickAction: { label: 'Open Holes Tab', action: 'tutorial-focus-tool', val: 'holes:hole_tee' },
  },
  {
    id: 'buildings',
    title: 'Scenery, Benches & Facilities',
    body: 'Boost course Beauty and earn guest income with Clubhouses, Snack Bars, Pro Shops, Cart Garages, Hotels, and course Benches (which restore golfer energy!).',
    desktopTip: 'Open Scenery (4) or Buildings (5). Press R to rotate placement, T to cycle style, or X / Del to sell.',
    mobileTip: 'Tap Open Buildings below, pick Snack Bar or Bench, and tap a clear tile on the course.',
    goalText: 'Place a building or scenery prop on the course',
    highlightSelector: '.bottom-dock',
    quickAction: { label: 'Open Buildings', action: 'tutorial-focus-tool', val: 'buildings:bldg_snackbar' },
  },
  {
    id: 'staff',
    title: 'Hire & Manage Staff',
    body: 'Keep golfers delighted and greens pristine with Groundskeepers, Drink Carts, Marshals, and Pro Caddies.',
    desktopTip: 'Open Staff (6), hire an employee, and click any staff card to inspect, upgrade, or assign a Patrol Area.',
    mobileTip: 'Tap Open Staff Tab below and hire a Groundskeeper, Drink Cart, Marshal, or Pro Caddy.',
    goalText: 'Hire a staff member from the Staff dock',
    highlightSelector: '.bottom-dock',
    quickAction: { label: 'Open Staff Tab', action: 'tutorial-focus-tool', val: 'staff:select' },
  },
  {
    id: 'play',
    title: 'Tee Off & Play Your Course',
    body: 'Step onto the tee yourself! Check the Wind Compass, click the map to aim, select Straight, Draw, Fade, Loft, or Punch, and nail the Sweet Spot.',
    desktopTip: 'Press I (or Play Course) -> Q/E for Club, 1–5 for Shot Shape, Space to swing & lock, or Z for Quick Hit.',
    mobileTip: 'Tap Play Course Now, tap the course to aim, choose Shot Shape & Club, then tap SWING.',
    goalText: 'Start Play Mode on your course',
    highlightSelector: '[data-action="play-course"]',
    quickAction: { label: 'Play Course Now', action: 'play-course' },
  },
  {
    id: 'finish',
    title: 'Grow Your 5-Star Resort',
    body: 'Earn XP while playing to upgrade Power, Accuracy, Spin, and Putting. Set Greens Fees and expand Land in Resort, host Championships for purses, and save across 6 slots.',
    desktopTip: 'Shortcuts: K (Pro Skills) • J (Resort) • O (Tournaments) • L (Dark / Light Blue Theme) • ? (All Hotkeys).',
    mobileTip: 'Use the Top Bar buttons or quick-action menu anytime for Skills, Resort Finances, Tournaments, Theme & Saves.',
    goalText: 'Click Finish to begin designing freely!',
    highlightSelector: '.top-bar .controls-strip',
  },
];

export interface RenderTutorialOptions {
  active: boolean;
  minimized: boolean;
  stepIndex: number;
  completedSteps: ReadonlySet<TutorialStepId>;
  isMobile: boolean;
  inPlayMode: boolean;
  iconHtml: string;
  closeIconHtml: string;
  escapeHtml: (s: string) => string;
}

export function renderTutorialOverlay(opts: RenderTutorialOptions): string {
  if (!opts.active) return '';
  const total = TUTORIAL_STEPS.length;
  const idx = Math.max(0, Math.min(total - 1, opts.stepIndex));
  const step = TUTORIAL_STEPS[idx];
  const isDone = opts.completedSteps.has(step.id);
  const pct = Math.round(((idx + (isDone ? 1 : 0.35)) / total) * 100);

  if (opts.minimized) {
    return `<button class="btn tutorial-pill" data-action="tutorial-minimize" title="Expand Interactive Tutorial" aria-label="Expand Interactive Tutorial">
      ${opts.iconHtml}
      <span>Tutorial ${idx + 1}/${total}</span>
      <span class="tutorial-pill-pct">${pct}%</span>
    </button>`;
  }

  const tip = opts.isMobile ? step.mobileTip : step.desktopTip;
  const quickBtn =
    step.quickAction && !isDone
      ? `<div class="tutorial-quick-row">
          <button class="btn btn-gold btn-mini" data-action="${opts.escapeHtml(step.quickAction.action)}"${
            step.quickAction.val ? ` data-val="${opts.escapeHtml(step.quickAction.val)}"` : ''
          }>▸ ${opts.escapeHtml(step.quickAction.label)}</button>
        </div>`
      : '';

  return `<div class="tutorial-card${opts.inPlayMode ? ' in-play' : ''}" role="region" aria-label="Interactive Tutorial">
    <div class="tutorial-head">
      <span class="tutorial-step-badge">${opts.iconHtml} Step ${idx + 1} of ${total}</span>
      <div class="tutorial-progress" aria-hidden="true"><div class="tutorial-progress-fill" style="width:${Math.min(100, pct)}%"></div></div>
      <div class="tutorial-win-btns">
        <button class="btn sq-btn-xs" data-action="tutorial-minimize" title="Minimize Tutorial" aria-label="Minimize Tutorial">–</button>
        <button class="btn sq-btn-xs" data-action="tutorial-close" title="Close Tutorial" aria-label="Close Tutorial">${opts.closeIconHtml}</button>
      </div>
    </div>
    <h4 class="tutorial-title">${opts.escapeHtml(step.title)}</h4>
    <p class="tutorial-body">${opts.escapeHtml(step.body)}</p>
    <div class="tutorial-tip">💡 ${opts.escapeHtml(tip)}</div>
    <div class="tutorial-goal${isDone ? ' done' : ''}">
      <span class="tutorial-goal-dot" aria-hidden="true">${isDone ? '✓' : '○'}</span>
      <span>${isDone ? 'Objective Complete!' : opts.escapeHtml(step.goalText)}</span>
    </div>
    ${quickBtn}
    <div class="tutorial-foot">
      <button class="btn btn-mini" data-action="tutorial-close" title="Skip Tutorial">Skip</button>
      <div class="tutorial-nav-btns">
        <button class="btn btn-mini" data-action="tutorial-prev" ${idx === 0 ? 'disabled' : ''}>← Back</button>
        <button class="btn btn-primary btn-mini" data-action="tutorial-next">${idx === total - 1 ? 'Finish ✓' : 'Next →'}</button>
      </div>
    </div>
  </div>`;
}
