// The desktop widgets drawn the way macOS 27 draws its own: a white analog clock with a black dial and an orange
// second hand, a battery ring with the percentage inside, a weather widget led by one big temperature, a reminders
// widget led by a count, a now-playing widget with the cover. Same contract as lib/widgetTypes.js:
// build(ctx) -> {actor, destroy?, update?, tick?, flush?}. A complete theme keeps the older builders
// (lib/widgetTypes.js picks them), so none of this is drawn with one on.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Mpris from 'resource:///org/gnome/shell/ui/mpris.js';

import {WeatherSource} from './weather.js';
import {COLORS, css, press} from './motion.js';
import {t} from './i18n.js';

const label = (text, styleClass) => {
    const l = new St.Label({text, style_class: styleClass});
    l.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
    return l;
};
const column = (params = {}) => new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true, y_expand: true, ...params});

// A drawing area that never paints a disposed widget.
function canvas(draw, params = {}) {
    const area = new St.DrawingArea({x_expand: true, y_expand: true, ...params});
    let alive = true;
    area.connect('destroy', () => (alive = false));
    area.connect('repaint', a => {
        if (!alive)
            return;
        const cr = a.get_context();
        const [w, h] = a.get_surface_size();
        try {
            draw(cr, w, h);
        } finally {
            cr.$dispose();
        }
    });
    return area;
}

// Text centred on a point, in cairo's own font (the number inside a ring).
function centred(cr, text, cx, cy, size, weight = 1) {
    cr.selectFontFace('Sans', 0, weight);
    cr.setFontSize(size);
    const e = cr.textExtents(text);
    cr.moveTo(cx - e.width / 2 - e.xBearing, cy - e.height / 2 - e.yBearing);
    cr.showText(text);
}

// -------------------------------------------------------------- clock

// A white dial with black marks, black hands and an orange second hand, as the Clock widget of macOS.
function buildClock({accent}) {
    const second = accent ?? COLORS.orange;
    const area = canvas((cr, w, h) => {
        const now = GLib.DateTime.new_now_local();
        const cx = w / 2;
        const cy = h / 2;
        const r = Math.min(w, h) / 2 - 10;
        // the dial and its soft shadow
        cr.setSourceRGBA(0, 0, 0, 0.18);
        cr.arc(cx, cy + 2, r + 1, 0, 2 * Math.PI);
        cr.fill();
        cr.setSourceRGBA(0.98, 0.98, 0.99, 1);
        cr.arc(cx, cy, r, 0, 2 * Math.PI);
        cr.fill();
        // sixty marks, the hours longer, the quarters carry the numerals
        for (let i = 0; i < 60; i++) {
            const a = i * Math.PI / 30;
            const hour = i % 5 === 0;
            const inner = r - (hour ? 12 : 7);
            cr.setLineWidth(hour ? 2.2 : 1);
            cr.setSourceRGBA(0.08, 0.08, 0.1, hour ? 0.95 : 0.4);
            cr.moveTo(cx + Math.sin(a) * inner, cy - Math.cos(a) * inner);
            cr.lineTo(cx + Math.sin(a) * (r - 4), cy - Math.cos(a) * (r - 4));
            cr.stroke();
        }
        cr.setSourceRGBA(0.08, 0.08, 0.1, 1);
        const numeralSize = Math.max(11, r * 0.2);
        for (const [text, a] of [['12', 0], ['3', 90], ['6', 180], ['9', 270]]) {
            const rad = a * Math.PI / 180;
            centred(cr, text, cx + Math.sin(rad) * (r - 25), cy - Math.cos(rad) * (r - 25), numeralSize);
        }
        const hand = (angle, length, width, tail, color) => {
            cr.setLineWidth(width);
            cr.setLineCap(1);
            cr.setSourceRGBA(color[0], color[1], color[2], 1);
            cr.moveTo(cx - Math.sin(angle) * tail, cy + Math.cos(angle) * tail);
            cr.lineTo(cx + Math.sin(angle) * length, cy - Math.cos(angle) * length);
            cr.stroke();
        };
        const sec = now.get_second() + now.get_microsecond() / 1e6;
        const min = now.get_minute() + sec / 60;
        const hours = (now.get_hour() % 12) + min / 60;
        hand(hours * Math.PI / 6, r * 0.5, 4.6, 0, [0.08, 0.08, 0.1]);
        hand(min * Math.PI / 30, r * 0.78, 3.4, 0, [0.08, 0.08, 0.1]);
        hand(sec * Math.PI / 30, r * 0.86, 1.4, r * 0.16, second);
        cr.setSourceRGBA(second[0], second[1], second[2], 1);
        cr.arc(cx, cy, 3.6, 0, 2 * Math.PI);
        cr.fill();
        cr.setSourceRGBA(0.98, 0.98, 0.99, 1);
        cr.arc(cx, cy, 1.2, 0, 2 * Math.PI);
        cr.fill();
    });
    const box = column();
    box.add_child(area);
    return {actor: box, update: () => area.queue_repaint(), tick: 1, flush: true};
}

// -------------------------------------------------------------- battery

const UPOWER = `<node><interface name="org.freedesktop.UPower.Device">
  <property name="Type" type="u" access="read"/>
  <property name="State" type="u" access="read"/>
  <property name="Percentage" type="d" access="read"/>
  <property name="IsPresent" type="b" access="read"/>
</interface></node>`;
const UPowerProxy = Gio.DBusProxy.makeProxyWrapper(UPOWER);

// The ring of the Battery widget: the percentage inside it, green, red when it is low.
function buildBattery() {
    let proxy = null;
    let proxyId = 0;
    let alive = true;
    const area = canvas((cr, w, h) => {
        const value = Math.min(1, Math.max(0, (proxy?.Percentage ?? 0) / 100));
        const charging = proxy?.State === 1;
        const cx = w / 2;
        const cy = h / 2 - 8;
        const r = Math.min(w, h - 22) / 2 - 8;
        cr.setLineWidth(9);
        cr.setSourceRGBA(1, 1, 1, 0.2);
        cr.arc(cx, cy, r, 0, 2 * Math.PI);
        cr.stroke();
        const color = value <= 0.2 && !charging ? COLORS.red : COLORS.green;
        cr.setSourceRGBA(color[0], color[1], color[2], 1);
        cr.setLineCap(1);
        cr.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * value);
        cr.stroke();
        cr.setSourceRGBA(1, 1, 1, 1);
        centred(cr, proxy ? `${Math.round(proxy.Percentage)}%` : '–', cx, cy, r * 0.5);
    });
    const caption = label('', 'gnomac-apple-caption');
    caption.x_align = Clutter.ActorAlign.CENTER;
    const box = column();
    box.add_child(area);
    box.add_child(caption);
    area.connect('destroy', () => (alive = false));
    const sync = () => {
        if (!proxy || !alive)
            return;
        const present = proxy.IsPresent && proxy.Type === 2;
        caption.text = !present ? t('Plugged in', 'Sur secteur')
            : (proxy.State === 1 ? t('Charging', 'En charge') : t('Battery', 'Batterie'));
        area.queue_repaint();
    };
    new UPowerProxy(Gio.DBus.system, 'org.freedesktop.UPower',
        '/org/freedesktop/UPower/devices/DisplayDevice', (p, error) => {
            if (error || !alive)
                return;
            proxy = p;
            proxyId = p.connect('g-properties-changed', sync);
            sync();
        });
    return {actor: box, destroy: () => {
        if (proxy && proxyId)
            proxy.disconnect(proxyId);
        proxy = null;
    }};
}

// -------------------------------------------------------------- weather

// The Weather widget: the place, one big temperature, the condition and the range of the day.
function buildWeather({settings, instance}) {
    const box = column();
    const place = label('', 'gnomac-apple-place');
    const temp = label('…', 'gnomac-apple-temp');
    const spacer = new St.Widget({y_expand: true});
    const icon = new St.Icon({icon_size: 20, style_class: 'gnomac-apple-icon'});
    const condition = label('', 'gnomac-apple-caption strong');
    const range = label('', 'gnomac-apple-caption');
    const sky = new St.BoxLayout({style_class: 'gnomac-apple-sky'});
    sky.add_child(icon);
    for (const child of [place, temp, spacer, sky, condition, range])
        box.add_child(child);
    const source = new WeatherSource({
        get_string: key => (key === 'widget-weather-city'
            ? (instance.options.city || settings.get_string('widget-weather-city')) : ''),
        get_boolean: key => settings.get_boolean(key),
    }, () => {
        const d = source.data;
        if (!d)
            return;
        place.text = d.city || '';
        temp.text = `${d.temp}°`;
        icon.icon_name = d.icon;
        condition.text = d.description;
        range.text = `${t('H', 'Max')} : ${d.high}°  ${t('L', 'Min')} : ${d.low}°`;
    });
    if (!settings.get_boolean('widget-weather'))
        place.text = t('Weather is off', 'Météo désactivée');
    source.start();
    return {actor: box, destroy: () => source.stop()};
}

// -------------------------------------------------------------- reminders

// The Reminders widget: a coloured disc, the count of what is left to do, then the list.
function buildReminders({settings, accent}) {
    const color = accent ?? COLORS.blue;
    const box = column();
    const head = new St.BoxLayout({style_class: 'gnomac-apple-head', x_expand: true});
    const disc = new St.Icon({icon_name: 'object-select-symbolic', icon_size: 16, style_class: 'gnomac-apple-disc'});
    disc.set_style(`background-color: ${css(color)};`);
    const count = label('0', 'gnomac-apple-count');
    head.add_child(disc);
    head.add_child(new St.Widget({x_expand: true}));
    head.add_child(count);
    const title = label(t('Reminders', 'Rappels'), 'gnomac-apple-title');
    title.set_style(`color: ${css(color)};`);
    const list = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, style_class: 'gnomac-widget-list'});
    const entry = new St.Entry({style_class: 'gnomac-widget-entry', hint_text: t('New reminder', 'Nouveau rappel'), can_focus: true});
    for (const child of [head, title, list, entry])
        box.add_child(child);
    const render = () => {
        list.destroy_all_children();
        const all = settings.get_strv('widget-reminders');
        count.text = String(all.length);
        for (const text of all.slice(-4)) {
            const row = new St.BoxLayout({style_class: 'gnomac-widget-reminder'});
            const done = press(new St.Button({style_class: 'gnomac-widget-check', can_focus: false}));
            done.set_style(`border-color: ${css(color)};`);
            done.connect('clicked', () => {
                const rest = settings.get_strv('widget-reminders');
                const index = rest.lastIndexOf(text);
                if (index >= 0)
                    rest.splice(index, 1);
                settings.set_strv('widget-reminders', rest);
                render();
            });
            row.add_child(done);
            row.add_child(new St.Label({text, style_class: 'gnomac-widget-text', y_align: Clutter.ActorAlign.CENTER}));
            list.add_child(row);
        }
    };
    entry.clutter_text.connect('activate', () => {
        const text = entry.text.trim();
        if (!text)
            return;
        settings.set_strv('widget-reminders', [...settings.get_strv('widget-reminders'), text]);
        entry.text = '';
        render();
    });
    render();
    // The list may be changed from elsewhere (another widget of the same kind, the preferences).
    const changed = settings.connect('changed::widget-reminders', () => {
        if (!box.is_finalized?.())
            render();
    });
    return {actor: box, destroy: () => settings.disconnect(changed)};
}

// -------------------------------------------------------------- now playing

// The Now Playing widget: the cover on the left, the title and the artist, the three buttons.
function buildMusic() {
    const row = new St.BoxLayout({x_expand: true, y_expand: true, style_class: 'gnomac-apple-music'});
    const art = new St.Widget({style_class: 'gnomac-apple-cover'});
    art.set_size(72, 72);
    art.y_align = Clutter.ActorAlign.CENTER;
    const note = new St.Icon({icon_name: 'audio-x-generic-symbolic', icon_size: 28, x_align: Clutter.ActorAlign.CENTER,
        y_align: Clutter.ActorAlign.CENTER, x_expand: true, y_expand: true, style_class: 'gnomac-apple-note'});
    art.add_child(note);
    const text = column({y_align: Clutter.ActorAlign.CENTER});
    const title = label('', 'gnomac-apple-song');
    const artist = label('', 'gnomac-apple-caption');
    const controls = new St.BoxLayout({style_class: 'gnomac-widget-music-controls'});
    let player = null;
    const button = (icon, action) => {
        const b = press(new St.Button({style_class: 'gnomac-widget-music-button', can_focus: false,
            child: new St.Icon({icon_name: icon, icon_size: 16})}));
        b.connect('clicked', () => action());
        controls.add_child(b);
        return b;
    };
    button('media-skip-backward-symbolic', () => player?.previous());
    const play = button('media-playback-start-symbolic', () => player?.playPause());
    button('media-skip-forward-symbolic', () => player?.next());
    for (const child of [title, artist, controls])
        text.add_child(child);
    row.add_child(art);
    row.add_child(text);
    const source = new Mpris.MprisSource();
    const sync = () => {
        if (title.is_finalized?.())
            return;
        const active = !!player && player.canPlay;
        title.text = active ? (player.trackTitle || t('Unknown title', 'Titre inconnu')) : t('Not playing', 'Aucune lecture');
        artist.text = active ? (player.trackArtists ?? []).join(', ') : '';
        play.child.icon_name = active && player.status === 'Playing'
            ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic';
        const cover = active ? player.trackCoverUrl : null;
        art.set_style(cover ? `background-image: url("${cover}"); background-size: 72px 72px;` : null);
        note.visible = !cover;
    };
    const watch = p => {
        p.connectObject('changed', () => {
            if (p.status === 'Playing' || !player)
                player = p;
            sync();
        }, row);
        if (p.status === 'Playing' || !player)
            player = p;
        sync();
    };
    const ids = [
        source.connect('player-added', (_s, p) => watch(p)),
        source.connect('player-removed', () => {
            player = source.players.find(p => p.status === 'Playing') ?? source.players[0] ?? null;
            sync();
        }),
    ];
    source.players.forEach(watch);
    sync();
    return {actor: row, destroy: () => ids.forEach(id => source.disconnect(id))};
}

export const APPLE_BUILDERS = {
    analog: buildClock,
    battery: buildBattery,
    weather: buildWeather,
    reminders: buildReminders,
    music: buildMusic,
};
