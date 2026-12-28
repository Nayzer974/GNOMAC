// Dynamic Island, modelled on RevoShell's: not a floating pill but a notch
// hanging from the top edge of the screen, flat against it, with concave
// "ears" blending into the edge and rounded bottom corners.
//  - resting: artwork + equalizer on the left, the time in the middle,
//    an unread-notification badge on the right (always visible),
//  - hover / click with a player: grows into a media card (title, artist,
//    app icon, progress bar, transport controls),
//  - hover without a player: widens to show the full date,
//  - workspace switch: the time briefly becomes workspace dots,
//  - notification (optional setting): grows into a notification card.
// Width and height ride springs; the shape is redrawn with Cairo.

import Cairo from 'cairo';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

import {ActionsPage, ClipboardPage, IdleHome, StatsPage} from '../lib/notchPages.js';
import {startClipboard, stopClipboard} from '../lib/clipboardHistory.js';
import {coverFile, destroyCovers} from '../lib/coverArt.js';
import {coverAccent} from '../lib/coverAccent.js';
import {bringForward} from '../lib/notificationOpen.js';
import {MprisWatcher, skipControl} from '../lib/mprisClient.js';
import {shouldShowNotice} from '../lib/noticeFilter.js';
import {trackNoticeSettle} from '../lib/trackNotice.js';
import {PrayerPage} from '../lib/prayerPage.js';
import {PRAYER_NAMES, PrayerAlerts, readConfig as readPrayerConfig} from '../lib/prayerSchedule.js';
import {formatHours} from '../lib/prayerTimes.js';
import {cascade, press, slideIn} from '../lib/motion.js';
import {MonthCalendar, PomodoroTimer, Shelf} from '../lib/notchViews.js';
import {neckSegments} from '../lib/metaball.js';
import {Spring, getTicker} from '../lib/spring.js';
import {t} from '../lib/i18n.js';

const EAR = 7;
const SIZES = {
    rest: {width: 156, height: 24},
    // The folded notch widens when it has something to show on its sides.
    restBusy: {width: 232, height: 24},
    // Grows down, never sideways far: the wide card sits under the menu bar,
    // not over it, and menus that would overlap are hidden by AppMenus.
    date: {width: 230, height: 78},
    media: {width: 400, height: 132},
    dashboard: {width: 580, height: 228},
    notice: {width: 400, height: 78},
    hud: {width: 300, height: 34},
};
const WORKSPACE_MS = 1400;
const BUBBLE = 26;            // px: the second activity (minimal presentation), a bubble beside the island
const BUBBLE_MARGIN = 30;      // px of the bubble's drawing area that lie inside the island's right end
const BUBBLE_GAP = 8;         // px between the island and the bubble once it has left
const SWIPE_PX = 22;          // a press dragged this far up sends the notification card away
const LONG_PRESS_MS = 450;   // a press held this long opens the card, as the long touch of the iPhone's island
const TAB_NAMES = {
    home: () => t('Home', 'Accueil'), stats: () => t('System', 'Système'), actions: () => t('Quick actions', 'Actions rapides'),
    clipboard: () => t('Clipboard', 'Presse-papiers'), timer: () => t('Timer', 'Minuteur'),
    prayer: () => t('Prayers', 'Prières'), shelf: () => t('Shelf', 'Étagère'),
};
const MAX_QUEUED_NOTICES = 5;
const LOW_BATTERY = [20, 10];
const BARS = 4;

// A cover (a file in the cache) or, without one, a soft gradient.
function artStyle(file, size, radius) {
    const base = `width: ${size}px; height: ${size}px; border-radius: ${radius}px;`;
    if (!file)
        return `${base} background-gradient-direction: vertical; background-gradient-start: rgba(92, 94, 230, 0.85); background-gradient-end: rgba(36, 38, 64, 0.95);`;
    return `${base} background-image: url("${file}"); background-size: cover;`;
}

function formatTime(us) {
    const s = Math.max(0, Math.floor(us / 1e6));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Flat top on the screen edge, concave ears, round bottom corners.
function drawNotch(area, material = 0, accent = null, accentK = 0) {
    const cr = area.get_context();
    const [w, h] = area.get_surface_size();
    const e = Math.min(EAR, h / 2);
    const r = Math.max(1, Math.min(h - e, (w - 2 * e) / 2, 22));
    cr.moveTo(0, 0);
    cr.lineTo(w, 0);
    cr.arcNegative(w, e, e, -Math.PI / 2, -Math.PI);
    cr.lineTo(w - e, h - r);
    cr.arc(w - e - r, h - r, r, 0, Math.PI / 2);
    cr.lineTo(e + r, h);
    cr.arc(e + r, h - r, r, Math.PI / 2, Math.PI);
    cr.lineTo(e, e);
    cr.arcNegative(0, e, e, 0, -Math.PI / 2);
    cr.closePath();
    cr.setSourceRGBA(0, 0, 0, 1);
    cr.fillPreserve();
    if (accent && accentK > 0.01) {
        // The colour of the cover glows from where the cover is (the left side), softer when folded.
        cr.save();
        cr.clipPreserve();
        const glow = new Cairo.RadialGradient(Math.min(w * 0.2, 70), h / 2, 0, Math.min(w * 0.2, 70), h / 2, Math.max(60, w * 0.55));
        const k = accentK * (0.13 + 0.17 * material);
        glow.addColorStopRGBA(0, accent[0], accent[1], accent[2], k);
        glow.addColorStopRGBA(1, accent[0], accent[1], accent[2], 0);
        cr.setSource(glow);
        cr.paint();
        cr.restore();
    }
    if (material > 0.01) {
        // The glass material expands after the geometry: a faint light from
        // the top and a hairline edge, growing with the card (nothing when folded).
        const sheen = new Cairo.LinearGradient(0, 0, 0, h);
        sheen.addColorStopRGBA(0, 1, 1, 1, 0.07 * material);
        sheen.addColorStopRGBA(0.55, 1, 1, 1, 0);
        cr.setSource(sheen);
        cr.fillPreserve();
        cr.setLineWidth(1);
        cr.setSourceRGBA(1, 1, 1, 0.16 * material);
        cr.stroke();
    } else {
        cr.newPath();
    }
    cr.$dispose();
}

function bars(count) {
    const box = new St.BoxLayout({style_class: 'gnomac-island-bars', y_align: Clutter.ActorAlign.CENTER});
    const actors = [];
    for (let i = 0; i < count; i++) {
        const bar = new St.Widget({style_class: 'gnomac-island-bar', y_align: Clutter.ActorAlign.CENTER});
        box.add_child(bar);
        actors.push(bar);
    }
    return [box, actors];
}

const Island = GObject.registerClass({
    Signals: {'tab': {param_types: [GObject.TYPE_STRING]}, 'timer-changed': {param_types: [GObject.TYPE_BOOLEAN]},
        'close-request': {}, 'open-prefs': {}},
}, class Island extends St.Widget {
    _init(settings) {
        super._init({name: 'gnomacDynamicIsland', reactive: true, track_hover: true});
        this._settings = settings;

        this.shape = new St.DrawingArea({reactive: false});
        this.shape.connect('repaint', area => drawNotch(area, this._material ?? 0, this._accent, this._accentK ?? 0));
        this.add_child(this.shape);

        // Resting row.
        this.rest = new St.Widget({layout_manager: new Clutter.BinLayout()});
        const left = new St.BoxLayout({style_class: 'gnomac-notch-side',
            x_align: Clutter.ActorAlign.START, y_align: Clutter.ActorAlign.CENTER});
        this.restArt = new St.Widget({y_align: Clutter.ActorAlign.CENTER});
        [this.bars, this.barActors] = bars(BARS);
        left.add_child(this.restArt);
        left.add_child(this.bars);
        this.clock = new St.Label({style_class: 'gnomac-notch-clock',
            x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER});
        this.dots = new St.BoxLayout({style_class: 'gnomac-notch-dots', visible: false,
            x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER});
        this.ring = new St.DrawingArea({style_class: 'gnomac-notch-ring', width: 18, height: 18,
            visible: false, y_align: Clutter.ActorAlign.CENTER, x_align: Clutter.ActorAlign.END});
        this.ring.connect('repaint', area => {
            const cr = area.get_context();
            const [w, h] = area.get_surface_size();
            const fraction = this.timer?.fraction ?? 1;
            cr.setLineWidth(2.4);
            cr.setSourceRGBA(1, 1, 1, 0.18);
            cr.arc(w / 2, h / 2, w / 2 - 2, 0, 2 * Math.PI);
            cr.stroke();
            const [cr_, cg, cb] = this.timer?.color ?? [1, 0.62, 0.04];
            cr.setSourceRGBA(cr_, cg, cb, 1);
            cr.arc(w / 2, h / 2, w / 2 - 2, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * fraction);
            cr.stroke();
            cr.$dispose();
        });
        this.badge = new St.BoxLayout({style_class: 'gnomac-notch-side',
            x_align: Clutter.ActorAlign.END, y_align: Clutter.ActorAlign.CENTER});
        this.badge.add_child(new St.Widget({style_class: 'gnomac-notch-badge-dot',
            y_align: Clutter.ActorAlign.CENTER}));
        this.badgeLabel = new St.Label({style_class: 'gnomac-notch-badge', y_align: Clutter.ActorAlign.CENTER});
        this.badge.add_child(this.badgeLabel);
        // BinLayout only honours x_align/y_align on children that expand into
        // the whole cell; without it everything piles up in the middle.
        for (const child of [left, this.clock, this.dots, this.ring, this.badge]) {
            child.x_expand = true;
            child.y_expand = true;
            this.rest.add_child(child);
        }
        this.add_child(this.rest);

        // Player card (the dashboard's Home page while something plays): the
        // cover on the left, on the right the app, the title, the artist, the
        // progress bar and the transport controls.
        this.mediaArt = new St.Widget({style_class: 'gnomac-notch-art', reactive: true,
            y_align: Clutter.ActorAlign.CENTER, layout_manager: new Clutter.BinLayout()});
        // Without a cover the player's own icon sits on the gradient.
        this.mediaArtIcon = new St.Icon({icon_size: 56, x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER, x_expand: true, y_expand: true,
            style_class: 'gnomac-notch-art-icon'});
        this.mediaArt.add_child(this.mediaArtIcon);

        const info = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true,
            y_align: Clutter.ActorAlign.CENTER, style_class: 'gnomac-notch-player-info'});
        const head = new St.BoxLayout({style_class: 'gnomac-notch-player-head'});
        this.appIcon = new St.Icon({icon_size: 14, y_align: Clutter.ActorAlign.CENTER,
            style_class: 'gnomac-notch-player-icon'});
        this.appName = new St.Label({style_class: 'gnomac-notch-player-app', x_expand: true,
            y_align: Clutter.ActorAlign.CENTER});
        this.appName.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        [this.mediaBars, this.mediaBarActors] = bars(BARS);
        for (const child of [this.appIcon, this.appName, this.mediaBars])
            head.add_child(child);
        this.title = new St.Label({style_class: 'gnomac-notch-title'});
        this.title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this.artist = new St.Label({style_class: 'gnomac-notch-subtitle'});
        this.artist.clutter_text.ellipsize = Pango.EllipsizeMode.END;

        const progress = new St.BoxLayout({style_class: 'gnomac-notch-progress'});
        this.elapsed = new St.Label({style_class: 'gnomac-notch-time', y_align: Clutter.ActorAlign.CENTER});
        // The track is a plain container and the fill is placed by hand: it
        // grows from the left edge (a centred or aligned child grew from the middle).
        this.track = new St.Widget({style_class: 'gnomac-notch-track', x_expand: true, reactive: true,
            y_align: Clutter.ActorAlign.CENTER});
        this.fill = new St.Widget({style_class: 'gnomac-notch-fill', reactive: false});
        this.track.add_child(this.fill);
        this.track.connect('notify::height', () => this.setFill(this.fill, this.track, this._progress ?? 0));
        this.remaining = new St.Label({style_class: 'gnomac-notch-time', y_align: Clutter.ActorAlign.CENTER});
        for (const child of [this.elapsed, this.track, this.remaining])
            progress.add_child(child);

        const controls = new St.BoxLayout({style_class: 'gnomac-notch-controls',
            x_align: Clutter.ActorAlign.CENTER});
        this.prevButton = this._control('media-skip-backward-symbolic', 20);
        this.playButton = this._control('media-playback-pause-symbolic', 22);
        this.playButton.add_style_class_name('play');
        this.nextButton = this._control('media-skip-forward-symbolic', 20);
        for (const child of [this.prevButton, this.playButton, this.nextButton])
            controls.add_child(child);
        for (const child of [head, this.title, this.artist, progress, controls])
            info.add_child(child);

        // The player rows live on the dashboard's Home page; `media` stays
        // as an (unused) empty container so older code paths keep working.
        this._playerRows = [this.mediaArt, info];
        this.media = new St.Widget({visible: false});
        this.add_child(this.media);

        // Volume / brightness HUD (replaces GNOME's OSD), like Alcove.
        this.hud = new St.BoxLayout({style_class: 'gnomac-notch-hud'});
        this.hudIcon = new St.Icon({icon_size: 16, y_align: Clutter.ActorAlign.CENTER});
        this.hudTrack = new St.Widget({style_class: 'gnomac-notch-track', x_expand: true,
            y_align: Clutter.ActorAlign.CENTER});
        this.hudFill = new St.Widget({style_class: 'gnomac-notch-fill', reactive: false});
        this.hudTrack.add_child(this.hudFill);
        this.hud.add_child(this.hudIcon);
        this.hud.add_child(this.hudTrack);
        this.add_child(this.hud);

        // Notification card.
        this.notice = new St.BoxLayout({style_class: 'gnomac-notch-notice'});
        this.noticeIcon = new St.Icon({icon_size: 32, y_align: Clutter.ActorAlign.CENTER});
        const noticeText = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true,
            y_align: Clutter.ActorAlign.CENTER});
        this.noticeTitle = new St.Label({style_class: 'gnomac-notch-title'});
        this.noticeTitle.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this.noticeBody = new St.Label({style_class: 'gnomac-notch-subtitle'});
        this.noticeBody.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        noticeText.add_child(this.noticeTitle);
        noticeText.add_child(this.noticeBody);
        // "+2": more notifications are waiting behind this one.
        this.noticeMore = new St.Label({style_class: 'gnomac-notch-notice-more', y_align: Clutter.ActorAlign.CENTER,
            visible: false});
        // The first action of the notification ("Reply", "Open"…) as a pill, when it has a short one.
        this.noticeAction = new St.Button({style_class: 'gnomac-notch-pill-button primary', can_focus: false,
            visible: false, y_align: Clutter.ActorAlign.CENTER});
        this.notice.add_child(this.noticeIcon);
        this.notice.add_child(noticeText);
        this.notice.add_child(this.noticeAction);
        this.notice.add_child(this.noticeMore);
        this.add_child(this.notice);
        // The time the card has left, a hairline along its bottom that shortens (red for an urgent one).
        this.noticeBar = new St.Widget({style_class: 'gnomac-notch-notice-bar', reactive: false, visible: false});
        this.add_child(this.noticeBar);

        // Wide dashboard: player + calendar on "Home", timer, shelf.
        this.dashboard = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL,
            style_class: 'gnomac-notch-dashboard'});
        this.pages = new St.Widget({layout_manager: new Clutter.BinLayout(), x_expand: true, y_expand: true,
            clip_to_allocation: true});
        this.homePage = new St.BoxLayout({style_class: 'gnomac-notch-home'});
        this.homePlayer = new St.BoxLayout({x_expand: true, style_class: 'gnomac-notch-home-player'});
        this.calendar = new MonthCalendar();
        for (const row of this._playerRows)
            this.homePlayer.add_child(row);
        // Nothing playing: a big clock and one-tap chips take the player's place.
        this.idleHome = new IdleHome(() => this.emit('close-request'));
        this.homePage.add_child(this.homePlayer);
        this.homePage.add_child(this.idleHome.actor);
        this.homePage.add_child(this.calendar.actor);
        this.timer = new PomodoroTimer(this._settings, finished => this.emit('timer-changed', finished));
        this.timerPage = this.timer.actor;
        this.shelf = new Shelf();
        this.shelf.load(settings.get_strv('island-shelf'));
        this.shelf.onChange = files => settings.set_strv('island-shelf', files);
        this.shelfPage = this.shelf.actor;
        this.statsView = new StatsPage();
        this.statsPage = this.statsView.actor;
        this.actionsView = new ActionsPage(() => this.emit('close-request'));
        this.actionsPage = this.actionsView.actor;
        this.clipboardView = new ClipboardPage();
        this.clipboardPage = this.clipboardView.actor;
        this.prayerView = new PrayerPage(() => this.emit('open-prefs'));
        this.prayerPage = this.prayerView.actor;
        this.pageMap = {
            home: this.homePage, stats: this.statsPage, actions: this.actionsPage,
            clipboard: this.clipboardPage, timer: this.timerPage, prayer: this.prayerPage, shelf: this.shelfPage,
        };
        for (const page of Object.values(this.pageMap))
            this.pages.add_child(page);

        const tabs = new St.BoxLayout({style_class: 'gnomac-notch-tabs', x_align: Clutter.ActorAlign.CENTER});
        this.tabBar = tabs;
        this.tabButtons = [];
        [['user-home-symbolic', 'home'], ['utilities-system-monitor-symbolic', 'stats'],
            ['view-grid-symbolic', 'actions'], ['edit-paste-symbolic', 'clipboard'],
            ['alarm-symbolic', 'timer'], ['weather-clear-night-symbolic', 'prayer'],
            ['folder-symbolic', 'shelf']].forEach(([icon, id]) => {
            const button = new St.Button({style_class: 'gnomac-notch-tab', toggle_mode: true, can_focus: false,
                accessible_name: TAB_NAMES[id](), child: new St.Icon({icon_name: icon, icon_size: 13})});
            button.connect('clicked', () => this.emit('tab', id));
            press(button, {down: 0.85});
            tabs.add_child(button);
            this.tabButtons.push([id, button]);
        });
        this.dashboard.add_child(this.pages);
        this.dashboard.add_child(tabs);
        this.add_child(this.dashboard);

        // Only the resting row is on show when the island is first put on the
        // stage: St resolves styles and allocations for every visible actor, and
        // for the dashboard (calendar, pages, chips) that was most of the time
        // enabling the island took. _layout() shows each part when it is needed.
        for (const part of [this.media, this.hud, this.notice, this.dashboard])
            part.visible = false;
    }

    showTab(tab) {
        const order = this.tabButtons.map(([id]) => id);
        const direction = order.indexOf(tab) >= order.indexOf(this._shownTab ?? tab) ? 1 : -1;
        const changed = this._shownTab !== undefined && this._shownTab !== tab;
        for (const [id, page] of Object.entries(this.pageMap))
            page.visible = id === tab;
        for (const [id, button] of this.tabButtons)
            button.checked = id === tab;
        // Pages slide in from the side of the tab you moved towards.
        if (changed)
            slideIn(this.pageMap[tab], direction);
        this._shownTab = tab;
    }

    // Everything on the current page pops in, one piece after another.
    cascadeContent() {
        const page = this.pageMap[this._shownTab ?? 'home'];
        if (page)
            cascade(page.get_children(), {delay: 30});
    }

    // Fills `track` from its left edge up to `fraction` (0..1).
    setFill(fill, track, fraction) {
        const f = Math.min(1, Math.max(0, Number.isFinite(fraction) ? fraction : 0));
        fill.set_position(0, 0);
        fill.set_size(Math.round(track.width * f), track.height);
    }

    _control(iconName, size) {
        return press(new St.Button({
            style_class: 'gnomac-island-control',
            child: new St.Icon({icon_name: iconName, icon_size: size, x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER}),
            can_focus: true,
        }), {down: 0.82});
    }
});

export class DynamicIsland {
    constructor(extension) {
        this._extension = extension;
        this._settings = extension.getSettings();
        this._watcher = null;
        this._player = null;
        this._coverUrl = null;
        this._coverPath = null;
        this._mode = 'rest';
        this._noticeUntil = 0;
        this._noticeQueue = [];
        this._currentNotification = null;
        this._lastTrack = null;
        this._battery = null;
        this._workspaceUntil = 0;
        this._pinned = false;
        this._phase = 0;
        this._position = 0;
        this._length = 0;
        this._tick = dt => this._onTick(dt);
        this._signals = [];
        // How present each content group is (0..1). Content is never switched
        // on or off in the middle of a morph: it fades with the geometry, which
        // is what gates it (see _layout).
        this._presence = {rest: 1, hud: 0, notice: 0, dashboard: 0};
        this._pendingSize = null;
    }

    _activeContent() {
        switch (this._mode) {
        case 'dashboard': return 'dashboard';
        case 'notice':
        case 'date': return 'notice';
        case 'hud': return 'hud';
        }
        return 'rest';
    }

    _stepPresence(dt) {
        const active = this._activeContent();
        let moving = false;
        for (const key of Object.keys(this._presence)) {
            const target = key === active ? 1 : 0;
            const current = this._presence[key];
            if (current === target)
                continue;
            // Leaving content compresses first (fast); arriving content waits
            // for the geometry (it is gated in _layout) and rises calmly.
            const rate = target === 0 ? 1 / 0.14 : 1 / 0.22;
            const step = dt * rate;
            this._presence[key] = target > current ? Math.min(target, current + step) : Math.max(target, current - step);
            moving = true;
        }
        // The glass material follows the geometry a little later than the shape.
        const grow = this._grow ?? 0;
        const before = this.island._material ?? 0;
        let material = before + (grow - before) * (1 - Math.exp(-dt * 7));
        if (Math.abs(material - grow) < 0.005)
            material = grow;
        this.island._material = material;
        return moving || material !== grow;
    }

    // The island's personal settings, read once per (re)load.
    _readConfig() {
        const get = this._settings;
        const all = ['home', 'stats', 'actions', 'clipboard', 'timer', 'prayer', 'shelf'];
        let tabs = get.get_strv('island-tabs').filter(id => all.includes(id));
        // The Prayers tab exists only while the feature is on (it is off by
        // default), whatever the saved tab list says.
        const prayer = get.get_boolean('prayer-enabled');
        tabs = tabs.filter(id => id !== 'prayer');
        if (prayer)
            tabs.splice(tabs.includes('shelf') ? tabs.indexOf('shelf') : tabs.length, 0, 'prayer');
        if (!tabs.length)
            tabs = ['home'];
        let first = get.get_string('island-default-tab');
        if (!tabs.includes(first))
            first = tabs[0];
        const scale = get.get_double('island-scale');
        this._cfg = {
            trigger: get.get_string('island-open-trigger'),
            hoverDelay: get.get_int('island-hover-delay'),
            closeDelay: get.get_int('island-close-delay'),
            autoClose: get.get_int('island-autoclose-seconds'),
            restStyle: get.get_string('island-rest-style'),
            showClock: get.get_boolean('island-show-clock'),
            h24: get.get_boolean('island-clock-24h'),
            showBadge: get.get_boolean('island-show-badge'),
            showRing: get.get_boolean('island-show-timer-ring'),
            showMedia: get.get_boolean('island-show-media'),
            hud: get.get_boolean('island-hud'),
            hudMs: Math.round(get.get_double('island-hud-seconds') * 1000),
            noticeMs: get.get_int('island-notice-seconds') * 1000,
            liveEvents: get.get_boolean('island-live-events'),
            bounce: get.get_boolean('island-bounce'),
            cascade: get.get_boolean('island-cascade'),
            hideFullscreen: get.get_boolean('island-hide-fullscreen'),
            remember: get.get_boolean('island-remember-tab'),
            tabs,
            firstTab: first,
        };
        // Widths follow the scale; heights only for the open states, so the
        // folded notch keeps the height of the menu bar.
        this._sizes = {};
        for (const [mode, size] of Object.entries(SIZES)) {
            const folded = mode === 'rest' || mode === 'restBusy' || mode === 'hud';
            this._sizes[mode] = {
                width: Math.round(size.width * scale),
                height: folded ? size.height : Math.round(size.height * scale),
            };
        }
    }

    enable() {
        this._readConfig();
        startClipboard();
        this.island = new Island(this._settings);
        this.island.connect('destroy', () => (this._islandGone = true));
        Main.layoutManager.addTopChrome(this.island);

        // (a damping ratio of about 0.7: the island overshoots a little and settles, as Apple's does)
        // The second activity: with music on the left and the timer running, the timer is a bubble that leaves the
        // island on its right (Apple's minimal presentation), joined to it by a neck while they part.
        this._bubbleSpring = new Spring({stiffness: 240, damping: 16, value: 0});
        this._bubble = new St.DrawingArea({name: 'gnomacIslandBubble', reactive: false, visible: false});
        this._bubble.connect('repaint', area => this._drawBubble(area));
        Main.layoutManager.addTopChrome(this._bubble);
        this._width = new Spring({stiffness: 330, damping: 25, value: this._sizes.rest.width});
        this._height = new Spring({stiffness: 300, damping: 24, value: this._sizes.rest.height});

        this.island.connect('notify::hover', () => this._onHover());
        this.island.connect('button-press-event', (_a, event) => {
            if (event.get_button() !== Clutter.BUTTON_PRIMARY)
                return Clutter.EVENT_PROPAGATE;
            this._longPressed = false;
            this._swipeFrom = event.get_coords()[1];
            this._swiped = false;
            // (a card on show is swiped, not opened, by a held press)
            if (this._mode === 'notice')
                return Clutter.EVENT_PROPAGATE;
            if (this._pressId)
                GLib.source_remove(this._pressId);
            this._pressId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, LONG_PRESS_MS, () => {
                this._pressId = 0;
                if (this.island && !this._islandGone && this._mode !== 'dashboard') {
                    this._longPressed = true;
                    this._pinned = true;
                    this._lastHover = GLib.get_monotonic_time();
                    this._update();
                }
                return GLib.SOURCE_REMOVE;
            });
            return Clutter.EVENT_PROPAGATE;
        });
        this.island.connect('motion-event', (_a, event) => {
            if (this._swipeFrom !== undefined && this._mode === 'notice' && !this._swiped &&
                this._swipeFrom - event.get_coords()[1] > SWIPE_PX) {
                this._swiped = true;
                this._dismissNotice();
            }
            return Clutter.EVENT_PROPAGATE;
        });
        this.island.connect('button-release-event', (_a, event) => {
            const trigger = this._cfg.trigger;
            this._swipeFrom = undefined;
            if (this._swiped) {
                this._swiped = false;
                return Clutter.EVENT_STOP;
            }
            if (this._pressId) {
                GLib.source_remove(this._pressId);
                this._pressId = 0;
            }
            // The press that opened the card is not also a click.
            if (this._longPressed) {
                this._longPressed = false;
                return Clutter.EVENT_STOP;
            }
            // A click on a notification opens what it is about, as in iOS.
            if (event.get_button() === Clutter.BUTTON_PRIMARY && this._openNotice())
                return Clutter.EVENT_STOP;
            if (event.get_button() === Clutter.BUTTON_PRIMARY && (trigger === 'click' || trigger === 'both')) {
                this._pinned = !this._pinned;
                this._lastHover = GLib.get_monotonic_time();
                this._update();
            }
            return Clutter.EVENT_STOP;
        });
        this._tab = this._cfg.firstTab;
        this.island.tabButtons.forEach(([id, button]) => (button.visible = this._cfg.tabs.includes(id)));
        this.island.tabBar.visible = this._cfg.tabs.length > 1;
        this.island.connect('tab', (_i, tab) => {
            this._tab = tab;
            this._refreshTab();
            this._update();
        });
        this.island.connect('open-prefs', () => {
            this._pinned = false;
            this._update();
            this._extension.openPreferences();
        });
        this._prayerAlerts = new PrayerAlerts(alert => this._onPrayerAlert(alert));
        this.island.connect('timer-changed', (_i, finished) => this._onTimer(finished));
        this.island.connect('close-request', () => {
            this._pinned = false;
            this._update();
        });
        this.island.showTab(this._tab);
        // Dropping a file on the notch puts it on the shelf.
        this.island._delegate = this;
        this.island.noticeAction.connect('clicked', () => this._runNoticeAction());
        this.island.prevButton.connect('clicked', () => this._skip(-1));
        this.island.playButton.connect('clicked', () => this._togglePlay());
        this.island.nextButton.connect('clicked', () => this._skip(1));
        this._wireSeek(this.island.track);
        this.island.mediaArt.connect('button-release-event', () => {
            this._raisePlayer();
            return Clutter.EVENT_STOP;
        });

        this._watchCharging();
        this._watchBluetooth();
        // The wheel turns the pages of the open card.
        this.island.connect('scroll-event', (_a, event) => this._onScroll(event));
        // Every MPRIS player, straight over D-Bus (see lib/mprisClient.js).
        this._watcher = new MprisWatcher(player => this._onPlayersChanged(player));
        this._watcher.start();

        this._connect(Main.messageTray, 'source-added', (_tray, source) => this._watchSource(source));
        for (const source of Main.messageTray.getSources?.() ?? [])
            this._watchSource(source);

        this._connect(global.workspace_manager, 'active-workspace-changed', () => this._showWorkspaces());
        this._connect(Main.layoutManager, 'monitors-changed', () => this._layout());
        this._connect(Main.overview, 'showing', () => this.island.hide());
        this._connect(Main.overview, 'hidden', () => {
            this._syncFullscreen();
            this._update();
        });
        this._connect(global.display, 'in-fullscreen-changed', () => this._syncFullscreen());

        this._clockId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
            // At shell shutdown the island dies before disable() runs.
            if (!this.island || this._islandGone)
                return GLib.SOURCE_REMOVE;
            this._syncContent();
            const idle = this._cfg.autoClose;
            if (this._pinned && idle > 0 && !this.island.hover &&
                GLib.get_monotonic_time() - (this._lastHover ?? 0) > idle * 1e6) {
                this._pinned = false;
                this._update();
            }
            // The prayer settings are about twelve keys: read once a second, and
            // only while the feature is on (it is off by default).
            const prayer = this._settings.get_boolean('prayer-enabled') ? readPrayerConfig(this._settings) : null;
            if (this._mode === 'dashboard') {
                if (this._hasMedia() && this._tab === 'home')
                    this._pollPosition();
                if (this._tab === 'stats')
                    this.island.statsView.update();
                if (this._tab === 'prayer' && prayer)
                    this.island.prayerView.update(prayer);
            }
            if (prayer)
                this._prayerAlerts?.tick(prayer, GLib.DateTime.new_now_local());
            else
                this._prayerAlerts?.reset();
            return GLib.SOURCE_CONTINUE;
        });

        // Route GNOME's volume/brightness OSD into the notch.
        if (this._cfg.hud)
            this._routeOsd(Main.osdWindowManager);

        // Placed at once: the first tick comes a frame later, and until then the
        // island would sit in the top-left corner of the screen.
        this._layout();
        this._update();
    }

    _routeOsd(osd) {
        this._osdSaved = {show: osd.show, showAll: osd.showAll};
        osd.show = (icon, label, levels) => {
            const level = Object.values(levels ?? {}).find(Boolean);
            if (level && level.level !== undefined && level.level !== null)
                this._showHud(icon, level.level, level.maxLevel ?? 1);
            else
                this._osdSaved.show.call(osd, icon, label, levels);
        };
        osd.showAll = (icon, label, level, maxLevel) => {
            if (level !== undefined && level !== null)
                this._showHud(icon, level, maxLevel ?? 1);
            else
                this._osdSaved.showAll.call(osd, icon, label, level, maxLevel);
        };
    }

    // The island steps aside over a full-screen window (optional).
    _syncFullscreen() {
        if (!this.island || this._islandGone)
            return;
        const fullscreen = this._cfg.hideFullscreen &&
            global.display.get_monitor_in_fullscreen(Main.layoutManager.primaryIndex);
        this.island.visible = !fullscreen && !Main.overview.visible;
    }

    // Hover opens the dashboard after `hoverDelay` ms, and closes it
    // `closeDelay` ms after the pointer leaves; clicking is handled apart.
    _onHover() {
        if (!this.island || this._islandGone)
            return;
        const {trigger, hoverDelay, closeDelay} = this._cfg;
        for (const id of [this._hoverId, this._leaveId]) {
            if (id)
                GLib.source_remove(id);
        }
        this._hoverId = this._leaveId = 0;
        if (this.island.hover)
            this._lastHover = GLib.get_monotonic_time();
        if (trigger !== 'hover' && trigger !== 'both') {
            this._update();
            return;
        }
        const set = open => {
            this._hoverOpen = open;
            this._update();
        };
        const delayed = (ms, open) => {
            if (ms <= 0) {
                set(open);
                return 0;
            }
            return GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
                if (open)
                    this._hoverId = 0;
                else
                    this._leaveId = 0;
                if (this.island && !this._islandGone)
                    set(open);
                return GLib.SOURCE_REMOVE;
            });
        };
        if (this.island.hover)
            this._hoverId = delayed(hoverDelay, true);
        else
            this._leaveId = delayed(closeDelay, false);
    }

    // Pages that read live state refresh when they come into view.
    _refreshTab() {
        const island = this.island;
        if (!island || this._islandGone)
            return;
        if (this._tab === 'actions')
            island.actionsView.refresh();
        else if (this._tab === 'stats')
            island.statsView.update();
        else if (this._tab === 'clipboard')
            island.clipboardView.refresh();
        else if (this._tab === 'prayer')
            island.prayerView.update(readPrayerConfig(this._settings));
    }

    // A short squash-and-stretch: the notch "breathes" when something arrives.
    _bounce() {
        const island = this.island;
        if (!island || this._islandGone || !this._cfg.bounce)
            return;
        island.set_pivot_point(0.5, 0);
        island.remove_all_transitions();
        island.set_scale(1.06, 0.94);
        island.ease({scale_x: 1, scale_y: 1, duration: 520, mode: Clutter.AnimationMode.EASE_OUT_ELASTIC});
    }

    handleDragOver() {
        if (!this._cfg.tabs.includes('shelf'))
            return 0; // DragMotionResult.NO_DROP
        this._pinned = true;
        this._lastHover = GLib.get_monotonic_time();
        this._keepTab = true;
        this._tab = 'shelf';
        this._update();
        return 1; // DragMotionResult.COPY_DROP
    }

    acceptDrop(source) {
        const uri = source?.file?.get_uri?.() ?? source?.uri;
        if (uri)
            this.island.shelf.add(uri);
        return !!uri;
    }

    _onTimer(finished = false) {
        if (!this.island || this._islandGone)
            return;
        const timer = this.island.timer;
        this.island.ring.visible = timer.running && this._mode === 'rest' && this._cfg.showRing && !this._bubbleWanted();
        this.island.ring.queue_repaint();
        this._bubble?.queue_repaint();
        if (finished) {
            const body = {
                focus: t('Back to focus.', 'On reprend la concentration.'),
                short: t('Time for a short break.', 'C’est l’heure d’une pause courte.'),
                long: t('Time for a long break. Well done!', 'Pause longue : bien joué !'),
            }[timer.phase];
            Main.notify(t('Pomodoro', 'Pomodoro'), body);
            try {
                global.display.get_sound_player().play_from_theme('complete', 'Pomodoro', null);
            } catch {}
        }
        this._update();
    }

    // A prayer time (or its reminder) came: a notification, which the island
    // shows like any other, plus an optional short sound.
    _onPrayerAlert({key, at, kind}) {
        if (!this.island || this._islandGone)
            return;
        const config = readPrayerConfig(this._settings);
        const name = PRAYER_NAMES[key]();
        const time = formatHours(at.get_hour() + at.get_minute() / 60, config.h24);
        const place = config.city ? ` · ${config.city}` : '';
        let title;
        if (kind === 'before') {
            title = t(`${name} in ${config.before} min`, `${name} dans ${config.before} min`);
        } else if (key === 'sunrise') {
            title = t('Sunrise', 'Lever du soleil');
        } else {
            // French elision: « l’heure d’Asr », « l’heure de Fajr ».
            title = t(`Time for ${name}`, `C’est l’heure ${/^[AEIOUYÀÂÉÈ]/i.test(name) ? 'd’' : 'de '}${name}`);
        }
        if (!this._prayerSource) {
            this._prayerSource = new MessageTray.Source({title: t('Prayer times', 'Heures de prière'),
                iconName: 'weather-clear-night-symbolic'});
            this._prayerSource.connect('destroy', () => (this._prayerSource = null));
            Main.messageTray.add(this._prayerSource);
        }
        this._prayerSource.addNotification(new MessageTray.Notification({
            source: this._prayerSource, title, body: `${time}${place}`,
            gicon: new Gio.ThemedIcon({name: 'weather-clear-night-symbolic'})}));
        if (config.sound && kind === 'now') {
            try {
                global.display.get_sound_player().play_from_theme('complete', 'Prayer time', null);
            } catch {}
        }
    }

    _showHud(icon, level, maxLevel) {
        const island = this.island;
        if (!island || this._islandGone)
            return;
        island.hudIcon.gicon = icon;
        this._hudLevel = Math.max(0, Math.min(1, level / Math.max(1, maxLevel > 0 ? maxLevel : 1)));
        this._hudUntil = GLib.get_monotonic_time() + this._cfg.hudMs * 1000;
        this._update();
    }

    disable() {
        if (this._pressId) {
            GLib.source_remove(this._pressId);
            this._pressId = 0;
        }
        if (this._bubble) {
            Main.layoutManager.removeChrome(this._bubble);
            this._bubble.destroy();
            this._bubble = null;
        }
        for (const id of [this._hoverId, this._leaveId]) {
            if (id)
                GLib.source_remove(id);
        }
        this._hoverId = this._leaveId = 0;
        if (this._powerSub) {
            Gio.DBus.system.signal_unsubscribe(this._powerSub);
            this._powerSub = 0;
        }
        if (this._bluezSub) {
            Gio.DBus.system.signal_unsubscribe(this._bluezSub);
            this._bluezSub = 0;
        }
        if (this._trackTimer) {
            GLib.source_remove(this._trackTimer);
            this._trackTimer = 0;
        }
        this._noticeQueue = [];
        this._currentNotification = null;
        this._prayerAlerts = null;
        this._prayerSource?.destroy();
        this._prayerSource = null;
        this.island?.timer?.destroy();
        this.island?.clipboardView?.destroy();
        stopClipboard();
        this._bannerSettings = null;
        if (this._osdSaved) {
            Object.assign(Main.osdWindowManager, this._osdSaved);
            delete Main.osdWindowManager.show;
            delete Main.osdWindowManager.showAll;
            this._osdSaved = null;
        }
        getTicker().remove(this._tick);
        if (this._clockId) {
            GLib.source_remove(this._clockId);
            this._clockId = 0;
        }
        for (const [object, id] of this._signals) {
            try {
                object.disconnect(id);
            } catch {}
        }
        this._signals = [];
        this._watcher?.stop();
        this._watcher = null;
        destroyCovers();
        this._player = null;
        if (this._pollTimeout) {
            GLib.source_remove(this._pollTimeout);
            this._pollTimeout = 0;
        }
        if (this.island) {
            if (!this._islandGone) {
                this.island.remove_all_transitions();
                Main.layoutManager.removeChrome(this.island);
                this.island.destroy();
            }
            this.island = null;
        }
    }

    _connect(object, signal, callback) {
        this._signals.push([object, object.connect(signal, callback)]);
    }

    // A player appeared, changed or went: the island follows the best one.
    _onPlayersChanged(player) {
        if (!this._watcher || this._islandGone)
            return;
        const best = this._watcher.best(this._player);
        if (best !== this._player) {
            this._player = best;
            this._lastTrack = null;
            this._coverUrl = null;
            this._coverPath = null;
            this._position = 0;
            this._length = 0;
            this._pollSoon();
        } else if (player === this._player) {
            this._pollSoon();
        }
        this._update();
    }

    _hasMedia() {
        return !!this._player?.hasMedia;
    }

    // The player's own icon (Spotify, Firefox…): from its desktop entry, else
    // from the name it registered on the bus.
    _playerIcon(player) {
        const apps = Shell.AppSystem.get_default();
        const names = [player.desktopEntry, player.busName.replace('org.mpris.MediaPlayer2.', '').replace(/\.instance.*$/, '')]
            .filter(Boolean);
        for (const name of names) {
            const app = apps.lookup_app(`${name}.desktop`) ?? apps.lookup_app(name) ??
                apps.lookup_app(`org.${name}.desktop`);
            if (app)
                return app.get_icon();
        }
        return null;
    }

    _raisePlayer() {
        const player = this._player;
        if (!player)
            return;
        player.raise().then(raised => {
            if (raised || !player.desktopEntry)
                return;
            // Players without Raise: the application of the same name.
            Shell.AppSystem.get_default().lookup_app(`${player.desktopEntry}.desktop`)?.activate();
        });
    }

    // Plugging the charger in (or unplugging it) shows a short notice in the
    // island: the battery level and whether it is charging; so does the level
    // dropping to 20 % and 10 %. UPower's display device is the source;
    // without a battery nothing happens.
    _watchCharging() {
        const path = '/org/freedesktop/UPower/devices/DisplayDevice';
        const show = props => {
            const present = props.IsPresent?.deepUnpack?.() ?? props.IsPresent;
            const state = props.State?.deepUnpack?.() ?? props.State;
            const percent = Math.round(props.Percentage?.deepUnpack?.() ?? props.Percentage ?? NaN);
            if (!present || !Number.isFinite(percent))
                return;
            this._batteryEvent(percent, state === 1 || state === 4 || state === 5);
        };
        const read = () => Gio.DBus.system.call('org.freedesktop.UPower', path, 'org.freedesktop.DBus.Properties', 'GetAll',
            new GLib.Variant('(s)', ['org.freedesktop.UPower.Device']), null, Gio.DBusCallFlags.NONE, 1000, null, (conn, res) => {
                try {
                    if (!this._islandGone)
                        show(conn.call_finish(res).deepUnpack()[0]);
                } catch {}
            });
        try {
            read();
            this._powerSub = Gio.DBus.system.signal_subscribe('org.freedesktop.UPower', 'org.freedesktop.DBus.Properties',
                'PropertiesChanged', path, null, Gio.DBusSignalFlags.NONE, () => read());
        } catch {}
    }

    // One reading of the battery. The first only becomes the reference; the
    // next ones announce a change of charger or a drop under 20 % / 10 %.
    _batteryEvent(percent, charging) {
        const previous = this._battery;
        this._battery = {percent, charging};
        if (!previous || !this._cfg?.liveEvents || !this.island || this._islandGone)
            return;
        const level = Math.min(100, Math.max(0, Math.round(percent / 10) * 10));
        if (previous.charging !== charging) {
            this._showNotice({
                title: charging ? t('Charging', 'En charge') : t('On battery', 'Sur batterie'),
                body: `${percent} %`,
                gicon: new Gio.ThemedIcon({name: charging ? `battery-level-${level}-charging-symbolic` : `battery-level-${level}-symbolic`}),
            });
            return;
        }
        const crossed = LOW_BATTERY.find(limit => previous.percent > limit && percent <= limit);
        if (!charging && crossed !== undefined) {
            this._showNotice({
                title: crossed <= 10 ? t('Battery very low', 'Batterie presque vide') : t('Low battery', 'Batterie faible'),
                body: t(`${percent} % left`, `${percent} % restant`),
                gicon: new Gio.ThemedIcon({name: `battery-level-${level}-symbolic`}),
            });
        }
    }

    // A Bluetooth device that connects (headphones, a speaker, a mouse) shows
    // its name and, when it reports it, its battery, like AirPods on an iPhone.
    _watchBluetooth() {
        try {
            this._bluezSub = Gio.DBus.system.signal_subscribe('org.bluez', 'org.freedesktop.DBus.Properties',
                'PropertiesChanged', null, 'org.bluez.Device1', Gio.DBusSignalFlags.NONE, (_c, _s, path, _i, _sig, params) => {
                    try {
                        const changed = params.deepUnpack()[1];
                        if (changed.Connected?.deepUnpack?.() === true)
                            this._bluetoothConnected(path);
                    } catch {}
                });
        } catch {}
    }

    _getAll(path, iface) {
        return new Promise(resolve => Gio.DBus.system.call('org.bluez', path, 'org.freedesktop.DBus.Properties', 'GetAll',
            new GLib.Variant('(s)', [iface]), null, Gio.DBusCallFlags.NONE, 1500, null, (conn, res) => {
                try {
                    resolve(conn.call_finish(res).deepUnpack()[0]);
                } catch {
                    resolve(null);
                }
            }));
    }

    async _bluetoothConnected(path) {
        const device = await this._getAll(path, 'org.bluez.Device1');
        if (!device || this._islandGone)
            return;
        const battery = await this._getAll(path, 'org.bluez.Battery1');
        const unpack = v => v?.deepUnpack?.() ?? v;
        this._onBluetoothDevice({
            name: unpack(device.Alias) ?? unpack(device.Name) ?? 'Bluetooth',
            icon: unpack(device.Icon),
            battery: battery ? unpack(battery.Percentage) : null,
        });
    }

    _onBluetoothDevice({name, icon, battery}) {
        if (!this._cfg?.liveEvents || !this.island || this._islandGone)
            return;
        const symbolic = icon ? `${icon}-symbolic` : 'bluetooth-symbolic';
        this._showNotice({
            title: name,
            body: Number.isFinite(battery) && battery !== null
                ? t(`Connected · battery ${battery} %`, `Connecté · batterie ${battery} %`)
                : t('Connected', 'Connecté'),
            gicon: new Gio.ThemedIcon({names: [symbolic, 'bluetooth-symbolic']}),
        });
    }

    _togglePlay() {
        const player = this._player;
        if (!player)
            return;
        // The icon answers at once; the player's own signal confirms it.
        const playing = player.status === 'Playing';
        this.island.playButton.child.icon_name = playing ? 'media-playback-start-symbolic' : 'media-playback-pause-symbolic';
        player.playPause().then(() => this._pollSoon());
    }

    // Previous / next track; when the player has none (a browser tab, a
    // podcast) the buttons jump 10 seconds instead, so they never do nothing.
    _skip(direction) {
        const player = this._player;
        if (!player)
            return;
        const control = skipControl(player, direction);
        if (!control.enabled)
            return;
        if (control.kind === 'skip')
            (direction > 0 ? player.next() : player.previous()).then(() => this._pollSoon());
        else
            this._seekBy(direction * 10 * 1e6);
    }

    _seekBy(offsetUs) {
        const player = this._player;
        if (!player)
            return;
        // The bar moves at once; the player confirms when asked again.
        this._position = Math.max(0, this._livePosition() + offsetUs);
        this._positionAt = GLib.get_monotonic_time();
        this._syncProgress();
        player.seekBy(offsetUs).then(() => this._pollSoon());
    }

    _seekTo(fraction) {
        const player = this._player;
        const length = this._length;
        if (!player || !length)
            return;
        const target = Math.round(Math.min(1, Math.max(0, fraction)) * length);
        this._position = target;
        this._positionAt = GLib.get_monotonic_time();
        this._syncProgress();
        player.setPosition(target).then(() => this._pollSoon());
    }

    // Click or drag on the progress bar.
    _wireSeek(track) {
        let dragging = false;
        const at = event => {
            const [x] = event.get_coords();
            const [ok, lx] = track.transform_stage_point(x, 0);
            return ok && track.width > 0 ? lx / track.width : 0;
        };
        track.connect('button-press-event', (_a, event) => {
            dragging = true;
            this._scrubbing = true;
            this._scrubTo(at(event));
            return Clutter.EVENT_STOP;
        });
        track.connect('motion-event', (_a, event) => {
            if (dragging)
                this._scrubTo(at(event));
            return dragging ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE;
        });
        track.connect('button-release-event', (_a, event) => {
            if (!dragging)
                return Clutter.EVENT_PROPAGATE;
            dragging = false;
            this._scrubbing = false;
            this._seekTo(at(event));
            return Clutter.EVENT_STOP;
        });
        track.connect('leave-event', () => {
            if (dragging) {
                dragging = false;
                this._scrubbing = false;
            }
        });
    }

    _scrubTo(fraction) {
        if (!this._length)
            return;
        this._position = Math.min(1, Math.max(0, fraction)) * this._length;
        this._positionAt = GLib.get_monotonic_time();
        this._syncProgress();
    }

    // Where the track is now: the last known position plus the time since.
    _livePosition() {
        const playing = this._player?.status === 'Playing';
        const since = playing && this._positionAt ? GLib.get_monotonic_time() - this._positionAt : 0;
        const position = this._position + since;
        return this._length ? Math.min(position, this._length) : position;
    }

    _pollSoon() {
        if (this._pollTimeout)
            GLib.source_remove(this._pollTimeout);
        this._pollTimeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
            this._pollTimeout = 0;
            this._pollPosition();
            return GLib.SOURCE_REMOVE;
        });
    }

    // Players do not announce the position while it moves: ask.
    async _pollPosition() {
        const player = this._player;
        if (!player)
            return;
        const position = await player.fetchPosition();
        if (this._player !== player || this._islandGone || !this.island)
            return;
        this._position = position;
        this._positionAt = GLib.get_monotonic_time();
        this._length = player.length;
        this._syncProgress();
    }

    _watchSource(source) {
        this._signals.push([source, source.connect('notification-added', (_src, notification) => {
            if (this._settings.get_boolean('island-notifications') && this._noticeAllowed(notification))
                this._showNotice(notification);
            this._update();
        })]);
        // A destroyed source is disposed: forget it so disable() does not
        // try to disconnect from it.
        source.connect('destroy', () => {
            this._signals = this._signals.filter(([object]) => object !== source);
        });
    }

    // The island follows the same choices as the shell's banners: Do Not
    // Disturb, an application set to "no banners", low-priority messages
    // (lib/noticeFilter.js).
    _noticeAllowed(notification) {
        try {
            this._bannerSettings ??= new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
            return shouldShowNotice({
                urgency: notification.urgency,
                doNotDisturb: !this._bannerSettings.get_boolean('show-banners'),
                sourceBanners: notification.source?.policy?.showBanners,
            });
        } catch (e) {
            logError(e, 'GNOMAC island: cannot read the notification settings');
            return true;
        }
    }

    // A notification arrives. While another one is still on screen it waits
    // its turn (up to five), instead of replacing it: nothing is lost, and the
    // card says how many are waiting ("+2"). A short one that is nearly done
    // is simply followed.
    _showNotice(notification) {
        if (!this.island || this._islandGone)
            return;
        const now = GLib.get_monotonic_time();
        if (this._mode === 'notice' && now < this._noticeUntil - 700000) {
            if (this._noticeQueue.length < MAX_QUEUED_NOTICES)
                this._noticeQueue.push(notification);
            this._syncNoticeCount();
            return;
        }
        this._presentNotice(notification);
    }

    _presentNotice(notification) {
        const island = this.island;
        if (!island || this._islandGone)
            return;
        island.noticeTitle.text = notification.title ?? '';
        island.noticeBody.text = (notification.body ?? '').replace(/\s+/g, ' ');
        island.noticeIcon.gicon = notification.gicon ?? notification.source?.icon ?? null;
        if (!island.noticeIcon.gicon)
            island.noticeIcon.icon_name = 'preferences-system-notifications-symbolic';
        // A cover is a picture, not a symbol: round its corners.
        island.noticeIcon.set_style(notification.rounded ? 'border-radius: 7px;' : null);
        // The first action, when its label is short enough to be a pill.
        const action = (notification.actions ?? []).find(a => a?.label && a.label.length <= 14);
        this._noticeAction = action ?? null;
        island.noticeAction.visible = !!action;
        island.noticeAction.label = action?.label ?? '';
        const urgent = notification.urgency === MessageTray.Urgency.CRITICAL;
        island.noticeBar.set_style(urgent ? 'background-color: rgb(255, 69, 58);' : null);
        this._currentNotification = notification;
        this._noticeStart = GLib.get_monotonic_time();
        this._noticeUntil = this._noticeStart + this._cfg.noticeMs * 1000;
        this._syncNoticeCount();
        this._update();
    }

    _syncNoticeCount() {
        const more = this._noticeQueue.length;
        this.island.noticeMore.visible = more > 0;
        this.island.noticeMore.text = `+${more}`;
    }

    // The pill of the card: the notification's own first action.
    _runNoticeAction() {
        const action = this._noticeAction;
        if (!action || this._mode !== 'notice')
            return;
        try {
            if (typeof action.activate === 'function')
                action.activate();
            else if (typeof action.callback === 'function')
                action.callback();
        } catch (e) {
            logError(e, 'GNOMAC island: cannot run the notification action');
        }
        this._noticeQueue = [];
        this._noticeUntil = 0;
        this._update();
    }

    // A swipe up (or a flick of the wheel) sends the card away; the next one in line takes its place.
    _dismissNotice() {
        if (this._mode !== 'notice')
            return false;
        if (this._noticeQueue.length) {
            this._presentNotice(this._noticeQueue.shift());
        } else {
            this._noticeUntil = 0;
            this._update();
        }
        getTicker().add(this._tick);
        return true;
    }

    // Clicking a notification opens what it is about (its own action, else its
    // application) and closes the card. Plain notices (charger, Bluetooth,
    // track) have nothing to open: the click then behaves as usual.
    _openNotice() {
        const notification = this._currentNotification;
        if (this._mode !== 'notice' || !notification)
            return false;
        const real = typeof notification.activate === 'function';
        const app = notification.source?.app;
        if (!real && !app)
            return false;
        try {
            if (real)
                notification.activate();
            else
                bringForward(app);
        } catch (e) {
            logError(e, 'GNOMAC island: cannot open the notification');
        }
        this._noticeQueue = [];
        this._noticeUntil = 0;
        this._update();
        return true;
    }

    // The mouse wheel (or two fingers) over the open card turns its pages.
    _onScroll(event) {
        if (this._mode !== 'dashboard')
            return Clutter.EVENT_PROPAGATE;
        const direction = event.get_scroll_direction();
        let step = 0;
        if (direction === Clutter.ScrollDirection.DOWN || direction === Clutter.ScrollDirection.RIGHT)
            step = 1;
        else if (direction === Clutter.ScrollDirection.UP || direction === Clutter.ScrollDirection.LEFT)
            step = -1;
        else if (direction === Clutter.ScrollDirection.SMOOTH) {
            const [dx, dy] = event.get_scroll_delta();
            step = Math.abs(dy) >= Math.abs(dx) ? Math.sign(dy) : Math.sign(dx);
        }
        // One page per gesture: a trackpad sends many small events.
        const now = GLib.get_monotonic_time();
        if (step && now - (this._lastScroll ?? 0) > 350000) {
            this._lastScroll = now;
            this._stepTab(step);
        }
        return Clutter.EVENT_STOP;
    }

    _stepTab(step) {
        const tabs = this._cfg.tabs;
        if (tabs.length < 2)
            return;
        const index = tabs.indexOf(this._tab);
        const next = tabs[(Math.max(0, index) + step + tabs.length) % tabs.length];
        this.island.emit('tab', next);
    }

    // A new track starts: a short card with the cover, title and artist, like
    // Apple Music's live notification. Not while the card is open, not after a
    // pause, and the first track of a session only becomes the reference.
    // It must also keep playing for a while (lib/trackNotice.js): a muted
    // preview that a web page starts when the mouse passes over a video is
    // published by the browser like a song, and is over after a few seconds.
    _trackKey(player) {
        return `${player.busName}|${player.title}|${player.artists.join(',')}`;
    }

    _checkTrack(player) {
        if (!this._cfg.liveEvents || !player?.hasMedia)
            return;
        // Nothing playing: a player that is still showing a preview or a
        // paused track keeps its reference, so the next real track is announced.
        if (player.status !== 'Playing')
            return;
        const key = this._trackKey(player);
        if (this._lastTrack === null) {
            this._lastTrack = key;
            return;
        }
        if (key === this._lastTrack)
            return;
        this._lastTrack = key;
        if (this._mode === 'dashboard' || !player.title)
            return;
        const settle = trackNoticeSettle({
            busName: player.busName,
            desktopEntry: player.desktopEntry,
            identity: player.identity,
            lengthUs: player.length,
        });
        if (settle === null)
            return;
        if (this._trackTimer)
            GLib.source_remove(this._trackTimer);
        // The cover is fetched in the background, and a browser tab has to
        // prove it is not a hover preview: wait, then check the same track
        // is still the one playing.
        this._trackTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, settle, () => {
            this._trackTimer = 0;
            if (!this.island || this._islandGone || this._player !== player)
                return GLib.SOURCE_REMOVE;
            if (!player.hasMedia || player.status !== 'Playing' || this._trackKey(player) !== key)
                return GLib.SOURCE_REMOVE;
            this._showNotice({
                title: player.title,
                body: player.artists.join(', ') || player.album,
                gicon: this._coverPath ? Gio.FileIcon.new(Gio.File.new_for_path(this._coverPath)) : this._playerIcon(player),
                rounded: !!this._coverPath,
            });
            return GLib.SOURCE_REMOVE;
        });
    }

    _showWorkspaces() {
        const manager = global.workspace_manager;
        const dots = this.island.dots;
        dots.destroy_all_children();
        const active = manager.get_active_workspace_index();
        for (let i = 0; i < manager.n_workspaces; i++) {
            dots.add_child(new St.Widget({
                style_class: i === active ? 'gnomac-notch-dot active' : 'gnomac-notch-dot',
                y_align: Clutter.ActorAlign.CENTER,
            }));
        }
        this._workspaceUntil = GLib.get_monotonic_time() + WORKSPACE_MS * 1000;
        this._update();
    }

    // The island's states, by name: collapsed, expanded, media, notification,
    // timer, volume, system. It moves between them on its two springs (width and
    // height): one shape that changes, never hidden and shown again.
    get state() {
        switch (this._mode) {
        case 'dashboard': return 'expanded';
        case 'notice': return 'notification';
        case 'hud': return 'volume';
        case 'date': return 'system';
        default:
            if (this._hasMedia() && this._cfg?.showMedia)
                return 'media';
            if (this.island?.timer.running && this._cfg?.showRing)
                return 'timer';
            return this._unread() > 0 && this._cfg?.showBadge ? 'system' : 'collapsed';
        }
    }

    _wantedMode() {
        if (GLib.get_monotonic_time() < this._noticeUntil)
            return 'notice';
        if (GLib.get_monotonic_time() < (this._hudUntil ?? 0))
            return 'hud';
        if (this._hoverOpen || this._pinned)
            return 'dashboard';
        return 'rest';
    }

    // The timer runs while music plays: the timer takes the bubble. Only folded (an open card shows everything).
    _bubbleWanted() {
        const island = this.island;
        return !!island && this._mode === 'rest' && this._cfg.showRing && this._cfg.showMedia &&
            island.timer.running && this._hasMedia();
    }

    // Where the bubble is: its drawing area starts at the island's right edge minus a margin; positions inside it.
    _drawBubble(area) {
        const cr = area.get_context();
        const s = Math.min(1.08, Math.max(0, this._bubbleSpring.value));
        const [w, h] = area.get_surface_size();
        if (s > 0.01 && this.island) {
            const radius = this._sizes.rest.height / 2;
            // the island's end, as a circle at its right edge, and the bubble, which travels out of it
            const home = [BUBBLE_MARGIN - radius, radius];
            const travel = radius + BUBBLE_GAP + BUBBLE / 2;
            const centre = [home[0] + travel * s, radius + 1];
            const r2 = (BUBBLE / 2) * Math.min(1, 0.55 + 0.45 * s);
            const neck = neckSegments(home, radius * 0.9, centre, r2, 1.35);   // (it lets go just before the bubble is out)
            cr.setSourceRGBA(0, 0, 0, 1);
            if (neck) {
                cr.moveTo(...neck.from);
                cr.curveTo(...neck.curve1.flat());
                cr.lineTo(...neck.line);
                cr.curveTo(...neck.curve2.flat());
                cr.closePath();
                cr.fill();
            }
            cr.arc(centre[0], centre[1], r2, 0, 2 * Math.PI);
            cr.fill();
            // the timer's ring and its glyph, on the black
            const timer = this.island.timer;
            const [cr_, cg, cb] = timer?.color ?? [1, 0.62, 0.04];
            const ring = r2 - 4;
            if (ring > 3) {
                cr.setLineWidth(2.4);
                cr.setSourceRGBA(1, 1, 1, 0.18 * s);
                cr.arc(centre[0], centre[1], ring, 0, 2 * Math.PI);
                cr.stroke();
                cr.setSourceRGBA(cr_, cg, cb, Math.min(1, s));
                cr.arc(centre[0], centre[1], ring, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * (timer?.fraction ?? 1));
                cr.stroke();
            }
        }
        cr.$dispose();
        void w;
        void h;
    }

    _unread() {
        let count = 0;
        for (const source of Main.messageTray.getSources?.() ?? [])
            count += source.unseenCount ?? 0;
        return count;
    }

    _syncContent() {
        const island = this.island;
        if (!island || this._islandGone)
            return;
        const now = GLib.DateTime.new_now_local();
        const showDots = GLib.get_monotonic_time() < this._workspaceUntil;
        island.dots.visible = showDots;
        island.clock.visible = !showDots && this._cfg.showClock;
        island.clock.text = now.format(this._cfg.h24 ? '%H:%M' : '%-I:%M %p');
        if (this._mode === 'date') {
            island.noticeIcon.gicon = null;
            island.noticeIcon.icon_name = 'x-office-calendar-symbolic';
            island.noticeTitle.text = now.format(this._cfg.h24 ? '%H:%M' : '%-I:%M %p');
            island.noticeBody.text = now.format('%A %-d %B');
        }

        island.calendar.update();
        island.showTab(this._cfg.tabs.includes(this._tab) ? this._tab : this._cfg.firstTab);
        // The Home page: while something plays it is the player and nothing
        // else (no calendar); otherwise the clock and chips, with the calendar.
        const media = this._hasMedia();
        island.homePlayer.visible = media;
        island.calendar.actor.visible = !media;
        island.idleHome.actor.visible = !media;
        if (this._mode === 'dashboard' && this._tab === 'home' && !media)
            island.idleHome.update();
        island.ring.visible = island.timer.running && this._mode === 'rest' && this._cfg.showRing && !this._bubbleWanted();
        const unread = this._unread();
        island.badge.visible = unread > 0 && this._cfg.showBadge;
        island.badgeLabel.text = String(unread);

        const player = this._player;
        island.restArt.visible = media && this._cfg.showMedia;
        island.bars.visible = media && this._cfg.showMedia;
        if (player && media) {
            this._checkTrack(player);
            this._syncCover(player);
            island.title.text = player.title || t('Unknown title', 'Titre inconnu');
            island.artist.text = player.artists.join(', ') || player.album;
            island.artist.visible = !!island.artist.text;
            island.appName.text = player.identity;
            const gicon = this._playerIcon(player);
            island.appIcon.gicon = gicon;
            island.appIcon.visible = !!gicon;
            island.playButton.child.icon_name = player.status === 'Playing'
                ? 'media-playback-pause-symbolic'
                : 'media-playback-start-symbolic';
            // A player with no track to skip (a browser tab) gets a 10 second
            // jump on these buttons instead of dead ones.
            // Each button on its own: previous needs a previous track (or seeking), next a next one.
            const back = skipControl(player, -1);
            const forward = skipControl(player, 1);
            island.prevButton.child.icon_name = back.kind === 'skip' ? 'media-skip-backward-symbolic' : 'media-seek-backward-symbolic';
            island.nextButton.child.icon_name = forward.kind === 'skip' ? 'media-skip-forward-symbolic' : 'media-seek-forward-symbolic';
            island.prevButton.reactive = back.enabled;
            island.nextButton.reactive = forward.enabled;
            island.prevButton.opacity = back.enabled ? 255 : 120;
            island.nextButton.opacity = forward.enabled ? 255 : 120;
        } else if (this._lastTrack !== null) {
            // The player stopped (a preview ended, a tab closed): the next
            // thing it plays starts a new session and is not announced as a
            // change of track.
            this._lastTrack = null;
            if (this._trackTimer) {
                GLib.source_remove(this._trackTimer);
                this._trackTimer = 0;
            }
        }
    }

    // The cover: found once per track (a web address is fetched into the
    // cache first, see lib/coverArt.js), then painted everywhere it shows.
    _syncCover(player) {
        const url = player.artUrl;
        if (url !== this._coverUrl) {
            this._coverUrl = url;
            this._coverPath = null;
            if (url) {
                coverFile(url).then(path => {
                    if (this._coverUrl !== url || this._islandGone || !this.island)
                        return;
                    this._coverPath = path;
                    this._paintCover(player);
                    coverAccent(path).then(color => {
                        if (this._coverUrl === url && !this._islandGone && this.island) {
                            this._accentTarget = color;
                            getTicker().add(this._tick);
                        }
                    });
                });
            } else {
                this._accentTarget = null;
                getTicker().add(this._tick);
            }
            this._paintCover(player);
        } else if (this._paintedPlayer !== player) {
            this._paintCover(player);
        }
    }

    _paintCover(player) {
        const island = this.island;
        if (!island || this._islandGone)
            return;
        this._paintedPlayer = player;
        const file = this._coverPath;
        island.mediaArt.set_style(artStyle(file, 112, 18));
        island.restArt.set_style(artStyle(file, 16, 8));
        // No cover: the player's icon (or a note) on the gradient.
        const gicon = this._playerIcon(player);
        island.mediaArtIcon.visible = !file;
        if (gicon)
            island.mediaArtIcon.gicon = gicon;
        else
            island.mediaArtIcon.icon_name = 'audio-x-generic-symbolic';
    }

    // The island takes the colour of the cover: it eases towards it (and fades back to white when there is none),
    // and paints the bars, the progress and the glow of the shape with it. True while it is still moving.
    _stepAccent(dt) {
        const island = this.island;
        const target = this._hasMedia() ? this._accentTarget : null;
        const k = 1 - Math.exp(-dt * 5);
        let moving = false;
        if (target) {
            if (!island._accent) {
                island._accent = [...target];
            } else {
                for (let i = 0; i < 3; i++) {
                    island._accent[i] += (target[i] - island._accent[i]) * k;
                    if (Math.abs(target[i] - island._accent[i]) > 0.004)
                        moving = true;
                }
            }
        }
        const goal = target ? 1 : 0;
        const before = island._accentK ?? 0;
        let strength = before + (goal - before) * k;
        if (Math.abs(goal - strength) < 0.01)
            strength = goal;
        moving = moving || strength !== goal;
        island._accentK = strength;
        if (!target && strength === 0)
            island._accent = null;
        // The colour is written to the style only when it changes by a visible step.
        const color = island._accent && strength > 0
            ? `rgb(${island._accent.map(c => Math.round(c * 255)).join(', ')})` : null;
        if (color !== this._accentCss) {
            this._accentCss = color;
            const bar = color ? `background-color: ${color};` : null;
            for (const actor of [...island.barActors, ...island.mediaBarActors])
                actor.set_style(bar);
            island.fill.set_style(bar);
        }
        return moving;
    }

    _syncProgress() {
        const island = this.island;
        if (!island || this._islandGone)
            return;
        const length = this._length;
        const position = this._livePosition();
        island.elapsed.text = formatTime(position);
        island.remaining.text = length ? `-${formatTime(length - position)}` : '';
        island._progress = length ? position / length : 0;
        island.setFill(island.fill, island.track, island._progress);
    }

    _update() {
        if (!this.island || this._islandGone)
            return;
        const mode = this._wantedMode();
        const changed = mode !== this._mode;
        const previous = this._mode;
        this._mode = mode;
        this._syncContent();
        if (changed && mode === 'dashboard') {
            // Back to the first tab on every opening, unless told to remember.
            if (!this._keepTab && !this._cfg.remember)
                this._tab = this._cfg.firstTab;
            this._keepTab = false;
            this._syncContent();
            this._refreshTab();
            // Opening the card: its content pops in one piece after another.
            if (this._cfg.cascade)
                this.island.cascadeContent();
        }
        // A notification makes the whole notch bounce, like Dynamic Island.
        if (changed && (mode === 'notice' || (previous === 'rest' && mode === 'hud')))
            this._bounce();
        if (changed && mode === 'media')
            this._pollPosition();
        const cfg = this._cfg;
        const busy = mode === 'rest' &&
            ((this._hasMedia() && cfg.showMedia) || (this.island.timer.running && cfg.showRing) ||
             (this._unread() > 0 && cfg.showBadge));
        const size = busy ? this._sizes.restBusy : this._sizes[mode];
        // "Hidden" folds the notch away at rest, "events" keeps it only while it
        // has something to show; it still reacts to hover and clicks.
        const hideAtRest = mode === 'rest' &&
            (cfg.restStyle === 'hidden' || (cfg.restStyle === 'events' && !busy));
        const wanted = hideAtRest ? 0 : 255;
        if (this._shownOpacity !== wanted) {
            this._shownOpacity = wanted;
            this.island.ease({opacity: wanted, duration: 220, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        }
        // Folding: the content compresses first, then the shape follows.
        const leaving = changed && ['dashboard', 'notice', 'date', 'hud'].includes(previous) &&
            size.width < this._width.target;
        if (leaving && St.Settings.get().enable_animations) {
            this._pendingSize = {size, at: GLib.get_monotonic_time() + 140000};
        } else {
            this._pendingSize = null;
            this._width.setTarget(size.width);
            this._height.setTarget(size.height);
        }
        getTicker().add(this._tick);
    }

    _onTick(dt) {
        if (!this.island || this._islandGone)
            return false;
        const now = GLib.get_monotonic_time();
        if (this._pendingSize && now >= this._pendingSize.at) {
            this._width.setTarget(this._pendingSize.size.width);
            this._height.setTarget(this._pendingSize.size.height);
            this._pendingSize = null;
        }
        this._width.step(dt);
        this._height.step(dt);
        this._bubbleSpring.setTarget(this._bubbleWanted() ? 1 : 0);
        this._bubbleSpring.step(dt);
        this._phase += dt;
        const presenceMoving = this._stepPresence(dt) | this._stepAccent(dt);
        // The notification on screen is done: the next one in line takes its place.
        if (this._mode === 'notice' && now >= this._noticeUntil && this._noticeQueue.length)
            this._presentNotice(this._noticeQueue.shift());
        if ((this._mode === 'hud' && now >= (this._hudUntil ?? 0)) ||
            (this._mode === 'notice' && now >= this._noticeUntil) ||
            (this.island.dots.visible && now >= this._workspaceUntil))
            this._update();

        this._layout();

        const playing = this._player?.status === 'Playing' && this._hasMedia();
        // The bar moves with the music, and is re-synced with the player every 2 s.
        if (this._mode === 'dashboard' && this._hasMedia() && !this._scrubbing) {
            this._syncProgress();
            if (playing && now - (this._positionAt ?? 0) > 2e6)
                this._pollPosition();
        }
        const timed = now < this._noticeUntil || now < this._workspaceUntil || now < (this._hudUntil ?? 0);
        return playing || timed || presenceMoving || !!this._pendingSize || !this._width.settled || !this._height.settled ||
            !this._bubbleSpring.settled;
    }

    _layoutBubble(monitor, islandWidth) {
        const bubble = this._bubble;
        if (!bubble)
            return;
        const shown = this._bubbleSpring.value > 0.01 || this._bubbleSpring.target > 0;
        bubble.visible = shown && this.island.visible;
        if (!bubble.visible)
            return;
        const right = this.island.x + islandWidth;
        const side = BUBBLE_MARGIN + BUBBLE_GAP + BUBBLE + 6;
        bubble.set_position(right - BUBBLE_MARGIN, monitor.y);
        bubble.set_size(side, this._sizes.rest.height + 6);
        bubble.opacity = this.island.opacity;
        bubble.queue_repaint();
    }

    _layout() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor || !this.island)
            return;
        const island = this.island;
        const width = Math.round(Math.max(this._sizes.rest.height, this._width.value));
        const height = Math.round(Math.max(this._sizes.rest.height, this._height.value));
        island.set_position(Math.round(monitor.x + (monitor.width - width) / 2), monitor.y);
        island.set_size(width, height);
        // The app menus fit themselves around the notch's folded width.
        if (this._mode === 'rest' || this._mode === 'hud')
            this._extension.onNotchResize?.(Math.round(this._width.target));
        island.shape.set_size(width, height);
        island.shape.queue_repaint();
        this._layoutBubble(monitor, width);

        const inner = width - 2 * EAR;
        const smooth = x => {
            const u = Math.min(1, Math.max(0, x));
            return u * u * (3 - 2 * u);
        };
        // How far the shape is towards its current target (0 folded .. 1 there):
        // arriving content only shows once the shape has mostly arrived.
        const restW = this._sizes.rest.width;
        const spanW = Math.max(1, this._width.target - restW);
        const arrived = Math.min(1, Math.max(0, (this._width.value - restW) / spanW));
        const gate = smooth((arrived - 0.45) / 0.4);
        const presence = this._presence;
        island.hud.set_position(EAR, 0);
        island.hud.set_size(inner, height);
        island.hud.opacity = Math.round(255 * presence.hud * (this._mode === 'hud' ? gate : 1));
        island.hud.visible = island.hud.opacity > 0;
        if (island.hud.visible)
            island.setFill(island.hudFill, island.hudTrack, this._hudLevel ?? 0);
        for (const child of [island.rest, island.media, island.notice]) {
            child.set_position(EAR, 0);
            child.set_size(inner, height);
        }

        const grow = Math.min(1, Math.max(0,
            (height - this._sizes.rest.height) / (this._sizes.notice.height - this._sizes.rest.height)));
        island.dashboard.set_position(EAR, 0);
        island.dashboard.set_size(inner, height);
        this._grow = grow;
        island.dashboard.opacity = Math.round(255 * presence.dashboard * (this._mode === 'dashboard' ? gate : 1));
        island.dashboard.visible = island.dashboard.opacity > 0;
        island.rest.opacity = Math.round(255 * presence.rest * (1 - smooth(grow * 2)));
        island.media.opacity = 0;
        const noticeNow = this._mode === 'notice' || this._mode === 'date';
        island.notice.opacity = Math.round(255 * presence.notice * (noticeNow ? gate : 1));
        // The hairline of the time left, only for a notification (not the date card).
        const total = Math.max(1, this._noticeUntil - (this._noticeStart ?? 0));
        const left = Math.min(1, Math.max(0, (this._noticeUntil - GLib.get_monotonic_time()) / total));
        island.noticeBar.visible = this._mode === 'notice' && island.notice.opacity > 0;
        if (island.noticeBar.visible) {
            island.noticeBar.set_size(Math.round((inner - 36) * left), 2);
            island.noticeBar.set_position(EAR + 18, height - 7);
            island.noticeBar.opacity = Math.round(island.notice.opacity * 0.55);
        }
        for (const child of [island.rest, island.media, island.notice])
            child.visible = child.opacity > 0;

        // The player card is not switched on, it unfolds: the cover grows from the left, the text slides in after it.
        const unfold = this._mode === 'dashboard' ? gate : 1;
        island.mediaArt.set_pivot_point(0, 0.5);
        const cover = 0.55 + 0.45 * unfold;
        island.mediaArt.set_scale(cover, cover);
        island._playerRows[1].translation_x = Math.round((1 - unfold) * -18);

        const playing = this._player?.status === 'Playing';
        const level = i => playing
            ? 0.3 + 0.7 * Math.abs(Math.sin(this._phase * (5.2 + i * 1.3) + i * 1.7))
            : 0.3;
        island.barActors.forEach((bar, i) => bar.set_height(Math.round(3 + 9 * level(i))));
        island.mediaBarActors.forEach((bar, i) => bar.set_height(Math.round(4 + 12 * level(i))));
    }
}
