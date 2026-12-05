// Colour picker (macOS' Digital Color Meter, in one gesture): GNOME's own pixel picker, then the colour is copied as
// #RRGGBB and told in a notification. From Spotlight ("pick color") or Super + Alt + C.

import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {PickPixel} from 'resource:///org/gnome/shell/ui/screenshot.js';

import {t} from '../lib/i18n.js';

const SHORTCUT_KEY = 'pick-color-shortcut';

export const hexColor = ({red, green, blue}) => `#${[red, green, blue].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;

export class ColorPicker {
    constructor(extension) {
        this._extension = extension;
        this._settings = extension.getSettings();
        this._waitId = 0;
        this._picking = false;
        this._enabled = false;
    }

    enable() {
        this._enabled = true;
        Main.wm.addKeybinding(SHORTCUT_KEY, this._settings, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW, () => this.pickLater(0));
    }

    disable() {
        this._enabled = false;
        Main.wm.removeKeybinding(SHORTCUT_KEY);
        if (this._waitId)
            GLib.source_remove(this._waitId);
        this._waitId = 0;
    }

    // (after Spotlight has closed and left the screen)
    pickLater(delay = 350) {
        if (this._waitId || this._picking)
            return;
        this._waitId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
            this._waitId = 0;
            this.pick().catch(e => logError(e, 'GNOMAC colour picker'));
            return GLib.SOURCE_REMOVE;
        });
    }

    async pick() {
        this._picking = true;
        try {
            const color = await new PickPixel(new Shell.Screenshot()).pickAsync();
            // (Escape gives none; the module may have been switched off meanwhile)
            if (!color || !this._enabled)
                return null;
            const hex = hexColor(color);
            St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, hex);
            Main.notify(t('Colour copied', 'Couleur copiée'), hex);
            return hex;
        } finally {
            this._picking = false;
        }
    }
}
