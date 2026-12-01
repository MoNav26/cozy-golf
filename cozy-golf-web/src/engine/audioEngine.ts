import type { BiomeTheme, SettingsState } from '../types';

export type BgmMood = 'title' | 'build' | 'play' | 'tournament';

export type SfxPriority = 'high' | 'normal' | 'low';

export interface SfxOptions {
  volumeScale?: number;
  delayMs?: number;
  cooldownMs?: number;
  priority?: SfxPriority;
  pitchJitter?: number;
}

export type SfxKey =
  // Golf Swings & Club Actions
  | 'drive'
  | 'iron'
  | 'chip'
  | 'putt'
  | 'perfect_swing'
  | 'swing_sand'
  | 'swing_start'
  | 'swing_lock_power'
  | 'club_select'
  | 'shape_select'
  | 'next_hole'
  // Ball Flight, Impacts & Landings
  | 'drop_fairway'
  | 'drop_green'
  | 'drop_sand'
  | 'drop_water'
  | 'drop_hard'
  | 'ball_in_hole'
  | 'ball_tree'
  | 'ball_building'
  | 'ball_stone'
  | 'penalty_oob'
  // Scores & Celebrations
  | 'score_ace_eagle'
  | 'score_birdie'
  | 'score_par'
  | 'score_bogey'
  | 'tada'
  | 'applause'
  | 'applause_good'
  | 'applause_bad'
  | 'happy_m'
  | 'sad_m'
  | 'happy_f'
  | 'sad_f'
  | 'level_up'
  | 'skill_upgrade'
  | 'tournament_win'
  // Terrain, Holes & Sculpting
  | 'place_fairway'
  | 'place_green'
  | 'place_bunker'
  | 'place_water'
  | 'place_rough'
  | 'place_path'
  | 'place_bridge'
  | 'place_flower'
  | 'place_rock'
  | 'place_marsh'
  | 'sculpt_raise'
  | 'sculpt_lower'
  | 'sculpt_level'
  | 'clear_turf'
  | 'place_tee'
  | 'move_pin'
  | 'hole_created'
  | 'delete_hole'
  // Scenery, Buildings, Staff & Economy
  | 'tree_sprout'
  | 'place_prop'
  | 'place_fountain'
  | 'place_landmark'
  | 'place_building'
  | 'move_building'
  | 'demolish_building'
  | 'upgrade_building'
  | 'upgrade_staff'
  | 'hire_staff'
  | 'fire_staff'
  | 'assign_zone'
  | 'land_expand'
  | 'cash'
  | 'day_profit'
  | 'day_loss'
  // UI & Menu Feedback
  | 'ui_click'
  | 'ui_tick'
  | 'ui_wrong'
  | 'ui_rotate'
  | 'ui_toggle_on'
  | 'ui_toggle_off'
  | 'ui_modal_open'
  | 'ui_modal_close'
  | 'ui_undo'
  | 'ui_redo'
  | 'ui_save'
  | 'ui_load'
  | 'ui_cancel'
  | 'ui_select';

interface ChordBar {
  root: number;
  bass: number[];
  tones: number[];
  melody: number | null;
}

const DEFAULT_COOLDOWNS: Partial<Record<SfxKey, number>> = {
  ui_click: 55,
  ui_tick: 50,
  ui_rotate: 60,
  ui_wrong: 240,
  ui_select: 60,
  ui_toggle_on: 70,
  ui_toggle_off: 70,
  place_fairway: 85,
  place_green: 85,
  place_bunker: 90,
  place_water: 95,
  place_rough: 85,
  place_path: 85,
  place_bridge: 110,
  place_flower: 90,
  place_rock: 95,
  place_marsh: 95,
  sculpt_raise: 95,
  sculpt_lower: 95,
  sculpt_level: 95,
  clear_turf: 85,
  tree_sprout: 75,
  place_prop: 75,
  ball_tree: 160,
  ball_building: 160,
  ball_stone: 160,
  drop_fairway: 120,
  drop_green: 120,
  drop_sand: 120,
  drop_water: 150,
  drop_hard: 120,
  happy_m: 3200,
  happy_f: 3200,
  sad_m: 3200,
  sad_f: 3200,
  applause: 450,
  applause_good: 450,
  applause_bad: 450,
  cash: 110,
};

const BIOME_BGM: Record<
  BiomeTheme,
  {
    bpm: number;
    stepsPerBar: number;
    bars: ChordBar[];
    instrument: 'piano' | 'nylon' | 'harp' | 'bossa';
  }
> = {
  parkland: {
    bpm: 84,
    stepsPerBar: 8,
    instrument: 'piano',
    bars: [
      { root: 130.81, bass: [130.81, 196.0], tones: [261.63, 329.63, 392.0, 493.88], melody: 659.25 },
      { root: 110.0, bass: [110.0, 164.81], tones: [220.0, 261.63, 329.63, 392.0], melody: 523.25 },
      { root: 87.31, bass: [87.31, 130.81], tones: [174.61, 220.0, 261.63, 329.63], melody: 587.33 },
      { root: 98.0, bass: [98.0, 146.83], tones: [196.0, 246.94, 293.66, 392.0], melody: 493.88 },
      { root: 146.83, bass: [146.83, 220.0], tones: [261.63, 329.63, 349.23, 440.0], melody: 698.46 },
      { root: 164.81, bass: [164.81, 246.94], tones: [246.94, 329.63, 392.0, 493.88], melody: 659.25 },
      { root: 87.31, bass: [87.31, 130.81], tones: [220.0, 261.63, 329.63, 392.0], melody: 523.25 },
      { root: 98.0, bass: [98.0, 146.83], tones: [196.0, 246.94, 329.63, 392.0], melody: 587.33 },
    ],
  },
  desert: {
    bpm: 78,
    stepsPerBar: 8,
    instrument: 'nylon',
    bars: [
      { root: 146.83, bass: [146.83, 220.0], tones: [293.66, 349.23, 440.0, 523.25], melody: 587.33 },
      { root: 130.81, bass: [130.81, 196.0], tones: [261.63, 329.63, 392.0, 493.88], melody: 659.25 },
      { root: 116.54, bass: [116.54, 174.61], tones: [233.08, 293.66, 349.23, 440.0], melody: 523.25 },
      { root: 110.0, bass: [110.0, 164.81], tones: [220.0, 277.18, 329.63, 392.0], melody: 440.0 },
      { root: 98.0, bass: [98.0, 146.83], tones: [196.0, 233.08, 293.66, 349.23], melody: 587.33 },
      { root: 87.31, bass: [87.31, 130.81], tones: [174.61, 220.0, 261.63, 329.63], melody: 523.25 },
      { root: 164.81, bass: [164.81, 246.94], tones: [246.94, 293.66, 329.63, 440.0], melody: 493.88 },
      { root: 110.0, bass: [110.0, 164.81], tones: [220.0, 293.66, 329.63, 440.0], melody: 554.37 },
    ],
  },
  links: {
    bpm: 90,
    stepsPerBar: 6, // 6/8 folk feel
    instrument: 'harp',
    bars: [
      { root: 146.83, bass: [146.83, 220.0], tones: [293.66, 369.99, 440.0, 587.33], melody: 739.99 },
      { root: 130.81, bass: [130.81, 196.0], tones: [261.63, 329.63, 392.0, 587.33], melody: 659.25 },
      { root: 98.0, bass: [98.0, 146.83], tones: [246.94, 293.66, 392.0, 440.0], melody: 587.33 },
      { root: 110.0, bass: [110.0, 164.81], tones: [220.0, 293.66, 329.63, 440.0], melody: 659.25 },
      { root: 123.47, bass: [123.47, 185.0], tones: [246.94, 293.66, 369.99, 440.0], melody: 587.33 },
      { root: 98.0, bass: [98.0, 146.83], tones: [196.0, 246.94, 369.99, 440.0], melody: 739.99 },
      { root: 164.81, bass: [164.81, 246.94], tones: [246.94, 329.63, 392.0, 493.88], melody: 659.25 },
      { root: 110.0, bass: [110.0, 164.81], tones: [220.0, 277.18, 329.63, 440.0], melody: 554.37 },
    ],
  },
  tropical: {
    bpm: 96,
    stepsPerBar: 8,
    instrument: 'bossa',
    bars: [
      { root: 174.61, bass: [174.61, 130.81], tones: [261.63, 329.63, 349.23, 440.0], melody: 698.46 },
      { root: 98.0, bass: [98.0, 146.83], tones: [246.94, 293.66, 349.23, 440.0], melody: 659.25 },
      { root: 164.81, bass: [164.81, 123.47], tones: [246.94, 293.66, 392.0, 493.88], melody: 587.33 },
      { root: 110.0, bass: [110.0, 164.81], tones: [220.0, 261.63, 329.63, 392.0], melody: 523.25 },
      { root: 146.83, bass: [146.83, 220.0], tones: [261.63, 329.63, 349.23, 440.0], melody: 659.25 },
      { root: 98.0, bass: [98.0, 146.83], tones: [246.94, 329.63, 349.23, 440.0], melody: 587.33 },
      { root: 130.81, bass: [130.81, 196.0], tones: [261.63, 329.63, 392.0, 493.88], melody: 659.25 },
      { root: 130.81, bass: [130.81, 196.0], tones: [261.63, 329.63, 392.0, 440.0], melody: 523.25 },
    ],
  },
};

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private bgmBus: GainNode | null = null;
  private bgmDuckGain: GainNode | null = null;
  private bgmFilter: BiquadFilterNode | null = null;
  private bgmDelaySend: GainNode | null = null;
  private ambientBus: GainNode | null = null;
  private ambientWindFilter: BiquadFilterNode | null = null;
  private ambientWindLfo: OscillatorNode | null = null;
  private ambientWindGain: GainNode | null = null;
  private ambientBedStarted = false;
  private ambientAccentTimer: number | null = null;
  private sfxBus: GainNode | null = null;
  private uiBus: GainNode | null = null;
  private whiteNoiseBuf: AudioBuffer | null = null;
  private pinkNoiseBuf: AudioBuffer | null = null;

  private unlocked = false;
  private hidden = false;
  private visHooked = false;
  private lastSettings: SettingsState | null = null;
  private lastTheme: BiomeTheme = 'parkland';
  private lastMusicTheme: BiomeTheme = 'parkland';
  private lastMood: BgmMood = 'build';
  private lastWindSpeed = 5;
  private lastTimeOfDay = 0.25;

  private musicTimer: number | null = null;
  private nextStepTime = 0;
  private seqStep = 0;

  private lastPlayedAt = new Map<string, number>();
  private activeSfxVoices = 0;

  private restoreMasterGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues?.(now);
    this.masterGain.gain.setTargetAtTime(1.0, now, 0.05);
  }

  unlock(): void {
    this.unlocked = true;
    this.ensureGraph();
    if (this.ctx && this.ctx.state === 'suspended' && !this.hidden) {
      void this.ctx.resume().catch(() => {});
    }
    if (!this.hidden) {
      this.restoreMasterGain();
    }
    if (this.lastSettings) {
      this.syncMusic(this.lastTheme, this.lastSettings, this.lastMood);
      this.updateAmbience(this.lastTheme, this.lastWindSpeed, this.lastTimeOfDay, this.lastSettings);
    }
  }

  private hookVisibility(): void {
    if (this.visHooked || typeof document === 'undefined' || !document.addEventListener) return;
    this.visHooked = true;
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx || !this.masterGain) return;
      const now = this.ctx.currentTime;
      if (document.hidden) {
        this.hidden = true;
        this.masterGain.gain.cancelScheduledValues?.(now);
        this.masterGain.gain.setTargetAtTime(0.0001, now, 0.03);
        void this.ctx.suspend?.().catch(() => {});
      } else {
        this.hidden = false;
        this.restoreMasterGain();
        if (this.unlocked) {
          void this.ctx.resume?.().catch(() => {});
          this.nextStepTime = this.ctx.currentTime + 0.06;
        }
      }
    });
  }

  private ensureGraph(): boolean {
    if (this.ctx) return true;
    const AudioCtx =
      typeof window !== 'undefined'
        ? window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : typeof globalThis !== 'undefined'
        ? (globalThis as unknown as { AudioContext?: typeof AudioContext }).AudioContext
        : undefined;
    if (!AudioCtx) return false;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const masterGain = ctx.createGain();
      masterGain.gain.value = 1.0;
      masterGain.connect(ctx.destination);
      this.masterGain = masterGain;

      const comp = typeof ctx.createDynamicsCompressor === 'function' ? ctx.createDynamicsCompressor() : null;
      if (comp) {
        comp.threshold.value = -12;
        comp.knee.value = 14;
        comp.ratio.value = 6;
        comp.attack.value = 0.004;
        comp.release.value = 0.16;
        comp.connect(masterGain);
        this.compressor = comp;
      }

      const mainOut = comp || masterGain;

      const sfxBus = ctx.createGain();
      sfxBus.gain.value = 1.0;
      sfxBus.connect(mainOut);
      this.sfxBus = sfxBus;

      const uiBus = ctx.createGain();
      uiBus.gain.value = 0.78;
      uiBus.connect(mainOut);
      this.uiBus = uiBus;

      const ambientBus = ctx.createGain();
      ambientBus.gain.value = 0.0;
      ambientBus.connect(mainOut);
      this.ambientBus = ambientBus;

      const bgmBus = ctx.createGain();
      bgmBus.gain.value = 0.0;
      const bgmDuck = ctx.createGain();
      bgmDuck.gain.value = 1.0;
      const bgmFilter = typeof ctx.createBiquadFilter === 'function' ? ctx.createBiquadFilter() : null;
      bgmBus.connect(bgmDuck);
      if (bgmFilter) {
        bgmFilter.type = 'lowpass';
        bgmFilter.frequency.value = 5200;
        bgmFilter.Q.value = 0.6;
        bgmDuck.connect(bgmFilter);
        bgmFilter.connect(mainOut);
        this.bgmFilter = bgmFilter;
      } else {
        bgmDuck.connect(mainOut);
      }

      // Soft filtered echo send for lush BGM depth
      if (typeof ctx.createDelay === 'function' && typeof ctx.createBiquadFilter === 'function') {
        const delaySend = ctx.createGain();
        delaySend.gain.value = 0.22;
        const d1 = ctx.createDelay(1.0);
        d1.delayTime.value = 0.26;
        const dFilter = ctx.createBiquadFilter();
        dFilter.type = 'lowpass';
        dFilter.frequency.value = 1750;
        const fb = ctx.createGain();
        fb.gain.value = 0.24;
        delaySend.connect(d1);
        d1.connect(dFilter);
        dFilter.connect(bgmBus);
        dFilter.connect(fb);
        fb.connect(d1);
        this.bgmDelaySend = delaySend;
      }

      this.bgmBus = bgmBus;
      this.bgmDuckGain = bgmDuck;

      this.buildNoiseBuffers(ctx);
      this.hookVisibility();
      return true;
    } catch {
      return false;
    }
  }

  private buildNoiseBuffers(ctx: AudioContext): void {
    if (typeof ctx.createBuffer !== 'function') return;
    const sr = ctx.sampleRate || 44100;
    const lenW = Math.floor(sr * 1.5);
    const wBuf = ctx.createBuffer(1, lenW, sr);
    const wData = wBuf.getChannelData(0);
    for (let i = 0; i < lenW; i++) wData[i] = Math.random() * 2 - 1;
    this.whiteNoiseBuf = wBuf;

    const lenP = Math.floor(sr * 2.5);
    const pBuf = ctx.createBuffer(1, lenP, sr);
    const pData = pBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < lenP; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      pData[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.095;
      b6 = white * 0.115926;
    }
    this.pinkNoiseBuf = pBuf;
  }

  syncMusic(theme: BiomeTheme, settings: SettingsState, mood: BgmMood = this.lastMood): void {
    const themeChanged = this.lastMusicTheme !== theme;
    const moodChanged = this.lastMood !== mood;
    this.lastSettings = settings;
    this.lastTheme = theme;
    this.lastMusicTheme = theme;
    this.lastMood = mood;

    if (!this.unlocked) return;
    if (!this.ensureGraph() || !this.ctx || !this.bgmBus) return;
    if (this.ctx.state === 'suspended' && !this.hidden) {
      void this.ctx.resume().catch(() => {});
    }
    if (!this.hidden) {
      this.restoreMasterGain();
    }

    const now = this.ctx.currentTime;
    const muted = Boolean(settings.muted) || settings.musicVolume <= 0.01;
    const targetVol = muted ? 0.0001 : Math.max(0.001, Math.min(1, settings.musicVolume)) * 0.44;
    this.bgmBus.gain.setTargetAtTime(targetVol, now, 0.05);

    if (this.bgmFilter) {
      const cutoff = mood === 'title' ? 1850 : mood === 'play' ? 4200 : mood === 'tournament' ? 7200 : 5400;
      this.bgmFilter.frequency.setTargetAtTime(cutoff, now, 0.18);
    }

    if (muted) {
      this.stopMusicLoop();
      return;
    }

    if (themeChanged || moodChanged) {
      this.seqStep = 0;
      this.nextStepTime = now + 0.08;
    }
    this.startMusicLoop();
  }

  private startMusicLoop(): void {
    if (this.musicTimer !== null || !this.ctx) return;
    if (this.nextStepTime < this.ctx.currentTime) {
      this.nextStepTime = this.ctx.currentTime + 0.05;
    }
    const schedule = () => {
      if (!this.ctx || !this.lastSettings || this.lastSettings.muted || this.lastSettings.musicVolume <= 0.01 || this.hidden) {
        return;
      }
      if (this.ctx.state !== 'running') return;
      if (this.nextStepTime < this.ctx.currentTime - 0.25) {
        this.nextStepTime = this.ctx.currentTime + 0.05;
      }
      const spec = BIOME_BGM[this.lastMusicTheme] || BIOME_BGM.parkland;
      const moodTempo = this.lastMood === 'title' ? 0.92 : this.lastMood === 'tournament' ? 1.07 : 1.0;
      const eighthDur = 60 / (spec.bpm * moodTempo) / 2;

      while (this.nextStepTime < this.ctx.currentTime + 0.14) {
        this.scheduleBgmStep(this.nextStepTime, this.seqStep, spec, eighthDur);
        this.nextStepTime += eighthDur;
        this.seqStep = (this.seqStep + 1) % (spec.bars.length * spec.stepsPerBar);
      }
    };

    schedule();
    if (typeof window !== 'undefined' && window.setInterval) {
      this.musicTimer = window.setInterval(schedule, 40);
    }
  }

  private stopMusicLoop(): void {
    if (this.musicTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  private scheduleBgmStep(
    at: number,
    globalStep: number,
    spec: (typeof BIOME_BGM)['parkland'],
    stepDur: number
  ): void {
    if (!this.ctx || !this.bgmBus) return;
    const barIdx = Math.floor(globalStep / spec.stepsPerBar) % spec.bars.length;
    const step = globalStep % spec.stepsPerBar;
    const bar = spec.bars[barIdx];
    const mood = this.lastMood;

    // 1. Chord voicing (gentle arpeggiated feel or piano comp)
    if (spec.instrument === 'harp' || spec.instrument === 'nylon') {
      // Smooth broken arpeggio across bar steps
      const arpNote = bar.tones[step % bar.tones.length] * (step === spec.stepsPerBar - 1 ? 1.5 : 1);
      this.playBgmVoice(arpNote, at, stepDur * 1.65, spec.instrument === 'harp' ? 'triangle' : 'sine', 0.14, -0.22, true);
      if (step === 0) {
        for (let i = 0; i < 3; i++) {
          this.playBgmVoice(bar.tones[i], at + i * 0.04, stepDur * 3.8, 'sine', 0.09, 0.15, true);
        }
      }
    } else if (spec.instrument === 'bossa') {
      // Classic syncopated bossa comp pattern: hits on 0, 3, 6
      if (step === 0 || step === 3 || step === 6) {
        const dur = step === 3 ? stepDur * 2.2 : stepDur * 1.4;
        for (let i = 0; i < 3; i++) {
          this.playBgmVoice(bar.tones[i], at + i * 0.015, dur, 'sine', 0.1, 0.18, true);
        }
      }
    } else {
      // Parkland warm felt piano: staggered pad + light comp on step 4
      if (step === 0) {
        bar.tones.forEach((f, idx) => {
          this.playBgmVoice(f, at + idx * 0.035, stepDur * 6.5, idx === 0 ? 'triangle' : 'sine', 0.085, (idx - 1.5) * 0.12, true);
        });
      } else if (step === 4) {
        this.playBgmVoice(bar.tones[1], at, stepDur * 2.0, 'sine', 0.06, -0.15, true);
        this.playBgmVoice(bar.tones[2], at + 0.02, stepDur * 2.0, 'sine', 0.06, 0.15, true);
      }
    }

    // 2. Bassline (muted in 'title' for intimate calm opening)
    if (mood !== 'title') {
      if (spec.instrument === 'bossa') {
        if (step === 0 || step === 3 || step === 4 || step === 7) {
          const bf = step < 4 ? bar.bass[0] : bar.bass[1];
          this.playBgmBass(bf, at, stepDur * (step === 0 ? 2.4 : 1.1), 0.19);
        }
      } else if (spec.stepsPerBar === 6) {
        if (step === 0 || step === 3) {
          this.playBgmBass(step === 0 ? bar.bass[0] : bar.bass[1], at, stepDur * 2.5, 0.17);
        }
      } else {
        if (step === 0 || step === 4 || step === 6) {
          const bf = step === 4 ? bar.bass[1] : bar.bass[0];
          this.playBgmBass(bf, at, stepDur * (step === 0 ? 3.2 : 1.6), 0.16);
        }
      }
    }

    // 3. Tournament sustained orchestral warmth pad on downbeat
    if (mood === 'tournament' && step === 0) {
      this.playBgmVoice(bar.root * 2, at, stepDur * spec.stepsPerBar * 0.92, 'triangle', 0.09, -0.3, false);
      this.playBgmVoice(bar.tones[2], at + 0.03, stepDur * spec.stepsPerBar * 0.9, 'sine', 0.07, 0.3, false);
    }

    // 4. Lead Motif / Flute / Marimba (attenuated in 'play' so focus stays clear)
    const leadScale = mood === 'play' ? 0.55 : mood === 'title' ? 0.85 : 1.0;
    if (bar.melody) {
      const mStep = (barIdx * 3 + 2) % spec.stepsPerBar;
      if (step === 2 || step === mStep) {
        const freq = step === 2 ? bar.melody : bar.tones[3] * 1.5;
        const type: OscillatorType = spec.instrument === 'bossa' ? 'triangle' : 'sine';
        const dur = spec.instrument === 'bossa' ? stepDur * 1.1 : stepDur * 2.2;
        this.playBgmVoice(freq, at, dur, type, 0.095 * leadScale, 0.25, true);
      } else if (step === 5 && barIdx % 2 === 1) {
        this.playBgmVoice(bar.tones[2] * 2, at, stepDur * 1.6, 'sine', 0.07 * leadScale, -0.2, true);
      }
    }

    // 5. Whisper-soft brushed percussion (disabled in 'title')
    if (mood !== 'title') {
      if (spec.stepsPerBar === 6) {
        if (step === 0 || step === 3) this.playBgmBrush(at, 450, 0.055, 0.055);
        else if (step === 2 || step === 5) this.playBgmBrush(at, 5200, 0.03, 0.02);
      } else {
        if (step % 2 === 1) this.playBgmBrush(at, 5800, 0.032, mood === 'tournament' ? 0.034 : 0.022);
        if (step === 2 || step === 6) this.playBgmBrush(at, 1350, 0.025, 0.025);
      }
    }
  }

  private playBgmVoice(
    freq: number,
    at: number,
    dur: number,
    type: OscillatorType,
    level: number,
    pan: number,
    sendDelay: boolean
  ): void {
    if (!this.ctx || !this.bgmBus) return;
    try {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, at);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(level, at + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);

      let out: AudioNode = g;
      if (typeof this.ctx.createStereoPanner === 'function') {
        const p = this.ctx.createStereoPanner();
        p.pan.value = pan;
        g.connect(p);
        out = p;
      }
      osc.connect(g);
      out.connect(this.bgmBus);
      if (sendDelay && this.bgmDelaySend) {
        out.connect(this.bgmDelaySend);
      }
      osc.start(at);
      osc.stop(at + dur + 0.03);
    } catch {
      // Ignore audio node error
    }
  }

  private playBgmBass(freq: number, at: number, dur: number, level: number): void {
    if (!this.ctx || !this.bgmBus) return;
    try {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, at);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(level, at + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      if (typeof this.ctx.createBiquadFilter === 'function') {
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 320;
        osc.connect(lp);
        lp.connect(g);
      } else {
        osc.connect(g);
      }
      g.connect(this.bgmBus);
      osc.start(at);
      osc.stop(at + dur + 0.03);
    } catch {
      // Ignore audio node error
    }
  }

  private playBgmBrush(at: number, centerFreq: number, dur: number, level: number): void {
    if (!this.ctx || !this.bgmBus || !this.whiteNoiseBuf) return;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuf;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(level, at + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      if (typeof this.ctx.createBiquadFilter === 'function') {
        const bp = this.ctx.createBiquadFilter();
        bp.type = centerFreq < 800 ? 'lowpass' : 'bandpass';
        bp.frequency.value = centerFreq;
        bp.Q.value = centerFreq < 800 ? 0.9 : 1.8;
        src.connect(bp);
        bp.connect(g);
      } else {
        src.connect(g);
      }
      g.connect(this.bgmBus);
      src.start(at, Math.random() * 0.7, dur + 0.02);
    } catch {
      // Ignore audio node error
    }
  }

  updateAmbience(theme: BiomeTheme, windSpeed: number, timeOfDay: number, settings: SettingsState): void {
    this.lastTheme = theme;
    this.lastWindSpeed = windSpeed;
    this.lastTimeOfDay = timeOfDay;
    this.lastSettings = settings;
    if (!this.unlocked || !this.ensureGraph() || !this.ctx || !this.ambientBus) return;
    if (!this.hidden) {
      this.restoreMasterGain();
    }

    const now = this.ctx.currentTime;
    const ambVol = settings.ambientVolume ?? 0.45;
    const off = Boolean(settings.muted) || ambVol <= 0.01;
    const windNorm = Math.max(0.1, Math.min(1.0, windSpeed / 16));
    const targetBusGain = off ? 0.0001 : ambVol * (0.12 + windNorm * 0.14);
    this.ambientBus.gain.setTargetAtTime(targetBusGain, now, 0.25);

    if (off) {
      if (this.ambientAccentTimer !== null && typeof window !== 'undefined') {
        window.clearInterval(this.ambientAccentTimer);
        this.ambientAccentTimer = null;
      }
      return;
    }

    if (!this.ambientBedStarted && this.pinkNoiseBuf) {
      this.ambientBedStarted = true;
      try {
        const bed = this.ctx.createBufferSource();
        bed.buffer = this.pinkNoiseBuf;
        bed.loop = true;
        const wf = typeof this.ctx.createBiquadFilter === 'function' ? this.ctx.createBiquadFilter() : null;
        const wg = this.ctx.createGain();
        wg.gain.value = 0.55;
        if (wf) {
          wf.type = 'lowpass';
          wf.frequency.value = 420;
          wf.Q.value = 1.2;
          const lfo = this.ctx.createOscillator();
          const lfoGain = this.ctx.createGain();
          lfo.frequency.value = theme === 'links' || theme === 'tropical' ? 0.13 : 0.09;
          lfoGain.gain.value = 180;
          lfo.connect(lfoGain);
          lfoGain.connect(wf.frequency);
          lfo.start(now);
          this.ambientWindLfo = lfo;
          bed.connect(wf);
          wf.connect(wg);
          this.ambientWindFilter = wf;
        } else {
          bed.connect(wg);
        }
        this.ambientWindGain = wg;
        wg.connect(this.ambientBus);
        bed.start(now);
      } catch {
        // Ignore ambience bed error
      }
    }

    if (this.ambientWindLfo) {
      const lfoHz = theme === 'links' || theme === 'tropical' ? 0.13 : 0.09;
      this.ambientWindLfo.frequency.setTargetAtTime(lfoHz, now, 0.35);
    }

    if (this.ambientWindFilter) {
      const baseCut =
        theme === 'links'
          ? 520 + windNorm * 380
          : theme === 'tropical'
          ? 440 + windNorm * 280
          : theme === 'desert'
          ? 360 + windNorm * 260
          : 310 + windNorm * 240;
      this.ambientWindFilter.frequency.setTargetAtTime(baseCut, now, 0.4);
    }
    if (this.ambientWindGain) {
      this.ambientWindGain.gain.setTargetAtTime(0.45 + windNorm * 0.45, now, 0.4);
    }

    if (this.ambientAccentTimer === null && typeof window !== 'undefined' && window.setInterval) {
      this.ambientAccentTimer = window.setInterval(() => {
        if (!this.ctx || !this.ambientBus || !this.lastSettings || this.hidden) return;
        const av = this.lastSettings.ambientVolume ?? 0.45;
        if (this.lastSettings.muted || av <= 0.01 || this.ctx.state !== 'running') return;
        if (Math.random() > 0.55) return;
        this.playNatureAccent(this.lastTheme, this.lastTimeOfDay);
      }, 3400);
    }
  }

  private playNatureAccent(theme: BiomeTheme, timeOfDay: number): void {
    if (!this.ctx || !this.ambientBus) return;
    const now = this.ctx.currentTime;
    const dusk = timeOfDay >= 0.72;
    const pan = (Math.random() - 0.5) * 1.4;

    const emitSine = (f0: number, f1: number, dur: number, level: number, delay = 0) => {
      if (!this.ctx || !this.ambientBus) return;
      try {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f0, now + delay);
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, f1), now + delay + dur);
        g.gain.setValueAtTime(0.0001, now + delay);
        g.gain.linearRampToValueAtTime(level, now + delay + Math.min(0.025, dur * 0.25));
        g.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
        if (typeof this.ctx.createStereoPanner === 'function') {
          const p = this.ctx.createStereoPanner();
          p.pan.value = pan;
          g.connect(p);
          p.connect(this.ambientBus);
        } else {
          g.connect(this.ambientBus);
        }
        osc.connect(g);
        osc.start(now + delay);
        osc.stop(now + delay + dur + 0.02);
      } catch {
        // Ignore
      }
    };

    if (dusk && (theme === 'parkland' || theme === 'desert' || theme === 'tropical')) {
      // Soft evening cricket pulses
      for (let i = 0; i < 3; i++) {
        emitSine(theme === 'tropical' ? 2800 : 3950, theme === 'tropical' ? 2550 : 3900, 0.055, 0.055, i * 0.09);
      }
    } else if (theme === 'parkland') {
      // Gentle songbird chirp
      const f = 2400 + Math.random() * 900;
      emitSine(f, f * 1.28, 0.075, 0.07, 0);
      emitSine(f * 1.15, f * 1.42, 0.09, 0.065, 0.11);
    } else if (theme === 'tropical') {
      // Soft lagoon gull / tropical dove coo
      emitSine(1150, 920, 0.22, 0.075, 0);
      emitSine(940, 860, 0.28, 0.06, 0.26);
    } else if (theme === 'links') {
      // Distant coastal gull cry
      emitSine(1680, 1240, 0.34, 0.055, 0);
    }
  }

  private duckBgm(scale = 0.65, holdSec = 1.0): void {
    if (!this.ctx || !this.bgmDuckGain) return;
    const now = this.ctx.currentTime;
    this.bgmDuckGain.gain.cancelScheduledValues?.(now);
    this.bgmDuckGain.gain.setTargetAtTime(scale, now, 0.04);
    this.bgmDuckGain.gain.setTargetAtTime(1.0, now + holdSec, 0.32);
  }

  playSfx(key: SfxKey, settings: SettingsState, opts: SfxOptions = {}): void {
    if (settings.muted || settings.sfxVolume <= 0.01) return;
    if (!this.unlocked) return;
    if (!this.ensureGraph() || !this.ctx) return;
    if (this.hidden) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    this.restoreMasterGain();

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const cooldown = opts.cooldownMs ?? DEFAULT_COOLDOWNS[key] ?? 45;
    const lastMs = this.lastPlayedAt.get(key) ?? -1e9;
    if (cooldown > 0 && nowMs - lastMs < cooldown) return;

    const priority = opts.priority ?? 'normal';
    if (priority === 'low' && this.activeSfxVoices >= 7) return;
    if (priority === 'normal' && this.activeSfxVoices >= 14) return;

    this.lastPlayedAt.set(key, nowMs);
    const scale = Math.max(0.05, Math.min(1.5, opts.volumeScale ?? 1.0));
    const vol = Math.max(0.01, Math.min(1.0, settings.sfxVolume * scale));
    const delaySec = Math.max(0, (opts.delayMs ?? 0) / 1000);
    const jitter = opts.pitchJitter ?? (key.startsWith('place_') || key.startsWith('drop_') ? 0.05 : 0);
    const pitchMult = jitter > 0 ? 1 + (Math.random() - 0.5) * 2 * jitter : 1;

    this.playSynthSfx(key, vol, delaySec, pitchMult);
  }

  private playSynthSfx(key: SfxKey, vol: number, baseDelay: number, p: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime + baseDelay;
    const isUi = key.startsWith('ui_') || key === 'cash';
    const dest = (isUi ? this.uiBus : this.sfxBus) || this.compressor || this.ctx.destination;

    const trackVoice = (dur: number, fn: () => void) => {
      this.activeSfxVoices++;
      try {
        fn();
      } catch {
        this.activeSfxVoices = Math.max(0, this.activeSfxVoices - 1);
        return;
      }
      if (typeof window !== 'undefined' && window.setTimeout) {
        window.setTimeout(() => {
          this.activeSfxVoices = Math.max(0, this.activeSfxVoices - 1);
        }, Math.max(40, (baseDelay + dur) * 1000 + 30));
      } else {
        this.activeSfxVoices = Math.max(0, this.activeSfxVoices - 1);
      }
    };

    const tone = (
      f0: number,
      f1: number,
      dur: number,
      type: OscillatorType = 'sine',
      gainScale = 0.2,
      delay = 0,
      atk = 0.004
    ) => {
      if (!this.ctx) return;
      trackVoice(delay + dur, () => {
        if (!this.ctx) return;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        const t = now + delay;
        osc.type = type;
        osc.frequency.setValueAtTime(Math.max(25, f0 * p), t);
        osc.frequency.exponentialRampToValueAtTime(Math.max(25, f1 * p), t + dur);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(Math.max(0.001, vol * gainScale), t + Math.min(atk, dur * 0.4));
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        osc.connect(g);
        g.connect(dest);
        osc.start(t);
        osc.stop(t + dur + 0.02);
      });
    };

    const noise = (
      dur: number,
      filterType: BiquadFilterType,
      freq: number,
      q: number,
      gainScale: number,
      delay = 0,
      pink = false
    ) => {
      const buf = pink ? this.pinkNoiseBuf || this.whiteNoiseBuf : this.whiteNoiseBuf || this.pinkNoiseBuf;
      if (!this.ctx || !buf) return;
      trackVoice(delay + dur, () => {
        if (!this.ctx) return;
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        const g = this.ctx.createGain();
        const t = now + delay;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(Math.max(0.001, vol * gainScale), t + Math.min(0.006, dur * 0.3));
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        if (typeof this.ctx.createBiquadFilter === 'function') {
          const flt = this.ctx.createBiquadFilter();
          flt.type = filterType;
          flt.frequency.setValueAtTime(Math.max(50, freq * p), t);
          flt.Q.value = q;
          src.connect(flt);
          flt.connect(g);
        } else {
          src.connect(g);
        }
        g.connect(dest);
        src.start(t, Math.random() * 0.5, dur + 0.02);
      });
    };

    switch (key) {
      // === Golf Swings & Club Actions ===
      case 'drive':
        noise(0.11, 'bandpass', 2200, 1.4, 0.22, 0, false);
        tone(310, 88, 0.14, 'triangle', 0.32);
        tone(960, 410, 0.055, 'sine', 0.18);
        break;
      case 'iron':
        noise(0.08, 'bandpass', 2800, 1.8, 0.2, 0, false);
        tone(540, 195, 0.095, 'triangle', 0.25);
        break;
      case 'chip':
        noise(0.055, 'highpass', 2400, 1.0, 0.14, 0, false);
        tone(680, 320, 0.065, 'sine', 0.2);
        break;
      case 'putt':
        tone(460, 290, 0.055, 'sine', 0.17);
        tone(920, 620, 0.03, 'triangle', 0.08);
        break;
      case 'swing_sand':
        noise(0.24, 'bandpass', 1550, 0.9, 0.28, 0, true);
        tone(220, 110, 0.1, 'triangle', 0.14);
        break;
      case 'perfect_swing':
        tone(1046.5, 1318.5, 0.11, 'sine', 0.17, 0);
        tone(1568.0, 2093.0, 0.18, 'sine', 0.14, 0.045);
        break;
      case 'swing_start':
        tone(440, 587, 0.05, 'sine', 0.13);
        break;
      case 'swing_lock_power':
        tone(587, 784, 0.055, 'triangle', 0.15);
        break;
      case 'club_select':
        tone(760, 920, 0.045, 'triangle', 0.11);
        tone(1140, 1140, 0.04, 'sine', 0.08, 0.02);
        break;
      case 'shape_select':
        tone(520, 680, 0.05, 'sine', 0.11);
        break;
      case 'next_hole':
        tone(523.25, 659.25, 0.09, 'sine', 0.13);
        tone(783.99, 1046.5, 0.15, 'sine', 0.12, 0.06);
        break;

      // === Ball Flight, Impacts & Cup ===
      case 'ball_in_hole':
        this.duckBgm(0.68, 0.9);
        tone(920, 640, 0.055, 'triangle', 0.2, 0);
        tone(1180, 820, 0.06, 'sine', 0.16, 0.05);
        tone(1046.5, 1568.0, 0.22, 'sine', 0.22, 0.11);
        break;
      case 'drop_fairway':
        noise(0.045, 'lowpass', 720, 1.0, 0.16, 0, true);
        tone(145, 72, 0.065, 'sine', 0.15);
        break;
      case 'drop_green':
        noise(0.038, 'lowpass', 950, 1.0, 0.12, 0, true);
        tone(185, 105, 0.055, 'sine', 0.12);
        break;
      case 'drop_sand':
        noise(0.16, 'bandpass', 1750, 0.85, 0.18, 0, true);
        tone(135, 82, 0.075, 'sine', 0.09);
        break;
      case 'drop_water':
        noise(0.24, 'bandpass', 1100, 1.3, 0.24, 0, true);
        tone(280, 560, 0.12, 'sine', 0.14, 0.03);
        tone(420, 210, 0.16, 'sine', 0.12, 0.08);
        break;
      case 'drop_hard':
        tone(680, 420, 0.045, 'triangle', 0.16);
        tone(1120, 740, 0.04, 'sine', 0.1, 0.035);
        break;
      case 'ball_tree':
        noise(0.08, 'bandpass', 1850, 1.1, 0.18, 0, false);
        tone(210, 115, 0.08, 'triangle', 0.18);
        break;
      case 'ball_building':
        tone(160, 95, 0.1, 'triangle', 0.22);
        tone(340, 220, 0.07, 'sine', 0.12);
        break;
      case 'ball_stone':
        tone(820, 460, 0.06, 'triangle', 0.18);
        noise(0.04, 'highpass', 2200, 1.0, 0.12, 0, false);
        break;
      case 'penalty_oob':
        tone(440, 392, 0.14, 'triangle', 0.15, 0);
        tone(349, 293, 0.22, 'triangle', 0.15, 0.12);
        break;

      // === Scores & Celebrations ===
      case 'score_ace_eagle':
        this.duckBgm(0.6, 1.4);
        tone(523.25, 523.25, 0.11, 'triangle', 0.2, 0);
        tone(659.25, 659.25, 0.11, 'triangle', 0.2, 0.09);
        tone(783.99, 783.99, 0.12, 'triangle', 0.2, 0.18);
        tone(1046.5, 1046.5, 0.34, 'triangle', 0.22, 0.27);
        noise(0.55, 'bandpass', 1900, 0.7, 0.2, 0.12, false);
        break;
      case 'score_birdie':
        this.duckBgm(0.74, 1.0);
        tone(587.33, 587.33, 0.1, 'triangle', 0.18, 0);
        tone(783.99, 783.99, 0.12, 'triangle', 0.18, 0.09);
        tone(987.77, 987.77, 0.24, 'sine', 0.18, 0.18);
        noise(0.4, 'bandpass', 1800, 0.8, 0.16, 0.08, false);
        break;
      case 'score_par':
        noise(0.26, 'bandpass', 1650, 0.85, 0.13, 0, false);
        tone(523.25, 659.25, 0.14, 'sine', 0.12);
        break;
      case 'score_bogey':
        tone(392, 349, 0.15, 'sine', 0.12, 0);
        tone(329, 277, 0.22, 'triangle', 0.12, 0.12);
        break;
      case 'tada':
      case 'level_up':
      case 'tournament_win':
        this.duckBgm(0.6, 1.3);
        tone(523.25, 523.25, 0.11, 'triangle', 0.19, 0);
        tone(659.25, 659.25, 0.11, 'triangle', 0.19, 0.09);
        tone(783.99, 783.99, 0.13, 'triangle', 0.2, 0.18);
        tone(1046.5, 1046.5, 0.32, 'sine', 0.22, 0.27);
        break;
      case 'applause':
      case 'applause_good':
        noise(0.48, 'bandpass', 1750, 0.75, 0.19, 0, false);
        tone(659.25, 783.99, 0.18, 'sine', 0.11, 0.04);
        break;
      case 'applause_bad':
        tone(311, 261, 0.22, 'triangle', 0.12, 0);
        tone(246, 220, 0.24, 'sine', 0.1, 0.12);
        break;
      case 'happy_m':
        tone(280, 395, 0.14, 'triangle', 0.13, 0);
        tone(395, 440, 0.1, 'sine', 0.1, 0.08);
        break;
      case 'happy_f':
        tone(520, 740, 0.13, 'sine', 0.13, 0);
        tone(740, 880, 0.1, 'sine', 0.1, 0.08);
        break;
      case 'sad_m':
        tone(235, 165, 0.22, 'triangle', 0.12);
        break;
      case 'sad_f':
        tone(410, 290, 0.22, 'sine', 0.12);
        break;
      case 'skill_upgrade':
        tone(659.25, 987.77, 0.12, 'triangle', 0.17, 0);
        tone(987.77, 1318.5, 0.18, 'sine', 0.16, 0.08);
        break;

      // === Terrain, Holes & Sculpting ===
      case 'place_fairway':
        noise(0.065, 'bandpass', 1200, 1.1, 0.14, 0, true);
        tone(290, 360, 0.055, 'sine', 0.11);
        break;
      case 'place_green':
        noise(0.055, 'lowpass', 1400, 1.0, 0.11, 0, true);
        tone(420, 560, 0.06, 'sine', 0.12);
        break;
      case 'place_rough':
        noise(0.075, 'bandpass', 1650, 0.9, 0.14, 0, true);
        tone(220, 180, 0.055, 'triangle', 0.09);
        break;
      case 'place_bunker':
        noise(0.11, 'bandpass', 2100, 0.8, 0.15, 0, true);
        tone(175, 130, 0.06, 'sine', 0.08);
        break;
      case 'place_water':
        noise(0.14, 'bandpass', 1050, 1.4, 0.15, 0, true);
        tone(340, 520, 0.09, 'sine', 0.12, 0.02);
        break;
      case 'place_marsh':
        noise(0.11, 'bandpass', 880, 1.2, 0.15, 0, true);
        tone(240, 310, 0.075, 'sine', 0.1);
        break;
      case 'place_path':
        noise(0.04, 'bandpass', 2400, 1.5, 0.12, 0, false);
        tone(520, 340, 0.045, 'triangle', 0.13);
        break;
      case 'place_bridge':
        tone(160, 115, 0.09, 'triangle', 0.2);
        tone(320, 240, 0.07, 'sine', 0.12, 0.03);
        break;
      case 'place_flower':
        tone(659, 880, 0.07, 'sine', 0.11, 0);
        tone(987, 1174, 0.09, 'sine', 0.1, 0.04);
        break;
      case 'place_rock':
        noise(0.065, 'lowpass', 900, 1.1, 0.16, 0, true);
        tone(190, 95, 0.08, 'triangle', 0.19);
        break;
      case 'sculpt_raise':
        noise(0.09, 'lowpass', 650, 1.0, 0.15, 0, true);
        tone(145, 235, 0.1, 'triangle', 0.16);
        break;
      case 'sculpt_lower':
        noise(0.09, 'lowpass', 600, 1.0, 0.15, 0, true);
        tone(235, 135, 0.1, 'triangle', 0.16);
        break;
      case 'sculpt_level':
        noise(0.08, 'bandpass', 950, 1.1, 0.13, 0, true);
        tone(220, 220, 0.08, 'sine', 0.12);
        break;
      case 'clear_turf':
        noise(0.085, 'highpass', 1400, 0.9, 0.12, 0, true);
        tone(310, 175, 0.07, 'sine', 0.1);
        break;
      case 'place_tee':
        tone(620, 480, 0.055, 'triangle', 0.16);
        tone(880, 1046, 0.08, 'sine', 0.12, 0.04);
        break;
      case 'move_pin':
        tone(940, 720, 0.06, 'sine', 0.16);
        break;
      case 'hole_created':
        this.duckBgm(0.72, 1.0);
        tone(523.25, 523.25, 0.09, 'triangle', 0.17, 0);
        tone(659.25, 659.25, 0.09, 'triangle', 0.17, 0.08);
        tone(783.99, 1046.5, 0.24, 'sine', 0.2, 0.16);
        break;
      case 'delete_hole':
        tone(340, 180, 0.13, 'triangle', 0.14);
        break;

      // === Scenery, Buildings, Staff & Economy ===
      case 'tree_sprout':
        noise(0.09, 'bandpass', 2300, 1.1, 0.12, 0, true);
        tone(360, 580, 0.085, 'sine', 0.14, 0.01);
        break;
      case 'place_prop':
        tone(440, 330, 0.055, 'triangle', 0.15);
        break;
      case 'place_fountain':
        tone(240, 160, 0.09, 'triangle', 0.16);
        noise(0.18, 'bandpass', 1800, 1.2, 0.15, 0.03, true);
        tone(784, 1046, 0.12, 'sine', 0.12, 0.05);
        break;
      case 'place_landmark':
        tone(175, 130, 0.14, 'triangle', 0.22, 0);
        tone(523.25, 659.25, 0.14, 'sine', 0.15, 0.05);
        tone(783.99, 987.77, 0.22, 'sine', 0.14, 0.12);
        break;
      case 'place_building':
        noise(0.09, 'lowpass', 750, 1.0, 0.18, 0, true);
        tone(155, 255, 0.14, 'triangle', 0.22);
        tone(330, 495, 0.16, 'sine', 0.16, 0.06);
        break;
      case 'move_building':
        tone(220, 310, 0.11, 'triangle', 0.16);
        tone(440, 520, 0.1, 'sine', 0.11, 0.05);
        break;
      case 'demolish_building':
        noise(0.16, 'lowpass', 820, 0.9, 0.2, 0, true);
        tone(190, 95, 0.15, 'triangle', 0.17);
        tone(1046, 1318, 0.11, 'sine', 0.12, 0.11);
        break;
      case 'upgrade_building':
      case 'upgrade_staff':
        tone(523.25, 659.25, 0.085, 'triangle', 0.17, 0);
        tone(783.99, 1046.5, 0.16, 'sine', 0.18, 0.075);
        break;
      case 'hire_staff':
        tone(587.33, 739.99, 0.08, 'sine', 0.15, 0);
        tone(880, 880, 0.14, 'sine', 0.15, 0.07);
        break;
      case 'fire_staff':
        tone(310, 210, 0.14, 'triangle', 0.12);
        break;
      case 'assign_zone':
        tone(740, 988, 0.08, 'sine', 0.14);
        break;
      case 'land_expand':
        this.duckBgm(0.68, 1.1);
        tone(392, 392, 0.1, 'triangle', 0.18, 0);
        tone(523.25, 523.25, 0.1, 'triangle', 0.18, 0.08);
        tone(659.25, 783.99, 0.28, 'sine', 0.2, 0.16);
        break;
      case 'cash':
        tone(987.77, 1318.5, 0.085, 'sine', 0.16, 0);
        tone(1318.5, 1760.0, 0.15, 'sine', 0.16, 0.075);
        break;
      case 'day_profit':
        tone(523.25, 659.25, 0.11, 'sine', 0.12, 0);
        tone(783.99, 1046.5, 0.18, 'sine', 0.12, 0.09);
        break;
      case 'day_loss':
        tone(349.23, 293.66, 0.18, 'sine', 0.11);
        break;

      // === UI & Menu Feedback ===
      case 'ui_click':
        tone(560, 680, 0.045, 'sine', 0.13);
        break;
      case 'ui_tick':
        tone(720, 800, 0.032, 'sine', 0.09);
        break;
      case 'ui_select':
        tone(480, 640, 0.055, 'sine', 0.13);
        break;
      case 'ui_wrong':
        tone(260, 195, 0.13, 'triangle', 0.14, 0);
        tone(210, 155, 0.14, 'sine', 0.12, 0.08);
        break;
      case 'ui_rotate':
        noise(0.03, 'bandpass', 2600, 1.5, 0.09, 0, false);
        tone(420, 560, 0.045, 'triangle', 0.11);
        break;
      case 'ui_toggle_on':
        tone(520, 740, 0.055, 'sine', 0.12);
        break;
      case 'ui_toggle_off':
        tone(640, 440, 0.055, 'sine', 0.11);
        break;
      case 'ui_modal_open':
        tone(440, 660, 0.08, 'sine', 0.11);
        break;
      case 'ui_modal_close':
        tone(580, 400, 0.075, 'sine', 0.1);
        break;
      case 'ui_undo':
        tone(620, 440, 0.065, 'triangle', 0.12);
        break;
      case 'ui_redo':
        tone(440, 620, 0.065, 'triangle', 0.12);
        break;
      case 'ui_save':
        tone(659, 880, 0.075, 'sine', 0.14, 0);
        tone(880, 1174, 0.12, 'sine', 0.13, 0.065);
        break;
      case 'ui_load':
        tone(523, 784, 0.09, 'sine', 0.13, 0);
        tone(784, 1046, 0.14, 'sine', 0.13, 0.07);
        break;
      case 'ui_cancel':
        tone(420, 300, 0.06, 'sine', 0.1);
        break;
    }
  }
}

export const audioEngine = new AudioEngine();
