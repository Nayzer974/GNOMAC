// The modes of concentration (docs/PLAN-CONCENTRATION.md): WORK and NIGHT change real settings (the banners of the notifications, GNOMAC's widgets
// and dock badges, the night light) and give them back when the mode ends, except what the owner changed meanwhile. lib/focusSpec.js is the rules
// (pure, tested); this reads and writes the settings.
//
// `focus-mode` is the mode wanted (what the preferences show), `focus-previous` is what is APPLIED and what the owner had before it ({mode, values});
// sync() makes the second follow the first. The schedule (optional, whole hours) moves `focus-mode` when a range starts or ends, once a minute;
// a mode chosen by hand stays until the next boundary. Nothing runs faster than that.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {MODES, modeAt, nextMode, planEnter, planLeave} from '../lib/focusSpec.js';

const SHORTCUT_KEY = 'focus-shortcut';
const CHECK_SECONDS = 60;

export class Focus {
    constructor(extension) {
        this._extension = extension;
        this._own = extension.getSettings();
        this._others = new Map();
    }

    enable() {
        this._extension.focus = this;
        this._changedId = this._own.connect('changed::focus-mode', () => this.sync());
        Main.wm.addKeybinding(SHORTCUT_KEY, this._own, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP, () => this.cycle());
        // A rebuild of the modules (a setting the mode itself wrote) makes a new instance: the last boundary seen is kept on the extension,
        // so that a mode chosen by hand is not undone by it. The first time, the schedule is adopted.
        if (this._extension._focusSeen === undefined) {
            this._extension._focusSeen = null;
            this.tick(true);
        }
        this.sync();
        this._timerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, CHECK_SECONDS, () => {
            this.tick();
            return GLib.SOURCE_CONTINUE;
        });
    }

    disable() {
        Main.wm.removeKeybinding(SHORTCUT_KEY);
        if (this._timerId) {
            GLib.source_remove(this._timerId);
            this._timerId = 0;
        }
        if (this._changedId) {
            this._own.disconnect(this._changedId);
            this._changedId = 0;
        }
        this._others.clear();
        if (this._extension.focus === this)
            this._extension.focus = null;
    }

    // ------------------------------------------------------------------ the settings the modes touch

    _settingsOf(schema) {
        if (schema === 'own')
            return this._own;
        if (!this._others.has(schema)) {
            const source = Gio.SettingsSchemaSource.get_default();
            this._others.set(schema, source?.lookup(schema, true) ? new Gio.Settings({schema_id: schema}) : null);
        }
        return this._others.get(schema);
    }

    // "schema key" -> the boolean, or null when this machine has no such setting.
    _read(id) {
        const [schema, key] = id.split(' ');
        const settings = this._settingsOf(schema);
        return settings?.settings_schema.has_key(key) ? settings.get_boolean(key) : null;
    }

    _write(id, value) {
        const [schema, key] = id.split(' ');
        const settings = this._settingsOf(schema);
        if (settings?.settings_schema.has_key(key))
            settings.set_boolean(key, value);
    }

    _current(mode) {
        return Object.fromEntries(Object.keys(MODES[mode] ?? {}).map(id => [id, this._read(id)]));
    }

    // ------------------------------------------------------------------ the mode

    get applied() {
        return this._state().mode;
    }

    _state() {
        try {
            const state = JSON.parse(this._own.get_string('focus-previous') || 'null');
            if (state && MODES[state.mode])
                return {mode: state.mode, values: state.values ?? {}};
        } catch {}
        return {mode: 'off', values: {}};
    }

    // Makes what is applied follow `focus-mode`: leave the mode that is on, enter the one that is wanted.
    sync() {
        const wanted = MODES[this._own.get_string('focus-mode')] ? this._own.get_string('focus-mode') : 'off';
        const {mode, values} = this._state();
        if (wanted === mode)
            return;
        if (mode !== 'off') {
            const leave = planLeave(mode, values, this._current(mode));
            this._own.set_string('focus-previous', '');
            for (const [id, value] of Object.entries(leave.set))
                this._write(id, value);
        }
        if (wanted !== 'off') {
            const enter = planEnter(wanted, this._current(wanted));
            // (noted first: writing GNOMAC's own settings rebuilds the modules a moment later)
            this._own.set_string('focus-previous', JSON.stringify({mode: wanted, values: enter.previous}));
            for (const [id, value] of Object.entries(enter.set))
                this._write(id, value);
        }
    }

    cycle() {
        this._own.set_string('focus-mode', nextMode(this._own.get_string('focus-mode')));
    }

    // ------------------------------------------------------------------ the schedule

    _minute() {
        if (Number.isFinite(globalThis.GNOMAC_FOCUS_NOW))
            return globalThis.GNOMAC_FOCUS_NOW;
        const now = GLib.DateTime.new_now_local();
        return now.get_hour() * 60 + now.get_minute();
    }

    _schedule() {
        const get = key => this._own.get_int(key);
        return {
            work: {from: get('focus-work-from'), to: get('focus-work-to')},
            night: {from: get('focus-night-from'), to: get('focus-night-to')},
        };
    }

    // When a range starts or ends the mode follows it; in between, what was chosen by hand stays.
    tick(adopt = false) {
        if (!this._own.get_boolean('focus-schedule'))
            return;
        const scheduled = modeAt(this._minute(), this._schedule());
        if (scheduled === this._extension._focusSeen)
            return;
        this._extension._focusSeen = scheduled;
        if (adopt || scheduled !== this._own.get_string('focus-mode'))
            this._own.set_string('focus-mode', scheduled);
    }
}
