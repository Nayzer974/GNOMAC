// A way to log out must always exist (docs/PLAN-AMELIORATIONS.md, 1): when the menu bar cannot start (a setting it reads is missing, as after a
// deploy under a running shell), the shell's own system menu must be usable again, and the owner told. The menu bar is made to fail on purpose
// (GNOMAC_TOPBAR_BREAK) and the modules are rebuilt by switching it off and on; then it is repaired the same way and everything must be back.
//   SMOKE_TOLERATE='GNOMAC_TOPBAR_BREAK' SMOKE_DRIVER=tools/probes/safe-mode.js tools/smoke-test.sh 150
import Gio from 'gi://Gio';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {log, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `safe-mode: ${label} ok` : `FAIL safe-mode: ${label} ${detail}`);

// every label under an actor
function texts(actor, out = []) {
    if (actor.get_text && typeof actor.get_text === 'function')
        out.push(actor.get_text());
    for (const child of actor.get_children?.() ?? [])
        texts(child, out);
    return out;
}

async function rebuild(own) {
    own.set_boolean('enable-topbar', false);
    await wait(1500);
    own.set_boolean('enable-topbar', true);
    await wait(2500);
}

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(14000);
        Main.overview.hide();
        const own = extension.getSettings();
        const qs = Main.panel.statusArea.quickSettings;
        const sessionMenu = () => !!Main.panel.statusArea['gnomac-system'];
        ok('at start the menu bar of GNOMAC gives the session menu', sessionMenu());
        
        globalThis.GNOMAC_TOPBAR_BREAK = true;
        await rebuild(own);
        globalThis.GNOMAC_TOPBAR_BREAK = false;
        ok('the menu bar failed to start', !sessionMenu());
        ok('safe mode: the shell\'s own system menu is usable again', qs.reactive === true && qs.container.visible && qs.container.opacity > 0,
            `reactive ${qs.reactive}, visible ${qs.container.visible}, opacity ${qs.container.opacity}`);
        qs.menu.open();
        await wait(800);
        ok('it opens', qs.menu.isOpen);
        const found = texts(qs.menu.actor);
        ok('and it leads to the power menu (log out, restart, power off)', found.some(t => /log out|déconnecter|power off|éteindre|shut down/i.test(t)) || !!qs._system, found.slice(0, 12).join(' | '));
        qs.menu.close();
        ok('the owner is told (a notification of GNOMAC)', extension._safeModeNotified === true);

        await rebuild(own);
        ok('repaired: the menu bar is back', sessionMenu());
    } catch (e) {
        log(`FAIL safe-mode: ${e}\n${e.stack}`);
    }
    log('done');
}
