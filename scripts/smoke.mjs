// Headless smoke test for web/game.wasm. Runs with plain Node, no browser.
// Checks the ABI, boots the title screen, starts a run, plays ~15 seconds with
// simple movement and draws frames until the game-over screen.
import { readFile } from 'node:fs/promises';

const W = 384;
const H = 216;
const FB_BYTES = W * H * 4;
const K_UP = 1;
const K_DOWN = 2;
const K_LEFT = 4;
const K_RIGHT = 8;
const K_DASH = 16;
const K_CONFIRM = 32;
const K_PAUSE = 64;
const K_FIRE = 16384;
const EV_SHOOT = 1;
const EV_DEFEAT = 8192;
const EV_VICTORY = 4096;

function fail(message) {
  console.error(`wasm smoke FAILED: ${message}`);
  process.exit(1);
}

const bytes = await readFile(new URL('../web/game.wasm', import.meta.url));
const mod = await WebAssembly.compile(bytes);

const imports = WebAssembly.Module.imports(mod);
if (imports.length !== 0) fail(`expected no imports, found ${JSON.stringify(imports)}`);

const { exports: e } = await WebAssembly.instantiate(mod, {});
for (const name of ['init', 'state_size', 'step', 'draw', 'set_best', 'get_score', 'get_best', 'get_mode', 'get_tide', 'set_aim', 'set_seed']) {
  if (typeof e[name] !== 'function') fail(`missing export ${name}`);
}
if (!e.memory) fail('missing memory export');

if (e.__wasm_call_ctors) e.__wasm_call_ctors();

const stateSize = e.state_size() >>> 0;
if (stateSize < 1000) fail(`state size looks wrong: ${stateSize}`);

const statePtr = e.blood_alloc(stateSize, 16) >>> 0;
const fbPtr = e.blood_alloc(FB_BYTES, 16) >>> 0;
if (!statePtr || !fbPtr) fail('could not allocate memory');

e.init(statePtr, 0);
e.set_seed(statePtr, 0x12345678);
if ((e.get_mode(statePtr) >>> 0) !== 0) fail('init did not land on the title screen');
if ((e.get_best(statePtr) >>> 0) !== 0) fail('best score should start at 0');

let ev = e.step(statePtr, K_CONFIRM) >>> 0;
if ((e.get_mode(statePtr) >>> 0) !== 1) fail('confirm did not start a run');
if ((ev & 512) === 0) fail('starting a run did not emit the wave event');

// Play for a while with a simple square path, dashing now and then.
let frames = 0;
let maxTide = 1;
let ended = 0;
let shots = 0;
const path = [K_RIGHT, K_DOWN, K_LEFT, K_UP];
for (let i = 0; i < 3600; i++) {
  if ((e.get_mode(statePtr) >>> 0) === 3) {
    // Game over: rebuild state to keep testing restarts path.
    e.init(statePtr, 0);
    e.set_seed(statePtr, 0x12345678);
    e.step(statePtr, K_CONFIRM);
  }
  // Aim at a point above the arena center and hold fire most of the time.
  e.set_aim(statePtr, 192, 70, 1);
  const keys = path[Math.floor(i / 45) % path.length] | (i % 50 === 0 ? K_DASH : 0) | (i % 12 < 10 ? K_FIRE : 0);
  ev = e.step(statePtr, keys) >>> 0;
  if ((ev & EV_SHOOT) !== 0) shots += 1;
  ended |= ev & (EV_DEFEAT | EV_VICTORY);
  const tide = e.get_tide(statePtr) >>> 0;
  if (tide > maxTide) maxTide = tide;
  if (i % 10 === 0) e.draw(statePtr, fbPtr, FB_BYTES);
  frames += 1;
  // Pause toggle check once.
  if (i === 120) {
    e.step(statePtr, K_PAUSE);
    if ((e.get_mode(statePtr) >>> 0) !== 5) fail('pause did not open');
    e.step(statePtr, 0);
    e.step(statePtr, K_PAUSE);
    if ((e.get_mode(statePtr) >>> 0) !== 1) fail('pause did not resume');
  }
}
e.draw(statePtr, fbPtr, FB_BYTES);
const fb = new Uint8Array(e.memory.buffer, fbPtr, FB_BYTES);
let nonzero = 0;
for (let i = 0; i < fb.length; i++) if (fb[i] !== 0) nonzero += 1;
if (nonzero < 10000) fail(`rendered frame looks empty (${nonzero} nonzero bytes)`);
if (shots < 10) fail(`manual fire did not fire enough volleys (${shots})`);

console.log(
  `wasm smoke ok: module=${bytes.length}B state=${stateSize}B frames=${frames} maxTide=${maxTide} shots=${shots} endEvents=${ended} nonzeroBytes=${nonzero}`
);
