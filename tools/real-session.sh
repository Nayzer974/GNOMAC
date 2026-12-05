#!/usr/bin/env bash
# Puts this checkout's extension in the REAL session in a way that can always be undone, and takes it out again.
# It is not install.sh: no GTK stylesheet, no fonts, no button layout, no touchpad, no other extension disabled,
# no sudo, no network, nothing about GDM, GRUB, Plymouth or initramfs. It only touches the GNOMAC extension.
#
#   tools/real-session.sh backup [DIR]            copy what a deploy touches (nothing is changed)
#   tools/real-session.sh verify DIR              check the copies against their checksums
#   tools/real-session.sh deploy DIR [--apply] [--updater-off]
#                                                 without --apply: only says what it would do
#   tools/real-session.sh restore DIR             put the backup back (the same as before the deploy)
#
# `deploy` refuses to run unless DIR is a backup that verifies. Wayland cannot reload the shell: the deployed
# code runs after the next login, the restored code too. The environment variables HOME and XDG_DATA_HOME are
# honoured, which is how tools/test-real-session.sh tries all of it in a throw-away home.

set -euo pipefail

UUID="gnomac@nayzer974.github.io"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA="${XDG_DATA_HOME:-$HOME/.local/share}"
CONFIG="${XDG_CONFIG_HOME:-$HOME/.config}"
EXT_SRC="$ROOT/extension/$UUID"
EXT_DST="$DATA/gnome-shell/extensions/$UUID"
CONSOLE_DESKTOP="$DATA/applications/org.gnomac.Console.desktop"
DCONF_PATH="/org/gnome/shell/extensions/gnomac/"

info() { printf '\033[1;34m::\033[0m %s\n' "$*"; }
die()  { printf '\033[1;31mxx\033[0m %s\n' "$*" >&2; exit 1; }

[[ $EUID -ne 0 ]] || die "Run as your normal user, not root."

# The GSettings keys other tools of the repo touch and the deploy does NOT: recorded anyway, so that a restore
# can prove they are as they were.
WATCHED_KEYS=(
    "org.gnome.shell enabled-extensions" "org.gnome.shell disabled-extensions" "org.gnome.shell disable-user-extensions"
    "org.gnome.desktop.wm.preferences button-layout" "org.gnome.desktop.interface font-name"
    "org.gnome.desktop.interface document-font-name" "org.gnome.desktop.wm.preferences titlebar-font"
    "org.gnome.desktop.interface color-scheme" "org.gnome.desktop.peripherals.touchpad tap-to-click"
)

gtk_files() {   # the GNOMAC files of the GTK folders, relative to CONFIG (the ones that exist)
    local f
    for f in gtk-3.0/gnomac.css gtk-3.0/gtk.css gtk-3.0/gtk.css.gnomac-backup gtk-4.0/gnomac.css gtk-4.0/gtk.css gtk-4.0/gtk.css.gnomac-backup; do
        [[ -e "$CONFIG/$f" || -L "$CONFIG/$f" ]] && echo "$f"
    done
}

cmd_backup() {
    local dir="${1:-$CONFIG/gnomac/backups/real-session-$(date +%Y-%m-%d-%H%M%S)}"
    [[ ! -e "$dir" ]] || die "$dir already exists: a backup is never overwritten."
    mkdir -p "$dir"
    info "Backing up to $dir"
    if [[ -d "$EXT_DST" ]]; then
        tar -C "$(dirname "$EXT_DST")" -czf "$dir/extension-installed.tgz" "$UUID"
        echo yes > "$dir/extension-existed"
    else
        echo no > "$dir/extension-existed"
    fi
    dconf dump "$DCONF_PATH" > "$dir/dconf-gnomac.ini"
    # A backup that verifies can still hold the wrong thing: an empty dump next to an installed extension means
    # the settings service read is not the real one (or the settings were lost). Better no backup than that one.
    if [[ -d "$EXT_DST" && ! -s "$dir/dconf-gnomac.ini" ]]; then
        rm -rf "$dir"
        die "The GNOMAC settings read as EMPTY although the extension is installed: not a usable backup (nothing was kept)."
    fi
    if [[ "$(gsettings get org.gnome.shell enabled-extensions 2>/dev/null | tr ',' '\n' | wc -l)" -lt 3 ]] && [[ -z "${GNOMAC_BACKUP_ANY:-}" ]] && [[ -d "$EXT_DST" ]]; then
        echo "!! org.gnome.shell enabled-extensions has fewer than 3 entries: check it is really your list (GNOMAC_BACKUP_ANY=1 to go on)." >&2
        rm -rf "$dir"
        exit 1
    fi
    : > "$dir/gsettings-watched.txt"
    local pair schema key
    for pair in "${WATCHED_KEYS[@]}"; do
        read -r schema key <<<"$pair"
        printf '%s\t%s\t%s\n' "$schema" "$key" "$(gsettings get "$schema" "$key" 2>/dev/null || echo UNSET)" >> "$dir/gsettings-watched.txt"
    done
    local files
    mapfile -t files < <(gtk_files)
    if ((${#files[@]})); then
        tar -C "$CONFIG" -czf "$dir/gtk-gnomac-files.tgz" "${files[@]}"
    fi
    [[ -e "$CONSOLE_DESKTOP" ]] && echo yes > "$dir/console-desktop-existed" || echo no > "$dir/console-desktop-existed"
    [[ -e "$CONSOLE_DESKTOP" ]] && cp "$CONSOLE_DESKTOP" "$dir/org.gnomac.Console.desktop"
    # The user's GNOMAC folder (settings of the extension, user.css, personal themes): not the other backups.
    if [[ -d "$CONFIG/gnomac" ]]; then
        tar -C "$CONFIG" --exclude='gnomac/backups' -czf "$dir/gnomac-config.tgz" gnomac
    fi
    {
        echo "GNOMAC real-session backup"
        echo "date: $(date -u +%FT%TZ)"
        echo "source checkout: $ROOT ($(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo no-git), branch $(git -C "$ROOT" branch --show-current 2>/dev/null || echo ?))"
        echo "installed extension: $(grep -o '"version-name": *"[^"]*"' "$EXT_DST/metadata.json" 2>/dev/null || echo none)"
        echo "files:"
        (cd "$dir" && ls -1)
    } > "$dir/MANIFEST.txt"
    (cd "$dir" && sha256sum -- * > SHA256SUMS.tmp && mv SHA256SUMS.tmp SHA256SUMS)
    info "Done: $(ls "$dir" | wc -l) files. Check it with: $0 verify $dir"
}

cmd_verify() {
    local dir="${1:?usage: verify DIR}"
    [[ -f "$dir/SHA256SUMS" ]] || die "$dir is not a backup (no SHA256SUMS)."
    (cd "$dir" && sha256sum --quiet -c SHA256SUMS) || die "The backup does not match its checksums: do not use it."
    for f in dconf-gnomac.ini gsettings-watched.txt extension-existed MANIFEST.txt; do
        [[ -e "$dir/$f" ]] || die "The backup lacks $f."
    done
    if [[ "$(cat "$dir/extension-existed")" == yes ]]; then
        # (not `tar | grep -q`: grep stops at the first match, tar then dies of SIGPIPE and `pipefail` called that a failure, at random)
        local listing
        listing="$(tar -tzf "$dir/extension-installed.tgz")" || die "The saved extension cannot be read."
        grep -qx "$UUID/extension.js" <<<"$listing" || die "The saved extension has no extension.js."
    fi
    info "The backup $dir is complete and intact."
}

cmd_deploy() {
    local dir="${1:?usage: deploy DIR [--apply] [--updater-off]}"; shift || true
    local apply=0 updater_off=0 arg
    for arg in "$@"; do
        case "$arg" in
            --apply) apply=1 ;;
            --updater-off) updater_off=1 ;;
            *) die "Unknown option: $arg" ;;
        esac
    done
    cmd_verify "$dir"
    [[ -f "$EXT_SRC/extension.js" ]] || die "No extension in $EXT_SRC."
    info "Deploy plan (only the GNOMAC extension):"
    echo "   replace   $EXT_DST   (from $EXT_SRC)"
    echo "   compile   $EXT_DST/schemas"
    echo "   write     $CONSOLE_DESKTOP   (the theme's console, so that the dock knows it)"
    ((updater_off)) && echo "   set       org.gnome.shell.extensions.gnomac enable-updater=false   (GitHub updates would overwrite the deployed code)"
    echo "   NOT done  GTK stylesheets, fonts, button layout, touchpad, other extensions, sudo, network, GDM, GRUB, Plymouth, initramfs"
    if ((! apply)); then
        info "Nothing was changed (add --apply to do it)."
        return
    fi
    mkdir -p "$(dirname "$EXT_DST")"
    # Copy first, swap after: a failed copy leaves the old extension in place.
    local staging="$EXT_DST.new"
    rm -rf "$staging"
    cp -r "$EXT_SRC" "$staging"
    glib-compile-schemas "$staging/schemas"
    rm -rf "$EXT_DST"
    mv "$staging" "$EXT_DST"
    mkdir -p "$(dirname "$CONSOLE_DESKTOP")"
    cat > "$CONSOLE_DESKTOP" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Console
Comment=A terminal drawn in the style of the GNOMAC theme
Exec=gjs -m $EXT_DST/console/gnomac-console.js
Icon=utilities-terminal
Terminal=false
Categories=System;TerminalEmulator;
StartupWMClass=org.gnomac.Console
NoDisplay=true
DESKTOP
    # (the extension's schema is not installed system-wide: gsettings only finds it in the extension's own folder)
    if ((updater_off)); then
        GSETTINGS_SCHEMA_DIR="$EXT_DST/schemas${GSETTINGS_SCHEMA_DIR:+:$GSETTINGS_SCHEMA_DIR}" gsettings set org.gnome.shell.extensions.gnomac enable-updater false
    fi
    info "Deployed. Log out and back in to load it. To go back: $0 restore $dir"
}

cmd_restore() {
    local dir="${1:?usage: restore DIR}"
    cmd_verify "$dir"
    info "Restoring from $dir"
    if [[ "$(cat "$dir/extension-existed")" == yes ]]; then
        rm -rf "$EXT_DST"
        mkdir -p "$(dirname "$EXT_DST")"
        tar -C "$(dirname "$EXT_DST")" -xzf "$dir/extension-installed.tgz"
    else
        rm -rf "$EXT_DST"
    fi
    dconf reset -f "$DCONF_PATH"
    dconf load "$DCONF_PATH" < "$dir/dconf-gnomac.ini"
    if [[ "$(cat "$dir/console-desktop-existed")" == yes ]]; then
        mkdir -p "$(dirname "$CONSOLE_DESKTOP")"
        cp "$dir/org.gnomac.Console.desktop" "$CONSOLE_DESKTOP"
    else
        rm -f "$CONSOLE_DESKTOP"
    fi
    if [[ -f "$dir/gtk-gnomac-files.tgz" ]]; then
        tar -C "$CONFIG" -xzf "$dir/gtk-gnomac-files.tgz"
    fi
    if [[ -f "$dir/gnomac-config.tgz" ]]; then
        # (the user's folder comes back as it was; the other backups sit next to it and are left alone)
        tar -C "$CONFIG" -xzf "$dir/gnomac-config.tgz"
    fi
    # The watched keys: put back only the ones the backup says were different now (a deploy changes none of
    # them; this is the proof, and the way back if something else changed them meanwhile).
    local schema key value now
    while IFS=$'\t' read -r schema key value; do
        [[ "$value" == UNSET ]] && continue
        now="$(gsettings get "$schema" "$key" 2>/dev/null || echo UNSET)"
        if [[ "$now" != "$value" ]]; then
            info "$schema $key was $now: back to $value"
            gsettings set "$schema" "$key" "$value"
        fi
    done < "$dir/gsettings-watched.txt"
    info "Restored. Log out and back in to load the restored extension."
}

case "${1:-}" in
    backup) shift; cmd_backup "$@" ;;
    verify) shift; cmd_verify "$@" ;;
    deploy) shift; cmd_deploy "$@" ;;
    restore) shift; cmd_restore "$@" ;;
    *) sed -n '2,17p' "$0"; exit 1 ;;
esac
