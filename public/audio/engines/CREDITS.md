# Boucles de moteur

Toutes les prises automobiles sont des **enregistrements de voiture réelle**
publiés sur [Wikimedia Commons](https://commons.wikimedia.org) sous licence
[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), ou des boucles des
packs « recorded » de [supercar-engine-sound](https://github.com/justinagaudelli-eng/supercar-engine-sound),
eux-mêmes dérivés d'enregistrements Commons CC BY 3.0 (crédités ci-dessous).
Le kart et la moto gardent les boucles de
[vinish.dev](https://vinish.dev/free-sound-effects/car-engine-loops), sous
licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Chaque prise est découpée dans un passage à régime constant, recalée en hauteur
par déchirpement sur une piste de fondamentale par pics harmoniques, rallongée
si besoin par WSOLA ou par répétition raccordée en nombre entier de périodes,
puis bouclée par **repli continu** : la fin du fichier est remplacée par un
fondu enchaîné entre le début et la suite de la prise, ce qui supprime le
claquement de raccord sans imposer une simple coupure. Un passe-haut doux à
22 Hz retire le sous-grave inutile ; le RMS est normalisé et les crêtes sont
limitées. Enfin chaque prise est tournée pour que le fondamental d'allumage
démarre à phase zéro. Sa hauteur réelle est mesurée après encodage : le jeu
s'en sert d'ancrage pour la lire au régime demandé. Les fichiers sont encodés
en **MP3 mono 44,1 kHz**, format décodable par tous les navigateurs, iOS compris.

Chaque banque repose sur une seule voiture ou un seul modèle, pour que le
timbre ne change pas brutalement d'un palier à l'autre :

- `v12` : Lamborghini Aventador SVJ (pack `svj`, paliers 950 à 8 000 tr/min).
- `flat6` : Porsche 911 GT3 RS (pack `gt3rs` pour 2 000 et 5 000–8 000 ; deux
  prises de la même 911 GT3 RS 991 pour 3 000 et 4 000).
- `v8` : McLaren 765LT (pack `765lt` pour les six paliers).
- `v8gt` : Ford GT40 (1965), enregistrement unique.
- `i6` : Nissan Skyline GT-R R34, enregistrement unique.
- `rotary` : Mazda RX-7, enregistrement unique.
- `i4civic` : Honda S2000 (3 000–6 000 tr/min) et ralenti Mazda MX-5 (800 et
  2 000 tr/min).
- `i4na` : Mazda MX-5, enregistrement unique (le 8 000 est étiré depuis le
  palier 5 775 mesuré).
- `k24` : Honda F20C (2 000–6 000 tr/min) et ralenti Mazda MX-5 (800 tr/min).
- `v10` : Lamborghini Huracán Performante (prises Fi Exhaust pour 2 500–4 000,
  pack `sto` pour 5 000–9 000). L'enregistrement Red Bull-Cosworth STR1 2006
  est écarté : presque silencieux hors d'un unique passage à 8 200 tr/min, il
  ne pouvait pas fournir huit paliers stables.

Les prises dont la fondamentale suivie ne correspondait pas à une série
harmonique cohérente (verrouillage sur un sous-harmonique ou sur une
harmonique, sources sourdes ou bruitées) ont été écartées.

Le niveau de chaque prise est égalisé sur sa **sonie mesurée** (LUFS, BS.1770)
après le passe-haut à 30 Hz de la lecture, pas sur son seul RMS : le ralenti
moto, très chargé en sous-grave, paraissait sinon 8 dB plus faible que la prise
sportive. `scripts/analyze-engine-audio.py` reproduit ces mesures, donne les
corrections appliquées et vérifie qu'aucun raccord de boucle ne produit de
transitoire aigu (numpy, scipy et soundfile requis). La Civic 2 000 reçoit
+0,6 dB de marge au-dessus de la mesure pour rester audible sur le
haut-parleur d'un téléphone.

À la lecture, la chaîne des prises (jeu et simulateur de l'aperçu) relève les
graves (+3,5 dB sous 110 Hz), adoucit la zone nasale (−2,5 dB vers 2 800 Hz)
et passe dans une saturation douce dont la drive monte avec la charge et le
régime ; la respiration lente, le glissement du fondu et la micro-variation de
hauteur utilisent chacun trois sinusoïdes de périodes non multiples pour que le
bouclage des prises de 2,5 s ne s'entende pas.

Un contrôle automatique avant livraison (`tests/audioDelivery.test.ts` et
`scripts/verify-engine-delivery.py`, lancé par `npm test` ou
`npm run audio:verify`) vérifie le format MP3 téléphone (MPEG-1 Layer III mono
44,1 kHz, trames complètes), l'absence de claquement ou de trou au raccord de
chaque boucle, la stabilité de chaque prise à son régime constant (dérive,
plage, bords, continuité du niveau et confiance de la piste de fondamentale),
le maintien simulé à 3 000 tr/min, puis simule pour chaque voiture une montée
en régime de 1 000 à 8 000 tr/min : la fondamentale d'allumage doit monter sans
erreur médiane de plus de 8 %, sans chute de plus de 22 % et sans saut
d'octave. Un test de lecture en navigateur mobile (Chromium émulé en iPhone)
décode et joue réellement les MP3. Un auto-test vérifie qu'une prise instable
est bien refusée.

Pour écouter les prises et le simulateur de régime :
[`audio-preview.html`](../../audio-preview.html) (servi à `/audio-preview.html`,
ou `/SP95/audio-preview.html` sur GitHub Pages).

## Voitures — Wikimedia Commons

### CC BY 3.0

| Banque | Voiture enregistrée | Auteur | Source |
| --- | --- | --- | --- |
| `v12` | Lamborghini Aventador SVJ ; Aventador SV ; Aventador | ePic eXhaust ; Erwin Lindsen ; Super Cars for you | [SVJ](https://commons.wikimedia.org/wiki/File:Lamborghini_Aventador_SVJ_-_engine_and_exhaust_sound_(YouTube_zqv9zLtHsUM).opus) ; [SV](https://commons.wikimedia.org/wiki/File:Lamborghini_Aventador_SV_-_engine_and_exhaust_sound_(YouTube_qll6WBfaXvM).opus) ; [Aventador](https://commons.wikimedia.org/wiki/File:Lamborghini_Aventador_-_engine_and_exhaust_sound_(YouTube_oMKxhIcSmZs).opus) |
| `flat6` | Porsche 911 GT3 RS ; 911 GT3 RS (991) | Supercars67 ; NEW CARS 2015 Official ; Automotion Media | [1](https://commons.wikimedia.org/wiki/File:Porsche_911_GT3_RS_-_engine_and_exhaust_sound_(YouTube_1t2wz1iLHJ4).opus) ; [2](https://commons.wikimedia.org/wiki/File:Porsche_911_GT3_RS_-_engine_and_exhaust_sound_(YouTube_hpwTF8TXcaA).opus) ; [3](https://commons.wikimedia.org/wiki/File:Porsche_911_GT3_RS_(991)_-_engine_and_exhaust_sound_(YouTube_otznJ2rBoks).opus) |
| `v8` | McLaren 765LT ; McLaren 600LT Fi Exhaust ; McLaren 720S Novitec | Hungarian Supercar Spotters ; FiExhaust ; Supercars67 | [765LT](https://commons.wikimedia.org/wiki/File:McLaren_765LT_-_engine_and_exhaust_sound_(YouTube_5oSRv66QFW0).opus) ; [600LT](https://commons.wikimedia.org/wiki/File:McLaren_600LT_with_Fi_Exhaust_system_-_engine_and_exhaust_sound_(YouTube_RXj9PUkF0gk).opus) ; [720S](https://commons.wikimedia.org/wiki/File:McLaren_720S_with_Novitec_exhaust_-_engine_and_exhaust_sound_(YouTube_XfgP-gX7KNg).opus) |
| `v8gt` | Ford GT40 (1965) | Italiansupercarvideo (YouTube) | [GT40](https://commons.wikimedia.org/wiki/File:Ford_GT40_(1965)_-_engine_and_exhaust_sound_(YouTube_CMkcU4WozHM).opus) |
| `i6` | Nissan Skyline GT-R R34 | Matteo Torrisi Officina Del Pilota (YouTube) | [R34](https://commons.wikimedia.org/wiki/File:Nissan_Skyline_GT-R_R34_-_engine_and_exhaust_sound_(YouTube_GWgYGT9IM4E).opus) |
| `rotary` | Mazda RX-7 | Taz Ringer (YouTube) | [RX-7](https://commons.wikimedia.org/wiki/File:Mazda_RX-7_-_engine_and_exhaust_sound_(YouTube_4z0y1H2REvE).opus) |
| `i4civic` | Honda S2000 ; Mazda MX-5 Miata | Y Racing (YouTube) ; Ride in Japan (YouTube) | [S2000](https://commons.wikimedia.org/wiki/File:Honda_S2000_-_engine_and_exhaust_sound_(YouTube_aTd8viYxxnU).opus) ; [MX-5](https://commons.wikimedia.org/wiki/File:Mazda_MX-5_Miata_-_engine_and_exhaust_sound_(YouTube_wKeTXxwpkS0).opus) |
| `i4na` | Mazda MX-5 Miata | Ride in Japan (YouTube) | [MX-5](https://commons.wikimedia.org/wiki/File:Mazda_MX-5_Miata_-_engine_and_exhaust_sound_(YouTube_wKeTXxwpkS0).opus) |
| `k24` | Honda S2000 (F20C) ; Mazda MX-5 Miata (ralenti) | Tyler Riddle ; Ride in Japan (YouTube) | [F20C](https://commons.wikimedia.org/wiki/File:2002-Honda-F20C.ogg) ; [MX-5](https://commons.wikimedia.org/wiki/File:Mazda_MX-5_Miata_-_engine_and_exhaust_sound_(YouTube_wKeTXxwpkS0).opus) |
| `v10` | Lamborghini Huracán Performante ; Huracán Performante Fi Exhaust | NewsTechCars (YouTube) ; FiExhaust (YouTube) | [NewsTechCars](https://commons.wikimedia.org/wiki/File:Lamborghini_Huracan_Performante_-_engine_and_exhaust_sound_(YouTube_QsDJ3Y7k4qg).opus) ; [Fi Exhaust p4F3](https://commons.wikimedia.org/wiki/File:Lamborghini_Hurac%C3%A1n_Performante_with_Fi_Exhaust_system_-_engine_and_exhaust_sound_(YouTube_p4F3h9Q5Lpo).opus) ; [Fi Exhaust mgrA](https://commons.wikimedia.org/wiki/File:Lamborghini_Huracan_Performante_-_engine_and_exhaust_sound_(YouTube_mgrAYKhz5gM).opus) |

Les packs `svj`, `gt3rs`, `765lt` et `sto` viennent du projet
[supercar-engine-sound](https://github.com/justinagaudelli-eng/supercar-engine-sound)
(licence MIT pour le code ; boucles dérivées des enregistrements CC BY 3.0
ci-dessus, aplaties en hauteur, bouclées et égalisées en niveau) ; elles ont
été réencodées ici.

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
> 2015 Official and Automotion Media; McLaren 765LT by Hungarian Supercar
> Spotters, McLaren 600LT with Fi Exhaust by FiExhaust, McLaren 720S with
> Novitec exhaust by Supercars67; Ford GT40 (1965) by Italiansupercarvideo;
> Nissan Skyline GT-R R34 by Matteo Torrisi Officina Del Pilota; Mazda RX-7 by
> Taz Ringer; Honda S2000 by Y Racing, Honda S2000 F20C by Tyler Riddle, Mazda
> MX-5 by Ride in Japan; Lamborghini Huracan Performante by NewsTechCars,
> Lamborghini Huracán Performante with Fi Exhaust system by FiExhaust.
>
> Excerpts cut at constant rpm, pitch-flattened, extended by WSOLA or
> phase-aligned repetition, looped by continuous fold, phase-aligned and
> loudness-matched; their measured pitch sets the playback rate. Encoded as
> mono 44.1 kHz MP3.
>
> Kart and motorbike loops by vinish.dev
> (https://vinish.dev/free-sound-effects), CC BY 4.0.
