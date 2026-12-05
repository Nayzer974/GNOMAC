// The console of a node theme: a REAL terminal (VTE, GTK 4) with an interface drawn in the
// theme's own language instead of the application's: no title bar and no native buttons,
// a square dark face with a red contour and one cut corner, a tinted header strip with
// the code of the console, the colours of the theme (red, white, grey: no blue, green or
// violet), a prompt and fish's syntax colours in the same palette, a block cursor that
// blinks softly. Everything the terminal does is VTE's: the shell, the keyboard, the
// mouse, the scrollback, copy and paste, programs that draw on the whole screen.
//
// It is a separate program (the shell cannot host a GTK widget): the extension starts it
// (modules/console.js) with the theme in the environment variable GNOMAC_CONSOLE, a JSON
// object {name, code, scale, palette: {void, graph, red, neon, ink, steel}}; without it a
// neutral default is used. Run it by hand to try it:
//
//   gjs -m console/gnomac-console.js
//
// Keys: Ctrl+Shift+C / Ctrl+Shift+V copy and paste, Ctrl + / Ctrl - / Ctrl 0 zoom. The
// header moves the window; the square at its right closes it (so does Ctrl+D in the shell).

import Gdk from 'gi://Gdk?version=4.0';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk?version=4.0';
import Pango from 'gi://Pango';
import Vte from 'gi://Vte?version=3.91';

import {NodeCanvas} from '../lib/nodeCanvas.js';

export const APP_ID = 'org.gnomac.Console';

// The geometry of the mock-up's TTY*01 (1920 x 1080 composition), in mock pixels.
const FRAME = {width: 642, height: 478, depth: 9, cut: 16, strip: 34, margin: 18};

const DEFAULT_THEME = {
    name: 'CONSOLE', code: 'TTY*01', scale: 1,
    palette: {void: '#060708', graph: '#111315', red: '#e50925', neon: '#ff263f', ink: '#e8e5df', steel: '#777d80'},
};

function readTheme() {
    const theme = {...DEFAULT_THEME, palette: {...DEFAULT_THEME.palette}};
    try {
        const raw = GLib.getenv('GNOMAC_CONSOLE');
        if (raw) {
            const given = JSON.parse(raw);
            Object.assign(theme, {name: given.name ?? theme.name, code: given.code ?? theme.code,
                scale: Number.isFinite(given.scale) && given.scale > 0 ? given.scale : 1});
            Object.assign(theme.palette, given.palette ?? {});
        }
    } catch (e) {
        console.error(`GNOMAC console: bad GNOMAC_CONSOLE: ${e.message}`);
    }
    return theme;
}

const hex = c => (typeof c === 'string' ? c : `#${[c.r, c.g, c.b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}`);
const mixHex = (a, b, t) => {
    const p = s => [1, 3, 5].map(i => parseInt(hex(s).slice(i, i + 2), 16));
    const [x, y] = [p(a), p(b)];
    return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
};

function rgba(color) {
    const c = new Gdk.RGBA();
    c.parse(hex(color));
    return c;
}

// The 16 colours of the terminal: reds, whites and greys only. (Where a program means
// green or blue it gets a grey or a red: the meaning stays readable from the context.)
function ansi(p) {
    const light = mixHex(p.neon, p.ink, 0.35);
    return [
        p.graph, p.red, mixHex(p.ink, p.steel, 0.4), light, p.steel, p.neon, p.ink, mixHex(p.ink, p.steel, 0.5),
        mixHex(p.graph, p.steel, 0.3), p.neon, p.ink, mixHex(p.neon, p.ink, 0.5), mixHex(p.ink, p.steel, 0.25), mixHex(p.neon, p.ink, 0.2), '#ffffff', p.ink,
    ].map(rgba);
}

// What fish is told when it starts (--init-command: nothing is written to the user's config).
// The prompt is the directory and a red chevron; the syntax colours use the palette.
function fishInit(p) {
    const c = s => hex(s).slice(1);
    const light = c(mixHex(p.neon, p.ink, 0.35));
    return [
        'set -g fish_greeting',
        'function fish_prompt; set_color %s; echo -n (prompt_pwd); set_color %s; echo -n " ❯ "; set_color normal; end'.replace('%s', light).replace('%s', c(p.neon)),
        'function fish_right_prompt; end',
        `set -g fish_color_command ${c(p.neon)} --bold`,
        `set -g fish_color_param ${c(p.ink)}`,
        `set -g fish_color_error ${c(p.neon)} --underline`,
        `set -g fish_color_comment ${c(p.steel)}`,
        `set -g fish_color_quote ${light}`,
        `set -g fish_color_operator ${c(p.ink)} --bold`,
        `set -g fish_color_redirection ${light}`,
        `set -g fish_color_end ${c(p.steel)}`,
        `set -g fish_color_escape ${light}`,
        `set -g fish_color_keyword ${c(p.neon)}`,
        `set -g fish_color_option ${c(p.ink)}`,
        `set -g fish_color_normal ${c(p.ink)}`,
        `set -g fish_color_autosuggestion ${c(mixHex(p.graph, p.steel, 0.6))}`,
        `set -g fish_color_valid_path ${c(p.ink)} --underline`,
        `set -g fish_color_selection --background=${c(p.red)}`,
        `set -g fish_color_search_match --background=${c(mixHex(p.void, p.neon, 0.4))}`,
        `set -g fish_pager_color_prefix ${light}`,
        `set -g fish_pager_color_completion ${c(p.ink)}`,
        `set -g fish_pager_color_description ${c(p.steel)}`,
        `set -g fish_pager_color_progress ${c(p.steel)}`,
        `set -g fish_pager_color_selected_background --background=${c(p.red)}`,
    ].join('; ');
}

// The user's login shell (what any terminal starts), not the SHELL of whoever launched this.
const userShell = () => Vte.get_user_shell() || GLib.getenv('SHELL') || '/bin/sh';

function shellCommand(p) {
    const shell = userShell();
    if (GLib.path_get_basename(shell) === 'fish')
        return [shell, '--init-command', fishInit(p)];
    return [shell];
}

const Console = class {
    constructor(app, theme) {
        this.theme = theme;
        const k = theme.scale;
        this.k = k;
        const p = theme.palette;
        this.colors = {void: p.void, graph: p.graph, red: p.red, neon: p.neon, ink: p.ink, steel: p.steel,
            empty: mixHex(p.graph, p.steel, 0.28), redLight: mixHex(p.neon, p.ink, 0.35)};

        this.window = new Gtk.ApplicationWindow({
            application: app, title: `${theme.code} // ${theme.name}`, decorated: false, resizable: true,
            default_width: Math.round((FRAME.width + FRAME.depth) * k), default_height: Math.round((FRAME.height + FRAME.depth) * k),
        });
        this.window.add_css_class('gnomac-console');

        // The drawn frame under, the terminal over it, inside the margins of the mock-up.
        const overlay = new Gtk.Overlay();
        this.frame = new Gtk.DrawingArea({hexpand: true, vexpand: true});
        this.frame.set_draw_func((_a, cr, w, h) => this._draw(cr, w, h));
        overlay.set_child(this.frame);

        this.term = new Vte.Terminal({hexpand: true, vexpand: true, scrollback_lines: 10000, scroll_on_keystroke: true,
            allow_hyperlink: true, audible_bell: false});
        this.term.set_colors(rgba(p.ink), rgba(p.void), ansi(p));
        this.term.set_color_cursor(rgba(p.neon));
        this.term.set_color_cursor_foreground(rgba(p.void));
        this.term.set_color_highlight(rgba(p.red));
        this.term.set_color_highlight_foreground(rgba(p.ink));
        this.term.set_cursor_shape(Vte.CursorShape.BLOCK);
        this.term.set_cursor_blink_mode(Vte.CursorBlinkMode.ON);
        this.term.set_font(Pango.FontDescription.from_string(this._font()));
        this.term.set_font_scale(k);
        this.term.set_cell_height_scale(1.45);
        this.term.set_mouse_autohide(true);
        this.term.set_bold_is_bright(false);
        this.term.add_css_class('gnomac-console-vte');

        const box = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL});
        box.append(this.term);
        box.set_margin_top(Math.round((FRAME.strip + 10) * k));
        box.set_margin_start(Math.round(FRAME.margin * k));
        box.set_margin_end(Math.round((FRAME.margin + FRAME.depth) * k));
        box.set_margin_bottom(Math.round((FRAME.margin + FRAME.depth) * k));
        overlay.add_overlay(box);
        this.window.set_child(overlay);

        this._keys();
        this._header();
        this.window.connect('notify::is-active', () => this.frame.queue_draw());
        this.term.connect('child-exited', () => this.window.close());
        this.term.connect('window-title-changed', () => this.frame.queue_draw());
        // The size shown in the header follows the terminal's (a very light poll: one comparison a second).
        this._size = '';
        this._sizeId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
            const now = `${this.term.get_column_count()}×${this.term.get_row_count()}`;
            if (now !== this._size) {
                this._size = now;
                this.frame.queue_draw();
            }
            return GLib.SOURCE_CONTINUE;
        });
        this.window.connect('destroy', () => GLib.source_remove(this._sizeId));
        this._spawn();
    }

    _font() {
        // Same preference as the user's terminal: a Nerd Font when there is one.
        const context = this.window.get_pango_context();
        const families = new Set(context.get_font_map().list_families().map(f => f.get_name()));
        for (const family of ['MesloLGS NF', 'MesloLGS Nerd Font Mono', 'MesloLGM Nerd Font Mono', 'JetBrains Mono', 'DejaVu Sans Mono', 'Monospace']) {
            if (families.has(family))
                return `${family} 10`;
        }
        return 'Monospace 10';
    }

    _spawn() {
        const env = GLib.get_environ();
        const set = (name, value) => {
            const i = env.findIndex(e => e.startsWith(`${name}=`));
            if (i >= 0)
                env[i] = `${name}=${value}`;
            else
                env.push(`${name}=${value}`);
        };
        set('TERM', 'xterm-256color');
        set('COLORTERM', 'truecolor');
        this.term.spawn_async(Vte.PtyFlags.DEFAULT, GLib.get_home_dir(), shellCommand(this.theme.palette), env,
            GLib.SpawnFlags.DEFAULT, null, -1, null, (_t, _pid, error) => {
                if (error) {
                    console.error(`GNOMAC console: cannot start the shell: ${error.message}`);
                    this.window.close();
                }
            });
    }

    _keys() {
        const controller = new Gtk.ShortcutController();
        controller.set_propagation_phase(Gtk.PropagationPhase.CAPTURE);
        const add = (trigger, action) => controller.add_shortcut(new Gtk.Shortcut({
            trigger: Gtk.ShortcutTrigger.parse_string(trigger),
            action: Gtk.CallbackAction.new(() => {
                action();
                return true;
            }),
        }));
        add('<Control><Shift>c', () => this.term.copy_clipboard_format(Vte.Format.TEXT));
        add('<Control><Shift>v', () => this.term.paste_clipboard());
        const zoom = delta => {
            this.term.set_font_scale(delta === 0 ? this.k : Math.max(0.5, Math.min(3, this.term.get_font_scale() + delta)));
            this.frame.queue_draw();
        };
        add('<Control>plus', () => zoom(0.1));
        add('<Control>equal', () => zoom(0.1));
        add('<Control>minus', () => zoom(-0.1));
        add('<Control>0', () => zoom(0));
        this.term.add_controller(controller);
    }

    // Where the header's close square is, in window pixels.
    _closeBox() {
        const k = this.k;
        const w = this.window.get_width() - FRAME.depth * k;
        return {x: w - 30 * k, y: 9 * k, size: 16 * k};
    }

    // The header: a click on the square closes, a press anywhere else on the strip moves the window.
    _header() {
        const click = new Gtk.GestureClick({button: 0});
        click.connect('pressed', (gesture, _n, x, y) => {
            const k = this.k;
            if (y > FRAME.strip * k)
                return;
            const box = this._closeBox();
            if (gesture.get_current_button() === 1 && x >= box.x - 4 && x <= box.x + box.size + 4 && y >= box.y - 4 && y <= box.y + box.size + 4) {
                this.window.close();
                return;
            }
            const event = gesture.get_current_event();
            const surface = this.window.get_surface();
            if (event && surface?.begin_move)
                surface.begin_move(event.get_device(), gesture.get_current_button(), x, y, event.get_time());
        });
        this.frame.add_controller(click);
    }

    // The frame, in the shape of the mock-up's TTY*01 (the same drawing as a node of the desktop).
    _draw(cr, width, height) {
        const k = this.k;
        const c = this.colors;
        const nc = new NodeCanvas(cr, c);
        cr.scale(k, k);
        const w = width / k - FRAME.depth;
        const h = height / k - FRAME.depth;
        const {cut, strip, depth} = FRAME;
        const face = nc.cut(0, 0, w, h, cut, 'tr');
        nc.poly(face.map(([x, y]) => [x + depth, y + depth]), {fill: c.red, fillOp: 0.10});
        nc.poly(face, {fill: c.void, fillOp: 1});
        const active = this.window.is_active;
        nc.poly([[0, 0], [w - cut, 0], [w, cut], [w, strip], [0, strip]], {fill: c.neon, fillOp: active ? 0.18 : 0.08});
        nc.poly(nc.cut(1, 1, w - 2, h - 2, cut, 'tr'), {stroke: c.neon, strokeOp: active ? 1 : 0.55, sw: 2});
        nc.brackets(0, 0, w, h, 16);
        nc.text(14, 23, `${this.theme.code}  //  ${String(this.theme.name).toUpperCase()}`, {size: 13, fill: c.ink, weight: 700, ls: 2.5});
        const shell = GLib.path_get_basename(userShell()).toUpperCase();
        nc.text(w - 40, 23, `${shell}  ·  ${this._size || '—'}`, {size: 9, fill: c.steel, weight: 500, ls: 1.5, anchor: 'end'});
        nc.rect(w - 30, 9, 16, 16, null, {stroke: c.ink, sw: 1.5});
        nc.line(w - 26, 13, w - 18, 21, c.ink, 1, 1.5);
        nc.line(w - 18, 13, w - 26, 21, c.ink, 1, 1.5);
    }

    present() {
        this.window.present();
    }
};

const css = new Gtk.CssProvider();
css.load_from_string(`
window.gnomac-console, window.gnomac-console > * { background: transparent; box-shadow: none; border: none; }
window.gnomac-console { border-radius: 0; }
.gnomac-console-vte { padding: 0; }
`);

const app = new Gtk.Application({application_id: APP_ID, flags: Gio.ApplicationFlags.NON_UNIQUE});
app.connect('activate', () => {
    Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), css, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
    new Console(app, readTheme()).present();
});
app.run([]);
