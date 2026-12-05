// Rounded corners on every window, as revo-shell's desktop has them (Hyprland, 14 px): the corners of each window's frame
// are cut, square applications included; what lies outside the frame (the shadow an application draws) is left as it
// is. Maximised and full screen windows keep their square corners. The shape follows the glass setting (continuous or
// circular corners). When the "Rounded Window Corners" extension is on, it does the job and this stays idle; so does it
// under a complete theme, which gives the windows its own shape (modules/windowFrames.js).

import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {ExtensionState} from 'resource:///org/gnome/shell/misc/extensionUtils.js';

import {offscreenAxis} from '../lib/glass.js';
import {TOKENS} from '../lib/glassTokens.js';
import {themeState} from '../lib/themeState.js';
import {GLSLEffect} from '../lib/shaderEffect.js';

const FRAGMENT_HOOK = Shell.SnippetHook?.FRAGMENT ?? Cogl.SnippetHook.FRAGMENT;
const OTHER = ['rounded-window-corners@fxgn', 'rounded-window-corners@yilozt', 'Rounded_Corners@lennart-k'];
export const EFFECT_NAME = 'gnomac-window-corners';

const DECLARATIONS = `
uniform vec2 size;        // the window actor
uniform vec2 canvas;      // the picture the effect paints, a little larger
uniform vec2 canvas_off;  // where the actor starts in it
uniform vec4 frame;       // the window's frame in the actor: x, y, width, height
uniform float radius;
uniform float exponent;   // 2 = circular corners, more = continuous

float corner_sd(vec2 p, vec2 b, float r, float n) {
    float e = min(r * 0.29289322 / (1.0 - pow(2.0, -1.0 / n)), min(b.x, b.y));
    vec2 q = abs(p) - b + vec2(e);
    vec2 c = max(q, 0.0);
    if (c.x <= 0.0 || c.y <= 0.0)
        return min(max(q.x, q.y), 0.0) + max(c.x, c.y) - e;
    float len = pow(pow(c.x, n) + pow(c.y, n), 1.0 / n);
    return (len - e) / max(length(pow(c / len, vec2(n - 1.0))), 0.001);
}
`;

// Only the pixels of the frame are masked (premultiplied: the whole colour); the rest of the actor is untouched.
const CODE = `
vec2 px = cogl_tex_coord_in[0].st * canvas - canvas_off;
vec2 half_size = frame.zw * 0.5;
vec2 from_centre = px - frame.xy - half_size;
if (radius > 0.0 && all(lessThanEqual(abs(from_centre), half_size)))
    cogl_color_out *= 1.0 - smoothstep(-0.5, 0.5, corner_sd(from_centre, half_size, radius, exponent));
`;

const CornerEffect = GObject.registerClass(
class GnomacWindowCornerEffect extends GLSLEffect {
    _init(radius, exponent) {
        super._init();
        this._radius = radius;
        this._exponent = exponent;
        this._locations = {};
        for (const name of ['size', 'canvas', 'canvas_off', 'frame', 'radius', 'exponent'])
            this._locations[name] = this.get_uniform_location(name);
    }

    buildPipeline() {
        this.add_glsl_snippet(FRAGMENT_HOOK, DECLARATIONS, CODE, false);
    }

    vfunc_paint_target(node, paintContext) {
        const actor = this.get_actor();
        const window = actor?.meta_window;
        if (window) {
            const buffer = window.get_buffer_rect();
            const frame = window.get_frame_rect();
            const [, targetWidth, targetHeight] = this.get_target_size();
            const [x, y] = actor.get_transformed_position();
            const [width, height] = actor.get_transformed_size();
            const scale = actor.get_resource_scale();
            const across = offscreenAxis(x, width, actor.width, targetWidth / scale);
            const down = offscreenAxis(y, height, actor.height, targetHeight / scale);
            // (the actor shows the buffer; the frame sits inside it)
            const kx = actor.width / Math.max(1, buffer.width);
            const ky = actor.height / Math.max(1, buffer.height);
            const l = this._locations;
            this.set_uniform_float(l.size, 2, [actor.width, actor.height]);
            this.set_uniform_float(l.canvas, 2, [across[0], down[0]]);
            this.set_uniform_float(l.canvas_off, 2, [across[1], down[1]]);
            this.set_uniform_float(l.frame, 4, [(frame.x - buffer.x) * kx, (frame.y - buffer.y) * ky, frame.width * kx, frame.height * ky]);
            this.set_uniform_float(l.radius, 1, [this._radius]);
            this.set_uniform_float(l.exponent, 1, [this._exponent]);
        }
        super.vfunc_paint_target(node, paintContext);
    }
});

const TYPES = [Meta.WindowType.NORMAL, Meta.WindowType.DIALOG, Meta.WindowType.MODAL_DIALOG];

export class WindowCorners {
    constructor(extension) {
        this._extension = extension;
        this._settings = extension.getSettings();
        this._windows = new Map();
        this._createdId = 0;
        this._stateId = 0;
    }

    enable() {
        this._radius = this._settings.get_int('window-corner-radius');
        this._exponent = this._settings.get_string('glass-corners') === 'continuous' ? TOKENS.cornerExponent : 2;
        this._stateId = Main.extensionManager.connect('extension-state-changed', (_m, other) => {
            if (OTHER.includes(other.uuid))
                this._sync();
        });
        this._createdId = global.display.connect('window-created', (_d, window) => this._watch(window));
        this._sync();
    }

    disable() {
        if (this._createdId)
            global.display.disconnect(this._createdId);
        if (this._stateId)
            Main.extensionManager.disconnect(this._stateId);
        this._createdId = this._stateId = 0;
        for (const window of [...this._windows.keys()])
            this._forget(window);
    }

    // Is another extension already rounding the windows?
    otherInCharge() {
        return OTHER.some(uuid => Main.extensionManager.lookup(uuid)?.state === ExtensionState.ACTIVE);
    }

    _sync() {
        const idle = this.otherInCharge();
        if (idle && !this._said) {
            this._said = true;
            console.log('GNOMAC window corners (info): another extension rounds the windows, left to it');
        }
        for (const actor of global.get_window_actors())
            this._watch(actor.meta_window);
        for (const window of this._windows.keys())
            this._update(window);
    }

    _watch(window) {
        if (this._windows.has(window) || !TYPES.includes(window.get_window_type()))
            return;
        const actor = window.get_compositor_private();
        if (!actor)
            return;
        const ids = [
            [window, window.connect('notify::fullscreen', () => this._update(window))],
            [window, window.connect('notify::maximized-horizontally', () => this._update(window))],
            [window, window.connect('notify::maximized-vertically', () => this._update(window))],
            [window, window.connect('unmanaged', () => this._forget(window))],
            [actor, actor.connect('destroy', () => this._forget(window, true))],
        ];
        this._windows.set(window, {actor, ids, effect: null});
        this._update(window);
    }

    _update(window) {
        const entry = this._windows.get(window);
        if (!entry)
            return;
        // (a complete theme shapes the windows itself: modules/windowFrames.js)
        const square = !!themeState.id || this.otherInCharge() || window.is_fullscreen() ||
            (window.maximized_horizontally && window.maximized_vertically);
        if (square) {
            if (entry.effect)
                entry.actor.remove_effect(entry.effect);
            entry.effect = null;
        } else if (!entry.effect) {
            entry.effect = new CornerEffect(this._radius, this._exponent);
            entry.actor.add_effect_with_name(EFFECT_NAME, entry.effect);
        }
    }

    _forget(window, actorGone = false) {
        const entry = this._windows.get(window);
        if (!entry)
            return;
        this._windows.delete(window);
        for (const [object, id] of entry.ids) {
            if (!(actorGone && object === entry.actor))
                object.disconnect(id);
        }
        if (!actorGone && entry.effect)
            entry.actor.remove_effect(entry.effect);
    }
}
