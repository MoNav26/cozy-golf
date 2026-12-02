import { BUILDING_INFO, CLUBS, GOLFER_ROSTER, PROP_INFO, TERRAIN_INFO } from '../data/catalog';
import type { ClubDef, GameState, GolfBall, Golfer, Hole, ShotShape, TerrainType, Tile } from '../types';
import { audioEngine } from './audioEngine';
import { gridToScreen, syncIsoView } from './isoMath';
import { addNews, getDailyUpkeepBreakdown, getMaxGolferCapacity, getTile } from './mapEngine';
import { vfxEngine } from './vfxEngine';

let spawnAccumulator = 0;
let windShiftAccum = 0;

export function scaleSkillWithSoftCap(val: number, cap = 10): number {
  const n = Math.max(1, Number(val) || 1);
  return n <= cap ? n : cap + (n - cap) * 0.35;
}

export function pickBestClub(distTiles: number, onGreen: boolean, inSand: boolean): number {
  if (onGreen) return CLUBS.length - 1;
  if (inSand && distTiles < 3.4) return CLUBS.length - 2;
  for (let i = CLUBS.length - 2; i >= 0; i--) {
    if (CLUBS[i].maxTiles >= distTiles * 0.96) return i;
  }
  return 0;
}

export function getScreenCurveSign(x0: number, y0: number, x1: number, y1: number): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.01) return 1;
  const dummyCam = { x: 0, y: 0, zoom: 1 };
  const p0 = gridToScreen(x0, y0, 0, dummyCam, 1000, 1000);
  const p1 = gridToScreen(x1, y1, 0, dummyCam, 1000, 1000);
  const px = -dy / dist;
  const py = dx / dist;
  const pp = gridToScreen(x0 + px, y0 + py, 0, dummyCam, 1000, 1000);
  const fdx = p1.sx - p0.sx;
  const fdy = p1.sy - p0.sy;
  const pdx = pp.sx - p0.sx;
  const pdy = pp.sy - p0.sy;
  return pdx * -fdy + pdy * fdx >= 0 ? 1 : -1;
}

function getLieDistancePenalty(tile: ReturnType<typeof getTile>): number {
  if (!tile) return 1;
  if (tile.terrain === 'deep_rough') return 0.82;
  if (tile.terrain === 'rough') return 0.92;
  if (tile.terrain === 'sand') return 0.72;
  if (tile.terrain === 'path') return 0.96;
  return 1;
}

function getLieDispersionBonus(tile: ReturnType<typeof getTile>): number {
  if (!tile) return 0;
  if (tile.terrain === 'deep_rough') return 0.9;
  if (tile.terrain === 'rough') return 0.5;
  if (tile.terrain === 'sand') return 1.1;
  if (tile.terrain === 'path') return 0.15;
  return 0;
}

export interface ShotCurvePhysics {
  ux: number;
  uy: number;
  rx: number;
  ry: number;
  rawDist: number;
  carryDist: number;
  rollDist: number;
  totalDist: number;
  airTime: number;
  vz: number;
  peakZ: number;
  signedBow: number;
  vLat0: number;
  aLat: number;
  backspin: number;
  distMult: number;
  loftMult: number;
  rollMult: number;
}

export function computeShotCurvePhysics(opts: {
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  club: ClubDef;
  shotShape: ShotShape;
  spinSkill?: number;
  powerFactor?: number;
  lieFactor?: number;
  powerMult?: number;
}): ShotCurvePhysics {
  const dx = opts.targetX - opts.startX;
  const dy = opts.targetY - opts.startY;
  const rawDist = Math.hypot(dx, dy);
  const safeDist = Math.max(0.01, rawDist);
  const ux = dx / safeDist;
  const uy = dy / safeDist;
  // Orientation-preserving screen-right unit vector across all 4 isometric map rotations
  const rx = -uy;
  const ry = ux;

  const isPutt = Boolean(opts.club.isPutter);
  const powerMult = opts.powerMult ?? 1.0;
  const powerFactor = opts.powerFactor ?? 1.0;
  const lieFactor = opts.lieFactor ?? 1.0;
  const spinSkill = opts.spinSkill ?? 3;
  const spinMult = 0.8 + scaleSkillWithSoftCap(spinSkill) * 0.06;
  const spinBonus = Math.max(0, (scaleSkillWithSoftCap(spinSkill) - 1) * 0.025);

  const shape = opts.shotShape || 'normal';
  // Authentic Sid Meier's SimGolf shot shaping traits:
  // Draw (fade_r): Starts Right, curves Left, lower flight, +5% carry, extra forward roll.
  // Fade (fade_l): Starts Left, curves Right, higher flight, -4% carry, soft checking landing.
  const distMult = isPutt
    ? 1.0
    : shape === 'fade_r'
    ? 1.05
    : shape === 'fade_l'
    ? 0.96
    : shape === 'loft'
    ? 0.88
    : shape === 'punch'
    ? 0.94
    : 1.0;
  const loftMult =
    shape === 'fade_r'
      ? 0.86
      : shape === 'fade_l'
      ? 1.15
      : shape === 'loft'
      ? 1.34
      : shape === 'punch'
      ? 0.56
      : 1.0;
  const rollMult =
    shape === 'fade_r'
      ? 1.28
      : shape === 'fade_l'
      ? 0.52
      : shape === 'loft'
      ? 0.32
      : shape === 'punch'
      ? 1.5
      : 1.0;

  const maxReach = opts.club.maxTiles * powerMult * 1.08;
  const baseEffective = Math.min(maxReach, rawDist) * powerFactor * lieFactor;
  const effectiveDist = baseEffective * distMult;
  const carryFrac = isPutt ? 0 : Math.max(0.68, Math.min(0.94, 1 - opts.club.rollFactor * 0.44 * rollMult));
  const carryDist = isPutt ? 0 : effectiveDist * carryFrac;

  const backspin = isPutt
    ? 0
    : Math.min(
        0.85,
        (shape === 'loft' ? 0.58 + opts.club.loft * 0.12 : shape === 'fade_l' ? 0.34 : 0) +
          (shape === 'loft' || shape === 'fade_l' ? spinBonus : 0)
      );

  const gravity = 9.2;
  const z0 = 0.05;
  const baseFlightTime = isPutt ? 0.01 : Math.max(0.65, Math.min(2.4, 0.55 + effectiveDist * 0.14));
  const vz = isPutt ? 0 : 0.5 * gravity * baseFlightTime * (0.75 + opts.club.loft * 0.45) * loftMult;
  const airTime = isPutt ? 0.01 : (vz + Math.sqrt(vz * vz + 2 * gravity * z0)) / gravity;
  const peakZ = isPutt ? 0 : z0 + (vz * vz) / (2 * gravity);

  // Estimate physical rollout distance matching stepBalls() fairway bounce + drag
  const horizSpdEst = isPutt ? 0 : carryDist / Math.max(0.1, airTime);
  const bounceDampEst = Math.min(1.08, 0.82 * Math.max(0.25, 1 - backspin * 0.55) * rollMult);
  const estRollDist = isPutt
    ? effectiveDist
    : Math.max(0.12, (horizSpdEst * bounceDampEst - 0.14) / (3.76 * (1 + backspin * 1.25)));
  const rollDist = estRollDist;
  const totalDist = isPutt ? effectiveDist : carryDist + rollDist;

  const bowSign = isPutt ? 0 : shape === 'fade_r' ? 1 : shape === 'fade_l' ? -1 : 0;
  const bowMag =
    bowSign === 0
      ? 0
      : Math.min(3.4, Math.max(0.45, carryDist * (0.21 + opts.club.loft * 0.04) * spinMult));
  const signedBow = bowSign * bowMag;
  const vLat0 = isPutt ? 0 : (4 * signedBow) / airTime;
  const aLat = isPutt ? 0 : (-8 * signedBow) / (airTime * airTime);

  return {
    ux,
    uy,
    rx,
    ry,
    rawDist,
    carryDist,
    rollDist,
    totalDist,
    airTime,
    vz,
    peakZ,
    signedBow,
    vLat0,
    aLat,
    backspin,
    distMult,
    loftMult,
    rollMult,
  };
}

export function launchBall(
  state: GameState,
  opts: {
    ownerId: string;
    isPlayerBall: boolean;
    startX: number;
    startY: number;
    targetX: number;
    targetY: number;
    club: ClubDef;
    powerFactor: number;
    accuracyError: number;
    shotShape: ShotShape;
    holeId: number | string;
  }
): GolfBall {
  syncIsoView(state);
  const startTile = getTile(state, opts.startX, opts.startY);
  const rawLie = startTile ? TERRAIN_INFO[startTile.terrain].liePenalty || 0.75 : 1.0;
  const pSkills = opts.isPlayerBall ? state.playerProfile.skills : null;

  const liePenalty =
    pSkills && rawLie < 1
      ? 1 - (1 - rawLie) * Math.max(0.25, 1 - scaleSkillWithSoftCap(pSkills.recovery) * 0.055)
      : rawLie;

  const powerMult =
    pSkills && !opts.club.isPutter ? 1 + (scaleSkillWithSoftCap(pSkills.power) - 3) * 0.006 : 1.0;

  const phys = computeShotCurvePhysics({
    startX: opts.startX,
    startY: opts.startY,
    targetX: opts.targetX,
    targetY: opts.targetY,
    club: opts.club,
    shotShape: opts.shotShape,
    spinSkill: pSkills ? pSkills.spin : 3,
    powerFactor: opts.powerFactor,
    lieFactor: liePenalty * getLieDistancePenalty(startTile),
    powerMult,
  });

  const accMult = pSkills ? Math.max(0.35, 1.18 - scaleSkillWithSoftCap(pSkills.accuracy) * 0.06) : 1.0;
  const spreadRad = (1.03 - opts.club.accuracy) * 0.34 * accMult;
  const errRad = opts.accuracyError * spreadRad * (1 + getLieDispersionBonus(startTile));
  const cosE = Math.cos(errRad);
  const sinE = Math.sin(errRad);
  const ux = phys.ux * cosE - phys.uy * sinE;
  const uy = phys.ux * sinE + phys.uy * cosE;
  const rx = -uy;
  const ry = ux;

  const isPutt = Boolean(opts.club.isPutter);
  let vx: number;
  let vy: number;
  let vz: number;
  let curveAx = 0;
  let curveAy = 0;

  if (isPutt) {
    const speed = Math.max(0.9, phys.totalDist * 2.15);
    vx = ux * speed;
    vy = uy * speed;
    vz = 0;
  } else {
    const horizSpeed = phys.carryDist / phys.airTime;
    vx = ux * horizSpeed + rx * phys.vLat0;
    vy = uy * horizSpeed + ry * phys.vLat0;
    vz = phys.vz;
    curveAx = rx * phys.aLat;
    curveAy = ry * phys.aLat;
  }

  if (opts.isPlayerBall) {
    const sfx = isPutt
      ? 'putt'
      : startTile?.terrain === 'sand'
      ? 'swing_sand'
      : opts.club.id === 'driver' || opts.club.id === '3wood'
      ? 'drive'
      : opts.club.id === 'pw' || opts.club.id === 'sw'
      ? 'chip'
      : 'iron';
    audioEngine.playSfx(sfx, state.settings, { priority: 'high' });
  } else if (!state.playMode.active && state.balls.length < 4) {
    const simSpd = Math.max(1, Number(state.settings.simSpeed) || 1);
    const sfx = isPutt
      ? 'putt'
      : startTile?.terrain === 'sand'
      ? 'swing_sand'
      : opts.club.id === 'driver' || opts.club.id === '3wood'
      ? 'drive'
      : opts.club.id === 'pw' || opts.club.id === 'sw'
      ? 'chip'
      : 'iron';
    audioEngine.playSfx(sfx, state.settings, {
      volumeScale: 0.28,
      priority: 'low',
      cooldownMs: 650 * simSpd,
    });
  }

  if (startTile && (startTile.terrain === 'fairway' || startTile.terrain === 'green')) {
    startTile.wear = Math.min(1, startTile.wear + 0.04);
  }
  if (startTile && !isPutt) {
    if (startTile.terrain === 'sand') {
      vfxEngine.spawnSandSplash(opts.startX, opts.startY);
    } else if (startTile.terrain !== 'water') {
      vfxEngine.spawnDivot(opts.startX, opts.startY, 0.04);
    }
  }

  const ball: GolfBall = {
    id: `ball_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    ownerId: opts.ownerId,
    isPlayerBall: opts.isPlayerBall,
    startX: opts.startX,
    startY: opts.startY,
    x: opts.startX,
    y: opts.startY,
    z: isPutt ? 0 : 0.05,
    vx,
    vy,
    vz,
    spinCurve: phys.signedBow,
    curveAx,
    curveAy,
    shotShape: opts.shotShape,
    backspin: phys.backspin,
    phase: isPutt ? 'rolling' : 'flight',
    trail: [{ x: opts.startX, y: opts.startY, z: 0.05 }],
    holeId: opts.holeId,
  };
  state.balls.push(ball);
  return ball;
}

export function stepSimulation(state: GameState, rawDt: number): void {
  const simSteps = state.playMode.active ? 1 : Math.min(3, Math.max(1, Number(state.settings.simSpeed) || 1));
  if (state.settings.simSpeed === 0 && !state.playMode.active) return;

  const dt = Math.min(0.05, rawDt);
  for (let i = 0; i < simSteps; i++) {
    stepBalls(state, dt);
    if (!state.playMode.active) {
      stepDayAndEconomy(state, dt);
      stepStaff(state, dt);
      stepGolfers(state, dt);
    }
  }
}

function stepBalls(state: GameState, dt: number): void {
  const gravity = 9.2;

  for (const b of state.balls) {
    if (b.phase === 'stopped' || b.phase === 'water' || b.phase === 'holed') continue;

    const hole = state.holes.find((h) => h.id === b.holeId);

    if (b.phase === 'flight') {
      const windPush = state.windSpeed * 0.022;
      b.vx += Math.cos(state.windAngle) * windPush * dt;
      b.vy += Math.sin(state.windAngle) * windPush * dt;

      if (b.curveAx || b.curveAy) {
        b.vx += (b.curveAx || 0) * dt;
        b.vy += (b.curveAy || 0) * dt;
      } else if (Math.abs(b.spinCurve) > 0.01) {
        const spd = Math.hypot(b.vx, b.vy) || 1;
        const perpX = -b.vy / spd;
        const perpY = b.vx / spd;
        b.vx += perpX * b.spinCurve * 0.9 * dt;
        b.vy += perpY * b.spinCurve * 0.9 * dt;
      }

      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      b.vz -= gravity * dt;

      const last = b.trail[b.trail.length - 1];
      if (!last || Math.hypot(b.x - last.x, b.y - last.y) > 0.22) {
        b.trail.push({ x: b.x, y: b.y, z: Math.max(0, b.z) });
        if (b.trail.length > 36) b.trail.shift();
      }

      const curTile = getTile(state, b.x, b.y);
      if (curTile && Math.hypot(b.x - b.startX, b.y - b.startY) > 1.1) {
        const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (curTile.buildingId && b.z < 2.4 && nowMs - (b.lastWallHitAt ?? -1e9) > 120) {
          b.lastWallHitAt = nowMs;
          b.x -= b.vx * dt;
          b.y -= b.vy * dt;
          b.vx *= -0.35;
          b.vy *= -0.35;
          b.vz = Math.min(b.vz, 0.4);
          if (b.isPlayerBall && nowMs - (b.lastCollisionSfxAt ?? -1e9) > 200) {
            b.lastCollisionSfxAt = nowMs;
            audioEngine.playSfx('ball_building', state.settings);
          }
        } else if (curTile.prop !== 'none' && nowMs - (b.lastWallHitAt ?? -1e9) > 120) {
          const obsH = PROP_INFO[curTile.prop].obstacleHeight;
          if (obsH > 0 && b.z < obsH * 0.85) {
            b.lastWallHitAt = nowMs;
            b.x -= b.vx * dt;
            b.y -= b.vy * dt;
            b.vx *= -0.22;
            b.vy *= -0.22;
            b.vz = Math.min(b.vz, 0.5);
            if (b.isPlayerBall && nowMs - (b.lastCollisionSfxAt ?? -1e9) > 200) {
              b.lastCollisionSfxAt = nowMs;
              const isStone =
                curTile.prop === 'stone_wall' ||
                curTile.prop === 'statue' ||
                curTile.prop === 'fountain' ||
                curTile.prop === 'ruins' ||
                curTile.prop === 'lighthouse';
              audioEngine.playSfx(isStone ? 'ball_stone' : 'ball_tree', state.settings);
            }
          }
        }
      }

      if (b.z <= 0) {
        b.z = 0;
        let landTile = getTile(state, b.x, b.y);
        if (!landTile) {
          b.oob = true;
          if (b.isPlayerBall) audioEngine.playSfx('penalty_oob', state.settings);
          const cx = Math.max(1, Math.min(state.mapWidth - 2, b.x));
          const cy = Math.max(1, Math.min(state.mapHeight - 2, b.y));
          const clampedTile = getTile(state, cx, cy);
          if (!clampedTile || !isTileWalkable(state, clampedTile.x, clampedTile.y) || clampedTile.buildingId) {
            const safe = findNearestDryTile(state, cx, cy);
            b.x = safe.x;
            b.y = safe.y;
          } else {
            b.x = cx;
            b.y = cy;
          }
          b.phase = 'stopped';
          continue;
        }
        if (landTile.buildingId) {
          const safe = findNearestDryTile(state, b.x, b.y);
          b.x = safe.x;
          b.y = safe.y;
          landTile = getTile(state, b.x, b.y) ?? landTile;
        }
        if (landTile.terrain === 'water' && !landTile.prop.startsWith('bridge')) {
          b.phase = 'water';
          vfxEngine.spawnWaterSplash(b.x, b.y);
          if (b.isPlayerBall) audioEngine.playSfx('drop_water', state.settings);
          else if (!state.playMode.active) audioEngine.playSfx('drop_water', state.settings, { volumeScale: 0.25, priority: 'low', cooldownMs: 1100 });
          continue;
        }

        const tinfo = TERRAIN_INFO[landTile.terrain];
        if (landTile.terrain === 'sand') {
          vfxEngine.spawnSandSplash(b.x, b.y);
        }
        if (b.isPlayerBall) {
          const dropKey = landTile.prop.startsWith('bridge') || landTile.terrain === 'path' || landTile.terrain === 'rock' || landTile.terrain === 'retaining_wall'
            ? 'drop_hard'
            : landTile.terrain === 'sand'
            ? 'drop_sand'
            : landTile.terrain === 'green'
            ? 'drop_green'
            : 'drop_fairway';
          audioEngine.playSfx(dropKey, state.settings);
        }

        const spd = Math.hypot(b.vx, b.vy);
        const bite = Math.min(0.9, (b.backspin || 0) * 1.35);
        if (spd > 0.05 && bite > 0.08) {
          const nx = b.vx / spd;
          const ny = b.vy / spd;
          const keep = spd * (1 - bite);
          const pullBack = Math.max(0, bite - 0.55) * spd * 1.5;
          b.vx = nx * (keep - pullBack);
          b.vy = ny * (keep - pullBack);
        }

        const shapeRollMult =
          b.shotShape === 'fade_r'
            ? 1.28
            : b.shotShape === 'fade_l'
            ? 0.52
            : b.shotShape === 'punch'
            ? 1.5
            : b.shotShape === 'loft'
            ? 0.32
            : 1.0;
        const damp = Math.max(
          0.14,
          Math.min(1.08, tinfo.rollFriction * Math.max(0.25, 1 - (b.backspin || 0) * 0.55) * 0.96 * shapeRollMult)
        );
        const landElevOrSelf = (nb: Tile | null) => (nb && nb.terrain !== 'water' ? nb.elevation : landTile.elevation);
        const lE = getTile(state, landTile.x + 1, landTile.y);
        const lW = getTile(state, landTile.x - 1, landTile.y);
        const lS = getTile(state, landTile.x, landTile.y + 1);
        const lN = getTile(state, landTile.x, landTile.y - 1);
        const landSlopeX = landElevOrSelf(lW) - landElevOrSelf(lE);
        const landSlopeY = landElevOrSelf(lN) - landElevOrSelf(lS);
        const kick = landTile.terrain === 'sand' ? 0.12 : landTile.terrain === 'green' ? 0.30 : 0.42;
        b.vx = b.vx * damp + landSlopeX * kick;
        b.vy = b.vy * damp + landSlopeY * kick;
        b.vz = 0;
        b.rollTime = 0;
        b.phase = 'rolling';
      }
    } else if (b.phase === 'rolling') {
      b.rollTime = (b.rollTime || 0) + dt;
      const tile = getTile(state, b.x, b.y);
      if (!tile) {
        b.oob = true;
        if (b.isPlayerBall) audioEngine.playSfx('penalty_oob', state.settings);
        const cx = Math.max(1, Math.min(state.mapWidth - 2, b.x));
        const cy = Math.max(1, Math.min(state.mapHeight - 2, b.y));
        const clampedTile = getTile(state, cx, cy);
        if (!clampedTile || !isTileWalkable(state, clampedTile.x, clampedTile.y) || clampedTile.buildingId) {
          const safe = findNearestDryTile(state, cx, cy);
          b.x = safe.x;
          b.y = safe.y;
        } else {
          b.x = cx;
          b.y = cy;
        }
        b.phase = 'stopped';
        continue;
      }
      if (tile.buildingId) {
        const safe = findNearestDryTile(state, b.x, b.y);
        b.x = safe.x;
        b.y = safe.y;
        b.vx = 0;
        b.vy = 0;
        b.phase = 'stopped';
        continue;
      }
      if (tile.terrain === 'water' && !tile.prop.startsWith('bridge')) {
        b.phase = 'water';
        vfxEngine.spawnWaterSplash(b.x, b.y);
        if (b.isPlayerBall) audioEngine.playSfx('drop_water', state.settings);
        continue;
      }

      const rollElevOrSelf = (nb: Tile | null) => (nb && nb.terrain !== 'water' ? nb.elevation : tile.elevation);
      const tE = getTile(state, tile.x + 1, tile.y);
      const tW = getTile(state, tile.x - 1, tile.y);
      const tS = getTile(state, tile.x, tile.y + 1);
      const tN = getTile(state, tile.x, tile.y - 1);
      const slopeStrength =
        tile.terrain === 'green'
          ? 0.78
          : tile.terrain === 'fairway' || tile.terrain === 'tee' || tile.terrain === 'path'
          ? 0.72
          : tile.terrain === 'sand'
          ? 0.22
          : 0.45;
      const slopeX = (rollElevOrSelf(tW) - rollElevOrSelf(tE)) * slopeStrength;
      const slopeY = (rollElevOrSelf(tN) - rollElevOrSelf(tS)) * slopeStrength;
      b.vx += slopeX * dt;
      b.vy += slopeY * dt;

      const prevX = b.x;
      const prevY = b.y;
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      const tinfo = TERRAIN_INFO[tile.terrain];
      const drag =
        (tile.terrain === 'green' ? 1.85 : tile.terrain === 'sand' ? 6.5 : 3.2 / Math.max(0.4, tinfo.rollFriction)) *
        (1 + (b.backspin || 0) * 1.25);
      const factor = Math.max(0, 1 - drag * dt);
      b.backspin = Math.max(0, (b.backspin || 0) - dt * 0.8);
      b.vx *= factor;
      b.vy *= factor;

      if (hole) {
        const segDx = b.x - prevX;
        const segDy = b.y - prevY;
        const segLenSq = segDx * segDx + segDy * segDy;
        const tSeg =
          segLenSq > 1e-8
            ? Math.max(0, Math.min(1, ((hole.flagX - prevX) * segDx + (hole.flagY - prevY) * segDy) / segLenSq))
            : 0;
        const distPin = Math.hypot(prevX + segDx * tSeg - hole.flagX, prevY + segDy * tSeg - hole.flagY);
        const speed = Math.hypot(b.vx, b.vy);
        const puttSkill = b.isPlayerBall ? scaleSkillWithSoftCap(state.playerProfile.skills.putting) : 3;
        const capRad = 0.08 + puttSkill * 0.004;
        const capSpd = 0.8 + puttSkill * 0.01;
        if (distPin < capRad && speed < capSpd) {
          b.x = hole.flagX;
          b.y = hole.flagY;
          b.vx = 0;
          b.vy = 0;
          b.phase = 'holed';
          vfxEngine.spawnHoleCelebration(hole.flagX, hole.flagY, b.isPlayerBall);
          if (b.isPlayerBall) audioEngine.playSfx('ball_in_hole', state.settings, { priority: 'high' });
          else if (!state.playMode.active) audioEngine.playSfx('ball_in_hole', state.settings, { volumeScale: 0.25, priority: 'low', cooldownMs: 1200 });
          continue;
        }
      }

      const slopeMag = Math.hypot(slopeX, slopeY);
      const restSlopeCap = tile.terrain === 'green' ? 0.85 : 1.15;
      const curSpd = Math.hypot(b.vx, b.vy);
      if ((curSpd < 0.14 && (slopeMag < restSlopeCap || b.trail.length > 26 || (b.rollTime || 0) > 4.5)) || (b.rollTime || 0) > 6.5) {
        b.vx = 0;
        b.vy = 0;
        b.phase = 'stopped';
        const stopTile = getTile(state, b.x, b.y);
        if (stopTile?.buildingId) {
          const safe = findNearestDryTile(state, b.x, b.y);
          b.x = safe.x;
          b.y = safe.y;
        } else if (stopTile && stopTile.prop === 'ob_stake') {
          b.oob = true;
          vfxEngine.spawnFloatingText(b.x, b.y, 'OB Stake!', '#ff7675');
          if (b.isPlayerBall) audioEngine.playSfx('penalty_oob', state.settings);
        }
      }
    }
  }

  state.balls = state.balls.filter(
    (b) =>
      b.isPlayerBall ||
      b.phase === 'flight' ||
      b.phase === 'rolling' ||
      b.phase === 'stopped' ||
      b.phase === 'water' ||
      b.phase === 'holed'
  );
}

function stepDayAndEconomy(state: GameState, dt: number): void {
  state.economy.timeOfDay += dt / 110;

  if (
    state.windSpeed > 0 &&
    !state.balls.some((b) => b.isPlayerBall && (b.phase === 'flight' || b.phase === 'rolling'))
  ) {
    windShiftAccum += dt;
    if (windShiftAccum >= 14) {
      windShiftAccum = 0;
      state.windAngle = (state.windAngle + (Math.random() - 0.5) * 0.34 + Math.PI * 2) % (Math.PI * 2);
      if (Math.random() < 0.45) {
        const baseWind = state.theme === 'links' ? 9 : state.theme === 'tropical' ? 7 : 4;
        const bias = state.windSpeed > baseWind + 2 ? -0.35 : state.windSpeed < baseWind - 2 ? 0.35 : 0;
        const delta = Math.random() < 0.5 + bias ? 1 : -1;
        state.windSpeed = Math.max(1, Math.min(18, state.windSpeed + delta));
      }
    }
  }

  if (state.holes.length > 0 && state.economy.timeOfDay < 0.85) {
    const cap = getMaxGolferCapacity(state);
    const fairFee = 35 + state.economy.courseRating * 26 + state.holes.length * 4;
    const priceRatio = fairFee / Math.max(20, state.economy.greensFee);
    const demand = Math.max(0.15, Math.min(2.2, priceRatio * (0.6 + state.economy.courseRating * 0.25)));

    spawnAccumulator += dt * demand;
    const extraClubhouses = Math.max(0, state.buildings.filter((b) => b.type === 'clubhouse').length - 1);
    const spawnInterval = Math.max(4.0, 12.5 - state.economy.courseRating * 1.3 - extraClubhouses * 0.9);
    const hole1Queue = state.golfers.filter((g) => g.currentHoleIndex === 0 && g.strokesOnHole === 0).length;
    if (spawnAccumulator >= spawnInterval && state.golfers.length < cap && hole1Queue < 2 + Math.min(2, extraClubhouses)) {
      spawnAccumulator = 0;
      spawnGolfer(state);
    }
  }

  if (state.economy.timeOfDay >= 1.0) {
    state.economy.timeOfDay = 0.04;
    const { buildingUpkeep, staffWages, turfUpkeep } = getDailyUpkeepBreakdown(state);
    const totalUpkeep = buildingUpkeep + turfUpkeep;

    let passiveBuildingIncome = 0;
    for (const b of state.buildings) {
      const lv = b.level || 1;
      if (b.type === 'country_home') passiveBuildingIncome += Math.round(140 * (1 + (lv - 1) * 0.25));
      else if (b.type === 'hotel') passiveBuildingIncome += Math.round(160 * (1 + (lv - 1) * 0.3));
      else if (b.type === 'casino') passiveBuildingIncome += Math.round(210 * (1 + (lv - 1) * 0.35));
      else if (b.type === 'marina') passiveBuildingIncome += Math.round(130 * (1 + (lv - 1) * 0.28));
      else if (b.type === 'castle') passiveBuildingIncome += Math.round(180 * (1 + (lv - 1) * 0.3));
      else if (b.type === 'driving_range') passiveBuildingIncome += Math.round(85 * (1 + (lv - 1) * 0.25));
      else if (b.type === 'halfway_house') passiveBuildingIncome += Math.round(65 * (1 + (lv - 1) * 0.25));
      else if (b.type === 'practice_green') passiveBuildingIncome += Math.round(75 * (1 + (lv - 1) * 0.25));
      else if (b.type === 'tennis_court') passiveBuildingIncome += Math.round(110 * (1 + (lv - 1) * 0.28));
      else if (b.type === 'pool_spa') passiveBuildingIncome += Math.round(165 * (1 + (lv - 1) * 0.3));
      else if (b.type === 'helipad') passiveBuildingIncome += Math.round(260 * (1 + (lv - 1) * 0.35));
    }
    const amenityTotal = state.economy.todayAmenityIncome + passiveBuildingIncome;
    const todayPrize = Math.round(state.economy.todayTournamentPrize || 0);
    const net = state.economy.todayGreensFees + amenityTotal + todayPrize - totalUpkeep - staffWages;
    state.economy.cash += passiveBuildingIncome - totalUpkeep - staffWages;

    state.economy.ledger.unshift({
      day: state.economy.day,
      greensFees: state.economy.todayGreensFees,
      amenityIncome: amenityTotal,
      tournamentPrize: todayPrize,
      upkeep: totalUpkeep,
      staffWages,
      net,
      golfersServed: state.economy.todayGolfers,
    });
    if (state.economy.ledger.length > 30) state.economy.ledger.length = 30;

    addNews(
      state,
      `Day ${state.economy.day} closed: ${state.economy.todayGolfers} golfers, Net ${net >= 0 ? '+' : '-'}$${Math.abs(net).toLocaleString()}.`,
      net >= 0 ? 'money' : 'warn'
    );
    audioEngine.playSfx(net >= 0 ? 'day_profit' : 'day_loss', state.settings, {
      volumeScale: 0.45,
      priority: 'low',
    });

    state.economy.day++;
    state.economy.todayGreensFees = 0;
    state.economy.todayAmenityIncome = 0;
    state.economy.todayTournamentPrize = 0;
    state.economy.todayGolfers = 0;
    for (const h of state.holes) {
      h.playsToday = 0;
      h.totalStrokes = 0;
    }

    state.windAngle = (state.windAngle + (Math.random() - 0.5) * 1.2 + Math.PI * 2) % (Math.PI * 2);
    const baseWind = state.theme === 'links' ? 9 : state.theme === 'tropical' ? 7 : 4;
    state.windSpeed = Math.round(Math.max(1, Math.min(18, baseWind + (Math.random() - 0.3) * 8)));
  }
}

function spawnGolfer(state: GameState): void {
  const helipads = state.buildings.filter((b) => b.type === 'helipad').length;
  const vipPool = helipads > 0 ? GOLFER_ROSTER.filter((r) => r.personality === 'Wealthy' || r.personality === 'Celebrity' || r.personality === 'Pro') : [];
  const useVip = vipPool.length > 0 && Math.random() < Math.min(0.65, 0.32 + helipads * 0.14);
  const tmpl = (useVip ? vipPool : GOLFER_ROSTER)[Math.floor(Math.random() * (useVip ? vipPool : GOLFER_ROSTER).length)];
  const ch = state.buildings.find((b) => b.type === 'clubhouse');
  const startX = ch ? ch.x + ch.size * 0.5 : state.holes[0].teeX;
  const startY = ch ? ch.y + ch.size * 0.5 : state.holes[0].teeY;

  const cartBarns = state.buildings.filter((b) => b.type === 'cart_garage');
  const cartChance = cartBarns.length > 0 ? Math.min(0.95, 0.65 + (cartBarns.length - 1) * 0.12) : 0;
  const rentsCart = cartBarns.length > 0 && Math.random() < cartChance;
  const avgCartLv =
    cartBarns.length > 0 ? cartBarns.reduce((a, b) => a + (b.level || 1), 0) / cartBarns.length : 1;

  const fee = state.economy.greensFee;
  const cartFee = rentsCart ? Math.round(25 + (avgCartLv - 1) * 6 + Math.min(20, (cartBarns.length - 1) * 5)) : 0;
  state.economy.cash += fee + cartFee;
  state.economy.todayGreensFees += fee;
  state.economy.todayAmenityIncome += cartFee;
  state.economy.todayGolfers++;
  vfxEngine.spawnFloatingText(startX, startY, `+$${fee + cartFee}`, '#82f09e');

  const fairFee = 35 + state.economy.courseRating * 26 + state.holes.length * 4;
  const startMood = fee > fairFee * 1.25 ? 58 : 82;

  const skins = ['#f3c7a2', '#e0a97c', '#c78c5d', '#f7d5b5'];
  const golfer: Golfer = {
    id: `glf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    name: tmpl.name,
    gender: tmpl.gender,
    personality: tmpl.personality,
    shirtColor: tmpl.shirt,
    pantsColor: tmpl.pants,
    skinColor: skins[Math.floor(Math.random() * skins.length)],
    hatColor: tmpl.hat,
    skill: tmpl.skill,
    power: tmpl.power,
    x: startX,
    y: startY,
    ballX: state.holes[0].teeX + 0.5,
    ballY: state.holes[0].teeY + 0.5,
    hasCart: rentsCart,
    state: 'walking_to_tee',
    stateTimer: 0,
    currentHoleIndex: 0,
    strokesOnHole: 0,
    totalStrokes: 0,
    totalParPlayed: 0,
    mood: startMood,
    energy: 95,
    hunger: 15,
    fun: 72,
    moneySpent: fee + cartFee,
    animPhase: Math.random() * 6,
    facing: 0,
    bubble:
      fee > fairFee * 1.25
        ? { icon: 'money', text: 'Pricey!', ttl: 3.5 }
        : { icon: 'happy', text: rentsCart ? 'Cart ready!' : 'Tee time!', ttl: 3.0 },
    targetAmenityId: null,
  };

  state.golfers.push(golfer);
}

export function isTileWalkable(state: GameState, tx: number, ty: number): boolean {
  const t = getTile(state, tx, ty);
  return Boolean(t && (t.terrain !== 'water' || t.prop.startsWith('bridge')));
}

function segmentCrossesWater(state: GameState, x0: number, y0: number, x1: number, y1: number): boolean {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(2, Math.ceil(dist * 2.5));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const tx = Math.floor(x0 + (x1 - x0) * t);
    const ty = Math.floor(y0 + (y1 - y0) * t);
    if (!isTileWalkable(state, tx, ty)) return true;
  }
  return false;
}

export function findNearestDryTile(state: GameState, gx: number, gy: number): { x: number; y: number } {
  const sx = Math.max(0, Math.min(state.mapWidth - 1, Math.floor(gx)));
  const sy = Math.max(0, Math.min(state.mapHeight - 1, Math.floor(gy)));
  const isCleanDrop = (x: number, y: number): boolean => {
    const t = getTile(state, x, y);
    return Boolean(t && isTileWalkable(state, x, y) && !t.buildingId);
  };
  if (isCleanDrop(sx, sy)) return { x: sx + 0.5, y: sy + 0.5 };
  for (let r = 1; r <= 8; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (isCleanDrop(sx + dx, sy + dy)) {
          return { x: sx + dx + 0.5, y: sy + dy + 0.5 };
        }
      }
    }
  }
  for (let r = 1; r <= 6; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (isTileWalkable(state, sx + dx, sy + dy)) {
          return { x: sx + dx + 0.5, y: sy + dy + 0.5 };
        }
      }
    }
  }
  return { x: gx, y: gy };
}

function findWalkablePath(
  state: GameState,
  startX: number,
  startY: number,
  goalX: number,
  goalY: number
): Array<{ x: number; y: number }> {
  const W = state.mapWidth;
  const H = state.mapHeight;
  const sx = Math.max(0, Math.min(W - 1, Math.floor(startX)));
  const sy = Math.max(0, Math.min(H - 1, Math.floor(startY)));
  const gx = Math.max(0, Math.min(W - 1, Math.floor(goalX)));
  const gy = Math.max(0, Math.min(H - 1, Math.floor(goalY)));

  if (!segmentCrossesWater(state, startX, startY, goalX, goalY)) {
    return [{ x: goalX, y: goalY }];
  }

  const total = W * H;
  const visited = new Uint8Array(total);
  const parent = new Int32Array(total).fill(-1);
  const startIdx = sy * W + sx;
  const goalIdx = gy * W + gx;

  const queue: number[] = [startIdx];
  visited[startIdx] = 1;
  let head = 0;
  let found = false;

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];

  while (head < queue.length) {
    const cur = queue[head++];
    if (cur === goalIdx) {
      found = true;
      break;
    }
    const cx = cur % W;
    const cy = Math.floor(cur / W);

    for (const [dx, dy] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const nIdx = ny * W + nx;
      if (visited[nIdx]) continue;
      if (!isTileWalkable(state, nx, ny) && nIdx !== goalIdx) continue;
      if (dx !== 0 && dy !== 0) {
        if (!isTileWalkable(state, cx + dx, cy) || !isTileWalkable(state, cx, cy + dy)) continue;
      }
      visited[nIdx] = 1;
      parent[nIdx] = cur;
      queue.push(nIdx);
    }
  }

  if (!found) {
    return [];
  }

  const path: Array<{ x: number; y: number }> = [];
  let cur = goalIdx;
  while (cur !== -1 && cur !== startIdx) {
    const px = (cur % W) + 0.5;
    const py = Math.floor(cur / W) + 0.5;
    path.push({ x: px, y: py });
    cur = parent[cur];
  }
  path.reverse();
  if (path.length > 0) {
    path[path.length - 1] = { x: goalX, y: goalY };
  } else {
    path.push({ x: goalX, y: goalY });
  }
  return path;
}

interface TacticalShotPlan {
  club: ClubDef;
  targetX: number;
  targetY: number;
  shotShape: ShotShape;
  powerFactor: number;
  callout?: { icon: 'happy' | 'beauty' | 'birdie'; text: string };
}

function evalLandingSurfaceScore(state: GameState, wx: number, wy: number, wantGreen: boolean): number {
  const t = getTile(state, Math.floor(wx), Math.floor(wy));
  if (!t || !t.owned) return -140;
  if (t.buildingId) return -150;
  if (t.terrain === 'water' && !t.prop.startsWith('bridge')) return -180;
  let score = 0;
  switch (t.terrain) {
    case 'green':
      score = wantGreen ? 95 : 50;
      break;
    case 'fairway':
      score = 62;
      break;
    case 'tee':
      score = 35;
      break;
    case 'rough':
      score = 12;
      break;
    case 'flower':
      score = -18;
      break;
    case 'path':
      score = -22;
      break;
    case 'deep_rough':
      score = -38;
      break;
    case 'sand':
      score = -48;
      break;
    case 'rock':
      score = -70;
      break;
    default:
      score = 0;
  }
  if (t.prop !== 'none' && PROP_INFO[t.prop].obstacleHeight > 0) {
    score -= 42;
  }
  return score;
}

function evaluateFlightObstaclePenalty(
  state: GameState,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  club: ClubDef,
  shape: ShotShape
): { penalty: number; blockedEarly: boolean } {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.8 || club.isPutter) return { penalty: 0, blockedEarly: false };

  const phys = computeShotCurvePhysics({
    startX: x0,
    startY: y0,
    targetX: x1,
    targetY: y1,
    club,
    shotShape: shape,
  });
  const carryEnd = Math.max(0.8, phys.carryDist);

  let penalty = 0;
  let blockedEarly = false;
  const steps = Math.max(8, Math.ceil(carryEnd * 2.2));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const lat = 4 * t * (1 - t) * phys.signedBow;
    const wx = x0 + phys.ux * (carryEnd * t) + phys.rx * lat;
    const wy = y0 + phys.uy * (carryEnd * t) + phys.ry * lat;
    const wz = 4 * t * (1 - t) * phys.peakZ;

    const tile = getTile(state, Math.floor(wx), Math.floor(wy));
    if (!tile) continue;
    if (tile.buildingId && wz < 2.6) {
      penalty += 95;
      if (t < 0.45) blockedEarly = true;
    } else if (tile.prop !== 'none') {
      const obsH = PROP_INFO[tile.prop].obstacleHeight;
      if (obsH > 0 && wz < obsH * 0.88 && t * dist > 1.0) {
        penalty += t < 0.45 ? 70 : 40;
        if (t < 0.4) blockedEarly = true;
      }
    }
  }
  return { penalty, blockedEarly };
}

function chooseIntelligentGolfShot(state: GameState, g: Golfer, hole: Hole): TacticalShotPlan {
  const startX = g.ballX;
  const startY = g.ballY;
  const pinX = hole.flagX;
  const pinY = hole.flagY;
  const distPin = Math.hypot(pinX - startX, pinY - startY);
  const startTile = getTile(state, Math.floor(startX), Math.floor(startY));
  const onGreen = startTile?.terrain === 'green';
  const inSand = startTile?.terrain === 'sand';
  const rawLie = startTile ? TERRAIN_INFO[startTile.terrain].liePenalty || 0.75 : 1.0;

  if (
    onGreen ||
    (distPin < 1.35 &&
      !inSand &&
      startTile?.terrain !== 'marsh' &&
      startTile?.terrain !== 'deep_rough' &&
      !segmentCrossesWater(state, startX, startY, pinX, pinY))
  ) {
    const putter = CLUBS[CLUBS.length - 1];
    const midX = (startX + pinX) * 0.5;
    const midY = (startY + pinY) * 0.5;
    const mt = getTile(state, Math.floor(midX), Math.floor(midY));
    let aimX = pinX;
    let aimY = pinY;
    if (mt) {
      const tE = getTile(state, mt.x + 1, mt.y);
      const tW = getTile(state, mt.x - 1, mt.y);
      const tS = getTile(state, mt.x, mt.y + 1);
      const tN = getTile(state, mt.x, mt.y - 1);
      const slopeX = ((tW?.elevation ?? mt.elevation) - (tE?.elevation ?? mt.elevation)) * 0.28;
      const slopeY = ((tN?.elevation ?? mt.elevation) - (tS?.elevation ?? mt.elevation)) * 0.28;
      const breakRead = (0.3 + g.skill * 0.65) * Math.min(0.45, distPin * 0.16);
      aimX -= slopeX * breakRead;
      aimY -= slopeY * breakRead;
    }
    return {
      club: putter,
      targetX: aimX,
      targetY: aimY,
      shotShape: 'normal',
      powerFactor: 0.96 + (Math.random() - 0.5) * 0.08 * (1.15 - g.skill),
    };
  }

  const aggression =
    g.personality === 'Pro'
      ? 0.9
      : g.personality === 'Celebrity'
      ? 0.82
      : g.personality === 'Architect' || g.personality === 'Critic'
      ? 0.62
      : g.personality === 'Wealthy'
      ? 0.52
      : 0.42;

  const maxReach = CLUBS[0].maxTiles * g.power * rawLie * 0.98;
  const dispersion = Math.max(0.35, (1.1 - g.skill) * 1.45);

  const candidates: Array<{ x: number; y: number; isPin: boolean; isFairway: boolean }> = [];
  if (distPin <= maxReach * 1.04) {
    candidates.push({ x: pinX, y: pinY, isPin: true, isFairway: false });
  }

  const minX = Math.max(1, Math.floor(Math.min(startX, pinX) - 6));
  const maxX = Math.min(state.mapWidth - 2, Math.ceil(Math.max(startX, pinX) + 6));
  const minY = Math.max(1, Math.floor(Math.min(startY, pinY) - 6));
  const maxY = Math.min(state.mapHeight - 2, Math.ceil(Math.max(startY, pinY) + 6));

  for (let ty = minY; ty <= maxY; ty++) {
    for (let tx = minX; tx <= maxX; tx++) {
      const t = getTile(state, tx, ty);
      if (!t || !t.owned || t.buildingId) continue;
      if (t.terrain !== 'fairway' && t.terrain !== 'green') continue;
      if (t.prop !== 'none') continue;

      const cx = tx + 0.5;
      const cy = ty + 0.5;
      const dFromBall = Math.hypot(cx - startX, cy - startY);
      if (dFromBall < 1.5 || dFromBall > maxReach * 1.02) continue;

      const dToPin = Math.hypot(pinX - cx, pinY - cy);
      const inTrouble = inSand || startTile?.terrain === 'deep_rough' || startTile?.terrain === 'rough';
      if (dToPin >= distPin - 0.8 && !(inTrouble && dToPin <= distPin + 1.5)) continue;

      candidates.push({ x: cx, y: cy, isPin: false, isFairway: t.terrain === 'fairway' });
    }
  }

  if (candidates.length === 0) {
    const stepD = Math.min(distPin, maxReach * 0.92);
    const a = Math.atan2(pinY - startY, pinX - startX);
    candidates.push({
      x: startX + Math.cos(a) * stepD,
      y: startY + Math.sin(a) * stepD,
      isPin: stepD >= distPin - 0.5,
      isFairway: false,
    });
  }

  const scoredQuick = candidates.map((c) => {
    const dToPin = Math.hypot(pinX - c.x, pinY - c.y);
    const dFromBall = Math.hypot(c.x - startX, c.y - startY);
    const wantGreen = dToPin < 1.6;

    let safety = evalLandingSurfaceScore(state, c.x, c.y, wantGreen) * 0.45;
    const r = dispersion * (0.45 + dFromBall * 0.06);
    for (const [ox, oy] of [
      [r, 0],
      [-r, 0],
      [0, r],
      [0, -r],
    ] as const) {
      safety += evalLandingSurfaceScore(state, c.x + ox, c.y + oy, wantGreen) * 0.1375;
    }

    const progress = (distPin - dToPin) * 14.5;
    const pinBonus = c.isPin ? 38 * aggression : 0;
    const fairwayBonus = c.isFairway ? 26 : 0;
    const approachBonus = !c.isPin && dToPin >= 2.5 && dToPin <= 6.5 ? 10 : 0;

    return { c, quickScore: progress + safety + pinBonus + fairwayBonus + approachBonus, dFromBall, dToPin };
  });

  scoredQuick.sort((a, b) => b.quickScore - a.quickScore);
  const topCandidates = scoredQuick.slice(0, 14);

  let bestPlan: TacticalShotPlan | null = null;
  let bestTotal = -1e9;
  const shapesToTry: ShotShape[] = ['normal', 'fade_l', 'fade_r', 'loft', 'punch'];

  for (const item of topCandidates) {
    const { c, quickScore, dFromBall, dToPin } = item;
    const neededClubDist = dFromBall / Math.max(0.55, g.power * rawLie);
    const clubIdx = pickBestClub(neededClubDist, false, inSand);
    const club = CLUBS[clubIdx];

    let nextShotClear = 0;
    if (!c.isPin && dToPin > 1.2) {
      const appClub = CLUBS[pickBestClub(dToPin, false, false)];
      const appObs = evaluateFlightObstaclePenalty(state, c.x, c.y, pinX, pinY, appClub, 'normal');
      nextShotClear = appObs.penalty === 0 ? 18 : -appObs.penalty * 0.25;
    }

    const normalObs = evaluateFlightObstaclePenalty(state, startX, startY, c.x, c.y, club, 'normal');

    for (const shape of shapesToTry) {
      const shapePref = shape === 'normal' ? 8 : shape === 'loft' || shape === 'punch' ? 0 : -12 + g.skill * 4;
      const obs =
        shape === 'normal'
          ? normalObs
          : evaluateFlightObstaclePenalty(state, startX, startY, c.x, c.y, club, shape);

      let tacticalBonus = shapePref;
      if (shape === 'loft' && dToPin < 1.5 && dFromBall < 6.5) tacticalBonus += 12;
      if (shape === 'punch' && state.windSpeed >= 10 && dFromBall > 4) tacticalBonus += 11;
      if (shape === 'fade_l' || shape === 'fade_r') {
        if (normalObs.penalty > 0 && obs.penalty < normalObs.penalty) tacticalBonus += 14;
        else if (normalObs.penalty === 0) tacticalBonus -= 8;
      }

      const total = quickScore + nextShotClear + tacticalBonus - obs.penalty * (1.25 - aggression * 0.3);
      if (total > bestTotal) {
        bestTotal = total;

        const estFlight = Math.max(0.65, Math.min(2.4, 0.55 + dFromBall * 0.14));
        const windDrift = 0.5 * state.windSpeed * 0.022 * estFlight * estFlight;
        const windCompFactor = (0.28 + g.skill * 0.68) * (shape === 'punch' ? 0.55 : 1.0);
        const aimX = c.x - Math.cos(state.windAngle) * windDrift * windCompFactor;
        const aimY = c.y - Math.sin(state.windAngle) * windDrift * windCompFactor;

        const compClub = CLUBS[pickBestClub(Math.hypot(aimX - startX, aimY - startY) / Math.max(0.55, g.power * rawLie), false, inSand)];

        let callout: TacticalShotPlan['callout'];
        if (Math.random() < 0.26) {
          if (shape === 'fade_l') callout = { icon: 'happy', text: 'Shaping a Fade!' };
          else if (shape === 'fade_r') callout = { icon: 'happy', text: 'Drawing the ball!' };
          else if (shape === 'punch' && obs.penalty === 0) callout = { icon: 'happy', text: 'Punching low!' };
          else if (shape === 'loft' && dToPin < 1.5) callout = { icon: 'birdie', text: 'High soft approach!' };
          else if (c.isFairway && dToPin > 3.5 && distPin <= maxReach * 1.1) callout = { icon: 'beauty', text: 'Smart fairway layup' };
          else if (state.windSpeed >= 11) callout = { icon: 'happy', text: 'Playing the wind' };
        }

        const lieComp = 1 / Math.max(0.74, rawLie);
        const adx = aimX - startX;
        const ady = aimY - startY;
        const adist = Math.hypot(adx, ady) || 1;
        const maxClubReach = compClub.maxTiles * g.power * 1.04;
        const clampedDist = Math.min(maxClubReach, adist * lieComp);
        const finalTargetX = startX + (adx / adist) * clampedDist;
        const finalTargetY = startY + (ady / adist) * clampedDist;
        const powerJitter = (Math.random() - 0.5) * 0.08 * (1.12 - g.skill);

        bestPlan = {
          club: compClub,
          targetX: finalTargetX,
          targetY: finalTargetY,
          shotShape: shape,
          powerFactor: Math.max(0.92, Math.min(1.06, 1.0 + powerJitter)),
          callout,
        };
      }
    }
  }

  return (
    bestPlan ?? {
      club: CLUBS[pickBestClub(distPin, false, inSand)],
      targetX: pinX,
      targetY: pinY,
      shotShape: 'normal',
      powerFactor: 0.96,
    }
  );
}

function finishHoleForGolfer(state: GameState, g: Golfer, hole: Hole): void {
  hole.playsToday++;
  hole.totalStrokes += g.strokesOnHole;
  g.totalParPlayed += hole.ratings.par;

  const diff = g.strokesOnHole - hole.ratings.par;
  const reactCooldown = 3200 * Math.max(1, Number(state.settings.simSpeed) || 1);
  if (diff <= -2) {
    g.mood = Math.min(100, g.mood + 18);
    g.bubble = { icon: 'birdie', text: 'EAGLE!', ttl: 3.4 };
    vfxEngine.spawnFloatingText(hole.flagX, hole.flagY, 'EAGLE!', '#ffd95a');
    if (!state.playMode.active) {
      audioEngine.playSfx(g.gender === 'female' ? 'happy_f' : 'happy_m', state.settings, {
        volumeScale: 0.36,
        priority: 'low',
        cooldownMs: reactCooldown,
      });
    }
  } else if (diff === -1) {
    g.mood = Math.min(100, g.mood + 12);
    g.bubble = { icon: 'birdie', text: 'Birdie!', ttl: 3.0 };
    vfxEngine.spawnFloatingText(hole.flagX, hole.flagY, 'BIRDIE!', '#82f09e');
    if (!state.playMode.active && Math.random() < 0.35) {
      audioEngine.playSfx(g.gender === 'female' ? 'happy_f' : 'happy_m', state.settings, {
        volumeScale: 0.32,
        priority: 'low',
        cooldownMs: reactCooldown,
      });
    }
  } else if (diff === 0) {
    g.mood = Math.min(100, g.mood + 5);
    g.bubble = { icon: 'happy', text: 'Nice Par!', ttl: 2.4 };
  } else if (diff >= 2) {
    g.mood = Math.max(15, g.mood - 9);
    g.bubble = { icon: 'sad', text: 'Rough hole...', ttl: 2.6 };
    if (!state.playMode.active && Math.random() < 0.25) {
      audioEngine.playSfx(g.gender === 'female' ? 'sad_f' : 'sad_m', state.settings, {
        volumeScale: 0.3,
        priority: 'low',
        cooldownMs: reactCooldown,
      });
    }
  } else {
    g.bubble = { icon: 'happy', text: 'Bogey', ttl: 2.0 };
  }

  g.currentHoleIndex++;
  g.state = 'celebrating';
  g.stateTimer = 1.2;
}

function stepStaff(state: GameState, dt: number): void {
  for (const s of state.staff) {
    s.serviceCooldown = Math.max(0, (s.serviceCooldown || 0) - dt);
    const curT = getTile(state, Math.floor(s.x), Math.floor(s.y));
    if (curT && curT.terrain === 'water' && !curT.prop.startsWith('bridge')) {
      const dry = findNearestDryTile(state, s.x, s.y);
      s.x = dry.x;
      s.y = dry.y;
      s.waypoints = undefined;
    }

    const lv = s.level || 1;
    const hasZone = typeof s.patrolX === 'number' && typeof s.patrolY === 'number';
    const zX = s.patrolX ?? s.x;
    const zY = s.patrolY ?? s.y;
    const zR = s.patrolRadius ?? 7;
    const inZone = (x: number, y: number) => !hasZone || Math.hypot(x - zX, y - zY) <= zR;

    const pickZoneWalkable = (avoidNearSelf = false) => {
      const pool = state.tiles.filter(
        (t) =>
          t.owned &&
          (t.terrain !== 'water' || t.prop.startsWith('bridge')) &&
          !t.buildingId &&
          inZone(t.x + 0.5, t.y + 0.5) &&
          (!avoidNearSelf || Math.hypot(t.x + 0.5 - s.x, t.y + 0.5 - s.y) > 1.2)
      );
      if (pool.length > 0) return pool[Math.floor(Math.random() * pool.length)];
      if (avoidNearSelf) {
        const fallbackPool = state.tiles.filter(
          (t) =>
            t.owned &&
            (t.terrain !== 'water' || t.prop.startsWith('bridge')) &&
            !t.buildingId &&
            inZone(t.x + 0.5, t.y + 0.5)
        );
        if (fallbackPool.length > 0) return fallbackPool[Math.floor(Math.random() * fallbackPool.length)];
      }
      return null;
    };

    const pickFallbackTarget = () => {
      const zt = pickZoneWalkable(true);
      if (zt) {
        s.targetX = zt.x + 0.5;
        s.targetY = zt.y + 0.5;
      } else {
        const dry = findNearestDryTile(state, s.x + (Math.random() - 0.5) * 6, s.y + (Math.random() - 0.5) * 6);
        s.targetX = dry.x;
        s.targetY = dry.y;
      }
      s.waypoints = undefined;
    };

    if (Math.hypot(s.targetX - s.x, s.targetY - s.y) < 0.4) {
      s.waypoints = undefined;
      s.animPhase += dt * 0.6;

      if (s.role === 'groundskeeper') {
        for (let oy = -2; oy <= 2; oy++) {
          for (let ox = -2; ox <= 2; ox++) {
            const tile = getTile(state, s.x + ox, s.y + oy);
            if (tile) tile.wear = Math.max(0, tile.wear - 0.65 * (1 + (lv - 1) * 0.35));
          }
        }
        let target = state.tiles.find(
          (t) =>
            t.owned &&
            t.terrain !== 'water' &&
            !t.buildingId &&
            t.wear > 0.2 &&
            inZone(t.x + 0.5, t.y + 0.5) &&
            Math.hypot(t.x + 0.5 - s.x, t.y + 0.5 - s.y) > 0.6
        );
        if (!target) {
          const fw = state.tiles.filter(
            (t) =>
              t.owned &&
              (t.terrain === 'fairway' || t.terrain === 'green') &&
              !t.buildingId &&
              inZone(t.x + 0.5, t.y + 0.5)
          );
          target = fw.length > 0 ? fw[Math.floor(Math.random() * fw.length)] : pickZoneWalkable(true) || undefined;
        }
        if (target) {
          s.targetX = target.x + 0.5;
          s.targetY = target.y + 0.5;
        }
      } else if (s.role === 'drinkcart') {
        let serviced = false;
        if ((s.serviceCooldown || 0) <= 0) {
          const needy = state.golfers.find(
            (g) => (g.hunger > 35 || g.energy < 70) && Math.hypot(g.x - s.x, g.y - s.y) < 2.2
          );
          if (needy) {
            const rev = Math.round(14 * (1 + (lv - 1) * 0.25));
            needy.hunger = Math.max(0, needy.hunger - 55);
            needy.energy = Math.min(100, needy.energy + 35);
            needy.mood = Math.min(100, needy.mood + 10);
            needy.bubble = { icon: 'happy', text: `Refreshing! +$${rev}`, ttl: 2.5 };
            state.economy.cash += rev;
            state.economy.todayAmenityIncome += rev;
            s.serviceCooldown = 5.0;
            serviced = true;
          }
        }
        const zoneNeedy = state.golfers
          .filter(
            (g) =>
              (g.hunger > 35 || g.energy < 70) &&
              inZone(g.x, g.y) &&
              (!serviced || Math.hypot(g.x - s.x, g.y - s.y) > 2.2)
          )
          .sort((a, b) => Math.hypot(a.x - s.x, a.y - s.y) - Math.hypot(b.x - s.x, b.y - s.y));
        const zoneAny = state.golfers.filter(
          (g) => inZone(g.x, g.y) && (!serviced || Math.hypot(g.x - s.x, g.y - s.y) > 2.2)
        );
        const nextG = zoneNeedy[0] || (zoneAny.length > 0 ? zoneAny[Math.floor(Math.random() * zoneAny.length)] : null);
        if (nextG) {
          s.targetX = nextG.x;
          s.targetY = nextG.y;
        } else {
          pickFallbackTarget();
        }
      } else if (s.role === 'marshal') {
        if ((s.serviceCooldown || 0) <= 0) {
          let cheeredAny = false;
          for (const g of state.golfers) {
            if (Math.hypot(g.x - s.x, g.y - s.y) < 4 + (lv - 1) * 0.8) {
              g.mood = Math.min(100, g.mood + 4 * (1 + (lv - 1) * 0.3));
              cheeredAny = true;
            }
          }
          if (cheeredAny) s.serviceCooldown = 4.0;
        }
        const zoneHoles = state.holes.filter(
          (h) =>
            (inZone(h.teeX + 0.5, h.teeY + 0.5) || inZone(h.greenX + 0.5, h.greenY + 0.5)) &&
            Math.hypot(h.teeX + 0.5 - s.x, h.teeY + 0.5 - s.y) > 1.2
        );
        const h = zoneHoles.length > 0 ? zoneHoles[Math.floor(Math.random() * zoneHoles.length)] : null;
        if (h) {
          s.targetX = h.teeX + 0.5;
          s.targetY = h.teeY + 0.5;
        } else {
          pickFallbackTarget();
        }
      } else if (s.role === 'caddy') {
        let assistedAny = false;
        if ((s.serviceCooldown || 0) <= 0) {
          const assisted = state.golfers.find(
            (g) => Math.hypot(g.x - s.x, g.y - s.y) < 3.5 + (lv - 1) * 0.6 && g.mood < 96
          );
          if (assisted) {
            const tip = Math.round(18 * (1 + (lv - 1) * 0.25));
            assisted.skill = Math.min(0.98, assisted.skill + 0.008);
            assisted.mood = Math.min(100, assisted.mood + 8);
            assisted.bubble = { icon: 'happy', text: `Great read! +$${tip}`, ttl: 2.2 };
            state.economy.cash += tip;
            state.economy.todayAmenityIncome += tip;
            s.serviceCooldown = 5.0;
            assistedAny = true;
          }
        }
        const zoneGolfers = state.golfers.filter(
          (g) => inZone(g.x, g.y) && (!assistedAny || Math.hypot(g.x - s.x, g.y - s.y) > 2.2)
        );
        const nextG = zoneGolfers.length > 0 ? zoneGolfers[Math.floor(Math.random() * zoneGolfers.length)] : null;
        if (nextG) {
          s.targetX = nextG.x;
          s.targetY = nextG.y;
        } else {
          pickFallbackTarget();
        }
      }
    } else {
      if (!isTileWalkable(state, Math.floor(s.targetX), Math.floor(s.targetY))) {
        pickFallbackTarget();
        continue;
      }
      if ((!s.waypoints || s.waypoints.length === 0) && segmentCrossesWater(state, s.x, s.y, s.targetX, s.targetY)) {
        const p = findWalkablePath(state, s.x, s.y, s.targetX, s.targetY);
        if (p && p.length > 0) {
          s.waypoints = p;
        } else {
          pickFallbackTarget();
          continue;
        }
      }
      const nextPt = s.waypoints && s.waypoints.length > 0 ? s.waypoints[0] : { x: s.targetX, y: s.targetY };
      const dx = nextPt.x - s.x;
      const dy = nextPt.y - s.y;
      const d = Math.hypot(dx, dy);
      const spd = (s.role === 'drinkcart' ? 2.6 : 1.55) * (1 + (lv - 1) * 0.08);
      const stepPhase = dt * (spd * 1.15);
      s.animPhase += stepPhase;
      s.wheelPhase = (s.wheelPhase || 0) + stepPhase;
      if (d < 0.25 && s.waypoints && s.waypoints.length > 0) {
        s.waypoints.shift();
      } else if (d > 0.001) {
        const step = Math.min(d, spd * dt);
        const nx = s.x + (dx / d) * step;
        const ny = s.y + (dy / d) * step;
        if (isTileWalkable(state, Math.floor(nx), Math.floor(ny))) {
          s.x = nx;
          s.y = ny;
        } else {
          pickFallbackTarget();
        }
      }
    }
  }
}

function stepGolfers(state: GameState, dt: number): void {
  const ch = state.buildings.find((b) => b.type === 'clubhouse');
  const exitX = ch ? ch.x + 1 : 14;
  const exitY = ch ? ch.y + 1 : 30;

  for (let i = state.golfers.length - 1; i >= 0; i--) {
    const g = state.golfers[i];
    g.animPhase += dt;
    if (g.bubble) {
      g.bubble.ttl -= dt;
      if (g.bubble.ttl <= 0) g.bubble = null;
    }

    if (!isTileWalkable(state, Math.floor(g.x), Math.floor(g.y))) {
      const safe = findNearestDryTile(state, g.x, g.y);
      g.x = safe.x;
      g.y = safe.y;
      g.waypoints = undefined;
    }

    g.energy = Math.max(0, g.energy - dt * (g.hasCart ? 0.22 : 0.48));
    g.hunger = Math.min(100, g.hunger + dt * 0.42);
    if (g.restCooldown) g.restCooldown = Math.max(0, g.restCooldown - dt);

    const hole = state.holes[g.currentHoleIndex];
    if (!hole && g.state !== 'leaving' && g.state !== 'visiting_amenity' && g.state !== 'celebrating' && g.state !== 'resting') {
      g.state = 'leaving';
      g.waypoints = undefined;
    }

    const tryStartRestStop = (preferMood = false): boolean => {
      if ((g.restCooldown || 0) > 0) return false;
      const gx = Math.floor(g.x);
      const gy = Math.floor(g.y);
      let bestTile: (typeof state.tiles)[number] | null = null;
      let bestScore = Infinity;
      const rad = 9;
      for (let oy = -rad; oy <= rad; oy++) {
        for (let ox = -rad; ox <= rad; ox++) {
          const t = getTile(state, gx + ox, gy + oy);
          if (!t || !isTileWalkable(state, t.x, t.y)) continue;
          const isBench = t.prop === 'bench';
          const isRestScenic = t.prop === 'gazebo' || t.prop === 'fountain' || t.prop === 'statue';
          if (!isBench && (!preferMood || !isRestScenic)) continue;
          const occupied = state.golfers.some(
            (o) =>
              o.id !== g.id &&
              o.state === 'resting' &&
              o.restTargetX !== undefined &&
              Math.hypot(o.restTargetX - (t.x + 0.5), (o.restTargetY ?? 0) - (t.y + 0.5)) < 0.7
          );
          if (occupied) continue;
          const d = Math.hypot(t.x + 0.5 - g.x, t.y + 0.5 - g.y) - (isBench ? 1.8 : 0);
          if (d < bestScore) {
            bestScore = d;
            bestTile = t;
          }
        }
      }
      if (!bestTile) return false;
      g.restTargetX = bestTile.x + 0.5;
      g.restTargetY = bestTile.y + 0.5;
      g.restProp = bestTile.prop;
      g.state = 'resting';
      g.stateTimer = 0;
      g.waypoints = undefined;
      return true;
    };

    const walkToward = (tx: number, ty: number): boolean => {
      if (!g.waypoints || g.waypoints.length === 0) {
        g.waypoints = findWalkablePath(state, g.x, g.y, tx, ty);
      } else {
        const lastWp = g.waypoints[g.waypoints.length - 1];
        if (Math.hypot(lastWp.x - tx, lastWp.y - ty) > 0.6) {
          g.waypoints = findWalkablePath(state, g.x, g.y, tx, ty);
        }
      }

      if (!g.waypoints || g.waypoints.length === 0) {
        return false;
      }

      const target = g.waypoints[0];
      const dx = target.x - g.x;
      const dy = target.y - g.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.25) {
        g.x = target.x;
        g.y = target.y;
        g.waypoints.shift();
        if (g.waypoints.length === 0) {
          if (isTileWalkable(state, Math.floor(tx), Math.floor(ty))) {
            g.x = tx;
            g.y = ty;
          }
          return true;
        }
        return false;
      }

      const curTile = getTile(state, g.x, g.y);
      const tMult = curTile ? Math.max(0.55, TERRAIN_INFO[curTile.terrain as TerrainType].walkSpeed || 0.7) : 1.0;
      const baseSpeed = g.hasCart ? 3.2 : 1.75;
      const step = Math.min(dist, baseSpeed * tMult * dt);
      const vx = (dx / dist) * step;
      const vy = (dy / dist) * step;
      const nx = g.x + vx;
      const ny = g.y + vy;
      if (!isTileWalkable(state, Math.floor(nx), Math.floor(ny))) {
        g.waypoints = undefined;
        return false;
      }
      g.facing = Math.atan2(vy, vx);
      g.x = nx;
      g.y = ny;
      return false;
    };

    if (g.state === 'walking_to_tee' && hole) {
      const teeX = hole.teeX + 0.5;
      const teeY = hole.teeY + 0.5;

      let teeOccupied = false;
      let aheadInQueue = 0;
      const clearDist = hole.ratings.par <= 3 ? 99 : 7.5;
      for (let oi = 0; oi < state.golfers.length; oi++) {
        const o = state.golfers[oi];
        if (o.id === g.id || o.currentHoleIndex !== g.currentHoleIndex) continue;
        if (o.state === 'leaving' || o.state === 'visiting_amenity' || o.state === 'resting') continue;
        const distFromTee = Math.hypot(o.x - teeX, o.y - teeY);
        if (
          ((o.state === 'preparing_shot' || o.state === 'swinging' || o.state === 'watching_ball') &&
            o.strokesOnHole <= 1 &&
            distFromTee < 2.2) ||
          (o.state !== 'walking_to_tee' && o.state !== 'celebrating' && distFromTee < clearDist)
        ) {
          teeOccupied = true;
        } else if (o.state === 'walking_to_tee' && distFromTee < 3.8 && oi > i) {
          aheadInQueue++;
        }
      }

      if (!teeOccupied && aheadInQueue === 0) {
        if (g.queuedAtTee) {
          g.queuedAtTee = false;
          g.stateTimer = 0;
        }
        if (!g.hasCart && g.energy < 68 && Math.random() < dt * 0.55 && tryStartRestStop(g.mood < 75)) {
          continue;
        }
        if (walkToward(teeX, teeY)) {
          g.ballX = teeX;
          g.ballY = teeY;
          g.strokesOnHole = 0;
          g.queuedAtTee = false;
          g.facing = Math.atan2(hole.flagY - g.ballY, hole.flagX - g.ballX);
          g.state = 'preparing_shot';
          g.stateTimer = 0.85;

          if (hole.isSignature && Math.random() < 0.45) {
            g.mood = Math.min(100, g.mood + 8);
            g.bubble = { icon: 'beauty', text: 'Signature hole! 📸', ttl: 2.8 };
          } else if (hole.ratings.archetype === 'island_green' && Math.random() < 0.5) {
            g.mood = Math.min(100, g.mood + 7);
            g.bubble = { icon: 'beauty', text: 'Whoa, island green!', ttl: 2.8 };
          } else if (hole.ratings.archetype === 'peninsula_green' && Math.random() < 0.5) {
            g.mood = Math.min(100, g.mood + 7);
            g.bubble = { icon: 'beauty', text: 'Tight peninsula green!', ttl: 2.8 };
          } else if (hole.ratings.archetype === 'double_dogleg' && Math.random() < 0.45) {
            g.mood = Math.min(100, g.mood + 7);
            g.bubble = { icon: 'beauty', text: 'Tricky S-curve!', ttl: 2.8 };
          } else if (hole.ratings.archetype === 'water_carry' && Math.random() < 0.45) {
            g.mood = Math.min(100, g.mood + 6);
            g.bubble = { icon: 'beauty', text: 'Big carry over water!', ttl: 2.8 };
          } else if (hole.ratings.archetype === 'bunker_gauntlet' && Math.random() < 0.45) {
            g.mood = Math.min(100, g.mood + 6);
            g.bubble = { icon: 'beauty', text: 'Sand traps everywhere!', ttl: 2.8 };
          } else if (hole.ratings.archetype === 'elevated' && Math.random() < 0.45) {
            g.mood = Math.min(100, g.mood + 6);
            g.bubble = { icon: 'beauty', text: 'What an epic vista!', ttl: 2.8 };
          } else if (
            (hole.ratings.archetype === 'dogleg_l' || hole.ratings.archetype === 'dogleg_r') &&
            (g.personality === 'Architect' || g.personality === 'Critic' || Math.random() < 0.35)
          ) {
            g.mood = Math.min(100, g.mood + 6);
            g.bubble = { icon: 'beauty', text: 'Brilliant dogleg!', ttl: 2.8 };
          } else if (hole.ratings.archetype === 'split_fairway' && Math.random() < 0.45) {
            g.mood = Math.min(100, g.mood + 6);
            g.bubble = { icon: 'beauty', text: 'Love the risk/reward!', ttl: 2.8 };
          } else if (hole.ratings.beauty >= 72 && Math.random() < 0.4) {
            g.mood = Math.min(100, g.mood + 6);
            g.bubble = { icon: 'beauty', text: 'Gorgeous hole!', ttl: 2.8 };
          }
        }
      } else {
        const holeAngle = Math.atan2(hole.flagY - teeY, hole.flagX - teeX);
        const waitAngle = holeAngle + Math.PI * 0.78 + (aheadInQueue % 2 === 0 ? 0.25 : -0.25);
        const waitDist = 1.25 + aheadInQueue * 0.65;
        let wx = teeX + Math.cos(waitAngle) * waitDist;
        let wy = teeY + Math.sin(waitAngle) * waitDist;
        if (!isTileWalkable(state, Math.floor(wx), Math.floor(wy))) {
          const dry = findNearestDryTile(state, wx, wy);
          wx = dry.x;
          wy = dry.y;
        }
        if (walkToward(wx, wy)) {
          g.queuedAtTee = true;
          g.facing = Math.atan2(teeY - g.y, teeX - g.x);
          g.stateTimer += dt;
          if (g.stateTimer > 9.5) {
            g.stateTimer -= 9.5;
            const marshalNear = state.staff.some((s) => s.role === 'marshal' && Math.hypot(s.x - g.x, s.y - g.y) < 7);
            if (!marshalNear) {
              g.mood = Math.max(20, g.mood - 2.5);
              if (!g.bubble && Math.random() < 0.55) {
                g.bubble = { icon: 'tired', text: 'Waiting to tee off...', ttl: 2.6 };
              }
            }
          }
        } else {
          g.queuedAtTee = false;
        }
      }
    } else if (g.state === 'preparing_shot' && hole) {
      g.stateTimer -= dt;
      if (g.stateTimer <= 0) {
        g.state = 'swinging';
        g.stateTimer = 0.45;
      }
    } else if (g.state === 'swinging' && hole) {
      g.stateTimer -= dt;
      if (g.stateTimer <= 0) {
        const plan = chooseIntelligentGolfShot(state, g, hole);
        const rawErr = (Math.random() - 0.5) * 2 * (1.06 - g.skill);
        const accErr = plan.club.isPutter ? rawErr * 0.35 : rawErr * 0.72;
        g.facing = Math.atan2(plan.targetY - g.ballY, plan.targetX - g.ballX);
        if (plan.callout && !g.bubble) {
          g.bubble = { icon: plan.callout.icon, text: plan.callout.text, ttl: 2.5 };
        }
        launchBall(state, {
          ownerId: g.id,
          isPlayerBall: false,
          startX: g.ballX,
          startY: g.ballY,
          targetX: plan.targetX,
          targetY: plan.targetY,
          club: plan.club,
          powerFactor: plan.powerFactor,
          accuracyError: accErr,
          shotShape: plan.shotShape,
          holeId: hole.id,
        });
        g.strokesOnHole++;
        g.totalStrokes++;
        g.state = 'watching_ball';
        g.stateTimer = 7.5;
      }
    } else if (g.state === 'watching_ball' && hole) {
      g.stateTimer -= dt;
      const myBall = state.balls.find((b) => b.ownerId === g.id);
      if (!myBall || myBall.phase === 'stopped' || myBall.phase === 'water' || myBall.phase === 'holed' || g.stateTimer <= 0) {
        if (myBall) {
          const endTile = getTile(state, myBall.x, myBall.y);
          const timedOutInWater =
            myBall.phase === 'water' ||
            (g.stateTimer <= 0 && endTile && endTile.terrain === 'water' && !endTile.prop.startsWith('bridge'));
          if (myBall.phase === 'holed' || Math.hypot(myBall.x - hole.flagX, myBall.y - hole.flagY) < 0.45) {
            finishHoleForGolfer(state, g, hole);
            (myBall as { phase: string }).phase = 'done';
            continue;
          } else if (timedOutInWater) {
            g.strokesOnHole++;
            g.totalStrokes++;
            g.mood = Math.max(10, g.mood - 12);
            g.bubble = { icon: 'sad', text: 'Splash! +1', ttl: 2.8 };
            const dropX = (g.ballX + myBall.x) * 0.5;
            const dropY = (g.ballY + myBall.y) * 0.5;
            const dropTile = getTile(state, Math.floor(dropX), Math.floor(dropY));
            if (isTileWalkable(state, Math.floor(dropX), Math.floor(dropY)) && !dropTile?.buildingId) {
              g.ballX = dropX;
              g.ballY = dropY;
            } else {
              const safeDrop = findNearestDryTile(state, dropX, dropY);
              g.ballX = safeDrop.x;
              g.ballY = safeDrop.y;
            }
          } else if (!endTile || !isTileWalkable(state, endTile.x, endTile.y) || endTile.buildingId) {
            const safeDrop = findNearestDryTile(state, myBall.x, myBall.y);
            g.ballX = safeDrop.x;
            g.ballY = safeDrop.y;
          } else {
            g.ballX = myBall.x;
            g.ballY = myBall.y;
            if (myBall.oob) {
              g.strokesOnHole++;
              g.totalStrokes++;
            }
          }
          (myBall as { phase: string }).phase = 'done';
        }
        if (g.strokesOnHole >= hole.ratings.par + 3) {
          finishHoleForGolfer(state, g, hole);
        } else {
          g.state = 'walking_to_ball';
        }
      }
    } else if (g.state === 'walking_to_ball' && hole) {
      if (walkToward(g.ballX, g.ballY)) {
        if (Math.hypot(hole.flagX - g.ballX, hole.flagY - g.ballY) < 0.55) {
          g.strokesOnHole++;
          g.totalStrokes++;
          finishHoleForGolfer(state, g, hole);
        } else {
          g.facing = Math.atan2(hole.flagY - g.ballY, hole.flagX - g.ballX);
          g.state = 'preparing_shot';
          g.stateTimer = 0.55;
        }
      }
    } else if (g.state === 'celebrating') {
      g.stateTimer -= dt;
      if (g.stateTimer <= 0) {
        const wantSnack = g.hunger > 55;
        const wantShop = g.mood > 70 && Math.random() < 0.32;
        const candidates = wantSnack
          ? state.buildings.filter((b) => b.type === 'snackbar' || b.type === 'halfway_house')
          : wantShop
          ? state.buildings.filter(
              (b) =>
                b.type === 'proshop' ||
                b.type === 'hotel' ||
                b.type === 'casino' ||
                b.type === 'marina' ||
                b.type === 'castle' ||
                b.type === 'driving_range' ||
                b.type === 'practice_green' ||
                b.type === 'tennis_court' ||
                b.type === 'pool_spa' ||
                b.type === 'helipad'
            )
          : [];
        let bldg: typeof state.buildings[number] | null = null;
        let bestDist = 22;
        for (const cand of candidates) {
          const d = Math.hypot(cand.x + cand.size * 0.5 - g.x, cand.y + cand.size * 0.5 - g.y);
          if (d < bestDist) {
            bestDist = d;
            bldg = cand;
          }
        }
        if (bldg) {
          g.targetAmenityId = bldg.id;
          g.state = 'visiting_amenity';
        } else if ((g.energy < 78 || g.mood < 76) && tryStartRestStop(g.mood < 78)) {
          // Rest at nearby bench or scenic gazebo/fountain
        } else if (g.currentHoleIndex < state.holes.length) {
          g.state = 'walking_to_tee';
        } else {
          g.state = 'leaving';
        }
      }
    } else if (g.state === 'resting') {
      const rx = g.restTargetX ?? g.x;
      const ry = g.restTargetY ?? g.y;
      const rt = getTile(state, Math.floor(rx), Math.floor(ry));
      if (!rt || !isTileWalkable(state, rt.x, rt.y) || (g.restProp && rt.prop !== g.restProp)) {
        g.restCooldown = 10;
        g.restTargetX = undefined;
        g.restTargetY = undefined;
        g.restProp = undefined;
        g.waypoints = undefined;
        g.stateTimer = 0;
        g.state = g.currentHoleIndex < state.holes.length ? 'walking_to_tee' : 'leaving';
        continue;
      }
      if (g.stateTimer <= 0) {
        if (walkToward(rx, ry)) {
          g.stateTimer = 3.5;
          const p = g.restProp;
          const txt =
            p === 'gazebo'
              ? 'Shady gazebo break!'
              : p === 'fountain'
              ? 'So relaxing! ⛲'
              : p === 'statue'
              ? 'Admiring the statue!'
              : 'Nice rest on the bench!';
          g.bubble = { icon: 'happy', text: txt, ttl: 2.8 };
        }
      } else {
        g.stateTimer -= dt;
        g.energy = Math.min(100, g.energy + dt * 11);
        g.mood = Math.min(100, g.mood + dt * 3.5);
        g.fun = Math.min(100, g.fun + dt * 2.5);
        if (g.stateTimer <= 0) {
          g.restCooldown = 32;
          g.restTargetX = undefined;
          g.restTargetY = undefined;
          g.restProp = undefined;
          g.waypoints = undefined;
          g.state = g.currentHoleIndex < state.holes.length ? 'walking_to_tee' : 'leaving';
        }
      }
    } else if (g.state === 'visiting_amenity') {
      const b = state.buildings.find((x) => x.id === g.targetAmenityId);
      if (!b) {
        g.state = g.currentHoleIndex < state.holes.length ? 'walking_to_tee' : 'leaving';
        continue;
      }
      const cx = b.x + b.size * 0.5;
      const cy = b.y + b.size * 0.5;
      const visitTarget = findNearestDryTile(state, cx, cy);
      if (walkToward(visitTarget.x, visitTarget.y) || Math.hypot(cx - g.x, cy - g.y) <= b.size * 0.5 + 0.9) {
        const info = BUILDING_INFO[b.type];
        const sameTypeCount = state.buildings.filter((x) => x.type === b.type).length;
        const synergyMult = 1 + Math.min(0.4, (sameTypeCount - 1) * 0.08);
        const fee = Math.round(info.visitFee * (1 + ((b.level || 1) - 1) * 0.3) * synergyMult);
        state.economy.cash += fee;
        state.economy.todayAmenityIncome += fee;
        g.moneySpent += fee;
        if (info.restores === 'hunger') g.hunger = 0;
        if (info.restores === 'energy') g.energy = 100;
        if (info.restores === 'fun') g.fun = Math.min(100, g.fun + 28);
        if (info.restores === 'skill') g.skill = Math.min(0.98, g.skill + 0.03);
        g.mood = Math.min(100, g.mood + 10);
        g.bubble = { icon: 'money', text: `+$${fee}`, ttl: 2.5 };
        vfxEngine.spawnFloatingText(g.x, g.y, `+$${fee}`, '#f0cf6b');
        g.targetAmenityId = null;
        g.waypoints = undefined;
        g.state = g.currentHoleIndex < state.holes.length ? 'walking_to_tee' : 'leaving';
      }
    } else if (g.state === 'leaving') {
      if (walkToward(exitX, exitY)) {
        state.economy.totalRoundsPlayed++;
        const repDelta = g.mood >= 78 ? 0.6 : g.mood < 45 ? -0.7 : 0.1;
        state.economy.reputation = Math.max(5, Math.min(100, state.economy.reputation + repDelta));
        state.golfers.splice(i, 1);
      }
    }
  }

  state.balls = state.balls.filter(
    (b) =>
      b.isPlayerBall ||
      b.phase === 'flight' ||
      b.phase === 'rolling' ||
      ((b as { phase: string }).phase !== 'done' &&
        state.golfers.some((g) => g.id === b.ownerId && g.state === 'watching_ball'))
  );
}
