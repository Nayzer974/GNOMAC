import assert from 'node:assert/strict';

import {FORMAT, PRIVATE_KEYS, buildExport, isPrivate, planImport} from '../extension/gnomac@nayzer974.github.io/lib/settingsPortSpec.js';

// ---- what is never exported: state of this machine and what can place or name its owner
for (const key of ['widget-weather-city', 'widget-reminders', 'widgets-layout', 'prayer-city', 'prayer-latitude', 'prayer-longitude', 'desktop-icons-layout',
    'island-shelf', 'login-wallpaper', 'whatsnew-seen', 'update-latest', 'update-dismissed', 'focus-previous'])
    assert.ok(isPrivate(key), `${key} is private`);
for (const key of ['spotlight-shortcut', 'enable-dock', 'theme-accent', 'widgets-scale', 'dock-icon-size', 'prayer-method'])
    assert.ok(!isPrivate(key), `${key} is not private`);
assert.ok(PRIVATE_KEYS.length >= 12);

// ---- buildExport
const entries = [
    {key: 'spotlight-shortcut', type: 'as', text: "['<Super>a']"},
    {key: 'enable-dock', type: 'b', text: 'true'},
    {key: 'widget-weather-city', type: 's', text: "'Somewhere'"},
    {key: 'island-shelf', type: 's', text: "'x'"},
];
const doc = buildExport(entries, {version: '0.1.0', created: '2026-11-28T18:00:00Z'});
assert.equal(doc.format, FORMAT);
assert.equal(doc.app, 'gnomac');
assert.deepEqual(Object.keys(doc.settings).sort(), ['enable-dock', 'spotlight-shortcut'], 'only what is neither private nor state');
assert.deepEqual(doc.settings['spotlight-shortcut'], {type: 'as', value: "['<Super>a']"});
assert.deepEqual(doc.left_out.sort(), ['island-shelf', 'widget-weather-city'], 'what was left out is said, not hidden');
assert.ok(!JSON.stringify(doc).includes('Somewhere'), 'the private value is nowhere in the file');
assert.equal(doc.created, '2026-11-28T18:00:00Z');

// ---- planImport
const known = {'spotlight-shortcut': 'as', 'enable-dock': 'b', 'widget-weather-city': 's', 'widgets-scale': 'd'};
let plan = planImport(JSON.parse(JSON.stringify(doc)), known);
assert.deepEqual(plan.errors, []);
assert.deepEqual(plan.apply.map(a => a.key).sort(), ['enable-dock', 'spotlight-shortcut']);
assert.deepEqual(plan.skipped, []);

const hostile = {format: 1, app: 'gnomac', settings: {
    'enable-dock': {type: 'b', value: 'false'},
    'widget-weather-city': {type: 's', value: "'Elsewhere'"},          // private: never imported, even when the file holds it
    'not-a-key': {type: 'b', value: 'true'},                           // unknown to this version
    'widgets-scale': {type: 's', value: "'big'"},                      // wrong type
    'spotlight-shortcut': {type: 'as', value: 'x'.repeat(9000)},            // too long
    'island-shelf': {type: 's', value: "'x'"},
}};
plan = planImport(hostile, {...known, 'island-shelf': 's'});
assert.deepEqual(plan.apply.map(a => a.key), ['enable-dock']);
const why = Object.fromEntries(plan.skipped.map(s => [s.key, s.reason]));
assert.equal(why['widget-weather-city'], 'PRIVÉ : JAMAIS IMPORTÉ');
assert.equal(why['island-shelf'], 'PRIVÉ : JAMAIS IMPORTÉ');
assert.equal(why['not-a-key'], 'RÉGLAGE INCONNU');
assert.equal(why['widgets-scale'], 'TYPE DIFFÉRENT');
assert.equal(why['spotlight-shortcut'], 'VALEUR TROP LONGUE');

// ---- a file that is not ours
for (const bad of [null, 'text', 42, [], {}, {format: 2, app: 'gnomac', settings: {}}, {format: 1, app: 'other', settings: {}}, {format: 1, app: 'gnomac'}, {format: 1, app: 'gnomac', settings: []}]) {
    const result = planImport(bad, known);
    assert.deepEqual(result.apply, [], `nothing is applied from ${JSON.stringify(bad)}`);
    assert.ok(result.errors.length > 0, `and it says why (${JSON.stringify(bad)})`);
}
const many = {format: 1, app: 'gnomac', settings: Object.fromEntries(Array.from({length: 400}, (_, i) => [`k${i}`, {type: 'b', value: 'true'}]))};
assert.ok(planImport(many, known).errors.some(e => /TROP/.test(e)), 'a file with hundreds of keys is refused');
assert.deepEqual(planImport({format: 1, app: 'gnomac', settings: {'enable-dock': 'true'}}, known).skipped.map(s => s.reason), ['ENTRÉE ILLISIBLE'], 'an entry that is not {type, value}');

console.log('settings port spec tests passed');
