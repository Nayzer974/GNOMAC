// A menu bar on every screen but the primary one, as on macOS: the focused
// app's name on the left, the clock on the right. GNOME's own panel only
// exists on the primary monitor, so without this the other screens have none.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import Pango from 'gi://Pango';

import {t} from '../lib/i18n.js';
import {fontPx, nodeOffset, nodeScale} from '../lib/nodeMetrics.js';
import {NodeCanvas} from '../lib/nodeCanvas.js';
import {nodeColors} from '../lib/nodeColors.js';
import {themeState} from '../lib/themeState.js';

const FALLBACK_HEIGHT = 26;

export class SecondaryBars {
    constructor(extension) {
        this._extension = extension;
        this._bars = [];
    }

    enable() {
        this._tracker = Shell.WindowTracker.get_default();
        this._focusId = this._tracker.connect('notify::focus-app', () => this._syncApp());
        this._monitorsId = Main.layoutManager.connect('monitors-changed', () => this._build());
        this._build();
    }

    disable() {
        if (this._focusId) {
            this._tracker.disconnect(this._focusId);
            this._focusId = 0;
        }
        if (this._monitorsId) {
            Main.layoutManager.disconnect(this._monitorsId);
            this._monitorsId = 0;
        }
        this._clear();
        this._tracker = null;
    }

    _clear() {
        if (this._clockTimeout) {
            GLib.source_remove(this._clockTimeout);
            this._clockTimeout = 0;
        }
        for (const {actor} of this._bars) {
            Main.layoutManager.removeChrome(actor);
            actor.destroy();
        }
        this._bars = [];
    }

    _build() {
        this._clear();
        const height = Main.panel?.height || FALLBACK_HEIGHT;
        Main.layoutManager.monitors.forEach((monitor, index) => {
            if (index === Main.layoutManager.primaryIndex)
                return;
            if (themeState.nodes) {
                this._buildNode(monitor, index);
                return;
            }
            const actor = new St.BoxLayout({
                style_class: 'gnomac-secondary-bar',
                x: monitor.x, y: monitor.y, width: monitor.width, height,
                reactive: false,
            });
            const app = new St.Label({style_class: 'gnomac-secondary-app', y_align: Clutter.ActorAlign.CENTER});
            const spacer = new St.Widget({x_expand: true});
            const clock = new St.Label({style_class: 'gnomac-secondary-clock', y_align: Clutter.ActorAlign.CENTER});
            actor.add_child(app);
            actor.add_child(spacer);
            actor.add_child(clock);
            // Room is kept for it, and it steps aside for a full-screen window.
            Main.layoutManager.addChrome(actor, {affectsStruts: true, trackFullscreen: true});
            this._bars.push({actor, app, clock});
        });
        this._syncApp();
        this._updateClock();
    }

    // The bar of a node theme on another display (EXTENDED MODE): compact, 40 px of the mock-up. The
    // brand and the display on the left, the date and the time in the notch, the workspaces (the
    // active one red) and the size of the display on the right; the notched line under it is drawn by
    // lib/hudOverlay.js. No seconds, no link: this display is for the applications.
    _buildNode(monitor, index) {
        const k = nodeScale(monitor.width, monitor.height);
        const side = nodeOffset(monitor.width, k) + 40 * k;
        const px = n => `${(n * k).toFixed(1)}px`;
        const fs = n => `${fontPx(n, k).toFixed(1)}px`;     // a font size: never under the legibility floor
        const actor = new St.Widget({style_class: 'gnomac-secondary-bar gnomac-secondary-node', x: monitor.x, y: monitor.y,
            width: monitor.width, height: Math.round(38 * k), reactive: false});
        const label = (cls, style) => {
            const l = new St.Label({style_class: cls, y_align: Clutter.ActorAlign.CENTER});
            l.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
            l.set_style(style);
            actor.add_child(l);
            return l;
        };
        const brand = label('gnomac-brand-label', `font-size: ${fs(12)}; letter-spacing: ${px(2.5)}; font-weight: 600;`);
        brand.text = `${(themeState.brand?.name || 'GNOMAC').toUpperCase()}  ::  ${t('DISPLAY', 'ÉCRAN')} ${index + 1}  ·  ${t('EXTENDED', 'ÉTENDU')}`;
        const date = label('gnomac-clock-date', `font-size: ${fs(11)}; letter-spacing: ${px(2)}; padding-right: 0;`);
        const time = label('gnomac-clock', `font-size: ${fs(22)}; letter-spacing: ${px(3)}; font-weight: 700; padding: 0;`);
        const size = label('gnomac-clock-date', `font-size: ${fs(11)}; letter-spacing: ${px(1.5)}; padding-right: 0;`);
        size.text = `${monitor.width}×${monitor.height}`;
        const space = label('gnomac-clock-date', `font-size: ${fs(10)}; letter-spacing: ${px(1.5)}; padding-right: 0;`);
        // The workspaces: one cell each, the active one red.
        const cells = new St.DrawingArea({reactive: false});
        actor.add_child(cells);
        cells.connect('repaint', area => {
            const [, h] = area.get_surface_size();
            const cr = area.get_context();
            const c = nodeColors();
            const nc = new NodeCanvas(cr, c);
            const wm = global.workspace_manager;
            const current = wm?.get_active_workspace();
            if (!current) {
                cr.$dispose();
                return;
            }
            const n = wm.n_workspaces;
            const active = current.index();
            for (let i = 0; i < n; i++)
                nc.rect(i * 28 * k, (h - 8 * k) / 2, 22 * k, 8 * k, i === active ? c.neon : c.empty);
            cr.$dispose();
        });
        const place = () => {
            // (during the shell's teardown the workspaces are gone before the bar is)
            const wm = global.workspace_manager;
            const current = wm?.get_active_workspace();
            if (!current || !actor.get_stage())
                return;
            const centre = actor.height / 2;
            const at = (l, x, anchor = 'start') => {
                const [, lw] = l.get_preferred_width(-1);
                const [, lh] = l.get_preferred_height(-1);
                l.set_position(Math.round(anchor === 'end' ? x - lw : anchor === 'middle' ? x - lw / 2 : x), Math.round(centre - lh / 2));
                return lw;
            };
            const mid = monitor.width / 2;
            at(brand, side);
            const tw = at(time, mid, 'middle');
            at(date, mid - tw / 2 - 28 * k, 'end');
            const sw = at(size, monitor.width - side, 'end');
            const n = wm.n_workspaces;
            const cw = Math.max(1, n * 28 * k - 6 * k);
            cells.set_size(Math.round(cw), Math.round(12 * k));
            cells.set_position(Math.round(monitor.width - side - sw - 30 * k - cw), Math.round(centre - 6 * k));
            space.text = `${t('SPACE', 'ESPACE')} ${current.index() + 1}`;
            at(space, monitor.width - side - sw - 30 * k - cw - 16 * k, 'end');
            cells.queue_repaint();
        };
        Main.layoutManager.addChrome(actor, {affectsStruts: true, trackFullscreen: true});
        this._bars.push({actor, node: {date, time, place}});
        // (the labels have a size once they are on the stage)
        let later = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            later = 0;
            place();
            return GLib.SOURCE_REMOVE;
        });
        const wm = global.workspace_manager;
        const ids = [wm.connect('active-workspace-changed', place), wm.connect('notify::n-workspaces', place)];
        actor.connect('destroy', () => {
            if (later)
                GLib.source_remove(later);
            for (const id of ids)
                wm.disconnect(id);
        });
    }

    _syncApp() {
        const app = this._tracker?.focus_app;
        const name = app ? app.get_name() : t('Desktop', 'Bureau');
        for (const bar of this._bars) {
            if (bar.app)
                bar.app.text = name;
        }
    }

    _updateClock() {
        if (!this._bars.length)
            return;
        const now = GLib.DateTime.new_now_local();
        for (const bar of this._bars) {
            if (bar.node) {
                // The time of a node header: the date and the time, once a minute.
                bar.node.date.text = now.format('%a %d %b').toUpperCase().replace(/\./g, '');
                bar.node.time.text = now.format('%H:%M');
                bar.node.place();
            } else {
                bar.clock.text = now.format('%a %-d %b  %H:%M');
            }
        }
        // Re-arm on the next minute boundary.
        this._clockTimeout = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 60 - now.get_second(), () => {
            this._clockTimeout = 0;
            this._updateClock();
            return GLib.SOURCE_REMOVE;
        });
    }
}
