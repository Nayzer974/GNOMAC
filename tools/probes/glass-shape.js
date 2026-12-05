// The shape and the optics of the glass, read pixel by pixel on a real render:
// - continuous (squircle) corners against circular ones, and pills that stay circular;
// - the physical refraction against the classic lens: different in the rim, the same in the middle;
// - dispersion: grey stripes get no colour in the middle, and colour fringes at the rim;
// - the highlight styles: each lights different parts of the edge.
//   SMOKE_DRIVER=tools/probes/glass-shape.js tools/smoke-test.sh 150
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {GlassSurface, glassParamsFromSettings} from './lib/glass.js';
import {findModule, log, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `glass-shape: ${label} ok` : `FAIL glass-shape: ${label} ${detail}`);

const X = 200;
const Y = 200;

// Vertical grey stripes, 6 px wide: anything that bends or splits light shows on them.
function stripes(path, width, height, level = x => (Math.floor(x / 6) % 2 ? 220 : 30)) {
    const bytes = new Uint8Array(width * height * 3);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++)
            bytes.fill(level(x), (y * width + x) * 3, (y * width + x) * 3 + 3);
    }
    GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(bytes), GdkPixbuf.Colorspace.RGB, false, 8, width, height, width * 3)
        .savev(path, 'png', [], []);
}

async function capture() {
    const [file, io] = Gio.File.new_tmp('gnomac-glass-XXXXXX.png');
    const out = io.get_output_stream();
    await new Shell.Screenshot().screenshot(false, out);
    out.close(null);
    const pixbuf = GdkPixbuf.Pixbuf.new_from_file(file.get_path());
    file.delete(null);
    const data = pixbuf.get_pixels();
    const stride = pixbuf.get_rowstride();
    const channels = pixbuf.get_n_channels();
    return (x, y) => {
        const i = Math.round(y) * stride + Math.round(x) * channels;
        return [data[i], data[i + 1], data[i + 2]];
    };
}

const PLAIN = {tint: [0, 0, 0, 0], rim: 0, sheen: 0, fresnel: 0, chroma: 0, refraction: 0, depthShade: 0, saturation: 1, brightness: 1};

export async function run(extension) {
    try {
        const settings = extension.getSettings();
        const desktop = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        desktop.set_boolean('enable-animations', false);
        const dataDir = GLib.get_user_data_dir();
        if (!dataDir.startsWith('/tmp/')) {
            log(`FAIL glass-shape: the data folder is not the test session's own (${dataDir}): nothing written`);
            log('done');
            return;
        }
        const monitor = Main.layoutManager.primaryMonitor;
        const picture = GLib.build_filenamev([dataDir, 'glass-stripes.png']);
        stripes(picture, monitor.width, monitor.height);
        const background = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
        background.set_string('picture-options', 'stretched');
        for (const key of ['picture-uri', 'picture-uri-dark'])
            background.set_string(key, Gio.File.new_for_path(picture).get_uri());
        settings.set_boolean('glass-adaptive', false);
        // (an unknown key would abort the shell: say it instead)
        const keys = settings.list_keys();
        const choose = (key, value) => keys.includes(key) ? settings.set_string(key, value) : log(`FAIL glass-shape: there is no setting ${key}`);
        await wait(6000);
        Main.overview.hide();
        await wait(1000);

        // One pane at a time, over everything.
        const pane = async (width, height, radius, glass, blur = 1) => {
            const params = {...glassParamsFromSettings(settings, radius), ...(blur === 1 ? PLAIN : {}), radius, ...glass};
            const surface = new GlassSurface({blur, glass: params});
            surface.set_size(width, height);
            surface.set_position(monitor.x + X, monitor.y + Y);
            Main.layoutManager.uiGroup.add_child(surface);
            surface.setStageOrigin(monitor.x + X, monitor.y + Y);
            await wait(900);
            const read = await capture();
            surface.destroy();
            return (x, y) => read(monitor.x + X + x, monitor.y + Y + y);
        };
        const isRed = ([r, g, b]) => r > 200 && g < 60 && b < 60;
        const RED = {tint: [1, 0, 0, 1]};

        // ---- the corners. With a radius of 120, at x = 10 a circle starts at y = 71, a continuous corner at y = 77
        // (a square pane: the corner has all the room it wants).
        choose('glass-corners', 'circular');
        let at = await pane(400, 400, 120, RED);
        ok('circular corners: the pane is red inside', isRed(at(200, 150)), JSON.stringify(at(200, 150)));
        ok('circular corners: the circle reaches (10, 74)', isRed(at(10, 74)), JSON.stringify(at(10, 74)));
        choose('glass-corners', 'continuous');
        at = await pane(400, 400, 120, RED);
        ok('continuous corners: the corner starts later along the edge, (10, 74) is outside', !isRed(at(10, 74)), JSON.stringify(at(10, 74)));
        ok('continuous corners: the same on the diagonal, inside at (39, 39)', isRed(at(39, 39)), JSON.stringify(at(39, 39)));
        ok('continuous corners: and outside at (31, 31)', !isRed(at(31, 31)), JSON.stringify(at(31, 31)));
        ok('continuous corners: all four corners alike', !isRed(at(389, 74)) && !isRed(at(10, 325)) && !isRed(at(389, 325)),
            JSON.stringify([at(389, 74), at(10, 325), at(389, 325)]));
        ok('the shape sits on the actor: the middle of each side is covered to the last pixel',
            isRed(at(1, 200)) && isRed(at(398, 200)) && isRed(at(200, 1)) && isRed(at(200, 398)),
            JSON.stringify([at(1, 200), at(398, 200), at(200, 1), at(200, 398)]));
        at = await pane(400, 100, 50, RED);
        ok('a pill stays a pill: its ends remain half circles', isRed(at(5, 31)) && !isRed(at(5, 26)) && isRed(at(5, 68)),
            JSON.stringify([at(5, 31), at(5, 26), at(5, 68)]));

        // ---- the refraction.
        const bent = {refraction: 24, thickness: 40};
        choose('glass-optics', 'classic');
        const classic = await pane(400, 300, 40, {...bent, ...opticsOf(settings)});
        choose('glass-optics', 'physical');
        const physical = await pane(400, 300, 40, {...bent, ...opticsOf(settings)});
        const differs = (a, b, y, from, to) => {
            let n = 0;
            for (let x = from; x < to; x++)
                n += Math.abs(a(x, y)[1] - b(x, y)[1]) > 30 ? 1 : 0;
            return n;
        };
        const rim = differs(classic, physical, 150, 3, 36);
        const middle = differs(classic, physical, 150, 120, 280);
        ok('physical refraction bends the rim differently from the classic lens', rim >= 4, `${rim} pixels of 33 differ`);
        ok('and leaves the middle untouched', middle === 0, `${middle} pixels differ in the middle`);

        // ---- the dispersion (physical optics: an index of refraction for each colour).
        const coloured = (read, y, from, to) => {
            let n = 0;
            for (let x = from; x < to; x++) {
                const [r, , b] = read(x, y);
                n += Math.abs(r - b) > 25 ? 1 : 0;
            }
            return n;
        };
        const none = coloured(physical, 150, 3, 36);
        const split = await pane(400, 300, 40, {...bent, ...opticsOf(settings), chroma: 6});
        ok('without dispersion grey stripes stay grey in the rim', none === 0, `${none}`);
        ok('with it they get colour fringes in the rim', coloured(split, 150, 3, 36) >= 4, `${coloured(split, 150, 3, 36)}`);
        ok('and none in the middle', coloured(split, 150, 120, 280) === 0, `${coloured(split, 150, 120, 280)}`);

        // ---- the clear liquid style: little blur and a deep lens, on every surface, whatever blur it asks for.
        const spread = (read, y, from, to) => {
            let low = 255, high = 0;
            for (let x = from; x < to; x++) {
                const v = read(x, y)[1];
                low = Math.min(low, v);
                high = Math.max(high, v);
            }
            return high - low;
        };
        const styled = async style => {
            choose('glass-style', style);
            await wait(2500);   // the modules are rebuilt with it
            const params = glassParamsFromSettings(settings, 40);
            const read = await pane(400, 300, 40, {...params, tint: [0, 0, 0, 0], rim: 0, sheen: 0, fresnel: 0, depthShade: 0}, 40);
            const dock = findModule(extension, 'Dock');
            const widget = findModule(extension, 'Widgets')?._tiles?.[0];
            return {contrast: spread(read, 150, 150, 250), thickness: params.thickness, refraction: params.refraction,
                dockLens: dock?._glass?._glass._params.thickness, dockBlur: dock?._glass?._blur.radius,
                widget: widget?.glass._blur.radius, widgetBend: widget?.glass._userParams.refraction};
        };
        const frosted = await styled('frosted');
        const liquid = await styled('liquid');
        const looks = JSON.stringify({frosted, liquid});
        ok('frosted washes out the stripes behind it', frosted.contrast < 40, looks);
        ok('liquid lets them be seen', liquid.contrast > 40, looks);
        ok('liquid has a deeper lens that bends more', liquid.thickness > frosted.thickness && liquid.refraction > frosted.refraction, looks);
        ok('the dock follows the style: a deeper lens, and still little blur', liquid.dockLens > frosted.dockLens && liquid.dockBlur <= 10, looks);
        ok('the widgets follow it too, though each material has its own blur', frosted.widget >= 40 && liquid.widget <= 10 && liquid.widgetBend > frosted.widgetBend, looks);
        // ---- the Revo style: a thick slab, so the rim shows what is far inside; the middle stays as in the clear liquid.
        const revo = await styled('revo');
        const params = glassParamsFromSettings(settings, 40);
        ok('revo carries revo-shell\'s numbers: index 1.18, a lens as deep as the radius, 500 px of glass', params.ior === 1.18 && params.thickness === 40 && params.slabPx === 500,
            JSON.stringify(params));
        const nearPane = await pane(400, 300, 40, {tint: [0, 0, 0, 0], rim: 0, sheen: 0, fresnel: 0, refraction: 24, thickness: 40, optics: 1, slabPx: 0});
        const farPane = await pane(400, 300, 40, {tint: [0, 0, 0, 0], rim: 0, sheen: 0, fresnel: 0, refraction: 24, thickness: 40, optics: 1, ior: 1.18, slabPx: 500});
        ok('its rim bends far more than a thin glass', differs(nearPane, farPane, 150, 8, 36) >= 6, `${differs(nearPane, farPane, 150, 8, 36)}`);
        ok('and its middle is untouched', differs(nearPane, farPane, 150, 120, 280) === 0, `${differs(nearPane, farPane, 150, 120, 280)}`);
        ok('revo keeps the blur low too', revo.dockBlur <= 6 && revo.widget <= 6, JSON.stringify(revo));
        choose('glass-style', 'frosted');
        await wait(2500);

        // ---- the highlight styles, on a black pane with a strong rim, over a black desktop (the outermost pixels are half transparent).
        const black = GLib.build_filenamev([dataDir, 'glass-black.png']);
        stripes(black, monitor.width, monitor.height, () => 0);
        for (const key of ['picture-uri', 'picture-uri-dark'])
            background.set_string(key, Gio.File.new_for_path(black).get_uri());
        await wait(2500);
        const dark = {tint: [0, 0, 0, 1], rim: 1, fresnel: 1, thickness: 20};
        const edges = {};
        for (const style of ['tahoe', 'uniform', 'diagonal', 'vertical']) {
            choose('glass-highlight', style);
            // (with this radius the pixel (12, 12) sits half a pixel inside the corner)
            const read = await pane(400, 300, 41.47, {...dark, ...opticsOf(settings)});
            const light = (x, y) => read(x, y)[1];
            // the middle of the top, bottom and left edges; the 45 degree points of the two top corners
            edges[style] = {top: light(200, 0), bottom: light(200, 299), left: light(0, 150), tl: light(12, 12), tr: light(387, 12)};
        }
        const text = JSON.stringify(edges);
        ok('uniform: the top and the side are lit alike', Math.abs(edges.uniform.top - edges.uniform.left) <= 12 && edges.uniform.left > 20, text);
        ok('vertical: the top and the bottom shine, the sides do not',
            edges.vertical.top > edges.vertical.left + 30 && edges.vertical.bottom > edges.vertical.left + 30, text);
        ok('diagonal: one diagonal is brighter than the other', edges.diagonal.tl > edges.diagonal.tr + 30, text);
        ok('tahoe stays as before: the lit side is the top right', edges.tahoe.tr > edges.tahoe.tl, text);
    } catch (e) {
        log(`FAIL glass-shape: ${e.message}\n${e.stack}`);
    }
    log('done');
}

// What the settings say about the optics, as the surfaces receive it.
function opticsOf(settings) {
    const params = glassParamsFromSettings(settings, 40);
    return {optics: params.optics, ior: params.ior, highlight: params.highlight, corners: params.corners};
}
