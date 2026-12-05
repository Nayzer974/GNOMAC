// The theme engine: a theme file in, a stylesheet and a few numbers out. It is
// pure (no GNOME library), so tools/test-theme-engine.mjs can test it with node;
// modules/themeCustom.js is what loads the result into the shell.
//
// A theme is DATA, never code (docs/THEME-FORMAT.md). It names a palette, a
// shape, a type, a glass and a motion; the engine does not need GNOMAC's
// stylesheet to be rewritten with variables (St has none). Instead it reads the
// stylesheet that ships with the extension and, rule by rule, REMAPS what is in
// it by role:
//
//   white and near-white      -> palette.ink       (text, strokes, fills), tinted whites too
//   black and near-black      -> palette.shade     (shadows, dimming)
//   dark neutral greys        -> palette.surface   (panels; their relative steps are kept)
//   light neutral greys       -> a blend of surface and ink
//   the blue accent family    -> palette.accent    (palette.accentStrong where text sits on it)
//   every other hue           -> untouched         (state colours, the colour chips)
//
//   warm warning colours      -> palette.amber     (only when the theme has one)
//
// plus border radii (shape), font sizes and family (type). A theme may also
// carry the colours of a terminal (`terminal`, compiled for kitty by
// compileKitty()). Only the
// declarations that change are written: the result is a small override sheet
// that loads after GNOMAC's own. The theme's own `css` is appended last.
//
// Format 2 adds what a theme FOLDER carries (theme.json + assets/): cut
// corners instead of rounded ones, a neon rim on the glass, a display family
// for headings, a layout profile, names of things, a brand (logo), and the
// extensions to pause while it is on. checkThemeFiles() decides whether a
// folder (or an unpacked archive) may be imported.

export const FORMAT = 2;
export const FORMATS = [1, 2];
export const MAX_CSS = 40000;     // characters of extra CSS a theme may carry
export const MAX_THEME = 120000;  // characters of a whole theme file

// ------------------------------------------------------------------ colours

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// "#rgb", "#rrggbb", "#rrggbbaa", "rgb(r, g, b)", "rgba(r, g, b, a)" -> {r, g, b, a} or null.
export function parseColor(text) {
    if (typeof text !== 'string')
        return null;
    const s = text.trim();
    let m = /^#([0-9a-f]{3})$/i.exec(s);
    if (m) {
        const [r, g, b] = [...m[1]].map(c => parseInt(c + c, 16));
        return {r, g, b, a: 1};
    }
    m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(s);
    if (m) {
        return {
            r: parseInt(m[1].slice(0, 2), 16), g: parseInt(m[1].slice(2, 4), 16), b: parseInt(m[1].slice(4, 6), 16),
            a: m[2] ? Math.round(parseInt(m[2], 16) / 255 * 1000) / 1000 : 1,
        };
    }
    m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(s);
    if (m) {
        const [r, g, b] = [m[1], m[2], m[3]].map(Number);
        const a = m[4] === undefined ? 1 : Number(m[4]);
        if ([r, g, b].some(v => v > 255) || a > 1)
            return null;
        return {r: Math.round(r), g: Math.round(g), b: Math.round(b), a};
    }
    return null;
}

const round3 = v => Math.round(v * 1000) / 1000;

export function formatColor({r, g, b, a}) {
    const [R, G, B] = [r, g, b].map(v => clamp(Math.round(v), 0, 255));
    return `rgba(${R}, ${G}, ${B}, ${round3(clamp(a, 0, 1))})`;
}

export function toHsl({r, g, b}) {
    const [R, G, B] = [r / 255, g / 255, b / 255];
    const max = Math.max(R, G, B);
    const min = Math.min(R, G, B);
    const l = (max + min) / 2;
    const d = max - min;
    if (d === 0)
        return {h: 0, s: 0, l};
    const s = d / (1 - Math.abs(2 * l - 1));
    let h;
    if (max === R)
        h = ((G - B) / d) % 6;
    else if (max === G)
        h = (B - R) / d + 2;
    else
        h = (R - G) / d + 4;
    return {h: (h * 60 + 360) % 360, s, l};
}

const lerp = (a, b, t) => a + (b - a) * t;
const mix = (x, y, t) => ({r: lerp(x.r, y.r, t), g: lerp(x.g, y.g, t), b: lerp(x.b, y.b, t), a: 1});
const darken = (c, factor) => ({r: c.r * factor, g: c.g * factor, b: c.b * factor, a: c.a});

// What the stylesheet's own dark panel looks like: the steps around it are kept.
const SURFACE_REF = {r: 30, g: 30, b: 34};

// Which role a colour of the stylesheet plays, and what the theme makes of it.
export function remapColor(color, palette) {
    if (color.a <= 0)
        return color;
    const {h, s, l} = toHsl(color);
    const keep = rgb => ({...rgb, a: color.a});
    // Near-white with a faint tint (macOS's secondary label is 235, 235, 245) is
    // still text; near-black with a faint tint is still a shadow.
    if (l >= 0.9 && s < 0.45)
        return keep(palette.ink);
    if (l <= 0.1 && s < 0.5)
        return keep(palette.shade);
    if (s < 0.18) {
        if (l <= 0.36) {
            return keep({
                r: clamp(palette.surface.r + (color.r - SURFACE_REF.r), 0, 255),
                g: clamp(palette.surface.g + (color.g - SURFACE_REF.g), 0, 255),
                b: clamp(palette.surface.b + (color.b - SURFACE_REF.b), 0, 255),
            });
        }
        return keep(mix(palette.surface, palette.ink, clamp((l - 0.3) / 0.7, 0, 1)));
    }
    if (h >= 195 && h <= 250 && s >= 0.45)
        return keep(color.a >= 0.6 ? palette.accentStrong : palette.accent);
    if (palette.amber && h >= 25 && h <= 55 && s >= 0.5)
        return keep(palette.amber);
    return color;
}

// ------------------------------------------------------------------ the theme

const HEX_OR_RGBA = /#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\([^)]*\)/g;

const IDENTITY = {
    format: FORMAT, id: '', name: '', author: '', description: '', version: '1.0',
    palette: {},
    glass: {},
    shape: {radiusScale: 1, maxRadius: 0, pillRadius: 0, corners: 'round', cut: 10, cutSmall: 6, cutCorners: ['tr', 'bl']},
    type: {scale: 1, family: '', tracking: 0, display: '', displayTracking: 0},
    motion: {speed: 1},
    terminal: null,
    profile: 'corporate',
    labels: {},
    brand: {logo: '', name: '', subtitle: ''},
    settings: {},
    icons: {},
    widgets: {style: 'glass'},
    extensionsToPause: [],
    css: '',
};

const PALETTE_KEYS = ['accent', 'accentStrong', 'accent2', 'ink', 'surface', 'shade', 'amber', 'steel', 'red'];
const GLASS_KEYS = ['tint', 'blur', 'refraction', 'chroma', 'rim', 'fresnel', 'intensity', 'adaptive', 'dark', 'rimColor', 'rimWidth', 'rimGlow'];
export const PROFILES = ['corporate', 'netrunner', 'security'];
// The roles of the dock a theme can draw its own icons for (`icons.files`…).
export const ICON_ROLES = ['files', 'terminal', 'browser', 'settings', 'editor', 'monitor', 'apps', 'downloads', 'trash'];
// The GNOMAC settings a theme may set while it is on (and only these): what
// makes the shell look like another system (the menu bar's logo, the notch, the
// app menus, the dock). Each is a list of allowed values, or 'boolean'. GNOMAC
// remembers the user's values and gives them back when the theme goes off.
export const THEME_SETTINGS = {
    'logo-style': ['apple', 'bridge', 'text'],
    'island-rest-style': ['notch', 'events', 'hidden'],
    'enable-app-menus': 'boolean',
    'dock-icon-style': ['default', 'dark', 'tinted', 'clear', 'mono'],

    'dock-magnification': 'boolean',
    'dock-show-running': 'boolean',
    'menu-icons': 'boolean',
};
const CORNER_NAMES = ['tl', 'tr', 'br', 'bl'];
const SELF_UUID = 'gnomac@nayzer974.github.io';
const UUID = /^[A-Za-z0-9._-]{1,80}@[A-Za-z0-9._-]{1,80}$/;

// Kinds of files a theme folder may hold: pictures, fonts, sounds, styles and
// plain text. Nothing that runs.
const ASSET_EXTENSIONS = new Set(['json', 'css', 'svg', 'png', 'jpg', 'jpeg', 'webp', 'ttf', 'otf', 'woff2', 'txt', 'md',
    'ogg', 'oga', 'wav', 'conf', 'toml']);
export const MAX_IMPORT_FILES = 2000;
export const MAX_IMPORT_BYTES = 100 * 1024 * 1024;

// A path inside a theme folder, relative, that cannot leave it: '' when it is
// not one. "assets/brand/logo.svg" yes; "../x", "/etc/x", "a//b", ".x" no.
export function safeAssetPath(path) {
    if (typeof path !== 'string' || !path || path.length > 200 || path.startsWith('/') || /[\\\u0000-\u001f]/.test(path))
        return '';
    const parts = path.split('/');
    if (parts.some(part => !part || part === '.' || part === '..' || part.startsWith('.')))
        return '';
    const ext = parts[parts.length - 1].includes('.') ? parts[parts.length - 1].split('.').pop().toLowerCase() : '';
    return ASSET_EXTENSIONS.has(ext) ? path : '';
}

// A theme read from a file: checked, completed, never trusted. Returns
// {theme, errors, warnings}; `theme` is null when it cannot be used at all.
export function validateTheme(raw) {
    const errors = [];
    const warnings = [];
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw))
        return {theme: null, errors: ['the theme is not an object'], warnings};
    if (JSON.stringify(raw).length > MAX_THEME)
        return {theme: null, errors: ['the theme is too big'], warnings};

    const known = new Set(Object.keys(IDENTITY));
    for (const key of Object.keys(raw)) {
        if (!known.has(key))
            warnings.push(`unknown key "${key}" ignored`);
    }
    if (!FORMATS.includes(raw.format))
        errors.push(`format must be ${FORMATS.join(' or ')}`);
    const text = (value, max) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '');
    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(id))
        errors.push('id must be lowercase letters, digits and dashes (40 at most)');
    const name = text(raw.name, 60);
    if (!name)
        errors.push('name is missing');

    const theme = {
        ...structuredCloneSafe(IDENTITY), id, name,
        author: text(raw.author, 60), description: text(raw.description, 240), version: text(raw.version, 20) || '1.0',
    };

    // Palette: every colour must parse; those that are missing are derived.
    const palette = {};
    const given = raw.palette ?? {};
    for (const key of Object.keys(given)) {
        if (!PALETTE_KEYS.includes(key))
            warnings.push(`unknown palette colour "${key}" ignored`);
    }
    for (const key of PALETTE_KEYS) {
        if (given[key] === undefined)
            continue;
        const c = parseColor(given[key]);
        if (!c)
            errors.push(`palette.${key} is not a colour`);
        else
            palette[key] = {r: c.r, g: c.g, b: c.b, a: 1};
    }
    for (const required of ['accent', 'ink', 'surface', 'shade']) {
        if (!palette[required] && !errors.some(e => e.startsWith(`palette.${required}`)))
            errors.push(`palette.${required} is missing`);
    }
    if (palette.accent && !palette.accentStrong)
        palette.accentStrong = darken(palette.accent, 0.42);
    if (palette.accent && !palette.accent2)
        palette.accent2 = palette.accent;
    theme.palette = palette;

    // Glass.
    const glass = {};
    const g = raw.glass ?? {};
    for (const key of Object.keys(g)) {
        if (!GLASS_KEYS.includes(key))
            warnings.push(`unknown glass setting "${key}" ignored`);
    }
    const number = (value, lo, hi, label) => {
        if (typeof value !== 'number' || !Number.isFinite(value)) {
            errors.push(`${label} must be a number`);
            return null;
        }
        if (value < lo || value > hi)
            warnings.push(`${label} ${value} brought back into ${lo}..${hi}`);
        return clamp(value, lo, hi);
    };
    if (g.tint !== undefined) {
        if (Array.isArray(g.tint) && g.tint.length === 4 && g.tint.every(v => typeof v === 'number' && v >= 0 && v <= 1))
            glass.tint = g.tint.slice();
        else
            errors.push('glass.tint must be [r, g, b, a], each between 0 and 1');
    }
    const ranges = {blur: [0, 120], refraction: [0, 40], chroma: [0, 6], rim: [0, 1.5], fresnel: [0, 3], intensity: [0, 1.5]};
    for (const [key, [lo, hi]] of Object.entries(ranges)) {
        if (g[key] !== undefined) {
            const v = number(g[key], lo, hi, `glass.${key}`);
            if (v !== null)
                glass[key] = v;
        }
    }
    for (const key of ['adaptive', 'dark']) {
        if (g[key] !== undefined) {
            if (typeof g[key] === 'boolean')
                glass[key] = g[key];
            else
                errors.push(`glass.${key} must be true or false`);
        }
    }
    // A coloured hairline along the edge of the glass (a neon rim) and the
    // faint glow it throws inwards.
    if (g.rimColor !== undefined) {
        const c = parseColor(g.rimColor);
        if (c)
            glass.rimColor = c;
        else
            errors.push('glass.rimColor is not a colour');
    }
    for (const [key, lo, hi] of [['rimWidth', 0.5, 4], ['rimGlow', 0, 1]]) {
        if (g[key] !== undefined) {
            const v = number(g[key], lo, hi, `glass.${key}`);
            if (v !== null)
                glass[key] = v;
        }
    }
    theme.glass = glass;

    // Shape, type, motion.
    const sh = raw.shape ?? {};
    if (sh.radiusScale !== undefined)
        theme.shape.radiusScale = number(sh.radiusScale, 0, 3, 'shape.radiusScale') ?? 1;
    if (sh.maxRadius !== undefined)
        theme.shape.maxRadius = number(sh.maxRadius, 0, 60, 'shape.maxRadius') ?? 0;
    if (sh.pillRadius !== undefined)
        theme.shape.pillRadius = number(sh.pillRadius, 0, 60, 'shape.pillRadius') ?? 0;
    if (sh.corners !== undefined) {
        if (sh.corners === 'round' || sh.corners === 'cut')
            theme.shape.corners = sh.corners;
        else
            errors.push('shape.corners must be "round" or "cut"');
    }
    if (sh.cut !== undefined)
        theme.shape.cut = number(sh.cut, 0, 40, 'shape.cut') ?? 10;
    if (sh.cutSmall !== undefined)
        theme.shape.cutSmall = number(sh.cutSmall, 0, 40, 'shape.cutSmall') ?? 6;
    if (sh.cutCorners !== undefined) {
        const list = sh.cutCorners;
        if (Array.isArray(list) && list.length >= 1 && list.length <= 4 && list.every(c => CORNER_NAMES.includes(c)) && new Set(list).size === list.length)
            theme.shape.cutCorners = list.slice();
        else
            errors.push('shape.cutCorners must list some of "tl", "tr", "br", "bl"');
    }
    // St has no slanted edges: with cut corners, what the stylesheet draws is
    // square, and the glass (the shader) does the cutting.
    if (theme.shape.corners === 'cut') {
        theme.shape.radiusScale = 0;
        theme.shape.pillRadius = 0;
    }
    const ty = raw.type ?? {};
    if (ty.scale !== undefined)
        theme.type.scale = number(ty.scale, 0.7, 1.6, 'type.scale') ?? 1;
    if (ty.tracking !== undefined)
        theme.type.tracking = number(ty.tracking, -1, 6, 'type.tracking') ?? 0;
    if (ty.displayTracking !== undefined)
        theme.type.displayTracking = number(ty.displayTracking, -1, 8, 'type.displayTracking') ?? 0;
    // A stack of family names, the first that is installed wins: "A, B, monospace".
    // `display` is the one of headings (the bold rules).
    for (const key of ['family', 'display']) {
        if (ty[key] === undefined)
            continue;
        const names = text(ty[key], 200).split(',').map(n => n.trim()).filter(Boolean);
        if (!names.length || names.length > 8 || names.some(n => !/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,39}$/.test(n)))
            errors.push(`type.${key} must be family names separated by commas (letters, digits, spaces)`);
        else
            theme.type[key] = names.join(', ');
    }
    if (raw.motion?.speed !== undefined)
        theme.motion.speed = number(raw.motion.speed, 0.4, 2.5, 'motion.speed') ?? 1;

    // Terminal colours (kitty): every colour must parse, the 16 ANSI colours come
    // as a list of exactly 16.
    if (raw.terminal !== undefined) {
        const terminal = validateTerminal(raw.terminal, errors, warnings, number);
        if (terminal)
            theme.terminal = terminal;
    }

    // Layout profile, names of things, brand, extensions to pause.
    if (raw.profile !== undefined) {
        if (PROFILES.includes(raw.profile))
            theme.profile = raw.profile;
        else
            errors.push(`profile must be one of ${PROFILES.join(', ')}`);
    }
    if (raw.labels !== undefined) {
        const l = raw.labels;
        if (l === null || typeof l !== 'object' || Array.isArray(l) || Object.keys(l).length > 60 ||
            Object.entries(l).some(([k, v]) => !/^[a-z][a-zA-Z0-9-]{0,39}$/.test(k) || typeof v !== 'string'))
            errors.push('labels must map names (letters, digits, dashes) to text');
        else
            theme.labels = Object.fromEntries(Object.entries(l).map(([k, v]) => [k, text(v, 40)]));
    }
    if (raw.brand !== undefined) {
        const b = raw.brand;
        if (b === null || typeof b !== 'object' || Array.isArray(b)) {
            errors.push('brand must be an object');
        } else {
            for (const key of Object.keys(b)) {
                if (!['logo', 'name', 'subtitle'].includes(key))
                    warnings.push(`unknown brand setting "${key}" ignored`);
            }
            if (b.logo !== undefined) {
                const path = safeAssetPath(b.logo);
                if (path)
                    theme.brand.logo = path;
                else
                    errors.push('brand.logo must be a picture inside the theme folder (for example assets/brand/logo.svg)');
            }
            theme.brand.name = text(b.name, 40);
            theme.brand.subtitle = text(b.subtitle, 60);
        }
    }
    if (raw.widgets !== undefined) {
        const wd = raw.widgets;
        if (wd === null || typeof wd !== 'object' || Array.isArray(wd))
            errors.push('widgets must be an object');
        else if (wd.style !== undefined && !['glass', 'node'].includes(wd.style))
            errors.push('widgets.style must be "glass" or "node"');
        else if (wd.style !== undefined)
            theme.widgets.style = wd.style;
    }
    if (raw.icons !== undefined) {
        const given = raw.icons;
        if (given === null || typeof given !== 'object' || Array.isArray(given)) {
            errors.push('icons must be an object');
        } else {
            for (const [role, file] of Object.entries(given)) {
                const path = safeAssetPath(file);
                if (!ICON_ROLES.includes(role))
                    warnings.push(`unknown icon role "${role}" ignored`);
                else if (!path || !/\.(svg|png)$/i.test(path))
                    errors.push(`icons.${role} must be an svg or png inside the theme folder (for example assets/icons/files.svg)`);
                else
                    theme.icons[role] = path;
            }
        }
    }
    if (raw.settings !== undefined) {
        const given = raw.settings;
        if (given === null || typeof given !== 'object' || Array.isArray(given)) {
            errors.push('settings must be an object');
        } else {
            for (const [key, value] of Object.entries(given)) {
                const rule = THEME_SETTINGS[key];
                if (!rule)
                    errors.push(`settings.${key}: a theme may not set this (allowed: ${Object.keys(THEME_SETTINGS).join(', ')})`);
                else if (rule === 'boolean' ? typeof value !== 'boolean' : !rule.includes(value))
                    errors.push(`settings.${key} must be ${rule === 'boolean' ? 'true or false' : rule.join(', ')}`);
                else
                    theme.settings[key] = value;
            }
        }
    }
    if (raw.extensionsToPause !== undefined) {
        const list = raw.extensionsToPause;
        if (!Array.isArray(list) || list.length > 40 || list.some(u => typeof u !== 'string' || !UUID.test(u)))
            errors.push('extensionsToPause must list extension ids (name@author)');
        else
            theme.extensionsToPause = [...new Set(list)].filter(u => u !== SELF_UUID);
    }

    // Extra CSS: allowed, but only the safe kind.
    if (raw.css !== undefined) {
        if (typeof raw.css !== 'string') {
            errors.push('css must be text');
        } else if (raw.css.length > MAX_CSS) {
            errors.push(`css is longer than ${MAX_CSS} characters`);
        } else {
            const problem = unsafeCss(raw.css);
            if (problem)
                errors.push(`css: ${problem}`);
            else
                theme.css = raw.css;
        }
    }
    return {theme: errors.length ? null : theme, errors, warnings};
}

function structuredCloneSafe(value) {
    return JSON.parse(JSON.stringify(value));
}

// Why a piece of CSS cannot be accepted, or '' when it can. A theme comes from
// a file somebody else may have written: nothing in it may load anything from
// outside, run anything, or break out of the stylesheet.
export function unsafeCss(css) {
    if (/@import|@font-face|@namespace|@charset/i.test(css))
        return 'at-rules are not allowed';
    if (/url\s*\(/i.test(css))
        return 'url() is not allowed';
    if (/expression\s*\(|javascript:|<\s*\/?\s*script|<!--|-->/i.test(css))
        return 'script-like content is not allowed';
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(css))
        return 'control characters are not allowed';
    let depth = 0;
    for (const c of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
        if (c === '{')
            depth++;
        else if (c === '}')
            depth--;
        if (depth < 0 || depth > 1)
            return 'braces are not balanced (nesting is not allowed)';
    }
    return depth === 0 ? '' : 'braces are not balanced';
}

// ------------------------------------------------------------------ compiling

const GENERIC_FAMILIES = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy']);

// "Share Tech Mono, monospace" -> '"Share Tech Mono", monospace'.
export function formatFamily(stack) {
    return stack.split(',').map(n => n.trim()).filter(Boolean)
        .map(n => (GENERIC_FAMILIES.has(n) ? n : `"${n}"`)).join(', ');
}

const stripComments = css => css.replace(/\/\*[\s\S]*?\*\//g, '');

// The radii of a value: every "Npx" is scaled, capped, and the very large ones
// (pills) replaced when the theme says so.
function remapRadius(value, shape) {
    return value.replace(/(-?\d+(?:\.\d+)?)px/g, (_m, n) => {
        const px = Number(n);
        if (px === 0)
            return '0px';
        if (px >= 100 && shape.pillRadius > 0)
            return `${shape.pillRadius}px`;
        let out = Math.round(px * shape.radiusScale);
        if (shape.maxRadius > 0 && px < 100)
            out = Math.min(out, shape.maxRadius);
        return `${Math.max(out, px > 0 && shape.radiusScale > 0 ? 1 : 0)}px`;
    });
}

function remapFontSize(value, scale) {
    return value.replace(/(\d+(?:\.\d+)?)(pt|px)/g, (_m, n, unit) => `${Math.round(Number(n) * scale * 100) / 100}${unit}`);
}

// One declaration: its new value, or null when it stays as it is.
function transformDeclaration(prop, value, theme) {
    let out = value;
    if (theme.hasPalette) {
        out = out.replace(HEX_OR_RGBA, token => {
            const c = parseColor(token);
            if (!c)
                return token;
            const mapped = remapColor(c, theme.palette);
            // A colour the theme leaves alone keeps its own spelling.
            return mapped === c ? token : formatColor(mapped);
        });
    }
    if (prop === 'border-radius' || /^border-(top|bottom)-(left|right)-radius$/.test(prop))
        out = remapRadius(out, theme.shape);
    else if (prop === 'font-size' && theme.type.scale !== 1)
        out = remapFontSize(out, theme.type.scale);
    return out === value ? null : out;
}

// Compiles `baseCss` (GNOMAC's stylesheet) for a validated theme. Returns
// {css, stats}. Only the declarations the theme changes are written.
export function compileTheme(baseCss, theme) {
    const t = {
        ...theme,
        hasPalette: !!(theme.palette.accent && theme.palette.ink && theme.palette.surface && theme.palette.shade),
    };
    const typeChanges = !!(t.type.family || t.type.tracking || t.type.display);
    const rules = [];
    const stats = {rules: 0, changed: 0, declarations: 0};
    const body = stripComments(baseCss);
    for (const match of body.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        stats.rules++;
        const selector = match[1].trim().replace(/\s+/g, ' ');
        const out = [];
        let hasText = false;
        let bold = false;
        for (const declaration of match[2].split(';')) {
            const at = declaration.indexOf(':');
            if (at < 0)
                continue;
            const prop = declaration.slice(0, at).trim();
            const value = declaration.slice(at + 1).trim().replace(/\s*!important\s*$/, '');
            if (prop === 'font-size')
                hasText = true;
            if (prop === 'font-weight' && /bold|[6-9]00/.test(value))
                bold = true;
            const next = transformDeclaration(prop, value, t);
            if (next !== null)
                out.push(`${prop}: ${next}`);
        }
        if (typeChanges && hasText) {
            const heading = bold && t.type.display;
            const family = heading ? t.type.display : t.type.family;
            const tracking = heading ? t.type.displayTracking : t.type.tracking;
            if (family)
                out.push(`font-family: ${formatFamily(family)}`);
            if (tracking)
                out.push(`letter-spacing: ${tracking}px`);
        }
        if (out.length) {
            rules.push(`${selector} { ${out.join('; ')}; }`);
            stats.changed++;
            stats.declarations += out.length;
        }
    }
    let css = `/* GNOMAC theme "${t.id}" (${t.name}), compiled: do not edit. */\n${rules.join('\n')}\n`;
    if (t.css.trim())
        css += `\n/* ${t.id}: the theme's own rules */\n${t.css.trim()}\n`;
    return {css, stats};
}

// ------------------------------------------------------------------ terminal

const TERMINAL_COLORS = ['background', 'foreground', 'cursor', 'cursorText', 'selectionBackground', 'selectionForeground', 'url'];
const TERMINAL_GROUPS = {
    border: ['active', 'inactive'],
    tab: ['activeBackground', 'activeForeground', 'inactiveBackground', 'inactiveForeground', 'barBackground'],
};

function validateTerminal(raw, errors, warnings, number) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
        errors.push('terminal must be an object');
        return null;
    }
    const out = {};
    const known = new Set([...TERMINAL_COLORS, 'ansi', 'backgroundOpacity', ...Object.keys(TERMINAL_GROUPS)]);
    for (const key of Object.keys(raw)) {
        if (!known.has(key))
            warnings.push(`unknown terminal setting "${key}" ignored`);
    }
    const hex = (value, label) => {
        const c = parseColor(value);
        if (!c) {
            errors.push(`${label} is not a colour`);
            return null;
        }
        return c.a < 1 ? formatColor(c) : `#${[c.r, c.g, c.b].map(v => v.toString(16).padStart(2, '0')).join('')}`;
    };
    for (const key of TERMINAL_COLORS) {
        if (raw[key] !== undefined) {
            const v = hex(raw[key], `terminal.${key}`);
            if (v)
                out[key] = v;
        }
    }
    if (raw.ansi !== undefined) {
        if (!Array.isArray(raw.ansi) || raw.ansi.length !== 16) {
            errors.push('terminal.ansi must be a list of 16 colours (8 normal, 8 bright)');
        } else {
            const list = raw.ansi.map((c, i) => hex(c, `terminal.ansi[${i}]`));
            if (list.every(Boolean))
                out.ansi = list;
        }
    }
    for (const [group, keys] of Object.entries(TERMINAL_GROUPS)) {
        const given = raw[group];
        if (given === undefined)
            continue;
        if (given === null || typeof given !== 'object' || Array.isArray(given)) {
            errors.push(`terminal.${group} must be an object`);
            continue;
        }
        out[group] = {};
        for (const key of Object.keys(given)) {
            if (!keys.includes(key)) {
                warnings.push(`unknown terminal.${group} setting "${key}" ignored`);
                continue;
            }
            const v = hex(given[key], `terminal.${group}.${key}`);
            if (v)
                out[group][key] = v;
        }
    }
    if (raw.backgroundOpacity !== undefined) {
        const v = number(raw.backgroundOpacity, 0.2, 1, 'terminal.backgroundOpacity');
        if (v !== null)
            out.backgroundOpacity = v;
    }
    return out;
}

// The colours of a theme as a kitty configuration file ("" when it has none).
// kitty reads it through an `include` placed after the user's own colours, so
// it wins while a theme is on and is empty (the user's colours again) otherwise.
export function compileKitty(theme) {
    const t = theme?.terminal;
    if (!t)
        return '';
    const lines = [`# GNOMAC theme "${theme.id}" (${theme.name}): written by GNOMAC, do not edit.`];
    const put = (key, value) => {
        if (value !== undefined)
            lines.push(`${key} ${value}`);
    };
    put('foreground', t.foreground);
    put('background', t.background);
    put('cursor', t.cursor);
    put('cursor_text_color', t.cursorText);
    put('selection_foreground', t.selectionForeground);
    put('selection_background', t.selectionBackground);
    put('url_color', t.url);
    (t.ansi ?? []).forEach((color, i) => put(`color${i}`, color));
    put('active_border_color', t.border?.active);
    put('inactive_border_color', t.border?.inactive);
    put('active_tab_background', t.tab?.activeBackground);
    put('active_tab_foreground', t.tab?.activeForeground);
    put('inactive_tab_background', t.tab?.inactiveBackground);
    put('inactive_tab_foreground', t.tab?.inactiveForeground);
    put('tab_bar_background', t.tab?.barBackground);
    put('background_opacity', t.backgroundOpacity);
    return `${lines.join('\n')}\n`;
}

// A short, stable fingerprint of a compiled theme (a cache key, not a secret).
export function fingerprint(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
}

// What the shell needs besides CSS: the glass overrides, the shape, the motion
// speed, the profile and the palette (for what is drawn in code).
export function runtimeOf(theme) {
    const glass = {...theme.glass};
    if (glass.rimColor) {
        const c = glass.rimColor;
        glass.rimColor = [c.r / 255, c.g / 255, c.b / 255, c.a];
    }
    return {
        id: theme.id,
        glass,
        shape: {...theme.shape, cutCorners: [...theme.shape.cutCorners]},
        speed: theme.motion.speed,
        profile: theme.profile,
        palette: JSON.parse(JSON.stringify(theme.palette)),
        labels: {...theme.labels},
        brand: {...theme.brand},
        icons: {...theme.icons},
        widgets: {...theme.widgets},
        dir: null,
    };
}

// A corner radius (px) as the theme's shape makes it: the same rule as the CSS
// border radii, for what is drawn by the glass shader and not by the stylesheet.
export function shapedRadius(px, shape) {
    if (!shape || px <= 0)
        return px;
    // Cut corners: the size of the cut, smaller on small things.
    if (shape.corners === 'cut')
        return px <= 12 ? shape.cutSmall : shape.cut;
    if (px >= 100 && shape.pillRadius > 0)
        return shape.pillRadius;
    let out = Math.round(px * shape.radiusScale);
    if (shape.maxRadius > 0 && px < 100)
        out = Math.min(out, shape.maxRadius);
    return Math.max(out, shape.radiusScale > 0 ? 1 : 0);
}

// ------------------------------------------------------------------ importing

// Whether a folder (or an unpacked archive) may become a theme. `entries` lists
// everything in it: [{path ("assets/x.png"), size (bytes), kind ("file", "dir",
// "symlink" or "other")}]. Returns {errors, root, files, skipped}: `root` is
// the folder that holds theme.json ('' for the top, or the one folder an
// archive wraps everything in), `files` the paths to copy (relative to root),
// `skipped` what is left behind (macOS leftovers, hidden files).
export function checkThemeFiles(entries) {
    const errors = [];
    const skipped = [];
    const paths = entries.map(e => e.path);
    let root = '';
    if (!paths.includes('theme.json')) {
        const tops = new Set(paths.map(p => p.split('/')[0]).filter(top => top !== '__MACOSX' && !top.startsWith('.')));
        const [only] = tops;
        if (tops.size === 1 && paths.includes(`${only}/theme.json`))
            root = only;
        else
            return {errors: ['no theme.json at the top of the folder'], root: '', files: [], skipped};
    }
    const files = [];
    let bytes = 0;
    for (const entry of entries) {
        let path = entry.path;
        if (root) {
            if (path === root)
                continue;
            if (!path.startsWith(`${root}/`)) {
                skipped.push(path);
                continue;
            }
            path = path.slice(root.length + 1);
        }
        const parts = path.split('/');
        if (parts[0] === '__MACOSX' || parts.some(part => part.startsWith('.') && part !== '.' && part !== '..')) {
            if (entry.kind !== 'dir')
                skipped.push(entry.path);
            continue;
        }
        if (entry.kind === 'symlink' || entry.kind === 'other') {
            errors.push(`${entry.path}: links and special files are not allowed`);
            continue;
        }
        if (entry.kind === 'dir') {
            if (path.startsWith('/') || parts.some(part => !part || part === '..') || /[\\\u0000-\u001f]/.test(path))
                errors.push(`${entry.path}: this path leaves the theme folder`);
            continue;
        }
        if (path.startsWith('/') || parts.some(part => !part || part === '..' || part === '.') || /[\\\u0000-\u001f]/.test(path)) {
            errors.push(`${entry.path}: this path leaves the theme folder`);
            continue;
        }
        if (!safeAssetPath(path)) {
            errors.push(`${entry.path}: this kind of file has no place in a theme (pictures, fonts, sounds, styles and text only)`);
            continue;
        }
        bytes += entry.size;
        files.push(path);
    }
    if (files.length > MAX_IMPORT_FILES)
        errors.push(`more than ${MAX_IMPORT_FILES} files`);
    if (bytes > MAX_IMPORT_BYTES)
        errors.push(`more than ${MAX_IMPORT_BYTES / 1024 / 1024} MB`);
    return {errors, root, files, skipped};
}

// ------------------------------------------- extensions paused while a theme is on

// Which extensions to pause for a theme: those it names that are installed and
// on (never GNOMAC itself).
export function pausePlan(wanted, enabled, installed) {
    const on = new Set(enabled);
    const there = new Set(installed);
    return wanted.filter(uuid => uuid !== SELF_UUID && on.has(uuid) && there.has(uuid));
}

// Which ones to turn back on: what was paused, is still off and still installed
// (one the user removed or turned on meanwhile is left alone).
export function restorePlan(paused, enabled, installed) {
    const on = new Set(enabled);
    const there = new Set(installed);
    return paused.filter(uuid => !on.has(uuid) && there.has(uuid));
}
