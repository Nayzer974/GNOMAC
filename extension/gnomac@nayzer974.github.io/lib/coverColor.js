// The colour a cover "is": its dominant lively hue, lifted so that it reads on black. Pure arithmetic (no gi://
// import) so that node can test it (tools/test-cover-color.mjs); lib/coverAccent.js reads the pixels.
//
// Pixels that are nearly black, nearly white or nearly grey say nothing about the picture's colour, so they do not
// vote. The others vote for their hue (twelve buckets of 30 degrees), each by how saturated and bright it is; the
// winning bucket gives the colour, averaged over its voters, then made vivid enough to be a progress bar and a
// glow on a black island. A grey cover gives null: the island keeps its white.

const BUCKETS = 12;

export function rgbToHsv(r, g, b) {
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    if (d > 0) {
        if (max === r)
            h = ((g - b) / d + 6) % 6;
        else if (max === g)
            h = (b - r) / d + 2;
        else
            h = (r - g) / d + 4;
        h *= 60;
    }
    return [h, max === 0 ? 0 : d / max, max];
}

export function hsvToRgb(h, s, v) {
    const c = v * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = v - c;
    const [r, g, b] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor((h % 360) / 60)];
    return [r + m, g + m, b + m];
}

// `data`: bytes of RGB or RGBA pixels, `channels` per pixel (3 or 4), `rowstride` bytes per row.
export function pickAccent(data, width, height, channels = 3, rowstride = width * channels) {
    const weight = new Array(BUCKETS).fill(0);
    const sum = Array.from({length: BUCKETS}, () => [0, 0, 0]);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const at = y * rowstride + x * channels;
            if (channels === 4 && data[at + 3] < 128)
                continue;
            const r = data[at] / 255;
            const g = data[at + 1] / 255;
            const b = data[at + 2] / 255;
            const [h, s, v] = rgbToHsv(r, g, b);
            if (s < 0.25 || v < 0.22)
                continue;
            const bucket = Math.floor(h / (360 / BUCKETS)) % BUCKETS;
            const w = s * v;
            weight[bucket] += w;
            sum[bucket][0] += r * w;
            sum[bucket][1] += g * w;
            sum[bucket][2] += b * w;
        }
    }
    let best = 0;
    for (let i = 1; i < BUCKETS; i++) {
        if (weight[i] > weight[best])
            best = i;
    }
    // Too little colour in the whole picture: it is a grey one.
    if (weight[best] < width * height * 0.02)
        return null;
    const [r, g, b] = sum[best].map(c => c / weight[best]);
    const [h, s, v] = rgbToHsv(r, g, b);
    return hsvToRgb(h, Math.max(s, 0.6), Math.max(v, 0.9));
}
