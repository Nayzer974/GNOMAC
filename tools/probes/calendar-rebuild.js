// The calendar node's event source must survive module rebuilds. A rebuild can build the CAL node and drop
// it again in the same cycle; destroying the source then disposed its D-Bus proxy under the source's own
// async start-up and logged "Gio.DBusProxy already disposed" (three messages per rebuild).
//   SMOKE_THEME_DIR=<theme> SMOKE_DRIVER=tools/probes/calendar-rebuild.js tools/smoke-test.sh
import Gio from 'gi://Gio';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {CANVAS_TYPES, drawnAreas} from './lib/widgetCanvas.js';
import {log, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `calendar: ${label} ok` : `FAIL calendar: ${label} ${detail}`);

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(14000);
        Main.overview.hide();
        await wait(1000);
        const own = extension.getSettings();
        const nodes = drawnAreas.size;

        // built and dropped in one go, ten times: no error may be logged (the harness fails on any)
        for (let i = 0; i < 10; i++) {
            const node = CANVAS_TYPES.ccal.build();
            node.destroy();
            node.actor.destroy();
        }
        await wait(3000);
        ok('ten node builds and drops left no node', drawnAreas.size === nodes, `${drawnAreas.size} instead of ${nodes}`);

        // and through the real rebuilds, spaced just beyond the debounce
        for (let i = 0; i < 8; i++) {
            own.set_boolean('enable-widgets', i % 2 === 1);
            await wait(450);
        }
        own.set_boolean('enable-widgets', true);
        await wait(4000);
        ok('the drawn nodes are back after eight rebuilds', drawnAreas.size === nodes, `${drawnAreas.size} instead of ${nodes}`);
    } catch (e) {
        log(`FAIL calendar: ${e}\n${e.stack}`);
    }
    log('done');
}
