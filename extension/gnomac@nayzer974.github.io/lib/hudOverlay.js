// The HUD ornaments of a complete theme: what frames the whole screen in the
// game interfaces the themes are modelled on. Drawn once (Cairo) on a layer
// just above the wallpaper and below every window, one drawing per display,
// redrawn only when the displays change: no timer, no cost at rest.
//
// What is drawn depends on the theme's layout profile (lib/themeState.js):
//   corporate  nothing
//   netrunner  a thin line under the menu bar, corner indices [1] [2]
//   security   the same, plus real data written along the screen edges (machine,
//              kernel, processors), a frame line at the bottom and a code box
// The data is read once, when the layer is built: it is a label, not a monitor.

import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {NodeCanvas} from './nodeCanvas.js';
import {nodeColors} from './nodeColors.js';
import {HEADER, MOCK, nodeOffset, nodeScale} from './nodeMetrics.js';
import {hexMatrix} from './sysinfo.js';
import {sampler} from './sysread.js';
import {shellClosing} from './shutdown.js';
import {themeState} from './themeState.js';

const MARGIN = 26;           // px between the screen edge and the ornaments
const FONT = 'Oxanium';      // the family the ornaments use when it is installed

function readText(path) {
    try {
        const [ok, bytes] = GLib.file_get_contents(path);
        return ok ? new TextDecoder().decode(bytes).trim() : '';
    } catch {
        return '';
    }
}

// A few true facts about the machine, as short codes.
function machineFacts() {
    const host = GLib.get_host_name().toUpperCase();
    const kernel = readText('/proc/sys/kernel/osrelease').split('-')[0];
    const id = readText('/etc/machine-id').slice(0, 8).toUpperCase();
    const cores = GLib.get_num_processors();
    return {host, kernel, id, cores, machineId: readText('/etc/machine-id').trim() || host, user: GLib.get_user_name()};
}

const rgba = (c, alpha) => [c.r / 255, c.g / 255, c.b / 255, alpha];

export class HudOverlay {
    constructor() {
        this._actor = null;
        this._areas = [];
        this._monitorsId = 0;
        this._facts = null;
    }

    // Shows the ornaments the active theme asks for (or none).
    // `info`: {online} for the node frame (how many GNOMAC modules are running).
    sync(enabled, info = null) {
        this._info = info;
        const profile = themeState.profile;
        const want = enabled && themeState.palette && (themeState.nodes || (profile && profile !== 'corporate'));
        if (!want) {
            this.destroy();
            return;
        }
        const key = `${themeState.id}:${profile}`;
        if (this._actor && this._key === key)
            return;
        this.destroy();
        this._key = key;
        this._profile = profile;
        this._facts ??= machineFacts();
        this._actor = new St.Widget({name: 'gnomacHudOverlay', reactive: false});
        const background = Main.layoutManager._backgroundGroup;
        if (background?.get_parent() === global.window_group)
            global.window_group.insert_child_above(this._actor, background);
        else
            global.window_group.insert_child_at_index(this._actor, 0);
        this._monitorsId = Main.layoutManager.connect('monitors-changed', () => this._build());
        this._build();
        // The modules are built a few at a time at login: count them again once they are all up.
        // (and again every 20 s, with the link: a repaint of a few lines of text)
        sampler.wantLink++;
        this._linkWanted = true;
        this._later = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 5, () => {
            for (const area of this._areas)
                area.queue_repaint();
            this._later = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 20, () => {
                for (const area of this._areas)
                    area.queue_repaint();
                return GLib.SOURCE_CONTINUE;
            });
            return GLib.SOURCE_REMOVE;
        });
    }

    _build() {
        for (const area of this._areas)
            area.destroy();
        this._areas = [];
        Main.layoutManager.monitors.forEach((monitor, index) => {
            const area = new St.DrawingArea({
                x: monitor.x, y: monitor.y, width: monitor.width, height: monitor.height, reactive: false,
            });
            area.connect('repaint', () => this._paint(area, monitor, index));
            this._actor.add_child(area);
            this._areas.push(area);
        });
    }

    _paint(area, monitor, index) {
        if (shellClosing())
            return;
        if (themeState.nodes) {
            this._paintNodes(area, monitor, index);
            return;
        }
        const cr = area.get_context();
        const [w, h] = area.get_surface_size();
        const palette = themeState.palette;
        const line = palette.steel ?? palette.ink;
        const accent = palette.accent;
        const top = Main.panel.height + 14;
        const security = this._profile === 'security';
        cr.selectFontFace(FONT, 0, 0);
        cr.setLineWidth(1);

        // A thin line across the top, under the menu bar, with an accent stub.
        cr.setSourceRGBA(...rgba(line, 0.55));
        cr.moveTo(MARGIN, top + 0.5);
        cr.lineTo(w - MARGIN, top + 0.5);
        cr.stroke();
        cr.setSourceRGBA(...rgba(accent, 0.9));
        cr.rectangle(MARGIN, top - 1, 60, 3);
        cr.fill();

        // Corner indices: a small filled square with the number of the display
        // and a mark, at the top left and the top right.
        // (in the strip between the menu bar and the line: nothing is on it)
        const indexBox = (x, label) => {
            const y = top - 13;
            cr.setSourceRGBA(...rgba(accent, 0.95));
            cr.rectangle(x, y, 11, 11);
            cr.fill();
            cr.setSourceRGBA(...rgba(palette.shade, 1));
            cr.setFontSize(8);
            cr.moveTo(x + 3, y + 9);
            cr.showText(label);
            cr.setSourceRGBA(...rgba(accent, 0.6));
            cr.rectangle(x - 9, y, 6, 3);
            cr.fill();
        };
        indexBox(MARGIN + 9, String(index + 1));
        indexBox(w - MARGIN - 11, String.fromCharCode(65 + index));

        if (security) {
            const f = this._facts;
            // Real data written up the left edge and down the right edge.
            cr.setFontSize(9);
            cr.setSourceRGBA(...rgba(line, 0.85));
            const vertical = (x, y, text, angle) => {
                cr.save();
                cr.translate(x, y);
                cr.rotate(angle);
                cr.moveTo(0, 0);
                cr.showText(text);
                cr.restore();
            };
            vertical(14, h * 0.62, `${f.host}  ${f.kernel}  ${f.cores} CORES`, -Math.PI / 2);
            vertical(w - 14, h * 0.38, `NODE ${f.id}  ·  DISPLAY ${index + 1}  ${monitor.width}x${monitor.height}`, Math.PI / 2);

            // A frame line at the bottom with a cut, and a code box at the right.
            const bottom = h - MARGIN;
            cr.setSourceRGBA(...rgba(line, 0.45));
            cr.moveTo(MARGIN, bottom + 0.5);
            cr.lineTo(w * 0.5 - 40, bottom + 0.5);
            cr.lineTo(w * 0.5 - 30, bottom - 9.5);
            cr.lineTo(w * 0.5 + 30, bottom - 9.5);
            cr.lineTo(w * 0.5 + 40, bottom + 0.5);
            cr.lineTo(w - MARGIN, bottom + 0.5);
            cr.stroke();
            const name = (themeState.label('code', '') || f.host).slice(0, 18);
            const box = {x: w - MARGIN - 230, y: bottom - 34, w: 230, h: 22};
            cr.setSourceRGBA(...rgba(accent, 0.85));
            cr.rectangle(box.x + 0.5, box.y + 0.5, box.w, box.h);
            cr.moveTo(box.x + 90.5, box.y);
            cr.lineTo(box.x + 90.5, box.y + box.h);
            cr.stroke();
            cr.setFontSize(9);
            cr.moveTo(box.x + 6, box.y + 15);
            cr.showText(f.id);
            cr.moveTo(box.x + 96, box.y + 15);
            cr.showText(name);
        }
        cr.$dispose();
    }


    // The frame of a node desktop, in the coordinates of the mock-up (1920 x 1080, scaled
    // and centred): the notched line under the header, the "SYSTEM CHECK" row, the link
    // text on the header row, a notched line along the bottom (the dock sits in its
    // notch), a few facts in small type, the hex columns on the edges. The header text
    // itself (brand, date, time) is the menu bar's (modules/topbar.js), above this. Every
    // word is a fact about this machine or a shortcut that exists.
    _paintNodes(area, monitor, index) {
        if (monitor !== Main.layoutManager.primaryMonitor && Main.layoutManager.monitors.length > 1) {
            this._paintExtended(area, monitor, index);
            return;
        }
        const cr = area.get_context();
        const [w, h] = area.get_surface_size();
        const c = nodeColors();
        const k = nodeScale(w, h);
        const ox = nodeOffset(w, k);
        const X = x => ox + x * k;
        const f = this._facts;
        const nc = new NodeCanvas(cr, c).legible(k, 1);
        const rgb = (col, a = 1) => [col.r / 255, col.g / 255, col.b / 255, a];
        const mid = w / 2;
        const line = HEADER.line * k;
        const notch = HEADER.notch * k;
        const stroke = () => {
            cr.setLineWidth(1.5 * k);
            cr.setSourceRGBA(...rgb(c.neon, 0.85));
            cr.stroke();
        };
        cr.moveTo(X(MOCK.margin), line);
        cr.lineTo(mid - HEADER.notchHalf * k, line);
        cr.lineTo(mid - HEADER.notchInner * k, notch);
        cr.lineTo(mid + HEADER.notchInner * k, notch);
        cr.lineTo(mid + HEADER.notchHalf * k, line);
        cr.lineTo(X(MOCK.width - MOCK.margin), line);
        stroke();

        // SYSTEM CHECK: the number of GNOMAC modules that are running.
        const online = this._info?.online?.() ?? 0;
        const row = HEADER.check * k;
        nc.text(X(60), row, 'SYSTEM CHECK', {size: 14 * k, weight: 600, ls: 2.5 * k});
        for (let i = 0; i < 10; i++) {
            cr.setSourceRGBA(...(i < Math.min(10, online) ? rgb(c.neon) : rgb(c.steel, 0.4)));
            cr.rectangle(X(206 + i * 8), 67 * k, 6 * k, 11 * k);
            cr.fill();
        }
        nc.text(X(296), row, `${online} MODULES ACTIFS`, {size: 11 * k, fill: c.steel, weight: 500, ls: 1.5 * k});

        // The link, on the header row, right: the latency to the gateway, the VPN, the
        // battery. It ends where the menu bar's indicators begin (the primary display).
        if (monitor === Main.layoutManager.primaryMonitor) {
            const snap = sampler.get();
            const parts = [snap.link?.latency != null ? `LINK ${snap.link.latency} MS` : 'LINK —'];
            parts.push(snap.link?.vpn?.length ? `VPN ${snap.link.vpn[0].toUpperCase()}` : 'VPN —');
            if (snap.battery)
                parts.push(`${snap.battery.pct} %`);
            const bar = this._indicators();
            const end = bar ? bar.x - 26 * k : X(MOCK.width - MOCK.margin);
            nc.text(end, 38 * k, parts.join('   ·   '), {size: 15 * k, fill: c.redLight, weight: 600, ls: 2.5 * k, anchor: 'end'});
            // The indicators of the shell (network, sound, battery, menu) in a cut-corner
            // frame, like the dock's tiles: they stay GNOME's, in the theme's shape.
            if (bar) {
                const pad = 8 * k;
                nc.poly(nc.cut(bar.x - pad, bar.y + 12 * k, bar.width + 2 * pad, bar.height - 24 * k, 8 * k, 'tr,bl'),
                    {fill: c.graph, fillOp: 0.9, stroke: c.neon, strokeOp: 0.85, sw: 1.2 * k});
            }
        }

        const bottom = h - HEADER.bottomLine * k;
        cr.moveTo(X(MOCK.margin), bottom);
        cr.lineTo(mid - HEADER.notchHalf * k, bottom);
        cr.lineTo(mid - HEADER.notchInner * k, h - HEADER.bottomNotch * k);
        cr.lineTo(mid + HEADER.notchInner * k, h - HEADER.bottomNotch * k);
        cr.lineTo(mid + HEADER.notchHalf * k, bottom);
        cr.lineTo(X(MOCK.width - MOCK.margin), bottom);
        stroke();
        nc.text(X(60), h - 18 * k, `SESSION ${f.user.toUpperCase()}  ·  WAYLAND  ·  NOYAU ${f.kernel.split('-')[0]}  ·  ${f.cores} CŒURS`,
            {size: 10 * k, fill: c.steel, weight: 500, ls: 1.5 * k});
        // (the shortcuts that exist, read from the settings: no invented key)
        nc.text(X(MOCK.width - MOCK.margin), h - 18 * k, this._info?.shortcuts?.() ?? '',
            {size: 10 * k, fill: c.steel, weight: 500, ls: 1.5 * k, anchor: 'end'});

        // The hex columns on the edges and the vertical micro-text.
        const codes = hexMatrix(f.machineId, 4 * 30);
        for (let col = 0; col < 4; col++) {
            const x = col < 2 ? 14 * k + col * 24 * k : w - 56 * k + (col - 2) * 24 * k;
            for (let j = 0; j < 30; j++)
                nc.mono(x, (106 + j * 27) * k, codes[col * 30 + j], 9 * k, c.steel, 0.1 + 0.12 * (((j + col) % 3) === 0));
        }
        cr.save();
        cr.translate(30 * k, h * 0.62);
        cr.rotate(-Math.PI / 2);
        nc.text(0, 0, `${f.host.toUpperCase()} · ${f.kernel.split('-')[0]} · ${f.cores} CORES`, {size: 9 * k, fill: c.steel, op: 0.8, ls: 2 * k});
        cr.restore();
        cr.save();
        cr.translate(w - 28 * k, h * 0.28);
        cr.rotate(Math.PI / 2);
        nc.text(0, 0, `NODE ${f.machineId.slice(0, 8).toUpperCase()} · DISPLAY ${index + 1} · ${monitor.width}x${monitor.height}`,
            {size: 9 * k, fill: c.steel, op: 0.8, ls: 2 * k});
        cr.restore();
        cr.$dispose();
    }

    // The frame of a display that is not the main one (EXTENDED MODE, docs/concept-v3 07-extended-*):
    // a compact notched line under a 40 px bar, a notched line along the bottom with the compact dock
    // in its notch, very quiet hex columns on the edges. No SYSTEM CHECK row, no link: the work
    // area is the rest of the display.
    _paintExtended(area, monitor, index) {
        const cr = area.get_context();
        const [w, h] = area.get_surface_size();
        const c = nodeColors();
        const k = nodeScale(w, h);
        const ox = nodeOffset(w, k);
        const X = x => ox + x * k;
        const nc = new NodeCanvas(cr, c).legible(k, 1);
        const f = this._facts;
        const mid = w / 2;
        const rgb = (col, a = 1) => [col.r / 255, col.g / 255, col.b / 255, a];
        const notch = (y, dy) => {
            cr.moveTo(40 * k + ox, y);
            cr.lineTo(mid - 150 * k, y);
            cr.lineTo(mid - 134 * k, y + dy);
            cr.lineTo(mid + 134 * k, y + dy);
            cr.lineTo(mid + 150 * k, y);
            cr.lineTo(w - 40 * k - ox, y);
            cr.setLineWidth(1.5 * k);
            cr.setSourceRGBA(...rgb(c.neon, 0.85));
            cr.stroke();
        };
        notch(38 * k, 12 * k);
        notch(h - 34 * k, -12 * k);
        nc.text(X(40), h - 12 * k, `SESSION ${f.user.toUpperCase()}  ·  ÉCRAN ${index + 1}  ·  WAYLAND`, {size: 10 * k, fill: c.steel, weight: 500, ls: 1.5 * k});
        nc.text(w - ox - 40 * k, h - 12 * k, 'SUPER+MAJ+FLÈCHE  DÉPLACER SUR UN AUTRE ÉCRAN      SUPER+ENTRÉE  CONSOLE',
            {size: 10 * k, fill: c.steel, weight: 500, ls: 1.5 * k, anchor: 'end'});
        const codes = hexMatrix(f.machineId, 2 * 30);
        for (let col = 0; col < 2; col++) {
            for (let j = 0; j < 30; j++) {
                nc.mono(14 * k + col * 24 * k, (96 + j * 30) * k, codes[col * 30 + j], 9 * k, c.steel, 0.12);
                nc.mono(w - 50 * k + col * 24 * k, (96 + j * 30) * k, codes[60 - 1 - (col * 30 + j)], 9 * k, c.steel, 0.12);
            }
        }
        cr.$dispose();
    }

    // Where the menu bar's own indicators (right box) are, on the stage, or null. The box is held
    // with a 'destroy' listener: while the shell exits the panel's boxes die before the overlay stops
    // painting, and reading a dead box logs "has been already disposed".
    _indicators() {
        const box = Main.panel._rightBox;
        if (box !== this._seen) {       // (compared by identity only: a dead box is never touched)
            this._unwatchBox();
            this._seen = box ?? null;
            this._box = box ?? null;
            if (box)
                this._boxId = box.connect('destroy', () => {
                    this._box = null;
                    this._boxId = 0;
                });
        }
        if (!this._box?.mapped)
            return null;
        const [x, y] = this._box.get_transformed_position();
        const [width, height] = this._box.get_transformed_size();
        return width > 0 ? {x, y, width, height} : null;
    }

    _unwatchBox() {
        if (this._box && this._boxId)
            this._box.disconnect(this._boxId);
        this._box = null;
        this._seen = null;
        this._boxId = 0;
    }

    destroy() {
        if (this._linkWanted) {
            sampler.wantLink = Math.max(0, sampler.wantLink - 1);
            this._linkWanted = false;
        }
        if (this._later) {
            GLib.source_remove(this._later);
            this._later = 0;
        }
        if (this._monitorsId) {
            Main.layoutManager.disconnect(this._monitorsId);
            this._monitorsId = 0;
        }
        this._areas = [];
        this._unwatchBox();
        this._actor?.destroy();
        this._actor = null;
        this._key = null;
        this._profile = null;
    }
}
