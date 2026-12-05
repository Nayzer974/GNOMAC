// A node theme on several displays: the picture of the whole virtual screen, and what each
// display holds. Run it with SMOKE_MONITORS='1920x1080 1280x800' and a node theme.
import Gio from 'gi://Gio';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {drawnAreas} from './lib/widgetCanvas.js';
import {log, shot, wait} from './probe-kit.js';

export async function run() {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(14000);
        Main.layoutManager.monitors.forEach((m, i) => log(`monitor ${i}${i === Main.layoutManager.primaryIndex ? ' (primary)' : ''}: ${m.x},${m.y} ${m.width}x${m.height}`));
        log(`drawn nodes alive: ${drawnAreas.size}`);
        for (const a of drawnAreas) {
            const [x, y] = a.get_transformed_position();
            log(`  node ${Math.round(a.width - 12)}x${Math.round(a.height - 12)} at ${Math.round(x)},${Math.round(y)} scale ${a.scale_x.toFixed(2)}`);
        }
        await shot('12a-multi-display');
    } catch (e) {
        log(`FAIL multi: ${e}`);
    }
    log('done');
}
