// EXTENDED MODE of a node theme on two displays, with real applications: the console of the theme
// on the main display, a file manager, a system monitor and a terminal on the second one; the
// compact dock is clicked; the displays are "reconnected" (monitors-changed) and nothing may be left over.
// Run with SMOKE_MONITORS='1920x1080 1920x1080' (or '1920x1080 1280x800') and a node theme:
//   SMOKE_THEME_DIR=<theme> GNOMAC_SMOKE_SHOT=<dir> SMOKE_DRIVER=tools/probes/extended-mode.js tools/smoke-test.sh 400
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {drawnAreas} from './lib/widgetCanvas.js';

import {keyboard, log, normalWindows, pointer, shot, wait} from './probe-kit.js';

const spawn = argv => Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE);

async function openOnSecond(argv, rect) {
    const before = new Set(normalWindows());
    const process = spawn(argv);
    let window = null;
    for (let i = 0; i < 60 && !window; i++) {
        await wait(300);
        window = normalWindows().find(w => !before.has(w));
    }
    if (!window) {
        log(`no window for ${argv[0]}`);
        return null;
    }
    await wait(1200);
    const [mon] = Main.layoutManager.monitors.slice(1);
    window.move_to_monitor(Main.layoutManager.monitors.indexOf(mon));
    await wait(300);
    window.move_resize_frame(true, mon.x + rect[0], mon.y + rect[1], rect[2], rect[3]);
    await wait(600);
    // (a window with a minimum size can answer the first request with another place: ask again)
    window.move_resize_frame(true, mon.x + rect[0], mon.y + rect[1], rect[2], rect[3]);
    await wait(600);
    return {window, process};
}

export async function run(extension) {
    try {
        const ui = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        ui.set_boolean('enable-hot-corners', false);
        // (the test session's own settings: the applications are shown in their dark style, as the theme wants)
        ui.set_string('color-scheme', 'prefer-dark');
        await wait(14000);
        const monitors = Main.layoutManager.monitors;
        monitors.forEach((m, i) => log(`monitor ${i}${i === Main.layoutManager.primaryIndex ? ' (primary)' : ''}: ${m.x},${m.y} ${m.width}x${m.height}`));
        const second = monitors[1];
        const k = Math.min(second.width / 1920, second.height / 1080);
        const apps = GLib.build_filenamev([GLib.get_user_data_dir(), 'applications']);
        GLib.mkdir_with_parents(apps, 0o755);
        GLib.file_set_contents(`${apps}/org.gnomac.Console.desktop`,
            '[Desktop Entry]\nType=Application\nName=Console\nIcon=utilities-terminal\nExec=true\nStartupWMClass=org.gnomac.Console\n');
        await wait(400);
        await shot('13a-two-displays-empty');

        // the console of the theme, on the main display, from the shortcut
        const kb = keyboard();
        await kb.press([Clutter.KEY_Super_L], Clutter.KEY_Return);
        for (let i = 0; i < 60 && normalWindows().length === 0; i++)
            await wait(250);
        await wait(2500);
        await shot('13b-console-main-display');

        // real applications on the second display, in the layout of the mock-up
        const r = (x, y, w, h) => [Math.round(x * k), Math.round(y * k), Math.round(w * k), Math.round(h * k)];
        const a = await openOnSecond(['nautilus'], r(56, 72, 1080, 904));
        const b = await openOnSecond(['gnome-system-monitor'], r(1180, 72, 684, 470));
        const c = await openOnSecond(['kgx'], r(1180, 586, 684, 390));
        await wait(1500);
        const frames = extension._modules.find(m => m.constructor.name === 'WindowFrames');
        log(`windows: ${normalWindows().length}; framed: ${frames?._windows.size}`);
        for (const w of normalWindows()) {
            const act = w.get_compositor_private();
            const f = w.get_frame_rect();
            log(`  ${w.get_wm_class()} opacity ${act.opacity} scale ${act.scale_x.toFixed(2)} visible ${act.visible} effects ${act.get_effects().length} frame ${f.x},${f.y} ${f.width}x${f.height}`);
        }
        await shot('13c-two-displays-apps');

        const kids = global.window_group.get_children();
        log(`window_group order: ${kids.map(a => (a.meta_window ? `W:${a.meta_window.get_wm_class().split('.').pop()}` : a.constructor.name === 'St_DrawingArea' ? `d(${a.width}x${a.height}${a.visible ? '' : ' hidden'})` : a.constructor.name)).join(' | ')}`);
        // the compact dock: a click on the first tile of the second display
        const dock = extension._modules.find(m => m.constructor.name === 'SecondaryDock');
        const tile = dock?._docks[0]?.tiles[0];
        log(`secondary dock: ${dock?._docks.length} dock(s), ${dock?._docks[0]?.tiles.length} tiles`);
        if (tile) {
            const [x, y] = tile.actor.get_transformed_position();
            const p = pointer();
            await p.moveTo(x + 10, y + 10);
            await shot('13d-dock-hover');
            await p.click();
            await wait(1500);
            log(`after the click on "${tile.app.get_name()}": focus window = ${global.display.focus_window?.get_title() ?? '—'}`);
        }

        // displays "reconnected": the event is sent; nothing may pile up
        const count = () => `${Main.layoutManager.uiGroup.get_n_children()}+${global.window_group.get_n_children()}`;
        const nodes = () => drawnAreas.size;
        await wait(2000);
        log(`before the reconnections: actors ${count()}, drawn nodes ${nodes()}`);
        for (let i = 1; i <= 6; i++) {
            Main.layoutManager.emit('monitors-changed');
            await wait(1500);
            log(`  after monitors-changed #${i}: actors ${count()}, drawn nodes ${nodes()}`);
        }
        await shot('13e-after-reconnect');

        // the console is closed with the square of its header
        const consoleWindow = normalWindows().find(w => (w.get_wm_class() ?? '').toLowerCase() === 'org.gnomac.console');
        if (consoleWindow) {
            const f = consoleWindow.get_frame_rect();
            const p = pointer();
            await p.moveTo(f.x + f.width - 9 - 30 + 8, f.y + 9 + 8);
            await p.click();
            await wait(1500);
            log(`console closed by its square: ${!normalWindows().some(w => (w.get_wm_class() ?? '').toLowerCase() === 'org.gnomac.console')}`);
        }
        for (const x of [a, b, c])
            x?.process.force_exit();
    } catch (e) {
        log(`FAIL extended: ${e}\n${e.stack ?? ''}`);
    }
    log('done');
}
