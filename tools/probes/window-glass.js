// Glass behind a translucent window (modules/windowGlass.js), on a real window of its own that draws nothing: off, the
// stripes of the desktop show through sharp; on, the glass blurs them and bends them near the edge; a red window put
// behind shows through the glass and follows when it moves; off again, nothing is left in the window.
//   SMOKE_DRIVER=tools/probes/window-glass.js tools/smoke-test.sh 200
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {findModule, log, normalWindows, shot, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `window-glass: ${label} ok` : `FAIL window-glass: ${label} ${detail}`);

const client = (id, css) => `
import Gtk from 'gi://Gtk?version=4.0';
import Gdk from 'gi://Gdk?version=4.0';
import GLib from 'gi://GLib';
const app = new Gtk.Application({application_id: '${id}'});
app.connect('activate', () => {
    const provider = new Gtk.CssProvider();
    provider.load_from_string('window.probe { ${css} border-radius: 0; box-shadow: none; }');
    Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), provider, 800);
    const window = new Gtk.ApplicationWindow({application: app, decorated: false, default_width: 500, default_height: 320, title: '${id}'});
    window.add_css_class('probe');
    window.present();
});
app.run([]);
`;

async function capture() {
    const [file, io] = Gio.File.new_tmp('gnomac-wg-XXXXXX.png');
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

export async function run(extension) {
    const processes = [];
    try {
        const settings = extension.getSettings();
        const keys = settings.list_keys();
        const dir = GLib.get_user_data_dir();
        if (!dir.startsWith('/tmp/'))
            throw new Error('not the test session');
        const monitor = Main.layoutManager.primaryMonitor;
        const stripes = GLib.build_filenamev([dir, 'stripes.png']);
        const bytes = new Uint8Array(monitor.width * monitor.height * 3);
        for (let y = 0; y < monitor.height; y++) {
            for (let x = 0; x < monitor.width; x++)
                bytes.fill(Math.floor(x / 20) % 2 ? 220 : 30, (y * monitor.width + x) * 3, (y * monitor.width + x) * 3 + 3);
        }
        GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(bytes), GdkPixbuf.Colorspace.RGB, false, 8, monitor.width, monitor.height, monitor.width * 3)
            .savev(stripes, 'png', [], []);
        const background = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
        background.set_string('picture-options', 'stretched');
        for (const key of ['picture-uri', 'picture-uri-dark'])
            background.set_string(key, Gio.File.new_for_path(stripes).get_uri());
        if (keys.includes('enable-widgets'))
            settings.set_boolean('enable-widgets', false);
        settings.set_string('glass-style', 'revo');
        settings.set_boolean('glass-adaptive', false);
        await wait(8000);
        Main.overview.hide();

        const open = async (id, css) => {
            const script = GLib.build_filenamev([dir, `${id}.js`]);
            GLib.file_set_contents(script, client(id, css));
            processes.push(Gio.Subprocess.new(['gjs', '-m', script], Gio.SubprocessFlags.NONE));
            for (let i = 0; i < 80; i++) {
                const w = normalWindows().find(v => v.get_title() === id);
                // (named before it is shown: wait until it has a size)
                if (w && w.get_frame_rect().width > 100) {
                    await wait(1500);
                    return w;
                }
                await wait(250);
            }
            return null;
        };
        const red = await open('org.gnomac.Behind', 'background: #ff0000;');
        const glassy = await open('org.gnomac.Clear', 'background: rgba(0, 0, 0, 0.02);');
        ok('two windows to look through', !!red && !!glassy, JSON.stringify(normalWindows().map(w => [w.get_title(), w.get_frame_rect().width])));
        red.move_frame(true, 850, 420);
        glassy.move_frame(true, 200, 150);
        glassy.activate(global.get_current_time());
        await wait(1500);

        // the spread of grey levels along a line: sharp stripes spread wide, blurred ones little
        const spread = (read, y, from, to) => {
            let low = 255, high = 0;
            for (let x = from; x < to; x++) {
                const v = read(x, y)[1];
                low = Math.min(low, v);
                high = Math.max(high, v);
            }
            return high - low;
        };
        const inside = () => {
            const f = glassy.get_frame_rect();
            return {f, y: f.y + Math.floor(f.height / 2), from: f.x + 120, to: f.x + f.width - 120};
        };
        let read = await capture();
        let at = inside();
        const plain = read;
        const sharp = spread(read, at.y, at.from, at.to);
        ok('without the module the desktop shows through sharp', sharp > 150, `${sharp}`);

        if (!keys.includes('enable-window-glass')) {
            log('FAIL window-glass: there is no setting enable-window-glass');
        } else {
            settings.set_strv('window-glass-apps', ['org.gnomac.Clear']);
            // (a strong blur, so that stripes 40 px apart really wash out)
            settings.set_int('window-glass-blur', 40);
            settings.set_boolean('enable-window-glass', true);
        }
        await wait(5000);
        read = await capture();
        at = inside();
        const soft = spread(read, at.y, at.from, at.to);
        ok('with it the glass blurs what is behind', soft < sharp - 80, `${soft} against ${sharp}`);
        // with little blur, what differs from the bare desktop is what the lens bent
        if (keys.includes('window-glass-blur'))
            settings.set_int('window-glass-blur', 2);
        await wait(5000);
        read = await capture();
        const changed = from => {
            let n = 0;
            for (let x = from; x < from + 20; x++)
                n += Math.abs(read(x, at.y)[1] - plain(x, at.y)[1]) > 50 ? 1 : 0;
            return n;
        };
        const edge = changed(at.f.x + 2);
        const centre = changed(at.f.x + Math.floor(at.f.width / 2));
        ok('and bends it near the edge, not in the middle', edge >= 6 && centre <= 3, `${edge} of 20 pixels at the edge, ${centre} in the middle`);
        const module = findModule(extension, 'WindowGlass');
        ok('only the chosen application has it', module?._windows.size === 1 && module._windows.has(glassy), `${module?._windows.size}`);
        await shot('window-glass');

        // a window behind it, seen through the glass
        red.move_frame(true, 300, 200);
        glassy.activate(global.get_current_time());
        glassy.raise();
        await wait(1500);
        read = await capture();
        const over = glassy.get_frame_rect();
        ok('the point looked at is inside both windows', over.x < 450 && over.x + over.width > 450 && over.y < 320 && over.y + over.height > 320,
            JSON.stringify([over.x, over.y, over.width, over.height]));
        const isReddish = ([r, g, b]) => r > g + 60 && r > b + 60;
        ok('a window behind shows through', isReddish(read(450, 320)), JSON.stringify(read(450, 320)));
        red.move_frame(true, 850, 420);
        await wait(1500);
        read = await capture();
        ok('and leaves the glass when it moves away', !isReddish(read(450, 320)), JSON.stringify(read(450, 320)));

        if (keys.includes('enable-window-glass'))
            settings.set_boolean('enable-window-glass', false);
        await wait(4000);
        ok('switched off, nothing is left in any window',
            global.get_window_actors().every(a => a.get_children().every(c => c.name !== 'gnomac-window-glass')));
        read = await capture();
        at = inside();
        ok('and the desktop shows sharp again', spread(read, at.y, at.from, at.to) > 150, `${spread(read, at.y, at.from, at.to)}`);
    } catch (e) {
        log(`FAIL window-glass: ${e.message}\n${e.stack}`);
    }
    processes.forEach(p => p.force_exit());
    log('done');
}
