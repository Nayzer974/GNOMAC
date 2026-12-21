// DISPLAY REPAIR, real reconfigurations in a test session: the remaining display must be the main one after the other
// is gone. The second display is switched off while it is the main one; then an odd layout is asked of Mutter
// directly (a lone display away from the origin, not main); whatever Mutter accepts must end up healthy.
//   SMOKE_MONITORS='1920x1080 1280x800' SMOKE_DRIVER=tools/probes/display-repair.js tools/smoke-test.sh
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {displayInfo} from './lib/display.js';
import {applyArguments} from './lib/displayLayout.js';
import {log, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `repair: ${label} ok` : `FAIL repair: ${label} ${detail}`);
const refresh = () => new Promise(resolve => displayInfo.refresh(resolve));
const where = () => JSON.stringify(displayInfo.state.displays.map(d => [d.connector, d.enabled, d.primary, d.x, d.y]));

// Asks Mutter for exactly this layout; resolves with the error text, or '' when it was accepted.
async function ask(logical) {
    await refresh();
    const params = new GLib.Variant('(uua(iiduba(ssa{sv}))a{sv})', applyArguments(displayInfo.state.serial, logical));
    return new Promise(resolve => {
        Gio.DBus.session.call('org.gnome.Mutter.DisplayConfig', '/org/gnome/Mutter/DisplayConfig',
            'org.gnome.Mutter.DisplayConfig', 'ApplyMonitorsConfig', params, null,
            Gio.DBusCallFlags.NONE, 5000, null, (conn, res) => {
                try {
                    conn.call_finish(res);
                    resolve('');
                } catch (e) {
                    resolve(e.message);
                }
            });
    });
}

const healthy = () => {
    const shown = displayInfo.state.displays.filter(d => d.enabled);
    const main = shown.filter(d => d.primary);
    return main.length === 1 && Math.min(...shown.map(d => d.x)) === 0 && Math.min(...shown.map(d => d.y)) === 0;
};

export async function run() {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(14000);
        Main.overview.hide();
        await wait(1500);
        await refresh();
        const [first, second] = displayInfo.state.displays;
        log(`repair: displays ${first.connector} ${first.width}x${first.height}, ${second.connector} ${second.width}x${second.height}`);

        // the second display becomes the main one, then the first is switched off: the second is what is left
        await displayInfo.apply('primary', second.connector);
        await wait(3000);
        await displayInfo.apply('off', first.connector);
        await wait(4000);
        await refresh();
        ok('the display that is left is the main one, at the origin', healthy() && displayInfo.state.displays.find(d => d.enabled).connector === second.connector, where());
        ok('the shell has one monitor and it is the primary', Main.layoutManager.monitors.length === 1 && Main.layoutManager.primaryIndex === 0);

        // a lone display away from the origin and not main, asked for directly: refused, or put right
        const at = displayInfo.state.displays.find(d => d.enabled);
        const bad = await ask([{x: 1920, y: 0, scale: 1, transform: 0, primary: false, monitors: [{connector: at.connector, mode: at.mode}]}]);
        log(`repair: Mutter answered the odd layout with ${bad ? `"${bad}"` : 'acceptance'}`);
        await wait(5000);
        await refresh();
        ok('after an odd layout the display is the main one at the origin', healthy(), where());

        // everything back
        await displayInfo.apply('on', first.connector);
        await wait(5000);
        await refresh();
        ok('both displays are back and healthy', displayInfo.state.displays.every(d => d.enabled) && healthy(), where());
        ok('no modal grab is held', Main.modalCount === 0, `${Main.modalCount}`);
    } catch (e) {
        log(`FAIL repair: ${e}\n${e.stack ?? ''}`);
    }
    log('done');
}
