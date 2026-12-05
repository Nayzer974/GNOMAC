// Theme customisation, live.
//
// Extra stylesheets are loaded after the extension's own, so they win, merged
// into ONE sheet in this order (the last one wins):
//   1. EITHER ~/.config/gnomac/generated.css, written from the "Thème" settings
//      (accent colour, corner style, text scale, font, shadows, density…),
//      OR a complete theme (themes/*.json, lib/themeEngine.js) when
//      `theme-pack-enabled` is on: then the six settings above are not used.
//      Only ONE complete theme is ever active; turning the switch off gives
//      GNOMAC's base look back,
//   2. ~/.config/gnomac/user.css, YOURS: edit it with any text editor and the
//      change shows at once, no reload and no log-out. A commented starter
//      (templates/user.css) is copied there the first time.
// docs/THEMING.md lists every class name you can restyle; docs/THEME-FORMAT.md
// describes a complete theme.
//
// A complete theme may also bring fonts (a theme folder's assets/fonts, made
// available to the session), HUD ornaments (lib/hudOverlay.js, as its profile
// says) and a list of extensions to pause while it is on: GNOMAC ASKS first
// (a notification), remembers what it paused, and turns exactly those back on
// when the theme goes off.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

import {setMotionSpeed} from '../lib/motionTokens.js';
import {t} from '../lib/i18n.js';
import {HudOverlay} from '../lib/hudOverlay.js';
import {syncThemeSettings} from '../lib/themeSettings.js';
import {compileTheme, pausePlan, restorePlan, runtimeOf} from '../lib/themeEngine.js';
import {listThemes, readBaseCss, themeFontsDir} from '../lib/themeLibrary.js';
import {syncKitty} from '../lib/terminalSync.js';
import {setThemeRuntime} from '../lib/themeState.js';
import {shortcutHints} from '../lib/settingsSpec.js';

const CONFIG_DIR = GLib.build_filenamev([GLib.get_user_config_dir(), 'gnomac']);
const GENERATED = GLib.build_filenamev([CONFIG_DIR, 'generated.css']);
const USER_CSS = GLib.build_filenamev([CONFIG_DIR, 'user.css']);

// St sorts rules of equal weight in no reliable order, so a rule of yours could
// lose to GNOMAC's own. Every declaration of the two files is therefore loaded
// as !important: what you write always wins, whatever the selector.
export function important(css) {
    return css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{([^{}]*)\}/g, (_m, body) => {
        const declarations = body.split(';').map(d => d.trim()).filter(Boolean)
            .map(d => (/!important/.test(d) ? d : `${d} !important`));
        return `{ ${declarations.join('; ')}${declarations.length ? ';' : ''} }`;
    });
}

const CORNERS = {
    square: {card: 8, small: 4, pill: 6},
    round: {card: 22, small: 12, pill: 999},
    rounder: {card: 32, small: 18, pill: 999},
};

const SHADOWS = {
    none: 'none',
    soft: '0 10px 30px rgba(0, 0, 0, 0.35)',
    strong: '0 20px 60px rgba(0, 0, 0, 0.6)',
};

const hex = value => (/^#[0-9a-fA-F]{6}$/.test(value) ? value : '#0a84ff');

function rgba(color, alpha) {
    const r = parseInt(color.slice(1, 3), 16);
    const g = parseInt(color.slice(3, 5), 16);
    const b = parseInt(color.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function buildCss(settings) {
    const accent = hex(settings.get_string('theme-accent'));
    const corner = CORNERS[settings.get_string('theme-corners')] ?? CORNERS.round;
    const scale = settings.get_double('theme-text-scale');
    const font = settings.get_string('theme-font').trim().replace(/[;{}"']/g, '');
    const shadow = SHADOWS[settings.get_string('theme-shadow')] ?? SHADOWS.soft;
    const density = settings.get_double('theme-density');
    const pt = n => `${(n * scale).toFixed(2)}pt`;
    const px = n => `${Math.round(n * density)}px`;

    const css = [];
    css.push('/* GNOMAC: generated from the Theme settings. Do not edit: use user.css. */');

    // Accent colour, everywhere GNOMAC uses its blue.
    css.push(`.gnomac-guide-heading { color: ${accent}; }`);
    css.push(`.gnomac-about2-bar-used { background-color: ${accent}; }`);
    css.push(`.gnomac-layout-region { background-color: ${rgba(accent, 0.92)}; }`);
    css.push(`.gnomac-seg-item:checked, .gnomac-about2-tab:checked { background-color: ${rgba(accent, 0.55)}; }`);
    css.push(`.gnomac-swatch:checked { border-color: ${accent}; }`);
    css.push(`.gnomac-gallery-plus { color: ${accent}; }`);
    css.push(`.gnomac-notch-tab:checked { background-color: ${rgba(accent, 0.5)}; }`);

    // Corners.
    css.push(`.gnomac-guide, .gnomac-layout-panel, .gnomac-gallery, .gnomac-about { border-radius: ${corner.card}px; }`);
    css.push(`.gnomac-layout-button, .gnomac-gallery-row, .gnomac-stage-card, .gnomac-about-button, ` +
        `.gnomac-dock-tooltip, .gnomac-seg, .gnomac-chip { border-radius: ${corner.small}px; }`);
    css.push(`.gnomac-seg-item, .gnomac-about2-tab { border-radius: ${Math.max(4, corner.small - 2)}px; }`);

    // Shadows of the floating panels.
    css.push(`.gnomac-guide, .gnomac-layout-panel, .gnomac-stage-card { box-shadow: ${shadow}; }`);

    // Text size and family of the interface.
    if (scale !== 1) {
        css.push(`#panel.gnomac-panel { font-size: ${pt(10.5)}; }`);
        css.push(`.gnomac-guide-text, .gnomac-guide-keys, .gnomac-about2-value, .gnomac-about2-key { font-size: ${pt(10.5)}; }`);
        css.push(`.gnomac-dock-tooltip { font-size: ${pt(10.5)}; }`);
    }
    if (font) {
        css.push(`#panel.gnomac-panel, .gnomac-guide, .gnomac-about2-box, .gnomac-dock-tooltip, ` +
            `.gnomac-layout-panel, .gnomac-gallery, .gnomac-notch-dashboard { font-family: "${font}"; }`);
    }

    // Density of lists.
    css.push(`.gnomac-guide-row, .gnomac-about2-row { padding-top: ${px(5)}; padding-bottom: ${px(5)}; }`);
    css.push(`.gnomac-gallery-item { padding-top: ${px(8)}; padding-bottom: ${px(8)}; }`);
    return `${css.join('\n')}\n`;
}

export class ThemeCustom {
    constructor(extension) {
        this._extension = extension;
        this._settings = extension.getSettings();
        this._loaded = new Map(); // path -> Gio.File
        this._monitors = [];
        this._baseCss = null;
        this._themes = null;
        this._terminalKey = '';
        this._runtimeKey = 'null';
        this._started = false;
        this._overlay = new HudOverlay();
        this._askedPause = '';
        this._fontsKey = '';
    }

    enable() {
        GLib.mkdir_with_parents(CONFIG_DIR, 0o755);
        this._seedUserCss();
        this._extension.themeCustom = this;
        this._apply();
        this._started = true;
        Main.wm.addKeybinding('theme-toggle-shortcut', this._settings, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP, () => this.flip());
        this._settingsId = this._settings.connect('changed', (_s, key) => {
            // (The list of paused extensions is GNOMAC's own bookkeeping.)
            if (key.startsWith('theme-') && key !== 'theme-paused-extensions')
                this._apply();
        });
        // Editing user.css shows at once.
        const file = Gio.File.new_for_path(USER_CSS);
        try {
            const monitor = file.monitor_file(Gio.FileMonitorFlags.NONE, null);
            this._userId = monitor.connect('changed', () => this._queueReload());
            this._monitors.push(monitor);
        } catch (e) {
            logError(e, 'GNOMAC theme: cannot watch user.css');
        }
        // Belt and braces: some editors replace the file in a way the monitor
        // misses, so its modification time is also checked every two seconds.
        this._mtime = this._userMtime();
        this._pollId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 2, () => {
            const now = this._userMtime();
            if (now !== this._mtime) {
                this._mtime = now;
                this._apply();
            }
            return GLib.SOURCE_CONTINUE;
        });
    }

    _userMtime() {
        try {
            const info = Gio.File.new_for_path(USER_CSS).query_info('time::modified,time::modified-usec,standard::size',
                Gio.FileQueryInfoFlags.NONE, null);
            return `${info.get_attribute_uint64('time::modified')}.${info.get_attribute_uint32('time::modified-usec')}.${info.get_size()}`;
        } catch {
            return '';
        }
    }

    disable() {
        Main.wm.removeKeybinding('theme-toggle-shortcut');
        if (this._extension.themeCustom === this)
            this._extension.themeCustom = null;
        if (this._pollId) {
            GLib.source_remove(this._pollId);
            this._pollId = 0;
        }
        if (this._settingsId) {
            this._settings.disconnect(this._settingsId);
            this._settingsId = 0;
        }
        if (this._timeoutId) {
            GLib.source_remove(this._timeoutId);
            this._timeoutId = 0;
        }
        for (const monitor of this._monitors)
            monitor.cancel();
        this._monitors = [];
        this._unloadAll();
        this._overlay.destroy();
        this._pauseNotification?.destroy();
        this._pauseNotification = null;
        this._source?.destroy();
        this._source = null;
        // Nothing of a theme outlives the module (the paused extensions stay
        // paused: the theme is still the user's choice, they come back when
        // it is switched off).
        setThemeRuntime(null);
        setMotionSpeed(1);
    }

    // ------------------------------------------------- fonts of a theme folder

    // The fonts a theme folder carries (assets/fonts/*.ttf, *.otf) are copied
    // to ~/.local/share/fonts/gnomac/<id>/ so that the session can use them;
    // they stay there (a font is harmless) until the theme is removed. A font
    // the shell has never seen shows from the next login.
    _syncFonts(entry) {
        const fontsDir = entry?.dir ? GLib.build_filenamev([entry.dir, 'assets', 'fonts']) : null;
        if (!fontsDir || !GLib.file_test(fontsDir, GLib.FileTest.IS_DIR))
            return;
        const key = `${entry.id}:${entry.dir}`;
        if (key === this._fontsKey)
            return;
        this._fontsKey = key;
        const target = themeFontsDir(entry.id);
        let copied = 0;
        try {
            GLib.mkdir_with_parents(target, 0o755);
            const dir = GLib.Dir.open(fontsDir, 0);
            let name;
            while ((name = dir.read_name()) !== null) {
                if (!/\.(ttf|otf|txt)$/i.test(name) || name.startsWith('.'))
                    continue;
                const from = Gio.File.new_for_path(GLib.build_filenamev([fontsDir, name]));
                const to = Gio.File.new_for_path(GLib.build_filenamev([target, name]));
                const size = f => {
                    try {
                        return f.query_info('standard::size', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null).get_size();
                    } catch {
                        return -1;
                    }
                };
                if (size(from) !== size(to)) {
                    from.copy(to, Gio.FileCopyFlags.OVERWRITE | Gio.FileCopyFlags.NOFOLLOW_SYMLINKS, null, null);
                    copied++;
                }
            }
        } catch (e) {
            logError(e, `GNOMAC theme: cannot install the fonts of "${entry.id}"`);
            return;
        }
        if (copied) {
            try {
                Gio.Subprocess.new(['fc-cache', '-f', target], Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE);
            } catch {}
        }
    }

    // ------------------------------------------- extensions paused by a theme

    _extensionsState() {
        return {
            installed: Main.extensionManager.getUuids(),
            enabled: global.settings.get_strv('enabled-extensions'),
        };
    }

    // Brings the paused extensions in line with the theme that is on: those it
    // no longer wants come back on at once; the ones it wants paused are only
    // paused after the user says yes (once per session and theme).
    _syncPausedExtensions(entry) {
        const wanted = entry?.theme.extensionsToPause ?? [];
        const paused = this._settings.get_strv('theme-paused-extensions');
        const {installed, enabled} = this._extensionsState();
        const release = paused.filter(uuid => !wanted.includes(uuid));
        if (release.length) {
            for (const uuid of restorePlan(release, enabled, installed))
                Main.extensionManager.enableExtension(uuid);
            this._settings.set_strv('theme-paused-extensions', paused.filter(uuid => wanted.includes(uuid)));
        }
        const plan = pausePlan(wanted, enabled, installed).filter(uuid => !paused.includes(uuid));
        const key = `${entry?.id}:${plan.join()}`;
        if (!plan.length || key === this._askedPause)
            return;
        this._askedPause = key;
        this._askPause(entry, plan);
    }

    // What GNOMAC is about to pause, and the user's yes or no.
    _askPause(entry, plan) {
        const names = plan.map(uuid => Main.extensionManager.lookup(uuid)?.metadata?.name ?? uuid);
        if (!this._source) {
            this._source = new MessageTray.Source({title: 'GNOMAC', iconName: 'preferences-desktop-appearance-symbolic'});
            this._source.connect('destroy', () => (this._source = null));
            Main.messageTray.add(this._source);
        }
        this._pauseNotification?.destroy();
        const notification = new MessageTray.Notification({
            source: this._source,
            title: t(`Theme “${entry.name}”: pause ${plan.length} extension(s)?`,
                `Thème « ${entry.name} » : mettre en pause ${plan.length} extension(s) ?`),
            body: t(`They change the same things as the theme: ${names.join(', ')}. They come back on when the theme is switched off.`,
                `Elles modifient les mêmes choses que le thème : ${names.join(', ')}. Elles reviennent quand le thème est coupé.`),
            urgency: MessageTray.Urgency.HIGH,
        });
        notification.addAction(t('Pause them', 'Mettre en pause'), () => this.pauseExtensions(plan));
        notification.addAction(t('Keep them', 'Les garder'), () => {});
        notification.connect('destroy', () => {
            if (this._pauseNotification === notification)
                this._pauseNotification = null;
        });
        this._pauseNotification = notification;
        this._source.addNotification(notification);
    }

    // Pauses these extensions (the user said yes) and remembers them.
    pauseExtensions(plan) {
        const {installed, enabled} = this._extensionsState();
        const now = pausePlan(plan, enabled, installed);
        for (const uuid of now)
            Main.extensionManager.disableExtension(uuid);
        const paused = new Set([...this._settings.get_strv('theme-paused-extensions'), ...now]);
        this._settings.set_strv('theme-paused-extensions', [...paused]);
        return now;
    }

    // ------------------------------------------------- complete themes

    // kitty gets the theme's terminal colours (or the user's own again). Asked
    // only when the theme changes, not at every user.css edit.
    _syncTerminal(theme) {
        const want = this._settings.get_boolean('theme-terminal-sync') ? theme : null;
        const key = want ? `${want.id}:${JSON.stringify(want.terminal)}` : '';
        if (key === this._terminalKey)
            return;
        this._terminalKey = key;
        try {
            syncKitty(want);
        } catch (e) {
            logError(e, 'GNOMAC theme: cannot give kitty the theme colours');
        }
    }

    // Every theme found (shipped and yours), valid or not. Read from disk once,
    // and again after refresh() (Spotlight does it each time it opens).
    list() {
        return this._themes ??= listThemes(this._extension.path);
    }

    refresh() {
        this._themes = null;
    }

    // The theme that is on, or null: the switch is on and its theme is usable.
    active() {
        if (!this._settings.get_boolean('theme-pack-enabled'))
            return null;
        const id = this._settings.get_string('theme-pack');
        return this.list().find(entry => entry.id === id && entry.theme) ?? null;
    }

    // Turns a complete theme on. Only one is ever on: choosing one replaces the other.
    activate(id) {
        const entry = this.list().find(e => e.id === id && e.theme);
        if (!entry)
            return false;
        this._settings.set_string('theme-pack', id);
        this._settings.set_boolean('theme-pack-enabled', true);
        return true;
    }

    // Back to GNOMAC's base look (the choice of theme is remembered).
    deactivate() {
        this._settings.set_boolean('theme-pack-enabled', false);
    }

    // The shortcut: on with the remembered theme (or the first usable one), or off.
    // (Not called toggle(): the smoke test opens and closes every module that has one.)
    flip() {
        if (this._settings.get_boolean('theme-pack-enabled')) {
            this.deactivate();
            Main.notify('GNOMAC', t('Base theme', 'Thème de base'));
            return;
        }
        const remembered = this._settings.get_string('theme-pack');
        const entry = this.list().find(e => e.id === remembered && e.theme) ?? this.list().find(e => e.theme);
        if (!entry) {
            Main.notify('GNOMAC', t('No complete theme found', 'Aucun thème complet trouvé'));
            return;
        }
        this.activate(entry.id);
        Main.notify('GNOMAC', t(`Theme “${entry.name}”`, `Thème « ${entry.name} »`));
    }

    // The first time, hand over a commented starter file.
    _seedUserCss() {
        if (GLib.file_test(USER_CSS, GLib.FileTest.EXISTS))
            return;
        const template = GLib.build_filenamev([this._extension.path, 'templates', 'user.css']);
        try {
            Gio.File.new_for_path(template).copy(Gio.File.new_for_path(USER_CSS), Gio.FileCopyFlags.NONE, null, null);
        } catch (e) {
            logError(e, 'GNOMAC theme: cannot create user.css');
        }
    }

    _queueReload() {
        if (this._timeoutId)
            GLib.source_remove(this._timeoutId);
        this._timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
            this._timeoutId = 0;
            this._mtime = this._userMtime();
            this._apply();
            return GLib.SOURCE_REMOVE;
        });
    }

    _theme() {
        return St.ThemeContext.get_for_stage(global.stage).get_theme();
    }

    _unloadAll() {
        const theme = this._theme();
        for (const file of this._loaded.values()) {
            try {
                theme.unload_stylesheet(file);
            } catch {}
        }
        this._loaded.clear();
    }

    // The compiled CSS of the complete theme that is on, and what the shell reads
    // besides CSS. {css: '', runtime: null} with the base look.
    _packSheet() {
        const entry = this.active();
        if (!entry)
            return {css: '', runtime: null, entry: null};
        try {
            this._baseCss ??= readBaseCss(this._extension.path);
            const runtime = runtimeOf(entry.theme);
            runtime.profile = this._settings.get_string('theme-profile') || runtime.profile;
            runtime.dir = entry.dir;
            runtime.ornaments = this._settings.get_boolean('theme-ornaments');
            return {css: compileTheme(this._baseCss, entry.theme).css, runtime, entry};
        } catch (e) {
            logError(e, `GNOMAC theme: cannot compile "${entry.id}"`);
            return {css: '', runtime: null, entry: null};
        }
    }

    _apply() {
        this._unloadAll();
        const theme = this._theme();
        try {
            GLib.file_set_contents(GENERATED, buildCss(this._settings));
        } catch (e) {
            logError(e, 'GNOMAC theme: cannot write generated.css');
        }
        const pack = this._packSheet();
        // The glass and the speed of a theme are read by the modules as they are
        // built: when they change, the modules are built again (once).
        const key = JSON.stringify(pack.runtime);
        setThemeRuntime(pack.runtime);
        setMotionSpeed(pack.runtime?.speed ?? 1);
        if (this._started && key !== this._runtimeKey)
            this._extension._scheduleReload?.();
        this._runtimeKey = key;
        this._syncTerminal(pack.entry?.theme ?? null);
        syncThemeSettings(this._settings, pack.entry?.theme ?? null);
        this._syncFonts(pack.entry);
        this._syncPausedExtensions(pack.entry);
        this._overlay.sync(this._settings.get_boolean('theme-ornaments'), {online: () => this._extension._modules?.length ?? 0,
            shortcuts: () => shortcutHints(key => this._settings.get_strv(key))});
        // ONE stylesheet: generated rules (or the complete theme) first, yours
        // after. Rules of equal weight are only ordered reliably inside a single
        // sheet, so merging is what makes "the last one wins" true.
        let combined = pack.entry ? `${pack.css}\n` : '';
        for (const path of pack.entry ? [USER_CSS] : [GENERATED, USER_CSS]) {
            try {
                const [ok, bytes] = GLib.file_get_contents(path);
                if (ok)
                    combined += `${new TextDecoder().decode(bytes)}
`;
            } catch {
                // user.css may not exist yet.
            }
        }
        const processed = GLib.build_filenamev([CONFIG_DIR, '.theme.loaded.css']);
        try {
            GLib.file_set_contents(processed, important(combined));
            const file = Gio.File.new_for_path(processed);
            theme.load_stylesheet(file);
            this._loaded.set(processed, file);
        } catch (e) {
            // A typo in user.css must never break the shell: say so, fall back
            // to the generated rules alone.
            logError(e, 'GNOMAC theme: the stylesheet was not loaded (a theme or user.css is wrong)');
            if (pack.entry) {
                // The theme alone: if that loads, the fault was user.css.
                try {
                    GLib.file_set_contents(processed, important(pack.css));
                    const file = Gio.File.new_for_path(processed);
                    theme.load_stylesheet(file);
                    this._loaded.set(processed, file);
                    Main.notify('GNOMAC', 'user.css : erreur de syntaxe, fichier ignoré');
                    St.ThemeContext.get_for_stage(global.stage).set_theme(theme);
                } catch {
                    // The theme itself is refused: never leave the user with a
                    // broken shell, back to the base look.
                    Main.notify('GNOMAC', t(`Theme “${pack.entry.name}” refused: back to the base theme`,
                        `Thème « ${pack.entry.name} » refusé : retour au thème de base`));
                    this._settings.set_boolean('theme-pack-enabled', false);
                }
                return;
            }
            try {
                Main.notify('GNOMAC', 'user.css : erreur de syntaxe, fichier ignoré');
                const fallback = GLib.build_filenamev([CONFIG_DIR, '.theme.fallback.css']);
                GLib.file_set_contents(fallback, important(buildCss(this._settings)));
                const file = Gio.File.new_for_path(fallback);
                theme.load_stylesheet(file);
                this._loaded.set(fallback, file);
            } catch {}
        }
        // Restyle what is already on screen.
        St.ThemeContext.get_for_stage(global.stage).set_theme(theme);
    }
}
