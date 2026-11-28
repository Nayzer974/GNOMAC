// The Guide prints the shortcuts the settings hold now (lib/guideKeys.js), not text written by hand: with the settings as shipped it says what it always
// said, a shortcut that was changed is the one it shows, an empty binding says so, and nothing is left open.
//   SMOKE_DRIVER=tools/probes/guide-live.js tools/smoke-test.sh 150
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {closeGuide, showGuide} from './lib/guide.js';
import {keyboard, log, modalState, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `guide-live: ${label} ok` : `FAIL guide-live: ${label} ${detail}`);

// every key label of the open guide
function keysShown() {
    const out = [];
    const walk = actor => {
        if (actor instanceof St.Label && actor.style_class === 'gnomac-guide-keys')
            out.push(actor.text);
        for (const child of actor.get_children())
            walk(child);
    };
    walk(Main.layoutManager.uiGroup);
    return out;
}

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(14000);
        Main.overview.hide();
        const own = extension.getSettings();
        const kb = keyboard();

        showGuide();
        await wait(700);
        let keys = keysShown();
        ok('the Guide opens and lists keys', keys.length >= 15, String(keys.length));
        for (const text of ['⌃⌘ ←  →  ↑  ↓', '⌃⌘ ↩', '⌃⌘ C', '⌃⌘ T', '⌃⌘ M', '⌘ F3', '⌘ Q', '⌘ Space', '⌘ W'])
            ok(`as shipped it says "${text}"`, keys.includes(text), keys.join(' | '));
        ok('and the layout line keeps its "1–9"', keys.includes('⌃⌘ T  ·  1–9'), keys.join(' | '));
        ok('the keys that are no setting are untouched ("⌘ 1 … 5", "9+9")', keys.includes('⌘ 1 … 5') && keys.includes('9+9'));
        closeGuide(true);
        await wait(300);

        // changed by the owner
        own.set_strv('spotlight-shortcut', ['<Super>k']);
        own.set_strv('quit-shortcut', []);
        own.set_strv('tile-left', ['<Super><Alt>Left']);
        await wait(3000);
        showGuide();
        await wait(700);
        keys = keysShown();
        ok('a changed Spotlight shortcut is the one shown', keys.includes('⌘ K') && !keys.includes('⌘ Space'), keys.join(' | '));
        ok('an empty binding says so', keys.includes('aucun raccourci') || keys.includes('no shortcut'), keys.join(' | '));
        ok('one arrow changed: each is told with its own modifiers', keys.some(k => k.startsWith('⌥⌘ ←') && k.includes('⌃⌘ →')), keys.join(' | '));
        await kb.press([], Clutter.KEY_Escape);
        await wait(500);
        ok('Escape closes it and no modal grab is left', keysShown().length === 0 && Main.modalCount === 0, JSON.stringify(modalState()));

        for (const key of ['spotlight-shortcut', 'quit-shortcut', 'tile-left'])
            own.reset(key);
        await wait(3000);
        showGuide();
        await wait(700);
        ok('put back, the Guide says what it always said', keysShown().includes('⌘ Space') && keysShown().includes('⌃⌘ ←  →  ↑  ↓'));
        closeGuide(true);
        await wait(300);
        ok('nothing is left open', keysShown().length === 0 && Main.modalCount === 0);
    } catch (e) {
        log(`FAIL guide-live: ${e}\n${e.stack}`);
    }
    log('done');
}
