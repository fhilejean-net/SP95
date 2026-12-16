# Boucles de moteur

Toutes les prises automobiles sont des **enregistrements de voiture réelle**
publiés sur [Wikimedia Commons](https://commons.wikimedia.org) sous licence
[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Le kart et la moto
gardent les boucles de [vinish.dev](https://vinish.dev/free-sound-effects/car-engine-loops),
sous licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Chaque prise a été découpée à régime constant, bouclée sur un nombre entier de
cycles, fondue sur son raccord puis tournée pour que toutes les prises d'une
banque commencent sur la même phase du fondamental. Sa hauteur réelle est
mesurée : le jeu s'en sert d'ancrage pour la lire au régime demandé, sans la
transposer. Les fichiers sont réencodés en Ogg Vorbis mono 44,1 kHz.

Cinq prises contenaient un silence de 15 à 90 ms : le moteur se coupait une
fois par boucle, et l'oreille retenait la boucle. `scripts/repair-engine-loops.py`
comble ces trous avec un passage du même enregistrement, décalé d'un nombre
entier de cycles d'allumage pour garder la phase, puis fondu sur 12 ms.

Une prise trop courte a été écartée : la RX-7 à 6 000 tr/min (0,14 s, un motif
de 7 Hz qui s'entend comme une boucle). À ce régime, les prises de 5 000 et
7 000 se recouvrent et n'ont pas la même durée de boucle. Le ralenti de la Civic
(0,16 s) est gardé, faute de prise plus proche : c'est le fondu lent du moteur,
côté code, qui l'empêche de tomber toujours au même moment.

Seize prises contenaient aussi autre chose que le moteur : une voix derrière la
caméra, une portière, une autre voiture. Ces passages ne sont pas synchrones du
cycle d'allumage, donc ils restent entiers dans le résidu du signal et
s'entendent une fois par boucle — c'est la voix qu'on entendait dans le V8 bas
régime. `scripts/remove-foreign-sound.py` mesure ce résidu dans la bande
400-3 500 Hz, trame par trame, et remplace les passages trop forts par un
passage continu de la même prise, décalé d'un nombre entier de cycles, avec la
dynamique du passage remplacé et un fondu de trois tours. Un donneur qui
dépasse le pic aigu de la prise de plus de 10 % ou qui creuse un trou est
écarté. Le fichier n'est réécrit que si la mesure du fichier encodé montre
moins de résidu sans que le pic aigu monte, et une seconde exécution ne change
plus rien. Quand aucun donneur ne passe sans claquer, la prise est coupée sur sa
partie propre, en cycles entiers, avec un raccord de boucle fondu : le V12
7 000 passe de 0,91 à 0,80 s et le V8 6 000 de 0,54 à 0,41 s. Les deux prises V8
basses (900 et 2 000), qui portent le ralenti de la GT40, gardent leur longueur
et ne gardent plus la voix.

Le niveau de chaque prise est égalisé sur sa **sonie mesurée** (LUFS, BS.1770)
après le passe-haut à 30 Hz de la lecture, pas sur son seul RMS : le ralenti
moto, très chargé en sous-grave, paraissait sinon 8 dB plus faible que la prise
sportive. `scripts/analyze-engine-audio.py` reproduit ces mesures, donne les
corrections appliquées et vérifie qu'aucun raccord de boucle ne produit de
transitoire aigu (numpy, scipy et soundfile requis).

## Voitures — Wikimedia Commons, CC BY 3.0

| Banque | Voiture enregistrée | Auteur | Source |
| --- | --- | --- | --- |
| `v12` | Lamborghini Aventador SVJ | ePic eXhaust ; Erwin Lindsen ; Super Cars for you | [SVJ](https://commons.wikimedia.org/wiki/File:Lamborghini_Aventador_SVJ_-_engine_and_exhaust_sound_(YouTube_zqv9zLtHsUM).opus) ; [SV](https://commons.wikimedia.org/wiki/File:Lamborghini_Aventador_SV_-_engine_and_exhaust_sound_(YouTube_qll6WBfaXvM).opus) ; [Aventador](https://commons.wikimedia.org/wiki/File:Lamborghini_Aventador_-_engine_and_exhaust_sound_(YouTube_oMKxhIcSmZs).opus) |
| `flat6` | Porsche 911 GT3 RS | Supercars67 ; NEW CARS 2015 Official ; Automotion Media | [1](https://commons.wikimedia.org/wiki/File:Porsche_911_GT3_RS_-_engine_and_exhaust_sound_(YouTube_1t2wz1iLHJ4).opus) ; [2](https://commons.wikimedia.org/wiki/File:Porsche_911_GT3_RS_-_engine_and_exhaust_sound_(YouTube_hpwTF8TXcaA).opus) ; [3](https://commons.wikimedia.org/wiki/File:Porsche_911_GT3_RS_(991)_-_engine_and_exhaust_sound_(YouTube_otznJ2rBoks).opus) |
| `v8` | Audi RS6 avec échappement MTM | Hi_5 (YouTube) | [RS6 MTM](https://commons.wikimedia.org/wiki/File:Audi_Rs6_with_MTM_exhaust_-_engine_and_exhaust_sound_(YouTube_r7XhE-i6kuw).opus) |
| `i6` | Nissan Skyline GT-R R34 | Matteo Torrisi Officina Del Pilota (YouTube) | [R34](https://commons.wikimedia.org/wiki/File:Nissan_Skyline_GT-R_R34_-_engine_and_exhaust_sound_(YouTube_GWgYGT9IM4E).opus) |
| `rotary` | Mazda RX-7 | Taz Ringer (YouTube) | [RX-7](https://commons.wikimedia.org/wiki/File:Mazda_RX-7_-_engine_and_exhaust_sound_(YouTube_4z0y1H2REvE).opus) |
| `i4civic` | Honda Civic Type R | Vigor (YouTube) | [Civic Type R](https://commons.wikimedia.org/wiki/File:Honda_Civic_Type_R_-_engine_and_exhaust_sound_(YouTube_qxhgUfPQ4Cc).opus) |
| `i4na` | Mazda MX-5 Miata ; Honda S2000 (F20C) | Ride in Japan (YouTube) ; Tyler Riddle | [MX-5](https://commons.wikimedia.org/wiki/File:Mazda_MX-5_Miata_-_engine_and_exhaust_sound_(YouTube_wKeTXxwpkS0).opus) ; [F20C](https://commons.wikimedia.org/wiki/File:2002-Honda-F20C.ogg) |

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
> by Supercars67, NEW CARS 2015 Official and Automotion Media; Audi RS6 MTM by
> Hi_5; Nissan Skyline GT-R R34 by Matteo Torrisi Officina Del Pilota; Mazda
> RX-7 by Taz Ringer; Honda Civic Type R by Vigor; Mazda MX-5 by Ride in Japan;
> Honda S2000 F20C by Tyler Riddle. Excerpts cut at constant rpm, looped,
> phase-aligned and level-matched; their measured pitch sets the playback rate.
>
> Kart and motorbike loops by vinish.dev
> (https://vinish.dev/free-sound-effects), CC BY 4.0.
