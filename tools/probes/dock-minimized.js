// Minimised windows in the dock (modules/dock.js, setting dock-minimized): a window that is minimised gets a thumbnail
// that really shows it, a click brings it back, the menu closes it; nothing of the sort while the setting is off.
//   SMOKE_DRIVER=tools/probes/dock-minimized.js tools/smoke-test.sh 200
import Clutter from 'gi://Clutter';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {findModule, log, normalWindows, shot, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `dock-minimized: ${label} ok` : `FAIL dock-minimized: ${label} ${detail}`);

const CLIENT = `
import Gtk from 'gi://Gtk?version=4.0';
import Gdk from 'gi://Gdk?version=4.0';
const app = new Gtk.Application({application_id: 'org.gnomac.Thumb'});
app.connect('activate', () => {
    const provider = new Gtk.CssProvider();
    provider.load_from_string('window.probe { background: #ff0000; border-radius: 0; box-shadow: none; }');
    Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), provider, 800);
    const window = new Gtk.ApplicationWindow({application: app, decorated: false, default_width: 500, default_height: 320, title: 'org.gnomac.Thumb'});
    window.add_css_class('probe');
    window.present();
});
app.run([]);
`;

async function capture() {
    const [file, io] = Gio.File.new_tmp('gnomac-dm-XXXXXX.png');
    const out = io.get_output_stream();
    await new Shell.Screenshot().screenshot(false, out);
    out.close(null);
    const pixbuf = GdkPixbuf.Pixbuf.new_from_file(file.get_path());
    file.delete(null);
    const data = pixbuf.get_pixels();
    return (x, y) => {
        const i = Math.round(y) * pixbuf.get_rowstride() + Math.round(x) * pixbuf.get_n_channels();
        return [data[i], data[i + 1], data[i + 2]];
    };
}

export async function run(extension) {
    let client = null;
    try {
        const settings = extension.getSettings();
        const keys = settings.list_keys();
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(8000);
        Main.overview.hide();
        const dir = GLib.get_user_data_dir();
        const script = GLib.build_filenamev([dir, 'thumb.js']);
        GLib.file_set_contents(script, CLIENT);
        client = Gio.Subprocess.new(['gjs', '-m', script], Gio.SubprocessFlags.NONE);
        let window = null;
        for (let i = 0; i < 80 && !window; i++) {
            await wait(250);
            window = normalWindows().find(w => w.get_title() === 'org.gnomac.Thumb' && w.get_frame_rect().width > 100);
        }
        ok('a window to minimise', !!window);
        await wait(1500);
        const dock = () => findModule(extension, 'Dock');
        const thumbnails = () => dock()._items.filter(i => i.kind === 'window');

        window.minimize();
        await wait(2500);
        ok('without the setting a minimised window has no thumbnail', thumbnails().length === 0, `${thumbnails().length}`);

        if (!keys.includes('dock-minimized'))
            log('FAIL dock-minimized: there is no setting dock-minimized');
        else
            settings.set_boolean('dock-minimized', true);
        await wait(4500);
        ok('with it the window has one', thumbnails().length === 1, `${thumbnails().length}`);
        const item = thumbnails()[0];
        const [x, y] = item.icon.get_transformed_position();
        const [w, h] = item.icon.get_transformed_size();
        await shot('dock-minimized');
        const read = await capture();
        const red = ([r, g, b]) => r > 180 && g < 70 && b < 70;
        ok('the thumbnail shows the window (it is red)', red(read(x + w * 0.25, y + h * 0.3)), JSON.stringify(read(x + w * 0.25, y + h * 0.3)));
        ok('with the icon of its application beside', thumbnails()[0].icon.get_n_children() === 2, `${item.icon.get_n_children()}`);
        ok('and it is named after the window', item.name === 'org.gnomac.Thumb', item.name);
        ok('after the running applications and before the Applications button',
            dock()._items.indexOf(item) < dock()._items.findIndex(i => i.kind === 'apps') &&
            dock()._items.slice(0, dock()._items.indexOf(item)).some(i => i.app), `${dock()._items.map(i => i.kind).join(',')}`);

        // the menu closes it, a click brings it back
        dock().openMenu(item);
        await wait(800);
        ok('a menu with two entries', item.menu && item.menu._getMenuItems().length === 2, `${item.menu?._getMenuItems().length}`);
        item.menu.close();
        await wait(500);
        item._onRelease({get_button: () => Clutter.BUTTON_PRIMARY});
        await wait(2500);
        ok('a click brings the window back', !window.minimized && thumbnails().length === 0, `${window.minimized} ${thumbnails().length}`);

        window.minimize();
        await wait(2500);
        ok('minimised again it comes back to the dock', thumbnails().length === 1);
        thumbnails()[0].menu ?? dock().openMenu(thumbnails()[0]);
        dock().openMenu(thumbnails()[0]);
        await wait(600);
        thumbnails()[0].menu._getMenuItems()[1].activate(Clutter.get_current_event());
        await wait(3500);
        ok('Close closes the window, and its thumbnail goes', normalWindows().every(v => v.get_title() !== 'org.gnomac.Thumb') && thumbnails().length === 0,
            `${normalWindows().length} windows, ${thumbnails().length} thumbnails`);
    } catch (e) {
        log(`FAIL dock-minimized: ${e.message}\n${e.stack}`);
    }
    client?.force_exit();
    log('done');
}
