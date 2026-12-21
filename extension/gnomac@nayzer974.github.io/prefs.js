import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {addBackupPreferences} from './lib/backupPrefs.js';
import {addPrayerPreferences} from './lib/prayerPrefs.js';
import {ACTIONS as CORNER_ACTIONS, settingKey} from './lib/cornersSpec.js';
import {addThemePackPreferences} from './lib/themePrefs.js';

const CORNER_LABELS = {
    'none': 'Aucune', 'mission-control': 'Mission Control', 'desktop': 'Afficher le bureau',
    'notifications': 'Centre de notifications', 'apps': 'Applications', 'launchpad': 'Launchpad',
    'lock': 'Verrouiller l’écran', 'display-sleep': 'Éteindre les écrans',
};

// ---------------------------------------------------------------- profile photo

// The photo lives in AccountsService, like the one of Settings › Users: GDM
// and the lock screen read it from there.
const ACCOUNTS = 'org.freedesktop.Accounts';

function accountsCall(path, iface, method, parameters, replyType) {
    return new Promise((resolve, reject) => {
        Gio.DBus.system.call(ACCOUNTS, path, iface, method, parameters,
            replyType ? new GLib.VariantType(replyType) : null, Gio.DBusCallFlags.NONE, -1, null,
            (connection, result) => {
                try {
                    resolve(connection.call_finish(result));
                } catch (e) {
                    reject(e);
                }
            });
    });
}

async function userPath() {
    const reply = await accountsCall('/org/freedesktop/Accounts', ACCOUNTS, 'FindUserByName',
        new GLib.Variant('(s)', [GLib.get_user_name()]), '(o)');
    return reply.deepUnpack()[0];
}

async function currentIcon() {
    const path = await userPath();
    const reply = await accountsCall(path, 'org.freedesktop.DBus.Properties', 'Get',
        new GLib.Variant('(ss)', [`${ACCOUNTS}.User`, 'IconFile']), '(v)');
    return reply.deepUnpack()[0].deepUnpack();
}

async function setIcon(file) {
    const path = await userPath();
    await accountsCall(path, `${ACCOUNTS}.User`, 'SetIconFile', new GLib.Variant('(s)', [file]), null);
}

export default class GnomacPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window._settings = settings;

        const page = new Adw.PreferencesPage({
            title: 'GNOMAC',
            icon_name: 'preferences-desktop-appearance-symbolic',
        });
        window.add(page);

        const group = (title, description = null) => {
            const g = new Adw.PreferencesGroup({title, description});
            page.add(g);
            return g;
        };
        const toggle = (g, key, title, subtitle = null) => {
            const row = new Adw.SwitchRow({title, subtitle});
            settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            g.add(row);
        };
        const spin = (g, key, title, min, max, step, digits = 0) => {
            const row = Adw.SpinRow.new_with_range(min, max, step);
            row.title = title;
            row.digits = digits;
            settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
            g.add(row);
        };

        const modules = group('Modules');
        toggle(modules, 'enable-dock', 'Dock');
        toggle(modules, 'enable-spotlight', 'Spotlight', 'Super + Espace : apps, calculs, actions système, recherche web');
        toggle(modules, 'enable-force-quit', 'Forcer à quitter', 'Super + Alt + Échap : choisir une application qui ne répond plus et la fermer de force');
        toggle(modules, 'enable-displays', 'Écrans', 'Super + Ctrl + D : écran principal, placement (gauche, droite, haut, bas), miroir, un seul écran');
        toggle(modules, 'enable-console', 'Console du thème', 'Super + Entrée : un vrai terminal (VTE) dessiné aux couleurs du thème, placé dans la zone libre du bureau à nœuds');
        toggle(modules, 'enable-window-frames', 'Cadres de fenêtres', 'Thèmes à nœuds : coin coupé et contour rouge autour des fenêtres (réglage ci-dessous)');
        toggle(modules, 'enable-glass-menus', 'Menus en verre', 'Tous les menus et le Centre de contrôle en Liquid Glass');
        toggle(modules, 'enable-window-animations', 'Animations des fenêtres', 'Ouverture, fermeture et effet Génie vers le dock');
        toggle(modules, 'enable-dynamic-island', 'Dynamic Island', 'Encoche : musique, minuteur, système, actions rapides, presse-papiers');
        toggle(modules, 'enable-widgets', 'Widgets du bureau', 'Batterie, calendrier, rappels, météo, lecteur');
        toggle(modules, 'enable-launchpad', 'Launchpad', 'Grille d’applications plein écran depuis le dock');
        toggle(modules, 'enable-notifications', 'Notifications macOS', 'Bannières en verre en haut à droite');
        toggle(modules, 'enable-lock-screen', 'Écran de verrouillage', 'Grande horloge en haut, mot de passe en bas, fond net au repos');
        toggle(modules, 'enable-vibrancy', 'Barre latérale Finder', 'Verre dépoli derrière la barre latérale de Fichiers');
        toggle(modules, 'enable-menubar-icons', 'Symboles de la barre de menus', 'Wi-Fi, batterie et Centre de contrôle façon macOS');
        toggle(modules, 'enable-app-menus', 'Menus d’app', 'Fichier, Édition, Présentation, Fenêtre, Aide pour l’app active');
        toggle(modules, 'enable-wallpaper-picker', 'Fonds d’écran', 'Super + W : carrousel et transition en cercle');
        toggle(modules, 'enable-boot-shutdown', 'Démarrage et extinction', 'Logo et barre de progression à l’ouverture de session, animation avant l’arrêt');
        toggle(modules, 'enable-appearance', 'Section Apparence', 'Couleur d’accentuation, clair/sombre, verre et style des icônes dans le Centre de contrôle');
        toggle(modules, 'enable-window-layout', 'Disposition des fenêtres', 'Super + Ctrl + flèches : moitiés ; Super + Ctrl + T : palette (quarts, tiers, centrer)');
        toggle(modules, 'enable-stage-manager', 'Stage Manager au démarrage', 'Ctrl + Super + M l’active ou le coupe à tout moment ; la fenêtre active reste au centre, les autres vont dans une bande à gauche');
        toggle(modules, 'enable-topbar', 'Barre de menus', 'Menu système, nom de l\'app active, horloge à droite');

        const corners = group('Coins actifs', 'Pousser le pointeur dans un coin de l’écran lance une action. Rien par défaut.');
        toggle(corners, 'enable-corners', 'Coins actifs');
        for (const [corner, title] of [['top-left', 'En haut à gauche'], ['top-right', 'En haut à droite'],
            ['bottom-left', 'En bas à gauche'], ['bottom-right', 'En bas à droite']]) {
            const key = settingKey(corner);
            const row = new Adw.ComboRow({title, model: Gtk.StringList.new(CORNER_ACTIONS.map(action => CORNER_LABELS[action]))});
            row.selected = Math.max(0, CORNER_ACTIONS.indexOf(settings.get_string(key)));
            row.connect('notify::selected', () => settings.set_string(key, CORNER_ACTIONS[row.selected]));
            corners.add(row);
        }

        const windows = group('Fenêtres', 'Comme le bureau de revo-shell. Laissé à l’extension « Rounded Window Corners » quand elle est active.');
        toggle(windows, 'enable-window-corners', 'Coins arrondis sur toutes les fenêtres', 'Sauf agrandies ou en plein écran');
        spin(windows, 'window-corner-radius', 'Rayon des coins (px)', 4, 30, 1);

        const symbols = group('Symboles de la barre de menus');
        toggle(symbols, 'menubar-wifi', 'Réseau');
        toggle(symbols, 'menubar-battery', 'Batterie');
        toggle(symbols, 'menubar-focus', 'Ne pas déranger');
        toggle(symbols, 'menubar-search', 'Loupe de Spotlight');
        toggle(symbols, 'menubar-keyboard', 'Disposition du clavier');

        const desktop = group('Bureau et outils');
        toggle(desktop, 'desktop-click-reveals', 'Un clic sur le fond d’écran montre le bureau', 'Comme sur macOS ; un second clic ramène les fenêtres');
        toggle(desktop, 'enable-keep-awake', 'Garder éveillé', 'Une tuile dans le Centre de contrôle : l’écran ne se met plus en veille');
        toggle(desktop, 'enable-color-picker', 'Pipette de couleur', 'Super + Alt + C ou « pipette » dans Spotlight : la couleur du pixel est copiée');
        // (GNOME's own setting: what a double click on a title bar does)
        const wm = new Gio.Settings({schema_id: 'org.gnome.desktop.wm.preferences'});
        const actions = [['toggle-maximize', 'Agrandir (comme « Zoom » sur macOS)'], ['minimize', 'Réduire dans le Dock'], ['none', 'Rien']];
        const doubleClick = new Adw.ComboRow({title: 'Double-clic sur une barre de titre', subtitle: 'Réglage de GNOME',
            model: Gtk.StringList.new(actions.map(([, label]) => label))});
        doubleClick.selected = Math.max(0, actions.findIndex(([value]) => value === wm.get_string('action-double-click-titlebar')));
        doubleClick.connect('notify::selected', () => wm.set_string('action-double-click-titlebar', actions[doubleClick.selected][0]));
        desktop.add(doubleClick);

        const behind = group('Verre derrière les fenêtres', 'Pour une application au fond translucide (kitty : background_opacity). Désactivez le flou d’une autre extension pour la même fenêtre.');
        toggle(behind, 'enable-window-glass', 'Liquid Glass derrière ces fenêtres', 'Le style de verre choisi plus haut ; « Revo » courbe ce qui est derrière les bords');
        const apps = new Adw.EntryRow({title: 'Applications (séparées par des virgules)', text: settings.get_strv('window-glass-apps').join(', ')});
        apps.connect('apply', () => settings.set_strv('window-glass-apps', apps.text.split(',').map(a => a.trim()).filter(Boolean)));
        apps.show_apply_button = true;
        behind.add(apps);
        spin(behind, 'window-glass-blur', 'Flou derrière la fenêtre', 0, 60, 1);

        const dock = group('Dock');
        toggle(dock, 'dock-auto-size', 'Taille automatique', 'Suit la hauteur de l’écran : le dock garde ses proportions si la résolution change');
        spin(dock, 'dock-size-scale', 'Taille (multiplicateur)', 0.5, 2.0, 0.05, 2);
        spin(dock, 'dock-icon-size', 'Taille des icônes (mode manuel, px)', 24, 128, 2);
        const positions = ['bottom', 'left', 'right'];
        const positionRow = new Adw.ComboRow({
            title: 'Position du dock',
            subtitle: 'En bas, à gauche ou à droite de l’écran (un thème complet garde son dock en bas)',
            model: Gtk.StringList.new(['En bas', 'À gauche', 'À droite']),
        });
        positionRow.selected = Math.max(0, positions.indexOf(settings.get_string('dock-position')));
        positionRow.connect('notify::selected', () =>
            settings.set_string('dock-position', positions[positionRow.selected]));
        dock.add(positionRow);
        toggle(dock, 'dock-minimized', 'Fenêtres réduites', 'Une miniature de chaque fenêtre réduite, à droite des applications ; un clic la ramène');
        toggle(dock, 'dock-autohide', 'Masquage automatique', 'Le dock sort de l’écran et revient quand le pointeur touche le bord ; il ne réserve plus de place aux fenêtres');
        toggle(dock, 'dock-magnification', 'Agrandissement');
        spin(dock, 'dock-max-scale', 'Agrandissement maximal', 1.0, 3.0, 0.05, 2);
        toggle(dock, 'dock-reserve-space', 'Réserver l\'espace', 'Les fenêtres maximisées s\'arrêtent au-dessus du dock');
        spin(dock, 'window-gap', 'Marge autour des fenêtres (px)', 0, 40, 1);
        const iconStyles = ['default', 'dark', 'tinted', 'clear'];
        const iconRow = new Adw.ComboRow({
            title: 'Style des icônes',
            model: Gtk.StringList.new(['Par défaut', 'Sombre', 'Teinté', 'Transparent']),
        });
        iconRow.selected = Math.max(0, iconStyles.indexOf(settings.get_string('dock-icon-style')));
        iconRow.connect('notify::selected', () =>
            settings.set_string('dock-icon-style', iconStyles[iconRow.selected]));
        dock.add(iconRow);
        toggle(dock, 'dock-show-running', 'Points sous les apps ouvertes');
        toggle(dock, 'dock-click-minimize', 'Recliquer sur l’icône cache l’app', 'Un clic sur l’icône de l’app active réduit ses fenêtres, comme sur la barre des tâches de Windows')
        toggle(dock, 'dock-badges', 'Compteurs de notifications', 'Pastille rouge avec le nombre de notifications non lues sur l’icône de l’app')

        const openModes = ['dock', 'pop'];
        const openRow = new Adw.ComboRow({title: 'Ouverture d’une fenêtre',
            subtitle: 'Elle sort de son icône du dock, ou apparaît en fondu depuis 90 %',
            model: Gtk.StringList.new(['Depuis le dock', 'Fondu rapide'])});
        openRow.selected = Math.max(0, openModes.indexOf(settings.get_string('open-animation')));
        openRow.connect('notify::selected', () => settings.set_string('open-animation', openModes[openRow.selected]));
        dock.add(openRow);
        const closeModes = ['genie', 'default'];
        const closeRow = new Adw.ComboRow({title: 'Fermeture d’une fenêtre',
            subtitle: 'Génie : la fenêtre est aspirée dans le dock, comme à la réduction',
            model: Gtk.StringList.new(['Effet Génie', 'Animation GNOME'])});
        closeRow.selected = Math.max(0, closeModes.indexOf(settings.get_string('close-animation')));
        closeRow.connect('notify::selected', () => settings.set_string('close-animation', closeModes[closeRow.selected]));
        dock.add(closeRow);

        const effectModes = ['path', 'genie'];
        const effectRow = new Adw.ComboRow({title: 'Réduction, restauration et fermeture',
            subtitle: 'Trajectoire : la fenêtre glisse en courbe vers l’icône du dock ; Génie : elle est aspirée',
            model: Gtk.StringList.new(['Trajectoire vers le dock', 'Effet Génie'])});
        effectRow.selected = Math.max(0, effectModes.indexOf(settings.get_string('minimize-effect')));
        effectRow.connect('notify::selected', () => settings.set_string('minimize-effect', effectModes[effectRow.selected]));
        dock.add(effectRow);

        const bar = group('Barre de menus');
        const styles = ['transparent', 'glass'];
        const styleRow = new Adw.ComboRow({
            title: 'Fond',
            model: Gtk.StringList.new(['Transparent (Golden Gate)', 'Liquid Glass']),
        });
        styleRow.selected = Math.max(0, styles.indexOf(settings.get_string('panel-style')));
        styleRow.connect('notify::selected', () =>
            settings.set_string('panel-style', styles[styleRow.selected]));
        bar.add(styleRow);

        const glass = group('Liquid Glass', 'Appliqué au dock et à la barre de menus');
        spin(glass, 'glass-blur', 'Flou', 0, 100, 1);
        spin(glass, 'glass-refraction', 'Réfraction des bords (px)', 0, 60, 1, 1);
        spin(glass, 'glass-chroma', 'Dispersion chromatique (px)', 0, 8, 0.1, 1);
        spin(glass, 'glass-rim', 'Lumière de bord', 0, 1, 0.05, 2);
        spin(glass, 'glass-intensity', 'Intensité (curseur Liquid Glass de macOS)', 0, 1, 0.05, 2);
        toggle(glass, 'reduce-transparency', 'Réduire la transparence', 'Verre opaque, sans réfraction (aussi activé par le contraste élevé de GNOME)');
        toggle(glass, 'glass-tinted', 'Verre teinté', 'Teinté avec la couleur d’accentuation au lieu de clair');
        toggle(glass, 'glass-dark', 'Teinte sombre');
        const qualityKeys = ['low', 'medium', 'high', 'ultra'];
        const qualityRow = new Adw.ComboRow({title: 'Qualité',
            subtitle: 'Plus bas : moins d’optique (aberration, Fresnel, flou) pour économiser le processeur graphique',
            model: Gtk.StringList.new(['Basse', 'Moyenne', 'Haute', 'Ultra'])});
        qualityRow.selected = Math.max(0, qualityKeys.indexOf(settings.get_string('glass-quality')));
        qualityRow.connect('notify::selected', () => settings.set_string('glass-quality', qualityKeys[qualityRow.selected]));
        glass.add(qualityRow);
        toggle(glass, 'glass-adaptive', 'Verre adaptatif', 'La luminosité du fond d’écran règle la teinte, le bord et le reflet du verre');
        spin(glass, 'glass-fresnel', 'Lumière de bord (Fresnel)', 0, 2, 0.05, 2);
        const choice = (key, title, subtitle, choices) => {
            const row = new Adw.ComboRow({title, subtitle, model: Gtk.StringList.new(choices.map(([, label]) => label))});
            row.selected = Math.max(0, choices.findIndex(([value]) => value === settings.get_string(key)));
            row.connect('notify::selected', () => settings.set_string(key, choices[row.selected][0]));
            glass.add(row);
        };
        choice('glass-style', 'Style du verre', 'Liquide clair : peu de flou et une lentille profonde. Revo : le verre de revo-shell, une dalle épaisse qui plie loin sur les bords',
            [['frosted', 'Dépoli'], ['liquid', 'Liquide clair'], ['revo', 'Revo']]);
        choice('glass-corners', 'Coins', 'Continus comme sur macOS, ou en quarts de cercle',
            [['continuous', 'Continus'], ['circular', 'Circulaires']]);
        choice('glass-optics', 'Réfraction', 'Physique : loi de Snell, une couleur après l’autre. Classique : l’ancienne lentille',
            [['physical', 'Physique'], ['classic', 'Classique']]);
        spin(glass, 'glass-ior', 'Indice de réfraction (verre physique)', 1.05, 2.2, 0.05, 2);
        choice('glass-highlight', 'Reflets', 'Où la lumière se pose sur le bord',
            [['tahoe', 'Tahoe (éclairé d’un côté)'], ['uniform', 'Uniforme'], ['diagonal', 'Diagonale'], ['vertical', 'Haut et bas']]);
        toggle(glass, 'glass-debug', 'Afficher le débogage Liquid Glass', 'Surfaces actives, images par seconde, luminosité du fond ; couches visibles une par une via glass-debug-mode');

        const island = group('Dynamic Island',
            'Tout se règle ici : quand elle s’ouvre, ce qu’elle affiche, sa taille et ses onglets');
        const combo = (g, key, title, subtitle, choices) => {
            const row = new Adw.ComboRow({title, subtitle,
                model: Gtk.StringList.new(choices.map(([, label]) => label))});
            row.selected = Math.max(0, choices.findIndex(([value]) => value === settings.get_string(key)));
            row.connect('notify::selected', () => settings.set_string(key, choices[row.selected][0]));
            g.add(row);
        };
        const extended = group('Mode étendu (thèmes à nœuds)',
            'Les écrans autres que l’écran principal : un poste de travail pour les applications, pas une copie du bureau');
        combo(extended, 'window-frames', 'Cadres de fenêtres',
            'Contour et coin coupé dessinés par le shell, quelle que soit la boîte à outils (l’application garde sa barre de titre)', [
                ['all', 'Toutes les fenêtres'],
                ['terminals', 'Terminaux seulement'],
                ['none', 'Aucun'],
            ]);
        toggle(extended, 'extended-dock', 'Dock compact', 'Un dock de tuiles de 44 px en bas de chaque écran secondaire');
        toggle(extended, 'extended-nodes', 'Nœuds sur les écrans secondaires', 'Horloge, énergie, météo et rangée du bas (désactivé : la zone reste libre)');
        combo(island, 'island-open-trigger', 'Ouverture du tableau de bord',
            'Comment l’encoche déplie son contenu', [
                ['both', 'Survol et clic'],
                ['hover', 'Survol seulement'],
                ['click', 'Clic seulement'],
                ['never', 'Jamais (notifications, volume et minuteur uniquement)'],
            ]);
        combo(island, 'island-rest-style', 'Encoche repliée',
            'Visible en permanence, seulement quand elle a quelque chose à montrer, ou invisible jusqu’au survol ou au clic', [
                ['notch', 'Toujours visible'],
                ['events', 'Visible seulement s’il se passe quelque chose'],
                ['hidden', 'Invisible (apparaît au survol ou au clic)'],
            ]);
        spin(island, 'island-scale', 'Taille', 0.9, 1.5, 0.05, 2);
        spin(island, 'island-hover-delay', 'Délai avant ouverture au survol (ms)', 0, 1500, 50);
        spin(island, 'island-close-delay', 'Délai avant fermeture (ms)', 0, 3000, 50);
        spin(island, 'island-autoclose-seconds', 'Fermeture automatique après un clic (secondes, 0 = jamais)', 0, 120, 1);
        toggle(island, 'island-hide-fullscreen', 'Masquer en plein écran');
        toggle(island, 'island-notifications', 'Notifications dans l’île', 'En plus des bannières');
        spin(island, 'island-notice-seconds', 'Durée des notifications (secondes)', 1, 20, 1);

        const content = group('Contenu de l’encoche repliée');
        toggle(content, 'island-show-clock', 'Heure');
        toggle(content, 'island-clock-24h', 'Format 24 heures');
        toggle(content, 'island-show-media', 'Pochette et égaliseur pendant la lecture');
        toggle(content, 'island-show-timer-ring', 'Anneau du minuteur Pomodoro');
        toggle(content, 'island-show-badge', 'Pastille de notifications non lues');
        toggle(content, 'island-hud', 'Volume et luminosité dans l’encoche',
            'Remplace l’affichage à l’écran de GNOME');
        spin(content, 'island-hud-seconds', 'Durée de la barre de volume (secondes)', 0.5, 6, 0.5, 1);

        const tabsGroup = group('Onglets du tableau de bord');
        const tabNames = [
            ['home', 'Accueil'], ['stats', 'Système'], ['actions', 'Actions rapides'],
            ['clipboard', 'Presse-papiers'], ['timer', 'Minuteur'], ['shelf', 'Étagère'],
        ];
        const tabRows = [];
        const writeTabs = () => {
            const active = tabNames.filter((_t, i) => tabRows[i].active).map(([id]) => id);
            // At least one tab must stay.
            settings.set_strv('island-tabs', active.length ? active : ['home']);
        };
        const enabledTabs = settings.get_strv('island-tabs');
        tabNames.forEach(([id, label]) => {
            const row = new Adw.SwitchRow({title: label, active: enabledTabs.includes(id)});
            row.connect('notify::active', writeTabs);
            tabRows.push(row);
            tabsGroup.add(row);
        });
        combo(tabsGroup, 'island-default-tab', 'Onglet affiché à l’ouverture', null, tabNames);
        toggle(tabsGroup, 'island-remember-tab', 'Revenir au dernier onglet utilisé');

        const effects = group('Animations de l’encoche');
        toggle(island, 'island-live-events', 'Événements en direct', 'Chargeur branché, batterie faible (20 % et 10 %), appareil Bluetooth connecté, nouveau morceau');
        toggle(effects, 'island-bounce', 'Rebond à l’arrivée d’une notification');
        toggle(effects, 'island-cascade', 'Le contenu apparaît élément par élément');

        const focus = group('Modes de concentration',
            'TRAVAIL et NUIT coupent les bannières de notification, cachent les widgets et les pastilles du dock (NUIT allume aussi la lumière nocturne) ' +
            'et rendent tout à la fin, sauf ce que tu as changé entre-temps. Super+Ctrl+F passe au mode suivant.');
        toggle(focus, 'enable-focus', 'Modes de concentration');
        const focusModes = ['off', 'work', 'night'];
        const focusRow = new Adw.ComboRow({title: 'Mode', model: Gtk.StringList.new(['Aucun', 'Travail', 'Nuit'])});
        focusRow.selected = Math.max(0, focusModes.indexOf(settings.get_string('focus-mode')));
        focusRow.connect('notify::selected', () => settings.set_string('focus-mode', focusModes[focusRow.selected]));
        settings.connect('changed::focus-mode', () => {
            const index = Math.max(0, focusModes.indexOf(settings.get_string('focus-mode')));
            if (focusRow.selected !== index)
                focusRow.selected = index;
        });
        focus.add(focusRow);
        toggle(focus, 'focus-schedule', 'Planning automatique', 'Les modes commencent et finissent seuls aux heures ci-dessous (heures pleines, contrôle chaque minute)');
        spin(focus, 'focus-work-from', 'Travail : début (heure)', 0, 23, 1);
        spin(focus, 'focus-work-to', 'Travail : fin (heure)', 0, 23, 1);
        spin(focus, 'focus-night-from', 'Nuit : début (heure)', 0, 23, 1);
        spin(focus, 'focus-night-to', 'Nuit : fin (heure, peut passer minuit)', 0, 23, 1);

        const pomodoro = group('Minuteur Pomodoro', 'Réglable aussi directement dans l’encoche (roue crantée)');
        spin(pomodoro, 'pomodoro-focus', 'Concentration (minutes)', 1, 180, 1);
        spin(pomodoro, 'pomodoro-short', 'Pause courte (minutes)', 1, 60, 1);
        spin(pomodoro, 'pomodoro-long', 'Pause longue (minutes)', 1, 120, 1);

        addPrayerPreferences(settings, {group, toggle, spin});
        spin(pomodoro, 'pomodoro-rounds', 'Cycles avant la pause longue', 1, 12, 1);
        toggle(pomodoro, 'pomodoro-auto', 'Enchaîner automatiquement', 'Démarre la phase suivante sans clic');

        const boot = group('Démarrage et extinction');
        toggle(boot, 'enable-shutdown-animation', 'Animation d’arrêt', 'Avant l’arrêt, le redémarrage ou la fermeture de session');
        const bootStyles = ['lens', 'mist', 'hello', 'logo', 'classic'];
        const styleRow2 = new Adw.ComboRow({title: 'Style du démarrage',
            subtitle: 'Lentille : un disque de verre liquide s’ouvre au centre jusqu’à remplir l’écran ; Brume : le bureau apparaît à travers un voile léger (environ 1 s) ; Hello : le logo se dessine puis des mots s’écrivent ; Logo : le logo seul ; Classique : logo et barre',
            model: Gtk.StringList.new(['Lentille (verre liquide)', 'Brume (légère)', 'Hello (dessiné)', 'Logo dessiné', 'Classique'])});
        styleRow2.selected = Math.max(0, bootStyles.indexOf(settings.get_string('boot-style')));
        styleRow2.connect('notify::selected', () => settings.set_string('boot-style', bootStyles[styleRow2.selected]));
        boot.add(styleRow2);
        spin(boot, 'boot-hello-words', 'Nombre de mots d’accueil', 1, 8, 1);
        toggle(boot, 'enable-unlock-animation', 'Transition de déverrouillage', 'L’écran de verrouillage se dissout et le bureau est révélé, au lieu du glissement de GNOME');
        const bootModes = ['auto', 'always', 'never'];
        const bootRow = new Adw.ComboRow({
            title: 'Logo au démarrage de la session',
            subtitle: 'Automatique : désactivé si le thème Plymouth GNOMAC est installé (sinon le logo passerait deux fois)',
            model: Gtk.StringList.new(['Automatique', 'Toujours', 'Jamais']),
        });
        bootRow.selected = Math.max(0, bootModes.indexOf(settings.get_string('boot-animation')));
        bootRow.connect('notify::selected', () => settings.set_string('boot-animation', bootModes[bootRow.selected]));
        boot.add(bootRow);
        spin(boot, 'boot-duration', 'Durée du démarrage (ms)', 600, 8000, 100);
        spin(boot, 'shutdown-duration', 'Durée de l’arrêt (ms)', 600, 6000, 100);

        const placement = group('Widgets du bureau', 'Placement et taille de l’ensemble ; le détail se règle sur le bureau (clic droit › Modifier les widgets)');
        const sides = ['left', 'right'];
        const sideRow = new Adw.ComboRow({title: 'Côté de départ',
            subtitle: 'Les widgets se rangent depuis ce bord de l’écran',
            model: Gtk.StringList.new(['Gauche', 'Droite'])});
        sideRow.selected = Math.max(0, sides.indexOf(settings.get_string('widgets-anchor')));
        sideRow.connect('notify::selected', () => settings.set_string('widgets-anchor', sides[sideRow.selected]));
        placement.add(sideRow);
        spin(placement, 'widgets-scale', 'Taille des widgets', 0.7, 1.6, 0.05, 2);
        spin(placement, 'widgets-margin', 'Marge avec le bord de l’écran (px)', 0, 120, 2);
        toggle(placement, 'enable-widgets', 'Afficher les widgets');

        const icons = group('Icônes du bureau', 'Les fichiers de ton dossier Bureau, sur le fond d’écran : double-clic pour ouvrir, glisser pour déplacer ou déposer sur l’encoche, clic droit pour renommer ou mettre à la corbeille');
        toggle(icons, 'enable-desktop-icons', 'Afficher les icônes du bureau');
        const iconSizes = ['small', 'medium', 'large'];
        const iconSizeRow = new Adw.ComboRow({title: 'Taille des icônes', model: Gtk.StringList.new(['Petites', 'Moyennes', 'Grandes'])});
        iconSizeRow.selected = Math.max(0, iconSizes.indexOf(settings.get_string('desktop-icons-size')));
        iconSizeRow.connect('notify::selected', () => settings.set_string('desktop-icons-size', iconSizes[iconSizeRow.selected]));
        icons.add(iconSizeRow);
        const iconSides = ['right', 'left'];
        const iconSideRow = new Adw.ComboRow({title: 'Côté de départ', model: Gtk.StringList.new(['Droite', 'Gauche'])});
        iconSideRow.selected = Math.max(0, iconSides.indexOf(settings.get_string('desktop-icons-side')));
        iconSideRow.connect('notify::selected', () => settings.set_string('desktop-icons-side', iconSides[iconSideRow.selected]));
        icons.add(iconSideRow);

        const misc = group('Bureau et barre de menus');
        const editRow = new Adw.ActionRow({title: 'Modifier les widgets',
            subtitle: 'Clic droit sur le bureau › « Modifier les widgets… », ou Spotlight. Ajout, suppression, déplacement, taille et matière se font sur le bureau.'});
        misc.add(editRow);
        const resetRow = new Adw.ActionRow({title: 'Rétablir les widgets par défaut'});
        const resetButton = new Gtk.Button({label: 'Rétablir', valign: Gtk.Align.CENTER});
        resetButton.connect('clicked', () => settings.set_string('widgets-layout', ''));
        resetRow.add_suffix(resetButton);
        misc.add(resetRow);
        toggle(misc, 'widget-weather', 'Widget météo', 'Interroge wttr.in ; sans ville, localise par adresse IP');
        const cityRow = new Adw.EntryRow({title: 'Ville pour la météo (vide = automatique)'});
        settings.bind('widget-weather-city', cityRow, 'text', Gio.SettingsBindFlags.DEFAULT);
        misc.add(cityRow);
        const logos = ['apple', 'bridge'];
        const logoRow = new Adw.ComboRow({title: 'Logo de la barre de menus',
            model: Gtk.StringList.new(['Pomme', 'Golden Gate (pont)'])});
        logoRow.selected = Math.max(0, logos.indexOf(settings.get_string('logo-style')));
        logoRow.connect('notify::selected', () => settings.set_string('logo-style', logos[logoRow.selected]));
        misc.add(logoRow);
        toggle(misc, 'menu-icons', 'Icônes dans les menus', 'Un symbole devant chaque élément du menu Pomme (macOS Tahoe ; Golden Gate en a retiré la plupart)');
        toggle(misc, 'menubar-hide-extras', 'Masquer les icônes d’apps', 'Regroupées derrière une flèche « dans la barre de menus');

        const profile = group('Profil', 'La photo affichée à l’écran de connexion et de verrouillage (la même que dans Paramètres › Utilisateurs)');
        const avatar = new Adw.Avatar({size: 56, text: GLib.get_real_name() || GLib.get_user_name(), show_initials: true});
        const photoRow = new Adw.ActionRow({title: 'Photo de profil', subtitle: 'Choisis une image, de préférence carrée'});
        photoRow.add_prefix(avatar);
        const toast = text => window.add_toast(new Adw.Toast({title: text, timeout: 4}));
        const showIcon = file => {
            try {
                if (file && GLib.file_test(file, GLib.FileTest.EXISTS)) {
                    avatar.set_custom_image(Gdk.Texture.new_from_filename(file));
                    return;
                }
            } catch {}
            avatar.set_custom_image(null);
        };
        currentIcon().then(showIcon).catch(() => {});

        const removeButton = new Gtk.Button({label: 'Retirer', valign: Gtk.Align.CENTER});
        removeButton.connect('clicked', () => {
            setIcon('').then(() => {
                showIcon(null);
                toast('Photo retirée');
            }).catch(e => toast(`Impossible : ${e.message}`));
        });
        const chooseButton = new Gtk.Button({label: 'Choisir…', valign: Gtk.Align.CENTER,
            css_classes: ['suggested-action']});
        chooseButton.connect('clicked', () => {
            const dialog = new Gtk.FileDialog({title: 'Photo de profil'});
            const filter = new Gtk.FileFilter({name: 'Images'});
            filter.add_mime_type('image/*');
            const filters = new Gio.ListStore({item_type: Gtk.FileFilter});
            filters.append(filter);
            dialog.set_filters(filters);
            dialog.open(window, null, (self, result) => {
                try {
                    const picked = self.open_finish(result);
                    const path = picked.get_path();
                    setIcon(path).then(() => {
                        showIcon(path);
                        toast('Photo mise à jour : elle apparaît à la prochaine connexion');
                    }).catch(e => toast(`Impossible : ${e.message}`));
                } catch {
                    // The dialog was closed without a choice.
                }
            });
        });
        photoRow.add_suffix(removeButton);
        photoRow.add_suffix(chooseButton);
        profile.add(photoRow);

        addThemePackPreferences(settings, {group, toggle}, this.path, folder => open(folder), window);

        const theme = group('Thème', 'Réglages visuels de GNOMAC (appliqués tout de suite) et accès au code du thème');
        toggle(theme, 'enable-theme-custom', 'Personnalisation du thème', 'Active les réglages ci-dessous et votre fichier user.css');
        const accentRow = new Adw.ActionRow({title: 'Couleur d’accentuation', subtitle: 'Onglets, barres, surbrillances et titres de GNOMAC'});
        const accentButton = new Gtk.ColorDialogButton({dialog: new Gtk.ColorDialog({with_alpha: false}), valign: Gtk.Align.CENTER});
        const accentRgba = new Gdk.RGBA();
        accentRgba.parse(settings.get_string('theme-accent'));
        accentButton.set_rgba(accentRgba);
        accentButton.connect('notify::rgba', () => {
            const c = accentButton.get_rgba();
            const h = v => Math.round(v * 255).toString(16).padStart(2, '0');
            settings.set_string('theme-accent', `#${h(c.red)}${h(c.green)}${h(c.blue)}`);
        });
        accentRow.add_suffix(accentButton);
        theme.add(accentRow);
        const cornerKeys = ['square', 'round', 'rounder'];
        const cornerRow = new Adw.ComboRow({title: 'Style des angles',
            model: Gtk.StringList.new(['Carrés', 'Arrondis', 'Très arrondis'])});
        cornerRow.selected = Math.max(0, cornerKeys.indexOf(settings.get_string('theme-corners')));
        cornerRow.connect('notify::selected', () => settings.set_string('theme-corners', cornerKeys[cornerRow.selected]));
        theme.add(cornerRow);
        const shadowKeys = ['none', 'soft', 'strong'];
        const shadowRow = new Adw.ComboRow({title: 'Ombre des panneaux',
            model: Gtk.StringList.new(['Aucune', 'Douce', 'Marquée'])});
        shadowRow.selected = Math.max(0, shadowKeys.indexOf(settings.get_string('theme-shadow')));
        shadowRow.connect('notify::selected', () => settings.set_string('theme-shadow', shadowKeys[shadowRow.selected]));
        theme.add(shadowRow);
        spin(theme, 'theme-text-scale', 'Taille du texte', 0.8, 1.4, 0.05, 2);
        spin(theme, 'theme-density', 'Densité des listes (plus petit = plus compact)', 0.6, 1.6, 0.05, 2);
        const fontRow = new Adw.EntryRow({title: 'Police de l’interface (vide = celle du système)'});
        settings.bind('theme-font', fontRow, 'text', Gio.SettingsBindFlags.DEFAULT);
        theme.add(fontRow);

        const configDir = GLib.build_filenamev([GLib.get_user_config_dir(), 'gnomac']);
        const open = path => {
            try {
                Gio.AppInfo.launch_default_for_uri(Gio.File.new_for_path(path).get_uri(), null);
            } catch (e) {
                window.add_toast(new Adw.Toast({title: `Impossible d’ouvrir ${path}`, timeout: 4}));
            }
        };
        const codeRow = new Adw.ActionRow({title: 'Mon code CSS (user.css)',
            subtitle: 'Modifie ce fichier avec un éditeur de texte : le changement s’affiche aussitôt. Guide : docs/THEMING.md'});
        const editButton = new Gtk.Button({label: 'Ouvrir', valign: Gtk.Align.CENTER, css_classes: ['suggested-action']});
        editButton.connect('clicked', () => open(GLib.build_filenamev([configDir, 'user.css'])));
        const folderButton = new Gtk.Button({label: 'Dossier', valign: Gtk.Align.CENTER});
        folderButton.connect('clicked', () => open(configDir));
        codeRow.add_suffix(folderButton);
        codeRow.add_suffix(editButton);
        theme.add(codeRow);
        const sourceRow = new Adw.ActionRow({title: 'Code complet du thème',
            subtitle: `${this.path}/stylesheet.css : modifiable aussi (une mise à jour de GNOMAC le remplacera, préfère user.css)`});
        const sourceButton = new Gtk.Button({label: 'Ouvrir le dossier', valign: Gtk.Align.CENTER});
        sourceButton.connect('clicked', () => open(this.path));
        sourceRow.add_suffix(sourceButton);
        theme.add(sourceRow);
        const themeResetRow = new Adw.ActionRow({title: 'Réinitialiser les réglages du thème'});
        const resetTheme = new Gtk.Button({label: 'Réinitialiser', valign: Gtk.Align.CENTER});
        resetTheme.connect('clicked', () => {
            for (const key of ['theme-accent', 'theme-corners', 'theme-shadow', 'theme-text-scale', 'theme-density', 'theme-font'])
                settings.reset(key);
            const fresh = new Gdk.RGBA();
            fresh.parse('#0a84ff');
            accentButton.set_rgba(fresh);
            cornerRow.selected = 1;
            shadowRow.selected = 1;
            window.add_toast(new Adw.Toast({title: 'Réglages du thème réinitialisés', timeout: 3}));
        });
        themeResetRow.add_suffix(resetTheme);
        theme.add(themeResetRow);

        // The trackpad is GNOME's: these are its own settings (Settings › Mouse &
        // Touchpad), shown here because without them a laptop trackpad cannot
        // tap to click, tap and drag, or right-click, whatever the desktop is.
        const schemas = Gio.SettingsSchemaSource.get_default();
        if (schemas?.lookup('org.gnome.desktop.peripherals.touchpad', true)) {
            const touchpad = new Gio.Settings({schema_id: 'org.gnome.desktop.peripherals.touchpad'});
            const pad = group('Pavé tactile', 'Réglages de GNOME (Paramètres › Souris et pavé tactile), à portée de main : sans eux, un pavé tactile ne sait pas toucher pour cliquer, glisser en touchant, ni faire le clic droit');
            const padToggle = (key, title, subtitle = null) => {
                const row = new Adw.SwitchRow({title, subtitle});
                touchpad.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
                pad.add(row);
            };
            padToggle('tap-to-click', 'Toucher pour cliquer',
                'Un toucher léger = clic ; deux doigts = clic droit ; trois doigts = clic du milieu');
            padToggle('tap-and-drag', 'Toucher et glisser',
                'Toucher, puis reposer le doigt et glisser : déplace une icône, une fenêtre, une sélection (demande « Toucher pour cliquer »)');
            padToggle('tap-and-drag-lock', 'Verrouiller le glissement',
                'Le glissement continue quand on lève le doigt, jusqu’à un nouveau toucher');
            const methods = ['fingers', 'areas'];
            const methodRow = new Adw.ComboRow({title: 'Clic droit en appuyant sur le pavé',
                subtitle: 'Avec « Toucher pour cliquer », toucher à deux doigts fait toujours le clic droit',
                model: Gtk.StringList.new(['Appuyer à deux doigts', 'Appuyer dans le coin inférieur droit'])});
            const showMethod = () => {
                const index = methods.indexOf(touchpad.get_string('click-method'));
                methodRow.selected = index < 0 ? 1 : index;
            };
            showMethod();
            methodRow.connect('notify::selected', () => touchpad.set_string('click-method', methods[methodRow.selected]));
            touchpad.connect('changed::click-method', showMethod);
            pad.add(methodRow);
            padToggle('natural-scroll', 'Défilement naturel', 'Le contenu suit les doigts, comme sur un Mac');
            if (schemas.lookup('org.gnome.desktop.a11y.mouse', true)) {
                const a11y = new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.mouse'});
                const holdRow = new Adw.SwitchRow({title: 'Appui long = clic droit',
                    subtitle: 'Maintenir le clic gauche un instant fait le clic droit (sans bouton droit, ni deux doigts)'});
                a11y.bind('secondary-click-enabled', holdRow, 'active', Gio.SettingsBindFlags.DEFAULT);
                pad.add(holdRow);
            }
        }

        const updates = group('Mises à jour', 'GNOMAC regarde sur GitHub si une nouvelle version existe et te prévient par une notification');
        toggle(updates, 'enable-updater', 'Rechercher les mises à jour');
        const updateModes = ['notify', 'auto', 'off'];
        const updateRow = new Adw.ComboRow({title: 'Quand une mise à jour existe',
            subtitle: 'Les nouveautés du thème s’appliquent à la prochaine connexion (Wayland ne recharge pas le shell à chaud)',
            model: Gtk.StringList.new(['Me prévenir', 'Installer automatiquement', 'Ne rien faire'])});
        updateRow.selected = Math.max(0, updateModes.indexOf(settings.get_string('update-mode')));
        updateRow.connect('notify::selected', () => settings.set_string('update-mode', updateModes[updateRow.selected]));
        updates.add(updateRow);
        spin(updates, 'update-hours', 'Vérifier toutes les (heures)', 1, 168, 1);
        const installedFile = GLib.build_filenamev([GLib.get_user_config_dir(), 'gnomac', 'installed.json']);
        let installedSha = '';
        try {
            installedSha = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(installedFile)[1])).sha ?? '';
        } catch {}
        const statusRow = new Adw.ActionRow({title: 'Version installée',
            subtitle: installedSha ? installedSha.slice(0, 10) : 'inconnue (réinstalle avec la commande express)'});
        updates.add(statusRow);

        const motion = group('Animations', 'Ressorts : plus de raideur = plus vif, plus d\'amortissement = moins de rebond');
        spin(motion, 'spring-stiffness', 'Raideur', 40, 1000, 10);
        spin(motion, 'spring-damping', 'Amortissement', 5, 80, 1);
        toggle(motion, 'force-animations', 'Forcer les animations',
            'GNOME les coupe en rendu logiciel (machines virtuelles sans 3D)');

        addBackupPreferences(settings, {group, toast, version: this.metadata?.['version-name'] ?? ''});
    }
}
