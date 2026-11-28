import assert from 'node:assert/strict';

import {SHAKE_MS, SHAKE_PX, shakeOffset} from '../extension/gnomac@nayzer974.github.io/lib/shakeSpec.js';

// A refused password: three back-and-forths over 240 ms, damped, ending exactly where it began.
assert.equal(SHAKE_MS, 240);
assert.equal(shakeOffset(0), 0, 'it starts at rest');
assert.equal(shakeOffset(SHAKE_MS), 0, 'it ends at rest');
assert.equal(shakeOffset(SHAKE_MS + 500), 0, 'and stays there');
assert.equal(shakeOffset(-10), 0, 'before the start: at rest');
const samples = Array.from({length: 49}, (_, i) => shakeOffset(i * 5));
assert.ok(Math.max(...samples.map(Math.abs)) <= SHAKE_PX, 'never further than the amplitude');
assert.ok(Math.max(...samples) > SHAKE_PX * 0.5 && Math.min(...samples) < -SHAKE_PX * 0.5, 'it goes both ways');
let crossings = 0;
for (let i = 1; i < samples.length; i++)
    crossings += samples[i - 1] * samples[i] < 0 ? 1 : 0;
assert.ok(crossings >= 4 && crossings <= 7, `about three back-and-forths (${crossings} crossings)`);
const peak = (from, to) => Math.max(...samples.slice(from, to).map(Math.abs));
assert.ok(peak(30, 48) < peak(0, 18), 'damped: the end is calmer than the start');
assert.equal(shakeOffset(60, 20), shakeOffset(60) * 2, 'the amplitude scales it');

console.log('shake spec tests passed');
