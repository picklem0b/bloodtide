# BLOODTIDE

[![CI](https://github.com/picklem0b/bloodtide/actions/workflows/ci.yml/badge.svg)](https://github.com/picklem0b/bloodtide/actions/workflows/ci.yml)
[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fpicklem0b%2Fbloodtide&project-name=bloodtide)

**Survive the crimson tide.** A fast pixel-art arena survival game written in [Blood](https://github.com/anomalyco/blood) and compiled to WebAssembly.

Every rule, enemy, bullet, pixel and timer runs in Blood. The browser host only sends input, copies the frame buffer and turns event bits into sound.

## How to play

Survive **8 tides**. Tides 2, 4 and 6 end in a boon choice (pick 1 of 3 upgrades). Tide 8 is **The Hollow King**, a two-phase boss.

- **There is no auto-aim or auto-fire.** Aim with the mouse and hold the left button to shoot. Every bolt flies where you point it. On keyboard only, hold the arrow keys to aim and fire; WASD still moves.
- **Dash** through enemies to reap them for 3 damage. Dashing also makes you briefly invulnerable.
- Kills fill the rage bar at the bottom of the HUD. At full rage, **Frenzy** starts: faster fire, extra bolts, piercing shots and extra speed.
- Enemies drop red orbs that add rage and score. Hearts restore one heart.
- Quick kills build a combo multiplier (up to x8). Taking a hit resets it.
- The arena is small. Keep moving, leave space, and dash at the right moment.

### Controls

| Action | Input |
| --- | --- |
| Move | `WASD` or the touch pad |
| Aim | Mouse, arrow keys, or hold a finger on the arena |
| Fire | Hold the left mouse button, hold an arrow key, or hold a finger on the arena |
| Dash | `Space` or `Shift`, or the DASH button |
| Pick a boon | `1` `2` `3`, `Left` / `Right` + `Enter`, or click/tap a card |
| Start / play again | `Enter`, `Space`, click or tap the arena |
| Pause / resume | `P` or `Esc`; click or tap the pause overlay to resume |
| Mute | `M` or the SOUND button |
| Fullscreen | `F` or the FULLSCREEN button |

Arrow keys aim and fire while held. They do not move the player. On touch screens, keep a finger on the arena to aim at that point and fire.

## What changed in v2 (custom changes)

v2 holds the custom changes requested on top of the base game. `main` and `v2` contain them; `v1` does not.

- **Manual shooting.** Removed auto-aim and auto-fire. Aim with the mouse and hold click to fire, or use the arrow keys. A crosshair shows the aim point. This makes the game a real challenge: no guaranteed hits, and target choice, leading your shots and dash timing matter.
- **Fits the screen.** The game frame now grows with the window and fills most of the desktop without scrolling. Tested from 800x600 up to 2560x1440.
- **Less crowded, more spacing.** The title screen uses a soft fade instead of a heavy box, the footer shows only the main controls, the tide pips under the HUD bar are gone, and pause, boon cards and overlay text have clear gaps.
- **Desktop polish.** Crosshair cursor while playing, click-to-resume from pause, click-to-start and card clicks, fullscreen, and a fresh random seed on every page load so runs vary.
- **Updated Windows launcher** (`dist/BLOODTIDE.exe`) rebuilt with the v2 web build.

## Run it

### Windows app

Run `dist/BLOODTIDE.exe` (double-click).

- It starts a small local server with the whole game embedded inside the file.
- It opens the game in its own app window using Microsoft Edge or Google Chrome. If neither is found, it opens in your default browser.
- Keep the small launcher window open while you play. Close it to stop the game.
- The file is not code-signed, so Windows SmartScreen can show a warning. Choose **More info**, then **Run anyway**.

### In a browser

The deployable site is the `web/` folder. Serve it over HTTP:

```sh
python3 scripts/serve.py          # serves web/ on 127.0.0.1:8080 and opens your browser
# or
python3 -m http.server 8080 -d web
```

Do not open `web/index.html` directly as a file: browsers cannot load `game.wasm` from `file://`.

## Tune the game

Almost every number lives in [`tuning.blood`](tuning.blood). Edit it, then run `./build.sh` to rebuild `web/game.wasm`.

| What you want to change | Constants in `tuning.blood` |
| --- | --- |
| Hearts, movement speed, dash cooldown and damage | `START_HP`, `PLAYER_SPEED`, `DASH_CD`, `DASH_IFRAMES`, `DASH_DAMAGE` |
| Fire rate, bolt damage, speed and spread | `FIRE_INTERVAL`, `BOLT_DAMAGE`, `BOLT_SPEED`, `BOLT_SPREAD` |
| Frenzy length and power | `FRENZY_TIME`, `RAGE_MAX`, `FRENZY_FIRE_MULT`, `FRENZY_EXTRA_BOLTS` |
| Number of tides and their length | `NUM_TIDES`, `tide_duration()` in `game.blood` |
| Enemy health, speed and score | `SHADE_*`, `BAT_*`, `BRUTE_*`, `WRAITH_*`, `SPITTER_*` |
| Boss fight | `BOSS_HP`, `BOSS_RING_COUNT`, `BOSS_BULLET_SPEED`, `BOSS_CHARGE_SPEED`, `BOSS_ADDS` |
| Boons | `BOON_*` constants and `boon_title` / `boon_desc*` text in `render.blood` |
| Drops and combo | `DROP_*`, `COMBO_WINDOW`, `COMBO_STEP`, `COMBO_MAX_MULT` |
| Colors | `C_*` palette at the bottom |
| Key bits, modes and sound events | `K_*`, `MODE_*`, `EV_*` |

Changing a key bit or an event bit? Update the matching table in `web/host.js` and `web/audio.js` too.

## Project layout

```
package.blood          package manifest and exported symbols
tuning.blood           all gameplay numbers, colors, key and event bits
game.blood             state, rules, enemy AI, tides, boons, boss, aim and shooting
render.blood           pixel renderer: world, HUD, reticle, overlays, title
font.blood             bitmap font used by the renderer
main.blood             the small exported host boundary
tests.blood            rule tests run by `blood test`
web/                   static browser game: index.html, style.css, host.js, audio.js, game.wasm
desktop/               Windows launcher source and asset embedding script
scripts/               local dev server and headless WASM smoke test
dist/BLOODTIDE.exe     ready-to-run Windows launcher (built from web/)
build.sh               check, lint, test and build web/game.wasm
vercel.json            Vercel static site configuration (serves web/)
.vercelignore          files Vercel does not need to upload
```

## Build from source

Needs:

- Blood 0.0.28 ([releases](https://github.com/anomalyco/blood/releases/tag/v0.0.28))
- Clang 16 or newer and `wasm-ld`
- Node.js 20+ for the headless smoke test (optional, but used by CI)

```sh
export PATH="$HOME/.blood/bin:$PATH"
./build.sh
```

`build.sh` runs:

1. `blood check`
2. `blood lint`
3. `blood test` (15 rule tests in `tests.blood`)
4. `blood build bloodtide.main --target wasm32-unknown-unknown --emit cdylib -o web/game.wasm`
5. `node scripts/smoke.mjs` (loads the WASM module, checks exports, starts a run, aims, holds fire, plays and draws frames)

### WASM interface

`web/game.wasm` has zero imports. Exports:

| Export | Meaning |
| --- | --- |
| `init(statePtr, best)` | Reset the state to the title screen |
| `state_size()` | Bytes needed for one game state |
| `step(statePtr, keys) -> events` | Advance one 60 Hz tick and return sound/event bits |
| `draw(statePtr, fbPtr, fbLen)` | Draw a 384x216 RGBA frame into linear memory |
| `set_aim(statePtr, x, y, active)` | Point the player at world position (x, y); `active = 0` clears pointer aim |
| `set_seed(statePtr, seed)` | Set the random seed for the next run |
| `set_best`, `get_score`, `get_best`, `get_mode`, `get_tide` | Small host helpers |
| `blood_alloc`, `blood_free`, `memory` | Memory helpers from the Blood runtime |

Key bits used by `step()`: move `W/A/S/D` = 1/4/2/8, dash 16, confirm 32, pause 64, boon 1/2/3 = 128/256/512, aim up/down/left/right = 1024/2048/4096/8192, fire = 16384.

## Tests and CI

- Rule tests: `blood test` (15 tests: movement, dash, manual fire and aim, arrow aim, boons, seeds, pause, defeat/restart, full renderer pass).
- Browserless WASM smoke test: `node scripts/smoke.mjs`.
- CI: [`.github/workflows/ci.yml`](.github/workflows/ci.yml) installs Blood 0.0.28, Clang and `wasm-ld` on Ubuntu, runs `./build.sh`, and uploads `web/` as a build artifact. It runs on pushes, pull requests and manual dispatch.

## Desktop launcher (Windows)

`dist/BLOODTIDE.exe` is a small native Windows launcher. It embeds `web/index.html`, `web/style.css`, `web/host.js`, `web/audio.js` and `web/game.wasm`, serves them on `127.0.0.1` with a random free port, and opens an Edge or Chrome app window for the game.

Rebuild it after changing anything in `web/`:

```sh
./desktop/build-windows.sh
```

That script needs MinGW-w64 for x86-64 (`x86_64-w64-mingw32-gcc`, or set `MINGW_CC`) and Python 3. On Debian or Ubuntu: `sudo apt-get install gcc-mingw-w64-x86-64-win32`.

## Deploy to Vercel

This repository is ready for Vercel as a static site. `vercel.json` sets the output directory to `web` and adds the right headers for `game.wasm`.

**From the Vercel dashboard**

1. Sign in at [vercel.com](https://vercel.com).
2. Choose **Add New → Project** and import `picklem0b/bloodtide`.
3. Keep the detected settings (no framework, no build command, output directory `web`). Deploy.

**From the command line**

```sh
npx vercel login
npx vercel --prod
```

Vercel serves `web/index.html` at the root. Every push to `main` deploys automatically once the GitHub repository is connected. The deploy button at the top of this file also imports the repository with the right project name.

## Branches and releases

- `main` — latest playable version (v2 custom changes merged).
- `v2` — custom changes requested on top of the base game: manual aim and fire, harder play, screen-fit and less crowded layout, desktop polish.
- `v1` (tag and release [`v1`](https://github.com/picklem0b/bloodtide/releases/tag/v1)) — base game built only from my own design: auto-fire bolts, original layout, same web build, launcher, tests, CI and Vercel setup.
- Both `main` and `v2` point to the same commit after the v2 merge. `v1` stays frozen as the base release.

Because `v1` is both a branch and a tag, use `git switch v1` for the branch and `git show v1` for the tag. To push them explicitly: `git push origin refs/heads/v1` and `git push origin refs/tags/v1`.

## Credits

Design, code, pixel art, font and procedural audio were all built for this project. Written in Blood; no game engine, no image or sound assets.
