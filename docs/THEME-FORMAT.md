# Le format d'un thème complet

Un **thème complet** change d'un coup les couleurs, le verre, les formes, le texte et la vitesse de GNOMAC. C'est **un fichier `.json`**, ou **un dossier** (format 2) qui contient `theme.json` et ses fichiers (`assets/` : logo, images, polices). De la donnée et jamais du code : un thème reçu d'un inconnu ne peut rien exécuter ni rien télécharger.

- **Un seul thème est actif à la fois.** En choisir un remplace le précédent. L'interrupteur (Préférences › Thème complet, ou `Super + Ctrl + N`) le coupe : GNOMAC retrouve son allure de base, et le choix est mémorisé.
- **Où les mettre** : `~/.config/gnomac/themes/mon-theme.json`, ou le dossier `~/.config/gnomac/themes/mon-theme/` (avec `theme.json` dedans). Ceux fournis avec GNOMAC sont dans le dossier `themes/` de l'extension ; un thème à toi qui a le même `id` qu'un thème fourni le remplace.
- **Importer, exporter, supprimer** : Préférences › Thème complet › **Importer un thème** (un dossier ou une archive `.tar.gz`, `.zip`, `.gnomac-theme`), et les boutons de chaque thème (exporter en archive, supprimer). Voir « Importer un thème » plus bas.
- **Les essayer** : Préférences › Thème complet › Recharger, ou « thème » dans Spotlight (la liste est relue à chaque ouverture).
- **Thèmes personnels** : un thème inspiré d'un jeu ou d'une marque reste **chez toi** (`~/.config/gnomac/themes/`), jamais dans le dépôt : `make check` refuse ces noms dans le code de l'extension.
- Le thème **de base** (sans thème complet) reste réglable par les six curseurs de Préférences › Thème ; quand un thème complet est actif, ils ne servent pas. Ton `user.css` passe **toujours en dernier** et gagne.

## Un thème minimal

```json
{
  "format": 2,
  "id": "ma-nuit",
  "name": "Ma nuit",
  "palette": {
    "accent": "#ff8a3d",
    "ink": "#e7f1f6",
    "surface": "#090c12",
    "shade": "#02050a"
  }
}
```

Quatre couleurs suffisent : tout le reste prend sa valeur par défaut. Un thème peut ne définir **que ce qu'il change**.

## Tous les champs

| Champ | Type | Rôle |
|---|---|---|
| `format` | `1` ou `2` | obligatoire : la version du format (2 pour les champs marqués **v2**) |
| `id` | texte | obligatoire : minuscules, chiffres et tirets (40 au plus) ; il doit être le nom du fichier (`ma-nuit.json`) pour un thème fourni |
| `name` | texte | obligatoire : le nom affiché |
| `author`, `description`, `version` | texte | pour la liste des thèmes |
| `palette.accent` | couleur | la couleur d'accentuation (onglets, sélections, surbrillances) |
| `palette.accentStrong` | couleur | l'accent des **fonds pleins** sous du texte clair ; par défaut l'accent assombri de 58 % |
| `palette.accent2` | couleur | un second accent, réservé : utilise-le dans le `css` du thème |
| `palette.ink` | couleur | le texte et les traits (le blanc de GNOMAC) |
| `palette.surface` | couleur | les panneaux (le gris foncé de GNOMAC) |
| `palette.shade` | couleur | les ombres et les assombrissements (le noir de GNOMAC) |
| `palette.amber` **v2** | couleur | les avertissements : les oranges et jaunes d'état de GNOMAC le prennent |
| `palette.steel` **v2** | couleur | les lignes et contours dessinés (repères HUD) |
| `glass.tint` | `[r, g, b, a]` entre 0 et 1 | la teinte du verre (le quatrième nombre est son opacité) |
| `glass.blur` | 0 à 120 | le flou |
| `glass.refraction` | 0 à 40 | la déformation du fond sur les bords |
| `glass.chroma` | 0 à 6 | la dispersion des couleurs (le décalage RVB du bord) |
| `glass.rim` | 0 à 1,5 | la brillance du bord |
| `glass.fresnel` | 0 à 3 | l'éclat des bords selon l'angle |
| `glass.intensity` | 0 à 1,5 | l'intensité de la teinte quand `tint` n'est pas donné |
| `glass.adaptive` | vrai/faux | laisser la luminosité du fond régler le verre (faux : le verre reste celui du thème) |
| `glass.dark` | vrai/faux | verre sombre quand `tint` n'est pas donné |
| `glass.rimColor` **v2** | couleur | un **liseré coloré** (néon) le long du bord du verre, à la place de la lumière neutre |
| `glass.rimWidth` **v2** | 0,5 à 4 | l'épaisseur du liseré, en pixels |
| `glass.rimGlow` **v2** | 0 à 1 | la lueur que le liseré jette vers l'intérieur |
| `shape.radiusScale` | 0 à 3 | multiplie tous les rayons d'angles (0,18 : presque carré) |
| `shape.maxRadius` | 0 à 60 | plafond des rayons (0 : aucun) |
| `shape.pillRadius` | 0 à 60 | rayon des « pilules » (les formes arrondies à fond) ; 0 : inchangées |
| `shape.corners` **v2** | `"round"` ou `"cut"` | `"cut"` : **coins coupés à 45°** sur tout le verre, et **aucun arrondi** ailleurs (le CSS du shell ne sait pas couper en biais : ses rayons passent à 0) |
| `shape.cut` / `shape.cutSmall` **v2** | 0 à 40 | la taille de la coupe des grandes surfaces (10 par défaut) et des petites (6), en pixels |
| `shape.cutCorners` **v2** | liste | les coins coupés, parmi `"tl"`, `"tr"`, `"br"`, `"bl"` ; par défaut `["tr", "bl"]` (haut droite, bas gauche) |
| `type.scale` | 0,7 à 1,6 | multiplie toutes les tailles de texte |
| `type.family` | texte | une pile de polices séparées par des virgules : `"Share Tech Mono, Hack, monospace"`. La première installée gagne |
| `type.tracking` | -1 à 6 | espacement des lettres, en pixels |
| `type.display` **v2** | texte | la pile de polices des **titres** (les règles en gras) |
| `type.displayTracking` **v2** | -1 à 8 | l'espacement des lettres des titres |
| `motion.speed` | 0,4 à 2,5 | la vitesse de toutes les animations (1 : normal ; 1,35 : un quart plus vite) |
| `terminal.background`, `foreground`, `cursor`, `cursorText`, `selectionBackground`, `selectionForeground`, `url` | couleur | les couleurs du terminal **kitty** (voir plus bas) |
| `terminal.ansi` | 16 couleurs | les 16 couleurs ANSI : 8 normales puis 8 vives (noir, rouge, vert, jaune, bleu, magenta, cyan, blanc) |
| `terminal.border.active` / `inactive` | couleur | la bordure de la fenêtre kitty active et des autres |
| `terminal.tab.activeBackground`, `activeForeground`, `inactiveBackground`, `inactiveForeground`, `barBackground` | couleur | la barre d'onglets |
| `terminal.backgroundOpacity` | 0,2 à 1 | l'opacité du fond ; **à ne pas mettre** pour garder la tienne |
| `profile` **v2** | `"corporate"`, `"netrunner"` ou `"security"` | le profil d'affichage : ce que le thème montre en plus (voir « Profils et repères HUD ») ; réglable aussi dans les préférences |
| `labels` **v2** | `{nom: texte}` | les noms que le thème donne aux choses (`"files": "DATAVAULT"`, `"code": "…"` pour la boîte de code des repères) |
| `brand.logo` **v2** | chemin | une image **du dossier du thème** (`assets/brand/logo.svg`) ; un chemin qui sort du dossier est refusé |
| `brand.name`, `brand.subtitle` **v2** | texte | le nom et le sous-titre de la marque du thème |
| `widgets.style` **v2** | `"glass"` ou `"node"` | `"node"` : les widgets du bureau sont des **nœuds** (une face translucide à coin coupé, une face derrière décalée, une arête claire, un second contour sur les grands) au lieu de tuiles de verre, avec la **disposition en nœuds** (horloge, messages, lecteur ; calendrier et cœur ; batterie, météo, rappels, réseau, processus, stockage) et des widgets **réels** : `core` (hôte, système, noyau, durée de fonctionnement, session, CPU, RAM, disque, GPU AMD), `net`, `prc`, `dsk`, `msg`. Le GPU vient de `/sys/class/drm` (amdgpu) : sans lui, « — » |
| `icons` **v2** | `{rôle: chemin}` | **tes propres icônes du dock** : un dessin du dossier du thème (`svg` ou `png`) par rôle : `files`, `terminal`, `browser`, `settings`, `editor`, `monitor`, `apps`, `downloads`, `trash`. Une app qui n'a pas de rôle garde son icône. Elles sont affichées telles quelles (dessine-les en blanc et gris acier, sans fond : la tuile est dessinée par GNOMAC) |
| `settings` **v2** | `{réglage: valeur}` | des réglages de GNOMAC que **le thème impose pendant qu'il est actif** : `logo-style` (`"text"` : le nom de la marque au lieu du logo), `island-rest-style` (`"hidden"` : pas d'encoche), `enable-app-menus`, `dock-icon-style` (`"mono"` : icônes monochromes), `dock-magnification`, `dock-show-running`, `menu-icons`. Rien d'autre n'est permis. GNOMAC mémorise **tes** valeurs et les remet exactement quand le thème est coupé |
| `extensionsToPause` **v2** | liste d'identifiants | les extensions qui **contredisent** le thème (coins arrondis, barre façon macOS…) : GNOMAC **demande** s'il doit les mettre en pause pendant que le thème est actif, et les remet quand il est coupé |
| `css` | texte | des règles CSS en plus, ajoutées **à la fin** (40 000 caractères au plus) |

Une valeur hors limites est ramenée dans la limite **avec un avertissement** ; une valeur d'un mauvais type, un champ obligatoire absent ou un `css` dangereux rendent le thème **inutilisable** : il apparaît dans la liste avec la raison, et ne peut pas être activé.

Les couleurs s'écrivent `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb(…)` ou `rgba(…)`.

## Un thème en dossier (format 2)

```
mon-theme/
  theme.json            le thème (format 2)
  assets/
    fonts/              polices .ttf / .otf (+ leur licence) : rendues disponibles à ta session
    brand/logo.svg      le logo (brand.logo)
    …                   images, sons, styles, textes
```

- **Les polices** du dossier `assets/fonts/` sont copiées dans `~/.local/share/fonts/gnomac/<id>/` quand le thème est activé (elles y restent jusqu'à ce que le thème soit supprimé). Une police que le shell n'a jamais vue s'affiche à la **prochaine connexion**.
- Seuls ces types de fichiers sont acceptés : images (`svg`, `png`, `jpg`, `webp`), polices (`ttf`, `otf`, `woff2`), sons (`ogg`, `oga`, `wav`), styles et textes (`css`, `json`, `txt`, `md`, `conf`, `toml`). **Aucun programme.**

## Importer un thème

Préférences › Thème complet › **Importer un thème** › Dossier… ou Archive…. Avant de copier quoi que ce soit, GNOMAC vérifie :

- qu'il y a un `theme.json` valide (à la racine, ou dans l'unique dossier que contient l'archive) ;
- qu'il n'y a **ni lien symbolique, ni fichier spécial, ni chemin qui sort du dossier**, ni type de fichier inconnu ;
- 2 000 fichiers et 100 Mo au plus (une archive est mesurée **avant** d'être dépaquetée).

Les fichiers cachés et les restes de macOS (`.DS_Store`, `__MACOSX`) sont ignorés. Le thème est copié dans `~/.config/gnomac/themes/<id>/` ; un thème du même `id` n'est remplacé qu'après confirmation. **Exporter** écrit une archive `<id>.tar.gz` (un dossier `<id>/` avec `theme.json`) que l'import relit telle quelle.

## Profils et repères HUD

Le **profil** (`profile`, ou forcé dans les préférences) décide de ce que le thème dessine en plus, sur un calque fixe placé **sous les fenêtres** (dessiné une fois, aucun coût au repos) :

| Profil | Repères |
|---|---|
| `corporate` | aucun |
| `netrunner` | une ligne fine sous la barre, des index aux coins de l'écran |
| `security` | en plus : de **vraies** données le long des bords (machine, noyau, processeurs, identifiant, définition de l'écran), une ligne de cadre en bas et une boîte de code |

L'interrupteur « Repères HUD » des préférences les coupe tous.

Avec un thème complet, les **widgets** prennent l'accent du thème (plus de bleu, de vert ni de violet), portent un titre HUD (`WG-47 // MÉTÉO` : un identifiant stable, le titre en capitales, un filet) et la batterie devient une jauge segmentée ; le **dock** dessine chaque icône sur une tuile à coins coupés (acier au repos, accent quand l'app tourne, clair au survol), en monochrome avec `dock-icon-style: "mono"`, et l'infobulle porte le nom du thème pour l'app (`labels.files`, `terminal`, `browser`, `settings`, `editor`, `monitor`, `apps`, `trash`) ; la section « Apparence » de macOS du centre de contrôle est remplacée par la section du thème (`labels.control`, profil, HUD) ; les **notifications** reçoivent une catégorie (`SECURITY EVENT // …`). Les **cadres HUD** (profils NETRUNNER et SECURITY, interrupteur « Repères HUD ») : des équerres aux coins qui ne sont pas coupés des widgets, du dock et des bannières de notification, dans l'accent du thème, et une seule **étiquette utile** par widget (le fuseau de l'horloge, la semaine du calendrier, le nombre de rappels : rien quand il n'y a rien d'utile à dire). Les classes `gnomac-hud-*` (`-rule`, `-tag`) et `gnomac-widget-hud-*` se restylent dans le `css` du thème.

## Le terminal (kitty)

Un thème peut porter les couleurs de **kitty** (section `terminal`). Quand il est actif, GNOMAC les applique ; sans thème, ou si tu coupes « Appliquer aussi au terminal kitty » (Préférences › Thème complet), **tes propres couleurs kitty reviennent**.

Comment, sans rien écraser : GNOMAC écrit `~/.config/kitty/gnomac-theme.conf` et ajoute **une seule fois** ces deux lignes **à la fin** de `kitty.conf` (un réglage plus bas l'emporte dans kitty, donc le thème gagne sur le thème de couleurs que ton `kitty.conf` inclut déjà) :

```
# GNOMAC: the colours of the complete theme in use (empty when none). Managed by GNOMAC.
include ./gnomac-theme.conf
```

Sans thème, `gnomac-theme.conf` est vide. Les fenêtres kitty ouvertes rechargent leur configuration seules (`SIGUSR1`). Rien n'est fait si tu n'as pas de dossier `~/.config/kitty/`. `uninstall.sh` retire les deux lignes et le fichier. Ni la police, ni la taille, ni le flou de kitty ne sont touchés.

## Comment il agit sur GNOMAC

Le CSS de GNOME Shell n'a pas de variables. Le moteur (`lib/themeEngine.js`) lit donc la feuille de style de GNOMAC et **remplace les valeurs par rôle** :

| Dans GNOMAC | Devient |
|---|---|
| blanc, et blanc légèrement teinté | `palette.ink` (l'opacité est gardée) |
| noir, et noir légèrement teinté | `palette.shade` |
| gris foncés neutres | `palette.surface` (les écarts entre deux gris sont gardés) |
| gris clairs neutres | un mélange de `surface` et `ink` |
| la famille des bleus d'accent | `palette.accent` (ou `accentStrong` quand l'opacité est d'au moins 0,6) |
| oranges et jaunes d'état | `palette.amber` si le thème en a une, sinon **inchangés** |
| toute autre teinte (rouge, vert…) | **inchangée** : couleurs d'état et pastilles de couleur |
| `border-radius` | multiplié par `shape.radiusScale`, plafonné, les pilules remplacées ; **0** avec `shape.corners: "cut"` |
| `font-size` | multiplié par `type.scale` ; `font-family` et `letter-spacing` ajoutés là où il y a du texte (`type.display` sur les règles en gras) |

Seules les déclarations qui changent sont écrites : le thème est une petite feuille qui se charge **après** celle de GNOMAC (puis ton `user.css`). Le verre (teinte, flou, réfraction, **coins coupés, liseré**), les rayons des surfaces de verre, la vitesse des animations et le profil sont lus directement par le code de GNOMAC (`lib/themeState.js`) ; changer de thème **reconstruit les modules une fois** pour que tout en tienne compte.

Pour voir **ce qu'un thème touche et ce qu'il laisse** :

```bash
node tools/audit-theme.mjs ~/.config/gnomac/themes/ma-nuit.json
```

## Les règles de sécurité

Un thème ne peut contenir **ni `@import`, ni `@font-face`, ni `url(…)`, ni script, ni accolades déséquilibrées ou imbriquées**. Son `css` est limité en taille. Si la feuille compilée est refusée par le shell, GNOMAC **revient seul au thème de base** et te prévient. Aucun thème ne charge quoi que ce soit depuis Internet.

## Ce qui n'est pas encore thématisé

Le format 2 couvre l'interface du shell écrite en CSS et en verre, les coins coupés, le liseré, les repères HUD et les polices jointes. Restent hors du thème pour l'instant (voir [`PLAN-FULL-CUSTOM.md`](PLAN-FULL-CUSTOM.md)) : les **matières choisies une à une** des widgets (« coloré », « teinté »), les couleurs dessinées dans le code (animation de démarrage, formes de l'encoche), le **fond d'écran**, les **icônes** et le **curseur**, l'**écran de connexion**, les **applications GTK**, et la **disposition** (position du dock). `brand` et `labels` sont lus mais pas encore affichés partout.

## Écrire un thème (pour une IA aussi)

1. Pars d'`extension/gnomac@nayzer974.github.io/themes/example-hud.json` : c'est un exemple complet du format 2.
2. Choisis **quatre couleurs** (`accent`, `ink`, `surface`, `shade`), puis règle `glass`, `shape`, `type`, `motion` si tu veux aller plus loin.
3. Mets les détails d'identité dans `css` (une bordure lumineuse, une ombre portée colorée…) en utilisant les classes `gnomac-…` du [guide du thème](THEMING.md).
4. Vérifie : `node tools/audit-theme.mjs ton-theme.json`, puis dépose le fichier dans `~/.config/gnomac/themes/`.
5. Pour un thème **fourni** avec GNOMAC : `node tools/test-theme-engine.mjs` vérifie que tous les thèmes du dossier `themes/` sont valides et compilent la feuille de style entière.
