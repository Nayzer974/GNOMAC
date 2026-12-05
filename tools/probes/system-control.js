// SYSTEM CONTROL (modules/systemControl.js) in a test session. The state is READ from the real machine;
// every action on the machine is only RECORDED by the test session (GNOMAC_SMOKE): this probe checks the
// recorded actions, and proves that nothing moved by reading the Wi-Fi radio and the volume of the
// machine before and after.
//   SMOKE_MONITORS=1920x1080 SMOKE_THEME_DIR=<theme> GNOMAC_SMOKE_SHOT=<dir> \
//   SMOKE_DRIVER=tools/probes/system-control.js tools/smoke-test.sh 400
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {DRY_RUN} from './lib/systemControl.js';
import {keyboard, log, modalState, pointer, shot, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `control: ${label} ok` : `FAIL control: ${label} ${detail}`);
const SETTLE = 1500;

// The output of a command (read only), or '' when it does not exist.
function readCommand(argv) {
    return new Promise(resolve => {
        try {
            const proc = Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
            proc.communicate_utf8_async(null, null, (p, res) => {
                try {
                    resolve(p.communicate_utf8_finish(res)[1].trim());
                } catch {
                    resolve('');
                }
            });
        } catch {
            resolve('');
        }
    });
}

const machine = async () => ({
    wifi: await readCommand(['nmcli', '-t', '-f', 'WIFI', 'radio']),
    volume: await readCommand(['wpctl', 'get-volume', '@DEFAULT_AUDIO_SINK@']),
    mic: await readCommand(['wpctl', 'get-volume', '@DEFAULT_AUDIO_SOURCE@']),
    bluetooth: await readCommand(['rfkill', '-n', '-o', 'TYPE,SOFT', 'list', 'bluetooth']),
    profile: await readCommand(['powerprofilesctl', 'get']),
});

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(13000);
        Main.overview.hide();
        await wait(1200);
        ok('the test session simulates the actions on the machine', DRY_RUN === true);
        const before = await machine();
        log(`  machine before: ${JSON.stringify(before)}`);

        const kb = keyboard();
        const ptr = pointer();
        const now = () => extension.systemControl;
        const own = extension.getSettings();

        await kb.press([Clutter.KEY_Super_L, Clutter.KEY_Shift_L], Clutter.KEY_comma);
        await wait(2500);
        ok('Super+Shift+, opens it', !!now()?._root);
        ok('it holds the keyboard (one grab)', Main.modalCount === 1, JSON.stringify(modalState()));
        const st = now()._state;
        log(`  state read: ${JSON.stringify(Object.fromEntries(['wifi', 'bluetooth', 'vpn', 'dnd', 'night', 'saver', 'volume', 'brightness', 'mic'].map(k => [k, st[k] ? {a: st[k].available, on: st[k].on, v: st[k].value} : null])))}`);
        await shot('16-control-open');

        const center = hit => {
            const m = now()._monitor;
            return [m.x + now()._ox + (hit.x + hit.w / 2) * now()._k, m.y + now()._oy + (hit.y + hit.h / 2) * now()._k];
        };
        const click = async (finder, label) => {
            const hit = now()._hits.find(finder);
            if (!hit) {
                log(`FAIL control: no box for ${label}`);
                return false;
            }
            const [x, y] = center(hit);
            await ptr.moveTo(x, y);
            await ptr.click();
            await wait(SETTLE);
            return true;
        };
        const simulated = () => now()._control.simulated;

        // the six tiles: a click on an available one records its action
        for (const [id, expect] of [['wifi', /Wi-Fi/], ['bluetooth', /Bluetooth/], ['vpn', /VPN/], ['saver', /Power profile/]]) {
            const available = !!now()._state[id]?.available;
            const n = simulated().length;
            if (!available) {
                ok(`${id} is unavailable here (INDISPONIBLE): it has no box to click`, !now()._hits.some(h => h.type === 'tile' && h.id === id));
                continue;
            }
            await click(h => h.type === 'tile' && h.id === id, `tile ${id}`);
            ok(`a click on ${id} records its action`, simulated().length === n + 1 && expect.test(simulated()[n] ?? ''), JSON.stringify(simulated().slice(n)));
        }
        // do not disturb and night light are settings: really written (the test session's own)
        const banners = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
        banners.set_boolean('show-banners', true);
        await wait(800);
        await click(h => h.type === 'tile' && h.id === 'dnd', 'tile dnd');
        ok('the do-not-disturb tile writes show-banners', banners.get_boolean('show-banners') === false);
        await click(h => h.type === 'tile' && h.id === 'dnd', 'tile dnd');
        ok('and gives it back', banners.get_boolean('show-banners') === true);
        const color = new Gio.Settings({schema_id: 'org.gnome.settings-daemon.plugins.color'});
        const night = color.get_boolean('night-light-enabled');
        await click(h => h.type === 'tile' && h.id === 'night', 'tile night');
        ok('the night tile writes night-light-enabled', color.get_boolean('night-light-enabled') === !night);
        await click(h => h.type === 'tile' && h.id === 'night', 'tile night');
        await shot('16-control-tiles');

        // a gauge: a click at the right end of the volume gauge records a volume (when there is a sound server)
        const volume = now()._state.volume;
        if (volume?.available) {
            const n = simulated().length;
            const hit = now()._hits.find(h => h.type === 'gauge' && h.id === 'volume');
            const m = now()._monitor;
            await ptr.moveTo(m.x + now()._ox + (hit.x0 + 405 * 0.5) * now()._k, m.y + now()._oy + (hit.y + hit.h / 2) * now()._k);
            await ptr.click();
            await wait(SETTLE);
            ok('a click on the volume gauge records a volume', simulated().length > n && /Volume 5\d %/.test(simulated().at(-1)), JSON.stringify(simulated().slice(n)));
        } else {
            log('control: no sound server in the test session: the volume gauge says INDISPONIBLE (checked on the picture)');
        }

        // the profile of the theme: written in the settings
        await click(h => h.type === 'profile' && h.value === 'security', 'profile security');
        ok('a profile button writes theme-profile', own.get_string('theme-profile') === 'security', own.get_string('theme-profile'));
        own.set_string('theme-profile', '');
        await wait(4500);      // (the theme is applied again and the panel comes back before the next click)

        // the marks: theme-ornaments (no rebuild: "theme-" keys) and the notifications (a rebuild: the panel comes back)
        const ornaments = own.get_boolean('theme-ornaments');
        await click(h => h.type === 'toggle' && h.id === 'hud' && h.on === !ornaments, 'hud');
        log(`  theme-ornaments: ${ornaments} -> ${own.get_boolean('theme-ornaments')}`);
        ok('the HUD switch writes theme-ornaments', own.get_boolean('theme-ornaments') === !ornaments);
        own.set_boolean('theme-ornaments', ornaments);
        await wait(SETTLE);
        const notif = own.get_boolean('enable-notifications');
        await click(h => h.type === 'toggle' && h.id === 'notifications' && h.on === !notif, 'notifications');
        await wait(2800);
        ok('the notifications switch writes enable-notifications', own.get_boolean('enable-notifications') === !notif);
        ok('the panel is back after the rebuild of the modules', !!now()?._root, 'closed');
        own.set_boolean('enable-notifications', notif);
        await wait(2800);

        // the keyboard
        const f = now()._focus;
        await kb.press([], Clutter.KEY_Tab);
        await wait(300);
        ok('Tab moves the focus', now()._focus !== f);

        // lock: at once (recorded, the panel goes first); suspend and power off: asked twice
        const available = now()._state.actions ?? {};
        log(`  actions this session offers: ${JSON.stringify(available)}`);
        let n = simulated().length;
        if (available.lock) {
            await click(h => h.type === 'action' && h.id === 'lock', 'lock');
            ok('lock is immediate: recorded, and the panel goes first', simulated().slice(n).includes('Lock the screen') && !now()?._root, JSON.stringify(simulated().slice(n)));
            ok('no grab is left after an action', Main.modalCount === 0, JSON.stringify(modalState()));
            await kb.press([Clutter.KEY_Super_L, Clutter.KEY_Shift_L], Clutter.KEY_comma);
            await wait(2500);
        }
        // (this session's logind does not offer suspend: the asking logic is tested with the two buttons made available,
        // in the reading itself, because the state is read again every two seconds)
        const control = now()._control;
        const read = control.read.bind(control);
        control.read = async () => {
            const state = await read();
            state.actions = {...state.actions, suspend: true, poweroff: true};
            return state;
        };
        await wait(2600);
        for (const [id, label] of [['suspend', 'Suspend'], ['poweroff', 'Power off']]) {
            n = simulated().length;
            await click(h => h.type === 'action' && h.id === id, id);
            ok(`${id}: the first press only asks`, now()?._armed === id && simulated().length === n, JSON.stringify(simulated().slice(n)));
            if (id === 'suspend')
                await shot('16-control-confirm');
            await click(h => h.type === 'action' && h.id === id, id);
            ok(`${id}: the second press records it and the panel goes first`, simulated().slice(n).includes(label) && !now()?._root, JSON.stringify(simulated().slice(n)));
            ok('no grab is left after an action', Main.modalCount === 0, JSON.stringify(modalState()));
            if (id === 'suspend') {
                await kb.press([Clutter.KEY_Super_L, Clutter.KEY_Shift_L], Clutter.KEY_comma);
                await wait(3000);
            }
        }
        // a press elsewhere disarms: Esc closes
        await kb.press([Clutter.KEY_Super_L, Clutter.KEY_Shift_L], Clutter.KEY_comma);
        await wait(2500);
        await kb.press([], Clutter.KEY_Escape);
        await wait(600);
        ok('Esc closes it without a grab left', !now()?._root && Main.modalCount === 0, JSON.stringify(modalState()));
        log(`  every action recorded: ${JSON.stringify(simulated())}`);

        // the machine did not move
        await wait(1000);
        const after = await machine();
        log(`  machine after: ${JSON.stringify(after)}`);
        ok('the Wi-Fi radio of the machine did not move', before.wifi === after.wifi, `${before.wifi} -> ${after.wifi}`);
        ok('the volume of the machine did not move', before.volume === after.volume, `${before.volume} -> ${after.volume}`);
        ok('the microphone of the machine did not move', before.mic === after.mic);
        ok('the Bluetooth switch of the machine did not move', before.bluetooth === after.bluetooth);
        ok('the power profile of the machine did not move', before.profile === after.profile);
    } catch (e) {
        log(`FAIL control: ${e}\n${e.stack ?? ''}`);
    }
    log('done');
}
