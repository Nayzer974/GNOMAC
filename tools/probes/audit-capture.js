// GLOBAL AUDIT, captures and window behaviour on two displays. In one session: the desktop, the console
// of the theme, real applications on the second display (maximised, moved between displays, focus, a
// dialog, a menu), then SETTINGS, SYSTEM CONTROL and BREACH. Every capture is named by AUDIT_TAG.
//   AUDIT_TAG=1080 SMOKE_MONITORS='1920x1080 1920x1080' SMOKE_THEME_DIR=<theme> GNOMAC_SMOKE_SHOT=<dir> \
//   SMOKE_DRIVER=tools/probes/audit-capture.js tools/smoke-test.sh 600
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {keyboard, log, modalState, normalWindows, shot, wait} from './probe-kit.js';

const TAG = GLib.getenv('AUDIT_TAG') ?? 'a';
const name = n => `${TAG}-${n}`;
const ok = (label, cond, detail = '') => log(cond ? `audit: ${label} ok` : `FAIL audit: ${label} ${detail}`);
const spawn = argv => Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE);

function frameReport(frames, window) {
    const framed = frames?._windows.get(window);
    if (!framed)
        return {framed: false};
    const f = window.get_frame_rect();
    return {framed: true, offset: Math.abs(framed.under.x - f.x) + Math.abs(framed.under.y - f.y), order: framed.actor.get_previous_sibling() === framed.under};
}

async function openOn(index, argv, rect) {
    const before = new Set(normalWindows());
    const proc = spawn(argv);
    let window = null;
    for (let i = 0; i < 80 && !window; i++) {
        await wait(300);
        window = normalWindows().find(w => !before.has(w));
    }
    if (!window)
        return null;
    await wait(1500);
    const mon = Main.layoutManager.monitors[index];
    window.move_to_monitor(index);
    await wait(300);
    for (let i = 0; i < 2; i++) {
        window.move_resize_frame(true, mon.x + rect[0], mon.y + rect[1], rect[2], rect[3]);
        await wait(600);
    }
    return {window, proc};
}

export async function run(extension) {
    const procs = [];
    try {
        const ui = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        ui.set_boolean('enable-hot-corners', false);
        ui.set_string('color-scheme', 'prefer-dark');
        await wait(14000);
        Main.overview.hide();
        await wait(1500);
        const kb = keyboard();
        const monitors = Main.layoutManager.monitors;
        monitors.forEach((m, i) => log(`audit: monitor ${i}${i === Main.layoutManager.primaryIndex ? ' (primary)' : ''}: ${m.x},${m.y} ${m.width}x${m.height}`));
        const second = monitors[1];
        const k = Math.min(second.width / 1920, second.height / 1080);
        const r = (x, y, w, h) => [Math.round(x * k), Math.round(y * k), Math.round(w * k), Math.round(h * k)];
        const frames = extension._modules.find(m => m.constructor.name === 'WindowFrames');
        await shot(name('01-desktop'));

        // the console of the theme, on the primary display (the Super+Return shortcut)
        await kb.press([Clutter.KEY_Super_L], Clutter.KEY_Return);
        await wait(3500);
        const consoleWindow = normalWindows().find(w => (w.get_wm_class() ?? '').toLowerCase() === 'org.gnomac.console');
        ok('the console opens from its shortcut', !!consoleWindow);
        if (consoleWindow) {
            const f = consoleWindow.get_frame_rect();
            log(`audit: console frame ${f.x},${f.y} ${f.width}x${f.height}`);
        }
        await shot(name('02-console'));
        consoleWindow?.delete(global.get_current_time());
        await wait(1200);

        // real applications on the second display
        const apps = [
            ['nautilus', ['nautilus'], r(56, 72, 1080, 904)],
            ['system monitor', ['gnome-system-monitor'], r(1180, 72, 684, 470)],
            ['terminal', ['kgx'], r(1180, 586, 684, 390)],
        ];
        const opened = {};
        for (const [label, argv, rect] of apps) {
            const o = await openOn(1, argv, rect);
            if (o) {
                opened[label] = o.window;
                procs.push(o.proc);
            }
            ok(`${label} opens on the second display`, !!o);
        }
        await wait(1500);
        await shot(name('03-extended'));
        log(`audit: framed windows ${frames?._windows.size}`);

        // behaviours: maximise, move to the other display, focus
        const files = opened.nautilus;
        if (files) {
            files.maximize(Meta.MaximizeFlags.BOTH);
            await wait(1500);
            ok('a maximised window has no frame', frameReport(frames, files).framed === false || !frames._windows.get(files).under.visible, JSON.stringify(frameReport(frames, files)));
            await shot(name('04-maximised'));
            files.unmaximize(Meta.MaximizeFlags.BOTH);
            await wait(1200);
            ok('the frame comes back after un-maximising', frameReport(frames, files).framed === true && frames._windows.get(files).under.visible);
            files.move_to_monitor(0);
            await wait(1500);
            const rep = frameReport(frames, files);
            ok('the frame follows a window moved to the main display', rep.framed && rep.offset === 0, JSON.stringify(rep));
            await shot(name('05-moved-to-main'));
            files.move_to_monitor(1);
            await wait(1200);
            Main.activateWindow(opened['system monitor'] ?? files);
            await wait(800);
            ok('the frames stay in order after the focus changes', Object.values(opened).every(w => frameReport(frames, w).order !== false));
        }

        // a dialog and a menu
        const known = new Set(global.get_window_actors().map(a => a.meta_window));
        const dialog = spawn(['zenity', '--question', '--text=Fermer ce rapport ?', '--title=Question']);
        procs.push(dialog);
        await wait(3000);
        const dlgWindow = global.get_window_actors().map(a => a.meta_window).find(w => !known.has(w));
        ok('a dialog is never framed', !!dlgWindow && !frames?._windows.has(dlgWindow), dlgWindow ? '' : 'no dialog');
        await shot(name('06-dialog'));
        dialog.force_exit();
        await wait(800);
        if (files) {
            Main.activateWindow(files);
            await wait(600);
            await kb.press([], Clutter.KEY_F10);
            await wait(1000);
            await shot(name('07-menu'));
            await kb.press([], Clutter.KEY_Escape);
            await wait(500);
        }

        // the panels
        const panel = async (label, key, modifiers, prep = null) => {
            await kb.press(modifiers, key);
            await wait(2600);
            if (prep)
                await prep();
            await shot(name(label));
            await kb.press([], Clutter.KEY_Escape);
            await wait(800);
            ok(`${label}: Esc closes it and releases the grab`, Main.modalCount === 0, JSON.stringify(modalState()));
        };
        await panel('08-settings', Clutter.KEY_comma, [Clutter.KEY_Super_L], async () => {
            for (let i = 0; i < 6; i++) {
                await kb.press([], Clutter.KEY_e);
                await wait(250);
            }
            await wait(500);
        });
        await panel('09-control', Clutter.KEY_period, [Clutter.KEY_Super_L]);
        await panel('10-breach', Clutter.KEY_b, [Clutter.KEY_Super_L]);
    } catch (e) {
        log(`FAIL audit: ${e}\n${e.stack ?? ''}`);
    }
    for (const p of procs) {
        try {
            p.force_exit();
        } catch {
            // already gone
        }
    }
    log('done');
}
