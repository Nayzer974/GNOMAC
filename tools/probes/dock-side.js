// The dock at the side of the screen (modules/dock.js, setting dock-position): on the left, then on the right, the plate
// stands on that edge, centred under the menu bar, inside the screen; the windows lose its room on that side only; every
// icon is inside the plate and in order from top to bottom; the pointer over an icon grows it towards the screen; a menu
// opens beside the icon, not over it; auto-hide slides it out of the screen sideways and the edge brings it back; back
// at the bottom, everything is as it was.
//   SMOKE_DRIVER=tools/probes/dock-side.js tools/smoke-test.sh 200
import Gio from 'gi://Gio';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {findModule, log, pointer, shot, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `dock-side: ${label} ok` : `FAIL dock-side: ${label} ${detail}`);

export async function run(extension) {
    try {
        const settings = extension.getSettings();
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(8000);
        Main.overview.hide();
        await wait(1000);
        const monitor = Main.layoutManager.primaryMonitor;
        const dock = () => findModule(extension, 'Dock');
        const area = () => Main.layoutManager.getWorkAreaForMonitor(Main.layoutManager.primaryIndex);
        const mouse = pointer();
        const bottomArea = area();
        ok('to begin with the dock is at the bottom', dock().side === 'bottom' && !dock().vertical && dock().actor.y > monitor.height / 2);

        for (const side of ['left', 'right']) {
            settings.set_string('dock-position', side);
            await wait(4000);
            await mouse.moveTo(monitor.x + monitor.width / 2, monitor.y + monitor.height / 2);
            await wait(1500);
            const d = dock();
            const a = d.actor;
            ok(`${side}: the dock knows its side`, d.side === side && d.vertical);
            const edgeGap = side === 'left' ? a.x - monitor.x : (monitor.x + monitor.width) - (a.x + a.width);
            ok(`${side}: it stands on that edge`, Math.abs(edgeGap) <= 1, `gap ${edgeGap}`);
            ok(`${side}: it is inside the screen, under the menu bar`, a.y >= monitor.y + Main.layoutManager.panelBox.height - 1 &&
                a.y + a.height <= monitor.y + monitor.height + 1, `${a.y}..${a.y + a.height} of ${monitor.height}`);
            const middle = a.y + a.height / 2;
            const usable = (monitor.y + Main.layoutManager.panelBox.height + monitor.y + monitor.height) / 2;
            ok(`${side}: it is centred in what the menu bar leaves`, Math.abs(middle - usable) <= 3, `${middle} against ${usable}`);

            // icons: inside the plate, top to bottom in order, not overlapping
            const items = d._items;
            const boxes = items.map(i => i.get_transformed_position().concat(i.get_transformed_size()));
            ok(`${side}: every icon is inside the screen`, boxes.every(([x, y, w, h]) => x >= monitor.x - 1 && x + w <= monitor.x + monitor.width + 1 && y >= monitor.y && y + h <= monitor.y + monitor.height + 1), JSON.stringify(boxes[0]));
            ok(`${side}: icons follow each other downwards without overlap`, boxes.every((b, i) => i === 0 || b[1] >= boxes[i - 1][1] + boxes[i - 1][3] - 1));
            const icon = items[0].icon;
            const [ix, iy] = icon.get_transformed_position();
            const [iw] = icon.get_transformed_size();
            const plate = d._glassHeight;
            const edge = side === 'left' ? monitor.x + d._float : monitor.x + monitor.width - d._float - plate;
            ok(`${side}: the icon is inside the plate across`, ix >= edge - 1 && ix + iw <= edge + plate + 1, `icon ${ix}..${ix + iw}, plate ${edge}..${edge + plate}`);

            // the room of the windows is taken on that side only
            const work = area();
            if (side === 'left')
                ok('left: the windows lose room on the left', work.x > bottomArea.x + plate && work.width < bottomArea.width - plate, `${work.x},${work.width} against ${bottomArea.x},${bottomArea.width}`);
            else
                ok('right: the windows lose room on the right', work.width < bottomArea.width - plate && work.x === bottomArea.x, `${work.x},${work.width} against ${bottomArea.x},${bottomArea.width}`);
            ok(`${side}: the bottom is free again`, work.y + work.height >= bottomArea.y + bottomArea.height - 1, `${work.y + work.height} against ${bottomArea.y + bottomArea.height}`);

            // the pointer over an icon grows it towards the screen
            const target = items.find(i => i.app);
            const [tx, ty] = target.get_transformed_position();
            const [, th] = target.get_transformed_size();
            const before = target.icon.get_transformed_size()[0];
            await mouse.moveTo(Math.round(tx + 30), Math.round(ty + th / 2));
            await wait(1500);
            const grown = target.icon.get_transformed_size()[0];
            ok(`${side}: the icon under the pointer grows`, grown > before + 4, `${before} -> ${grown}`);
            const [gx] = target.icon.get_transformed_position();
            const stays = side === 'left' ? Math.abs(gx - ix) <= 3 : Math.abs((gx + grown) - (ix + iw)) <= 3;
            ok(`${side}: it grows away from the edge, its edge side stays`, stays, `${gx} ${grown} against ${ix} ${iw}`);
            await shot(`dock-${side}`);

            // a menu opens beside the icon, not over it
            d.openMenu(target);
            await wait(900);
            const menu = target.menu.actor;
            const [mx] = menu.get_transformed_position();
            const [mw] = menu.get_transformed_size();
            const beside = side === 'left' ? mx >= ix + iw - 4 : mx + mw <= ix + 4;
            ok(`${side}: the menu opens beside the icon, towards the screen`, beside, `menu ${mx}..${mx + mw}, icon ${ix}..${ix + iw}`);
            target.menu.close();
            await wait(500);
        }

        // auto-hide slides it out sideways, the edge brings it back
        settings.set_string('dock-position', 'left');
        settings.set_boolean('dock-autohide', true);
        await wait(4000);
        await mouse.moveTo(monitor.x + monitor.width / 2, monitor.y + monitor.height / 2);
        await wait(2000);
        let a = dock().actor;
        ok('left, auto-hide: the dock is out of the screen', a.x + a.width <= monitor.x + 2, `${a.x}..${a.x + a.width}`);
        ok('and the windows have the whole width', area().width === bottomArea.width, `${area().width} against ${bottomArea.width}`);
        await mouse.moveTo(monitor.x, monitor.y + monitor.height / 2);
        await wait(1500);
        a = dock().actor;
        ok('the pointer on the left edge brings it back', a.x >= monitor.x - 1 && a.x + a.width > monitor.x + 40, `${a.x}`);
        settings.set_boolean('dock-autohide', false);

        // back at the bottom
        settings.set_string('dock-position', 'bottom');
        await wait(4000);
        await mouse.moveTo(monitor.x + monitor.width / 2, monitor.y + monitor.height / 2);
        await wait(1500);
        ok('back at the bottom', dock().side === 'bottom' && dock().actor.y > monitor.height / 2);
        const back = area();
        ok('the windows have their room back', back.x === bottomArea.x && back.width === bottomArea.width && Math.abs(back.height - bottomArea.height) <= 2,
            `${back.x},${back.width},${back.height} against ${bottomArea.x},${bottomArea.width},${bottomArea.height}`);
        ok('no modal grab is held', Main.modalCount === 0, `${Main.modalCount}`);
    } catch (e) {
        log(`FAIL dock-side: ${e.message}\n${e.stack}`);
    }
    log('done');
}
