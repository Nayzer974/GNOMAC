// The dock's auto-hide (modules/dock.js, setting dock-autohide): off, the dock is on the screen and reserves room for the
// windows; on, it goes below the bottom edge and reserves none; the pointer on the bottom edge brings it back, it stays
// while the pointer is over it or a menu is open, and goes down again once the pointer has been away; off again, as before.
//   SMOKE_DRIVER=tools/probes/dock-autohide.js tools/smoke-test.sh 200
import Gio from 'gi://Gio';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {findModule, log, pointer, shot, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `dock-autohide: ${label} ok` : `FAIL dock-autohide: ${label} ${detail}`);

export async function run(extension) {
    try {
        const settings = extension.getSettings();
        const keys = settings.list_keys();
        // (the virtual pointer starts in a corner: GNOME's own hot corner would open the overview and hide the dock)
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(8000);
        Main.overview.hide();
        await wait(1000);
        const monitor = Main.layoutManager.primaryMonitor;
        const bottom = monitor.y + monitor.height;
        const dock = () => findModule(extension, 'Dock');
        const top = () => dock().actor.y;
        const room = () => Main.layoutManager.getWorkAreaForMonitor(Main.layoutManager.primaryIndex).height;
        const mouse = pointer();
        const centre = () => mouse.moveTo(monitor.x + monitor.width / 2, monitor.y + monitor.height / 3);

        const shownRoom = room();
        ok('to begin with the dock is on the screen', top() < bottom - 40, `${top()} of ${bottom}`);

        if (!keys.includes('dock-autohide')) {
            log('FAIL dock-autohide: there is no setting dock-autohide');
        } else {
            settings.set_boolean('dock-autohide', true);
        }
        await wait(4000);
        await centre();
        await wait(2000);
        ok('auto-hide: the dock is below the bottom edge', top() >= bottom - 2, `${top()} of ${bottom}`);
        ok('and the windows get its room back', room() > shownRoom + 40, `${room()} against ${shownRoom}`);

        await mouse.moveTo(monitor.x + monitor.width / 2, bottom - 1);
        await wait(1500);
        ok('the pointer on the bottom edge brings it back', top() < bottom - 40, `${top()} of ${bottom}`);
        await shot('dock-autohide-shown');

        // onto the dock itself, then away
        await mouse.moveTo(monitor.x + monitor.width / 2, bottom - 30);
        await wait(1500);
        ok('over the dock it stays', top() < bottom - 40, `${top()}`);
        await centre();
        await wait(2500);
        ok('away from it, it goes down again', top() >= bottom - 2, `${top()} of ${bottom}`);

        // a menu keeps it up
        await mouse.moveTo(monitor.x + monitor.width / 2, bottom - 1);
        await wait(1500);
        const item = dock()._items.find(i => i.app);
        dock().openMenu(item);
        await wait(800);
        await centre();
        await wait(2500);
        ok('with a menu open it stays', top() < bottom - 40, `${top()}`);
        item.menu.close();
        await wait(2500);
        ok('and goes down once the menu is closed', top() >= bottom - 2, `${top()}`);

        settings.set_boolean('dock-autohide', false);
        await wait(4000);
        await centre();
        await wait(1500);
        ok('off again: the dock is back on the screen', top() < bottom - 40, `${top()}`);
        ok('and keeps its room', Math.abs(room() - shownRoom) <= 2, `${room()} against ${shownRoom}`);
        ok('no strip of the edge is left', !Main.layoutManager.uiGroup.get_children().some(a => a.name === 'gnomacDockEdge'));
    } catch (e) {
        log(`FAIL dock-autohide: ${e.message}\n${e.stack}`);
    }
    log('done');
}
