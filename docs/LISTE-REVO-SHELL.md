# revo-shell et GNOMAC : ce qu'on peut ajouter, ce qu'on peut améliorer

Liste établie le 4 décembre 2026. **Rien n'est retiré de GNOMAC** : chaque ligne ajoute une fonction ou en améliore une. Rien n'est encore codé.

Vérifié sur : `vzbc/revo-shell`, commit `2517424` (code complet, 5 085 fichiers texte), le plugin `hyprliquid`, et GNOMAC (`main` et le travail non validé de `boot-metrics`).

- Le shell `macos` (le plus proche de GNOMAC) a été examiné fonction par fonction.
- Les autres shells ont été balayés par noms de fichiers puis par contenu : je sais qu'une fonction y est, pas qu'elle marche bien.
- Rien de revo-shell n'a été exécuté.

Taille : **P** petit, **M** moyen, **G** gros.

## À AMÉLIORER (la fonction existe chez nous)

| # | Fonction | Chez GNOMAC aujourd'hui | Amélioration | Taille |
|---|---|---|---|---|
| M1 | Liquid Glass : forme | coins en quarts de cercle (plus les coins coupés des thèmes dans `boot-metrics`) | coins continus « squircle » | M |
| M2 | Liquid Glass : réfraction | profil de lentille circulaire réglé à la main | loi de Snell avec indice, Fresnel calculé depuis l'indice, lentille plus profonde au bord | M |
| M3 | Liquid Glass : dispersion | décalage coloré sur un profil plus étroit | un indice par couleur (rouge, vert, bleu) | P |
| M4 | Liquid Glass : reflets | un seul éclairage | 4 styles de reflet au choix | P |
| M5 | Spotlight : animation des modes | la barre sort de la loupe ; les modes sont des boutons | la barre se sépare en 4 pastilles rondes reliées par des « gouttes » de verre qui s'étirent | M |
| M6 | Dock : emplacement | en bas, toujours visible | à gauche ou à droite, et masquage automatique | M |
| M7 | Dock : fenêtres réduites | elles rentrent dans l'icône de l'application | en option, miniatures à droite du dock | M |
| M8 | Launchpad | pages et recherche | onglets par catégories | M |
| M9 | Forcer à quitter | ouvre le Moniteur système | vraie petite fenêtre : liste des applications et bouton « Forcer à quitter » | P |
| M10 | Menus par application | Spotify, navigateurs (Firefox, Chrome, Brave), Fichiers, terminaux | ajouter VS Code, VLC, LibreOffice, GIMP, Krita, Inkscape, Kate, Dolphin, Sublime, Discord, Telegram | P |
| M11 | Icônes de la barre de menus | activées en bloc ; les icônes d'applications peuvent être regroupées | une case par icône (Wi-Fi, Bluetooth, batterie, son, Spotlight, horloge) | P |
| M12 | Coins actifs | seulement le coin de GNOME, en marche ou arrêt | les 4 coins, une action chacun : bureau, notifications, applications, Launchpad, verrouiller, économiseur, éteindre l'écran | P |
| M13 | Verre sous les applications | seulement sous les barres latérales, avec une copie du fond d'écran | verre derrière des fenêtres transparentes entières | G |
| M14 | Widget « Système » | existe | s'inspirer de leurs tableaux de ressources (processeur, mémoire, carte graphique, réseau) | P |

## À AJOUTER (absent chez nous)

### Vu dans leur shell `macos`
| # | Fonction | Détail | Taille |
|---|---|---|---|
| A1 | Fenêtres Wi-Fi et Batterie | au clic sur l'icône : réseaux connus et autres ; source d'alimentation, mode économie | M |
| A2 | Clic sur le fond d'écran : montrer le bureau | comme sur macOS, en option | P |
| A3 | Double-clic sur la barre de titre | agrandir ou réduire, réglable depuis GNOMAC (GNOME a le réglage ; chez eux il est enregistré, mais je n'ai trouvé aucun code qui s'en sert) | P |
| A4 | Vignette après une capture d'écran | chez eux la capture arrive dans le dock ; je propose la vignette de macOS en bas à droite (clic pour ouvrir, glisser pour déposer) | M |
| A5 | Assistant façon Siri | lueur sur les bords, bulle pour taper, voix. Local ou en ligne, avec clé d'API | G |
| A6 | Application « Réglages Système » façon macOS | leur version a 27 pages ; certaines semblent décoratives (la page Stockage n'appelle rien du système) | G |

### Vu dans leurs autres shells
| # | Fonction | Où | Licence de ce shell | Taille |
|---|---|---|---|---|
| A7 | Texte à partir de l'écran (OCR) | `lucid`, `ii` | MIT (`lucid`) | M |
| A8 | Pipette de couleur | `lucid`, `end4` | MIT, GPL-3.0 | P |
| A9 | Mélangeur de volume par application | une dizaine de shells ; GNOME 51 n'en a pas dans ses réglages rapides | plusieurs en GPL-3.0 | M |
| A10 | Couleur d'accent tirée du fond d'écran | `lucid`, `cartoon-shell`… (GNOMAC n'en tire que la luminosité) | MIT, GPL-3.0 | M |
| A11 | Garder l'écran éveillé (« caféine ») | `shell`, `end4`… | GPL-3.0 | P |
| A12 | Sélecteur d'émojis dans Spotlight | `end4`, `ii` | GPL-3.0 (`end4`) | P |
| A13 | Visualiseur audio (île ou widget) | `shell`, `cartoon-shell`… | GPL-3.0 | M |
| A14 | Paroles synchronisées dans l'île | `shell`, `end4` (service en ligne) | GPL-3.0 | M |
| A15 | Traduction dans Spotlight | `end4`, `zesis` (service en ligne) | GPL-3.0 | P |
| A16 | Navigateur de fonds d'écran en ligne | `end4`, `synoptik` | GPL-3.0 (`end4`) | M |
| A17 | Discussion avec une IA dans un panneau | `end4`, `eqsh` | GPL-3.0 (`end4`) | G |
| A18 | Matériaux Acrylique, Mica, Aero | plugin `hyprliquid` | BSD-3-Clause | M |

## Déjà chez nous : rien à ajouter
Spotlight avec ses modes, historique du presse-papiers, styles d'icônes du dock, pile Téléchargements et Corbeille, loupe du dock, effet Génie ou réduction, île dynamique, centre de notifications, écran de verrouillage (le nôtre est plus complet que le leur), fenêtre « À propos », icônes sur le bureau, carrousel de fonds d'écran, widgets (notes, rappels, météo, minuteur, horloges du monde), aide des raccourcis.

Capture et enregistrement d'écran, clavier à l'écran, éclairage nocturne, modes d'alimentation, demandes de mot de passe, VPN, Alt+Tab et vue d'ensemble sont **fournis par GNOME**.

## Ce que le code de revo-shell permet de reprendre
- **Shell `macos` et racine du dépôt : aucun fichier de licence.** On reprend les idées, pas le code.
- **`shell`, `end4-pc`, `cartoon-shell`, `zesis`, `imported-…` : GPL-3.0 ; `lucid`, `brain_shell`, `11` : MIT.** Leur code est juridiquement réutilisable dans GNOMAC avec attribution. En pratique c'est du QML pour Hyprland : il faudrait de toute façon le réécrire.
- **Éléments d'Apple** (icônes, symboles, lumière de Siri et loupe « décompilées » selon leurs commentaires) : on ne les prend pas, on dessine les nôtres.
- **Hors de portée d'une extension GNOME** : plugins Hyprland (monde 3D, règles de fenêtres). Les retouches qui modifient d'autres applications (boutons dans les applications Electron avec `sudo`, `LD_PRELOAD` sur Fichiers et Console, dont les sources C sont perdues) sont trop intrusives.

## Corrections de ma première analyse (`PLAN-REVO-SHELL.md`)
1. J'écrivais que GNOMAC n'avait de menus propres que pour Spotify et Firefox : faux, il y a aussi Chrome et Brave, Fichiers et les terminaux.
2. J'écrivais que revo-shell n'avait pas de morphing : faux, son Spotlight en a un (M5).
3. J'écrivais qu'on ne pouvait reprendre que des idées : vrai pour `macos`, faux pour les shells sous GPL-3.0 ou MIT.
4. J'écrivais qu'il n'y avait aucun coin actif chez nous : GNOME en a un, et `boot-metrics` l'expose.
5. Confirmé et même plus net : le shader de verre du shell `macos` (`glass.frag`) **n'est utilisé nulle part**. Son dock n'a qu'un liseré et des dégradés ; tout l'effet de réfraction vient du plugin `hyprliquid`.
6. Je n'avais pas tenu compte de ton travail non validé sur `boot-metrics`.

## Par où commencer
1. **Le verre** : M1, M2, M3, M4 (c'est l'écart que tu as vu).
2. **Les petits** : M9, M10, M11, M12, A2, A3, A8, A11, A12.
3. **Les moyens** : M5, M6, M7, M8, A1, A4, A9, A10.
4. **Les gros, un plan chacun** : A5, A6, A17, M13.

Dis-moi les numéros que tu veux et la branche (une nouvelle partie de `main`, ou `boot-metrics`).
