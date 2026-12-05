// The HUD overlay reads the menu bar's right box while it paints. While the shell exits that box is
// destroyed first and the HUD may still be painted: it must not touch the dead actor ("has been already
// disposed" critical). Also: switching the module off and on leaves nothing behind.
//   SMOKE_THEME_DIR=<theme> SMOKE_DRIVER=tools/probes/hud-shutdown.js tools/smoke-test.sh 90
import Gio from 'gi://Gio';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {log, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `hud: ${label} ok` : `FAIL hud: ${label} ${detail}`);
const hudOf = extension => extension._modules.find(m => m._overlay)?._overlay;

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(14000);
        Main.overview.hide();
        const own = extension.getSettings();
        ok('the overlay exists', !!hudOf(extension)?._actor);

        // What the shell does at exit, on a stand-in (destroying the real box would wreck every module), in ONE
        // turn of the main loop so that the shell's own panel never meets the dead box: the box the overlay
        // reads dies, and the overlay is asked where the indicators are.
        const hud = hudOf(extension);
        const real = Main.panel._rightBox;
        const stand = new St.BoxLayout();
        Main.layoutManager.uiGroup.add_child(stand);
        Main.panel._rightBox = stand;
        hud._indicators();                     // it starts watching the stand-in
        stand.destroy();
        const dead = hud._indicators();
        Main.panel._rightBox = real;
        ok('the overlay does not read a destroyed box', dead === null, JSON.stringify(dead));
        await wait(500);
        const back = hud._indicators();
        ok('the overlay finds the real box again', !!back && hud._box === real, JSON.stringify(back));

        // And a normal disable: the overlay's module off and on again, three times.
        for (let i = 0; i < 3; i++) {
            own.set_boolean('enable-appearance', false);
            await wait(1500);
            own.set_boolean('enable-appearance', true);
            await wait(2500);
        }
        ok('the overlay is back after three off/on cycles', !!hudOf(extension)?._actor);
    } catch (e) {
        log(`FAIL hud: ${e}\n${e.stack}`);
    }
    log('done');
}
