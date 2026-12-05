# Ce que revo-shell a de plus que GNOMAC : analyse et plan

> **Première analyse, partielle et en partie fausse.** La liste vérifiée et ses corrections sont dans [`LISTE-REVO-SHELL.md`](LISTE-REVO-SHELL.md).

Analyse du dépôt `vzbc/revo-shell` (branche `main`, poussée le 1er décembre 2026), faite le 4 décembre 2026. Rien n'est encore codé : ce document attend ta décision.

## Ce qu'est revo-shell

- **Une collection de configurations Hyprland**, pas une extension GNOME. Il regroupe 24 « shells » Quickshell écrits en QML (`ii`, `lucid`, `macos`, `caelestia`, `eqsh`…), un installateur, une application de réglages en C++/Qt, un assistant vocal et des fonds d'écran. Le shell qui ressemble à GNOMAC est `quickshell/macos` (686 fichiers).
- **Aucune licence à la racine, et aucune pour le shell `macos`.** Par défaut, c'est « tous droits réservés » : on ne peut pas recopier son code dans GNOMAC, qui est public sous GPL-3.0. On ne reprend donc que des **idées**, réécrites par nous.
- **Une bonne partie n'est pas de lui.** Plusieurs shells ont leur propre licence (`end4`, `caelestia`, `lucid`…). Sa fenêtre « À propos » se présente comme le portage d'un autre projet (`macos-tahoe-liquid-kde`). Les icônes et symboles du shell `macos` sont ceux d'Apple. La lueur de Siri et les réglages de la loupe du dock se disent **« décompilés » des binaires d'Apple** : on n'en reprend rien.
- GNOMAC s'en inspirait déjà : l'île dynamique, le carrousel de fonds d'écran, les marges et les menus de la barre le citent.

## Le liquid glass : d'où vient l'écart

Le verre dessiné par le shell `macos` **ne réfracte qu'un rectangle de couleur unie**. Le flou derrière vient du compositeur Hyprland, et l'effet visible vient d'un plugin de compositeur : **`hyprliquid`** (`zaregototsukai/hyprliquid`, **licence BSD-3-Clause**, compatible avec la GPL-3.0 si on garde sa notice). Lui, on peut l'étudier et en reprendre des formules, avec attribution.

Le verre de GNOMAC (`lib/glass.js`) est déjà du même niveau sur l'essentiel. Il réfracte le vrai fond (fond d'écran ou fenêtres), suit un profil de lentille circulaire, et ajoute dispersion, Fresnel, liseré, reflet, lueur du pointeur et vues de débogage. Il a aussi la matérialisation, le morphing et les groupes de verre fusionnés, que revo-shell n'a pas.

Ce que `hyprliquid` fait de mieux, et que GNOMAC n'a pas :

| # | Quoi | Ce que ça change à l'écran |
|---|---|---|
| V1 | **Coins continus** (superellipse, « squircle ») au lieu de coins circulaires | la forme des surfaces Apple ; nos coins actuels sont des quarts de cercle |
| V2 | **Réfraction physique** : loi de Snell avec un indice (IOR), Fresnel de Schlick dérivé de l'indice, lentille sur toute la profondeur du bord | dans revo-shell, le dock utilise IOR 1,18 et une lentille aussi profonde que le rayon : bord très « liquide » |
| V3 | **Dispersion par canal** : un indice par couleur (R, V, B) | franges colorées physiquement cohérentes au lieu d'un simple décalage |
| V4 | **Styles de reflet** : 4 variantes (blanc uniforme, diagonale, oblique, haut clair et bas sombre) | un choix de « lumière » pour le verre |
| V5 | Autres matériaux : **Acrylique, Mica, Aero** | pas macOS ; utile si on veut d'autres ambiances |
| V6 | Verre **derrière les fenêtres d'applications transparentes** | GNOMAC le fait seulement sous les barres latérales (`Vibrancy`) |

## Les fonctions qui manquent à GNOMAC

Coût : **P** petit (un module ou une section), **M** moyen (plusieurs fichiers et une sonde dédiée), **G** gros.

### Bureau et système
| # | Fonction | Ce qui existe chez nous | Coût |
|---|---|---|---|
| S1 | **Coins actifs** : 4 coins, une action macOS chacun (Mission Control, Launchpad, Centre de notifications, bureau, verrouillage, écran en veille) | rien | P |
| S2 | **Vraie fenêtre « Forcer à quitter »** (⌥⌘⎋) : liste des applications ouvertes, bouton « Forcer à quitter » | le menu lance le Moniteur système | P |
| S3 | **Action du double-clic sur la barre de titre** (agrandir ou réduire), réglable | le réglage de GNOME, non exposé | P |
| S4 | **Launchpad par catégories** (onglets comme l'app « Apps » de macOS 26) | pages et points, sans catégories | M |

### Dock
| # | Fonction | Ce qui existe chez nous | Coût |
|---|---|---|---|
| D1 | **Fenêtres réduites en miniatures** à droite du dock, comme macOS par défaut | réduction dans l'icône de l'app | M |
| D2 | **Dock à gauche ou à droite**, et **masquage automatique** | dock en bas, toujours visible | M |
| D3 | **Vignette flottante après une capture d'écran** (coin bas-droit, glisser pour déposer, clic pour ouvrir). revo-shell met les captures dans le dock ; macOS fait une vignette | rien | M |

### Barre de menus
| # | Fonction | Ce qui existe chez nous | Coût |
|---|---|---|---|
| B1 | **Fenêtres dédiées Wi-Fi et Batterie** (réseaux connus et autres ; source d'alimentation, mode économie) au clic sur l'icône | le clic ouvre le Centre de contrôle | M |
| B2 | **Menus propres à plus d'applications** : Terminal, navigateurs, VS Code, VLC, LibreOffice, GIMP, Krita, Inkscape, Kate | Spotify et Firefox | P |
| B3 | **Choisir les icônes de la barre** (batterie, Bluetooth, son, horloge, Spotlight…), une case chacune | `menubar-hide-extras` seulement | P |

### Assistant
| # | Fonction | Coût |
|---|---|---|
| A1 | **Assistant façon Siri** : lumière sur les bords de l'écran, bulle « Taper pour demander », chaîne vocale (reconnaissance locale, modèle de langage, voix). Le leur passe par whisper.cpp, puis ChatGPT, Claude ou Ollama, puis Piper. Il faudrait **notre propre dessin** (le leur vient du binaire d'Apple), et des choix de vie privée : local ou en ligne, clés d'API | G, projet à part |

## Ce que je ne reprendrai pas, et pourquoi

- **Monde 3D, plugins et règles Hyprland** (`Hypr3D`, marges, règles de fenêtres) : ce sont des plugins de compositeur, impossibles dans une extension GNOME. Les marges existent déjà (`Gaps`).
- **Boutons macOS dans les applications Electron** (`extras/electron-tl`) : il réécrit l'archive `app.asar` des applications (Claude, ChatGPT…) avec les droits administrateur. C'est trop intrusif pour GNOMAC.
- **Application de réglages en Qt, installateur graphique, choix entre plusieurs shells** : GNOMAC a ses préférences et `install.sh`.
- **Icônes, symboles SF, fonds d'écran, sons** : ils appartiennent à Apple ou ne sont pas sous licence.
- **Loupe du dock « décodée » de Dock.app et lumière de Siri « décompilée »** : elles viennent de binaires d'Apple. Notre loupe gaussienne reste.

## Ordre proposé

1. **V1 Coins continus**, puis **V2 + V3 Réfraction physique et dispersion**, puis **V4 Styles de reflet**. C'est le « meilleur liquid glass » que tu as vu, et tout passe par `lib/glass.js` et `lib/glassTokens.js`. La notice BSD de `hyprliquid` va dans le code et dans `docs/liquid-glass.md`. Chaque étape est mesurée avec `glassBench` (coût par image) et photographiée par le test visuel.
2. **S1 Coins actifs**, **S2 Forcer à quitter**, **S3 Double-clic**, **B3 Choix des icônes**, **B2 Menus d'applications** : les petits.
3. **D1 Miniatures**, **D2 Position et masquage**, **B1 Wi-Fi et Batterie**, **S4 Catégories**, **D3 Vignette de capture** : les moyens.
4. **V5, V6, A1** seulement si tu les veux, chacun avec son propre plan.

Chaque élément suit nos règles : un test qui échoue d'abord, `make check` et `make smoke`, un commit par élément, et rien de poussé ni d'installé sans ton accord.

## Ce que j'attends de toi

1. Je commence par le verre (étape 1) ? Ou tu préfères un autre ordre ?
2. Les éléments à **retirer** de la liste.
3. **V5** (Acrylique, Mica, Aero), **V6** (verre sous les fenêtres transparentes) et **A1** (assistant) : oui ou non ?
4. Sur quelle branche : une nouvelle branche partie de `main`, ou ta branche `boot-metrics`, qui a encore des changements non validés ?
