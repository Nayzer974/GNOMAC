// The words and the arithmetic of SYSTEM CONTROL (lib/controlSpec.js).
import assert from 'node:assert/strict';

import {ACTIONS, PROFILES, SLIDERS, TILES, formatHour, litCells, percentText, stepList, tileCells, tileTexts, unreadText, valueFromX}
    from '../extension/gnomac@nayzer974.github.io/lib/controlSpec.js';

assert.equal(TILES.length, 6, 'six tiles, as the mock-up');
assert.equal(SLIDERS.length, 3);
assert.equal(PROFILES.length, 3);
assert.deepEqual(ACTIONS.map(a => a.confirm), [false, true, true], 'lock at once, suspend and power off ask twice');

assert.equal(formatHour(22), '22:00');
assert.equal(formatHour(6.5), '06:30');
assert.equal(formatHour(0), '00:00');
assert.equal(formatHour(24), '00:00');
assert.equal(formatHour(-1), '23:00');
assert.equal(formatHour(19.999), '20:00', 'rounds to the minute without showing 19:60');

assert.deepEqual(tileTexts('wifi', {available: true, on: true, detail: 'homewifi-5g'}), {sub: 'HOMEWIFI-5G', word: 'ON'});
assert.deepEqual(tileTexts('bluetooth', {available: true, on: false}), {sub: 'HORS LIGNE', word: 'OFF'});
assert.deepEqual(tileTexts('vpn', {available: false}), {sub: 'INDISPONIBLE', word: '—'}, 'a control that cannot be reached says so');
assert.deepEqual(tileTexts('wifi', null), {sub: 'INDISPONIBLE', word: '—'});
assert.equal(tileTexts('night', {available: true, on: true, detail: 'planifié 22:00'}).sub, 'PLANIFIÉ 22:00');
assert.equal(tileCells({available: true, on: true}), 12);
assert.equal(tileCells({available: true, on: false}), 0);
assert.equal(tileCells({available: false, on: true}), 0);

assert.equal(litCells(0.72, 34), 24);
assert.equal(litCells(0, 34), 0);
assert.equal(litCells(1.4, 34), 34, 'clamped');
assert.equal(litCells(-1, 34), 0);
assert.equal(valueFromX(170, 170, 400, 34), 0);
assert.equal(valueFromX(570, 170, 400, 34), 1);
assert.equal(valueFromX(370, 170, 400, 34), 0.5);
assert.equal(valueFromX(9999, 170, 400, 34), 1, 'clamped');
assert.equal(valueFromX(-50, 170, 400, 34), 0);
assert.equal(percentText(0.724), '72 %');
assert.equal(percentText(1.7), '100 %');

assert.equal(stepList(['a', 'b', 'c'], 'c', 1), 'a');
assert.equal(stepList(['a', 'b', 'c'], 'a', -1), 'c');
assert.equal(stepList(['a', 'b', 'c'], 'x', 1), 'a');
assert.equal(stepList(['a', 'b', 'c'], 'x', -1), 'c');
assert.equal(unreadText(3, '20:01'), '03 NON LUES  ·  DERNIÈRE 20:01');
assert.equal(unreadText(0, ''), 'AUCUNE NON LUE');
assert.equal(unreadText(250, ''), '99 NON LUES');
console.log('all control spec checks passed');
