// The GNOMAC settings a complete theme sets while it is on (lib/themeEngine.js
// THEME_SETTINGS: the logo of the menu bar, the notch, the app menus, the dock).
// The user's own values are remembered the first time and given back, exactly,
// as soon as the theme no longer sets them (setting `theme-settings-backup`).
//
// extension.js calls it BEFORE the modules are built, so that a login with the
// theme on builds the right ones at once; modules/themeCustom.js calls it when
// the theme changes while the shell runs (the extension then rebuilds the
// modules by itself, as for any setting).

import GLib from 'gi://GLib';

import {listThemes} from './themeLibrary.js';

// Brings the settings in line with `theme` (a validated theme, or null for the
// base look). Returns true when a value changed.
export function syncThemeSettings(settings, theme) {
    const wanted = theme?.settings ?? {};
    let backup = {};
    try {
        backup = JSON.parse(settings.get_string('theme-settings-backup') || '{}');
    } catch {
        backup = {};
    }
    const typeOf = key => settings.get_value(key).get_type_string();
    let bookkeeping = false;
    let touched = false;
    for (const key of Object.keys(backup)) {
        if (key in wanted)
            continue;
        try {
            settings.set_value(key, new GLib.Variant(typeOf(key), backup[key]));
            touched = true;
        } catch (e) {
            logError(e, `GNOMAC theme: cannot give back "${key}"`);
        }
        delete backup[key];
        bookkeeping = true;
    }
    for (const [key, value] of Object.entries(wanted)) {
        const current = settings.get_value(key).deepUnpack();
        if (!(key in backup)) {
            backup[key] = current;
            bookkeeping = true;
        }
        if (current !== value) {
            settings.set_value(key, new GLib.Variant(typeOf(key), value));
            touched = true;
        }
    }
    if (bookkeeping)
        settings.set_string('theme-settings-backup', JSON.stringify(backup));
    return touched;
}

// The same, for the theme the settings say is on (at login, before anything is built).
export function syncActiveThemeSettings(settings, extensionPath) {
    let theme = null;
    if (settings.get_boolean('theme-pack-enabled')) {
        const id = settings.get_string('theme-pack');
        theme = listThemes(extensionPath).find(entry => entry.id === id && entry.theme)?.theme ?? null;
    }
    return syncThemeSettings(settings, theme);
}
