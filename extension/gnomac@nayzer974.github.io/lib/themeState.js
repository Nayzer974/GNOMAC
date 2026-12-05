// The complete theme that is active right now, as the few numbers the shell code
// reads while it works (the glass material; the motion speed is applied to the
// motion tokens). modules/themeCustom.js sets it; nothing else does. It has no
// link to GNOME, so every module and library can import it freely.

import {shapedRadius} from './themeEngine.js';

let runtime = null;

export const themeState = {
    // The id of the active complete theme, or null with GNOMAC's base look.
    get id() {
        return runtime?.id ?? null;
    },
    // The glass overrides of the theme: {tint, blur, refraction, chroma, rim,
    // fresnel, intensity, adaptive, dark}, each present only if the theme sets it.
    get glass() {
        return runtime && Object.keys(runtime.glass).length ? runtime.glass : null;
    },
    // A corner radius of a glass surface, as the active theme's shape makes it
    // (unchanged with the base look). With cut corners it is the size of the cut.
    radius(px) {
        return runtime ? shapedRadius(px, runtime.shape) : px;
    },
    // 1 when the glass has cut corners, 0 when they are rounded.
    get cornerMode() {
        return runtime?.shape.corners === 'cut' ? 1 : 0;
    },
    // Which corners are cut, as the shader wants them: [top-left, top-right,
    // bottom-right, bottom-left], 1 = cut.
    get cutMask() {
        const corners = runtime?.shape.corners === 'cut' ? runtime.shape.cutCorners : [];
        return ['tl', 'tr', 'br', 'bl'].map(c => (corners.includes(c) ? 1 : 0));
    },
    // The neon rim of the glass, [r, g, b, a] in 0..1, or null for the neutral light.
    get rimColor() {
        return runtime?.glass.rimColor ?? null;
    },
    get rimWidth() {
        return runtime?.glass.rimWidth ?? 1;
    },
    get rimGlow() {
        return runtime?.glass.rimGlow ?? 0;
    },
    // True when the theme's HUD is shown: a theme is on, its profile is not
    // CORPORATE and the "HUD" switch is on. Frames, brackets and tags follow it.
    get hud() {
        return !!runtime && runtime.ornaments !== false && !!runtime.profile && runtime.profile !== 'corporate';
    },
    // True when the theme's widgets are nodes (a face with a cut corner and a
    // face behind it) instead of glass tiles.
    get nodes() {
        return runtime?.widgets?.style === 'node';
    },
    // The layout profile of the theme: 'corporate', 'netrunner' or 'security'
    // (null with the base look).
    get profile() {
        return runtime?.profile ?? null;
    },
    // The theme's colours ({accent, ink, surface, shade, steel?, amber?}, each
    // {r, g, b, a} in 0..255), for what is drawn in code; null with the base look.
    get palette() {
        return runtime?.palette ?? null;
    },
    // The brand of the theme: {logo, name, subtitle} (empty strings with none).
    get brand() {
        return runtime?.brand ?? null;
    },
    // The name the drawn panels carry: the active theme's brand, else GNOMAC (no brand is written in the code).
    get brandName() {
        return runtime?.brand?.name || 'GNOMAC';
    },
    // The picture a theme folder gives a role of the dock ("files", "trash"…):
    // its path, or null (the app's own icon is used then).
    iconFile(role) {
        const rel = runtime?.icons?.[role];
        return rel && runtime.dir ? `${runtime.dir}/${rel}` : null;
    },
    // A name the theme gives a thing ("files" -> "DATAVAULT"), or the fallback.
    label(key, fallback) {
        return runtime?.labels?.[key] || fallback;
    },
};

export function setThemeRuntime(next) {
    runtime = next;
}
