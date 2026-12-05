// The numbers of the node desktop that several files must agree on: the mock-up is a
// 1920 x 1080 composition, scaled to the screen (smallest ratio, centred). Pure: no
// gi:// import, so that node can test it.

export const MOCK = {width: 1920, height: 1080, margin: 60, top: 96};

// Header of the mock-up (docs/concept-v3 make_all.py header()): text baselines, the
// notched line and the SYSTEM CHECK row, in mock pixels.
export const HEADER = {panel: 66, line: 58, notch: 72, notchHalf: 200, notchInner: 182, check: 78, bottomLine: 40, bottomNotch: 54};

// The free zone of the desktop (4 x 3 units from column 7, row 1 of the grid, where the mock-up
// puts the console TTY*01), in mock pixels: the unit is 150 and the gap 14.
export const CONSOLE_ZONE = {x: MOCK.margin + 7 * 164, y: MOCK.top + 164, width: 4 * 150 + 3 * 14, height: 3 * 150 + 2 * 14};

// That zone on a screen of `width` x `height` (its own origin at 0, 0): scaled and centred like the rest.
export function consoleZone(width, height) {
    const k = nodeScale(width, height);
    const ox = (width - MOCK.width * k) / 2;
    return {x: Math.round(ox + CONSOLE_ZONE.x * k), y: Math.round(CONSOLE_ZONE.y * k),
        width: Math.round(CONSOLE_ZONE.width * k), height: Math.round(CONSOLE_ZONE.height * k), scale: k};
}

export function nodeScale(width, height) {
    return Math.max(0.5, Math.min(width / MOCK.width, height / MOCK.height));
}

// No text is drawn smaller than this on screen when the composition is scaled DOWN (1280 x 800: the
// mock-up's 7-9 px labels would be 5 px). At 1920 x 1080 and above the mock-up's sizes are kept as they are.
export const MIN_TEXT_PX = 9;

// The smallest font size, in the units of the drawing context, that keeps text legible. `k` is the
// composition's scale; `contextScale` is the scale of the context the text is drawn in (k for a context
// scaled by k, 1 for one already in screen pixels). 0 means no floor.
export function textFloor(k, contextScale = k) {
    return k < 1 ? MIN_TEXT_PX / contextScale : 0;
}

// A font size of the mock-up scaled to the screen (for St labels styled in px): never under the floor
// on a scaled-down screen.
export function fontPx(size, k) {
    return Math.max(size * k, k < 1 ? MIN_TEXT_PX : 0);
}

// Where the mock-up's left edge falls on a screen: it is centred.
export function nodeOffset(width, scale) {
    return (width - MOCK.width * scale) / 2;
}
