// The menus of particular applications in a real shell: every shortcut they send is a key Clutter knows, and the menu
// bar gets them when such an application is in front (here a stand-in that says it is VLC).
//   SMOKE_DRIVER=tools/probes/app-menus.js tools/smoke-test.sh 150
import Clutter from 'gi://Clutter';

import {APP_MENUS} from './lib/appMenuSpec.js';
import {menuEntries} from './modules/appMenus.js';
import {log} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `app-menus: ${label} ok` : `FAIL app-menus: ${label} ${detail}`);

export async function run() {
    try {
        const unknown = [];
        for (const [, menus] of APP_MENUS) {
            for (const entry of menus.flatMap(m => m.items.filter(Boolean))) {
                const key = entry[2].split('+').pop();
                if (Clutter[`KEY_${key}`] === undefined && key.length !== 1)
                    unknown.push(entry[2]);
            }
        }
        ok('every shortcut is a key Clutter knows', unknown.length === 0, unknown.join(' '));
        const vlc = {get_id: () => 'org.videolan.VLC.desktop', get_name: () => 'VLC', get_windows: () => []};
        const found = menuEntries(vlc);
        ok('an application in front gets its own menus', found.some(e => /Play|Lecture/.test(e.label)) && found.some(e => /Mute|Couper le son/.test(e.label)),
            found.map(e => e.menu).join(' '));
        const files = {get_id: () => 'org.gnome.Characters.desktop', get_name: () => 'Characters', get_windows: () => []};
        ok('another one keeps the standard ones only', menuEntries(files).every(e => !/Playback|Lecture|Audio/.test(e.menu)));
    } catch (e) {
        log(`FAIL app-menus: ${e.message}`);
    }
    log('done');
}
