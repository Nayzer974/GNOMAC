// Switching between light and dark by GNOMAC's own controls fades from the old look to the new one (macOS): the frame as it was is captured,
// laid over the screen, the setting changes, and the picture fades out in 300 ms. It never gets in the way: with "Reduce animation" the setting just
// changes, when the capture fails it just changes, a second switch in the middle leaves one overlay, and cancelFade() removes it at once.
//   SMOKE_DRIVER=tools/probes/scheme-fade.js tools/smoke-test.sh 120
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {cancelFade, withFade} from './lib/schemeFade.js';
import {log, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `scheme-fade: ${label} ok` : `FAIL scheme-fade: ${label} ${detail}`);

export async function run(extension) {
    try {
        const settings = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        settings.set_boolean('enable-hot-corners', false);
        await wait(14000);
        Main.overview.hide();
        settings.set_string('color-scheme', 'default');
        await wait(1500);
        const ui = Main.layoutManager.uiGroup;
        const baseline = ui.get_n_children();
        const overlays = () => ui.get_children().filter(a => a.name === 'gnomac-scheme-fade');

        // ---- the fade
        await withFade(() => settings.set_string('color-scheme', 'prefer-dark'));
        ok('the setting was changed', settings.get_string('color-scheme') === 'prefer-dark');
        const first = overlays();
        ok('the old frame is laid over the screen at once', first.length === 1 && first[0].opacity >= 200, `${first.length} ${first[0]?.opacity}`);
        ok('it is above every other thing and lets no click through to nothing (not reactive)', ui.get_last_child() === first[0] && first[0].reactive === false);
        const seen = [];
        // (the theme reload blocks the shell for a while first: the picture stays opaque through it, then fades)
        for (let t = 0; t < 2400; t += 40) {
            seen.push(overlays()[0]?.opacity ?? -1);
            await wait(40);
        }
        const live = seen.filter(o => o >= 0);
        ok('its opacity only goes down', live.every((o, i) => i === 0 || o <= live[i - 1]), JSON.stringify(seen));
        ok('it passes through the middle (a fade, not a cut)', live.some(o => o > 30 && o < 220), JSON.stringify(seen));
        const fadeSamples = live.filter(o => o < 250).length;
        ok('and it takes some time to do it (not a blink): several samples are in the fade', fadeSamples >= 3, `${fadeSamples} in ${JSON.stringify(seen)}`);
        ok('it is gone when the fade is over, and nothing of it is left', seen.at(-1) === -1 && ui.get_n_children() === baseline, `${ui.get_n_children()} vs ${baseline}`);

        // ---- reduced motion: just the change
        const interface_ = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        interface_.set_boolean('enable-animations', false);
        await wait(600);
        let sawOverlay = false;
        const watch = setTimeoutLoop(() => { if (overlays().length) sawOverlay = true; });
        await withFade(() => settings.set_string('color-scheme', 'default'));
        await wait(500);
        watch.stop();
        interface_.set_boolean('enable-animations', true);
        await wait(600);
        ok('reduced motion: the setting changes and no overlay was ever laid', settings.get_string('color-scheme') === 'default' && !sawOverlay);

        // ---- the capture fails: just the change
        const original = Shell.Screenshot.prototype.screenshot_stage_to_content;
        Shell.Screenshot.prototype.screenshot_stage_to_content = () => Promise.reject(new Error('no picture'));
        await withFade(() => settings.set_string('color-scheme', 'prefer-dark'));
        Shell.Screenshot.prototype.screenshot_stage_to_content = original;
        ok('a capture that fails does not stop the switch and lays nothing', settings.get_string('color-scheme') === 'prefer-dark' && overlays().length === 0);

        // ---- a second switch while the first one is still fading (a double click): one overlay at most, the last one wins
        const a = withFade(() => settings.set_string('color-scheme', 'default'));
        await a;
        await wait(400);
        await withFade(() => settings.set_string('color-scheme', 'prefer-dark'));
        ok('a second switch in the middle leaves one overlay at most', overlays().length <= 1, String(overlays().length));
        ok('and the last one wins', settings.get_string('color-scheme') === 'prefer-dark');
        await wait(2600);
        ok('then nothing is left', overlays().length === 0 && ui.get_n_children() === baseline, `${overlays().length} ${ui.get_n_children()} ${baseline}`);

        // ---- cancelFade (what a module's disable() calls)
        await withFade(() => settings.set_string('color-scheme', 'default'));
        ok('an overlay is laid', overlays().length === 1);
        cancelFade();
        ok('cancelFade removes it at once', overlays().length === 0);
        await wait(2600);
        ok('and the fade that was running does not come back or fail', overlays().length === 0 && ui.get_n_children() === baseline);
        ok('no modal grab is left', Main.modalCount === 0);
    } catch (e) {
        log(`FAIL scheme-fade: ${e}\n${e.stack}`);
    }
    log('done');
}

// (a probe has no timers of its own to keep: a loop that looks every 40 ms until it is stopped)
function setTimeoutLoop(fn) {
    let on = true;
    (async () => {
        while (on) {
            fn();
            await wait(40);
        }
    })();
    return {stop: () => (on = false)};
}
