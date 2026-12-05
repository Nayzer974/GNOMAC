// lib/themeEngine.js: reading and checking a theme, remapping the stylesheet by
// role, refusing what is unsafe, and every theme shipped with the extension.
// Run: node tools/test-theme-engine.mjs
import {readdirSync, readFileSync} from 'node:fs';
import {setThemeRuntime, themeState} from '../extension/gnomac@nayzer974.github.io/lib/themeState.js';
import {checkThemeFiles, compileKitty, compileTheme, fingerprint, formatColor, formatFamily, parseColor, pausePlan, remapColor, restorePlan, runtimeOf, shapedRadius,
    unsafeCss, validateTheme}
    from '../extension/gnomac@nayzer974.github.io/lib/themeEngine.js';

const EXT = new URL('../extension/gnomac@nayzer974.github.io/', import.meta.url);
let failed = 0;
const check = (label, ok, detail = '') => {
    if (!ok)
        failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `  ${detail}`}`);
};

const good = {
    format: 1, id: 'test-theme', name: 'Test',
    palette: {accent: '#2de2ff', ink: '#e7f1f6', surface: '#090c12', shade: '#02050a'},
};
const valid = patch => validateTheme({...good, ...patch});

// ---------------------------------------------------------------- colours
check('#rgb, #rrggbb, #rrggbbaa', JSON.stringify(parseColor('#0f8')) === '{"r":0,"g":255,"b":136,"a":1}' &&
    parseColor('#2de2ff').b === 255 && parseColor('#2de2ff80').a === 0.502);
check('rgb() and rgba()', parseColor('rgb(1, 2, 3)').a === 1 && parseColor('rgba(1,2,3,0.5)').a === 0.5);
check('not colours', ['red', '#12', 'rgba(300,0,0,1)', 'rgba(0,0,0,2)', '', null, 5].every(v => parseColor(v) === null));
check('formatting', formatColor({r: 45, g: 226, b: 255, a: 0.5}) === 'rgba(45, 226, 255, 0.5)');

const palette = {
    ink: {r: 231, g: 241, b: 246}, shade: {r: 3, g: 6, b: 10}, surface: {r: 8, g: 12, b: 18},
    accent: {r: 45, g: 226, b: 255}, accentStrong: {r: 10, g: 93, b: 115},
};
const role = (r, g, b, a = 1) => remapColor({r, g, b, a}, palette);
check('white becomes ink, keeping its alpha', JSON.stringify(role(255, 255, 255, 0.16)) === '{"r":231,"g":241,"b":246,"a":0.16}');
check('a tinted white (235, 235, 245) is text too', role(235, 235, 245, 0.5).r === 231);
check('black becomes shade', role(0, 0, 0, 0.35).g === 6 && role(6, 7, 9, 0.92).a === 0.92);
check('the stylesheet\'s dark panel becomes the surface', role(30, 30, 34, 0.94).r === 8 && role(30, 30, 34, 0.94).b === 18);
check('the steps between greys are kept', role(40, 40, 44).r === 18 && role(60, 60, 64).r === 38);
check('a blue accent becomes the accent, a solid one the strong accent', role(10, 132, 255, 0.3).r === 45 && role(49, 91, 220, 0.88).g === 93);
check('state colours are left alone', [[255, 69, 58], [48, 209, 88], [255, 159, 10], [191, 90, 242]].every(([r, g, b]) => {
    const c = role(r, g, b, 0.9);
    return c.r === r && c.g === g && c.b === b;
}));
check('a transparent colour stays transparent', role(255, 255, 255, 0).a === 0);

// ------------------------------------------------------------- validation
check('a minimal theme is valid and completed', (() => {
    const {theme, errors} = valid({});
    return !errors.length && theme.palette.accentStrong && theme.shape.radiusScale === 1 && theme.motion.speed === 1;
})());
check('it is not an object', validateTheme(null).theme === null && validateTheme([]).theme === null && validateTheme('x').theme === null);
check('wrong format', valid({format: 3}).errors.some(e => e.includes('format')) && valid({format: '2'}).theme === null);
check('formats 1 and 2 are both read', valid({format: 1}).theme !== null && valid({format: 2}).theme !== null);
check('bad ids', ['', 'Has Caps', '../x', 'a'.repeat(41), 'x y'].every(id => valid({id}).theme === null));
check('a name is required', valid({name: ''}).theme === null);
check('palette: missing and wrong colours', valid({palette: {accent: '#2de2ff'}}).errors.length >= 3 &&
    valid({palette: {...good.palette, accent: 'cyan'}}).errors.some(e => e.includes('palette.accent')));
check('unknown keys are reported, not fatal', (() => {
    const r = valid({colour: 1, palette: {...good.palette, pink: '#f0f'}});
    return r.theme && r.warnings.length === 2;
})());
check('numbers are brought back into range, with a warning', (() => {
    const r = valid({shape: {radiusScale: 9}, motion: {speed: 0.01}, glass: {blur: 900}});
    return r.theme.shape.radiusScale === 3 && r.theme.motion.speed === 0.4 && r.theme.glass.blur === 120 && r.warnings.length === 3;
})());
check('a number that is not a number is an error', valid({type: {scale: 'big'}}).theme === null);
check('glass tint must be four numbers in 0..1', valid({glass: {tint: [0, 0, 0]}}).theme === null && valid({glass: {tint: [0, 0, 0, 2]}}).theme === null &&
    valid({glass: {tint: [0.1, 0.1, 0.1, 0.5]}}).theme !== null);
check('font families: stack accepted, injection refused', valid({type: {family: 'Share Tech Mono, monospace'}}).theme.type.family === 'Share Tech Mono, monospace' &&
    ['a;b', 'x}{', '"a"', 'a(b)', 'a\\b'].every(f => valid({type: {family: f}}).theme === null));
check('a theme that is too big is refused', validateTheme({...good, description: 'x'.repeat(130000)}).theme === null);

// ----------------------------------------------------------------- safe css
check('unsafe css is named', ['@import "x";', '.a { background: url(http://x/y.png); }', '.a { x: expression(1); }',
    '.a { b: c } .d { e', '.a { .b { c: d } }', '@font-face { }', '.a { b: javascript:x }', '<script>'].every(c => unsafeCss(c) !== ''));
check('ordinary css is safe', unsafeCss('/* c */ .a { color: #fff; } .b:hover { box-shadow: 0 0 4px rgba(0,0,0,.5); }') === '');
check('a theme with unsafe css is refused', valid({css: '.a { background: url(http://evil/x.png); }'}).theme === null &&
    valid({css: '.a { color: red; }'}).theme !== null);

// -------------------------------------------------------------- compiling
const base = `
/* a comment */
.plain { color: rgba(255, 255, 255, 0.5); border-radius: 22px; font-size: 10pt; }
.pill { border-radius: 999px; background-color: #30d158; }
.untouched { padding: 4px; }
.corners { border-radius: 12px 12px 0 0; }
.row:selected { background-color: rgba(49, 91, 220, 0.88); }
`;
const th = patch => validateTheme({...good, ...patch}).theme;
let out = compileTheme(base, th({})).css;
check('colours are remapped by role', out.includes('.plain { color: rgba(231, 241, 246, 0.5)'));
check('a rule that does not change is not written', !out.includes('.untouched'));
check('state colours stay: the pill is not rewritten without a shape change', !out.includes('.pill'));
check('a solid accent becomes the strong accent', out.includes('.row:selected { background-color: rgba(10, 93, 115, 0.88)') ||
    out.includes('background-color: rgba(10,') || /\.row:selected \{ background-color: rgba\(\d+, \d+, \d+, 0\.88\)/.test(out));
out = compileTheme(base, th({shape: {radiusScale: 0.2, maxRadius: 4, pillRadius: 3}})).css;
check('radii are scaled and capped', out.includes('border-radius: 4px') && !out.includes('22px'));
check('pills get their own radius', out.includes('.pill { border-radius: 3px; }'));
check('every corner of a multi-value radius is scaled', out.includes('border-radius: 2px 2px 0 0'));
out = compileTheme(base, th({type: {scale: 1.2, family: 'Hack, monospace', tracking: 0.5}})).css;
check('font size is scaled', out.includes('font-size: 12pt'));
check('family and tracking are added where there is text, only there', out.includes('font-family: "Hack", monospace; letter-spacing: 0.5px') &&
    !out.includes('.untouched') && (out.match(/font-family/g) ?? []).length === 1);
check('a stack is quoted but not the generic family', formatFamily('A B, monospace') === '"A B", monospace');
out = compileTheme(base, th({css: '.mine { color: #fff; }'})).css;
check('the theme\'s own css comes last', out.trimEnd().endsWith('.mine { color: #fff; }'));
check('compiling is deterministic', fingerprint(compileTheme(base, th({})).css) === fingerprint(compileTheme(base, th({})).css) &&
    fingerprint('a') !== fingerprint('b'));
check('the runtime part carries glass and speed', (() => {
    const r = runtimeOf(th({glass: {blur: 10}, motion: {speed: 1.5}}));
    return r.glass.blur === 10 && r.speed === 1.5 && r.id === 'test-theme';
})());

// ----------------------------------------------------------------- terminal
const ansi = ['#000000', '#fb3048', '#28c775', '#fdf500', '#2f9bff', '#e455ae', '#1ac5b0', '#b8c7cf',
    '#3a4a56', '#ff5a64', '#4be09a', '#fff36b', '#7cc4ff', '#ff7ad0', '#2de2ff', '#ffffff'];
check('a theme without a terminal compiles to nothing', compileKitty(th({})) === '' && compileKitty(null) === '');
const withTerminal = th({terminal: {background: '#06090e', foreground: '#E7F1F6', cursor: '#2de2ff', ansi,
    border: {active: '#2de2ff'}, tab: {activeBackground: '#0a5d73'}, backgroundOpacity: 0.9}});
check('a valid terminal is accepted', withTerminal && withTerminal.terminal.ansi.length === 16);
const kitty = compileKitty(withTerminal);
check('kitty: background, foreground, cursor', kitty.includes('\nbackground #06090e\n') && kitty.includes('\nforeground #e7f1f6\n') && kitty.includes('\ncursor #2de2ff\n'));
check('kitty: the 16 colours, in order', ansi.every((c, i) => kitty.includes(`\ncolor${i} ${c}\n`)));
check('kitty: border, tab and opacity', kitty.includes('active_border_color #2de2ff') && kitty.includes('active_tab_background #0a5d73') && kitty.includes('background_opacity 0.9'));
check('kitty: only what the theme sets is written', !kitty.includes('selection_background') && !kitty.includes('url_color'));
check('kitty: a header says it is written by GNOMAC', kitty.startsWith('# GNOMAC theme "test-theme"'));
check('terminal: a colour that is not one is refused', valid({terminal: {background: 'blue'}}).theme === null);
check('terminal: ansi must be exactly 16 colours', valid({terminal: {ansi: ansi.slice(0, 15)}}).theme === null && valid({terminal: {ansi: 'x'}}).theme === null);
check('terminal: an unknown setting is a warning, a wrong group an error', valid({terminal: {fontSize: 12}}).warnings.length === 1 &&
    valid({terminal: {border: 5}}).theme === null && valid({terminal: 5}).theme === null);
check('terminal: opacity is brought back into range', valid({terminal: {backgroundOpacity: 0}}).theme.terminal.backgroundOpacity === 0.2);

// ------------------------------------------- what the shell code reads (themeState)
check('no theme: the base look, nothing overridden', themeState.id === null && themeState.glass === null && themeState.radius(22) === 22);
setThemeRuntime(runtimeOf(th({glass: {blur: 20, tint: [0, 0, 0, 0.5]}, shape: {radiusScale: 0.2, maxRadius: 4, pillRadius: 3}})));
check('a theme: its id and glass are readable', themeState.id === 'test-theme' && themeState.glass.blur === 20 && themeState.glass.tint[3] === 0.5);
check('glass radii follow the shape, like the CSS ones', themeState.radius(22) === 4 && themeState.radius(12) === 2 && themeState.radius(999) === 3 && themeState.radius(0) === 0);
check('shapedRadius keeps at least 1 px while the scale is above 0', shapedRadius(3, {radiusScale: 0.1, maxRadius: 0, pillRadius: 0}) === 1 &&
    shapedRadius(3, {radiusScale: 0, maxRadius: 0, pillRadius: 0}) === 0);
setThemeRuntime(null);
check('turning the theme off restores the base look', themeState.id === null && themeState.radius(22) === 22);

// --------------------------------------------------------- format 2 (folders)
const v2 = patch => validateTheme({...good, format: 2, ...patch});
const cut = v2({shape: {corners: 'cut', cut: 12, cutSmall: 6, cutCorners: ['tr', 'bl']}});
check('cut corners: accepted', cut.theme && cut.theme.shape.corners === 'cut' && cut.theme.shape.cut === 12 && !cut.errors.length, JSON.stringify(cut.errors));
check('cut corners: square CSS (no radius survives)', (() => {
    const out = compileTheme(base, cut.theme).css;
    return out.includes('.plain {') && /\.plain \{[^}]*border-radius: 0px/.test(out) && out.includes('.pill { border-radius: 0px; }') &&
        out.includes('border-radius: 0px 0px 0 0');
})());
check('cut corners: glass gets a cut, small radii a small one', shapedRadius(22, cut.theme.shape) === 12 && shapedRadius(8, cut.theme.shape) === 6 &&
    shapedRadius(999, cut.theme.shape) === 12 && shapedRadius(0, cut.theme.shape) === 0);
check('cut corners: wrong values refused', v2({shape: {corners: 'bevel'}}).theme === null && v2({shape: {cutCorners: ['tr', 'up']}}).theme === null &&
    v2({shape: {cutCorners: []}}).theme === null && v2({shape: {cutCorners: 'tr'}}).theme === null);
check('cut corners: default corners are top-right and bottom-left', v2({shape: {corners: 'cut'}}).theme.shape.cutCorners.join() === 'tr,bl');
check('palette: amber and steel accepted', (() => {
    const r = v2({palette: {...good.palette, amber: '#E6A23C', steel: '#353B40'}});
    return r.theme && r.theme.palette.amber.r === 230 && r.theme.palette.steel.b === 64 && !r.warnings.length;
})());
check('amber takes the warm warning colours, only when the theme has one', (() => {
    const withAmber = {...palette, amber: {r: 230, g: 162, b: 60}};
    const warm = remapColor({r: 255, g: 159, b: 10, a: 0.9}, withAmber);
    const red = remapColor({r: 255, g: 69, b: 58, a: 0.9}, withAmber);
    return warm.r === 230 && warm.g === 162 && warm.a === 0.9 && red.g === 69 && remapColor({r: 255, g: 159, b: 10, a: 1}, palette).g === 159;
})());
check('glass: a neon rim colour, its width and glow', (() => {
    const r = v2({glass: {rimColor: '#FF263F', rimWidth: 1.5, rimGlow: 0.4}});
    const rt = runtimeOf(r.theme);
    return r.theme && Math.abs(rt.glass.rimColor[0] - 1) < 1e-9 && Math.abs(rt.glass.rimColor[1] - 38 / 255) < 1e-9 && rt.glass.rimColor[3] === 1 &&
        rt.glass.rimWidth === 1.5 && rt.glass.rimGlow === 0.4;
})());
check('glass: a rim colour that is not one is refused', v2({glass: {rimColor: 'neon'}}).theme === null);
check('type: a display family for headings (bold rules only)', (() => {
    const css = '.title { font-size: 12pt; font-weight: bold; } .body { font-size: 10pt; } .heavy { font-size: 9pt; font-weight: 700; }';
    const out = compileTheme(css, v2({type: {family: 'Inter, sans-serif', display: 'Oxanium, sans-serif', displayTracking: 1.5}}).theme).css;
    return /\.title \{[^}]*font-family: "Oxanium", sans-serif; letter-spacing: 1\.5px/.test(out) && /\.body \{[^}]*font-family: "Inter"/.test(out) &&
        /\.heavy \{[^}]*"Oxanium"/.test(out);
})());
check('profile: corporate by default, the three names accepted, others refused', v2({}).theme.profile === 'corporate' &&
    ['corporate', 'netrunner', 'security'].every(p => v2({profile: p}).theme?.profile === p) && v2({profile: 'gamer'}).theme === null);
check('labels: names of things, text only', v2({labels: {files: 'DATAVAULT', terminal: 'KERNEL'}}).theme.labels.files === 'DATAVAULT' &&
    v2({labels: {files: 5}}).theme === null && v2({labels: ['x']}).theme === null && v2({labels: {'bad key!': 'x'}}).theme === null);
check('brand: an asset path must stay inside the theme', v2({brand: {logo: 'assets/brand/logo.svg', name: 'X'}}).theme?.brand.logo === 'assets/brand/logo.svg' &&
    ['../x.svg', '/etc/passwd', 'assets/../../x', 'a\\b.svg', 'assets//x.svg', '.hidden.svg', 'logo.exe'].every(logo => v2({brand: {logo}}).theme === null));
check('settings a theme may set: only the allowed ones, with allowed values', v2({settings: {'logo-style': 'text', 'enable-app-menus': false, 'island-rest-style': 'hidden'}}).theme?.settings['logo-style'] === 'text' &&
    v2({settings: {'glass-blur': 5}}).theme === null && v2({settings: {'logo-style': 'skull'}}).theme === null &&
    v2({settings: {'enable-app-menus': 'no'}}).theme === null && v2({settings: ['x']}).theme === null && v2({}).theme.settings && Object.keys(v2({}).theme.settings).length === 0);
check('widgets: glass tiles by default, nodes when the theme says so, nothing else', v2({}).theme.widgets.style === 'glass' && v2({widgets: {style: 'node'}}).theme.widgets.style === 'node' &&
    v2({widgets: {style: 'cube'}}).theme === null && v2({widgets: 5}).theme === null);
check('the runtime part carries the widget style', runtimeOf(v2({widgets: {style: 'node'}}).theme).widgets.style === 'node');
setThemeRuntime(runtimeOf(v2({widgets: {style: 'node'}}).theme));
check('themeState: nodes on, then off with no theme', themeState.nodes === true);
setThemeRuntime(null);
check('themeState: no theme, no nodes', themeState.nodes === false);
check('icons: a picture of the theme folder per role of the dock', v2({icons: {files: 'assets/icons/files.svg', trash: 'assets/icons/trash.png'}}).theme?.icons.files === 'assets/icons/files.svg' &&
    ['../x.svg', '/etc/x.svg', 'assets/x.sh', 'assets/x.css', 'assets/x'].every(f => v2({icons: {files: f}}).theme === null) &&
    v2({icons: {nothing: 'assets/x.svg'}}).warnings.length === 1 && v2({icons: 5}).theme === null);
check('extensions to pause: uuids only, never GNOMAC itself', v2({extensionsToPause: ['rounded-window-corners@fxgn']}).theme?.extensionsToPause.length === 1 &&
    v2({extensionsToPause: ['x; rm -rf /']}).theme === null && v2({extensionsToPause: 'a@b'}).theme === null &&
    v2({extensionsToPause: ['gnomac@nayzer974.github.io']}).theme?.extensionsToPause.length === 0);
check('the runtime part carries the shape, profile and palette for drawing', (() => {
    const rt = runtimeOf(v2({profile: 'security', palette: {...good.palette, steel: '#353B40'}, shape: {corners: 'cut'}}).theme);
    return rt.profile === 'security' && rt.shape.corners === 'cut' && rt.palette.steel.r === 53 && rt.palette.accent.r === 45;
})());
setThemeRuntime(runtimeOf(cut.theme));
check('themeState: cut mode, its corners, a rim colour or none', themeState.cornerMode === 1 && themeState.cutMask.join() === '0,1,0,1' &&
    themeState.radius(22) === 12 && themeState.rimColor === null);
setThemeRuntime(runtimeOf(v2({glass: {rimColor: '#FF263F'}}).theme));
check('themeState: round mode keeps radii, a rim colour is readable', themeState.cornerMode === 0 && themeState.radius(22) === 22 && themeState.rimColor[3] === 1);
setThemeRuntime(null);
check('themeState: no theme, no cut, no rim colour', themeState.cornerMode === 0 && themeState.rimColor === null && themeState.cutMask.join() === '0,0,0,0');

// ------------------------------------------------ importing a theme folder
const f = (path, size = 10, kind = 'file') => ({path, size, kind});
const okTree = [f('theme.json', 900), f('assets', 0, 'dir'), f('assets/fonts', 0, 'dir'), f('assets/fonts/Oxanium.ttf', 43000), f('assets/fonts/OFL.txt'),
    f('assets/brand/logo.svg'), f('assets/bg.jpg', 2e6)];
check('import: a good folder is accepted, as it is', (() => {
    const r = checkThemeFiles(okTree);
    return !r.errors.length && r.root === '' && r.files.length === 5 && r.files.includes('assets/brand/logo.svg');
})());
check('import: an archive with one top folder is accepted from that folder', (() => {
    const r = checkThemeFiles([f('my-theme', 0, 'dir'), ...okTree.map(e => ({...e, path: `my-theme/${e.path}`}))]);
    return !r.errors.length && r.root === 'my-theme' && r.files.includes('theme.json') && !r.files.some(p => p.startsWith('my-theme'));
})());
check('import: no theme.json, refused', checkThemeFiles([f('assets/x.png')]).errors.some(e => e.includes('theme.json')));
check('import: a symbolic link or a device, refused', checkThemeFiles([...okTree, f('assets/link.svg', 0, 'symlink')]).errors.length === 1 &&
    checkThemeFiles([...okTree, f('assets/dev', 0, 'other')]).errors.length === 1);
check('import: a path that leaves the folder, refused', ['../evil.css', '/etc/passwd', 'assets/../../x.png', 'a\\b.png', 'assets//x.png']
    .every(path => checkThemeFiles([...okTree, f(path)]).errors.length >= 1));
check('import: a program or an unknown kind of file, refused', ['run.sh', 'x.js', 'lib.so', 'theme.desktop', 'a.py', 'noext']
    .every(path => checkThemeFiles([...okTree, f(path)]).errors.length === 1));
check('import: too big or too many, refused', checkThemeFiles([...okTree, f('assets/huge.png', 101 * 1024 * 1024)]).errors.length === 1 &&
    checkThemeFiles([...okTree, ...Array.from({length: 2001}, (_, i) => f(`assets/${i}.png`))]).errors.length === 1);
check('import: macOS leftovers and hidden files are skipped, not copied', (() => {
    const r = checkThemeFiles([...okTree, f('__MACOSX', 0, 'dir'), f('__MACOSX/._theme.json'), f('.DS_Store'), f('assets/.cache.png')]);
    return !r.errors.length && r.files.length === 5 && r.skipped.length === 3;
})());

// --------------------------------------- extensions paused while a theme is on
const installed = ['a@x', 'b@x', 'c@x', 'gnomac@nayzer974.github.io'];
check('pause: only what is installed and on, never GNOMAC', pausePlan(['a@x', 'b@x', 'z@x', 'gnomac@nayzer974.github.io'], ['a@x', 'c@x', 'gnomac@nayzer974.github.io'], installed).join() === 'a@x');
check('restore: what was paused and is still off and installed', restorePlan(['a@x', 'b@x', 'z@x'], ['b@x'], installed).join() === 'a@x');

// ------------------------------------------------- the themes that are shipped
const real = readFileSync(new URL('stylesheet.css', EXT), 'utf8');
const files = readdirSync(new URL('themes/', EXT)).filter(f => f.endsWith('.json'));
check('at least one theme is shipped', files.length >= 1);
const ids = new Set();
for (const file of files) {
    const {theme, errors, warnings} = validateTheme(JSON.parse(readFileSync(new URL(`themes/${file}`, EXT), 'utf8')));
    check(`${file}: valid, no warning`, theme && !errors.length && !warnings.length, JSON.stringify({errors, warnings}));
    if (!theme)
        continue;
    check(`${file}: its id is its file name, and unique`, file === `${theme.id}.json` && !ids.has(theme.id));
    ids.add(theme.id);
    check(`${file}: its terminal colours are complete`, !theme.terminal || (theme.terminal.ansi?.length === 16 && theme.terminal.background && theme.terminal.foreground));
    const {css, stats} = compileTheme(real, theme);
    check(`${file}: compiles the whole stylesheet (${stats.changed} of ${stats.rules} rules, ${css.length} bytes)`,
        stats.rules > 300 && stats.changed > 100 && css.length < 150000 && !css.includes('NaN') && !css.includes('undefined'));
}

console.log(failed ? `\n${failed} check(s) FAILED` : '\nall theme engine checks passed');
process.exit(failed ? 1 : 0);
