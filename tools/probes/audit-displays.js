// GLOBAL AUDIT, real changes of displays in a test session (the session bus and Mutter are the test
// session's own): the main display is changed, then the second one is switched OFF and ON again
// (Mutter sends a real `monitors-changed`). After each step the desktop is checked and photographed.
//   AUDIT_TAG=1080 SMOKE_MONITORS='1920x1080 1920x1080' ... SMOKE_DRIVER=tools/probes/audit-displays.js
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {displayInfo} from './lib/display.js';
import {drawnAreas} from './lib/widgetCanvas.js';
import {log, shot, wait} from './probe-kit.js';

const TAG = GLib.getenv('AUDIT_TAG') ?? 'a';
const ok = (label, cond, detail = '') => log(cond ? `audit: ${label} ok` : `FAIL audit: ${label} ${detail}`);
const refresh = () => new Promise(resolve => displayInfo.refresh(resolve));
const counts = () => `${Main.layoutManager.uiGroup.get_n_children()}+${global.window_group.get_n_children()}`;

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(14000);
        Main.overview.hide();
        await wait(1500);
        await refresh();
        const monitors = displayInfo.monitors;
        log(`audit: monitors ${JSON.stringify(monitors.map(m => ({c: m.connector, w: m.width, h: m.height, primary: m.primary})))}`);
        const first = monitors.find(m => m.primary) ?? monitors[0];
        const other = monitors.find(m => m !== first);
        const nodesOn = () => [...drawnAreas].map(a => Math.round(a.get_transformed_position()[0]));
        const baseline = nodesOn();
        log(`audit: baseline: primary index ${Main.layoutManager.primaryIndex}, drawn nodes ${baseline.length}, actors ${counts()}`);
        await shot(`${TAG}-11-displays-start`);

        // the main display changes
        await displayInfo.apply('primary', other.connector);
        await wait(5000);
        const idx = Main.layoutManager.primaryIndex;
        const m = Main.layoutManager.monitors[idx];
        const xs = nodesOn();
        ok('the main display changed', idx !== baseline.length && m.x !== 0 || m.x > 0, `primary ${idx} at ${m.x}`);
        ok('the drawn nodes followed the new main display', xs.length === baseline.length && xs.every(x => x >= m.x), JSON.stringify(xs.slice(0, 4)));
        ok('the menu bar is on the new main display', Main.layoutManager.panelBox.x === m.x, `panel at ${Main.layoutManager.panelBox.x}, display at ${m.x}`);
        await shot(`${TAG}-12-main-changed`);
        await displayInfo.apply('primary', first.connector);
        await wait(5000);
        ok('the main display is back', Main.layoutManager.primaryMonitor.x === 0);
        ok('the nodes are back on it', nodesOn().every(x => x >= 0 && x < Main.layoutManager.primaryMonitor.width), JSON.stringify(nodesOn().slice(0, 4)));

        // the second display is switched off and on again (a real reconfiguration, not a simulated signal)
        const before = counts();
        await displayInfo.apply('off', other.connector);
        await wait(5000);
        ok('with one display left the shell is single-display', Main.layoutManager.monitors.length === 1, `${Main.layoutManager.monitors.length}`);
        await shot(`${TAG}-13-secondary-off`);
        await displayInfo.apply('on', other.connector);
        await wait(6000);
        ok('the second display is back', Main.layoutManager.monitors.length === 2, `${Main.layoutManager.monitors.length}`);
        await shot(`${TAG}-14-secondary-on`);
        const dock = extension._modules.find(m2 => m2.constructor.name === 'SecondaryDock');
        const bars = extension._modules.find(m2 => m2.constructor.name === 'SecondaryBars');
        ok('the compact dock and the bar are rebuilt on it', dock?._docks.length === 1 && bars?._bars.length === 1, `${dock?._docks.length} dock(s), ${bars?._bars.length} bar(s)`);
        log(`audit: actors before ${before}, after ${counts()}; drawn nodes ${baseline.length} -> ${drawnAreas.size}`);
        ok('no actor piles up after off and on', counts() === before, `${before} -> ${counts()}`);
        ok('no drawn node is left over', drawnAreas.size === baseline.length, `${baseline.length} -> ${drawnAreas.size}`);
        ok('no modal grab is held', Main.modalCount === 0, `${Main.modalCount}`);
    } catch (e) {
        log(`FAIL audit: ${e}\n${e.stack ?? ''}`);
    }
    log('done');
}
