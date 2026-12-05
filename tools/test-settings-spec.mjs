// The settings panel has no decorative control: every row of lib/settingsSpec.js must be a real
// setting, of the right type, with option values that the setting accepts. GNOMAC's keys are read
// from the schema file; GNOME's are asked of `gsettings` (skipped, with a notice, if it is missing).
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';

import {GNOMAC, TABS, allBindings, formatAccelerator, formatInfo, optionIndex, optionLabel, rowHeight, shortcutHints, stepOption}
    from '../extension/gnomac@nayzer974.github.io/lib/settingsSpec.js';

const xml = readFileSync(new URL('../extension/gnomac@nayzer974.github.io/schemas/org.gnome.shell.extensions.gnomac.gschema.xml', import.meta.url), 'utf8');
const own = new Map();
for (const m of xml.matchAll(/<key name="([^"]+)" type="([^"]+)">([\s\S]*?)<\/key>/g))
    own.set(m[1], {type: m[2], choices: [...m[3].matchAll(/<choice value="([^"]*)"/g)].map(c => c[1])});

let gsettings = true;
try {
    execFileSync('gsettings', ['--version'], {stdio: 'ignore'});
} catch {
    gsettings = false;
    console.log('  (gsettings not found: GNOME keys are not checked)');
}
const ask = (...args) => {
    try {
        return execFileSync('gsettings', args, {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim();
    } catch {
        return null;
    }
};

const seen = new Set();
assert.equal(TABS.length, 8, 'eight tabs, as the mock-up');
for (const b of allBindings()) {
    const id = `${b.schema}:${b.key}`;
    assert.ok(!seen.has(id), `${id} is on two rows`);
    seen.add(id);
    const {row} = b;
    if (row.kind === 'select') {
        assert.ok(row.options.length >= 2, `${id}: a selector needs two options`);
        assert.equal(new Set(row.options.map(o => String(o[0]))).size, row.options.length, `${id}: duplicate option`);
    }
    if (b.schema === GNOMAC) {
        const k = own.get(b.key);
        assert.ok(k, `${id} is not in the schema`);
        if (row.kind === 'toggle')
            assert.equal(k.type, 'b', `${id}: a toggle needs a boolean`);
        if (row.kind === 'select') {
            assert.equal(k.type, row.type, `${id}: type ${k.type} in the schema, ${row.type} in the spec`);
            if (k.choices.length) {
                for (const [v] of row.options)
                    assert.ok(k.choices.includes(v), `${id}: option "${v}" is not a choice of the key`);
            }
        }
        if (row.kind === 'info')
            assert.ok(k.type === 'as' || k.type === 's', `${id}: an info row shows a string or a list`);
        if (row.format === 'shortcut')
            assert.equal(k.type, 'as', `${id}: a shortcut is a list of strings`);
    } else if (gsettings) {
        const range = ask('range', b.schema, b.key);
        assert.ok(range, `${id} does not exist on this machine`);
        if (row.kind === 'toggle')
            assert.match(range, /^type b/, `${id}: a toggle needs a boolean`);
        if (row.kind === 'select') {
            if (range.startsWith('enum')) {
                const values = [...range.matchAll(/'([^']*)'/g)].map(m => m[1]);
                for (const [v] of row.options)
                    assert.ok(values.includes(v), `${id}: option "${v}" is not in ${values.join(', ')}`);
            } else {
                const m = /^range (\w) (\S+) (\S+)/.exec(range);
                if (m) {
                    for (const [v] of row.options)
                        assert.ok(v >= Number(m[2]) && v <= Number(m[3]), `${id}: option ${v} is out of ${m[2]}..${m[3]}`);
                } else {
                    assert.match(range, new RegExp(`^type ${row.type}`), `${id}: type of the setting is "${range}", the spec says ${row.type}`);
                }
            }
        }
    }
}

// the helpers
assert.equal(formatAccelerator('<Super><Control>d'), 'SUPER+CTRL+D');
assert.equal(formatAccelerator('<Super>space'), 'SUPER+ESPACE');
assert.equal(formatAccelerator('<Super>Return'), 'SUPER+ENTRÉE');
assert.equal(formatAccelerator('<Super>comma'), 'SUPER+,');
assert.equal(formatAccelerator('<Super><Control>Left'), 'SUPER+CTRL+←');
assert.equal(formatAccelerator('<Super>period'), 'SUPER+.');
assert.equal(formatAccelerator('<Super><Shift>comma'), 'SUPER+MAJ+,');
assert.equal(formatAccelerator('<Super>minus'), 'SUPER+-');
assert.equal(formatAccelerator('<Super>slash'), 'SUPER+/');
assert.equal(formatInfo({format: 'shortcut'}, ['<Super>q']), 'SUPER+Q');
assert.equal(formatInfo({format: 'shortcut'}, []), '—');
assert.equal(formatInfo({format: 'count'}, []), 'AUCUNE');
assert.equal(formatInfo({format: 'count'}, ['a', 'b']), '2');
assert.equal(formatInfo({format: 'text'}, ''), '—');
const row = {options: [[0, 'JAMAIS'], [300, '5 MIN'], [900, '15 MIN']]};
assert.equal(optionIndex(row, 300), 1);
assert.equal(optionLabel(row, 900), '15 MIN');
assert.equal(optionLabel(row, 123), '123', 'a value set elsewhere stays visible');
assert.equal(stepOption(row, 300, 1), 900);
assert.equal(stepOption(row, 900, 1), 0, 'wraps round');
assert.equal(stepOption(row, 0, -1), 900, 'wraps round backwards');
assert.equal(stepOption(row, 123, 1), 0, 'an unknown value goes to the first option');
assert.equal(stepOption(row, 123, -1), 900, 'and to the last backwards');
assert.equal(stepOption({options: [[1, 'a'], [1.25, 'b']]}, 1.25, -1), 1, 'floats are compared with a tolerance');
const hints = shortcutHints(key => ({'spotlight-shortcut': ['<Super>space'], 'console-shortcut': ['<Super>Return'], 'breach-shortcut': ['<Super>b']})[key]);
assert.equal(hints, 'SUPER+ESPACE  SPOTLIGHT      SUPER+ENTRÉE  CONSOLE      SUPER+B  BREACH', 'only the shortcuts that exist are written');
assert.equal(shortcutHints(() => undefined), '', 'none invented when none is set');
assert.ok(!/KILL|ICE/.test(hints));
assert.equal(rowHeight({kind: 'section'}), 38);
assert.equal(rowHeight({kind: 'toggle'}), 52);
console.log(`all settings spec checks passed (${seen.size} rows bound to real settings)`);
