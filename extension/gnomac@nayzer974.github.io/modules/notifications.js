// macOS notification banners: top-right corner, rounded Liquid Glass card
// that slides in under the menu bar. GNOME's banner logic (actions, reply,
// expansion, queueing) is untouched; only placement and material change.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {GlassSurface, clearGlassParams, glassBlur} from '../lib/glass.js';
import {installOpenFallback, removeOpenFallback} from '../lib/notificationOpen.js';
import {notificationCategory} from '../lib/hudText.js';
import {themeState} from '../lib/themeState.js';
import {createHudFrame} from '../lib/hudFrame.js';
import {NodeCanvas} from '../lib/nodeCanvas.js';
import {nodeColors} from '../lib/nodeColors.js';

// How far the face behind a node banner sits from its face (the volume of a node).
const NODE_DEPTH = 9;

const RADIUS = 20;

export class Notifications {
    constructor(extension) {
        this._settings = extension.getSettings();
    }

    enable() {
        // Clicking a banner opens the app even when GNOME cannot find its window.
        installOpenFallback();
        const tray = Main.messageTray;
        this._oldAlignment = tray.bannerAlignment;
        tray.bannerAlignment = Clutter.ActorAlign.END;
        // (a node theme's banner has its own class: none of the glass banner's rules apply to it)
        tray.add_style_class_name(themeState.nodes ? 'gnomac-notifications-node' : 'gnomac-notifications');

        const bin = tray._bannerBin;
        if (themeState.nodes) {
            // A node theme's banner is the MSG node when it asks for attention: solid red, cut
            // corner, a face behind it. Drawn, not glass (the banner keeps its own widgets).
            this._glass = new St.DrawingArea({reactive: false, opacity: 0});
            this._glass.connect('repaint', area => this._paintFace(area));
            tray.insert_child_below(this._glass, bin);
        } else {
            this._glass = new GlassSurface({
                backdrop: 'windows',
                blur: Math.max(glassBlur(this._settings), 40),
                glass: clearGlassParams(this._settings, RADIUS),
            });
            this._glass.opacity = 0;
            tray.insert_child_below(this._glass, bin);
        }
        // A complete theme's HUD frame on the banner.
        if (themeState.hud && !themeState.nodes) {
            this._hud = createHudFrame({arm: 10});
            this._hud.opacity = 0;
            tray.insert_child_above(this._hud, this._glass);
        }
        this._trayGone = false;
        this._goneId = bin.connect('destroy', () => (this._trayGone = true));

        // y and opacity are animated by GNOME (slide-in): those notifications
        // arrive from the frame clock, so syncing right away is safe.
        // Allocation changes arrive mid-layout and are deferred.
        this._ids = [
            bin.connect('notify::y', () => this._sync()),
            bin.connect('notify::opacity', () => this._sync()),
            bin.connect('notify::visible', () => this._sync()),
            bin.connect('notify::allocation', () => this._syncLater()),
            bin.connect('child-added', () => this._syncLater()),
            bin.connect('child-removed', () => this._syncLater()),
        ];
        this._sync();
    }

    disable() {
        removeOpenFallback();
        const tray = Main.messageTray;
        const bin = tray._bannerBin;
        if (!this._trayGone) {
            for (const id of [...this._ids ?? [], this._goneId])
                bin.disconnect(id);
        }
        this._ids = [];
        if (this._later) {
            global.compositor.get_laters().remove(this._later);
            this._later = 0;
        }
        this._glass?.destroy();
        this._glass = null;
        this._hud?.destroy();
        this._hud = null;
        tray.remove_style_class_name('gnomac-notifications');
        tray.remove_style_class_name('gnomac-notifications-node');
        tray.bannerAlignment = this._oldAlignment ?? Clutter.ActorAlign.CENTER;
    }

    // A complete theme's header: the category and the sender in capitals, on the
    // banner's own title line (GNOME's time stays on its right).
    _hudHeader(banner) {
        try {
            const title = banner._titleLabel ?? banner.titleLabel;
            if (!title || title.text.includes('//'))
                return;
            const sender = banner.source?.title ?? banner._source?.title ?? '';
            const category = notificationCategory(sender, `${title.text} ${banner._bodyLabel?.text ?? ''}`);
            // "CATEGORY // THE TITLE" (or the sender, or this machine when the title only repeats the category).
            const rest = (sender || title.text).toUpperCase();
            title.text = `${category}  //  ${rest === category ? GLib.get_host_name().toUpperCase() : rest}`;
        } catch (e) {
            logError(e, 'GNOMAC notifications: cannot write the theme header');
        }
    }

    // The face of a node banner (lib/nodeCanvas.js panel(), active): the same shape and
    // colours as the MSG node.
    _paintFace(area) {
        const [w, h] = area.get_surface_size();
        const cr = area.get_context();
        const c = nodeColors();
        const nc = new NodeCanvas(cr, c);
        const bw = w - NODE_DEPTH;
        const bh = h - NODE_DEPTH;
        const face = nc.cut(0, 0, bw, bh, 12, 'tr');
        nc.poly(face.map(([a, b]) => [a + NODE_DEPTH, b + NODE_DEPTH]), {fill: c.red, fillOp: 0.35});
        nc.poly(face, {fill: c.neon, fillOp: 0.96});
        nc.poly(nc.cut(5, 5, bw - 10, bh - 10, 8, 'tr'), {stroke: c.void, strokeOp: 0.25});
        nc.poly([[0, bh], [0, 0], [bw - 12, 0]], {stroke: c.ink, strokeOp: 0.35, close: false});
        cr.$dispose();
    }

    _syncLater() {
        if (this._later)
            return;
        this._later = global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            this._later = 0;
            this._sync();
            return GLib.SOURCE_REMOVE;
        });
    }

    _sync() {
        const glass = this._glass;
        // During shell shutdown the tray dies before disable() runs.
        if (!glass || this._trayGone)
            return;
        const banner = Main.messageTray._bannerBin.get_first_child();
        if (!banner || !banner.mapped || !Main.messageTray._bannerBin.visible) {
            glass.opacity = 0;
            if (this._hud)
                this._hud.opacity = 0;
            this._shown = false;
            return;
        }
        // A banner that has just appeared: its glass forms while GNOME slides it in.
        if (!this._shown) {
            this._shown = true;
            if (themeState.palette)
                this._hudHeader(banner);
            // The banner's glass forms from the notch (top centre of the screen),
            // where notifications come from.
            const monitor = Main.layoutManager.primaryMonitor;
            if (!themeState.nodes) {
                glass.materialize({duration: 360, fade: false, origin: 'explicit',
                    point: [monitor.x + monitor.width / 2, monitor.y]});
            }
        }
        const [x, y] = banner.get_transformed_position();
        const [width, height] = banner.get_transformed_size();
        if (![x, y, width, height].every(Number.isFinite) || width < 1)
            return;
        const [tx, ty] = Main.messageTray.get_transformed_position();
        glass.set_position(Math.round(x - tx), Math.round(y - ty));
        if (themeState.nodes) {
            // (the drawn face is a little larger than the banner: its back face shows)
            glass.set_size(Math.round(width) + NODE_DEPTH, Math.round(height) + NODE_DEPTH);
            glass.queue_repaint();
        } else {
            glass.set_size(Math.round(width), Math.round(height));
            glass.setStageOrigin(x, y);
        }
        glass.opacity = Main.messageTray._bannerBin.opacity;
        if (this._hud) {
            this._hud.setGeometry(Math.round(x - tx), Math.round(y - ty), Math.round(width), Math.round(height));
            this._hud.opacity = glass.opacity;
        }
    }
}
