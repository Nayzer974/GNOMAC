#!/usr/bin/env bash
# Start GNOME Shell headless with the extension from this checkout, in a
# throw-away session (own D-Bus, own settings, own data dir), drive it with
# tools/smoke-driver.js and report what GNOMAC logs. Your real session and
# settings are not touched.
#
#   tools/smoke-test.sh [max-seconds]       default: 150
#   SMOKE_KEEP=1 tools/smoke-test.sh        also keep the full log
#   SMOKE_MONITORS='1280x800 1024x768' tools/smoke-test.sh   several monitors
#   GNOMAC_SMOKE_SHOT=DIR tools/smoke-test.sh   also save screenshots in DIR
#   SMOKE_APPS=150 tools/smoke-test.sh      add launchers, to see how the Launchpad copes
#   SMOKE_CACHE_DIR=DIR tools/smoke-test.sh keep the cache between runs (second login of a session)
#   SMOKE_DRIVER=tools/probes/shortcuts.js tools/smoke-test.sh   run your own scenario (tools/probe-kit.js)
#   SMOKE_WALLPAPER=/path/picture.png tools/smoke-test.sh   the desktop picture of the test session
#   SMOKE_THEME_DIR=~/.config/gnomac/themes/mine tools/smoke-test.sh   a theme FOLDER of yours, copied into
#                                           the test session and ON from the start (its fonts too): see it
#                                           without installing anything (SMOKE_DRIVER=tools/probes/theme-preview.js)
#   SMOKE_TOLERATE='regex'                  messages a scenario provokes on purpose (every other scenario stays strict)
#
# Exit status: 0 = loaded, driven to the end, no error; 1 = errors or the
# driver did not finish; 2 = the test could not run.
set -u

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UUID="gnomac@nayzer974.github.io"
MAX_SECONDS="${1:-150}"

command -v gnome-shell >/dev/null || { echo "gnome-shell not found" >&2; exit 2; }
command -v dbus-run-session >/dev/null || { echo "dbus-run-session not found" >&2; exit 2; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
EXT="$WORK/data/gnome-shell/extensions/$UUID"
mkdir -p "$WORK/data/gnome-shell/extensions" "$WORK/config/glib-2.0/settings" "$WORK/cache" "$WORK/Desktop"
cp -r "$ROOT/extension/$UUID" "$EXT"
# SMOKE_DRIVER=path runs your own scenario instead (see tools/probe-kit.js).
cp "${SMOKE_DRIVER:-$ROOT/tools/smoke-driver.js}" "$EXT/smoke-driver.js"
cp "$ROOT/tools/probe-kit.js" "$EXT/probe-kit.js"
cp "$ROOT/tools/prefs-smoke.js" "$EXT/prefs-smoke.js"
cp "$ROOT/tools/prefs-port-smoke.js" "$EXT/prefs-port-smoke.js"
glib-compile-schemas "$EXT/schemas"

# Start the driver a few seconds after the extension is enabled.
python3 - "$EXT/extension.js" <<'EOF'
import sys
path = sys.argv[1]
src = open(path).read()
hook = """        GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 8, () => {
            import('./smoke-driver.js').then(m => m.run(this))
                .catch(e => console.log(`GNOMAC-SMOKE: FAIL import: ${e}`));
            return GLib.SOURCE_REMOVE;
        });
"""
marker = "        this._start(new Set(), {sliced: true});\n"
assert marker in src, "extension.js changed: cannot place the smoke hook"
open(path, 'w').write(src.replace(marker, marker + hook, 1))
EOF

# Wallpapers for the picker and a few launchers for the dock to build.
mkdir -p "$WORK/Pictures/Wallpapers"
python3 - "$WORK/Pictures/Wallpapers" <<'EOF2'
import struct, sys, zlib

def png(path, w, h, color):
    raw = b''.join(b'\x00' + b''.join(bytes(color(x, y)) for x in range(w)) for y in range(h))

    def chunk(tag, data):
        body = tag + data
        return struct.pack('>I', len(data)) + body + struct.pack('>I', zlib.crc32(body) & 0xffffffff)

    header = struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', header)
                           + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b''))

for i in range(4):
    png(f"{sys.argv[1]}/wall{i}.png", 480, 300,
        lambda x, y, i=i: ((x * 255) // 480, (y * 255) // 300, 60 + 50 * i))
EOF2

# SMOKE_APPS=150 adds that many launchers (a real machine has dozens or hundreds).
if [[ -n "${SMOKE_APPS:-}" ]]; then
    mkdir -p "$WORK/data/applications"
    for i in $(seq 1 "$SMOKE_APPS"); do
        printf '[Desktop Entry]\nType=Application\nName=Smoke app %03d\nExec=true\nIcon=application-x-executable\n' "$i" \
            > "$WORK/data/applications/smoke-$i.desktop"
    done
fi

favorites=""
for app in org.gnome.Nautilus org.gnome.Console org.gnome.TextEditor org.gnome.Calculator org.gnome.Settings; do
    [[ -f "/usr/share/applications/$app.desktop" ]] && favorites+="'$app.desktop', "
done

# SMOKE_REAL_EXTENSIONS=1: the other extensions of the real session (the ones in its enabled list that sit in
# ~/.local/share/gnome-shell/extensions) are COPIED into the test session and enabled there next to GNOMAC, to
# see GNOMAC among the neighbours of a real machine. The real list is only read; nothing is written back.
ENABLED_LIST="'$UUID'"
if [[ "${SMOKE_REAL_EXTENSIONS:-0}" == 1 || -n "${SMOKE_EXTENSIONS:-}" ]]; then
    if [[ -n "${SMOKE_EXTENSIONS:-}" ]]; then
        real_list="$(tr ' ' '\n' <<<"$SMOKE_EXTENSIONS")"      # (SMOKE_EXTENSIONS="uuid uuid": just these)
    else
        real_list="$(gsettings get org.gnome.shell enabled-extensions 2>/dev/null | tr -d "[]'" | tr ',' '\n' | sed 's/^ *//; s/ *$//' | grep -v '^$' || true)"
    fi
    while IFS= read -r other; do
        [[ -n "$other" && "$other" != "$UUID" ]] || continue
        if [[ -d "${HOME}/.local/share/gnome-shell/extensions/$other" ]]; then
            cp -r "${HOME}/.local/share/gnome-shell/extensions/$other" "$WORK/data/gnome-shell/extensions/$other"
        fi
        ENABLED_LIST+=", '$other'"
    done <<<"$real_list"
fi
# SMOKE_KITTY=1: the user's kitty configuration is copied into the test session (the theme writes its colours there).
if [[ "${SMOKE_KITTY:-0}" == 1 && -d "$HOME/.config/kitty" ]]; then
    cp -r "$HOME/.config/kitty" "$WORK/config/kitty"
fi

cat > "$WORK/config/glib-2.0/settings/keyfile" <<EOF
[org/gnome/shell]
enabled-extensions=[$ENABLED_LIST]
disable-user-extensions=false
welcome-dialog-last-shown-version='999'
favorite-apps=[${favorites%, }]

[org/gnome/shell/extensions/gnomac]
whatsnew-seen=999
EOF
# SMOKE_WALLPAPER=/path/to/picture.png: the desktop picture of the test session.
if [[ -n "${SMOKE_WALLPAPER:-}" ]]; then
    cat >> "$WORK/config/glib-2.0/settings/keyfile" <<EOF

[org/gnome/desktop/background]
picture-uri='file://$SMOKE_WALLPAPER'
picture-uri-dark='file://$SMOKE_WALLPAPER'
picture-options='zoom'
EOF
fi
# SMOKE_THEME_DIR=/path/to/theme-folder: copied into the test session's own
# config (never the real one), switched on in its settings, its fonts made
# available to it. Nothing of your session is touched.
if [[ -n "${SMOKE_THEME_DIR:-}" ]]; then
    [[ -f "$SMOKE_THEME_DIR/theme.json" ]] || { echo "SMOKE_THEME_DIR: no theme.json in $SMOKE_THEME_DIR" >&2; exit 2; }
    theme_id="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["id"])' "$SMOKE_THEME_DIR/theme.json")"
    mkdir -p "$WORK/config/gnomac/themes"
    cp -r "$SMOKE_THEME_DIR" "$WORK/config/gnomac/themes/$theme_id"
    if [[ -d "$SMOKE_THEME_DIR/assets/fonts" ]]; then
        mkdir -p "$WORK/data/fonts"
        find "$SMOKE_THEME_DIR/assets/fonts" -type f \( -name '*.ttf' -o -name '*.otf' \) -exec cp {} "$WORK/data/fonts/" \;
    fi
    cat >> "$WORK/config/glib-2.0/settings/keyfile" <<EOF

[org/gnome/shell/extensions/gnomac]
theme-pack-enabled=true
theme-pack='$theme_id'
EOF
fi
{
    echo "XDG_DESKTOP_DIR=\"$WORK/Desktop\""
    echo "XDG_PICTURES_DIR=\"$WORK/Pictures\""
} > "$WORK/config/user-dirs.dirs"

# SMOKE_REAL_EXTENSIONS=1 copies the real session's other extensions into the test session (read-only on the real one).
# SMOKE_KITTY=1 copies your kitty configuration into it.
# SMOKE_WRAP=<program> starts the shell through that program (a gdb wrapper to find who logs a critical).
# SMOKE_MONITORS="1280x800 1920x1080" runs with several virtual monitors.
MONITOR_ARGS=()
for size in ${SMOKE_MONITORS:-1280x800}; do
    MONITOR_ARGS+=(--virtual-monitor "$size")
done

LOG="$WORK/shell.log"
env XDG_DATA_HOME="$WORK/data" XDG_CONFIG_HOME="$WORK/config" XDG_CACHE_HOME="${SMOKE_CACHE_DIR:-$WORK/cache}" \
    GSETTINGS_BACKEND=keyfile GTK_A11Y=none NO_AT_BRIDGE=1 GNOMAC_SMOKE=1 \
    timeout "$((MAX_SECONDS + 15))" dbus-run-session -- \
    timeout "$MAX_SECONDS" ${SMOKE_WRAP:-} gnome-shell --headless --wayland --no-x11 \
        --wayland-display gnomac-smoke "${MONITOR_ARGS[@]}" > "$LOG" 2>&1

if [[ "${SMOKE_KEEP:-0}" == 1 ]]; then
    cp "$LOG" "${TMPDIR:-/tmp}/gnomac-smoke.log"
    echo "full log: ${TMPDIR:-/tmp}/gnomac-smoke.log"
fi

# Only what happens while the shell is running counts: objects are destroyed
# in no particular order while it shuts down.
RUN="$WORK/run.log"
awk '/Shutting down GNOME Shell/ {exit} {print}' "$LOG" > "$RUN"
echo "---- $(wc -l < "$RUN") log lines before shutdown, $(grep -c 'GNOMAC-SMOKE:' "$RUN") driver lines"

status=0
grep -E "GNOMAC-SMOKE: (modules|done|after reloads)" "$RUN" | cut -c1-200

if ! grep -q "GNOMAC-SMOKE: done" "$RUN"; then
    echo "!! the driver did not reach its end"
    status=1
fi

errors="$(grep -E "GNOMAC-SMOKE: FAIL|JS ERROR|Gjs-CRITICAL|-CRITICAL|TypeError|ReferenceError|SyntaxError|has been already disposed|is not a function|is not defined|GNOMAC [a-z ]*:|GNOMAC:" "$RUN" \
    | sed -E 's/^\(gnome-shell:[0-9]+\): //; s/[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]+: //' \
    | grep -vE "KMS thread|search provider|GNOMAC startup:|GNOMAC boot animation:" \
    | { if [[ -n "${SMOKE_TOLERATE:-}" ]]; then grep -vE "$SMOKE_TOLERATE" || true; else cat; fi; } || true)"
# SMOKE_TOLERATE=<regex>: messages that are known and not the extension's (a scenario names them; every other scenario stays strict).
if [[ -n "$errors" ]]; then
    status=1
    echo "---- errors (count, message)"
    echo "$errors" | cut -c1-260 | sort | uniq -c | sort -rn | head -40
fi

(( status == 0 )) && echo "RESULT: ok" || echo "RESULT: FAILED"
exit "$status"
