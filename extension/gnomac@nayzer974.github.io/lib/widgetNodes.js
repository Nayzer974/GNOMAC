// The widgets of the node desktop (complete themes with widgets.style = "node"):
// the machine's state (CORE), the network (NET), the busiest processes (PRC), the
// disk (DSK) and the unread messages (MSG). Same contract as lib/widgetTypes.js:
// build(ctx) -> {actor, update?, tick?, destroy?}. Every number is read from the
// machine (lib/sysread.js, lib/sysinfo.js): a value the machine does not give is
// shown as "—". `ctx.node` is the node surface behind the tile (MSG makes it
// solid when something is waiting).

import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {PACKAGE_VERSION} from 'resource:///org/gnome/shell/misc/config.js';

import GLib from 'gi://GLib';

import {dayOfYear, formatBytes, formatRate, hexMatrix, litCells, sparkline} from './sysinfo.js';
import {readText, sampler} from './sysread.js';
import {t} from './i18n.js';
import {themeState} from './themeState.js';
import {titleLabel} from './widgetExtras.js';

// A label that is never cut with "…": the theme's letter spacing is painted but
// not measured, so a label sized to its text would be too narrow for what it shows.
const label = (text, styleClass) => {
    const l = new St.Label({text, style_class: styleClass});
    l.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
    return l;
};
const column = () => new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true, y_expand: true});
const rgb = (c, a = 1) => [c.r / 255, c.g / 255, c.b / 255, a];
const dash = v => (v === null || v === undefined ? '—' : v);

// A bar of separate cells, lit in proportion (the segmented gauge of the theme):
// the ink, and the accent above `hot` of the way; empty cells in steel.
function segBar({cells = 20, cw = 9, ch = 14, gap = 3, hot = 0.85}) {
    const width = cells * (cw + gap) - gap;
    const area = new St.DrawingArea({width, height: ch, y_align: Clutter.ActorAlign.CENTER});
    area._value = null;
    area.connect('repaint', a => {
        const palette = themeState.palette;
        if (!palette)
            return;
        const cr = a.get_context();
        const lit = litCells(a._value, cells);
        for (let i = 0; i < cells; i++) {
            if (i < lit)
                cr.setSourceRGBA(...(i >= hot * cells ? rgb(palette.accent) : rgb(palette.ink)));
            else
                cr.setSourceRGBA(...rgb(palette.steel ?? palette.ink, 0.4));
            cr.rectangle(i * (cw + gap), 0, cw, ch);
            cr.fill();
        }
        cr.$dispose();
    });
    area.setValue = value => {
        if (value !== area._value) {
            area._value = value;
            area.queue_repaint();
        }
    };
    return area;
}

// ------------------------------------------------------------------ CORE

function buildCore({accent, node}) {
    const box = column();
    box.add_child(titleLabel(`${themeState.brandName}  CORE SHELL`, accent));
    const f = sampler.facts;
    const hostLabel = label('HÔTE', 'gnomac-node-key');
    box.add_child(hostLabel);
    box.add_child(label(`${f.user}@${f.host}`.toUpperCase(), 'gnomac-node-host'));
    const rows = {};
    const info = column();
    info.x_expand = true;
    const addRow = (key, name, value) => {
        const row = new St.BoxLayout({x_expand: true});
        const k = label(name, 'gnomac-node-key');
        k.set_width(100);
        row.add_child(k);
        rows[key] = label(value, 'gnomac-node-val');
        row.add_child(rows[key]);
        info.add_child(row);
    };
    addRow('os', 'SYSTÈME', `${f.os || '—'}  ·  GNOME SHELL ${PACKAGE_VERSION.split('.')[0]}`.toUpperCase());
    addRow('kernel', 'NOYAU', (f.kernel || '—').toUpperCase());
    addRow('uptime', 'UPTIME', '—');
    addRow('session', 'SESSION', '—');
    box.add_child(info);

    const gauges = {};
    const gaugeBox = column();
    for (const [key, name] of [['cpu', 'CPU'], ['mem', 'RAM'], ['disk', 'DSK'], ['gpu', 'GPU']]) {
        const row = new St.BoxLayout({x_expand: true, style_class: 'gnomac-node-gauge-row'});
        const k = label(name, 'gnomac-node-key');
        k.set_width(52);
        const bar = segBar({cells: 20, cw: 9, ch: 13, gap: 3});
        const value = label('—', 'gnomac-node-val');
        value.x_expand = true;
        value.x_align = Clutter.ActorAlign.END;
        row.add_child(k);
        row.add_child(bar);
        row.add_child(value);
        gaugeBox.add_child(row);
        gauges[key] = {bar, value};
    }
    box.add_child(gaugeBox);

    // The matrix: stable hex pairs from this machine's id (a decoration, and the
    // node says so: MATRICE). The lit path is the same every time.
    const matrix = new St.DrawingArea({x_expand: true, height: 72});
    matrix.connect('repaint', a => {
        const palette = themeState.palette;
        if (!palette)
            return;
        const cr = a.get_context();
        const codes = hexMatrix(readText('/etc/machine-id') || f.host, 4 * 5);
        const path = new Set(['0,1', '1,1', '2,1', '2,3', '3,3']);
        cr.selectFontFace('DejaVu Sans Mono', 0, 0);
        cr.setFontSize(12);
        for (let r = 0; r < 4; r++) {
            for (let c = 0; c < 5; c++) {
                const x = 78 + c * 46;
                const y = 15 + r * 18;
                const lit = path.has(`${r},${c}`);
                if (lit) {
                    cr.setLineWidth(1);
                    cr.setSourceRGBA(...rgb(palette.accent));
                    cr.rectangle(x - 5, y - 12, 31, 16);
                    cr.stroke();
                }
                cr.setSourceRGBA(...(lit ? rgb(palette.accent) : rgb(palette.ink, 0.6)));
                cr.moveTo(x, y);
                cr.showText(codes[r * 5 + c]);
            }
        }
        cr.setFontSize(10);
        cr.setSourceRGBA(...rgb(palette.steel ?? palette.ink, 0.9));
        cr.moveTo(0, 15);
        cr.showText('MATRICE');
        cr.$dispose();
    });
    box.add_child(matrix);

    const tab = new St.BoxLayout({style_class: 'gnomac-node-tab', x_align: Clutter.ActorAlign.END, y_expand: true, y_align: Clutter.ActorAlign.END});
    tab.add_child(label(t('CORES  ONLINE', 'CŒURS  EN LIGNE'), 'gnomac-node-tab-key'));
    tab.add_child(label(String(f.cores).padStart(3, '0'), 'gnomac-node-tab-val'));
    box.add_child(tab);

    const set = (key, pct, text) => {
        gauges[key].bar.setValue(pct === null || pct === undefined ? null : pct / 100);
        gauges[key].value.text = text;
    };
    const update = () => {
        const s = sampler.get();
        rows.uptime.text = s.uptimeText;
        rows.session.text = `WAYLAND  ·  ${Main.layoutManager.monitors.length} ${Main.layoutManager.monitors.length > 1 ? 'ÉCRANS' : 'ÉCRAN'}`;
        set('cpu', s.cpu, s.cpu === null ? '—' : `${s.cpu} %`);
        set('mem', s.mem?.pct, s.mem ? `${s.mem.pct} %` : '—');
        set('disk', s.disk?.pct, s.disk?.pct != null ? `${s.disk.pct} %` : '—');
        set('gpu', s.gpu?.busy, s.gpu?.busy != null ? `${s.gpu.busy} %` : '—');
    };
    update();
    return {actor: box, update, tick: 2};
}

// ------------------------------------------------------------------ NET

function buildNet({accent}) {
    const box = column();
    const head = titleLabel('BLACKWALL', accent);
    box.add_child(head);
    sampler.wantLink++;
    const body = new St.BoxLayout({x_expand: true, y_expand: true});
    const graph = new St.DrawingArea({x_expand: true, y_expand: true});
    graph._bars = [];
    graph.connect('repaint', a => {
        const palette = themeState.palette;
        if (!palette)
            return;
        const cr = a.get_context();
        const [w, h] = a.get_surface_size();
        const n = a._bars.length;
        const bw = 6;
        const step = bw + 3;
        const x0 = Math.max(0, w - n * step);
        a._bars.forEach((v, i) => {
            const bh = Math.max(2, v * (h - 4));
            cr.setSourceRGBA(...(i === n - 1 ? rgb(palette.accent) : rgb(palette.ink, i > n - 8 ? 0.9 : 0.5)));
            cr.rectangle(x0 + i * step, h - bh, bw, bh);
            cr.fill();
        });
        cr.$dispose();
    });
    const text = column();
    text.y_align = Clutter.ActorAlign.CENTER;
    const rates = label('—', 'gnomac-node-val');
    const iface = label('—', 'gnomac-node-small');   // latency and loss, when the machine answers
    rates.x_align = iface.x_align = Clutter.ActorAlign.END;
    text.add_child(rates);
    text.add_child(iface);
    body.add_child(graph);
    body.add_child(text);
    box.add_child(body);
    const update = () => {
        const s = sampler.get();
        graph._bars = sparkline(s.netHistory, 30);
        graph.queue_repaint();
        rates.text = s.net ? `▲ ${formatRate(s.net.tx)}   ▼ ${formatRate(s.net.rx)}` : '—';
        const link = s.link;
        const name = link?.ssid || (s.net?.iface ? s.net.iface : '');
        head.setTitle?.(`BLACKWALL  ·  ${name || t('NO LINK', 'PAS DE LIEN')}`);
        iface.text = link?.latency != null ? `PING ${link.latency} MS  ·  PERTE ${link.loss ?? 0} %` : (s.net ? 'PING —' : '');
    };
    update();
    return {actor: box, update, tick: 2, destroy: () => { sampler.wantLink = Math.max(0, sampler.wantLink - 1); }};
}

// ------------------------------------------------------------------ PRC

function buildProcesses({accent}) {
    const box = column();
    box.add_child(titleLabel(t('PROCESSES', 'PROCESSUS'), accent));
    sampler.wantProcesses++;
    const rows = [];
    for (let i = 0; i < 3; i++) {
        const row = new St.BoxLayout({x_expand: true, style_class: 'gnomac-node-gauge-row'});
        const name = label('—', 'gnomac-node-val');
        name.set_width(130);
        const bar = segBar({cells: 10, cw: 8, ch: 11, gap: 3, hot: 0.9});
        const pct = label('', 'gnomac-node-key');
        pct.x_expand = true;
        pct.x_align = Clutter.ActorAlign.END;
        row.add_child(name);
        row.add_child(bar);
        row.add_child(pct);
        box.add_child(row);
        rows.push({name, bar, pct});
    }
    const update = () => {
        const top = sampler.get().processes;
        rows.forEach((r, i) => {
            const p = top[i];
            r.name.text = p ? p.name : '—';
            r.bar.setValue(p ? Math.min(1, p.pct / 100) : null);
            r.pct.text = p ? `${p.pct} %` : '';
        });
    };
    update();
    return {actor: box, update, tick: 3, destroy: () => { sampler.wantProcesses = Math.max(0, sampler.wantProcesses - 1); }};
}

// ------------------------------------------------------------------ DSK

function buildDisk({accent}) {
    const box = column();
    box.add_child(titleLabel(t('STORAGE  ·  /', 'STOCKAGE  ·  /'), accent));
    const big = label('—', 'gnomac-node-big');
    const sizes = label('', 'gnomac-node-small');
    const bar = segBar({cells: 14, cw: 8, ch: 11, gap: 3, hot: 0.9});
    box.add_child(big);
    box.add_child(sizes);
    box.add_child(bar);
    const update = () => {
        const d = sampler.get().disk;
        big.text = d?.pct != null ? `${d.pct}%` : '—';
        sizes.text = d ? `${formatBytes(d.used)} / ${formatBytes(d.total)}` : '';
        bar.setValue(d?.pct != null ? d.pct / 100 : null);
    };
    update();
    return {actor: box, update, tick: 30};
}

// ------------------------------------------------------------------ MSG

// The notifications GNOME is holding (what the bell counts).
function unreadCount() {
    try {
        return Main.messageTray.getSources().reduce((n, s) => n + (s.notifications?.length ?? s.count ?? 0), 0);
    } catch {
        return 0;
    }
}

function buildMessages({node}) {
    const box = column();
    const head = titleLabel(t('MESSAGES', 'MESSAGES'), null);
    box.add_child(head);
    const row = new St.BoxLayout({x_expand: true, y_expand: true});
    const big = label('00', 'gnomac-node-big');
    const text = column();
    text.y_align = Clutter.ActorAlign.CENTER;
    const title = label('', 'gnomac-node-val');
    const sub = label('', 'gnomac-node-small');
    text.add_child(title);
    text.add_child(sub);
    row.add_child(big);
    row.add_child(text);
    box.add_child(row);
    const update = () => {
        const n = unreadCount();
        big.text = String(Math.min(n, 99)).padStart(2, '0');
        title.text = n > 0 ? t('UNREAD SIGNALS', 'SIGNAUX NON LUS') : t('NO SIGNAL', 'AUCUN SIGNAL');
        sub.text = n > 0 ? t('Super+N to open', 'Super+N pour ouvrir') : t('all quiet', 'tout est calme');
        node?.setActive(n > 0);
        // A solid node is red: its text turns dark.
        for (const a of [box]) {
            if (n > 0)
                a.add_style_class_name('gnomac-node-active');
            else
                a.remove_style_class_name('gnomac-node-active');
        }
    };
    update();
    return {actor: box, update, tick: 2};
}

// ------------------------------------------------------------------ CLK

function buildNodeClock({accent}) {
    const box = column();
    box.add_child(titleLabel(`${t('LOCAL TIME', 'TEMPS LOCAL')}  ·  UTC${(() => { const o = -new Date().getTimezoneOffset() / 60; return `${o >= 0 ? '+' : '-'}${Math.abs(o)}`; })()}`, accent));
    const row = new St.BoxLayout({x_expand: true});
    const time = label('', 'gnomac-node-clock');
    const seconds = label('', 'gnomac-node-clock-seconds');
    seconds.y_align = Clutter.ActorAlign.START;
    row.add_child(time);
    row.add_child(seconds);
    box.add_child(row);
    const date = label('', 'gnomac-node-date');
    box.add_child(date);
    const gauges = column();
    gauges.y_expand = true;
    gauges.y_align = Clutter.ActorAlign.END;
    const dayRow = new St.BoxLayout({x_expand: true, style_class: 'gnomac-node-gauge-row'});
    const dayKey = label(t('DAY', 'JOUR'), 'gnomac-node-key');
    dayKey.set_width(86);
    const dayBar = segBar({cells: 24, cw: 6, ch: 14, gap: 2, hot: 2});
    dayRow.add_child(dayKey);
    dayRow.add_child(dayBar);
    const weekRow = new St.BoxLayout({x_expand: true, style_class: 'gnomac-node-gauge-row'});
    const weekKey = label('', 'gnomac-node-key');
    weekKey.set_width(86);
    const weekBar = segBar({cells: 7, cw: 22, ch: 14, gap: 4, hot: 2});
    weekRow.add_child(weekKey);
    weekRow.add_child(weekBar);
    gauges.add_child(dayRow);
    gauges.add_child(weekRow);
    box.add_child(gauges);
    const update = () => {
        const now = GLib.DateTime.new_now_local();
        time.text = now.format('%H:%M');
        seconds.text = now.format(':%S');
        date.text = now.format('%A %-d %B %Y').toUpperCase();
        dayBar.setValue((now.get_hour() * 60 + now.get_minute()) / 1440);
        const dow = now.get_day_of_week();    // 1 = Monday
        weekKey.text = `${t('WEEK', 'SEMAINE')} ${String(now.get_week_of_year()).padStart(2, '0')}`;
        weekBar.setValue(dow / 7);
    };
    update();
    return {actor: box, update, tick: 1};
}

// ------------------------------------------------------------------ PWR

function buildNodePower({accent}) {
    const box = column();
    box.add_child(titleLabel(t('POWER', 'ALIMENTATION'), accent));
    const row = new St.BoxLayout({x_expand: true});
    const big = label('—', 'gnomac-node-big');
    const unit = label('%', 'gnomac-node-key');
    unit.y_align = Clutter.ActorAlign.START;
    const state = label('', 'gnomac-node-small');
    state.x_expand = true;
    state.x_align = Clutter.ActorAlign.END;
    state.y_align = Clutter.ActorAlign.START;
    row.add_child(big);
    row.add_child(unit);
    row.add_child(state);
    box.add_child(row);
    const bar = segBar({cells: 20, cw: 9, ch: 13, gap: 4.4, hot: 2});
    box.add_child(bar);
    const update = () => {
        const b = sampler.get().battery;
        big.text = b ? String(b.pct) : '—';
        bar.setValue(b ? b.pct / 100 : null);
        state.text = !b ? t('MAINS POWER', 'SUR SECTEUR')
            : b.state === 'charging' ? t('CHARGING', 'EN CHARGE')
                : b.state === 'full' ? t('FULL', 'PLEINE')
                    : b.state === 'discharging' ? t('ON BATTERY', 'SUR BATTERIE') : '';
    };
    update();
    return {actor: box, update, tick: 10};
}

// ------------------------------------------------------------------ CAL

// A month drawn in one piece: the week, the days (today solid), and on the
// right the day, the week and how far into the year it is.
function buildNodeCalendar({accent}) {
    const box = column();
    box.add_child(titleLabel(t('CALENDAR', 'CALENDRIER'), accent));
    const area = new St.DrawingArea({x_expand: true, y_expand: true});
    area.connect('repaint', a => {
        const palette = themeState.palette;
        if (!palette)
            return;
        const cr = a.get_context();
        const [w, h] = a.get_surface_size();
        const now = GLib.DateTime.new_now_local();
        const first = GLib.DateTime.new_local(now.get_year(), now.get_month(), 1, 0, 0, 0);
        const offset = first.get_day_of_week() - 1;       // Monday first
        const days = GLib.Date.get_days_in_month(now.get_month(), now.get_year());
        const gridW = Math.min(w - 190, 420);
        const cw = gridW / 7;
        const ch = Math.min((h - 40) / 7, 34);
        const font = (size, weight = 0) => {
            cr.selectFontFace('Oxanium', 0, weight);
            cr.setFontSize(size);
        };
        const centered = (text, x, y) => {
            const e = cr.textExtents(text);
            cr.moveTo(x - e.width / 2 - e.xBearing, y);
            cr.showText(text);
        };
        font(13, 1);
        'LMMJVSD'.split('').forEach((d, i) => {
            cr.setSourceRGBA(...rgb(palette.steel ?? palette.ink));
            centered(d, i * cw + cw / 2, 14);
        });
        for (let d = 1; d <= days; d++) {
            const idx = offset + d - 1;
            const c = idx % 7;
            const r = Math.floor(idx / 7);
            const x = c * cw;
            const y = 26 + r * ch;
            if (d === now.get_day_of_month()) {
                cr.setSourceRGBA(...rgb(palette.accent));
                cr.moveTo(x + 5, y);
                cr.lineTo(x + cw - 12, y);
                cr.lineTo(x + cw - 5, y + 7);
                cr.lineTo(x + cw - 5, y + ch - 6);
                cr.lineTo(x + 5, y + ch - 6);
                cr.closePath();
                cr.fill();
                cr.setSourceRGBA(...rgb(palette.shade));
            } else {
                cr.setSourceRGBA(...(c < 5 ? rgb(palette.ink) : rgb(palette.steel ?? palette.ink)));
            }
            font(15, d === now.get_day_of_month() ? 1 : 0);
            centered(String(d), x + cw / 2, y + ch * 0.62);
        }
        // The right column.
        const sx = gridW + 36;
        cr.setSourceRGBA(...rgb(palette.accent, 0.35));
        cr.setLineWidth(1);
        cr.moveTo(sx - 18, 8);
        cr.lineTo(sx - 18, h - 8);
        cr.stroke();
        const dy = dayOfYear(new Date());
        font(10, 1);
        cr.setSourceRGBA(...rgb(palette.steel ?? palette.ink));
        cr.moveTo(sx, 20);
        cr.showText(t("TODAY", "AUJOURD'HUI"));
        font(46, 1);
        cr.setSourceRGBA(...rgb(palette.ink));
        cr.moveTo(sx, 76);
        cr.showText(String(now.get_day_of_month()).padStart(2, '0'));
        font(15, 1);
        cr.setSourceRGBA(...rgb(palette.accent));
        cr.moveTo(sx + 64, 76);
        cr.showText(now.format('%a').toUpperCase().replace('.', ''));
        font(10, 1);
        cr.setSourceRGBA(...rgb(palette.steel ?? palette.ink));
        cr.moveTo(sx, 112);
        cr.showText(t('WEEK', 'SEMAINE'));
        font(24, 1);
        cr.setSourceRGBA(...rgb(palette.ink));
        cr.moveTo(sx, 138);
        cr.showText(String(now.get_week_of_year()).padStart(2, '0'));
        font(10, 1);
        cr.setSourceRGBA(...rgb(palette.steel ?? palette.ink));
        cr.moveTo(sx, 172);
        cr.showText(t('DAY OF THE YEAR', "JOUR DE L'ANNÉE"));
        font(24, 1);
        cr.setSourceRGBA(...rgb(palette.ink));
        cr.moveTo(sx, 198);
        cr.showText(`${dy.day}`);
        font(13, 0);
        cr.setSourceRGBA(...rgb(palette.steel ?? palette.ink));
        cr.moveTo(sx + 52, 198);
        cr.showText(`/ ${dy.days}`);
        cr.$dispose();
    });
    box.add_child(area);
    // The day changes once: a check every minute is plenty.
    return {actor: box, update: () => area.queue_repaint(), tick: 60};
}

// ------------------------------------------------------------------ SEC

function buildSecurity({accent}) {
    const box = column();
    box.add_child(titleLabel(t('SECURITY', 'SÉCURITÉ'), accent));
    sampler.wantSecurity++;
    sampler.wantLink++;
    const rows = {};
    for (const [key, name] of [['firewall', t('FIREWALL', 'PARE-FEU')], ['vpn', 'VPN'], ['ports', t('OPEN PORTS', 'PORTS OUVERTS')]]) {
        const row = new St.BoxLayout({x_expand: true, style_class: 'gnomac-node-gauge-row'});
        const dot = new St.Widget({style_class: 'gnomac-node-dot', y_align: Clutter.ActorAlign.CENTER});
        const k = label(name, 'gnomac-node-key');
        k.set_width(150);
        const v = label('—', 'gnomac-node-val');
        v.x_expand = true;
        v.x_align = Clutter.ActorAlign.END;
        row.add_child(dot);
        row.add_child(k);
        row.add_child(v);
        box.add_child(row);
        rows[key] = {dot, v};
    }
    const update = () => {
        const s = sampler.get().security;
        if (!s)
            return;
        rows.firewall.v.text = s.firewall === 'active' ? t('ACTIVE', 'ACTIF') : s.firewall === 'inactive' ? t('OFF', 'COUPÉ') : t('UNKNOWN', 'INCONNU');
        const names = sampler.get().link?.vpn ?? [];
        rows.vpn.v.text = names.length ? names[0].toUpperCase() : (s.vpn.length ? s.vpn[0].toUpperCase() : t('NONE', 'AUCUN'));
        rows.ports.v.text = String(s.listening).padStart(2, '0');
        // The dot is lit (ink) when the thing protects you, hollow when it does not.
        const set = (key, on) => {
            if (on)
                rows[key].dot.add_style_pseudo_class('checked');
            else
                rows[key].dot.remove_style_pseudo_class('checked');
        };
        set('firewall', s.firewall === 'active');
        set('vpn', s.vpn.length > 0);
        set('ports', s.listening <= 5);
    };
    update();
    return {actor: box, update, tick: 5, destroy: () => {
        sampler.wantSecurity = Math.max(0, sampler.wantSecurity - 1);
        sampler.wantLink = Math.max(0, sampler.wantLink - 1);
    }};
}

export const NODE_TYPES = {
    nclock: {title: t('Clock', 'Horloge'), icon: 'preferences-system-time-symbolic', sizes: ['large'], build: buildNodeClock, nodeOnly: true},
    npower: {title: t('Power', 'Alimentation'), icon: 'battery-symbolic', sizes: ['medium'], build: buildNodePower, nodeOnly: true},
    ncal: {title: t('Calendar', 'Calendrier'), icon: 'x-office-calendar-symbolic', sizes: ['cal'], build: buildNodeCalendar, nodeOnly: true},
    sec: {title: t('Security', 'Sécurité'), icon: 'security-high-symbolic', sizes: ['medium'], build: buildSecurity},
    core: {title: t('Core', 'Cœur'), icon: 'computer-symbolic', sizes: ['core'], build: buildCore},
    net: {title: t('Network', 'Réseau'), icon: 'network-wireless-symbolic', sizes: ['wide', 'medium'], build: buildNet},
    prc: {title: t('Processes', 'Processus'), icon: 'utilities-system-monitor-symbolic', sizes: ['medium', 'large'], build: buildProcesses},
    dsk: {title: t('Storage', 'Stockage'), icon: 'drive-harddisk-symbolic', sizes: ['medium', 'small'], build: buildDisk},
    msg: {title: t('Messages', 'Messages'), icon: 'preferences-system-notifications-symbolic', sizes: ['wide', 'medium'], build: buildMessages},
};

// The codes of the nodes, as they are written on them.
export const NODE_CODES = {
    clock: 'CLK*01', battery: 'PWR*02', calendar: 'CAL*03', weather: 'WTH*04', reminders: 'REM*05', net: 'NET*06', prc: 'PRC*07',
    music: 'MED*08', msg: 'MSG*09', dsk: 'DSK*10', core: 'CORE*00', analog: 'CLK*02', notes: 'NOT*11', stats: 'SYS*12',
    nclock: 'CLK*01', npower: 'PWR*02', ncal: 'CAL*03', nmusic: 'MED*08', nweather: 'WTH*04', nreminders: 'REM*05', sec: 'SEC*04',
};

// The desktop of the node theme, in cells of the grid (2 cells = one unit of 150 px):
// the layout of the V3 mock-up, unit for unit. The time (2x2), the power and the
// weather beside it, the messages (solid when something waits), the core (3x3) in
// the middle, the player; the calendar under the time; the reminders, the
// security, the network, the processes and the disk on the bottom row. The
// middle of the right side (4 x 3 units) is left free: it is where your windows
// are.
export function nodeLayout() {
    const w = (type, size, col, row) => ({id: `w-${type}`, type, size, col, row, material: 'clear', color: 'auto', options: {}});
    return [
        w('cclock', 'large', 0, 0), w('cpower', 'medium', 4, 0), w('cweather', 'medium', 4, 2),
        w('cmsg', 'wide', 8, 0), w('ccore', 'core', 8, 2), w('cmed', 'bar', 14, 0),
        w('ccal', 'cal', 0, 4),
        w('crem', 'medium', 0, 8), w('csec', 'medium', 4, 8), w('cnet', 'wide', 8, 8), w('cprc', 'medium', 14, 8), w('cdsk', 'medium', 18, 8),
    ];
}
