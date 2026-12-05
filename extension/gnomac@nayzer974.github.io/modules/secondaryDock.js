// A compact dock on every display but the primary one (EXTENDED MODE of a node theme): the
// favourites and the running applications as 44 px tiles in the notch of the bottom line (the
// same tiles and icons as the main dock, smaller, no names, no magnification, no drag).
// A click brings the application's window forward (the one on this display when there is
// one) or starts the application. The room it takes at the bottom is kept free of windows.
// Setting: `extended-dock`.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {appRole} from '../lib/hudText.js';
import {NodeCanvas} from '../lib/nodeCanvas.js';
import {nodeColors} from '../lib/nodeColors.js';
import {nodeScale} from '../lib/nodeMetrics.js';
import {themeState} from '../lib/themeState.js';

const TILE = 44;
const GAP = 8;
const MAX_ITEMS = 10;
// From the top of a tile to the bottom of the display, in mock pixels (bottom line at 34, tiles 62 above it).
const ROOM = 96;

class Tile {
    constructor(dock, app, monitor, k) {
        this.dock = dock;
        this.app = app;
        this.monitor = monitor;
        const size = Math.round(TILE * k);
        this.actor = new St.Widget({width: size, height: size + Math.round(8 * k), reactive: true, track_hover: true, can_focus: false});
        this.face = new St.DrawingArea({width: size, height: size, reactive: false});
        this.face.connect('repaint', area => this._paint(area));
        this.actor.add_child(this.face);
        const role = appRole(app.get_id());
        const themed = themeState.palette && role ? themeState.iconFile(role) : null;
        const iconSize = Math.round(size * 0.64);
        if (themed && GLib.file_test(themed, GLib.FileTest.IS_REGULAR))
            this.icon = new St.Icon({gicon: new Gio.FileIcon({file: Gio.File.new_for_path(themed)}), icon_size: iconSize});
        else
            this.icon = app.create_icon_texture(iconSize);
        this.icon.set_position(Math.round((size - iconSize) / 2), Math.round((size - iconSize) / 2));
        this.actor.add_child(this.icon);
        // The red bar under the focused application, as on the main dock.
        this.bar = new St.Widget({style: 'background-color: rgb(255, 38, 63);', visible: false});
        this.bar.set_size(Math.max(12, size - Math.round(16 * k)), Math.max(2, Math.round(2 * k)));
        this.bar.set_position(Math.round(8 * k), size + Math.round(4 * k));
        this.actor.add_child(this.bar);
        this.actor.connect('notify::hover', () => this.face.queue_repaint());
        this.actor.connect('button-release-event', (_a, event) => {
            if (event.get_button() !== Clutter.BUTTON_PRIMARY)
                return Clutter.EVENT_PROPAGATE;
            this.dock.activate(this.app, this.monitor);
            return Clutter.EVENT_STOP;
        });
        this.k = k;
        this.sync();
    }

    get focused() {
        return Shell.WindowTracker.get_default().focus_app === this.app;
    }

    sync() {
        const focused = this.focused;
        this.bar.visible = focused;
        const key = `${focused}:${this.app.state}`;
        if (key !== this._key) {
            this._key = key;
            this.face.queue_repaint();
        }
    }

    // A node tile, as bi.py tile() and the main dock: graphite, top-right and bottom-left cut,
    // steel outline, red and doubled by a face behind when focused.
    _paint(area) {
        const [w, h] = area.get_surface_size();
        const cr = area.get_context();
        const c = nodeColors();
        const nc = new NodeCanvas(cr, c);
        const cut = Math.round(w * 0.16);
        const face = nc.cut(0.5, 0.5, w - 1, h - 1, cut, 'tr,bl');
        const focused = this.focused;
        if (focused)
            nc.poly(face.map(([x, y]) => [x + 4, y + 4]), {fill: c.red, fillOp: 0.18});
        nc.poly(face, {fill: c.graph, stroke: focused ? c.neon : (this.actor.hover ? c.ink : c.steel),
            strokeOp: focused || this.actor.hover ? 1 : 0.55, sw: focused ? 2 : 1});
        nc.poly([[1.5, h - cut], [1.5, 1.5], [w - cut, 1.5]], {stroke: '#ffffff', strokeOp: 0.10, close: false});
        cr.$dispose();
    }

    destroy() {
        this.actor.destroy();
    }
}

export class SecondaryDock {
    constructor(extension) {
        this._extension = extension;
        this._settings = extension.getSettings();
        this._docks = [];
        this._signals = [];
    }

    enable() {
        if (!themeState.nodes)
            return;
        const connect = (object, signal, fn) => this._signals.push([object, object.connect(signal, fn)]);
        connect(Main.layoutManager, 'monitors-changed', () => this._queueBuild());
        connect(AppFavorites.getAppFavorites(), 'changed', () => this._queueBuild());
        connect(Shell.AppSystem.get_default(), 'app-state-changed', () => this._queueBuild());
        connect(Shell.WindowTracker.get_default(), 'notify::focus-app', () => this._syncTiles());
        connect(this._settings, 'changed::extended-dock', () => this._queueBuild());
        this._build();
    }

    disable() {
        for (const [object, id] of this._signals)
            object.disconnect(id);
        this._signals = [];
        if (this._later) {
            GLib.source_remove(this._later);
            this._later = 0;
        }
        this._clear();
        this._settings = null;
    }

    // App state changes come in bursts: rebuild once.
    _queueBuild() {
        if (this._later)
            return;
        this._later = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 120, () => {
            this._later = 0;
            this._build();
            return GLib.SOURCE_REMOVE;
        });
    }

    _clear() {
        for (const {actor, tiles} of this._docks) {
            tiles.forEach(tile => tile.destroy());
            Main.layoutManager.removeChrome(actor);
            actor.destroy();
        }
        this._docks = [];
    }

    _apps() {
        const favourites = AppFavorites.getAppFavorites().getFavorites();
        const ids = new Set(favourites.map(a => a.get_id()));
        const running = Shell.AppSystem.get_default().get_running().filter(a => !ids.has(a.get_id()));
        return [...favourites, ...running].slice(0, MAX_ITEMS);
    }

    _syncTiles() {
        for (const {tiles} of this._docks)
            tiles.forEach(tile => tile.sync());
    }

    _build() {
        this._clear();
        if (!this._settings || !this._settings.get_boolean('extended-dock'))
            return;
        const apps = this._apps();
        Main.layoutManager.monitors.forEach((monitor, index) => {
            if (index === Main.layoutManager.primaryIndex)
                return;
            const k = nodeScale(monitor.width, monitor.height);
            const room = Math.round(ROOM * k);
            // A full-width strip at the bottom (it keeps the room free of windows); only the tiles take clicks.
            const actor = new St.Widget({x: monitor.x, y: monitor.y + monitor.height - room, width: monitor.width, height: room, reactive: false});
            const tiles = apps.map(app => new Tile(this, app, monitor, k));
            const step = Math.round((TILE + GAP) * k);
            const total = tiles.length * step - Math.round(GAP * k);
            const x0 = Math.round((monitor.width - total) / 2);
            tiles.forEach((tile, i) => {
                tile.actor.set_position(x0 + i * step, 0);
                actor.add_child(tile.actor);
            });
            Main.layoutManager.addChrome(actor, {affectsStruts: true, trackFullscreen: true});
            this._docks.push({actor, tiles});
        });
    }

    // The window of `app` on this display when there is one, else any; else start the application.
    activate(app, monitor) {
        const windows = app.get_windows();
        if (!windows.length) {
            app.open_new_window(-1);
            return;
        }
        const monitorIndex = Main.layoutManager.monitors.indexOf(monitor);
        const here = windows.find(w => w.get_monitor() === monitorIndex);
        Main.activateWindow(here ?? windows[0]);
    }
}
