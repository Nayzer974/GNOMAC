// SYSTEM CONTROL (modules/systemControl.js): what the panel shows and how a state becomes text and
// cells, in the mock-up's words (docs/concept-v3 02-control-center). The state of each control is
// read from the system by lib/systemControl.js; here are only the labels and the arithmetic.
//
// Pure: no gi:// import, so that node can test it (tools/test-control-spec.mjs).

export const TILES = [
    {id: 'wifi', title: 'WI-FI'},
    {id: 'bluetooth', title: 'BLUETOOTH'},
    {id: 'vpn', title: 'VPN'},
    {id: 'dnd', title: 'NE PAS DÉRANGER'},
    {id: 'night', title: 'MODE NUIT'},
    {id: 'saver', title: 'ÉCONOMIE'},
];

export const SLIDERS = [
    {id: 'volume', label: 'VOLUME'},
    {id: 'brightness', label: 'LUMINOSITÉ'},
    {id: 'mic', label: 'MICRO'},
];

export const PROFILES = [['corporate', 'CORPORATE'], ['netrunner', 'NETRUNNER'], ['security', 'SECURITY']];

export const POWER_PROFILES = {'power-saver': 'ÉCONOMIE', balanced: 'ÉQUILIBRÉ', performance: 'PERFORMANCE'};

export const ACTIONS = [
    {id: 'lock', label: 'VERROUILLER', confirm: false},
    {id: 'suspend', label: 'SUSPENDRE', confirm: true},
    {id: 'poweroff', label: 'ÉTEINDRE', confirm: true},
];

// 22 -> '22:00', 6.5 -> '06:30'
export function formatHour(hours) {
    const total = Math.round((((Number(hours) % 24) + 24) % 24) * 60);
    return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

// A state is {available, on, detail?}: the second line of a tile and the ON / OFF word.
export function tileTexts(id, st) {
    if (!st || !st.available)
        return {sub: 'INDISPONIBLE', word: '—'};
    const word = st.on ? 'ON' : 'OFF';
    const detail = String(st.detail ?? '').toUpperCase();
    const defaults = {
        wifi: st.on ? 'CONNECTÉ' : 'COUPÉ',
        bluetooth: st.on ? 'ACTIF' : 'HORS LIGNE',
        vpn: st.on ? 'ACTIF' : 'AUCUN ACTIF',
        dnd: st.on ? 'ACTIF' : 'INACTIF',
        night: st.on ? 'ACTIF' : 'DÉSACTIVÉ',
        saver: st.on ? 'ACTIVÉE' : 'DÉSACTIVÉE',
    };
    return {sub: detail || defaults[id] || '', word};
}

// The row of 12 small cells under a tile: all lit when the control is on.
export const tileCells = st => (st?.available && st.on ? 12 : 0);

// A value 0..1 -> the number of lit cells of a gauge of `n` cells.
export const litCells = (value, n) => Math.max(0, Math.min(n, Math.round(Number(value) * n)));

// The position of a click (x) on a gauge that starts at `x0` and is `width` wide -> a value 0..1 on the grid of cells.
export function valueFromX(x, x0, width, n) {
    const raw = Math.max(0, Math.min(1, (x - x0) / width));
    return Math.round(raw * n) / n;
}

// '72 %'
export const percentText = value => `${Math.round(Math.max(0, Math.min(1, Number(value))) * 100)} %`;

// The next / previous of a list of values, wrapping; a value that is not in the list goes to the first / last.
export function stepList(list, current, direction) {
    const i = list.indexOf(current);
    if (i < 0)
        return list[direction > 0 ? 0 : list.length - 1];
    return list[(i + direction + list.length) % list.length];
}

// '03 NON LUES  ·  DERNIÈRE 20:01'
export function unreadText(count, lastTime) {
    const n = String(Math.min(99, count)).padStart(2, '0');
    return count > 0 ? `${n} NON LUES${lastTime ? `  ·  DERNIÈRE ${lastTime}` : ''}` : 'AUCUNE NON LUE';
}
