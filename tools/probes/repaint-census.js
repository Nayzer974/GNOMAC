// Which drawing areas repaint at rest, how often, and where (which display): the cost of the node theme
// with two displays is the sum of these repaints plus the labels that change every second.
//   SMOKE_MONITORS='1920x1080 1920x1080' SMOKE_THEME_DIR=<theme> SMOKE_DRIVER=tools/probes/repaint-census.js tools/smoke-test.sh 80
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Mtk from 'gi://Mtk';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {log, wait} from './probe-kit.js';

function describe(actor) {
    const parts = [];
    for (let a = actor; a && a !== global.stage; a = a.get_parent()) {
        const id = a.name || a.style_class?.split(' ')[0] || a.constructor.name;
        parts.unshift(id);
        if (parts.length >= 4)
            break;
    }
    const [x, y] = actor.get_transformed_position();
    return `${parts.join(' > ')} @${Math.round(x)},${Math.round(y)} ${Math.round(actor.width)}x${Math.round(actor.height)}`;
}

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        if (GLib.getenv('GNOMAC_IDLE_QUIET'))
            extension._settings.set_boolean('enable-updater', false);
        await wait(15000);
        Main.overview.hide();
        const counts = new Map();
        const areas = [];
        const walk = actor => {
            if (actor instanceof St.DrawingArea) {
                const entry = {actor, n: 0};
                actor.connect('repaint', () => entry.n++);
                areas.push(entry);
            }
            for (const child of actor.get_children())
                walk(child);
        };
        walk(Main.layoutManager.uiGroup);
        walk(global.window_group);
        // Frames really painted per display (the compositor's cost at rest is mostly this).
        const frames = new Map();
        const frameId = global.stage.connect('after-paint', (_stage, view) => {
            let key = 'stage';
            if (view) {
                const r = new Mtk.Rectangle();
                view.get_layout(r);
                key = `display at ${r.x},${r.y}`;
            }
            frames.set(key, (frames.get(key) ?? 0) + 1);
        });
        await wait(2000);
        frames.clear();
        areas.forEach(e => (e.n = 0));
        const seconds = 20;
        await wait(seconds * 1000);
        const rows = areas.filter(e => e.n > 0).map(e => [e.n, describe(e.actor)]).sort((a, b) => b[0] - a[0]);
        log(`repaint census over ${seconds} s: ${areas.length} drawing areas, ${rows.length} repainted`);
        for (const [n, what] of rows)
            log(`  ${(n / seconds).toFixed(2)}/s  ${what}`);
        global.stage.disconnect(frameId);
        for (const [what, n] of frames)
            log(`  frames painted: ${(n / seconds).toFixed(2)}/s on ${what}`);
        counts.clear();
    } catch (e) {
        log(`FAIL census: ${e}`);
    }
    log('done');
}
