// BLOODTIDE browser host.
// The Blood module owns every rule, pixel and timer tick. This file only:
//   * feeds input bits and pointer aim into step() and set_aim()
//   * copies the RGBA framebuffer to the canvas
//   * turns event bits into sound (audio.js)
//   * handles best-score storage and page controls

import { createAudio, EV } from './audio.js';

const W = 384;
const H = 216;
const FB_BYTES = W * H * 4;
const STEP_SECONDS = 1 / 60;
const BEST_KEY = 'bloodtide.best.v1';
const MUTE_KEY = 'bloodtide.muted.v1';

// Key bits (must match tuning.blood).
const K_UP = 1;
const K_DOWN = 2;
const K_LEFT = 4;
const K_RIGHT = 8;
const K_DASH = 16;
const K_CONFIRM = 32;
const K_PAUSE = 64;
const K_ONE = 128;
const K_TWO = 256;
const K_THREE = 512;
const K_AIM_UP = 1024;
const K_AIM_DOWN = 2048;
const K_AIM_LEFT = 4096;
const K_AIM_RIGHT = 8192;
const K_FIRE = 16384;

// Modes (must match tuning.blood).
const MODE_TITLE = 0;
const MODE_PLAY = 1;
const MODE_BOON = 2;
const MODE_OVER = 3;
const MODE_WIN = 4;
const MODE_PAUSE = 5;
const SCENE_BY_MODE = ['title', 'play', 'boon', 'over', 'win', 'pause'];

// WASD moves. Arrow keys aim and fire while held. The mouse aims, and holding
// the left button fires. Space or Shift dashes.
const KEYMAP = {
  KeyW: K_UP, KeyS: K_DOWN, KeyA: K_LEFT, KeyD: K_RIGHT,
  ArrowUp: K_AIM_UP, ArrowDown: K_AIM_DOWN, ArrowLeft: K_AIM_LEFT, ArrowRight: K_AIM_RIGHT,
  Space: K_DASH, ShiftLeft: K_DASH, ShiftRight: K_DASH,
  Enter: K_CONFIRM, NumpadEnter: K_CONFIRM,
  KeyP: K_PAUSE, Escape: K_PAUSE,
  Digit1: K_ONE, Numpad1: K_ONE,
  Digit2: K_TWO, Numpad2: K_TWO,
  Digit3: K_THREE, Numpad3: K_THREE,
};

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d', { alpha: false });
const loading = document.getElementById('loading');
const loadingText = document.getElementById('loadingText');
const muteBtn = document.getElementById('muteBtn');
const muteLabel = document.getElementById('muteLabel');
const fullBtn = document.getElementById('fullBtn');
const fullLabel = document.getElementById('fullLabel');
const stageWrap = document.getElementById('stageWrap');
const gameShell = document.getElementById('gameShell');
const touchControls = document.getElementById('touchControls');

const audio = createAudio();

let engine = null;
let statePtr = 0;
let fbPtr = 0;
let imageData = null;
let fbView = null;
let memoryBuffer = null;

let held = 0;
let tapBits = 0;
let lastMode = -1;
let lastTide = -1;
let savedBest = 0;
let muted = false;
let running = false;
let started = false;

// Pointer state. Mouse aims at its last position over the canvas and fires while
// the left button is held. Touch devices aim by holding a finger on the arena.
const mouse = { has: false, x: W / 2, y: H / 2, down: false };
const touchAims = new Map();
let latchedAim = null;

try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch { /* storage blocked */ }
audio.setMuted(muted);
applyMuteUi();

function readBest() {
  try {
    const n = parseInt(localStorage.getItem(BEST_KEY) || '0', 10);
    return Number.isFinite(n) && n > 0 ? Math.min(n, 0xffffffff) : 0;
  } catch {
    return 0;
  }
}

function writeBest(v) {
  try { localStorage.setItem(BEST_KEY, String(v)); } catch { /* ignore */ }
}

function syncViews() {
  if (!engine) return;
  const buf = engine.memory.buffer;
  if (buf !== memoryBuffer) {
    memoryBuffer = buf;
    fbView = new Uint8Array(buf, fbPtr, FB_BYTES);
    imageData = new ImageData(W, H);
  }
}

function draw() {
  if (!engine) return;
  syncViews();
  engine.draw(statePtr, fbPtr, FB_BYTES);
  imageData.data.set(fbView);
  ctx.putImageData(imageData, 0, 0);
}

function updateAria(mode, tide) {
  let label = 'BLOODTIDE game screen.';
  if (mode === MODE_TITLE) label += ' Title screen. Press Enter, click, or tap to start.';
  else if (mode === MODE_PLAY) label += ` Playing tide ${tide} of 8. WASD moves, the mouse aims, click fires, Space dashes.`;
  else if (mode === MODE_BOON) label += ' Choose a boon with 1, 2, 3, Enter, or click a card.';
  else if (mode === MODE_PAUSE) label += ' Paused. Press P, Escape, or click to resume.';
  else if (mode === MODE_OVER || mode === MODE_WIN) label += ' Run finished. Press Enter, Space, or click to play again.';
  canvas.setAttribute('aria-label', label);
}

function tick() {
  if (!engine) return;

  // Pointer aim: an active touch on the arena wins, then the mouse position.
  const touchAim = touchAims.size > 0 ? touchAims.values().next().value : latchedAim;
  latchedAim = null;
  let aimX = mouse.x;
  let aimY = mouse.y;
  let aimActive = 0;
  if (touchAim) {
    aimX = touchAim.x;
    aimY = touchAim.y;
    aimActive = 1;
  } else if (mouse.has) {
    aimActive = 1;
  }
  engine.set_aim(statePtr, aimX, aimY, aimActive);

  let inputs = (held | tapBits) >>> 0;
  if (touchAim || mouse.down) inputs = (inputs | K_FIRE) >>> 0;
  tapBits = 0;
  const ev = engine.step(statePtr, inputs) >>> 0;

  if (ev !== 0) {
    audio.playEvents(ev);
    if ((ev & (EV.DEFEAT | EV.VICTORY)) !== 0) {
      const best = engine.get_best(statePtr) >>> 0;
      if (best !== savedBest) {
        savedBest = best;
        writeBest(best);
      }
    }
  }

  const mode = engine.get_mode(statePtr) >>> 0;
  const tide = engine.get_tide(statePtr) >>> 0;
  if (mode !== lastMode || tide !== lastTide) {
    lastMode = mode;
    lastTide = tide;
    audio.setScene(SCENE_BY_MODE[mode] || 'title', tide);
    gameShell.dataset.mode = String(mode);
    updateAria(mode, tide);
  }
}

let lastTime = 0;
let accumulator = 0;

function frame(now) {
  if (!running) return;
  requestAnimationFrame(frame);
  if (!lastTime) lastTime = now;
  let dt = (now - lastTime) / 1000;
  lastTime = now;
  if (dt < 0) dt = 0;
  if (dt > 0.25) dt = 0.25;
  accumulator += dt;
  let steps = 0;
  while (accumulator >= STEP_SECONDS && steps < 5) {
    tick();
    accumulator -= STEP_SECONDS;
    steps += 1;
  }
  if (steps === 5) accumulator = 0;
  draw();

  if (started) {
    started = false;
    loading.classList.add('is-hidden');
  }
}

// ------------------------------------------------------------ input

function clearHeld() {
  held = 0;
  mouse.down = false;
  touchAims.clear();
  latchedAim = null;
  if (touchControls) {
    touchControls.querySelectorAll('.tbtn.active').forEach((b) => b.classList.remove('active'));
  }
}

function onKeyDown(ev) {
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const code = ev.code;
  // Let keyboard users activate a focused top-bar button normally.
  if (ev.target && ev.target.tagName === 'BUTTON' && (code === 'Space' || code === 'Enter' || code === 'NumpadEnter')) return;
  if (code === 'KeyM') {
    ev.preventDefault();
    audio.unlock();
    if (!ev.repeat) toggleMute();
    return;
  }
  if (code === 'KeyF') {
    ev.preventDefault();
    audio.unlock();
    if (!ev.repeat) toggleFullscreen();
    return;
  }
  const bit = KEYMAP[code];
  if (bit) {
    ev.preventDefault();
    audio.unlock();
    held |= bit;
    // Latch the press for one tick so a tap shorter than a frame is never lost.
    if (!ev.repeat) tapBits |= bit;
  }
}

function onKeyUp(ev) {
  const bit = KEYMAP[ev.code];
  if (bit) {
    ev.preventDefault();
    held &= ~bit;
  }
}

window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('blur', clearHeld);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearHeld();
});

function canvasPoint(clientX, clientY) {
  const r = canvas.getBoundingClientRect();
  const x = ((clientX - r.left) / r.width) * W;
  const y = ((clientY - r.top) / r.height) * H;
  return {
    x: Math.min(W, Math.max(0, x)),
    y: Math.min(H, Math.max(0, y)),
  };
}

function updatePointerPoint(ev) {
  const p = canvasPoint(ev.clientX, ev.clientY);
  if (ev.pointerType === 'touch') {
    if (touchAims.has(ev.pointerId)) touchAims.set(ev.pointerId, p);
  } else {
    mouse.x = p.x;
    mouse.y = p.y;
    mouse.has = true;
  }
  return p;
}

function releasePointer(ev) {
  if (ev.pointerType === 'touch' || ev.pointerType === 'pen') {
    touchAims.delete(ev.pointerId);
  } else {
    mouse.down = false;
  }
}

canvas.addEventListener('pointerdown', (ev) => {
  if (ev.pointerType === 'mouse' && ev.button !== 0) return;
  ev.preventDefault();
  audio.unlock();
  const mode = lastMode;
  const p = updatePointerPoint(ev);

  if (mode === MODE_TITLE || mode === MODE_OVER || mode === MODE_WIN) {
    tapBits |= K_CONFIRM;
  } else if (mode === MODE_BOON) {
    if (p.y >= 40 && p.y <= 174) {
      let idx = Math.floor((p.x - 12) / 124);
      if (idx < 0) idx = 0;
      if (idx > 2) idx = 2;
      tapBits |= K_ONE << idx;
    }
  } else if (mode === MODE_PAUSE) {
    tapBits |= K_PAUSE;
  } else if (mode === MODE_PLAY) {
    try { canvas.setPointerCapture(ev.pointerId); } catch { /* not supported */ }
    if (ev.pointerType === 'mouse') {
      mouse.down = true;
    } else {
      // Touch or pen: hold on the arena to aim and fire at that point.
      touchAims.set(ev.pointerId, p);
      latchedAim = p;
    }
    // Latch one shot so a very fast click still fires.
    tapBits |= K_FIRE;
  }
  canvas.focus({ preventScroll: true });
});

canvas.addEventListener('pointermove', (ev) => {
  if (ev.pointerType === 'mouse' || ev.pointerType === 'pen') {
    updatePointerPoint(ev);
  } else if (touchAims.has(ev.pointerId)) {
    const p = canvasPoint(ev.clientX, ev.clientY);
    touchAims.set(ev.pointerId, p);
  }
});

canvas.addEventListener('pointerup', releasePointer);
canvas.addEventListener('pointercancel', releasePointer);
canvas.addEventListener('lostpointercapture', releasePointer);
window.addEventListener('pointerup', (ev) => {
  if (ev.target !== canvas) releasePointer(ev);
});
window.addEventListener('pointercancel', (ev) => {
  if (ev.target !== canvas) releasePointer(ev);
});
canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());

if (touchControls) {
  touchControls.querySelectorAll('.tbtn').forEach((btn) => {
    const bit = parseInt(btn.dataset.bit || '0', 10);
    const press = (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      audio.unlock();
      held |= bit;
      tapBits |= bit;
      btn.classList.add('active');
      try { btn.setPointerCapture(ev.pointerId); } catch { /* not supported */ }
    };
    const release = (ev) => {
      if (ev) ev.preventDefault();
      held &= ~bit;
      btn.classList.remove('active');
    };
    btn.addEventListener('pointerdown', press);
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('lostpointercapture', release);
    btn.addEventListener('contextmenu', (ev) => ev.preventDefault());
  });
}

// ------------------------------------------------------------ page chrome

function applyMuteUi() {
  if (!muteBtn || !muteLabel) return;
  muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
  muteLabel.textContent = muted ? 'MUTED' : 'SOUND ON';
  muteBtn.title = muted ? 'Unmute sound (M)' : 'Mute sound (M)';
}

function toggleMute() {
  muted = !muted;
  audio.setMuted(muted);
  applyMuteUi();
  try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch { /* ignore */ }
}

function toggleFullscreen() {
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  } else if (stageWrap.requestFullscreen) {
    stageWrap.requestFullscreen().catch(() => {});
  }
}

function applyFullUi() {
  const on = !!document.fullscreenElement;
  if (fullBtn) fullBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  if (fullLabel) fullLabel.textContent = on ? 'EXIT' : 'FULLSCREEN';
  if (fullBtn) fullBtn.title = on ? 'Exit fullscreen (F)' : 'Fullscreen (F)';
}

if (muteBtn) muteBtn.addEventListener('click', () => { audio.unlock(); toggleMute(); muteBtn.blur(); });
if (fullBtn) fullBtn.addEventListener('click', () => { toggleFullscreen(); fullBtn.blur(); });
document.addEventListener('fullscreenchange', applyFullUi);

// ------------------------------------------------------------ boot

function freshSeed() {
  try {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    if (a[0] !== 0) return a[0] >>> 0;
  } catch { /* fall through */ }
  return (((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0) || 1) >>> 0;
}

async function boot() {
  if (location.protocol === 'file:') {
    throw new Error('This page must be opened through a local web server (or the desktop launcher) so the browser can load game.wasm. See README.md.');
  }
  const res = await fetch('game.wasm');
  if (!res.ok) throw new Error(`Could not load game.wasm (HTTP ${res.status}).`);
  const bytes = await res.arrayBuffer();
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const e = instance.exports;
  if (e.__wasm_call_ctors) e.__wasm_call_ctors();

  const stateSize = e.state_size() >>> 0;
  const sp = e.blood_alloc(stateSize, 16) >>> 0;
  const fp = e.blood_alloc(FB_BYTES, 16) >>> 0;
  if (!sp || !fp) throw new Error('Could not allocate game memory.');

  engine = e;
  statePtr = sp;
  fbPtr = fp;
  savedBest = readBest();
  e.init(statePtr, savedBest >>> 0);
  // A fresh seed each page load. Replays in the same session keep advancing the stream.
  e.set_seed(statePtr, freshSeed());
  syncViews();

  window.__bloodtide = {
    engine: e,
    statePtr,
    press(bit) { tapBits |= bit >>> 0; },
    hold(bit, down) { if (down) held |= bit >>> 0; else held &= ~(bit >>> 0); },
    setAim(x, y, active = 1) { e.set_aim(statePtr, x, y, active ? 1 : 0); },
    mode() { return e.get_mode(statePtr) >>> 0; },
    tide() { return e.get_tide(statePtr) >>> 0; },
    score() { return e.get_score(statePtr) >>> 0; },
    best() { return e.get_best(statePtr) >>> 0; },
    lastMode: () => lastMode,
    lastTide: () => lastTide,
  };

  audio.setScene('title', 0);
  gameShell.dataset.mode = String(MODE_TITLE);
  draw();
  updateAria(MODE_TITLE, 0);

  running = true;
  started = true;
  lastTime = 0;
  accumulator = 0;
  requestAnimationFrame(frame);
}

boot().catch((err) => {
  console.error('[bloodtide] boot failed:', err);
  if (loading && loadingText) {
    loading.classList.remove('is-hidden');
    loading.classList.add('is-error');
    loadingText.textContent = err && err.message ? err.message : 'The tide could not be summoned. Reload the page to try again.';
  }
});
