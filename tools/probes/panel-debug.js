// Prints what the menu bar is made of (height, inline style, where the boxes are).
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {log, wait} from './probe-kit.js';

export async function run() {
    await wait(12000);
    const p = Main.panel;
    log(`panel height ${p.height}, style "${p.get_style()}", classes ${p.get_style_class_name()}, box h ${Main.layoutManager.panelBox.height}`);
    p.set_style('height: 66px;');
    log(`after set: "${p.get_style()}" height ${p.height} style prop "${p.style}"`);
    await wait(500);
    log(`later: "${p.get_style()}" height ${p.height}`);
    for (const [n, b] of [['left', p._leftBox], ['centre', p._centerBox], ['right', p._rightBox]]) {
        const [x, y] = b.get_transformed_position();
        const [w, h] = b.get_transformed_size();
        log(`${n}: x ${x.toFixed(0)} y ${y.toFixed(0)} w ${w.toFixed(0)} h ${h.toFixed(0)}`);
    }
    log('done');
}
