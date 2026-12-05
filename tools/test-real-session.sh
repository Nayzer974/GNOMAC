#!/usr/bin/env bash
# Tries tools/real-session.sh end to end in a throw-away home with its own session bus and its own settings:
# backup, verify, a dry run that changes nothing, the deploy, a damaged backup that is refused, and the restore
# that gives back exactly what was there.
#
# The environment is set BEFORE the bus starts: the settings service (dconf) is started by the bus and inherits
# the bus' environment, so a home exported afterwards would leave it writing in the REAL user's settings (this
# happened once: the real list of enabled extensions was overwritten). The inner script checks this before it
# writes anything.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'fusermount3 -uz "$WORK/run/gvfs" 2>/dev/null || true; rm -rf "$WORK" 2>/dev/null || true' EXIT
export TEST_ROOT="$ROOT" TEST_WORK="$WORK"
export HOME="$WORK/home" XDG_DATA_HOME="$WORK/home/.local/share" XDG_CONFIG_HOME="$WORK/home/.config" XDG_CACHE_HOME="$WORK/home/.cache"
export XDG_RUNTIME_DIR="$WORK/run"
mkdir -p "$HOME" "$XDG_DATA_HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME" "$XDG_RUNTIME_DIR"
chmod 700 "$XDG_RUNTIME_DIR"
export GSETTINGS_BACKEND=dconf
unset DBUS_SESSION_BUS_ADDRESS
dbus-run-session -- bash "$ROOT/tools/test-real-session.inner.sh"
