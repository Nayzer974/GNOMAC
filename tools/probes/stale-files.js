// Files replaced under a running shell (docs/PLAN-AMELIORATIONS.md, 2): a deploy copies a new extension over the one this shell loaded; the code in
// memory is the old one and the settings it reads are the new ones. A rebuild then fails half way (the menu bar went missing). GNOMAC must notice
// that the files changed since it was loaded, keep what runs as it is, and say "log out and back in" instead of rebuilding.
//   SMOKE_DRIVER=tools/probes/stale-files.js tools/smoke-test.sh 120
import Gio from 'gi://Gio';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {log, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `stale-files: ${label} ok` : `FAIL stale-files: ${label} ${detail}`);

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(14000);
        Main.overview.hide();
        const own = extension.getSettings();
        const spotlight = own.get_boolean('enable-spotlight');

        // 1. nothing changed on disk: a setting change rebuilds, as always
        const before = extension._modules.slice();
        own.set_boolean('enable-spotlight', !spotlight);
        await wait(2500);
        ok('files unchanged: a setting change rebuilds the modules', extension._modules.some((m, i) => m !== before[i]) || extension._modules.length !== before.length);
        ok('and nobody is told to log out', !extension._staleNotified);

        // 2. a deploy replaces the files: the compiled schema is newer than what was loaded
        const file = Gio.File.new_for_path(`${extension.path}/schemas/gschemas.compiled`);
        file.set_attribute_uint64('time::modified', Math.floor(Date.now() / 1000) + 3600, Gio.FileQueryInfoFlags.NONE, null);
        const built = extension._modules.slice();
        own.set_boolean('enable-spotlight', spotlight);
        await wait(2500);
        ok('files replaced: nothing is rebuilt (what runs is kept)', extension._modules.length === built.length && extension._modules.every((m, i) => m === built[i]));
        ok('the owner is told to log out and back in', extension._staleNotified === true);
        ok('the menu bar is still there', !!Main.panel.statusArea['gnomac-system']);
    } catch (e) {
        log(`FAIL stale-files: ${e}\n${e.stack}`);
    }
    log('done');
}
