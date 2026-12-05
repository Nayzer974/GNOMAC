// GNOMAC — macOS 27 (Golden Gate) feel for GNOME Shell.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {AppMenus} from './modules/appMenus.js';
import {Appearance} from './modules/appearance.js';
import {BootShutdown} from './modules/bootShutdown.js';
import {DesktopIcons} from './modules/desktopIcons.js';
import {Breach} from './modules/breach.js';
import {Displays} from './modules/displays.js';
import {ColorPicker} from './modules/colorPicker.js';
import {ConsoleLauncher} from './modules/consoleLauncher.js';
import {DesktopClick} from './modules/desktopClick.js';
import {WindowFrames} from './modules/windowFrames.js';
import {Dock} from './modules/dock.js';
import {DynamicIsland} from './modules/dynamicIsland.js';
import {Gaps} from './modules/gaps.js';
import {ForceQuit} from './modules/forceQuit.js';
import {HotCorners} from './modules/hotCorners.js';
import {KeepAwake} from './modules/keepAwake.js';
import {GlassDebug} from './modules/glassDebug.js';
import {GlassMenus} from './modules/glassMenus.js';
import {Launchpad} from './modules/launchpad.js';
import {MenuBarIcons} from './modules/menuBarIcons.js';
import {Focus} from './modules/focus.js';
import {LockScreen} from './modules/lockScreen.js';
import {LoginScreen} from './modules/loginScreen.js';
import {Notifications} from './modules/notifications.js';
import {NotificationCenter} from './modules/notificationCenter.js';
import {SecondaryBars} from './modules/secondaryBars.js';
import {SecondaryDock} from './modules/secondaryDock.js';
import {SecondaryNodes} from './modules/secondaryNodes.js';
import {SettingsPanel} from './modules/settingsPanel.js';
import {SystemControlPanel} from './modules/systemControl.js';
import {Spotlight} from './modules/spotlight.js';
import {StageManager} from './modules/stageManager.js';
import {ThemeCustom} from './modules/themeCustom.js';
import {TopBar} from './modules/topbar.js';
import {Vibrancy} from './modules/vibrancy.js';
import {Updater} from './modules/updater.js';
import {WallpaperPicker} from './modules/wallpaperPicker.js';
import {Widgets} from './modules/widgets.js';
import {WindowAnimations} from './modules/windowAnimations.js';
import {WindowCorners} from './modules/windowCorners.js';
import {WindowGlass} from './modules/windowGlass.js';
import {WindowLayout} from './modules/windowLayout.js';
import {closeGuide} from './lib/guide.js';
import {adaptive} from './lib/adaptive.js';
import {glassPerformance} from './lib/glassPerformance.js';
import {displayInfo} from './lib/display.js';
import {destroyTicker} from './lib/spring.js';
import {shutdownEvents} from './lib/widgetCanvas.js';
import {unwatchShutdown, watchShutdown} from './lib/shutdown.js';
import {installMenuGuard} from './lib/menuGuard.js';
import {syncActiveThemeSettings} from './lib/themeSettings.js';
import {t} from './lib/i18n.js';

// Only modules flagged `locked` run while the screen is locked: the
// extension stays loaded in the unlock-dialog session mode for the lock
// screen. Every module except the lock screen and the login screen is flagged
// `keepAlive`: it stays built while the screen is locked (its chrome is sunk
// under the lock screen, see _sinkChrome) so that locking and unlocking rebuild
// nothing (probe lock-recount). The menu bar, Apple menu and notification bell
// used to be stopped and started again at every lock because GNOME rearranges
// the panel; what they hold is kept up to date instead (a destroyed actor leaves
// the chrome list as it goes, see _enableModule).
const MODULES = [
    // First, so the boot cover is up before the other modules build the UI.
    {key: 'enable-theme-custom', Module: ThemeCustom, keepAlive: true},
    {key: 'enable-updater', Module: Updater, keepAlive: true},
    {key: 'enable-glass-menus', Module: GlassDebug, keepAlive: true},
    {key: 'enable-boot-shutdown', Module: BootShutdown, keepAlive: true},
    {key: 'enable-lock-screen', Module: LockScreen, locked: true},
    // GDM's own shell (login screen): the only module that runs there.
    {key: 'enable-login-screen', Module: LoginScreen, greeter: true},
    {key: 'enable-launchpad', Module: Launchpad, keepAlive: true},
    {key: 'enable-topbar', Module: TopBar, keepAlive: true},
    {key: 'enable-app-menus', Module: AppMenus, keepAlive: true},
    {key: 'enable-topbar', Module: SecondaryBars, keepAlive: true},
    {key: 'enable-dock', Module: Dock, keepAlive: true},
    {key: 'enable-dock', Module: SecondaryDock, keepAlive: true},
    {key: 'enable-dock', Module: Gaps, keepAlive: true},
    {key: 'enable-spotlight', Module: Spotlight, keepAlive: true},
    {key: 'enable-focus', Module: Focus, keepAlive: true},
    {key: 'enable-displays', Module: Displays, keepAlive: true},
    {key: 'enable-window-frames', Module: WindowFrames, keepAlive: true},
    {key: 'enable-console', Module: ConsoleLauncher, keepAlive: true},
    {key: 'enable-corners', Module: HotCorners, keepAlive: true},
    {key: 'enable-force-quit', Module: ForceQuit, keepAlive: true},
    {key: 'enable-window-corners', Module: WindowCorners, keepAlive: true},
    {key: 'enable-window-glass', Module: WindowGlass, keepAlive: true},
    {key: 'enable-color-picker', Module: ColorPicker, keepAlive: true},
    {key: 'enable-keep-awake', Module: KeepAwake, keepAlive: true},
    {key: 'desktop-click-reveals', Module: DesktopClick, keepAlive: true},
    {key: 'enable-glass-menus', Module: GlassMenus, keepAlive: true},
    {key: 'enable-window-animations', Module: WindowAnimations, keepAlive: true},
    {key: 'enable-dynamic-island', Module: DynamicIsland, keepAlive: true},
    {key: 'enable-notifications', Module: Notifications, keepAlive: true},
    {key: 'enable-notification-center', Module: NotificationCenter, keepAlive: true},
    {key: 'enable-vibrancy', Module: Vibrancy, keepAlive: true},
    {key: 'enable-widgets', Module: Widgets, keepAlive: true},
    {key: 'enable-widgets', Module: SecondaryNodes, keepAlive: true},
    {key: 'enable-desktop-icons', Module: DesktopIcons, keepAlive: true},
    {key: 'enable-wallpaper-picker', Module: WallpaperPicker, keepAlive: true},
    {key: 'enable-menubar-icons', Module: MenuBarIcons, keepAlive: true},
    {key: 'enable-appearance', Module: Appearance, keepAlive: true},
    {key: 'enable-appearance', Module: SettingsPanel, keepAlive: true},
    {key: 'enable-appearance', Module: SystemControlPanel, keepAlive: true},
    {key: 'enable-appearance', Module: Breach, keepAlive: true},
    {key: 'enable-window-layout', Module: WindowLayout, keepAlive: true},
    {key: 'enable-window-layout', Module: StageManager, keepAlive: true},
];

export default class GnomacExtension extends Extension {
    enable() {
        watchShutdown();
        this._settings = this.getSettings();
        // A complete theme sets a few settings (menu bar logo, notch…): they must
        // be in force before the modules are chosen and built.
        try {
            syncActiveThemeSettings(this._settings, this.path);
        } catch (e) {
            logError(e, 'GNOMAC: cannot apply the settings of the theme');
        }
        this._modules = [];
        this._stamp = this._diskStamp();
        this._staleNotified = false;
        this._removeMenuGuard = installMenuGuard();
        this._chrome = new Map();
        this._sunk = null;
        // GNOME opens the overview while it starts the session; macOS lands
        // on the desktop. Animations are only forced after that startup
        // animation: lifting the inhibition in the middle of it left the
        // overview frozen half-way in VMs.
        if (Main.layoutManager._startingUp) {
            this._startupId = Main.layoutManager.connect('startup-complete', () => {
                Main.layoutManager.disconnect(this._startupId);
                this._startupId = 0;
                Main.overview.hide();
                this._forceAnimations();
            });
        }
        // At login the modules are built a few at a time, between frames: built in
        // one go they blocked the shell for about a second, right when the
        // start-up animation begins.
        this._start(new Set(), {sliced: true});
        // Any change rebuilds the modules; debounce so dragging a slider in
        // the preferences does not rebuild on every step.
        // Runtime state (Pomodoro timings, reminders) is read live by its
        // module: changing it must not rebuild the whole shell UI.
        this._settingsId = this._settings.connect('changed', (_s, key) => {
            if (key.startsWith('pomodoro-') || key.startsWith('focus-') || (key.startsWith('prayer-') && key !== 'prayer-enabled') || key.startsWith('theme-') || key.startsWith('update-') || key === 'desktop-icons-layout' || key === 'desktop-icons-visible' || key === 'whatsnew-seen' || key === 'island-shelf' || key === 'glass-inspector' || key === 'glass-debug-groups' || key === 'glass-debug' || key === 'glass-debug-mode' || key === 'widget-reminders' || key === 'widgets-layout')
                return;
            this._scheduleReload();
        });
        this._sessionId = Main.sessionMode.connect('updated', () => this._reload());
        // High contrast turns the glass opaque: rebuild when it is switched.
        try {
            this._a11y = new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.interface'});
            this._a11yId = this._a11y.connect('changed::high-contrast', () => this._scheduleReload());
        } catch {
            this._a11y = null;
        }
    }

    disable() {
        if (this._startupId) {
            Main.layoutManager.disconnect(this._startupId);
            this._startupId = 0;
        }
        if (this._reloadId) {
            GLib.source_remove(this._reloadId);
            this._reloadId = 0;
        }
        if (this._a11y) {
            this._a11y.disconnect(this._a11yId);
            this._a11y = null;
        }
        this._settings.disconnect(this._settingsId);
        Main.sessionMode.disconnect(this._sessionId);
        this._restoreChrome();
        this._stop();
        this._removeMenuGuard?.();
        this._removeMenuGuard = null;
        adaptive.stop();
        glassPerformance.stop();
        displayInfo.stop();
        closeGuide(true);
        destroyTicker();
        shutdownEvents();
        unwatchShutdown();
        this._settings = null;
    }

    // Whether a module runs in the current session mode. Only modules flagged
    // `locked` run while the screen is locked, and the login module runs alone
    // in GDM's shell.
    _shouldRun({key, locked: allowedLocked, greeter: forGreeter}) {
        const locked = Main.sessionMode.isLocked;
        const greeter = Main.sessionMode.currentMode === 'gdm';
        if (!this._settings.get_boolean(key) || (locked && !allowedLocked))
            return false;
        return greeter === !!forGreeter;
    }

    // `keep`: modules (classes) that are already running and stay as they are.
    // `sliced`: build the modules a few at a time, between frames (start-up).
    _start(keep = new Set(), {sliced = false} = {}) {
        this._cancelStart();
        this._forceAnimations();
        adaptive.start();
        displayInfo.start();
        glassPerformance.refreshHz = () => displayInfo.refreshHz;
        glassPerformance.start(this.getSettings());
        const entries = MODULES.filter(entry => !keep.has(entry.Module) && this._shouldRun(entry));
        if (!sliced) {
            for (const entry of entries)
                this._enableModule(entry);
            this._guardSession();
            return;
        }
        const started = GLib.get_monotonic_time();
        const token = this._startToken = {longest: 0};
        let index = 0;
        const step = () => {
            if (this._startToken !== token)
                return GLib.SOURCE_REMOVE;
            this._startId = 0;
            const begin = GLib.get_monotonic_time();
            while (index < entries.length) {
                this._enableModule(entries[index++]);
                // After a few milliseconds of work the frames get their turn
                // (longer while the start-up cover is up: nothing moves then).
                if (index < entries.length && GLib.get_monotonic_time() - begin > (this._startBudget ?? 6000))
                    break;
            }
            token.longest = Math.max(token.longest, GLib.get_monotonic_time() - begin);
            if (index < entries.length) {
                // The next slice runs when the frames have had their turn (idle) or, at the latest, after
                // 100 ms: an extension that keeps the main loop busy starves idle sources for ever, and
                // the start-up used to stop half way (7 to 19 modules of 32, no node desktop).
                const go = () => {
                    this._clearStartTimers();
                    return step();
                };
                this._clearStartTimers();
                this._startId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, go);
                this._startSafetyId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, go);
                return GLib.SOURCE_REMOVE;
            }
            this._startToken = null;
            console.log(`GNOMAC startup: ${entries.length} modules built in ${Math.round((GLib.get_monotonic_time() - started) / 1000)} ms, ` +
                `longest block ${Math.round(token.longest / 1000)} ms`);
            this._guardSession();
            this._flushBuilt();
            return GLib.SOURCE_REMOVE;
        };
        // The first ones (the boot cover) are built at once.
        step();
    }

    // Calls `callback` once the start-up has built every module (at once when it
    // already has). Returns a function that gives up waiting.
    whenBuilt(callback) {
        if (!this._startToken) {
            callback();
            return () => {};
        }
        const waiting = this._builtWaiters ??= new Set();
        waiting.add(callback);
        return () => waiting.delete(callback);
    }

    _flushBuilt() {
        const waiting = this._builtWaiters;
        this._builtWaiters = null;
        for (const callback of waiting ?? []) {
            try {
                callback();
            } catch (e) {
                logError(e, 'GNOMAC: start-up waiter');
            }
        }
    }

    _enableModule(entry) {
        const {key, Module} = entry;
        const module = new Module(this);
        try {
            // What the module adds to the UI group, to be able to put it
            // under the lock screen later.
            const ui = Main.layoutManager.uiGroup;
            const before = new Set(ui.get_children());
            module.enable();
            const added = ui.get_children().filter(actor => !before.has(actor));
            // (an actor the module destroys later leaves the list: touching it afterwards is an error)
            for (const actor of added) {
                actor.connect('destroy', () => {
                    const i = added.indexOf(actor);
                    if (i >= 0)
                        added.splice(i, 1);
                });
            }
            this._chrome.set(module, added);
            this._modules.push(module);
        } catch (e) {
            logError(e, `GNOMAC: cannot enable ${key}`);
            try {
                module.disable();
            } catch {}
        }
    }

    _clearStartTimers() {
        for (const key of ['_startId', '_startSafetyId']) {
            if (this[key]) {
                GLib.source_remove(this[key]);
                this[key] = 0;
            }
        }
    }

    // A start-up still building modules stops here (a stop or a reload came first).
    _cancelStart() {
        const building = !!this._startToken;
        this._startToken = null;
        this._clearStartTimers();
        // Whoever waited for the build is let go (it will not finish).
        if (building)
            this._flushBuilt();
    }

    _stop(keep = new Set()) {
        this._cancelStart();
        const kept = [];
        for (const module of this._modules.reverse()) {
            if (keep.has(module.constructor)) {
                kept.unshift(module);
                continue;
            }
            this._chrome.delete(module);
            try {
                module.disable();
            } catch (e) {
                logError(e, 'GNOMAC: error while disabling a module');
            }
        }
        this._modules = kept;
        this._releaseAnimations();
    }

    // GNOME inhibits animations with software rendering (VMs without 3D).
    // When asked, lift that inhibition — but only if the user's own
    // "enable-animations" preference is on, and only once.
    _forceAnimations() {
        if (this._startupId || this._uninhibited)
            return;
        const st = St.Settings.get();
        const wanted = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'})
            .get_boolean('enable-animations');
        if (this._settings.get_boolean('force-animations') && wanted && !st.enable_animations) {
            st.uninhibit_animations();
            this._uninhibited = true;
        }
    }

    _releaseAnimations() {
        if (this._uninhibited) {
            St.Settings.get().inhibit_animations();
            this._uninhibited = false;
        }
    }

    // Locking and unlocking: the lock screen module runs in both modes, and so
    // do the modules flagged `keepAlive` (they do not depend on the panel). Only
    // the panel-bound ones are stopped at the lock and built again at the unlock,
    // which is little work: rebuilding the whole desktop at every unlock was the
    // pause in the unlock transition.
    _reload() {
        if (this._reloadId) {
            GLib.source_remove(this._reloadId);
            this._reloadId = 0;
        }
        const greeter = Main.sessionMode.currentMode === 'gdm';
        // A setting changed while locked: everything is rebuilt now that it is over.
        if (this._reloadWhenUnlocked && !Main.sessionMode.isLocked) {
            this._reloadWhenUnlocked = false;
            this._restoreChrome();
            this._stop();
            this._start();
            return;
        }
        const keep = new Set();
        for (const entry of MODULES) {
            if (!this._modules.some(m => m.constructor === entry.Module))
                continue;
            if (entry.locked && this._shouldRun(entry))
                keep.add(entry.Module);
            else if (entry.keepAlive && !greeter && this._settings.get_boolean(entry.key))
                keep.add(entry.Module);
        }
        this._stop(keep);
        this._start(keep);
        if (Main.sessionMode.isLocked)
            this._sinkChrome();
        else
            this._restoreChrome();
    }

    // The modules that stay alive keep their chrome in the UI group, above GNOME's
    // lock screen. It is moved under it (the lock screen is opaque) and put back
    // at the unlock. Overlays that were open are closed first: they would still
    // be open when the screen is unlocked.
    _sinkChrome() {
        if (this._sunk)
            return;
        const ui = Main.layoutManager.uiGroup;
        const shield = Main.layoutManager.screenShieldGroup;
        if (!shield || shield.get_parent() !== ui)
            return;
        for (const module of this._modules) {
            for (const close of ['close', 'closePalette']) {
                if (typeof module[close] === 'function') {
                    try {
                        module[close]();
                    } catch {}
                }
            }
            if (module.constructor.name === 'DynamicIsland') {
                module._pinned = false;
                module._hoverOpen = false;
                try {
                    module._update();
                } catch {}
            }
        }
        // Copied text must not outlive the session UI (GNOME clears the real
        // clipboard when it locks).
        import('./lib/clipboardHistory.js').then(m => m.clearClipboard()).catch(() => {});
        // Where each one sits is noted before any of them moves (a neighbour
        // that moves first would be forgotten), then they are put under the shield.
        this._sunk = [];
        for (const [module, actors] of this._chrome) {
            if (!this._modules.includes(module))
                continue;
            for (const actor of actors) {
                if (actor.get_parent() === ui)
                    this._sunk.push({actor, previous: actor.get_previous_sibling()});
            }
        }
        // Bottom first: the order among them is kept.
        this._sunk.sort((a, b) => ui.get_children().indexOf(a.actor) - ui.get_children().indexOf(b.actor));
        for (const {actor} of this._sunk)
            ui.set_child_below_sibling(actor, shield);
    }

    _restoreChrome() {
        const sunk = this._sunk;
        if (!sunk)
            return;
        this._sunk = null;
        const ui = Main.layoutManager.uiGroup;
        // From the bottom up, each one back above the sibling it had.
        for (const {actor, previous} of sunk) {
            try {
                if (actor.get_parent() !== ui)
                    continue;
                if (previous && previous.get_parent() === ui)
                    ui.set_child_above_sibling(actor, previous);
                else
                    ui.set_child_above_sibling(actor, null);
            } catch (e) {
                logError(e, 'GNOMAC: cannot put a UI element back above the lock screen');
            }
        }
    }

    _scheduleReload() {
        if (this._reloadId)
            GLib.source_remove(this._reloadId);
        this._reloadId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
            this._reloadId = 0;
            // A rebuild while the screen is locked would also stop the lock
            // screen module (and its unlock transition): it waits for the unlock.
            if (Main.sessionMode.isLocked) {
                this._reloadWhenUnlocked = true;
                return GLib.SOURCE_REMOVE;
            }
            // An install copied new files over the ones this shell loaded: the code in memory is the old one and the settings it
            // would read are the new ones, and a rebuild fails half way (a menu bar went missing). What runs is kept.
            if (this._filesChanged()) {
                this._warnStale();
                return GLib.SOURCE_REMOVE;
            }
            this._stop();
            this._start();
            return GLib.SOURCE_REMOVE;
        });
    }

    // A way to log out must always exist. The menu bar gives GNOMAC's Apple menu; when it could not start (a setting it reads is
    // missing, files were replaced under a running shell...) the shell's own system menu is the way out: it is made sure to be usable
    // and the owner is told, once.
    _guardSession() {
        if (Main.panel.statusArea['gnomac-system'])
            return;
        const qs = Main.panel.statusArea.quickSettings;
        if (qs) {
            qs.reactive = true;
            qs.container.show();
        }
        if (this._safeModeNotified)
            return;
        this._safeModeNotified = true;
        Main.notify(t('GNOMAC: safe mode', 'GNOMAC : mode sans échec'),
            t('The menu bar could not start: the shell\'s own system menu (top right) is there to log out. Log out and back in to repair it.',
                'La barre du haut n\'a pas pu démarrer : le menu système de GNOME (en haut à droite) permet de se déconnecter. Reconnectez-vous pour la réparer.'));
    }

    // The newest change time of the files an install replaces, in seconds (0 when unreadable).
    _diskStamp() {
        let stamp = 0;
        for (const name of ['schemas/gschemas.compiled', 'metadata.json', 'extension.js']) {
            try {
                const info = Gio.File.new_for_path(`${this.path}/${name}`).query_info('time::modified', Gio.FileQueryInfoFlags.NONE, null);
                stamp = Math.max(stamp, info.get_attribute_uint64('time::modified'));
            } catch {}
        }
        return stamp;
    }

    _filesChanged() {
        return this._stamp > 0 && this._diskStamp() > this._stamp;
    }

    _warnStale() {
        if (this._staleNotified)
            return;
        this._staleNotified = true;
        Main.notify(t('GNOMAC: files replaced', 'GNOMAC : fichiers remplacés'),
            t('GNOMAC was updated while this session runs. Nothing is rebuilt (it would break); log out and back in to load the new version.',
                'GNOMAC a été mis à jour pendant cette session. Rien n\'est reconstruit (cela casserait la barre) ; reconnectez-vous pour charger la nouvelle version.'));
    }
}
