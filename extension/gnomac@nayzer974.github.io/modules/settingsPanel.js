// GNOMAC's settings panel (themed): the settings of GNOMAC and of GNOME in the shell, drawn like the mock-up
// docs/concept-v3 05-settings (1920 x 1080, scaled to the screen): eight tabs, a list of rows
// with ON/OFF controls (NON | OUI) and selectors with arrows, sections, a red scroll bar.
// EVERY row is a real setting (lib/settingsSpec.js, checked by tools/test-settings-spec.mjs):
// a click or a key writes it at once, and a change made elsewhere shows here.
//
// Keys: Esc closes, Q / E (or Page Up / Down, Tab) change tab, Up / Down move, Left / Right
// change the value, Enter or Space flips or advances it, F1 puts the tab back to the defaults
// (it asks to be pressed twice). The wheel scrolls. Super+, opens it (setting
// `settings-shortcut`), or the Spotlight action.
//
// One drawing area: what is drawn also gives the boxes that the pointer is tested against.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {NodeCanvas} from '../lib/nodeCanvas.js';
import {nodeColors} from '../lib/nodeColors.js';
import {MOCK, nodeOffset, nodeScale} from '../lib/nodeMetrics.js';
import {TABS, formatInfo, optionLabel, rowHeight, stepOption} from '../lib/settingsSpec.js';
import {SettingsStore} from '../lib/settingsStore.js';
import {themeState} from '../lib/themeState.js';

const SHORTCUT_KEY = 'settings-shortcut';
// The geometry of the mock-up, in mock pixels.
const ROWS = {top: 118, bottom: 905, labelX: 330, controlX: 1210, controlW: 370, controlH: 32, right: 1580};
const FOCUSABLE = row => row.kind === 'toggle' || row.kind === 'select';

export class SettingsPanel {
    constructor(extension) {
        this._extension = extension;
        this._settings = extension.getSettings();
        this._store = new SettingsStore(this._settings);
        this._root = null;
    }

    enable() {
        this._extension.settingsPanel = this;
        // GNOMAC rebuilds its modules after a change of one of its settings (modules/../extension.js): the
        // panel that was open is open again, where it was, once they are back.
        const state = this._extension.settingsPanelState;
        if (state) {
            this._extension.settingsPanelState = null;
            this._restoreId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 60, () => {
                this._restoreId = 0;
                this.open(state.tab, state);
                return GLib.SOURCE_REMOVE;
            });
        }
        Main.wm.addKeybinding(SHORTCUT_KEY, this._settings, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP, () => this.toggle());
    }

    disable() {
        Main.wm.removeKeybinding(SHORTCUT_KEY);
        for (const id of ['_waitId', '_restoreId']) {
            if (this[id]) {
                GLib.source_remove(this[id]);
                this[id] = 0;
            }
        }
        // (a close by the user clears the state; this one is a rebuild: keep it for the next instance)
        const state = this._root ? {tab: this._tab, focus: this._focus, scroll: this._scroll} : null;
        this.close();
        this._extension.settingsPanelState = state;
        if (this._extension.settingsPanel === this)
            this._extension.settingsPanel = null;
        this._store = null;
        this._settings = null;
    }

    toggle() {
        if (this._root)
            this.close();
        else
            this._openWhenReleased();
    }

    // A grab taken while Super is still down gets the key's release, and the shell takes that for a
    // lone press of Super: the Activities open over the panel. So wait for the release (at most 0.6 s).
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

    // `restore`: {focus, scroll} of a panel that is being brought back after a rebuild (no fade).
    open(tab = 0, restore = null) {
        if (this._root || !this._store)
            return;
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor)
            return;
        this._monitor = monitor;
        this._tab = Math.max(0, Math.min(TABS.length - 1, tab));
        this._scroll = restore?.scroll ?? 0;
        this._focus = restore?.focus ?? this._firstFocusable();
        this._hover = null;
        this._armed = false;
        this._hits = [];
        this._root = new St.Widget({x: monitor.x, y: monitor.y, width: monitor.width, height: monitor.height, reactive: true,
            can_focus: true, opacity: 0});
        this._area = new St.DrawingArea({width: monitor.width, height: monitor.height, reactive: false});
        this._area.connect('repaint', area => this._draw(area));
        this._root.add_child(this._area);
        Main.layoutManager.uiGroup.add_child(this._root);
        Main.layoutManager.uiGroup.set_child_above_sibling(this._root, null);
        // The shortcuts of the shell are ignored while a grab holds the keyboard unless they say POPUP: ours does.
        this._grab = Main.pushModal(this._root, {actionMode: Shell.ActionMode.POPUP});
        if (!this._grab) {
            this._root.destroy();
            this._root = null;
            return;
        }
        this._signals = [
            this._root.connect('key-press-event', (_a, event) => this._onKey(event)),
            this._root.connect('button-press-event', (_a, event) => this._onPress(event)),
            this._root.connect('motion-event', (_a, event) => this._onMotion(event)),
            this._root.connect('scroll-event', (_a, event) => this._onScroll(event)),
            this._root.connect('leave-event', () => this._setHover(null)),
        ];
        const schemas = TABS.flatMap(t => t.rows.filter(r => r.kind !== 'section').map(r => r.schema));
        this._unwatch = this._store.watch(schemas, () => this._queue());
        this._root.grab_key_focus();
        if (restore)
            this._root.opacity = 255;
        else
            this._root.ease({opacity: 255, duration: 140, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        this._area.queue_repaint();
    }

    close() {
        if (!this._root)
            return;
        this._unwatch?.();
        this._unwatch = null;
        if (this._disarmId) {
            GLib.source_remove(this._disarmId);
            this._disarmId = 0;
        }
        if (this._grab) {
            Main.popModal(this._grab);
            this._grab = null;
        }
        const root = this._root;
        this._root = null;
        this._area = null;
        this._signals = [];
        root.destroy();
    }

    // ------------------------------------------------------------------ state

    get _rows() {
        return TABS[this._tab].rows;
    }

    _firstFocusable() {
        return TABS[this._tab].rows.findIndex(FOCUSABLE);
    }

    _contentHeight() {
        return this._rows.reduce((h, row) => h + rowHeight(row), 0);
    }

    _maxScroll() {
        return Math.max(0, this._contentHeight() - (ROWS.bottom - ROWS.top));
    }

    _queue() {
        this._area?.queue_repaint();
    }

    _setTab(index) {
        const n = (index + TABS.length) % TABS.length;
        if (n === this._tab)
            return;
        this._tab = n;
        this._scroll = 0;
        this._focus = this._firstFocusable();
        this._disarm();
        this._queue();
    }

    _setHover(hit) {
        const key = hit ? `${hit.type}:${hit.index ?? ''}:${hit.part ?? ''}` : null;
        if (key === this._hoverKey)
            return;
        this._hoverKey = key;
        this._hover = hit;
        this._queue();
    }

    _disarm() {
        this._armed = false;
        if (this._disarmId) {
            GLib.source_remove(this._disarmId);
            this._disarmId = 0;
        }
    }

    // F1 / the bottom button: the first press asks, the second one (within 4 s) puts the tab's settings back to their defaults.
    _reset() {
        if (!this._armed) {
            this._armed = true;
            this._disarmId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 4, () => {
                this._disarmId = 0;
                this._armed = false;
                this._queue();
                return GLib.SOURCE_REMOVE;
            });
        } else {
            this._disarm();
            for (const row of this._rows) {
                if (row.kind !== 'section' && row.kind !== 'info')
                    this._store.reset(row);
            }
        }
        this._queue();
    }

    // ------------------------------------------------------------------ changing a value

    _flip(row, side = null) {
        if (!this._store.available(row))
            return;
        if (row.kind === 'toggle')
            this._store.set(row, side === null ? !this._store.get(row) : side === 'on');
        else if (row.kind === 'select')
            this._store.set(row, stepOption(row, this._store.get(row), side === 'prev' ? -1 : 1));
        this._queue();
    }

    _ensureVisible(index) {
        let y = 0;
        for (let i = 0; i < index; i++)
            y += rowHeight(this._rows[i]);
        const h = rowHeight(this._rows[index]);
        const view = ROWS.bottom - ROWS.top;
        if (y < this._scroll)
            this._scroll = y;
        else if (y + h > this._scroll + view)
            this._scroll = y + h - view;
        this._scroll = Math.max(0, Math.min(this._maxScroll(), this._scroll));
    }

    _moveFocus(direction) {
        let i = this._focus;
        for (let n = 0; n < this._rows.length; n++) {
            i += direction;
            if (i < 0 || i >= this._rows.length)
                return;
            if (FOCUSABLE(this._rows[i])) {
                this._focus = i;
                this._ensureVisible(i);
                this._queue();
                return;
            }
        }
    }

    // ------------------------------------------------------------------ input

    _onKey(event) {
        const key = event.get_key_symbol();
        const row = this._rows[this._focus];
        switch (key) {
        case Clutter.KEY_Escape:
            this.close();
            break;
        case Clutter.KEY_q: case Clutter.KEY_Q: case Clutter.KEY_Page_Up: case Clutter.KEY_ISO_Left_Tab:
            this._setTab(this._tab - 1);
            break;
        case Clutter.KEY_e: case Clutter.KEY_E: case Clutter.KEY_Page_Down: case Clutter.KEY_Tab:
            this._setTab(this._tab + 1);
            break;
        case Clutter.KEY_Up:
            this._moveFocus(-1);
            break;
        case Clutter.KEY_Down:
            this._moveFocus(1);
            break;
        case Clutter.KEY_Left:
            if (row)
                this._flip(row, row.kind === 'toggle' ? 'off' : 'prev');
            break;
        case Clutter.KEY_Right:
            if (row)
                this._flip(row, row.kind === 'toggle' ? 'on' : 'next');
            break;
        case Clutter.KEY_Return: case Clutter.KEY_KP_Enter: case Clutter.KEY_space:
            if (row)
                this._flip(row);
            break;
        case Clutter.KEY_F1:
            this._reset();
            break;
        default:
            return Clutter.EVENT_PROPAGATE;
        }
        return Clutter.EVENT_STOP;
    }

    // Stage coordinates -> mock pixels.
    _toMock(event) {
        const [x, y] = event.get_coords();
        const k = this._k ?? 1;
        return [(x - this._monitor.x - (this._ox ?? 0)) / k, (y - this._monitor.y - (this._oy ?? 0)) / k];
    }

    _hitAt(x, y) {
        return this._hits.find(h => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) ?? null;
    }

    _onMotion(event) {
        const [x, y] = this._toMock(event);
        this._setHover(this._hitAt(x, y));
        return Clutter.EVENT_PROPAGATE;
    }

    _onScroll(event) {
        const direction = event.get_scroll_direction();
        const step = rowHeight({kind: 'toggle'});
        if (direction === Clutter.ScrollDirection.UP)
            this._scroll = Math.max(0, this._scroll - step);
        else if (direction === Clutter.ScrollDirection.DOWN)
            this._scroll = Math.min(this._maxScroll(), this._scroll + step);
        else
            return Clutter.EVENT_PROPAGATE;
        this._queue();
        return Clutter.EVENT_STOP;
    }

    _onPress(event) {
        if (event.get_button() !== Clutter.BUTTON_PRIMARY)
            return Clutter.EVENT_PROPAGATE;
        const [x, y] = this._toMock(event);
        const hit = this._hitAt(x, y);
        if (!hit)
            return Clutter.EVENT_STOP;
        if (hit.type === 'tab') {
            this._setTab(hit.index);
        } else if (hit.type === 'tab-step') {
            this._setTab(this._tab + hit.index);
        } else if (hit.type === 'control') {
            const row = this._rows[hit.index];
            this._focus = hit.index;
            this._flip(row, hit.part);
        } else if (hit.type === 'reset') {
            this._reset();
        } else if (hit.type === 'close') {
            this.close();
        }
        return Clutter.EVENT_STOP;
    }

    // ------------------------------------------------------------------ drawing

    _draw(area) {
        const [w, h] = area.get_surface_size();
        const cr = area.get_context();
        const c = nodeColors();
        const nc = new NodeCanvas(cr, c);
        const k = nodeScale(w, h);
        nc.legible(k);
        const ox = nodeOffset(w, k);
        // (a screen less wide than 16:9 leaves room above and below the composition: it is centred)
        const oy = Math.max(0, (h - MOCK.height * k) / 2);
        this._k = k;
        this._ox = ox;
        this._oy = oy;
        this._hits = [];

        // The backdrop: the desktop is dimmed down to almost black, with the red haze of the mock-up at the bottom.
        nc.rect(0, 0, w, h, c.void, {op: 1});
        for (let i = 0; i < 14; i++)
            nc.rect(0, h * 0.62 + i * (h * 0.38 / 14), w, h * 0.38 / 14 + 1, c.red, {op: 0.012 + i * 0.0042});
        cr.save();
        cr.translate(ox, oy);
        cr.scale(k, k);
        this._drawHeader(nc, c);
        this._drawRows(nc, c);
        this._drawFooter(nc, c);
        cr.restore();
        cr.$dispose();
    }

    _hit(x, y, w, h, extra) {
        this._hits.push({x, y, w, h, ...extra});
    }

    _drawHeader(nc, c) {
        nc.text(60, 38, `${themeState.brandName}  ::  PARAMÈTRES`, {size: 15, fill: c.redLight, weight: 600, ls: 2.5});
        nc.text(MOCK.width - 60, 38, `CTL*02`, {size: 15, fill: c.redLight, weight: 600, ls: 2.5, anchor: 'end'});
        nc.line(60, 58, MOCK.width - 60, 58, c.neon, 0.85, 1.5);
        // The keys that change tab (the corners of the tab row on the mock-up).
        for (const [x, key, step] of [[400, 'Q', -1], [1700, 'E', 1]]) {
            nc.poly(nc.cut(x, 22, 28, 28, 4, 'tr'), {stroke: c.neon, strokeOp: 0.8});
            nc.text(x + 14, 42, key, {size: 13, weight: 700, anchor: 'middle'});
            this._hit(x, 22, 28, 28, {type: 'tab-step', index: step});
        }
        let tx = 470;
        TABS.forEach((tab, i) => {
            const on = i === this._tab;
            const hover = this._hover?.type === 'tab' && this._hover.index === i;
            const style = {size: 15, weight: on ? 700 : 600, ls: 2.5};
            const width = nc.width(tab.label, style);
            nc.text(tx, 42, tab.label, {...style, fill: on || hover ? c.ink : c.redLight});
            if (on)
                nc.rect(tx, 50, width, 2, c.neon);
            this._hit(tx - 8, 20, width + 16, 38, {type: 'tab', index: i});
            tx += width + 52;
        });
    }

    _drawRows(nc, c) {
        const cr = nc.cr;
        const {labelX, controlX, controlW, controlH, right} = ROWS;
        cr.save();
        cr.rectangle(0, ROWS.top - 8, MOCK.width, ROWS.bottom - ROWS.top + 16);
        cr.clip();
        let y = ROWS.top - this._scroll;
        this._rows.forEach((row, index) => {
            const rh = rowHeight(row);
            if (y + rh < ROWS.top - 8 || y > ROWS.bottom + 8) {
                y += rh;
                return;
            }
            if (row.kind === 'section') {
                nc.line(labelX - 10, y + 14, right, y + 14, c.neon, 0.9, 1.5);
                nc.text(labelX, y + 6, row.label, {size: 16, weight: 700, ls: 2});
                y += rh;
                return;
            }
            const available = this._store.available(row);
            const value = available ? this._store.get(row) : null;
            const focused = index === this._focus && FOCUSABLE(row);
            if (focused)
                nc.rect(labelX - 24, y + 3, 4, 26, c.neon);
            nc.text(labelX, y + 20, row.label, {size: 15, fill: focused ? c.ink : c.redLight, weight: 500, ls: 0.8, op: available ? 1 : 0.4});
            if (row.kind === 'toggle') {
                this._drawToggle(nc, c, controlX, y, controlW, controlH, !!value, available, index);
            } else if (row.kind === 'select') {
                this._drawSelector(nc, c, controlX, y, controlW, controlH, available ? optionLabel(row, value) : '—', available, index);
            } else {
                nc.text(right, y + 21, available ? formatInfo(row, value) : '—', {size: 13, fill: c.steel, weight: 600, ls: 1.5, anchor: 'end'});
            }
            y += rh;
        });
        cr.restore();
        // The scroll bar: the red part is the visible part of the list.
        const view = ROWS.bottom - ROWS.top;
        const total = Math.max(this._contentHeight(), view);
        nc.rect(1632, ROWS.top, 4, view, c.empty, {op: 0.5});
        nc.rect(1632, ROWS.top + view * (this._scroll / total), 4, view * (view / total), c.neon, {op: 0.9});
    }

    // NON | OUI (bi.py toggle()): two halves, the active one lit.
    _drawToggle(nc, c, x, y, w, h, on, available, index) {
        const half = w / 2;
        const hover = this._hover?.type === 'control' && this._hover.index === index ? this._hover.part : null;
        const lit = on ? 'on' : 'off';
        const offFace = nc.cut(x, y, half, h, 6, 'bl');
        const onFace = nc.cut(x + half, y, half, h, 6, 'tr');
        const alpha = available ? 1 : 0.4;
        nc.poly(offFace, {fill: lit === 'off' ? c.neon : c.graph, fillOp: (lit === 'off' ? 0.9 : 1) * alpha, stroke: c.steel, strokeOp: lit === 'on' ? 0.5 : 0});
        nc.poly(onFace, {fill: lit === 'on' ? c.neon : c.graph, fillOp: (lit === 'on' ? 0.95 : 1) * alpha, stroke: c.steel, strokeOp: lit === 'off' ? 0.5 : 0});
        nc.text(x + half / 2, y + h / 2 + 5, 'NON', {size: 13, fill: lit === 'off' ? c.void : (hover === 'off' ? c.ink : c.steel), weight: 700, ls: 1.5, anchor: 'middle', op: lit === 'off' ? alpha : 0.6 * alpha});
        nc.text(x + half * 1.5, y + h / 2 + 5, 'OUI', {size: 13, fill: lit === 'on' ? c.void : (hover === 'on' ? c.ink : c.steel), weight: 700, ls: 1.5, anchor: 'middle', op: lit === 'on' ? alpha : 0.6 * alpha});
        if (available) {
            this._hit(x, y, half, h, {type: 'control', index, part: 'off'});
            this._hit(x + half, y, half, h, {type: 'control', index, part: 'on'});
        }
    }

    // ◁ value ▷ with the small red tick under the value (bi.py selector()).
    _drawSelector(nc, c, x, y, w, h, text, available, index) {
        const hover = this._hover?.type === 'control' && this._hover.index === index ? this._hover.part : null;
        const alpha = available ? 1 : 0.4;
        nc.poly(nc.cut(x, y, w, h, 6, 'tr,bl'), {fill: c.graph, fillOp: alpha, stroke: c.steel, strokeOp: 0.5});
        const arrow = (side, lit) => {
            const sx = side === 'prev' ? x + 16 : x + w - 16;
            const dx = side === 'prev' ? 10 : -10;
            nc.poly([[sx, y + h / 2], [sx + dx, y + 8], [sx + dx, y + h - 8]], {stroke: lit ? c.neon : c.ink, strokeOp: alpha, sw: 1.5});
        };
        arrow('prev', hover === 'prev');
        arrow('next', hover === 'next');
        nc.text(x + w / 2, y + h / 2 + 5, text, {size: 13, weight: 600, ls: 1.5, anchor: 'middle', op: alpha});
        nc.rect(x + w / 2 - 8, y + h - 7, 16, 2, c.neon, {op: alpha});
        if (available) {
            this._hit(x, y, w * 0.3, h, {type: 'control', index, part: 'prev'});
            this._hit(x + w * 0.3, y, w * 0.4, h, {type: 'control', index, part: 'next'});
            this._hit(x + w * 0.7, y, w * 0.3, h, {type: 'control', index, part: 'next'});
        }
    }

    _drawFooter(nc, c) {
        // The button of the middle: the tab's settings back to the defaults (asks twice).
        const hover = this._hover?.type === 'reset';
        const label = this._armed ? 'CONFIRMER : RÉINITIALISER L’ONGLET' : 'VALEURS PAR DÉFAUT';
        const w = 400;
        const x = (MOCK.width - w) / 2;
        nc.poly(nc.cut(x, 960, w, 40, 8, 'tr,bl'), {fill: this._armed ? c.neon : c.graph, fillOp: this._armed ? 0.9 : 1, stroke: c.neon, strokeOp: hover ? 1 : 0.8});
        nc.text(MOCK.width / 2, 986, label, {size: 15, fill: this._armed ? c.void : c.ink, weight: 700, ls: 3, anchor: 'middle'});
        this._hit(x, 960, w, 40, {type: 'reset'});
        // The keys, each a real one, right-aligned to the margin of the mock-up.
        const items = [['ÉCHAP', 'FERMER', 'close'], ['F1', 'VALEURS PAR DÉFAUT', 'reset'], ['← →', 'CHANGER', null], ['CLIC', 'SÉLECTIONNER', null]]
            .map(([key, text, action]) => {
                const kw = key.length < 3 ? 44 : 60;
                return {key, text, action, kw, width: kw + 14 + nc.width(text, {size: 12, weight: 600, ls: 1.5})};
            });
        let px = MOCK.width - 60 - items.reduce((sum, it) => sum + it.width, 0) - 28 * (items.length - 1);
        for (const it of items) {
            nc.poly(nc.cut(px, 1014, it.kw, 26, 5, 'tr,bl'), {stroke: c.neon, strokeOp: 0.8});
            nc.text(px + it.kw / 2, 1032, it.key, {size: 11, weight: 700, anchor: 'middle'});
            nc.text(px + it.kw + 14, 1032, it.text, {size: 12, weight: 600, ls: 1.5});
            if (it.action)
                this._hit(px, 1010, it.width, 34, {type: it.action});
            px += it.width + 28;
        }
        nc.text(60, 1050, 'CHAQUE RÉGLAGE EST UN VRAI RÉGLAGE DE GNOMAC OU DE GNOME  ·  AUCUNE COMMANDE FICTIVE', {size: 10, fill: c.steel, weight: 500, ls: 1.5});
    }
}
