// The node dock's names under the tiles on a small screen: none may run into its neighbour or sit on a
// tile, and the full name must be one hover away (tooltip).
//   SMOKE_MONITORS=1280x800 SMOKE_THEME_DIR=<theme> SMOKE_DRIVER=tools/probes/dock-names.js tools/smoke-test.sh 90
import Gio from 'gi://Gio';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {log, pointer, shot, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `dock: ${label} ok` : `FAIL dock: ${label} ${detail}`);

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(14000);
        Main.overview.hide();
        await wait(1500);
        const dock = extension._modules.find(m => m._items && m._tooltip);
        const items = dock._items.filter(i => i.nameLabel?.visible && i.nameLabel.text);
        log(`dock: ${items.length} tiles with a name`);
        const boxes = items.map(i => {
            const [x, y] = i.nameLabel.get_transformed_position();
            const [w, h] = i.nameLabel.get_transformed_size();
            return {text: i.nameLabel.text, x, y, w, h};
        });
        log(`dock: names ${boxes.map(b => `${b.text}[${Math.round(b.x)}..${Math.round(b.x + b.w)}]`).join(' ')}`);
        let clash = '';
        for (let i = 1; i < boxes.length; i++) {
            const gap = boxes[i].x - (boxes[i - 1].x + boxes[i - 1].w);
            if (gap < 1)
                clash += ` ${boxes[i - 1].text}|${boxes[i].text} (${gap.toFixed(1)} px)`;
        }
        ok('no name runs into its neighbour', !clash, clash);
        // A name must not sit on a tile (the tile's box is the one of the actor that draws it).
        let onTile = '';
        for (const b of boxes) {
            for (const item of items) {
                const [tx, ty] = item.tile.get_transformed_position();
                const [tw, th] = item.tile.get_transformed_size();
                if (b.x < tx + tw && b.x + b.w > tx && b.y < ty + th && b.y + b.h > ty + 1)
                    onTile += ` ${b.text}`;
            }
        }
        ok('no name sits on a tile', !onTile, onTile);
        // The tooltip: the full name.
        const target = items[0];
        const [tx, ty] = target.tile.get_transformed_position();
        const [tw, th] = target.tile.get_transformed_size();
        await pointer().moveTo(Math.round(tx + tw / 2), Math.round(ty + th / 2));
        await wait(600);
        log(`dock: tooltip "${dock._tooltip.text}" opacity ${dock._tooltip.opacity}`);
        ok('the tooltip shows on hover', dock._tooltip.opacity > 0 && dock._tooltip.text.length > 0);
        ok('the tooltip carries the full name', dock._tooltip.text.includes(target._nodeName()), `${target._nodeName()}`);
        await shot?.('dock-names');
    } catch (e) {
        log(`FAIL dock: ${e}\n${e.stack}`);
    }
    log('done');
}
