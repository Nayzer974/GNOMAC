// BREACH (modules/breach.js), INTERFACE ONLY: what the panel shows and how a query finds an
// application. Nothing here (or anywhere in BREACH) starts a program, scans, connects or changes the
// machine: the sequences and the system actions are listed as UNAVAILABLE, on purpose, and the panel
// says so. The applications found are the installed ones (read only); ICE TRACE (the code grid) and
// the buffer are decoration (they say so).
//
// Pure: no gi:// import, so that node can test it (tools/test-breach-spec.mjs).

import {hexMatrix} from './sysinfo.js';

// The four sequences of the mock-up: a name, the codes of the buffer it would ask for, a plain line.
// Every one of them is unavailable: they are not wired to anything.
export const SEQUENCES = [
    {id: 'ping-sweep', name: 'PING SWEEP', codes: ['BD', '55', '1C'], text: 'Balayage d’hôtes d’un réseau autorisé : non branché.'},
    {id: 'port-scan', name: 'PORT SCAN', codes: ['1C', '1C'], text: 'Analyse des ports d’une cible autorisée : non branchée.'},
    {id: 'proxy-chain', name: 'PROXY CHAIN', codes: ['E9', '7A', 'FF'], text: 'Chaîne de proxys du profil : non branchée.'},
    {id: 'wipe-logs', name: 'WIPE LOGS', codes: ['55', 'BD', 'FF', '1C'], text: 'Journaux de la session : non branché.'},
];

// The four buttons of the system actions: all unavailable here (the real ones live in SYSTEM CONTROL).
export const SYSTEM_ACTIONS = ['VERROUILLER', 'ÉCRANS…', 'THÈME : ON / OFF', 'MODE KILL'];

export const BANNER = 'INTERFACE SEULE  ·  AUCUN SCAN, AUCUNE CONNEXION, AUCUN OUTIL, AUCUNE COMMANDE  ·  TOUTES LES ACTIONS SONT INDISPONIBLES';

// What the panel answers when something that would act is pressed.
export const REFUSALS = {
    launch: 'LANCEMENT INDISPONIBLE  ·  INTERFACE SEULE',
    sequence: 'SÉQUENCE INDISPONIBLE  ·  NON BRANCHÉE  ·  AUCUNE ACTION EXÉCUTÉE',
    action: 'ACTION INDISPONIBLE  ·  INTERFACE SEULE  ·  VOIR SYSTEM CONTROL',
    clipboard: 'PRESSE-PAPIERS NON LU  ·  IL PEUT CONTENIR DES SECRETS',
};

// lower case, no accents: 'Éditeur' -> 'editeur'
export const normalize = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// How well `query` matches an application {name, description, keywords}: 0 = not at all, higher = better.
export function scoreMatch(query, app) {
    const q = normalize(query).trim();
    if (!q)
        return 1;
    const name = normalize(app.name);
    const words = name.split(/[\s\-_.]+/);
    if (name === q)
        return 100;
    if (name.startsWith(q))
        return 80;
    if (words.some(w => w.startsWith(q)))
        return 60;
    if (name.includes(q))
        return 40;
    const rest = normalize(`${app.description ?? ''} ${(app.keywords ?? []).join(' ')} ${app.id ?? ''}`);
    return rest.includes(q) ? 20 : 0;
}

// The best `limit` applications for a query; an empty query keeps the given order (the most used first).
export function rankApps(apps, query, limit = 5) {
    const scored = apps.map((app, i) => ({app, i, score: scoreMatch(query, app)})).filter(x => x.score > 0);
    if (normalize(query).trim())
        scored.sort((a, b) => b.score - a.score || a.app.name.length - b.app.name.length || a.i - b.i);
    return scored.slice(0, limit).map(x => x.app);
}

// The decoration that follows the selected result: the codes of the matrix (rows x columns) and of the buffer.
export const matrixCodes = (seed, rows = 8, cols = 6) => {
    const flat = hexMatrix(seed || 'breach', rows * cols);
    return Array.from({length: rows}, (_, r) => flat.slice(r * cols, (r + 1) * cols));
};
export const bufferCodes = (seed, filled = 3) => hexMatrix(`${seed || 'breach'}:buffer`, filled);

// The amount of reveal of block `index` (of `count`) when the whole reveal is at `t` (0..1): a stagger.
export function revealAt(t, index, count) {
    const span = 0.55;
    const start = count > 1 ? (index / (count - 1)) * (1 - span) : 0;
    return Math.max(0, Math.min(1, (t - start) / span));
}

// ------------------------------------------------------------------ the ICE TRACE grid (geometry, mock pixels)
// ONE definition: the cells, the selected cell, the column band and the row band all come from these
// numbers, so that the bands belong to the grid (tools/test-breach-spec.mjs checks the alignment).
export const GRID = {
    x: 620, y: 176, w: 560, head: 40, body: 520,
    rows: 8, cols: 6,
    firstX: 62, stepX: 82, firstY: 104, stepY: 56,      // the text anchor of the cell (row 0, column 0), and the steps
    textDx: 6,                                          // the text is centred this far from that anchor
    boxW: 68, boxH: 42, boxDx: -28, boxDy: -28,        // the lit box of a cell, from the anchor
    bandPad: 4,                                         // the row band is this much taller than the box, above and below
    selected: {row: 1, col: 3},
    path: [[1, 0], [1, 3], [4, 3], [4, 1]],
};

// The box of a cell {x, y, w, h}: where its highlight is drawn.
export function cellBox(row, col, g = GRID) {
    return {x: g.x + g.firstX + col * g.stepX + g.boxDx, y: g.y + g.firstY + row * g.stepY + g.boxDy, w: g.boxW, h: g.boxH};
}

// Where the text of a cell is centred (x) and its baseline (y).
export function cellText(row, col, g = GRID) {
    return {x: g.x + g.firstX + col * g.stepX + g.textDx, y: g.y + g.firstY + row * g.stepY};
}

// The body of the grid (under the title strip).
export const gridBody = (g = GRID) => ({x: g.x, y: g.y + g.head, w: g.w, h: g.body});

// The two translucent bands of the selected cell: the column (full height of the body) and the row (full width).
export function selectionBands(g = GRID) {
    const box = cellBox(g.selected.row, g.selected.col, g);
    const body = gridBody(g);
    return {
        box,
        column: {x: box.x, y: body.y + 1, w: box.w, h: body.h - 2},
        row: {x: body.x + 1, y: box.y - g.bandPad, w: body.w - 2, h: box.h + 2 * g.bandPad},
    };
}
