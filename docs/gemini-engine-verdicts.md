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
- `npm test` : 249/249 tests passés (dont `tests/audioDelivery.test.ts` : format MP3, stabilité des 67 prises, maintien 3 000 tr/min ×16, montée 1 000→8 000 ×16, auto-test, lecture mobile émulée).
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

## Passage 6 — écoute Gemini des 29 prises synthétisées et correction (19 décembre 2026)

Les 29 prises synthétisées livrées par `28452d4`/`ebaba05` (`v12`, `flat6`, `v8`, `rotary`) ont été soumises pour la première fois à l'API Gemini, avec **12 prises réelles** de référence comme témoins de contrôle (mêmes extraits, même consigne, même modèle).

### Protocole

- Extrait de 6,0 s : la prise (2,88–3,20 s) répétée bout à bout puis tronquée à 6,0 s, WAV mono 44,1 kHz, niveau normalisé à 0,9 avant envoi (`inline_data`).
- Consigne neutre, identique pour tous les extraits : décrire le son en 2 ou 3 phrases (timbre, hauteur, stabilité, bruit de fond, défauts), dire s'il ressemble à un moteur de voiture réel enregistré ou à un son fabriqué par ordinateur, puis donner une note « Réalisme : X/10 » (10 = indiscernable d'un vrai moteur enregistré, 1 = clairement artificiel). La consigne ne propose ni « strident » ni « vaisseau spatial » : ces mots ne sortent que si le modèle les emploie spontanément.
- Décodage glouton (`temperature 0`, `topK 1`, `topP 1`) : vérifié plus stable qu'avec `temperature 0,2` sur le même extrait.
- Modèle `gemini-3.5-flash-lite` : 3 appels indépendants par prise (29 × 3 = 87 votes pour les prises synthétisées ; 12 × 3 = 36 votes pour les références réelles). Les modèles forts (`gemini-3.5-flash` et `gemini-3.6/3.7/3.8-flash`) répondaient 429 (quota gratuit de 20 requêtes/jour épuisé) ; `gemini-3.1-flash-lite` a servi de second contrôle.

### Témoins réels et limites du modèle

- **Le modèle ne distingue pas les prises synthétisées des vraies** : moyenne 5,40/10 (écart-type 2,40) pour les 87 votes synthétisés contre 5,03/10 (écart-type 2,72) pour les 36 votes des 12 références réelles. Les références réelles obtiennent de 1,0 (`v10-8000`, 1–1–1 sur trois votes : « cri aigu et strident », « sirène ») à 8,33 (`v8gt-3000`, 8–9–8).
- **Forte variabilité d'un appel à l'autre** : avec le même extrait et la même consigne, la note d'une prise varie de 1 à 6 points (`v12-8000` : [2, 8, 8] ; `v8-6000` : [3, 4, 9] ; `v12-4000` : [3, 3, 2]). Les 3 votes par prise ne lissent qu'en partie ce bruit ; les écarts de moins de 1,5 point entre deux versions ne sont pas significatifs.
- **« Vaisseau spatial » : 0 vote sur 87** pour les prises synthétisées (et 0 sur 36 pour les références). **« Strident » : 1 vote sur 87** pour les prises synthétisées, contre **5 sur 36** pour les références réelles.
- Défauts cités sur les prises synthétisées (votes sur 87) : « souffle » (18), « bruit de fond » (47), « vent » (4) — souffle ou vent : 21 votes —, « sifflement » (10), timbre « métallique » (18), et surtout « manque de dynamique / de variations / de complexité organique », « texture lisse / linéaire / trop stable », « simulation informatique ».
- Le second modèle, `gemini-3.1-flash-lite`, note les 29 prises corrigées 1–3/10 (moyenne 2,69). Il ne sert que de contrôle de vocabulaire sur ces prises (0 « strident », 0 « sifflement », 0 « vaisseau spatial »), pas de mesure de réalisme : ses notes ne couvrent pas les prises de référence avec la consigne neutre.

### Paliers signalés sur la version synthétisée initiale (`28452d4`)

Notes des 3 votes `gemini-3.5-flash-lite` par prise (moyenne /10) et défauts récurrents. Les paliers les plus signalés (moyenne ≤ 4,67) sont en gras.

| Prise | Votes | Moyenne | Défauts cités |
| --- | --- | ---: | --- |
| **`flat6_900`** | 2, 8, 3 | 4,33 | souffle important, « machine industrielle », répétitif |
| **`flat6_2000`** | 4, 6, 2 | 4,00 | bruit de fond étouffé, grésillement, manque de dynamique, « turbine » |
| **`flat6_3000`** | 4, 4, 4 | 4,00 | timbre sourd, propre mais plat et monotone, manque d'harmoniques |
| `flat6_4000` | 3, 9, 7 | 6,33 | (signalé une fois : souffle, « turbine ») |
| **`flat6_5000`** | 7, 4, 3 | 4,67 | sifflement mécanique persistant, manque de rugosité, plat |
| **`flat6_6000`** | 7, 3, 4 | 4,67 | strident, texture uniforme, hauteur qui oscille |
| `flat6_7000` | 9, 8, 9 | 8,67 | — |
| `flat6_8000` | 8, 9, 9 | 8,67 | — |
| **`rotary_900`** | 3, 3, 4 | 3,33 | souffle continu, sifflement persistant, monocorde |
| `rotary_2000` | 9, 8, 9 | 8,67 | — |
| **`rotary_3000`** | 3, 4, 3 | 3,33 | modulation cyclique marquée, bruit de fond métallique, manque de texture organique |
| `rotary_4000` | 9, 3, 3 | 5,00 | (signalé deux fois : manque de dynamique) |
| **`rotary_5000`** | 3, 4, 3 | 3,33 | texture très uniforme, souffle continu, « bourdonnement d'aspirateur » |
| **`rotary_7000`** | 3, 4, 7 | 4,67 | sifflement, timbre étouffé, manque de dynamique |
| **`rotary_8000`** | 8, 3, 3 | 4,67 | vent / bruit de route, grésillements, manque de précision dans l'aigu |
| **`v8_900`** | 4, 7, 3 | 4,67 | manque de variations, roulement métallique, texture lisse |
| `v8_2000` | 9, 7, 8 | 8,00 | — |
| **`v8_3000`** | 4, 3, 6 | 4,33 | hauteur qui varie de manière artificielle, texture trop lisse, bruit de fond métallique |
| **`v8_4000`** | 4, 3, 4 | 3,67 | bruits de vent et de roulement, sifflement aigu de turbo, manque de complexité organique |
| `v8_5000` | 8, 4, 8 | 6,67 | (signalé une fois : manque de complexité) |
| `v8_6000` | 3, 4, 9 | 5,33 | (signalé deux fois : manque de dynamique) |
| `v12_950` | 4, 3, 8 | 5,00 | (signalé deux fois : hauteur instable, crépitements, manque de dynamique) |
| `v12_2000` | 9, 8, 8 | 8,33 | — |
| `v12_3000` | 4, 8, 8 | 6,67 | (signalé une fois : régularité, « simulation numérique ») |
| **`v12_4000`** | 3, 3, 2 | 2,67 | propre mais linéaire et sans dynamique, fort bruit de vent/souffle qui masque les détails |
| `v12_5000` | 7, 3, 5 | 5,00 | (« boucle de synthèse », souffle continu) |
| `v12_6000` | 3, 8, 8 | 6,33 | (signalé une fois : générateur, bourdonnement) |
| `v12_7000` | 6, 7, 4 | 5,67 | (signalé une fois : étouffé, manque de dynamique) |
| `v12_8000` | 2, 8, 8 | 6,00 | (signalé une fois : « bruit de fond soufflé », manque de dynamique) |

Le motif commun des paliers signalés est donc : **souffle / vent / bruit de fond**, **sifflement ou résonance métallique aiguë**, et **régularité trop lisse** (peu de dispersion de combustion, modulation lente perceptiblement cyclique). Aucun palier n'a été signalé comme « vaisseau spatial ».

### Variantes testées puis écartées

- **v2** — modes aigus abaissés (Q 1,5–2,8), bruits continus ×0,45, pulsations plus franches, modulation lente aléatoire : 87 votes, moyenne **4,85/10**, écartée. Elle dégrade les prises basses qui étaient bien notées (`v12_2000` 8,33 → 2,67 ; `rotary_2000` 8,67 → 2,33) et sa modulation lente n'était pas strictement périodique (fréquences non entières).
- **v3** — v2 + dérive lente de vitesse (±0,2 %), attaques plus sèches, bruits encore réduits : 87 votes, moyenne **4,36/10**, écartée (davantage de « grésillements », « hauteur instable », « bourdonnement électrique » ; bas et hauts régimes du birotor et du flat-6 en baisse).
- Ces essais n'ont pas été versionnés ; seul le générateur final l'est.

### Correction retenue (v4, dans `scripts/synth-engine-banks.py`)

En repartant du rendu initial (celui qui obtient la meilleure moyenne) sans toucher aux ancrages ni à la durée des boucles (toujours un multiple de 24 cycles, fondamentale exacte) :

- **modes aigus amortis** : au-dessus de 1 kHz, Q multiplié par 0,65 (fins les modes tenus à Q 5–7) → moins de sifflement et de timbre métallique ;
- **bruits aigus réduits** : gains `air` et `mech` ×0,70, modes du bruit mécanique abaissés (Q 2,5–3,5 au lieu de 4–6) et plafonnés plus bas (7 kHz / 8 kHz), plancher large de la rafale d'allumage 0,12 → 0,08 → moins de souffle et de « vent » ;
- **respiration lente aléatoire périodique** : les trois sinusoïdes de période fixe sont remplacées par des sommes de sinusoïdes de fréquences entières (k cycles par boucle) → plus de « wow » cyclique reconnaissable, raccord toujours continu ;
- **dispersion de combustion** : 3 % d'allumages faibles (×0,84–0,92) et 1,5 % forts (×1,08–1,15), poids croc/compression décorrélés (±7 %), forme de la compression qui « respire » (second noyau plus long atténué quand le poids de compression est renforcé, ±10 %), gigue des sous-harmoniques 0,03 → 0,04 → moins lisse, plus organique ;
- **excitation directe** 0,10 → 0,12 (plus de grain mécanique en avant des modes) ;
- **sonies remesurées** par `scripts/analyze-engine-audio.py` : les 73 corrections sont mises à jour à la nouvelle échelle (la médiane de biais a bougé de 0,24 dB avec les nouvelles prises) ; l'écart de sonie après correction est de 1,2 dB.

### Réécoute après correction (v4)

- **`v12`, réécoutée en entier** (8 prises × 3 votes `gemini-3.5-flash-lite`, mêmes extraits et consigne) : moyenne **6,33/10** contre **5,71/10** avant. Détail avant → après : `v12_950` 5,00 → 6,33 ; `v12_2000` 8,33 → 7,00 ; `v12_3000` 6,67 → 9,00 ; `v12_4000` 2,67 → 6,00 ; `v12_5000` 5,00 → 4,67 ; `v12_6000` 6,33 → 7,00 ; `v12_7000` 5,67 → 6,33 ; `v12_8000` 6,00 → 4,33. `v12_8000` (4,33) et `v12_5000` (4,67) restent sous 5 ; le 8000 est signalé par deux votes pour un « sifflement aigu » en arrière-plan (6/10 et 4/10).
- **Nuance sur le gain V12** : +0,62 point reste sous le seuil de variabilité de 1,5 point défini plus haut ; la moyenne globale n'est donc qu'indicative. Les évolutions individuelles nettes sont `v12_4000` (+3,33), `v12_3000` (+2,33), `v12_8000` (−1,67) et `v12_2000` (−1,33) ; les autres restent dans le bruit.
- **`flat6`** : `flat6_2000` 4,00 → 6,67 (3 votes) ; `flat6_3000` et `flat6_4000` n'ont reçu qu'un vote chacun après correction (3/10 et 4/10) avant l'épuisement du quota quotidien de `gemini-3.5-flash-lite` (500 requêtes/jour, réinitialisation le lendemain).
- **Les 29 prises corrigées** ont été écoutées une fois par `gemini-3.1-flash-lite` : notes 1–3/10 (moyenne 2,69), aucune mention de « strident », « sifflement » ni « vaisseau spatial ». Ce modèle n'est pas discriminant ; c'est un contrôle de vocabulaire, pas une mesure de réalisme.
- **Limite assumée** : sur les 14 paliers les plus signalés (moyenne ≤ 4,67), seuls `v12_4000` et `flat6_2000` disposent de 3 votes après correction et `flat6_3000`/`flat6_4000` d'un seul ; les 18 prises corrigées de `flat6`, `v8` et `rotary` n'ont pas pu être réécoutées par `gemini-3.5-flash-lite` avant l'épuisement du quota. Elles reposent sur les contrôles objectifs ci-dessous et sur l'écoute `gemini-3.1-flash-lite`. La comparaison complète avant/après reste à refaire quand le quota sera revenu, en particulier pour `v12_8000` (sifflement aigu résiduel) et `flat6_3000` (3/10 sur un unique vote).

### Contrôles automatiques après correction

- `scripts/verify-engine-delivery.py` : 70 prises valides, `ok: true`, 0 erreur ; pire dérive 0,66 %, pire écart début/fin 0,96 %, pire plage 2,01 %, pire niveau minimal 0,48, pire raccord `join_hf` 0,43 / saut 1,93 / bord 0,36 ; ralenti V12 tenu 6 s : erreur 0,00 %, plage 0,13 %, dérive 0,00 %, niveau minimal 0,80, CV d'amplitude 0,072 (contre 0,082 avant).
- `npx tsc --noEmit` : OK. `npm test` : 249/249 tests passés (dont `tests/audioDelivery.test.ts`, qui lance `verify-engine-delivery.py` et la lecture mobile émulée). `npm run build` : OK.
- Le générateur versionné `scripts/synth-engine-banks.py` reproduit à l'octet près les 29 WAV et les 29 MP3 livrés (MD5 comparés).
- `public/audio-preview.html` (table `DATA`, 73 sonies), `src/game/engineSamples.ts` (73 corrections), `public/audio/engines/CREDITS.md` et `README.md` sont à jour.

## Passage 7 — Correction du sifflement de `v12-8000` (22 décembre 2026)

Après le passage 6, `v12_8000` restait la prise la plus faible (4,33/10, deux votes sur trois signalant un « sifflement aigu » en arrière-plan) et `v12_5000` restait à 4,67/10. Le quota Gemini n'a pas été relancé pour ce passage : la correction repose sur des mesures spectrales et les contrôles automatiques de livraison.

### Diagnostic

- Spectre de puissance (Welch, 16 384 points) des 70 prises : sur `v12-8000`, les harmoniques du train d'allumage à 7,2, 8,0, 9,6, 10,4 et 11,2 kHz dépassent le fond local (±250 Hz) de 22,6 à 25,6 dB. Les autres paliers V12 en sont proches (`v12-7000` : 26,5 dB à 9,1 kHz ; `v12-6000` : 24,8 dB à 9,6 kHz), `v8-6000` et `rotary-8000` sont à 17–19 dB, `flat6-8000` à 15 dB.
- Témoins réels à haut régime : `i4na-8000` (7 200–8 000 tr/min) culmine à 8,6 dB au-dessus du fond entre 4 et 12 kHz, `i4na-7000` à 8,6 dB, `k24-6000` à 8,6 dB, `v10-8000` (Audi R8, 9 000 tr/min) à 14,4 dB. Les raies de 25 dB du V12 synthétisé étaient donc hors d'échelle : un peigne de raies très fines entre 7 et 12 kHz, perçu comme un sifflement tenu.
- Origine : la gigue d'allumage du V12 (`jitter_frac` 0,0025 cycle) ne dispersait pas les harmoniques d'ordre 9 à 15 du train d'impulsions. Ni les modes résonants (déjà amortis, Q × 0,65 au-dessus de 1 kHz) ni les couches de bruit (air, mécanique) n'étaient en cause : retirer l'air ou la mécanique ne changeait la surélévation que de 0,1 dB, car l'égalisation par bandes ramène le bruit au niveau cible.

### Correction retenue

- **Gigue d'allumage croissante avec le régime sur la banque V12** : `jitter_frac = 0,0025 + 0,0275 × (régime / 8 000)^2,2` cycle d'allumage (0,0028 à 950 tr/min, 0,0085 à 4 000, 0,0171 à 6 000, 0,0300 à 8 000). C'est une dispersion de combustion réaliste à haut régime (3 % du cycle), qui ne touche pas la fondamentale (la boucle reste un multiple de 24 cycles).
- Les 8 prises V12 sont régénérées par `scripts/synth-engine-banks.py` (graines et durées inchangées ; seul le V12 change, les 21 autres prises synthétisées sont identiques à l'octet). Les ancrages ne changent pas ; les sonies sont remesurées : `v12_4000` 0,999 → 1,000, `v12_6000` 0,979 → 0,980, `v12_8000` 0,929 → 0,930 (les autres corrections bougent de ±0,001 par la médiane).

### Mesures après correction

- Surélévation maximale des raies entre 4 et 12 kHz (même mesure ±250 Hz) : `v12-8000` **25,6 → 10,4 dB** (raies 5,6 et 7,2 kHz ; 8,0 kHz retombe sous 8 dB), `v12-7000` 26,5 → 12,5 dB, `v12-6000` 24,8 → 15,2 dB, `v12-5000` 21,6 → 13,9 dB, `v12-4000` 18,6 → 17,5 dB, `v12-3000` 19,6 → 15,2 dB, `v12-2000` 16,6 → 14,5 dB, `v12-950` sans raie au-dessus de 8 dB.
- Équilibre spectral inchangé (bandes 500–1 000 / 1 000–2 000 / 2 000–4 000 / 4 000–8 000 / 8 000–12 000 Hz de `v12-8000` : −3,7 / −9,1 / −11,7 / −16,2 / −25,3 dB avant, −3,7 / −9,1 / −11,7 / −16,3 / −25,2 dB après) : seul le peigne de raies est dispersé, pas le timbre.
- Stabilité des prises V12 après correction : pire plage 0,53 % (`v12-6000`), pire dérive −0,17 %, erreur médiane 0,01 %, fondamentale présente (amplitude 1,00, proéminence 60–116), niveau minimal 0,80.
- `scripts/verify-engine-delivery.py` : 70 prises valides, 0 erreur (via `npm run audio:verify`, 4/4 tests, dont la lecture mobile émulée des 73 MP3).

### Limite

- `v12-8000` et `v12-5000` n'ont pas été réécoutés par Gemini ni par une oreille humaine dans ce passage ; la baisse du sifflement est établie par la mesure spectrale, pas par une écoute. Une écoute reste à faire (en jeu ou sur `public/audio-preview.html`).
