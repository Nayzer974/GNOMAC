// SYSTEM CONTROL: the quick settings of the machine in the shell, drawn like the mock-up
// docs/concept-v3 02-control-center (a 760 x 860 panel on the right of the 1920 x 1080
// composition, scaled to the screen): six tiles (Wi-Fi, Bluetooth, VPN, do not disturb, night
// light, power saving), three gauges (volume, brightness, microphone), the audio output and the
// power profile, the profile of the theme, two switches, and lock / suspend / power off.
//
// Every control is wired to what it says (lib/systemControl.js): the state is READ from the
// system and shown as it is; a control that cannot be reached says INDISPONIBLE and does
// nothing. Suspend and power off ask twice. In a test session the actions that would change the
// machine are only recorded (see lib/systemControl.js), and the panel says so at the bottom.
//
// Keys: Esc closes, Tab / Down and Up move, Left / Right change a value, Enter or Space press.
// Super+Shift+, opens it (setting `control-shortcut`; Super+. belongs to IBus' emoji picker) or the Spotlight
// action. One drawing area: what is drawn also gives the boxes the pointer is tested against.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {ACTIONS, POWER_PROFILES, PROFILES, SLIDERS, TILES, formatHour, litCells, percentText, stepList, tileCells, tileTexts, unreadText, valueFromX}
    from '../lib/controlSpec.js';
import {NodeCanvas} from '../lib/nodeCanvas.js';
import {nodeColors} from '../lib/nodeColors.js';
import {MOCK, nodeOffset, nodeScale} from '../lib/nodeMetrics.js';
import {DRY_RUN, SystemControl} from '../lib/systemControl.js';
import {themeState} from '../lib/themeState.js';

const SHORTCUT_KEY = 'control-shortcut';
// The panel of the mock-up, in mock pixels.
const P = {x: 1100, y: 96, w: 760, h: 860};
const CELLS = 34;           // the cells of a gauge
const GAUGE = {x: 170, cw: 9, gap: 3};
const GAUGE_W = CELLS * (GAUGE.cw + GAUGE.gap) - GAUGE.gap;

export class SystemControlPanel {
    constructor(extension) {
        this._extension = extension;
        this._settings = extension.getSettings();
        this._control = new SystemControl(this._settings);
        this._root = null;
        this._state = {};
    }

    enable() {
        this._extension.systemControl = this;
        // (a change of a GNOMAC setting rebuilds the modules: the panel that was open comes back, where it was)
        const state = this._extension.systemControlState;
        if (state) {
            this._extension.systemControlState = null;
            this._restoreId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 80, () => {
                this._restoreId = 0;
                this.open(state);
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
        const state = this._root ? {focus: this._focus} : null;
        this.close();
        this._extension.systemControlState = state;
        if (this._extension.systemControl === this)
            this._extension.systemControl = null;
        this._control = null;
        this._settings = null;
    }

    toggle() {
        if (this._root)
            this.close();
        else
            this._openWhenReleased();
    }

    // (as the settings panel: wait for Super to be up, or the shell opens the Activities over us)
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

    open(restore = null) {
        if (this._root || !this._control)
            return;
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor)
            return;
        this._monitor = monitor;
        this._focus = restore?.focus ?? 0;
        this._hover = null;
        this._hits = [];
        this._armed = null;
        this._drag = null;
        this._state = {};
        this._root = new St.Widget({x: monitor.x, y: monitor.y, width: monitor.width, height: monitor.height, reactive: true,
            can_focus: true, opacity: 0});
        this._area = new St.DrawingArea({width: monitor.width, height: monitor.height, reactive: false});
        this._area.connect('repaint', area => this._draw(area));
        this._root.add_child(this._area);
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
        this._root.connect('button-release-event', () => {
            this._drag = null;
            return Clutter.EVENT_STOP;
        });
        this._root.connect('motion-event', (_a, event) => this._onMotion(event));
        this._root.grab_key_focus();
        this._control.open();
        this._refresh();
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 2, () => {
            this._refresh();
            return GLib.SOURCE_CONTINUE;
        });
        if (restore)
            this._root.opacity = 255;
        else
            this._root.ease({opacity: 255, duration: 140, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
    }

    close() {
        if (!this._root)
            return;
        if (this._timer) {
            GLib.source_remove(this._timer);
            this._timer = 0;
        }
        if (this._armedId) {
            GLib.source_remove(this._armedId);
            this._armedId = 0;
        }
        this._control?.close();
        if (this._grab) {
            Main.popModal(this._grab);
            this._grab = null;
        }
        const root = this._root;
        this._root = null;
        this._area = null;
        root.destroy();
    }

    // ------------------------------------------------------------------ the state of the machine

    async _refresh() {
        if (this._refreshing || !this._root || !this._control)
            return;
        this._refreshing = true;
        try {
            const state = await this._control.read();
            if (this._root) {
                this._state = {...state, unread: this._control.unread()};
                this._area?.queue_repaint();
            }
        } catch (e) {
            logError(e, 'GNOMAC control: cannot read the state');
        }
        this._refreshing = false;
    }

    // After an action: show the change at once, then read what the system says.
    _later() {
        this._area?.queue_repaint();
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 700, () => {
            this._refresh();
            return GLib.SOURCE_REMOVE;
        });
    }

    // ------------------------------------------------------------------ acting

    _press(hit) {
        const st = this._state;
        const c = this._control;
        switch (hit.type) {
        case 'tile': {
            const s = st[hit.id];
            if (!s?.available)
                return;
            const on = !s.on;
            s.on = on;
            if (hit.id === 'wifi')
                c.setWifi(on);
            else if (hit.id === 'bluetooth')
                c.setBluetooth(on);
            else if (hit.id === 'vpn')
                c.setVpn(on);
            else if (hit.id === 'dnd')
                c.setDnd(on);
            else if (hit.id === 'night')
                c.setNight(on);
            else if (hit.id === 'saver')
                c.setPowerProfile(on ? 'power-saver' : 'balanced');
            this._later();
            break;
        }
        case 'output': {
            const o = st.output;
            if (o?.available) {
                const n = o.names.length;
                o.index = (o.index + (hit.dir ?? 1) + n) % n;
                c.setOutput(o.index);
                this._later();
            }
            break;
        }
        case 'power': {
            const p = st.profileDaemon;
            if (p?.available) {
                p.value = stepList(p.options, p.value, hit.dir ?? 1);
                c.setPowerProfile(p.value);
                this._later();
            }
            break;
        }
        case 'profile':
            c.setThemeProfile(hit.value);
            this._state.theme = {available: true, value: hit.value};
            this._later();
            break;
        case 'toggle': {
            const key = hit.id === 'hud' ? 'theme-ornaments' : 'enable-notifications';
            const on = hit.on ?? !st[hit.id]?.on;
            c.setOwnToggle(key, on);
            if (st[hit.id])
                st[hit.id].on = on;
            this._later();
            break;
        }
        case 'action':
            this._action(hit.id);
            break;
        default:
            break;
        }
    }

    _setGauge(id, value) {
        const s = this._state[id];
        if (!s?.available)
            return;
        s.value = value;
        if (id === 'volume')
            this._control.setStreamVolume('sink', value);
        else if (id === 'mic')
            this._control.setStreamVolume('source', value);
        else
            this._control.setBrightness(value);
        this._area?.queue_repaint();
    }

    // Lock at once; suspend and power off ask to be pressed twice (within 4 s).
    _action(id) {
        const spec = ACTIONS.find(a => a.id === id);
        if (!this._state.actions?.[id])
            return;
        if (spec.confirm && this._armed !== id) {
            this._armed = id;
            if (this._armedId)
                GLib.source_remove(this._armedId);
            this._armedId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 4, () => {
                this._armedId = 0;
                this._armed = null;
                this._area?.queue_repaint();
                return GLib.SOURCE_REMOVE;
            });
            this._area?.queue_repaint();
            return;
        }
        this._armed = null;
        // The panel goes first (a lock screen or a dialog must not find a grab in its way).
        const control = this._control;
        this.close();
        this._extension.systemControlState = null;
        control.activate(id);
    }

    // ------------------------------------------------------------------ input

    _toMock(event) {
        const [x, y] = event.get_coords();
        return [(x - this._monitor.x - (this._ox ?? 0)) / (this._k ?? 1), (y - this._monitor.y - (this._oy ?? 0)) / (this._k ?? 1)];
    }

    _hitAt(x, y) {
        return [...this._hits].reverse().find(h => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) ?? null;
    }

    _onMotion(event) {
        const [x, y] = this._toMock(event);
        if (this._drag) {
            this._setGauge(this._drag.id, valueFromX(x, this._drag.x0, GAUGE_W, CELLS));
            return Clutter.EVENT_STOP;
        }
        const hit = this._hitAt(x, y);
        const key = hit ? `${hit.type}:${hit.id ?? ''}:${hit.value ?? ''}:${hit.dir ?? ''}` : null;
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
        if (!hit) {
            // A click outside the panel closes it.
            if (x < P.x || x > P.x + P.w || y < P.y || y > P.y + P.h)
                this.close();
            return Clutter.EVENT_STOP;
        }
        if (hit.type === 'gauge') {
            this._drag = {id: hit.id, x0: hit.x0};
            this._setGauge(hit.id, valueFromX(x, hit.x0, GAUGE_W, CELLS));
        } else {
            this._focus = Math.max(0, this._controls.findIndex(c => c.type === hit.type && c.id === hit.id && c.value === hit.value && (c.dir ?? null) === (hit.dir ?? null)));
            this._press(hit);
        }
        return Clutter.EVENT_STOP;
    }

    _onKey(event) {
        const key = event.get_key_symbol();
        const controls = this._controls ?? [];
        const current = controls[this._focus];
        const move = d => {
            this._focus = (this._focus + d + controls.length) % Math.max(1, controls.length);
            this._area?.queue_repaint();
        };
        switch (key) {
        case Clutter.KEY_Escape:
            this.close();
            break;
        case Clutter.KEY_Tab: case Clutter.KEY_Down:
            move(1);
            break;
        case Clutter.KEY_ISO_Left_Tab: case Clutter.KEY_Up:
            move(-1);
            break;
        case Clutter.KEY_Left: case Clutter.KEY_Right: {
            const d = key === Clutter.KEY_Left ? -1 : 1;
            if (!current)
                break;
            if (current.type === 'gauge') {
                const s = this._state[current.id];
                if (s?.available)
                    this._setGauge(current.id, Math.max(0, Math.min(1, Math.round(s.value * CELLS + d) / CELLS)));
            } else if (current.type === 'output' || current.type === 'power') {
                this._press({...current, dir: d});
            } else if (current.type === 'toggle') {
                this._press({...current, on: d > 0});
            } else if (current.type === 'profile') {
                const i = PROFILES.findIndex(p => p[0] === current.value);
                this._press({type: 'profile', value: PROFILES[(i + d + PROFILES.length) % PROFILES.length][0]});
            }
            break;
        }
        case Clutter.KEY_Return: case Clutter.KEY_KP_Enter: case Clutter.KEY_space:
            if (current && current.type !== 'gauge')
                this._press(current);
            break;
        default:
            return Clutter.EVENT_PROPAGATE;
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
        this._k = k;
        this._ox = nodeOffset(w, k);
        this._oy = Math.max(0, (h - MOCK.height * k) / 2);
        this._hits = [];
        this._controls = [];
        // The desktop, dimmed.
        nc.rect(0, 0, w, h, c.void, {op: 0.62});
        cr.save();
        cr.translate(this._ox, this._oy);
        cr.scale(k, k);
        this._drawPanel(nc, c);
        this._drawFooter(nc, c);
        cr.restore();
        cr.$dispose();
    }

    _control_(spec) {
        this._controls.push(spec);
        return this._controls.length - 1;
    }

    _focused(index) {
        return index === this._focus;
    }

    _drawPanel(nc, c) {
        const {x, y, w, h} = P;
        const st = this._state;
        // The face behind, the face with its double contour, the red strip of the title.
        nc.poly(nc.cut(x + 10, y + 10, w, h, 18, 'tr'), {fill: c.red, fillOp: 0.12});
        nc.poly(nc.cut(x, y, w, h, 18, 'tr'), {fill: '#0b0d0f', fillOp: 0.97, stroke: c.neon, sw: 2});
        nc.poly(nc.cut(x + 8, y + 8, w - 16, h - 16, 12, 'tr'), {stroke: c.neon, strokeOp: 0.25});
        nc.poly([[x, y], [x + w - 18, y], [x + w, y + 18], [x + w, y + 46], [x, y + 46]], {fill: c.neon, fillOp: 0.9});
        nc.text(x + 18, y + 31, 'SYSTEM CONTROL', {size: 17, fill: c.void, weight: 700, ls: 3});
        nc.text(x + w - 24, y + 31, `CTL*00  ·  ${String(this._hostName()).slice(0, 12)}`, {size: 11, fill: c.void, weight: 600, ls: 2, anchor: 'end'});

        // The six tiles.
        const mw = 340;
        const mh = 86;
        TILES.forEach((tile, i) => {
            const mx = x + 24 + (i % 2) * (mw + 8);
            const my = y + 72 + Math.floor(i / 2) * (mh + 10);
            const s = st[tile.id];
            const texts = tileTexts(tile.id, this._tileState(tile.id, s));
            const on = !!(s?.available && s.on);
            const avail = !!s?.available;
            const idx = this._control_({type: 'tile', id: tile.id});
            const hover = this._hover?.type === 'tile' && this._hover.id === tile.id;
            nc.poly(nc.cut(mx, my, mw, mh, 10, 'tr,bl'), {fill: on ? c.neon : c.graph, fillOp: on ? 0.92 : 1,
                stroke: on ? c.neon : (hover || this._focused(idx) ? c.ink : c.steel), strokeOp: on ? 1 : (hover || this._focused(idx) ? 0.9 : 0.5)});
            nc.text(mx + 16, my + 28, tile.title, {size: 14, fill: on ? c.void : c.ink, weight: 700, ls: 2, op: avail ? 1 : 0.5});
            nc.text(mx + 16, my + 48, texts.sub, {size: 11, fill: on ? c.void : c.steel, weight: 500, ls: 1.2, op: 0.85});
            nc.text(mx + mw - 18, my + 28, texts.word, {size: 11, fill: on ? c.void : c.steel, weight: 700, ls: 2, anchor: 'end'});
            nc.cells(mx + 16, my + 62, 12, tileCells(this._tileState(tile.id, s)), {cw: 10, ch: 8, gap: 3, on: on ? c.void : c.ink, off: on ? '#b8071d' : c.empty});
            if (avail)
                this._hit(mx, my, mw, mh, {type: 'tile', id: tile.id});
        });

        // The three gauges.
        let yy = y + 72 + 3 * (mh + 10) + 14;
        for (const slider of SLIDERS) {
            const s = st[slider.id];
            const avail = !!s?.available;
            const idx = this._control_({type: 'gauge', id: slider.id});
            nc.text(x + 24, yy + 14, slider.label, {size: 12, fill: this._focused(idx) ? c.ink : c.steel, weight: 600, ls: 2, op: avail ? 1 : 0.5});
            nc.cells(x + GAUGE.x, yy, CELLS, avail ? litCells(s.value, CELLS) : 0, {cw: GAUGE.cw, ch: 16, gap: GAUGE.gap, on: c.ink, off: c.empty});
            nc.text(x + w - 24, yy + 14, avail ? percentText(s.value) : '—', {size: 14, weight: 700, ls: 1, anchor: 'end', op: avail ? 1 : 0.5});
            if (avail)
                this._hit(x + GAUGE.x - 6, yy - 6, GAUGE_W + 12, 28, {type: 'gauge', id: slider.id, x0: x + GAUGE.x});
            yy += 40;
        }
        nc.line(x + 24, yy + 2, x + w - 24, yy + 2, c.neon, 0.4);

        // The two selectors: the audio output and the power profile.
        const out = st.output;
        nc.text(x + 24, yy + 30, 'SORTIE AUDIO', {size: 12, fill: c.steel, weight: 600, ls: 2});
        this._selector(nc, c, x + 230, yy + 10, 506, out?.available ? String(out.names[out.index]).toUpperCase().slice(0, 34) : 'INDISPONIBLE', !!out?.available, 'output');
        const pd = st.profileDaemon;
        nc.text(x + 24, yy + 72, 'ALIMENTATION', {size: 12, fill: c.steel, weight: 600, ls: 2});
        this._selector(nc, c, x + 230, yy + 52, 506, pd?.available ? (POWER_PROFILES[pd.value] ?? String(pd.value).toUpperCase()) : 'INDISPONIBLE', !!pd?.available, 'power');
        nc.line(x + 24, yy + 100, x + w - 24, yy + 100, c.neon, 0.4);

        // The profile of the theme.
        nc.text(x + 24, yy + 130, 'PROFIL', {size: 12, fill: c.steel, weight: 600, ls: 2});
        PROFILES.forEach(([value, label], i) => {
            const px = x + 230 + i * 170;
            const on = st.theme?.available && (st.theme.value || this._themeProfile()) === value;
            const idx = this._control_({type: 'profile', value});
            const hover = this._hover?.type === 'profile' && this._hover.value === value;
            nc.poly(nc.cut(px, yy + 110, 164, 32, 7, 'tr,bl'), {fill: on ? c.neon : c.graph, fillOp: on ? 0.92 : 1,
                stroke: on ? c.neon : (hover || this._focused(idx) ? c.ink : c.steel), strokeOp: on ? 1 : (hover || this._focused(idx) ? 0.9 : 0.5)});
            nc.text(px + 82, yy + 131, label, {size: 12, fill: on ? c.void : c.ink, weight: 700, ls: 1.8, anchor: 'middle'});
            if (st.theme?.available)
                this._hit(px, yy + 110, 164, 32, {type: 'profile', value});
        });

        // The two switches.
        nc.text(x + 24, yy + 172, 'REPÈRES HUD', {size: 12, fill: c.steel, weight: 600, ls: 2});
        this._switch(nc, c, x + 230, yy + 154, st.hud, 'hud');
        nc.text(x + 24, yy + 214, 'NOTIFICATIONS', {size: 12, fill: c.steel, weight: 600, ls: 2});
        this._switch(nc, c, x + 230, yy + 196, st.notifications, 'notifications');
        const unread = st.unread ?? {count: 0, time: ''};
        nc.text(x + 420, yy + 216, unreadText(unread.count, unread.time), {size: 11, fill: c.steel, weight: 500, ls: 1.2});

        // The three power actions.
        ACTIONS.forEach((a, i) => {
            const px = x + 24 + i * 238;
            const avail = !!st.actions?.[a.id];
            const armed = this._armed === a.id;
            const idx = this._control_({type: 'action', id: a.id});
            const hover = this._hover?.type === 'action' && this._hover.id === a.id;
            const danger = a.id === 'poweroff';
            nc.poly(nc.cut(px, y + h - 66, 228, 36, 8, 'tr,bl'), {fill: armed ? c.neon : null, fillOp: 0.92,
                stroke: danger || armed ? c.neon : (hover || this._focused(idx) ? c.ink : c.steel), strokeOp: 0.85});
            nc.text(px + 114, y + h - 43, armed ? 'CONFIRMER ?' : a.label, {size: 12, fill: armed ? c.void : (danger ? c.neon : c.ink), weight: 700, ls: 2, anchor: 'middle', op: avail ? 1 : 0.4});
            if (avail)
                this._hit(px, y + h - 66, 228, 36, {type: 'action', id: a.id});
        });
        nc.brackets(x, y, w, h, 16);
    }

    _tileState(id, s) {
        if (id === 'night' && s?.available)
            return {...s, detail: s.schedule ? `PLANIFIÉ ${formatHour(s.schedule[0])}` : 'AUTOMATIQUE'};
        return s;
    }

    // The profile in force: the one chosen, else the theme's own.
    _themeProfile() {
        return themeState.profile ?? '';
    }

    _hostName() {
        return (GLib.get_host_name() || 'NODE').toUpperCase();
    }

    _hit(x, y, w, h, extra) {
        this._hits.push({x, y, w, h, ...extra});
    }

    // ◁ value ▷ (bi.py selector()).
    _selector(nc, c, x, y, w, text, avail, id) {
        const idx = this._control_({type: id, id});
        const hover = this._hover?.type === id ? this._hover.dir : null;
        nc.poly(nc.cut(x, y, w, 30, 6, 'tr,bl'), {fill: c.graph, stroke: this._focused(idx) ? c.ink : c.steel, strokeOp: this._focused(idx) ? 0.9 : 0.5});
        for (const [side, sx, dx] of [[-1, x + 16, 10], [1, x + w - 16, -10]]) {
            nc.poly([[sx, y + 15], [sx + dx, y + 7], [sx + dx, y + 23]], {stroke: hover === side ? c.neon : c.ink, sw: 1.5, strokeOp: avail ? 1 : 0.4});
        }
        nc.text(x + w / 2, y + 20, text, {size: 13, weight: 600, ls: 1.5, anchor: 'middle', op: avail ? 1 : 0.5});
        nc.rect(x + w / 2 - 8, y + 23, 16, 2, c.neon, {op: avail ? 1 : 0.3});
        if (avail) {
            this._hit(x, y, w * 0.3, 30, {type: id, id, dir: -1});
            this._hit(x + w * 0.3, y, w * 0.7, 30, {type: id, id, dir: 1});
        }
    }

    // OFF | ON (bi.py toggle() with the words of the mock-up).
    _switch(nc, c, x, y, s, id) {
        const on = !!(s?.available && s.on);
        const avail = !!s?.available;
        const idx = this._control_({type: 'toggle', id});
        const half = 85;
        const alpha = avail ? 1 : 0.4;
        nc.poly(nc.cut(x, y, half, 30, 6, 'bl'), {fill: !on ? c.neon : c.graph, fillOp: (!on ? 0.9 : 1) * alpha, stroke: this._focused(idx) ? c.ink : c.steel, strokeOp: on ? 0.5 : 0});
        nc.poly(nc.cut(x + half, y, half, 30, 6, 'tr'), {fill: on ? c.neon : c.graph, fillOp: (on ? 0.95 : 1) * alpha, stroke: c.steel, strokeOp: !on ? 0.5 : 0});
        nc.text(x + half / 2, y + 20, 'OFF', {size: 13, fill: !on ? c.void : c.steel, weight: 700, ls: 1.5, anchor: 'middle', op: !on ? alpha : 0.6 * alpha});
        nc.text(x + half * 1.5, y + 20, 'ON', {size: 13, fill: on ? c.void : c.steel, weight: 700, ls: 1.5, anchor: 'middle', op: on ? alpha : 0.6 * alpha});
        if (avail) {
            this._hit(x, y, half, 30, {type: 'toggle', id, on: false});
            this._hit(x + half, y, half, 30, {type: 'toggle', id, on: true});
        }
    }

    _drawFooter(nc, c) {
        nc.line(60, 1040, MOCK.width - 60, 1040, c.neon, 0.4, 1);
        nc.text(60, 1058, 'ÉCHAP  FERMER      TAB  CONTRÔLE SUIVANT      ← →  CHANGER', {size: 10, fill: c.steel, weight: 500, ls: 1.5});
        nc.text(MOCK.width - 60, 1058, 'CLIC  SÉLECTIONNER', {size: 10, fill: c.steel, weight: 500, ls: 1.5, anchor: 'end'});
        if (DRY_RUN)
            nc.text(MOCK.width / 2, 1058, 'SESSION DE TEST : LES ACTIONS SUR LE SYSTÈME SONT SIMULÉES, PAS EXÉCUTÉES', {size: 10, fill: c.redLight, weight: 600, ls: 1.5, anchor: 'middle'});
    }
}
