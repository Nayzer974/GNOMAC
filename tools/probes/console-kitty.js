// Super+Return starts KITTY (the default of `console-program`), in the free zone of the node desktop, framed like
// a terminal (tag "TTY*01 // ..."), and brings it forward instead of starting a second one.
//   SMOKE_KITTY=1 SMOKE_THEME_DIR=<theme> GNOMAC_SMOKE_SHOT=<dir> SMOKE_DRIVER=tools/probes/console-kitty.js tools/smoke-test.sh 120
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {consoleZone} from './lib/nodeMetrics.js';
import {keyboard, log, normalWindows, shot, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `kitty: ${label} ok` : `FAIL kitty: ${label} ${detail}`);

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(14000);
        Main.overview.hide();
        await wait(1500);
        const kb = keyboard();
        await kb.press([Clutter.KEY_Super_L], Clutter.KEY_Return);
        for (let i = 0; i < 60 && normalWindows().length === 0; i++)
            await wait(250);
        await wait(3000);
        const wins = normalWindows();
        const win = wins[0];
        ok('one window opened', wins.length === 1, `${wins.length}`);
        ok('it is kitty', (win?.get_wm_class() ?? '').toLowerCase() === 'kitty', win?.get_wm_class());
        const monitor = Main.layoutManager.primaryMonitor;
        const zone = consoleZone(monitor.width, monitor.height);
        const r = win.get_frame_rect();
        log(`kitty: window ${r.x},${r.y} ${r.width}x${r.height}; zone ${zone.x},${zone.y} ${zone.width}x${zone.height}`);
        ok('it sits in the zone of the node desktop', r.x >= zone.x - 2 && r.y >= zone.y && r.x + r.width <= zone.x + zone.width + 2 &&
            r.y + r.height <= zone.y + zone.height + 2, `${r.x},${r.y} ${r.width}x${r.height}`);
        const frames = extension._modules.find(m => m._windows instanceof Map && m._wanted);
        const framed = frames?._windows.get(win);
        ok('it is framed like a terminal', !!framed && /^TTY\*/.test(framed.tag), framed?.tag);
        await shot('11b-console-kitty');
        await kb.press([Clutter.KEY_Super_L], Clutter.KEY_Return);       // again: forward, not a second kitty
        await wait(1500);
        ok('a second press does not start a second kitty', normalWindows().length === 1, `${normalWindows().length}`);
        win.delete(global.get_current_time());
        await wait(1500);
        ok('closing it leaves no window', normalWindows().length === 0);
    } catch (e) {
        log(`FAIL kitty: ${e}\n${e.stack}`);
    }
    log('done');
}
