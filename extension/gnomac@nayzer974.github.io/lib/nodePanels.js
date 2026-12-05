// The nodes of the desktop, each drawn by one function that is the mock-up's own
// drawing code (docs/concept-v3/make_all.py, desktop()) with the example values
// replaced by data. `c` is a NodeCanvas, `d` the data, (x, y) the node's origin and
// (w, h) its size in the mock-up's pixels. No shell library: it runs under plain
// gjs too (tools/render-nodes.js).

import {themeState} from './themeState.js';

const COLUMNS = 'LMMJVSD';

// ------------------------------------------------------------------ CORE*00

// d: {host, os, shell, kernel, uptime, session, cpu, ram, disk, gpu (0..100 or null),
//     cores, codes: 20 hex pairs (4 rows x 5), path: ["r,c", ...]}
export function drawCore(c, d, x, y, w, h) {
    c.panel(x, y, w, h, {code: 'CORE*00', title: `${themeState.brandName}  CORE SHELL`, cut: 16, depth: 11, double: true});
    c.text(x + 16, y + 88, 'HÔTE', {size: 10, fill: c.c.steel, weight: 500, ls: 1.5});
    c.text(x + 16, y + 112, d.host, {size: 24, weight: 700, ls: 1.5});
    [['SYSTÈME', `${d.os}  ·  GNOME SHELL ${d.shell}`], ['NOYAU', d.kernel], ['UPTIME', d.uptime], ['SESSION', d.session]].forEach(([k, v], i) => {
        const yy = y + 142 + i * 20;
        c.text(x + 16, yy, k, {size: 10, fill: c.c.steel, weight: 500, ls: 1.5});
        c.text(x + 108, yy, v, {size: 13, weight: 500, ls: 1});
    });
    c.line(x + 16, y + 236, x + w - 36, y + 236);
    [['CPU', d.cpu], ['RAM', d.ram], ['DSK', d.disk], ['GPU', d.gpu]].forEach(([k, pct], i) => {
        const yy = y + 258 + i * 32;
        const lit = pct === null || pct === undefined ? 0 : (pct === 0 ? 0 : Math.max(1, Math.round(pct / 100 * 20)));
        c.text(x + 16, yy + 12, k, {size: 12, fill: c.c.steel, weight: 600, ls: 2});
        c.cells(x + 70, yy, 20, lit, {cw: 11, ch: 14, gap: 4, hot: 17});
        const hotText = pct !== null && pct !== undefined && pct >= 85;
        c.text(x + w - 36, yy + 12, pct === null || pct === undefined ? '—' : `${pct} %`, {size: 14, fill: hotText ? c.c.neon : c.c.ink, weight: 700, anchor: 'end', ls: 1});
    });
    c.line(x + 16, y + 392, x + w - 36, y + 392);
    c.text(x + 16, y + 410, 'MATRICE', {size: 10, fill: c.c.steel, weight: 500, ls: 1.5});
    const path = new Set(d.path);
    for (let r = 0; r < 4; r++) {
        for (let k = 0; k < 5; k++) {
            const cx = x + 100 + k * 42;
            const cy = y + 408 + r * 17;
            const lit = path.has(`${r},${k}`);
            if (lit)
                c.rect(cx - 5, cy - 11, 30, 15, null, {stroke: c.c.neon, sw: 1});
            c.mono(cx, cy, d.codes[r * 5 + k], 11, lit ? c.c.neon : c.c.ink, lit ? 1 : 0.55);
        }
    }
    // The slanted tab: its left edge leans.
    c.poly([[x + w - 170, y + h - 52], [x + w - 14, y + h - 52], [x + w - 14, y + h - 14], [x + w - 182, y + h - 14]], {fill: c.c.neon});
    c.text(x + w - 160, y + h - 36, 'COEURS', {size: 9, fill: c.c.void, weight: 600, ls: 1.5});
    c.text(x + w - 160, y + h - 24, 'EN LIGNE', {size: 9, fill: c.c.void, weight: 600, ls: 1.5});
    c.text(x + w - 28, y + h - 24, String(d.cores).padStart(3, '0'), {size: 22, fill: c.c.void, weight: 700, anchor: 'end', ls: 1});
    c.brackets(x, y, w, h, 14);
}

// ------------------------------------------------------------------ MED*08

// d: {title, position ('— : — —  /  — : — —' or '01:23 / 03:45'), playing}
// Returns the three buttons' boxes [{x, y, w, h, action}] so the node can react to a click.
export const MEDIA_BUTTONS = ['previous', 'playPause', 'next'];
export function mediaButtonBoxes(x, y, w) {
    return MEDIA_BUTTONS.map((action, i) => ({action, x: x + w - 190 + i * 56, y: y + 84, w: 40, h: 40}));
}

export function drawMedia(c, d, x, y, w, h) {
    c.panel(x, y, w, h, {code: 'MED*08', title: 'RADIO  ·  LECTEUR'});
    c.text(x + 14, y + 100, d.title, {size: 20, weight: 700, ls: 2});
    c.text(x + 14, y + 122, d.position, {size: 12, fill: c.c.steel, weight: 500, ls: 1});
    mediaButtonBoxes(x, y, w).forEach((b, i) => {
        const bx = b.x;
        c.poly([[bx, y + 84], [bx + 30, y + 84], [bx + 40, y + 94], [bx + 40, y + 124], [bx, y + 124]], {stroke: c.c.neon, strokeOp: 0.7});
        const glyph = i === 1 && d.playing ? '❚❚' : ['|◀', '▶', '▶|'][i];
        c.text(bx + 20, y + 111, glyph, {size: 14, weight: 600, anchor: 'middle'});
    });
}

// ------------------------------------------------------------------ CAL*03

// d: {monthName, year, month, today, daysInMonth, firstDow (1 = Monday), week, weekday ('LUN'),
//     events (count), next ('AUCUN' or '14:30 RÉUNION')}
export function drawCalendar(c, d, x, y, w, h) {
    c.panel(x, y, w, h, {code: 'CAL*03', title: `${d.monthName}  ${d.year}  ·  SEM ${String(d.week).padStart(2, '0')}`});
    const gx = x + 20;
    const gy = y + 84;
    const cw = 52;
    const ch = 33;
    [...COLUMNS].forEach((l, i) => c.text(gx + i * cw + cw / 2, gy, l, {size: 12, fill: c.c.steel, weight: 600, anchor: 'middle', ls: 1}));
    const offset = d.firstDow - 1;
    for (let n = 1; n <= d.daysInMonth; n++) {
        const idx = offset + n - 1;
        const col = idx % 7;
        const row = Math.floor(idx / 7);
        const cx = gx + col * cw;
        const cy = gy + 12 + row * ch;
        if (n === d.today) {
            c.poly([[cx + 6, cy], [cx + cw - 14, cy], [cx + cw - 6, cy + 8], [cx + cw - 6, cy + 26], [cx + 6, cy + 26]], {fill: c.c.neon});
            c.text(cx + cw / 2, cy + 19, n, {size: 15, fill: c.c.void, weight: 700, anchor: 'middle'});
        } else {
            c.text(cx + cw / 2, cy + 19, n, {size: 15, fill: col < 5 ? c.c.ink : c.c.steel, weight: 500, anchor: 'middle'});
        }
    }
    const sx = x + 20 + 7 * cw + 34;
    c.line(sx - 18, y + 70, sx - 18, y + h - 24);
    c.text(sx, y + 90, "AUJOURD'HUI", {size: 10, fill: c.c.steel, weight: 500, ls: 1.5});
    c.text(sx, y + 128, String(d.today).padStart(2, '0'), {size: 44, weight: 700});
    c.text(sx + 62, y + 128, d.weekday, {size: 14, fill: c.c.neon, weight: 600, ls: 2});
    c.text(sx, y + 168, 'ÉVÉNEMENTS', {size: 10, fill: c.c.steel, weight: 500, ls: 1.5});
    c.text(sx, y + 192, String(d.events).padStart(2, '0'), {size: 26, weight: 700});
    c.text(sx, y + 228, 'PROCHAIN', {size: 10, fill: c.c.steel, weight: 500, ls: 1.5});
    c.text(sx, y + 250, d.next, {size: 14, weight: 500, ls: 1});
}

// ------------------------------------------------------------------ CLK*01

// d: {zone ('UTC+1'), time ('20:04'), seconds (':37'), date ('LUNDI 02 NOVEMBRE 2026'), dayLit (0..24), week, weekDay (1..7)}
export function drawClock(c, d, x, y, w, h) {
    c.panel(x, y, w, h, {code: 'CLK*01', title: `TEMPS LOCAL  ·  ${d.zone}`, double: true});
    c.text(x + 14, y + 150, d.time, {size: 78, weight: 700, ls: 2});
    c.text(x + 238, y + 150, d.seconds, {size: 30, fill: c.c.neon, weight: 600});
    c.text(x + 14, y + 190, d.date, {size: 14, fill: c.c.steel, weight: 500, ls: 2});
    // (the gauges start after their label: on a small screen the label is drawn larger, see NodeCanvas.legible)
    const label = {size: 10, fill: c.c.steel, weight: 500, ls: 1.5};
    const week = `SEMAINE ${String(d.week).padStart(2, '0')}`;
    c.text(x + 14, y + 232, 'JOUR', label);
    c.cells(Math.max(x + 52, x + 14 + c.width('JOUR', label) + 8), y + 221, 24, d.dayLit, {cw: 7, ch: 14, gap: 2.5});
    c.text(x + 14, y + 258, week, label);
    const weekX = Math.max(x + 100, x + 14 + c.width(week, label) + 8);
    const weekCw = Math.min(26, (x + w - 4 - weekX - 6 * 4) / 7);
    c.cells(weekX, y + 247, 7, d.weekDay, {cw: weekCw, ch: 14, gap: 4});
    c.brackets(x, y, w, h);
}

// ------------------------------------------------------------------ PWR*02

// d: {pct (0..100 or null), state ('SUR BATTERIE', 'EN CHARGE', 'PLEINE', 'SUR SECTEUR')}
export function drawPower(c, d, x, y, w, h) {
    c.panel(x, y, w, h, {code: 'PWR*02', title: 'ALIMENTATION'});
    const text = d.pct === null ? '—' : String(d.pct);
    c.text(x + 14, y + 100, text, {size: 44, weight: 700});
    c.text(x + 14 + (text.length >= 3 ? 98 : text.length === 2 ? 68 : 38), y + 100, '%', {size: 20, fill: c.c.steel, weight: 600});
    c.cells(x + 14, y + 114, 20, d.pct === null ? 0 : Math.round(d.pct / 5), {cw: 9, ch: 14, gap: 4.4});
    c.text(x + w - 20, y + 100, d.state, {size: 11, fill: c.c.steel, weight: 500, anchor: 'end', ls: 1.5});
}

// ------------------------------------------------------------------ WTH*04

// A weather glyph, monochrome, 54 px wide; (x, y) is its top-left.
function weatherGlyph(c, kind, x, y) {
    const cr = c.cr;
    const stroke = () => {
        cr.setLineWidth(2.5);
        c.set(c.c.ink);
        cr.stroke();
    };
    if (kind === 'clear') {
        cr.newPath();
        cr.arc(x + 28, y + 16, 11, 0, 2 * Math.PI);
        stroke();
        for (let i = 0; i < 8; i++) {
            const a = i * Math.PI / 4;
            cr.moveTo(x + 28 + Math.cos(a) * 17, y + 16 + Math.sin(a) * 17);
            cr.lineTo(x + 28 + Math.cos(a) * 23, y + 16 + Math.sin(a) * 23);
        }
        stroke();
        return;
    }
    // The cloud of the mock-up: a flat base and three arcs.
    const ox = x + 30;
    const oy = y;
    cr.newPath();
    cr.moveTo(ox + 12, oy + 28);
    cr.lineTo(ox - 30, oy + 28);
    cr.arc(ox - 29, oy + 14, 14, Math.PI / 2, 3 * Math.PI / 2);
    cr.arc(ox - 9.6, oy + 8.1, 20, 204 * Math.PI / 180, 348 * Math.PI / 180);
    cr.arc(ox + 11, oy + 16, 12, 265 * Math.PI / 180, 445 * Math.PI / 180);
    cr.closePath();
    stroke();
    if (kind === 'rain') {
        for (let i = 0; i < 3; i++) {
            cr.moveTo(ox - 20 + i * 14, oy + 35);
            cr.lineTo(ox - 24 + i * 14, oy + 45);
        }
        stroke();
    } else if (kind === 'snow') {
        for (let i = 0; i < 3; i++) {
            cr.newPath();
            cr.arc(ox - 20 + i * 14, oy + 40, 2, 0, 2 * Math.PI);
            c.set(c.c.ink);
            cr.fill();
        }
    } else if (kind === 'storm') {
        cr.moveTo(ox - 4, oy + 31);
        cr.lineTo(ox - 11, oy + 42);
        cr.lineTo(ox - 5, oy + 42);
        cr.lineTo(ox - 9, oy + 51);
        stroke();
    }
}

// d: {city, temp (or null), kind ('cloud'|'clear'|'rain'|'snow'|'storm'), text, high, low, wind}
export function drawWeather(c, d, x, y, w, h) {
    c.panel(x, y, w, h, {code: 'WTH*04', title: `MÉTÉO  ·  ${d.city || '—'}`});
    if (d.temp === null) {
        c.text(x + 14, y + 112, '—', {size: 50, weight: 700});
        c.text(x + 112, y + 100, 'PAS DE DONNÉES', {size: 13, weight: 600, ls: 2});
        return;
    }
    c.text(x + 14, y + 112, `${d.temp}°`, {size: 50, weight: 700});
    weatherGlyph(c, d.kind, x + w - 76, y + 70);
    // (a long description, as French weather words are, shrinks instead of running under the icon)
    const long = d.text.length > 9;
    c.text(x + 112, y + 100, d.text, {size: long ? Math.max(8, Math.floor(13 * 9.5 / d.text.length)) : 13, weight: 600, ls: long ? 1 : 2});
    // (the line stops before the icon: the wind drops its unit, then goes, when the text is drawn larger on a small screen)
    const detail = {size: 10, fill: c.c.steel, weight: 500, ls: 1};
    const room = x + w - 80 - (x + 112);
    const options = [`${d.high}° / ${d.low}°  ·  VENT ${d.wind} KM/H`, `${d.high}° / ${d.low}°  ·  VENT ${d.wind}`, `${d.high}° / ${d.low}°`];
    // (only when the text was enlarged: at the mock-up's size the line is drawn as the mock-up draws it)
    const line = d.wind === null ? options[2] : c.floor > 0 ? options.find(t => c.width(t, detail) <= room) ?? options[2] : options[0];
    c.text(x + 112, y + 120, line, detail);
}

// ------------------------------------------------------------------ MSG*09

// d: {count, last ('SECURITY EVENT  ·  20:01' or '')}; the whole node is the button.
export function drawMessages(c, d, x, y, w, h) {
    const count = String(Math.min(d.count, 99)).padStart(2, '0');
    if (d.count > 0) {
        c.panel(x, y, w, h, {code: 'MSG*09', title: 'MESSAGES', active: true});
        c.text(x + 14, y + 112, count, {size: 52, fill: c.c.void, weight: 700});
        c.text(x + 90, y + 100, 'SIGNAUX NON LUS', {size: 14, fill: c.c.void, weight: 700, ls: 2});
        c.text(x + 90, y + 120, d.last, {size: 11, fill: c.c.void, weight: 500, ls: 1.5, op: 0.85});
        c.text(x + w - 20, y + 130, '[ OUVRIR ]', {size: 11, fill: c.c.void, weight: 700, anchor: 'end', ls: 2});
        return;
    }
    c.panel(x, y, w, h, {code: 'MSG*09', title: 'MESSAGES'});
    c.text(x + 14, y + 112, count, {size: 52, weight: 700});
    c.text(x + 90, y + 100, 'AUCUN SIGNAL', {size: 14, weight: 700, ls: 2});
    c.text(x + 90, y + 120, 'TOUT EST CALME', {size: 11, fill: c.c.steel, weight: 500, ls: 1.5});
}

// ------------------------------------------------------------------ REM*05

// d: {items: [{text, done}] (3 shown), count}
export const REMINDER_ROWS = [0, 1, 2];
export function reminderRowBox(x, y, i) {
    return {x: x + 14, y: y + 66 + i * 22, w: 260, h: 20};
}
export function drawReminders(c, d, x, y, w, h) {
    c.panel(x, y, w, h, {code: 'REM*05', title: `RAPPELS  ·  ${String(d.count).padStart(2, '0')} OUVERT${d.count > 1 ? 'S' : ''}`});
    if (!d.items.length) {
        c.text(x + 14, y + 86, 'AUCUN RAPPEL', {size: 13, fill: c.c.steel, weight: 500, ls: 1});
    }
    d.items.slice(0, 3).forEach((it, i) => {
        const yy = y + 76 + i * 22;
        if (it.done)
            c.rect(x + 14, yy - 10, 11, 11, c.c.steel);
        else
            c.rect(x + 14.5, yy - 9.5, 10, 10, null, {stroke: c.c.neon, sw: 1.5});
        c.text(x + 34, yy, it.text, {size: 13, fill: it.done ? c.c.steel : c.c.ink, weight: 500});
    });
    c.text(x + w - 14, y + h - 12, '+ AJOUTER', {size: 10, fill: c.c.steel, weight: 600, anchor: 'end', ls: 1.5});
}

// ------------------------------------------------------------------ SEC*04

// d: {rows: [{key, value, on}]} (three rows)
export function drawSecurity(c, d, x, y, w, h) {
    c.panel(x, y, w, h, {code: 'SEC*04', title: 'SÉCURITÉ'});
    d.rows.forEach((r, i) => {
        const yy = y + 78 + i * 22;
        if (r.on)
            c.rect(x + 14, yy - 9, 8, 8, c.c.ink);
        else
            c.rect(x + 14.5, yy - 8.5, 7, 7, null, {stroke: c.c.ink, sw: 1.5});
        c.text(x + 32, yy, r.key, {size: 12, fill: c.c.steel, weight: 500, ls: 1.5});
        c.text(x + w - 20, yy, r.value, {size: 13, weight: 700, anchor: 'end', ls: 1});
    });
}

// ------------------------------------------------------------------ NET*06

// d: {ssid, bars: 30 values 0..1, rates ('▲ 1.2  ▼ 14.8 MB/S'), ping ('PING 11 MS · PERTE 0 %')}
export function drawNetwork(c, d, x, y, w, h) {
    c.panel(x, y, w, h, {code: 'NET*06', title: `BLACKWALL  ·  ${d.ssid}`});
    d.bars.forEach((v, i) => {
        const bh = Math.max(2, v * 48);
        c.rect(x + 14 + i * 9, y + 136 - bh, 6, bh, i === d.bars.length - 1 ? c.c.neon : c.c.ink, {op: i > 22 ? 0.9 : 0.55});
    });
    c.text(x + w - 18, y + 96, d.rates, {size: 12, weight: 600, anchor: 'end', ls: 1});
    c.text(x + w - 18, y + 116, d.ping, {size: 10, fill: c.c.steel, weight: 500, anchor: 'end', ls: 1});
}

// ------------------------------------------------------------------ PRC*07

// d: {rows: [{name, pct, lit (0..10)}]} (three rows)
export function drawProcesses(c, d, x, y, w, h) {
    c.panel(x, y, w, h, {code: 'PRC*07', title: 'PROCESSUS'});
    d.rows.forEach((r, i) => {
        const yy = y + 78 + i * 22;
        c.text(x + 14, yy, r.name, {size: 12, weight: 500});
        c.cells(x + 120, yy - 11, 10, r.lit, {cw: 8, ch: 11, gap: 2.6});
        c.text(x + w - 18, yy, `${r.pct} %`, {size: 11, fill: c.c.steel, weight: 600, anchor: 'end'});
    });
}

// ------------------------------------------------------------------ DSK*10

// d: {pct (or null), sizes ('182 / 444 GO')}
export function drawDisk(c, d, x, y, w, h) {
    c.panel(x, y, w, h, {code: 'DSK*10', title: 'STOCKAGE  ·  /'});
    const text = d.pct === null ? '—' : String(d.pct);
    c.text(x + 14, y + 108, text, {size: 44, weight: 700});
    c.text(x + 14 + (text.length >= 3 ? 100 : text.length === 2 ? 62 : 32), y + 108, '%', {size: 18, fill: c.c.steel, weight: 600});
    c.text(x + w - 18, y + 96, d.sizes, {size: 12, weight: 600, anchor: 'end', ls: 1});
    c.cells(x + 14, y + 122, 18, d.pct === null ? 0 : Math.round(d.pct / 100 * 18), {cw: 10, ch: 12, gap: 4.4});
}

// The example values of the mock-up (docs/concept-v3/make_all.py): drawing a node
// with them must give the mock-up's own picture.
export const MOCK = {
    core: {host: 'BL4CK@NIGHTDECK', os: 'CACHYOS', shell: '51', kernel: '7.2.9-2-CACHYOS', uptime: '05:18', session: 'WAYLAND  ·  2 ÉCRANS',
        cpu: 38, ram: 62, disk: 41, gpu: 91, cores: 8, codes: [], path: ['0,1', '1,1', '2,1', '2,3', '3,3']},
    media: {title: 'AUCUNE LECTURE', position: '— : — —  /  — : — —', playing: false},
    clock: {zone: 'UTC+1', time: '20:04', seconds: ':37', date: 'LUNDI 02 NOVEMBRE 2026', dayLit: 20, week: 45, weekDay: 1},
    power: {pct: 100, state: 'SUR BATTERIE'},
    weather: {city: 'PARIS', temp: 11, kind: 'cloud', text: 'NUAGEUX', high: 15, low: 7, wind: 12},
    messages: {count: 3, last: 'SECURITY EVENT  ·  20:01'},
    reminders: {count: 3, items: [{text: 'Mise à jour du noyau', done: false}, {text: 'Sauvegarde ~/blackwall', done: false}, {text: 'Rotation des clés SSH', done: true}]},
    security: {rows: [{key: 'PARE-FEU', value: 'ACTIF', on: true}, {key: 'VPN', value: 'NL-07', on: true}, {key: 'BLOQUÉS', value: '000', on: false}]},
    network: {ssid: 'HOMEWIFI-5G', bars: [3, 4, 3, 5, 4, 6, 8, 5, 4, 7, 9, 12, 8, 6, 5, 4, 6, 10, 14, 9, 6, 5, 4, 3, 5, 7, 11, 7, 5, 6].map(v => v / 14), rates: '▲ 1.2  ▼ 14.8 MB/S', ping: 'PING 11 MS · PERTE 0 %'},
    processes: {rows: [{name: 'firefox', pct: 14, lit: 10}, {name: 'burpsuite', pct: 10, lit: 7}, {name: 'nmap', pct: 8, lit: 6}]},
    disk: {pct: 41, sizes: '182 / 444 GO'},
    calendar: {monthName: 'NOVEMBRE', year: 2026, month: 11, today: 2, daysInMonth: 30, firstDow: 7, week: 45, weekday: 'LUN', events: 0, next: 'AUCUN'},
};
