// A refused password shakes the password field sideways (macOS), once, for 240 ms, and it ends where it began; with "Reduce animation"
// it does not move at all. The refusal is GNOME's own signal ('failed' of the auth prompt): no password is ever sent.
//   SMOKE_DRIVER=tools/probes/lock-shake.js tools/smoke-test.sh 150
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {keyboard, log, modalState, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `lock-shake: ${label} ok` : `FAIL lock-shake: ${label} ${detail}`);

async function lock() {
    const shield = Main.screenShield;
    shield.lock(false);
    await wait(2500);
    shield._wakeUpScreen();
    await wait(1000);
    return shield;
}

async function unlock(shield) {
    shield.deactivate(false);
    let waited = 0;
    while ((shield.locked || shield.actor.visible || Main.sessionMode.currentMode !== 'user') && waited < 14000) {
        await wait(100);
        waited += 100;
    }
    await wait(1500);
}

// the sideways offset of the prompt box, every 16 ms for `ms`, from the refusal
async function shakeOf(dialog, ms) {
    const seen = [];
    dialog._authPrompt.emit('failed');
    for (let t = 0; t < ms; t += 16) {
        seen.push(dialog._promptBox.translation_x);
        await wait(16);
    }
    return seen;
}

export async function run(extension) {
    try {
        const interface_ = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        interface_.set_boolean('enable-hot-corners', false);
        await wait(14000);
        Main.overview.hide();
        await wait(1500);
        const kb = keyboard();

        let shield = await lock();
        let dialog = shield._dialog;
        await kb.press([], Clutter.KEY_a);
        await wait(700);
        ok('the password field is up', !!dialog._authPrompt && dialog._promptBox.visible);
        ok('at rest it is not shifted', dialog._promptBox.translation_x === 0);
        const seen = await shakeOf(dialog, 500);
        ok('a refused password shakes the field (it leaves its place on both sides)', seen.some(x => x > 1) && seen.some(x => x < -1), JSON.stringify(seen.slice(0, 12)));
        ok('the shake is over after 240 ms and the field is back in place', dialog._promptBox.translation_x === 0 && seen.slice(-10).every(x => x === 0), String(dialog._promptBox.translation_x));
        await unlock(shield);
        ok('no modal grab is left', Main.modalCount === 0, JSON.stringify(modalState()));

        interface_.set_boolean('enable-animations', false);
        await wait(600);
        shield = await lock();
        dialog = shield._dialog;
        await kb.press([], Clutter.KEY_a);
        await wait(700);
        const calm = await shakeOf(dialog, 500);
        interface_.set_boolean('enable-animations', true);
        ok('reduced motion: the field does not move', calm.length > 0 && calm.every(x => x === 0), JSON.stringify(calm.slice(0, 12)));
        await unlock(shield);
        ok('unlocked again, no modal grab left', !Main.screenShield.locked && Main.modalCount === 0);
    } catch (e) {
        log(`FAIL lock-shake: ${e}\n${e.stack}`);
    }
    log('done');
}
