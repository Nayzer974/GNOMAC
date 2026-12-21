// What the in-shell settings panel (modules/settingsPanel.js) shows: eight tabs, each a list
// of rows, and EVERY row is bound to a real setting of GNOMAC or of GNOME (a schema and a key):
// there is no decorative control. tools/test-settings-spec.mjs checks every key against the
// schema, and every option value against the key's type and its choices.
//
// A row is one of:
//   {kind: 'section', label}
//   {kind: 'toggle', label, key, schema?}
//   {kind: 'select', label, key, type: 's' | 'i' | 'u' | 'd', options: [[value, label], ...], schema?}
//   {kind: 'info',   label, key, format: 'shortcut' | 'text' | 'count', schema?}   (read only)
// `schema` is GNOMAC's own when left out.
//
// Pure: no gi:// import, so that node can test it.

export const GNOMAC = 'org.gnome.shell.extensions.gnomac';
const SOUND = 'org.gnome.desktop.sound';
const COLOR = 'org.gnome.settings-daemon.plugins.color';
const POWER = 'org.gnome.settings-daemon.plugins.power';
const SESSION = 'org.gnome.desktop.session';
const IFACE = 'org.gnome.desktop.interface';
const PROXY = 'org.gnome.system.proxy';

const section = label => ({kind: 'section', label});
const toggle = (label, key, schema = GNOMAC) => ({kind: 'toggle', label, key, schema});
const select = (label, key, type, options, schema = GNOMAC) => ({kind: 'select', label, key, type, options, schema});
const info = (label, key, format, schema = GNOMAC) => ({kind: 'info', label, key, format, schema});

const SLEEP = [['blank', 'ÉCRAN NOIR'], ['suspend', 'VEILLE'], ['shutdown', 'ARRÊT'], ['hibernate', 'HIBERNATION'],
    ['interactive', 'DEMANDER'], ['nothing', 'RIEN'], ['logout', 'DÉCONNEXION']];
const TIMEOUTS = [[0, 'JAMAIS'], [300, '5 MIN'], [900, '15 MIN'], [1800, '30 MIN'], [3600, '1 H'], [7200, '2 H']];
const ANIMATION = [['dock', 'VERS LE DOCK'], ['pop', 'APPARITION']];

export const TABS = [
    {id: 'sound', label: 'SON', rows: [
        section('SONS'),
        toggle('SONS DU SYSTÈME', 'event-sounds', SOUND),
        toggle('SON À LA SAISIE', 'input-feedback-sounds', SOUND),
        toggle('VOLUME AU-DELÀ DE 100 %', 'allow-volume-above-100-percent', SOUND),
        section('ALERTES'),
        toggle('NOTIFICATIONS DE GNOMAC', 'enable-notifications'),
        toggle('PRIÈRES : SON DE RAPPEL', 'prayer-sound'),
    ]},
    {id: 'screen', label: 'ÉCRAN', rows: [
        section('AFFICHAGE'),
        toggle('LUMIÈRE NOCTURNE', 'night-light-enabled', COLOR),
        select('TEMPÉRATURE DE LA LUMIÈRE', 'night-light-temperature', 'u',
            [[4700, '4700 K'], [4000, '4000 K'], [3200, '3200 K'], [2700, '2700 K'], [2000, '2000 K']], COLOR),
        select('ÉCHELLE DU TEXTE', 'text-scaling-factor', 'd',
            [[0.9, '90 %'], [1, '100 %'], [1.1, '110 %'], [1.25, '125 %'], [1.5, '150 %']], IFACE),
        toggle('ANIMATIONS DE GNOME', 'enable-animations', IFACE),
        toggle('COINS ACTIFS', 'enable-hot-corners', IFACE),
        section('VERRE'),
        select('QUALITÉ DU VERRE', 'glass-quality', 's', [['low', 'BASSE'], ['medium', 'MOYENNE'], ['high', 'HAUTE'], ['ultra', 'ULTRA']]),
        toggle('RÉDUIRE LA TRANSPARENCE', 'reduce-transparency'),
        select('ÉCART ENTRE LES FENÊTRES', 'window-gap', 'i', [[0, '0 PX'], [6, '6 PX'], [10, '10 PX'], [14, '14 PX'], [20, '20 PX']]),
    ]},
    {id: 'network', label: 'RÉSEAU', rows: [
        section('PROXY'),
        select('MODE DU PROXY SYSTÈME', 'mode', 's', [['none', 'AUCUN'], ['manual', 'MANUEL'], ['auto', 'AUTOMATIQUE']], PROXY),
        section('REQUÊTES DE GNOMAC'),
        toggle('MÉTÉO (REQUÊTES WTTR.IN)', 'widget-weather'),
        info('VILLE DE LA MÉTÉO', 'widget-weather-city', 'text'),
        select('MISES À JOUR', 'update-mode', 's', [['notify', 'AVERTIR'], ['auto', 'AUTOMATIQUE'], ['off', 'JAMAIS']]),
        select('VÉRIFIER TOUTES LES', 'update-hours', 'i', [[1, '1 H'], [6, '6 H'], [12, '12 H'], [24, '24 H'], [72, '72 H']]),
    ]},
    {id: 'power', label: 'ALIMENTATION', rows: [
        section('SECTEUR'),
        select('INACTIVITÉ SUR SECTEUR', 'sleep-inactive-ac-timeout', 'i', TIMEOUTS, POWER),
        select('ACTION SUR SECTEUR', 'sleep-inactive-ac-type', 's', SLEEP, POWER),
        section('BATTERIE'),
        select('INACTIVITÉ SUR BATTERIE', 'sleep-inactive-battery-timeout', 'i', TIMEOUTS, POWER),
        select('ACTION SUR BATTERIE', 'sleep-inactive-battery-type', 's', SLEEP, POWER),
        toggle('ÉCONOMIE QUAND LA BATTERIE EST FAIBLE', 'power-saver-profile-on-low-battery', POWER),
        toggle('POURCENTAGE DE BATTERIE', 'show-battery-percentage', IFACE),
        section('SESSION'),
        select('ÉCRAN NOIR APRÈS', 'idle-delay', 'u', [[0, 'JAMAIS'], [60, '1 MIN'], [120, '2 MIN'], [300, '5 MIN'], [600, '10 MIN'], [900, '15 MIN']], SESSION),
        select('BOUTON D’ALIMENTATION', 'power-button-action', 's',
            [['nothing', 'RIEN'], ['suspend', 'VEILLE'], ['hibernate', 'HIBERNATION'], ['interactive', 'DEMANDER']], POWER),
        toggle('ATTÉNUER L’ÉCRAN À L’INACTIVITÉ', 'idle-dim', POWER),
    ]},
    {id: 'theme', label: 'THÈME', rows: [
        section('THÈME COMPLET'),
        toggle('THÈME COMPLET ACTIF', 'theme-pack-enabled'),
        info('THÈME CHOISI', 'theme-pack', 'text'),
        select('PROFIL', 'theme-profile', 's', [['', 'CELUI DU THÈME'], ['corporate', 'CORPORATE'], ['netrunner', 'NETRUNNER'], ['security', 'SECURITY']]),
        toggle('ORNEMENTS HUD', 'theme-ornaments'),
        toggle('COULEURS DU TERMINAL SYNCHRONISÉES', 'theme-terminal-sync'),
        section('COULEURS DE GNOME'),
        select('STYLE DES APPLICATIONS', 'color-scheme', 's', [['default', 'PAR DÉFAUT'], ['prefer-dark', 'SOMBRE'], ['prefer-light', 'CLAIR']], IFACE),
        section('RÉGLAGES GÉNÉRAUX DE GNOMAC'),
        select('COINS', 'theme-corners', 's', [['square', 'CARRÉS'], ['round', 'ARRONDIS'], ['rounder', 'TRÈS ARRONDIS']]),
        select('OMBRES', 'theme-shadow', 's', [['none', 'AUCUNE'], ['soft', 'DOUCES'], ['strong', 'FORTES']]),
    ]},
    {id: 'dock', label: 'DOCK', rows: [
        section('DOCK PRINCIPAL'),
        toggle('DOCK ACTIF', 'enable-dock'),
        select('POSITION', 'dock-position', 's', [['bottom', 'EN BAS'], ['left', 'À GAUCHE'], ['right', 'À DROITE']]),
        toggle('TAILLE AUTOMATIQUE', 'dock-auto-size'),
        select('TAILLE DES ICÔNES', 'dock-icon-size', 'i', [[32, '32 PX'], [40, '40 PX'], [48, '48 PX'], [56, '56 PX'], [64, '64 PX']]),
        toggle('LOUPE AU SURVOL', 'dock-magnification'),
        toggle('INDICATEUR D’APPLICATIONS OUVERTES', 'dock-show-running'),
        toggle('PASTILLES DE NOTIFICATIONS', 'dock-badges'),
        toggle('RÉSERVER LA PLACE DES FENÊTRES', 'dock-reserve-space'),
        select('STYLE DES ICÔNES', 'dock-icon-style', 's',
            [['default', 'NORMAL'], ['dark', 'SOMBRE'], ['tinted', 'TEINTÉ'], ['clear', 'CLAIR'], ['mono', 'MONOCHROME']]),
        section('ÉCRANS ÉTENDUS'),
        toggle('DOCK COMPACT SUR LES AUTRES ÉCRANS', 'extended-dock'),
    ]},
    {id: 'interface', label: 'INTERFACE', rows: [
        section('FENÊTRES'),
        toggle('CADRES DE FENÊTRES', 'enable-window-frames'),
        select('FENÊTRES ENCADRÉES', 'window-frames', 's', [['all', 'TOUTES'], ['terminals', 'TERMINAUX'], ['none', 'AUCUNE']]),
        info('APPLICATIONS EXCLUES', 'window-frames-exclude', 'count'),
        toggle('CONSOLE DU THÈME', 'enable-console'),
        select('PROGRAMME DE LA CONSOLE', 'console-program', 's', [['kitty', 'KITTY'], ['builtin', 'INTÉGRÉE']]),
        section('BUREAU'),
        toggle('WIDGETS', 'enable-widgets'),
        toggle('NŒUDS SUR LES AUTRES ÉCRANS', 'extended-nodes'),
        select('TAILLE DES WIDGETS', 'widgets-scale', 'd', [[0.8, '80 %'], [0.9, '90 %'], [1, '100 %'], [1.1, '110 %'], [1.2, '120 %']]),
        toggle('ICÔNES DU BUREAU', 'desktop-icons-visible'),
        section('BARRE ET NOTIFICATIONS'),
        toggle('BARRE : MASQUER LES EXTRAS', 'menubar-hide-extras'),
        toggle('MENUS D’APPLICATION', 'enable-app-menus'),
        toggle('CENTRE DE NOTIFICATIONS', 'enable-notification-center'),
        section('ANIMATIONS'),
        toggle('ANIMATIONS DES FENÊTRES', 'enable-window-animations'),
        select('OUVERTURE', 'open-animation', 's', ANIMATION),
        select('MINIMISATION', 'minimize-effect', 's', [['genie', 'GÉNIE'], ['path', 'TRAJET']]),
        select('FERMETURE', 'close-animation', 's', [['genie', 'GÉNIE'], ['default', 'PAR DÉFAUT']]),
    ]},
    {id: 'shortcuts', label: 'RACCOURCIS', rows: [
        section('LECTURE SEULE : CHANGEMENT PAR LES PRÉFÉRENCES'),
        info('SPOTLIGHT', 'spotlight-shortcut', 'shortcut'),
        info('CONSOLE', 'console-shortcut', 'shortcut'),
        info('ÉCRANS', 'displays-shortcut', 'shortcut'),
        info('FOND D’ÉCRAN', 'wallpaper-shortcut', 'shortcut'),
        info('THÈME : ACTIVER / COUPER', 'theme-toggle-shortcut', 'shortcut'),
        info('CE PANNEAU', 'settings-shortcut', 'shortcut'),
        info('SYSTEM CONTROL', 'control-shortcut', 'shortcut'),
        info('BREACH', 'breach-shortcut', 'shortcut'),
        info('MISSION CONTROL', 'mission-control-shortcut', 'shortcut'),
        info('GESTIONNAIRE D’ESPACE', 'stage-manager-shortcut', 'shortcut'),
        info('DISPOSITION DES FENÊTRES', 'layout-shortcut', 'shortcut'),
        info('QUITTER L’APPLICATION', 'quit-shortcut', 'shortcut'),
        info('FENÊTRE À GAUCHE', 'tile-left', 'shortcut'),
        info('FENÊTRE À DROITE', 'tile-right', 'shortcut'),
        info('FENÊTRE EN HAUT', 'tile-top', 'shortcut'),
        info('FENÊTRE EN BAS', 'tile-bottom', 'shortcut'),
        info('FENÊTRE PLEIN ÉCRAN', 'tile-fill', 'shortcut'),
        info('FENÊTRE AU CENTRE', 'tile-center', 'shortcut'),
    ]},
];

// '<Super><Control>d' -> 'SUPER+CTRL+D'
export function formatAccelerator(accel) {
    const names = {Super: 'SUPER', Control: 'CTRL', Primary: 'CTRL', Alt: 'ALT', Shift: 'MAJ', Return: 'ENTRÉE', space: 'ESPACE',
        comma: ',', period: '.', minus: '-', plus: '+', slash: '/', Left: '←', Right: '→', Up: '↑', Down: '↓', Escape: 'ÉCHAP', Tab: 'TAB', Print: 'IMPR', BackSpace: 'RETOUR'};
    const mods = [...String(accel).matchAll(/<([^>]+)>/g)].map(m => names[m[1]] ?? m[1].toUpperCase());
    const key = String(accel).replace(/<[^>]+>/g, '');
    return [...mods, names[key] ?? (key.length === 1 ? key.toUpperCase() : key.toUpperCase())].filter(Boolean).join('+');
}

// The hints written at the bottom of a node desktop: the shortcuts that really exist, from the settings.
// `read(key)` gives the list of accelerators of a key (or an empty list).
export function shortcutHints(read) {
    const items = [['spotlight-shortcut', 'SPOTLIGHT'], ['console-shortcut', 'CONSOLE'], ['settings-shortcut', 'PARAMÈTRES'],
        ['control-shortcut', 'CONTRÔLE'], ['breach-shortcut', 'BREACH']];
    return items.map(([key, label]) => [read(key)?.[0], label]).filter(([accel]) => accel)
        .map(([accel, label]) => `${formatAccelerator(accel)}  ${label}`).join('      ');
}

// The text of an `info` row for a value read from the settings.
export function formatInfo(row, value) {
    if (row.format === 'shortcut') {
        const list = Array.isArray(value) ? value : [value];
        return list.length ? list.map(formatAccelerator).join('  ·  ') : '—';
    }
    if (row.format === 'count')
        return Array.isArray(value) ? (value.length ? `${value.length}` : 'AUCUNE') : String(value ?? '—');
    return String(value ?? '').trim() ? String(value).toUpperCase() : '—';
}

// Index of the option holding `value` (numbers compared with a tolerance), or -1.
export function optionIndex(row, value) {
    return row.options.findIndex(([v]) => (typeof v === 'number' ? Math.abs(v - Number(value)) < 1e-6 : v === value));
}

// The label shown for `value`: the option's, else the raw value (a value set elsewhere stays visible).
export function optionLabel(row, value) {
    const i = optionIndex(row, value);
    return i >= 0 ? row.options[i][1] : `${String(value).toUpperCase()}`;
}

// The option after / before `value` (wraps round). A value that is none of the options goes to the first / last.
export function stepOption(row, value, direction) {
    const n = row.options.length;
    const i = optionIndex(row, value);
    if (i < 0)
        return row.options[direction > 0 ? 0 : n - 1][0];
    return row.options[(i + direction + n) % n][0];
}

// Height of a row in mock pixels (a section header is shorter than a control).
export const rowHeight = row => (row.kind === 'section' ? 38 : 52);

// Every (schema, key) the panel touches.
export function allBindings() {
    const out = [];
    for (const tab of TABS) {
        for (const row of tab.rows) {
            if (row.kind !== 'section')
                out.push({tab: tab.id, schema: row.schema ?? GNOMAC, key: row.key, row});
        }
    }
    return out;
}
