# Boucles de moteur

Toutes les prises automobiles sont des **enregistrements de voiture réelle**
publiés sur [Wikimedia Commons](https://commons.wikimedia.org) sous licence
[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) ou sur
[Freesound](https://freesound.org) sous licence CC0 ou attribution (crédités
ci-dessous). Le kart et la moto gardent les boucles de
[vinish.dev](https://vinish.dev/free-sound-effects/car-engine-loops), sous
licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Chaque prise est découpée dans un passage **réellement tenu à régime constant**,
sans musique, sans voix, sans montée en régime ni changement de vitesse. Les
sources douteuses ont été écoutées et mesurées une par une puis jetées : la
vidéo Nissan Skyline GT-R R34 (`GWgYGT9IM4E`) et la vidéo Skyline
(`96H5NNx74rQ`) contiennent une musique de fond et ne servent plus au six en
ligne ; les anciennes boucles McLaren, Aventador SVJ, Ford GT40 et Honda S2000
ont été écartées pour la même raison. Chaque prise est assemblée à partir de
morceaux stables recalés en hauteur et en phase, égalisés en niveau, rééchantillonnés
sur la hauteur cible, puis bouclée par **repli continu** (fondu enchaîné entre le
début et la suite de la prise) et tournée pour que toutes les prises d'une
banque démarrent sur la même phase du fondamental. Les prises V12
(Murciélago) sont ré-égalisées en boucle fermée — shelf aigu −6 dB au-dessus de
1,3 kHz, shelf grave +6 dB sous 200 Hz et peaking −4 dB à 2,8 kHz (Q 1,2) —
pour adoucir un timbre devenu trop strident sans casser le raccord. Chaque
prise dure 2,0 à 3,8 s et est encodée en **MP3 mono 44,1 kHz**, format décodable par tous les
navigateurs, iOS compris. Sa hauteur réelle est mesurée après encodage : le jeu
s'en sert d'ancrage pour la lire au régime demandé.

Chaque banque repose sur une voiture ou un modèle aussi homogène que possible,
et les ralentis manquants viennent d'un enregistrement propre dédié :

- `v12` : Lamborghini Murciélago V12 à échappement Fi (Wikimedia Commons,
  `iyWtAgi6R-s`), pour l'Aventador et l'Apollo.
- `flat6` : Porsche 911 GT3 RS (991) (`otznJ2rBoks`) pour 2 000–8 000 tr/min et
  ralenti Porsche 718 Cayman GT4 à échappement Kline (`eRgQS0tGlPI`), Wikimedia
  Commons.
- `v8` : BMW M6 (`ra-Or83tFGk`) pour 2 000–6 000 tr/min et ralenti Audi RS4 à
  échappement Milltek (`ujv2iRp8MYw`), Wikimedia Commons.
- `v8gt` : Ford Mustang Mach 1 2021 (`HydyGJGAOrw`, Wikimedia Commons) et
  ralenti Ford Galaxie 1968 (Freesound 49643).
- `i6` : BMW M Coupé six en ligne (`XwL8KdiaN1I`, Wikimedia Commons,
  enregistrement propre sans musique ni voix), pour la Supra et la R34.
- `rotary` : Mazda RX-7 (`4z0y1H2REvE`, Wikimedia Commons), pour la RX-7 et la
  RX-7 Veilside.
- `i4civic` : Hyundai Kona moteur statique (Freesound 845610) et ralenti
  « Stop Engine » (Freesound 160443), pour la FK8, la i20 N et la Yaris.
- `i4na` : Mazda MX-5 Miata (`wKeTXxwpkS0`, Wikimedia Commons), pour la Trueno.
- `k24` : ralenti Honda CR-Z à échappement Spoon (`8ZjcIQ35UhY`, Wikimedia
  Commons) et paliers Mazda MX-5 Miata (`wKeTXxwpkS0`), seuls passages tenus à
  régime constant trouvés après recherche sur Commons et Freesound (les
  enregistrements Civic Type R FL5, Accord, Prelude et S2000 ne contiennent que
  des ralentis ou des montées en régime).
- `v10` : Audi R8 (Freesound 457733) et Lamborghini Huracán Performante Fi
  Exhaust (`p4F3h9Q5Lpo`, Wikimedia Commons), pour la F1.

Les prises dont la fondamentale suivie ne correspondait pas à une série
harmonique cohérente (verrouillage sur un sous-harmonique ou sur une harmonique,
sources sourdes, bruitées ou instables) ont été écartées.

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

## Voitures — Wikimedia Commons (CC BY 3.0)

| Banque | Voiture enregistrée | Auteur | Source |
| --- | --- | --- | --- |
| `v12` | Lamborghini Murciélago avec échappement Fi | FiExhaust (YouTube) | [Murciélago](https://commons.wikimedia.org/wiki/File:Lamborghini_Murci%C3%A9lago_with_Fi_Exhaust_-_engine_and_exhaust_sound_(YouTube_iyWtAgi6R-s).opus) |
| `flat6` | Porsche 911 GT3 RS (991) ; Porsche 718 Cayman GT4 à échappement Kline | Automotion Media (YouTube) ; Kline Innovation (YouTube) | [GT3 RS 991](https://commons.wikimedia.org/wiki/File:Porsche_911_GT3_RS_(991)_-_engine_and_exhaust_sound_(YouTube_otznJ2rBoks).opus) ; [718 Cayman GT4 Kline](https://commons.wikimedia.org/wiki/File:Porsche_718_Cayman_GT4_with_Kline_exhaust_-_engine_and_exhaust_sound_(YouTube_eRgQS0tGlPI).opus) |
| `v8` | BMW M6 ; Audi RS4 à échappement Milltek | MDS Sportcar (YouTube) ; RAUDI TT Racing (YouTube) | [BMW M6](https://commons.wikimedia.org/wiki/File:BMW_M6_-_engine_and_exhaust_sound_(YouTube_ra-Or83tFGk).opus) ; [RS4 Milltek](https://commons.wikimedia.org/wiki/File:Audi_RS4_with_Milltek_exhaust_-_engine_and_exhaust_sound_(YouTube_ujv2iRp8MYw).opus) |
| `v8gt` | Ford Mustang Mach 1 (2021) | LSX632 Performance (YouTube) | [Mustang Mach 1](https://commons.wikimedia.org/wiki/File:Ford_Mustang_Mach_1_(2021)_-_engine_and_exhaust_sound_(YouTube_HydyGJGAOrw).opus) |
| `i6` | BMW M Coupé (six en ligne) | Team HQ Autosport Racing (YouTube) | [BMW M Coupé](https://commons.wikimedia.org/wiki/File:BMW_M_Coup%C3%A9_-_engine_and_exhaust_sound_(YouTube_XwL8KdiaN1I).opus) |
| `rotary` | Mazda RX-7 | Taz Ringer (YouTube) | [RX-7](https://commons.wikimedia.org/wiki/File:Mazda_RX-7_-_engine_and_exhaust_sound_(YouTube_4z0y1H2REvE).opus) |
| `i4na` | Mazda MX-5 Miata | Ride in Japan (YouTube) | [MX-5](https://commons.wikimedia.org/wiki/File:Mazda_MX-5_Miata_-_engine_and_exhaust_sound_(YouTube_wKeTXxwpkS0).opus) |
| `k24` | Honda CR-Z à échappement Spoon ; Mazda MX-5 Miata (paliers) | GT-Racing (YouTube) ; Ride in Japan (YouTube) | [CR-Z Spoon](https://commons.wikimedia.org/wiki/File:Honda_CR-Z_with_Spoon_exhaust_-_engine_and_exhaust_sound_(YouTube_8ZjcIQ35UhY).opus) ; [MX-5](https://commons.wikimedia.org/wiki/File:Mazda_MX-5_Miata_-_engine_and_exhaust_sound_(YouTube_wKeTXxwpkS0).opus) |
| `v10` | Lamborghini Huracán Performante à échappement Fi | FiExhaust (YouTube) | [Huracán Performante](https://commons.wikimedia.org/wiki/File:Lamborghini_Hurac%C3%A1n_Performante_with_Fi_Exhaust_system_-_engine_and_exhaust_sound_(YouTube_p4F3h9Q5Lpo).opus) |

## Voitures — Freesound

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

## Crédits

> Engine recordings from Wikimedia Commons, CC BY 3.0: Lamborghini Murciélago
> with Fi Exhaust by FiExhaust; Porsche 911 GT3 RS (991) by Automotion Media,
> Porsche 718 Cayman GT4 with Kline exhaust by Kline Innovation; BMW M6 by MDS
> Sportcar, Audi RS4 with Milltek exhaust by RAUDI TT Racing; Ford Mustang
> Mach 1 (2021) by LSX632 Performance; BMW M Coupé by Team HQ Autosport
> Racing; Mazda RX-7 by Taz Ringer; Mazda MX-5 Miata by Ride in Japan; Honda
> CR-Z with Spoon exhaust by GT-Racing; Lamborghini Huracán Performante with
> Fi Exhaust system by FiExhaust.
>
> Engine recordings from Freesound: 68 Galaxie tailpipe idle by acousticmirror
> (Attribution, 49643); Hyundai Kona Engine Static 3000Rpm by KVV_Audio
> (Attribution, 845610); Stop Engine by henrique85n (Attribution, 160443);
> Audi R8 Idling Reving Backfire by Jonas_Jocys (Attribution, 457733).
>
> Excerpts cut at constant rpm, pitch- and phase-aligned, loudness-matched,
> resampled, looped by continuous fold and phase-aligned; their measured pitch
> sets the playback rate. Encoded as mono 44.1 kHz MP3.
>
> Kart and motorbike loops by vinish.dev
> (https://vinish.dev/free-sound-effects), CC BY 4.0.
