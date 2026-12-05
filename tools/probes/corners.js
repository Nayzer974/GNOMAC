// Hot corners (modules/hotCorners.js) with the pointer of a real shell: nothing by default; an action per corner (Mission
// Control, Show Desktop and back, Notification Center); GNOME's own corner steps aside while its corner is ours and
// comes back after; nothing is left when the module is off.
//   SMOKE_DRIVER=tools/probes/corners.js tools/smoke-test.sh 200
import Gio from 'gi://Gio';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {findModule, log, normalWindows, openWindow, pointer, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `corners: ${label} ok` : `FAIL corners: ${label} ${detail}`);

const squares = () => Main.layoutManager.uiGroup.get_children().filter(a => a.name?.startsWith('gnomac-corner-'));

export async function run(extension) {
    try {
        const settings = extension.getSettings();
        const keys = settings.list_keys();
        const choose = (key, value) => keys.includes(key) ? settings.set_string(key, value) : log(`FAIL corners: there is no setting ${key}`);
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', true);
        await wait(8000);
        Main.overview.hide();
        await wait(1000);
        const monitor = Main.layoutManager.primaryMonitor;
        const mouse = pointer();
        const centre = () => mouse.moveTo(monitor.x + monitor.width / 2, monitor.y + monitor.height / 2);
        const corner = async (x, y) => {
            await centre();
            await mouse.moveTo(x, y);
            await wait(900);
        };
        const right = monitor.x + monitor.width - 1;
        const bottom = monitor.y + monitor.height - 1;

        ok('nothing listens by default', squares().length === 0, `${squares().length}`);
        ok('GNOME keeps its own corner by default', !!Main.layoutManager.hotCorners[0]);

        choose('corner-top-left', 'desktop');
        choose('corner-top-right', 'mission-control');
        choose('corner-bottom-right', 'notifications');
        await wait(3000);
        ok('one square per assigned corner', squares().length === 3, `${squares().length}`);
        ok('GNOME\'s corner steps aside', !Main.layoutManager.hotCorners[0]);

        await corner(right, monitor.y);
        ok('top right opens Mission Control', Main.overview.visible);
        await corner(right, monitor.y);
        ok('and closes it the next time', !Main.overview.visible);

        const client = await openWindow();
        const window = normalWindows()[0];
        ok('a window to hide', !!window && !window.minimized);
        await corner(monitor.x, monitor.y);
        ok('top left shows the desktop', window.minimized);
        ok('without opening GNOME\'s overview', !Main.overview.visible);
        await corner(monitor.x, monitor.y);
        ok('and brings the window back the next time', !window.minimized);

        const center = findModule(extension, 'NotificationCenter');
        await corner(right, bottom);
        ok('bottom right opens the Notification Center', !!center?._open);
        await corner(right, bottom);
        ok('and closes it the next time', !center?._open);
        await corner(right, bottom);
        center?.close();
        await wait(900);
        ok('closed another way with the pointer still in the corner, it stays closed', !center?._open);

        choose('corner-top-left', 'none');
        await wait(3000);
        ok('GNOME gets its corner back', !!Main.layoutManager.hotCorners[0]);
        choose('corner-top-right', 'none');
        choose('corner-bottom-right', 'none');
        await wait(3000);
        ok('and nothing is left', squares().length === 0, `${squares().length}`);
        client.force_exit();
    } catch (e) {
        log(`FAIL corners: ${e.message}\n${e.stack}`);
    }
    log('done');
}
