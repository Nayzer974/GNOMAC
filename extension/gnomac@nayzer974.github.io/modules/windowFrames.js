// Windows in the language of a node theme: a square dark face (the client's rounded corners
// disappear), a red contour with the top-right corner cut, a tinted strip along the top, a face
// behind it (the volume of a node) and a tag on the top edge ("WIN CODE 02", "TTY*01 // NAME").
// Three layers per window: a shader that cuts the corner of the window itself, a drawn face
// UNDER it, a drawn contour OVER it. It works at the compositor, so the toolkit does not matter
// (GTK, Qt, Electron, X11 clients): nothing of the application is touched, it keeps its own
// title bar and buttons (the strip only tints it).
//
// Which windows: the setting `window-frames` (none, terminals, all), minus the applications
// listed in `window-frames-exclude` (ids or window classes). Never: dialogs and other
// transient windows, windows that are too small to carry a frame, maximised and fullscreen
// windows (a cut corner at the edge of the screen would only be a hole), and the theme's own
// console (it draws its own frame). Only for node themes (themeState.nodes).

import Cogl from 'gi://Cogl';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {GLSLEffect} from '../lib/shaderEffect.js';
import {NodeCanvas} from '../lib/nodeCanvas.js';
import {nodeColors} from '../lib/nodeColors.js';
import {themeState} from '../lib/themeState.js';

// Application ids and window classes (lower case) that are terminals.
const TERMINALS = new Set([
    'kitty', 'org.gnome.console', 'kgx', 'org.gnome.terminal', 'gnome-terminal-server', 'alacritty', 'foot',
    'org.wezfurlong.wezterm', 'wezterm', 'org.kde.konsole', 'konsole', 'xterm', 'ptyxis', 'org.gnome.ptyxis',
]);

// The window class of the theme's own console.
const CONSOLE_CLASS = 'org.gnomac.console';

const CUT = 16;     // the cut corner, px
const DEPTH = 9;    // the face behind
const STRIP = 34;   // the tinted strip
const TAG = 18;     // room above the frame for the tag
const MIN_WIDTH = 240;
const MIN_HEIGHT = 140;

const HOOK = Shell.SnippetHook?.FRAGMENT ?? Cogl.SnippetHook.FRAGMENT;

const DECLARATIONS = `
uniform vec2 size;     // the actor, px
uniform vec4 frame;    // the visible frame inside it: x, y, width, height
uniform float cut;     // the corner, px
`;

// After the texture is read: nothing in the cut triangle at the top right of the frame.
const CODE = `
vec2 p = cogl_tex_coord_in[0].st * size;
float x2 = frame.x + frame.z;
float y1 = frame.y;
if (p.x <= x2 && p.y >= y1 && p.x > x2 - cut && p.y < y1 + cut && (p.x - (x2 - cut)) > (p.y - y1))
    cogl_color_out = vec4(0.0);
`;

const CutEffect = GObject.registerClass(
class CutEffect extends GLSLEffect {
    _init(window) {
        super._init();
        this._window = window;
        this._loc = {};
        for (const name of ['size', 'frame', 'cut'])
            this._loc[name] = this.get_uniform_location(name);
        this.set_uniform_float(this._loc.cut, 1, [CUT]);
    }

    buildPipeline() {
        this.add_glsl_snippet(HOOK, DECLARATIONS, CODE, false);
    }

    vfunc_paint_target(node, paintContext) {
        const actor = this.get_actor();
        if (actor) {
            // The frame, relative to the actor (the client's shadow margin is outside it).
            const f = this._window.get_frame_rect();
            this.set_uniform_float(this._loc.size, 2, [actor.width, actor.height]);
            this.set_uniform_float(this._loc.frame, 4, [f.x - actor.x, f.y - actor.y, f.width, f.height]);
        }
        super.vfunc_paint_target(node, paintContext);
    }
});

class FramedWindow {
    // `tag`: the text on the top edge.
    constructor(window, actor, tag) {
        this.window = window;
        this.actor = actor;
        this.tag = tag;
        this._ids = [];
        this._actorIds = [];
        this._size = '';
        this.effect = new CutEffect(window);
        actor.add_effect_with_name('gnomac-window-cut', this.effect);
        const group = actor.get_parent();
        this.under = new St.DrawingArea({reactive: false});
        this.under.connect('repaint', area => this._paintUnder(area));
        this.over = new St.DrawingArea({reactive: false});
        this.over.connect('repaint', area => this._paintOver(area));
        group.insert_child_below(this.under, actor);
        group.insert_child_above(this.over, actor);

        for (const signal of ['position-changed', 'size-changed', 'notify::maximized-horizontally', 'notify::maximized-vertically',
            'notify::fullscreen', 'notify::minimized'])
            this._ids.push(window.connect(signal, () => this.sync()));
        this._ids.push(window.connect('notify::appears-focused', () => {
            this.over.queue_repaint();
            this.under.queue_repaint();
        }));
        for (const signal of ['notify::visible', 'notify::mapped', 'notify::position', 'notify::size'])
            this._actorIds.push(actor.connect(signal, () => this.sync()));
        this.sync();
    }

    // Maximised, fullscreen, minimised or too small: no frame, no cut.
    get _framed() {
        const w = this.window;
        const f = w.get_frame_rect();
        return !w.is_fullscreen() && !(w.maximized_horizontally && w.maximized_vertically) && !w.minimized &&
            f.width >= MIN_WIDTH && f.height >= MIN_HEIGHT;
    }

    // The face stays directly under its window and the contour directly over it, whatever the
    // shell does to the stacking (a raise or a lower moves the window actors, not these).
    restack() {
        const group = this.actor.get_parent();
        if (!group || !this.under || !this.over)
            return;
        if (this.under.get_parent() !== group)
            return;
        if (this.actor.get_previous_sibling() !== this.under)
            group.set_child_below_sibling(this.under, this.actor);
        if (this.actor.get_next_sibling() !== this.over)
            group.set_child_above_sibling(this.over, this.actor);
    }

    sync() {
        if (!this.under || !this.over)
            return;
        this.restack();
        const framed = this._framed;
        const visible = framed && this.actor.visible;
        this.under.visible = this.over.visible = visible;
        this.effect.enabled = framed;
        if (!visible)
            return;
        const f = this.window.get_frame_rect();
        this.under.set_position(f.x, f.y);
        this.under.set_size(f.width + DEPTH, f.height + DEPTH);
        this.over.set_position(f.x, f.y - TAG);
        this.over.set_size(f.width + DEPTH, f.height + DEPTH + TAG);
        // Redraw only when the size changed (a move is a new position, not a new picture).
        const size = `${f.width}x${f.height}`;
        if (size !== this._size) {
            this._size = size;
            this.under.queue_repaint();
            this.over.queue_repaint();
        }
        this.actor.queue_redraw();
    }

    _paintUnder(area) {
        const [w, h] = area.get_surface_size();
        const cr = area.get_context();
        const c = nodeColors();
        const nc = new NodeCanvas(cr, c);
        const bw = w - DEPTH;
        const bh = h - DEPTH;
        const face = nc.cut(0, 0, bw, bh, CUT, 'tr');
        nc.poly(face.map(([x, y]) => [x + DEPTH, y + DEPTH]), {fill: c.red, fillOp: this.window.appears_focused ? 0.10 : 0.05});
        nc.poly(face, {fill: c.void, fillOp: 0.97});
        cr.$dispose();
    }

    _paintOver(area) {
        const [w, h] = area.get_surface_size();
        const cr = area.get_context();
        const c = nodeColors();
        const nc = new NodeCanvas(cr, c);
        const bw = w - DEPTH;
        const bh = h - DEPTH - TAG;
        cr.translate(0, TAG);
        const focused = this.window.appears_focused;
        // The strip, tinted, and the contour: red when the window has the focus, steel otherwise.
        const line = focused ? c.neon : c.steel;
        nc.poly([[0, 0], [bw - CUT, 0], [bw, CUT], [bw, STRIP], [0, STRIP]], {fill: line, fillOp: focused ? 0.16 : 0.08});
        nc.poly(nc.cut(1, 1, bw - 2, bh - 2, CUT, 'tr'), {stroke: line, strokeOp: focused ? 1 : 0.55, sw: focused ? 2 : 1.2});
        nc.brackets(0, 0, bw, bh, 12, line);
        nc.text(0, -6, this.tag, {size: 11, fill: focused ? c.redLight : c.steel, weight: 700, ls: 2});
        cr.$dispose();
    }

    destroy() {
        for (const id of this._ids)
            this.window.disconnect(id);
        for (const id of this._actorIds)
            this.actor.disconnect(id);
        this._ids = [];
        this._actorIds = [];
        this.actor.remove_effect_by_name('gnomac-window-cut');
        this.effect = null;
        this.under?.destroy();
        this.over?.destroy();
        this.under = null;
        this.over = null;
    }
}

export class WindowFrames {
    constructor(extension) {
        this._extension = extension;
        this._settings = extension.getSettings();
        this._windows = new Map();
        this._seq = 0;
    }

    enable() {
        this._active = true;
        if (!themeState.nodes)
            return;
        this._createdId = global.display.connect('window-created', (_d, window) => {
            // The application is only known once the window is mapped.
            GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                if (this._active)
                    this._track(window);
                return GLib.SOURCE_REMOVE;
            });
        });
        // Raising and lowering windows moves their actors: put each frame back around its window.
        this._restackedId = global.display.connect('restacked', () => {
            for (const framed of this._windows.values())
                framed.restack();
        });
        this._settingIds = ['window-frames', 'window-frames-exclude'].map(key => this._settings.connect(`changed::${key}`, () => this._retrack()));
        this._retrack();
    }

    disable() {
        this._active = false;
        if (this._createdId) {
            global.display.disconnect(this._createdId);
            this._createdId = 0;
        }
        if (this._restackedId) {
            global.display.disconnect(this._restackedId);
            this._restackedId = 0;
        }
        for (const id of this._settingIds ?? [])
            this._settings.disconnect(id);
        this._settingIds = [];
        for (const window of [...this._windows.keys()])
            this._untrack(window);
        // (the settings object is the extension's and is closed with it: nothing may read it after this)
        this._settings = null;
    }

    // The setting changed: frame what is wanted now, unframe the rest.
    _retrack() {
        for (const window of [...this._windows.keys()]) {
            if (!this._wanted(window))
                this._untrack(window);
        }
        for (const actor of global.get_window_actors())
            this._track(actor.meta_window);
    }

    _ids(window) {
        const app = Shell.WindowTracker.get_default().get_window_app(window);
        return [(app?.get_id() ?? '').replace(/\.desktop$/, '').toLowerCase(), (window.get_wm_class() ?? '').toLowerCase()];
    }

    _isTerminal(window) {
        return this._ids(window).some(id => TERMINALS.has(id));
    }

    _wanted(window) {
        if (!this._active || !this._settings)
            return false;
        const scope = this._settings.get_string('window-frames');
        if (scope === 'none' || !window || window.get_window_type() !== Meta.WindowType.NORMAL || window.get_transient_for())
            return false;
        const ids = this._ids(window);
        // The theme's own console draws its own frame.
        if (ids.includes(CONSOLE_CLASS))
            return false;
        const excluded = this._settings.get_strv('window-frames-exclude').map(s => s.toLowerCase());
        if (ids.some(id => id && excluded.includes(id)))
            return false;
        return scope === 'all' || this._isTerminal(window);
    }

    _track(window) {
        if (!window || this._windows.has(window) || !this._wanted(window))
            return;
        const actor = window.get_compositor_private();
        if (!actor || !actor.get_parent())
            return;
        this._seq = this._seq % 99 + 1;
        const n = String(this._seq).padStart(2, '0');
        const app = Shell.WindowTracker.get_default().get_window_app(window);
        const name = String(this._isTerminal(window) ? themeState.label?.('terminal', 'TERMINAL') : (app?.get_name() ?? window.get_title() ?? ''))
            .toUpperCase().slice(0, 18);
        const tag = this._isTerminal(window) ? `TTY*${n}  //  ${name}` : `WIN  ${name}  ${n}`;
        const framed = new FramedWindow(window, actor, tag);
        this._windows.set(window, framed);
        framed._unmanagedId = window.connect('unmanaging', () => this._untrack(window));
    }

    _untrack(window) {
        const framed = this._windows.get(window);
        if (!framed)
            return;
        this._windows.delete(window);
        try {
            window.disconnect(framed._unmanagedId);
        } catch {
            // The window is already gone.
        }
        framed.destroy();
    }
}
