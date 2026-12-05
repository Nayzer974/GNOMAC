// Rounded window corners (modules/windowCorners.js) on a real window with square corners (an undecorated red GTK window
// of its own): the corners are cut, the middle is not; maximised it is square again; off, it is square.
//   SMOKE_DRIVER=tools/probes/window-corners.js tools/smoke-test.sh 200
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {log, normalWindows, shot, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `window-corners: ${label} ok` : `FAIL window-corners: ${label} ${detail}`);

const CLIENT = `
import Gtk from 'gi://Gtk?version=4.0';
import Gdk from 'gi://Gdk?version=4.0';
import GLib from 'gi://GLib';
Gtk.init();
const css = new Gtk.CssProvider();
css.load_from_string('window.square { background: #ff0000; border-radius: 0; box-shadow: none; }');
Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), css, 800);
const window = new Gtk.Window({decorated: false, default_width: 500, default_height: 320, title: 'square'});
window.add_css_class('square');
window.present();
new GLib.MainLoop(null, false).run();
`;

async function capture() {
    const [file, io] = Gio.File.new_tmp('gnomac-corners-XXXXXX.png');
    const out = io.get_output_stream();
    await new Shell.Screenshot().screenshot(false, out);
    out.close(null);
    const pixbuf = GdkPixbuf.Pixbuf.new_from_file(file.get_path());
    file.delete(null);
    const data = pixbuf.get_pixels();
    return (x, y) => {
        const i = y * pixbuf.get_rowstride() + x * pixbuf.get_n_channels();
        return [data[i], data[i + 1], data[i + 2]];
    };
}

const red = ([r, g, b]) => r > 200 && g < 60 && b < 60;

export async function run(extension) {
    try {
        const settings = extension.getSettings();
        const keys = settings.list_keys();
        await wait(8000);
        Main.overview.hide();
        const dir = GLib.get_user_data_dir();
        const script = GLib.build_filenamev([dir, 'square-client.js']);
        GLib.file_set_contents(script, CLIENT);
        const client = Gio.Subprocess.new(['gjs', '-m', script], Gio.SubprocessFlags.NONE);
        const square = () => normalWindows().find(w => w.get_title() === 'square');
        for (let i = 0; i < 80 && !square(); i++)
            await wait(250);
        const window = square();
        ok('a square window to look at', !!window);
        window.move_frame(true, 300, 200);
        window.activate(global.get_current_time());
        await wait(2500);
        const look = async () => {
            const read = await capture();
            const f = window.get_frame_rect();
            return {corners: [read(f.x + 1, f.y + 1), read(f.x + f.width - 2, f.y + 1), read(f.x + 1, f.y + f.height - 2),
                read(f.x + f.width - 2, f.y + f.height - 2)], edge: read(f.x + Math.floor(f.width / 2), f.y + 1),
                inside: read(f.x + 8, f.y + 8), middle: read(f.x + 250, f.y + 160), frame: [f.x, f.y, f.width, f.height]};
        };
        let seen = await look();
        const text = () => JSON.stringify(seen);
        ok('its four corners are cut', seen.corners.every(c => !red(c)), text());
        ok('the middle of its top edge and a point just inside the curve are its own', red(seen.edge) && red(seen.inside) && red(seen.middle), text());
        await shot('window-corners');
        window.maximize(Meta.MaximizeFlags.BOTH);
        await wait(2000);
        seen = await look();
        ok('maximised it is square again', red(seen.corners[2]) && red(seen.corners[3]), text());
        window.unmaximize(Meta.MaximizeFlags.BOTH);
        await wait(2000);
        seen = await look();
        ok('and round again afterwards', seen.corners.every(c => !red(c)), text());
        if (keys.includes('enable-window-corners'))
            settings.set_boolean('enable-window-corners', false);
        await wait(3000);
        seen = await look();
        ok('switched off, it is square', seen.corners.every(c => red(c)), text());
        ok('and no effect is left on any window', global.get_window_actors().every(a => !a.get_effect('gnomac-window-corners')));
        if (keys.includes('enable-window-corners'))
            settings.set_boolean('enable-window-corners', true);
        await wait(3000);
        seen = await look();
        ok('switched on again, an open window is rounded', seen.corners.every(c => !red(c)), text());
        client.force_exit();
    } catch (e) {
        log(`FAIL window-corners: ${e.message}\n${e.stack}`);
    }
    log('done');
}
