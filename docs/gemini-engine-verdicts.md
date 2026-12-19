# Verdicts Gemini sur les extraits moteur

Le 18 décembre 2026, un extrait de 7,0 s a été fabriqué pour chaque véhicule (17 véhicules : 16 voitures et la moto) avec le mélange du jeu (`engineSampleMix`, fondu, respiration lente, micro-variation de hauteur, alignement de phase, filtre de charge, niveau) : maintien à régime stable de 0 à 3,0 s, montée en régime de 3,0 à 5,8 s, maintien au régime haut de 5,8 à 7,0 s. Chaque extrait a été envoyé à l'API Gemini (`inline_data` WAV mono 44,1 kHz) avec une consigne identique demandant, sans révéler la voiture : type entendu, ressemblance avec un vrai moteur (note /10), stabilité du maintien, montée en régime, saccades, voix humaine, artefacts, verdict et corrections. Les verdicts ci-dessous sont recopiés tels quels ; ils n'ont pas été inventés ni retouchés.

Modèles : le premier passage a utilisé `gemini-3-flash-preview` (14 véhicules) et `gemini-3.5-flash` (3 véhicules). Après correctif, le second passage a utilisé les modèles forts `gemini-3.8-flash` / `gemini-3.6-flash` pour 5 véhicules et `gemini-3.5-flash-lite` pour les 12 autres, car le quota gratuit quotidien de `gemini-3-flash-preview` (20 requêtes) était épuisé et les modèles forts répondaient souvent 429/503. `gemini-3.5-flash-lite` est moins discriminant (il a donné 8–9/10 et « garde » à presque tous les véhicules, avec des types de moteur souvent faux) : ses verdicts sont à lire comme un contrôle de non-régression, pas comme une expertise fine.

## Passage 1 — avant correctif

| Véhicule | Modèle | Type entendu | Note | Maintien stable | Voix | Verdict | Défauts cités |
| --- | --- | --- | ---: | --- | --- | --- | --- |
| Lamborghini Aventador | gemini-3-flash-preview | 4 cylindres | 5/10 | oui | non | a_corriger | bouclage audible; caractère synthétique; manque de fréquences basses et médiums |
| Apollo IE | gemini-3-flash-preview | rotatif | 6/10 | oui | non | a_corriger | caractère trop synthétique; bouclage (loop) trop parfait; manque de profondeur dans les basses |
| Audi RS7 ABT | gemini-3-flash-preview | V6 | 5/10 | oui | non | a_corriger | effet de boucle audible; timbre trop synthétique; manque de texture mécanique |
| Ford GT40 | gemini-3-flash-preview | 4 cylindres | 5/10 | non | non | a_corriger | boucle audible; saturation; aliasing; texture synthétique |
| Porsche 911 GT3 RS | gemini-3-flash-preview | rotatif | 7/10 | oui | non | a_corriger | aspect synthétique; manque de grain mécanique |
| Toyota Supra MK IV | gemini-3-flash-preview | V10 | 6/10 | oui | non | a_corriger | bouclage audible; manque de profondeur mécanique; texture légèrement artificielle |
| Nissan Skyline R34 | gemini-3-flash-preview | 4 cylindres | 4/10 | oui | non | a_corriger | caractère trop synthétique; manque de bruits mécaniques; absence de grain |
| Mazda RX-7 | gemini-3.5-flash | autre | 3/10 | oui | non | a_corriger | timbre synthétique; manque de texture mécanique; bruit de fond / souffle étouffé au début |
| Mazda RX-7 Veilside | gemini-3-flash-preview | V10 | 6/10 | oui | non | a_corriger | bouclage audible; texture synthétique; manque de fréquences basses |
| Hyundai i20 N | gemini-3.5-flash | V8 | 8/10 | oui | non | garde | — |
| Honda Civic Type R FK8 | gemini-3-flash-preview | 4 cylindres | 4/10 | oui | non | a_corriger | aliasing; boucle perceptible; manque de fréquences basses |
| Toyota GR Yaris | gemini-3-flash-preview | 4 cylindres | 6/10 | oui | non | a_corriger | effet de boucle audible à régime constant; manque de grain mécanique; sifflement de fond statique |
| Toyota AE86 Trueno | gemini-3-flash-preview | 4 cylindres | 6/10 | oui | non | a_corriger | caractère trop linéaire; manque de fréquences basses; absence de grain mécanique |
| Honda CR-Z K24 | gemini-3.5-flash | V8 | 8/10 | oui | non | garde | — |
| Red Bull-Cosworth STR1 (V10 F1) | gemini-3-flash-preview | 4 cylindres | 4/10 | oui | non | a_corriger | aliasing numérique; texture granulaire; manque de fréquences basses |
| Kart 125 deux-temps | gemini-3-flash-preview | V10 | 6/10 | oui | non | a_corriger | boucle perceptible; aspect trop linéaire; manque de texture mécanique |
| Supermotard (moto) | gemini-3-flash-preview | V10 | 5/10 | oui | non | a_corriger | caractère synthétique marqué; absence de bruits de fond mécaniques; manque de texture d'échappement |

## Passage 2 — après correctif

| Véhicule | Modèle | Type entendu | Note | Maintien stable | Voix | Verdict | Défauts cités |
| --- | --- | --- | ---: | --- | --- | --- | --- |
| Lamborghini Aventador | gemini-3.8-flash | V10 | 9/10 | oui | non | garde | — |
| Apollo IE | gemini-3.6-flash | V10 | 7/10 | oui | non | garde | — |
| Audi RS7 ABT | gemini-3.6-flash | 4 cylindres | 6/10 | oui | non | a_corriger | sonorité synthétique / effet de filtre lisse |
| Ford GT40 | gemini-3.5-flash-lite | 4 cylindres | 8/10 | oui | non | garde | — |
| Porsche 911 GT3 RS | gemini-3.5-flash-lite | 4 cylindres | 8/10 | oui | non | garde | — |
| Toyota Supra MK IV | gemini-3.8-flash | autre | 2/10 | oui | oui | a_corriger | présence de formants vocaux évidents; timbre synthétique et artificiel; absence d'harmoniques mécaniques réalistes |
| Nissan Skyline R34 | gemini-3.8-flash | V8 | 4/10 | oui | oui | a_corriger | voix humaine superposée entre 3,8 et 4,6 s; timbre synthétique / granulaire en haut régime |
| Mazda RX-7 | gemini-3.5-flash-lite | 4 cylindres | 8/10 | oui | non | garde | — |
| Mazda RX-7 Veilside | gemini-3.5-flash-lite | 4 cylindres | 8/10 | oui | non | garde | — |
| Hyundai i20 N | gemini-3.5-flash-lite | 4 cylindres | 8/10 | oui | non | garde | — |
| Honda Civic Type R FK8 | gemini-3.5-flash-lite | 4 cylindres | 8/10 | oui | non | garde | — |
| Toyota GR Yaris | gemini-3.5-flash-lite | 4 cylindres | 8/10 | oui | non | garde | — |
| Toyota AE86 Trueno | gemini-3.5-flash-lite | 4 cylindres | 8/10 | oui | non | garde | — |
| Honda CR-Z K24 | gemini-3.5-flash-lite | 4 cylindres | 8/10 | oui | non | garde | — |
| Red Bull-Cosworth STR1 (V10 F1) | gemini-3.5-flash-lite | 4 cylindres | 5/10 | oui | non | a_corriger | timbre légèrement synthétique; légère saturation dans les hauts régimes |
| Kart 125 deux-temps | gemini-3.5-flash-lite | V10 | 9/10 | oui | non | garde | — |
| Supermotard (moto) | gemini-3.5-flash-lite | 4 cylindres | 8/10 | oui | non | garde | — |

## Ce que Gemini a signalé et ce qui a été corrigé

- **Pas de voix ni de saccades** au premier passage : `voix_humaine = non` et `saccades = non` pour les 17 véhicules. Les défauts récurrents étaient : bouclage/battement cyclique audible au maintien (Aventador, Apollo, RS7, GT40, Supra, RX-7 Veilside, FK8, Yaris, F1, kart, moto), timbre trop mince et nasal (manque de basses, zone 2–4 kHz « essaim d'abeilles »), aspect trop lisse/synthétique sans grain mécanique, et montée en régime « glissando » sans évolution de timbre.
- **Correctif appliqué à la chaîne des prises** (`src/game/audio.ts` et simulateur de `public/audio-preview.html`) : shelf à 110 Hz (+3,5 dB), peaking à 2 800 Hz (−2,5 dB, Q 0,9), saturation douce `tanh` dont la drive monte avec le papillon et le régime (1 → 1,6) avec compensation de sortie, sans toucher aux MP3 déjà validés.
- **Bouclage** : glissement du fondu, respiration de niveau et micro-variation de hauteur passés chacun de deux à trois sinusoïdes de périodes non multiples (respiration ±0,7 dB, hauteur ≈±0,9 %).
- **Après correctif, modèles forts** : Aventador 9/10 « oui, garde » (contre 5/10 « a_corriger »), Apollo 7/10 « garde » (contre 6/10 « a_corriger »), RS7 6/10 « a_corriger » (encore « trop lisse, manque de grain et d'assise »), R34 4/10 « a_corriger », Supra 2/10 « a_corriger ». Le bouclage n'est plus cité sur l'Aventador, l'Apollo et la R34 ; il reste cité sur la Supra (« boucle ») et la RS7 n'est plus citée pour bouclage.
- **Voix signalée par `gemini-3.8-flash` sur les deux voitures de la banque `i6` (R34 et Supra)** au second passage : « voix humaine ou formant vocal très distinct (“Aaaayyy”) entre 3,8 et 4,6 s » sur la R34, « imitation vocale… modulations de voyelles (“ééé-ouuu”) » sur la Supra. Le premier passage (`gemini-3-flash-preview`) n'entendait aucune voix sur ces deux voitures. Analyse spectrale : les prises `i6` brutes et les extraits avant/après correctif contiennent les mêmes composantes hors fondamentale, aux ordres 0,5 et 1,5 du régime (ex. 375 Hz, 225 Hz, 301 Hz pour une fondamentale de 250 Hz), présentes avant le correctif (résidu 0,454 avant, 0,427 après pour la Supra) ; aucune parole ni modulation syllabique n'est détectée au maintien (ratio de modulation 2–8 Hz : 0,02). Il s'agit d'un timbre d'échappement à demi-ordres marqué, que le modèle fort décrit comme des formants vocaux pendant le balayage de régime ; la banque n'a pas pu être remplacée dans cette passe.
- **F1** : au second passage, seul `gemini-3.5-flash-lite` a répondu (5/10, « a_corriger » : timbre un peu synthétique, légère saturation dans les hauts régimes) ; le premier passage notait déjà « texture granulaire, manque de basses ».

## Contrôles automatiques

- `npx tsc --noEmit` : OK.
- `npm test -- --run` : 249/249 tests passés (dont `tests/audioDelivery.test.ts` : format MP3, stabilité des 67 prises, maintien 3 000 tr/min ×16, montée 1 000→8 000 ×16, auto-test, lecture mobile émulée).
- `npm run build` : OK.
- Simulateur de `audio-preview.html` contrôlé dans Chromium headless émulé iPhone 13 : banque v12 chargée (8 prises), 1 puis 2 sources actives pendant la montée en régime, drive 1,11→1,20, aucun message d'erreur.

## Passage 3 — écoute de chaque prise reconstruite (18 décembre 2026)

Chaque prise finale a été envoyée **séparément** à l'API Gemini, sans révéler la voiture ni le régime, avec une consigne demandant si l'extrait contient de la musique, une voix, une montée en régime, un changement de vitesse, et s'il s'agit d'un moteur tenu à régime constant (verdict `garde` / `a_corriger`). Les 68 extraits (67 prises de banque + le kart) ont reçu une réponse. Le seul modèle disponible ce jour-là était `gemini-3.5-flash-lite` : les modèles forts (`gemini-3.5-flash`, `gemini-3.8-flash`, `gemini-3.6-flash`) répondaient 429 ou 503 (quota gratuit épuisé), et `gemini-2.5-flash` répondait 404. Les verdicts bruts sont donc ceux d'un modèle léger, peu discriminant et incohérent entre deux appels.

Résultats :

- **0 musique ni voix** signalée sur les 68 prises.
- **7 nouvelles prises `i6`** (BMW M Coupé `XwL8KdiaN1I`) : toutes « garde », moteur seul, stable, 8–10/10. En sonde isolée, le même modèle avait pourtant parlé de « musique » sur `i6_3000` et `i6_6000` avant de répondre « garde » au passage complet ; le spectrogramme de la source ne montre aucune ligne mélodique, seulement le drone moteur et ses harmoniques.
- **9 refus** (`v12_4000`, `flat6_8000`, `rotary_3000`, `i4na_3000`, `i4na_4000`, `k24_4000`, `v10_5000`, `v10_8000`, `kart`) : les mesures réelles de ces prises donnent une dérive ≤ 0,6 %, une plage ≤ 1,6 % et un niveau minimal ≥ 0,65 (kart : 0,97), donc aucune n'est instable ou non conforme. Ces refus sont attribués à l'incohérence du modèle léger et n'ont pas conduit à modifier les prises.

Ce que cette passe a réellement permis de trancher : l'ancienne banque `i6` (R34 `GWgYGT9IM4E` et Skyline `96H5NNx74rQ`) contenait bien une musique de fond, visible sur le spectrogramme (lignes mélodiques ondulantes 500–2 300 Hz superposées au moteur) et signalée par Gemini ; elle a été entièrement remplacée par la banque BMW M Coupé. Les prises `v8gt` hautes (3 000–6 000), `k24_2000`, `flat6_4000`, `flat6_8000` et `rotary_7000` ont aussi été reconstruites proprement (verrouillage sur un sous-harmonique ou parasite corrigé).

Contrôles après reconstruction (`scripts/verify-engine-delivery.py`, configuration complète) :

- 67 prises / 70 MP3 valides, `ok: true`, aucune erreur.
- Fréquence de chaque prise dans ±6 % de l'ancrage, sans valeur aberrante ; pire dérive 0,71 %, pire écart début/fin 0,99 %, pire plage 2,08 %, pire niveau minimal 0,48.
- Ralenti V12 maintenu 6 s : 107 images, erreur 0,07 %, plage 1,11 %, dérive 0,0 %, niveau minimal 0,73, CV d'amplitude 0,057.
- Montées 1 000→8 000 tr/min : les 16 voitures restent à 100 % dans ±20 % du régime demandé.
- Auto-test : refuse un glissando, une mauvaise hauteur, une montée en régime, un changement de rapport et un ralenti qui varie.
- Modulations artificielles retirées de `src/game/audio.ts` et du simulateur `public/audio-preview.html` ; le mélange reste un fondu logarithmique à puissance constante avec alignement de phase.

## Passage 4 — écoute des prises reconstruites (19 décembre 2026)

Après l'écoute en jeu qui a rejeté six banques (RX-7 « cartoon » avec des sons qui commencent et s'arrêtent, 911 contenant de la musique, Trueno avec des bruits parasites, RS7 « vaisseau spatial », V12 trop stridents, CR-Z « tracteur »), les 43 prises de ces six banques (41 reconstruites plus `v12-950` et `v12-2000`, conservées) ont été renvoyées **séparément** à l'API Gemini, avec la consigne exigeante du passage 3 : musique, voix, parasites, tenue, timbre (catégories `cartoon`, `vaisseau_spatial`, `tracteur`, `strident`, `naturel`…) et note sur 10.

Modèles : `gemini-3.8-flash` et `gemini-3.6-flash` ont répondu `503` (forte demande). Les 43 réponses ont été obtenues avec `gemini-3-flash-preview` (26 prises) et `gemini-3.5-flash-lite` (17 prises). Huit réponses de `gemini-3-flash-preview` sont tronquées avant la note (JSON verbeux coupé à 800 jetons) ; elles portent au moins sur musique, voix et parasites.

Résultats :

- **0 musique et 0 voix** signalées sur les 43 prises ; 36 réponses vont jusqu'au champ tenue, toutes « stable » (les 7 autres sont tronquées avant).
- `gemini-3-flash-preview` est uniformément sévère : sur ses 18 réponses complètes, notes 1–3, timbre `vaisseau_spatial` (11), `electronique` (6), `strident` (1), et « clic de boucle » presque systématique. Il note aussi `v12-950` (timbre `tracteur`, non modifiée) et `v12-2000` (`strident`, non modifiée). Les mesures contredisent le clic de boucle : sur les prises neuves, l'énergie haute fréquence au raccord est égale à celle des 4 ms qui précèdent et suivent (exemple `flat6-5000` : 0,089 au raccord contre 0,090 avant et 0,090 après ; ancienne prise : 0,071 contre 0,060 et 0,071), et `verify-engine-delivery.py` relève au pire `join_hf` 0,72, saut 1,93, bord 0,36. Ces verdicts ne départagent donc pas les banques.
- `gemini-3.5-flash-lite` note « naturel » 8–9/10 douze prises reconstruites : `flat6-8000` 9, `i4na-3000` 8, `i4na-6000` 9, `i4na-7000` 8, `k24-800` 8, `k24-3000` 8, `k24-4000` 8, `k24-5000` 8, `rotary-900` 8, `rotary-4000` 8, `rotary-7000` 8, `v8-5000` 9. Le même modèle note 8–9 les prises inchangées de référence (`v10-3000` 8, `i6-3000` 9, `v8gt-3000` 8, `i4civic-3000` 9, `kart` 8) mais 4 `v10-5000` (« artéfacts de boucle »).
- Points faibles signalés par le modèle léger, à vérifier à l'oreille : `rotary-2000` (2, `strident`), `rotary-3000` (4, souffle et parasites), `rotary-8000` (6), `v8-900` (2, `grave`, souffle), `v8-6000` (1, `electronique`).
- Les autres prises n'ont été notées que par `gemini-3-flash-preview` (1–3) ou ont une réponse tronquée : leur timbre après transposition reste le risque principal de cette passe, en particulier les paliers hauts du flat-6 (prise à 4 788 tr/min transposée ×0,42–0,63), de la RX-7 (prise à 1 651 tr/min transposée ×4,2–4,85) et de la CR-Z (paliers empruntés à la MX-5, faute de palier K24 stable).

Contrôles automatiques après reconstruction (19 décembre 2026) :

- 70 prises / 73 MP3 valides, `ok: true`, aucune erreur.
- Pire prise : dérive 0,69 %, écart début/fin 0,99 %, plage 2,07 %, niveau minimal 0,48. Pire raccord : `join_hf` 0,72, saut 1,93, bord 0,36.
- Ralenti V12 maintenu 6 s : 107 images, erreur 0,07 %, plage 1,11 %, dérive 0,0 %, niveau minimal 0,73.
- `npm run audio:verify` : 4/4 tests passés (format MP3, stabilité des 70 prises et montées des 16 voitures, auto-test, lecture mobile émulée avec 73 lecteurs dans l'aperçu).

## Passage 5 — banques `v12`, `flat6`, `v8` et `rotary` synthétisées (19 décembre 2026)

Après ce passage, l'écoute en jeu a de nouveau rejeté ces quatre banques : les prises restaient transposées depuis des ralentis ou des prises uniques (et, pour le flat-6, depuis un coup de klaxon). Les 29 prises de ces quatre banques ont donc été remplacées par des prises **synthétisées hors ligne** (voir `public/audio/engines/CREDITS.md`) : aucun échantillon enregistré, boucle périodique sur un nombre entier de cycles d'allumage, timbre réglé par architecture et par courbe de bandes de référence, ancrage exact au palier.

Les verdicts Gemini des passages 1 à 4 portant sur l'Aventador, l'Apollo, la RS7, la 911, la RX-7 et la RX-7 Veilside décrivent donc les **anciennes prises enregistrées** ; les nouvelles prises n'ont pas été resoumises à l'API Gemini. Leur validation repose sur les contrôles objectifs : `verify-engine-delivery.py` (0 erreur, fondamentale présente et centrée, raccord sans transitoire ni trou, tenue et montée en régime), stabilité de la piste et absence de musique ou de voix par construction (aucun enregistrement).
