export type BiomeTheme = 'parkland' | 'desert' | 'links' | 'tropical';

export type AssetMode = 'original' | 'modern' | 'mixed';

export type TerrainType =
  | 'rough'
  | 'deep_rough'
  | 'fairway'
  | 'green'
  | 'tee'
  | 'sand'
  | 'water'
  | 'path'
  | 'flower'
  | 'rock'
  | 'fescue'
  | 'pine_straw'
  | 'marsh'
  | 'retaining_wall';

export type PropType =
  | 'none'
  | 'tree_maple'
  | 'tree_maple_red'
  | 'tree_pine'
  | 'tree_palm'
  | 'tree_willow'
  | 'tree_cactus'
  | 'tree_joshua'
  | 'tree_scots'
  | 'tree_cypress'
  | 'bridge'
  | 'bridge_wood'
  | 'bridge_rope'
  | 'bridge_covered'
  | 'bridge_walk'
  | 'bench'
  | 'shrub'
  | 'stone_wall'
  | 'fountain'
  | 'gazebo'
  | 'lantern'
  | 'ruins'
  | 'statue'
  | 'sailboat'
  | 'ob_stake'
  | 'yardage_marker'
  | 'grandstand'
  | 'windmill'
  | 'lighthouse'
  | 'pagoda'
  | 'barn';

export type BuildingType =
  | 'clubhouse'
  | 'proshop'
  | 'snackbar'
  | 'halfway_house'
  | 'practice_green'
  | 'tennis_court'
  | 'pool_spa'
  | 'hotel'
  | 'driving_range'
  | 'marina'
  | 'cart_garage'
  | 'country_home'
  | 'castle'
  | 'casino'
  | 'helipad';

export type ToolCategory = 'terrain' | 'holes' | 'sculpt' | 'scenery' | 'buildings' | 'staff';

export type ToolId =
  | 'select'
  | 'rotate'
  | 'bulldoze'
  // Terrain
  | 'terrain_fairway'
  | 'terrain_rough'
  | 'terrain_deep_rough'
  | 'terrain_fescue'
  | 'terrain_pine_straw'
  | 'terrain_sand'
  | 'terrain_water'
  | 'terrain_marsh'
  | 'terrain_path'
  | 'terrain_flower'
  | 'terrain_rock'
  | 'terrain_retaining_wall'
  // Hole Builder
  | 'hole_tee'
  | 'hole_dogleg_l'
  | 'hole_dogleg_r'
  | 'hole_double_dogleg'
  | 'hole_island'
  | 'hole_peninsula_green'
  | 'hole_water_carry'
  | 'hole_split'
  | 'hole_bunker_gauntlet'
  | 'hole_elevated_ridge'
  | 'hole_move_pin'
  | 'hole_pro_tee'
  | 'hole_green'
  | 'hole_delete'
  // Sculpt
  | 'sculpt_raise'
  | 'sculpt_lower'
  | 'sculpt_level'
  // Scenery
  | 'prop_tree_auto'
  | 'prop_tree_maple'
  | 'prop_tree_maple_red'
  | 'prop_tree_pine'
  | 'prop_tree_palm'
  | 'prop_tree_willow'
  | 'prop_tree_cactus'
  | 'prop_tree_joshua'
  | 'prop_tree_scots'
  | 'prop_tree_cypress'
  | 'prop_bridge'
  | 'prop_bridge_wood'
  | 'prop_bridge_rope'
  | 'prop_bridge_covered'
  | 'prop_bench'
  | 'prop_shrub'
  | 'prop_stone_wall'
  | 'prop_lantern'
  | 'prop_yardage_marker'
  | 'prop_ob_stake'
  | 'prop_fountain'
  | 'prop_statue'
  | 'prop_gazebo'
  | 'prop_sailboat'
  | 'prop_grandstand'
  | 'prop_ruins'
  | 'prop_windmill'
  | 'prop_lighthouse'
  | 'prop_pagoda'
  | 'prop_barn'
  // Buildings
  | 'bldg_clubhouse'
  | 'bldg_proshop'
  | 'bldg_snackbar'
  | 'bldg_halfway_house'
  | 'bldg_practice_green'
  | 'bldg_tennis_court'
  | 'bldg_pool_spa'
  | 'bldg_hotel'
  | 'bldg_driving_range'
  | 'bldg_cart_garage'
  | 'bldg_marina'
  | 'bldg_country_home'
  | 'bldg_castle'
  | 'bldg_casino'
  | 'bldg_helipad';

export interface Tile {
  x: number;
  y: number;
  terrain: TerrainType;
  elevation: number; // 0..6 integer levels
  prop: PropType;
  buildingId: string | null;
  holeId: number | string | null; // if tee or green belongs to a hole
  owned: boolean;
  variant: number; // 0..3 visual variation seed
  rot?: number; // 0..3 explicit prop orientation (used by bridges/props)
  wear: number; // 0..1 grass wear (repaired by groundskeeper)
}

export type HoleArchetype =
  | 'classic'
  | 'dogleg_l'
  | 'dogleg_r'
  | 'double_dogleg'
  | 'island_green'
  | 'peninsula_green'
  | 'water_carry'
  | 'split_fairway'
  | 'bunker_gauntlet'
  | 'elevated';

export type HoleDesignTemplate =
  | 'classic'
  | 'dogleg_l'
  | 'dogleg_r'
  | 'double_dogleg'
  | 'island_green'
  | 'peninsula_green'
  | 'water_carry'
  | 'split_fairway'
  | 'bunker_gauntlet'
  | 'elevated_ridge';

export interface HoleRatings {
  yards: number;
  par: 3 | 4 | 5;
  lengthScore: number; // 0..100
  difficulty: number; // 0..100
  imagination: number; // 0..100
  beauty: number; // 0..100
  overall: number; // 1.0..5.0 stars
  archetype: HoleArchetype;
  archetypeLabel: string;
}

export interface Hole {
  id: number | string;
  number: number; // 1..18
  name: string;
  teeX: number;
  teeY: number;
  greenX: number;
  greenY: number;
  flagX: number;
  flagY: number;
  waypointX?: number; // dogleg elbow world X
  waypointY?: number; // dogleg elbow world Y
  template?: HoleDesignTemplate;
  isSignature?: boolean;
  ratings: HoleRatings;
  playsToday: number;
  totalStrokes: number;
}

export interface BuildingInstance {
  id: string;
  type: BuildingType;
  x: number;
  y: number;
  size: number; // footprint (1 or 2)
  rotation: 0 | 1 | 2 | 3; // 0°, 90°, 180°, 270°
  style?: number; // 0: Classic, 1: Modern, 2: Luxury
  level?: number; // 1..6
  builtDay: number;
}

export type StaffRole = 'groundskeeper' | 'drinkcart' | 'marshal' | 'caddy';

export interface StaffMember {
  id: string;
  role: StaffRole;
  level?: number; // 1..5
  name: string;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  wage: number;
  animPhase: number;
  wheelPhase?: number;
  serviceCooldown?: number;
  waypoints?: Array<{ x: number; y: number }>;
  patrolX?: number;
  patrolY?: number;
  patrolRadius?: number;
}

export type GolferPersonality = 'Weekend' | 'Pro' | 'Wealthy' | 'Critic' | 'Celebrity' | 'Architect';

export type GolferState =
  | 'entering'
  | 'walking_to_tee'
  | 'preparing_shot'
  | 'swinging'
  | 'watching_ball'
  | 'walking_to_ball'
  | 'celebrating'
  | 'resting'
  | 'visiting_amenity'
  | 'leaving';

export interface ThoughtBubble {
  icon: 'happy' | 'sad' | 'birdie' | 'hungry' | 'tired' | 'beauty' | 'money' | 'trophy' | 'angry';
  text: string;
  ttl: number; // seconds remaining
}

export interface Golfer {
  id: string;
  name: string;
  gender: 'male' | 'female';
  personality: GolferPersonality;
  shirtColor: string;
  pantsColor: string;
  skinColor: string;
  hatColor: string;
  skill: number; // 0.35..0.98
  power: number; // 0.65..1.15
  // World position (fractional tile coords)
  x: number;
  y: number;
  // Current ball position
  ballX: number;
  ballY: number;
  hasCart: boolean;
  // Progression
  state: GolferState;
  stateTimer: number;
  currentHoleIndex: number; // index into course.holes
  strokesOnHole: number;
  totalStrokes: number;
  totalParPlayed: number;
  // Needs & mood (0..100)
  mood: number;
  energy: number;
  hunger: number;
  fun: number;
  moneySpent: number;
  animPhase: number;
  facing: number; // radians
  bubble: ThoughtBubble | null;
  targetAmenityId: string | null;
  restTargetX?: number;
  restTargetY?: number;
  restProp?: PropType;
  restCooldown?: number;
  waypoints?: Array<{ x: number; y: number }>;
  queuedAtTee?: boolean;
  isPlayer?: boolean;
}

export interface GolfBall {
  id: string;
  ownerId: string;
  isPlayerBall: boolean;
  startX: number;
  startY: number;
  x: number;
  y: number;
  z: number; // height above ground in tile units
  vx: number;
  vy: number;
  vz: number;
  spinCurve: number; // lateral curve (fade/draw)
  curveAx?: number; // world X lateral spin acceleration
  curveAy?: number; // world Y lateral spin acceleration
  shotShape?: ShotShape;
  backspin: number;
  rollTime?: number;
  lastCollisionSfxAt?: number;
  lastWallHitAt?: number;
  oob?: boolean;
  phase: 'flight' | 'rolling' | 'stopped' | 'water' | 'holed';
  trail: Array<{ x: number; y: number; z: number }>;
  holeId: number | string;
}

export type ShotShape = 'normal' | 'fade_l' | 'fade_r' | 'loft' | 'punch';

export interface ClubDef {
  id: string;
  name: string;
  shortName: string;
  maxYards: number;
  maxTiles: number;
  loft: number; // launch angle factor
  accuracy: number; // 0..1
  rollFactor: number;
  isPutter?: boolean;
}

export interface PlayModeState {
  active: boolean;
  mode: 'single_hole' | 'full_round' | 'tournament';
  holeIndices: number[];
  currentIdx: number;
  ballX: number;
  ballY: number;
  strokesOnHole: number;
  scores: Array<{ holeNumber: number; par: number; strokes: number }>;
  aimX: number;
  aimY: number;
  selectedClubIndex: number;
  shotShape: ShotShape;
  phase: 'aiming' | 'swing_power' | 'swing_accuracy' | 'ball_in_motion' | 'hole_complete' | 'round_complete';
  swingMeter: number; // 0..1
  swingDir: 1 | -1;
  lockedPower: number; // 0.3..1.1
  lockedAccuracy: number; // -1..1 (0 = sweet spot)
  lastShotSummary: string;
}

export interface TournamentCompetitor {
  name: string;
  isPlayer: boolean;
  skill: number;
  scoreToPar: number;
  holesFinished: number;
}

export interface TournamentDef {
  id: string;
  name: string;
  minHoles: number;
  minRating: number;
  entryFee: number;
  purse: number;
  reputationReward: number;
  aiSkillMin: number;
  aiSkillMax: number;
  trophyIcon: string;
}

export interface TournamentState {
  active: boolean;
  def: TournamentDef | null;
  competitors: TournamentCompetitor[];
  completedTrophies: string[];
  lastResult: {
    tournamentName: string;
    place: number;
    playerScoreToPar: number;
    prize: number;
    won: boolean;
  } | null;
}

export interface DailyLedgerEntry {
  day: number;
  greensFees: number;
  amenityIncome: number;
  tournamentPrize: number;
  upkeep: number;
  staffWages: number;
  net: number;
  golfersServed: number;
}

export interface EconomyState {
  cash: number;
  greensFee: number; // per golfer per round
  day: number;
  timeOfDay: number; // 0..1 (0 = 6:00 AM, 1 = 8:00 PM)
  reputation: number; // 0..100
  courseRating: number; // 1.0..5.0
  totalRoundsPlayed: number;
  todayGreensFees: number;
  todayAmenityIncome: number;
  todayTournamentPrize?: number;
  todayGolfers: number;
  ledger: DailyLedgerEntry[];
  unlockedParcels: { north: boolean; south: boolean; east: boolean; west: boolean };
}

export type UiTheme = 'dark' | 'dark_blue' | 'light' | 'light_green';
export type CameraViewMode = 'iso' | 'topdown';

export interface SettingsState {
  assetMode: AssetMode;
  visualModeOverride: AssetMode | 'auto';
  audioModeOverride: AssetMode | 'auto';
  sfxVolume: number; // 0..1
  musicVolume: number; // 0..1
  ambientVolume?: number; // 0..1
  muted: boolean;
  showGrid: boolean;
  showHoleLines: boolean;
  showBubbles: boolean;
  showGuests: boolean;
  simSpeed: 0 | 1 | 2 | 3;
  lastSimSpeed: 1 | 2 | 3;
  mapRotation: 0 | 1 | 2 | 3;
  cameraView?: CameraViewMode;
  uiTheme?: UiTheme;
  dockPinned?: boolean;
}

export interface NewsItem {
  id: string;
  day: number;
  text: string;
  kind: 'info' | 'good' | 'warn' | 'money' | 'trophy';
}

export interface CameraState {
  x: number; // world screen offset X
  y: number; // world screen offset Y
  zoom: number; // 0.45..1.9
}

export type PlayerSkillKey = 'power' | 'accuracy' | 'putting' | 'recovery' | 'spin';

export interface PlayerSkills {
  power: number; // 1..10 — extra club carry distance
  accuracy: number; // 1..10 — tighter spread & wider sweet-spot
  putting: number; // 1..10 — slower putting meter & larger cup capture
  recovery: number; // 1..10 — reduces rough & sand bunker lie penalties
  spin: number; // 1..10 — stronger fade L/R shaping & green-holding backspin
}

export interface PlayerProfile {
  name: string;
  level: number;
  xp: number;
  skillPoints: number;
  skills: PlayerSkills;
  careerRounds: number;
  careerBirdies: number;
  careerEagles: number;
  careerWins: number;
}

export interface SaveSlotSummary {
  n: number;
  savedAt: number;
  courseName: string;
  theme: BiomeTheme | string;
  holes: number;
  cash: number;
  raw: string;
}

export interface AutosaveSummary {
  savedAt: number;
  courseName: string;
  theme: BiomeTheme | string;
  holes: number;
  cash: number;
  raw: string;
}

export interface GameState {
  __rev?: number;
  __geomH?: Float32Array;
  __geomW?: number;
  __geomHt?: number;
  __geomRev?: number;
  courseName: string;
  theme: BiomeTheme;
  mapWidth: number;
  mapHeight: number;
  tiles: Tile[];
  holes: Hole[];
  buildings: BuildingInstance[];
  staff: StaffMember[];
  golfers: Golfer[];
  balls: GolfBall[];
  windAngle: number; // radians
  windSpeed: number; // mph (0..22)
  economy: EconomyState;
  playerProfile: PlayerProfile;
  playMode: PlayModeState;
  tournament: TournamentState;
  settings: SettingsState;
  selectedTool: ToolId;
  selectedCategory: ToolCategory;
  brushSize: 1 | 2 | 3;
  buildingRotation: 0 | 1 | 2 | 3;
  buildingStyle: number;
  pendingTee: { x: number; y: number } | null;
  selectedEntityId: string | null;
  selectedStaffId: string | null;
  movingBuildingId: string | null;
  assigningStaffZoneId?: string | null;
  uiFanOpen: boolean;
  news: NewsItem[];
}
