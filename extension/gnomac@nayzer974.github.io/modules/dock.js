// macOS-style dock: floating Liquid Glass pane, gaussian magnification that
// pushes neighbours apart (like the real dock, unlike a plain scale), launch
// bounce, running dots, tooltips and the stock GNOME app context menu.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Mtk from 'gi://Mtk';
import Shell from 'gi://Shell';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {AppMenu} from 'resource:///org/gnome/shell/ui/appMenu.js';

import {glassParamsFromSettings, glassBlur} from '../lib/glass.js';
import {GlassContainer} from '../lib/glassContainer.js';
import {DownloadsStack, TrashWatcher, confirmEmptyTrash, downloadsDir, openTrash} from './dockExtras.js';
import {Spring, getTicker} from '../lib/spring.js';
import {t} from '../lib/i18n.js';
import {appRole} from '../lib/hudText.js';
import {themeState} from '../lib/themeState.js';
import {createHudFrame} from '../lib/hudFrame.js';
import {dockBaseSize} from '../lib/ui.js';
import {fontPx, nodeScale} from '../lib/nodeMetrics.js';
import {Easing, MotionTokens} from '../lib/motionTokens.js';
import {timelines} from '../lib/animationTimeline.js';

const SIGMA = 1.05; // magnification falloff, in icon slots
const BOUNCE_PERIOD = 0.6; // seconds per hop
const BOUNCE_TIMEOUT = 8; // give up bouncing after this many seconds
const FLOAT_MARGIN = 8;
const LENS_RISE = 5; // px the glass swells above the plate under the pointer
const HIDE_DELAY = 450; // ms the pointer may stay away before an auto-hidden dock goes down
const EDGE = 2; // px: the strip along the bottom of the screen that brings an auto-hidden dock back

// How strongly an icon is magnified, 0..1, by its distance from the pointer in
// icon slots (gaussian). Neighbours follow smoothly; the farther, the calmer.
export function dockMagnification(distance, sigma = SIGMA) {
    return Math.exp(-(distance * distance) / (2 * sigma * sigma));
}

// macOS Tahoe icon & widget styles, as RevoShell's dock offers them:
// "dark" dims and calms colours, "tinted" turns icons monochrome (the look
// of the showcase video), "clear" makes them pale and glassy.
function applyIconStyle(icon, style) {
    if (style === 'default')
        return;
    const desaturate = {dark: 0.35, tinted: 1.0, clear: 1.0, mono: 1.0}[style] ?? 0;
    if (desaturate)
        icon.add_effect(new Clutter.DesaturateEffect({factor: desaturate}));
    const bc = new Clutter.BrightnessContrastEffect();
    if (style === 'dark')
        bc.set_brightness_full(-0.22, -0.22, -0.22);
    else if (style === 'tinted')
        bc.set_brightness_full(-0.12, -0.12, -0.08);
    else if (style === 'clear')
        bc.set_brightness_full(0.18, 0.18, 0.2);
    else if (style === 'mono')
        bc.set_brightness_full(0.05, 0.05, 0.05);   // monochrome, lifted a little: a line icon on a dark tile
    bc.set_contrast(style === 'clear' ? -0.15 : (style === 'mono' ? 0.25 : 0.08));
    icon.add_effect(bc);
    if (style === 'clear')
        icon.opacity = 215;
}

const DockItem = GObject.registerClass(
class DockItem extends St.Widget {
    // kind: 'app', 'apps' (Launchpad), 'downloads', 'trash' or 'window' (a minimised window, shown as a thumbnail).
    _init(dock, app, kind = 'app', window = null) {
        super._init({
            style_class: 'gnomac-dock-item',
            reactive: true,
            track_hover: true,
        });
        this.dock = dock;
        this.app = app;
        this.window = window;
        this.kind = app ? 'app' : kind;
        this.lift = 0;
        this.bounceStart = -1;
        this.stopBounce = false;
        this.menu = null;
        this._delegate = this;

        // A complete theme can draw its own icon for this role (DATAVAULT, the
        // grid, the bin…): a picture of its folder, shown as it is.
        const themed = themeState.palette && !window ? themeState.iconFile(this.role) : null;
        if (window) {
            this.icon = dock.makeThumbnail(window);
            this.themedIcon = true;
        } else if (themed && GLib.file_test(themed, GLib.FileTest.IS_REGULAR)) {
            this.icon = new St.Icon({gicon: new Gio.FileIcon({file: Gio.File.new_for_path(themed)}), icon_size: dock.renderSize});
            this.themedIcon = true;
        } else if (app) {
            this.icon = app.create_icon_texture(dock.renderSize);
        } else {
            const names = {
                apps: 'view-app-grid-symbolic',
                downloads: 'folder-download',
                trash: dock.trashIconName,
            };
            this.icon = new St.Icon({
                icon_name: names[this.kind],
                icon_size: dock.renderSize,
                style_class: this.kind === 'apps' ? 'gnomac-dock-apps-icon' : 'gnomac-dock-special-icon',
            });
        }
        // The icon grows away from the edge it stands on: from its bottom at the bottom of the screen, from its
        // left or right side in a dock at the side.
        this.icon.set_pivot_point(...{bottom: [0.5, 1.0], left: [0.0, 0.5], right: [1.0, 0.5]}[dock.side]);
        if (!this.themedIcon)
            applyIconStyle(this.icon, dock.iconStyle);
        this.add_child(this.icon);
        // A complete theme draws every icon on its own cut-corner tile.
        if (themeState.palette) {
            this.tile = new St.DrawingArea({reactive: false});
            this.tile.connect('repaint', area => this._paintTile(area));
            this.insert_child_below(this.tile, this.icon);
            if (themeState.nodes) {
                // The key (top-left of the tile) and the name (under it), as on the mock-up.
                this.keyLabel = new St.Label({style_class: 'gnomac-dock-key'});
                this.nameLabel = new St.Label({style_class: 'gnomac-dock-name'});
                for (const l of [this.keyLabel, this.nameLabel]) {
                    l.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
                    this.add_child(l);
                }
            }
        }

        if (app) {
            this._draggable = DND.makeDraggable(this, {dragActorMaxSize: dock.base * 1.2});
            this._draggable.connect('drag-begin', () => dock.onDragBegin(this));
            this._draggable.connect('drag-end', (_d, _time, accepted) => dock.onDragEnd(this, accepted));
        }

        this.dot = new St.Widget({style_class: 'gnomac-dock-dot', visible: false});
        this.add_child(this.dot);

        // Unread notification counter (red bubble on the icon's corner).
        this.badge = new St.Label({style_class: 'gnomac-dock-badge', visible: false});
        this.add_child(this.badge);
        this.badgeCount = 0;

        this.connect('button-release-event', (_actor, event) => this._onRelease(event));
        this.connect('notify::hover', () => dock.onItemHover(this));
        this.connect('destroy', () => {
            this.menu?.destroy();
            this.menu = null;
        });
    }

    // The role of this item for a theme: 'files', 'terminal'… for an app that has
    // one, 'apps', 'downloads' or 'trash' for the special items, '' otherwise.
    get role() {
        return this.kind === 'app' ? appRole(this.app?.get_id()) : this.kind;
    }

    // The name a complete theme gives this app (DATAVAULT for the file manager…),
    // from the theme's `labels`; '' when it gives none.
    get codename() {
        let role = this.role;
        return role ? themeState.label(role, '') : '';
    }

    get name() {
        if (this.window)
            return this.window.get_title() || Shell.WindowTracker.get_default().get_window_app(this.window)?.get_name() || '';
        if (this.app)
            return this.app.get_name();
        return {
            apps: t('Applications', 'Applications'),
            downloads: t('Downloads', 'Téléchargements'),
            trash: t('Trash', 'Corbeille'),
        }[this.kind];
    }

    // DND: what follows the pointer, and where it flies back from.
    getDragActor() {
        return this.app.create_icon_texture(Math.round(this.dock.base * 1.2));
    }

    getDragActorSource() {
        return this.icon;
    }

    get running() {
        return !!this.app && this.app.state !== Shell.AppState.STOPPED;
    }

    // The number of this item in the dock (its Super+N key), for a node theme.
    setKey(n) {
        if (this.keyLabel && this.keyLabel.text !== String(n))
            this.keyLabel.text = String(n);
    }

    // The name written under the tile: the theme's short name for this role
    // (labels["dock-files"] = "DATAVAULT"), else its codename, else the app's name.
    _nodeName() {
        const role = this.role;
        const name = (role && themeState.label(`dock-${role}`, '')) || this.codename || this.name;
        return name.toUpperCase().slice(0, 12);
    }

    // The tile: a hairline polygon with the top-right and bottom-left corners
    // cut, steel at rest, the accent when the app runs, the ink when pointed at.
    _paintTile(area) {
        const palette = themeState.palette;
        if (!palette)
            return;
        const cr = area.get_context();
        const [w, h] = area.get_surface_size();
        const rgb = c => [c.r / 255, c.g / 255, c.b / 255];
        const focused = this.running && this.app.get_windows().some(win => win.has_focus());
        if (themeState.nodes) {
            // A node tile: graphite, cut top-right and bottom-left, steel outline; red when focused.
            const k = Math.round(w * 0.16);
            const pts = [[0, 0], [w - k, 0], [w, k], [w, h], [k, h], [0, h - k]];
            const trace = () => {
                pts.forEach(([x, y], i) => (i ? cr.lineTo(x + 0.5, y + 0.5) : cr.moveTo(x + 0.5, y + 0.5)));
                cr.closePath();
            };
            if (focused) {
                cr.translate(4, 4);
                trace();
                cr.translate(-4, -4);
                cr.setSourceRGBA(...rgb(palette.accent), 0.18);
                cr.fill();
            }
            trace();
            cr.setSourceRGBA(...rgb(palette.surface), 1);
            cr.fillPreserve();
            cr.setLineWidth(focused ? 2 : 1);
            const line = focused ? palette.accent : (this.hover ? palette.ink : (palette.steel ?? palette.ink));
            cr.setSourceRGBA(...rgb(line), focused || this.hover ? 1 : 0.55);
            cr.stroke();
            // The light edge on the top and the left (bi.py tile()).
            cr.setLineWidth(1);
            cr.moveTo(1.5, h - k + 0.5);
            cr.lineTo(1.5, 1.5);
            cr.lineTo(w - k + 0.5, 1.5);
            cr.setSourceRGBA(1, 1, 1, 0.10);
            cr.stroke();
            cr.$dispose();
            return;
        }
        const cut = Math.min(themeState.radius(6), w / 3);
        const line = this.hover ? palette.ink : (this.running ? palette.accent : (palette.steel ?? palette.ink));
        cr.moveTo(0.5, 0.5);
        cr.lineTo(w - cut - 0.5, 0.5);
        cr.lineTo(w - 0.5, cut + 0.5);
        cr.lineTo(w - 0.5, h - 0.5);
        cr.lineTo(cut + 0.5, h - 0.5);
        cr.lineTo(0.5, h - cut - 0.5);
        cr.closePath();
        cr.setSourceRGBA(...rgb(palette.shade), focused ? 0.7 : 0.45);
        cr.fillPreserve();
        cr.setLineWidth(focused ? 2 : 1);
        cr.setSourceRGBA(...rgb(line), this.hover || this.running ? 0.95 : 0.7);
        cr.stroke();
        cr.$dispose();
    }

    _syncTile(width, iconBottom, size) {
        // A node tile is the slot itself (64 on the mock-up); any other theme's tile hugs the icon.
        const node = themeState.nodes && this.keyLabel;
        const pad = 6;
        const side = node ? this.dock.base : size + pad * 2;
        const tx = Math.round((width - side) / 2);
        const ty = Math.round(node ? iconBottom - side : iconBottom - size - pad);
        this.tile.set_position(tx, ty);
        this.tile.set_size(side, side);
        if (node) {
            const k = this.dock._k ?? 1;
            const focused = this.running && this.app.get_windows().some(win => win.has_focus());
            const css = c => `rgb(${c.r}, ${c.g}, ${c.b})`;
            const palette = themeState.palette;
            // (bi.py tile(): the key at +5,+11 in 9 px, the name 16 px under the tile in 8 px, the bar 22 px under)
            const keyStyle = `font-size: ${fontPx(9, k).toFixed(1)}px; font-weight: 700; color: ${css(focused ? palette.accent : (palette.steel ?? palette.ink))};`;
            const nameStyle = `font-size: ${fontPx(8, k).toFixed(1)}px; font-weight: 600; letter-spacing: ${(k < 1 ? 0.2 : 1.2 * k).toFixed(1)}px; color: ${css(focused ? palette.ink : (palette.steel ?? palette.ink))};`;
            if (keyStyle !== this._keyStyle) {
                this._keyStyle = keyStyle;
                this.keyLabel.set_style(keyStyle);
                this.nameLabel.set_style(nameStyle);
            }
            this.keyLabel.set_position(tx + Math.round(5 * k), ty + Math.round(2 * k));
            const name = this._nodeName();
            this.nameLabel.text = name;
            let [, nw] = this.nameLabel.get_preferred_width(-1);
            // (legible 9 px names do not all fit side by side on a small screen: one that would run into its
            // neighbour ends in an ellipsis instead)
            const room = side + Math.round(12 * k) - 3;
            for (let n = name.length - 1; k < 1 && nw > room && n > 2; n--) {
                this.nameLabel.text = `${name.slice(0, n)}…`;
                [, nw] = this.nameLabel.get_preferred_width(-1);
            }
            const [, nh] = this.nameLabel.get_preferred_height(-1);
            this.nameLabel.set_position(Math.round(tx + side / 2 - nw / 2), Math.round(ty + side + 16 * k - nh * 0.78));
            // The red bar of the focused app sits under its name.
            this.dot.visible = focused;
            this.dot.set_size(Math.max(16, side - Math.round(16 * k)), Math.max(2, Math.round(2 * k)));
            this.dot.set_position(tx + Math.round(8 * k), ty + side + Math.round(22 * k));
            this._nodeDot = true;
        }
        const key = `${this.running}:${this.hover}:${this.app?.get_windows().some(w => w.has_focus()) ?? false}`;
        if (key !== this._tileKey) {
            this._tileKey = key;
            this.tile.queue_repaint();
        }
    }

    place(width, height, iconBottom, scale, dotY, influence = 0) {
        this._setInfluence(influence);
        this.set_size(Math.round(width), Math.round(height));
        const size = this.dock.renderSize;
        // (on a node tile the icon is centred in the tile: the tile is as high as the slot is wide)
        const iconY = themeState.nodes && this.tile ? iconBottom - (this.dock.base + size) / 2 : iconBottom - size;
        this.icon.set_position(Math.round((width - size) / 2), Math.round(iconY));
        const s = scale / this.dock.maxScale;
        this.icon.set_scale(s, s);
        // The pointer lifts the icon a little and brightens it.
        this.icon.translation_y = -this.lift - influence * this.dock.base * 0.04 - (this._pulse ?? 0);
        if (this.tile)
            this._syncTile(width, iconBottom, size);
        if (!this._nodeDot) {
            this.dot.visible = this.running && this.dock.showRunning;
            const [, dotWidth] = this.dot.get_preferred_width(-1);
            this.dot.set_position(Math.round((width - dotWidth) / 2), Math.round(dotY));
        }
        this._placeBadge(width, iconBottom, size, s);
    }

    // The same as place() for a dock at the left or right of the screen: the slot is `width` wide and `height` tall
    // along the dock, the icon hugs the side of the plate that is on the screen edge and grows towards the screen.
    placeSide(width, height, scale, influence = 0) {
        this._setInfluence(influence);
        const dock = this.dock;
        const left = dock.side === 'left';
        const toward = left ? 1 : -1;
        const size = dock.renderSize;
        const pad = dock._pad;
        const s = scale / dock.maxScale;
        height = Math.max(0, height);
        this.set_size(Math.round(width), Math.round(height));
        this.icon.set_position(Math.round(left ? pad : width - pad - size), Math.round((height - size) / 2));
        this.icon.set_scale(s, s);
        // The pointer lifts the icon a little and brightens it.
        const lift = this.lift + influence * dock.base * 0.04 + (this._pulse ?? 0);
        this.icon.translation_x = toward * lift;
        this.icon.translation_y = 0;
        // The running dot sits on the edge side of the plate.
        this.dot.visible = this.running && dock.showRunning;
        const [, dotWidth] = this.dot.get_preferred_width(-1);
        const [, dotHeight] = this.dot.get_preferred_height(-1);
        const inset = Math.max(4, pad * 0.45);
        this.dot.set_position(Math.round(left ? inset - dotWidth / 2 : width - inset - dotWidth / 2),
            Math.round((height - dotHeight) / 2));
        if (this.badge.visible) {
            const [, bw] = this.badge.get_preferred_width(-1);
            const [, bh] = this.badge.get_preferred_height(-1);
            const right = left ? pad + size * s : width - pad;
            this.badge.set_position(Math.round(right - bw * 0.7 + toward * lift),
                Math.round(height / 2 - size * s / 2 - bh * 0.3));
        }
    }

    _setInfluence(k) {
        if (k > 0.03) {
            if (!this._bright) {
                this._bright = new Clutter.BrightnessContrastEffect();
                this.icon.add_effect_with_name('gnomac-hover-bright', this._bright);
            }
            const b = 0.07 * k;
            this._bright.set_brightness_full(b, b, b);
        } else if (this._bright) {
            this.icon.remove_effect_by_name('gnomac-hover-bright');
            this._bright = null;
        }
    }

    setBadge(count) {
        if (count === this.badgeCount)
            return;
        const appeared = count > 0 && this.badgeCount === 0;
        this.badgeCount = count;
        this.badge.visible = count > 0;
        this.badge.text = count > 99 ? '99+' : String(count);
        if (appeared) {
            // The bubble pops in with a little overshoot.
            this.badge.set_pivot_point(0.5, 0.5);
            this.badge.set_scale(0.3, 0.3);
            this.badge.ease({scale_x: 1, scale_y: 1, duration: 320, mode: Clutter.AnimationMode.EASE_OUT_BACK});
        }
    }

    _placeBadge(width, iconBottom, size, scale) {
        if (!this.badge.visible)
            return;
        const [, bw] = this.badge.get_preferred_width(-1);
        const [, bh] = this.badge.get_preferred_height(-1);
        const half = (size * scale) / 2;
        this.badge.set_position(Math.round(width / 2 + half - bw * 0.7),
            Math.round(iconBottom - size * scale - this.lift - bh * 0.3));
    }

    _onRelease(event) {
        const button = event.get_button();
        if (button === Clutter.BUTTON_SECONDARY) {
            this.dock.openMenu(this);
            return Clutter.EVENT_STOP;
        }
        if (Main.overview.visible && this.kind !== 'apps')
            Main.overview.hide();
        if (this.kind === 'window') {
            if (button === Clutter.BUTTON_PRIMARY)
                this.dock.restoreWindow(this.window);
            return Clutter.EVENT_STOP;
        }
        if (this.kind === 'apps') {
            this.dock.openLaunchpad();
            return Clutter.EVENT_STOP;
        }
        if (this.kind === 'downloads') {
            this.dock.openDownloads(this);
            return Clutter.EVENT_STOP;
        }
        if (this.kind === 'trash') {
            openTrash();
            return Clutter.EVENT_STOP;
        }
        if (button === Clutter.BUTTON_MIDDLE) {
            this.dock.bounce(this);
            this.app.open_new_window(-1);
        } else if (button === Clutter.BUTTON_PRIMARY) {
            // Like the Windows taskbar: a click on the icon of the app you are
            // working in hides it (its windows are minimized, Genie included).
            if (this.dock.hideActive(this.app))
                return Clutter.EVENT_STOP;
            // Everything minimized: bring the latest window back (Genie included).
            const windows = this.app?.get_windows() ?? [];
            if (windows.length && windows.every(w => w.minimized)) {
                Main.activateWindow(windows[0]);
                return Clutter.EVENT_STOP;
            }
            if (!this.running)
                this.dock.bounce(this);
            this.app.activate();
        }
        return Clutter.EVENT_STOP;
    }
});

export class Dock {
    constructor(extension) {
        this._extension = extension;
        this._settings = extension.getSettings();
        this._signals = [];
        this._items = [];
        this._separators = [];
        this._pointerX = null;
        this._expanded = false;
        this._hoveredItem = null;
        this._ticking = false;
        this._tick = dt => this._onTick(dt);
        this._hideId = 0;
        this._edge = null;
        this._edgeHover = false;
    }

    enable() {
        const s = this._settings;
        this.base = dockBaseSize(s);
        this.magnify = s.get_boolean('dock-magnification');
        this.maxScale = this.magnify ? s.get_double('dock-max-scale') : 1.0;
        this.renderSize = Math.round(this.base * this.maxScale);
        this.showRunning = s.get_boolean('dock-show-running');
        this.iconStyle = s.get_string('dock-icon-style');
        this._pad = Math.round(this.base * 0.16);
        this._spacing = Math.round(this.base * 0.12);
        // A node theme writes the key and the name under each tile: room for them.
        this._glassHeight = this.base + 2 * this._pad + (themeState.nodes ? 34 : 0);
        // The distance from the bottom of the screen to the dock: a node theme lifts
        // it into the notch of its bottom line (lib/hudOverlay.js).
        this._float = FLOAT_MARGIN + (themeState.nodes ? 36 : 0);
        if (themeState.nodes) {
            // The deck of the mock-up (lib/nodeMetrics.js): tiles of 64 and 12 between them, the icon
            // at 64 % of its tile, the key inside, the name and the bar under, 72 px above the bottom.
            const monitor = Main.layoutManager.primaryMonitor;
            const k = monitor ? nodeScale(monitor.width, monitor.height) : 1;
            this.magnify = false;
            this.maxScale = 1.0;
            this.base = Math.round(64 * k);
            this.renderSize = Math.round(this.base * 0.64);
            this._pad = 0;
            this._spacing = Math.round(12 * k);
            this._k = k;
            this._glassHeight = this.base + Math.round(36 * k);
            this._float = Math.round(36 * k);
        }
        this._radius = Math.round(this._glassHeight * 0.42);
        // Bottom, left or right of the screen. A complete theme draws its own deck at the bottom: the sides are
        // for the plain dock.
        this.side = themeState.palette ? 'bottom' : s.get_string('dock-position');
        this.vertical = this.side !== 'bottom';
        // Auto-hide (revo-shell, macOS): the dock goes down out of the screen and comes back when the pointer
        // reaches the bottom edge. A deck of a node theme stays where it is.
        this.autohide = s.get_boolean('dock-autohide') && !themeState.nodes;

        // 0 = shown, 1 = hidden below the edge
        this._slide = new Spring({
            stiffness: s.get_double('spring-stiffness'),
            damping: s.get_double('spring-damping'),
        });
        if (this.autohide) {
            this._slide.snap(1);
            this._slide.setTarget(1);
        }
        this._hover = new Spring({
            stiffness: s.get_double('spring-stiffness'),
            damping: s.get_double('spring-damping'),
        });

        this.actor = new St.Widget({
            name: 'gnomacDock',
            reactive: true,
            track_hover: true,
        });
        // Windows can be dragged behind the dock, so it shows them like macOS.
        // One glass group: the plate, plus a lens that swells under the pointer
        // and melts into it (one backdrop, one blur, one shader pass).
        this._glass = new GlassContainer({
            containerId: 'dock',
            backdrop: 'windows',
            blur: glassBlur(s),
            merge: 22,
            adaptiveLocal: s.get_boolean('glass-adaptive'),
            glass: glassParamsFromSettings(s, this._radius),
        });
        this._glass.addRegion('plate', {x: 0, y: LENS_RISE, width: 100, height: this._glassHeight},
            {radius: this._radius, zIndex: 0});
        this.actor.add_child(this._glass);
        this._glass.followPointer(this.actor, 1);
        // A complete theme's HUD frame on the plate (brackets on the corners that are not cut).
        if (themeState.nodes)
            this._glass.hide();      // no plate: the tiles stand in the notch of the bottom line
        else if (themeState.hud) {
            this._hud = createHudFrame({arm: 14});
            this.actor.add_child(this._hud);
        }

        this._tooltip = new St.Label({style_class: 'gnomac-dock-tooltip', opacity: 0});
        this._tooltip.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        // Not chrome: it must never take part in struts or fullscreen tracking.
        Main.layoutManager.uiGroup.add_child(this._tooltip);

        this._menuManager = new PopupMenu.PopupMenuManager(this.actor);
        this._trash = new TrashWatcher(() => {
            const item = this._items.find(i => i.kind === 'trash');
            if (item)
                item.icon.icon_name = this.trashIconName;
        });
        this._downloads = new DownloadsStack();
        this._dropIndex = -1;
        this._dragItem = null;
        this.actor._delegate = this;
        this._dragMonitor = {dragMotion: event => this._onDragMotion(event)};
        DND.addDragMonitor(this._dragMonitor);

        Main.layoutManager.addChrome(this.actor, {
            affectsStruts: false,
            trackFullscreen: true,
        });

        if (this.autohide) {
            this._edge = new St.Widget({name: 'gnomacDockEdge', reactive: true, track_hover: true});
            this._edge.connect('notify::hover', () => {
                this._edgeHover = this._edge.hover;
                this._syncHide();
            });
            Main.layoutManager.addChrome(this._edge, {affectsStruts: false, trackFullscreen: true});
        }

        // (an auto-hidden dock reserves no room: the windows use the whole screen)
        if (s.get_boolean('dock-reserve-space') && !this.autohide) {
            this._strut = new St.Widget({reactive: false});
            Main.layoutManager.addChrome(this._strut, {
                affectsStruts: true,
                trackFullscreen: true,
            });
        }

        this.actor.connect('motion-event', (_actor, event) => {
            // (the position along the dock: x at the bottom, y at a side)
            const [px, py] = event.get_coords();
            this._pointerX = this.vertical ? py : px;
            this._kick();
            return Clutter.EVENT_PROPAGATE;
        });
        this.actor.connect('notify::hover', () => this._onDockHover());
        this.actor.connect('destroy', () => (this._actorGone = true));

        const appSystem = Shell.AppSystem.get_default();
        this._connect(AppFavorites.getAppFavorites(), 'changed', () => this._rebuild());
        this._connect(appSystem, 'installed-changed', () => this._rebuild());
        this._connect(appSystem, 'app-state-changed', (_sys, app) => this._onAppState(app));
        // A new resolution changes the automatic size: rebuild with it.
        this._connect(Main.layoutManager, 'monitors-changed', () => {
            if (dockBaseSize(this._settings) !== this.base)
                this._extension._scheduleReload?.();
            else
                this._relayout();
        });
        this._connect(global.display, 'window-created', () => this._queuePublish());
        for (const signal of ['minimize', 'unminimize', 'destroy'])
            this._connect(global.window_manager, signal, () => this._queueWindowRebuild());
        // GNOME's dash would be a second dock in the overview.
        // Hidden with opacity, never with hide()/show():
        // toggling its visibility made GNOME rebuild its icons, leaving a
        // stack of orphaned "dash-label" tooltips in the UI group per reload.
        this._dash = Main.overview.dash;
        if (this._dash) {
            this._dashSaved = {opacity: this._dash.opacity, reactive: this._dash.reactive};
            this._dash.opacity = 0;
            this._dash.reactive = false;
            this._connect(this._dash, 'notify::opacity', () => {
                if (this._dash.opacity !== 0)
                    this._dash.opacity = 0;
            });
            // Invisible is not enough: on GNOME 51 the dash stays mapped under
            // our dock, and its icons (still reactive) took the clicks meant for
            // ours, so a click on the dock launched nothing. Its icons are made
            // untouchable too, the ones that exist and the ones that come later.
            this._dashPicking = new Map();
            const untouchable = actor => {
                if (!this._dashPicking.has(actor)) {
                    this._dashPicking.set(actor, actor.reactive);
                    // GNOME rebuilds the dash icons: forget the destroyed ones,
                    // restoring them at disable() would touch a disposed object.
                    actor.connect('destroy', () => this._dashPicking?.delete(actor));
                }
                actor.reactive = false;
                actor.get_children?.().forEach(untouchable);
            };
            untouchable(this._dash);
            this._connect(this._dash, 'child-added', (_d, child) => untouchable(child));
            const box = this._dash._box ?? this._dash.get_first_child?.();
            if (box && box !== this._dash)
                this._connect(box, 'child-added', (_b, child) => untouchable(child));
        }
        this._connect(Main.overview, 'showing', () => this.actor.hide());
        this._connect(Main.overview, 'hidden', () => this.actor.show());

        this._rebuild();
        if (s.get_boolean('dock-badges'))
            this._watchNotifications();
    }

    disable() {
        getTicker().remove(this._tick);
        if (this._hideId) {
            GLib.source_remove(this._hideId);
            this._hideId = 0;
        }
        if (this._windowsLater) {
            GLib.source_remove(this._windowsLater);
            this._windowsLater = 0;
        }
        if (this._edge) {
            Main.layoutManager.removeChrome(this._edge);
            this._edge.destroy();
            this._edge = null;
        }
        this._unwatchNotifications();
        for (const puff of [...(this._poofs ?? [])])
            puff.destroy();
        this._poofs = null;
        if (this._dragMonitor) {
            DND.removeDragMonitor(this._dragMonitor);
            this._dragMonitor = null;
        }
        this._trash?.destroy();
        this._trash = null;
        this._downloads?.destroy();
        this._downloads = null;
        if (this._publishLater) {
            global.compositor.get_laters().remove(this._publishLater);
            this._publishLater = 0;
        }
        if (this._publishDebounceId) {
            GLib.source_remove(this._publishDebounceId);
            this._publishDebounceId = 0;
        }
        for (const [object, id] of this._signals)
            object.disconnect(id);
        this._signals = [];
        if (this._dash && this._dashSaved && !this._dash.is_destroyed?.()) {
            this._dash.opacity = this._dashSaved.opacity;
            this._dash.reactive = this._dashSaved.reactive;
            for (const [actor, reactive] of this._dashPicking ?? []) {
                try {
                    actor.reactive = reactive;
                } catch {}
            }
            this._dashPicking = null;
        }
        this._dash = null;
        this._items = [];
        this._separators = [];
        if (this._strut) {
            Main.layoutManager.removeChrome(this._strut);
            this._strut.destroy();
            this._strut = null;
        }
        this._tooltip?.destroy();
        this._tooltip = null;
        if (this.actor) {
            Main.layoutManager.removeChrome(this.actor);
            this.actor.destroy();
            this._hud = null;
            this.actor = null;
        }
        this._menuManager = null;
    }

    _connect(object, signal, callback) {
        this._signals.push([object, object.connect(signal, callback)]);
    }

    _wantedApps() {
        const favorites = AppFavorites.getAppFavorites().getFavorites();
        const favoriteIds = new Set(favorites.map(app => app.get_id()));
        const running = Shell.AppSystem.get_default().get_running()
            .filter(app => !favoriteIds.has(app.get_id()));
        return {favorites, running};
    }

    _rebuild() {
        const {favorites, running} = this._wantedApps();
        const previous = new Map(this._items.map(i => [i.window ? `#${i.window.get_stable_sequence()}` : (i.app ? i.app.get_id() : `@${i.kind}`), i]));
        const special = kind => {
            const item = previous.get(`@${kind}`) ?? this._addItem(null, kind);
            previous.delete(`@${kind}`);
            return item;
        };

        const take = app => {
            const id = app.get_id();
            const item = previous.get(id) ?? this._addItem(app);
            previous.delete(id);
            return item;
        };

        const items = favorites.map(take);
        const groups = [items.length];
        for (const app of running)
            items.push(take(app));
        groups.push(items.length);
        // Minimised windows, as thumbnails after their own separator (macOS), when the setting asks for them.
        for (const window of this._minimizedWindows()) {
            const key = `#${window.get_stable_sequence()}`;
            const item = previous.get(key) ?? this._addItem(null, 'window', window);
            previous.delete(key);
            items.push(item);
        }
        if (items.length > groups.at(-1))
            groups.push(items.length);
        // macOS keeps Downloads and the Trash after the last separator.
        items.push(special('apps'));
        items.push(special('downloads'));
        items.push(special('trash'));

        for (const stale of previous.values())
            stale.destroy();
        for (const separator of this._separators)
            separator.destroy();

        // One separator after the favourites and one before the Applications
        // button, skipping empty groups.
        this._separators = [];
        this._separatorAfter = new Set();
        let last = -1;
        for (const end of groups) {
            // (the deck of a node theme is one row of tiles: no separators, as on the mock-up)
            if (!themeState.nodes && end > 0 && end !== last && end < items.length) {
                this._separatorAfter.add(end - 1);
                const separator = new St.Widget({style_class: 'gnomac-dock-separator'});
                this.actor.add_child(separator);
                this._separators.push(separator);
            }
            last = end;
        }

        this._items = items;
        this._relayout();
        this._queuePublish();
        if (this._watched)
            this._updateBadges();
    }

    _queuePublish() {
        if (this._publishLater)
            return;
        this._publishLater = global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            this._publishLater = 0;
            this._publishIconGeometry();
            return GLib.SOURCE_REMOVE;
        });
    }

    _addItem(app, kind = 'app', window = null) {
        const item = new DockItem(this, app, kind, window);
        this.actor.add_child(item);
        return item;
    }

    // The windows that are minimised, in the order they were stacked, when the dock shows them.
    _minimizedWindows() {
        if (!this._settings.get_boolean('dock-minimized') || themeState.nodes)
            return [];
        return global.get_window_actors().map(actor => actor.meta_window)
            .filter(window => window && window.minimized && !window.skip_taskbar && window.get_window_type() === Meta.WindowType.NORMAL);
    }

    // What a minimised window looks like in the dock: its picture (the frame without the shadows) above the icon of
    // its application, as macOS shows it.
    makeThumbnail(window) {
        const size = this.renderSize;
        const box = new St.Widget({style_class: 'gnomac-dock-window', width: size, height: size});
        const actor = window.get_compositor_private();
        if (actor) {
            const frame = window.get_frame_rect();
            const buffer = window.get_buffer_rect();
            const k = Math.min(size / Math.max(1, frame.width), (size * 0.78) / Math.max(1, frame.height));
            const fx = frame.x - buffer.x;
            const fy = frame.y - buffer.y;
            const clone = new Clutter.Clone({source: actor});
            clone.set_clip(fx, fy, frame.width, frame.height);
            clone.set_scale(k, k);
            clone.set_position(Math.round((size - frame.width * k) / 2 - fx * k), Math.round(size * 0.08 - fy * k));
            box.add_child(clone);
        }
        const app = Shell.WindowTracker.get_default().get_window_app(window);
        if (app) {
            const badge = app.create_icon_texture(Math.round(size * 0.42));
            badge.set_position(Math.round(size * 0.58), Math.round(size * 0.58));
            box.add_child(badge);
        }
        return box;
    }

    restoreWindow(window) {
        if (!window)
            return;
        window.unminimize();
        Main.activateWindow(window);
    }

    _queueWindowRebuild() {
        if (this._windowsLater || !this._settings.get_boolean('dock-minimized'))
            return;
        this._windowsLater = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._windowsLater = 0;
            if (this.actor)
                this._rebuild();
            return GLib.SOURCE_REMOVE;
        });
    }

    // The lens: a pill under the pointer, rising LENS_RISE px above the plate,
    // melted into it by the smooth union of the group. Only while the dock is
    // hovered with magnification on; it grows and shrinks with `hover`.
    // `length` is the length of the dock along its axis.
    _placeLens(length, hover, influence) {
        const rise = LENS_RISE * Math.min(1, hover) * Math.max(...influence, 0);
        if (!this.magnify || this._pointerX === null || rise < 0.4) {
            this._glass.removeRegion('lens');
            return;
        }
        const origin = this.vertical ? this.actor.y : this.actor.x;
        const centre = Math.min(length - this._pad, Math.max(this._pad, this._pointerX - origin));
        const w = this.base * 1.5;
        let area;
        if (!this.vertical)
            area = {x: centre - w / 2, y: LENS_RISE - rise, width: w, height: rise + 14};
        else if (this.side === 'left')
            area = {x: this._glassHeight - 14, y: centre - w / 2, width: rise + 14, height: w};
        else
            area = {x: LENS_RISE - rise, y: centre - w / 2, width: rise + 14, height: w};
        this._glass.addRegion('lens', area, {radius: 16, zIndex: 1});
    }

    // How much each icon is magnified by the pointer, along the dock, whose unmagnified length `baseLength` is
    // centred on `center` (computed against the unmagnified layout so the result does not feed back into itself).
    _magnify(center, baseLength) {
        const step = this.base + this._spacing;
        const separatorSpan = 1 + this._spacing;
        const hover = Math.max(0, this._hover.value);
        let cursor = center - baseLength / 2 + this._pad;
        const scales = this._items.map((_item, i) => {
            const slotCenter = cursor + this.base / 2;
            cursor += step + (this._separatorAfter.has(i) ? separatorSpan : 0);
            if (!this.magnify || this._pointerX === null || hover <= 0)
                return 1;
            const distance = (this._pointerX - slotCenter) / step;
            return 1 + (this.maxScale - 1) * hover * dockMagnification(distance);
        });
        // Per icon, how much the pointer "lights" it (0..1): lift and brightness.
        const influence = scales.map(sc => (this.maxScale > 1 ? (sc - 1) / (this.maxScale - 1) : 0));
        return {hover, scales, influence};
    }

    // The dock at the left or right of the screen: the same things as _relayout(), turned a quarter.
    _relayoutSide(monitor) {
        const base = this.base;
        const items = this._items;
        const n = items.length;
        const separators = this._separatorAfter.size;
        const separatorSpan = 1 + this._spacing;
        const left = this.side === 'left';
        const T = this._glassHeight;

        // Under the menu bar, centred in what is left.
        const panel = Main.layoutManager.panelBox;
        const top = monitor.y + Math.min(Math.max(0, panel.y + panel.height - monitor.y), monitor.height / 4);
        const center = top + (monitor.y + monitor.height - top) / 2;

        const baseLength = 2 * this._pad + n * base + (n - 1) * this._spacing + separators * separatorSpan;
        const {hover, scales, influence} = this._magnify(center, baseLength);
        const lengths = scales.map((scale, i) => (items[i] === this._dragItem ? -this._spacing : base * scale));
        const gap = this._dropIndex >= 0 ? base + this._spacing : 0;
        const length = Math.round(2 * this._pad + lengths.reduce((a, b) => a + b, 0) +
            (n - 1) * this._spacing + separators * separatorSpan + gap);

        const bouncing = items.some(item => item.bounceStart >= 0);
        const headroom = this._expanded || bouncing
            ? Math.ceil(base * (this.maxScale - 1) + base * 0.6 + 8)
            : 0;
        const width = this._float + T + headroom;

        // Slid out of the screen by `slide` of its width (and the float, so the glass leaves the screen).
        const slide = Math.min(1, Math.max(0, this._slide.value));
        const off = Math.round(slide * (width + FLOAT_MARGIN));
        const x = left ? monitor.x - off : monitor.x + monitor.width - width + off;
        const y = Math.round(Math.max(top, center - length / 2));
        this.actor.set_position(x, y);
        this.actor.set_size(width, length);
        if (this._edge) {
            this._edge.set_position(left ? monitor.x : monitor.x + monitor.width - EDGE, top);
            this._edge.set_size(EDGE, monitor.y + monitor.height - top);
        }

        // The plate stands `float` from the screen edge; the lens swells towards the screen.
        const plateX = left ? this._float : width - this._float - T;
        const glassX = left ? plateX : plateX - LENS_RISE;
        this._glass.set_position(glassX, 0);
        this._glass.set_size(T + LENS_RISE, length);
        this._glass.setStageOrigin(x + glassX, y);
        this._glass.updateRegion('plate', {x: left ? 0 : LENS_RISE, y: 0, width: T, height: length}, this._radius);
        this._placeLens(length, hover, influence);

        const itemWidth = width - this._float;
        const itemX = left ? this._float : 0;
        let cursor = this._pad;
        let separatorIndex = 0;
        items.forEach((item, i) => {
            if (i === this._dropIndex)
                cursor += gap;
            item.set_position(itemX, Math.round(cursor));
            item.visible = item !== this._dragItem;
            item.placeSide(itemWidth, lengths[i], scales[i], influence[i]);
            cursor += lengths[i] + this._spacing;
            if (this._separatorAfter.has(i)) {
                const separator = this._separators[separatorIndex++];
                const span = Math.round(base * 0.62);
                separator.set_size(span, 1);
                separator.set_position(Math.round(plateX + (T - span) / 2), Math.round(cursor - this._spacing / 2));
                cursor += separatorSpan;
            }
        });

        if (this._strut) {
            const reserved = T + this._float + this._settings.get_int('window-gap');
            this._strut.set_position(left ? monitor.x : monitor.x + monitor.width - reserved, monitor.y);
            this._strut.set_size(reserved, monitor.height);
        }
        this._placeTooltip(scales);
    }

    _relayout() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor || !this.actor)
            return;
        if (this.vertical) {
            this._relayoutSide(monitor);
            return;
        }

        const base = this.base;
        const step = base + this._spacing;
        const separatorWidth = 1 + this._spacing;
        const items = this._items;
        const n = items.length;
        const separators = this._separatorAfter.size;

        const baseWidth = 2 * this._pad + n * base + (n - 1) * this._spacing +
            separators * separatorWidth;
        const center = monitor.x + monitor.width / 2;

        const {hover, scales, influence} = this._magnify(center, baseWidth);

        // While an icon is dragged, its slot collapses and a gap opens where
        // it would land, so the other icons slide apart like macOS.
        const widths = scales.map((scale, i) => {
            if (items[i] === this._dragItem)
                return -this._spacing;
            return base * scale;
        });
        const gap = this._dropIndex >= 0 ? step : 0;
        const width = 2 * this._pad + widths.reduce((a, b) => a + b, 0) +
            (n - 1) * this._spacing + separators * separatorWidth + gap;

        const bouncing = items.some(item => item.bounceStart >= 0);
        const headroom = this._expanded || bouncing
            ? Math.ceil(base * (this.maxScale - 1) + base * 0.6 + 8)
            : 0;
        const height = this._float + this._glassHeight + headroom;

        const x = Math.round(center - width / 2);
        // Slid down below the bottom edge by `slide` of its height (and the float, so the glass leaves the screen).
        const slide = Math.min(1, Math.max(0, this._slide.value));
        const y = monitor.y + monitor.height - height + Math.round(slide * (height + FLOAT_MARGIN));
        this.actor.set_position(x, y);
        if (this._edge) {
            this._edge.set_position(monitor.x, monitor.y + monitor.height - EDGE);
            this._edge.set_size(monitor.width, EDGE);
        }
        this.actor.set_size(Math.round(width), height);

        const glassY = height - this._float - this._glassHeight;
        this._glass.set_position(0, glassY - LENS_RISE);
        this._glass.set_size(Math.round(width), this._glassHeight + LENS_RISE);
        this._glass.setStageOrigin(x, y + glassY - LENS_RISE);
        this._glass.updateRegion('plate', {x: 0, y: LENS_RISE, width: Math.round(width), height: this._glassHeight},
            this._radius);
        this._placeLens(Math.round(width), hover, influence);
        this._hud?.setGeometry(0, Math.round(glassY), Math.round(width), this._glassHeight);

        const iconBottom = glassY + this._pad + base;
        const dotY = glassY + this._glassHeight - Math.max(4, this._pad * 0.45);
        let left = this._pad;
        let separatorIndex = 0;
        items.forEach((item, i) => {
            if (i === this._dropIndex)
                left += gap;
            item.set_position(Math.round(left), 0);
            item.visible = item !== this._dragItem;
            item.setKey?.(items.slice(0, i + 1).filter(it => it.kind === 'app' || it.kind).length);
            item.place(Math.max(0, widths[i]), glassY + this._glassHeight, iconBottom, scales[i], dotY, influence[i]);
            left += widths[i] + this._spacing;
            if (this._separatorAfter.has(i)) {
                const separator = this._separators[separatorIndex++];
                const separatorHeight = Math.round(base * 0.62);
                separator.set_size(1, separatorHeight);
                separator.set_position(Math.round(left - this._spacing / 2),
                    Math.round(glassY + (this._glassHeight - separatorHeight) / 2));
                left += separatorWidth;
            }
        });

        if (this._strut) {
            // Same breathing room above the dock as on the screen sides.
            const reserved = this._glassHeight + this._float + this._settings.get_int('window-gap');
            this._strut.set_position(monitor.x, monitor.y + monitor.height - reserved);
            this._strut.set_size(monitor.width, reserved);
        }

        this._placeTooltip(scales);
    }

    _placeTooltip(scales) {
        const item = this._hoveredItem;
        if (!item || !this._items.includes(item))
            return;
        const i = this._items.indexOf(item);
        const [itemX, itemY] = item.get_transformed_position();
        const [labelWidth, labelHeight] = this._tooltip.get_size();
        if (this.vertical) {
            // Beside the icon, on the side of the screen.
            const reach = this.base * scales[i];
            const x = this.side === 'left'
                ? itemX + this._pad + reach + item.lift + 10
                : itemX + item.width - this._pad - reach - item.lift - 10 - labelWidth;
            this._tooltip.set_position(Math.round(x), Math.round(itemY + item.height / 2 - labelHeight / 2));
            return;
        }
        const iconTop = itemY + item.height - this._pad - this.base * scales[i] - item.lift;
        this._tooltip.set_position(
            Math.round(itemX + item.width / 2 - labelWidth / 2),
            Math.round(iconTop - labelHeight - 10));
    }

    onItemHover(item) {
        // (the dock may be taken down while the pointer is on an icon: the icon then loses its hover afterwards)
        if (!this._tooltip)
            return;
        if (item.hover) {
            this._hoveredItem = item;
            // macOS 27: apps that run without any window say so.
            const background = item.app && item.app.state === Shell.AppState.RUNNING &&
                item.app.get_windows().length === 0;
            // (the tooltip carries the full name written under the tile, which a small screen may cut short)
            const code = themeState.palette ? ((themeState.nodes && item.keyLabel ? item._nodeName() : '') || item.codename) : '';
            const name = code ? `${code}  //  ${item.name}` : item.name;
            this._tooltip.text = background
                ? `${name}\n${t('Running in Background', 'Exécutée en arrière-plan')}`
                : name;
            this._tooltip.ease({opacity: 255, duration: 120, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        } else if (this._hoveredItem === item) {
            this._hoveredItem = null;
            this._tooltip.ease({opacity: 0, duration: 120, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        }
        this._kick();
    }

    // Auto-hide: shown while the pointer is on the dock or on the edge strip, while a menu is open or an icon is
    // dragged; it goes down once it has been away for a moment.
    _syncHide() {
        if (!this.autohide || !this.actor)
            return;
        const wanted = this._edgeHover || this.actor.hover || this._dragItem || this._menuManager?.activeMenu;
        if (wanted) {
            if (this._hideId) {
                GLib.source_remove(this._hideId);
                this._hideId = 0;
            }
            this._slide.setTarget(0);
            this._kick();
        } else if (!this._hideId) {
            this._hideId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, HIDE_DELAY, () => {
                this._hideId = 0;
                if (!this.actor)
                    return GLib.SOURCE_REMOVE;
                const stillWanted = this._edgeHover || this.actor.hover || this._dragItem || this._menuManager?.activeMenu;
                if (stillWanted) {
                    this._syncHide();
                } else {
                    this._slide.setTarget(1);
                    this._kick();
                }
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    _onDockHover() {
        this._syncHide();
        if (this.actor.hover) {
            this._expanded = true;
            this._hover.setTarget(1);
        } else {
            this._hover.setTarget(0);
        }
        this._kick();
    }

    // True when the click was used to hide the app: it is running, one of its
    // windows has the focus and the setting is on.
    hideActive(app) {
        if (!this._settings.get_boolean('dock-click-minimize') || Main.overview.visible)
            return false;
        const focus = global.display.focus_window;
        if (!focus || focus.minimized || Shell.WindowTracker.get_default().get_window_app(focus) !== app)
            return false;
        const workspace = global.workspace_manager.get_active_workspace();
        const windows = app.get_windows().filter(w => !w.minimized && w.located_on_workspace?.(workspace) !== false);
        if (!windows.length)
            return false;
        for (const window of windows)
            window.minimize();
        return true;
    }

    // ---- notification counters -----------------------------------------

    _watchNotifications() {
        const tray = Main.messageTray;
        const watch = source => {
            if (this._watched.has(source))
                return;
            const ids = [];
            for (const name of ['notify::count', 'notification-added', 'notification-removed']) {
                try {
                    ids.push(source.connect(name, () => this._updateBadges()));
                } catch {
                    // That signal does not exist on this kind of source.
                }
            }
            ids.push(source.connect('destroy', () => {
                this._watched.delete(source);
                this._updateBadges();
            }));
            this._watched.set(source, ids);
        };
        this._watched = new Map();
        this._connect(tray, 'source-added', (_t, source) => {
            watch(source);
            this._updateBadges();
        });
        this._connect(tray, 'source-removed', () => this._updateBadges());
        for (const source of tray.getSources?.() ?? [])
            watch(source);
        this._updateBadges();
    }

    _unwatchNotifications() {
        for (const [source, ids] of this._watched ?? []) {
            for (const id of ids) {
                try {
                    source.disconnect(id);
                } catch {}
            }
        }
        this._watched = null;
    }

    _updateBadges() {
        if (!this.actor || this._actorGone || !this._settings.get_boolean('dock-badges'))
            return;
        const counts = new Map();
        for (const source of Main.messageTray.getSources?.() ?? []) {
            const id = source.app?.get_id?.() ?? source.policy?.id;
            const count = source.count ?? source.unseenCount ?? 0;
            if (id && count > 0)
                counts.set(id, (counts.get(id) ?? 0) + count);
        }
        for (const item of this._items) {
            if (!item.app)
                continue;
            const id = item.app.get_id();
            item.setBadge(counts.get(id) ?? counts.get(id.replace(/\.desktop$/, '')) ?? 0);
        }
        this._relayout();
    }

    // ---- poof ------------------------------------------------------------

    // The puff of smoke when an icon is dragged off the dock (or the trash is
    // emptied): a few soft circles swell, drift apart and fade.
    poof(x, y) {
        const group = Main.layoutManager.uiGroup;
        const puffs = [];
        for (let i = 0; i < 7; i++) {
            const size = 26 + Math.random() * 22;
            const puff = new St.Widget({style_class: 'gnomac-dock-poof', reactive: false,
                width: size, height: size});
            puff.set_pivot_point(0.5, 0.5);
            puff.set_position(Math.round(x - size / 2), Math.round(y - size / 2));
            puff.set_scale(0.3, 0.3);
            puff.opacity = 230;
            group.add_child(puff);
            puffs.push(puff);
            this._poofs ??= new Set();
            this._poofs.add(puff);
            puff.connect('destroy', () => this._poofs?.delete(puff));
            const angle = (i / 7) * 2 * Math.PI + Math.random() * 0.6;
            const distance = 26 + Math.random() * 30;
            puff.ease({
                scale_x: 1.7 + Math.random() * 0.7,
                scale_y: 1.7 + Math.random() * 0.7,
                translation_x: Math.cos(angle) * distance,
                translation_y: Math.sin(angle) * distance - 10,
                opacity: 0,
                duration: 520 + Math.random() * 160,
                mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
                onStopped: () => puff.destroy(),
            });
        }
        try {
            global.display.get_sound_player().play_from_theme('trash-empty', 'Poof', null);
        } catch {}
    }

    _onAppState(app) {
        const item = this._items.find(i => i.app && i.app.get_id() === app.get_id());
        if (item && app.state === Shell.AppState.RUNNING)
            item.stopBounce = true;
        // Running apps outside the favourites appear and disappear.
        this._rebuild();
    }

    // Where an app's icon is on the stage right now: {x, y, width, height, cx,
    // cy}, or null when the app has no icon in the dock. Windows travel to and
    // from this rectangle (lib/windowMotion.js).
    getAppTarget(appId) {
        const item = this._items.find(i => i.app && i.app.get_id() === appId);
        if (!item || !item.get_stage())
            return null;
        const [x, y] = item.icon.get_transformed_position();
        const [width, height] = item.icon.get_transformed_size();
        if (!width || !height)
            return null;
        return {x, y, width, height, cx: x + width / 2, cy: y + height / 2};
    }

    // The icon reacts to something happening to its app: a short lift (a
    // window arriving, a launch), no bounce.
    pulseApp(appId, lift = 4) {
        const item = this._items.find(i => i.app && i.app.get_id() === appId);
        if (!item)
            return;
        item.pulse?.cancel();
        item.pulse = timelines.run({
            duration: MotionTokens.medium, easing: Easing.smooth,
            onFrame: (_e, raw) => {
                item._pulse = lift * Math.sin(Math.PI * raw);
                this._relayout();
            },
            onDone: () => {
                item._pulse = 0;
                item.pulse = null;
                this._relayout();
            },
        });
    }

    bounce(item) {
        if (item.bounceStart >= 0)
            return;
        item.bounceStart = GLib.get_monotonic_time();
        item.stopBounce = false;
        this._kick();
    }

    _updateBounce(item) {
        if (item.bounceStart < 0)
            return false;
        const elapsed = (GLib.get_monotonic_time() - item.bounceStart) / 1e6;
        const cycle = Math.floor(elapsed / BOUNCE_PERIOD);
        const phase = (elapsed % BOUNCE_PERIOD) / BOUNCE_PERIOD;
        // Finish the current hop before stopping, as macOS does.
        if ((item.stopBounce && cycle >= 1) || elapsed > BOUNCE_TIMEOUT) {
            if (phase < 0.1 || elapsed > BOUNCE_TIMEOUT + BOUNCE_PERIOD) {
                item.bounceStart = -1;
                item.lift = 0;
                return false;
            }
        }
        item.lift = Math.sin(Math.PI * phase) * this.base * 0.5;
        return true;
    }

    _kick() {
        if (this._ticking)
            return;
        this._ticking = true;
        getTicker().add(this._tick);
    }

    _onTick(dt) {
        if (!this.actor)
            return false;
        this._hover.step(dt);
        this._slide.step(dt);
        let bouncing = false;
        for (const item of this._items)
            bouncing = this._updateBounce(item) || bouncing;

        // Collapse the transparent headroom once the dock is at rest, or it
        // would keep swallowing clicks meant for the windows above it.
        if (!this.actor.hover && this._hover.target === 0 && this._hover.settled) {
            this._hover.snap(0);
            this._expanded = false;
        }

        this._relayout();

        const active = bouncing || !this._hover.settled || !this._slide.settled;
        if (!active) {
            this._ticking = false;
            this._publishSoon();
        }
        return active;
    }

    // The dock settles many times in a row while the pointer sweeps over it:
    // the rectangles are published once it has been still for a moment.
    _publishSoon() {
        if (this._publishDebounceId)
            GLib.source_remove(this._publishDebounceId);
        this._publishDebounceId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
            this._publishDebounceId = 0;
            this._publishIconGeometry();
            return GLib.SOURCE_REMOVE;
        });
    }

    // Tell mutter where each app sits in the dock: minimize animations
    // (our Genie, and GNOME's own) fly windows into that rectangle.
    _publishIconGeometry() {
        // During shell shutdown the actors die before disable() runs.
        if (!this.actor || this._actorGone)
            return;
        for (const item of this._items) {
            if (!item.app)
                continue;
            const [x, y] = item.icon.get_transformed_position();
            const [width, height] = item.icon.get_transformed_size();
            if (![x, y, width, height].every(Number.isFinite))
                continue;
            const rect = new Mtk.Rectangle({
                x: Math.round(x),
                y: Math.round(y),
                width: Math.round(width),
                height: Math.round(height),
            });
            for (const window of item.app.get_windows())
                window.set_icon_geometry(rect);
        }
    }

    get trashIconName() {
        return this._trash?.iconName ?? 'user-trash';
    }

    openLaunchpad() {
        const launchpad = this._extension.launchpad;
        if (launchpad)
            launchpad.toggle();
        else
            Main.overview.showApps();
    }

    openDownloads(item) {
        this._tooltip.opacity = 0;
        this._downloads.open(item.icon);
    }

    // ---- drag and drop -------------------------------------------------

    _favoriteCount() {
        return AppFavorites.getAppFavorites().getFavorites().length;
    }

    onDragBegin(item) {
        this._dragItem = item;
        this._tooltip.opacity = 0;
        this._syncHide();
        this._relayout();
    }

    onDragEnd(item, accepted) {
        const wasFavorite = AppFavorites.getAppFavorites().isFavorite(item.app.get_id());
        const [dockX, dockY] = this.actor.get_transformed_position();
        const glassTop = dockY + this.actor.height - this._glassHeight - this._float;
        // Far enough from the plate, towards the middle of the screen.
        let draggedAway;
        if (this.side === 'left')
            draggedAway = this._lastDragX !== undefined && this._lastDragX > dockX + this._float + this._glassHeight + this.base * 1.5;
        else if (this.side === 'right')
            draggedAway = this._lastDragX !== undefined && this._lastDragX < dockX + this.actor.width - this._float - this._glassHeight - this.base * 1.5;
        else
            draggedAway = this._lastDragY !== undefined && this._lastDragY < glassTop - this.base * 1.5;
        this._dragItem = null;
        this._dropIndex = -1;
        this._syncHide();
        // Dragging a pinned app off the dock unpins it (macOS "Remove").
        if (!accepted && wasFavorite && draggedAway) {
            AppFavorites.getAppFavorites().removeFavorite(item.app.get_id());
            this.poof(this._lastDragX ?? 0, this._lastDragY ?? 0);
        }
        this._relayout();
    }

    _onDragMotion(event) {
        this._lastDragX = event.x;
        this._lastDragY = event.y;
        if (this._dropIndex >= 0 && !this.actor.contains(event.targetActor)) {
            this._dropIndex = -1;
            this._relayout();
        }
        return DND.DragMotionResult.CONTINUE;
    }

    // `at` is the position along the dock (x at the bottom, y at a side).
    _indexAt(at) {
        // Only the pinned section accepts drops.
        const limit = this._favoriteCount();
        let index = 0;
        for (const item of this._items.slice(0, limit)) {
            const middle = this.vertical ? item.y + item.height / 2 : item.x + item.width / 2;
            if (item !== this._dragItem && at < middle)
                break;
            index++;
        }
        return Math.min(index, limit);
    }

    handleDragOver(source, _actor, x, y, _time) {
        if (!source?.app)
            return DND.DragMotionResult.NO_DROP;
        const index = this._indexAt(this.vertical ? y : x);
        if (index !== this._dropIndex) {
            this._dropIndex = index;
            this._relayout();
        }
        return DND.DragMotionResult.MOVE_DROP;
    }

    acceptDrop(source, _actor, x, y, _time) {
        if (!source?.app)
            return false;
        const favorites = AppFavorites.getAppFavorites();
        const id = source.app.get_id();
        let position = this._indexAt(this.vertical ? y : x);
        const current = favorites.getFavorites().findIndex(app => app.get_id() === id);
        if (current >= 0) {
            if (current < position)
                position--;
            favorites.moveFavoriteToPos(id, position);
        } else {
            favorites.addFavoriteAtPos(id, position);
        }
        this._dropIndex = -1;
        return true;
    }

    // ---- menus ---------------------------------------------------------

    // The side of the menu that faces the icon.
    get _menuSide() {
        return {bottom: St.Side.BOTTOM, left: St.Side.LEFT, right: St.Side.RIGHT}[this.side];
    }

    _specialMenu(item) {
        const menu = new PopupMenu.PopupMenu(item, 0.5, this._menuSide);
        const add = (label, callback) => {
            const entry = new PopupMenu.PopupMenuItem(label);
            entry.connect('activate', callback);
            menu.addMenuItem(entry);
        };
        if (item.kind === 'trash') {
            add(t('Open', 'Ouvrir'), () => openTrash());
            menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
            add(t('Empty Trash…', 'Vider la Corbeille…'), () => confirmEmptyTrash());
        } else if (item.kind === 'window') {
            add(t('Show', 'Afficher'), () => this.restoreWindow(item.window));
            add(t('Close', 'Fermer'), () => item.window.delete(global.get_current_time()));
        } else if (item.kind === 'downloads') {
            add(t('Open Downloads', 'Ouvrir Téléchargements'), () => {
                const uri = Gio.File.new_for_path(downloadsDir()).get_uri();
                Gio.AppInfo.launch_default_for_uri(uri, global.create_app_launch_context(0, -1));
            });
        } else {
            return null;
        }
        return menu;
    }

    openMenu(item) {
        if (!item.app) {
            if (!item.menu) {
                item.menu = this._specialMenu(item);
                if (!item.menu)
                    return;
                Main.uiGroup.add_child(item.menu.actor);
                this._menuManager.addMenu(item.menu);
                item.menu.connect('open-state-changed', () => this._syncHide());
            }
            this._tooltip.opacity = 0;
            item.menu.open(BoxPointer.PopupAnimation.FULL);
            return;
        }
        if (!item.menu) {
            item.menu = new AppMenu(item, this._menuSide, {
                favoritesSection: true,
                showSingleWindows: true,
            });
            item.menu.setApp(item.app);
            Main.uiGroup.add_child(item.menu.actor);
            this._menuManager.addMenu(item.menu);
            item.menu.connect('open-state-changed', () => this._syncHide());
        }
        this._tooltip.opacity = 0;
        item.menu.open(BoxPointer.PopupAnimation.FULL);
    }
}
