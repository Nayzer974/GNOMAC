// BREACH is an interface only (lib/breachSpec.js): the search, the decoration and, above all, the
// guarantee that nothing is wired: every sequence and action is listed, none carries a command.
import assert from 'node:assert/strict';

import {BANNER, REFUSALS, SEQUENCES, SYSTEM_ACTIONS, bufferCodes, matrixCodes, normalize, rankApps, revealAt, scoreMatch}
    from '../extension/gnomac@nayzer974.github.io/lib/breachSpec.js';

// nothing in the data is a command: only names, codes and sentences
for (const s of SEQUENCES) {
    assert.deepEqual(Object.keys(s).sort(), ['codes', 'id', 'name', 'text'], `${s.id}: a sequence is a name, codes and a sentence, nothing to run`);
    assert.ok(/non branch/i.test(s.text), `${s.id}: the sentence says it is not wired`);
    for (const c of s.codes)
        assert.match(c, /^[0-9A-F]{2}$/);
}
assert.equal(SEQUENCES.length, 4);
assert.equal(SYSTEM_ACTIONS.length, 4);
assert.ok(BANNER.includes('INTERFACE SEULE') && BANNER.includes('INDISPONIBLES'));
for (const [kind, text] of Object.entries(REFUSALS))
    assert.ok(/INDISPONIBLE|NON LU/.test(text), `${kind}: a refusal says what is not available`);

// the search
assert.equal(normalize('Éditeur de Texte'), 'editeur de texte');
const apps = [
    {id: 'org.gnome.Nautilus.desktop', name: 'Fichiers', description: 'Accéder à vos fichiers', keywords: ['nautilus', 'dossier']},
    {id: 'org.gnome.Console.desktop', name: 'Console', description: 'Un terminal', keywords: ['terminal', 'shell']},
    {id: 'firefox.desktop', name: 'Firefox', description: 'Navigateur Web', keywords: ['internet']},
    {id: 'org.gnome.TextEditor.desktop', name: 'Éditeur de texte', description: 'Modifier du texte', keywords: ['notes']},
    {id: 'btop.desktop', name: 'btop++', description: 'Moniteur de ressources', keywords: []},
];
assert.equal(scoreMatch('', apps[0]), 1, 'an empty query keeps everything');
assert.equal(scoreMatch('fichiers', apps[0]), 100);
assert.equal(scoreMatch('fic', apps[0]), 80);
assert.equal(scoreMatch('texte', apps[3]), 60, 'a word of the name');
assert.equal(scoreMatch('diteu', apps[3]), 40, 'inside the name, accents ignored');
assert.equal(scoreMatch('dossier', apps[0]), 20, 'a keyword');
assert.equal(scoreMatch('zzz', apps[0]), 0);
assert.deepEqual(rankApps(apps, 'ter').map(a => a.name), ['Console', 'Firefox'], '"ter" is in the keywords "terminal" (Console) and "internet" (Firefox)');
assert.deepEqual(rankApps(apps, 'terminal').map(a => a.name), ['Console'], 'a full keyword finds only its application');
assert.deepEqual(rankApps(apps, 'edit').map(a => a.name), ['Éditeur de texte']);
assert.deepEqual(rankApps(apps, '', 3).map(a => a.name), ['Fichiers', 'Console', 'Firefox'], 'no query: the given order (most used first)');
assert.deepEqual(rankApps(apps, 'qqq'), []);
assert.equal(rankApps(apps, '', 2).length, 2);

// the decoration is stable for a seed and changes with it
const m = matrixCodes('console');
assert.equal(m.length, 8);
assert.ok(m.every(row => row.length === 6));
assert.deepEqual(m, matrixCodes('console'));
assert.notDeepEqual(m, matrixCodes('firefox'));
assert.equal(bufferCodes('console').length, 3);

// the reveal staggers the blocks: the first one starts at once, the last one ends with the reveal
assert.equal(revealAt(0, 0, 6), 0);
assert.ok(revealAt(0.2, 0, 6) > 0);
assert.equal(revealAt(0.2, 5, 6), 0);
assert.equal(revealAt(1, 5, 6), 1);
assert.equal(revealAt(0.5, 0, 6), 0.9090909090909091);
console.log('all breach spec checks passed');

// ICE TRACE: the cells, the selected cell and the two bands are ONE geometry
import {GRID, cellBox, cellText, gridBody, selectionBands} from '../extension/gnomac@nayzer974.github.io/lib/breachSpec.js';
{
    const {box, column, row} = selectionBands();
    const body = gridBody();
    const centre = r => ({x: r.x + r.w / 2, y: r.y + r.h / 2});
    assert.equal(centre(column).x, centre(box).x, 'the column band is centred on the selected cell');
    assert.equal(column.w, box.w, 'and is as wide as its box');
    assert.equal(centre(row).y, centre(box).y, 'the row band is centred on the selected cell');
    assert.equal(row.x, body.x + 1);
    assert.equal(row.w, body.w - 2, 'the row band spans the body');
    assert.equal(column.y, body.y + 1);
    assert.equal(column.h, body.h - 2, 'the column band spans the body');
    // the text of the selected cell is centred in its box
    const t = cellText(GRID.selected.row, GRID.selected.col);
    assert.equal(t.x, centre(box).x, 'the text of the selected cell is centred on its box');
    // every cell (and so the bands) is inside the body, on a regular grid
    for (let r = 0; r < GRID.rows; r++) {
        for (let c = 0; c < GRID.cols; c++) {
            const b = cellBox(r, c);
            assert.ok(b.x >= body.x && b.x + b.w <= body.x + body.w, `cell ${r},${c} is inside the body horizontally`);
            assert.ok(b.y >= body.y && b.y + b.h <= body.y + body.h, `cell ${r},${c} is inside the body vertically`);
            if (c > 0)
                assert.equal(b.x - cellBox(r, c - 1).x, GRID.stepX, 'regular columns');
            if (r > 0)
                assert.equal(b.y - cellBox(r - 1, c).y, GRID.stepY, 'regular rows');
        }
    }
    assert.ok(row.y >= body.y && row.y + row.h <= body.y + body.h, 'the row band stays in the body');
    assert.deepEqual(GRID.selected, {row: 1, col: 3}, 'the selection of the mock-up (row 2, column 4)');
    assert.equal(box.x, 900, 'the geometry of the mock-up is kept (cell box x)');
    assert.equal(box.y, 308, 'the geometry of the mock-up is kept (cell box y)');
}
console.log('ICE TRACE alignment checks passed');
