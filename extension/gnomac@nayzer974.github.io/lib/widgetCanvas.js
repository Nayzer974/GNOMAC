// The nodes that are DRAWN, not assembled (CORE*00, MED*08, CAL*03 so far): each one
// is a single drawing area whose content is lib/nodePanels.js, the mock-up's own
// drawing code, fed with the machine's real data. A node repaints only when its data
// changes (the data is compared before anything is drawn): no repaint at rest.
//
// Same contract as the other widget types: build(ctx) -> {actor, update, tick,
// destroy, flush}.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Calendar from 'resource:///org/gnome/shell/ui/calendar.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Mpris from 'resource:///org/gnome/shell/ui/mpris.js';
import {PACKAGE_VERSION} from 'resource:///org/gnome/shell/misc/config.js';

import {NodeCanvas} from './nodeCanvas.js';
import {nodeColors} from './nodeColors.js';
import {drawCalendar, drawClock, drawCore, drawDisk, drawMedia, drawMessages, drawNetwork, drawPower, drawProcesses, drawReminders, drawSecurity, drawWeather, mediaButtonBoxes, reminderRowBox} from './nodePanels.js';
import {formatBytes, formatRate, hexMatrix, sparkline} from './sysinfo.js';
import {readText, sampler} from './sysread.js';
import {WeatherSource} from './weather.js';
import {themeState} from './themeState.js';

const DEPTH = 12;

// The drawn areas alive, with how many times each was painted and for how long: the
// idle-cost probe reads it (tools/probes/idle-cost.js) to say which node is expensive.
export const drawnAreas = new Set();

// A drawing area that paints `draw(canvas)` and only when its data changed.
function nodeArea(width, height, draw) {
    const area = new St.DrawingArea({width: width + DEPTH, height: height + DEPTH, reactive: true});
    area._data = null;
    area._sig = '';
    area._paints = 0;
    area._us = 0;
    area._sets = 0;
    drawnAreas.add(area);
    area.connect('destroy', () => drawnAreas.delete(area));
    area.connect('repaint', a => {
        if (!themeState.palette || a._data === null)
            return;
        const t0 = GLib.get_monotonic_time();
        const cr = a.get_context();
        // (the actor is scaled down on a small screen: text must stay legible once scaled)
        const k = a.width > 0 ? a.get_transformed_size()[0] / a.width : 1;
        draw(new NodeCanvas(cr, nodeColors()).legible(k > 0 && k < 10 ? k : 1), a._data);
        cr.$dispose();
        a._paints++;
        a._us += GLib.get_monotonic_time() - t0;
    });
    area.setData = data => {
        area._sets++;
        const sig = JSON.stringify(data);
        if (sig === area._sig)
            return false;
        area._sig = sig;
        area._data = data;
        area.queue_repaint();
        return true;
    };
    return area;
}

const upper = s => String(s ?? '').toUpperCase();

// ------------------------------------------------------------------ CORE*00

function coreData() {
    const s = sampler.get();
    const f = sampler.facts;
    const n = Main.layoutManager.monitors.length;
    return {
        host: upper(`${f.user}@${f.host}`), os: upper(f.os || '—'), shell: PACKAGE_VERSION.split('.')[0], kernel: upper(f.kernel || '—'),
        uptime: s.uptimeText, session: `WAYLAND  ·  ${n} ${n > 1 ? 'ÉCRANS' : 'ÉCRAN'}`,
        cpu: s.cpu, ram: s.mem?.pct ?? null, disk: s.disk?.pct ?? null, gpu: s.gpu?.busy ?? null, cores: f.cores,
        codes: hexMatrix(readText('/etc/machine-id') || f.host, 20), path: ['0,1', '1,1', '2,1', '2,3', '3,3'],
    };
}

function buildCore() {
    const w = 478;
    const h = 478;
    const area = nodeArea(w, h, (c, d) => drawCore(c, d, 0, 0, w, h));
    const update = () => area.setData(coreData());
    update();
    return {actor: area, update, tick: 2, flush: true};
}

// ------------------------------------------------------------------ MED*08

function buildMedia() {
    const w = 642;
    const h = 150;
    const area = nodeArea(w, h, (c, d) => drawMedia(c, d, 0, 0, w, h));
    let player = null;
    const data = () => {
        const active = !!player && player.canPlay;
        return {
            title: active ? upper(player.trackTitle || 'TITRE INCONNU').slice(0, 26) : 'AUCUNE LECTURE',
            position: active ? upper((player.trackArtists ?? []).join(', ')).slice(0, 44) || '—' : '— : — —  /  — : — —',
            playing: active && player.status === 'Playing',
        };
    };
    const sync = () => {
        if (!area.is_finalized?.())
            area.setData(data());
    };
    const source = new Mpris.MprisSource();
    const watch = p => {
        p.connectObject('changed', () => {
            if (p.status === 'Playing' || !player)
                player = p;
            sync();
        }, area);
        if (p.status === 'Playing' || !player)
            player = p;
        sync();
    };
    const ids = [
        source.connect('player-added', (_s, p) => watch(p)),
        source.connect('player-removed', () => {
            player = source.players.find(p => p.status === 'Playing') ?? source.players[0] ?? null;
            sync();
        }),
    ];
    source.players.forEach(watch);
    sync();
    // The three buttons are the node's own: a click is hit-tested against them.
    area.connect('button-press-event', (_a, event) => {
        const [ok, x, y] = area.transform_stage_point(...event.get_coords());
        const hit = ok ? mediaButtonBoxes(0, 0, w).find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) : null;
        if (!hit || !player)
            return Clutter.EVENT_PROPAGATE;
        player[hit.action]?.();
        return Clutter.EVENT_STOP;
    });
    return {actor: area, flush: true, destroy: () => ids.forEach(id => source.disconnect(id))};
}

// ------------------------------------------------------------------ CAL*03

// Today's events, from GNOME's own calendar service (Evolution data server): one event
// source for the whole life of the extension, shared by the nodes. It is NOT destroyed with
// the last node: every module rebuild drops and recreates the nodes, and destroying the
// source disposes its D-Bus proxy while the source's own async start-up (`_initProxy`) may
// still be waiting for it, which logs "Gio.DBusProxy already disposed". `shutdownEvents()`
// ends it when the extension is disabled. Nothing known (no calendar configured, service
// absent) is shown as 0 and "AUCUN": never invented.
const events = {
    source: null,
    acquire(onChange) {
        if (!this.source) {
            try {
                this.source = new Calendar.DBusEventSource();
            } catch (e) {
                logError(e, 'GNOMAC calendar: no event source');
                this.source = null;
            }
        }
        const source = this.source;
        const id = source?.connect('changed', onChange);
        return () => {
            if (id)
                source.disconnect(id);
        };
    },
    shutdown() {
        const source = this.source;
        this.source = null;
        // A source that has not finished starting up must not be disposed under its start-up:
        // it is only let go (its proxy is released with it), a started one is destroyed.
        if (source?._initialized)
            source.destroy();
    },
    today() {
        if (!this.source)
            return {count: 0, next: 'AUCUN'};
        const now = new Date();
        const begin = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const end = new Date(begin.getTime() + 86400000);
        try {
            this.source.requestRange(begin, end);
            const list = this.source.getEvents(begin, end);
            const timed = list.filter(e => !e.allDay && e.end > now);
            let next = 'AUCUN';
            if (timed.length) {
                const e = timed[0];
                const d = e.date < begin ? begin : e.date;
                next = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}  ${upper(e.summary).slice(0, 16)}`;
            } else if (list.length) {
                next = upper(list[0].summary).slice(0, 22);
            }
            return {count: list.length, next};
        } catch {
            return {count: 0, next: 'AUCUN'};
        }
    },
};

// Called when the extension is disabled (not on a module rebuild).
export function shutdownEvents() {
    events.shutdown();
}

function calendarData() {
    const now = GLib.DateTime.new_now_local();
    const first = GLib.DateTime.new_local(now.get_year(), now.get_month(), 1, 0, 0, 0);
    const e = events.today();
    return {
        monthName: upper(now.format('%B')), year: now.get_year(), month: now.get_month(), today: now.get_day_of_month(),
        daysInMonth: GLib.Date.get_days_in_month(now.get_month(), now.get_year()), firstDow: first.get_day_of_week(),
        week: now.get_week_of_year(), weekday: upper(now.format('%a')).replace('.', ''), events: e.count, next: e.next,
    };
}

function buildCalendar() {
    const w = 642;
    const h = 314;
    const area = nodeArea(w, h, (c, d) => drawCalendar(c, d, 0, 0, w, h));
    const update = () => area.setData(calendarData());
    const release = events.acquire(update);
    update();
    return {actor: area, update, tick: 60, flush: true, destroy: release};
}

// ------------------------------------------------------------------ CLK*01

function clockData() {
    const now = GLib.DateTime.new_now_local();
    const offset = now.get_utc_offset() / 3.6e9;
    return {
        zone: `UTC${offset >= 0 ? '+' : '-'}${Math.abs(offset)}`, time: now.format('%H:%M'), seconds: now.format(':%S'),
        date: upper(now.format('%A %d %B %Y')), dayLit: Math.round((now.get_hour() * 60 + now.get_minute()) / 1440 * 24),
        week: now.get_week_of_year(), weekDay: now.get_day_of_week(),
    };
}

function buildClock() {
    const w = 314;
    const h = 314;
    const area = nodeArea(w, h, (c, d) => drawClock(c, d, 0, 0, w, h));
    const update = () => area.setData(clockData());
    update();
    return {actor: area, update, tick: 1, flush: true};
}

// ------------------------------------------------------------------ PWR*02

function buildPower() {
    const w = 314;
    const h = 150;
    const area = nodeArea(w, h, (c, d) => drawPower(c, d, 0, 0, w, h));
    const update = () => {
        const b = sampler.get().battery;
        area.setData({
            pct: b ? b.pct : null,
            state: !b ? 'SUR SECTEUR' : b.state === 'charging' ? 'EN CHARGE' : b.state === 'full' ? 'PLEINE' : b.state === 'discharging' ? 'SUR BATTERIE' : '',
        });
    };
    update();
    return {actor: area, update, tick: 10, flush: true};
}

// ------------------------------------------------------------------ WTH*04

function weatherKind(icon) {
    const i = String(icon ?? '');
    if (/clear/.test(i))
        return 'clear';
    if (/shower|rain/.test(i))
        return 'rain';
    if (/snow/.test(i))
        return 'snow';
    if (/storm/.test(i))
        return 'storm';
    return 'cloud';
}

function buildWeather({settings, instance}) {
    const w = 314;
    const h = 150;
    const area = nodeArea(w, h, (c, d) => drawWeather(c, d, 0, 0, w, h));
    const show = () => {
        if (area.is_finalized?.())
            return;
        const d = source.data;
        area.setData(d ? {city: upper(d.city).slice(0, 18), temp: d.temp, kind: weatherKind(d.icon), text: upper(d.description).slice(0, 13).trim(),
            high: d.high, low: d.low, wind: d.wind ?? null} : {city: '', temp: null, kind: 'cloud', text: '', high: 0, low: 0, wind: null});
    };
    const source = new WeatherSource({
        get_string: key => (key === 'widget-weather-city' ? (instance.options.city || settings.get_string('widget-weather-city')) : ''),
        get_boolean: key => settings.get_boolean(key),
    }, show);
    source.start();
    show();
    return {actor: area, flush: true, destroy: () => source.stop()};
}

// ------------------------------------------------------------------ MSG*09

// The notifications GNOME is holding: how many, and the latest one.
function messages() {
    let count = 0;
    let latest = null;
    try {
        for (const source of Main.messageTray.getSources()) {
            const list = source.notifications ?? [];
            count += list.length || source.count || 0;
            for (const n of list) {
                if (!latest || (n.datetime && latest.datetime && n.datetime.compare(latest.datetime) > 0))
                    latest = n;
            }
        }
    } catch {
        // The tray is not there (shutdown).
    }
    const last = latest ? `${upper(latest.title).slice(0, 22)}  ·  ${latest.datetime?.format('%H:%M') ?? ''}`.trim() : '';
    return {count, last};
}

function buildMessages({extension}) {
    const w = 478;
    const h = 150;
    const area = nodeArea(w, h, (c, d) => drawMessages(c, d, 0, 0, w, h));
    const update = () => area.setData(messages());
    update();
    // The whole node opens the messages.
    area.connect('button-press-event', (_a, event) => {
        if (event.get_button() !== Clutter.BUTTON_PRIMARY)
            return Clutter.EVENT_PROPAGATE;
        extension?.notificationCenter?.toggle?.();
        return Clutter.EVENT_STOP;
    });
    return {actor: area, update, tick: 2, flush: true};
}

// ------------------------------------------------------------------ REM*05

// The reminders are the settings' own list (widget-reminders): a row is removed with a
// click (done), "+ AJOUTER" opens a one-line entry, Enter adds, Escape closes.
function buildReminders({settings}) {
    const w = 314;
    const h = 150;
    const frame = new St.Widget({width: w + DEPTH, height: h + DEPTH, reactive: false});
    const area = nodeArea(w, h, (c, d) => drawReminders(c, d, 0, 0, w, h));
    frame.add_child(area);
    const entry = new St.Entry({style_class: 'gnomac-node-entry', hint_text: 'Nouveau rappel', can_focus: true, visible: false, x: 12, y: h - 40, width: w - 28});
    entry.clutter_text.ellipsize = 0;
    frame.add_child(entry);
    const refresh = () => {
        const all = settings.get_strv('widget-reminders');
        area.setData({count: all.length, items: all.slice(-3).map(text => ({text: text.slice(0, 30), done: false}))});
    };
    entry.clutter_text.connect('activate', () => {
        const text = entry.text.trim();
        if (text)
            settings.set_strv('widget-reminders', [...settings.get_strv('widget-reminders'), text]);
        entry.text = '';
        entry.hide();
        refresh();
    });
    entry.clutter_text.connect('key-press-event', (_t, event) => {
        if (event.get_key_symbol() !== Clutter.KEY_Escape)
            return Clutter.EVENT_PROPAGATE;
        entry.text = '';
        entry.hide();
        return Clutter.EVENT_STOP;
    });
    area.connect('button-press-event', (_a, event) => {
        if (event.get_button() !== Clutter.BUTTON_PRIMARY)
            return Clutter.EVENT_PROPAGATE;
        const [ok, x, y] = area.transform_stage_point(...event.get_coords());
        if (!ok)
            return Clutter.EVENT_PROPAGATE;
        const all = settings.get_strv('widget-reminders');
        const shown = all.slice(-3);
        for (let i = 0; i < shown.length; i++) {
            const b = reminderRowBox(0, 0, i);
            if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
                all.splice(all.length - shown.length + i, 1);
                settings.set_strv('widget-reminders', all);
                refresh();
                return Clutter.EVENT_STOP;
            }
        }
        if (y > h - 30 && x > w - 120) {
            entry.show();
            entry.grab_key_focus();
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    });
    refresh();
    return {actor: frame, update: refresh, tick: 30, flush: true};
}

// ------------------------------------------------------------------ SEC*04

function buildSecurity() {
    const w = 314;
    const h = 150;
    sampler.wantSecurity++;
    sampler.wantLink++;
    const area = nodeArea(w, h, (c, d) => drawSecurity(c, d, 0, 0, w, h));
    const update = () => {
        const s = sampler.get();
        const sec = s.security;
        if (!sec)
            return;
        const names = s.link?.vpn ?? [];
        const vpn = names.length ? names[0] : (sec.vpn[0] ?? '');
        area.setData({rows: [
            {key: 'PARE-FEU', value: sec.firewall === 'active' ? 'ACTIF' : sec.firewall === 'inactive' ? 'COUPÉ' : 'INCONNU', on: sec.firewall === 'active'},
            {key: 'VPN', value: vpn ? upper(vpn).slice(0, 14) : 'AUCUN', on: !!vpn},
            {key: 'PORTS OUVERTS', value: String(sec.listening).padStart(2, '0'), on: sec.listening <= 5},
        ]});
    };
    update();
    return {actor: area, update, tick: 5, flush: true, destroy: () => {
        sampler.wantSecurity = Math.max(0, sampler.wantSecurity - 1);
        sampler.wantLink = Math.max(0, sampler.wantLink - 1);
    }};
}

// ------------------------------------------------------------------ NET*06

function buildNetwork() {
    const w = 478;
    const h = 150;
    sampler.wantLink++;
    const area = nodeArea(w, h, (c, d) => drawNetwork(c, d, 0, 0, w, h));
    const update = () => {
        const s = sampler.get();
        const link = s.link;
        area.setData({
            ssid: upper(link?.ssid || s.net?.iface || 'PAS DE LIEN').slice(0, 30), bars: sparkline(s.netHistory, 30),
            rates: s.net ? `▲ ${formatRate(s.net.tx)}  ▼ ${formatRate(s.net.rx)}` : '—',
            ping: link?.latency != null ? `PING ${link.latency} MS · PERTE ${link.loss ?? 0} %` : 'PING —',
        });
    };
    update();
    return {actor: area, update, tick: 2, flush: true, destroy: () => { sampler.wantLink = Math.max(0, sampler.wantLink - 1); }};
}

// ------------------------------------------------------------------ PRC*07

function buildProcesses() {
    const w = 314;
    const h = 150;
    sampler.wantProcesses++;
    const area = nodeArea(w, h, (c, d) => drawProcesses(c, d, 0, 0, w, h));
    const update = () => {
        const top = sampler.get().processes;
        const scale = Math.max(top[0]?.pct ?? 0, 15);
        const rows = [0, 1, 2].map(i => (top[i]
            ? {name: top[i].name.slice(0, 14), pct: top[i].pct, lit: top[i].pct > 0 ? Math.max(1, Math.round(top[i].pct / scale * 10)) : 0}
            : {name: '—', pct: 0, lit: 0}));
        area.setData({rows});
    };
    update();
    return {actor: area, update, tick: 5, flush: true, destroy: () => { sampler.wantProcesses = Math.max(0, sampler.wantProcesses - 1); }};
}

// ------------------------------------------------------------------ DSK*10

function buildDisk() {
    const w = 314;
    const h = 150;
    const area = nodeArea(w, h, (c, d) => drawDisk(c, d, 0, 0, w, h));
    const update = () => {
        const d = sampler.get().disk;
        area.setData({pct: d?.pct ?? null, sizes: d ? `${formatBytes(d.used)} / ${formatBytes(d.total)}` : ''});
    };
    update();
    return {actor: area, update, tick: 30, flush: true};
}

export const CANVAS_TYPES = {
    cclock: {title: 'Clock', icon: 'preferences-system-time-symbolic', sizes: ['large'], build: buildClock, nodeOnly: true, canvas: true},
    cpower: {title: 'Power', icon: 'battery-symbolic', sizes: ['medium'], build: buildPower, nodeOnly: true, canvas: true},
    cweather: {title: 'Weather', icon: 'weather-clear-symbolic', sizes: ['medium'], build: buildWeather, nodeOnly: true, canvas: true,
        prompts: [{key: 'city', label: 'Ville', hint: 'Paris', parse: v => v.trim(), format: v => v ?? ''}]},
    cmsg: {title: 'Messages', icon: 'preferences-system-notifications-symbolic', sizes: ['wide'], build: buildMessages, nodeOnly: true, canvas: true},
    crem: {title: 'Reminders', icon: 'checkbox-checked-symbolic', sizes: ['medium'], build: buildReminders, nodeOnly: true, canvas: true},
    csec: {title: 'Security', icon: 'security-high-symbolic', sizes: ['medium'], build: buildSecurity, nodeOnly: true, canvas: true},
    cnet: {title: 'Network', icon: 'network-wireless-symbolic', sizes: ['wide'], build: buildNetwork, nodeOnly: true, canvas: true},
    cprc: {title: 'Processes', icon: 'utilities-system-monitor-symbolic', sizes: ['medium'], build: buildProcesses, nodeOnly: true, canvas: true},
    cdsk: {title: 'Storage', icon: 'drive-harddisk-symbolic', sizes: ['medium'], build: buildDisk, nodeOnly: true, canvas: true},
    ccore: {title: 'Core', icon: 'computer-symbolic', sizes: ['core'], build: buildCore, nodeOnly: true, canvas: true},
    cmed: {title: 'Media', icon: 'multimedia-player-symbolic', sizes: ['bar'], build: buildMedia, nodeOnly: true, canvas: true},
    ccal: {title: 'Calendar', icon: 'x-office-calendar-symbolic', sizes: ['cal'], build: buildCalendar, nodeOnly: true, canvas: true},
};
