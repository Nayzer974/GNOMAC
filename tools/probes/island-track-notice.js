// "A new track" cards of the Dynamic Island (modules/dynamicIsland.js, lib/trackNotice.js): a muted preview that a web
// page starts when the mouse passes over a video is published by the browser like a song; it must not make a card. A
// real change of track in a browser comes after it has played for a while; a music player is announced at once; a
// clip shorter than 30 s never is.
//   SMOKE_DRIVER=tools/probes/island-track-notice.js tools/smoke-test.sh 200
import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {findModule, log, wait} from './probe-kit.js';

const ok = (label, cond, detail = '') => log(cond ? `island-track-notice: ${label} ok` : `FAIL island-track-notice: ${label} ${detail}`);

// A player as the island sees it (lib/mprisClient.js MprisPlayer), with only what the card reads.
function fakePlayer(busName, extra = {}) {
    return {
        busName, desktopEntry: '', identity: '', title: '', artists: [], album: '', length: 0, artUrl: '',
        status: 'Playing', hasMedia: true, lastActive: 0, ...extra,
    };
}

export async function run(extension) {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_boolean('enable-hot-corners', false);
        await wait(14000);
        Main.overview.hide();
        const island = findModule(extension, 'DynamicIsland');
        island._cfg.liveEvents = true;
        const cards = [];
        const realShow = island._showNotice.bind(island);
        island._showNotice = notice => {
            cards.push(notice.title);
            realShow(notice);
        };
        const play = (player, title) => {
            player.title = title;
            island._player = player;
            island._checkTrack(player);
        };

        // 1. hovering videos in a browser: titles change, each plays for 2 s, then the preview stops
        const web = fakePlayer('org.mpris.MediaPlayer2.firefox.instance_1_42', {desktopEntry: 'firefox', identity: 'Firefox'});
        island._lastTrack = null;
        play(web, 'Première vidéo survolée');   // the reference of the session
        for (const title of ['Deuxième vidéo', 'Troisième vidéo', 'Quatrième vidéo']) {
            await wait(1500);
            play(web, title);
        }
        await wait(1500);
        web.status = 'Stopped';
        web.hasMedia = false;
        island._update();
        await wait(9000);
        ok('hover previews in a browser make no card', cards.length === 0, JSON.stringify(cards));
        ok('and the reference is forgotten once the preview stops', island._lastTrack === null, String(island._lastTrack));

        // 2. a real change of track in a browser: still there after the wait, it is announced
        web.status = 'Playing';
        web.hasMedia = true;
        island._lastTrack = null;
        play(web, 'Album — piste 1');
        await wait(500);
        play(web, 'Album — piste 2');
        await wait(2000);
        ok('a browser track is not announced at once', cards.length === 0, JSON.stringify(cards));
        await wait(7500);
        ok('but it is once it has played for a while', cards.length === 1 && cards[0] === 'Album — piste 2', JSON.stringify(cards));
        island._noticeUntil = 0;
        await wait(1800);

        // 3. a music player: announced after the cover had its moment
        const music = fakePlayer('org.mpris.MediaPlayer2.spotify', {desktopEntry: 'spotify', identity: 'Spotify', length: 215 * 1e6});
        island._lastTrack = null;
        cards.length = 0;
        play(music, 'Premier morceau');
        await wait(300);
        play(music, 'Deuxième morceau');
        await wait(2000);
        ok('a music player announces the new track', cards.length === 1 && cards[0] === 'Deuxième morceau', JSON.stringify(cards));
        island._noticeUntil = 0;
        await wait(1800);

        // 4. a clip of ten seconds is never a track
        const clip = fakePlayer('org.mpris.MediaPlayer2.spotify', {desktopEntry: 'spotify', identity: 'Spotify', length: 10 * 1e6});
        island._lastTrack = null;
        cards.length = 0;
        play(clip, 'Jingle un');
        await wait(300);
        play(clip, 'Jingle deux');
        await wait(2500);
        ok('a very short clip makes no card', cards.length === 0, JSON.stringify(cards));

        // 5. notifications follow the shell's banners: Do Not Disturb, low priority, an application without banners
        const banners = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
        ok('an ordinary notification is allowed', island._noticeAllowed({urgency: 1}) === true);
        ok('a low-priority one is not', island._noticeAllowed({urgency: 0}) === false);
        ok('an application without banners is silent',
            island._noticeAllowed({urgency: 1, source: {policy: {showBanners: false}}}) === false);
        banners.set_boolean('show-banners', false);
        ok('Do Not Disturb silences it', island._noticeAllowed({urgency: 1}) === false);
        ok('but not an urgent one', island._noticeAllowed({urgency: 3}) === true);
        banners.set_boolean('show-banners', true);
        ok('and it comes back with the banners', island._noticeAllowed({urgency: 1}) === true);

        island._player = null;
        island._update();
        ok('no modal grab is held', Main.modalCount === 0, `${Main.modalCount}`);
    } catch (e) {
        log(`FAIL island-track-notice: ${e.message}\n${e.stack}`);
    }
    log('done');
}
