import { SoundEngine, SCALES, VOICES } from './audio.js';
import { KineticWorld, PRESETS } from './physics.js';
import { exportMuseumPoster } from './poster.js';

const THEME_STORAGE_KEY = 'svobodny-hod-theme';
const THEME_META_COLOR = {
  paper: '#F2EFE9',
  graphite: '#141513',
};
const SCOPE_STROKE_COLOR = {
  paper: '#181715',
  graphite: '#ECE8DF',
};

const TOOL_BY_DIGIT = {
  Digit1: 'string',
  Digit2: 'pluck',
  Digit3: 'emitter',
  Digit4: 'well',
  Digit5: 'erase',
};

const dom = {
  root: document.documentElement,
  metaThemeColor: document.getElementById('meta-theme-color'),
  metaAppleStatusBar: document.getElementById('meta-apple-status-bar'),
  appShell: document.getElementById('app-shell'),
  worldIndex: document.getElementById('world-index'),
  worldSwitcher: document.getElementById('world-switcher'),
  worldTabs: Array.from(document.querySelectorAll('.world-tab')),
  btnSound: document.getElementById('btn-sound'),
  btnSoundLabel: document.getElementById('btn-sound-label'),
  soundScope: document.getElementById('sound-scope'),
  btnPoster: document.getElementById('btn-poster'),
  btnTheme: document.getElementById('btn-theme'),
  btnNote: document.getElementById('btn-note'),

  stageWrap: document.getElementById('stage-wrap'),
  canvas: document.getElementById('stage'),
  autopilotLog: document.getElementById('autopilot-log'),
  autopilotLogText: document.getElementById('autopilot-log-text'),
  telNote: document.getElementById('tel-note'),
  telFreq: document.getElementById('tel-freq'),
  telStrings: document.getElementById('tel-strings'),
  telSeed: document.getElementById('tel-seed'),
  stageHint: document.getElementById('stage-hint'),
  stageToast: document.getElementById('stage-toast'),

  toolGroup: document.getElementById('tool-group'),
  toolKeys: Array.from(document.querySelectorAll('.tool-key')),
  selectScale: document.getElementById('select-scale'),
  selectVoice: document.getElementById('select-voice'),
  rangeGravity: document.getElementById('range-gravity'),
  valGravity: document.getElementById('val-gravity'),
  rangeEcho: document.getElementById('range-echo'),
  valEcho: document.getElementById('val-echo'),
  rangeTrail: document.getElementById('range-trail'),
  valTrail: document.getElementById('val-trail'),
  btnAutopilot: document.getElementById('btn-autopilot'),
  btnPause: document.getElementById('btn-pause'),
  btnPauseMobile: document.getElementById('btn-pause-mobile'),
  btnRandomize: document.getElementById('btn-randomize'),
  btnClear: document.getElementById('btn-clear'),

  btnSheetToggle: document.getElementById('btn-sheet-toggle'),
  btnSheetClose: document.getElementById('btn-sheet-close'),
  sheetBackdrop: document.getElementById('sheet-backdrop'),

  noteDrawer: document.getElementById('note-drawer'),
  btnNoteClose: document.getElementById('btn-note-close'),
  drawerBackdrop: document.getElementById('drawer-backdrop'),
};

function readSavedTheme() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'paper' || saved === 'graphite') return saved;
  } catch {
    // Ignore storage access errors in private contexts
  }
  return 'paper';
}

function saveTheme(theme) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage access errors
  }
}

function getPresetById(presetId) {
  if (Array.isArray(PRESETS)) {
    return PRESETS.find((p) => p.id === presetId) || PRESETS[0];
  }
  return PRESETS?.[presetId] || null;
}

function getScaleName(scaleId) {
  if (SCALES && SCALES[scaleId]?.name) return SCALES[scaleId].name;
  const opt = dom.selectScale?.selectedOptions?.[0];
  return opt ? opt.textContent.trim() : scaleId;
}

function getVoiceName(voiceId) {
  if (VOICES && VOICES[voiceId]?.name) return VOICES[voiceId].name;
  const opt = dom.selectVoice?.selectedOptions?.[0];
  return opt ? opt.textContent.trim() : voiceId;
}

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

const state = {
  theme: readSavedTheme(),
  preset: 'garden',
  scale: 'pentatonic',
  voice: 'harp',
  tool: 'string',
  gravity: 0.35,
  echo: 0.42,
  trail: 0.55,
  autonomous: true,
  paused: false,
  userMutedManually: false,
  hintDismissed: false,
  drawerOpen: false,
  sheetOpen: false,
  lastStats: {
    strings: 0,
    seed: '0000',
  },
};

let autopilotTimer = 0;
let toastTimer = 0;
let activePointerId = null;

const sound = new SoundEngine();

const world = new KineticWorld(dom.canvas, {
  onPluck({ freq, noteName, velocity, pan }) {
    if (sound.isEnabled) {
      sound.pluck({ freq, velocity, pan });
    }
    if (dom.telNote && noteName) {
      dom.telNote.textContent = noteName;
    }
    if (dom.telFreq && Number.isFinite(freq)) {
      dom.telFreq.textContent = `${freq.toFixed(1)} Hz`;
    }
  },
  onStats(stats = {}) {
    const stringCount = stats.stringCount ?? stats.strings;
    state.lastStats = {
      ...state.lastStats,
      ...stats,
      strings: stringCount ?? state.lastStats.strings,
    };
    if (dom.telStrings && stringCount !== undefined) {
      dom.telStrings.textContent = String(stringCount);
    }
    if (dom.telSeed && stats.seed !== undefined) {
      dom.telSeed.textContent = String(stats.seed);
    }
    if (stats.lastNote && dom.telNote && dom.telNote.textContent === '—') {
      dom.telNote.textContent = String(stats.lastNote);
    }
  },
  onAutopilotLog(msg) {
    showAutopilotLog(msg);
  },
});

/* ==========================================================================
   Уведомления и телеметрия
   ========================================================================== */

function showAutopilotLog(msg) {
  if (!msg || !dom.autopilotLog || !dom.autopilotLogText) return;
  dom.autopilotLogText.textContent = msg;
  dom.autopilotLog.dataset.visible = 'true';
  clearTimeout(autopilotTimer);
  autopilotTimer = window.setTimeout(() => {
    dom.autopilotLog.dataset.visible = 'false';
  }, 4500);
}

function showToast(msg, durationMs = 2600) {
  if (!msg || !dom.stageToast) return;
  dom.stageToast.textContent = msg;
  dom.stageToast.dataset.visible = 'true';
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    dom.stageToast.dataset.visible = 'false';
  }, durationMs);
}

function dismissHint() {
  if (state.hintDismissed) return;
  state.hintDismissed = true;
  if (dom.stageHint) {
    dom.stageHint.dataset.hidden = 'true';
  }
}

/* ==========================================================================
   Управление звуком и живой осциллограф
   ========================================================================== */

function syncSoundButtonUI(enabled) {
  if (!dom.btnSound) return;
  dom.btnSound.dataset.enabled = enabled ? 'true' : 'false';
  dom.btnSound.setAttribute('aria-pressed', enabled ? 'true' : 'false');
  if (dom.btnSoundLabel) {
    dom.btnSoundLabel.textContent = enabled ? 'Звук' : 'Включить звук';
  }
}

async function enableSound({ silent = false } = {}) {
  try {
    const unlocked = await sound.unlock();
    sound.setEnabled(true);
    sound.setScale(state.scale);
    sound.setVoice(state.voice);
    sound.setEcho(state.echo);
    const active = Boolean(sound.isEnabled || unlocked);
    syncSoundButtonUI(active);
    if (active && !silent) {
      sound.uiClick('tap');
    }
    return active;
  } catch {
    syncSoundButtonUI(false);
    return false;
  }
}

function disableSound() {
  state.userMutedManually = true;
  sound.setEnabled(false);
  syncSoundButtonUI(false);
}

async function toggleSound() {
  if (sound.isEnabled) {
    disableSound();
  } else {
    state.userMutedManually = false;
    await enableSound();
  }
}

function uiTap() {
  if (sound.isEnabled) {
    sound.uiClick('tap');
  }
}

const scopeCtx = dom.soundScope ? dom.soundScope.getContext('2d') : null;
const waveBuffer = new Float32Array(128);
const SCOPE_LOGICAL_W = 36;
const SCOPE_LOGICAL_H = 16;

function setupScopeCanvas() {
  if (!dom.soundScope || !scopeCtx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  dom.soundScope.width = Math.round(SCOPE_LOGICAL_W * dpr);
  dom.soundScope.height = Math.round(SCOPE_LOGICAL_H * dpr);
  scopeCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function drawOscilloscope() {
  if (scopeCtx && sound.isEnabled) {
    sound.getWaveformData(waveBuffer);
    scopeCtx.clearRect(0, 0, SCOPE_LOGICAL_W, SCOPE_LOGICAL_H);
    scopeCtx.beginPath();
    scopeCtx.lineWidth = 1.5;
    scopeCtx.lineCap = 'round';
    scopeCtx.lineJoin = 'round';
    scopeCtx.strokeStyle = SCOPE_STROKE_COLOR[state.theme] || '#181715';

    const midY = SCOPE_LOGICAL_H * 0.5;
    const amp = SCOPE_LOGICAL_H * 0.42;
    const step = SCOPE_LOGICAL_W / (waveBuffer.length - 1);

    for (let i = 0; i < waveBuffer.length; i += 1) {
      const sample = Math.max(-1, Math.min(1, waveBuffer[i] * 2.2));
      const x = i * step;
      const y = midY - sample * amp;
      if (i === 0) {
        scopeCtx.moveTo(x, y);
      } else {
        scopeCtx.lineTo(x, y);
      }
    }
    scopeCtx.stroke();
  }
  window.requestAnimationFrame(drawOscilloscope);
}

/* ==========================================================================
   Синхронизация состояния UI и физического мира
   ========================================================================== */

function applyTheme(theme, { persist = true } = {}) {
  state.theme = theme === 'graphite' ? 'graphite' : 'paper';
  dom.root.dataset.theme = state.theme;
  const bgColor = THEME_META_COLOR[state.theme];
  if (dom.metaThemeColor) {
    dom.metaThemeColor.setAttribute('content', bgColor);
  }
  if (dom.metaAppleStatusBar) {
    dom.metaAppleStatusBar.setAttribute(
      'content',
      state.theme === 'graphite' ? 'black' : 'default'
    );
  }
  dom.root.style.backgroundColor = bgColor;
  if (document.body) {
    document.body.style.backgroundColor = bgColor;
  }
  if (persist) {
    saveTheme(state.theme);
  }
  world.setTheme(state.theme);
}

function setGravityUI(normVal) {
  const clamped = clamp01(normVal);
  state.gravity = clamped;
  const pct = Math.round(clamped * 100);
  if (dom.rangeGravity) dom.rangeGravity.value = String(pct);
  if (dom.valGravity) dom.valGravity.textContent = `${pct}%`;
  world.setGravity(clamped);
}

function setEchoUI(normVal) {
  const clamped = clamp01(normVal);
  state.echo = clamped;
  const pct = Math.round(clamped * 100);
  if (dom.rangeEcho) dom.rangeEcho.value = String(pct);
  if (dom.valEcho) dom.valEcho.textContent = `${pct}%`;
  sound.setEcho(clamped);
}

function setTrailUI(normVal) {
  const clamped = clamp01(normVal);
  state.trail = clamped;
  const pct = Math.round(clamped * 100);
  if (dom.rangeTrail) dom.rangeTrail.value = String(pct);
  if (dom.valTrail) dom.valTrail.textContent = `${pct}%`;
  world.setTrail(clamped);
}

function setToolUI(tool) {
  state.tool = tool;
  if (dom.stageWrap) {
    dom.stageWrap.dataset.tool = tool;
  }
  for (const btn of dom.toolKeys) {
    btn.setAttribute('aria-checked', btn.dataset.tool === tool ? 'true' : 'false');
  }
  world.setTool(tool);
}

function setPresetUI(presetId) {
  state.preset = presetId;
  for (const tab of dom.worldTabs) {
    const active = tab.dataset.preset === presetId;
    tab.setAttribute('aria-selected', active ? 'true' : 'false');
    if (active && dom.worldIndex && tab.dataset.index) {
      dom.worldIndex.textContent = `№ ${tab.dataset.index}`;
    }
  }
  world.setPreset(presetId);

  const preset = getPresetById(presetId);
  const worldState = typeof world.getState === 'function' ? world.getState() : null;
  const nextGravity =
    preset?.defaultGravity ?? worldState?.gravity ?? state.gravity;
  const nextTrail =
    preset?.defaultTrail ?? worldState?.trail ?? state.trail;

  setGravityUI(nextGravity);
  setTrailUI(nextTrail);
}

function setScaleUI(scaleId) {
  state.scale = scaleId;
  if (dom.selectScale) dom.selectScale.value = scaleId;
  sound.setScale(scaleId);
  world.setScale(scaleId);
}

function setVoiceUI(voiceId) {
  state.voice = voiceId;
  if (dom.selectVoice) dom.selectVoice.value = voiceId;
  sound.setVoice(voiceId);
}

function setAutopilotUI(enabled) {
  state.autonomous = Boolean(enabled);
  if (dom.btnAutopilot) {
    dom.btnAutopilot.setAttribute('aria-pressed', state.autonomous ? 'true' : 'false');
  }
  world.setAutonomous(state.autonomous);
}

function setPausedUI(paused) {
  state.paused = Boolean(paused);
  const val = state.paused ? 'true' : 'false';
  if (dom.btnPause) dom.btnPause.setAttribute('aria-pressed', val);
  if (dom.btnPauseMobile) dom.btnPauseMobile.setAttribute('aria-pressed', val);
  world.setPaused(state.paused);
}

function setDrawerOpen(open) {
  state.drawerOpen = Boolean(open);
  if (state.drawerOpen && state.sheetOpen) {
    setSheetOpen(false);
  }
  if (dom.appShell) {
    dom.appShell.dataset.drawerOpen = state.drawerOpen ? 'true' : 'false';
  }
  if (dom.noteDrawer) {
    dom.noteDrawer.setAttribute('aria-hidden', state.drawerOpen ? 'false' : 'true');
  }
  if (dom.btnNote) {
    dom.btnNote.setAttribute('aria-expanded', state.drawerOpen ? 'true' : 'false');
  }
  if (state.drawerOpen) {
    dom.btnNoteClose?.focus({ preventScroll: true });
  }
}

function setSheetOpen(open) {
  state.sheetOpen = Boolean(open);
  if (state.sheetOpen && state.drawerOpen) {
    setDrawerOpen(false);
  }
  if (dom.appShell) {
    dom.appShell.dataset.sheetOpen = state.sheetOpen ? 'true' : 'false';
  }
  if (dom.btnSheetToggle) {
    dom.btnSheetToggle.setAttribute('aria-expanded', state.sheetOpen ? 'true' : 'false');
  }
}

async function handleExportPoster() {
  uiTap();
  const worldState = typeof world.getState === 'function' ? world.getState() : {};
  const presetObj = getPresetById(state.preset);
  const activeTab = dom.worldTabs.find((t) => t.dataset.preset === state.preset);
  const presetName = presetObj?.name || activeTab?.textContent.trim() || state.preset;
  const seed = worldState.seed ?? state.lastStats.seed ?? '0000';
  const stringCount =
    worldState.stringCount ?? worldState.strings ?? state.lastStats.strings ?? 0;

  const result = await exportMuseumPoster(dom.canvas, {
    title: 'Свободный ход',
    presetName,
    scaleName: getScaleName(state.scale),
    voiceName: getVoiceName(state.voice),
    seed,
    stringCount,
    theme: state.theme,
  });

  if (result && typeof result === 'object' && result.method === 'cancelled') {
    return;
  }
  const filename =
    (result && typeof result === 'object' && result.filename) ||
    `svobodny-hod-${seed}.png`;
  showToast(`Постер сохранён · ${filename}`);
}

/* ==========================================================================
   Ресайз холста и Pointer Events
   ========================================================================== */

function handleResize() {
  if (!dom.stageWrap) return;
  const rect = dom.stageWrap.getBoundingClientRect();
  const width = Math.max(1, Math.floor(rect.width));
  const height = Math.max(1, Math.floor(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  world.resize(width, height, dpr);
  setupScopeCanvas();
}

function getCanvasPoint(event) {
  const rect = dom.canvas.getBoundingClientRect();
  return {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
  };
}

dom.canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
});

dom.canvas.addEventListener('pointerdown', (e) => {
  if (activePointerId !== null && activePointerId !== e.pointerId) return;
  activePointerId = e.pointerId;
  dismissHint();

  if (!sound.isEnabled && !state.userMutedManually) {
    enableSound({ silent: true });
  }

  try {
    dom.canvas.setPointerCapture(e.pointerId);
  } catch {
    // Ignore pointer capture errors on synthetic events
  }

  const { x, y } = getCanvasPoint(e);
  world.pointerDown(x, y, {
    button: e.button,
    shiftKey: e.shiftKey,
  });
});

dom.canvas.addEventListener('pointermove', (e) => {
  if (activePointerId !== null && activePointerId !== e.pointerId) return;
  const { x, y } = getCanvasPoint(e);
  world.pointerMove(x, y);
});

dom.canvas.addEventListener('pointerup', (e) => {
  if (activePointerId !== null && activePointerId !== e.pointerId) return;
  activePointerId = null;
  try {
    if (dom.canvas.hasPointerCapture(e.pointerId)) {
      dom.canvas.releasePointerCapture(e.pointerId);
    }
  } catch {
    // Ignore
  }
  const { x, y } = getCanvasPoint(e);
  world.pointerUp(x, y);
});

dom.canvas.addEventListener('pointercancel', (e) => {
  if (activePointerId !== null && activePointerId !== e.pointerId) return;
  activePointerId = null;
  try {
    if (dom.canvas.hasPointerCapture(e.pointerId)) {
      dom.canvas.releasePointerCapture(e.pointerId);
    }
  } catch {
    // Ignore
  }
  world.pointerCancel();
});

/* ==========================================================================
   Привязка контролов интерфейса
   ========================================================================== */

dom.worldSwitcher?.addEventListener('click', (e) => {
  const tab = e.target.closest('.world-tab');
  if (!tab || !tab.dataset.preset) return;
  if (tab.dataset.preset === state.preset) return;
  uiTap();
  setPresetUI(tab.dataset.preset);
});

dom.btnSound?.addEventListener('click', () => {
  toggleSound();
});

dom.btnPoster?.addEventListener('click', () => {
  handleExportPoster();
});

dom.btnTheme?.addEventListener('click', () => {
  uiTap();
  applyTheme(state.theme === 'paper' ? 'graphite' : 'paper');
});

dom.btnNote?.addEventListener('click', () => {
  uiTap();
  setDrawerOpen(!state.drawerOpen);
});

dom.btnNoteClose?.addEventListener('click', () => {
  uiTap();
  setDrawerOpen(false);
  dom.btnNote?.focus({ preventScroll: true });
});

dom.drawerBackdrop?.addEventListener('click', () => {
  setDrawerOpen(false);
});

dom.btnSheetToggle?.addEventListener('click', () => {
  uiTap();
  setSheetOpen(!state.sheetOpen);
});

dom.btnSheetClose?.addEventListener('click', () => {
  uiTap();
  setSheetOpen(false);
});

dom.sheetBackdrop?.addEventListener('click', () => {
  setSheetOpen(false);
});

dom.toolGroup?.addEventListener('click', (e) => {
  const key = e.target.closest('.tool-key');
  if (!key || !key.dataset.tool) return;
  uiTap();
  setToolUI(key.dataset.tool);
});

dom.selectScale?.addEventListener('change', (e) => {
  uiTap();
  setScaleUI(e.target.value);
});

dom.selectVoice?.addEventListener('change', (e) => {
  uiTap();
  setVoiceUI(e.target.value);
});

dom.rangeGravity?.addEventListener('input', (e) => {
  setGravityUI(Number(e.target.value) / 100);
});

dom.rangeEcho?.addEventListener('input', (e) => {
  setEchoUI(Number(e.target.value) / 100);
});

dom.rangeTrail?.addEventListener('input', (e) => {
  setTrailUI(Number(e.target.value) / 100);
});

dom.btnAutopilot?.addEventListener('click', () => {
  uiTap();
  setAutopilotUI(!state.autonomous);
});

function handleTogglePause() {
  uiTap();
  setPausedUI(!state.paused);
}

dom.btnPause?.addEventListener('click', handleTogglePause);
dom.btnPauseMobile?.addEventListener('click', handleTogglePause);

dom.btnRandomize?.addEventListener('click', () => {
  uiTap();
  world.randomizeSketch();
  showToast('Собран новый эскиз', 1800);
});

dom.btnClear?.addEventListener('click', () => {
  uiTap();
  world.clearAll();
  if (dom.telNote) dom.telNote.textContent = '—';
  if (dom.telFreq) dom.telFreq.textContent = '— Hz';
  showToast('Холст очищен', 1800);
});

/* ==========================================================================
   Горячие клавиши (работают в русской и английской раскладках через e.code)
   ========================================================================== */

function isEditableElement(el) {
  if (!el) return false;
  const tag = el.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'SELECT' ||
    tag === 'TEXTAREA' ||
    el.isContentEditable
  );
}

window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') {
    if (state.drawerOpen) {
      e.preventDefault();
      setDrawerOpen(false);
      dom.btnNote?.focus({ preventScroll: true });
      return;
    }
    if (state.sheetOpen) {
      e.preventDefault();
      setSheetOpen(false);
      dom.btnSheetToggle?.focus({ preventScroll: true });
      return;
    }
    return;
  }

  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (isEditableElement(document.activeElement)) return;

  if (TOOL_BY_DIGIT[e.code]) {
    e.preventDefault();
    uiTap();
    setToolUI(TOOL_BY_DIGIT[e.code]);
    return;
  }

  switch (e.code) {
    case 'Space':
      e.preventDefault();
      handleTogglePause();
      break;
    case 'KeyM':
      e.preventDefault();
      toggleSound();
      break;
    case 'KeyA':
      e.preventDefault();
      uiTap();
      setAutopilotUI(!state.autonomous);
      break;
    case 'KeyR':
      e.preventDefault();
      uiTap();
      world.randomizeSketch();
      showToast('Собран новый эскиз', 1800);
      break;
    case 'KeyT':
      e.preventDefault();
      uiTap();
      applyTheme(state.theme === 'paper' ? 'graphite' : 'paper');
      break;
    case 'KeyP':
      e.preventDefault();
      handleExportPoster();
      break;
    default:
      break;
  }
});

/* ==========================================================================
   Инициализация
   ========================================================================== */

if (typeof ResizeObserver !== 'undefined' && dom.stageWrap) {
  const resizeObserver = new ResizeObserver(() => {
    handleResize();
  });
  resizeObserver.observe(dom.stageWrap);
}
window.addEventListener('resize', handleResize);

applyTheme(state.theme, { persist: false });
syncSoundButtonUI(false);
setEchoUI(state.echo);
setScaleUI(state.scale);
setVoiceUI(state.voice);
setToolUI(state.tool);
setAutopilotUI(state.autonomous);
setPausedUI(false);
handleResize();
setPresetUI(state.preset);

world.start();
window.requestAnimationFrame(drawOscilloscope);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
  });
}
