# Plan : le mode « Full Custom »

> **Statut (28 octobre) : le premier jet est construit** (système de thèmes complets, interrupteur, un seul thème actif). **Format 2 (2 novembre)** : thèmes en dossier avec leurs fichiers, import / export / suppression, coins coupés et liseré dans le verre, profils et repères HUD, polices jointes, extensions mises en pause avec l'accord de l'utilisateur. La suite est découpée plus bas. Le format est décrit dans [`THEME-FORMAT.md`](THEME-FORMAT.md).

> Les thèmes inspirés d'un jeu ou d'une marque sont **personnels** : ils vivent dans `~/.config/gnomac/themes/`, avec leurs propres plans, et jamais dans ce dépôt.

## 0. Décisions du propriétaire

| Question | Réponse |
|---|---|
| Ampleur | **Tout** : système de thèmes, éditeur, disposition, partage |
| Disposition | **Oui** : le dock doit pouvoir être posé où on veut |
| Partage | **Galerie publique** voulue |
| Préréglages | **Aucun** préréglage « d'usine » : tout doit être thémable. Le dépôt ne fournit qu'un **thème d'exemple** neutre (`example-hud`) |
| Thème des applications | **Tout thémer** (y compris au-delà du shell). Réponses suivantes : **kitty seulement** pour le terminal ; l'utilisateur **choisit lui-même son fond d'écran** (le thème n'en impose pas) ; le mode « lock in » **est le thème**, sans comportement en plus |
| Par où commencer | **Le plus simple**, avec un interrupteur pour revenir au thème de base |
| Exclusivité | **Un seul thème actif à la fois** ; en activer un coupe l'autre, quel qu'en soit le nombre |

## 0 bis. Ce qui a été fait (étape A)

Le plan de départ prévoyait de réécrire les 2 600 lignes du CSS en modèle à jetons (étapes 0 à 3). **J'ai pris un chemin plus court pour le premier jet** : le moteur lit la feuille de style telle qu'elle est et **remplace les valeurs par rôle** (blanc → encre, noir → ombre, gris foncés → surface, bleus d'accent → accent, rayons, tailles). Résultat : un thème complet marche **tout de suite sur tout le CSS existant**, sans toucher aux 2 600 lignes, et le thème de base reste **strictement** ce qu'il était (rien n'est modifié sans thème actif).

| Livré | Où |
|---|---|
| Format de thème (JSON, données seulement) et sa spécification | [`THEME-FORMAT.md`](THEME-FORMAT.md) |
| Moteur pur : validation, jetons dérivés, remappage par rôle, refus du CSS dangereux | `lib/themeEngine.js` + `tools/test-theme-engine.mjs` (49 vérifications) |
| Chargement en direct, **un seul thème actif**, retour au thème de base, repli si la feuille est refusée | `modules/themeCustom.js` |
| Verre du thème (teinte, flou, réfraction, dispersion, rayons) et vitesse des animations | `lib/themeState.js`, `lib/glass.js`, `lib/motionTokens.js` |
| Interrupteur et choix (un seul) dans les préférences ; `Super + Ctrl + N` ; actions Spotlight | `lib/themePrefs.js`, `modules/spotlight.js` |
| Le thème d'exemple | `extension/…/themes/example-hud.json` |
| Outil d'audit : ce qu'un thème change et laisse | `tools/audit-theme.mjs` |
| Tests de non-régression dans le shell de test | `tools/smoke-driver.js` (18 vérifications : un seul actif, thème dangereux refusé, raccourci, retour exact à la base, kitty) |
| Le terminal **kitty** : couleurs du thème dans un fichier de GNOMAC inclus en dernier, retour exact aux couleurs de l'utilisateur, nettoyé par `uninstall.sh` | `lib/terminalSync.js`, `compileKitty()` du moteur |

**Mesuré** : compiler un thème prend environ 8 ms ; l'appliquer, 40 à 90 ms ; changer de thème reconstruit les modules une fois (environ une demi-seconde).

**Limites connues** : les matières des widgets choisies une à une (« coloré », « teinté »), les couleurs dessinées en code (animation de démarrage, encoche), les icônes, le curseur, l'écran de connexion, les applications GTK, la disposition. Tout cela est dans les étapes qui suivent.

## 1. Le but

Aujourd'hui l'utilisateur règle **6 curseurs** de thème (couleur d'accentuation, angles, ombre, taille du texte, police, densité) plus quelques réglages de verre. « Full Custom » doit faire passer GNOMAC à une personnalisation **large** : pouvoir changer, de façon cohérente et sans écrire de code, **les couleurs, les matériaux, les formes, les polices, les animations et la disposition** des éléments, enregistrer le résultat comme un **thème**, le partager, et revenir en arrière sans risque.

| Niveau | Aujourd'hui | Cible |
|---|---|---|
| Couleurs | 1 accent | une palette complète (texte, surfaces, remplissages, traits, accent, états) |
| Matériaux | qualité et intensité du verre | verre, flou, teinte, reflets, opacité **par type de surface** (barre, dock, panneaux, menus) |
| Formes | 3 styles d'angles | échelle de rayons, épaisseur des traits, ombres, espacements |
| Texte | taille et police | échelle typographique (titre, corps, légende), graisses, police par rôle |
| Mouvement | durées fixes | vitesses, ressorts, réduction du mouvement, par famille d'animation |
| Disposition | dock en bas, encoche en haut | position et style du dock, hauteur de la barre de menus, éléments visibles, grille des widgets |
| Partage | aucun | thèmes importables et exportables (un fichier), galerie, préréglages livrés |
| Sécurité | `user.css` ignoré s'il est faux | validation, retour automatique, mode sans échec |

## 2. Le point de départ (mesuré sur le code)

- **Réglages de thème** : `theme-accent`, `-corners`, `-shadow`, `-text-scale`, `-font`, `-density`, lus **en direct** par `modules/themeCustom.js` (changer l'un ne reconstruit pas les modules). `buildCss()` génère `~/.config/gnomac/generated.css` (18 règles).
- **Verre** : `glass-quality`, `-adaptive`, `-blur`, `-refraction`, `-chroma`, `-rim`, `-fresnel`, `-intensity`, `-tinted`, `-dark`. Ils passent par `glassParamsFromSettings()` ; changer un réglage `glass-*` **reconstruit tous les modules**. Les nombres de base sont des constantes (`lib/glassTokens.js`, `lib/motionTokens.js`).
- **`stylesheet.css`** : 2 613 lignes, **écrites en dur** : 316 couleurs `rgba()` (105 valeurs différentes), 127 couleurs hexadécimales (12 différentes), 24 rayons différents, 23 tailles de police différentes. **Aucun jeton, aucune variable** : le CSS de GNOME Shell (St) ne connaît pas `var()`.
- **`user.css`** : charge en dernier, gagne toujours (règles prioritaires). C'est déjà le niveau « expert », mais il faut connaître les classes `gnomac-…`.
- **Dessins en code** : l'animation de démarrage (Cairo), le verre (shader GLSL), l'encoche (formes) utilisent des couleurs écrites dans le JS, hors de portée du CSS.
- **Disposition** : le dock est **en bas seulement** (`dock.js`, 1 066 lignes pensées pour le bas) ; pas de réglage de position.
- **Coût d'un changement en direct** (mesuré dans le shell de test) : appliquer le CSS de thème **38 à 92 ms** ; décharger et recharger toute la feuille de style **50 à 70 ms**. C'est faisable au moment où l'utilisateur agit (un à-coup à peine visible), pas en continu.

## 3. Les contraintes qui décident de la conception

1. **Pas de variables CSS dans St** → les jetons doivent être **substitués avant** que le shell lise le CSS : un petit compilateur transforme un modèle de feuille de style + un thème en CSS.
2. **Le verre et les dessins sont en JavaScript** → les jetons doivent aussi alimenter le code (`glassTokens`, `motionTokens` deviennent des objets **vivants** mis à jour par le moteur, plus des constantes).
3. **Reconstruire tout est cher** (c'était la cause des à-coups au déverrouillage) → changer de thème doit se faire par rechargement de style et mise à jour de paramètres, **sans reconstruire les modules**, sauf pour la disposition.
4. **L'idle doit rester à ~4 ms/s** → le moteur n'ajoute ni minuteur ni image dessinée au repos ; il ne travaille que sur action de l'utilisateur.
5. **Un thème est une donnée, jamais du code** → importer le thème de quelqu'un d'autre ne doit pas pouvoir exécuter quoi que ce soit (voir la sécurité plus bas).
6. **Pas de régression visuelle pour ceux qui ne touchent à rien** : le thème par défaut doit reproduire l'allure actuelle **à l'identique**.

## 4. L'architecture proposée

```
  theme.json  ──►  themeEngine (pur, testable avec node)  ──►  CSS compilé      ──► shell (feuille de style)
  (le thème)        · valide, complète avec les défauts        └► paramètres du verre ─► lib/glass*.js (en direct)
                    · résout les jetons dérivés                └► durées / ressorts   ─► lib/motion*.js (en direct)
                    · compile le modèle CSS                    └► disposition         ─► modules (dock, barre…)
        ▲
   éditeur (préférences, puis panneau dans le shell) · préréglages livrés · import / export · galerie
```

### 4.1 Le fichier de thème (`theme.json`, version 1)

Un seul fichier, lisible, avec des valeurs par défaut pour tout : **un thème peut ne définir que ce qu'il change**.

```json
{
  "format": 1,
  "id": "ma-nuit",
  "name": "Ma nuit",
  "author": "…",
  "base": "golden-gate",
  "palette": { "accent": "#0a84ff", "text": "#f5f5f7", "textSecondary": "rgba(255,255,255,0.55)",
               "surface": "#1c1c1e", "fill1": "rgba(255,255,255,0.10)", "stroke": "rgba(255,255,255,0.16)" },
  "glass":   { "blur": 40, "refraction": 14, "tint": [0.07, 0.07, 0.09, 0.30], "perSurface": { "dock": { "blur": 55 } } },
  "shape":   { "radiusScale": 1.0, "strokeWidth": 1, "shadow": "soft", "density": 1.0 },
  "type":    { "scale": 1.0, "family": "Inter", "weights": { "title": 700, "body": 400 } },
  "motion":  { "speed": 1.0, "springStiffness": 1.0, "reduce": false },
  "layout":  { "dock": { "position": "bottom", "style": "floating" }, "menuBar": { "height": 26 } },
  "components": { "gnomac-spotlight-row:selected": { "background-color": "#3a7bf0" } }
}
```

Trois niveaux de jetons, du plus large au plus fin : **globaux** (palette, formes, texte, mouvement) → **par famille** (verre du dock, des menus, des panneaux) → **par composant** (une règle précise, filtrée : seules certaines propriétés sont permises). Les jetons **dérivés** (survol = remplissage + 6 %, texte tertiaire = texte × 0,4) sont calculés par le moteur : l'utilisateur ne change que la palette de base.

### 4.2 Le moteur (`lib/themeEngine.js`, pur)

Sans aucune bibliothèque GNOME, donc testé avec `node` : **valider** (types, bornes, couleurs, tailles), **compléter** avec les défauts, **dériver** les jetons, **compiler** le modèle CSS en feuille de style, **calculer un hachage** (le CSS compilé est mis en cache par hachage : même thème, même fichier, aucun recalcul au démarrage). Il refuse tout ce qui est dangereux (voir 4.6).

### 4.3 Le modèle CSS

`stylesheet.css` devient la **sortie par défaut** d'un modèle (`stylesheet.tpl.css`) où les valeurs répétées sont remplacées par des jetons sémantiques (`@text@`, `@fill-2@`, `@radius-md@`, `@font-body@`…). Les 105 + 12 couleurs et les 24 rayons se réduisent à une **trentaine de jetons** (outil de migration `tools/tokenize-css.py` + relecture humaine). Le fichier `stylesheet.css` reste **commité et à jour** (une étape de `check.sh` le vérifie, comme la carte du code) : sans le moteur, l'extension marche exactement comme aujourd'hui.

### 4.4 Branchement dans le shell

`themeCustom.js` devient le **moteur d'exécution** : il lit le thème actif (`theme-active`), compile ou charge le cache, **décharge l'ancienne feuille et charge la nouvelle** (50–70 ms, à la demande), met à jour les objets vivants du verre et du mouvement (sans reconstruire), et applique la disposition. L'ancien mécanisme (`generated.css`, `user.css`) reste : `user.css` passe toujours en dernier. Les anciens réglages `theme-*` sont **migrés** dans un thème « Personnel » au premier lancement.

### 4.5 Éditeur, préréglages, partage

- **Préréglages livrés** (dans `extension/themes/`) : *Golden Gate* (l'actuel, référence), *Verre sombre*, *Clair mat*, *Plat minimal*, *Contraste élevé*, un ou deux plus audacieux.
- **Éditeur** : d'abord une page dans les préférences (palette, verre, formes, texte, mouvement, disposition) avec **aperçu en direct** sur le bureau (le changement de réglage recharge le style en direct) ; ensuite, un **panneau dans le shell** (comme le panneau Écrans) pour régler en regardant le vrai bureau, avec un **sélecteur d'élément** (cliquer sur un élément propose ses jetons).
- **Import / export** : un fichier `.json` (ou `.gnomac-theme`), glisser-déposer dans les préférences ; un thème exporté contient uniquement ce qu'il change.
- **Galerie** : un dossier `themes/` dans le dépôt GitHub, listé par un index ; l'extension télécharge à la demande (jamais en arrière-plan) un thème choisi par l'utilisateur.

### 4.6 Sécurité et robustesse

- **Données seulement** : pas de JavaScript, pas de `@import`, pas d'`url()` distante (les images éventuelles sont locales et limitées en taille), taille maximale du fichier, liste blanche de propriétés CSS pour les règles par composant.
- **Retour automatique** : un changement de **disposition** ou de contraste demande confirmation sous 15 secondes, sinon il est annulé (comme le changement d'écrans de GNOME).
- **Mode sans échec** : un raccourci et une commande Spotlight remettent le thème par défaut ; si la feuille compilée est refusée par le shell, le moteur revient seul au thème précédent et prévient.
- **Contraste** : l'éditeur avertit quand le texte devient illisible (rapport de contraste), et le réglage système « réduire la transparence » reste prioritaire.

### 4.7 Disposition (le plus coûteux)

Chaque option de structure demande de **retoucher le module concerné**, pas seulement du style : position du dock (bas, gauche, droite), style (flottant, collé, minimal), hauteur de la barre de menus, éléments visibles dans la barre, taille et densité du Launchpad, grille des widgets. C'est la dernière étape, option par option, en commençant par la position du dock.

### 4.8 Écran de connexion

Le thème est écrit pour la session. Pour l'écran de connexion (GDM), on **exporte un sous-ensemble** (palette, formes, texte) vers `/etc/gnomac/login.css` avec le mécanisme de synchronisation existant. Plymouth (démarrage) reste fixe.

## 5. Les étapes

Chaque étape se termine par `make check` et `make smoke` au vert, et s'arrête sur quelque chose d'utilisable. **Avancement** : l'**étape A** (voir 0 bis) couvre en gros les étapes 1, 3 et le cœur de la 4 ; les étapes 0 et 2 (captures de référence, CSS à jetons) deviennent des **améliorations de qualité** plutôt que des prérequis.

| # | Étape | Livrable | Critère de fin |
|---|---|---|---|
| **0** | **Filet de sécurité** | Un outil d'audit du CSS (`tools/css-audit.py`) et un **jeu de captures de référence** du thème actuel (shell de test, `GNOMAC_SMOKE_SHOT`) avec une comparaison d'images | on sait dire « rien n'a changé visuellement » par une mesure, pas à l'œil |
| **1** | **Le format et le moteur** | `docs/THEME-FORMAT.md`, un **schéma JSON** (utile aux IA pour écrire des thèmes), `lib/themeEngine.js` pur + `tools/test-theme-engine.mjs` | validation, défauts, jetons dérivés, hachage : tests verts ; aucun changement visible |
| **2** | **Tokeniser le CSS** | `stylesheet.tpl.css` + `tools/tokenize-css.py` ; `stylesheet.css` généré ; contrôle « à jour » dans `check.sh` | thème par défaut **identique** aux captures de l'étape 0 |
| **3** | **Le moteur dans le shell** | `themeCustom.js` charge le thème actif, recharge en direct ; verre et mouvement lus depuis des objets vivants ; migration des anciens `theme-*` | changer de thème en direct, sans reconstruire les modules ; coût mesuré ≤ ~100 ms ; idle inchangé (4 ms/s) |
| **4** | **Préréglages et sélecteur** | 5 à 8 thèmes livrés ; un sélecteur dans les préférences et dans la section Apparence du Centre de contrôle ; un test qui charge **chaque préréglage** et vérifie l'absence d'erreur | on bascule d'un thème à l'autre sans se déconnecter |
| **5** | **L'éditeur** | page « Thème » complète dans les préférences, avec aperçu en direct ; import / export ; vérificateur de contraste | créer, enregistrer et réimporter un thème sans toucher un fichier |
| **6** | **Retour automatique et mode sans échec** | confirmation 15 s, raccourci de réinitialisation, retour sur CSS refusé | impossible de se piéger avec un thème |
| **7** | **Disposition** | position du dock (bas/gauche/droite) puis style, hauteur de la barre de menus, éléments visibles | chaque option testée avec 1 et 2 écrans |
| **8** | **Le panneau dans le shell** | éditeur « Theme Studio » en direct sur le bureau, sélecteur d'élément | régler un élément en cliquant dessus |
| **9** | **Partage** | galerie dans le dépôt, téléchargement à la demande ; sous-ensemble pour GDM | installer un thème de la galerie en deux clics |

**Le noyau utile** : étapes 0 à 4 = « un vrai système de thèmes » (thème par défaut identique, thèmes livrés, bascule en direct). Les étapes 5 à 9 en font un outil complet.

## 6. Comment on vérifie (sans jugement à l'œil)

- **Moteur** (étape 1) : tests `node` (validation, bornes, dérivation, hachage, refus des entrées dangereuses).
- **Pas de régression** (étapes 2–3) : captures du shell de test, comparées image par image avec une tolérance, sur 1 et 2 écrans.
- **Chaque préréglage** (étape 4) : le test automatique active le thème, ouvre et ferme chaque panneau, coupe et remet chaque module, et échoue s'il reste une erreur dans le journal.
- **Coût** : le test mesure le temps de changement de thème et l'activité au repos (les chiffres de ce document servent de plafond).
- **Disposition** (étape 7) : captures et mesures de positions avec 1 et 2 écrans.

## 7. Risques et inconnues

| Risque | Pourquoi | Parade |
|---|---|---|
| Le CSS de St est limité (pas de variables, de `calc`, peu de dégradés) | certains styles ne s'expriment pas en jetons | le compilateur fait la substitution ; ce qu'il ne sait pas exprimer reste fixe, ou passe par le JS |
| Tokeniser 2 600 lignes sans changer l'allure | beaucoup de valeurs « presque » égales (0,14 / 0,16 / 0,18) | l'outil propose des regroupements, la **comparaison d'images** tranche ; on garde quelques jetons « d'exception » plutôt que d'écraser une nuance |
| Le verre en direct | aujourd'hui un changement `glass-*` reconstruit tout | les paramètres passent par un objet vivant lu à chaque dessin ; à valider sur la fluidité (le gestionnaire de qualité existe déjà) |
| La disposition (dock ailleurs qu'en bas) | `dock.js` est pensé pour le bas | étape à part, option par option, après le reste |
| Des thèmes partagés illisibles ou malveillants | thème = fichier d'un inconnu | données seulement, liste blanche, contrôle du contraste, retour automatique |
| Trop de réglages = produit confus | « large » ne veut pas dire « touffu » | trois niveaux (préréglage → éditeur simple → éditeur avancé / CSS), les options avancées repliées |

## 8. La suite, dans l'ordre que je recommande

Les décisions du propriétaire (section 0) fixent l'ampleur. Voici la suite, chaque ligne étant utilisable seule :

| # | Quoi | Pourquoi maintenant |
|---|---|---|
| **B** | **Thémer ce qui reste dans le shell** : matières des widgets, couleurs dessinées en code (démarrage, encoche, écran de connexion via la synchronisation GDM), le fond d'écran du thème (c'est ce qui fait le plus pour l'ambiance), icônes du dock, curseur | un thème qui ne change pas le fond d'écran ni l'encoche paraît inachevé |
| **C** | **Retour automatique et mode sans échec** : confirmation sous 15 s pour tout changement risqué, raccourci de réinitialisation | à faire avant d'ouvrir la disposition et le partage |
| **D** | **La disposition** : dock en bas, à gauche, à droite, puis placement libre ; barre de menus (hauteur, éléments) ; chaque option testée avec 1 et 2 écrans | `dock.js` est pensé pour le bas : option par option |
| **E** | **L'éditeur** : page « Thème » complète dans les préférences avec aperçu en direct ; création et export d'un thème ; vérificateur de contraste ; puis panneau dans le shell avec sélecteur d'élément | pour créer un thème sans écrire de JSON |
| **F** | **Galerie publique** : dossier `gallery/` dans le dépôt avec un index, téléchargement **à la demande** (jamais en arrière-plan), thème téléchargé = donnée validée comme les autres, aperçus | le format est déjà conçu pour ça (données seulement) |
| **G** | **Au-delà du shell** : applications GTK/libadwaita, terminal (profil cohérent avec le thème), icônes et curseur du système | « tout thémer » ; c'est un autre mécanisme, fragile, d'où l'ordre |
| **H** | **Modes** : un thème peut s'accompagner de réglages de comportement (ne pas déranger, dock caché…) : le « lock in » complet | un thème de concentration demande plus que l'allure |

Questions encore ouvertes :

1. **Fond d'écran d'un thème** : un thème pourra-t-il porter le sien (étape B) ?
2. **Mode « lock in »** : qu'attends-tu de plus que l'allure (notifications coupées, dock caché, minuteur de concentration…) ?
3. **Applications GTK et terminal** : faut-il les faire suivre le thème (étape G) avec quel terminal (Console, kitty, autre) ?

## 9. La suite immédiate

L'étape **B** (finir le shell) d'abord, puis **C** (le filet de sécurité) avant d'ouvrir la disposition **D** et la galerie **F**.
