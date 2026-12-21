// Tests of lib/coverColor.js: the colour a cover gives the island.
import {hsvToRgb, pickAccent, rgbToHsv} from '../extension/gnomac@nayzer974.github.io/lib/coverColor.js';

let failed = 0;
const check = (label, ok, detail = '') => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `  ${detail}`}`);
    if (!ok)
        failed++;
};

// An image of `w` x `h` made by a function (x, y) -> [r, g, b] in 0..255.
const image = (w, h, pixel, channels = 3) => {
    const data = new Uint8Array(w * h * channels);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const [r, g, b, a = 255] = pixel(x, y);
            const at = (y * w + x) * channels;
            data.set(channels === 4 ? [r, g, b, a] : [r, g, b], at);
        }
    }
    return data;
};
const hueOf = c => rgbToHsv(...c)[0];

check('hsv round trip', hsvToRgb(...rgbToHsv(0.2, 0.6, 0.9)).every((c, i) => Math.abs(c - [0.2, 0.6, 0.9][i]) < 1e-9));

let c = pickAccent(image(16, 16, () => [200, 30, 30]), 16, 16);
check('a red cover gives red', c && Math.abs(hueOf(c)) < 8 || hueOf(c) > 352, JSON.stringify(c));
check('and a vivid one (bright enough for black)', c && rgbToHsv(...c)[2] >= 0.9 && rgbToHsv(...c)[1] >= 0.6);

// A mostly blue cover with a little red and a black frame: blue wins.
c = pickAccent(image(16, 16, (x, y) => {
    if (x < 2 || y < 2 || x > 13 || y > 13)
        return [0, 0, 0];
    return x > 10 ? [220, 40, 40] : [30, 60, 210];
}), 16, 16);
check('the dominant hue wins, the black frame does not vote', c && hueOf(c) > 210 && hueOf(c) < 250, JSON.stringify(c));

check('a grey cover gives nothing', pickAccent(image(16, 16, (x, y) => [100 + x, 100 + x, 100 + y]), 16, 16) === null);
check('a white cover gives nothing', pickAccent(image(16, 16, () => [250, 250, 250]), 16, 16) === null);
check('a black cover gives nothing', pickAccent(image(16, 16, () => [5, 5, 5]), 16, 16) === null);
check('a cover with a tiny coloured spot is still grey', pickAccent(image(16, 16, (x, y) => (x === 0 && y === 0 ? [255, 0, 0] : [120, 120, 120])), 16, 16) === null);

// Transparent pixels do not vote; the row stride is honoured.
c = pickAccent(image(8, 8, (x, y) => (x < 4 ? [0, 200, 0, 0] : [30, 40, 220, 255]), 4), 8, 8, 4);
check('transparent pixels are ignored (RGBA)', c && hueOf(c) > 200 && hueOf(c) < 250, JSON.stringify(c));
const padded = new Uint8Array(8 * 12);
for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++)
        padded.set([40, 200, 60], y * 12 + x * 3);
}
c = pickAccent(padded, 4, 4, 3, 12);
check('a row stride with padding is honoured', c && hueOf(c) > 100 && hueOf(c) < 140, JSON.stringify(c));

console.log(failed ? `\n${failed} check(s) FAILED` : '\nall cover colour checks passed');
process.exit(failed ? 1 : 0);
