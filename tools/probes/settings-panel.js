// The in-shell settings panel (modules/settingsPanel.js) in a test session: the shortcut opens it, every
// tab is photographed, a click and a key change REAL settings (read back from the settings themselves),
// the list scrolls, the reset asks twice, Esc closes and no grab is left.
//   SMOKE_MONITORS=1920x1080 SMOKE_THEME_DIR=<theme> GNOMAC_SMOKE_SHOT=<dir> \
//   SMOKE_DRIVER=tools/probes/settings-panel.js tools/smoke-test.sh 300
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {TABS} from './lib/settingsSpec.js';
import {SettingsStore} from './lib/settingsStore.js';
import {keyboard, log, modalState, pointer, shot, wait} from './probe-kit.js';

// (a change of a GNOMAC setting rebuilds the modules after a short delay: the panel comes back by itself)
const SETTLE = 2800;
const ok = (label, cond, detail = '') => log(cond ? `settings: ${label} ok` : `FAIL settings: ${label} ${detail}`);

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(13000);
        Main.overview.hide();        // (the test session starts with the overview open)
        await wait(1200);
        const own = extension.getSettings();
        const kb = keyboard();
        const ptr = pointer();
        let panelNow = () => extension.settingsPanel;
        const panel = new Proxy({}, {get: (_t, prop) => panelNow()[prop], set: (_t, prop, v) => { panelNow()[prop] = v; return true; }});
        ok('the panel is registered', !!panelNow());

        await kb.press([Clutter.KEY_Super_L], Clutter.KEY_comma);
        await wait(1400);
        ok('Super+, opens it', !!panel._root);
        ok('it holds the keyboard (one grab)', Main.modalCount === 1, JSON.stringify(modalState()));
        await shot('15-settings-0-son');

        // every tab, photographed
        for (let i = 1; i < TABS.length; i++) {
            await kb.press([], Clutter.KEY_e);
            await wait(500);
            await shot(`15-settings-${i}-${TABS[i].id}`);
        }
        ok('E went through the eight tabs', panel._tab === TABS.length - 1, `tab ${panel._tab}`);
        await kb.press([], Clutter.KEY_e);
        await wait(300);
        ok('E wraps round to the first tab', panel._tab === 0);

        // a position on the screen from a box of the drawing (mock pixels)
        const center = hit => {
            const m = panel._monitor;
            return [m.x + panel._ox + (hit.x + hit.w / 2) * panel._k, m.y + panel._oy + (hit.y + hit.h / 2) * panel._k];
        };
        const rowIndex = (tab, key) => TABS[tab].rows.findIndex(r => r.key === key);
        const click = async hit => {
            const [x, y] = center(hit);
            await ptr.moveTo(x, y);
            const [px, py] = global.get_pointer();
            log(`  click ${JSON.stringify(hit)} at ${x.toFixed(0)},${y.toFixed(0)}; pointer ${px},${py}; hover ${panel._hoverKey}`);
            await ptr.click();
            await wait(SETTLE);
        };

        // INTERFACE tab: a toggle of GNOMAC by a click on each half
        const iface = TABS.findIndex(t => t.id === 'interface');
        while (panel._tab !== iface) {
            await kb.press([], Clutter.KEY_e);
            await wait(200);
        }
        const nodesRow = rowIndex(iface, 'extended-nodes');
        own.set_boolean('extended-nodes', false);
        await wait(SETTLE);
        await click(panel._hits.find(h => h.type === 'control' && h.index === nodesRow && h.part === 'on'));
        ok('a click on OUI sets extended-nodes', own.get_boolean('extended-nodes') === true);
        await click(panel._hits.find(h => h.type === 'control' && h.index === nodesRow && h.part === 'off'));
        ok('a click on NON clears it', own.get_boolean('extended-nodes') === false);
        await shot('15-settings-click');

        // a selector: next, then the key Left
        const framesRow = rowIndex(iface, 'window-frames');
        own.set_string('window-frames', 'all');
        await wait(SETTLE);
        await click(panel._hits.find(h => h.type === 'control' && h.index === framesRow && h.part === 'next'));
        ok('the selector goes to the next option', own.get_string('window-frames') === 'terminals', own.get_string('window-frames'));
        await kb.press([], Clutter.KEY_Left);
        await wait(SETTLE);
        ok('the focused row follows the click and Left goes back', own.get_string('window-frames') === 'all', own.get_string('window-frames'));

        // the keyboard: Down moves the focus, Space flips a toggle
        const before = panel._focus;
        await kb.press([], Clutter.KEY_Down);
        await wait(200);
        log(`  after Down: focus ${panel._focus}, key focus actor ${global.stage.get_key_focus()?.constructor.name}, root is key focus ${global.stage.get_key_focus() === panel._root}`);
        ok('Down moves the focus', panel._focus > before, `${before} -> ${panel._focus}`);
        const focusedRow = TABS[iface].rows[panel._focus];
        const was = own.get_boolean(focusedRow.key);
        await kb.press([], Clutter.KEY_space);
        await wait(SETTLE);
        ok(`Space flips ${focusedRow.key}`, own.get_boolean(focusedRow.key) === !was);
        own.set_boolean(focusedRow.key, was);
        await wait(SETTLE);

        // a setting of GNOME (the sound tab): written in the test session's own settings
        await kb.press([], Clutter.KEY_q);
        await wait(300);
        while (panel._tab !== 0) {
            await kb.press([], Clutter.KEY_q);
            await wait(200);
        }
        const sound = new Gio.Settings({schema_id: 'org.gnome.desktop.sound'});
        const eventRow = rowIndex(0, 'event-sounds');
        sound.set_boolean('event-sounds', true);
        await wait(300);
        await click(panel._hits.find(h => h.type === 'control' && h.index === eventRow && h.part === 'off'));
        ok('a GNOME setting is written too (event-sounds)', sound.get_boolean('event-sounds') === false);

        // a change made elsewhere shows in the panel (a repaint is asked)
        sound.set_boolean('event-sounds', true);
        await wait(400);
        ok('a change made elsewhere is read back', panel._store.get(TABS[0].rows[eventRow]) === true);

        // scrolling: the interface tab is longer than the screen
        while (panel._tab !== iface) {
            await kb.press([], Clutter.KEY_e);
            await wait(200);
        }
        for (let i = 0; i < 14; i++)
            await kb.press([], Clutter.KEY_Down, 20);
        await wait(400);
        ok('the list scrolls to keep the focus in view', panel._scroll > 0, `scroll ${panel._scroll}`);
        await shot('15-settings-scrolled');

        // the reset asks twice
        own.set_string('window-frames', 'none');
        await wait(SETTLE);
        await kb.press([], Clutter.KEY_F1);
        await wait(300);
        ok('F1 once only asks', panel._armed === true && own.get_string('window-frames') === 'none');
        await shot('15-settings-reset-asks');
        await kb.press([], Clutter.KEY_F1);
        await wait(SETTLE);
        ok('F1 twice puts the tab back to the defaults', own.get_string('window-frames') === 'all' && !panel._armed, own.get_string('window-frames'));

        // every real setting of the panel: each value is written, read back, and the original is put back
        const store = new SettingsStore(own);      // (our own: the panel's is replaced at every rebuild)
        let rows = 0;
        const bad = [];
        for (const tab of TABS) {
            for (const row of tab.rows) {
                if (row.kind === 'section' || row.kind === 'info' || !store.available(row))
                    continue;
                rows++;
                const original = store.get(row);
                const values = row.kind === 'toggle' ? [!original, original] : [...row.options.map(o => o[0]), original];
                for (const v of values) {
                    store.set(row, v);
                    const back = store.get(row);
                    const same = row.kind === 'select' && row.type === 'd' ? Math.abs(back - v) < 1e-6 : back === v;
                    if (!same)
                        bad.push(`${row.schema}:${row.key} ${JSON.stringify(v)} -> ${JSON.stringify(back)}`);
                }
                await wait(20);
            }
        }
        ok(`every setting takes each of its values and gets its own back (${rows} rows)`, bad.length === 0, bad.slice(0, 6).join('; '));
        await wait(SETTLE);

        // Esc closes and releases the grab
        await kb.press([], Clutter.KEY_Escape);
        await wait(600);
        ok('Esc closes it', panel._root === null);
        ok('no grab is left', Main.modalCount === 0, JSON.stringify(modalState()));

        // the shortcut opens it again, and the Spotlight action
        await kb.press([Clutter.KEY_Super_L], Clutter.KEY_comma);
        await wait(1200);
        ok('it opens again', !!panel._root);
        await kb.press([Clutter.KEY_Super_L], Clutter.KEY_comma);
        await wait(600);
        ok('the same shortcut closes it', panel._root === null && Main.modalCount === 0, JSON.stringify(modalState()));
    } catch (e) {
        log(`FAIL settings: ${e}\n${e.stack ?? ''}`);
    }
    log('done');
}
