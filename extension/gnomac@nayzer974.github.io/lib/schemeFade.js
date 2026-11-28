// The fade between light and dark (macOS): withFade(change) captures the frame as it is, lays that picture over the screen, runs `change` (which sets
// the colour scheme), and fades the picture out in 300 ms, so the new look comes up under it instead of replacing the old one in one frame. It only
// helps: the fade waits for the shell to come back from its theme reload; with "Reduce animation" `change` just runs, when the capture fails `change` just runs, and a second switch in the middle ends the first
// overlay. It covers the switches GNOMAC makes (the Appearance control, the island's Dark Mode); a switch made elsewhere (GNOME's own settings)
// is not seen before it happens, so it cannot be captured.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {reducedMotion} from './motionTokens.js';

Gio._promisify(Shell.Screenshot.prototype, 'screenshot_stage_to_content');

const FADE_MS = 300;
const STALL_LIMIT_MS = 1500;
const SETTLE_MS = 600;
const NAME = 'gnomac-scheme-fade';

let overlay = null;
let safetyId = 0;

// Removes the overlay now (a module's disable(), or a second switch).
export function cancelFade() {
    if (safetyId) {
        GLib.source_remove(safetyId);
        safetyId = 0;
    }
    const old = overlay;
    overlay = null;
    if (!old)
        return;
    old.remove_all_transitions();
    old.destroy();
}

// Switches go one after the other: GNOME loads the wallpaper of the new scheme asynchronously and a second switch a moment later destroys the
// background while its picture is still loading (a TypeError in background.js, "_fileWatches is null"). The next one waits SETTLE_MS after the
// previous one has been painted.
let queue = Promise.resolve();

// `change` is always run, once, whatever happens to the picture. Resolves when it has run (the fade goes on by itself).
export function withFade(change) {
    const turn = queue.then(() => fade(change));
    queue = turn.catch(() => {}).then(() => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, SETTLE_MS, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    })));
    return turn;
}

async function fade(change) {
    cancelFade();
    if (reducedMotion()) {
        change();
        return;
    }
    let content = null;
    try {
        [content] = await new Shell.Screenshot().screenshot_stage_to_content();
    } catch (e) {
        content = null;
    }
    // (a second switch started while this one waited for its picture: that one owns the overlay, this one only changes)
    if (!content || overlay) {
        change();
        return;
    }
    const [width, height] = global.stage.get_size();
    const actor = new Clutter.Actor({name: NAME, content, width, height, reactive: false, opacity: 255});
    actor.set_content_gravity(Clutter.ContentGravity.RESIZE_FILL);
    overlay = actor;
    Main.layoutManager.uiGroup.add_child(actor);
    Main.layoutManager.uiGroup.set_child_above_sibling(actor, null);
    change();
    // Changing the scheme makes the shell reload its whole theme, which blocks it for several hundred milliseconds right now: a fade that started
    // here would be over when the shell wakes up (a time-based animation is eaten by a stall at its start). The old picture stays up, opaque, until
    // two frames of the new look have been painted; only then does it fade.
    await framesPainted(2, STALL_LIMIT_MS);
    if (overlay !== actor)
        return;
    // (what rebuilt itself during the reload may have been put above the picture)
    Main.layoutManager.uiGroup.set_child_above_sibling(actor, null);
    actor.ease({
        opacity: 0, duration: FADE_MS, mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        onStopped: () => {
            if (overlay === actor)
                cancelFade();
        },
    });
    // (if the animation is stopped some other way the picture must not stay over the desktop)
    safetyId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, FADE_MS * 3, () => {
        safetyId = 0;
        if (overlay === actor)
            cancelFade();
        return GLib.SOURCE_REMOVE;
    });
}

// Resolves after `count` frames were painted, or after `limit` ms whatever happens.
function framesPainted(count, limit) {
    return new Promise(resolve => {
        let seen = 0;
        let timer = 0;
        const id = global.stage.connect('after-paint', () => {
            if (++seen >= count)
                done();
        });
        const done = () => {
            if (timer) {
                GLib.source_remove(timer);
                timer = 0;
            }
            global.stage.disconnect(id);
            resolve();
        };
        timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, limit, () => {
            timer = 0;
            done();
            return GLib.SOURCE_REMOVE;
        });
    });
}
