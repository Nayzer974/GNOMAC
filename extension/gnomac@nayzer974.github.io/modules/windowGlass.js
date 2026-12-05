// Liquid Glass behind chosen applications' windows (a terminal with a translucent background, kitty by default): the
// glass of the user's style (Revo bends what is behind near the edges) sits inside the window actor, under the app's own
// surface. What it shows is what really lies behind: the wallpaper and the windows below, as live clones.
//
// The application has to draw a translucent background itself (kitty: background_opacity). Another blur drawn behind the
// same window (Blur my Shell's application blur) would cover or double this one.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Background from 'resource:///org/gnome/shell/ui/background.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {GlassSurface, glassParamsFromSettings} from '../lib/glass.js';
import {matchesApp} from '../lib/windowGlassSpec.js';

export const GLASS_NAME = 'gnomac-window-glass';
const LENS = 24; // px: how deep the lens is, as revo-shell's dock

// What lies behind one window, in stage coordinates: the wallpaper of every monitor, then a clone of each window below.
class Behind {
    constructor(window) {
        this._window = window;
        this._ids = [];
        this.actor = new Clutter.Actor({reactive: false});
        this._wallpaper = new Meta.BackgroundGroup();
        this._managers = Main.layoutManager.monitors.map((_m, i) => new Background.BackgroundManager({
            container: this._wallpaper, monitorIndex: i, controlPosition: true}));
        this.actor.add_child(this._wallpaper);
        this._windows = new Clutter.Actor({reactive: false});
        this.actor.add_child(this._windows);
    }

    _below() {
        const own = this._window.get_compositor_private();
        const found = [];
        for (const actor of global.get_window_actors()) {
            if (actor === own)
                break;
            const w = actor.meta_window;
            if (w && !w.minimized && actor.visible && w.showing_on_its_workspace())
                found.push(actor);
        }
        return found;
    }

    rebuild() {
        const below = this._below();
        // (nothing changed in what is below or its order: keep the clones)
        if (below.length === this._sources?.length && below.every((a, i) => a === this._sources[i]))
            return;
        this._forgetSources();
        this._sources = below;
        for (const source of below) {
            const clone = new Clutter.Clone({source, reactive: false});
            const place = () => clone.set_position(source.x, source.y);
            place();
            this._windows.add_child(clone);
            this._ids.push([source, source.connect('notify::allocation', place)]);
            this._ids.push([source, source.connect('destroy', () => {
                this._ids = this._ids.filter(([object]) => object !== source);
                this._sources = this._sources.filter(a => a !== source);
                clone.destroy();
            })]);
        }
    }

    _forgetSources() {
        for (const [object, id] of this._ids)
            object.disconnect(id);
        this._ids = [];
        this._sources = null;
        this._windows?.destroy_all_children();
    }

    destroy() {
        this._forgetSources();
        for (const manager of this._managers)
            manager.destroy();
        this._managers = [];
        this._windows = null;
        // (a child of the glass: gone with it)
    }
}

export class WindowGlass {
    constructor(extension) {
        this._extension = extension;
        this._settings = extension.getSettings();
        this._windows = new Map();
        this._ids = [];
        this._idle = 0;
        this._waiting = new Set();
    }

    enable() {
        this._apps = this._settings.get_strv('window-glass-apps');
        const connect = (object, signal, handler) => this._ids.push([object, object.connect(signal, handler)]);
        connect(global.display, 'window-created', (_d, window) => this._soon(window));
        connect(global.display, 'restacked', () => this._queueRebuild());
        connect(global.window_manager, 'switch-workspace', () => this._queueRebuild());
        connect(global.window_manager, 'minimize', () => this._queueRebuild());
        connect(global.window_manager, 'unminimize', () => this._queueRebuild());
        connect(Main.layoutManager, 'monitors-changed', () => {
            for (const window of [...this._windows.keys()]) {
                this._untrack(window);
                this._track(window);
            }
        });
        for (const actor of global.get_window_actors())
            this._track(actor.meta_window);
    }

    disable() {
        for (const [object, id] of this._ids)
            object.disconnect(id);
        this._ids = [];
        if (this._idle)
            GLib.source_remove(this._idle);
        this._idle = 0;
        for (const id of this._waiting)
            GLib.source_remove(id);
        this._waiting.clear();
        for (const window of [...this._windows.keys()])
            this._untrack(window);
    }

    // A new window says which application it is only once it is shown.
    _soon(window) {
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
            this._waiting.delete(id);
            this._track(window);
            return GLib.SOURCE_REMOVE;
        });
        this._waiting.add(id);
    }

    _wanted(window) {
        const app = Shell.WindowTracker.get_default().get_window_app(window);
        return matchesApp(this._apps, [app?.get_id(), window.get_wm_class(), window.get_gtk_application_id()]);
    }

    _track(window) {
        if (!window || this._windows.has(window) || window.get_window_type() !== Meta.WindowType.NORMAL || !this._wanted(window))
            return;
        const actor = window.get_compositor_private();
        if (!actor)
            return;
        const radius = this._settings.get_int('window-corner-radius');
        const params = glassParamsFromSettings(this._settings, radius);
        const behind = new Behind(window);
        const blur = this._settings.get_int('window-glass-blur');
        const glass = new GlassSurface({
            source: behind.actor,
            blur,
            glass: {...params, blurMax: blur, thickness: params.opaque ? params.thickness : LENS, radius},
        });
        glass.name = GLASS_NAME;
        actor.insert_child_at_index(glass, 0);

        const entry = {glass, behind, actor, ids: []};
        this._windows.set(window, entry);
        const sync = () => this._sync(window);
        for (const signal of ['position-changed', 'size-changed', 'notify::fullscreen', 'notify::maximized-horizontally'])
            entry.ids.push([window, window.connect(signal, sync)]);
        entry.ids.push([window, window.connect('unmanaged', () => this._untrack(window))]);
        entry.ids.push([actor, actor.connect('destroy', () => this._untrack(window, true))]);
        behind.rebuild();
        this._sync(window);
    }

    _untrack(window, actorGone = false) {
        const entry = this._windows.get(window);
        if (!entry)
            return;
        this._windows.delete(window);
        for (const [object, id] of entry.ids) {
            if (!(actorGone && object === entry.actor))
                object.disconnect(id);
        }
        entry.behind.destroy();
        if (!actorGone)
            entry.glass.destroy();
    }

    _queueRebuild() {
        if (this._idle || !this._windows.size)
            return;
        this._idle = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._idle = 0;
            for (const entry of this._windows.values())
                entry.behind.rebuild();
            return GLib.SOURCE_REMOVE;
        });
    }

    _sync(window) {
        const entry = this._windows.get(window);
        if (!entry)
            return;
        const frame = window.get_frame_rect();
        const buffer = window.get_buffer_rect();
        entry.glass.visible = !window.is_fullscreen();
        // The actor's origin is the buffer (shadows included); the glass covers the visible frame only.
        entry.glass.set_position(frame.x - buffer.x, frame.y - buffer.y);
        entry.glass.set_size(frame.width, frame.height);
        entry.glass.setStageOrigin(frame.x, frame.y);
    }
}
