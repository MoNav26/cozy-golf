import { CLUBS, GOLFER_ROSTER, TOURNAMENTS, YARDS_PER_TILE } from '../data/catalog';
import type { GameState, PlayerSkillKey, ShotShape, TournamentDef } from '../types';
import { audioEngine } from './audioEngine';
import { clearHistory } from './historyEngine';
import { addNews, getTile } from './mapEngine';
import { findNearestDryTile, launchBall, pickBestClub, scaleSkillWithSoftCap } from './simulationEngine';
import { vfxEngine } from './vfxEngine';

export function getPlayerPowerMult(state: GameState): number {
  return 1 + (scaleSkillWithSoftCap(state.playerProfile.skills.power) - 3) * 0.006;
}

export function getPlayerClubMaxTiles(state: GameState, clubIndex: number): number {
  const club = CLUBS[clubIndex];
  if (!club) return 6;
  return club.isPutter ? club.maxTiles : club.maxTiles * getPlayerPowerMult(state);
}

export function getPlayerSweetSpotHalfWidth(state: GameState): number {
  return 0.1 + scaleSkillWithSoftCap(state.playerProfile.skills.accuracy) * 0.004;
}

export function getPlayerEffectiveLie(state: GameState, rawLie: number): number {
  if (rawLie >= 1) return 1;
  return 1 - (1 - rawLie) * Math.max(0.25, 1 - scaleSkillWithSoftCap(state.playerProfile.skills.recovery) * 0.055);
}

export function awardPlayerXp(
  state: GameState,
  xpGain: number,
  bonusSkillPts = 0,
  silent = false
): { leveledUp: boolean } {
  const prof = state.playerProfile;
  prof.xp += xpGain;
  prof.skillPoints += bonusSkillPts;
  let leveledUp = false;
  while (prof.xp >= 100) {
    prof.xp -= 100;
    prof.level++;
    prof.skillPoints += 2;
    leveledUp = true;
    addNews(state, `⭐ ${prof.name} reached Level ${prof.level}! (+2 Skill Points to spend in Pro Skills)`, 'trophy');
  }
  if (leveledUp && !silent) {
    audioEngine.playSfx('tada', state.settings);
  }
  return { leveledUp };
}

export function upgradePlayerSkill(state: GameState, key: PlayerSkillKey): { ok: boolean; message: string } {
  const prof = state.playerProfile;
  if (prof.skillPoints <= 0) {
    audioEngine.playSfx('ui_wrong', state.settings);
    return { ok: false, message: 'No Skill Points available! Play holes or practice at the Driving Range.' };
  }
  if (prof.skills[key] >= 20) {
    audioEngine.playSfx('ui_wrong', state.settings);
    return { ok: false, message: `${key.toUpperCase()} is already maxed at 20/20!` };
  }
  prof.skills[key]++;
  prof.skillPoints--;
  audioEngine.playSfx('skill_upgrade', state.settings);
  return { ok: true, message: `Upgraded ${key.toUpperCase()} to ${prof.skills[key]}/20!` };
}

export function takeDrivingRangeLesson(state: GameState): { ok: boolean; message: string } {
  const hasRange = state.buildings.some((b) => b.type === 'driving_range');
  if (!hasRange) {
    audioEngine.playSfx('ui_wrong', state.settings);
    return { ok: false, message: 'Build a Driving Range first to take pro coaching lessons!' };
  }
  const cost = 300;
  if (state.economy.cash < cost) {
    audioEngine.playSfx('ui_wrong', state.settings);
    return { ok: false, message: `Need $${cost} for a Driving Range coaching session.` };
  }
  state.economy.cash -= cost;
  clearHistory();
  const { leveledUp } = awardPlayerXp(state, 45, 0);
  if (!leveledUp) audioEngine.playSfx('perfect_swing', state.settings);
  return {
    ok: true,
    message: leveledUp
      ? `Lesson complete! ${state.playerProfile.name} leveled up to Lvl ${state.playerProfile.level} (+2 Skill Points)!`
      : `Driving Range session complete! +45 Pro XP (${state.playerProfile.xp}/100).`,
  };
}

export function startPlayMode(
  state: GameState,
  mode: 'single_hole' | 'full_round' | 'tournament',
  singleHoleIndex = 0,
  tournamentDef?: TournamentDef
): { ok: boolean; message?: string } {
  if (state.holes.length === 0) {
    audioEngine.playSfx('ui_wrong', state.settings);
    return { ok: false, message: 'Build at least 1 hole before playing!' };
  }

  let holeIndices: number[];
  if (mode === 'single_hole') {
    const safeIdx = Number.isFinite(singleHoleIndex) ? Math.floor(singleHoleIndex) : 0;
    holeIndices = [Math.max(0, Math.min(state.holes.length - 1, safeIdx))];
  } else {
    holeIndices = state.holes.map((_, idx) => idx);
  }

  if (mode === 'tournament' && tournamentDef) {
    if (state.holes.length < tournamentDef.minHoles) {
      audioEngine.playSfx('ui_wrong', state.settings);
      return { ok: false, message: `Requires at least ${tournamentDef.minHoles} holes!` };
    }
    if (state.economy.courseRating < tournamentDef.minRating) {
      audioEngine.playSfx('ui_wrong', state.settings);
      return { ok: false, message: `Requires a ${tournamentDef.minRating.toFixed(1)}★ Course Rating!` };
    }
    if (state.economy.cash < tournamentDef.entryFee) {
      audioEngine.playSfx('ui_wrong', state.settings);
      return { ok: false, message: `Need $${tournamentDef.entryFee.toLocaleString()} hosting fee.` };
    }

    state.economy.cash -= tournamentDef.entryFee;
    const pros = GOLFER_ROSTER.filter(
      (g) => g.personality === 'Pro' || g.personality === 'Celebrity' || g.personality === 'Architect'
    ).slice(0, 5);
    state.tournament.active = true;
    state.tournament.def = tournamentDef;
    state.tournament.lastResult = null;
    state.tournament.competitors = [
      { name: `${state.playerProfile.name} (You)`, isPlayer: true, skill: 0.9, scoreToPar: 0, holesFinished: 0 },
      ...pros.map((p) => ({
        name: p.name,
        isPlayer: false,
        skill: tournamentDef.aiSkillMin + Math.random() * (tournamentDef.aiSkillMax - tournamentDef.aiSkillMin),
        scoreToPar: 0,
        holesFinished: 0,
      })),
    ];
    addNews(state, `Hosted the ${tournamentDef.name}! Purse: $${tournamentDef.purse.toLocaleString()}.`, 'trophy');
  } else {
    state.tournament.active = false;
    state.tournament.def = null;
    state.tournament.lastResult = null;
  }

  state.playMode.active = true;
  state.playMode.mode = mode;
  state.playMode.holeIndices = holeIndices;
  state.playMode.currentIdx = 0;
  state.playMode.scores = [];
  state.playMode.lastShotSummary = '';
  state.pendingTee = null;
  state.movingBuildingId = null;
  state.assigningStaffZoneId = null;
  clearHistory();
  state.balls = state.balls.filter((b) => !b.isPlayerBall);

  setupCurrentPlayHole(state);
  audioEngine.playSfx('tada', state.settings);
  return { ok: true };
}

export function setupCurrentPlayHole(state: GameState): void {
  const pm = state.playMode;
  const hole = state.holes[pm.holeIndices[pm.currentIdx]];
  if (!hole) return;

  pm.ballX = hole.teeX + 0.5;
  pm.ballY = hole.teeY + 0.5;
  pm.strokesOnHole = 0;
  pm.phase = 'aiming';
  pm.shotShape = 'normal';
  pm.swingMeter = 0;
  pm.swingDir = 1;
  pm.lockedPower = 1.0;
  pm.lockedAccuracy = 0;
  pm.lastShotSummary = `Hole #${hole.number} "${hole.name}" — Par ${hole.ratings.par} (${hole.ratings.yards} yds)`;

  autoSelectClubAndAim(state);
}

export function autoSelectClubAndAim(state: GameState): void {
  const pm = state.playMode;
  const hole = state.holes[pm.holeIndices[pm.currentIdx]];
  if (!hole) return;

  const tile = getTile(state, pm.ballX, pm.ballY);
  const onGreen = tile?.terrain === 'green';
  const inSand = tile?.terrain === 'sand';
  if (onGreen) {
    pm.shotShape = 'normal';
  }
  const dist = Math.hypot(hole.flagX - pm.ballX, hole.flagY - pm.ballY);
  pm.selectedClubIndex = pickBestClub(dist, onGreen, inSand);

  const clubMaxTiles = getPlayerClubMaxTiles(state, pm.selectedClubIndex);
  const reach = Math.min(dist, clubMaxTiles);
  const ang = Math.atan2(hole.flagY - pm.ballY, hole.flagX - pm.ballX);
  pm.aimX = pm.ballX + Math.cos(ang) * reach;
  pm.aimY = pm.ballY + Math.sin(ang) * reach;
}

export function setPlayAim(state: GameState, gx: number, gy: number): void {
  const pm = state.playMode;
  if (!pm.active || pm.phase !== 'aiming') return;
  const dx = gx - pm.ballX;
  const dy = gy - pm.ballY;
  const dist = Math.hypot(dx, dy);
  const maxD = getPlayerClubMaxTiles(state, pm.selectedClubIndex) * 1.02;
  if (dist > maxD && dist > 0.01) {
    pm.aimX = pm.ballX + (dx / dist) * maxD;
    pm.aimY = pm.ballY + (dy / dist) * maxD;
  } else {
    pm.aimX = gx;
    pm.aimY = gy;
  }
}

export function setPlayClub(state: GameState, clubIndex: number): void {
  const pm = state.playMode;
  if (!pm.active || pm.phase !== 'aiming') return;
  pm.selectedClubIndex = Math.max(0, Math.min(CLUBS.length - 1, clubIndex));
  setPlayAim(state, pm.aimX, pm.aimY);
  audioEngine.playSfx('club_select', state.settings);
}

export function setPlayShotShape(state: GameState, shape: ShotShape): void {
  const pm = state.playMode;
  if (!pm.active || pm.phase !== 'aiming') return;
  pm.shotShape = shape;
  audioEngine.playSfx('shape_select', state.settings);
}

export function triggerSwingStep(state: GameState): void {
  const pm = state.playMode;
  if (!pm.active) return;

  if (pm.phase === 'aiming') {
    pm.phase = 'swing_power';
    pm.swingMeter = 0.05;
    pm.swingDir = 1;
    audioEngine.playSfx('swing_start', state.settings);
  } else if (pm.phase === 'swing_power') {
    pm.lockedPower = 0.4 + pm.swingMeter * 0.66;
    pm.phase = 'swing_accuracy';
    pm.swingMeter = 0.05;
    pm.swingDir = 1;
    audioEngine.playSfx('swing_lock_power', state.settings);
  } else if (pm.phase === 'swing_accuracy') {
    const err = (pm.swingMeter - 0.5) * 2.0;
    const sweetHalf = getPlayerSweetSpotHalfWidth(state);
    pm.lockedAccuracy = Math.abs(err) < sweetHalf ? 0 : err;
    executePlayerShot(state);
  } else if (pm.phase === 'hole_complete') {
    advanceToNextPlayHole(state);
  }
}

export function quickHitShot(state: GameState): void {
  const pm = state.playMode;
  if (!pm.active || pm.phase !== 'aiming') return;
  const accFactor = Math.max(0.08, 0.42 - scaleSkillWithSoftCap(state.playerProfile.skills.accuracy) * 0.025);
  pm.lockedPower = 0.98 + (Math.random() - 0.5) * 0.06;
  pm.lockedAccuracy = (Math.random() - 0.5) * accFactor;
  executePlayerShot(state);
}

function executePlayerShot(state: GameState): void {
  const pm = state.playMode;
  const hole = state.holes[pm.holeIndices[pm.currentIdx]];
  if (!hole) return;
  pm.selectedClubIndex = Math.max(0, Math.min(CLUBS.length - 1, Number(pm.selectedClubIndex) || 0));
  const club = CLUBS[pm.selectedClubIndex] ?? CLUBS[0];

  state.balls = state.balls.filter((b) => !b.isPlayerBall);

  launchBall(state, {
    ownerId: 'player',
    isPlayerBall: true,
    startX: pm.ballX,
    startY: pm.ballY,
    targetX: pm.aimX,
    targetY: pm.aimY,
    club,
    powerFactor: pm.lockedPower,
    accuracyError: pm.lockedAccuracy,
    shotShape: pm.shotShape,
    holeId: hole.id,
  });

  if (Math.abs(pm.lockedAccuracy) < 0.05 && pm.lockedPower > 0.92 && !club.isPutter) {
    audioEngine.playSfx('perfect_swing', state.settings, { delayMs: 35, priority: 'high' });
  }

  pm.strokesOnHole++;
  pm.phase = 'ball_in_motion';
  const shapeLabelMap: Record<ShotShape, string> = {
    normal: '',
    fade_l: ' (FADE)',
    fade_r: ' (DRAW)',
    loft: ' (LOFT)',
    punch: ' (PUNCH)',
  };
  const shapeTxt = shapeLabelMap[pm.shotShape] ?? '';
  pm.lastShotSummary = `${club.name}${shapeTxt} — ${Math.round(pm.lockedPower * 100)}% power`;
}

export function stepPlayMode(state: GameState, dt: number): void {
  const pm = state.playMode;
  if (!pm.active) return;

  if (pm.phase === 'swing_power' || pm.phase === 'swing_accuracy') {
    const club = CLUBS[pm.selectedClubIndex];
    const accSlow = Math.max(0.62, 1.06 - scaleSkillWithSoftCap(state.playerProfile.skills.accuracy) * 0.032);
    const puttSlow = club?.isPutter
      ? Math.max(0.45, 1.0 - scaleSkillWithSoftCap(state.playerProfile.skills.putting) * 0.038)
      : 1.0;
    const speed = (pm.phase === 'swing_power' ? 1.42 : 1.72 * accSlow) * puttSlow;
    pm.swingMeter += pm.swingDir * speed * dt;
    if (pm.swingMeter >= 1) {
      pm.swingMeter = 1;
      pm.swingDir = -1;
    } else if (pm.swingMeter <= 0) {
      pm.swingMeter = 0;
      pm.swingDir = 1;
    }
    return;
  }

  if (pm.phase === 'ball_in_motion') {
    const ball = state.balls.find((b) => b.isPlayerBall);
    const hole = state.holes[pm.holeIndices[pm.currentIdx]];
    if (!hole) {
      exitPlayMode(state);
      return;
    }
    if (!ball) {
      pm.phase = 'aiming';
      autoSelectClubAndAim(state);
      return;
    }

    if (ball.phase === 'holed') {
      completePlayerHole(state, hole);
      state.balls = state.balls.filter((b) => !b.isPlayerBall);
    } else if (ball.phase === 'water') {
      pm.strokesOnHole++;
      const dropX = pm.ballX + (ball.x - pm.ballX) * 0.35;
      const dropY = pm.ballY + (ball.y - pm.ballY) * 0.35;
      const drop = findNearestDryTile(state, dropX, dropY);
      pm.ballX = drop.x;
      pm.ballY = drop.y;
      pm.lastShotSummary = 'Water Hazard! +1 penalty stroke. Dropped at nearest safe spot.';
      state.balls = state.balls.filter((b) => !b.isPlayerBall);
      pm.phase = 'aiming';
      autoSelectClubAndAim(state);
    } else if (ball.phase === 'stopped') {
      const distYds = Math.round(Math.hypot(ball.x - pm.ballX, ball.y - pm.ballY) * YARDS_PER_TILE);
      pm.ballX = ball.x;
      pm.ballY = ball.y;
      state.balls = state.balls.filter((b) => !b.isPlayerBall);
      if (ball.oob) pm.strokesOnHole++;

      const distPin = Math.hypot(hole.flagX - pm.ballX, hole.flagY - pm.ballY);
      const gimmeRad = 0.3 + scaleSkillWithSoftCap(state.playerProfile.skills.putting) * 0.022;
      if (distPin < gimmeRad) {
        pm.strokesOnHole++;
        vfxEngine.spawnHoleCelebration(hole.flagX, hole.flagY, true);
        audioEngine.playSfx('ball_in_hole', state.settings);
        completePlayerHole(state, hole);
      } else {
        const landTile = getTile(state, pm.ballX, pm.ballY);
        const surf = landTile ? landTile.terrain.replace('_', ' ') : 'rough';
        const remYds = Math.round(distPin * YARDS_PER_TILE);
        pm.lastShotSummary = `${ball.oob ? 'Out of bounds! +1 penalty stroke. ' : ''}Shot traveled ${distYds} yds onto ${surf}. ${remYds} yds to pin.`;
        pm.phase = 'aiming';
        autoSelectClubAndAim(state);
      }
    }
  }
}

function completePlayerHole(state: GameState, hole: (typeof state.holes)[number]): void {
  const pm = state.playMode;
  const diff = pm.strokesOnHole - hole.ratings.par;
  pm.scores.push({ holeNumber: hole.number, par: hole.ratings.par, strokes: pm.strokesOnHole });

  const scoreWord =
    pm.strokesOnHole === 1
      ? 'HOLE IN ONE!!'
      : diff <= -3
      ? 'ALBATROSS!'
      : diff === -2
      ? 'EAGLE!'
      : diff === -1
      ? 'BIRDIE!'
      : diff === 0
      ? 'PAR'
      : diff === 1
      ? 'BOGEY'
      : diff === 2
      ? 'DOUBLE BOGEY'
      : `+${diff}`;

  const holeXp =
    pm.strokesOnHole === 1 ? 150 : diff <= -2 ? 90 : diff === -1 ? 45 : diff === 0 ? 22 : 10;
  if (diff === -1) state.playerProfile.careerBirdies++;
  if (diff <= -2) state.playerProfile.careerEagles++;
  const prevLvl = state.playerProfile.level;
  awardPlayerXp(state, holeXp, 0, true);

  pm.lastShotSummary = `Hole #${hole.number} Complete: ${scoreWord} (${pm.strokesOnHole} on Par ${hole.ratings.par}) • +${holeXp} Pro XP`;
  const scoreSfx =
    pm.strokesOnHole === 1 || diff <= -2
      ? 'score_ace_eagle'
      : diff === -1
      ? 'score_birdie'
      : diff === 0
      ? 'score_par'
      : 'score_bogey';
  audioEngine.playSfx(scoreSfx, state.settings, { delayMs: 320, priority: 'high' });
  if (state.playerProfile.level > prevLvl) {
    audioEngine.playSfx('level_up', state.settings, { delayMs: 880, priority: 'high' });
  }

  if (state.tournament.active) {
    for (const c of state.tournament.competitors) {
      if (c.isPlayer) {
        c.scoreToPar += diff;
        c.holesFinished++;
      } else {
        const r = Math.random();
        const aiDiff =
          r < c.skill * 0.34
            ? -1
            : r < c.skill * 0.88
            ? 0
            : r < 0.96
            ? 1
            : 2;
        c.scoreToPar += aiDiff;
        c.holesFinished++;
      }
    }
    state.tournament.competitors.sort((a, b) => a.scoreToPar - b.scoreToPar);
  }

  pm.phase = 'hole_complete';
}

export function advanceToNextPlayHole(state: GameState): void {
  const pm = state.playMode;
  if (!pm.active || pm.phase !== 'hole_complete') return;
  if (pm.currentIdx + 1 < pm.holeIndices.length) {
    pm.currentIdx++;
    setupCurrentPlayHole(state);
    audioEngine.playSfx('next_hole', state.settings);
  } else {
    pm.phase = 'round_complete';
    finishRoundOrTournament(state);
  }
}

function finishRoundOrTournament(state: GameState): void {
  const pm = state.playMode;
  const totalStrokes = pm.scores.reduce((a, s) => a + s.strokes, 0);
  const totalPar = pm.scores.reduce((a, s) => a + s.par, 0);
  const toPar = totalStrokes - totalPar;

  if (state.tournament.active && state.tournament.def) {
    const def = state.tournament.def;
    state.tournament.competitors.sort((a, b) => a.scoreToPar - b.scoreToPar);
    const place = state.tournament.competitors.findIndex((c) => c.isPlayer) + 1;
    const prize =
      place === 1
        ? def.purse
        : place === 2
        ? Math.round(def.purse * 0.45)
        : place === 3
        ? Math.round(def.purse * 0.25)
        : Math.round(def.purse * 0.1);

    state.economy.cash += prize;
    state.economy.todayTournamentPrize = (state.economy.todayTournamentPrize || 0) + prize;
    state.economy.reputation = Math.min(
      100,
      state.economy.reputation + (place === 1 ? def.reputationReward : Math.round(def.reputationReward * 0.4))
    );
    if (place === 1 && !state.tournament.completedTrophies.includes(def.id)) {
      state.tournament.completedTrophies.push(def.id);
    }
    state.playerProfile.careerRounds++;
    if (place === 1) state.playerProfile.careerWins++;
    const tXp = place === 1 ? 160 : place <= 3 ? 80 : 35;
    const tPts = place === 1 ? 2 : place <= 3 ? 1 : 0;
    awardPlayerXp(state, tXp, tPts, true);

    state.tournament.lastResult = {
      tournamentName: def.name,
      place,
      playerScoreToPar: toPar,
      prize,
      won: place === 1,
    };
    audioEngine.playSfx(place === 1 ? 'tournament_win' : place <= 3 ? 'tada' : 'applause', state.settings, {
      delayMs: 360,
      priority: 'high',
    });
    addNews(
      state,
      `${def.name} complete! Finished #${place} (${toPar >= 0 ? '+' : ''}${toPar}) — Earned $${prize.toLocaleString()} & +${tXp} XP!`,
      'trophy'
    );
  } else {
    state.playerProfile.careerRounds++;
    const prevLvl = state.playerProfile.level;
    awardPlayerXp(state, toPar <= 0 ? 60 : 35, 0, true);
    const bonus = Math.max(100, pm.scores.length * 120 + (toPar <= 0 ? 350 : 0));
    state.economy.cash += bonus;
    state.economy.reputation = Math.min(100, state.economy.reputation + (toPar <= 0 ? 4 : 2));
    audioEngine.playSfx('applause_good', state.settings);
    if (state.playerProfile.level > prevLvl) {
      audioEngine.playSfx('level_up', state.settings, { delayMs: 420, priority: 'high' });
    }
    addNews(
      state,
      `Played ${pm.scores.length} hole(s): ${totalStrokes} (${toPar === 0 ? 'E' : toPar > 0 ? '+' + toPar : toPar}). Course publicity +$${bonus}!`,
      'good'
    );
  }
}

export function exitPlayMode(state: GameState): void {
  state.playMode.active = false;
  state.tournament.active = false;
  state.balls = state.balls.filter((b) => !b.isPlayerBall);
  clearHistory();
  audioEngine.playSfx('ui_modal_close', state.settings);
}

export function getAvailableTournaments() {
  return TOURNAMENTS;
}
