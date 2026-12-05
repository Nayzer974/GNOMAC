// Reads and writes the settings a row of the panel is bound to (lib/settingsSpec.js), GNOMAC's
// own and GNOME's. A schema that is not installed, or a key it does not have, makes the row
// "unavailable" instead of raising: the panel greys it out and never touches anything else.

import Gio from 'gi://Gio';

import {GNOMAC} from './settingsSpec.js';

export class SettingsStore {
    // `own`: the extension's settings object (the GNOMAC schema).
    constructor(own) {
        this._cache = new Map([[GNOMAC, own]]);
        this._ids = [];
    }

    _settings(schemaId) {
        if (this._cache.has(schemaId))
            return this._cache.get(schemaId);
        let settings = null;
        try {
            const schema = Gio.SettingsSchemaSource.get_default()?.lookup(schemaId, true);
            if (schema)
                settings = new Gio.Settings({settings_schema: schema});
        } catch {
            settings = null;
        }
        this._cache.set(schemaId, settings);
        return settings;
    }

    available(row) {
        const settings = this._settings(row.schema);
        return !!settings && settings.settings_schema.has_key(row.key);
    }

    // The current value: a boolean for a toggle, the typed value for a selector, a string or a list for an info row.
    get(row) {
        const settings = this._settings(row.schema);
        if (!settings || !settings.settings_schema.has_key(row.key))
            return null;
        try {
            if (row.kind === 'toggle')
                return settings.get_boolean(row.key);
            if (row.kind === 'select') {
                return {s: () => settings.get_string(row.key), i: () => settings.get_int(row.key),
                    u: () => settings.get_uint(row.key), d: () => settings.get_double(row.key)}[row.type]();
            }
            return settings.get_value(row.key).deepUnpack();
        } catch {
            return null;
        }
    }

    set(row, value) {
        const settings = this._settings(row.schema);
        if (!settings || !settings.settings_schema.has_key(row.key))
            return false;
        try {
            if (row.kind === 'toggle')
                return settings.set_boolean(row.key, !!value);
            return {s: () => settings.set_string(row.key, String(value)), i: () => settings.set_int(row.key, Math.round(value)),
                u: () => settings.set_uint(row.key, Math.max(0, Math.round(value))), d: () => settings.set_double(row.key, Number(value))}[row.type]();
        } catch {
            return false;
        }
    }

    // Back to the schema's default for this one key.
    reset(row) {
        const settings = this._settings(row.schema);
        if (settings?.settings_schema.has_key(row.key))
            settings.reset(row.key);
    }

    // Calls `callback` when any setting of the given schemas changes; returns a function that stops it.
    watch(schemaIds, callback) {
        const ids = [];
        for (const id of new Set(schemaIds)) {
            const settings = this._settings(id);
            if (settings)
                ids.push([settings, settings.connect('changed', callback)]);
        }
        return () => ids.forEach(([settings, id]) => settings.disconnect(id));
    }
}
