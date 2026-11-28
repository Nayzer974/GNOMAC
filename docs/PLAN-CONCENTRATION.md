# Plan : modes de concentration (point 14)

Un mode de concentration change plusieurs choses d'un coup, et les remet comme elles étaient à la fin. Rien n'est inventé : chaque effet est un réglage réel de GNOME ou de GNOMAC.

## Les modes (choix par défaut, changeables dans `lib/focusSpec.js`)
| Mode | Bannières de notification | Widgets du bureau | Pastilles du dock | Lumière nocturne |
|---|---|---|---|---|
| OFF | comme avant | comme avant | comme avant | comme avant |
| TRAVAIL | coupées (`show-banners` faux) | cachés (`enable-widgets` faux) | cachées (`dock-badges` faux) | inchangée |
| NUIT | coupées | cachés | cachées | allumée (`night-light-enabled`) |

Pas de changement de thème : un thème qui change tout seul à l'heure serait une surprise, pas une aide (à reprendre si tu en veux un).

## Règles
- **Rendre ce qui était à toi** : en entrant dans un mode, les valeurs d'avant sont notées (`focus-previous`, une note de GNOMAC, jamais exportée). En sortant, chaque réglage revient à sa valeur d'avant, **sauf si tu l'as changé entre-temps** (on ne défait pas ton choix).
- **Planning** (facultatif, `focus-schedule`) : une plage d'heures pleines par mode (défaut TRAVAIL 9 h à 18 h, NUIT 22 h à 7 h, qui passe minuit). NUIT l'emporte sur TRAVAIL si elles se recouvrent. Contrôle toutes les 60 s, jamais plus vite.
- **Choix à la main** : `Super+Ctrl+F` passe OFF → TRAVAIL → NUIT → OFF ; le menu des préférences aussi. Un choix à la main reste jusqu'à la prochaine plage du planning (il n'est pas défait à la minute suivante).
- **Au démarrage** : rien à ré-appliquer, les réglages d'un mode sont des réglages comme les autres et ils restent. Le mode appliqué (`focus-previous`) et le mode voulu (`focus-mode`) sont recoupés à chaque démarrage et à chaque reconstruction.
- **Réglages en heures pleines** (pas de minutes) : un planning à l'heure près suffit au bureau et reste lisible dans les préférences.
- Un réglage qui n'existe pas sur la machine (lumière nocturne sans le service de couleur) est ignoré et dit INDISPONIBLE, jamais deviné.

## Preuves attendues
Test pur (`tools/test-focus-spec.mjs`) : plages (passant minuit, recouvrement), plan d'entrée et de sortie, valeurs changées entre-temps. Sonde `tools/probes/focus.js` : entrer, sortir, le réglage changé entre-temps laissé, le planning (heure simulée), le raccourci, rien de laissé en sortant.
