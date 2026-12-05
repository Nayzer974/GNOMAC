// What a theme does to GNOMAC's stylesheet, and what it leaves alone: for every
// colour of the stylesheet, the role it plays and what the theme makes of it.
// Use it while writing a theme to see which colours are not themed yet.
//
//     node tools/audit-theme.mjs                              the shipped example theme
//     node tools/audit-theme.mjs path/to/my-theme.json        yours
import {readFileSync} from 'node:fs';
import {compileTheme, formatColor, parseColor, remapColor, toHsl, validateTheme} from '../extension/gnomac@nayzer974.github.io/lib/themeEngine.js';

const EXT = new URL('../extension/gnomac@nayzer974.github.io/', import.meta.url);
const file = process.argv[2] ?? new URL('themes/example-hud.json', EXT);
const {theme, errors, warnings} = validateTheme(JSON.parse(readFileSync(file, 'utf8')));
if (!theme) {
    console.error(`unusable theme: ${errors.join('; ')}`);
    process.exit(1);
}
for (const w of warnings)
    console.log(`warning: ${w}`);

const css = readFileSync(new URL('stylesheet.css', EXT), 'utf8');
const body = css.replace(/\/\*[\s\S]*?\*\//g, '');
const counts = new Map();
for (const m of body.matchAll(/#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\([^)]*\)/g))
    counts.set(m[0], (counts.get(m[0]) ?? 0) + 1);

const roles = {};
const kept = [];
for (const [token, uses] of counts) {
    const c = parseColor(token);
    if (!c)
        continue;
    const out = remapColor(c, theme.palette);
    const {s, l} = toHsl(c);
    let role = 'kept';
    if (out !== c) {
        if (l >= 0.9 && s < 0.45)
            role = 'ink';
        else if (l <= 0.1 && s < 0.5)
            role = 'shade';
        else if (s < 0.18)
            role = l <= 0.36 ? 'surface' : 'surface+ink blend';
        else
            role = c.a >= 0.6 ? 'accentStrong' : 'accent';
    } else {
        kept.push(`${token} (${uses}x)`);
    }
    roles[role] = (roles[role] ?? 0) + uses;
}
const {css: compiled, stats} = compileTheme(css, theme);
console.log(`theme "${theme.id}": ${stats.changed} of ${stats.rules} rules rewritten, ${compiled.length} bytes`);
console.log('colour uses by role:', roles);
console.log(`left alone (state colours and the colour chips): ${kept.length}`);
for (const k of kept)
    console.log(`  ${k}`);
console.log(`palette: ${Object.entries(theme.palette).map(([k, v]) => `${k} ${formatColor(v)}`).join(', ')}`);
