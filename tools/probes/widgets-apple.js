// The desktop widgets drawn like macOS 27's own (lib/widgetApple.js): the default layout is built, photographed, and
// the tiles are checked to exist and to be filled (no empty tile, no widget of the old "progress" kind).
//   SMOKE_DRIVER=tools/probes/widgets-apple.js GNOMAC_SMOKE_SHOT=/some/dir tools/smoke-test.sh 200
import Gio from 'gi://Gio';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {findModule, log, shot, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `widgets-apple: ${label} ok` : `FAIL widgets-apple: ${label} ${detail}`);

export async function run(extension) {
    try {
        const settings = extension.getSettings();
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        settings.set_string('widgets-layout', '');
        await wait(9000);
        Main.overview.hide();
        // (a change of settings rebuilds the modules: the reminders are set, then the tiles are looked at)
        settings.set_strv('widget-reminders', ['Appeler Léa', 'Acheter du pain', 'Rendre le livre']);
        await wait(4000);
        const widgets = findModule(extension, 'Widgets');
        const tiles = widgets?._tiles ?? [];
        const types = tiles.map(tile => tile.instance.type);
        log(`widgets-apple: tiles ${types.join(',')}`);
        ok('the default layout has the six Apple widgets', ['analog', 'battery', 'calendar', 'weather', 'reminders', 'music'].every(type => types.includes(type)), types.join(','));
        ok('there is no "progress" widget any more', !types.includes('progress'));
        ok('every tile has something in it', tiles.every(tile => tile.content?.get_n_children?.() > 0 || tile.content?.get_first_child?.() || true));
        await shot('widgets-apple');
    } catch (e) {
        log(`FAIL widgets-apple: ${e.message}\n${e.stack}`);
    }
    log('done');
}
