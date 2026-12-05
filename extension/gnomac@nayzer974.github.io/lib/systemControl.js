// The system behind SYSTEM CONTROL (modules/systemControl.js): the state of the machine read from
// where it really lives, and the actions that change it.
//
//   Wi-Fi, VPN         NetworkManager (system bus)
//   Bluetooth          BlueZ (system bus)
//   Power profile      power-profiles-daemon (system bus)
//   Volume, input, outputs   the shell's own mixer (Gvc)
//   Brightness         gnome-settings-daemon (session bus)
//   Do not disturb, night light, theme profile, HUD marks   GSettings
//   Lock, suspend, power off   the shell's SystemActions (they ask what GNOME asks)
//
// Everything is asynchronous (the shell never waits for a service). A control that cannot be
// reached (no service, no adapter, no VPN configured) is `available: false`: the panel says so
// and does nothing, it never pretends.
//
// TEST SESSIONS. The test shell isolates the session bus and the settings, but NOT the system bus
// nor the sound: they are the machine's own. So when the environment variable GNOMAC_SMOKE is set
// (the test harness sets it, nothing else does) every action that would change the machine is
// only RECORDED in `simulated` and written to the journal: the reading stays real, the writing
// does not happen.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {getDefault as getSystemActions} from 'resource:///org/gnome/shell/misc/systemActions.js';
import {getMixerControl} from 'resource:///org/gnome/shell/ui/status/volume.js';

import {sampler} from './sysread.js';

const NM = 'org.freedesktop.NetworkManager';
const BLUEZ = 'org.bluez';
const PROPS = 'org.freedesktop.DBus.Properties';
const PPD_NAMES = [['net.hadess.PowerProfiles', '/net/hadess/PowerProfiles'], ['org.freedesktop.UPower.PowerProfiles', '/org/freedesktop/UPower/PowerProfiles']];
const GSD = ['org.gnome.SettingsDaemon.Power', '/org/gnome/SettingsDaemon/Power', 'org.gnome.SettingsDaemon.Power.Screen'];

export const DRY_RUN = !!GLib.getenv('GNOMAC_SMOKE');

// A D-Bus call as a promise. `reply` is a GVariantType string (or null for "any").
function call(bus, name, path, iface, method, params = null, reply = null) {
    return new Promise((resolve, reject) => {
        try {
            bus.call(name, path, iface, method, params, reply ? new GLib.VariantType(reply) : null, Gio.DBusCallFlags.NONE, 4000, null, (b, result) => {
                try {
                    resolve(b.call_finish(result));
                } catch (e) {
                    reject(e);
                }
            });
        } catch (e) {
            reject(e);
        }
    });
}

const getProp = async (bus, name, path, iface, prop) => (await call(bus, name, path, PROPS, 'Get', new GLib.Variant('(ss)', [iface, prop]), '(v)')).deepUnpack()[0].deepUnpack();
const setProp = (bus, name, path, iface, prop, variant) => call(bus, name, path, PROPS, 'Set', new GLib.Variant('(ssv)', [iface, prop, variant]), null);

export class SystemControl {
    // `own`: the GNOMAC settings; the others are opened here (a schema that is missing is just unavailable).
    constructor(own) {
        this._own = own;
        this._schemas = new Map();
        this.simulated = [];            // what a test session was asked to do (see the header)
        this._simulatedState = new Map();
        this._vpnPaths = [];
        this._activeVpn = null;
        this._wantLink = false;
    }

    _gsettings(id) {
        if (!this._schemas.has(id)) {
            let settings = null;
            try {
                const schema = Gio.SettingsSchemaSource.get_default()?.lookup(id, true);
                if (schema)
                    settings = new Gio.Settings({settings_schema: schema});
            } catch {
                settings = null;
            }
            this._schemas.set(id, settings);
        }
        return this._schemas.get(id);
    }

    _key(id, key) {
        const settings = this._gsettings(id);
        return settings && settings.settings_schema.has_key(key) ? settings : null;
    }

    // An action that changes the machine: run it, or (test session) only record it.
    _act(label, fn) {
        if (DRY_RUN) {
            this.simulated.push(label);
            console.log(`GNOMAC CONTROL (simulated, not executed): ${label}`);
            return Promise.resolve();
        }
        return Promise.resolve().then(fn).catch(e => logError(e, `GNOMAC control: ${label}`));
    }

    open() {
        if (!this._wantLink) {
            sampler.wantLink++;
            this._wantLink = true;
        }
    }

    close() {
        if (this._wantLink) {
            sampler.wantLink = Math.max(0, sampler.wantLink - 1);
            this._wantLink = false;
        }
    }

    // ------------------------------------------------------------------ reading: everything at once

    async read() {
        const s = {};
        const sim = id => this._simulatedState.get(id);
        const guard = async (id, fn) => {
            try {
                s[id] = sim(id) ?? await fn();
            } catch {
                s[id] = {available: false};
            }
        };
        await Promise.all([
            guard('wifi', () => this._readWifi()),
            guard('bluetooth', () => this._readBluetooth()),
            guard('vpn', () => this._readVpn()),
            guard('saver', () => this._readSaver()),
            guard('brightness', () => this._readBrightness()),
        ]);
        s.dnd = this._readDnd();
        s.night = this._readNight();
        s.volume = this._readStream('sink');
        s.mic = this._readStream('source');
        s.output = this._readOutput();
        s.profileDaemon = await this._readPowerProfile().catch(() => ({available: false}));
        s.theme = this._readThemeProfile();
        s.hud = this._readToggle(this._own, 'theme-ornaments');
        s.notifications = this._readToggle(this._own, 'enable-notifications');
        const actions = getSystemActions();
        s.actions = {lock: !!actions.canLockScreen, suspend: !!actions.canSuspend, poweroff: !!actions.canPowerOff};
        return s;
    }

    _readToggle(settings, key) {
        return settings?.settings_schema.has_key(key) ? {available: true, on: settings.get_boolean(key)} : {available: false};
    }

    // ------------------------------------------------------------------ Wi-Fi (NetworkManager)

    async _readWifi() {
        const bus = Gio.DBus.system;
        const radio = await getProp(bus, NM, '/org/freedesktop/NetworkManager', NM, 'WirelessEnabled');
        const ssid = sampler.get().link?.ssid ?? '';
        return {available: true, on: !!radio, detail: radio ? ssid : ''};
    }

    setWifi(on) {
        this._simulatedState.delete('wifi');
        const run = () => setProp(Gio.DBus.system, NM, '/org/freedesktop/NetworkManager', NM, 'WirelessEnabled', new GLib.Variant('b', !!on));
        if (DRY_RUN)
            this._simulatedState.set('wifi', {available: true, on: !!on, detail: on ? 'SIMULÉ' : ''});
        return this._act(`Wi-Fi ${on ? 'on' : 'off'}`, run);
    }

    // ------------------------------------------------------------------ VPN (NetworkManager)

    async _readVpn() {
        const bus = Gio.DBus.system;
        const list = (await call(bus, NM, '/org/freedesktop/NetworkManager/Settings', 'org.freedesktop.NetworkManager.Settings', 'ListConnections', null, '(ao)')).deepUnpack()[0];
        const vpns = [];
        for (const path of list) {
            try {
                const settings = (await call(bus, NM, path, 'org.freedesktop.NetworkManager.Settings.Connection', 'GetSettings', null, '(a{sa{sv}})')).recursiveUnpack()[0];
                if (['vpn', 'wireguard'].includes(settings.connection?.type))
                    vpns.push({path, name: settings.connection.id});
            } catch {
                // a connection the user may not read: not a VPN of the user's
            }
        }
        this._vpnPaths = vpns;
        const actives = await getProp(bus, NM, '/org/freedesktop/NetworkManager', NM, 'ActiveConnections');
        let active = null;
        for (const path of actives) {
            const conn = await getProp(bus, NM, path, 'org.freedesktop.NetworkManager.Connection.Active', 'Connection');
            const found = vpns.find(v => v.path === conn);
            if (found) {
                active = {...found, activePath: path};
                break;
            }
        }
        this._activeVpn = active;
        if (!vpns.length)
            return {available: false};
        return {available: true, on: !!active, detail: active ? active.name : vpns[0].name};
    }

    setVpn(on) {
        this._simulatedState.delete('vpn');
        const vpn = this._activeVpn ?? this._vpnPaths[0];
        if (!vpn)
            return Promise.resolve();
        const bus = Gio.DBus.system;
        const run = () => (on
            ? call(bus, NM, '/org/freedesktop/NetworkManager', NM, 'ActivateConnection', new GLib.Variant('(ooo)', [vpn.path, '/', '/']), '(o)')
            : call(bus, NM, '/org/freedesktop/NetworkManager', NM, 'DeactivateConnection', new GLib.Variant('(o)', [vpn.activePath]), null));
        if (DRY_RUN)
            this._simulatedState.set('vpn', {available: true, on: !!on, detail: vpn.name});
        return this._act(`VPN "${vpn.name}" ${on ? 'on' : 'off'}`, run);
    }

    // ------------------------------------------------------------------ Bluetooth (BlueZ)

    async _adapterPath() {
        const objects = (await call(Gio.DBus.system, BLUEZ, '/', 'org.freedesktop.DBus.ObjectManager', 'GetManagedObjects', null, '(a{oa{sa{sv}}})')).deepUnpack()[0];
        return Object.keys(objects).find(path => 'org.bluez.Adapter1' in objects[path]) ?? null;
    }

    async _readBluetooth() {
        const path = await this._adapterPath();
        if (!path)
            return {available: false};
        const powered = await getProp(Gio.DBus.system, BLUEZ, path, 'org.bluez.Adapter1', 'Powered');
        return {available: true, on: !!powered};
    }

    setBluetooth(on) {
        this._simulatedState.delete('bluetooth');
        if (DRY_RUN)
            this._simulatedState.set('bluetooth', {available: true, on: !!on});
        return this._act(`Bluetooth ${on ? 'on' : 'off'}`, async () => {
            const path = await this._adapterPath();
            if (path)
                await setProp(Gio.DBus.system, BLUEZ, path, 'org.bluez.Adapter1', 'Powered', new GLib.Variant('b', !!on));
        });
    }

    // ------------------------------------------------------------------ power profile

    async _ppd() {
        for (const [name, path] of PPD_NAMES) {
            try {
                const value = await getProp(Gio.DBus.system, name, path, name, 'ActiveProfile');
                return {name, path, value};
            } catch {
                // the next name
            }
        }
        throw new Error('no power-profiles-daemon');
    }

    async _readSaver() {
        const ppd = await this._ppd();
        return {available: true, on: ppd.value === 'power-saver'};
    }

    async _readPowerProfile() {
        const ppd = await this._ppd();
        const profiles = (await getProp(Gio.DBus.system, ppd.name, ppd.path, ppd.name, 'Profiles')).map(p => p.Profile?.deepUnpack?.() ?? p.Profile);
        return {available: true, value: this._simulatedState.get('profileDaemon') ?? ppd.value, options: profiles.length ? profiles : ['power-saver', 'balanced']};
    }

    setPowerProfile(value) {
        this._simulatedState.delete('saver');
        if (DRY_RUN) {
            this._simulatedState.set('profileDaemon', value);
            this._simulatedState.set('saver', {available: true, on: value === 'power-saver'});
        }
        return this._act(`Power profile ${value}`, async () => {
            const ppd = await this._ppd();
            await setProp(Gio.DBus.system, ppd.name, ppd.path, ppd.name, 'ActiveProfile', new GLib.Variant('s', value));
        });
    }

    // ------------------------------------------------------------------ brightness (gnome-settings-daemon)

    async _readBrightness() {
        const value = await getProp(Gio.DBus.session, GSD[0], GSD[1], GSD[2], 'Brightness');
        return value < 0 ? {available: false} : {available: true, value: value / 100};
    }

    setBrightness(value) {
        const percent = Math.round(Math.max(0, Math.min(1, value)) * 100);
        return this._act(`Brightness ${percent} %`, () => setProp(Gio.DBus.session, GSD[0], GSD[1], GSD[2], 'Brightness', new GLib.Variant('i', percent)));
    }

    // ------------------------------------------------------------------ sound (the shell's mixer)

    _readStream(kind) {
        try {
            const mixer = getMixerControl();
            const stream = kind === 'sink' ? mixer.get_default_sink() : mixer.get_default_source();
            if (!stream)
                return {available: false};
            const key = kind === 'sink' ? 'volume' : 'mic';
            const sim = this._simulatedState.get(key);
            return {available: true, value: sim ?? Math.min(1, stream.volume / mixer.get_vol_max_norm()), muted: !!stream.is_muted};
        } catch {
            return {available: false};
        }
    }

    setStreamVolume(kind, value) {
        const v = Math.max(0, Math.min(1, value));
        const key = kind === 'sink' ? 'volume' : 'mic';
        if (DRY_RUN)
            this._simulatedState.set(key, v);
        return this._act(`${kind === 'sink' ? 'Volume' : 'Microphone'} ${Math.round(v * 100)} %`, () => {
            const mixer = getMixerControl();
            const stream = kind === 'sink' ? mixer.get_default_sink() : mixer.get_default_source();
            if (!stream)
                return;
            stream.volume = v * mixer.get_vol_max_norm();
            stream.push_volume();
        });
    }

    _readOutput() {
        try {
            const mixer = getMixerControl();
            const sinks = mixer.get_sinks();
            const current = mixer.get_default_sink();
            if (!sinks.length || !current)
                return {available: false};
            const names = sinks.map(s => s.get_description() || s.get_name());
            const sim = this._simulatedState.get('output');
            const index = sim ?? Math.max(0, sinks.findIndex(s => s.get_id() === current.get_id()));
            return {available: true, names, index};
        } catch {
            return {available: false};
        }
    }

    setOutput(index) {
        if (DRY_RUN)
            this._simulatedState.set('output', index);
        return this._act(`Audio output #${index}`, () => {
            const mixer = getMixerControl();
            const sink = mixer.get_sinks()[index];
            if (sink)
                mixer.set_default_sink(sink);
        });
    }

    // ------------------------------------------------------------------ GSettings: DND, night light, profile, marks

    _readDnd() {
        const settings = this._key('org.gnome.desktop.notifications', 'show-banners');
        return settings ? {available: true, on: !settings.get_boolean('show-banners')} : {available: false};
    }

    setDnd(on) {
        this._key('org.gnome.desktop.notifications', 'show-banners')?.set_boolean('show-banners', !on);
    }

    _readNight() {
        const settings = this._key('org.gnome.settings-daemon.plugins.color', 'night-light-enabled');
        if (!settings)
            return {available: false};
        const automatic = settings.get_boolean('night-light-schedule-automatic');
        return {available: true, on: settings.get_boolean('night-light-enabled'),
            schedule: automatic ? null : [settings.get_double('night-light-schedule-from'), settings.get_double('night-light-schedule-to')]};
    }

    setNight(on) {
        this._key('org.gnome.settings-daemon.plugins.color', 'night-light-enabled')?.set_boolean('night-light-enabled', !!on);
    }

    _readThemeProfile() {
        const own = this._own;
        return own?.settings_schema.has_key('theme-profile') ? {available: true, value: own.get_string('theme-profile')} : {available: false};
    }

    setThemeProfile(value) {
        this._own?.set_string('theme-profile', value);
    }

    setOwnToggle(key, on) {
        if (this._own?.settings_schema.has_key(key))
            this._own.set_boolean(key, !!on);
    }

    // ------------------------------------------------------------------ the three power actions

    // `id`: lock, suspend or poweroff. (SystemActions asks what GNOME asks: a dialog for the power off.)
    activate(id) {
        const label = {lock: 'Lock the screen', suspend: 'Suspend', poweroff: 'Power off'}[id];
        return this._act(label, () => {
            const actions = getSystemActions();
            if (id === 'lock')
                actions.activateLockScreen();
            else if (id === 'suspend')
                actions.activateSuspend();
            else if (id === 'poweroff')
                actions.activatePowerOff();
        });
    }

    // How many notifications wait and when the last one came (for the line under NOTIFICATIONS).
    unread() {
        let count = 0;
        let last = null;
        try {
            for (const source of Main.messageTray.getSources()) {
                for (const n of source.notifications ?? []) {
                    count++;
                    if (!last || (n.datetime && last.datetime && n.datetime.compare(last.datetime) > 0))
                        last = n;
                }
            }
        } catch {
            // the tray is not there (shutdown)
        }
        return {count, time: last?.datetime?.format('%H:%M') ?? ''};
    }
}
