// The menus of particular applications, as plain data (no gi:// import: tools/test-app-menus.mjs runs it with node).
// modules/appMenus.js shows them between View and Window. An entry is [English, French, shortcut] (the shortcut is the
// application's own default one, sent to its window) or null for a separator.

const VS_CODE = [
    {title: ['Selection', 'Sélection'], items: [
        ['Select Line', 'Sélectionner la ligne', 'ctrl+l'],
        ['Add Next Occurrence', 'Ajouter l’occurrence suivante', 'ctrl+d'],
        ['Select All Occurrences', 'Sélectionner toutes les occurrences', 'ctrl+shift+l'],
    ]},
    {title: ['Go', 'Aller'], items: [
        ['Command Palette…', 'Palette de commandes…', 'ctrl+shift+p'],
        ['Go to File…', 'Aller au fichier…', 'ctrl+p'],
        ['Go to Line…', 'Aller à la ligne…', 'ctrl+g'],
        null,
        ['Terminal', 'Terminal', 'ctrl+grave'],
    ]},
    {title: ['Run', 'Exécuter'], items: [
        ['Start Debugging', 'Démarrer le débogage', 'F5'],
        ['Run Without Debugging', 'Exécuter sans déboguer', 'ctrl+F5'],
        ['Toggle Breakpoint', 'Point d’arrêt', 'F9'],
    ]},
];

const SUBLIME = [
    {title: ['Goto', 'Aller'], items: [
        ['Goto Anything…', 'Aller n’importe où…', 'ctrl+p'],
        ['Goto Symbol…', 'Aller au symbole…', 'ctrl+r'],
        ['Goto Line…', 'Aller à la ligne…', 'ctrl+g'],
        null,
        ['Command Palette…', 'Palette de commandes…', 'ctrl+shift+p'],
    ]},
];

const KATE = [
    {title: ['Go', 'Aller'], items: [
        ['Quick Open…', 'Ouverture rapide…', 'ctrl+alt+o'],
        ['Go to Line…', 'Aller à la ligne…', 'ctrl+g'],
        null,
        ['Toggle Comment', 'Commenter / décommenter', 'ctrl+slash'],
    ]},
];

const VLC = [
    {title: ['Playback', 'Lecture'], items: [
        ['Play / Pause', 'Lecture / pause', 'space'],
        ['Stop', 'Arrêter', 's'],
        ['Previous', 'Précédent', 'p'],
        ['Next', 'Suivant', 'n'],
        null,
        ['Jump Back', 'Reculer', 'shift+Left'],
        ['Jump Forward', 'Avancer', 'shift+Right'],
    ]},
    {title: ['Audio', 'Audio'], items: [
        ['Volume Up', 'Volume +', 'ctrl+Up'],
        ['Volume Down', 'Volume −', 'ctrl+Down'],
        ['Mute', 'Couper le son', 'm'],
        null,
        ['Next Subtitle Track', 'Sous-titres suivants', 'v'],
    ]},
];

const OFFICE_FORMAT = {title: ['Format', 'Format'], items: [
    ['Bold', 'Gras', 'ctrl+b'],
    ['Italic', 'Italique', 'ctrl+i'],
    ['Underline', 'Souligné', 'ctrl+u'],
    null,
    ['Clear Formatting', 'Effacer le formatage', 'ctrl+m'],
]};

const WRITER = [
    {title: ['Insert', 'Insertion'], items: [
        ['Page Break', 'Saut de page', 'ctrl+Return'],
        ['Comment', 'Commentaire', 'ctrl+alt+c'],
    ]},
    OFFICE_FORMAT,
];

const CALC = [
    {title: ['Insert', 'Insertion'], items: [
        ['Current Date', 'Date du jour', 'ctrl+semicolon'],
        ['Comment', 'Commentaire', 'ctrl+alt+c'],
    ]},
    OFFICE_FORMAT,
];

const IMPRESS = [
    {title: ['Slide Show', 'Diaporama'], items: [
        ['Start from First Slide', 'Depuis la première diapo', 'F5'],
        ['Start from Current Slide', 'Depuis la diapo courante', 'shift+F5'],
    ]},
    OFFICE_FORMAT,
];

const GIMP = [
    {title: ['Select', 'Sélection'], items: [
        ['None', 'Aucune', 'ctrl+shift+a'],
        ['Invert', 'Inverser', 'ctrl+i'],
    ]},
    {title: ['Layer', 'Calque'], items: [
        ['New Layer…', 'Nouveau calque…', 'ctrl+shift+n'],
        ['Duplicate Layer', 'Dupliquer le calque', 'ctrl+shift+d'],
        null,
        ['Export As…', 'Exporter sous…', 'ctrl+shift+e'],
    ]},
];

const KRITA = [
    {title: ['Select', 'Sélection'], items: [
        ['Deselect', 'Désélectionner', 'ctrl+shift+a'],
        ['Invert Selection', 'Inverser la sélection', 'ctrl+shift+i'],
    ]},
    {title: ['Layer', 'Calque'], items: [
        ['New Paint Layer', 'Nouveau calque de peinture', 'Insert'],
        ['Duplicate Layer', 'Dupliquer le calque', 'ctrl+j'],
        ['Merge Down', 'Fusionner vers le bas', 'ctrl+e'],
    ]},
];

const INKSCAPE = [
    {title: ['Object', 'Objet'], items: [
        ['Group', 'Grouper', 'ctrl+g'],
        ['Ungroup', 'Dégrouper', 'ctrl+shift+g'],
        null,
        ['Raise to Top', 'Premier plan', 'Home'],
        ['Lower to Bottom', 'Arrière-plan', 'End'],
        null,
        ['Add Layer…', 'Ajouter un calque…', 'ctrl+shift+n'],
    ]},
];

const DOLPHIN = [
    {title: ['Go', 'Aller'], items: [
        ['Back', 'Précédent', 'alt+Left'],
        ['Forward', 'Suivant', 'alt+Right'],
        ['Enclosing Folder', 'Dossier parent', 'alt+Up'],
        ['Home', 'Dossier personnel', 'alt+Home'],
        ['Edit Location', 'Modifier l’emplacement', 'ctrl+l'],
        null,
        ['Show Hidden Files', 'Fichiers cachés', 'ctrl+h'],
    ]},
];

const DISCORD = [
    {title: ['Go', 'Aller'], items: [
        ['Quick Switcher…', 'Changement rapide…', 'ctrl+k'],
        null,
        ['Mute Microphone', 'Couper le micro', 'ctrl+shift+m'],
        ['Deafen', 'Couper le casque', 'ctrl+shift+d'],
    ]},
];

const TELEGRAM = [
    {title: ['Chats', 'Discussions'], items: [
        ['Previous Chat', 'Discussion précédente', 'alt+Up'],
        ['Next Chat', 'Discussion suivante', 'alt+Down'],
    ]},
];

// Matched against the application's id without ".desktop", in lower case. Anchored: "unicode" is not VS Code.
export const APP_MENUS = [
    [/^(code|code-oss|codium|vscodium|com\.visualstudio\.code(\..*)?|com\.vscodium\.codium(\..*)?)$/, VS_CODE],
    [/^(sublime[_-]text.*|com\.sublimetext\..*)$/, SUBLIME],
    [/^(org\.kde\.)?kate$/, KATE],
    [/^(vlc|org\.videolan\.vlc)$/, VLC],
    [/^(org\.)?libreoffice.*writer$/, WRITER],
    [/^(org\.)?libreoffice.*calc$/, CALC],
    [/^(org\.)?libreoffice.*impress$/, IMPRESS],
    [/^(gimp(-[\d.]+)?|org\.gimp\.gimp)$/, GIMP],
    [/^(org\.kde\.)?krita$/, KRITA],
    [/^(inkscape|org\.inkscape\.inkscape)$/, INKSCAPE],
    [/^(org\.kde\.)?dolphin$/, DOLPHIN],
    [/^(discord(-canary|-ptb)?|com\.discordapp\.discord.*|vesktop|dev\.vencord\.vesktop)$/, DISCORD],
    [/^(telegram(-desktop)?|org\.telegram\.desktop.*)$/, TELEGRAM],
];

export function appMenusFor(appId) {
    const id = (appId ?? '').replace(/\.desktop$/, '').toLowerCase();
    return APP_MENUS.find(([pattern]) => pattern.test(id))?.[1] ?? [];
}
