# Boucles de moteur

Toutes les prises automobiles sont des **enregistrements de voiture réelle**
publiés sur [Wikimedia Commons](https://commons.wikimedia.org) : licence
[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) pour les voitures de
série, [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) pour la
monoplace d'ancienne Formule 1. Le kart et la moto gardent les boucles de
[vinish.dev](https://vinish.dev/free-sound-effects/car-engine-loops), sous
licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Chaque prise est une boucle de 2,3 à 4,4 s, découpée dans un passage à régime
constant de l'enregistrement puis calée en hauteur par rééchantillonnage. Le
mastering applique un passe-haut à 50 Hz, égalise le bas et le haut du spectre
autour du médium (cible `lo = mid − 2,5 dB`, `hi = mid − 7,5 dB`), relève le
bas-médium autour de 650 Hz si la bande téléphone 400–4 000 Hz s'effondre, puis
normalise le RMS et limite les crêtes. La boucle est refermée par **repli
continu** : la fin du fichier est remplacée par un fondu enchaîné de 160 ms entre
le début et un point de coupe situé plus loin dans la prise, ce qui supprime le
claquement de raccord sans imposer un nombre entier de cycles. Enfin chaque
prise est tournée pour que le fondamental d'allumage démarre à phase zéro. Sa
hauteur réelle est mesurée après encodage : le jeu s'en sert d'ancrage pour la
lire au régime demandé, sans la transposer. Les fichiers sont encodés en
**MP3 mono 44,1 kHz**, format décodable par tous les navigateurs, iOS compris.

Les sources parasites ont été écartées : la RS6 (qui portait une voix) ne sert
pas au V8, la prise R34 avec voix ne sert pas à la Supra ni à la R34, la Ford
GT ne joue que la GT40, la Civic Tomei et la S2000 remplacent les anciennes
prises sourdes du quatre-cylindres, le birotor vient de la RX-7 (et de la RX-8
pour les anciens paliers), la CR-Z d'un K24 (S2000, Accord, Civic) et la F1
d'une Red Bull-Cosworth STR1 2006 (David Coulthard à Goodwood).

Le niveau de chaque prise est égalisé sur sa **sonie mesurée** (LUFS, BS.1770)
après le passe-haut à 30 Hz de la lecture, pas sur son seul RMS : le ralenti
moto, très chargé en sous-grave, paraissait sinon 8 dB plus faible que la prise
sportive. `scripts/analyze-engine-audio.py` reproduit ces mesures, donne les
corrections appliquées et vérifie qu'aucun raccord de boucle ne produit de
transitoire aigu (numpy, scipy et soundfile requis). La Civic 2 000 reçoit
+0,6 dB de marge au-dessus de la mesure pour rester audible sur le
haut-parleur d'un téléphone.

Un contrôle automatique avant livraison (`tests/audioDelivery.test.ts` et
`scripts/verify-engine-delivery.py`, lancé par `npm test` ou
`npm run audio:verify`) vérifie le format MP3 téléphone (MPEG-1 Layer III mono
44,1 kHz, trames complètes), l'absence de claquement ou de trou au raccord de
chaque boucle, puis simule pour chaque voiture une montée en régime de 1 000 à
8 000 tr/min : la fondamentale d'allumage mesurée par peigne harmonique doit
monter sans erreur médiane de plus de 8 %, sans chute de plus de 22 % et sans
saut d'octave.

Pour écouter les prises et le simulateur de régime :
[`audio-preview.html`](../../audio-preview.html) (servi à `/audio-preview.html`,
ou `/SP95/audio-preview.html` sur GitHub Pages).

## Voitures — Wikimedia Commons

### CC BY 3.0

| Banque | Voiture enregistrée | Auteur | Source |
| --- | --- | --- | --- |
| `v12` | Lamborghini Aventador SVJ ; Aventador SV ; Aventador | ePic eXhaust ; Erwin Lindsen ; Super Cars for you | [SVJ](https://commons.wikimedia.org/wiki/File:Lamborghini_Aventador_SVJ_-_engine_and_exhaust_sound_(YouTube_zqv9zLtHsUM).opus) ; [SV](https://commons.wikimedia.org/wiki/File:Lamborghini_Aventador_SV_-_engine_and_exhaust_sound_(YouTube_qll6WBfaXvM).opus) ; [Aventador](https://commons.wikimedia.org/wiki/File:Lamborghini_Aventador_-_engine_and_exhaust_sound_(YouTube_oMKxhIcSmZs).opus) |
| `flat6` | Porsche 911 GT3 RS | Supercars67 ; NEW CARS 2015 Official ; Automotion Media | [1](https://commons.wikimedia.org/wiki/File:Porsche_911_GT3_RS_-_engine_and_exhaust_sound_(YouTube_1t2wz1iLHJ4).opus) ; [2](https://commons.wikimedia.org/wiki/File:Porsche_911_GT3_RS_-_engine_and_exhaust_sound_(YouTube_hpwTF8TXcaA).opus) ; [3](https://commons.wikimedia.org/wiki/File:Porsche_911_GT3_RS_(991)_-_engine_and_exhaust_sound_(YouTube_otznJ2rBoks).opus) |
| `v8` | BMW M5 Competition avec échappement Fi Exhaust ; Ford GT40 (ralenti) | FiExhaust (YouTube) ; Italiansupercarvideo (YouTube) | [M5 Competition](https://commons.wikimedia.org/wiki/File:BMW_M5_Competition_with_Fi_Exhaust_-_engine_and_exhaust_sound_(YouTube_KrTDWpk8WDc).opus) ; [GT40](https://commons.wikimedia.org/wiki/File:Ford_GT40_(1965)_-_engine_and_exhaust_sound_(YouTube_CMkcU4WozHM).opus) |
| `v8gt` | Ford GT40 (1965) | Italiansupercarvideo (YouTube) | [GT40](https://commons.wikimedia.org/wiki/File:Ford_GT40_(1965)_-_engine_and_exhaust_sound_(YouTube_CMkcU4WozHM).opus) |
| `i6` | Nissan Skyline GT-R R34 | Matteo Torrisi Officina Del Pilota (YouTube) | [R34](https://commons.wikimedia.org/wiki/File:Nissan_Skyline_GT-R_R34_-_engine_and_exhaust_sound_(YouTube_GWgYGT9IM4E).opus) |
| `rotary` | Mazda RX-7 ; Mazda RX-8 | Taz Ringer (YouTube) ; cz125cz125 (YouTube) | [RX-7](https://commons.wikimedia.org/wiki/File:Mazda_RX-7_-_engine_and_exhaust_sound_(YouTube_4z0y1H2REvE).opus) ; [RX-8](https://commons.wikimedia.org/wiki/File:Mazda_RX-8_-_engine_and_exhaust_sound_(YouTube_u-Lc2Nt3OR8).opus) |
| `i4civic` | Honda Civic Type R FL5 avec échappement Tomei ; Honda S2000 | Wishlist Project (YouTube) ; Y Racing (YouTube) | [Civic Tomei](https://commons.wikimedia.org/wiki/File:Honda_Civic_Type_R_FL5_with_Tomei_exhaust_-_engine_and_exhaust_sound_(YouTube_c_Hkf8Z6LYM).opus) ; [S2000](https://commons.wikimedia.org/wiki/File:Honda_S2000_-_engine_and_exhaust_sound_(YouTube_aTd8viYxxnU).opus) |
| `i4na` | Honda S2000 ; Mazda MX-5 Miata ; Honda S2000 (F20C) | Y Racing (YouTube) ; Ride in Japan (YouTube) ; Tyler Riddle | [S2000](https://commons.wikimedia.org/wiki/File:Honda_S2000_-_engine_and_exhaust_sound_(YouTube_aTd8viYxxnU).opus) ; [MX-5](https://commons.wikimedia.org/wiki/File:Mazda_MX-5_Miata_-_engine_and_exhaust_sound_(YouTube_wKeTXxwpkS0).opus) ; [F20C](https://commons.wikimedia.org/wiki/File:2002-Honda-F20C.ogg) |
| `k24` | Honda Civic Type R FL5 avec échappement Tomei ; Honda S2000 ; Honda S2000 (F20C) ; Honda Accord ; Honda Civic Type R (ralenti) | Wishlist Project (YouTube) ; Y Racing (YouTube) ; Tyler Riddle ; djindoe (YouTube) ; Vigor (YouTube) | [Civic Tomei](https://commons.wikimedia.org/wiki/File:Honda_Civic_Type_R_FL5_with_Tomei_exhaust_-_engine_and_exhaust_sound_(YouTube_c_Hkf8Z6LYM).opus) ; [S2000](https://commons.wikimedia.org/wiki/File:Honda_S2000_-_engine_and_exhaust_sound_(YouTube_aTd8viYxxnU).opus) ; [F20C](https://commons.wikimedia.org/wiki/File:2002-Honda-F20C.ogg) ; [Accord](https://commons.wikimedia.org/wiki/File:Honda_Accord_-_engine_and_exhaust_sound_(YouTube_rO67a1hqacY).opus) ; [Civic Type R](https://commons.wikimedia.org/wiki/File:Honda_Civic_Type_R_-_engine_and_exhaust_sound_(YouTube_qxhgUfPQ4Cc).opus) |

### CC BY-SA 3.0

| Banque | Voiture enregistrée | Auteur | Source |
| --- | --- | --- | --- |
| `v10` | Red Bull-Cosworth STR1 (2006), David Coulthard à Goodwood | Edvvc | [STR1](https://commons.wikimedia.org/wiki/File:Red-Bull-Cosworth-STR1-2006-David-Coulthard.ogg) |

Les anciens paliers conservés de `flat6`, `v8gt`, `i6`, `rotary`, `i4na`, `k24`
et `v12` viennent des packs « recorded » du projet
[supercar-engine-sound](https://github.com/justinagaudelli-eng/supercar-engine-sound)
(licence MIT pour le code, enregistrements CC BY 3.0 ci-dessus) et des
enregistrements listés ci-dessus ; ils ont été réencodés ici.

## Kart et moto — vinish.dev

Trois boucles de la bibliothèque **Car Engine Loops** de
[vinish.dev](https://vinish.dev/free-sound-effects/car-engine-loops), licence
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) :

- `kart_engine_loop.mp3` — « Kart Engine - Two-Stroke (loop) »
- `motorbike_idle_loop.mp3` — « Motorbike - V-Twin Idle (loop) »
- `motorbike_rev_loop.mp3` — « Motorbike - Sport Bike Revs (loop) »

## Crédits

> Engine recordings from Wikimedia Commons, CC BY 3.0: Lamborghini Aventador
> SVJ by ePic eXhaust, Lamborghini Aventador SV by Erwin Lindsen, Lamborghini
> Aventador by Super Cars for you; Porsche 911 GT3 RS by Supercars67, NEW CARS
> 2015 Official and Automotion Media; BMW M5 Competition with Fi Exhaust by
> FiExhaust, Ford GT40 (1965) by Italiansupercarvideo, Nissan Skyline GT-R R34
> by Matteo Torrisi Officina Del Pilota; Mazda RX-7 by Taz Ringer, Mazda RX-8
> by cz125cz125; Honda Civic Type R FL5 with Tomei exhaust by Wishlist Project,
> Honda S2000 by Y Racing, Honda S2000 F20C by Tyler Riddle, Mazda MX-5 by Ride
> in Japan, Honda Accord by djindoe, Honda Civic Type R by Vigor.
>
> Formula One V10 recording from Wikimedia Commons, CC BY-SA 3.0: Red
> Bull-Cosworth STR1 (2006), David Coulthard at the Goodwood Festival of Speed
> 2009, by Edvvc.
>
> Excerpts cut at constant rpm, resampled, looped by continuous fold,
> phase-aligned and loudness-matched; their measured pitch sets the playback
> rate. Encoded as mono 44.1 kHz MP3.
>
> Kart and motorbike loops by vinish.dev
> (https://vinish.dev/free-sound-effects), CC BY 4.0.
