// GLOBAL AUDIT, life cycle: every module of the node desktop is switched off and on again, panels open,
// and nothing may be left over: no modal grab, no actor, no drawn node, no timer-driven panel.
//   SMOKE_MONITORS='1920x1080 1920x1080' SMOKE_THEME_DIR=<theme> SMOKE_DRIVER=tools/probes/audit-lifecycle.js
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {drawnAreas} from './lib/widgetCanvas.js';
import {keyboard, log, modalState, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `audit: ${label} ok` : `FAIL audit: ${label} ${detail}`);
const counts = () => `${Main.layoutManager.uiGroup.get_n_children()}+${global.window_group.get_n_children()}`;

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(14000);
        Main.overview.hide();
        await wait(1500);
        const own = extension.getSettings();
        const kb = keyboard();
        const baseline = {actors: counts(), nodes: drawnAreas.size, modules: extension._modules.length};
        log(`audit: baseline ${JSON.stringify(baseline)}`);

        // the three panels, open, while the modules are rebuilt: the modal grab must go and come back at most once
        for (const [label, key, extraMod] of [['settings', Clutter.KEY_comma], ['control', Clutter.KEY_comma, Clutter.KEY_Shift_L], ['breach', Clutter.KEY_b]]) {
            await kb.press(extraMod ? [Clutter.KEY_Super_L, extraMod] : [Clutter.KEY_Super_L], key);
            await wait(2600);
            ok(`${label} is open (one grab)`, Main.modalCount === 1, JSON.stringify(modalState()));
            own.set_boolean('enable-appearance', false);
            await wait(2500);
            ok(`${label}: switching its module off releases the grab`, Main.modalCount === 0, JSON.stringify(modalState()));
            own.set_boolean('enable-appearance', true);
            await wait(3500);
            // (the settings and the control panels come back by themselves after a rebuild; BREACH does not)
            if (Main.modalCount > 0) {
                await kb.press([], Clutter.KEY_Escape);
                await wait(800);
            }
            ok(`${label}: no grab is left after the module is back`, Main.modalCount === 0, JSON.stringify(modalState()));
        }

        // every module that has its own switch, off and on, three times
        const keys = ['enable-window-frames', 'enable-console', 'enable-dock', 'enable-widgets', 'enable-topbar', 'enable-notifications', 'enable-appearance'];
        for (const key of keys) {
            const was = own.get_boolean(key);
            for (let i = 0; i < 3; i++) {
                own.set_boolean(key, !was);
                await wait(2500);
                own.set_boolean(key, was);
                await wait(3500);
            }
            const now = {actors: counts(), nodes: drawnAreas.size, modules: extension._modules.length};
            ok(`${key}: three off and on cycles leave nothing over`, now.actors === baseline.actors && now.nodes === baseline.nodes && now.modules === baseline.modules && Main.modalCount === 0,
                `${JSON.stringify(baseline)} -> ${JSON.stringify(now)} grab ${Main.modalCount}`);
        }
    } catch (e) {
        log(`FAIL audit: ${e}\n${e.stack ?? ''}`);
    }
    log('done');
}
