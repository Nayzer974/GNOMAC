// Reads and writes the export file of GNOMAC's settings (what goes in it and what is checked is lib/settingsPortSpec.js, pure and tested).
// The files are in ~/.config/gnomac/exports/, named by the second, never overwritten. An import is read and planned first (readPlan), and
// applied in one batch (applyPlan: `delay()` / `apply()`, so that the modules rebuild once, not once a setting).

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {buildExport, planImport} from './settingsPortSpec.js';

const MAX_FILE_BYTES = 512 * 1024;

export const exportsDir = () => GLib.build_filenamev([GLib.get_user_config_dir(), 'gnomac', 'exports']);

function keysOf(settings) {
    const schema = settings.settings_schema;
    return schema.list_keys().map(key => ({key, type: schema.get_key(key).get_value_type().dup_string()}));
}

export const knownKeys = settings => Object.fromEntries(keysOf(settings).map(({key, type}) => [key, type]));

const pad = n => String(n).padStart(2, '0');
const stamp = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

// Writes the export; returns {path, count, leftOut}. A file of that name is never replaced: "-2", "-3"...
export function exportSettings(settings, {version = '', dir = exportsDir(), now = new Date()} = {}) {
    const entries = keysOf(settings).map(({key, type}) => ({key, type, text: settings.get_value(key).print(false)}));
    const doc = buildExport(entries, {version, created: now.toISOString()});
    GLib.mkdir_with_parents(dir, 0o700);
    let path = GLib.build_filenamev([dir, `gnomac-settings-${stamp(now)}.json`]);
    for (let n = 2; GLib.file_test(path, GLib.FileTest.EXISTS); n++)
        path = GLib.build_filenamev([dir, `gnomac-settings-${stamp(now)}-${n}.json`]);
    GLib.file_set_contents(path, new TextEncoder().encode(`${JSON.stringify(doc, null, 2)}\n`));
    return {path, count: Object.keys(doc.settings).length, leftOut: doc.left_out};
}

// The newest export in the folder (the names carry the time), or null.
export function newestExport(dir = exportsDir()) {
    try {
        const names = [];
        const enumerator = Gio.File.new_for_path(dir).enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
        for (let info = enumerator.next_file(null); info; info = enumerator.next_file(null)) {
            if (/^gnomac-settings-.*\.json$/.test(info.get_name()))
                names.push(info.get_name());
        }
        names.sort();
        return names.length ? GLib.build_filenamev([dir, names[names.length - 1]]) : null;
    } catch {
        return null;
    }
}

// Reads a file and plans what an import would do: {apply, skipped, errors, path}. Nothing is written.
export function readPlan(settings, path) {
    try {
        const info = Gio.File.new_for_path(path).query_info('standard::size', Gio.FileQueryInfoFlags.NONE, null);
        if (info.get_size() > MAX_FILE_BYTES)
            return {apply: [], skipped: [], errors: ['FICHIER TROP GROS'], path};
        const [, bytes] = GLib.file_get_contents(path);
        const plan = planImport(JSON.parse(new TextDecoder().decode(bytes)), knownKeys(settings));
        return {...plan, path};
    } catch (e) {
        return {apply: [], skipped: [], errors: [`FICHIER ILLISIBLE : ${String(e.message ?? e).slice(0, 60)}`], path};
    }
}

// Applies a plan in one batch; returns {applied, failed: [{key, reason}]}.
export function applyPlan(settings, plan) {
    const failed = [];
    let applied = 0;
    settings.delay();
    try {
        for (const {key, type, text} of plan.apply) {
            try {
                const value = GLib.Variant.parse(GLib.VariantType.new(type), text, null, null);
                if (!settings.is_writable(key))
                    failed.push({key, reason: 'VERROUILLÉ'});
                else if (settings.set_value(key, value))
                    applied++;
                else
                    failed.push({key, reason: 'HORS LIMITES'});
            } catch {
                failed.push({key, reason: 'VALEUR ILLISIBLE'});
            }
        }
    } finally {
        settings.apply();
    }
    return {applied, failed};
}
