#!/bin/bash
# Development build of the Mac app on a local Mac (no installer, no signing).
#   scripts/mac-dev.sh           build the app bundle and start it
#   scripts/mac-dev.sh --test    also run the renderer, Electron and packaged smoke tests first
# Needs Node.js 26 (the version CI uses) on PATH or in ~/.local/node26/bin, and Xcode command line tools.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.local/node26/bin:$PATH"
command -v node >/dev/null || { echo "Node.js 26 is not installed." >&2; exit 1; }

# Install dependencies only when a lockfile changed since the last install.
for dir in renderer electron; do
  stamp="$dir/node_modules/.yuitracking-lock"
  if [ ! -f "$stamp" ] || ! cmp -s "$dir/package-lock.json" "$stamp"; then
    (cd "$dir" && npm ci --no-fund --no-audit)
    cp "$dir/package-lock.json" "$stamp"
  fi
done

if [ "${1:-}" = "--test" ]; then
  (cd renderer && npm test)
  (cd electron && npm test)
fi

if pgrep -f 'YuiTracking.app/Contents/MacOS/YuiTracking' >/dev/null; then
  echo "YuiTracking is running. Quit it and run this again." >&2
  exit 1
fi
(cd electron && npm run prepare:renderer && CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac --arm64 --dir)
if [ "${1:-}" = "--test" ]; then
  node tests/electron-smoke.cjs --packaged
fi
open dist/electron/mac-arm64/YuiTracking.app
echo "Started dist/electron/mac-arm64/YuiTracking.app"
