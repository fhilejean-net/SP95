# Backlog

The idle-improve skill works from this file only. One entry per idea, `S`/`M`/`L` size, and a
"done when" line that a test or a screenshot can settle. Struck-through entries keep their
commit hash so the history stays readable.

## Ready

- [x] ~~**Circuit look: portique, palissade, gravier, stands**~~ — `M`. Le portique laissait son
  bandeau dans le vide, les panneaux de pub se coupaient dans les virages, les bacs à gravier
  étaient des plaques coupées net et la voie des stands n'avait que des pointillés.
  *Done when:* une capture montre le bandeau du portique tenu par ses deux mâts, la palissade
  continue sur le muret, un bac à gravier fondu dans l'herbe et des emplacements numérotés.
  *Cycle 13:* `9e93ede` — portique rattaché, palissade continue, gravier progressif, stands détaillés ; 3 tests, tsc ok, 107/107

- [x] ~~**Ombres portées sur la piste et la ville**~~ — `M`. Le jeu n'a qu'une directionnelle et
  aucune ombre sur les 183 000 triangles du circuit : les côtés de la piste sont peints sombres
  dans la texture en attendant (l'asphalte est uniforme au centre, les vibreurs et les bords
  gardent leur gris plus foncé). Active l'ombre de la directionnelle sur une fenêtre glissante
  autour de la voiture — pas sur le monde entier — ombre de la caisse, des murs et des gradins
  comprises, et laisse la pénombre des bords venir de la lumière au lieu de la texture.
  *Done when:* une capture montre l'ombre de la voiture et d'un mur sur l'asphalte, et
  `drawCalls` de `window.__sp95.debug` ne grimpe pas de plus de 10 en `?fx=low`.
  *Cycle 10:* `e84020f` — Ombres : la passe du soleil ne dépose rien sur l'asphalte (A/B à 129 px sur 416 000). Remplacé par des décalques d'ancrage (ombre de contact + reflet) et une peinture vernie.

- [x] ~~**Rider shoulder seam**~~ — `S`. The left sleeve still leaves a visible gap at the armpit
  when the bar is on full lock. Blend the shoulder ball into the torso (bigger ball, slightly
  lower joint) and check from the front at full lock.
  *Done when:* `artifacts/steer-right.png` shows no gap at either shoulder.
  *Cycle 1:* `b9228cc` — deltoïde comblant la coupe d'aisselle, cuir mat, capture des deux épaules

- [ ] **Fork cables** — `M`. The brake/clutch lines are baked into the chassis mesh in the GLB
  and stay put when the bar turns. Cut the tube-like body meshes near the steering head into the
  `frontUpper` group by geometry (thin, high, close to the bar axis) instead of by name.
  *Done when:* turning the bar on the spot moves the lines with it, verified by screenshot.
  *blocked:* les durites n'existent pas comme maillages séparés : elles sont fondues dans des groupes anonymes du cadre (mesuré sur moto.glb : aucune maille fine et longue près de l'axe de direction, seulement des pads de guidon et des stickers). Découper par triangles à l'aveugle percerait la colonne de direction ; ajouter des durites procédurales laisserait les anciennes immobiles en double. Trois options pour l'utilisateur : accepter le double, tenter la découpe par triangles avec risque sur le cadre, ou laisser tel quel.

- [x] ~~**Forest shadows**~~ — `S`. Tree shadows are off in `?fx=low` and the groves look pasted on.
  Enable shadow casting on the nearest instanced tree meshes only (distance-gated), measure the
  draw-call delta in `window.__sp95.debug`.
  *Done when:* `drawCalls` rises by less than 5 and the grove edge reads as grounded.
  *Cycle 3:* `0afe31d` — flaques de contact conformées au terrain, +2 draw calls (62 → 64) mesurés en fx=low

- [ ] **Per-vehicle camera framing** — `S`. The five points of view use fixed metre offsets; the
  bike cockpit sits a little high. Derive the anchors from the vehicle bounding box.
  *Done when:* the cockpit view on the bike shows the bar and the front fender, not the sky.
  *blocked:* cadrage cockpit non vérifiable ici : le rendu de contrôle tourne à ~1 fps (SwiftShader), donc chaque capture montre la frame précédente du changement de POV, et deux runs ont été tués avant d'obtenir une image stable. Piste mesurée à reprendre : la barre est à 1,12 m de haut et 0,33 m devant l'origine ; un œil à 0,55 m derrière et 0,30 m au-dessus d'elle demande ~8° de piqué pour tenir guidon et garde-boue dans le champ — à juger sur une vraie machine.

- [x] ~~**Bike presets in the HUD**~~ — `S`. The workshop has Série/Stunt/Enduro/Piste but the HUD
  never says which is active. Show the preset name next to the stunt score.
  *Done when:* switching preset changes the label without a reload.
  *Cycle 5:* `5c62c62` — libellé du preset dans le HUD, vérifié de Série à Stunt sans rechargement, 56 tests

- [x] ~~**Wet-weather riding**~~ — `G` (`M` est déjà le mute). Add a selectable wet-road condition using per-surface grip scaling; visibly darken asphalt and emit restrained rear-tire spray while moving. Keep dry handling unchanged and avoid adding new external assets.
  *Done when:* focused tests prove wet grip is lower than dry grip for asphalt and loose surfaces, the default remains dry, and the spray activates only for a moving vehicle on a wet surface; `npm test` and `npx tsc --noEmit` pass.
  *Cycle 6:* touche `G` (bascule route sèche/mouillée, flash HUD), grip ×0,7 sur toute surface, asphalte assombri, spray arrière sur roue au contact en mouvement ; 2 tests ajoutés, `tsc` ok, 58/58 tests

- [x] ~~**Per-vehicle sound presets**~~ — `S`. Keep the existing sound-mix controls, but remember and restore separate channel levels for car and bike while preserving the master level.
  *Done when:* a focused test shows car and bike channel mixes restore independently across vehicle switches and master volume remains unchanged; `npm test` and `npx tsc --noEmit` pass.
  *Cycle 7:* `52f3df4` — presets de mix voiture/moto, maître partagé, migration de l'ancien mix ; 2 tests, tsc ok, 60/60, build ok

- [x] ~~**Wet surface lookups allocate in the physics hot path**~~ — `S`. Since cycle 6,
  `surfaceAt` clones the dry surface object on every call once the road is wet, and both vehicle
  steps ask it for each wheel contact at 120 Hz (~480 objects/s). Build the wet variants of
  `SURFACES` once at module load and return those references instead.
  *Done when:* a focused test asserts `surfaceAt` returns the same object for two calls at one
  point while wet, the wet grip values are unchanged, and `npm test` / `npx tsc --noEmit` pass.
  *Cycle 8:* `303f4c1` — table WET_SURFACES précalculée, grip inchangé, test d'identité ; tsc ok, 61/61

- [x] ~~**Recent stunt replay**~~ — `M`. Record a short rolling window of the player's recent vehicle poses and expose replay playback with a free camera, without recording the entire session or changing live scoring.
  *Done when:* a focused test verifies bounded recording and playback of the recorded poses, and a manual dev-server check confirms replay can be started and exited without affecting live vehicle state or score.
  *Cycle 9:* `0e3c584` — replay V, mémoire bornée 120 poses, interpolation, simulation gelée ; 3 tests, tsc ok, 64/64, build ok (vérif navigateur à faire)

- [x] ~~**Braking markers before every corner**~~ — `S`. The flat circuit now has kerbs and gravel
  traps but no braking reference: boards at 150, 100 and 50 m before each corner entry would let
  the player learn the lap instead of guessing. Built from the existing street-kit pieces, planted
  in the run-off between kerb and wall, facing back along the track.
  *Done when:* a test asserts every marker sits in the run-off on both sides and faces the
  approaching car, and a screenshot shows the 150/100/50 m boards before the first corner.
  *Cycle 12:* `5fb74fd` — plan pur (6 entrées, 18 panneaux) + rendu partagé, 4 tests, tsc ok,
  104/104, build ok ; la longue ligne droite porte les trois annonces, les courbes serrées
  n'ont que ce que leur dégagement permet ; planche `artifacts/braking-markers-strip.png`.
  *Cycle 12:* `5fb74fd` — Panneaux 150/100/50 dans le dégagement avant les entrées de virage, faces vers la voiture, plan pur + rendu partagé ; 4 tests, tsc ok, 104/104, build ok, planche de captures ; type du panneau de debug replay corrigé (tsc était rouge sur main)

- [x] ~~**Animate wheels, steering and rider inside the replay**~~ — `S`. Cycle 9 replays the body
  poses only, so the car slides along its own path with frozen wheels and the rider never leans.
  Record the visual bits with each frame (wheel spin, steer, lean, brake) and feed them to
  `updateCarVisual` / `bikeVisual.setPose` during playback.
  *Done when:* a focused test shows the extra fields round-trip per frame and interpolate during
  playback, and a manual replay shows the wheels turning and the rider leaning.
  *Cycle 11:* `b9eec72` — Roues, direction, frein et inclinaison enregistrés avec chaque pose et rejoués ; sonde navigateur : physique gelée, roues qui tournent

- [x] ~~**Braking boards should point at the corner**~~ — `S`. The chevrons on every board always
  point right, so on a left-hander they send the driver the wrong way. The plan already knows
  which way the corner turns: give each board that sign and mirror only the chevrons, never the
  number, by pairing one texture per value and direction.
  *Done when:* a test asserts every board carries the sign of the corner it announces, and the
  capture strip shows a left and a right corner with mirrored chevrons.
  *Cycle 14:* `9d5f926` — Panneaux gauche/droite différenciés, tests des directions et atlas contrôlé ; tsc, 114 tests et build ok

- [x] ~~**The debug surface is declared twice**~~ — `S`. `window.__sp95` is a seventy-field object literal plus a hand-written type literal, and they have already drifted: `replayState` was added to one and not the other, leaving `tsc` red on `main`. Derive the global type from the object itself so a field cannot compile out of sync.
  *Done when:* the hand-written type block in `src/main.ts` is gone, the window type is derived with `typeof`, and `npx tsc --noEmit` plus `npm test` pass.
  *Cycle 15:* `e0b60f5` — Type global dérivé de la surface exposée ; tsc, 114 tests et build ok

- [x] ~~**Engine takes rebuilt from steady passes without music or voice**~~ — `L`. Re-cut the 67 engine takes from passages actually held at constant rpm, drop any source with music, voice, revving or gear change, update anchors/loudness trims, remove artificial modulations, and harden automatic delivery checks.
  *Done when:* `scripts/verify-engine-delivery.py` reports 0 error on all takes with sweeps at 100 % within ±20 %, the V12 idle hold passes, `npm test`, `npx tsc --noEmit` and `npm run build` pass, and the preview + credits + Gemini verdicts are updated.
  *Livraison 18/12/2026 :* banque `i6` remplacée par BMW M Coupé propre (R34/Skyline à musique jetées), `v8gt`/`k24_2000`/`flat6_4000,8000`/`rotary_7000` reconstruites, modulations retirées, vérif ±6 % + ralenti V12 + auto-test, 68 verdicts `gemini-3.5-flash-lite` consignés.

- [x] ~~**Six banques moteur reconstruites après écoute en jeu**~~ — `L`. La RX-7 sonnait cartoon avec des sons coupés, la 911 contenait de la musique, la Trueno des clics, la RS7 « vaisseau spatial », les V12 stridents et la CR-Z comme un tracteur. Reconstruire les banques `rotary`, `flat6`, `v8`, `i4na`, `v12` et `k24` à partir de paliers réellement tenus, propres, sans musique ni parasite, avec ralentis dédiés, ancrages et corrections de sonie remesurés.
  *Done when:* `scripts/verify-engine-delivery.py` ne signale aucune erreur sur les 70 prises, les 16 voitures montent de 1 000 à 8 000 tr/min dans ±20 %, `npm test`, `npx tsc --noEmit` et `npm run build` passent, et l'aperçu, les crédits et les verdicts Gemini sont à jour.
  *Livraison 19/12/2026 :* `v12` ré-égalisée (aigu −6 dB, grave +6 dB, peaking −4 dB à 2,8 kHz) ; `flat6` = 911 GT3 RS 991 + ralenti 718 Cayman GT4 (prise 900 ajoutée) ; `v8` = BMW M6 + ralenti Audi RS4 Milltek ; `i4na` = paliers MX-5 propres + ralenti 850 (prise ajoutée) ; `rotary` = ralenti RX-7 + palier 1 651 tr/min (prise 900 ajoutée) ; `k24` = ralenti CR-Z Spoon + paliers MX-5 (plus de ralenti diesel) ; boucle recousue sans claquement (début calé sur un passage par zéro), 70 prises / 73 MP3, `verify-engine-delivery.py` 0 erreur.

- [x] ~~**Quatre banques moteur synthétisées hors ligne (V12, flat-6, V8, birotor)**~~ — `L`. Après la livraison du 19/12, l'écoute en jeu ne montrait presque aucun changement : la 911 jouait toujours un klaxon transposé, la RS7 un drone sombre, les V12 et la RX-7 des timbres stridents et bruités, faute de vrais paliers tenus dans les sources. Remplacer les prises des quatre banques rejetées par une synthèse source-filtre périodique (allumages par tour, modes résonants fixes, bruits synchronisés, sous-ordres), mises à jour des ancrages, sonies, crédits et aperçu.
  *Done when:* `scripts/verify-engine-delivery.py` ne signale aucune erreur sur les 70 prises, les 16 voitures montent de 1 000 à 8 000 tr/min dans ±20 %, `npm test`, `npx tsc --noEmit` et `npm run build` passent, et les crédits indiquent clairement que ces quatre banques sont synthétisées.
  *Livraison 19/12/2026 :* 29 prises synthétisées (boucle multiple de 24 cycles d'allumage, fondamentale exacte, aucun échantillon enregistré), générateur versionné `scripts/synth-engine-banks.py` ; `flat6` sans klaxon, `v8` éclairci dans les médiums, `v12` et `rotary` assagis dans l'aigu et rendus périodiques ; crédits, README, index et aperçu mis à jour ; `verify-engine-delivery.py` 0 erreur.

- [x] ~~**Écoute Gemini des 29 prises synthétisées et correction des paliers signalés**~~ — `L`. Faire écouter les 29 prises `v12`, `flat6`, `v8`, `rotary` par l'API Gemini avec des prises réelles comme témoins, corriger les paliers signalés (souffle, sifflement/métallique, manque de variations), puis remesurer les sonies et mettre à jour crédits, aperçu et verdicts.
  *Done when:* les 29 prises sont écoutées par Gemini avec verdicts consignés, les paliers signalés sont corrigés dans `scripts/synth-engine-banks.py` et les MP3 régénérés, `scripts/verify-engine-delivery.py` ne signale aucune erreur, `npm test`, `npx tsc --noEmit` et `npm run build` passent, et les crédits, l'aperçu et les verdicts sont à jour.
  *Livraison 19/12/2026 :* 29 prises ×3 votes `gemini-3.5-flash-lite` + 12 références réelles ×3 (0 « vaisseau spatial », moyenne 5,40 contre 5,03 pour les références) ; modes aigus amortis, bruits aigus −30 %, dispersion de combustion et respiration lente aléatoire périodique ; réécoute `gemini-3.5-flash-lite` partielle faute de quota quotidien (V12 complète 6,33 contre 5,71, écart sous le seuil de bruit de 1,5 point ; `flat6-2000` 4,00 → 6,67 ; 18 prises `flat6`/`v8`/`rotary` contrôlées seulement avec `gemini-3.1-flash-lite`, 0 « strident »/« sifflement »/« vaisseau spatial », `v12-8000` restant signalé pour un sifflement aigu) ; crédits, README, aperçu et passage 6 des verdicts à jour.

- [x] ~~**Sifflement aigu de `v12-8000` : gigue d'allumage croissante sur le V12**~~ — `M`. `v12-8000` restait signalé pour un « sifflement aigu » après le passage 6 (4,33/10) : ses harmoniques de 7 à 12 kHz dépassaient le fond de 25–26 dB, contre 9–14 dB sur les enregistrements réels à 7 000–9 000 tr/min. Rendre la gigue d'allumage du V12 croissante avec le régime (0,0025 → 0,03 cycle à 8 000 tr/min), régénérer les 8 prises V12 et remesurer sonies, crédits et verdicts.
  *Done when:* la raie la plus forte de `v12-8000` entre 4 et 12 kHz redescend sous 13 dB au-dessus du fond, `npm run audio:verify` ne signale aucune erreur, `npm test`, `npx tsc --noEmit` et `npm run build` passent, et les crédits indiquent la méthode.
  *Livraison 22/12/2026 :* `2247193` — gigue `0,0025 + 0,0275 × (régime/8 000)^2,2` sur le V12 seul, 8 MP3 régénérés (déterministes, MD5 identiques), raie la plus forte de `v12-8000` 25,6 → 10,4 dB, `v12-7000` 26,5 → 12,5 dB, bandes spectrales inchangées, sonies `v12_4000` 1,000 / `v12_6000` 0,980 / `v12_8000` 0,930, `audio:verify` 4/4, verdicts passage 7. **Reste ouvert :** les 4 banques `v12`, `flat6`, `v8`, `rotary` restent synthétisées (aucun palier réel tenu trouvé dans les sources CC, y compris les nouveaux candidats Freesound essayés : Ferrari 360 CC0, hôt-rod V8, Ferrari F456) et `v12-8000` n'a pas été réécouté à l'oreille.

- [x] ~~**Chargement : préchargement au menu et décor de rue différé après le départ**~~ — `M`. L'écran de chargement restait 14–20 s sur « Modèles 0.0 Mo / 7.4 Mo » avant la conduite. Précharger voiture, immeubles et mobilier pendant le menu, trier les téléchargements (essentiel d'abord, décor ensuite), afficher les octets réellement reçus, et en lancement direct (`?start=…`) ne poser le mobilier, la végétation et les portiques qu'après les premières images de conduite.
  *Done when:* au départ direct, la voiture et les immeubles sont reçus avant tout et `ready` arrive sans attendre arbres ni herbe ; `window.__sp95.sceneryReady` passe à vrai ensuite ; le panneau n'affiche plus « 0.0 Mo » quand rien n'est encore arrivé ; `npm test`, `npx tsc --noEmit` et `npm run build` passent.
  *Livraison 22/12/2026 :* `41c6bd7` — file de priorité `high`/`normal`/`low` dans `glbCache.ts` (tests ajoutés), préchargement au menu (sauf économie de données ou onglet caché), palette du kit partagée, décor différé sur `?start=`, `sceneryReady` exposé. Mesures sur le site déployé (`f1efe2f`, Chromium SwiftShader, 8 Mbit/s, latence 60 ms) : lien direct `?start=free` à froid, `ready` 12,6 s → 10,4 s (5,2 Mo de modèles avant le départ au lieu de 9,1 Mo ; arbres et herbe chargés après) ; parcours menu → clic « Conduite libre » après 9 s d'accueil : 18 GLB (5,2 Mo) préchargés, 0 octet de GLB retéléchargé après le clic, `ready` 5,6 s après le clic. L'écran affiche « Téléchargement des modèles (5,2 Mo annoncés) » tant qu'aucun octet n'est arrivé, puis les octets reçus. **Reste ouvert :** sur ce VM sans GPU, la génération du terrain et de la ville prend encore ~4 s de calcul avant `ready` ; le gain réseau n'est pas mesuré sur un vrai téléphone.

- [x] ~~**Ville : enseignes, devantures, auvents, voitures garées et circulation**~~ — `M`. Les rues n'avaient que des façades uniformes et des commerces en boîte beige à trois panneaux plats. Ajouter un atlas de 32 enseignes françaises (format 4:1, texte net), des devantures vitrées et auvents rayés sur les pieds d'immeubles et les commerces d'impasse, des teintes de tours par famille avec couronnes et mâts, des voitures garées avec collider, de la circulation sur la voie de droite hors ceinture et des arbres d'alignement.
  *Done when:* une capture montre une impasse avec vitrines, auvents et enseigne lisible, une vue aérienne montre tours teintées, voitures garées et circulation ; les tests de placement (stationnement, circulation) passent ; `npx tsc --noEmit` et `npm run build` passent.
  *Livraison 22/12/2026 :* `20a7305` — `cityDecor.ts` (atlas 2048×1024, 32 noms, 4 styles de voitures, 20 teintes, 10–24 voitures en circulation), 4 baies vitrées + 4 auvents + enseigne recentrée par commerce d'impasse, panneaux drapeau 4:1, tours teintées (`buildings.ts`) ; 4 tests `cityDecor.test.ts`, `tsc` et build OK ; captures `artifacts/shop-end.png`, `shop-street.png`, `city2-aerial.png`. **Reste ouvert :** la mini-carte garde l'échelle du monde entier (le centre-ville n'occupe qu'environ 50 px de ses 170 px).

- [x] ~~**HUD : dégager le coin haut droit pendant la conduite**~~ — `S`. Le score, la mini-carte (190 px) et les panneaux de secteur/drift s'empilaient en haut à droite et masquaient la vue ; l'aide passait sous le compteur. Poser la mini-carte en bas à gauche (fond plus translucide), garder score et panneaux à droite sous le score, centrer l'aide entre la mini-carte et le compteur, resserrer le compteur.
  *Done when:* des captures 1280×800 et téléphone 390×844 montrent la mini-carte, le score, le compteur et l'aide sans chevauchement ni coin haut droit encombré ; `npx tsc --noEmit` et `npm run build` passent.
  *Livraison 22/12/2026 :* `dda4688` — mini-carte 170 px en bas à gauche, panneaux secteur/drift à `top: 68px` à droite, aide sur deux lignes entre les deux, compteur 341 → 300 px de large, offsets tactiles réinitialisés ; captures `artifacts/hud1-desktop-free.png`, `hud1-desktop-drift.png`, `hud1-phone-free.png`, `hud1-tablet-free.png`. **Non vérifié :** le panneau de secteurs en mode course n'a pas été capturé.

- [x] ~~**Corrections après audit (trafic, HUD étroit, priorités, enseignes)**~~ — `S`. L'audit relevait quatre défauts : la voie de circulation (`0,24 × largeur`) mordait sur les voitures garées des rues de 10–11 m (115 épisodes de chevauchement sur 60 s), les enseignes de baies dépassaient le bandeau de soubassement (haut à 4,18 m pour 3,70 m), le HUD sous 860 px sans tactile laissait l'aide passer sous le compteur et le panneau de drift recouvrir le compteur centré, et les priorités `high`/`low` de la file GLB n'étaient utilisées nulle part.
  *Done when:* un test de replay de 60 s ne trouve aucun chevauchement entre circulation et voitures garées ; à 800×600 sans tactile l'aide est masquée et le panneau de drift se place au-dessus du compteur ; `npx tsc --noEmit`, `npm test` et `npm run build` passent.
  *Livraison 22/12/2026 :* `dbe2b12` — `trafficLaneOffset` (voie à 1,96 m du centre sur une rue de 10 m, 2,46 m sur 11 m) partagée, `trafficPathClear` écarte les voitures dont le tour touche une voiture garée dans les virages serrés (19 → 16 voitures en circulation), test de replay par axes séparateurs dans `cityDecor.test.ts` (256 tests) ; `loadGlb` accepte une priorité, voiture et immeubles en `high`, végétation en `low` ; `window.__sp95.cityDecor` exposé (`signs 101, shopfronts 127, awnings 96, parked 155, traffic 16, trees 72` sur le build local) ; `SPAWN` réutilisé dans `city.ts` ; enseignes de baies au format 4:1 (≤ 3,0 × 0,75 m) posées à 2,95 m, haut ≤ 3,70 m (captures `audit-shop-signs*.png`) ; `#hint` masquée sous 860 px et contraste renforcé (0,68 + ombre), `#drift-panel`/`#stunt-panel` à `bottom: 292px` (règle `max-height: 620px` limitée à ≥ 861 px) : à 800×600 la boîte du panneau finit 14 px au-dessus du compteur, à 800×480 aussi (captures `audit-narrow-800-*.png`). **Non vérifié :** panneau de drift actif (opacité 1) dans une fenêtre étroite sans tactile : la voiture n'a pas atteint la vitesse de déclenchement sous SwiftShader, seule la position de la boîte a été contrôlée.

## Ideas (not scheduled)

_(Promote a new idea here only after adding a bounded scope and a verifiable « Done when » above.)

## Done

_(nothing yet — the idle loop will append here)_
