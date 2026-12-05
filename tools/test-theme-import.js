// Checks lib/themeLibrary.js with real files: listing theme folders, importing
// a folder or an archive (and refusing a bad one before anything is copied),
// exporting and importing back, removing. It runs under gjs in a throw-away
// config folder (never ~/.config):
//
//   gjs -m tools/test-theme-import.js
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {exportTheme, importTheme, listThemes, removeTheme, themeAsset, userThemesDir}
    from '../extension/gnomac@nayzer974.github.io/lib/themeLibrary.js';

const scratch = GLib.Dir.make_tmp('gnomac-theme-test-XXXXXX');
GLib.setenv('XDG_CONFIG_HOME', GLib.build_filenamev([scratch, 'config']), true);

let failed = 0;
const check = (label, ok, detail = '') => {
    if (!ok)
        failed++;
    print(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `  ${detail}`}`);
};
const path = (...parts) => GLib.build_filenamev([scratch, ...parts]);
const write = (file, text) => {
    GLib.mkdir_with_parents(GLib.path_get_dirname(file), 0o755);
    GLib.file_set_contents(file, text);
};
const exists = file => GLib.file_test(file, GLib.FileTest.EXISTS);
const sh = argv => {
    const [, , , status] = GLib.spawn_sync(null, argv, null, GLib.SpawnFlags.SEARCH_PATH, null);
    return status === 0;
};

if (!userThemesDir().startsWith(scratch)) {
    print(`FAIL the test would touch the real config folder: ${userThemesDir()}`);
    imports.system.exit(1);
}

const theme = (id, extra = {}) => JSON.stringify({
    format: 2, id, name: `Theme ${id}`,
    palette: {accent: '#ff263f', ink: '#e7e8e9', surface: '#101316', shade: '#070809'},
    shape: {corners: 'cut'}, brand: {logo: 'assets/brand/logo.svg'}, ...extra,
});

// A good theme folder, with a hidden file and a macOS leftover.
const good = path('src', 'good');
write(GLib.build_filenamev([good, 'theme.json']), theme('good-one'));
write(GLib.build_filenamev([good, 'assets', 'brand', 'logo.svg']), '<svg xmlns="http://www.w3.org/2000/svg"/>');
write(GLib.build_filenamev([good, 'assets', 'fonts', 'OFL.txt']), 'licence');
write(GLib.build_filenamev([good, '.DS_Store']), 'x');

const main = new GLib.MainLoop(null, false);
(async () => {
    let r = await importTheme(good);
    const target = GLib.build_filenamev([userThemesDir(), 'good-one']);
    check('a good folder is imported', r.status === 'ok' && r.id === 'good-one' && exists(GLib.build_filenamev([target, 'theme.json'])) &&
        exists(GLib.build_filenamev([target, 'assets', 'brand', 'logo.svg'])), JSON.stringify(r));
    check('hidden files are left behind', !exists(GLib.build_filenamev([target, '.DS_Store'])) && r.skipped.length === 1);
    let entry = listThemes(path('no-extension')).find(e => e.id === 'good-one');
    check('a theme folder is listed, usable, with its folder', entry?.theme && entry.dir === target && entry.source === 'yours');
    check('its files are found, a missing one is not', themeAsset(entry, 'assets/brand/logo.svg')?.endsWith('logo.svg') &&
        themeAsset(entry, 'assets/none.svg') === null && themeAsset({dir: null}, 'x.svg') === null);

    r = await importTheme(good);
    check('importing it again asks before replacing', r.status === 'exists' && r.id === 'good-one');
    write(GLib.build_filenamev([good, 'theme.json']), theme('good-one', {name: 'Replaced'}));
    r = await importTheme(good, {replace: true});
    entry = listThemes(path('no-extension')).find(e => e.id === 'good-one');
    check('…and replaces it when asked', r.status === 'ok' && entry?.name === 'Replaced' && !exists(path('config', 'gnomac', 'themes', '.good-one.importing')));

    // Export, remove, import the archive back.
    const archive = path('good-one.tar.gz');
    await exportTheme(entry, archive);
    check('a theme exports to an archive', exists(archive));
    removeTheme(entry);
    check('a theme of yours can be removed', !exists(target) && !listThemes(path('no-extension')).some(e => e.id === 'good-one'));
    r = await importTheme(archive);
    check('the archive imports back, files and all', r.status === 'ok' && exists(GLib.build_filenamev([target, 'assets', 'brand', 'logo.svg'])), JSON.stringify(r));

    // A single-file theme exports as a folder too.
    write(path('config', 'gnomac', 'themes', 'single.json'), theme('single', {brand: {}}));
    entry = listThemes(path('no-extension')).find(e => e.id === 'single');
    const archive2 = path('single.tar.gz');
    await exportTheme(entry, archive2);
    removeTheme(entry);
    r = await importTheme(archive2);
    check('a single-file theme exports as <id>/theme.json', r.status === 'ok' && exists(path('config', 'gnomac', 'themes', 'single', 'theme.json')), JSON.stringify(r));

    // Refused: a link inside, nothing copied.
    const linked = path('src', 'linked');
    write(GLib.build_filenamev([linked, 'theme.json']), theme('linked'));
    GLib.mkdir_with_parents(GLib.build_filenamev([linked, 'assets']), 0o755);
    Gio.File.new_for_path(GLib.build_filenamev([linked, 'assets', 'steal.svg'])).make_symbolic_link('/etc/passwd', null);
    r = await importTheme(linked);
    check('a folder with a link is refused, nothing copied', r.status === 'error' && !exists(path('config', 'gnomac', 'themes', 'linked')), JSON.stringify(r));
    const linkedArchive = path('linked.tar.gz');
    sh(['bsdtar', '-czf', linkedArchive, '-C', path('src'), 'linked']);
    r = await importTheme(linkedArchive);
    check('an archive with a link is refused, nothing copied', r.status === 'error' && !exists(path('config', 'gnomac', 'themes', 'linked')), JSON.stringify(r));

    // Refused: a program inside.
    const program = path('src', 'program');
    write(GLib.build_filenamev([program, 'theme.json']), theme('program'));
    write(GLib.build_filenamev([program, 'install.sh']), 'rm -rf ~');
    r = await importTheme(program);
    check('a folder with a program is refused', r.status === 'error' && r.errors.some(e => e.includes('install.sh')));

    // Refused: an archive whose member climbs out.
    const climb = path('src', 'climb');
    write(GLib.build_filenamev([climb, 'theme.json']), theme('climb'));
    write(GLib.build_filenamev([climb, 'evil.css']), '.a { color: red; }');
    const climbArchive = path('climb.tar');
    sh(['bsdtar', '-cf', climbArchive, '-P', '-C', climb, '-s', ',^evil.css$,../../evil.css,', 'theme.json', 'evil.css']);
    r = await importTheme(climbArchive);
    check('an archive member that climbs out never lands outside', !exists(path('evil.css')) && !exists(path('config', 'evil.css')) &&
        !exists(GLib.build_filenamev([userThemesDir(), 'evil.css'])), JSON.stringify(r));

    // Refused: not a theme, not an archive.
    write(path('src', 'empty', 'readme.txt'), 'x');
    r = await importTheme(path('src', 'empty'));
    check('a folder without theme.json is refused', r.status === 'error' && r.errors.some(e => e.includes('theme.json')));
    write(path('src', 'bad.json'), theme('Bad Id'));
    write(path('src', 'badtheme', 'theme.json'), theme('Bad Id'));
    r = await importTheme(path('src', 'badtheme'));
    check('an invalid theme.json is refused', r.status === 'error' && r.errors.some(e => e.includes('id')));
    write(path('src', 'notarchive.tar.gz'), 'this is not an archive');
    r = await importTheme(path('src', 'notarchive.tar.gz'));
    check('a file that is not an archive is refused', r.status === 'error');
    check('a shipped theme cannot be removed', (() => {
        try {
            removeTheme({source: 'shipped', file: '/nonexistent'});
            return false;
        } catch {
            return true;
        }
    })());
})().catch(e => {
    failed++;
    print(`FAIL ${e.message}\n${e.stack}`);
}).finally(() => {
    sh(['rm', '-rf', scratch]);
    print(failed ? `\n${failed} check(s) FAILED` : '\nall theme import checks passed');
    main.quit();
});
main.run();
imports.system.exit(failed ? 1 : 0);
