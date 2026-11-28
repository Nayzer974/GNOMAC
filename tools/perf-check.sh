#!/usr/bin/env bash
# The performance budget: a real headless shell with this checkout's extension measures what it costs at rest (CPU and painted frames, on the desktop and
# under the lock screen), whether lock and unlock leave memory behind, and how long the modules take to build; tools/perf/check.py judges the numbers against
# the limits of tools/perf-budget.json. A limit that was not measured fails (a probe that stopped early does not pass). It takes about four minutes.
#
#   tools/perf-check.sh              measure and judge
#   tools/perf-check.sh --show       measure and only show (no judgement): to choose a limit after a change that is meant to cost more
#
# The limits are this machine's, with room: CPU is noisy (a browser open, a build running) so run it on a quiet machine, and run it again before
# believing a failure.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG="/tmp/gnomac-smoke.log"                          # (what SMOKE_KEEP=1 keeps)

SMOKE_KEEP=1 SMOKE_MONITORS='1920x1080' SMOKE_DRIVER="$ROOT/tools/probes/perf-budget.js" "$ROOT/tools/smoke-test.sh" "${PERF_LIMIT:-290}" >/tmp/gnomac-perf.out 2>&1 || {
    echo "xx the measures did not run to the end:"; tail -12 /tmp/gnomac-perf.out; exit 1; }
if [[ "${1:-}" == "--show" ]]; then
    python3 -c "
import sys; sys.path.insert(0, '$ROOT/tools/perf')
import check
for name, value in sorted(check.parse(open('$LOG', errors='replace').read()).items()): print(f'{name:<28} {value:g}')"
    exit 0
fi
python3 "$ROOT/tools/perf/check.py" "$LOG" "$ROOT/tools/perf-budget.json"
