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
