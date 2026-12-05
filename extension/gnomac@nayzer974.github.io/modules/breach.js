// BREACH: the "search protocol" panel of the mock-up docs/concept-v3 04-netrunner-breach (1920 x 1080,
// scaled to the screen): a query line, the applications found, a code matrix, a buffer, four
// sequences, the recent applications, the clipboard and the system actions.
//
// INTERFACE ONLY. It starts nothing, scans nothing, connects to nothing and runs no command:
//   - the applications found are the installed ones (read only: names, descriptions, icons);
//     "launch" is unavailable and the panel says so;
//   - the four sequences and the four system actions are listed UNAVAILABLE, a banner says
//     "INTERFACE SEULE" the whole time, and what is pressed is answered with a refusal line, never
//     with an action;
//   - the clipboard is NOT read (it can hold secrets): its zone says so;
//   - ICE TRACE (the code grid) and the buffer are decoration, and are labelled as such.
// The only motion is a short reveal when the panel opens, and the cursor of the query line.
//
// Keys: type to search, Up / Down choose, Tab changes group (applications, sequences, actions),
// Enter answers that launching is unavailable, Ctrl+U clears the query, Esc closes. Super+B opens it
// (setting `breach-shortcut`) or the Spotlight action.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {BANNER, GRID, REFUSALS, SEQUENCES, SYSTEM_ACTIONS, bufferCodes, cellBox, cellText, gridBody, matrixCodes, rankApps, revealAt, selectionBands}
    from '../lib/breachSpec.js';
import {appRole} from '../lib/hudText.js';
import {NodeCanvas} from '../lib/nodeCanvas.js';
import {nodeColors} from '../lib/nodeColors.js';
import {MOCK, nodeOffset, nodeScale} from '../lib/nodeMetrics.js';
import {getTicker} from '../lib/spring.js';
import {themeState} from '../lib/themeState.js';

// Gio.DesktopAppInfo moved to GioUnix.DesktopAppInfo in GLib 2.86 (see lib/notificationOpen.js).
const GioUnix = await import('gi://GioUnix?version=2.0').then(m => m.default).catch(() => null);
const DesktopAppInfo = GioUnix?.DesktopAppInfo ?? Gio.DesktopAppInfo;

const SHORTCUT_KEY = 'breach-shortcut';
const REVEAL_MS = 950;
const BLOCKS = 8;
const GROUPS = ['apps', 'sequences', 'actions'];

export class Breach {
    constructor(extension) {
        this._extension = extension;
        this._settings = extension.getSettings();
        this._root = null;
        this._apps = null;
    }

    enable() {
        this._extension.breach = this;
        Main.wm.addKeybinding(SHORTCUT_KEY, this._settings, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP, () => this.toggle());
    }

    disable() {
        Main.wm.removeKeybinding(SHORTCUT_KEY);
        if (this._waitId) {
            GLib.source_remove(this._waitId);
            this._waitId = 0;
        }
        this.close();
        if (this._extension.breach === this)
            this._extension.breach = null;
        this._settings = null;
        this._apps = null;
    }

    toggle() {
        if (this._root)
            this.close();
        else
            this._openWhenReleased();
    }

    // (as the other panels: wait for Super to be up, or the shell opens the Activities over us)
    _openWhenReleased() {
        if (this._waitId)
            return;
        let tries = 0;
        this._waitId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 30, () => {
            const [, , mods] = global.get_pointer();
            if ((mods & Clutter.ModifierType.SUPER_MASK) && ++tries < 20)
                return GLib.SOURCE_CONTINUE;
            this._waitId = 0;
            this.open();
            return GLib.SOURCE_REMOVE;
        });
    }

    // ------------------------------------------------------------------ the installed applications (read only)

    _installed() {
        if (this._apps)
            return this._apps;
        const entries = [];
        const seen = new Set();
        const add = info => {
            if (!info || seen.has(info.get_id()) || !info.should_show())
                return;
            seen.add(info.get_id());
            const desktop = !!DesktopAppInfo && info instanceof DesktopAppInfo;
            const role = appRole(info.get_id());
            const codename = role ? themeState.label?.(role, '') : '';
            const kind = (desktop && info.get_generic_name?.()) || info.get_description() || '';
            entries.push({
                id: info.get_id(), name: info.get_display_name() ?? info.get_name(),
                description: codename ? (kind ? `${codename}  ·  ${kind}` : codename) : kind, keywords: desktop ? (info.get_keywords?.() ?? []) : [],
                icon: info.get_icon(), role,
            });
        };
        // The most used first (so that an empty query shows what you use), then all the others by name.
        try {
            for (const app of Shell.AppUsage.get_default().get_most_used())
                add(app.get_app_info());
        } catch {
            // no usage statistics yet
        }
        const rest = Shell.AppSystem.get_default().get_installed().filter(i => !seen.has(i.get_id()))
            .sort((a, b) => (a.get_display_name() ?? '').localeCompare(b.get_display_name() ?? ''));
        rest.forEach(add);
        this._apps = entries;
        return entries;
    }

    // ------------------------------------------------------------------ opening and closing

    open() {
        if (this._root || !this._settings)
            return;
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor)
            return;
        this._monitor = monitor;
        this._query = '';
        this._results = rankApps(this._installed(), '', 5);
        this._recents = this._installed().slice(0, 6);
        this._group = 0;
        this._sel = [0, 0, 0];
        this._status = '';
        this._hover = null;
        this._hits = [];
        this._cursorOn = true;
        this._reveal = 0;
        this._icons = [];
        this._root = new St.Widget({x: monitor.x, y: monitor.y, width: monitor.width, height: monitor.height, reactive: true, can_focus: true});
        this._area = new St.DrawingArea({width: monitor.width, height: monitor.height, reactive: false});
        this._area.connect('repaint', area => this._draw(area));
        this._root.add_child(this._area);
        // The icons of the applications are the applications' own, shown over the drawing.
        for (let i = 0; i < 11; i++) {
            const icon = new St.Icon({icon_size: 40, visible: false});
            this._root.add_child(icon);
            this._icons.push(icon);
        }
        Main.layoutManager.uiGroup.add_child(this._root);
        Main.layoutManager.uiGroup.set_child_above_sibling(this._root, null);
        this._grab = Main.pushModal(this._root, {actionMode: Shell.ActionMode.POPUP});
        if (!this._grab) {
            this._root.destroy();
            this._root = null;
            return;
        }
        this._root.connect('key-press-event', (_a, event) => this._onKey(event));
        this._root.connect('button-press-event', (_a, event) => this._onPress(event));
        this._root.connect('motion-event', (_a, event) => this._onMotion(event));
        this._root.grab_key_focus();
        // The reveal: one short tween on the shared ticker, then nothing moves but the cursor.
        this._started = GLib.get_monotonic_time();
        this._tick = () => {
            if (!this._root)
                return false;
            this._reveal = Math.min(1, (GLib.get_monotonic_time() - this._started) / 1000 / REVEAL_MS);
            this._area?.queue_repaint();
            return this._reveal < 1;
        };
        getTicker().add(this._tick);
        this._blink = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 550, () => {
            this._cursorOn = !this._cursorOn;
            if (this._reveal >= 1)
                this._area?.queue_repaint();
            return GLib.SOURCE_CONTINUE;
        });
    }

    close() {
        if (!this._root)
            return;
        if (this._tick) {
            getTicker().remove(this._tick);
            this._tick = null;
        }
        for (const id of ['_blink', '_statusId']) {
            if (this[id]) {
                GLib.source_remove(this[id]);
                this[id] = 0;
            }
        }
        if (this._grab) {
            Main.popModal(this._grab);
            this._grab = null;
        }
        const root = this._root;
        this._root = null;
        this._area = null;
        this._icons = [];
        root.destroy();
    }

    // ------------------------------------------------------------------ input

    _say(kind) {
        this._status = REFUSALS[kind];
        if (this._statusId)
            GLib.source_remove(this._statusId);
        this._statusId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 4, () => {
            this._statusId = 0;
            this._status = '';
            this._area?.queue_repaint();
            return GLib.SOURCE_REMOVE;
        });
        this._area?.queue_repaint();
    }

    _setQuery(text) {
        this._query = text;
        this._results = rankApps(this._installed(), text, 5);
        this._sel[0] = 0;
        this._area?.queue_repaint();
    }

    _onKey(event) {
        const key = event.get_key_symbol();
        const state = event.get_state();
        const ctrl = !!(state & (Clutter.ModifierType.CONTROL_MASK | Clutter.ModifierType.MOD1_MASK));
        const size = [Math.max(1, this._results.length), SEQUENCES.length, SYSTEM_ACTIONS.length];
        switch (key) {
        case Clutter.KEY_Escape:
            this.close();
            return Clutter.EVENT_STOP;
        case Clutter.KEY_BackSpace:
            this._setQuery([...this._query].slice(0, -1).join(''));
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Up: case Clutter.KEY_Down: {
            const d = key === Clutter.KEY_Up ? -1 : 1;
            const n = size[this._group];
            this._sel[this._group] = (this._sel[this._group] + d + n) % n;
            this._area?.queue_repaint();
            return Clutter.EVENT_STOP;
        }
        case Clutter.KEY_Tab: case Clutter.KEY_ISO_Left_Tab:
            this._group = (this._group + (key === Clutter.KEY_Tab ? 1 : GROUPS.length - 1)) % GROUPS.length;
            this._area?.queue_repaint();
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Return: case Clutter.KEY_KP_Enter:
            // Nothing is launched, run or started: the answer is the refusal.
            this._say(this._group === 0 ? 'launch' : this._group === 1 ? 'sequence' : 'action');
            return Clutter.EVENT_STOP;
        default:
            break;
        }
        if (ctrl && (key === Clutter.KEY_u || key === Clutter.KEY_U)) {
            this._setQuery('');
            return Clutter.EVENT_STOP;
        }
        const cp = Clutter.keysym_to_unicode(key);
        if (!ctrl && cp >= 32 && cp !== 127 && this._query.length < 40) {
            this._setQuery(this._query + String.fromCodePoint(cp));
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _toMock(event) {
        const [x, y] = event.get_coords();
        return [(x - this._monitor.x - (this._ox ?? 0)) / (this._k ?? 1), (y - this._monitor.y - (this._oy ?? 0)) / (this._k ?? 1)];
    }

    _hitAt(x, y) {
        return this._hits.find(h => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) ?? null;
    }

    _onMotion(event) {
        const [x, y] = this._toMock(event);
        const hit = this._hitAt(x, y);
        const key = hit ? `${hit.type}:${hit.index}` : null;
        if (key !== this._hoverKey) {
            this._hoverKey = key;
            this._hover = hit;
            this._area?.queue_repaint();
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _onPress(event) {
        if (event.get_button() !== Clutter.BUTTON_PRIMARY)
            return Clutter.EVENT_PROPAGATE;
        const [x, y] = this._toMock(event);
        const hit = this._hitAt(x, y);
        if (!hit)
            return Clutter.EVENT_STOP;
        if (hit.type === 'result') {
            this._group = 0;
            this._sel[0] = hit.index;
            this._say('launch');
        } else if (hit.type === 'sequence') {
            this._group = 1;
            this._sel[1] = hit.index;
            this._say('sequence');
        } else if (hit.type === 'action') {
            this._group = 2;
            this._sel[2] = hit.index;
            this._say('action');
        } else if (hit.type === 'recent') {
            this._say('launch');
        } else if (hit.type === 'clipboard') {
            this._say('clipboard');
        }
        return Clutter.EVENT_STOP;
    }

    // ------------------------------------------------------------------ drawing

    // One block of the composition, revealed in its turn (a fade and a short rise).
    _block(nc, index, draw) {
        const cr = nc.cr;
        const a = revealAt(this._reveal, index, BLOCKS);
        if (a <= 0)
            return;
        if (a >= 1) {
            draw(1);
            return;
        }
        cr.save();
        cr.translate(0, (1 - a) * 10);
        cr.pushGroup();
        draw(a);
        cr.popGroupToSource();
        cr.paintWithAlpha(a);
        cr.restore();
    }

    _draw(area) {
        const [w, h] = area.get_surface_size();
        const cr = area.get_context();
        const c = nodeColors();
        const nc = new NodeCanvas(cr, c);
        const k = nodeScale(w, h);
        nc.legible(k);
        this._k = k;
        this._ox = nodeOffset(w, k);
        this._oy = Math.max(0, (h - MOCK.height * k) / 2);
        this._hits = [];
        this._iconSlots = [];
        // The backdrop of the mock-up: near black with the red haze at the bottom.
        nc.rect(0, 0, w, h, c.void, {op: 1});
        for (let i = 0; i < 14; i++)
            nc.rect(0, h * 0.62 + i * (h * 0.38 / 14), w, h * 0.38 / 14 + 1, c.red, {op: 0.012 + i * 0.0042});
        cr.save();
        cr.translate(this._ox, this._oy);
        cr.scale(k, k);
        this._block(nc, 0, () => this._drawHeader(nc, c));
        this._block(nc, 1, () => this._drawQuery(nc, c));
        this._block(nc, 2, () => this._drawResults(nc, c));
        this._block(nc, 3, () => this._drawActions(nc, c));
        this._block(nc, 4, () => this._drawMatrix(nc, c));
        this._block(nc, 5, () => this._drawRight(nc, c));
        this._block(nc, 6, () => this._drawRecents(nc, c));
        this._block(nc, 7, () => this._drawClipboard(nc, c));
        this._drawFooter(nc, c);
        cr.restore();
        cr.$dispose();
        this._placeIcons();
    }

    _hit(x, y, w, h, extra) {
        this._hits.push({x, y, w, h, ...extra});
    }

    _drawHeader(nc, c) {
        nc.text(60, 38, 'BREACH  ::  PROTOCOLE DE RECHERCHE', {size: 15, fill: c.redLight, weight: 600, ls: 2.5});
        nc.line(60, 58, MOCK.width - 60, 58, c.neon, 0.85, 1.5);
        // The box of the mock-up's countdown says what it is: a simulation, with nothing running.
        nc.poly(nc.cut(1660, 22, 200, 30, 6, 'tr,bl'), {fill: c.graph, stroke: c.neon, strokeOp: 0.8});
        nc.text(1760, 44, 'INTERFACE SEULE', {size: 13, weight: 700, ls: 2, anchor: 'middle'});
        // The loading bar: it fills once, with the reveal.
        const fill = 700 * (1 - (1 - Math.min(1, this._reveal * 1.15)) ** 3);
        nc.rect(60, 64, 1800, 5, c.empty);
        nc.rect(60, 64, fill, 5, c.neon);
    }

    _drawQuery(nc, c) {
        nc.poly(nc.cut(60, 96, 1800, 56, 10, 'tr,bl'), {fill: c.graph, stroke: c.neon, strokeOp: 0.7});
        nc.text(84, 132, '>', {size: 24, fill: c.neon, weight: 700});
        const style = {size: 24, weight: 700, ls: 2};
        if (this._query) {
            nc.text(116, 132, this._query, style);
        } else {
            nc.text(146, 132, 'RECHERCHER UNE APPLICATION', {...style, size: 20, fill: c.steel, op: 0.55});
        }
        const cursorX = 116 + (this._query ? nc.width(this._query, style) + 8 : 0);
        if (this._cursorOn)
            nc.rect(cursorX, 114, 12, 24, c.neon);
        nc.text(1840, 130, `${String(this._results.length).padStart(2, '0')} RÉSULTATS  ·  LECTURE SEULE  ·  SUPER+B`, {size: 11, fill: c.steel, weight: 500, ls: 2, anchor: 'end'});
    }

    _drawResults(nc, c) {
        const x = 60;
        const y = 176;
        const w = 520;
        nc.text(x, y + 14, 'APPLICATIONS', {size: 11, fill: c.redLight, weight: 600, ls: 3});
        nc.line(x, y + 24, x + w, y + 24, c.neon, 0.5);
        if (!this._results.length)
            nc.text(x, y + 70, 'AUCUNE APPLICATION INSTALLÉE NE CORRESPOND', {size: 12, fill: c.steel, weight: 600, ls: 2});
        this._results.forEach((app, i) => {
            const ry = y + 40 + i * 66;
            const sel = this._group === 0 && this._sel[0] === i;
            const hover = this._hover?.type === 'result' && this._hover.index === i;
            nc.poly(nc.cut(x, ry, w, 56, 8, 'tr,bl'), {fill: sel ? c.neon : c.graph, fillOp: sel ? 0.92 : 1,
                stroke: hover ? c.ink : c.steel, strokeOp: sel ? 0 : (hover ? 0.9 : 0.45)});
            this._iconSlots[i] = {x: x + 14, y: ry + 8, app};
            // (a long name stops before the words on the right)
            const name = String(app.name).toUpperCase();
            nc.text(x + 66, ry + 26, name.length > 19 ? `${name.slice(0, 18)}…` : name, {size: 16, fill: sel ? c.void : c.ink, weight: 700, ls: 2});
            const tag = {size: 9, fill: sel ? c.void : c.steel, weight: 600, ls: 1.2, anchor: 'end', op: 0.8};
            const sub = {size: 11, fill: sel ? c.void : c.steel, weight: 500, ls: 1, op: 0.85};
            let description = String(app.description ?? '').slice(0, 44);
            // (on a small screen the text is drawn larger, see NodeCanvas.legible: it stops before the words on the right)
            const room = w - 66 - 16 - nc.width('LANCEMENT INDISPONIBLE', tag) - 12;
            while (nc.floor > 0 && description.length > 3 && nc.width(description, sub) > room)
                description = `${description.slice(0, -2).trimEnd()}…`;
            nc.text(x + 66, ry + 44, description, sub);
            nc.text(x + w - 16, ry + 33, 'LANCEMENT INDISPONIBLE', tag);
            this._hit(x, ry, w, 56, {type: 'result', index: i});
        });
    }

    _drawActions(nc, c) {
        const x = 60;
        const y = 176;
        nc.text(x, y + 396, 'ACTIONS SYSTÈME', {size: 11, fill: c.redLight, weight: 600, ls: 3});
        nc.text(x + 520, y + 396, 'INDISPONIBLES', {size: 10, fill: c.steel, weight: 600, ls: 2, anchor: 'end'});
        nc.line(x, y + 406, x + 520, y + 406, c.neon, 0.5);
        SYSTEM_ACTIONS.forEach((label, i) => {
            const bx = x + (i % 2) * 262;
            const by = y + 420 + Math.floor(i / 2) * 48;
            const sel = this._group === 2 && this._sel[2] === i;
            const hover = this._hover?.type === 'action' && this._hover.index === i;
            nc.poly(nc.cut(bx, by, 252, 38, 7, 'tr,bl'), {stroke: sel || hover ? c.ink : c.steel, strokeOp: sel || hover ? 0.9 : 0.5, sw: sel ? 1.5 : 1});
            nc.text(bx + 126, by + 25, label, {size: 12, weight: 600, ls: 2, anchor: 'middle', op: 0.45});
            this._hit(bx, by, 252, 38, {type: 'action', index: i});
        });
        // The banner that never goes away.
        nc.poly(nc.cut(60, 762, 1120, 50, 8, 'tr,bl'), {fill: c.neon, fillOp: 0.10, stroke: c.neon, strokeOp: 0.9, sw: 1.5});
        nc.text(620, 783, BANNER, {size: 11, fill: c.redLight, weight: 700, ls: 1.6, anchor: 'middle'});
        nc.text(620, 801, this._status || 'RIEN N’EST LANCÉ, SCANNÉ OU EXÉCUTÉ PAR CETTE FENÊTRE', {size: 10, fill: this._status ? c.ink : c.steel, weight: 600, ls: 1.5, anchor: 'middle'});
    }

    // ICE TRACE: decoration, it follows the selected result (the codes come from its id). Every
    // coordinate comes from GRID (lib/breachSpec.js): the cells, the selected cell and the two
    // bands are one geometry.
    _drawMatrix(nc, c) {
        const g = GRID;
        const seed = this._results[this._sel[0]]?.id ?? 'breach';
        const body = gridBody(g);
        nc.rect(g.x, g.y, g.w, g.head, c.neon, {op: 0.92});
        nc.text(g.x + 16, g.y + 27, 'ICE TRACE', {size: 15, fill: c.void, weight: 700, ls: 3});
        nc.text(g.x + g.w - 14, g.y + 26, 'DÉCORATIVE', {size: 8, fill: c.void, weight: 600, ls: 1, anchor: 'end'});
        nc.rect(body.x, body.y, body.w, body.h, '#0b0d0f', {op: 0.96, stroke: c.neon, so: 0.5});
        const bands = selectionBands(g);
        nc.rect(bands.row.x, bands.row.y, bands.row.w, bands.row.h, c.neon, {op: 0.10});
        nc.rect(bands.column.x, bands.column.y, bands.column.w, bands.column.h, c.neon, {op: 0.10});
        const grid = matrixCodes(seed, g.rows, g.cols);
        for (let r = 0; r < g.rows; r++) {
            for (let col = 0; col < g.cols; col++) {
                const sel = r === g.selected.row && col === g.selected.col;
                const path = g.path.some(([pr, pc]) => pr === r && pc === col);
                const a = revealAt(this._reveal, col + 2, 8);
                const at = cellText(r, col, g);
                if (sel) {
                    const box = cellBox(r, col, g);
                    nc.poly(nc.cut(box.x, box.y, box.w, box.h, 6, 'tr,bl'), {fill: c.neon, fillOp: 0.95 * a});
                    nc.text(at.x, at.y, grid[r][col], {size: 24, fill: c.void, weight: 700, anchor: 'middle', op: a});
                } else {
                    nc.text(at.x, at.y, grid[r][col], {size: 24, fill: path ? c.neon : c.ink, weight: path ? 600 : 400, anchor: 'middle', op: (path ? 1 : 0.8) * a});
                }
            }
        }
    }

    _drawRight(nc, c) {
        const bx = 1220;
        const seed = this._results[this._sel[0]]?.id ?? 'breach';
        nc.text(bx, 190, 'MÉMOIRE TAMPON', {size: 14, weight: 700, ls: 3});
        nc.text(bx + 640, 190, 'DÉCORATIVE', {size: 9, fill: c.steel, weight: 600, ls: 2, anchor: 'end'});
        const codes = bufferCodes(seed);
        for (let i = 0; i < 7; i++) {
            const filled = i < codes.length;
            nc.poly(nc.cut(bx + i * 78, 206, 70, 46, 6, 'tr,bl'), filled
                ? {fill: c.neon, fillOp: 0.95} : {stroke: c.neon, strokeOp: 0.7, dash: [4, 4]});
            if (filled)
                nc.text(bx + i * 78 + 35, 237, codes[i], {size: 22, fill: c.void, weight: 700, anchor: 'middle'});
        }
        nc.rect(bx, 280, 640, 40, c.neon, {op: 0.92});
        nc.text(bx + 14, 307, 'SÉQUENCES  ·  INTERFACE SEULE', {size: 14, fill: c.void, weight: 700, ls: 2.5});
        nc.rect(bx, 320, 640, 460, '#0b0d0f', {op: 0.96, stroke: c.neon, so: 0.5});
        SEQUENCES.forEach((seq, i) => {
            const sy = 340 + i * 106;
            const sel = this._group === 1 && this._sel[1] === i;
            const hover = this._hover?.type === 'sequence' && this._hover.index === i;
            if (sel || hover)
                nc.rect(bx + 6, sy - 10, 628, 90, c.neon, {op: sel ? 0.10 : 0.05});
            seq.codes.forEach((code, j) => {
                nc.rect(bx + 18 + j * 50, sy, 44, 34, null, {stroke: c.steel, so: 0.8});
                nc.text(bx + 18 + j * 50 + 22, sy + 24, code, {size: 17, weight: 700, anchor: 'middle', op: 0.7});
            });
            nc.text(bx + 260, sy + 18, seq.name, {size: 16, fill: c.ink, weight: 700, ls: 2, op: 0.75});
            nc.text(bx + 260, sy + 40, seq.text, {size: 11, fill: c.steel, weight: 500, ls: 0.5});
            nc.text(bx + 622, sy + 18, 'INDISPONIBLE', {size: 10, fill: c.redLight, weight: 700, ls: 2, anchor: 'end'});
            nc.line(bx + 18, sy + 66, bx + 622, sy + 66, c.neon, 0.25);
            this._hit(bx, sy - 10, 640, 90, {type: 'sequence', index: i});
        });
    }

    _drawRecents(nc, c) {
        nc.text(60, 836, 'RÉCENTS', {size: 11, fill: c.redLight, weight: 600, ls: 3});
        nc.text(1180, 836, 'LES PLUS UTILISÉES  ·  LECTURE SEULE', {size: 9, fill: c.steel, weight: 600, ls: 2, anchor: 'end'});
        nc.line(60, 846, 1180, 846, c.neon, 0.5);
        this._recents.forEach((app, i) => {
            const x = 60 + i * 120;
            const hover = this._hover?.type === 'recent' && this._hover.index === i;
            nc.poly(nc.cut(x, 862, 80, 80, 13, 'tr,bl'), {fill: c.graph, stroke: hover ? c.ink : c.steel, strokeOp: hover ? 0.9 : 0.55});
            nc.poly([[x + 1, 862 + 80 - 13], [x + 1, 863], [x + 80 - 13, 863]], {stroke: '#ffffff', strokeOp: 0.10, close: false});
            nc.text(x + 5, 873, String(i + 1), {size: 9, fill: c.steel, weight: 700});
            nc.text(x + 40, 958, String(app.name).toUpperCase().slice(0, 12), {size: 9, fill: c.steel, weight: 600, ls: 1.2, anchor: 'middle'});
            this._iconSlots[5 + i] = {x: x + 14, y: 876, app, size: 51};
            this._hit(x, 862, 80, 80, {type: 'recent', index: i});
        });
    }

    // The clipboard is not read: it can hold passwords and keys. The zone says so.
    _drawClipboard(nc, c) {
        nc.text(1220, 836, 'PRESSE-PAPIERS', {size: 11, fill: c.redLight, weight: 600, ls: 3});
        nc.text(1860, 836, 'NON CONNECTÉ', {size: 9, fill: c.steel, weight: 600, ls: 2, anchor: 'end'});
        nc.line(1220, 846, 1860, 846, c.neon, 0.5);
        const lines = ['LE PRESSE-PAPIERS N’EST PAS LU', 'IL PEUT CONTENIR DES MOTS DE PASSE ET DES CLÉS', 'AUCUNE ENTRÉE AFFICHÉE'];
        lines.forEach((text, i) => {
            nc.poly(nc.cut(1220, 862 + i * 40, 640, 32, 6, 'tr,bl'), {stroke: c.steel, strokeOp: 0.45, dash: [4, 4]});
            nc.text(1236, 883 + i * 40, text, {size: 11, fill: c.steel, weight: 600, ls: 1.5, op: 0.8});
            this._hit(1220, 862 + i * 40, 640, 32, {type: 'clipboard', index: i});
        });
    }

    _drawFooter(nc, c) {
        // The keys, each one a real one (Enter answers that launching is unavailable).
        const style = {size: 12, weight: 600, ls: 1.2};
        const keys = [['↑↓', 'NAVIGATION'], ['↵', 'LANCER : INDISPONIBLE'], ['TAB', 'GROUPE'], ['ÉCHAP', 'FERMER']]
            .map(([key, label]) => ({key, label, kw: key.length < 3 ? 44 : 56}));
        let px = MOCK.width - 60 - keys.reduce((sum, it) => sum + it.kw + 10 + nc.width(it.label, style), 0) - 36 * (keys.length - 1);
        for (const it of keys) {
            nc.poly(nc.cut(px, 996, it.kw, 26, 5, 'tr,bl'), {stroke: c.neon, strokeOp: 0.8});
            nc.text(px + it.kw / 2, 1014, it.key, {size: 11, weight: 700, anchor: 'middle'});
            nc.text(px + it.kw + 10, 1014, it.label, style);
            px += it.kw + 10 + nc.width(it.label, style) + 36;
        }
        // The bottom line of the mock-up, with its notch.
        const mid = MOCK.width / 2;
        nc.poly([[60, 1040], [mid - 200, 1040], [mid - 182, 1026], [mid + 182, 1026], [mid + 200, 1040], [MOCK.width - 60, 1040]],
            {stroke: c.neon, strokeOp: 0.85, sw: 1.5, close: false});
        nc.text(60, 1062, 'RÉSULTATS : VRAIES APPLICATIONS INSTALLÉES (LECTURE SEULE)  ·  ICE TRACE ET TAMPON : DÉCORATIFS  ·  AUCUNE ACTION BRANCHÉE', {size: 10, fill: c.steel, weight: 500, ls: 1.5});
        nc.text(MOCK.width - 60, 1062, 'BREACH  ·  SUPER+B', {size: 10, fill: c.steel, weight: 500, ls: 1.5, anchor: 'end'});
    }

    // The icons of the applications over the drawing, where the boxes are (mock pixels -> screen).
    _placeIcons() {
        if (!this._root)
            return;
        const k = this._k;
        this._icons.forEach((icon, i) => {
            const slot = this._iconSlots[i];
            if (!slot || !slot.app) {
                icon.visible = false;
                return;
            }
            const size = Math.round((slot.size ?? 40) * k);
            if (icon._app !== slot.app) {
                icon._app = slot.app;
                const themed = slot.app.role && themeState.palette ? themeState.iconFile(slot.app.role) : null;
                if (themed && GLib.file_test(themed, GLib.FileTest.IS_REGULAR))
                    icon.gicon = new Gio.FileIcon({file: Gio.File.new_for_path(themed)});
                else
                    icon.gicon = slot.app.icon ?? null;
            }
            icon.icon_size = size;
            icon.set_position(Math.round(this._ox + slot.x * k), Math.round(this._oy + slot.y * k));
            icon.opacity = Math.round(255 * revealAt(this._reveal, i < 5 ? 2 : 6, BLOCKS));
            icon.visible = true;
        });
    }
}
