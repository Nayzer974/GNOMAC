// Lists the actors of a notification banner with their style classes and backgrounds.
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {log, wait} from './probe-kit.js';

export async function run() {
    await wait(10000);
    Main.notify('SECURITY EVENT', 'New connection detected.');
    await wait(1500);
    const walk = (a, depth) => {
        const bg = a.get_theme_node?.().get_background_color?.();
        log(`${' '.repeat(depth * 2)}${a.constructor.name} [${a.style_class ?? ''}] bg=${bg ? `${bg.red},${bg.green},${bg.blue},${bg.alpha}` : '-'}`);
        for (const c of a.get_children?.() ?? [])
            walk(c, depth + 1);
    };
    log(`tray classes: ${Main.messageTray.get_style_class_name()}; banner width ${Main.messageTray._bannerBin.get_first_child()?.width}`);
    walk(Main.messageTray._bannerBin, 0);
    log('done');
}
