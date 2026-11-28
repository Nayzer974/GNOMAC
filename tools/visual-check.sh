#!/usr/bin/env bash
# The visual check: a real headless shell with this checkout's extension takes the pictures of tools/probes/visual.js and they are compared with the
# references of tools/visual/ref/ (tools/visual/compare.py: a pixel differs beyond a tolerance, a picture beyond 0.02 % of its pixels; the masks of
# tools/visual/masks.json leave out a clock or a reading of the machine). It takes about five minutes (a real shell, 1920 x 1080, four scenes) and needs the same machine and fonts as the
# references: after a change that is MEANT to look different, look at the pictures and add them on purpose with --update.
#
#   tools/visual-check.sh            compare; on a difference the picture of what differs is written to /tmp/gnomac-visual-diff/
#   tools/visual-check.sh --update   take the pictures again and replace the references (look at them first: git diff shows the files change)
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SHOTS="$(mktemp -d)"
trap 'rm -rf "$SHOTS"' EXIT
LIMIT="${VISUAL_LIMIT:-280}"

SMOKE_MONITORS='1920x1080' GNOMAC_SMOKE_SHOT="$SHOTS" SMOKE_DRIVER="$ROOT/tools/probes/visual.js" "$ROOT/tools/smoke-test.sh" "$LIMIT" >"$SHOTS.log" 2>&1 || {
    echo "xx the scenes did not run to the end:"; tail -15 "$SHOTS.log"; rm -f "$SHOTS.log"; exit 1; }
rm -f "$SHOTS.log"

if [[ "${1:-}" == "--update" ]]; then
    mkdir -p "$ROOT/tools/visual/ref"
    # (the masked rectangles are painted over: a reference holds no user name, no network name, nothing of the machine)
    python3 "$ROOT/tools/visual/compare.py" --redact "$SHOTS" "$ROOT/tools/visual/ref" --masks "$ROOT/tools/visual/masks.json" >/dev/null
    echo ":: $(ls "$SHOTS"/*.png | wc -l) references written to tools/visual/ref/ with their masks painted over (git status shows which changed)"
    exit 0
fi
rm -rf /tmp/gnomac-visual-diff
python3 "$ROOT/tools/visual/compare.py" "$ROOT/tools/visual/ref" "$SHOTS" --masks "$ROOT/tools/visual/masks.json" --out /tmp/gnomac-visual-diff
