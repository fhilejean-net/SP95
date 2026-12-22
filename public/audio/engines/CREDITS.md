# Boucles de moteur

Sur les dix banques automobiles, six sont des **enregistrements de voiture
réelle** publiés sur [Wikimedia Commons](https://commons.wikimedia.org) sous
licence [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) ou sur
[Freesound](https://freesound.org) sous licence CC0 ou attribution (crédités
ci-dessous). Les quatre autres (`v12`, `flat6`, `v8`, `rotary`) sont
**synthétisées hors ligne**. Le kart et la moto gardent les boucles de
[vinish.dev](https://vinish.dev/free-sound-effects/car-engine-loops), sous
licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Banques synthétisées : `v12`, `flat6`, `v8`, `rotary`

Ces quatre banques ne contiennent **aucun échantillon enregistré** : leurs 29
prises sont calculées hors ligne par un modèle source-filtre, puis encodées en
MP3 mono 44,1 kHz. Ce choix suit l'écoute en jeu du 19 décembre 2026 : les
enregistrements publics disponibles pour ces architectures ne contiennent pas
de palier réellement tenu à 2 000–8 000 tr/min sans musique, voix, vent,
circulation ou transposition — seulement des ralentis, des montées en régime
et des passages en mouvement. L'ancien découpage automatique avait pris un coup
de klaxon de la vidéo GT3 RS (139–142 s) pour un palier « flat-6 » transposé à
toutes les prises 2 000–8 000, et les paliers V12, V8 et birotor étaient des
ralentis ou des prises uniques transposés, d'où un timbre de « vaisseau
spatial » (V8 trop sombre), « strident » (V12 et birotor) ou « cartoon »
(birotor).

Chaque prise est rendue à régime exactement constant par le modèle suivant :

- un train d'impulsions de pression par allumage, avec le motif propre à
  l'architecture : 6 allumages par tour pour le V12, 4 pour le V8 cross-plane
  (motif irrégulier des deux bancs), 3 pour le flat-6, 2 pour le birotor ;
- une tuyauterie à modes résonants fixes (fréquences et amortissements
  constants quel que soit le régime : le timbre évolue par les harmoniques du
  train d'impulsions et le niveau des modes hauts, pas par transposition d'un
  son unique) ; les modes au-dessus de 1 kHz sont amortis (Q × 0,65) pour
  éviter un sifflement tenu ;
- une dispersion de combustion : gigue et poids croc/compression décorrélés,
  3 % d'allumages faibles et 1,5 % forts, forme de la compression qui respire
  lentement (noyau de compression plus long, atténué quand le poids de
  compression est renforcé) ; sur le V12, la gigue d'allumage croît avec le
  régime — 0,0025 cycle à bas régime, 0,03 cycle à 8 000 tr/min
  (`0,0025 + 0,0275 × (régime / 8 000)^2,2`) — pour disperser les harmoniques
  aiguës du train d'impulsions ;
- des couches de bruit d'échappement, d'admission et d'air synchronisées sur
  les allumages (bruits d'air et mécaniques réduits de 30 %, modes du bruit
  mécanique abaissés, rafale d'allumage moins large), les sous-harmoniques de
  vilebrequin (demi-ordre, quart d'ordre, tiers d'ordre), une respiration lente
  aléatoire strictement périodique (somme de sinusoïdes de fréquences entières)
  et une saturation douce ;
- une égalisation par bandes vers la courbe de référence du moteur visé
  (Murciélago pour le V12, 911 GT3 RS pour le flat-6, BMW M6 pour le V8, RX-7
  13B pour le birotor), mesurée sur les enregistrements sources.

Ces réglages sont ceux de la correction du 19 décembre 2026 après l'écoute
Gemini des 29 prises (`docs/gemini-engine-verdicts.md`, passage 6) : modes
aigus amortis, bruits aigus réduits, dispersion de combustion et respiration
lente aléatoire remplaçant les sinusoïdes de période fixe. Le 22 décembre 2026,
la gigue du V12 est en plus renforcée à haut régime (`docs/gemini-engine-verdicts.md`,
passage 7) : sur `v12-8000`, les harmoniques à 7–12 kHz dépassaient le fond de
25–26 dB et sonnaient comme un sifflement aigu ; avec 0,03 cycle de gigue à
8 000 tr/min, la raie la plus forte de cette zone n'est plus qu'à 10,4 dB du
fond (même ordre que les enregistrements réels à 8 000 tr/min). Les ancrages
et la durée des boucles n'ont pas changé.

La boucle contient un nombre entier de cycles d'allumage (multiple de 24) : la
fondamentale tombe sur une raie exacte et le raccord est continu, sans fondu
ni claquement. Chaque prise dure 2,88 à 3,20 s ; les 29 prises sont
`v12-950, 2000…8000`, `flat6-900, 2000…8000`, `v8-900, 2000…6000` et
`rotary-900, 2000…5000, 7000, 8000`. Leur ancrage vaut exactement le palier.
Le générateur est `scripts/synth-engine-banks.py` (numpy, scipy, soundfile et
ffmpeg avec libmp3lame) ; son rendu est déterministe et reproduit les fichiers
livrés.

## Banques enregistrées

Chaque prise réelle est découpée dans un passage **réellement tenu à régime
constant**, sans musique, sans voix, sans montée en régime ni changement de
vitesse. Les sources douteuses ont été écoutées et mesurées une par une puis
jetées : la vidéo Nissan Skyline GT-R R34 (`GWgYGT9IM4E`) et la vidéo Skyline
(`96H5NNx74rQ`) contiennent une musique de fond et ne servent plus au six en
ligne ; les anciennes boucles McLaren, Aventador SVJ, Ford GT40 et Honda S2000
ont été écartées pour la même raison. Chaque prise est assemblée à partir de
morceaux stables recalés en hauteur et en phase, égalisés en niveau,
rééchantillonnés sur la hauteur cible, puis bouclée par **repli continu**
(fondu enchaîné entre le début et la suite de la prise) et tournée pour que
toutes les prises d'une banque démarrent sur la même phase du fondamental.
Chaque prise dure 2,0 à 3,8 s et est encodée en **MP3 mono 44,1 kHz**, format
décodable par tous les navigateurs, iOS compris. Sa hauteur réelle est mesurée
après encodage : le jeu s'en sert d'ancrage pour la lire au régime demandé.

- `v8gt` : Ford Mustang Mach 1 2021 (`HydyGJGAOrw`, Wikimedia Commons) et
  ralenti Ford Galaxie 1968 (Freesound 49643).
- `i6` : BMW M Coupé six en ligne (`XwL8KdiaN1I`, Wikimedia Commons,
  enregistrement propre sans musique ni voix), pour la Supra et la R34.
- `i4civic` : Hyundai Kona moteur statique (Freesound 845610) et ralenti
  « Stop Engine » (Freesound 160443), pour la FK8, la i20 N et la Yaris.
- `i4na` : Mazda MX-5 Miata (`wKeTXxwpkS0`, Wikimedia Commons), pour la
  Trueno.
- `k24` : ralenti Honda CR-Z à échappement Spoon (`8ZjcIQ35UhY`, Wikimedia
  Commons) et paliers Mazda MX-5 Miata (`wKeTXxwpkS0`), faute de paliers K24
  stables dans les enregistrements Civic Type R FL5, Accord, Prelude et S2000.
- `v10` : Audi R8 (Freesound 457733) et Lamborghini Huracán Performante Fi
  Exhaust (`p4F3h9Q5Lpo`, Wikimedia Commons), pour la F1.

Les prises dont la fondamentale suivie ne correspondait pas à une série
harmonique cohérente (verrouillage sur un sous-harmonique ou sur une
harmonique, sources sourdes, bruitées ou instables) ont été écartées.

## Sources de référence (non livrées)

Ces enregistrements ont servi à mesurer la répartition spectrale et les
courbes de référence des quatre moteurs synthétisés ; aucun de leurs
échantillons n'est redistribué dans le jeu.

| Banque | Enregistrement de référence | Auteur | Source |
| --- | --- | --- | --- |
| `v12` | Lamborghini Murciélago avec échappement Fi | FiExhaust (YouTube) | [Murciélago](https://commons.wikimedia.org/wiki/File:Lamborghini_Murci%C3%A9lago_with_Fi_Exhaust_-_engine_and_exhaust_sound_(YouTube_iyWtAgi6R-s).opus) |
| `flat6` | Porsche 911 GT3 RS (991) ; Porsche 718 Cayman GT4 à échappement Kline | Automotion Media (YouTube) ; Kline Innovation (YouTube) | [GT3 RS 991](https://commons.wikimedia.org/wiki/File:Porsche_911_GT3_RS_(991)_-_engine_and_exhaust_sound_(YouTube_otznJ2rBoks).opus) ; [718 Cayman GT4 Kline](https://commons.wikimedia.org/wiki/File:Porsche_718_Cayman_GT4_with_Kline_exhaust_-_engine_and_exhaust_sound_(YouTube_eRgQS0tGlPI).opus) |
| `v8` | BMW M6 ; Audi RS4 à échappement Milltek | MDS Sportcar (YouTube) ; RAUDI TT Racing (YouTube) | [BMW M6](https://commons.wikimedia.org/wiki/File:BMW_M6_-_engine_and_exhaust_sound_(YouTube_ra-Or83tFGk).opus) ; [RS4 Milltek](https://commons.wikimedia.org/wiki/File:Audi_RS4_with_Milltek_exhaust_-_engine_and_exhaust_sound_(YouTube_ujv2iRp8MYw).opus) |
| `rotary` | Mazda RX-7 | Taz Ringer (YouTube) | [RX-7](https://commons.wikimedia.org/wiki/File:Mazda_RX-7_-_engine_and_exhaust_sound_(YouTube_4z0y1H2REvE).opus) |

## Voitures — Wikimedia Commons (CC BY 3.0), enregistrements livrés

| Banque | Voiture enregistrée | Auteur | Source |
| --- | --- | --- | --- |
| `v8gt` | Ford Mustang Mach 1 (2021) | LSX632 Performance (YouTube) | [Mustang Mach 1](https://commons.wikimedia.org/wiki/File:Ford_Mustang_Mach_1_(2021)_-_engine_and_exhaust_sound_(YouTube_HydyGJGAOrw).opus) |
| `i6` | BMW M Coupé (six en ligne) | Team HQ Autosport Racing (YouTube) | [BMW M Coupé](https://commons.wikimedia.org/wiki/File:BMW_M_Coup%C3%A9_-_engine_and_exhaust_sound_(YouTube_XwL8KdiaN1I).opus) |
| `i4na` | Mazda MX-5 Miata | Ride in Japan (YouTube) | [MX-5](https://commons.wikimedia.org/wiki/File:Mazda_MX-5_Miata_-_engine_and_exhaust_sound_(YouTube_wKeTXxwpkS0).opus) |
| `k24` | Honda CR-Z à échappement Spoon ; Mazda MX-5 Miata (paliers) | GT-Racing (YouTube) ; Ride in Japan (YouTube) | [CR-Z Spoon](https://commons.wikimedia.org/wiki/File:Honda_CR-Z_with_Spoon_exhaust_-_engine_and_exhaust_sound_(YouTube_8ZjcIQ35UhY).opus) ; [MX-5](https://commons.wikimedia.org/wiki/File:Mazda_MX-5_Miata_-_engine_and_exhaust_sound_(YouTube_wKeTXxwpkS0).opus) |
| `v10` | Lamborghini Huracán Performante à échappement Fi | FiExhaust (YouTube) | [Huracán Performante](https://commons.wikimedia.org/wiki/File:Lamborghini_Hurac%C3%A1n_Performante_with_Fi_Exhaust_system_-_engine_and_exhaust_sound_(YouTube_p4F3h9Q5Lpo).opus) |

## Voitures — Freesound (enregistrements livrés)

| Banque | Enregistrement | Auteur | Licence | Source |
| --- | --- | --- | --- | --- |
| `v8gt` | 68 Galaxie tailpipe idle (49643) | acousticmirror | Attribution | [freesound.org/s/49643](https://freesound.org/s/49643/) |
| `i4civic` | Hyundai Kona, moteur statique 3 000 tr/min (845610) | KVV_Audio | Attribution | [freesound.org/s/845610](https://freesound.org/s/845610/) |
| `i4civic` | Stop Engine (160443) | henrique85n | Attribution | [freesound.org/s/160443](https://freesound.org/s/160443/) |
| `v10` | Audi R8 Idling Reving Backfire (457733) | Jonas_Jocys | Attribution | [freesound.org/s/457733](https://freesound.org/s/457733/) |

## Kart et moto — vinish.dev

Trois boucles de la bibliothèque **Car Engine Loops** de
[vinish.dev](https://vinish.dev/free-sound-effects/car-engine-loops), licence
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) :

- `kart_engine_loop.mp3` — « Kart Engine - Two-Stroke (loop) »
- `motorbike_idle_loop.mp3` — « Motorbike - V-Twin Idle (loop) »
- `motorbike_rev_loop.mp3` — « Motorbike - Sport Bike Revs (loop) »

## Niveau et contrôle

Le niveau de chaque prise est égalisé sur sa **sonie mesurée** (LUFS, BS.1770)
après le passe-haut à 30 Hz de la lecture, pas sur son seul RMS.
`scripts/analyze-engine-audio.py` reproduit ces mesures et donne les corrections
appliquées ; la correction de la prise la plus faible est bornée à ×1,5 pour la
Civic 2 000 tr/min, qui reçoit une marge pour rester audible sur le
haut-parleur d'un téléphone.

À la lecture, la chaîne des prises (jeu et simulateur de l'aperçu) relève les
graves (+3,5 dB sous 110 Hz), adoucit la zone nasale (−2,5 dB vers 2 800 Hz) et
passe dans une saturation douce dont la drive monte avec la charge et le
régime. Le fondu entre les deux prises se fait sur l'échelle logarithmique et à
puissance constante, avec alignement de phase ; il n'y a **ni respiration, ni
glissement du fondu, ni micro-variation de hauteur**.

Un contrôle automatique avant livraison (`tests/audioDelivery.test.ts` et
`scripts/verify-engine-delivery.py`, lancé par `npm test` ou
`npm run audio:verify`) vérifie le format MP3 téléphone (MPEG-1 Layer III mono
44,1 kHz, trames complètes), l'absence de claquement ou de trou au raccord de
chaque boucle, la stabilité de chaque prise à son régime constant (fréquence à
±6 % de l'ancrage, dérive, plage, bords, absence de valeur aberrante au-delà de
0,25, continuité du niveau et confiance de la piste de fondamentale), la tenue
du ralenti V12 sur 6 s, puis simule pour chaque voiture une montée en régime de
1 000 à 8 000 tr/min : l'écart au régime demandé doit rester sous 20 % (chute,
saut d'octave et erreur médiane compris). Un test de lecture en navigateur
mobile (Chromium émulé en iPhone) décode et joue réellement les MP3. Un
auto-test vérifie qu'une prise qui glisse, qui n'est pas sur le palier attendu
ou qui contient une montée en régime est refusée.

Pour écouter les prises et le simulateur de régime :
[`audio-preview.html`](../../audio-preview.html) (servi à `/audio-preview.html`,
ou `/SP95/audio-preview.html` sur GitHub Pages).

## Crédits

> Engine recordings from Wikimedia Commons, CC BY 3.0: Ford Mustang Mach 1
> (2021) by LSX632 Performance; BMW M Coupé by Team HQ Autosport Racing; Mazda
> MX-5 Miata by Ride in Japan; Honda CR-Z with Spoon exhaust by GT-Racing;
> Lamborghini Huracán Performante with Fi Exhaust system by FiExhaust.
> Reference measurements only (not redistributed): Lamborghini Murciélago with
> Fi Exhaust by FiExhaust; Porsche 911 GT3 RS (991) by Automotion Media,
> Porsche 718 Cayman GT4 with Kline exhaust by Kline Innovation; BMW M6 by MDS
> Sportcar, Audi RS4 with Milltek exhaust by RAUDI TT Racing; Mazda RX-7 by Taz
> Ringer.
>
> Engine recordings from Freesound: 68 Galaxie tailpipe idle by acousticmirror
> (Attribution, 49643); Hyundai Kona Engine Static 3000Rpm by KVV_Audio
> (Attribution, 845610); Stop Engine by henrique85n (Attribution, 160443);
> Audi R8 Idling Reving Backfire by Jonas_Jocys (Attribution, 457733).
>
> Synthesized banks (v12, flat6, v8, rotary): offline source-filter model, no
> recorded samples.
>
> Excerpts cut at constant rpm, pitch- and phase-aligned, loudness-matched,
> resampled, looped by continuous fold and phase-aligned; their measured pitch
> sets the playback rate. Encoded as mono 44.1 kHz MP3.
>
> Kart and motorbike loops by vinish.dev
> (https://vinish.dev/free-sound-effects), CC BY 4.0.
