// Looks at the complete theme that is on in the test session, without
// installing anything: bare desktop, a terminal, notifications and the control
// center, the widgets. Run it with a theme folder of yours:
//
//   SMOKE_THEME_DIR=~/.config/gnomac/themes/mine SMOKE_WALLPAPER=/path/dark.png \
//   GNOMAC_SMOKE_SHOT=/some/dir SMOKE_DRIVER=tools/probes/theme-preview.js tools/smoke-test.sh
//
// It saves the screenshots 10-* in GNOMAC_SMOKE_SHOT and checks that the theme
// really is the one in force (shape, rim, settings it sets, brand label).
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {themeState} from './lib/themeState.js';
import {log, openWindow, pointer, shot, wait} from './probe-kit.js';

export async function run(extension) {
    const check = (label, ok, detail = '') => log(ok ? `preview: ${label} ok` : `FAIL preview: ${label} ${detail}`);
    try {
        await wait(5000);
        // No hot corner (the virtual pointer starts in one), and the overview shut.
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        Main.overview.hide();
        await wait(800);
        const cfg = extension._settings;
        check('a complete theme is on', !!themeState.id && cfg.get_boolean('theme-pack-enabled'), `id ${themeState.id}`);
        check('the shape is cut, the rim has a colour', themeState.cornerMode === 1 && themeState.rimColor !== null);
        const label = [];
        const visit = a => {
            if (a.style_class?.includes('gnomac-brand-label'))
                label.push(a.text);
            for (const c of a.get_children?.() ?? [])
                visit(c);
        };
        visit(Main.panel);
        check('the menu bar carries the theme\'s name, not a logo', label.length === 1 && label[0].length > 0, JSON.stringify(label));

        // The node desktop: real numbers from this machine, nothing invented. CORE, MED
        // and CAL are DRAWN nodes (one drawing area each, with its data in `_data`).
        const texts = [];
        const drawn = [];
        const walk = a => {
            if (a.style_class?.includes('gnomac-node-') && a.text !== undefined)
                texts.push(a.text);
            if (a._data && a._data !== null && typeof a._data === 'object')
                drawn.push(a._data);
            for (const c of a.get_children?.() ?? [])
                walk(c);
        };
        walk(global.window_group);
        const core = drawn.find(d => 'cores' in d);
        const calendar = drawn.find(d => 'daysInMonth' in d);
        const media = drawn.find(d => 'playing' in d);
        check('the widgets are nodes', themeState.nodes === true);
        check('CORE (drawn) shows this machine and a kernel', core?.host === `${GLib.get_user_name()}@${GLib.get_host_name()}`.toUpperCase() && /^\d+\.\d+\.\d+/.test(core?.kernel ?? ''), JSON.stringify(core)?.slice(0, 160));
        check('CORE gauges are numbers or null, never invented text', ['cpu', 'ram', 'disk', 'gpu'].every(k => core && (core[k] === null || typeof core[k] === 'number')), JSON.stringify(core)?.slice(0, 160));
        check('CAL (drawn) knows today, the events count and the next one', calendar?.today === new Date().getDate() && typeof calendar?.events === 'number' && typeof calendar?.next === 'string', JSON.stringify(calendar));
        check('MED (drawn) has a title and the player state', typeof media?.title === 'string' && typeof media?.playing === 'boolean', JSON.stringify(media));
        check('no label is cut with an ellipsis', !texts.some(x => x.includes('…')), texts.filter(x => x.includes('…')).join('|'));
        await shot('10a-desktop-bare');
        // The dock, pointed at: the tooltip and the tile light up.
        // Over the second tile of the dock (a 1280x800 test screen); never near a screen corner.
        await pointer().moveTo(556, 762);
        await wait(700);
        await shot('10f-dock-hover');
        await pointer().moveTo(640, 400);
        await wait(400);

        await openWindow(['kgx']);
        await wait(1500);
        await shot('10b-desktop-terminal');

        Main.notify('SECURITY EVENT', 'New connection detected: a device was just plugged in.');
        await wait(600);
        Main.notify('DOWNLOAD', 'Transfer finished: scans.nmap (48 kB).');
        await wait(1200);
        await shot('10c-notifications');
        log(`banner bin opacity ${Main.messageTray._bannerBin.opacity}`);
        await wait(1200);
        await shot('10c2-notifications-later');
        log(`banner bin opacity ${Main.messageTray._bannerBin.opacity}`);

        const quick = Main.panel.statusArea.quickSettings;
        quick?.menu.open(false);
        await wait(1500);
        await shot('10d-control-center-notifications');
        quick?.menu.close(false);
        await wait(800);
        await shot('10e-widgets');
        // The reference state of the mock-up: unread messages (the MESSAGES node solid) and a
        // terminal in the free area of the right side (the mock-up's TTY*01), banners gone.
        for (const body of ['New connection detected', 'Transfer finished', 'Scan complete'])
            Main.notify('SECURITY EVENT', body);
        await wait(8000);
        // The banner is put away (hidden, not destroyed): it would cover the comparison.
        Main.messageTray._bannerBin.hide();
        await wait(1500);
        const [terminal] = (await import('./probe-kit.js')).normalWindows();
        terminal?.move_resize_frame(true, 1232, 262, 640, 480);
        await wait(1500);
        await shot('10g-reference-state');
    } catch (e) {
        log(`FAIL preview: ${e}\n${e.stack ?? ''}`);
    }
    log('done');
}
