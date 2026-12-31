#!/usr/bin/env bash
# BLOODTIDE build: type check, lint, run the rule tests, then compile web/game.wasm.
# Needs Blood 0.0.28 on PATH (or in ~/.blood/bin), Clang 16+ and wasm-ld.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"
export PATH="$HOME/.blood/bin:$PATH"

if ! command -v blood >/dev/null 2>&1; then
  echo "error: blood was not found on PATH." >&2
  echo "Install Blood 0.0.28: https://github.com/anomalyco/blood/releases/tag/v0.0.28" >&2
  exit 1
fi

echo "==> blood check"
blood check

echo "==> blood lint"
blood lint

echo "==> blood test"
blood test

echo "==> build web/game.wasm"
mkdir -p web
blood build bloodtide.main --target wasm32-unknown-unknown --emit cdylib -o web/game.wasm

if command -v node >/dev/null 2>&1; then
  echo "==> wasm smoke test"
  node scripts/smoke.mjs
else
  echo "note: node not found, skipped the wasm smoke test"
fi

echo "OK: web/game.wasm is ready. Serve the web/ folder to play."
