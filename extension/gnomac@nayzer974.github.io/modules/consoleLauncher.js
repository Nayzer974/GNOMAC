// Starts the console and puts its window where the mock-up has it: the free zone of the node desktop.
// The setting `console-program` says which: kitty (the default: the user's own terminal, whose colours the
// theme already sets, framed by the window frames like any terminal) or the theme's built-in console
// (console/gnomac-console.js, a GTK 4 + VTE program that draws its own frame and gets the theme in its
// environment). The shell only starts it, finds its window and moves it once: from then on it is an
// ordinary window. Super+Return opens it, or brings it forward.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {consoleZone, nodeScale} from '../lib/nodeMetrics.js';
import {themeState} from '../lib/themeState.js';

const SHORTCUT_KEY = 'console-shortcut';
const WM_CLASS = 'org.gnomac.console';
// The window is a little larger than the frame: its face behind (9 px, see console/gnomac-console.js).
const DEPTH = 9;

const hex = c => `#${[c.r, c.g, c.b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

export class ConsoleLauncher {
    constructor(extension) {
        this._extension = extension;
        this._settings = extension.getSettings();
        this._process = null;
        this._kittyPids = new Set();
        this._placed = new WeakSet();
    }

    enable() {
        this._extension.consoleLauncher = this;
        Main.wm.addKeybinding(SHORTCUT_KEY, this._settings, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW, () => this.open());
        // 'map' comes before the window is shown: it is put in its zone before anybody sees it elsewhere.
        this._mapId = global.window_manager.connect('map', (_wm, actor) => this._place(actor.meta_window));
    }

    disable() {
        Main.wm.removeKeybinding(SHORTCUT_KEY);
        if (this._mapId) {
            global.window_manager.disconnect(this._mapId);
            this._mapId = 0;
        }
        // (a console that is open stays open: it is a program of its own)
        this._process = null;
        if (this._extension.consoleLauncher === this)
            this._extension.consoleLauncher = null;
    }

    // kitty if it is asked for and installed, else the built-in console.
    _program() {
        return this._settings.get_string('console-program') === 'kitty' && GLib.find_program_in_path('kitty') ? 'kitty' : 'builtin';
    }

    _isConsole(window) {
        if ((window.get_wm_class() ?? '').toLowerCase() === WM_CLASS)
            return true;
        // (the kitty this module started is told apart from the user's other kitty windows by its process)
        return this._kittyPids.has(window.get_pid());
    }

    _windows() {
        return global.get_window_actors().map(a => a.meta_window).filter(w => this._isConsole(w));
    }

    // Brings the console forward, or starts it.
    open() {
        const [window] = this._windows();
        if (window) {
            Main.activateWindow(window);
            return;
        }
        if (this._process)
            return;
        if (this._program() === 'kitty') {
            this._openKitty();
            return;
        }
        try {
            const monitor = Main.layoutManager.primaryMonitor;
            const palette = themeState.palette;
            const launcher = Gio.SubprocessLauncher.new(Gio.SubprocessFlags.NONE);
            launcher.setenv('GNOMAC_CONSOLE', JSON.stringify({
                name: (themeState.brand?.name || 'CONSOLE').toUpperCase(),
                code: 'TTY*01',
                scale: monitor ? nodeScale(monitor.width, monitor.height) : 1,
                palette: palette ? {void: hex(palette.shade), graph: hex(palette.surface), red: hex(palette.red ?? palette.accent),
                    neon: hex(palette.accent), ink: hex(palette.ink), steel: hex(palette.steel ?? palette.ink)} : undefined,
            }), true);
            const process = launcher.spawnv(['gjs', '-m', `${this._extension.path}/console/gnomac-console.js`]);
            this._process = process;
            process.wait_async(null, () => {
                if (this._process === process)
                    this._process = null;
            });
        } catch (e) {
            logError(e, 'GNOMAC console: cannot start it');
        }
    }

    // kitty, with the user's own configuration (the theme's colours are in it while a theme is on).
    _openKitty() {
        try {
            const process = Gio.Subprocess.new(['kitty'], Gio.SubprocessFlags.NONE);
            const pid = Number(process.get_identifier());
            this._kittyPids.add(pid);
            this._process = process;
            process.wait_async(null, () => {
                this._kittyPids.delete(pid);
                if (this._process === process)
                    this._process = null;
            });
        } catch (e) {
            logError(e, 'GNOMAC console: cannot start kitty');
        }
    }

    // The zone of the node desktop, on the primary monitor: moved once, when the window appears.
    _place(window) {
        if (!window || this._placed.has(window) || !this._isConsole(window))
            return;
        this._placed.add(window);
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor)
            return;
        const zone = consoleZone(monitor.width, monitor.height);
        if ((window.get_wm_class() ?? '').toLowerCase() !== WM_CLASS) {
            // A framed terminal (modules/windowFrames.js): the tag sits above the window and the face behind it,
            // so the window is a little smaller than the zone.
            const k = zone.scale;
            window.move_resize_frame(true, monitor.x + zone.x, monitor.y + zone.y + Math.round(18 * k),
                zone.width - Math.round(9 * k), zone.height - Math.round(27 * k));
            return;
        }
        window.move_resize_frame(true, monitor.x + zone.x, monitor.y + zone.y,
            zone.width + Math.round(DEPTH * zone.scale), zone.height + Math.round(DEPTH * zone.scale));
    }
}
