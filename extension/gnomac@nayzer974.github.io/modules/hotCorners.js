// Hot corners, as in macOS (System Settings > Desktop & Dock): each of the four corners can run one action when the
// pointer is pushed into it: Mission Control, Show Desktop, Notification Center, the applications, Launchpad, lock the
// screen or put the displays to sleep. Nothing is assigned by default.
//
// When the corner GNOME uses for its own overview gets an action, GNOME's corner is taken away while this runs (its
// setting is not touched).

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {CORNERS, hotZones, settingKey} from '../lib/cornersSpec.js';
import {forgetDesktop, toggleDesktop} from '../lib/showDesktop.js';

const FOLLOW_MS = 100;
const BUTTONS = Clutter.ModifierType.BUTTON1_MASK | Clutter.ModifierType.BUTTON2_MASK | Clutter.ModifierType.BUTTON3_MASK;

function inZone(zone) {
    const [x, y] = global.get_pointer();
    return x >= zone.x && x < zone.x + zone.width && y >= zone.y && y < zone.y + zone.height;
}

export class HotCorners {
    constructor(extension) {
        this._extension = extension;
        this._settings = extension.getSettings();
        this._actors = [];
        this._monitorsId = 0;
        this._cornersId = 0;
        this._followId = 0;
        this._tookGnomeCorner = false;
    }

    enable() {
        this._monitorsId = Main.layoutManager.connect('monitors-changed', () => this._build());
        // GNOME builds its corner again on its own (monitors, its setting): take it away again.
        this._cornersId = Main.layoutManager.connect('hot-corners-changed', () => this._takeGnomeCorner());
        this._build();
    }

    disable() {
        if (this._monitorsId)
            Main.layoutManager.disconnect(this._monitorsId);
        if (this._cornersId)
            Main.layoutManager.disconnect(this._cornersId);
        this._monitorsId = this._cornersId = 0;
        this._clear();
        forgetDesktop();
        if (this._tookGnomeCorner) {
            this._tookGnomeCorner = false;
            Main.layoutManager._updateHotCorners();
        }
    }

    _assignments() {
        return Object.fromEntries(CORNERS.map(corner => [corner, this._settings.get_string(settingKey(corner))]));
    }

    _clear() {
        this._stopFollowing();
        for (const actor of this._actors)
            actor.destroy();
        this._actors = [];
    }

    _build() {
        this._clear();
        this._zones = hotZones(Main.layoutManager.monitors, Main.layoutManager.primaryIndex, this._assignments());
        for (const zone of this._zones) {
            const actor = new St.Widget({name: `gnomac-corner-${zone.monitor}-${zone.corner}`, reactive: true,
                x: zone.x, y: zone.y, width: zone.width, height: zone.height});
            // Once per visit: the pointer has to leave before the corner answers again.
            actor.connect('enter-event', () => {
                if (!actor._used && !(global.get_pointer()[2] & BUTTONS)) {
                    actor._used = true;
                    this.run(zone.action);
                    this._followGrab(actor, zone);
                }
                return Clutter.EVENT_PROPAGATE;
            });
            actor.connect('leave-event', () => {
                // (a grab starting under the pointer also "leaves": only a pointer that really left counts)
                if (!inZone(zone))
                    actor._used = false;
                return Clutter.EVENT_PROPAGATE;
            });
            // (a window in full screen hides it, as it hides the panel)
            Main.layoutManager.addChrome(actor, {affectsStruts: false, trackFullscreen: true});
            this._actors.push(actor);
        }
        this._takeGnomeCorner();
    }

    // The Notification Center or Launchpad take the pointer while they are open (a modal grab): the square hears nothing
    // then. The pointer is looked at instead, only while that grab lasts, so that the same corner closes what it opened.
    _followGrab(actor, zone) {
        const grabbed = () => {
            const holder = global.stage.get_grab_actor();
            return !!holder && !holder.contains(actor);
        };
        this._stopFollowing();
        if (!grabbed())
            return;
        let left = false;
        this._followId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, FOLLOW_MS, () => {
            const inside = inZone(zone);
            if (!grabbed()) {
                actor._used = inside;
                this._followId = 0;
                return GLib.SOURCE_REMOVE;
            }
            if (!inside) {
                left = true;
            } else if (left && !(global.get_pointer()[2] & BUTTONS)) {
                actor._used = true;
                this._followId = 0;
                this.run(zone.action);
                return GLib.SOURCE_REMOVE;
            }
            return GLib.SOURCE_CONTINUE;
        });
    }

    _stopFollowing() {
        if (this._followId)
            GLib.source_remove(this._followId);
        this._followId = 0;
    }

    _takeGnomeCorner() {
        const own = Clutter.get_default_text_direction() === Clutter.TextDirection.RTL ? 'top-right' : 'top-left';
        for (const zone of this._zones ?? []) {
            const corner = zone.corner === own && Main.layoutManager.hotCorners[zone.monitor];
            if (corner) {
                corner.destroy();
                Main.layoutManager.hotCorners[zone.monitor] = null;
                this._tookGnomeCorner = true;
            }
        }
    }

    _module(name) {
        return this._extension._modules?.find(m => m.constructor.name === name);
    }

    run(action) {
        switch (action) {
        case 'mission-control':
            Main.overview.toggle();
            break;
        case 'desktop':
            Main.overview.hide();
            toggleDesktop();
            break;
        case 'notifications': {
            const center = this._module('NotificationCenter');
            if (center)
                center.toggle();
            else
                Main.panel.toggleCalendar();
            break;
        }
        case 'apps':
            if (Main.overview.visible)
                Main.overview.hide();
            else
                Main.overview.showApps();
            break;
        case 'launchpad': {
            const launchpad = this._module('Launchpad');
            if (launchpad)
                launchpad.toggle();
            else
                Main.overview.showApps();
            break;
        }
        case 'lock':
            Main.screenShield?.lock(true);
            break;
        case 'display-sleep':
            // (asynchronous: a synchronous call to the shell's own service would deadlock)
            Gio.DBus.session.call('org.gnome.Mutter.DisplayConfig', '/org/gnome/Mutter/DisplayConfig',
                'org.freedesktop.DBus.Properties', 'Set',
                new GLib.Variant('(ssv)', ['org.gnome.Mutter.DisplayConfig', 'PowerSaveMode', new GLib.Variant('i', 3)]),
                null, Gio.DBusCallFlags.NONE, -1, null, (connection, result) => {
                    try {
                        connection.call_finish(result);
                    } catch (e) {
                        logError(e, 'GNOMAC hot corners: cannot put the displays to sleep');
                    }
                });
            break;
        }
    }
}
