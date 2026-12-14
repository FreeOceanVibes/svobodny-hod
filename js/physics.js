/**
 * physics.js — Кинетико-акустический физический движок и рендер «Свободного хода»
 * Нативный ES2022, без зависимостей.
 */

import { lengthToNote, SCALES } from './audio.js';

export const PRESETS = [
  {
    id: 'garden',
    name: 'Сад струн',
    subtitle: 'Капли перебирают натянутые струны',
    defaultGravity: 0.42,
    defaultTrail: 0.52,
  },
  {
    id: 'orbits',
    name: 'Орбиты',
    subtitle: 'Свободный полёт вокруг двух центров',
    defaultGravity: 0,
    defaultTrail: 0.78,
  },
  {
    id: 'pendulum',
    name: 'Маятник',
    subtitle: 'Полиритмия связанных анкеров',
    defaultGravity: 0.28,
    defaultTrail: 0.62,
  },
  {
    id: 'flock',
    name: 'Рой',
    subtitle: 'Живая стая ласточек среди струн',
    defaultGravity: 0,
    defaultTrail: 0.65,
  },
];

const THEMES = {
  paper: {
    bg: '#F8F6F1',
    ink: '#181715',
    inkRgb: '24, 23, 21',
    vermilion: '#D93D1A',
    vermilionRgb: '217, 61, 26',
    ochre: '#B87A1E',
    ochreRgb: '184, 122, 30',
    sage: '#2F6652',
    sageRgb: '47, 102, 82',
    cobalt: '#294D7A',
    cobaltRgb: '41, 77, 122',
    badgeBg: 'rgba(248, 246, 241, 0.94)',
    badgeBorder: 'rgba(24, 23, 21, 0.22)',
  },
  graphite: {
    bg: '#191B18',
    ink: '#ECE8DF',
    inkRgb: '236, 232, 223',
    vermilion: '#E8502C',
    vermilionRgb: '232, 80, 44',
    ochre: '#B87A1E',
    ochreRgb: '184, 122, 30',
    sage: '#2F6652',
    sageRgb: '64, 134, 108',
    cobalt: '#294D7A',
    cobaltRgb: '72, 122, 184',
    badgeBg: 'rgba(25, 27, 24, 0.94)',
    badgeBorder: 'rgba(236, 232, 223, 0.24)',
  },
};

const MONO_FONT = "'IBM Plex Mono', 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace";

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function mulberry32(seedInt) {
  let a = seedInt >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function formatSeed(seedInt) {
  return (seedInt >>> 0).toString(36).toUpperCase().slice(0, 6).padStart(4, '0');
}

function randomSeedInt() {
  return Math.floor(Math.random() * 0xffffff) + 0x1000;
}

/**
 * Точное пересечение двух отрезков AB и CD.
 * Возвращает { t, u, x, y } или null.
 */
function segmentIntersection(ax, ay, bx, by, cx, cy, dx, dy) {
  const rx = bx - ax;
  const ry = by - ay;
  const sx = dx - cx;
  const sy = dy - cy;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-7) return null;

  const qpx = cx - ax;
  const qpy = cy - ay;
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * ry - qpy * rx) / denom;

  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
    return {
      t,
      u,
      x: ax + t * rx,
      y: ay + t * ry,
    };
  }
  return null;
}

function pointToSegmentDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1);
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export class KineticWorld {
  constructor(canvas, { onPluck, onStats, onAutopilotLog } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onPluck = typeof onPluck === 'function' ? onPluck : null;
    this.onStats = typeof onStats === 'function' ? onStats : null;
    this.onAutopilotLog = typeof onAutopilotLog === 'function' ? onAutopilotLog : null;

    this.width = Math.max(320, canvas.clientWidth || 960);
    this.height = Math.max(240, canvas.clientHeight || 640);
    this.dpr = Math.min(2.5, window.devicePixelRatio || 1);

    this.themeName = 'paper';
    this.presetId = 'garden';
    this.scaleId = 'pentatonic';
    this.gravity = 0.42;
    this.trail = 0.52;
    this.autonomous = true;
    this.paused = false;
    this.tool = 'string';

    this.seedInt = randomSeedInt();
    this.seed = formatSeed(this.seedInt);
    this._rng = mulberry32(this.seedInt);

    this._nextId = 1;
    this.strings = [];
    this.emitters = [];
    this.wells = [];
    this.particles = [];
    this.pendulums = [];
    this.ripples = [];

    // Состояние указателя
    this.pointer = {
      down: false,
      x: -1000,
      y: -1000,
      prevX: -1000,
      prevY: -1000,
      startX: 0,
      startY: 0,
      over: false,
      shiftKey: false,
      strumTrail: [],
    };

    // Таймер «Автохода»
    this.time = 0;
    this.autopilotTimer = 10.5;
    this._lastStatsEmit = 0;
    this._rafId = null;
    this._lastFrameTime = 0;

    this.resize(this.width, this.height, this.dpr);
    this.setPreset('garden', { keepSeed: true });
  }

  _uid(prefix) {
    return `${prefix}_${this._nextId++}`;
  }

  resize(width, height, dpr = window.devicePixelRatio || 1) {
    const newW = Math.max(240, Math.round(width || this.canvas.clientWidth || 960));
    const newH = Math.max(200, Math.round(height || this.canvas.clientHeight || 640));
    const newDpr = Math.min(2.5, Math.max(1, dpr || 1));

    const prevW = this.width;
    const prevH = this.height;

    if (prevW > 0 && prevH > 0 && (prevW !== newW || prevH !== newH)) {
      const sx = newW / prevW;
      const sy = newH / prevH;
      for (const s of this.strings) {
        s.ax *= sx;
        s.ay *= sy;
        s.bx *= sx;
        s.by *= sy;
        s.targetAx *= sx;
        s.targetAy *= sy;
        s.targetBx *= sx;
        s.targetBy *= sy;
        this._updateStringMetrics(s);
      }
      for (const e of this.emitters) {
        e.x *= sx;
        e.y *= sy;
      }
      for (const w of this.wells) {
        w.x *= sx;
        w.y *= sy;
      }
      for (const p of this.particles) {
        p.x *= sx;
        p.y *= sy;
        p.prevX *= sx;
        p.prevY *= sy;
        p.trail = [];
      }
      for (const pen of this.pendulums) {
        pen.pivotX *= sx;
        pen.pivotY *= sy;
        pen.length *= Math.min(sx, sy);
        pen.x = pen.pivotX + Math.sin(pen.angle) * pen.length;
        pen.y = pen.pivotY + Math.cos(pen.angle) * pen.length;
        pen.prevX = pen.x;
        pen.prevY = pen.y;
      }
    }

    this.width = newW;
    this.height = newH;
    this.dpr = newDpr;

    this.canvas.width = Math.round(newW * newDpr);
    this.canvas.height = Math.round(newH * newDpr);
    this._render();
  }

  setTheme(theme) {
    this.themeName = theme === 'graphite' ? 'graphite' : 'paper';
    this._render();
  }

  setScale(scaleId) {
    if (!SCALES[scaleId]) return;
    this.scaleId = scaleId;
    for (const s of this.strings) {
      this._updateStringMetrics(s);
    }
    this._emitStats(true);
  }

  setGravity(val) {
    this.gravity = clamp(Number(val) || 0, 0, 1);
    this._emitStats(true);
  }

  setTrail(val) {
    this.trail = clamp(Number(val) || 0, 0, 1);
    this._emitStats(true);
  }

  setAutonomous(bool) {
    this.autonomous = Boolean(bool);
    if (this.autonomous) {
      this.autopilotTimer = 9 + Math.random() * 4;
    }
    this._emitStats(true);
  }

  setPaused(bool) {
    this.paused = Boolean(bool);
    this._emitStats(true);
  }

  setTool(tool) {
    const allowed = new Set(['string', 'pluck', 'emitter', 'well', 'erase']);
    if (allowed.has(tool)) {
      this.tool = tool;
      this.pointer.down = false;
      this.pointer.strumTrail = [];
      this._emitStats(true);
    }
  }

  setPreset(presetId, { keepSeed = false } = {}) {
    const preset = PRESETS.find((p) => p.id === presetId) || PRESETS[0];
    this.presetId = preset.id;
    this.gravity = preset.defaultGravity;
    this.trail = preset.defaultTrail;

    if (!keepSeed) {
      this.seedInt = randomSeedInt();
      this.seed = formatSeed(this.seedInt);
    }
    this._rng = mulberry32(this.seedInt);

    this._buildPresetScene(preset.id);
    this.autopilotTimer = 10 + this._rng() * 4;
    this._emitStats(true);
    this._render();
  }

  randomizeSketch() {
    this.seedInt = randomSeedInt();
    this.seed = formatSeed(this.seedInt);
    this._rng = mulberry32(this.seedInt);
    this._buildPresetScene(this.presetId);
    this.autopilotTimer = 9.5 + this._rng() * 4.5;
    this._emitStats(true);
    this._render();
  }

  clearAll() {
    this.strings = [];
    this.emitters = [];
    this.wells = [];
    this.particles = [];
    this.pendulums = [];
    this.ripples = [];
    this._emitStats(true);
    this._render();
  }

  getState() {
    return {
      presetId: this.presetId,
      scaleId: this.scaleId,
      gravity: this.gravity,
      trail: this.trail,
      autonomous: this.autonomous,
      paused: this.paused,
      tool: this.tool,
      theme: this.themeName,
      seed: this.seed,
      stringCount: this.strings.filter((s) => !s.fadingOut).length,
      emitterCount: this.emitters.length,
      wellCount: this.wells.length,
      particleCount: this.particles.length,
    };
  }

  start() {
    if (this._rafId !== null) return;
    this._lastFrameTime = performance.now();
    const tick = (now) => {
      this._rafId = requestAnimationFrame(tick);
      const rawDt = (now - this._lastFrameTime) / 1000;
      this._lastFrameTime = now;
      const dt = Math.min(0.035, Math.max(0.001, rawDt));

      if (!this.paused) {
        this._step(dt);
      } else {
        // Плавное затухание визуальных колец при паузе не требуется — оставляем замороженный кадр
      }
      this._render();
    };
    this._rafId = requestAnimationFrame(tick);
  }

  stop() {
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }

  // ---------- Построение 4 миров ----------

  _createString(ax, ay, bx, by, { fadeIn = false } = {}) {
    const s = {
      id: this._uid('str'),
      ax,
      ay,
      bx,
      by,
      targetAx: ax,
      targetAy: ay,
      targetBx: bx,
      targetBy: by,
      length: 0,
      note: null,
      amp: 0,
      phase: 0,
      pluckT: 0.5,
      sign: 1,
      glow: 0,
      noteFlash: 0,
      opacity: fadeIn ? 0.01 : 1,
      fadingOut: false,
      createdAt: this.time,
    };
    this._updateStringMetrics(s);
    return s;
  }

  _updateStringMetrics(s) {
    s.length = Math.hypot(s.bx - s.ax, s.by - s.ay);
    s.note = lengthToNote(s.length, Math.max(this.width, this.height), this.scaleId);
  }

  _createEmitter(x, y, vx, vy, interval, phaseOffset = 0) {
    return {
      id: this._uid('em'),
      x,
      y,
      vx,
      vy,
      interval: Math.max(0.55, interval),
      timer: phaseOffset,
      pulse: 0,
    };
  }

  _createWell(x, y, strength = 1) {
    return {
      id: this._uid('well'),
      x,
      y,
      strength, // > 0 притяжение (шалфей), < 0 отталкивание (кобальт)
      phase: Math.random() * Math.PI * 2,
    };
  }

  _createParticle(x, y, vx, vy, opts = {}) {
    return {
      id: this._uid('p'),
      x,
      y,
      prevX: x,
      prevY: y,
      vx,
      vy,
      radius: opts.radius ?? 2.9,
      age: 0,
      maxAge: opts.maxAge ?? 16,
      bounces: 0,
      maxBounces: opts.maxBounces ?? 10,
      kind: opts.kind ?? 'drop', // 'drop' | 'orbit' | 'spark' | 'boid'
      trail: [],
      cooldowns: new Map(),
    };
  }

  _buildPresetScene(presetId) {
    this.strings = [];
    this.emitters = [];
    this.wells = [];
    this.particles = [];
    this.pendulums = [];
    this.ripples = [];

    const W = this.width;
    const H = this.height;
    const r = this._rng;
    const jitter = (amt) => (r() - 0.5) * 2 * amt;

    if (presetId === 'garden') {
      // 7 выверенных архитектурных струн разной длины и угла
      const layout = [
        [0.16, 0.28, 0.34, 0.35],
        [0.64, 0.25, 0.82, 0.32],
        [0.32, 0.44, 0.56, 0.39],
        [0.54, 0.52, 0.78, 0.59],
        [0.18, 0.57, 0.43, 0.65],
        [0.36, 0.74, 0.68, 0.69],
        [0.24, 0.84, 0.72, 0.87],
      ];
      for (const [x1, y1, x2, y2] of layout) {
        const jx = jitter(0.025);
        const jy = jitter(0.02);
        this.strings.push(
          this._createString(
            W * clamp(x1 + jx, 0.08, 0.92),
            H * clamp(y1 + jy, 0.14, 0.9),
            W * clamp(x2 + jx + jitter(0.018), 0.08, 0.92),
            H * clamp(y2 + jy + jitter(0.018), 0.14, 0.9)
          )
        );
      }

      // 2 ритмичных верхних эмиттера
      this.emitters.push(
        this._createEmitter(W * (0.26 + jitter(0.04)), H * 0.11, 24 + jitter(18), 12, 1.75 + jitter(0.2), 1.3),
        this._createEmitter(W * (0.71 + jitter(0.04)), H * 0.11, -26 + jitter(18), 12, 2.45 + jitter(0.25), 0.6)
      );

      // Пара стартовых капель, чтобы сад сразу ожил
      this.particles.push(
        this._createParticle(W * 0.26, H * 0.16, 20, 45, { kind: 'drop' }),
        this._createParticle(W * 0.71, H * 0.14, -22, 35, { kind: 'drop' })
      );
    } else if (presetId === 'orbits') {
      const cx1 = W * (0.36 + jitter(0.025));
      const cy1 = H * (0.48 + jitter(0.03));
      const cx2 = W * (0.64 + jitter(0.025));
      const cy2 = H * (0.52 + jitter(0.03));

      this.wells.push(this._createWell(cx1, cy1, 1.05), this._createWell(cx2, cy2, 1.05));

      // Радиальные и хордовые струны вокруг орбит
      const minD = Math.min(W, H);
      const specs = [
        [cx1 - minD * 0.25, cy1 - minD * 0.18, cx1 - minD * 0.08, cy1 - minD * 0.29],
        [cx2 + minD * 0.08, cy2 - minD * 0.28, cx2 + minD * 0.26, cy2 - minD * 0.14],
        [W * 0.49, H * 0.22, W * 0.51, H * 0.44],
        [W * 0.48, H * 0.56, W * 0.52, H * 0.80],
        [cx1 - minD * 0.24, cy1 + minD * 0.14, cx1 - minD * 0.04, cy1 + minD * 0.29],
        [cx2 + minD * 0.05, cy2 + minD * 0.27, cx2 + minD * 0.27, cy2 + minD * 0.12],
      ];
      for (const [ax, ay, bx, by] of specs) {
        this.strings.push(
          this._createString(
            clamp(ax, 48, W - 48),
            clamp(ay, 48, H - 48),
            clamp(bx, 48, W - 48),
            clamp(by, 48, H - 48)
          )
        );
      }

      // Эмиттеры запускают тела по касательным эллиптическим траекториям
      this.emitters.push(
        this._createEmitter(cx1, cy1 - minD * 0.22, 148 + jitter(16), 14, 3.6, 2.8),
        this._createEmitter(cx2, cy2 + minD * 0.22, -148 + jitter(16), -14, 4.4, 1.2)
      );

      // 5 тел сразу на орбитах
      const orbitSeeds = [
        [cx1, cy1 - minD * 0.21, 145, 10],
        [cx1, cy1 + minD * 0.24, -138, 12],
        [cx2, cy2 - minD * 0.23, 140, -14],
        [cx2, cy2 + minD * 0.20, -146, -8],
        [W * 0.5, H * 0.25, 118, 52],
      ];
      for (const [px, py, vx, vy] of orbitSeeds) {
        this.particles.push(
          this._createParticle(px, py, vx + jitter(12), vy + jitter(12), {
            kind: 'orbit',
            maxAge: 28,
            radius: 3.1,
          })
        );
      }
    } else if (presetId === 'pendulum') {
      const L1 = Math.min(H * 0.54, W * 0.42);
      const L2 = L1 * (0.81 + jitter(0.03)); // Полиритмическое соотношение периодов

      const p1 = {
        id: this._uid('pen'),
        pivotX: W * 0.37,
        pivotY: H * 0.11,
        length: L1,
        angle: 0.72 + jitter(0.08),
        angVel: 0,
        targetAmp: 0.76,
        freqScale: 1.0,
        bobRadius: 8.5,
        x: 0,
        y: 0,
        prevX: 0,
        prevY: 0,
        trail: [],
        cooldowns: new Map(),
      };
      p1.x = p1.pivotX + Math.sin(p1.angle) * p1.length;
      p1.y = p1.pivotY + Math.cos(p1.angle) * p1.length;
      p1.prevX = p1.x;
      p1.prevY = p1.y;

      const p2 = {
        id: this._uid('pen'),
        pivotX: W * 0.63,
        pivotY: H * 0.11,
        length: L2,
        angle: -0.68 + jitter(0.08),
        angVel: 0,
        targetAmp: 0.74,
        freqScale: 1.0,
        bobRadius: 7.5,
        x: 0,
        y: 0,
        prevX: 0,
        prevY: 0,
        trail: [],
        cooldowns: new Map(),
      };
      p2.x = p2.pivotX + Math.sin(p2.angle) * p2.length;
      p2.y = p2.pivotY + Math.cos(p2.angle) * p2.length;
      p2.prevX = p2.x;
      p2.prevY = p2.y;

      this.pendulums.push(p1, p2);

      // Резонаторные струны вокруг дуг маятников
      const arcStrings = [
        [0.18, 0.44, 0.28, 0.68],
        [0.30, 0.58, 0.43, 0.74],
        [0.44, 0.48, 0.56, 0.62],
        [0.57, 0.66, 0.70, 0.52],
        [0.72, 0.63, 0.82, 0.42],
        [0.24, 0.80, 0.50, 0.85],
        [0.52, 0.83, 0.76, 0.77],
      ];
      for (const [x1, y1, x2, y2] of arcStrings) {
        this.strings.push(
          this._createString(
            W * (x1 + jitter(0.015)),
            H * (y1 + jitter(0.015)),
            W * (x2 + jitter(0.015)),
            H * (y2 + jitter(0.015))
          )
        );
      }
    } else if (presetId === 'flock') {
      // 7 подвешенных струн-ветряков в пространстве
      const chimes = [
        [0.16, 0.24, 0.29, 0.39],
        [0.37, 0.18, 0.48, 0.36],
        [0.62, 0.20, 0.79, 0.29],
        [0.22, 0.56, 0.42, 0.62],
        [0.48, 0.44, 0.61, 0.66],
        [0.68, 0.52, 0.86, 0.64],
        [0.31, 0.77, 0.67, 0.81],
      ];
      for (const [x1, y1, x2, y2] of chimes) {
        this.strings.push(
          this._createString(
            W * clamp(x1 + jitter(0.02), 0.08, 0.92),
            H * clamp(y1 + jitter(0.02), 0.12, 0.88),
            W * clamp(x2 + jitter(0.02), 0.08, 0.92),
            H * clamp(y2 + jitter(0.02), 0.12, 0.88)
          )
        );
      }

      // 26 ласточек-частиц (Boids)
      const count = 26;
      for (let i = 0; i < count; i++) {
        const angle = r() * Math.PI * 2;
        const speed = 115 + r() * 55;
        this.particles.push(
          this._createParticle(
            W * (0.18 + r() * 0.64),
            H * (0.18 + r() * 0.64),
            Math.cos(angle) * speed,
            Math.sin(angle) * speed,
            {
              kind: 'boid',
              maxAge: Infinity,
              radius: 3.2,
            }
          )
        );
      }
    }
  }

  // ---------- Взаимодействие с пользователем ----------

  pointerDown(x, y, { button = 0, shiftKey = false } = {}) {
    this.pointer.x = x;
    this.pointer.y = y;
    this.pointer.prevX = x;
    this.pointer.prevY = y;
    this.pointer.startX = x;
    this.pointer.startY = y;
    this.pointer.over = true;
    this.pointer.shiftKey = Boolean(shiftKey);

    // Правый клик в любом инструменте — аккуратно удалить ближайший объект
    if (button === 2) {
      this._eraseNearest(x, y, 28);
      return;
    }

    this.pointer.down = true;

    if (this.tool === 'erase') {
      this._eraseNearest(x, y, 26);
    } else if (this.tool === 'well') {
      const strength = shiftKey ? -1.05 : 1.05;
      this.wells.push(this._createWell(x, y, strength));
      if (this.wells.length > 8) this.wells.shift();
      this._emitStats(true);
    } else if (this.tool === 'pluck') {
      this.pointer.strumTrail = [{ x, y, alpha: 1 }];
    }
  }

  pointerMove(x, y) {
    const prevX = this.pointer.x;
    const prevY = this.pointer.y;
    this.pointer.prevX = prevX;
    this.pointer.prevY = prevY;
    this.pointer.x = x;
    this.pointer.y = y;
    this.pointer.over = true;

    if (!this.pointer.down) return;

    if (this.tool === 'pluck') {
      const speed = Math.hypot(x - prevX, y - prevY) * 60;
      const vel = clamp(speed / 950, 0.24, 1.0);
      this._strumSegment(prevX, prevY, x, y, vel);
      this.pointer.strumTrail.push({ x, y, alpha: 1 });
      if (this.pointer.strumTrail.length > 18) {
        this.pointer.strumTrail.shift();
      }
    } else if (this.tool === 'erase') {
      this._eraseNearest(x, y, 20);
    }
  }

  pointerUp(x, y) {
    if (!this.pointer.down) return;
    this.pointer.x = x;
    this.pointer.y = y;

    if (this.tool === 'string') {
      const len = Math.hypot(x - this.pointer.startX, y - this.pointer.startY);
      if (len >= 36) {
        const str = this._createString(this.pointer.startX, this.pointer.startY, x, y);
        this.strings.push(str);
        // Приветственный мягкий щипок новой струны
        this._exciteString(str, 0.5, 0.45, 1, (str.ax + str.bx) * 0.5, (str.ay + str.by) * 0.5);
        this._emitStats(true);
      }
    } else if (this.tool === 'emitter') {
      const dx = x - this.pointer.startX;
      const dy = y - this.pointer.startY;
      const dragLen = Math.hypot(dx, dy);
      let vx = 0;
      let vy = 22;
      if (dragLen > 14) {
        vx = clamp(dx * 2.2, -260, 260);
        vy = clamp(dy * 2.2, -260, 260);
      } else if (this.presetId === 'orbits') {
        vx = 135;
        vy = 15;
      }
      this.emitters.push(this._createEmitter(this.pointer.startX, this.pointer.startY, vx, vy, 1.9, 1.65));
      if (this.emitters.length > 8) this.emitters.shift();
      this._emitStats(true);
    }

    this.pointer.down = false;
  }

  pointerCancel() {
    this.pointer.down = false;
    this.pointer.over = false;
    this.pointer.strumTrail = [];
  }

  _eraseNearest(x, y, threshold = 26) {
    let bestType = null;
    let bestIdx = -1;
    let bestDist = threshold;

    for (let i = 0; i < this.emitters.length; i++) {
      const d = Math.hypot(this.emitters[i].x - x, this.emitters[i].y - y);
      if (d < bestDist) {
        bestDist = d;
        bestType = 'emitter';
        bestIdx = i;
      }
    }
    for (let i = 0; i < this.wells.length; i++) {
      const d = Math.hypot(this.wells[i].x - x, this.wells[i].y - y);
      if (d < bestDist) {
        bestDist = d;
        bestType = 'well';
        bestIdx = i;
      }
    }
    for (let i = 0; i < this.strings.length; i++) {
      const s = this.strings[i];
      const d = pointToSegmentDist(x, y, s.ax, s.ay, s.bx, s.by);
      if (d < bestDist) {
        bestDist = d;
        bestType = 'string';
        bestIdx = i;
      }
    }

    if (bestIdx >= 0) {
      if (bestType === 'emitter') this.emitters.splice(bestIdx, 1);
      else if (bestType === 'well') this.wells.splice(bestIdx, 1);
      else if (bestType === 'string') this.strings.splice(bestIdx, 1);
      this._emitStats(true);
      return true;
    }
    return false;
  }

  _strumSegment(x1, y1, x2, y2, velocity) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    for (const s of this.strings) {
      if (s.fadingOut) continue;
      const hit = segmentIntersection(x1, y1, x2, y2, s.ax, s.ay, s.bx, s.by);
      if (!hit) continue;
      const sdx = s.bx - s.ax;
      const sdy = s.by - s.ay;
      const cross = dx * sdy - dy * sdx;
      const sign = cross >= 0 ? 1 : -1;
      this._exciteString(s, hit.u, velocity, sign, hit.x, hit.y);
    }
  }

  _exciteString(s, u, velocity, sign, ix, iy) {
    const vel = clamp(velocity, 0.12, 1.0);
    s.amp = Math.min(26, Math.max(s.amp * 0.7, 5 + vel * 17));
    s.pluckT = clamp(u, 0.12, 0.88);
    s.phase = 0;
    s.sign = sign || 1;
    s.glow = 1.0;
    s.noteFlash = 1.0;

    // Концентрические звуковые кольца
    this.ripples.push({
      x: ix,
      y: iy,
      radius: 4,
      maxRadius: 34 + vel * 44,
      alpha: 0.58 * vel + 0.18,
      width: 1.15,
    });
    if (vel > 0.48) {
      this.ripples.push({
        x: ix,
        y: iy,
        radius: 1,
        maxRadius: 20 + vel * 24,
        alpha: 0.35 * vel,
        width: 0.8,
      });
    }

    const note = s.note || lengthToNote(s.length, Math.max(this.width, this.height), this.scaleId);
    const pan = clamp((ix / Math.max(1, this.width)) * 2 - 1, -0.85, 0.85);
    this.onPluck?.({
      freq: note.freq,
      noteName: note.noteName,
      velocity: vel,
      pan,
      x: ix,
      y: iy,
      stringId: s.id,
    });
  }

  // ---------- Симуляция кадра ----------

  _step(dt) {
    this.time += dt;

    // 1. Затухание и плавная морфология струн
    for (let i = this.strings.length - 1; i >= 0; i--) {
      const s = this.strings[i];
      if (s.fadingOut) {
        s.opacity -= dt * 0.65;
        if (s.opacity <= 0.01) {
          this.strings.splice(i, 1);
          continue;
        }
      } else if (s.opacity < 1) {
        s.opacity = Math.min(1, s.opacity + dt * 0.9);
      }

      // Плавное смещение концов (если автоход повернул струну)
      const moveLerp = Math.min(1, dt * 1.4);
      const moved =
        Math.abs(s.targetAx - s.ax) > 0.1 ||
        Math.abs(s.targetAy - s.ay) > 0.1 ||
        Math.abs(s.targetBx - s.bx) > 0.1 ||
        Math.abs(s.targetBy - s.by) > 0.1;
      if (moved) {
        s.ax = lerp(s.ax, s.targetAx, moveLerp);
        s.ay = lerp(s.ay, s.targetAy, moveLerp);
        s.bx = lerp(s.bx, s.targetBx, moveLerp);
        s.by = lerp(s.by, s.targetBy, moveLerp);
        this._updateStringMetrics(s);
      }

      if (s.amp > 0.04) {
        const freqFactor = clamp((s.note?.freq || 300) / 260, 0.7, 2.1);
        s.phase += dt * 42 * freqFactor;
        s.amp *= Math.exp(-dt * 3.1);
      } else {
        s.amp = 0;
      }

      if (s.glow > 0) s.glow = Math.max(0, s.glow - dt * 1.45);
      if (s.noteFlash > 0) s.noteFlash = Math.max(0, s.noteFlash - dt * 0.55);
    }

    // 2. Эмиттеры
    const maxParticles = this.presetId === 'flock' ? 42 : 28;
    for (const em of this.emitters) {
      em.timer += dt;
      if (em.pulse > 0) em.pulse = Math.max(0, em.pulse - dt * 2.5);
      if (em.timer >= em.interval) {
        em.timer -= em.interval;
        em.pulse = 1;
        if (this.particles.length < maxParticles) {
          const jitterVx = (Math.random() - 0.5) * 14;
          const jitterVy = (Math.random() - 0.5) * 8;
          this.particles.push(
            this._createParticle(em.x, em.y, em.vx + jitterVx, em.vy + jitterVy, {
              kind: this.presetId === 'orbits' ? 'orbit' : 'drop',
              maxAge: this.presetId === 'orbits' ? 28 : 14,
              maxBounces: 9,
            })
          );
        }
      }
    }

    // 3. Колодцы (анимация фазы колец)
    for (const w of this.wells) {
      w.phase += dt * (w.strength >= 0 ? -1.4 : 1.4);
    }

    // 4. Маятники (если пресет pendulum)
    if (this.pendulums.length > 0) {
      this._stepPendulums(dt);
    }

    // 5. Частицы (Boids или физические тела)
    if (this.presetId === 'flock') {
      this._stepBoids(dt);
    }
    this._stepParticles(dt);

    // 6. Звуковые кольца и след перебора
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const rp = this.ripples[i];
      rp.radius += (rp.maxRadius - rp.radius) * Math.min(1, dt * 4.5) + dt * 18;
      rp.alpha -= dt * 0.82;
      if (rp.alpha <= 0.01 || rp.radius >= rp.maxRadius) {
        this.ripples.splice(i, 1);
      }
    }

    for (let i = this.pointer.strumTrail.length - 1; i >= 0; i--) {
      this.pointer.strumTrail[i].alpha -= dt * 3.8;
      if (this.pointer.strumTrail[i].alpha <= 0) {
        this.pointer.strumTrail.splice(i, 1);
      }
    }

    // 7. Автоход (автономный композитор)
    if (this.autonomous) {
      this.autopilotTimer -= dt;
      if (this.autopilotTimer <= 0) {
        this.autopilotTimer = 9 + Math.random() * 5;
        this._runAutopilotStep();
      }
    }

    // 8. Периодический отчёт статистики
    if (this.time - this._lastStatsEmit > 0.35) {
      this._emitStats(false);
    }
  }

  _stepPendulums(dt) {
    const gEff = 520 + this.gravity * 900;
    // Слабая механическая связь двух анкеров
    const coupling = this.pendulums.length >= 2 ? 0.18 : 0;

    for (let i = 0; i < this.pendulums.length; i++) {
      const pen = this.pendulums[i];
      pen.prevX = pen.x;
      pen.prevY = pen.y;

      let angAcc = -(gEff / Math.max(80, pen.length)) * Math.sin(pen.angle);
      if (coupling > 0) {
        const other = this.pendulums[1 - i];
        angAcc += coupling * (other.angle - pen.angle);
      }

      pen.angVel += angAcc * dt;
      // Анкерный подзавод («свободный ход»): поддерживает ровную амплитуду без затухания
      const energy = 0.5 * pen.angVel * pen.angVel + (gEff / pen.length) * (1 - Math.cos(pen.angle));
      const targetEnergy = (gEff / pen.length) * (1 - Math.cos(pen.targetAmp));
      const diff = targetEnergy - energy;
      pen.angVel += Math.sign(pen.angVel || 1) * clamp(diff * 0.25, -0.4, 0.4) * dt;
      pen.angVel *= 0.9992;

      pen.angle += pen.angVel * dt;
      pen.x = pen.pivotX + Math.sin(pen.angle) * pen.length;
      pen.y = pen.pivotY + Math.cos(pen.angle) * pen.length;

      // Шлейф груза
      const maxTrail = Math.floor(this.trail * 30);
      if (maxTrail > 1) {
        pen.trail.push({ x: pen.x, y: pen.y });
        while (pen.trail.length > maxTrail) pen.trail.shift();
      } else {
        pen.trail.length = 0;
      }

      // Проверка пересечения груза со струнами
      const bobVx = (pen.x - pen.prevX) / dt;
      const bobVy = (pen.y - pen.prevY) / dt;
      const speed = Math.hypot(bobVx, bobVy);

      for (const s of this.strings) {
        if (s.fadingOut) continue;
        const lastHit = pen.cooldowns.get(s.id) ?? -1;
        if (this.time - lastHit < 0.14) continue;

        const hit = segmentIntersection(pen.prevX, pen.prevY, pen.x, pen.y, s.ax, s.ay, s.bx, s.by);
        if (!hit) continue;

        pen.cooldowns.set(s.id, this.time);
        const vel = clamp(speed / 420, 0.28, 0.96);
        const sign = bobVx * (s.by - s.ay) - bobVy * (s.bx - s.ax) >= 0 ? 1 : -1;
        this._exciteString(s, hit.u, vel, sign, hit.x, hit.y);

        // Деликатная рикошетная искра от удара анкера
        if (this.particles.length < 12 && Math.random() < 0.55) {
          this.particles.push(
            this._createParticle(
              hit.x,
              hit.y,
              bobVx * 0.42 + (Math.random() - 0.5) * 90,
              -Math.abs(bobVy * 0.35) - 65,
              { kind: 'spark', radius: 2.2, maxAge: 4.5, maxBounces: 4 }
            )
          );
        }
      }
    }
  }

  _stepBoids(dt) {
    const boids = this.particles.filter((p) => p.kind === 'boid');
    const W = this.width;
    const H = this.height;
    const margin = 56;
    const maxSpeed = 175;
    const minSpeed = 88;

    for (let i = 0; i < boids.length; i++) {
      const b = boids[i];
      let sepX = 0;
      let sepY = 0;
      let aliX = 0;
      let aliY = 0;
      let cohX = 0;
      let cohY = 0;
      let neighbors = 0;

      for (let j = 0; j < boids.length; j++) {
        if (i === j) continue;
        const o = boids[j];
        const dx = o.x - b.x;
        const dy = o.y - b.y;
        const dSq = dx * dx + dy * dy;
        if (dSq < 68 * 68 && dSq > 0.01) {
          const d = Math.sqrt(dSq);
          aliX += o.vx;
          aliY += o.vy;
          cohX += o.x;
          cohY += o.y;
          neighbors++;
          if (d < 28) {
            const push = (28 - d) / 28;
            sepX -= (dx / d) * push;
            sepY -= (dy / d) * push;
          }
        }
      }

      let ax = 0;
      let ay = 0;
      if (neighbors > 0) {
        aliX /= neighbors;
        aliY /= neighbors;
        cohX = cohX / neighbors - b.x;
        cohY = cohY / neighbors - b.y;

        ax += sepX * 210 + (aliX - b.vx) * 1.15 + cohX * 0.65;
        ay += sepY * 210 + (aliY - b.vy) * 1.15 + cohY * 0.65;
      }

      // Лёгкое любопытство к курсору
      if (this.pointer.over && this.pointer.x > 0 && this.pointer.y > 0) {
        const pdx = this.pointer.x - b.x;
        const pdy = this.pointer.y - b.y;
        const pd = Math.hypot(pdx, pdy);
        if (pd > 28 && pd < 260) {
          ax += (pdx / pd) * 85;
          ay += (pdy / pd) * 85;
        }
      }

      // Мягкий разворот у границ холста
      if (b.x < margin) ax += (margin - b.x) * 6.5;
      if (b.x > W - margin) ax -= (b.x - (W - margin)) * 6.5;
      if (b.y < margin) ay += (margin - b.y) * 6.5;
      if (b.y > H - margin) ay -= (b.y - (H - margin)) * 6.5;

      b.vx += ax * dt;
      b.vy += ay * dt;

      const sp = Math.hypot(b.vx, b.vy);
      if (sp > maxSpeed) {
        b.vx = (b.vx / sp) * maxSpeed;
        b.vy = (b.vy / sp) * maxSpeed;
      } else if (sp < minSpeed && sp > 0.01) {
        b.vx = (b.vx / sp) * minSpeed;
        b.vy = (b.vy / sp) * minSpeed;
      }
    }
  }

  _stepParticles(dt) {
    const W = this.width;
    const H = this.height;
    const gravAccel = this.gravity * 540;
    const maxTrailLen = Math.round(this.trail * 28);
    const shouldBounce = this.presetId === 'garden' || this.presetId === 'pendulum';

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age > p.maxAge || p.bounces > p.maxBounces) {
        this.particles.splice(i, 1);
        continue;
      }

      p.prevX = p.x;
      p.prevY = p.y;

      // Глобальная гравитация (не действует на стаю ласточек)
      if (p.kind !== 'boid') {
        p.vy += gravAccel * dt;
      }

      // Гравитационные колодцы
      for (const w of this.wells) {
        const dx = w.x - p.x;
        const dy = w.y - p.y;
        const distSq = dx * dx + dy * dy + 780;
        const dist = Math.sqrt(distSq);
        const force = (w.strength * 2100000) / (distSq * dist);
        p.vx += dx * force * dt;
        p.vy += dy * force * dt;
      }

      // Ограничение предельной скорости для стабильности орбит
      const speed = Math.hypot(p.vx, p.vy);
      if (speed > 620) {
        p.vx = (p.vx / speed) * 620;
        p.vy = (p.vy / speed) * 620;
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      // Точная проверка пересечения отрезка движения частицы со струнами
      for (const s of this.strings) {
        if (s.fadingOut) continue;
        const lastHit = p.cooldowns.get(s.id) ?? -1;
        if (this.time - lastHit < 0.085) continue;

        const hit = segmentIntersection(p.prevX, p.prevY, p.x, p.y, s.ax, s.ay, s.bx, s.by);
        if (!hit) continue;

        p.cooldowns.set(s.id, this.time);

        const sdx = s.bx - s.ax;
        const sdy = s.by - s.ay;
        const sLen = Math.max(1, Math.hypot(sdx, sdy));
        let nx = -sdy / sLen;
        let ny = sdx / sLen;
        const dot = p.vx * nx + p.vy * ny;
        if (dot > 0) {
          nx = -nx;
          ny = -ny;
        }

        const impactSpeed = Math.hypot(p.vx, p.vy);
        const vel = clamp(impactSpeed / 390, 0.18, 0.96);
        const sign = dot >= 0 ? 1 : -1;

        this._exciteString(s, hit.u, vel, sign, hit.x, hit.y);

        if (shouldBounce && p.kind !== 'boid' && p.kind !== 'orbit') {
          // Упругое отражение с сохранением мягкого скольжения вдоль струны
          const vn = p.vx * nx + p.vy * ny;
          const restitution = 0.79;
          p.vx -= (1 + restitution) * vn * nx;
          p.vy -= (1 + restitution) * vn * ny;
          p.x = hit.x + nx * 2.2;
          p.y = hit.y + ny * 2.2;
          p.bounces += 1;
          break;
        }
      }

      // Границы для частиц
      if (p.kind === 'orbit') {
        // Мягкий возврат орбитальных тел, если ушли далеко за экран
        if (p.x < -120 || p.x > W + 120 || p.y < -120 || p.y > H + 120) {
          this.particles.splice(i, 1);
          continue;
        }
      } else if (p.kind !== 'boid') {
        if (p.x < 10) {
          p.x = 10;
          p.vx = Math.abs(p.vx) * 0.72;
        } else if (p.x > W - 10) {
          p.x = W - 10;
          p.vx = -Math.abs(p.vx) * 0.72;
        }
        if (p.y > H + 40 || p.y < -140) {
          this.particles.splice(i, 1);
          continue;
        }
      }

      // Шлейф
      if (maxTrailLen > 1) {
        p.trail.push({ x: p.x, y: p.y });
        while (p.trail.length > maxTrailLen) p.trail.shift();
      } else if (p.trail.length > 0) {
        p.trail.length = 0;
      }
    }
  }

  // ---------- Автоход (автономный композитор) ----------

  _runAutopilotStep() {
    const activeStrings = this.strings.filter((s) => !s.fadingOut);
    const W = this.width;
    const H = this.height;

    const addHarmonicString = () => {
      const marginX = W * 0.14;
      const marginY = H * 0.18;
      const cx = marginX + Math.random() * (W - marginX * 2);
      const cy = marginY + Math.random() * (H - marginY * 2);
      const len = 85 + Math.random() * Math.min(W, H) * 0.28;
      const angle = (Math.random() - 0.5) * 1.15;
      const hx = Math.cos(angle) * len * 0.5;
      const hy = Math.sin(angle) * len * 0.5;
      const str = this._createString(
        clamp(cx - hx, 44, W - 44),
        clamp(cy - hy, 44, H - 44),
        clamp(cx + hx, 44, W - 44),
        clamp(cy + hy, 44, H - 44),
        { fadeIn: true }
      );
      this.strings.push(str);
      this._emitStats(true);
      return str;
    };

    if (activeStrings.length < 5) {
      const s = addHarmonicString();
      this.onAutopilotLog?.(`автоход · натянута струна ${s.note.noteName}`);
      return;
    }

    if (activeStrings.length > 10) {
      const oldest = activeStrings[0];
      oldest.fadingOut = true;
      this.onAutopilotLog?.(`автоход · приглушил самую старую струну`);
      this._emitStats(true);
      return;
    }

    const roll = Math.random();
    if (roll < 0.34) {
      // Слегка повернуть одну струну (смена угла резонанса)
      const s = activeStrings[Math.floor(Math.random() * activeStrings.length)];
      const mx = (s.targetAx + s.targetBx) * 0.5;
      const my = (s.targetAy + s.targetBy) * 0.5;
      const halfLen = Math.hypot(s.targetBx - s.targetAx, s.targetBy - s.targetAy) * 0.5;
      const curAngle = Math.atan2(s.targetBy - s.targetAy, s.targetBx - s.targetAx);
      const delta = (Math.random() < 0.5 ? -1 : 1) * (0.08 + Math.random() * 0.1);
      const nextAngle = curAngle + delta;
      s.targetAx = clamp(mx - Math.cos(nextAngle) * halfLen, 40, W - 40);
      s.targetAy = clamp(my - Math.sin(nextAngle) * halfLen, 40, H - 40);
      s.targetBx = clamp(mx + Math.cos(nextAngle) * halfLen, 40, W - 40);
      s.targetBy = clamp(my + Math.sin(nextAngle) * halfLen, 40, H - 40);
      this.onAutopilotLog?.(`автоход · сменил угол резонанса`);
    } else if (roll < 0.58 && this.emitters.length > 0) {
      // Сдвиг ритма эмиттера
      const em = this.emitters[Math.floor(Math.random() * this.emitters.length)];
      const base = this.presetId === 'orbits' ? 3.5 : 1.95;
      em.interval = clamp(base + (Math.random() - 0.5) * 1.1, 1.15, 4.8);
      this.onAutopilotLog?.(`автоход · сдвинул ритм эмиттера`);
    } else if (roll < 0.8 && activeStrings.length < 9) {
      const s = addHarmonicString();
      this.onAutopilotLog?.(`автоход · натянута струна ${s.note.noteName}`);
    } else {
      const oldest = activeStrings[0];
      oldest.fadingOut = true;
      const fresh = addHarmonicString();
      this.onAutopilotLog?.(`автоход · обновил голос на ${fresh.note.noteName}`);
    }
  }

  _emitStats(force) {
    if (!this.onStats) return;
    if (force || this.time - this._lastStatsEmit > 0.35) {
      this._lastStatsEmit = this.time;
      this.onStats(this.getState());
    }
  }

  // ---------- Рендеринг (Бумага / Графит, без neon shadowBlur) ----------

  _render() {
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    const pal = THEMES[this.themeName] || THEMES.paper;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. Архивный фон
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, H);

    // 2. Архитектурная сетка крестиков + и линейки по краям
    this._drawArchitecturalGrid(ctx, W, H, pal);

    // 3. Гравитационные колодцы
    for (const w of this.wells) {
      this._drawWell(ctx, w, pal);
    }

    // 4. Звуковые кольца
    for (const rp of this.ripples) {
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, rp.radius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${pal.vermilionRgb}, ${clamp(rp.alpha, 0, 1).toFixed(3)})`;
      ctx.lineWidth = rp.width;
      ctx.stroke();
    }

    // 5. Маятники (штанги, шлейфы и латунные грузы)
    for (const pen of this.pendulums) {
      this._drawPendulum(ctx, pen, pal);
    }

    // 6. Струны (натянутые линии + колебание Безье + пины + микро-нота)
    for (const s of this.strings) {
      this._drawString(ctx, s, pal);
    }

    // 7. Эмиттеры (часовые циферблаты)
    for (const em of this.emitters) {
      this._drawEmitter(ctx, em, pal);
    }

    // 8. Частицы и шлейфы
    for (const p of this.particles) {
      this._drawParticle(ctx, p, pal);
    }

    // 9. Превью-штангенциркуль при рисовании струны / след перебора
    this._drawToolOverlay(ctx, pal);

    ctx.restore();
  }

  _drawArchitecturalGrid(ctx, W, H, pal) {
    const step = 56;
    const arm = 3;

    ctx.strokeStyle = `rgba(${pal.inkRgb}, 0.09)`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = step; x < W; x += step) {
      for (let y = step; y < H; y += step) {
        ctx.moveTo(x - arm, y + 0.5);
        ctx.lineTo(x + arm + 1, y + 0.5);
        ctx.moveTo(x + 0.5, y - arm);
        ctx.lineTo(x + 0.5, y + arm + 1);
      }
    }
    ctx.stroke();

    // Тонкие линейки-засечки по верхнему и левому краям
    ctx.strokeStyle = `rgba(${pal.inkRgb}, 0.16)`;
    ctx.beginPath();
    for (let x = 14; x < W; x += 14) {
      const major = x % step === 0;
      const tickH = major ? 7 : 3.5;
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, tickH);
    }
    for (let y = 14; y < H; y += 14) {
      const major = y % step === 0;
      const tickW = major ? 7 : 3.5;
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(tickW, y + 0.5);
    }
    ctx.stroke();

    // Микро-отметки координат каждые 4 шага (224px)
    ctx.font = `9px ${MONO_FONT}`;
    ctx.fillStyle = `rgba(${pal.inkRgb}, 0.22)`;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    for (let x = step * 4; x < W - 40; x += step * 4) {
      ctx.fillText(String(x), x + 4, 4);
    }
    for (let y = step * 4; y < H - 24; y += step * 4) {
      ctx.fillText(String(y), 10, y - 4);
    }
  }

  _drawString(ctx, s, pal) {
    const op = clamp(s.opacity, 0, 1);
    if (op <= 0.01) return;

    const dx = s.bx - s.ax;
    const dy = s.by - s.ay;
    const len = Math.max(1, Math.hypot(dx, dy));
    const nx = -dy / len;
    const ny = dx / len;

    // Точка контроля Безье с затухающей синусоидой
    const disp = s.amp * Math.sin(s.phase) * s.sign;
    const cx = lerp(s.ax, s.bx, s.pluckT) + nx * disp * 2;
    const cy = lerp(s.ay, s.by, s.pluckT) + ny * disp * 2;

    // Вторичная тонкая гармоника при сильном колебании
    if (s.amp > 1.8) {
      const c2x = lerp(s.ax, s.bx, 0.5) - nx * disp * 0.7;
      const c2y = lerp(s.ay, s.by, 0.5) - ny * disp * 0.7;
      ctx.beginPath();
      ctx.moveTo(s.ax, s.ay);
      ctx.quadraticCurveTo(c2x, c2y, s.bx, s.by);
      ctx.strokeStyle = `rgba(${pal.vermilionRgb}, ${(0.24 * s.glow * op).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Основное тело струны
    ctx.beginPath();
    ctx.moveTo(s.ax, s.ay);
    if (Math.abs(disp) > 0.08) {
      ctx.quadraticCurveTo(cx, cy, s.bx, s.by);
    } else {
      ctx.lineTo(s.bx, s.by);
    }

    if (s.glow > 0.02) {
      // Переход чернила -> вермильон при щипке
      ctx.strokeStyle = `rgba(${pal.inkRgb}, ${(0.78 * (1 - s.glow * 0.75) * op).toFixed(3)})`;
      ctx.lineWidth = 1.35;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(s.ax, s.ay);
      if (Math.abs(disp) > 0.08) {
        ctx.quadraticCurveTo(cx, cy, s.bx, s.by);
      } else {
        ctx.lineTo(s.bx, s.by);
      }
      ctx.strokeStyle = `rgba(${pal.vermilionRgb}, ${(s.glow * 0.96 * op).toFixed(3)})`;
      ctx.lineWidth = 1.65 + s.glow * 0.65;
      ctx.stroke();
    } else {
      ctx.strokeStyle = `rgba(${pal.inkRgb}, ${(0.78 * op).toFixed(3)})`;
      ctx.lineWidth = 1.35;
      ctx.stroke();
    }

    // Миниатюрные латунные/чернильные пины на концах
    const pins = [
      [s.ax, s.ay],
      [s.bx, s.by],
    ];
    for (const [px, py] of pins) {
      ctx.beginPath();
      ctx.arc(px, py, 3.3, 0, Math.PI * 2);
      ctx.fillStyle = pal.bg;
      ctx.fill();
      ctx.strokeStyle =
        s.glow > 0.2
          ? `rgba(${pal.vermilionRgb}, ${(0.85 * op).toFixed(3)})`
          : `rgba(${pal.inkRgb}, ${(0.72 * op).toFixed(3)})`;
      ctx.lineWidth = 1.1;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(px, py, 1.4, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${pal.ochreRgb}, ${(0.92 * op).toFixed(3)})`;
      ctx.fill();
    }

    // Микро-подпись ноты рядом с пином
    if (s.note) {
      const labelAlpha = clamp(0.24 + s.noteFlash * 0.74, 0, 1) * op;
      const offsetX = s.bx >= s.ax ? 8 : -24;
      const offsetY = s.by >= s.ay ? 3 : -10;
      ctx.font = `500 10px ${MONO_FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle =
        s.noteFlash > 0.25
          ? `rgba(${pal.vermilionRgb}, ${labelAlpha.toFixed(3)})`
          : `rgba(${pal.inkRgb}, ${labelAlpha.toFixed(3)})`;
      ctx.fillText(s.note.noteName, s.bx + offsetX, s.by + offsetY);
    }
  }

  _drawEmitter(ctx, em, pal) {
    const r = 10.5;
    const progress = clamp(em.timer / em.interval, 0, 1);

    // Внешний часовой круг
    ctx.beginPath();
    ctx.arc(em.x, em.y, r, 0, Math.PI * 2);
    ctx.fillStyle = pal.bg;
    ctx.fill();
    ctx.strokeStyle =
      em.pulse > 0.2
        ? `rgba(${pal.vermilionRgb}, 0.9)`
        : `rgba(${pal.inkRgb}, 0.65)`;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    // Дуга прогресса фазы запуска
    ctx.beginPath();
    ctx.arc(em.x, em.y, r - 2.6, -Math.PI * 0.5, -Math.PI * 0.5 + progress * Math.PI * 2);
    ctx.strokeStyle = `rgba(${pal.ochreRgb}, 0.85)`;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Вращающаяся часовая метка
    const handAngle = -Math.PI * 0.5 + progress * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(em.x, em.y);
    ctx.lineTo(em.x + Math.cos(handAngle) * (r - 2.5), em.y + Math.sin(handAngle) * (r - 2.5));
    ctx.strokeStyle = `rgba(${pal.inkRgb}, 0.8)`;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Указатель направления выпуска
    const dirAngle = Math.atan2(em.vy, em.vx);
    ctx.beginPath();
    ctx.moveTo(em.x + Math.cos(dirAngle) * (r + 1.5), em.y + Math.sin(dirAngle) * (r + 1.5));
    ctx.lineTo(em.x + Math.cos(dirAngle) * (r + 5.5), em.y + Math.sin(dirAngle) * (r + 5.5));
    ctx.strokeStyle = `rgba(${pal.inkRgb}, 0.55)`;
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Центр
    ctx.beginPath();
    ctx.arc(em.x, em.y, 1.8, 0, Math.PI * 2);
    ctx.fillStyle = em.pulse > 0.2 ? pal.vermilion : pal.ink;
    ctx.fill();
  }

  _drawWell(ctx, w, pal) {
    const isAttract = w.strength >= 0;
    const rgb = isAttract ? pal.sageRgb : pal.cobaltRgb;

    // Концентрические топографические кольца
    const rings = [11, 23, 37, 53];
    for (let i = 0; i < rings.length; i++) {
      const pulse = Math.sin(w.phase + i * 0.9) * 1.6;
      const rad = rings[i] + pulse;
      const alpha = 0.42 - i * 0.085;
      ctx.beginPath();
      ctx.arc(w.x, w.y, rad, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
      ctx.lineWidth = i === 0 ? 1.2 : 0.9;
      if (i >= 2) ctx.setLineDash([3, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Крестик центра и знак полярности
    ctx.strokeStyle = `rgba(${rgb}, 0.85)`;
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(w.x - 4, w.y);
    ctx.lineTo(w.x + 4, w.y);
    if (isAttract) {
      ctx.moveTo(w.x, w.y - 4);
      ctx.lineTo(w.x, w.y + 4);
    }
    ctx.stroke();
  }

  _drawPendulum(ctx, pen, pal) {
    // Тонкий след маятника
    if (pen.trail.length > 1) {
      for (let i = 1; i < pen.trail.length; i++) {
        const t = i / pen.trail.length;
        ctx.beginPath();
        ctx.moveTo(pen.trail[i - 1].x, pen.trail[i - 1].y);
        ctx.lineTo(pen.trail[i].x, pen.trail[i].y);
        ctx.strokeStyle = `rgba(${pal.ochreRgb}, ${(t * 0.34).toFixed(3)})`;
        ctx.lineWidth = 0.8 + t * 0.9;
        ctx.stroke();
      }
    }

    // Опора-подшипник наверху
    ctx.beginPath();
    ctx.arc(pen.pivotX, pen.pivotY, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = pal.bg;
    ctx.fill();
    ctx.strokeStyle = `rgba(${pal.inkRgb}, 0.65)`;
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Тонкая механическая штанга
    ctx.beginPath();
    ctx.moveTo(pen.pivotX, pen.pivotY);
    ctx.lineTo(pen.x, pen.y);
    ctx.strokeStyle = `rgba(${pal.inkRgb}, 0.42)`;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Латунный груз-анкер
    ctx.beginPath();
    ctx.arc(pen.x, pen.y, pen.bobRadius, 0, Math.PI * 2);
    ctx.fillStyle = pal.ochre;
    ctx.fill();
    ctx.strokeStyle = `rgba(${pal.inkRgb}, 0.72)`;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(pen.x, pen.y, 2.2, 0, Math.PI * 2);
    ctx.fillStyle = pal.bg;
    ctx.fill();
  }

  _drawParticle(ctx, p, pal) {
    // Тающий шлейф
    if (p.trail.length > 1) {
      for (let i = 1; i < p.trail.length; i++) {
        const t = i / p.trail.length;
        ctx.beginPath();
        ctx.moveTo(p.trail[i - 1].x, p.trail[i - 1].y);
        ctx.lineTo(p.trail[i].x, p.trail[i].y);
        ctx.strokeStyle = `rgba(${pal.inkRgb}, ${(t * 0.28).toFixed(3)})`;
        ctx.lineWidth = 0.7 + t * 1.1;
        ctx.stroke();
      }
    }

    if (p.kind === 'boid') {
      // Изящный мини-шеврон ласточки по вектору скорости
      const angle = Math.atan2(p.vy, p.vx);
      const size = 6.2;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(size, 0);
      ctx.lineTo(-size * 0.72, -size * 0.56);
      ctx.lineTo(-size * 0.34, 0);
      ctx.lineTo(-size * 0.72, size * 0.56);
      ctx.closePath();
      ctx.fillStyle = `rgba(${pal.inkRgb}, 0.84)`;
      ctx.fill();
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fillStyle = p.kind === 'spark' ? pal.vermilion : pal.ink;
      ctx.fill();
    }
  }

  _drawToolOverlay(ctx, pal) {
    // След при переборе струн (tool === 'pluck')
    if (this.pointer.strumTrail.length > 1) {
      for (let i = 1; i < this.pointer.strumTrail.length; i++) {
        const a = this.pointer.strumTrail[i - 1];
        const b = this.pointer.strumTrail[i];
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = `rgba(${pal.vermilionRgb}, ${(b.alpha * 0.55).toFixed(3)})`;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }

    // Превью-штангенциркуль при рисовании струны
    if (this.pointer.down && this.tool === 'string') {
      const ax = this.pointer.startX;
      const ay = this.pointer.startY;
      const bx = this.pointer.x;
      const by = this.pointer.y;
      const dx = bx - ax;
      const dy = by - ay;
      const len = Math.hypot(dx, dy);

      if (len > 4) {
        const nx = -dy / len;
        const ny = dx / len;
        const valid = len >= 36;
        const strokeCol = valid
          ? `rgba(${pal.vermilionRgb}, 0.88)`
          : `rgba(${pal.inkRgb}, 0.35)`;

        // Пунктирная линия
        ctx.save();
        ctx.beginPath();
        ctx.setLineDash([5, 4]);
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.setLineDash([]);

        // Перпендикулярные засечки штангенциркуля на концах
        const tick = 7;
        ctx.beginPath();
        ctx.moveTo(ax - nx * tick, ay - ny * tick);
        ctx.lineTo(ax + nx * tick, ay + ny * tick);
        ctx.moveTo(bx - nx * tick, by - ny * tick);
        ctx.lineTo(bx + nx * tick, by + ny * tick);
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = 1.25;
        ctx.stroke();

        // Аккуратная плашка с живой нотой и частотой
        if (valid) {
          const note = lengthToNote(len, Math.max(this.width, this.height), this.scaleId);
          const label = `${note.noteName} · ${Math.round(note.freq)} Hz`;
          ctx.font = `500 11px ${MONO_FONT}`;
          const tw = ctx.measureText(label).width;
          const padX = 8;
          const boxW = tw + padX * 2;
          const boxH = 22;
          const mx = clamp((ax + bx) * 0.5, boxW * 0.5 + 10, this.width - boxW * 0.5 - 10);
          const my = clamp((ay + by) * 0.5 - 22, 18, this.height - 20);

          ctx.fillStyle = pal.badgeBg;
          ctx.strokeStyle = pal.badgeBorder;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(mx - boxW * 0.5, my - boxH * 0.5, boxW, boxH, 3);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = pal.vermilion;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, mx, my + 0.5);
        }
        ctx.restore();
      }
    }

    // Превью направления при перетягивании нового эмиттера
    if (this.pointer.down && this.tool === 'emitter') {
      const ax = this.pointer.startX;
      const ay = this.pointer.startY;
      const bx = this.pointer.x;
      const by = this.pointer.y;
      ctx.beginPath();
      ctx.arc(ax, ay, 10.5, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${pal.ochreRgb}, 0.85)`;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      if (Math.hypot(bx - ax, by - ay) > 14) {
        ctx.beginPath();
        ctx.setLineDash([4, 4]);
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.strokeStyle = `rgba(${pal.ochreRgb}, 0.8)`;
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }
}
