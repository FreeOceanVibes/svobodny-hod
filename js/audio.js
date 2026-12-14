/**
 * audio.js — Студийный Web Audio движок для «Свободного хода»
 * Нативный ES2022, без зависимостей.
 */

export const SCALES = {
  pentatonic: {
    id: 'pentatonic',
    name: 'Пентатоника',
    rootName: 'D',
    semitones: [0, 2, 4, 7, 9],
  },
  lydian: {
    id: 'lydian',
    name: 'Лидийский',
    rootName: 'F',
    semitones: [0, 2, 4, 6, 7, 9, 11],
  },
  hirajoshi: {
    id: 'hirajoshi',
    name: 'Хирадзёси',
    rootName: 'D',
    semitones: [0, 2, 3, 7, 8],
  },
  dorian: {
    id: 'dorian',
    name: 'Дорийский',
    rootName: 'D',
    semitones: [0, 2, 3, 5, 7, 9, 10],
  },
};

export const VOICES = {
  harp: { id: 'harp', name: 'Арфа' },
  felt: { id: 'felt', name: 'Фетр' },
  crystal: { id: 'crystal', name: 'Кристалл' },
};

const ROOT_PITCH_CLASS = {
  C: 0,
  'C#': 1,
  Db: 1,
  D: 2,
  'D#': 3,
  Eb: 3,
  E: 4,
  F: 5,
  'F#': 6,
  Gb: 6,
  G: 7,
  'G#': 8,
  Ab: 8,
  A: 9,
  'A#': 10,
  Bb: 10,
  B: 11,
};

const NOTE_NAMES_SHARP = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

const MIN_MIDI = 50; // D3 (~146.83 Hz)
const MAX_MIDI = 81; // A5 (880.00 Hz)

const scaleTableCache = new Map();

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function midiToNoteName(midi) {
  const pc = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES_SHARP[pc]}${octave}`;
}

function getScaleNotes(scaleId) {
  const key = SCALES[scaleId] ? scaleId : 'pentatonic';
  if (scaleTableCache.has(key)) {
    return scaleTableCache.get(key);
  }
  const scale = SCALES[key];
  const rootPc = ROOT_PITCH_CLASS[scale.rootName] ?? 2;
  const semiSet = new Set(scale.semitones.map((s) => ((s % 12) + 12) % 12));
  const notes = [];

  for (let midi = MIN_MIDI; midi <= MAX_MIDI; midi++) {
    const rel = (((midi - rootPc) % 12) + 12) % 12;
    if (semiSet.has(rel)) {
      notes.push({
        midi,
        freq: midiToFreq(midi),
        noteName: midiToNoteName(midi),
      });
    }
  }

  scaleTableCache.set(key, notes);
  return notes;
}

/**
 * Переводит длину струны в пикселях в ноту выбранного лада.
 * Короткая (~40px) — высокая (до A5), длинная (~55% от maxDim) — глубокая (до D3).
 */
export function lengthToNote(lengthPx, maxDim = 900, scaleId = 'pentatonic') {
  const notes = getScaleNotes(scaleId);
  const minLen = 40;
  const safeMaxDim = Number.isFinite(maxDim) && maxDim > 0 ? maxDim : 900;
  const maxLen = Math.max(minLen + 120, safeMaxDim * 0.55);
  const clamped = Math.max(minLen, Math.min(maxLen, Number.isFinite(lengthPx) ? lengthPx : minLen));

  // Логарифмическое соответствие: акустическая высота линейна по log(длины)
  const norm = Math.log(clamped / minLen) / Math.log(maxLen / minLen);
  const pitchT = 1 - norm; // 1 = короткая/высокая, 0 = длинная/низкая
  const index = Math.max(0, Math.min(notes.length - 1, Math.round(pitchT * (notes.length - 1))));
  const note = notes[index];

  return {
    freq: note.freq,
    noteName: note.noteName,
    midi: note.midi,
    index,
  };
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * Алгоритмический стерео-импульс для мягкого камерного пространства (2.6 с).
 */
function createReverbImpulse(ctx, durationSec = 2.6) {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * durationSec);
  const impulse = ctx.createBuffer(2, length, sampleRate);
  const preDelaySamples = Math.floor(sampleRate * 0.016);

  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp1 = 0;
    let lp2 = 0;
    // Небольшая разница фаз/затухания для естественного стереообраза
    const decayPower = ch === 0 ? 3.25 : 3.35;

    for (let i = preDelaySamples; i < length; i++) {
      const t = (i - preDelaySamples) / (length - preDelaySamples);
      // Гладкое нарастание ранних отражений (18ms)
      const fadeIn = Math.min(1, (i - preDelaySamples) / (sampleRate * 0.018));
      const env = fadeIn * Math.pow(1 - t, decayPower);
      const white = Math.random() * 2 - 1;
      // Прогрессивное высокочастотное поглощение стен зала
      const damp = 0.22 + (1 - t) * 0.38;
      lp1 += damp * (white - lp1);
      lp2 += 0.32 * (lp1 - lp2);
      data[i] = lp2 * env * 0.65;
    }

    // Несколько мягких ранних отражений в первые 55 мс
    const earlyMs = ch === 0 ? [19, 31, 47] : [23, 37, 53];
    for (let k = 0; k < earlyMs.length; k++) {
      const idx = Math.floor((earlyMs[k] / 1000) * sampleRate);
      if (idx < length) {
        data[idx] += (k % 2 === 0 ? 1 : -1) * (0.14 / (k + 1));
      }
    }
  }

  return impulse;
}

/**
 * Настоящий синтез Karplus-Strong в AudioBuffer с дробной задержкой
 * для точной настройки высоты даже в верхнем регистре.
 */
function synthesizeKarplusStrongBuffer(ctx, freq, brightness = 0.65) {
  const sampleRate = ctx.sampleRate;
  const duration = clamp(2.9 * Math.pow(220 / Math.max(80, freq), 0.34), 1.35, 3.4);
  const totalSamples = Math.floor(sampleRate * duration);
  const buffer = ctx.createBuffer(1, totalSamples, sampleRate);
  const out = buffer.getChannelData(0);

  // Компенсация 0.5-сэмпловой фазовой задержки фильтра усреднения
  const periodFloat = Math.max(4, sampleRate / freq - 0.5);
  const pInt = Math.floor(periodFloat);
  const frac = periodFloat - pInt;
  const ringLen = pInt + 2;
  const ring = new Float32Array(ringLen);

  // Тёплое возбуждение: мягко отфильтрованный шум с учётом точки щипка (~1/4 струны)
  let prevNoise = 0;
  const smooth = clamp(0.18 + brightness * 0.45, 0.15, 0.72);
  let mean = 0;
  for (let i = 0; i < pInt; i++) {
    const raw = Math.random() * 2 - 1;
    prevNoise += smooth * (raw - prevNoise);
    // Лёгкий треугольный контур натяжения даёт живую «деревянную» опору
    const u = i / pInt;
    const pluckShape = u < 0.24 ? u / 0.24 : (1 - u) / 0.76;
    ring[i] = prevNoise * 0.78 + (pluckShape * 2 - 1) * 0.22;
    mean += ring[i];
  }
  // Убираем DC-смещение
  mean /= pInt;
  for (let i = 0; i < pInt; i++) {
    ring[i] -= mean;
  }

  // Частотно-зависимое затухание: бас поёт дольше, верха мягче
  const baseDecay = freq < 260 ? 0.9968 : freq < 520 ? 0.9956 : 0.9938;
  // Лёгкое смешивание предыдущего и текущего (регулировка яркости струны)
  const blend = clamp(0.46 + (1 - brightness) * 0.08, 0.42, 0.54);

  let writeIdx = 0;
  let lastFiltered = 0;
  let peak = 0;

  for (let i = 0; i < totalSamples; i++) {
    const r0 = (writeIdx - pInt + ringLen) % ringLen;
    const r1 = (writeIdx - pInt - 1 + ringLen) % ringLen;
    // Линейная интерполяция дробного периода
    const delayed = ring[r0] * (1 - frac) + ring[r1] * frac;
    const filtered = baseDecay * (delayed * (1 - blend) + lastFiltered * blend);
    lastFiltered = delayed;

    const sample = i < pInt ? ring[i] : filtered;
    ring[writeIdx] = sample;
    writeIdx = (writeIdx + 1) % ringLen;

    out[i] = sample;
    const abs = Math.abs(sample);
    if (abs > peak) peak = abs;
  }

  // Нормализация и мягкие края (без щелчков)
  const norm = peak > 1e-4 ? 0.86 / peak : 1;
  const attackSamples = Math.min(totalSamples, Math.floor(sampleRate * 0.0035));
  const releaseStart = Math.floor(totalSamples * 0.82);
  const releaseLen = Math.max(1, totalSamples - releaseStart);

  for (let i = 0; i < totalSamples; i++) {
    let env = norm;
    if (i < attackSamples) {
      env *= i / attackSamples;
    } else if (i >= releaseStart) {
      const rt = (i - releaseStart) / releaseLen;
      env *= 1 - rt * rt;
    }
    out[i] *= env;
  }

  return buffer;
}

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this._enabled = false;
    this.scaleId = 'pentatonic';
    this.voiceId = 'harp';
    this.echoAmount = 0.42;

    this.voiceBus = null;
    this.dryGain = null;
    this.reverbSend = null;
    this.delaySend = null;
    this.delayFbL = null;
    this.delayFbR = null;
    this.masterGain = null;
    this.compressor = null;
    this.analyser = null;

    this.activeVoices = 0;
    this.maxVoices = 24;
    this.lastFreqTime = new Map();
    this.ksCache = new Map();
    this.noiseBuffer = null;
  }

  get isEnabled() {
    return Boolean(this._enabled && this.ctx && this.ctx.state !== 'closed');
  }

  async unlock() {
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return false;
        this.ctx = new AudioCtx();
        this._buildMasterGraph();
      }
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      if (this._enabled && this.masterGain) {
        const now = this.ctx.currentTime;
        this.masterGain.gain.setTargetAtTime(0.82, now, 0.035);
      }
      return this.ctx.state === 'running';
    } catch {
      return false;
    }
  }

  _buildMasterGraph() {
    const ctx = this.ctx;

    this.voiceBus = ctx.createGain();
    this.voiceBus.gain.value = 1.0;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this._enabled ? 0.82 : 0.0001;

    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -14;
    this.compressor.knee.value = 20;
    this.compressor.ratio.value = 4.5;
    this.compressor.attack.value = 0.006;
    this.compressor.release.value = 0.18;

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.82;

    // Мастер-тракт: masterGain -> DynamicsCompressor -> Analyser -> destination
    this.masterGain.connect(this.compressor);
    this.compressor.connect(this.analyser);
    this.analyser.connect(ctx.destination);

    // Прямой сигнал
    this.dryGain = ctx.createGain();
    this.dryGain.gain.value = 0.92;
    this.voiceBus.connect(this.dryGain);
    this.dryGain.connect(this.masterGain);

    // Параллельная шина реверберации (2.6s алгоритмический стерео-импульс)
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = this._computeReverbGain(this.echoAmount);

    const convolver = ctx.createConvolver();
    convolver.buffer = createReverbImpulse(ctx, 2.6);

    const reverbHpf = ctx.createBiquadFilter();
    reverbHpf.type = 'highpass';
    reverbHpf.frequency.value = 130;

    this.voiceBus.connect(this.reverbSend);
    this.reverbSend.connect(convolver);
    convolver.connect(reverbHpf);
    reverbHpf.connect(this.masterGain);

    // Параллельный тёплый стерео-дилей с lowpass в обратной связи
    this.delaySend = ctx.createGain();
    this.delaySend.gain.value = this._computeDelayGain(this.echoAmount);

    const delayL = ctx.createDelay(1.0);
    const delayR = ctx.createDelay(1.0);
    delayL.delayTime.value = 0.31;
    delayR.delayTime.value = 0.43;

    const lpL = ctx.createBiquadFilter();
    lpL.type = 'lowpass';
    lpL.frequency.value = 1850;
    lpL.Q.value = 0.6;

    const lpR = ctx.createBiquadFilter();
    lpR.type = 'lowpass';
    lpR.frequency.value = 1650;
    lpR.Q.value = 0.6;

    this.delayFbL = ctx.createGain();
    this.delayFbR = ctx.createGain();
    const fb = this._computeFeedback(this.echoAmount);
    this.delayFbL.gain.value = fb;
    this.delayFbR.gain.value = fb;

    const merger = ctx.createChannelMerger(2);

    this.voiceBus.connect(this.delaySend);
    this.delaySend.connect(delayL);
    this.delaySend.connect(delayR);

    // Перекрёстная тёплая обратная связь
    delayL.connect(lpL);
    lpL.connect(this.delayFbL);
    this.delayFbL.connect(delayR);

    delayR.connect(lpR);
    lpR.connect(this.delayFbR);
    this.delayFbR.connect(delayL);

    lpL.connect(merger, 0, 0);
    lpR.connect(merger, 0, 1);
    merger.connect(this.masterGain);

    // Короткий буфер шума для молоточка «Фетра» и реле Braun
    const noiseLen = Math.floor(ctx.sampleRate * 0.08);
    this.noiseBuffer = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const nd = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) {
      nd[i] = Math.random() * 2 - 1;
    }
  }

  _computeReverbGain(amount) {
    return 0.08 + amount * 0.64;
  }

  _computeDelayGain(amount) {
    return amount * 0.36;
  }

  _computeFeedback(amount) {
    return 0.16 + amount * 0.34; // <= 0.50, никогда не заводится
  }

  setEnabled(bool) {
    this._enabled = Boolean(bool);
    if (this._enabled) {
      this.unlock();
      if (this.ctx && this.masterGain) {
        const now = this.ctx.currentTime;
        this.masterGain.gain.setTargetAtTime(0.82, now, 0.04);
      }
    } else if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.setTargetAtTime(0.0001, now, 0.045);
    }
  }

  setScale(scaleId) {
    if (SCALES[scaleId]) {
      this.scaleId = scaleId;
    }
  }

  setVoice(voiceId) {
    if (VOICES[voiceId]) {
      this.voiceId = voiceId;
    }
  }

  setEcho(amount) {
    this.echoAmount = clamp(Number(amount) || 0, 0, 1);
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.reverbSend) {
      this.reverbSend.gain.setTargetAtTime(this._computeReverbGain(this.echoAmount), now, 0.06);
    }
    if (this.delaySend) {
      this.delaySend.gain.setTargetAtTime(this._computeDelayGain(this.echoAmount), now, 0.06);
    }
    const fb = this._computeFeedback(this.echoAmount);
    if (this.delayFbL) this.delayFbL.gain.setTargetAtTime(fb, now, 0.06);
    if (this.delayFbR) this.delayFbR.gain.setTargetAtTime(fb, now, 0.06);
  }

  _createPanner(pan) {
    const ctx = this.ctx;
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = clamp(pan, -0.85, 0.85);
      panner.connect(this.voiceBus);
      return panner;
    }
    const fallback = ctx.createGain();
    fallback.connect(this.voiceBus);
    return fallback;
  }

  _getKarplusBuffer(freq, velocity) {
    const freqKey = Math.round(freq * 10);
    const velBucket = velocity < 0.45 ? 0 : velocity < 0.78 ? 1 : 2;
    const key = `${freqKey}_${velBucket}`;
    if (this.ksCache.has(key)) {
      return this.ksCache.get(key);
    }
    const brightness = velBucket === 0 ? 0.42 : velBucket === 1 ? 0.65 : 0.85;
    const buf = synthesizeKarplusStrongBuffer(this.ctx, freq, brightness);
    if (this.ksCache.size >= 72) {
      const oldestKey = this.ksCache.keys().next().value;
      this.ksCache.delete(oldestKey);
    }
    this.ksCache.set(key, buf);
    return buf;
  }

  pluck({ freq, velocity = 0.7, pan = 0, voice } = {}) {
    if (!this._enabled || !this.ctx || this.ctx.state !== 'running') return;
    if (!Number.isFinite(freq) || freq < 40) return;

    const now = this.ctx.currentTime;
    const safeFreq = clamp(freq, 65, 3200);
    const safeVel = clamp(Number.isFinite(velocity) ? velocity : 0.7, 0.06, 1.0);
    const safePan = clamp(Number.isFinite(pan) ? pan : 0, -0.85, 0.85);

    // Rate-limiter на ту же частоту в пределах 45 мс
    const freqKey = Math.round(safeFreq);
    const lastT = this.lastFreqTime.get(freqKey) ?? -1;
    if (now - lastT < 0.045) return;
    this.lastFreqTime.set(freqKey, now);
    if (this.lastFreqTime.size > 96) {
      for (const [k, t] of this.lastFreqTime) {
        if (now - t > 0.25) this.lastFreqTime.delete(k);
      }
    }

    // Защита от лавины голосов: мягкое ослабление свыше 12, предел ~24 активных
    if (this.activeVoices >= this.maxVoices) {
      if (safeVel < 0.35) return;
    }
    const polyScale =
      this.activeVoices > 10
        ? Math.max(0.24, 1 - (this.activeVoices - 10) * 0.048)
        : 1.0;

    // Небольшая частотная компенсация (верхние ноты звучат громче на слух)
    const registerComp = clamp(Math.pow(330 / safeFreq, 0.22), 0.65, 1.15);
    const gainLevel = safeVel * polyScale * registerComp;
    const activeVoice = VOICES[voice] ? voice : this.voiceId;

    this.activeVoices += 1;
    const releaseVoice = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    };

    if (activeVoice === 'felt') {
      this._playFelt(safeFreq, safeVel, gainLevel, safePan, now, releaseVoice);
    } else if (activeVoice === 'crystal') {
      this._playCrystal(safeFreq, safeVel, gainLevel, safePan, now, releaseVoice);
    } else {
      this._playHarp(safeFreq, safeVel, gainLevel, safePan, now, releaseVoice);
    }
  }

  _playHarp(freq, velocity, gainLevel, pan, now, onDone) {
    const ctx = this.ctx;
    const buf = this._getKarplusBuffer(freq, velocity);

    const src = ctx.createBufferSource();
    src.buffer = buf;

    // Лёгкий резонанс деревянного корпуса + мягкий срез верха от силы щипка
    const body = ctx.createBiquadFilter();
    body.type = 'peaking';
    body.frequency.value = 260;
    body.Q.value = 1.1;
    body.gain.value = 2.6;

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = 2200 + velocity * 3800;
    lpf.Q.value = 0.5;

    const gain = ctx.createGain();
    gain.gain.value = gainLevel * 0.34;

    const panner = this._createPanner(pan);

    src.connect(body);
    body.connect(lpf);
    lpf.connect(gain);
    gain.connect(panner);

    src.onended = () => {
      try {
        src.disconnect();
        body.disconnect();
        lpf.disconnect();
        gain.disconnect();
        panner.disconnect();
      } catch {}
      onDone();
    };

    src.start(now);
  }

  _playFelt(freq, velocity, gainLevel, pan, now, onDone) {
    const ctx = this.ctx;
    const dur = clamp(2.4 * Math.pow(240 / freq, 0.25), 1.3, 2.9);

    const outGain = ctx.createGain();
    const peakGain = gainLevel * 0.26;
    outGain.gain.setValueAtTime(0.0001, now);
    outGain.gain.linearRampToValueAtTime(peakGain, now + 0.011);
    outGain.gain.exponentialRampToValueAtTime(peakGain * 0.42, now + 0.32);
    outGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    // Тёплый фетровый lowpass 1400..2400Hz
    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    const startCut = 1400 + velocity * 1000;
    lpf.frequency.setValueAtTime(startCut, now);
    lpf.frequency.exponentialRampToValueAtTime(Math.max(520, startCut * 0.46), now + dur * 0.65);
    lpf.Q.value = 0.65;

    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, now);

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 2, now);
    osc2.detune.value = 1.4;
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.17 * velocity, now);
    g2.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.6);

    const osc3 = ctx.createOscillator();
    osc3.type = 'triangle';
    osc3.frequency.setValueAtTime(freq * 3, now);
    osc3.detune.value = -1.8;
    const g3 = ctx.createGain();
    g3.gain.setValueAtTime(0.048 * velocity, now);
    g3.gain.exponentialRampToValueAtTime(0.0005, now + dur * 0.35);

    const panner = this._createPanner(pan);

    osc1.connect(lpf);
    osc2.connect(g2);
    g2.connect(lpf);
    osc3.connect(g3);
    g3.connect(lpf);

    // Микро-щелчок мягкого фетрового молоточка
    let hammerSrc = null;
    if (this.noiseBuffer) {
      hammerSrc = ctx.createBufferSource();
      hammerSrc.buffer = this.noiseBuffer;
      const hFilter = ctx.createBiquadFilter();
      hFilter.type = 'bandpass';
      hFilter.frequency.value = 460 + velocity * 260;
      hFilter.Q.value = 1.4;

      const hGain = ctx.createGain();
      hGain.gain.setValueAtTime(gainLevel * 0.055, now);
      hGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);

      hammerSrc.connect(hFilter);
      hFilter.connect(hGain);
      hGain.connect(panner);
      hammerSrc.start(now);
      hammerSrc.stop(now + 0.03);
    }

    lpf.connect(outGain);
    outGain.connect(panner);

    osc1.start(now);
    osc2.start(now);
    osc3.start(now);

    const stopAt = now + dur + 0.03;
    osc1.stop(stopAt);
    osc2.stop(stopAt);
    osc3.stop(stopAt);

    osc1.onended = () => {
      try {
        osc1.disconnect();
        osc2.disconnect();
        osc3.disconnect();
        g2.disconnect();
        g3.disconnect();
        lpf.disconnect();
        outGain.disconnect();
        panner.disconnect();
      } catch {}
      onDone();
    };
  }

  _playCrystal(freq, velocity, gainLevel, pan, now, onDone) {
    const ctx = this.ctx;
    const dur = clamp(2.0 * Math.pow(300 / freq, 0.28), 1.1, 2.5);

    const carrier = ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(freq, now);

    // Гармонический модулятор 2:1 (тело челесты/маримбы)
    const mod1 = ctx.createOscillator();
    mod1.type = 'sine';
    mod1.frequency.setValueAtTime(freq * 2, now);
    const mod1Gain = ctx.createGain();
    const index1 = freq * (0.45 + velocity * 0.95);
    mod1Gain.gain.setValueAtTime(index1, now);
    mod1Gain.gain.exponentialRampToValueAtTime(0.01, now + 0.16);

    // Стеклянный обертон 3.5:1 (деликатная искра в атаке)
    const mod2 = ctx.createOscillator();
    mod2.type = 'sine';
    mod2.frequency.setValueAtTime(freq * 3.5, now);
    const mod2Gain = ctx.createGain();
    const index2 = freq * (0.18 + velocity * 0.48);
    mod2Gain.gain.setValueAtTime(index2, now);
    mod2Gain.gain.exponentialRampToValueAtTime(0.01, now + 0.065);

    mod1.connect(mod1Gain);
    mod1Gain.connect(carrier.frequency);
    mod2.connect(mod2Gain);
    mod2Gain.connect(carrier.frequency);

    // Мягкий срез самых высоких обертонов, чтобы звон оставался бархатным
    const shelf = ctx.createBiquadFilter();
    shelf.type = 'highshelf';
    shelf.frequency.value = 4600;
    shelf.gain.value = -5;

    const env = ctx.createGain();
    const peakGain = gainLevel * 0.22;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peakGain, now + 0.0035);
    env.gain.exponentialRampToValueAtTime(peakGain * 0.34, now + 0.22);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    const panner = this._createPanner(pan);

    carrier.connect(shelf);
    shelf.connect(env);
    env.connect(panner);

    carrier.start(now);
    mod1.start(now);
    mod2.start(now);

    const stopAt = now + dur + 0.03;
    carrier.stop(stopAt);
    mod1.stop(stopAt);
    mod2.stop(stopAt);

    carrier.onended = () => {
      try {
        carrier.disconnect();
        mod1.disconnect();
        mod2.disconnect();
        mod1Gain.disconnect();
        mod2Gain.disconnect();
        shelf.disconnect();
        env.disconnect();
        panner.disconnect();
      } catch {}
      onDone();
    };
  }

  /**
   * Едва слышный тактильный щелчок реле Braun (~12ms, gain 0.02).
   */
  uiClick(type = 'tap') {
    if (!this.isEnabled || !this.ctx || this.ctx.state !== 'running' || !this.noiseBuffer) {
      return;
    }
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = type === 'toggle' ? 2350 : type === 'soft' ? 1250 : 1850;
    bp.Q.value = 2.6;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.02, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.012);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.masterGain);

    src.start(now);
    src.stop(now + 0.016);
  }

  getWaveformData(float32Array) {
    if (!float32Array || typeof float32Array.fill !== 'function') return;
    if (this.analyser && this.isEnabled && this.ctx && this.ctx.state === 'running') {
      this.analyser.getFloatTimeDomainData(float32Array);
    } else {
      float32Array.fill(0);
    }
  }
}
