// The Sleep / Restart / Shut Down buttons of the GDM login screen (modules/loginScreen.js) run the shell's own
// SystemActions. The login manager has no suspend/reboot/powerOff in GNOME 51, so they used to do nothing at all.
// The same check is in tools/smoke-driver.js; this one runs alone, in about a minute.
//   SMOKE_DRIVER=tools/probes/login-power.js tools/smoke-test.sh 120
import St from 'gi://St';

import {getDefault as getSystemActions} from 'resource:///org/gnome/shell/misc/systemActions.js';

import {log, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `login-power: ${label} ok` : `FAIL login-power: ${label} ${detail}`);

export async function run(extension) {
    try {
        await wait(8000);
        const {LoginScreen} = await import('./modules/loginScreen.js');
        const actions = getSystemActions();
        const called = [];
        const names = ['activateSuspend', 'activateRestart', 'activatePowerOff'];
        for (const name of names)
            actions[name] = () => called.push(name);
        const buttons = [];
        const power = new LoginScreen(extension);
        try {
            power._addPowerButtons();
            const collect = actor => {
                if (actor instanceof St.Button && actor.style_class === 'gnomac-login-power')
                    buttons.push(actor);
                for (const child of actor.get_children())
                    collect(child);
            };
            for (const actor of power._actors)
                collect(actor);
            for (const button of buttons)
                button.emit('clicked', 0);
        } finally {
            power.disable();
            for (const name of names)
                delete actions[name];
        }
        ok('three power buttons', buttons.length === 3, `${buttons.length}`);
        ok('each runs the shell\'s own action', called.join(',') === names.join(','), called.join(','));
        ok('and nothing is left behind', power._actors.length === 0 && power._powerSignals.length === 0);
    } catch (e) {
        log(`FAIL login-power: ${e.message}\n${e.stack}`);
    }
    log('done');
}
