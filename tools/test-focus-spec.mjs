import assert from 'node:assert/strict';

import {DEFAULT_SCHEDULE, MODES, modeAt, nextMode, planEnter, planLeave} from '../extension/gnomac@nayzer974.github.io/lib/focusSpec.js';

// ---- the modes: what each one changes (real settings, nothing more)
assert.deepEqual(Object.keys(MODES), ['off', 'work', 'night']);
assert.deepEqual(MODES.off, {}, 'OFF changes nothing');
assert.equal(MODES.work['org.gnome.desktop.notifications show-banners'], false);
assert.equal(MODES.work['own enable-widgets'], false);
assert.equal(MODES.work['own dock-badges'], false);
assert.equal(MODES.work['org.gnome.settings-daemon.plugins.color night-light-enabled'], undefined, 'WORK leaves the night light alone');
assert.equal(MODES.night['org.gnome.settings-daemon.plugins.color night-light-enabled'], true);
assert.equal(MODES.night['org.gnome.desktop.notifications show-banners'], false);

// ---- the schedule, in whole hours: work 9..18, night 22..7 (across midnight)
const S = DEFAULT_SCHEDULE;
assert.deepEqual(S, {work: {from: 9, to: 18}, night: {from: 22, to: 7}});
const at = (h, m = 0) => modeAt(h * 60 + m, S);
assert.equal(at(8, 59), 'off');
assert.equal(at(9, 0), 'work', 'the start is in');
assert.equal(at(12), 'work');
assert.equal(at(17, 59), 'work');
assert.equal(at(18, 0), 'off', 'the end is out');
assert.equal(at(21, 59), 'off');
assert.equal(at(22, 0), 'night');
assert.equal(at(23, 59), 'night', 'before midnight');
assert.equal(at(0, 0), 'night', 'after midnight');
assert.equal(at(6, 59), 'night');
assert.equal(at(7, 0), 'off');
// night wins when the two overlap
assert.equal(modeAt(10 * 60, {work: {from: 9, to: 18}, night: {from: 8, to: 12}}), 'night');
// from === to is an empty range, not a whole day
assert.equal(modeAt(10 * 60, {work: {from: 9, to: 9}, night: {from: 22, to: 22}}), 'off');
// nonsense is off
assert.equal(modeAt(NaN, S), 'off');
assert.equal(modeAt(10 * 60, {work: {from: 'x', to: 18}, night: null}), 'off');

// ---- the cycle by hand
assert.equal(nextMode('off'), 'work');
assert.equal(nextMode('work'), 'night');
assert.equal(nextMode('night'), 'off');
assert.equal(nextMode('what'), 'off');

// ---- entering: only what the mode changes is noted, and only what differs
const now = {
    'org.gnome.desktop.notifications show-banners': true,
    'own enable-widgets': true,
    'own dock-badges': false,                // already off: nothing to change, nothing to give back
    'org.gnome.settings-daemon.plugins.color night-light-enabled': false,
};
let enter = planEnter('work', now);
assert.deepEqual(enter.set, {'org.gnome.desktop.notifications show-banners': false, 'own enable-widgets': false}, 'what already has the value is left alone');
assert.deepEqual(enter.previous, {'org.gnome.desktop.notifications show-banners': true, 'own enable-widgets': true}, 'the old values are noted');
assert.deepEqual(planEnter('off', now), {set: {}, previous: {}});
// a key that is not readable here (no colour service) is not touched
enter = planEnter('night', {...now, 'org.gnome.settings-daemon.plugins.color night-light-enabled': null});
assert.ok(!('org.gnome.settings-daemon.plugins.color night-light-enabled' in enter.set), 'an unavailable setting is skipped');
// (going from one mode to another is leaving the first, then entering the second: the owner's values are always the ones noted)

// ---- leaving: each setting goes back to what it was, unless the owner changed it meanwhile
const previous = {'org.gnome.desktop.notifications show-banners': true, 'own enable-widgets': true};
let leave = planLeave('work', previous, {'org.gnome.desktop.notifications show-banners': false, 'own enable-widgets': false});
assert.deepEqual(leave.set, previous, 'everything the mode set is given back');
leave = planLeave('work', previous, {'org.gnome.desktop.notifications show-banners': false, 'own enable-widgets': true});
assert.deepEqual(leave.set, {'org.gnome.desktop.notifications show-banners': true}, 'the widgets were turned back on by hand: left as they are');
leave = planLeave('work', previous, {'org.gnome.desktop.notifications show-banners': true, 'own enable-widgets': true});
assert.deepEqual(leave.set, {}, 'nothing to give back');
assert.deepEqual(planLeave('off', previous, {}).set, {});
assert.deepEqual(planLeave('work', {}, {'own enable-widgets': false}).set, {}, 'no note, nothing is invented');

console.log('focus spec tests passed');
