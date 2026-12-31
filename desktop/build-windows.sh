#!/usr/bin/env bash
# Build dist/BLOODTIDE.exe: a small Windows launcher with the web build embedded.
# Needs MinGW-w64 for x86_64 (set MINGW_CC to use a different compiler name).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
CC="${MINGW_CC:-x86_64-w64-mingw32-gcc}"

if ! command -v "$CC" >/dev/null 2>&1; then
  echo "error: $CC was not found." >&2
  echo "Install MinGW-w64 (for example: sudo apt-get install gcc-mingw-w64-x86-64-win32) or set MINGW_CC." >&2
  exit 1
fi

for f in web/index.html web/style.css web/host.js web/audio.js web/game.wasm; do
  if [ ! -s "$f" ]; then
    echo "error: missing $f. Run ./build.sh first." >&2
    exit 1
  fi
done

BUILD_DIR="$ROOT/desktop/.build"
mkdir -p "$BUILD_DIR" "$ROOT/dist"

echo "==> embedding web build"
python3 desktop/embed_assets.py "$BUILD_DIR/embedded_assets.h" \
  web/index.html ASSET_INDEX_HTML \
  web/style.css ASSET_STYLE_CSS \
  web/host.js ASSET_HOST_JS \
  web/audio.js ASSET_AUDIO_JS \
  web/game.wasm ASSET_GAME_WASM

echo "==> compiling dist/BLOODTIDE.exe"
"$CC" -O2 -s -mwindows -Wall -Wextra -static -static-libgcc \
  -I"$BUILD_DIR" -o "$ROOT/dist/BLOODTIDE.exe" desktop/launcher.c \
  -lws2_32 -lshell32 -luser32 -lgdi32

echo "OK: dist/BLOODTIDE.exe ($(du -h "$ROOT/dist/BLOODTIDE.exe" | cut -f1))"
