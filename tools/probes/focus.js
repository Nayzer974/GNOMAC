// The modes of concentration (modules/focus.js, docs/PLAN-CONCENTRATION.md) on the real settings of the test session: WORK and NIGHT change the banners, the
// widgets, the dock badges (and the night light when this machine has it) and give them back; going from one mode to the other, the owner's values are
// the ones given back; the schedule moves the mode at the boundaries only; the shortcut cycles; garbage in the bookkeeping is off, not a crash.
//   GNOMAC_SMOKE_SHOT=<dir> SMOKE_DRIVER=tools/probes/focus.js tools/smoke-test.sh 280
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {exportSettings} from './lib/settingsPort.js';
import {keyboard, log, modalState, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `focus: ${label} ok` : `FAIL focus: ${label} ${detail}`);
// (a mode writes GNOMAC's own settings, which rebuilds the modules a moment later)
const SETTLE = 3000;

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(14000);
        Main.overview.hide();
        const own = extension.getSettings();
        const notifications = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
        const colorSource = Gio.SettingsSchemaSource.get_default().lookup('org.gnome.settings-daemon.plugins.color', true);
        const color = colorSource ? new Gio.Settings({schema_id: 'org.gnome.settings-daemon.plugins.color'}) : null;
        const banners = () => notifications.get_boolean('show-banners');
        const state = () => JSON.parse(own.get_string('focus-previous') || 'null');
        const mode = async value => {
            own.set_string('focus-mode', value);
            await wait(SETTLE);
        };

        // the owner's own values
        notifications.set_boolean('show-banners', true);
        own.set_boolean('enable-widgets', true);
        own.set_boolean('dock-badges', true);
        color?.set_boolean('night-light-enabled', false);
        await wait(SETTLE);
        ok('the module runs and nothing is on', !!extension.focus && extension.focus.applied === 'off' && own.get_string('focus-mode') === 'off');

        // ---- WORK
        await mode('work');
        ok('WORK: the banners are off', banners() === false);
        ok('WORK: the widgets and the dock badges are off', own.get_boolean('enable-widgets') === false && own.get_boolean('dock-badges') === false);
        ok('WORK: the night light is left alone', !color || color.get_boolean('night-light-enabled') === false);
        ok('WORK: what the owner had is noted', state()?.mode === 'work' && state().values['org.gnome.desktop.notifications show-banners'] === true && state().values['own enable-widgets'] === true, JSON.stringify(state()));
        ok('WORK: the new instance after the rebuild knows it', extension.focus?.applied === 'work');
        await mode('off');
        ok('OFF: everything is given back', banners() === true && own.get_boolean('enable-widgets') === true && own.get_boolean('dock-badges') === true);
        ok('OFF: nothing is left noted', own.get_string('focus-previous') === '');

        // ---- NIGHT, and from one mode to the other
        await mode('work');
        await mode('night');
        ok('WORK then NIGHT: still quiet', banners() === false && own.get_boolean('enable-widgets') === false);
        if (color)
            ok('NIGHT: the night light is on', color.get_boolean('night-light-enabled') === true);
        else
            log('focus: this machine has no colour service: the night light is not tried');
        await mode('off');
        ok('NIGHT then OFF: the owner\'s values are the ones given back (not WORK\'s)', banners() === true && own.get_boolean('enable-widgets') === true && own.get_boolean('dock-badges') === true && (!color || color.get_boolean('night-light-enabled') === false));

        // ---- changed by hand during a mode: the mode does not take it back, and leaving does not undo it
        await mode('work');
        notifications.set_boolean('show-banners', true);
        await wait(500);
        await mode('off');
        ok('a setting turned back on by hand during WORK stays on after it', banners() === true);

        // ---- the schedule: the boundaries move the mode, in between a choice by hand stays
        own.set_int('focus-work-from', 9);
        own.set_int('focus-work-to', 18);
        own.set_int('focus-night-from', 22);
        own.set_int('focus-night-to', 7);
        own.set_boolean('focus-schedule', true);
        const at = async hour => {
            globalThis.GNOMAC_FOCUS_NOW = hour * 60;
            extension.focus.tick();
            await wait(SETTLE);
        };
        await at(8);
        ok('08:00: off', own.get_string('focus-mode') === 'off');
        await at(10);
        ok('10:00: WORK starts by itself', own.get_string('focus-mode') === 'work' && extension.focus.applied === 'work');
        own.set_string('focus-mode', 'off');
        await wait(SETTLE);
        extension.focus.tick();
        await wait(500);
        ok('11:00 is still inside WORK: a choice by hand (off) stays', own.get_string('focus-mode') === 'off');
        await at(19);
        ok('19:00: the range is over, off', own.get_string('focus-mode') === 'off');
        await at(23);
        ok('23:00: NIGHT starts (it runs across midnight)', own.get_string('focus-mode') === 'night');
        await at(3);
        ok('03:00: still NIGHT', own.get_string('focus-mode') === 'night');
        await at(7);
        ok('07:00: NIGHT is over', own.get_string('focus-mode') === 'off' && extension.focus.applied === 'off');
        own.set_boolean('focus-schedule', false);
        globalThis.GNOMAC_FOCUS_NOW = undefined;

        // ---- the shortcut cycles
        const kb = keyboard();
        const cycle = async () => {
            await kb.press([Clutter.KEY_Super_L, Clutter.KEY_Control_L], Clutter.KEY_f);
            await wait(SETTLE);
            return own.get_string('focus-mode');
        };
        const seen = [await cycle(), await cycle(), await cycle()];
        ok('Super+Ctrl+F goes off -> work -> night -> off', seen.join() === 'work,night,off', seen.join());
        ok('and everything is as the owner had it', banners() === true && own.get_boolean('enable-widgets') === true);

        // ---- garbage
        own.set_string('focus-previous', '{{{ not json');
        own.set_string('focus-mode', 'bogus');
        await wait(SETTLE);
        ok('garbage in the bookkeeping and an unknown mode are OFF, not a crash', extension.focus?.applied === 'off');
        own.set_string('focus-previous', '');
        own.set_string('focus-mode', 'off');

        // ---- private
        const done = exportSettings(own, {version: 'probe'});
        ok('what is applied is never exported', done.leftOut.includes('focus-previous'));
        ok('no modal grab is left', Main.modalCount === 0, JSON.stringify(modalState()));
    } catch (e) {
        log(`FAIL focus: ${e}\n${e.stack}`);
    }
    globalThis.GNOMAC_FOCUS_NOW = undefined;
    log('done');
}
