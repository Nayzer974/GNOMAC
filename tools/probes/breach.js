// BREACH (modules/breach.js) is an interface only: this probe checks the interface AND, above all, that
// nothing is ever started. It types, navigates, clicks every kind of control, and compares the child
// processes of the shell and the windows before and after.
//   SMOKE_MONITORS=1920x1080 SMOKE_THEME_DIR=<theme> GNOMAC_SMOKE_SHOT=<dir> \
//   SMOKE_DRIVER=tools/probes/breach.js tools/smoke-test.sh 300
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {SEQUENCES} from './lib/breachSpec.js';
import {keyboard, log, modalState, normalWindows, pointer, shot, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `breach: ${label} ok` : `FAIL breach: ${label} ${detail}`);

const decoder = new TextDecoder();
// A file of /proc, read inside the shell (the watcher must not start processes itself: they would be counted).
const procFile = path => {
    try {
        return decoder.decode(GLib.file_get_contents(path)[1]);
    } catch {
        return '';
    }
};
// The children of the shell, from the kernel's own list (no pgrep).
const children = async pid => procFile(`/proc/${pid}/task/${pid}/children`).split(/\s+/).filter(Boolean).sort();
const read = async path => procFile(path).replace(/\0/g, ' ').trim();

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(13000);
        Main.overview.hide();
        await wait(1200);
        const kb = keyboard();
        const ptr = pointer();
        const now = () => extension.breach;
        const pid = Number(procFile('/proc/self/stat').split(' ')[0]);
        // A WATCHER: every new child of the shell is written down with its name and command line, polled every
        // 80 ms (short-lived processes are caught). First a CONTROL of 20 s with BREACH closed, then the same
        // watch while BREACH is used: what BREACH starts is what appears in the second list and not in the first.
        const known = new Set(await children(pid));
        const record = new Map();
        const watch = async ms => {
            const found = [];
            const end = GLib.get_monotonic_time() + ms * 1000;
            while (GLib.get_monotonic_time() < end) {
                for (const p of await children(pid)) {
                    if (known.has(p))
                        continue;
                    known.add(p);
                    const line = await read(`/proc/${p}/cmdline`);
                    const comm = await read(`/proc/${p}/comm`);
                    found.push(`${comm || '?'}: ${line || '(gone before it could be read)'}`.slice(0, 160));
                    record.set(p, line || comm);
                }
                await wait(80);
            }
            return found;
        };
        const control = await watch(20000);
        log(`  CONTROL, 20 s with BREACH closed: new children ${JSON.stringify(control)}`);
        const idle = await children(pid);
        const windows = normalWindows().length;

        let watching = true;
        const during = [];
        const watcher = (async () => {
            while (watching) {
                during.push(...await watch(300));
            }
        })();
        const watchRest = async () => {
            watching = false;
            await watcher;
            return during;
        };
        await kb.press([Clutter.KEY_Super_L], Clutter.KEY_b);
        await wait(250);
        await shot('17-breach-reveal');
        await wait(1600);
        ok('Super+B opens it', !!now()?._root);
        ok('it holds the keyboard (one grab)', Main.modalCount === 1, JSON.stringify(modalState()));
        ok('the reveal is over', now()._reveal === 1);
        const names = now()._results.map(r => r.name);
        log(`  applications shown (most used first): ${JSON.stringify(names)}`);
        ok('it lists installed applications', names.length > 0);
        await shot('17-breach-open');

        // after the reveal almost nothing repaints (the cursor blinks twice a second)
        let paints = 0;
        const id = now()._area.connect('repaint', () => paints++);
        await wait(3000);
        now()._area.disconnect(id);
        ok(`at rest the drawing repaints only for the cursor (${paints} paints in 3 s)`, paints <= 8, `${paints}`);

        // typing filters the real applications
        await kb.press([], Clutter.KEY_c);
        await kb.press([], Clutter.KEY_o);
        await kb.press([], Clutter.KEY_n);
        await wait(500);
        ok('typing fills the query', now()._query === 'con', now()._query);
        log(`  results for "con": ${JSON.stringify(now()._results.map(r => r.name))}`);
        ok('the results match the query', now()._results.every(r => `${r.name} ${r.description} ${r.keywords.join(' ')} ${r.id}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes('con')));
        await shot('17-breach-query');
        await kb.press([Clutter.KEY_Control_L], Clutter.KEY_u);
        await wait(300);
        ok('Ctrl+U clears the query', now()._query === '');
        await kb.press([], Clutter.KEY_x);
        await kb.press([], Clutter.KEY_BackSpace);
        await wait(300);
        ok('Backspace deletes a letter', now()._query === '');

        // navigation
        const first = now()._sel[0];
        await kb.press([], Clutter.KEY_Down);
        await wait(300);
        ok('Down moves the selection', now()._sel[0] !== first || now()._results.length === 1);

        // everything that would act answers with a refusal, and acts on nothing
        await kb.press([], Clutter.KEY_Return);
        await wait(300);
        ok('Enter on an application: launching is unavailable', /INDISPONIBLE/.test(now()._status), now()._status);
        await kb.press([], Clutter.KEY_Tab);
        await kb.press([], Clutter.KEY_Return);
        await wait(300);
        ok('Enter on a sequence: it is unavailable and nothing runs', /SÉQUENCE INDISPONIBLE/.test(now()._status) && /AUCUNE ACTION EXÉCUTÉE/.test(now()._status), now()._status);
        await shot('17-breach-sequence');
        await kb.press([], Clutter.KEY_Tab);
        await kb.press([], Clutter.KEY_Return);
        await wait(300);
        ok('Enter on a system action: it is unavailable', /ACTION INDISPONIBLE/.test(now()._status), now()._status);

        const center = hit => {
            const m = now()._monitor;
            return [m.x + now()._ox + (hit.x + hit.w / 2) * now()._k, m.y + now()._oy + (hit.y + hit.h / 2) * now()._k];
        };
        for (const [type, expect] of [['result', /LANCEMENT INDISPONIBLE/], ['sequence', /SÉQUENCE INDISPONIBLE/], ['action', /ACTION INDISPONIBLE/],
            ['recent', /LANCEMENT INDISPONIBLE/], ['clipboard', /NON LU/]]) {
            const hit = now()._hits.find(h => h.type === type);
            if (!hit) {
                log(`breach: (no ${type} box in this session)`);
                continue;
            }
            now()._status = '';
            const [x, y] = center(hit);
            await ptr.moveTo(x, y);
            await ptr.click();
            await wait(400);
            ok(`a click on a ${type} is refused`, expect.test(now()._status), now()._status);
        }
        ok('there are four sequences, all listed', SEQUENCES.length === 4 && now()._hits.filter(h => h.type === 'sequence').length === 4);

        // nothing was started
        await wait(1500);
        const used = await watchRest();
        log(`  new children while BREACH was used: ${JSON.stringify(used)}`);
        // Anything that also shows up WITHOUT BREACH (the control) is GNOME's or GNOMAC's own, not BREACH's.
        const base = control.map(x => x.split(':')[0]);
        const SAMPLER = /^(nmcli|ping|systemctl)/;
        const foreign = used.filter(x => !base.includes(x.split(':')[0]) && !SAMPLER.test(x));
        ok('no process was started by BREACH (what appears is also seen with BREACH closed, or is GNOMAC\'s own reading)', foreign.length === 0, JSON.stringify(foreign));
        ok('no window was opened', normalWindows().length === windows, `${windows} -> ${normalWindows().length}`);

        await kb.press([], Clutter.KEY_Escape);
        await wait(600);
        ok('Esc closes it', now()._root === null);
        ok('no grab is left', Main.modalCount === 0, JSON.stringify(modalState()));
        await kb.press([Clutter.KEY_Super_L], Clutter.KEY_b);
        await wait(1200);
        ok('it opens again', !!now()._root);
        await kb.press([Clutter.KEY_Super_L], Clutter.KEY_b);
        await wait(800);
        ok('the same shortcut closes it', now()._root === null && Main.modalCount === 0, JSON.stringify(modalState()));
    } catch (e) {
        log(`FAIL breach: ${e}\n${e.stack ?? ''}`);
    }
    log('done');
}
