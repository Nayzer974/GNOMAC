// The scenes of the visual check (tools/visual-check.sh): screens whose picture does not depend on the minute or on the machine's readings, each
// photographed once it has settled, under a fixed name (v01-...). The comparison with the references is tools/visual/compare.py; what still moves in a
// scene (a clock) or names the owner (the avatar, the user name) is masked in tools/visual/masks.json. Nothing here asserts: it only takes the pictures.
//   SMOKE_MONITORS=1920x1080 GNOMAC_SMOKE_SHOT=<dir> SMOKE_DRIVER=tools/probes/visual.js tools/smoke-test.sh 200
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {closeGuide, showGuide} from './lib/guide.js';
import {keyboard, log, shot, wait} from './probe-kit.js';

const SETTLE = 900;

async function lock() {
    const shield = Main.screenShield;
    shield.lock(false);
    await wait(2500);
    shield._wakeUpScreen();
    await wait(1500);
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

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(14000);
        Main.overview.hide();
        await wait(1500);
        const kb = keyboard();

        // the Guide (its keys are read from the settings, as shipped here)
        showGuide();
        await wait(SETTLE + 400);
        await shot('v01-guide');
        closeGuide(true);
        await wait(500);

        // the lock screen: at rest, six characters typed, a refused password
        const shield = await lock();
        const dialog = shield._dialog;
        await wait(SETTLE);
        await shot('v10-lock-rest');
        for (const key of [Clutter.KEY_a, Clutter.KEY_b, Clutter.KEY_c, Clutter.KEY_d, Clutter.KEY_e, Clutter.KEY_f])
            await kb.press([], key);
        await wait(SETTLE + 400);
        await shot('v11-lock-typing');
        for (let i = 0; i < 6; i++)
            await kb.press([], Clutter.KEY_BackSpace);
        await wait(400);
        dialog._authPrompt.emit('failed');
        await wait(SETTLE + 600);
        await shot('v12-lock-failed');
        await unlock(shield);
    } catch (e) {
        log(`FAIL visual: ${e}\n${e.stack}`);
    }
    log('done');
}
