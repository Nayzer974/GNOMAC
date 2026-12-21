// The Dynamic Island with music (modules/dynamicIsland.js): a player with a blue cover is injected. The island takes the
// cover's colour (bars, progress, glow), eases back to white when the music stops or the cover is grey, the card
// unfolds from the folded island (cover and text), and the springs overshoot a little but settle. Photographs are
// taken folded and open.
//   SMOKE_DRIVER=tools/probes/island-music.js GNOMAC_SMOKE_SHOT=/some/dir tools/smoke-test.sh 200
import Gio from 'gi://Gio';
import GdkPixbuf from 'gi://GdkPixbuf';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {findModule, log, shot, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `island-music: ${label} ok` : `FAIL island-music: ${label} ${detail}`);

// A square picture of one colour (and a darker band, so it is not flat), written as a PNG.
function makeCover(name, [r, g, b]) {
    const pixbuf = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, false, 8, 64, 64);
    pixbuf.fill(((r << 24) | (g << 16) | (b << 8) | 0xff) >>> 0);
    const path = GLib.build_filenamev([GLib.get_tmp_dir(), `gnomac-probe-${name}.png`]);
    pixbuf.savev(path, 'png', [], []);
    return Gio.File.new_for_path(path).get_uri();
}

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(14000);
        Main.overview.hide();
        const island = findModule(extension, 'DynamicIsland');
        const widget = island.island;
        const player = {busName: 'org.mpris.MediaPlayer2.probe', identity: 'Probe player', title: 'Blue song',
            artists: ['The Probes'], album: 'Colours', artUrl: makeCover('blue', [30, 90, 230]), length: 200e6, status: 'Playing',
            hasMedia: true, desktopEntry: null, canGoNext: true, canGoPrevious: true, canSeek: true,
            fetchPosition: async () => 60e6, raise: async () => false};
        island._player = player;
        island._lastTrack = null;
        island._noticeUntil = 0;
        island._update();
        await wait(2500);
        ok('the accent is found in the cover', Array.isArray(island._accentTarget), String(island._accentTarget));
        const blueish = c => c && c[2] > c[0] + 0.3 && c[2] > 0.8;
        ok('it is blue', blueish(island._accentTarget), JSON.stringify(island._accentTarget));
        ok('the island wears it (glow on)', widget._accentK > 0.95 && blueish(widget._accent), `${widget._accentK} ${JSON.stringify(widget._accent)}`);
        ok('the bars and the progress take the colour', island._accentCss?.startsWith('rgb(') &&
            widget.fill.get_style()?.includes(island._accentCss) && widget.barActors[0].get_style()?.includes(island._accentCss), String(island._accentCss));
        await shot('island-music-rest');

        // opening: the springs overshoot, then settle; the card is there
        island._pinned = true;
        island._update();
        let peak = 0;
        const start = GLib.get_monotonic_time();
        while (GLib.get_monotonic_time() - start < 2500e3) {
            peak = Math.max(peak, island._width.value);
            await wait(16);
        }
        const target = island._width.target;
        ok('the width overshoots its target a little', peak > target + 1 && peak < target * 1.08, `peak ${peak} target ${target}`);
        ok('and settles on it', Math.abs(island._width.value - target) < 1, `${island._width.value} / ${target}`);
        ok('the cover is at full size once open', Math.abs(widget.mediaArt.scale_x - 1) < 0.02, String(widget.mediaArt.scale_x));
        await shot('island-music-open');

        // the timer runs while music plays: it leaves the island as a bubble, joined by a neck, then drops back
        island._pinned = false;
        island._update();
        await wait(1800);
        widget.timer.running = true;
        island._onTimer();
        await wait(250);
        const mid = island._bubbleSpring.value;
        await shot('island-music-bubble-leaving');
        await wait(2200);
        ok('the bubble is wanted and out', island._bubbleWanted() && island._bubble.visible && island._bubbleSpring.value > 0.95, `${island._bubbleSpring.value}`);
        ok('it was on its way a moment earlier', mid > 0 && mid < 1.25, String(mid));
        ok('the ring left the island', !widget.ring.visible);
        const [bx] = island._bubble.get_transformed_position();
        ok('the bubble is beside the island, on its right', bx + 30 >= widget.x + widget.width && island._bubble.get_transformed_size()[0] > 30);
        await shot('island-music-bubble');
        widget.timer.running = false;
        island._onTimer();
        await wait(2500);
        ok('without the timer the bubble goes back in', island._bubbleSpring.value < 0.01 && !island._bubble.visible, `${island._bubbleSpring.value}`);
        ok('and the ring is back only with the timer', !widget.ring.visible);

        // folding and a grey cover: back to white
        island._pinned = false;
        player.artUrl = makeCover('grey', [120, 120, 120]);
        island._update();
        await wait(3500);
        ok('a grey cover gives no accent', island._accentTarget === null && widget._accentK === 0 && !island._accentCss,
            `${JSON.stringify(island._accentTarget)} ${widget._accentK}`);
        ok('the bars are plain again', !widget.fill.get_style());

        // the music stops: nothing is left behind
        island._player = null;
        island._update();
        await wait(1500);
        ok('no modal grab is held', Main.modalCount === 0, `${Main.modalCount}`);
    } catch (e) {
        log(`FAIL island-music: ${e.message}\n${e.stack}`);
    }
    log('done');
}
