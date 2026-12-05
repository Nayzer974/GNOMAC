// "Force Quit Applications" (Super + Alt + Escape, ⌥⌘⎋ on macOS, and in the system menu): the open applications, one
// selected (the one in front at the start), and Force Quit, which asks once more before it kills every window of that
// application. For an application that no longer answers: what was not saved is lost.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {t} from '../lib/i18n.js';

const SHORTCUT_KEY = 'force-quit-shortcut';
const WIDTH = 420;
const LIST_HEIGHT = 300;

export class ForceQuit {
    constructor(extension) {
        this._extension = extension;
        this._settings = extension.getSettings();
        this._appSystem = Shell.AppSystem.get_default();
        this._root = null;
        this._grab = null;
        this._idleId = 0;
        this._openId = 0;
    }

    enable() {
        Main.wm.addKeybinding(SHORTCUT_KEY, this._settings, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP, () => this.toggle());
        this._stateId = this._appSystem.connect('app-state-changed', () => this._redraw());
        this._monitorsId = Main.layoutManager.connect('monitors-changed', () => this.close());
    }

    disable() {
        Main.wm.removeKeybinding(SHORTCUT_KEY);
        this._appSystem.disconnect(this._stateId);
        Main.layoutManager.disconnect(this._monitorsId);
        if (this._openId) {
            GLib.source_remove(this._openId);
            this._openId = 0;
        }
        this.close();
    }

    toggle() {
        if (this._root)
            this.close();
        else
            this.open();
    }

    // From a menu: once the menu has let go of the keyboard.
    openLater() {
        if (this._openId)
            return;
        this._openId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._openId = 0;
            this.open();
            return GLib.SOURCE_REMOVE;
        });
    }

    apps() {
        return this._appSystem.get_running().filter(app => app.get_windows().length > 0);
    }

    open() {
        if (this._root)
            return;
        const front = Shell.WindowTracker.get_default().focus_app;
        const apps = this.apps();
        this._selected = apps.includes(front) ? front : apps[0] ?? null;
        this._confirming = false;

        this._root = new St.Widget({name: 'gnomac-force-quit', reactive: true, x: 0, y: 0,
            width: global.stage.width, height: global.stage.height});
        const backdrop = new St.Widget({style_class: 'gnomac-displays-backdrop', reactive: true,
            width: global.stage.width, height: global.stage.height});
        backdrop.connect('button-press-event', () => {
            this.close();
            return Clutter.EVENT_STOP;
        });
        this._root.add_child(backdrop);
        this._card = new St.BoxLayout({style_class: 'gnomac-displays-card', orientation: Clutter.Orientation.VERTICAL,
            reactive: true, width: WIDTH});
        this._card.connect('button-press-event', () => Clutter.EVENT_STOP);
        this._root.add_child(this._card);
        this._root.connect('key-press-event', (_actor, event) => this._key(event.get_key_symbol()));
        Main.layoutManager.uiGroup.add_child(this._root);
        Main.layoutManager.uiGroup.set_child_above_sibling(this._root, null);
        this._grab = Main.pushModal(this._root, {actionMode: Shell.ActionMode.POPUP});
        if (!this._grab) {
            this.close();
            return;
        }
        // Never keep the keyboard and the pointer for a panel that failed to draw.
        try {
            this._render();
        } catch (e) {
            logError(e, 'GNOMAC force quit');
            this.close();
        }
    }

    close() {
        if (this._idleId) {
            GLib.source_remove(this._idleId);
            this._idleId = 0;
        }
        if (this._grab) {
            Main.popModal(this._grab);
            this._grab = null;
        }
        this._root?.destroy();
        this._root = null;
        this._card = null;
        this._selected = null;
    }

    _render() {
        const apps = this.apps();
        if (!apps.includes(this._selected)) {
            this._selected = apps[0] ?? null;
            this._confirming = false;
        }
        this._card.destroy_all_children();
        this._card.add_child(new St.Label({text: t('Force Quit Applications', 'Forcer à quitter des applications'),
            style_class: 'gnomac-displays-title'}));
        const hint = new St.Label({style_class: 'gnomac-displays-hint', text: this._confirming
            ? t(`Force “${this._selected?.get_name()}” to quit? Unsaved changes are lost.`,
                `Forcer « ${this._selected?.get_name()} » à quitter ? Ce qui n’est pas enregistré sera perdu.`)
            : t('If an app does not respond, select it and click Force Quit.',
                'Si une application ne répond plus, choisissez-la puis cliquez sur Forcer à quitter.')});
        hint.clutter_text.line_wrap = true;
        this._card.add_child(hint);

        const list = new St.BoxLayout({style_class: 'gnomac-forcequit-list', orientation: Clutter.Orientation.VERTICAL, x_expand: true});
        this._rows = [];
        for (const app of apps) {
            const row = new St.Button({style_class: 'gnomac-forcequit-row', x_expand: true, can_focus: false});
            const line = new St.BoxLayout({style_class: 'gnomac-forcequit-line', x_expand: true});
            line.add_child(app.create_icon_texture(24));
            const name = new St.Label({text: app.get_name(), y_align: Clutter.ActorAlign.CENTER, x_expand: true});
            name.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            line.add_child(name);
            row.set_child(line);
            if (app === this._selected)
                row.add_style_pseudo_class('selected');
            row.connect('clicked', () => this._select(app));
            row._app = app;
            this._rows.push(row);
            list.add_child(row);
        }
        if (!apps.length)
            list.add_child(new St.Label({text: t('No open application.', 'Aucune application ouverte.'), style_class: 'gnomac-displays-hint'}));
        const scroll = new St.ScrollView({overlay_scrollbars: true, x_expand: true,
            style: `max-height: ${LIST_HEIGHT}px;`});
        scroll.set_child(list);
        this._card.add_child(scroll);

        const buttons = new St.BoxLayout({style_class: 'gnomac-displays-row', x_align: Clutter.ActorAlign.END, x_expand: true});
        const cancel = new St.Button({label: t('Cancel', 'Annuler'), style_class: 'gnomac-displays-button', can_focus: false});
        cancel.connect('clicked', () => this.close());
        this._quit = new St.Button({
            label: this._confirming ? t('Confirm', 'Confirmer') : t('Force Quit', 'Forcer à quitter'),
            style_class: 'gnomac-displays-button gnomac-forcequit-quit', can_focus: false, reactive: !!this._selected});
        this._quit.connect('clicked', () => this.forceQuit());
        buttons.add_child(cancel);
        buttons.add_child(this._quit);
        this._card.add_child(buttons);

        // Centred on the monitor in use.
        const monitor = Main.layoutManager.monitors[global.display.get_current_monitor()] ?? Main.layoutManager.primaryMonitor;
        const [, , width, height] = this._card.get_preferred_size();
        this._card.set_position(Math.round(monitor.x + (monitor.width - width) / 2),
            Math.round(monitor.y + (monitor.height - height) / 2));
        global.stage.set_key_focus(this._root);
    }

    // Drawn again once the click that asked for it is over: a button must not be destroyed while it handles its click.
    _redraw() {
        if (!this._root || this._idleId)
            return;
        this._idleId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._idleId = 0;
            if (this._root)
                this._render();
            return GLib.SOURCE_REMOVE;
        });
    }

    _select(app) {
        this._selected = app;
        this._confirming = false;
        this._redraw();
    }

    // The first time asks, the second one kills.
    forceQuit() {
        if (!this._selected)
            return;
        if (!this._confirming) {
            this._confirming = true;
            this._redraw();
            return;
        }
        this._confirming = false;
        for (const window of this._selected.get_windows())
            window.kill();
        this.close();
    }

    _key(symbol) {
        const apps = this.apps();
        const at = apps.indexOf(this._selected);
        if (symbol === Clutter.KEY_Escape)
            this.close();
        else if ((symbol === Clutter.KEY_Down || symbol === Clutter.KEY_Up) && apps.length)
            this._select(apps[(at + (symbol === Clutter.KEY_Down ? 1 : apps.length - 1)) % apps.length]);
        else if (symbol === Clutter.KEY_Return || symbol === Clutter.KEY_KP_Enter)
            this.forceQuit();
        else
            return Clutter.EVENT_PROPAGATE;
        return Clutter.EVENT_STOP;
    }
}
