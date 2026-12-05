// Two extensions that both re-apply their own style on `notify::style` of the menu bar (here GNOMAC's top bar and
// the user's macos-float-panel) answer each other for ever: thousands of style changes a second at rest, the main
// loop never idle, idle sources starved (the start-up stalled, and the unlock stayed locked). GNOMAC must stop
// answering when it is not alone in controlling the style.
//   SMOKE_EXTENSIONS=macos-float-panel@local SMOKE_THEME_DIR=<theme> SMOKE_DRIVER=tools/probes/panel-war.js tools/smoke-test.sh 80
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {log, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `war: ${label} ok` : `FAIL war: ${label} ${detail}`);

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(15000);
        let changes = 0;
        const id = Main.panel.connect('notify::style', () => changes++);
        const idle = {n: 0};
        const t0 = GLib.get_monotonic_time();
        const idleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            idle.n++;
            return GLib.SOURCE_CONTINUE;
        });
        await wait(4000);
        const seconds = (GLib.get_monotonic_time() - t0) / 1e6;
        Main.panel.disconnect(id);
        GLib.source_remove(idleId);
        log(`war: ${(changes / seconds).toFixed(0)} style changes a second on the menu bar, ${(idle.n / seconds).toFixed(0)} idle turns a second`);
        ok('the menu bar style is left in peace at rest (under 5 changes a second)', changes / seconds < 5, `${(changes / seconds).toFixed(0)} a second`);
    } catch (e) {
        log(`FAIL war: ${e}\n${e.stack}`);
    }
    log('done');
}
