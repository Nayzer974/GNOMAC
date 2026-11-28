// Locking and unlocking must not rebuild a single module (docs/concept-v3 18-lock-states: "verrouiller ou déverrouiller ne reconstruit
// aucun module"). Every running module is watched: a disable() call, or an instance replaced by a new one, is a rebuild. The screen is locked
// and unlocked twice, and the menu bar items the shell may have taken off the panel are looked at too.
//   SMOKE_MONITORS='1920x1080 1280x800' SMOKE_DRIVER=tools/probes/lock-recount.js tools/smoke-test.sh 150
import Gio from 'gi://Gio';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {log, shot, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `lock-recount: ${label} ok` : `FAIL lock-recount: ${label} ${detail}`);

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(14000);
        Main.overview.hide();
        await wait(1500);
        const shield = Main.screenShield;
        const before = extension._modules.slice();
        const disabled = [];
        for (const module of before) {
            const original = module.disable.bind(module);
            module.disable = (...args) => {
                disabled.push(module.constructor.name);
                return original(...args);
            };
        }
        log(`lock-recount: ${before.length} modules before: ${before.map(m => m.constructor.name).join(' ')}`);
        const names = list => list.map(m => m.constructor.name).join(' ');

        for (const round of [1, 2]) {
            shield.lock(false);
            await wait(2500);
            shield._wakeUpScreen();
            await wait(800);
            ok(`round ${round}: the screen is locked`, shield.locked && Main.sessionMode.isLocked, `locked ${shield.locked}, mode ${Main.sessionMode.currentMode}`);
            const whileLocked = extension._modules.filter(m => !before.includes(m));
            ok(`round ${round}: while locked, no module was replaced`, whileLocked.length === 0, names(whileLocked));
            ok(`round ${round}: while locked, none was disabled`, disabled.length === 0, disabled.join(' '));
            if (round === 1)
                await shot('31a-locked-recount');
            const bar = Main.panel.statusArea['gnomac-system']?.container;
            log(`lock-recount: round ${round}: locked, the menu bar item is ${bar ? (bar.visible ? 'shown' : 'hidden') : 'absent'}, panel visible ${Main.panel.visible}`);
            ok(`round ${round}: while locked, none is missing`, before.every(m => extension._modules.includes(m)),
                names(before.filter(m => !extension._modules.includes(m))));

            shield.deactivate(false);
            let waited = 0;
            while ((shield.locked || shield.actor.visible || Main.sessionMode.currentMode !== 'user') && waited < 14000) {
                await wait(100);
                waited += 100;
            }
            await wait(1500);
            ok(`round ${round}: unlocked`, !shield.locked && Main.sessionMode.currentMode === 'user', `locked ${shield.locked}, mode ${Main.sessionMode.currentMode}`);
            const replaced = extension._modules.filter(m => !before.includes(m));
            ok(`round ${round}: after the unlock, no module was replaced`, replaced.length === 0, names(replaced));
            ok(`round ${round}: after the unlock, none was disabled`, disabled.length === 0, disabled.join(' '));
            ok(`round ${round}: the same ${before.length} modules run`, extension._modules.length === before.length, `${extension._modules.length}`);
            ok(`round ${round}: no modal grab is left`, Main.modalCount === 0, `${Main.modalCount}`);
        }
        // The menu bar item is still on the panel and shown again .
        const item = Main.panel.statusArea['gnomac-system'];
        ok('the menu bar item is still on the panel', !!item && item.container.get_stage() !== null);
        ok('and shown', item?.container.visible === true, String(item?.container.visible));
    } catch (e) {
        log(`FAIL lock-recount: ${e}\n${e.stack}`);
    }
    log('done');
}
