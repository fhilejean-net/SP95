# Boucles de moteur

Toutes les prises automobiles sont des **enregistrements de voiture réelle**
publiés sur [Wikimedia Commons](https://commons.wikimedia.org) : licence
[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) pour les voitures de
série, [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) pour les
deux monoplaces d'ancienne Formule 1. Le kart et la moto gardent les boucles de
[vinish.dev](https://vinish.dev/free-sound-effects/car-engine-loops), sous
licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Chaque prise est une boucle longue de 3,0 à 4,4 s, recousue à partir de passages
à régime constant de l'enregistrement : recalés en hauteur par rééchantillonnage
selon le suivi de régime, ajustés sur une période d'allumage entière en
échantillons (la boucle se replie donc exactement sur la même phase), filtrés
pour écarter le hors-cycle (voix, portières, autres voitures), les trous
d'enveloppe et les claquements aigus, puis recollés par fondu de phase à timbre
assorti (forme de cycle et empreinte spectrale proches). Quand une prise manque
de matière directe propre, une prise entière d'un palier voisin est réaccordée.
La boucle est refermée sur un nombre entier de cycles et tournée pour que toutes
les prises d'une banque commencent sur la même phase du fondamental. Sa hauteur
réelle est mesurée : le jeu s'en sert d'ancrage pour la lire au régime demandé,
sans la transposer. Les fichiers sont réencodés en Ogg Vorbis mono 44,1 kHz.

Les sources parasites ont été écartées : la RS6 (qui portait une voix) ne sert
plus au V8 de la RS7, la prise R34 avec voix ne sert plus à la Supra ni à la
GTR, la Ford GT ne joue que la GT40, le birotor vient de la RX-7 et de la RX-8,
la CR-Z d'un K24 (S2000 et Accord, plus la Civic pour le ralenti) et la F1 d'un
V10 d'ancienne Formule 1 (Red Bull-Cosworth RB1 et Williams-Renault FW18).

Le niveau de chaque prise est égalisé sur sa **sonie mesurée** (LUFS, BS.1770)
après le passe-haut à 30 Hz de la lecture, pas sur son seul RMS : le ralenti
moto, très chargé en sous-grave, paraissait sinon 8 dB plus faible que la prise
sportive. `scripts/analyze-engine-audio.py` reproduit ces mesures, donne les
corrections appliquées et vérifie qu'aucun raccord de boucle ne produit de
transitoire aigu (numpy, scipy et soundfile requis).

## Voitures — Wikimedia Commons

### CC BY 3.0

| Banque | Voiture enregistrée | Auteur | Source |
| --- | --- | --- | --- |
| `v12` | Lamborghini Aventador SVJ ; Aventador SV ; Aventador | ePic eXhaust ; Erwin Lindsen ; Super Cars for you | [SVJ](https://commons.wikimedia.org/wiki/File:Lamborghini_Aventador_SVJ_-_engine_and_exhaust_sound_(YouTube_zqv9zLtHsUM).opus) ; [SV](https://commons.wikimedia.org/wiki/File:Lamborghini_Aventador_SV_-_engine_and_exhaust_sound_(YouTube_qll6WBfaXvM).opus) ; [Aventador](https://commons.wikimedia.org/wiki/File:Lamborghini_Aventador_-_engine_and_exhaust_sound_(YouTube_oMKxhIcSmZs).opus) |
| `flat6` | Porsche 911 GT3 RS | Supercars67 ; NEW CARS 2015 Official ; Automotion Media | [1](https://commons.wikimedia.org/wiki/File:Porsche_911_GT3_RS_-_engine_and_exhaust_sound_(YouTube_1t2wz1iLHJ4).opus) ; [2](https://commons.wikimedia.org/wiki/File:Porsche_911_GT3_RS_-_engine_and_exhaust_sound_(YouTube_hpwTF8TXcaA).opus) ; [3](https://commons.wikimedia.org/wiki/File:Porsche_911_GT3_RS_(991)_-_engine_and_exhaust_sound_(YouTube_otznJ2rBoks).opus) |
| `v8` | Audi RS7 | Mehmet AÇIKBAŞ (YouTube) | [RS7](https://commons.wikimedia.org/wiki/File:Audi_RS7_-_engine_and_exhaust_sound_(YouTube_yhPxJkpXjcc).opus) |
| `v8gt` | Ford GT40 (1965) | Italiansupercarvideo (YouTube) | [GT40](https://commons.wikimedia.org/wiki/File:Ford_GT40_(1965)_-_engine_and_exhaust_sound_(YouTube_CMkcU4WozHM).opus) |
| `i6` | Nissan Skyline GT-R R34 | Matteo Torrisi Officina Del Pilota (YouTube) | [R34](https://commons.wikimedia.org/wiki/File:Nissan_Skyline_GT-R_R34_-_engine_and_exhaust_sound_(YouTube_GWgYGT9IM4E).opus) |
| `rotary` | Mazda RX-7 ; Mazda RX-8 | Taz Ringer (YouTube) ; cz125cz125 (YouTube) | [RX-7](https://commons.wikimedia.org/wiki/File:Mazda_RX-7_-_engine_and_exhaust_sound_(YouTube_4z0y1H2REvE).opus) ; [RX-8](https://commons.wikimedia.org/wiki/File:Mazda_RX-8_-_engine_and_exhaust_sound_(YouTube_u-Lc2Nt3OR8).opus) |
| `i4civic` | Honda Civic Type R | Vigor (YouTube) | [Civic Type R](https://commons.wikimedia.org/wiki/File:Honda_Civic_Type_R_-_engine_and_exhaust_sound_(YouTube_qxhgUfPQ4Cc).opus) |
| `i4na` | Mazda MX-5 Miata ; Honda S2000 (F20C) | Ride in Japan (YouTube) ; Tyler Riddle | [MX-5](https://commons.wikimedia.org/wiki/File:Mazda_MX-5_Miata_-_engine_and_exhaust_sound_(YouTube_wKeTXxwpkS0).opus) ; [F20C](https://commons.wikimedia.org/wiki/File:2002-Honda-F20C.ogg) |
| `k24` | Honda S2000 (F20C) ; Honda Accord ; Honda Civic Type R (ralenti) | Tyler Riddle ; djindoe (YouTube) ; Vigor (YouTube) | [F20C](https://commons.wikimedia.org/wiki/File:2002-Honda-F20C.ogg) ; [Accord](https://commons.wikimedia.org/wiki/File:Honda_Accord_-_engine_and_exhaust_sound_(YouTube_rO67a1hqacY).opus) ; [Civic Type R](https://commons.wikimedia.org/wiki/File:Honda_Civic_Type_R_-_engine_and_exhaust_sound_(YouTube_qxhgUfPQ4Cc).opus) |

### CC BY-SA 3.0

| Banque | Voiture enregistrée | Auteur | Source |
| --- | --- | --- | --- |
| `v10` | Red Bull-Cosworth RB1 (2005) ; Williams-Renault FW18 (1996) | Edvvc | [RB1](https://commons.wikimedia.org/wiki/File:Red_Bull-Cosworth_RB1_(2005).ogg) ; [FW18](https://commons.wikimedia.org/wiki/File:Williams-Renault_FW18_(1996).ogg) |

Les boucles `v12` et `flat6` viennent des packs « recorded » du projet
[supercar-engine-sound](https://github.com/justinagaudelli-eng/supercar-engine-sound)
(licence MIT pour le code, enregistrements CC BY 3.0 ci-dessus), qui les avait
déjà découpées à régime constant ; elles ont été réencodées ici.

## Kart et moto — vinish.dev

Trois boucles de la bibliothèque **Car Engine Loops** de
[vinish.dev](https://vinish.dev/free-sound-effects/car-engine-loops), licence
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) :

- `kart_engine_loop.ogg` — « Kart Engine - Two-Stroke (loop) »
- `motorbike_idle_loop.ogg` — « Motorbike - V-Twin Idle (loop) »
- `motorbike_rev_loop.ogg` — « Motorbike - Sport Bike Revs (loop) »

## Crédits

> Engine recordings from Wikimedia Commons, CC BY 3.0: Lamborghini Aventador
> SVJ by ePic eXhaust, Erwin Lindsen and Super Cars for you; Porsche 911 GT3 RS
> by Supercars67, NEW CARS 2015 Official and Automotion Media; Audi RS7 by
> Mehmet AÇIKBAŞ; Ford GT40 (1965) by Italiansupercarvideo; Nissan Skyline GT-R
> R34 by Matteo Torrisi Officina Del Pilota; Mazda RX-7 by Taz Ringer; Mazda
> RX-8 by cz125cz125; Honda Civic Type R by Vigor; Mazda MX-5 by Ride in Japan;
> Honda S2000 F20C by Tyler Riddle; Honda Accord by djindoe.
>
> Formula One V10 recordings from Wikimedia Commons, CC BY-SA 3.0: Red
> Bull-Cosworth RB1 (2005) and Williams-Renault FW18 (1996) by Edvvc.
>
> Excerpts cut at constant rpm, dechirped, looped, phase-aligned and
> level-matched; their measured pitch sets the playback rate.
>
> Kart and motorbike loops by vinish.dev
> (https://vinish.dev/free-sound-effects), CC BY 4.0.
