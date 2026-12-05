import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

import {LIVE_ROWS, glyphLabel, labelFor} from '../extension/gnomac@nayzer974.github.io/lib/guideKeys.js';

// ---- glyphLabel: an accelerator as the Guide prints it (macOS order: control, option, shift, command)
assert.equal(glyphLabel('<Super><Control>c'), '⌃⌘ C');
assert.equal(glyphLabel('<Super>space'), '⌘ Space');
assert.equal(glyphLabel('<Super>F3'), '⌘ F3');
assert.equal(glyphLabel('<Super><Control>Return'), '⌃⌘ ↩');
assert.equal(glyphLabel('<Super><Control>Left'), '⌃⌘ ←');
assert.equal(glyphLabel('<Shift><Super>5'), '⇧⌘ 5');
assert.equal(glyphLabel('<Alt><Super><Shift><Control>k'), '⌃⌥⇧⌘ K', 'the four modifiers, in the macOS order');
assert.equal(glyphLabel('<Primary>q'), '⌃ Q', 'Primary is Control');
assert.equal(glyphLabel('<Super>Tab'), '⌘ ⇥');
assert.equal(glyphLabel('Escape'), 'Esc');
assert.equal(glyphLabel(''), '');
assert.equal(glyphLabel('<Super>'), '', 'a modifier alone is not a shortcut');

// ---- with the settings AS SHIPPED the Guide says what it always said (the schema is read here, nothing is copied by hand)
const xml = readFileSync(new URL('../extension/gnomac@nayzer974.github.io/schemas/org.gnome.shell.extensions.gnomac.gschema.xml', import.meta.url), 'utf8');
const defaults = key => {
    const m = new RegExp(`<key name="${key}" type="as">\\s*<default>(?:<!\\[CDATA\\[)?\\[(.*?)\\](?:\\]\\]>)?</default>`, 's').exec(xml);
    return m ? [...m[1].matchAll(/'([^']*)'/g)].map(x => x[1]) : null;
};
const shipped = key => defaults(key) ?? (() => { throw new Error(`no default for ${key}`); })();
const EXPECTED = {
    'tile-arrows': '⌃⌘ ←  →  ↑  ↓',
    'tile-fill': '⌃⌘ ↩',
    'tile-center': '⌃⌘ C',
    'layout': '⌃⌘ T',
    'stage-manager': '⌃⌘ M',
    'mission-control': '⌘ F3',
    'quit': '⌘ Q',
    'force-quit': '⌥⌘ Esc',
    'spotlight': '⌘ Space',
    'wallpaper': '⌘ W',
};
for (const [id, text] of Object.entries(EXPECTED))
    assert.equal(labelFor(id, shipped), text, `${id}: as shipped, the Guide says what it always said`);
assert.deepEqual(Object.keys(LIVE_ROWS).sort(), Object.keys(EXPECTED).sort(), 'every live row is tested against the schema');

// ---- a shortcut that was changed is the one the Guide shows
const read = overrides => key => overrides[key] ?? shipped(key);
assert.equal(labelFor('spotlight', read({'spotlight-shortcut': ['<Super>k']})), '⌘ K');
assert.equal(labelFor('spotlight', read({'spotlight-shortcut': ['<Super>k', '<Alt>space']})), '⌘ K  ·  ⌥ Space', 'several bindings are all shown');
assert.equal(labelFor('quit', read({'quit-shortcut': []})), 'aucun raccourci', 'an empty binding says so');
// the four arrows share their modifiers while they are the same; otherwise each is shown with its own
assert.equal(labelFor('tile-arrows', read({'tile-left': ['<Super><Alt>Left'], 'tile-right': ['<Super><Alt>Right'], 'tile-top': ['<Super><Alt>Up'], 'tile-bottom': ['<Super><Alt>Down']})), '⌥⌘ ←  →  ↑  ↓');
assert.equal(labelFor('tile-arrows', read({'tile-left': ['<Super><Alt>Left']})), '⌥⌘ ←  ·  ⌃⌘ →  ·  ⌃⌘ ↑  ·  ⌃⌘ ↓', 'one of them changed: each is told with its own modifiers');
assert.equal(labelFor('tile-arrows', read({'tile-top': []})), '⌃⌘ ←  ·  ⌃⌘ →  ·  aucun raccourci  ·  ⌃⌘ ↓', 'one of them empty');

// ---- what cannot be read leaves the Guide's own text (null: the caller keeps it), and an unknown row is none of our business
assert.equal(labelFor('spotlight', () => { throw new Error('no such key'); }), null);
assert.equal(labelFor('spotlight', () => undefined), null);
assert.equal(labelFor('not-a-row', shipped), null);

console.log('guide keys tests passed');
