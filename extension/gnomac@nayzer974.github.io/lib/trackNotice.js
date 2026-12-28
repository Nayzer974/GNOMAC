// When may the Dynamic Island announce "a new track"? (pure: no gi:// import,
// so node can test it.)
//
// A web page can start a media session without the user asking for it: hovering
// a video on YouTube plays a muted preview, and the browser publishes it on
// MPRIS with the title and the thumbnail, exactly like a song. The island used
// to announce every title change at once, so passing the mouse over a page
// full of videos made it flash a card per video. Two rules fix it:
//
//   - a track is announced only after it has kept playing for a while: a
//     player that is a browser waits much longer than a music player, because
//     a preview lasts a few seconds and a song lasts minutes;
//   - a very short media (a preview clip, a notification sound) is never a
//     track worth announcing.

// Browsers and web-app shells, by the name they register on the bus or by
// their desktop entry.
const BROWSERS = /(firefox|librewolf|waterfox|zen|chrom|brave|vivaldi|opera|edge|epiphany|falkon|floorp|thorium|ungoogled|webkit|gnome-web|msedge)/i;

export const SETTLE_MUSIC_MS = 900;      // a music player: the cover only needs time to arrive
export const SETTLE_BROWSER_MS = 7000;   // a browser tab: outlast a hover preview
export const MIN_TRACK_US = 30 * 1000000; // shorter than 30 s is not a track

export function isBrowserPlayer(busName = '', desktopEntry = '', identity = '') {
    return BROWSERS.test(`${busName} ${desktopEntry} ${identity}`);
}

// How long a new track must keep playing before the island announces it, in
// milliseconds; or null when it must never be announced. `lengthUs` is the
// track length in microseconds, 0 when the player does not say.
export function trackNoticeSettle({busName = '', desktopEntry = '', identity = '', lengthUs = 0} = {}) {
    if (lengthUs > 0 && lengthUs < MIN_TRACK_US)
        return null;
    return isBrowserPlayer(busName, desktopEntry, identity) ? SETTLE_BROWSER_MS : SETTLE_MUSIC_MS;
}
