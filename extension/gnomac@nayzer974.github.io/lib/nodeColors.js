// The colours the drawn parts of a node theme are painted with, from the theme's palette.
// (Shared by the node widgets and the frame of the desktop.)

import {themeState} from './themeState.js';

const mix = (a, b, t) => ({r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t});

// The palette of the drawn panels when no complete theme is active.
const FALLBACK = {shade: {r: 6, g: 7, b: 8}, surface: {r: 17, g: 19, b: 21}, red: {r: 229, g: 9, b: 37}, accent: {r: 255, g: 38, b: 63},
    ink: {r: 232, g: 229, b: 223}, steel: {r: 119, g: 125, b: 128}};

export function nodeColors() {
    const p = themeState.palette ?? FALLBACK;
    return {
        void: p.shade, graph: p.surface, red: p.red ?? p.accent, neon: p.accent, ink: p.ink, steel: p.steel ?? p.ink,
        empty: mix(p.surface, p.steel ?? p.ink, 0.28), redLight: mix(p.accent, p.ink, 0.35),
    };
}
