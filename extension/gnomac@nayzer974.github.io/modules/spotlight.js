// Spotlight (Super+Space): a floating Liquid Glass search bar above the
// windows. Results: applications, a calculator, system actions and a web
// search fallback. Keyboard first: type, arrows to move, Enter to open,
// Escape to dismiss. Opening uses a spring so the bar "lands" like macOS.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {GlassSurface, clearGlassParams, glassBlur} from '../lib/glass.js';
import {clipboardItems, copyText, startClipboard, stopClipboard} from '../lib/clipboardHistory.js';
import {shortcutLabel} from '../lib/keys.js';
import {menuEntries} from './appMenus.js';
import {Spring, getTicker} from '../lib/spring.js';
import {evaluate, format, looksLikeMath} from '../lib/calculator.js';
import {emojiEntries} from '../lib/emojiData.js';
import {emojiQuery, searchEmoji} from '../lib/emojiSearch.js';
import * as Session from '../lib/session.js';
import {showGuide} from '../lib/guide.js';
import {cancelBenchmarks} from '../lib/benchControl.js';
import {displayInfo} from '../lib/display.js';
import {availableActions} from '../lib/displayLayout.js';
import {t} from '../lib/i18n.js';
import {themeState} from '../lib/themeState.js';

const WIDTH = 680;
const BAR_HEIGHT = 56;
const MAX_APPS = 6;
const RADIUS = 26;
const MORPH_MS = 420;
const SHORTCUT_KEY = 'spotlight-shortcut';
const WM_KEYBINDINGS = 'org.gnome.desktop.wm.keybindings';

const decimalComma = (GLib.get_language_names()[0] ?? '').startsWith('fr');

// Several displays: make one the main display, mirror, extend, turn one off or
// on. Nothing is offered with a single display.
const DISPLAY_WORDS = ['display', 'displays', 'ecran', 'écran', 'ecrans', 'écrans', 'screen', 'monitor', 'moniteur',
    'principal', 'main', 'mirror', 'miroir', 'dupliquer', 'extend', 'etendre', 'étendre', 'off', 'on', 'eteindre',
    'éteindre', 'allumer', 'placer', 'gauche', 'droite', 'left', 'right', 'above', 'below', 'move', 'seulement', 'only'];

function displayEntries() {
    const say = (en, fr, ...names) => names.reduce((text, name) => text.replace('%s', name), t(en, fr));
    return availableActions(displayInfo.state?.displays ?? [], say).map(action => ({
        name: action.label,
        keywords: DISPLAY_WORDS,
        icon: 'video-display-symbolic',
        run: () => displayInfo.apply(action.action, action.connector, action.options).catch(e =>
            Main.notify('GNOMAC', `${t('Cannot change the displays: ', 'Impossible de modifier les écrans : ')}${e.message}`)),
    }));
}

// Complete themes: one entry per usable theme (choosing one replaces the one
// that is on), and the way back to the base theme while one is on.
function themeEntries(extension) {
    const themes = extension?.themeCustom;
    if (!themes)
        return [];
    const active = themes.active();
    const words = ['theme', 'thème', 'themes', 'style', 'custom', 'personnaliser', 'full', 'complet', 'base'];
    const entries = themes.list().filter(e => e.theme).map(e => ({
        name: active?.id === e.id ? t(`Theme “${e.name}” (on)`, `Thème « ${e.name} » (actif)`)
            : t(`Use the “${e.name}” theme`, `Utiliser le thème « ${e.name} »`),
        keywords: [...words, e.id, ...e.name.toLowerCase().split(/\s+/)],
        icon: 'applications-graphics-symbolic',
        run: () => themes.activate(e.id),
    }));
    if (active) {
        entries.push({name: t('Back to the base theme', 'Retour au thème de base'), keywords: [...words, 'retour', 'back', 'off', 'desactiver'],
            icon: 'edit-undo-symbolic', run: () => themes.deactivate()});
    }
    return entries;
}

function systemActionEntries(extension) {
    const entry = (name, keywords, icon, run) => ({name, keywords, icon, run});
    return [
        entry(t('Displays…', 'Écrans…'), DISPLAY_WORDS, 'video-display-symbolic', () => extension?.displays?.open()),
        ...displayEntries(),
        ...themeEntries(extension),
        entry(t('Pick a Colour', 'Pipette de couleur'), ['pipette', 'couleur', 'color', 'colour', 'pick'], 'color-select-symbolic',
            () => extension?._modules?.find(m => m.constructor.name === 'ColorPicker')?.pickLater()),
        entry(t('Keep Awake', 'Garder éveillé'), ['éveillé', 'eveille', 'garder', 'awake', 'caffeine', 'caféine', 'veille'], 'view-reveal-symbolic',
            () => extension?._modules?.find(m => m.constructor.name === 'KeepAwake')?.flip()),
        entry(t('Check for GNOMAC Updates', 'Rechercher des mises à jour GNOMAC'), ['update', 'mise', 'jour', 'maj', 'upgrade'],
            'software-update-available-symbolic', () => extension?.updater?.check({manual: true})),
        entry(t('Liquid Glass Debug', 'Débogage Liquid Glass'), ['glass', 'verre', 'debug', 'liquid', 'fps'],
            'applications-engineering-symbolic', () => extension?.glassDebug?.toggle()),
        entry(t('Mission Control (experimental)', 'Mission Control (expérimental)'), ['mission', 'control', 'expose', 'fenetres', 'windows'],
            'view-grid-symbolic', () => import('../lib/missionControl.js').then(m => (m.missionControl.active ? m.exitMissionControl(null) : m.enterMissionControl()))),
        entry(t('Install the Login Screen', 'Installer l’écran de connexion'), ['login', 'gdm', 'connexion', 'ecran', 'écran', 'lock'],
            'system-lock-screen-symbolic', () => import('../lib/gdmInstall.js').then(m => m.installLoginScreen(false))),
        entry(t('Check the Login Screen', 'Vérifier l’écran de connexion'), ['login', 'gdm', 'connexion', 'verifier', 'vérifier', 'check'],
            'system-lock-screen-symbolic', () => import('../lib/gdmInstall.js').then(m => m.checkLoginScreen())),
        entry(t('What’s New in GNOMAC', 'Nouveautés de GNOMAC'), ['nouveautes', 'nouveautés', 'whats', 'new', 'changelog', 'version'],
            'starred-symbolic', () => extension?.updater?.showWhatsNew(true)),
        entry(t(`${themeState.brandName} Settings`, `Paramètres ${themeState.brandName}`), ['parametres', 'paramètres', 'settings', 'reglages', 'réglages', 'preferences', 'gnomac'],
            'preferences-system-symbolic', () => extension?.settingsPanel?.open()),
        entry(t('BREACH (interface only)', 'BREACH (interface seule)'), ['breach', 'protocole', 'recherche', 'matrice', 'netrunner'],
            'system-search-symbolic', () => extension?.breach?.open()),
        entry(t('SYSTEM CONTROL', 'Contrôle système'), ['controle', 'contrôle', 'systeme', 'système', 'control', 'wifi', 'bluetooth', 'volume', 'luminosite', 'luminosité', 'quick'],
            'preferences-system-symbolic', () => extension?.systemControl?.open()),
        entry(t('Console', 'Console'), ['console', 'terminal', 'shell', 'fish', 'tty'],
            'utilities-terminal-symbolic', () => extension?.consoleLauncher?.open()),
        entry(t('Notification Center', 'Centre de notifications'), ['notifications', 'notification', 'centre', 'center', 'cloche'],
            'preferences-system-notifications-symbolic', () => extension?.notificationCenter?.toggle()),
        entry(t('GNOMAC Diagnostics', 'GNOMAC Diagnostics'), ['diagnostics', 'diagnostic', 'gnomac', 'gpu', 'info', 'system'],
            'dialog-information-symbolic', () => import('../lib/diagnostics.js').then(m => m.showDiagnostics(extension))),
        entry(t('Motion Benchmark', 'Motion Benchmark'), ['motion', 'benchmark', 'bench', 'fps', 'windows', 'animations'],
            'utilities-system-monitor-symbolic', () => import('../lib/motionBench.js').then(m => m.runMotionBench(extension))),
        entry(t('Glass Benchmark', 'Glass Benchmark'), ['glass', 'benchmark', 'bench', 'fps', 'performance'],
            'utilities-system-monitor-symbolic', () => import('../lib/glassBench.js').then(m => m.runGlassBench(extension))),
        entry(t('Glass Inspector', 'Glass Inspector'), ['glass', 'inspector', 'inspecteur', 'fps', 'debug'],
            'utilities-system-monitor-symbolic', () => extension?.glassDebug?.toggleInspector()),
        entry(t('Liquid Glass Groups', 'Groupes Liquid Glass'), ['glass', 'groups', 'groupes', 'verre', 'debug', 'blur'],
            'view-grid-symbolic', () => extension?.glassDebug?.toggleGroups()),
        entry(t('Customise the Theme (user.css)', 'Personnaliser le thème (user.css)'),
            ['theme', 'thème', 'theme', 'css', 'couleur', 'style', 'personnaliser', 'customise'],
            'applications-graphics-symbolic', () => {
                const path = GLib.build_filenamev([GLib.get_user_config_dir(), 'gnomac', 'user.css']);
                Gio.AppInfo.launch_default_for_uri(Gio.File.new_for_path(path).get_uri(), null);
            }),
        entry(t('GNOMAC Guide', 'Guide GNOMAC'), ['guide', 'aide', 'help', 'raccourcis', 'shortcuts', 'tuto', 'gnomac', 'disposition', 'tiling'],
            'help-about-symbolic', () => showGuide()),
        entry(t('Preview Start-up Animation', 'Aperçu de l’animation de démarrage'),
            ['startup', 'demarrage', 'démarrage', 'boot', 'hello', 'animation', 'apercu', 'aperçu'],
            'media-playback-start-symbolic', () => extension?._modules?.find(m => m.constructor.name === 'BootShutdown')
                ?.previewBoot()),
        entry(t('Toggle Stage Manager', 'Activer le Stage Manager'), ['stage', 'manager', 'fenetres', 'fenêtres', 'windows'],
            'view-dual-symbolic', () => extension?._modules?.find(m => m.constructor.name === 'StageManager')?.toggle()),
        entry(t('Edit Widgets…', 'Modifier les widgets…'), ['widget', 'widgets', 'bureau', 'desktop', 'edit'],
            'view-grid-symbolic', () => extension?.widgets?.startEditing()),
        entry(t('Lock Screen', 'Verrouiller l\'écran'), ['lock', 'verrouiller', 'verrou'],
            'system-lock-screen-symbolic', () => Session.lockScreen()),
        entry(t('Sleep', 'Suspendre l\'activité'), ['sleep', 'suspend', 'veille', 'suspendre'],
            'weather-clear-night-symbolic', () => Session.suspend()),
        entry(t('Restart…', 'Redémarrer…'), ['restart', 'reboot', 'redemarrer', 'redémarrer'],
            'system-reboot-symbolic', () => Session.restart()),
        entry(t('Shut Down…', 'Éteindre…'), ['shutdown', 'power off', 'eteindre', 'éteindre'],
            'system-shutdown-symbolic', () => Session.powerOff()),
        entry(t('Log Out…', 'Fermer la session…'), ['logout', 'log out', 'deconnexion', 'déconnexion', 'session'],
            'system-log-out-symbolic', () => Session.logOut()),
    ];
}

const ResultRow = GObject.registerClass({
    Signals: {'activate': {}, 'hovered': {}},
}, class ResultRow extends St.BoxLayout {
    _init(result) {
        super._init({
            style_class: 'gnomac-spotlight-row',
            reactive: true,
            track_hover: true,
            x_expand: true,
        });
        this.result = result;

        let icon;
        if (result.app)
            icon = result.app.create_icon_texture(28);
        else if (result.gicon)
            icon = new St.Icon({gicon: result.gicon, icon_size: 28});
        else
            icon = new St.Icon({icon_name: result.icon, icon_size: 20, style_class: 'gnomac-spotlight-symbol'});
        const iconBox = new St.Bin({style_class: 'gnomac-spotlight-row-icon', child: icon});
        this.add_child(iconBox);

        const title = new St.Label({
            text: result.title,
            style_class: 'gnomac-spotlight-row-title',
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
        });
        title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this.add_child(title);

        if (result.subtitle) {
            this.add_child(new St.Label({
                text: result.subtitle,
                style_class: 'gnomac-spotlight-row-subtitle',
                y_align: Clutter.ActorAlign.CENTER,
            }));
        }

        this.connect('notify::hover', () => {
            if (this.hover)
                this.emit('hovered');
        });
        this.connect('button-release-event', () => {
            this.emit('activate');
            return Clutter.EVENT_STOP;
        });
    }

    set selected(value) {
        if (value)
            this.add_style_pseudo_class('selected');
        else
            this.remove_style_pseudo_class('selected');
    }
});

export class Spotlight {
    constructor(extension) {
        this._extension = extension;
        this._settings = extension.getSettings();
        this._rows = [];
        this._selected = -1;
        this._grab = null;
        this._mode = 'all';
        this._fileCache = new Map();
        this._tick = dt => this._onTick(dt);
    }

    enable() {
        this._freeSuperSpace();

        this._root = new St.Widget({
            name: 'gnomacSpotlight',
            reactive: true,
            visible: false,
        });
        this._root.connect('button-press-event', (_actor, event) => {
            const [x, y] = event.get_coords();
            const [cx, cy] = this._card.get_transformed_position();
            const inside = x >= cx && x <= cx + this._card.width &&
                y >= cy && y <= cy + this._card.height;
            if (!inside)
                this.close();
            return Clutter.EVENT_PROPAGATE;
        });

        this._card = new St.Widget({style_class: 'gnomac-spotlight-card'});
        this._card.set_pivot_point(0.5, 0.0);
        this._glass = new GlassSurface({
            backdrop: 'windows',
            blur: Math.max(glassBlur(this._settings), 9),
            glass: {
                ...clearGlassParams(this._settings, RADIUS),
                refraction: this._settings.get_double('glass-refraction') * 1.2,
            },
        });
        this._card.add_child(this._glass);

        this._content = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'gnomac-spotlight-content',
        });
        this._card.add_child(this._content);

        const bar = new St.BoxLayout({style_class: 'gnomac-spotlight-bar'});
        bar.add_child(new St.Icon({
            icon_name: 'system-search-symbolic',
            style_class: 'gnomac-spotlight-search-icon',
            y_align: Clutter.ActorAlign.CENTER,
        }));
        this._entry = new St.Entry({
            style_class: 'gnomac-spotlight-entry',
            hint_text: t('Search or Ask', 'Rechercher ou demander'),
            can_focus: true,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        bar.add_child(this._entry);

        // Tahoe Spotlight modes: Apps, Files, Actions, Clipboard (Ctrl+1…4).
        this._modeButtons = new Map();
        const modes = [
            ['apps', 'view-app-grid-symbolic', t('Applications', 'Applications')],
            ['files', 'folder-symbolic', t('Files', 'Fichiers')],
            ['actions', 'system-run-symbolic', t('Actions', 'Actions')],
            ['clipboard', 'edit-paste-symbolic', t('Clipboard', 'Presse-papiers')],
            ['menu', 'open-menu-symbolic', t('Menu Items', 'Éléments de menu')],
        ];
        this._modeHints = Object.fromEntries(modes.map(([id, , label]) => [id, label]));
        for (const [id, icon] of modes) {
            const button = new St.Button({
                style_class: 'gnomac-spotlight-mode',
                child: new St.Icon({icon_name: icon, icon_size: 15}),
                toggle_mode: true,
                can_focus: false,
                y_align: Clutter.ActorAlign.CENTER,
            });
            button.connect('clicked', () => this._setMode(button.checked ? id : 'all'));
            bar.add_child(button);
            this._modeButtons.set(id, button);
        }
        this._content.add_child(bar);

        this._results = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'gnomac-spotlight-results',
        });
        this._content.add_child(this._results);

        this._root.add_child(this._card);
        Main.layoutManager.uiGroup.add_child(this._root);

        const text = this._entry.clutter_text;
        text.connect('text-changed', () => this._search());
        text.connect('key-press-event', (_actor, event) => this._onKey(event));
        text.connect('activate', () => this._activateSelected());

        this._height = new Spring({stiffness: 420, damping: 34, value: BAR_HEIGHT});
        this._scale = new Spring({stiffness: 380, damping: 22, value: 1});

        Main.wm.addKeybinding(SHORTCUT_KEY, this._settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP,
            () => this.toggle());

        this._overviewId = Main.overview.connect('showing', () => this.close());

        // Remember what gets copied, for the Clipboard mode.
        startClipboard();
    }

    disable() {
        // A benchmark started from here must not outlive the module.
        cancelBenchmarks();
        stopClipboard();
        this._fileCache.clear();
        Main.wm.removeKeybinding(SHORTCUT_KEY);
        if (this._overviewId) {
            Main.overview.disconnect(this._overviewId);
            this._overviewId = 0;
        }
        this.close(false);
        getTicker().remove(this._tick);
        this._root?.destroy();
        this._root = null;
        this._restoreSuperSpace();
    }

    // GNOME binds Super+Space to "next input source". Spotlight needs it, so
    // it is lifted while GNOMAC runs and handed back on disable.
    _freeSuperSpace() {
        const wanted = this._settings.get_strv(SHORTCUT_KEY);
        this._wmSettings = new Gio.Settings({schema_id: WM_KEYBINDINGS});
        this._savedInputSource = null;
        const current = this._wmSettings.get_strv('switch-input-source');
        const kept = current.filter(accel => !wanted.includes(accel));
        if (kept.length !== current.length) {
            this._savedInputSource = current;
            this._wmSettings.set_strv('switch-input-source', kept);
        }
    }

    _restoreSuperSpace() {
        if (this._savedInputSource)
            this._wmSettings.set_strv('switch-input-source', this._savedInputSource);
        this._savedInputSource = null;
        this._wmSettings = null;
    }

    // `source`: the actor that opened it (the menu bar magnifier); the glass
    // then forms from that point instead of from its centre.
    toggle(source = null) {
        // A bar that is still closing (the animation takes a third of a second)
        // counts as closed: the shortcut pressed again opens it again, instead
        // of closing what is already closing.
        if (this._root.visible && !this._closing)
            this.close();
        else
            this.open(source);
    }

    open(source = null) {
        if (this._root.visible && !this._closing)
            return;
        // Whatever was closing is cancelled: its end must not hide the bar again.
        this._closing = false;
        this._closeToken = null;
        // On the display the pointer is on (the main one if it cannot be told).
        const monitor = Main.layoutManager.monitors[global.display.get_current_monitor()] ??
            Main.layoutManager.primaryMonitor;
        displayInfo.refresh();
        this._extension.themeCustom?.refresh();
        this._root.set_position(monitor.x, monitor.y);
        this._root.set_size(monitor.width, monitor.height);
        this._cardX = Math.round((monitor.width - WIDTH) / 2);
        this._cardY = Math.round(monitor.height * 0.22);
        this._app = Shell.WindowTracker.get_default().focus_app;
        this._entry.text = '';
        this._setMode('all', false);
        this._clearResults();

        this._root.show();
        Main.layoutManager.uiGroup.set_child_above_sibling(this._root, null);
        this._grab = Main.pushModal(this._root, {actionMode: Shell.ActionMode.POPUP});
        global.stage.set_key_focus(this._entry.clutter_text);

        this._height.snap(BAR_HEIGHT);
        this._morph = null;
        this._card.remove_all_transitions();
        // The bar starts as a dot at its own centre and spreads to both sides
        // (the glass is one surface all the way). `source` no longer sets where
        // it starts from: it opens where it will stay.
        this._srcRect = {x: this._cardX + WIDTH / 2 - BAR_HEIGHT / 2, y: this._cardY,
            width: BAR_HEIGHT, height: BAR_HEIGHT};
        if (this._srcRect && St.Settings.get().enable_animations) {
            // The magnifier's glass BECOMES the search bar: the same surface
            // grows from the button to the bar (shape, radius and optics change
            // continuously) and the content settles in once there is room.
            this._scale.snap(1);
            this._card.opacity = 255;
            this._morph = {start: GLib.get_monotonic_time(), duration: MORPH_MS, dir: 1};
            this._layout();
        } else {
            this._scale.snap(0.9);
            this._scale.setTarget(1);
            this._card.opacity = 0;
            this._card.ease({opacity: 255, duration: 140, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            // The glass forms (optics settle, blur eases down) instead of fading in.
            this._layout();
            this._glass?.materialize({duration: 320});
        }
        getTicker().add(this._tick);
    }

    close(animate = true) {
        if (!this._root?.visible)
            return;
        // Closing twice in a row (Escape then the shortcut) changes nothing; closing
        // at once (the module is stopped, the overview opens) always goes through.
        if (this._closing && animate)
            return;
        if (this._grab) {
            Main.popModal(this._grab);
            this._grab = null;
        }
        if (!animate) {
            this._closing = false;
            this._closeToken = null;
            this._root.hide();
            return;
        }
        const token = this._closeToken = {};
        this._closing = true;
        const finish = () => {
            // Opened again in the meantime: nothing to finish.
            if (this._closeToken !== token)
                return false;
            this._closing = false;
            this._closeToken = null;
            return true;
        };
        if (this._srcRect && St.Settings.get().enable_animations) {
            // The bar compresses back into the magnifier.
            this._morph = {start: GLib.get_monotonic_time(), duration: MORPH_MS * 0.8, dir: -1,
                onDone: () => {
                    if (!finish())
                        return;
                    this._root?.hide();
                    this._morph = null;
                    this._card?.set_clip_to_allocation(false);
                    this._content?.set_opacity(255);
                    this._glass?.setGlass({form: 1, radius: RADIUS});
                }};
            getTicker().add(this._tick);
            return;
        }
        this._card.ease({
            opacity: 0,
            scale_x: 0.96,
            scale_y: 0.96,
            duration: 120,
            mode: Clutter.AnimationMode.EASE_IN_QUAD,
            onStopped: () => {
                if (!finish())
                    return;
                this._root?.hide();
                this._card?.set_scale(1, 1);
            },
        });
    }

    _onTick(dt) {
        if (!this._root?.visible)
            return false;
        this._height.step(dt);
        this._scale.step(dt);
        this._layout();
        return !(this._height.settled && this._scale.settled) || !!this._morph;
    }

    // A source actor's rectangle in the root's coordinates, or null.
    _rectOf(actor) {
        if (!actor?.get_stage?.())
            return null;
        const [x, y] = actor.get_transformed_position();
        const [w, h] = actor.get_transformed_size();
        return {x: x - this._root.x, y: y - this._root.y, width: Math.max(8, w), height: Math.max(8, h)};
    }

    // Where the card is while it morphs between the magnifier and the bar.
    _morphLayout(height) {
        const m = this._morph;
        const raw = Math.min(1, Math.max(0, (GLib.get_monotonic_time() - m.start) / 1000 / m.duration));
        const progress = m.dir > 0 ? raw : 1 - raw;
        const e = 1 - (1 - progress) ** 3;
        const src = this._srcRect;
        const lerp = (a, b) => a + (b - a) * e;
        const width = Math.round(lerp(src.width, WIDTH));
        const h = Math.round(lerp(src.height, height));
        const radius = Math.round(lerp(Math.min(src.width, src.height) / 2, RADIUS));
        this._card.set_clip_to_allocation(true);
        this._card.set_scale(1, 1);
        this._card.set_position(Math.round(lerp(src.x, this._cardX)), Math.round(lerp(src.y, this._cardY)));
        this._card.set_size(width, h);
        this._glass.set_size(width, h);
        this._content.set_size(WIDTH, height);
        // The content shows once the card is wide enough to hold it.
        this._content.opacity = Math.round(255 * Math.min(1, Math.max(0, (progress - 0.45) / 0.4)));
        // The glass swells through the middle of the move, then settles.
        this._glass.setGlass({radius, form: 1 - 0.5 * Math.sin(Math.PI * progress)});
        this._glass.setStageOrigin(this._root.x + this._card.x, this._root.y + this._card.y);
        if (raw >= 1) {
            this._morph = null;
            this._card.set_clip_to_allocation(false);
            this._content.opacity = 255;
            this._glass.setGlass({radius: RADIUS, form: 1});
            if (m.dir < 0)
                m.onDone?.();
            else
                this._layout();
        }
    }

    _layout() {
        const height = Math.round(this._height.value);
        if (this._morph) {
            this._morphLayout(height);
            return;
        }
        this._card.set_position(this._cardX, this._cardY);
        this._card.set_size(WIDTH, height);
        this._card.set_scale(this._scale.value, this._scale.value);
        this._glass.set_size(WIDTH, height);
        this._glass.setStageOrigin(this._root.x + this._cardX, this._root.y + this._cardY);
        this._content.set_size(WIDTH, height);
    }

    _clearResults() {
        this._results.destroy_all_children();
        this._rows = [];
        this._selected = -1;
    }

    _setMode(mode, search = true) {
        this._mode = mode;
        for (const [id, button] of this._modeButtons)
            button.checked = id === mode;
        this._entry.hint_text = mode === 'all'
            ? t('Search or Ask', 'Rechercher ou demander')
            : this._modeHints[mode];
        if (search)
            this._search();
    }

    _collect(query) {
        const q = query.trim();
        switch (this._mode) {
        case 'apps':
            return this._appResults(q.toLowerCase(), q ? MAX_APPS * 2 : 12);
        case 'files':
            return this._fileResults(q);
        case 'actions':
            return this._actionResults(q.toLowerCase(), true);
        case 'clipboard':
            return this._clipboardResults(q.toLowerCase());
        case 'menu':
            return this._menuResults(q.toLowerCase());
        }
        return this._allResults(q);
    }

    _appResults(lower, limit) {
        const appSystem = Shell.AppSystem.get_default();
        const usage = Shell.AppUsage.get_default();
        const apps = lower
            ? Shell.AppSystem.search(lower)
                .flatMap(group => [...group].sort((a, b) => usage.compare(a, b)))
                .map(id => appSystem.lookup_app(id))
            : usage.get_most_used();
        return apps
            .filter(app => app && app.app_info?.should_show())
            .slice(0, limit)
            .map(app => ({
                section: t('Applications', 'Applications'),
                title: app.get_name(),
                subtitle: app.state === Shell.AppState.RUNNING ? t('Open', 'Ouverte') : '',
                app,
                run: () => app.activate(),
            }));
    }

    _actionResults(lower, all = false) {
        return systemActionEntries(this._extension)
            .filter(action => {
                if (!lower)
                    return all;
                const words = [...action.name.toLowerCase().split(/[\s'’]+/), ...action.keywords];
                return lower.length >= 2 && words.some(word => word.startsWith(lower));
            })
            .map(action => ({
                section: t('System', 'Système'),
                title: action.name,
                icon: action.icon,
                run: action.run,
            }));
    }

    _clipboardResults(lower) {
        return clipboardItems()
            .filter(text => !lower || text.toLowerCase().includes(lower))
            .slice(0, 10)
            .map(text => ({
                section: t('Clipboard', 'Presse-papiers'),
                title: text.replace(/\s+/g, ' ').slice(0, 90),
                icon: 'edit-paste-symbolic',
                subtitle: t('Enter to copy', 'Entrée pour copier'),
                run: () => copyText(text),
            }));
    }

    // Tahoe's "Menu Items": search the focused app's menus and run them.
    _menuResults(lower) {
        return menuEntries(this._app)
            .filter(e => !lower || `${e.menu} ${e.label}`.toLowerCase().includes(lower))
            .slice(0, 10)
            .map(e => ({
                section: this._app?.get_name() ?? t('Menu Items', 'Éléments de menu'),
                title: `${e.menu} › ${e.label}`,
                subtitle: e.shortcut ? shortcutLabel(e.shortcut) : '',
                icon: 'open-menu-symbolic',
                run: e.action,
            }));
    }

    // Files come from Nautilus' own search provider (the one the GNOME
    // overview uses); answers arrive asynchronously and are cached per query.
    _fileResults(q) {
        if (q.length < 2)
            return [];
        // null marks a search still running.
        if (this._fileCache.has(q))
            return this._fileCache.get(q) ?? [];
        this._fileCache.set(q, null);
        this._queryFiles(q);
        return [];
    }

    _queryFiles(q) {
        const call = (method, args, type, callback, onError = () => {}) => Gio.DBus.session.call(
            'org.gnome.Nautilus', '/org/gnome/Nautilus/SearchProvider',
            'org.gnome.Shell.SearchProvider2', method, args, new GLib.VariantType(type),
            Gio.DBusCallFlags.NONE, 10000, null, (conn, res) => {
                let value;
                try {
                    value = conn.call_finish(res).deepUnpack()[0];
                } catch (e) {
                    onError(e);
                    return;
                }
                callback(value);
            });
        const terms = q.split(/\s+/).filter(Boolean);
        call('GetInitialResultSet', new GLib.Variant('(as)', [terms]), '(as)', ids => {
            const top = ids.slice(0, 8);
            if (!top.length) {
                this._findFiles(q);
                return;
            }
            call('GetResultMetas', new GLib.Variant('(as)', [top]), '(aa{sv})', metas => {
                const results = metas.map(meta => {
                    const get = key => meta[key]?.deepUnpack?.() ?? meta[key];
                    let gicon = null;
                    try {
                        if (meta.icon)
                            gicon = Gio.icon_deserialize(meta.icon);
                        else if (get('gicon'))
                            gicon = Gio.icon_new_for_string(get('gicon'));
                    } catch {}
                    const id = get('id');
                    return {
                        section: t('Files', 'Fichiers'),
                        title: get('name') ?? id,
                        subtitle: get('description') ?? '',
                        gicon,
                        icon: 'text-x-generic-symbolic',
                        run: () => call('ActivateResult',
                            new GLib.Variant('(sasu)', [id, terms, global.get_current_time()]), '()', () => {}),
                    };
                });
                this._storeFiles(q, results);
            });
        }, () => this._findFiles(q));
    }

    _storeFiles(q, results) {
        this._fileCache.set(q, results);
        if (this._root?.visible && this._mode === 'files' && this._entry.text.trim() === q)
            this._search();
    }

    // Without Nautilus' indexer: a plain name search in the home folder,
    // hidden folders excluded.
    _findFiles(q) {
        let proc;
        try {
            proc = Gio.Subprocess.new(['find', GLib.get_home_dir(), '-maxdepth', '4',
                '-not', '-path', '*/.*', '-iname', `*${q}*`],
            Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
        } catch (e) {
            logError(e, 'GNOMAC Spotlight find');
            return;
        }
        proc.communicate_utf8_async(null, null, (sub, res) => {
            let out = '';
            try {
                [, out] = sub.communicate_utf8_finish(res);
            } catch {
                return;
            }
            const results = (out ?? '').split('\n').filter(Boolean).slice(0, 8).map(path => {
                const file = Gio.File.new_for_path(path);
                let gicon = null;
                try {
                    gicon = file.query_info('standard::icon', Gio.FileQueryInfoFlags.NONE, null).get_icon();
                } catch {}
                return {
                    section: t('Files', 'Fichiers'),
                    title: file.get_basename(),
                    subtitle: GLib.path_get_dirname(path).replace(GLib.get_home_dir(), '~'),
                    gicon,
                    icon: 'text-x-generic-symbolic',
                    run: () => Gio.AppInfo.launch_default_for_uri(file.get_uri(),
                        global.create_app_launch_context(0, -1)),
                };
            });
            this._storeFiles(q, results);
        });
    }

    _allResults(q) {
        const results = [];
        if (!q)
            return results;
        const lower = q.toLowerCase();

        // ":sourire" or "emoji sourire": emojis, copied on Enter.
        const wanted = emojiQuery(q);
        if (wanted) {
            return searchEmoji(emojiEntries(), wanted, 8).map(emoji => ({
                section: t('Emoji', 'Émojis'),
                title: `${emoji.char}  ${emoji.name}`,
                subtitle: t('Enter to copy', 'Entrée pour copier'),
                icon: 'face-smile-symbolic',
                run: () => St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, emoji.char),
            }));
        }

        if (looksLikeMath(q)) {
            try {
                const value = format(evaluate(q), decimalComma);
                results.push({
                    section: t('Calculator', 'Calculatrice'),
                    title: `= ${value}`,
                    subtitle: t('Enter to copy', 'Entrée pour copier'),
                    icon: 'accessories-calculator-symbolic',
                    run: () => St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, value),
                });
            } catch {
                // Incomplete expression while typing: no calculator row.
            }
        }

        // Same ranking as the GNOME overview: match quality groups first,
        // then usage frequency inside each group.
        const appSystem = Shell.AppSystem.get_default();
        const usage = Shell.AppUsage.get_default();
        const apps = Shell.AppSystem.search(lower)
            .flatMap(group => [...group].sort((a, b) => usage.compare(a, b)))
            .map(id => appSystem.lookup_app(id))
            .filter(app => app && app.app_info?.should_show())
            .slice(0, MAX_APPS);
        for (const app of apps) {
            results.push({
                section: t('Applications', 'Applications'),
                title: app.get_name(),
                subtitle: app.state === Shell.AppState.RUNNING ? t('Open', 'Ouverte') : '',
                app,
                run: () => app.activate(),
            });
        }

        for (const action of systemActionEntries(this._extension)) {
            const words = [...action.name.toLowerCase().split(/[\s'’]+/), ...action.keywords];
            const hit = words.some(word => word.startsWith(lower));
            if (hit && lower.length >= 2) {
                results.push({
                    section: t('System', 'Système'),
                    title: action.name,
                    icon: action.icon,
                    run: action.run,
                });
            }
        }

        // A question or a long sentence is an "Ask", as in macOS 27.
        if (q.endsWith('?') || q.split(/\s+/).length >= 4) {
            results.unshift({
                section: t('Ask', 'Demander'),
                title: t(`Ask: “${q}”`, `Demander : « ${q} »`),
                icon: 'dialog-question-symbolic',
                run: () => Gio.AppInfo.launch_default_for_uri(
                    `https://duckduckgo.com/?q=${encodeURIComponent(q)}&ia=chat`,
                    global.create_app_launch_context(0, -1)),
            });
        }

        results.push({
            section: t('Web', 'Web'),
            title: t(`Search the web for “${q}”`, `Rechercher « ${q} » sur le Web`),
            icon: 'web-browser-symbolic',
            run: () => Gio.AppInfo.launch_default_for_uri(
                `https://duckduckgo.com/?q=${encodeURIComponent(q)}`,
                global.create_app_launch_context(0, -1)),
        });
        return results;
    }

    _search() {
        this._clearResults();
        const results = this._collect(this._entry.text);
        let section = null;
        for (const result of results) {
            if (result.section !== section) {
                section = result.section;
                this._results.add_child(new St.Label({
                    text: section,
                    style_class: 'gnomac-spotlight-section',
                }));
            }
            const row = new ResultRow(result);
            const index = this._rows.length;
            row.connect('activate', () => this._activate(index));
            row.connect('hovered', () => this._select(index));
            this._results.add_child(row);
            this._rows.push(row);
        }
        if (!results.length && this._mode !== 'all') {
            const waiting = this._mode === 'files' && this._fileCache.get(this._entry.text.trim()) === null;
            this._results.add_child(new St.Label({
                text: waiting ? t('Searching…', 'Recherche…') : t('No Results', 'Aucun résultat'),
                style_class: 'gnomac-spotlight-section',
            }));
        }
        this._select(this._rows.length ? 0 : -1);
        // Measure instead of summing constants so CSS changes never make the
        // last row overflow the glass.
        const [, natural] = this._results.get_preferred_height(WIDTH);
        const shown = results.length || this._mode !== 'all';
        this._height.setTarget(BAR_HEIGHT + (shown ? natural : 0));
        getTicker().add(this._tick);
    }

    _select(index) {
        if (this._selected >= 0 && this._rows[this._selected])
            this._rows[this._selected].selected = false;
        this._selected = index;
        if (index >= 0)
            this._rows[index].selected = true;
    }

    _onKey(event) {
        const key = event.get_key_symbol();
        if (key === Clutter.KEY_Escape) {
            if (this._entry.text)
                this._entry.text = '';
            else
                this.close();
            return Clutter.EVENT_STOP;
        }
        const modes = ['apps', 'files', 'actions', 'clipboard', 'menu'];
        const digit = [Clutter.KEY_1, Clutter.KEY_2, Clutter.KEY_3, Clutter.KEY_4, Clutter.KEY_5].indexOf(key);
        if (digit >= 0 && (event.get_state() & Clutter.ModifierType.CONTROL_MASK)) {
            this._setMode(this._mode === modes[digit] ? 'all' : modes[digit]);
            return Clutter.EVENT_STOP;
        }
        if (!this._rows.length)
            return Clutter.EVENT_PROPAGATE;
        if (key === Clutter.KEY_Down || key === Clutter.KEY_Tab) {
            this._select((this._selected + 1) % this._rows.length);
            return Clutter.EVENT_STOP;
        }
        if (key === Clutter.KEY_Up || key === Clutter.KEY_ISO_Left_Tab) {
            this._select((this._selected - 1 + this._rows.length) % this._rows.length);
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _activateSelected() {
        if (this._selected >= 0)
            this._activate(this._selected);
    }

    _activate(index) {
        const row = this._rows[index];
        if (!row)
            return;
        this.close();
        try {
            row.result.run();
        } catch (e) {
            logError(e, 'GNOMAC Spotlight');
        }
    }
}
