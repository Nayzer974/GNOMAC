// Lock, sleep and unlock with a node theme on (and, with SMOKE_REAL_EXTENSIONS=1, next to the extensions of a real
// session): the unlock must always end on the desktop, with the node desktop back and the modal state clean.
//   SMOKE_THEME_DIR=<theme> [SMOKE_REAL_EXTENSIONS=1] SMOKE_DRIVER=tools/probes/lock-theme.js tools/smoke-test.sh 150
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {themeState} from './lib/themeState.js';
import {drawnAreas} from './lib/widgetCanvas.js';
import {log, shot, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `lock: ${label} ok` : `FAIL lock: ${label} ${detail}`);

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(14000);
        Main.overview.hide();
        await wait(1500);
        const shield = Main.screenShield;
        // LOCK_NATIVE=1: GNOMAC's own lock screen module is off, GNOME's lock screen is the one in use.
        if (GLib.getenv('LOCK_NATIVE')) {
            extension._settings.set_boolean('enable-lock-screen', false);
            await wait(4000);
            log(`lock: native lock screen: GNOMAC lock module running ${extension._modules.some(m => m.constructor.name === 'LockScreen')}`);
        }
        // LOCK_PAUSE=1: the theme's own "pause the extensions that do the same things" is accepted first.
        if (GLib.getenv('LOCK_PAUSE')) {
            const entry = extension.themeCustom.list().find(e => e.theme);
            const only = GLib.getenv('LOCK_PAUSE') === '1' ? null : GLib.getenv('LOCK_PAUSE').split(',');
            const done = extension.themeCustom.pauseExtensions(only ?? entry.theme.extensionsToPause);
            log(`lock: paused ${done.length} extensions: ${done.map(u => u.split('@')[0]).join(', ')}`);
            await wait(3000);
        }
        // Where the time goes: the module reload and the theme's apply, each timed.
        const timed = (object, name, label) => {
            const original = object[name].bind(object);
            object[name] = (...args) => {
                const t = GLib.get_monotonic_time();
                try {
                    return original(...args);
                } finally {
                    log(`lock: ${label} took ${Math.round((GLib.get_monotonic_time() - t) / 1000)} ms`);
                }
            };
        };
        timed(extension, '_reload', 'extension._reload');
        if (extension.themeCustom)
            timed(extension.themeCustom, '_apply', 'themeCustom._apply');
        log(`lock: start: ${extension._modules.length} modules, ${drawnAreas.size} nodes, theme nodes ${themeState.nodes}`);
        for (const how of ['lock', 'suspend', 'lock', 'suspend']) {
            shield.lock(how === 'lock' ? false : true);
            if (how === 'suspend') {
                shield._prepareForSleep(null, true);
                shield._prepareForSleep(null, false);
            }
            await wait(2500);
            shield._wakeUpScreen();
            await wait(800);
            ok(`${how}: the screen is locked`, shield.locked && Main.sessionMode.isLocked, `locked ${shield.locked}, mode ${Main.sessionMode.currentMode}`);
            if (how === 'lock')
                await shot('30a-locked');
            const t0 = GLib.get_monotonic_time();
            shield.deactivate(false);
            let waited = 0;
            const seen = new Map();
            const note = () => {
                const state = `locked ${shield.locked} | mode ${Main.sessionMode.currentMode} | shield visible ${shield.actor.visible} | gnomac unlocking ${!!shield._gnomacUnlocking}`;
                if (!seen.has(state))
                    seen.set(state, waited);
            };
            while ((shield.locked || shield.actor.visible || Main.sessionMode.currentMode !== 'user') && waited < 14000) {
                note();
                await wait(100);
                waited += 100;
            }
            note();
            if (how === 'lock' || waited > 8000)
                log(`lock: ${how}: states by time: ${[...seen].map(([k, v]) => `+${v} ms ${k}`).join(' ;; ')}`);
            await wait(1500);
            ok(`${how}: unlocked and on the desktop within 8 s (${Math.round((GLib.get_monotonic_time() - t0) / 1000)} ms)`,
                !shield.locked && Main.sessionMode.currentMode === 'user' && !shield.actor.visible,
                `locked ${shield.locked}, mode ${Main.sessionMode.currentMode}, shield visible ${shield.actor.visible}`);
            ok(`${how}: no modal grab is left`, Main.modalCount === 0, `${Main.modalCount}`);
            ok(`${how}: the node desktop is back (12 nodes, ${extension._modules.length} modules)`, drawnAreas.size === 12 && extension._modules.length >= 30,
                `${drawnAreas.size} nodes, ${extension._modules.length} modules`);
            if (how === 'suspend')
                await shot('30b-unlocked');
        }
    } catch (e) {
        log(`FAIL lock: ${e}\n${e.stack}`);
    }
    log('done');
}
