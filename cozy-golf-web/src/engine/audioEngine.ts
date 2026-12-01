import { BIOMES } from '../data/catalog';
import type { AssetMode, BiomeTheme, SettingsState } from '../types';
import { resolveOriginalAssetUrl } from './embeddedAssets';

export type SfxKey =
  | 'drive'
  | 'iron'
  | 'chip'
  | 'putt'
  | 'drop_fairway'
  | 'drop_sand'
  | 'drop_water'
  | 'ball_in_hole'
  | 'ball_tree'
  | 'perfect_swing'
  | 'place_fairway'
  | 'place_green'
  | 'place_bunker'
  | 'place_water'
  | 'place_rough'
  | 'place_building'
  | 'place_path'
  | 'place_bridge'
  | 'ui_click'
  | 'ui_wrong'
  | 'cash'
  | 'tree_sprout'
  | 'tada'
  | 'applause'
  | 'applause_good'
  | 'applause_bad'
  | 'happy_m'
  | 'sad_m'
  | 'happy_f'
  | 'sad_f';

const ORIGINAL_IN_MIXED = new Set<SfxKey>([
  'drive',
  'iron',
  'chip',
  'putt',
  'drop_fairway',
  'drop_sand',
  'drop_water',
  'ball_in_hole',
  'ball_tree',
  'perfect_swing',
  'applause',
  'applause_good',
  'applause_bad',
  'happy_m',
  'sad_m',
  'happy_f',
  'sad_f',
  'tada',
]);

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private musicEl: HTMLAudioElement | null = null;
  private currentTrack = '';
  private synthMusicTimer: number | null = null;
  private synthChordIdx = 0;
  private unlocked = false;
  private lastSettings: SettingsState | null = null;
  private lastTheme: BiomeTheme = 'parkland';

  unlock(): void {
    if (this.unlocked) return;
    this.unlocked = true;
    try {
      this.ctx = new AudioContext();
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
    } catch {
      // AudioContext unavailable
    }
    if (this.lastSettings) {
      this.syncMusic(this.lastTheme, this.lastSettings);
    }
  }

  private resolveAudioMode(_settings: SettingsState): AssetMode {
    return 'modern';
  }

  playSfx(key: SfxKey, settings: SettingsState): void {
    if (settings.muted || settings.sfxVolume <= 0.01) return;
    if (!this.unlocked) return;

    const mode = this.resolveAudioMode(settings);
    const useOriginal = mode === 'original' || (mode === 'mixed' && ORIGINAL_IN_MIXED.has(key));

    if (useOriginal) {
      this.playWav(key, settings.sfxVolume);
    } else {
      this.playSynthSfx(key, settings.sfxVolume);
    }
  }

  private playWav(key: string, volume: number): void {
    try {
      const el = new Audio(resolveOriginalAssetUrl(`sounds/${key}.wav`));
      el.volume = Math.max(0, Math.min(1, volume));
      void el.play().catch(() => {});
    } catch {
      // Ignore playback interruption
    }
  }

  syncMusic(theme: BiomeTheme, settings: SettingsState): void {
    this.lastSettings = settings;
    this.lastTheme = theme;
    if (!this.unlocked) return;

    const mode = this.resolveAudioMode(settings);
    if (settings.muted || settings.musicVolume <= 0.01) {
      this.stopOriginalMusic();
      this.stopSynthMusic();
      return;
    }

    if (mode === 'original') {
      this.stopSynthMusic();
      const track = BIOMES[theme].musicTrack;
      if (this.currentTrack !== track || !this.musicEl) {
        this.stopOriginalMusic();
        this.currentTrack = track;
        this.musicEl = new Audio(resolveOriginalAssetUrl(`sounds/${track}.wav`));
        this.musicEl.loop = true;
        this.musicEl.volume = settings.musicVolume * 0.55;
        void this.musicEl.play().catch(() => {});
      } else {
        this.musicEl.volume = settings.musicVolume * 0.55;
        if (this.musicEl.paused) void this.musicEl.play().catch(() => {});
      }
    } else {
      this.stopOriginalMusic();
      this.startSynthMusic(theme, settings);
    }
  }

  private stopOriginalMusic(): void {
    if (this.musicEl) {
      this.musicEl.pause();
      this.musicEl = null;
      this.currentTrack = '';
    }
  }

  private startSynthMusic(theme: BiomeTheme, _settings: SettingsState): void {
    if (this.synthMusicTimer !== null) return;
    const playStep = () => {
      if (!this.lastSettings || this.lastSettings.muted || this.lastSettings.musicVolume <= 0.01) return;
      const mode = this.resolveAudioMode(this.lastSettings);
      if (mode === 'original') return;
      if (!this.ctx || this.ctx.state !== 'running') return;

      const chordsByTheme: Record<BiomeTheme, number[][]> = {
        parkland: [
          [261.63, 329.63, 392.0, 493.88],
          [220.0, 261.63, 329.63, 392.0],
          [174.61, 220.0, 261.63, 329.63],
          [196.0, 246.94, 293.66, 392.0],
        ],
        desert: [
          [220.0, 261.63, 329.63, 440.0],
          [196.0, 246.94, 293.66, 392.0],
          [174.61, 220.0, 261.63, 349.23],
          [164.81, 207.65, 246.94, 329.63],
        ],
        links: [
          [293.66, 369.99, 440.0, 587.33],
          [246.94, 293.66, 369.99, 440.0],
          [196.0, 246.94, 293.66, 440.0],
          [220.0, 277.18, 329.63, 440.0],
        ],
        tropical: [
          [261.63, 329.63, 392.0, 523.25],
          [293.66, 349.23, 440.0, 523.25],
          [246.94, 293.66, 392.0, 493.88],
          [261.63, 329.63, 392.0, 440.0],
        ],
      };

      const chords = chordsByTheme[this.lastTheme ?? theme];
      const chord = chords[this.synthChordIdx % chords.length];
      this.synthChordIdx++;

      const now = this.ctx.currentTime;
      const vol = this.lastSettings.musicVolume * 0.045;
      chord.forEach((freq, idx) => {
        if (!this.ctx) return;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = idx === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.08);
        gain.gain.setValueAtTime(0.0001, now + idx * 0.08);
        gain.gain.linearRampToValueAtTime(vol, now + idx * 0.08 + 0.35);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 3.4);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now + idx * 0.08);
        osc.stop(now + 3.5);
      });
    };

    playStep();
    this.synthMusicTimer = window.setInterval(playStep, 3600);
  }

  private stopSynthMusic(): void {
    if (this.synthMusicTimer !== null) {
      window.clearInterval(this.synthMusicTimer);
      this.synthMusicTimer = null;
    }
  }

  private playSynthSfx(key: SfxKey, vol: number): void {
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    const now = this.ctx.currentTime;

    const tone = (
      freq: number,
      endFreq: number,
      dur: number,
      type: OscillatorType = 'sine',
      gainScale = 0.2,
      delay = 0
    ) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + delay);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + delay + dur);
      g.gain.setValueAtTime(Math.max(0.001, vol * gainScale), now + delay);
      g.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.02);
    };

    switch (key) {
      case 'drive':
      case 'perfect_swing':
        tone(340, 95, 0.14, 'triangle', 0.3);
        tone(920, 420, 0.06, 'sine', 0.18);
        break;
      case 'iron':
      case 'chip':
        tone(520, 180, 0.1, 'triangle', 0.25);
        break;
      case 'putt':
        tone(420, 260, 0.06, 'sine', 0.16);
        break;
      case 'ball_in_hole':
        tone(880, 660, 0.07, 'triangle', 0.2, 0);
        tone(1046, 1318, 0.18, 'sine', 0.22, 0.08);
        break;
      case 'drop_water':
        tone(320, 110, 0.22, 'sawtooth', 0.14);
        tone(180, 70, 0.28, 'sine', 0.16, 0.04);
        break;
      case 'drop_sand':
      case 'place_bunker':
        tone(170, 90, 0.12, 'sawtooth', 0.09);
        break;
      case 'ball_tree':
        tone(220, 120, 0.09, 'square', 0.14);
        break;
      case 'cash':
        tone(987, 1318, 0.09, 'sine', 0.18, 0);
        tone(1318, 1760, 0.16, 'sine', 0.18, 0.08);
        break;
      case 'tada':
      case 'applause':
      case 'applause_good':
        tone(523, 523, 0.12, 'triangle', 0.18, 0);
        tone(659, 659, 0.12, 'triangle', 0.18, 0.1);
        tone(784, 784, 0.26, 'triangle', 0.2, 0.2);
        break;
      case 'ui_wrong':
      case 'applause_bad':
      case 'sad_m':
      case 'sad_f':
        tone(240, 150, 0.2, 'sawtooth', 0.14);
        break;
      case 'happy_m':
      case 'happy_f':
        tone(520, 740, 0.14, 'sine', 0.14);
        break;
      case 'place_building':
        tone(160, 260, 0.14, 'triangle', 0.22);
        tone(320, 480, 0.16, 'sine', 0.16, 0.06);
        break;
      default:
        tone(520, 620, 0.055, 'sine', 0.12);
        break;
    }
  }
}

export const audioEngine = new AudioEngine();
