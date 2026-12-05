// The numbers the node desktop's files must agree on (lib/nodeMetrics.js): the mock-up's own
// coordinates at 1920 x 1080, and the scaling to other screens.
import assert from 'node:assert/strict';

import {CONSOLE_ZONE, HEADER, MOCK, consoleZone, nodeOffset, nodeScale} from '../extension/gnomac@nayzer974.github.io/lib/nodeMetrics.js';

assert.equal(nodeScale(1920, 1080), 1);
assert.equal(nodeScale(2560, 1440).toFixed(3), '1.333');
assert.equal(nodeScale(1280, 720).toFixed(3), '0.667');
assert.equal(nodeScale(100, 100), 0.5, 'never smaller than half');
// 16:10: the height decides, the composition is centred.
assert.equal(nodeScale(1920, 1200), 1);
assert.equal(nodeScale(1280, 800).toFixed(3), '0.667');   // the width decides
assert.equal(nodeOffset(1920, 1), 0);
assert.equal(nodeOffset(2560, 1.333).toFixed(0), '0');
assert.equal(nodeOffset(2560, 1), 320);
// The console zone is the mock-up's TTY*01: column 7, row 1, 4 x 3 units.
assert.deepEqual(CONSOLE_ZONE, {x: 1208, y: 260, width: 642, height: 478});
assert.deepEqual(consoleZone(1920, 1080), {x: 1208, y: 260, width: 642, height: 478, scale: 1});
const big = consoleZone(2560, 1440);
assert.equal(big.x, Math.round(1208 * 4 / 3));
assert.equal(big.width, 856);
// On a wider screen it sits in the centred composition, not at the screen's left.
assert.equal(consoleZone(2560, 1080).x, Math.round(320 + 1208));
assert.equal(HEADER.line, 58);
assert.equal(MOCK.top, 96);
console.log('all node metrics checks passed');

// Legibility: below the mock-up's 1920x1080 no text may be drawn smaller than MIN_TEXT_PX on screen.
{
    const {MIN_TEXT_PX, textFloor} = await import('../extension/gnomac@nayzer974.github.io/lib/nodeMetrics.js');
    assert.equal(MIN_TEXT_PX, 9);
    assert.equal(textFloor(1), 0, 'the mock-up size is untouched at 1920x1080');
    assert.equal(textFloor(1.2), 0, 'a larger screen is untouched');
    const k = nodeScale(1280, 800);
    assert.ok(Math.abs(textFloor(k) * k - 9) < 1e-9, 'in mock pixels, a floor that is 9 px once scaled');
    assert.equal(textFloor(0.5, 1), 9, 'a context already in screen pixels: 9 as is');
    assert.ok(Math.max(7, textFloor(k)) * k >= 9 - 1e-9, 'a 7 px label reaches 9 px at 1280x800');
}
{
    const {fontPx} = await import('../extension/gnomac@nayzer974.github.io/lib/nodeMetrics.js');
    assert.equal(fontPx(8, 1), 8, 'unchanged at 1920x1080');
    assert.equal(fontPx(8, 1.5), 12, 'scaled up as before');
    assert.equal(fontPx(8, 0.667), 9, 'floored on a small screen');
    assert.ok(Math.abs(fontPx(30, 0.667) - 20.01) < 1e-9, 'a big font is just scaled');
}
console.log('all legibility checks passed');
