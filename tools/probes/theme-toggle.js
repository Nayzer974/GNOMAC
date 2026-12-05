// Switching the complete theme off and on while the shell runs must leave exactly what a fresh start gives:
// nothing of the node desktop after "off", the whole node desktop after "on" (twelve drawn nodes, the node dock,
// the header), no actor piling up over three round trips.
//   SMOKE_THEME_DIR=<theme> GNOMAC_SMOKE_SHOT=<dir> SMOKE_DRIVER=tools/probes/theme-toggle.js tools/smoke-test.sh 150
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {themeState} from './lib/themeState.js';
import {drawnAreas} from './lib/widgetCanvas.js';
import {log, shot, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `toggle: ${label} ok` : `FAIL toggle: ${label} ${detail}`);
// (what the OTHER extensions put in the shell is not GNOMAC's: blur-my-shell's popup blur widgets are left out)
const foreign = a => String(a.name ?? '').startsWith('bms-');
const counts = () => `${Main.layoutManager.uiGroup.get_children().filter(a => !foreign(a)).length}+${global.window_group.get_children().filter(a => !foreign(a)).length}`;
const kittySize = () => {
    try {
        return GLib.file_get_contents(GLib.build_filenamev([GLib.get_user_config_dir(), 'kitty', 'gnomac-theme.conf']))[1].length;
    } catch {
        return -1;
    }
};
const extensions = () => Main.extensionManager.getUuids().map(u => `${u.split('@')[0]}:${Main.extensionManager.lookup(u)?.state}`).join(' ');
const histogram = () => {
    const h = new Map();
    for (const group of [Main.layoutManager.uiGroup, global.window_group]) {
        for (const a of group.get_children()) {
            const key = `${a.constructor.name}${a.name ? `#${a.name}` : ''}${a.style_class ? `.${a.style_class.split(' ')[0]}` : ''}`;
            h.set(key, (h.get(key) ?? 0) + 1);
        }
    }
    return h;
};
const diff = (a, b) => [...new Set([...a.keys(), ...b.keys()])].map(k => [k, (b.get(k) ?? 0) - (a.get(k) ?? 0)]).filter(([, n]) => n)
    .map(([k, n]) => `${n > 0 ? '+' : ''}${n} ${k}`).join(' | ');
const hud = () => global.window_group.get_children().filter(c => c.name === 'gnomacHudOverlay').length;

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(14000);
        Main.overview.hide();
        await wait(1500);
        const own = extension.getSettings();
        const start = {actors: counts(), nodes: drawnAreas.size, hud: hud(), nodesMode: themeState.nodes};
        log(`toggle: extensions ${extensions()}; kitty colours file ${kittySize()} bytes`);
        log(`toggle: at start ${JSON.stringify(start)}`);
        ok('the theme is on at start with twelve nodes', start.nodes === 12 && start.nodesMode === true);
        await shot('20a-theme-start');
        const startHistogram = histogram();

        const rounds = [];
        let firstOn = null;
        for (let i = 1; i <= 3; i++) {
            own.set_boolean('theme-pack-enabled', false);
            await wait(4500);
            const off = {actors: counts(), nodes: drawnAreas.size, hud: hud(), nodesMode: themeState.nodes};
            rounds.push(off);
            log(`toggle: round ${i} off ${JSON.stringify(off)}; kitty colours file ${kittySize()} bytes`);
            ok(`round ${i}: nothing of the node desktop is left after off`, off.nodes === 0 && off.hud === 0 && off.nodesMode === false, JSON.stringify(off));
            if (i === 1)
                await shot('20b-theme-off');
            own.set_boolean('theme-pack-enabled', true);
            await wait(4500);
            const on = {actors: counts(), nodes: drawnAreas.size, hud: hud(), nodesMode: themeState.nodes};
            log(`toggle: round ${i} on ${JSON.stringify(on)}; kitty colours file ${kittySize()} bytes`);
            if (i === 3)
                log(`toggle: extensions at the end ${extensions()}`);
            // (the fresh start may still carry the start-up cover, which a toggle does not bring back: the round
            // trips are compared with the first one, and with the start as an upper bound)
            const sum = c => c.split('+').reduce((n, v) => n + Number(v), 0);
            firstOn ??= on;
            ok(`round ${i}: the whole node desktop is back after on`,
                on.nodes === 12 && on.hud === 1 && on.nodesMode === true && sum(on.actors) <= sum(start.actors) && on.actors === firstOn.actors,
                `${JSON.stringify(on)} (first ${JSON.stringify(firstOn)}, start ${JSON.stringify(start)})`);
            if (i === 1) {
                await shot('20c-theme-on-again');
                log(`toggle: top-level actors after the round trip, against the fresh start: ${diff(startHistogram, histogram())}`);
            }
        }
    } catch (e) {
        log(`FAIL toggle: ${e}\n${e.stack}`);
    }
    log('done');
}
