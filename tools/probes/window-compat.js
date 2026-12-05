// Do the window frames of a node theme hold with other toolkits and in everyday use? Real applications
// (GTK 4, Qt, Electron, Firefox, a terminal) on the second display of a test session, then the
// everyday things: moving, resizing, changing the focus, a dialog, a menu. For each case the frame
// must stay on its window (the picture under and over it follows the window's rectangle).
// Applications run with a throw-away profile (nothing of the user's is opened).
//   SMOKE_MONITORS='1920x1080 1920x1080' SMOKE_THEME_DIR=<theme> GNOMAC_SMOKE_SHOT=<dir> \
//   SMOKE_DRIVER=tools/probes/window-compat.js tools/smoke-test.sh 500
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {keyboard, log, normalWindows, shot, wait} from './probe-kit.js';

const TMP = '/tmp/claude-1000/compat';

function launch(argv, env = {}) {
    const launcher = Gio.SubprocessLauncher.new(Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE);
    for (const [k, v] of Object.entries(env))
        launcher.setenv(k, v, true);
    return launcher.spawnv(argv);
}

// What the frame of a window is doing, against what the window is.
function frameReport(frames, window) {
    if (!frames)
        return {baseline: true};
    const framed = frames._windows.get(window);
    const f = window.get_frame_rect();
    if (!framed)
        return {framed: false};
    const dx = framed.under ? Math.abs(framed.under.x - f.x) + Math.abs(framed.under.y - f.y) : -1;
    const dw = framed.under ? Math.abs(framed.under.width - (f.width + 9)) + Math.abs(framed.under.height - (f.height + 9)) : -1;
    const order = framed.actor.get_previous_sibling() === framed.under && framed.actor.get_next_sibling() === framed.over;
    return {framed: true, offset: dx, sizeDiff: dw, order, effect: framed.effect?.enabled};
}

// GNOMAC_COMPAT_TRACE=1: every read of a setting made after the scenario (the shell's teardown) is written to the
// journal with the top of its stack, to find who reads a setting that is already gone.
function installSettingsTrace() {
    for (const name of ['get_value', 'get_boolean', 'get_string', 'get_int', 'get_uint', 'get_double', 'get_strv']) {
        const original = Gio.Settings.prototype[name];
        Gio.Settings.prototype[name] = function (...args) {
            if (globalThis.__settingsTrace)
                console.log(`GNOMAC TRACE ${name}(${args[0]}) <- ${new Error().stack.split('\n').slice(1, 5).map(l => l.replace(/file:\/\/.*gnomac@nayzer974.github.io\//, '')).join(' | ')}`);
            return original.apply(this, args);
        };
    }
}

export async function run(extension) {
    try {
        if (GLib.getenv('GNOMAC_COMPAT_TRACE'))
            installSettingsTrace();
        const ui = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        ui.set_boolean('enable-hot-corners', false);
        ui.set_string('color-scheme', 'prefer-dark');
        GLib.mkdir_with_parents(`${TMP}/ff`, 0o755);
        GLib.mkdir_with_parents(`${TMP}/code-ud`, 0o755);
        GLib.mkdir_with_parents(`${TMP}/code-ext`, 0o755);
        await wait(14000);
        // Baseline (GNOMAC_COMPAT_BASELINE=1): the frames and the secondary dock off, to tell what the new modules cost.
        if (GLib.getenv('GNOMAC_COMPAT_BASELINE')) {
            const which = GLib.getenv('GNOMAC_COMPAT_BASELINE');   // 1 = both, frames, dock
            if (which !== 'dock')
                extension._settings.set_boolean('enable-window-frames', false);
            if (which !== 'frames')
                extension._settings.set_boolean('extended-dock', false);
            await wait(2000);
        }
        const second = Main.layoutManager.monitors[1];
        const frames = extension._modules.find(m => m.constructor.name === 'WindowFrames');
        const apps = [
            ['GTK 4 (Fichiers)', ['nautilus'], {}, [40, 80, 760, 520]],
            ['Qt (Dolphin)', ['dolphin'], {QT_QPA_PLATFORM: 'wayland'}, [820, 80, 760, 520]],
            ['Firefox', ['firefox', '--no-remote', '--profile', `${TMP}/ff`, 'about:blank'], {MOZ_ENABLE_WAYLAND: '1'}, [40, 620, 760, 380]],
            ['Electron (VS Code)', ['code', '--user-data-dir', `${TMP}/code-ud`, '--extensions-dir', `${TMP}/code-ext`, '--ozone-platform=wayland', '--disable-gpu', '--new-window'], {}, [820, 620, 760, 380]],
        ];
        const procs = [];
        const opened = [];
        for (const [label, argv, env, rect] of apps) {
            const before = new Set(normalWindows());
            try {
                procs.push(launch(argv, env));
            } catch (e) {
                log(`${label}: cannot start (${e.message})`);
                continue;
            }
            let window = null;
            for (let i = 0; i < 100 && !window; i++) {
                await wait(300);
                window = normalWindows().find(w => !before.has(w));
            }
            if (!window) {
                log(`${label}: no window within 30 s`);
                continue;
            }
            await wait(2500);
            window.move_to_monitor(Main.layoutManager.monitors.indexOf(second));
            await wait(400);
            for (let i = 0; i < 2; i++) {
                window.move_resize_frame(true, second.x + rect[0], second.y + rect[1], rect[2], rect[3]);
                await wait(700);
            }
            await wait(1500);
            opened.push({label, window});
            const f = window.get_frame_rect();
            log(`${label}: class ${window.get_wm_class()}, frame ${f.x - second.x},${f.y} ${f.width}x${f.height}, ${JSON.stringify(frameReport(frames, window))}`);
        }
        await shot('14a-compat-all');

        // everyday: move, resize, focus
        for (const {label, window} of opened) {
            const f = window.get_frame_rect();
            window.move_frame(true, f.x + 30, f.y + 20);
            await wait(500);
            const m = frameReport(frames, window);
            window.move_resize_frame(true, f.x + 30, f.y + 20, f.width - 60, f.height - 40);
            await wait(700);
            const r = frameReport(frames, window);
            Main.activateWindow(window);
            await wait(600);
            const fo = frameReport(frames, window);
            log(`${label}: after move ${JSON.stringify(m)}; after resize ${JSON.stringify(r)}; after focus ${JSON.stringify(fo)}; focused ${window.appears_focused}`);
        }
        await shot('14b-compat-after-moves');

        // a dialog: a real GTK dialog (zenity) over the files window; dialogs are never framed
        const files = opened.find(o => o.label.startsWith('GTK 4'));
        if (files && frames) {
            Main.activateWindow(files.window);
            await wait(800);
            const known = new Set(global.get_window_actors().map(a => a.meta_window));
            const framedBefore = frames._windows.size;
            let dialogProcess = null;
            try {
                dialogProcess = launch(['zenity', '--question', '--text=Fermer ce rapport ?', '--title=Question'], {});
            } catch (e) {
                log(`dialog: cannot start zenity (${e.message})`);
            }
            await wait(3000);
            const dialog = global.get_window_actors().map(a => a.meta_window).find(w => !known.has(w));
            log(`dialog: window ${dialog ? `type ${dialog.get_window_type()} (NORMAL=${Meta.WindowType.NORMAL}, DIALOG=${Meta.WindowType.DIALOG}), transient ${!!dialog.get_transient_for()}` : 'NONE'}; framed windows ${framedBefore} -> ${frames._windows.size}; dialog framed: ${dialog ? frames._windows.has(dialog) : '-'}`);
            await shot('14c-compat-dialog');
            dialogProcess?.force_exit();
            await wait(800);
        }
        // a menu: F10 opens the primary menu of a GTK 4 window; popups are not normal windows
        if (files && frames) {
            Main.activateWindow(files.window);
            await wait(600);
            await keyboard().press([], Clutter.KEY_F10);
            await wait(1000);
            log(`menu opened: framed windows ${frames._windows.size}, normal windows ${normalWindows().length}`);
            await shot('14d-compat-menu');
            await keyboard().press([], Clutter.KEY_Escape);
        }
        if (GLib.getenv('GNOMAC_COMPAT_TRACE'))
            globalThis.__settingsTrace = true;
        for (const p of procs)
            p.force_exit();
    } catch (e) {
        log(`FAIL compat: ${e}\n${e.stack ?? ''}`);
    }
    log('done');
}
