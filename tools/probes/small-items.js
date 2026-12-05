// The small additions after revo-shell: emojis and the new actions in Spotlight, the colour picker on a plain wallpaper,
// Keep Awake against a stand-in session manager, a click on the wallpaper that shows the desktop (a drag does not),
// and the menu bar symbols behind their switches.
//   SMOKE_DRIVER=tools/probes/small-items.js tools/smoke-test.sh 240
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {findModule, log, normalWindows, openWindow, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `small: ${label} ok` : `FAIL small: ${label} ${detail}`);

const SESSION = `<node><interface name="org.gnome.SessionManager">
<method name="Inhibit"><arg type="s" direction="in"/><arg type="u" direction="in"/><arg type="s" direction="in"/><arg type="u" direction="in"/><arg type="u" direction="out"/></method>
<method name="Uninhibit"><arg type="u" direction="in"/></method></interface></node>`;

const clipboard = () => new Promise(resolve => St.Clipboard.get_default().get_text(St.ClipboardType.CLIPBOARD, (_c, text) => resolve(text)));

function mouse() {
    const device = global.stage.context.get_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    const move = async (x, y) => {
        device.notify_absolute_motion(GLib.get_monotonic_time(), x, y);
        await wait(150);
    };
    const button = async state => {
        device.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY, state);
        await wait(150);
    };
    return {
        move,
        async click(x, y) {
            await move(x, y);
            await button(Clutter.ButtonState.PRESSED);
            await button(Clutter.ButtonState.RELEASED);
            await wait(800);
        },
        async drag(x, y, to) {
            await move(x, y);
            await button(Clutter.ButtonState.PRESSED);
            await move(x + to, y + to);
            await button(Clutter.ButtonState.RELEASED);
            await wait(800);
        },
    };
}

export async function run(extension) {
    try {
        const settings = extension.getSettings();
        const keys = settings.list_keys();
        const set = (key, value) => keys.includes(key) ? settings.set_boolean(key, value) : log(`FAIL small: there is no setting ${key}`);
        const background = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
        background.set_string('picture-options', 'none');
        background.set_string('color-shading-type', 'solid');
        background.set_string('primary-color', '#3366cc');
        await wait(8000);
        Main.overview.hide();
        await wait(1000);
        const monitor = Main.layoutManager.primaryMonitor;
        const empty = [monitor.x + monitor.width - 150, monitor.y + Math.floor(monitor.height / 2)];
        const pointer = mouse();

        // ---- Spotlight
        const spotlight = findModule(extension, 'Spotlight');
        const results = q => {
            spotlight._mode = 'all';
            return spotlight._collect(q);
        };
        const fire = results(':feu');
        ok('emojis in Spotlight, in French', fire.some(r => r.title.startsWith('🔥')), fire.slice(0, 3).map(r => r.title).join(' | '));
        fire.find(r => r.title.startsWith('🔥'))?.run();
        ok('Enter copies the emoji', await clipboard() === '🔥', `${await clipboard()}`);
        ok('and in English', results('emoji party').some(r => r.title.startsWith('🎉')));
        ok('the colour picker is an action', results('pipette').some(r => /Pipette|Colour/.test(r.title)));
        ok('so is Keep Awake', results('éveillé').some(r => /éveillé|Awake/.test(r.title)));

        // ---- the colour picker on the plain wallpaper
        const picker = findModule(extension, 'ColorPicker');
        await pointer.move(...empty);
        const before = Main.modalCount;
        log(`debug modal before the picker: ${before} ${global.stage.get_grab_actor()?.name} ${global.stage.get_grab_actor()?.constructor?.name}`);
        picker?.pickLater(0);
        await wait(1500);
        ok('the picker takes the pointer', Main.modalCount > 0 || !!global.stage.get_grab_actor(), `${Main.modalCount}`);
        await pointer.click(...empty);
        await wait(800);
        ok('a click copies the colour under it', await clipboard() === '#3366CC', `${await clipboard()}`);
        log(`debug modal after: ${Main.modalCount} ${global.stage.get_grab_actor()?.constructor?.name} ${global.stage.get_grab_actor()?.style_class}`);
        ok('and gives the pointer back', Main.modalCount === before, `${Main.modalCount} (before ${before})`);

        // ---- Keep Awake, with a session manager of our own
        const calls = [];
        const session = Gio.DBusExportedObject.wrapJSObject(SESSION, {
            Inhibit: (app, _xid, _reason, flags) => {
                calls.push(`inhibit ${app} ${flags}`);
                return 7;
            },
            Uninhibit: cookie => calls.push(`uninhibit ${cookie}`),
        });
        session.export(Gio.DBus.session, '/org/gnome/SessionManager');
        const owner = Gio.bus_own_name_on_connection(Gio.DBus.session, 'org.gnome.SessionManager', Gio.BusNameOwnerFlags.REPLACE, null, null);
        await wait(800);
        const awake = findModule(extension, 'KeepAwake');
        ok('a tile in the quick settings', !!awake?._indicator?.toggle);
        awake?.flip();
        await wait(800);
        ok('on: the session is told not to go idle', calls.join(';') === 'inhibit org.gnome.Shell 8', calls.join(';'));
        ok('and an eye shows in the menu bar', awake?.active && awake._indicator.icon.visible && awake._indicator.toggle.checked);
        awake?.flip();
        await wait(800);
        ok('off: the inhibitor is given back', calls.at(-1) === 'uninhibit 7' && !awake.active && !awake._indicator.icon.visible, calls.join(';'));
        awake?.flip();
        await wait(500);

        // ---- a click on the wallpaper
        set('desktop-click-reveals', true);
        await wait(4000);
        ok('rebuilding gave back the inhibitor that was on', calls.at(-1) === 'uninhibit 7', calls.join(';'));
        Main.overview.hide();
        const client = await openWindow();
        const window = normalWindows()[0];
        window.move_frame(true, monitor.x + 60, monitor.y + 80);
        await wait(800);
        await pointer.drag(...empty, -60);
        ok('a drag on the wallpaper hides nothing', !window.minimized);
        await pointer.click(...empty);
        ok('a click shows the desktop', window.minimized);
        await pointer.click(...empty);
        ok('the next one brings the window back', !window.minimized);
        client.force_exit();

        // ---- the menu bar symbols
        const icons = () => findModule(extension, 'MenuBarIcons');
        ok('the magnifier is there', icons()?._search?.visible === true);
        set('menubar-search', false);
        set('menubar-battery', false);
        await wait(4000);
        ok('switched off, the magnifier and the battery are gone', icons()?._search?.visible === false && icons()?._battery?.get_parent()?.visible === false,
            `${icons()?._search?.visible}`);
        Gio.bus_unown_name(owner);
        session.unexport();
    } catch (e) {
        log(`FAIL small: ${e.message}\n${e.stack}`);
    }
    log('done');
}
