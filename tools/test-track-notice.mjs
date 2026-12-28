// Tests for lib/trackNotice.js: which players may make the island announce a
// new track, and after how long.

import assert from 'node:assert/strict';
import {
    isBrowserPlayer, trackNoticeSettle, SETTLE_BROWSER_MS, SETTLE_MUSIC_MS, MIN_TRACK_US,
} from '../extension/gnomac@nayzer974.github.io/lib/trackNotice.js';

// Browsers are recognised by bus name, desktop entry or identity.
assert.ok(isBrowserPlayer('org.mpris.MediaPlayer2.firefox.instance_1_42'));
assert.ok(isBrowserPlayer('org.mpris.MediaPlayer2.chromium.instance123'));
assert.ok(isBrowserPlayer('org.mpris.MediaPlayer2.plasma-browser-integration', 'brave-browser'));
assert.ok(isBrowserPlayer('org.mpris.MediaPlayer2.x', '', 'Vivaldi'));
assert.ok(!isBrowserPlayer('org.mpris.MediaPlayer2.spotify', 'spotify', 'Spotify'));
assert.ok(!isBrowserPlayer('org.mpris.MediaPlayer2.rhythmbox', 'rhythmbox', 'Rhythmbox'));
assert.ok(!isBrowserPlayer());

// A browser waits long (a hover preview is over by then), a music player not.
assert.equal(trackNoticeSettle({busName: 'org.mpris.MediaPlayer2.firefox.instance_1_42'}), SETTLE_BROWSER_MS);
assert.equal(trackNoticeSettle({busName: 'org.mpris.MediaPlayer2.spotify', desktopEntry: 'spotify'}), SETTLE_MUSIC_MS);
assert.ok(SETTLE_BROWSER_MS > 5000 && SETTLE_MUSIC_MS < 2000);

// A clip shorter than 30 s is never announced, whoever plays it.
assert.equal(trackNoticeSettle({busName: 'org.mpris.MediaPlayer2.spotify', lengthUs: 12 * 1000000}), null);
assert.equal(trackNoticeSettle({busName: 'org.mpris.MediaPlayer2.firefox', lengthUs: MIN_TRACK_US - 1}), null);
// An unknown length (0) is not a reason to hide it; a normal song is announced.
assert.equal(trackNoticeSettle({busName: 'org.mpris.MediaPlayer2.spotify', lengthUs: 0}), SETTLE_MUSIC_MS);
assert.equal(trackNoticeSettle({busName: 'org.mpris.MediaPlayer2.spotify', lengthUs: 215 * 1000000}), SETTLE_MUSIC_MS);

console.log('track-notice: ok');
