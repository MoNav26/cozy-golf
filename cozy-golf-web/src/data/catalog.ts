import type {
  BiomeTheme,
  BuildingType,
  ClubDef,
  GameState,
  GolferPersonality,
  PropType,
  TerrainType,
  ToolId,
  TournamentDef,
} from '../types';

export const YARDS_PER_TILE = 22;

export interface BiomePalette {
  name: string;
  description: string;
  skyBg: string;
  rough: [string, string];
  deep_rough: [string, string];
  fairway: [string, string];
  green: [string, string];
  tee: [string, string];
  sand: [string, string];
  water: [string, string];
  path: [string, string];
  flower: [string, string];
  rock: [string, string];
  fescue: [string, string];
  pine_straw: [string, string];
  marsh: [string, string];
  retaining_wall: [string, string];
  cliffLeft: string;
  cliffRight: string;
  defaultTree: PropType;
  treePool: PropType[];
  flagSprite: string;
  musicTrack: string;
}

export const BIOMES: Record<BiomeTheme, BiomePalette> = {
  parkland: {
    name: 'Parkland',
    description: 'Lush rolling fairways, maples & pines, classic country club charm.',
    skyBg: '#1c2f24',
    rough: ['#4c8a3d', '#447d36'],
    deep_rough: ['#32632b', '#2b5725'],
    fairway: ['#6eb84c', '#63ab43'],
    green: ['#7fd459', '#74c750'],
    tee: ['#68be47', '#5fb340'],
    sand: ['#e7d6a5', '#dcc996'],
    water: ['#3689b8', '#2c78a6'],
    path: ['#b8aa93', '#a99b84'],
    flower: ['#5ea844', '#559c3d'],
    rock: ['#7e827d', '#6e726d'],
    fescue: ['#7f8f46', '#6f7e3a'],
    pine_straw: ['#9c7348', '#8c643c'],
    marsh: ['#3c6e58', '#315d4a'],
    retaining_wall: ['#9a9488', '#868075'],
    cliffLeft: '#6d5841',
    cliffRight: '#544331',
    defaultTree: 'tree_maple',
    treePool: ['tree_maple', 'tree_maple_red', 'tree_pine', 'tree_willow'],
    flagSprite: 'flag_parkland',
    musicTrack: 'music_parkland',
  },
  desert: {
    name: 'Desert Oasis',
    description: 'Target golf amid red rock canyons, cacti, and emerald fairways.',
    skyBg: '#2e2119',
    rough: ['#cfa06b', '#c2925e'],
    deep_rough: ['#b47e49', '#a5713e'],
    fairway: ['#6eb64b', '#62a842'],
    green: ['#7fd158', '#73c44e'],
    tee: ['#66ba46', '#5cae3f'],
    sand: ['#ebd8ac', '#dfca9c'],
    water: ['#3c96b8', '#3184a5'],
    path: ['#c49d74', '#b48d65'],
    flower: ['#c99660', '#bd8a55'],
    rock: ['#9c6848', '#89593c'],
    fescue: ['#b8985c', '#a8884e'],
    pine_straw: ['#b0764a', '#9e673e'],
    marsh: ['#557a5c', '#47694e'],
    retaining_wall: ['#b89474', '#a38164'],
    cliffLeft: '#9e623f',
    cliffRight: '#7d4a2e',
    defaultTree: 'tree_cactus',
    treePool: ['tree_cactus', 'tree_joshua', 'tree_palm'],
    flagSprite: 'flag_desert',
    musicTrack: 'music_desert',
  },
  links: {
    name: 'Scottish Links',
    description: 'Windswept coastal dunes, firm fescue fairways, and pot bunkers.',
    skyBg: '#1b262c',
    rough: ['#687c45', '#5e703d'],
    deep_rough: ['#556534', '#4b5a2d'],
    fairway: ['#789d4c', '#6e9144'],
    green: ['#74b855', '#68ab4a'],
    tee: ['#6da64a', '#639942'],
    sand: ['#d6c596', '#c8b687'],
    water: ['#2f6b8a', '#265c78'],
    path: ['#9a9484', '#8c8677'],
    flower: ['#6e8247', '#63753f'],
    rock: ['#6c7275', '#5d6366'],
    fescue: ['#8c8353', '#7a7246'],
    pine_straw: ['#856847', '#755a3c'],
    marsh: ['#3c5c52', '#314d45'],
    retaining_wall: ['#878a8c', '#74787a'],
    cliffLeft: '#6a6558',
    cliffRight: '#524e44',
    defaultTree: 'tree_scots',
    treePool: ['tree_scots', 'tree_pine', 'tree_cypress'],
    flagSprite: 'flag_links',
    musicTrack: 'music_links',
  },
  tropical: {
    name: 'Tropical Island',
    description: 'Turquoise lagoons, swaying palms, coral sand, and resort luxury.',
    skyBg: '#132d33',
    rough: ['#4ea148', '#459440'],
    deep_rough: ['#327a39', '#2b6b31'],
    fairway: ['#72c952', '#66bc48'],
    green: ['#88e060', '#7bd355'],
    tee: ['#6dc44e', '#62b645'],
    sand: ['#f4ebd0', '#e9dfc1'],
    water: ['#26b5c4', '#1fa0b0'],
    path: ['#dfd3ba', '#d1c4aa'],
    flower: ['#55b34c', '#4ca644'],
    rock: ['#79827f', '#69726f'],
    fescue: ['#799e44', '#698c39'],
    pine_straw: ['#a87d4c', '#966d40'],
    marsh: ['#327d6b', '#286b5b'],
    retaining_wall: ['#b8ae99', '#a39986'],
    cliffLeft: '#8f7d63',
    cliffRight: '#73644e',
    defaultTree: 'tree_palm',
    treePool: ['tree_palm', 'tree_cypress', 'tree_maple'],
    flagSprite: 'flag_tropical',
    musicTrack: 'music_tropical',
  },
};

export interface TerrainInfo {
  id: TerrainType;
  label: string;
  cost: number;
  liePenalty: number; // 1.0 = clean, <1.0 reduces power/accuracy
  rollFriction: number; // higher = stops faster
  beauty: number;
  walkSpeed: number;
  soundKey: string;
}

export const TERRAIN_INFO: Record<TerrainType, TerrainInfo> = {
  fairway: { id: 'fairway', label: 'Fairway', cost: 40, liePenalty: 1.0, rollFriction: 0.9, beauty: 1.5, walkSpeed: 1.0, soundKey: 'place_fairway' },
  green: { id: 'green', label: 'Putting Green', cost: 120, liePenalty: 1.0, rollFriction: 0.94, beauty: 2.5, walkSpeed: 1.0, soundKey: 'place_green' },
  tee: { id: 'tee', label: 'Tee Box', cost: 150, liePenalty: 1.0, rollFriction: 0.88, beauty: 2.0, walkSpeed: 1.0, soundKey: 'place_green' },
  rough: { id: 'rough', label: 'Rough', cost: 15, liePenalty: 0.82, rollFriction: 0.72, beauty: 0.4, walkSpeed: 0.85, soundKey: 'place_rough' },
  deep_rough: { id: 'deep_rough', label: 'Deep Rough', cost: 20, liePenalty: 0.65, rollFriction: 0.55, beauty: 0.6, walkSpeed: 0.68, soundKey: 'place_rough' },
  sand: { id: 'sand', label: 'Sand Bunker', cost: 80, liePenalty: 0.58, rollFriction: 0.35, beauty: 1.8, walkSpeed: 0.62, soundKey: 'place_bunker' },
  water: { id: 'water', label: 'Water Hazard', cost: 100, liePenalty: 0.0, rollFriction: 0.0, beauty: 3.5, walkSpeed: 0.0, soundKey: 'place_water' },
  path: { id: 'path', label: 'Cart Path', cost: 50, liePenalty: 0.85, rollFriction: 0.95, beauty: 0.8, walkSpeed: 1.45, soundKey: 'place_path' },
  flower: { id: 'flower', label: 'Flower Bed', cost: 90, liePenalty: 0.72, rollFriction: 0.55, beauty: 5.5, walkSpeed: 0.8, soundKey: 'tree_sprout' },
  rock: { id: 'rock', label: 'Rocky Outcrop', cost: 65, liePenalty: 0.5, rollFriction: 0.6, beauty: 2.2, walkSpeed: 0.5, soundKey: 'place_bunker' },
  fescue: { id: 'fescue', label: 'Fescue Grass', cost: 25, liePenalty: 0.56, rollFriction: 0.48, beauty: 2.0, walkSpeed: 0.62, soundKey: 'place_rough' },
  pine_straw: { id: 'pine_straw', label: 'Pine Straw', cost: 30, liePenalty: 0.78, rollFriction: 0.86, beauty: 1.4, walkSpeed: 0.92, soundKey: 'place_rough' },
  marsh: { id: 'marsh', label: 'Marsh Reeds', cost: 45, liePenalty: 0.38, rollFriction: 0.25, beauty: 2.8, walkSpeed: 0.45, soundKey: 'place_water' },
  retaining_wall: { id: 'retaining_wall', label: 'Retaining Wall', cost: 70, liePenalty: 0.52, rollFriction: 0.65, beauty: 3.0, walkSpeed: 0.65, soundKey: 'place_path' },
};

export interface PropInfo {
  id: PropType;
  label: string;
  cost: number;
  beauty: number;
  obstacleHeight: number; // 0 = walkable/clear, >0 blocks low shots
  spriteKey: string;
  isTree?: boolean;
  isLandmark?: boolean;
}

export const PROP_INFO: Record<PropType, PropInfo> = {
  none: { id: 'none', label: 'None', cost: 0, beauty: 0, obstacleHeight: 0, spriteKey: '' },
  tree_maple: { id: 'tree_maple', label: 'Green Maple', cost: 75, beauty: 3.5, obstacleHeight: 1.6, spriteKey: 'tree_maple_green', isTree: true },
  tree_maple_red: { id: 'tree_maple_red', label: 'Autumn Maple', cost: 95, beauty: 4.5, obstacleHeight: 1.5, spriteKey: 'tree_maple_red', isTree: true },
  tree_pine: { id: 'tree_pine', label: 'Tall Pine', cost: 80, beauty: 3.8, obstacleHeight: 2.1, spriteKey: 'tree_pine', isTree: true },
  tree_palm: { id: 'tree_palm', label: 'Island Palm', cost: 90, beauty: 4.2, obstacleHeight: 1.8, spriteKey: 'tree_palm', isTree: true },
  tree_willow: { id: 'tree_willow', label: 'Weeping Willow', cost: 110, beauty: 5.0, obstacleHeight: 1.7, spriteKey: 'tree_willow', isTree: true },
  tree_cactus: { id: 'tree_cactus', label: 'Saguaro Cactus', cost: 70, beauty: 3.6, obstacleHeight: 1.2, spriteKey: 'tree_cactus', isTree: true },
  tree_joshua: { id: 'tree_joshua', label: 'Joshua Tree', cost: 85, beauty: 4.0, obstacleHeight: 1.4, spriteKey: 'tree_joshua', isTree: true },
  tree_scots: { id: 'tree_scots', label: 'Scots Pine', cost: 85, beauty: 4.0, obstacleHeight: 1.7, spriteKey: 'tree_scots', isTree: true },
  tree_cypress: { id: 'tree_cypress', label: 'Coastal Cypress', cost: 100, beauty: 4.8, obstacleHeight: 1.9, spriteKey: 'tree_cypress', isTree: true },
  bridge: { id: 'bridge', label: 'Stone Bridge', cost: 250, beauty: 4.5, obstacleHeight: 0, spriteKey: 'landmark_bridge' },
  bridge_wood: { id: 'bridge_wood', label: 'Wooden Bridge', cost: 180, beauty: 3.8, obstacleHeight: 0, spriteKey: '' },
  bridge_rope: { id: 'bridge_rope', label: 'Rope Bridge', cost: 140, beauty: 3.2, obstacleHeight: 0, spriteKey: '' },
  bridge_covered: { id: 'bridge_covered', label: 'Covered Bridge', cost: 320, beauty: 6.2, obstacleHeight: 0, spriteKey: '' },
  bridge_walk: { id: 'bridge_walk', label: 'Island Footbridge', cost: 0, beauty: 0, obstacleHeight: 0, spriteKey: '' },
  bench: { id: 'bench', label: 'Rest Bench', cost: 120, beauty: 2.0, obstacleHeight: 0, spriteKey: '' },
  shrub: { id: 'shrub', label: 'Hedge Shrub', cost: 45, beauty: 2.2, obstacleHeight: 0.4, spriteKey: '' },
  stone_wall: { id: 'stone_wall', label: 'Stone Wall', cost: 65, beauty: 2.5, obstacleHeight: 0.55, spriteKey: '' },
  lantern: { id: 'lantern', label: 'Lantern Post', cost: 85, beauty: 3.2, obstacleHeight: 0, spriteKey: '' },
  yardage_marker: { id: 'yardage_marker', label: 'Yardage Post', cost: 60, beauty: 1.5, obstacleHeight: 0, spriteKey: '' },
  ob_stake: { id: 'ob_stake', label: 'OB Stake', cost: 25, beauty: 0.4, obstacleHeight: 0, spriteKey: '' },
  fountain: { id: 'fountain', label: 'Stone Fountain', cost: 420, beauty: 8.5, obstacleHeight: 0.8, spriteKey: '' },
  statue: { id: 'statue', label: 'Golfer Statue', cost: 380, beauty: 7.5, obstacleHeight: 0.9, spriteKey: '' },
  gazebo: { id: 'gazebo', label: 'Garden Gazebo', cost: 520, beauty: 9.0, obstacleHeight: 1.4, spriteKey: '', isLandmark: true },
  sailboat: { id: 'sailboat', label: 'Sailboat', cost: 280, beauty: 6.5, obstacleHeight: 1.0, spriteKey: '' },
  grandstand: { id: 'grandstand', label: 'Spectator Stand', cost: 850, beauty: 10.5, obstacleHeight: 1.8, spriteKey: '', isLandmark: true },
  ruins: { id: 'ruins', label: 'Ancient Ruins', cost: 900, beauty: 12.5, obstacleHeight: 1.9, spriteKey: '', isLandmark: true },
  windmill: { id: 'windmill', label: 'Classic Windmill', cost: 1200, beauty: 14, obstacleHeight: 2.4, spriteKey: 'landmark_windmill', isLandmark: true },
  lighthouse: { id: 'lighthouse', label: 'Coastal Lighthouse', cost: 1600, beauty: 18, obstacleHeight: 2.8, spriteKey: 'landmark_lighthouse', isLandmark: true },
  pagoda: { id: 'pagoda', label: 'Zen Pagoda', cost: 1500, beauty: 16, obstacleHeight: 2.2, spriteKey: 'landmark_pagoda', isLandmark: true },
  barn: { id: 'barn', label: 'Heritage Barn', cost: 950, beauty: 11, obstacleHeight: 2.0, spriteKey: 'landmark_barn', isLandmark: true },
};

export interface BuildingInfo {
  id: BuildingType;
  label: string;
  description: string;
  cost: number;
  upkeep: number; // daily
  size: number; // 1 or 2
  beauty: number;
  capacityBonus: number;
  prestigeBonus: number;
  visitFee: number;
  restores: 'energy' | 'hunger' | 'fun' | 'skill' | 'none';
  spriteKey: string;
  accentColor: string;
}

export const BUILDING_INFO: Record<BuildingType, BuildingInfo> = {
  clubhouse: {
    id: 'clubhouse',
    label: 'Clubhouse',
    description: 'The heart of your resort. Welcomes golfers and collects greens fees.',
    cost: 4000,
    upkeep: 120,
    size: 2,
    beauty: 12,
    capacityBonus: 8,
    prestigeBonus: 10,
    visitFee: 25,
    restores: 'energy',
    spriteKey: 'bldg_clubhouse',
    accentColor: '#c76c45',
  },
  snackbar: {
    id: 'snackbar',
    label: 'Snack Bar',
    description: 'Refreshes hungry golfers mid-round and generates steady food income.',
    cost: 1200,
    upkeep: 45,
    size: 1,
    beauty: 5,
    capacityBonus: 2,
    prestigeBonus: 3,
    visitFee: 18,
    restores: 'hunger',
    spriteKey: 'bldg_snack',
    accentColor: '#e09b3d',
  },
  proshop: {
    id: 'proshop',
    label: 'Pro Shop',
    description: 'Sells clubs, balls & apparel while boosting golfer skill & mood.',
    cost: 2200,
    upkeep: 70,
    size: 2,
    beauty: 8,
    capacityBonus: 3,
    prestigeBonus: 6,
    visitFee: 40,
    restores: 'skill',
    spriteKey: 'bldg_proshop',
    accentColor: '#c9433d',
  },
  cart_garage: {
    id: 'cart_garage',
    label: 'Golf Cart Barn',
    description: 'Lets golfers rent golf carts — faster rounds & huge energy boost!',
    cost: 2600,
    upkeep: 85,
    size: 2,
    beauty: 4,
    capacityBonus: 4,
    prestigeBonus: 5,
    visitFee: 30,
    restores: 'energy',
    spriteKey: 'bldg_cartgarage',
    accentColor: '#5c8a5e',
  },
  driving_range: {
    id: 'driving_range',
    label: 'Driving Range',
    description: 'Warm-up pavilion that attracts serious players and raises course appeal.',
    cost: 2800,
    upkeep: 80,
    size: 2,
    beauty: 7,
    capacityBonus: 4,
    prestigeBonus: 7,
    visitFee: 22,
    restores: 'fun',
    spriteKey: 'bldg_range',
    accentColor: '#4a9b6e',
  },
  hotel: {
    id: 'hotel',
    label: 'Resort Hotel',
    description: 'Luxury lodging that draws wealthy tourists and boosts max capacity.',
    cost: 6500,
    upkeep: 210,
    size: 2,
    beauty: 16,
    capacityBonus: 10,
    prestigeBonus: 14,
    visitFee: 85,
    restores: 'energy',
    spriteKey: 'bldg_hotel',
    accentColor: '#b56e57',
  },
  marina: {
    id: 'marina',
    label: 'Lakeside Marina',
    description: 'Scenic waterfront dock that supercharges beauty and VIP visits.',
    cost: 4200,
    upkeep: 110,
    size: 2,
    beauty: 18,
    capacityBonus: 4,
    prestigeBonus: 10,
    visitFee: 55,
    restores: 'fun',
    spriteKey: 'bldg_marina',
    accentColor: '#3a8bb8',
  },
  country_home: {
    id: 'country_home',
    label: 'Fairway Villa',
    description: 'Real estate lot paying daily membership dues and adding resort charm.',
    cost: 3400,
    upkeep: 40,
    size: 1,
    beauty: 10,
    capacityBonus: 2,
    prestigeBonus: 6,
    visitFee: 50,
    restores: 'none',
    spriteKey: 'bldg_house',
    accentColor: '#9c7d5b',
  },
  castle: {
    id: 'castle',
    label: 'Grand Manor',
    description: 'Prestigious landmark resort estate required by elite championships.',
    cost: 9500,
    upkeep: 260,
    size: 2,
    beauty: 24,
    capacityBonus: 8,
    prestigeBonus: 20,
    visitFee: 110,
    restores: 'fun',
    spriteKey: 'bldg_castle',
    accentColor: '#7c7b88',
  },
  casino: {
    id: 'casino',
    label: 'Resort Casino',
    description: 'High-roller entertainment hall with massive nightly revenue.',
    cost: 11000,
    upkeep: 300,
    size: 2,
    beauty: 15,
    capacityBonus: 8,
    prestigeBonus: 15,
    visitFee: 140,
    restores: 'fun',
    spriteKey: 'bldg_casino',
    accentColor: '#d9a13b',
  },
  halfway_house: {
    id: 'halfway_house',
    label: 'Halfway House',
    description: 'Compact mid-course refreshment pavilion serving hungry golfers on the turn.',
    cost: 1500,
    upkeep: 48,
    size: 1,
    beauty: 6,
    capacityBonus: 3,
    prestigeBonus: 4,
    visitFee: 26,
    restores: 'hunger',
    spriteKey: 'bldg_snack',
    accentColor: '#d87a42',
  },
  practice_green: {
    id: 'practice_green',
    label: 'Practice Green',
    description: 'Putting clock & chipping green that sharpens golfer short-game skill.',
    cost: 1900,
    upkeep: 50,
    size: 2,
    beauty: 6,
    capacityBonus: 3,
    prestigeBonus: 5,
    visitFee: 22,
    restores: 'skill',
    spriteKey: 'bldg_range',
    accentColor: '#69c952',
  },
  tennis_court: {
    id: 'tennis_court',
    label: 'Tennis Court',
    description: 'Championship country-club courts boosting guest fun, capacity, and daily fees.',
    cost: 2800,
    upkeep: 75,
    size: 2,
    beauty: 7,
    capacityBonus: 4,
    prestigeBonus: 7,
    visitFee: 32,
    restores: 'fun',
    spriteKey: 'bldg_range',
    accentColor: '#3f8a58',
  },
  pool_spa: {
    id: 'pool_spa',
    label: 'Resort Pool & Spa',
    description: 'Relaxing poolside cabanas restoring energy & generating luxury spa income.',
    cost: 4200,
    upkeep: 110,
    size: 2,
    beauty: 12,
    capacityBonus: 6,
    prestigeBonus: 12,
    visitFee: 55,
    restores: 'energy',
    spriteKey: 'bldg_hotel',
    accentColor: '#2aaac4',
  },
  helipad: {
    id: 'helipad',
    label: 'VIP Helipad',
    description: 'Private charter landing pad attracting Wealthy & Celebrity golfers!',
    cost: 6800,
    upkeep: 185,
    size: 2,
    beauty: 8,
    capacityBonus: 8,
    prestigeBonus: 22,
    visitFee: 110,
    restores: 'fun',
    spriteKey: 'bldg_casino',
    accentColor: '#e8b948',
  },
};

export const CLUBS: ClubDef[] = [
  { id: 'driver', name: 'Driver', shortName: 'DR', maxYards: 265, maxTiles: 12.0, loft: 0.42, accuracy: 0.72, rollFactor: 0.34 },
  { id: '3wood', name: '3-Wood', shortName: '3W', maxYards: 225, maxTiles: 10.2, loft: 0.5, accuracy: 0.8, rollFactor: 0.28 },
  { id: '5iron', name: '5-Iron', shortName: '5I', maxYards: 185, maxTiles: 8.4, loft: 0.62, accuracy: 0.86, rollFactor: 0.2 },
  { id: '7iron', name: '7-Iron', shortName: '7I', maxYards: 150, maxTiles: 6.8, loft: 0.74, accuracy: 0.9, rollFactor: 0.14 },
  { id: '9iron', name: '9-Iron', shortName: '9I', maxYards: 118, maxTiles: 5.4, loft: 0.85, accuracy: 0.93, rollFactor: 0.09 },
  { id: 'pw', name: 'Pitching Wedge', shortName: 'PW', maxYards: 88, maxTiles: 4.0, loft: 0.95, accuracy: 0.95, rollFactor: 0.05 },
  { id: 'sw', name: 'Sand Wedge', shortName: 'SW', maxYards: 62, maxTiles: 2.8, loft: 1.08, accuracy: 0.96, rollFactor: 0.03 },
  { id: 'putter', name: 'Putter', shortName: 'PT', maxYards: 36, maxTiles: 1.65, loft: 0.0, accuracy: 0.99, rollFactor: 1.0, isPutter: true },
];

export const TOURNAMENTS: TournamentDef[] = [
  {
    id: 'club_open',
    name: 'Local Club Open',
    minHoles: 3,
    minRating: 1.5,
    entryFee: 500,
    purse: 3500,
    reputationReward: 8,
    aiSkillMin: 0.55,
    aiSkillMax: 0.78,
    trophyIcon: '🥉',
  },
  {
    id: 'resort_classic',
    name: 'Cozy Golf Resort Classic',
    minHoles: 6,
    minRating: 2.5,
    entryFee: 1500,
    purse: 9000,
    reputationReward: 14,
    aiSkillMin: 0.68,
    aiSkillMax: 0.86,
    trophyIcon: '🥈',
  },
  {
    id: 'regional_masters',
    name: 'Masters Invitational',
    minHoles: 9,
    minRating: 3.3,
    entryFee: 3000,
    purse: 20000,
    reputationReward: 20,
    aiSkillMin: 0.78,
    aiSkillMax: 0.93,
    trophyIcon: '🏆',
  },
  {
    id: 'world_championship',
    name: 'Grand Championship',
    minHoles: 12,
    minRating: 4.1,
    entryFee: 6000,
    purse: 45000,
    reputationReward: 30,
    aiSkillMin: 0.85,
    aiSkillMax: 0.97,
    trophyIcon: '👑',
  },
];

export const GOLFER_ROSTER: Array<{
  name: string;
  gender: 'male' | 'female';
  personality: GolferPersonality;
  skill: number;
  power: number;
  shirt: string;
  pants: string;
  hat: string;
}> = [
  { name: 'Gary Golf', gender: 'male', personality: 'Pro', skill: 0.92, power: 1.1, shirt: '#d63e3e', pants: '#232833', hat: '#1e2430' },
  { name: 'Ivana Richman', gender: 'female', personality: 'Wealthy', skill: 0.66, power: 0.84, shirt: '#e0579d', pants: '#f4efe6', hat: '#f5e8c8' },
  { name: 'J.P. Bigdome', gender: 'male', personality: 'Wealthy', skill: 0.62, power: 0.92, shirt: '#2b6cb0', pants: '#c8b897', hat: '#ffffff' },
  { name: 'I.M. Picky', gender: 'male', personality: 'Critic', skill: 0.76, power: 0.94, shirt: '#6b46c1', pants: '#3b3f4a', hat: '#553c9a' },
  { name: 'Joe Pro', gender: 'male', personality: 'Pro', skill: 0.89, power: 1.08, shirt: '#1f8f5f', pants: '#e3d8be', hat: '#176d47' },
  { name: 'Sidney Fairway', gender: 'female', personality: 'Architect', skill: 0.82, power: 0.96, shirt: '#e38c2b', pants: '#2d3a4b', hat: '#f7f4ec' },
  { name: 'Chip Mulligan', gender: 'male', personality: 'Weekend', skill: 0.52, power: 0.88, shirt: '#3da5d9', pants: '#d1c29f', hat: '#e85d3f' },
  { name: 'Babs Bunker', gender: 'female', personality: 'Weekend', skill: 0.58, power: 0.82, shirt: '#e0b83d', pants: '#2c4c3b', hat: '#ffffff' },
  { name: 'Tiger Paws', gender: 'male', personality: 'Celebrity', skill: 0.94, power: 1.14, shirt: '#c92a2a', pants: '#1a1d24', hat: '#1a1d24' },
  { name: 'Penny Putt', gender: 'female', personality: 'Pro', skill: 0.86, power: 0.94, shirt: '#2b9389', pants: '#f1ebe0', hat: '#1d6b63' },
  { name: 'Albatross Al', gender: 'male', personality: 'Architect', skill: 0.79, power: 1.02, shirt: '#5b8c3e', pants: '#c9ba96', hat: '#41692c' },
  { name: 'Duchess Birdie', gender: 'female', personality: 'Celebrity', skill: 0.74, power: 0.9, shirt: '#8f44ad', pants: '#f2eadb', hat: '#e6c253' },
];

export const HOLE_NAMES = [
  'The Opener',
  'Whispering Pines',
  'Water Carry',
  'Emerald Bend',
  'Bunker Alley',
  'Ridgecrest',
  'Golden Meadow',
  'Risk & Reward',
  'Clubhouse Turn',
  'Sunset Dogleg',
  'Canyon Crossing',
  'Twin Palms',
  'Amen Corner',
  'The Gambler',
  'Windmill Reach',
  'Island Green',
  'Championship Stretch',
  'The Grand Finale',
];

export interface UnlockRule {
  rating: number;
  holes: number;
}

export const UNLOCK_RULES: Partial<Record<ToolId, UnlockRule>> = {
  bldg_driving_range: { rating: 3.2, holes: 4 },
  bldg_cart_garage: { rating: 3, holes: 4 },
  bldg_country_home: { rating: 3.6, holes: 5 },
  bldg_pool_spa: { rating: 3.8, holes: 5 },
  bldg_hotel: { rating: 4, holes: 6 },
  bldg_marina: { rating: 4.2, holes: 6 },
  bldg_castle: { rating: 4.5, holes: 8 },
  bldg_helipad: { rating: 4.6, holes: 8 },
  bldg_casino: { rating: 4.7, holes: 8 },
  prop_grandstand: { rating: 3.5, holes: 4 },
  prop_barn: { rating: 3.7, holes: 5 },
  prop_ruins: { rating: 3.9, holes: 5 },
  prop_bridge_rope: { rating: 4, holes: 5 },
  prop_pagoda: { rating: 4.1, holes: 6 },
  prop_lighthouse: { rating: 4.3, holes: 6 },
};

export function getUnlockRule(toolId: ToolId): UnlockRule | null {
  return UNLOCK_RULES[toolId] || null;
}

export function isToolLocked(state: Pick<GameState, 'economy' | 'holes'>, toolId: ToolId): boolean {
  const rule = getUnlockRule(toolId);
  return Boolean(rule && (state.economy.courseRating < rule.rating || state.holes.length < rule.holes));
}

export function getUnlockMessage(toolId: ToolId): string {
  const rule = getUnlockRule(toolId);
  return rule ? `Unlocks at ${rule.rating.toFixed(1)}★ course rating + ${rule.holes} holes` : '';
}
