// Keep the screen awake: a tile in the quick settings (the Control Center) and an action in Spotlight. While it is on,
// the session is told not to go idle (GNOME's own inhibitor, as a video player does), and an eye stays in the menu bar.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as QuickSettings from 'resource:///org/gnome/shell/ui/quickSettings.js';

import {t} from '../lib/i18n.js';

const IDLE = 8; // org.gnome.SessionManager inhibit flag: the session becoming idle
const ICON = 'view-reveal-symbolic';

const Toggle = GObject.registerClass(
class GnomacKeepAwakeToggle extends QuickSettings.QuickToggle {
    _init() {
        super._init({title: t('Keep Awake', 'Garder éveillé'), iconName: ICON, toggleMode: false});
    }
});

const Indicator = GObject.registerClass(
class GnomacKeepAwakeIndicator extends QuickSettings.SystemIndicator {
    _init() {
        super._init();
        this.icon = this._addIndicator();
        this.icon.icon_name = ICON;
        this.icon.visible = false;
        this.toggle = new Toggle();
        this.quickSettingsItems.push(this.toggle);
    }
});

function sessionCall(method, parameters, reply) {
    return new Promise((resolve, reject) => {
        Gio.DBus.session.call('org.gnome.SessionManager', '/org/gnome/SessionManager', 'org.gnome.SessionManager', method,
            parameters, reply ? new GLib.VariantType(reply) : null, Gio.DBusCallFlags.NONE, 5000, null, (bus, result) => {
                try {
                    resolve(bus.call_finish(result).deepUnpack());
                } catch (e) {
                    reject(e);
                }
            });
    });
}

export class KeepAwake {
    constructor(extension) {
        this._extension = extension;
        this._cookie = 0;
        this._wanted = false;
        this._busy = false;
        this._indicator = null;
    }

    enable() {
        const qs = Main.panel.statusArea.quickSettings;
        if (!qs?.addExternalIndicator)
            return;
        this._indicator = new Indicator();
        this._indicator.toggle.connect('clicked', () => this.flip());
        qs.addExternalIndicator(this._indicator);
    }

    disable() {
        this._wanted = false;
        this._release();
        this._indicator?.quickSettingsItems.forEach(item => item.destroy());
        this._indicator?.destroy();
        this._indicator = null;
    }

    get active() {
        return this._cookie !== 0;
    }

    // (not "toggle": that is how a module's window is opened and closed)
    flip() {
        this.set(!this._wanted);
    }

    set(on) {
        this._wanted = on;
        this._apply().catch(e => {
            logError(e, 'GNOMAC keep awake');
            this._wanted = this.active;
            this._show();
            Main.notify(t('Keep Awake', 'Garder éveillé'), t('The session refused: the screen may still sleep.',
                'La session a refusé : l’écran peut encore se mettre en veille.'));
        });
    }

    async _apply() {
        if (this._busy)
            return;
        this._busy = true;
        try {
            // (what is wanted may change while the session answers)
            while (this._wanted !== this.active) {
                if (this._wanted) {
                    const [cookie] = await sessionCall('Inhibit', new GLib.Variant('(susu)',
                        ['org.gnome.Shell', 0, t('Keep Awake is on', '« Garder éveillé » est activé'), IDLE]), '(u)');
                    this._cookie = cookie;
                } else {
                    this._release();
                }
            }
        } finally {
            this._busy = false;
            this._show();
        }
    }

    _release() {
        if (!this._cookie)
            return;
        const cookie = this._cookie;
        this._cookie = 0;
        sessionCall('Uninhibit', new GLib.Variant('(u)', [cookie])).catch(e => logError(e, 'GNOMAC keep awake'));
    }

    _show() {
        if (!this._indicator)
            return;
        this._indicator.toggle.checked = this.active;
        this._indicator.icon.visible = this.active;
    }
}
