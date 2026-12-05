// Gives the terminal the colours of the complete theme that is on (kitty only).
//
// kitty is configured by the user's own kitty.conf, which usually already pulls
// in a colour theme with an `include`. GNOMAC therefore never edits those colours:
// it writes its own file, ~/.config/kitty/gnomac-theme.conf, and adds ONE line
// at the very end of kitty.conf that includes it (a later setting wins in kitty,
// so the theme wins while it is on). With no theme on, the file holds nothing
// and the user's own colours apply again: that is the way back to the base look.
// Running kitty windows are told to reload their configuration (SIGUSR1).
//
// Nothing is done when kitty has no configuration folder, or when the user turned
// "Apply to the terminal" off.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {compileKitty} from './themeEngine.js';

export const KITTY_FILE = 'gnomac-theme.conf';
const INCLUDE_LINE = `include ./${KITTY_FILE}`;
const MARKER = '# GNOMAC: the colours of the complete theme in use (empty when none). Managed by GNOMAC.';

const kittyDir = () => GLib.build_filenamev([GLib.get_user_config_dir(), 'kitty']);

const read = path => {
    try {
        const [ok, bytes] = GLib.file_get_contents(path);
        return ok ? new TextDecoder().decode(bytes) : null;
    } catch {
        return null;
    }
};

// Has kitty.conf already got the include (in either spelling)?
const hasInclude = text => /^\s*include\s+(\.\/)?gnomac-theme\.conf\s*$/m.test(text);

// Makes kitty show `theme` (or the user's own colours with null). Returns what it
// did: 'no-kitty' | 'unchanged' | 'applied' | 'cleared'.
export function syncKitty(theme) {
    const dir = kittyDir();
    if (!GLib.file_test(dir, GLib.FileTest.IS_DIR))
        return 'no-kitty';
    const file = GLib.build_filenamev([dir, KITTY_FILE]);
    const want = compileKitty(theme) || `# GNOMAC: no complete theme is on, kitty keeps your own colours.\n`;
    const had = read(file);
    // No theme and nothing of ours there: leave the user's folder as it is.
    if (!theme?.terminal && had === null)
        return 'unchanged';
    let changed = had !== want;
    if (changed)
        GLib.file_set_contents(file, want);

    // The include is added only once a theme with terminal colours is on, and
    // only that one line is ever added.
    if (theme?.terminal) {
        const conf = GLib.build_filenamev([dir, 'kitty.conf']);
        const text = read(conf) ?? '';
        if (!hasInclude(text)) {
            const separator = text === '' || text.endsWith('\n') ? '' : '\n';
            GLib.file_set_contents(conf, `${text}${separator}\n${MARKER}\n${INCLUDE_LINE}\n`);
            changed = true;
        }
    }
    if (changed)
        reloadKitty();
    return changed ? (theme?.terminal ? 'applied' : 'cleared') : 'unchanged';
}

// kitty reloads kitty.conf (and what it includes) when it gets SIGUSR1. Not done
// by the test harness: it must never signal the real windows of whoever runs it.
function reloadKitty() {
    if (GLib.getenv('GNOMAC_SMOKE'))
        return;
    try {
        Gio.Subprocess.new(['pkill', '-USR1', '-x', 'kitty'], Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE);
    } catch (e) {
        logError(e, 'GNOMAC: cannot tell kitty to reload');
    }
}

// Uninstall (and "off for good"): the include line and our file go away.
export function removeKitty() {
    const dir = kittyDir();
    const conf = GLib.build_filenamev([dir, 'kitty.conf']);
    const text = read(conf);
    if (text !== null && (hasInclude(text) || text.includes(MARKER))) {
        const cleaned = text.split('\n').filter(l => l !== MARKER && !/^\s*include\s+(\.\/)?gnomac-theme\.conf\s*$/.test(l)).join('\n');
        GLib.file_set_contents(conf, cleaned.replace(/\n{3,}$/, '\n\n').replace(/\n+$/, '\n'));
    }
    try {
        GLib.unlink(GLib.build_filenamev([dir, KITTY_FILE]));
    } catch {
        // Nothing to remove.
    }
    reloadKitty();
}
