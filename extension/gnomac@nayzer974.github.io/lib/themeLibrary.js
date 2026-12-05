// The complete themes that can be chosen: the ones shipped with the extension
// (themes/*.json) and the user's own in ~/.config/gnomac/themes/: a single
// <id>.json, or a FOLDER <id>/ holding theme.json and its files (assets/:
// logo, pictures, fonts…). A theme of yours with the same id as a shipped one
// replaces it. Also importing (a folder or an archive, checked before anything
// is copied), exporting (an archive) and removing a theme of yours.
// lib/themeEngine.js decides what a theme is, modules/themeCustom.js applies
// it. It needs only GLib and Gio, so the preferences window uses it too.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {MAX_IMPORT_BYTES, MAX_IMPORT_FILES, MAX_THEME, checkThemeFiles, validateTheme} from './themeEngine.js';

export const userThemesDir = () => GLib.build_filenamev([GLib.get_user_config_dir(), 'gnomac', 'themes']);
// Where the fonts of a theme folder are made available to the session.
export const themeFontsDir = id => GLib.build_filenamev([GLib.get_user_data_dir(), 'fonts', 'gnomac', id]);
const shippedThemesDir = extensionPath => GLib.build_filenamev([extensionPath, 'themes']);

function readTheme(path) {
    try {
        const [ok, bytes] = GLib.file_get_contents(path);
        if (!ok || bytes.length > MAX_THEME * 4)
            return {errors: ['the file is empty or too big'], warnings: [], theme: null};
        return validateTheme(JSON.parse(new TextDecoder().decode(bytes)));
    } catch (e) {
        return {errors: [`cannot be read: ${e.message}`], warnings: [], theme: null};
    }
}

// The themes of a folder: [{name, file, dir}], `dir` set for a theme folder.
function themeFiles(dir) {
    const found = [];
    try {
        const enumerator = GLib.Dir.open(dir, 0);
        let name;
        while ((name = enumerator.read_name()) !== null) {
            if (name.startsWith('.'))
                continue;
            const path = GLib.build_filenamev([dir, name]);
            if (name.endsWith('.json') && GLib.file_test(path, GLib.FileTest.IS_REGULAR)) {
                found.push({name, file: path, dir: null});
            } else if (GLib.file_test(path, GLib.FileTest.IS_DIR) && !GLib.file_test(path, GLib.FileTest.IS_SYMLINK)) {
                const file = GLib.build_filenamev([path, 'theme.json']);
                if (GLib.file_test(file, GLib.FileTest.IS_REGULAR))
                    found.push({name, file, dir: path});
            }
        }
    } catch {
        // No such folder: nothing there.
    }
    return found.sort((a, b) => a.name.localeCompare(b.name));
}

// Every theme found, valid or not: [{id, name, author, description, source,
// file, dir, theme, errors, warnings}]. `theme` is null when the file is
// unusable (the preferences then show why); `dir` is the folder of a theme
// folder (null for a single file). Sorted by name.
export function listThemes(extensionPath) {
    const byId = new Map();
    for (const [source, dir] of [['shipped', shippedThemesDir(extensionPath)], ['yours', userThemesDir()]]) {
        for (const found of themeFiles(dir)) {
            const {theme, errors, warnings} = readTheme(found.file);
            const id = theme?.id ?? found.name.replace(/\.json$/, '');
            byId.set(id, {
                id, source, file: found.file, dir: found.dir, theme, errors, warnings,
                name: theme?.name ?? id, author: theme?.author ?? '', description: theme?.description ?? '',
            });
        }
    }
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// The full path of a file a theme folder carries ("assets/brand/logo.svg"), or
// null when the theme is a single file or the file is not there.
export function themeAsset(entry, relative) {
    if (!entry?.dir || !relative)
        return null;
    const path = GLib.build_filenamev([entry.dir, ...relative.split('/')]);
    return GLib.file_test(path, GLib.FileTest.IS_REGULAR) && !GLib.file_test(path, GLib.FileTest.IS_SYMLINK) ? path : null;
}

// ------------------------------------------------------------ files and programs

// Runs a program (no shell), resolves {ok, out, err}.
function run(argv) {
    return new Promise((resolve, reject) => {
        let proc;
        try {
            proc = Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
        } catch (e) {
            reject(e);
            return;
        }
        proc.communicate_utf8_async(null, null, (p, result) => {
            try {
                const [, out, err] = p.communicate_utf8_finish(result);
                resolve({ok: p.get_successful(), out: out ?? '', err: err ?? ''});
            } catch (e) {
                reject(e);
            }
        });
    });
}

// Everything under a folder, without following links: [{path, size, kind}]
// as checkThemeFiles() wants it.
function walk(root) {
    const entries = [];
    const attributes = 'standard::name,standard::type,standard::size,standard::is-symlink';
    const visit = (dir, relative) => {
        const enumerator = Gio.File.new_for_path(dir).enumerate_children(attributes, Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
        let info;
        while ((info = enumerator.next_file(null)) !== null) {
            const name = info.get_name();
            const path = relative ? `${relative}/${name}` : name;
            const type = info.get_file_type();
            let kind = 'other';
            if (info.get_is_symlink() || type === Gio.FileType.SYMBOLIC_LINK)
                kind = 'symlink';
            else if (type === Gio.FileType.DIRECTORY)
                kind = 'dir';
            else if (type === Gio.FileType.REGULAR)
                kind = 'file';
            entries.push({path, size: kind === 'file' ? info.get_size() : 0, kind});
            // A folder too deep or too full is refused by the count anyway.
            if (kind === 'dir' && entries.length <= MAX_IMPORT_FILES * 2)
                visit(GLib.build_filenamev([dir, name]), path);
        }
        enumerator.close(null);
    };
    visit(root, '');
    return entries;
}

function removeTree(path) {
    const file = Gio.File.new_for_path(path);
    const info = file.query_info('standard::type,standard::is-symlink', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
    if (info.get_file_type() === Gio.FileType.DIRECTORY && !info.get_is_symlink()) {
        const enumerator = file.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
        let child;
        while ((child = enumerator.next_file(null)) !== null)
            removeTree(GLib.build_filenamev([path, child.get_name()]));
        enumerator.close(null);
    }
    file.delete(null);
}

// What an archive would unpack to, without unpacking it: refused before any
// byte is written when it is too big or holds too many files.
async function checkArchiveSize(archive) {
    const {ok, out, err} = await run(['bsdtar', '-tvf', archive]);
    if (!ok)
        return [`the archive cannot be read: ${err.trim().split('\n')[0] || 'bsdtar failed'}`];
    const lines = out.split('\n').filter(Boolean);
    if (lines.length > MAX_IMPORT_FILES)
        return [`more than ${MAX_IMPORT_FILES} files`];
    // "-rw-r--r--  0 user group  43536 Nov  2 14:24 path": the fifth field.
    const bytes = lines.reduce((sum, line) => sum + (Number(line.trim().split(/\s+/)[4]) || 0), 0);
    return bytes > MAX_IMPORT_BYTES ? [`more than ${MAX_IMPORT_BYTES / 1024 / 1024} MB once unpacked`] : [];
}

// Imports a theme from a folder or an archive (.tar.gz, .tar.xz, .zip,
// .gnomac-theme) into ~/.config/gnomac/themes/<id>/. Nothing is copied unless
// every file passes checkThemeFiles() and theme.json is a valid theme.
// Resolves {status: 'ok', id, name, warnings, skipped}, {status: 'exists', id,
// name} (call again with replace: true), or {status: 'error', errors}.
export async function importTheme(source, {replace = false} = {}) {
    let unpacked = null;
    try {
        let root = source;
        if (!GLib.file_test(source, GLib.FileTest.IS_DIR)) {
            const errors = await checkArchiveSize(source);
            if (errors.length)
                return {status: 'error', errors};
            unpacked = GLib.Dir.make_tmp('gnomac-import-XXXXXX');
            // bsdtar refuses absolute paths and ".." by itself; links are
            // refused below, before anything reaches the themes folder.
            const {ok, err} = await run(['bsdtar', '-xf', source, '-C', unpacked, '--no-same-owner', '--no-same-permissions']);
            if (!ok)
                return {status: 'error', errors: [`the archive cannot be unpacked: ${err.trim().split('\n')[0]}`]};
            root = unpacked;
        }
        const check = checkThemeFiles(walk(root));
        if (check.errors.length)
            return {status: 'error', errors: check.errors};
        const base = check.root ? GLib.build_filenamev([root, check.root]) : root;
        const {theme, errors, warnings} = readTheme(GLib.build_filenamev([base, 'theme.json']));
        if (!theme)
            return {status: 'error', errors};
        const themes = userThemesDir();
        const target = GLib.build_filenamev([themes, theme.id]);
        const single = GLib.build_filenamev([themes, `${theme.id}.json`]);
        const exists = GLib.file_test(target, GLib.FileTest.EXISTS) || GLib.file_test(single, GLib.FileTest.EXISTS);
        if (exists && !replace)
            return {status: 'exists', id: theme.id, name: theme.name};
        // Copied next to its place first, then put in place in one step.
        GLib.mkdir_with_parents(themes, 0o755);
        const staging = GLib.build_filenamev([themes, `.${theme.id}.importing`]);
        if (GLib.file_test(staging, GLib.FileTest.EXISTS))
            removeTree(staging);
        for (const relative of check.files) {
            const to = GLib.build_filenamev([staging, ...relative.split('/')]);
            GLib.mkdir_with_parents(GLib.path_get_dirname(to), 0o755);
            Gio.File.new_for_path(GLib.build_filenamev([base, ...relative.split('/')]))
                .copy(Gio.File.new_for_path(to), Gio.FileCopyFlags.NOFOLLOW_SYMLINKS, null, null);
        }
        if (GLib.file_test(target, GLib.FileTest.EXISTS))
            removeTree(target);
        if (GLib.file_test(single, GLib.FileTest.EXISTS))
            removeTree(single);
        Gio.File.new_for_path(staging).move(Gio.File.new_for_path(target), Gio.FileCopyFlags.NONE, null, null);
        return {status: 'ok', id: theme.id, name: theme.name, warnings, skipped: check.skipped};
    } catch (e) {
        return {status: 'error', errors: [e.message]};
    } finally {
        if (unpacked) {
            try {
                removeTree(unpacked);
            } catch {}
        }
    }
}

// Writes a theme as an archive (.tar.gz) holding one folder <id>/ with
// theme.json and its files: what importTheme() reads back.
export async function exportTheme(entry, destination) {
    const argv = entry.dir
        ? ['bsdtar', '-czf', destination, '-C', GLib.path_get_dirname(entry.dir), GLib.path_get_basename(entry.dir)]
        : ['bsdtar', '-czf', destination, '-C', GLib.path_get_dirname(entry.file),
            '-s', `,^${GLib.path_get_basename(entry.file).replace(/[.^$]/g, '\\$&')}$,${entry.id}/theme.json,`, GLib.path_get_basename(entry.file)];
    const {ok, err} = await run(argv);
    if (!ok)
        throw new Error(err.trim().split('\n')[0] || 'bsdtar failed');
}

// Removes a theme of yours (its file or its folder). Shipped themes stay.
export function removeTheme(entry) {
    if (entry.source !== 'yours')
        throw new Error('a shipped theme cannot be removed');
    removeTree(entry.dir ?? entry.file);
    // Its fonts go with it.
    const fonts = themeFontsDir(entry.id);
    if (/^[a-z0-9][a-z0-9-]*$/.test(entry.id) && GLib.file_test(fonts, GLib.FileTest.IS_DIR))
        removeTree(fonts);
}

export function findTheme(extensionPath, id) {
    return listThemes(extensionPath).find(entry => entry.id === id && entry.theme) ?? null;
}

// GNOMAC's own stylesheet, which a theme is compiled against.
export function readBaseCss(extensionPath) {
    const [, bytes] = GLib.file_get_contents(GLib.build_filenamev([extensionPath, 'stylesheet.css']));
    return new TextDecoder().decode(bytes);
}
