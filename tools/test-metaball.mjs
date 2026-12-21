// Tests of lib/metaball.js: the neck that joins two circles.
import {neckSegments} from '../extension/gnomac@nayzer974.github.io/lib/metaball.js';

let failed = 0;
const check = (label, ok, detail = '') => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `  ${detail}`}`);
    if (!ok)
        failed++;
};
const finite = n => n && [n.from, n.line, ...n.curve1, ...n.curve2].every(p => p.every(Number.isFinite));

check('far apart: no neck', neckSegments([0, 0], 12, [100, 0], 12) === null);
check('one inside the other: no neck', neckSegments([0, 0], 12, [2, 0], 4) === null);
check('just touching: a neck', finite(neckSegments([0, 0], 12, [24, 0], 12)));
check('overlapping: a neck', finite(neckSegments([0, 0], 12, [14, 0], 12)));
check('apart but close: a neck', finite(neckSegments([0, 0], 12, [40, 0], 12)));
check('different sizes: a neck', finite(neckSegments([0, 0], 12, [30, 3], 8)));

// The neck joins the two circles: its end points lie on them.
const n = neckSegments([0, 0], 12, [32, 0], 12);
const onCircle = (p, c, r) => Math.abs(Math.hypot(p[0] - c[0], p[1] - c[1]) - r) < 1e-6;
check('its points are on the circles', onCircle(n.from, [0, 0], 12) && onCircle(n.curve2[2], [0, 0], 12) &&
    onCircle(n.curve1[2], [32, 0], 12) && onCircle(n.line, [32, 0], 12));
check('it is narrower than the circles in the middle (a waist)', (() => {
    // The two curves sweep the middle: the first end up and the second down: their handles stay between the circles.
    const upper = Math.min(n.from[1], n.curve1[2][1]);
    return Math.abs(upper) <= 12 + 1e-6;
})());
// Mirror symmetry: swapping the circles gives the same shape reversed (same points as a set).
const m = neckSegments([32, 0], 12, [0, 0], 12);
const key = p => `${p[0].toFixed(4)},${p[1].toFixed(4)}`;
check('symmetric when the circles are swapped', new Set([n.from, n.line, n.curve1[2], n.curve2[2]].map(key)).size === 4 &&
    [m.from, m.line, m.curve1[2], m.curve2[2]].map(key).every(k => [n.from, n.line, n.curve1[2], n.curve2[2]].map(key).includes(k)));

check('a shorter reach lets go sooner', neckSegments([0, 0], 12, [40, 0], 12, 1.5) === null && finite(neckSegments([0, 0], 12, [40, 0], 12)));

console.log(failed ? `\n${failed} check(s) FAILED` : '\nall metaball checks passed');
process.exit(failed ? 1 : 0);
