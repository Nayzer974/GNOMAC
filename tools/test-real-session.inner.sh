#!/usr/bin/env bash
# (the body of tools/test-real-session.sh, run inside its own session bus)
set -euo pipefail
ROOT="$TEST_ROOT"
UUID="gnomac@nayzer974.github.io"
WORK="$TEST_WORK"
# Guard: nothing is written unless everything points into the throw-away folder and the bus is not the user's.
case "$HOME$XDG_CONFIG_HOME$XDG_DATA_HOME" in
    "$WORK"*"$WORK"*"$WORK"*) ;;
    *) echo "xx the environment does not point into $WORK: refusing to run"; exit 2 ;;
esac
[[ "${DBUS_SESSION_BUS_ADDRESS:-}" != *"/run/user/"* && -n "${DBUS_SESSION_BUS_ADDRESS:-}" ]] || { echo "xx this is not a private bus: refusing to run"; exit 2; }
fail=0
ok()  { echo "  ok    $1"; }
bad() { echo "  FAIL  $1"; fail=1; }
check() { if eval "$2"; then ok "$1"; else bad "$1"; fi; }
S() { env -u GSETTINGS_SCHEMA_DIR "$ROOT/tools/real-session.sh" "$@"; }   # (as on the real machine: the script must find the schema by itself)

# An "old" installation, a user folder with a personal theme, GTK files, and settings.
OLD="$XDG_DATA_HOME/gnome-shell/extensions/$UUID"
mkdir -p "$OLD/schemas" "$XDG_CONFIG_HOME/gnomac/themes/mine" "$XDG_CONFIG_HOME/gtk-3.0" "$XDG_CONFIG_HOME/gtk-4.0"
cp -r "$ROOT/extension/$UUID/schemas/." "$OLD/schemas/"
glib-compile-schemas "$OLD/schemas"
echo '{"version-name": "0.0.old"}' > "$OLD/metadata.json"
echo "// old" > "$OLD/extension.js"
echo old-marker > "$OLD/marker"
echo '{"theme": 1}' > "$XDG_CONFIG_HOME/gnomac/themes/mine/theme.json"
echo "user css" > "$XDG_CONFIG_HOME/gnomac/user.css"
echo "/* GNOMAC */" > "$XDG_CONFIG_HOME/gtk-3.0/gnomac.css"
echo '@import url("gnomac.css");' > "$XDG_CONFIG_HOME/gtk-3.0/gtk.css"
export GSETTINGS_SCHEMA_DIR="$OLD/schemas"
gsettings set org.gnome.shell enabled-extensions "['a@b', '$UUID', 'c@d']"
gsettings set org.gnome.shell.extensions.gnomac theme-accent '#c01c28'
gsettings set org.gnome.desktop.wm.preferences button-layout 'close,minimize,maximize:'
snapshot() {   # everything the deploy must not touch, in one string
    {
        gsettings get org.gnome.shell enabled-extensions
        gsettings get org.gnome.desktop.wm.preferences button-layout
        gsettings get org.gnome.shell.extensions.gnomac theme-accent
        sha256sum "$XDG_CONFIG_HOME"/gtk-3.0/* "$XDG_CONFIG_HOME/gnomac/user.css" "$XDG_CONFIG_HOME/gnomac/themes/mine/theme.json"
    }
}
BEFORE="$(snapshot)"

B="$WORK/backup"
S backup "$B" > /dev/null
check "the backup holds the extension, the settings and the GTK files" \
    '[[ -f $B/extension-installed.tgz && -f $B/dconf-gnomac.ini && -f $B/gtk-gnomac-files.tgz && -f $B/gnomac-config.tgz && -f $B/SHA256SUMS ]]'
check "the backup verifies" 'S verify "$B" >/dev/null'
check "the backup verifies every time (it once failed at random on a SIGPIPE)" 'for _ in $(seq 1 25); do S verify "$B" >/dev/null || exit 1; done'
check "a backup is never overwritten" '! S backup "$B" >/dev/null 2>&1'

S deploy "$B" > /dev/null
check "a deploy without --apply changes nothing" '[[ -f $OLD/marker && ! -e $XDG_DATA_HOME/applications/org.gnomac.Console.desktop && "$(snapshot)" == "$BEFORE" ]]'

S deploy "$B" --apply --updater-off > /dev/null
check "the deploy puts the new extension in place" '[[ ! -e $OLD/marker && -f $OLD/extension.js && -f $OLD/modules/breach.js && -f $OLD/schemas/gschemas.compiled ]]'
check "the deploy writes the console launcher" 'grep -q "gnomac-console.js" "$XDG_DATA_HOME/applications/org.gnomac.Console.desktop"'
check "the deploy turns the updater off" '[[ "$(gsettings get org.gnome.shell.extensions.gnomac enable-updater)" == false ]]'
check "the deploy touches nothing else (extensions list, button layout, accent, GTK files, user css, theme)" \
    '[[ "$(snapshot)" == "$BEFORE" ]]'
check "no stray staging folder is left" '[[ ! -e $OLD.new ]]'

# A damaged backup is refused, by deploy and by restore.
cp -r "$B" "$WORK/damaged"
echo x >> "$WORK/damaged/dconf-gnomac.ini"
check "a damaged backup is refused by verify" '! S verify "$WORK/damaged" >/dev/null 2>&1'
check "a damaged backup is refused by deploy" '! S deploy "$WORK/damaged" --apply >/dev/null 2>&1'
check "a damaged backup is refused by restore" '! S restore "$WORK/damaged" >/dev/null 2>&1'

S restore "$B" > /dev/null
check "the restore gives the old extension back" '[[ -f $OLD/marker && "$(cat $OLD/extension.js)" == "// old" && ! -e $OLD/modules ]]'
check "the restore removes the console launcher that was not there" '[[ ! -e $XDG_DATA_HOME/applications/org.gnomac.Console.desktop ]]'
check "the restore gives the updater setting back" '[[ "$(gsettings get org.gnome.shell.extensions.gnomac enable-updater)" == true ]]'
check "after the restore everything is as before" '[[ "$(snapshot)" == "$BEFORE" ]]'

((fail == 0)) && echo "all real-session tests passed" || { echo "real-session tests FAILED"; exit 1; }
