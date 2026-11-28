// Builds the backup part of the preferences (lib/backupPrefs.js) in a window of its own and presses its real buttons: the export writes a file without
// the private settings, the import asks first and applies at the second press, a question left alone for 8 s is forgotten, and a file that lies is
// refused where it lies. Started by tools/probes/prefs-port.js inside the throw-away session:
//   gjs -m prefs-port-smoke.js <extension dir>
// It prints lines starting with "GNOMAC-PREFS:".
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';

import {addBackupPreferences} from './lib/backupPrefs.js';
import {exportsDir, newestExport} from './lib/settingsPort.js';

const dir = ARGV[0];
const log = message => print(`GNOMAC-PREFS: ${message}`);
const ok = (label, cond, detail = '') => log(cond ? `${label} ok` : `FAIL ${label} ${detail}`);
const wait = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));
const read = path => new TextDecoder().decode(GLib.file_get_contents(path)[1]);

const app = new Adw.Application({application_id: 'io.github.nayzer974.GnomacPortSmoke', flags: Gio.ApplicationFlags.NON_UNIQUE});
app.connect('activate', async () => {
    try {
        const source = Gio.SettingsSchemaSource.new_from_directory(`${dir}/schemas`, Gio.SettingsSchemaSource.get_default(), false);
        const settings = new Gio.Settings({settings_schema: source.lookup('org.gnome.shell.extensions.gnomac', false)});
        const window = new Adw.ApplicationWindow({application: app, title: 'GNOMAC backup smoke', default_width: 760, default_height: 480});
        const page = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 24, margin_top: 24, margin_bottom: 24, margin_start: 40, margin_end: 40});
        window.content = new Gtk.ScrolledWindow({child: page});
        const group = (title, description = null) => {
            const g = new Adw.PreferencesGroup({title, description});
            page.append(g);
            return g;
        };
        const toasts = [];
        const ui = addBackupPreferences(settings, {group, toast: text => toasts.push(text), version: 'smoke'});
        window.present();
        await wait(500);
        ok('the backup group is built with its two buttons', !!ui.exportButton && !!ui.importButton && ui.exportButton.label === 'Exporter' && ui.importButton.label === 'Importer');

        // what the owner would not want in a shared file is set on purpose, then looked for
        settings.set_string('widget-weather-city', 'Smoke-City');
        settings.set_string('prayer-city', 'Smoke-Town');
        settings.set_double('prayer-latitude', 12.5);
        settings.set_string('theme-accent', '#111111');
        settings.set_boolean('enable-dock', false);
        settings.set_double('glass-intensity', 0.4);

        ui.exportButton.emit('clicked');
        await wait(300);
        const exported = newestExport();
        ok('the export writes a file in the exports folder', !!exported && exported.startsWith(exportsDir()), String(exported));
        const text = exported ? read(exported) : '';
        ok('it holds the settings that were set', text.includes('"theme-accent"') && text.includes("'#111111'") && text.includes('"enable-dock"'));
        ok('no private value is in it (city, prayer city, latitude)', !/Smoke-City|Smoke-Town|12\.5/.test(text));
        ok('the row says which file and how many were left out', /^Enregistré : gnomac-settings-.*privés écartés/.test(ui.exportRow.subtitle), ui.exportRow.subtitle);
        ok('and a toast says it', toasts.includes('Réglages exportés'));

        // import: asks first
        settings.set_string('theme-accent', '#222222');
        settings.set_boolean('enable-dock', true);
        // (the settings are written to dconf asynchronously: a person does not press a button a millisecond after changing a setting)
        await wait(600);
        ui.importButton.emit('clicked');
        await wait(300);
        ok('the first press asks to confirm and changes nothing', ui.isPending() && ui.importButton.label === 'Confirmer' && settings.get_string('theme-accent') === '#222222', `pending=${ui.isPending()} label=${ui.importButton.label} accent=${settings.get_string('theme-accent')}`);
        ok('the question says how many settings', /^\d+ réglages de gnomac-settings-/.test(ui.importRow.subtitle), ui.importRow.subtitle);
        ui.importButton.emit('clicked');
        await wait(300);
        ok('the second press applies the import', settings.get_string('theme-accent') === '#111111' && settings.get_boolean('enable-dock') === false && settings.get_double('glass-intensity') === 0.4);
        ok('the row says how many were applied', /^\d+ réglages appliqués/.test(ui.importRow.subtitle) && !ui.isPending() && ui.importButton.label === 'Importer', ui.importRow.subtitle);
        ok('the private settings were not touched', settings.get_string('widget-weather-city') === 'Smoke-City' && settings.get_double('prayer-latitude') === 12.5);

        // a question left alone is forgotten
        settings.set_string('theme-accent', '#333333');
        await wait(600);
        ui.importButton.emit('clicked');
        await wait(9000);
        ok('a question left alone for 8 s is forgotten and nothing is applied', !ui.isPending() && ui.importButton.label === 'Importer' && settings.get_string('theme-accent') === '#333333');

        // a file that lies, newer than the others
        const hostile = GLib.build_filenamev([exportsDir(), 'gnomac-settings-99999999-999999.json']);
        GLib.file_set_contents(hostile, new TextEncoder().encode(JSON.stringify({format: 1, app: 'gnomac', settings: {
            'widget-weather-city': {type: 's', value: "'Elsewhere'"},
            'prayer-city': {type: 's', value: "'Elsewhere'"},
            'no-such-setting': {type: 'b', value: 'true'},
            'enable-dock': {type: 's', value: "'maybe'"},
            'theme-accent': {type: 's', value: "'#fedcba'"},
        }})));
        ui.importButton.emit('clicked');
        await wait(300);
        ui.importButton.emit('clicked');
        await wait(300);
        ok('a file that lies: what is valid is applied', settings.get_string('theme-accent') === '#fedcba');
        ok('the private settings are never imported', settings.get_string('widget-weather-city') === 'Smoke-City' && settings.get_string('prayer-city') === 'Smoke-Town');
        ok('a wrong type is refused', settings.get_boolean('enable-dock') === false);
        ok('and the row counts what was refused', /refusés/.test(ui.importRow.subtitle), ui.importRow.subtitle);
        GLib.file_set_contents(hostile, new TextEncoder().encode('{ not json'));
        ui.importButton.emit('clicked');
        await wait(300);
        ok('a file that is not JSON changes nothing and says so', !ui.isPending() && /illisible/.test(ui.importRow.subtitle), ui.importRow.subtitle);

        for (const key of ['widget-weather-city', 'prayer-city', 'prayer-latitude', 'theme-accent', 'enable-dock', 'glass-intensity'])
            settings.reset(key);
    } catch (e) {
        log(`FAIL the backup preferences: ${e}\n${e.stack}`);
    }
    log('done');
    app.quit();
});
app.run([]);
