# SP95

Jeu de conduite 3D jouable directement dans le navigateur : **conduite libre**, **drift**, **course**, **tours chrono** et **stunt en supermotard** sur une carte routière ouverte. La physique est faite maison (modèle de pneus + châssis rigide Rapier), le terrain, les bâtiments et les effets sonores sont générés à l'exécution ; la voiture, la moto, la pilote, les arbres, l'herbe et le mobilier urbain sont des modèles GLB. Le moteur, lui, joue des **prises de moteur à régime constant** : enregistrements réels pour six banques, et banques V12, flat-6, V8 et birotor synthétisées hors ligne par modèle source-filtre (voir `public/audio/engines/CREDITS.md`), plus deux prises de décharge turbo. Seules les étincelles sont dessinées par code.

## Jouer

- En ligne : **https://fhilejean-net.github.io/SP95/** (déployé par GitHub Actions à chaque push sur `main`).
- En local :

```bash
npm ci
npm run dev
# http://localhost:3000
```

Sur une machine modeste, ajouter `?fx=low` à l'URL : ombres et post-traitement sont désactivés, la résolution interne baisse.

La cadence est plafonnée à **60 images par seconde** : au-delà, l'écran recevait la même image beaucoup plus souvent et la carte graphique chauffait pour rien. `?fps=120` choisit une autre cible, `?fps=0` rend la main à l'écran (144 Hz et plus). Quand la machine n'y arrive pas, le moteur baisse la qualité par paliers — résolution interne, puis carte d'ombres à 1024², puis ombres coupées — au lieu de saccader.

## Contrôles

| Action | Clavier | Manette | Tactile |
| --- | --- | --- | --- |
| Accélérer | `Z` / `W` / `↑` | gâchette droite | bouton GAZ |
| Freiner / reculer | `S` / `↓` | gâchette gauche | bouton FREIN |
| Tourner | `Q`/`A`, `D` / `←` `→` | stick gauche | volant tactile |
| Frein à main (drift) | `Espace` | bouton A | bouton DRIFT |
| Embrayage / wheelie (moto) | `Espace` | bouton A | bouton WHEELIE |
| Stoppie (moto) | `S` très fort, en ligne droite | gâchette gauche | bouton FREIN |
| Caméra | glisser à la souris, molette | — | — |
| Changer de caméra | `C` | — | — |
| Réapparaître | `R` | — | — |
| Pause | `Échap` | — | — |
| Couper le son | `M` | — | — |
| Antipatinage on / off | `T` | — | — |
| ABS on / off | `B` | — | — |
| Baisser l'avant (moto) | `S` / `↓` (frein) | gâchette gauche | bouton FREIN |

La moto se lance depuis **Moto · supermotard stunt** dans le menu ou la pause. `Espace` (ou le bouton **WHEELIE** sous le compte-tours) donne le coup d'embrayage : le claquement de la poignée part avec le coup de piston qui lève l'avant. Ensuite l'accélérateur choisit l'angle **en continu** : à fond, le pilote monte jusqu'à la **bavette** (~74°) sans palier ni second appui — le « cran » à 44° qui obligeait à tenir ou à ré-appuyer sur Espace a disparu. La queue racle, fait des étincelles et paie un bonus, et c'est le frein qui repose la roue. Un freinage **très fort, guidon droit et à vitesse** déclenche un **stoppie** : l'avant plante, la roue arrière se lève jusqu'à ~31°, puis retombe dès qu'on relâche le frein ou que la vitesse baisse. Tourner le guidon pendant le stoppie fait pivoter la moto sur son contact avant et referme l'angle : l'avant n'a plus de réserve latérale. Une moto n'a pas de frein à main, donc `Espace` est l'embrayage sur deux roues et le frein à main sur quatre.

À l'arrêt, maintenir `S` fait **reculer la moto au pas** : le pilote pousse, les deux roues roulent (aucun patinage), la boîte affiche `R`, et lâcher le frein arrête net. `C` fait défiler les caméras : poursuite, poursuite serrée, capot, poste de conduite et pare-chocs. En glissant la souris, la caméra fait le tour du véhicule au lieu de le laisser sortir du cadre.

La boîte est automatique 6 rapports + marche arrière : maintenir le frein à l'arrêt enclenche la marche arrière, et l'accélérateur repasse en première dès que la voiture a fini de reculer. Les rapports se décident sur la **vitesse réelle de la caisse**, comme le capteur de sortie d'une vraie boîte, et non sur celle des roues motrices : en drift ou au démarrage, l'essieu arrière patine et lit le double de la vitesse réelle ; la boîte montait alors en quatrième au milieu d'un drift et faisait tomber le moteur hors de sa plage, ce qui vidait le drift de sa vitesse. L'antipatinage se coupe avec `T` ou depuis la pause (le témoin **TCS** du compte-tours s'éteint) : c'est indispensable pour tenir un drift ou un burnout. Le rupteur coupe l'injection par cycles de 140 ms au lieu de brider le couple. L'**ABS** se coupe de la même façon avec `B` (ou depuis la pause, témoin **ABS** à côté du TCS) : il dose la pédale pour garder la roue près du pic d'adhérence, et coupé les roues se bloquent — la voiture glisse et freine plus long.

## Showroom et atelier

Le menu et la pause ouvrent un **showroom** : une carte par voiture, et une fiche qui donne la puissance, le poids, le rapport ch/t, la transmission, une barre de grip et une barre d'appui — toutes calculées pour la voiture telle qu'elle sortirait de l'atelier avec le réglage en cours. Cliquer une carte la **charge pour de vrai** : dans le menu, elle tourne derrière la vitre du panneau. L'écran propose ensuite de **conduire** la voiture mise en avant, ou de la charger et de rester au showroom.

L'**atelier** ne s'occupe plus que des pièces : la voiture choisie, on la prépare catégorie par catégorie, et chaque choix est appliqué immédiatement et mémorisé dans le navigateur. Le même panneau prépare la **moto** quand on l'a sortie : moteur, démuliplication, pneus (cross, crampons tendres ou slicks) et suspensions, avec un résumé ch/t et des presets Série, Stunt, Enduro et Piste. Le réglage de la moto a son propre stockage : il ne touche pas celui des voitures.

| Voiture | Moteur | Poids | Empattement | Voie |
| --- | --- | --- | --- | --- |
| Voiture | Moteur | Poids | Empattement | Voie |
| Aventador LP700-4 | V12, 690 Nm, 8 250 tr/min | 1 575 kg | 2,75 m | 1,71 m |
| RX-7 FD3S | birotor turbo, 300 Nm, 8 000 tr/min | 1 310 kg | 2,45 m | 1,50 m |
| i20 N Rally2 | 1,6 L turbo, 420 Nm, 7 200 tr/min | 1 230 kg | 2,59 m | 1,74 m |
| Ford GT 2005 | V8 5,4 L, 680 Nm, 6 500 tr/min | 1 585 kg | 2,71 m | 1,62 m |
| 911 930 Turbo | flat-6 turbo, 400 Nm, 6 800 tr/min | 1 140 kg | 2,27 m | 1,45 m |
| AE86 Trueno | 4A-GE, 190 Nm, 7 800 tr/min | 940 kg | 2,40 m | 1,35 m |
| Civic Type R FK8 | 2,0 L turbo, 400 Nm, 7 000 tr/min | 1 380 kg | 2,70 m | 1,60 m |
| GR Yaris | 1,6 L turbo, 370 Nm, 7 200 tr/min | 1 285 kg | 2,56 m | 1,56 m |
| RS7 ABT | V8 biturbo, 900 Nm, 6 800 tr/min | 2 065 kg | 2,93 m | 1,66 m |
| Apollo IE | V12 6,3 L, 760 Nm, 8 500 tr/min | 1 250 kg | 2,70 m | 1,68 m |

| Catégorie | Choix |
| --- | --- |
| Moteur | série, reprogrammation Stage 1 (+12 %), Stage 2 (admission + échangeur, +24 %), Stage 3 (turbo hybride, +40 %) |
| Échappement | ligne d'origine, cat-back inox, ligne complète + collecteur — du couple, moins de poids, plus de tours |
| Poids | série, allègement (−55 kg), dépouillement (−120 kg) |
| Suspensions | série, sport, piste, rallye (grand débattement), drift |
| Pneus | route sport, semi-slick, drift (glisse progressive), tout-terrain (+45 % d'adhérence sur terre et herbe, −8 % sur bitume), **slick de course** (+39 % de mu, gomme tendre qui ne pardonne rien hors du bitume) |
| Direction | série, kit grand angle (crémaillère rapide) |

Chaque pièce est un **ratio du véhicule d'origine** : un Stage 3 ajoute 40 % de couple au V12 comme au 1,6 L, et la hauteur de caisse suit les suspensions de la voiture choisie. Le panneau affiche en direct la puissance, le poids et le rapport ch/t.

## Son

Le menu et la pause ouvrent **Son · mixage** : un fader par famille — général, moteur, admission, échappement, turbo, pneus, gravier, vent, effets — appliqué en direct et mémorisé dans le navigateur. `M` coupe tout sans toucher aux réglages. La **dump valve et le flutter sont sur le fader turbo**, avec le sifflement : on peut donc baisser tout le turbo d'un seul curseur, ou le monter si on aime l'entendre cracher.

Le moteur joue des **prises de moteur à régime constant**. Six banques sont des enregistrements réels : le V8 compressé de la Ford GT40 (Mustang Mach 1 et ralenti Galaxie), le six en ligne (BMW M Coupé pour la Supra et la R34), le V10 (Audi R8 et Huracán Performante pour la F1) et trois familles de quatre-cylindres (Hyundai Kona pour la Civic, la i20 N et la Yaris ; MX-5 atmosphérique pour la Trueno ; ralenti CR-Z Spoon et paliers MX-5 pour la CR-Z). Quatre banques sont **synthétisées hors ligne** par un modèle source-filtre, faute de palier réel tenu à régime constant dans les sources publiques : le V12 (Aventador et Apollo, référence Murciélago), le flat-6 (911 GT3 RS), le V8 cross-plane (RS7) et le birotor (RX-7 et RX-7 Veilside, référence RX-7 13B) ; aucun échantillon enregistré n'y est utilisé, la boucle fait un nombre entier de cycles d'allumage et son régime est exactement celui du palier (voir `public/audio/engines/CREDITS.md`). Chaque banque a une prise par palier utile, de son ralenti à son rupteur. Chaque prise dure 2,0 à 3,8 s et est encodée en **MP3 mono 44,1 kHz**, décodable par tous les navigateurs, iOS compris. La voiture joue les **deux prises qui encadrent le compte-tours**, à une vitesse de lecture proche de 1 : à 2 500 tr/min, la prise de 2 000 tourne 1,25 fois plus vite et celle de 3 000 0,83 fois moins vite, donc les deux sortent la même fréquence d'allumage. Le fondu se fait sur l'échelle logarithmique et à puissance constante, et toutes les prises d'une banque démarrent sur la même phase du fondamental ; le jeu aligne aussi la phase de la nouvelle prise sur celle qui joue déjà. Avant le bus moteur, la chaîne des prises donne du corps et du grain : un shelf à 110 Hz (+3,5 dB), un peaking à 2 800 Hz (−2,5 dB, Q 0,9) pour adoucir la zone nasale, puis une saturation douce (tanh) dont la drive monte avec le papillon et le régime, compensée en sortie pour garder le niveau. Cette chaîne est reproduite à l'identique dans le simulateur de `audio-preview.html`. Seule la banque de la voiture active est téléchargée et décodée (6 à 8 MP3), et deux sources moteur tournent au plus à la fois : les 57 boucles permanentes et le convolver qui saccadaient sur téléphone ont disparu.

C'est le défaut qui a été corrigé sur l'Aventador : l'ancienne table jouait un ralenti de quatre cylindres jusqu'à 2 800 tr/min, puis remplaçait cette boucle par une prise V12 jouée une octave en dessous. Le changement s'entendait à 2 500 tr/min.

Les prises réelles sont des **enregistrements de voiture réelle** publiés sur [Wikimedia Commons](https://commons.wikimedia.org) sous licence CC BY 3.0 ou sur Freesound (CC0 ou attribution) : Ford Mustang Mach 1 et ralenti Galaxie, BMW M Coupé six en ligne, Hyundai Kona et ralenti, Mazda MX-5, Honda CR-Z à échappement Spoon, Audi R8 et Lamborghini Huracán Performante Fi Exhaust. Chaque prise est découpée dans un passage réellement tenu à régime constant, écouté et mesuré un par un : toute source contenant musique, voix, montée en régime, coup de gaz ou changement de vitesse est jetée. Elle est assemblée à partir de morceaux stables recalés en hauteur et en phase, égalisée sur sa sonie mesurée, rééchantillonnée sur la hauteur cible, puis refermée par **repli continu** : un fondu enchaîné remplace la fin du fichier par son début, ce qui supprime le claquement de raccord sans imposer un nombre entier de cycles. Les prises sont enfin tournées pour que le fondamental d'allumage démarre à phase zéro. Leur hauteur réelle est mesurée après encodage et sert d'ancrage : le jeu la lit à la vitesse qui la fait allumer au régime demandé, sans la transposer. Le kart et la moto gardent les boucles de vinish.dev, converties en MP3 44,1 kHz.

Les quatre banques `v12` (Aventador, Apollo), `flat6` (911 GT3 RS), `v8` (RS7) et `rotary` (RX-7, RX-7 Veilside) ne contiennent **aucun échantillon enregistré** : aucune source publique ne livre de palier tenu sans musique, klaxon ou parasites pour ces architectures. Elles sont **synthétisées hors ligne** par un modèle source-filtre — train d'impulsions par allumage selon l'architecture (6, 4, 3 ou 2 par tour), tuyauterie à modes résonants fixes dont les modes aigus sont amortis, bruits synchronisés (bruits aigus réduits), dispersion de combustion, sous-ordres de vilebrequin, respiration lente aléatoire périodique, saturation douce et égalisation vers la courbe de référence du moteur visé. La boucle compte un nombre entier de cycles d'allumage : le raccord est exact et son régime vaut exactement le palier. Les réglages issus de l'écoute Gemini du 19 décembre 2026 sont détaillés dans `docs/gemini-engine-verdicts.md` (passage 6).

Les sources non conformes ont été écartées : la R34 (`GWgYGT9IM4E`) et la Skyline (`96H5NNx74rQ`) contiennent une musique de fond et ne servent plus au six en ligne, remplacé par une prise propre de BMW M Coupé ; la McLaren 765LT, l'Aventador SVJ, la Ford GT40 et la Honda S2000 sont écartées au profit des sources actuelles. La CR-Z prend le ralenti de la CR-Z à échappement Spoon et les paliers de la MX-5 (faute de paliers K24 stables) ; la 911, l'Aventador, l'Apollo, la RS7, la RX-7 et la RX-7 Veilside utilisent les banques synthétisées décrites dans `public/audio/engines/CREDITS.md` ; la F1 joue la banque V10 Audi R8 et Huracán Performante à cinq allumages par tour. À régime stable, le fondu entre les deux prises reste logarithmique et à puissance constante, avec alignement de phase ; les modulations artificielles (respiration de niveau, glissement du fondu, micro-variation de hauteur) ont été retirées du jeu et du simulateur.

Avant chaque livraison, `npm test` exécute `tests/audioDelivery.test.ts` (ou `npm run audio:verify`) : il vérifie que chaque MP3 est lisible sur téléphone (MPEG-1 Layer III mono 44,1 kHz, trames complètes), que chaque raccord de boucle ne produit ni claquement aigu, ni saut d'échantillon, ni trou de niveau, puis mesure **chaque prise de palier à régime constant** : la fréquence reste à ±6 % de l'ancrage (dérive, glissando, bord qui retombe et valeur aberrante au-delà de 0,25 refusés), le niveau ne troue pas et la fondamentale attendue est présente. Il contrôle aussi que le ralenti V12 tient sur 6 s. Il simule ensuite pour chacune des 16 voitures un **maintien à 3 000 tr/min** puis une montée en régime de 1 000 à 8 000 tr/min avec le fondu et l'alignement de phase du jeu ; l'écart au régime demandé doit rester sous 20 %, sans chute, sans saut d'octave ni montée en régime quand le régime est stable. Un auto-test vérifie qu'une prise qui glisse en hauteur, qui n'est pas sur le palier attendu, qui contient une montée en régime ou un changement de rapport est refusée, et un Chromium émulé en iPhone décode les 73 MP3 et en joue réellement 12 (une par banque, plus kart et moto). Un échec sur une seule voiture fait échouer `npm test` ; le rapport détaillé par voiture est produit par `scripts/verify-engine-delivery.py`. Les verdicts d'écoute Gemini par prise sont consignés dans `docs/gemini-engine-verdicts.md`.

La synthèse ne fait plus le moteur : elle reste à 4 % sous les prises, pour renforcer la fréquence d'allumage et servir de filet si un fichier manque. Elle ajoute aussi ce qu'une prise ne peut pas faire en direct : bruit mécanique (culbuteurs, chaîne), résonance d'admission et d'échappement qui suivent le régime, saturation douce, et un battement de demi-ordre plus marqué sur les V8 à vilebrequin croisé. Un filtre passe-bas s'ouvre avec la charge comme un papillon ; il n'y a plus de réverbération (le convolver a été retiré, il alourdissait le moteur audio sur téléphone). Le Ford GT garde un **compresseur volumétrique**, un souffle d'air filtré qui suit le régime, sans oscillateur aigu ; les turbos n'ont plus qu'un souffle d'admission, sans sifflet sinusoïdal. La CR-Z et la F1 n'ajoutent **aucun bruit de moteur électrique** — on ne l'entend pas dans la vraie vie — et les boîtes ne sifflent plus. La F1 joue un **V10 atmosphérique à cinq allumages par tour** (banque de la Huracán Performante) à la place du V6 turbo. Les pneus ont un **roulement de route** sous le crissement, qui suit la vitesse.

Les effets sont **propres à chaque voiture** :

| Voiture | Turbo | Compresseur | Électrique | Boîte | Pétarades |
| --- | --- | --- | --- | --- | --- |
| RS7 ABT | oui, biturbo | — | — | double embrayage | fortes |
| i20 N Rally2 | oui | — | — | séquentielle | anti-lag, les plus fortes |
| 911, Supra, R34, RX-7, FK8, Yaris | oui | — | — | manuelle | moyennes |
| Ford GT | — | oui | — | manuelle | rares |
| Aventador, Apollo | — | — | — | séquentielle | sèches |
| Trueno | — | — | — | manuelle | légères |
| F1 (V10) | — | — | aucun | séquentielle | très rares |
| CR-Z | — | — | aucun | automatique | aucune |
| Kart | — | — | — | aucune | aucune |

Le **fart de double embrayage** ne sort que sur la RS7 (et sur toute voiture dont la boîte est réglée en double embrayage) ; une séquentielle claque, une manuelle coupe l'allumage, et le kart ne fait aucun bruit de boîte. Les deux sons de turbo restent : le **« psh » de dump valve** synthétisé et les **deux prises de décharge** en « stu stu stu », alternées à chaque lever de pied. Le kart n'en joue aucun, puisqu'il n'a ni turbo, ni pétarade, ni bruit de boîte.

Les boucles tournent en boucle, mais **jamais à hauteur fixe** : leur vitesse de lecture suit le régime, et le fondu entre deux prises empêche le bourdon d'un enregistrement joué sous un moteur qui monte. Une prise est créée à son entrée dans le fondu et libérée à sa sortie : une seule boucle (ou deux en fondu) fait le moteur à un instant donné, avec un raccord en fondu continu et un démarrage aligné en phase.

- `turbo-flutter.mp3` et `turbo-flutter-2.mp3` — la **décharge du turbo en « stu stu stu »**, jouée en one-shot au lever de pied, avec la pression de suralimentation comme volume, en alternance entre les deux prises.
- `public/audio/engines/` — les **prises de moteur** en MP3 mono 44,1 kHz : enregistrements réels de Ford Mustang Mach 1 et Galaxie, BMW M Coupé, Mazda MX-5, Honda CR-Z à échappement Spoon, Hyundai Kona, Audi R8 et Lamborghini Huracán Performante, publiés sur Wikimedia Commons (CC BY 3.0) et Freesound (attribution) ; les banques V12, flat-6, V8 et birotor sont **synthétisées hors ligne** (aucun échantillon enregistré). Le kart et la moto gardent les trois boucles de [vinish.dev](https://vinish.dev/free-sound-effects/car-engine-loops), CC BY 4.0. Crédit complet et méthode dans `CREDITS.md`.
- `public/audio-preview.html` — page d'écoute des rendus : chaque prise est lisible seule, et un simulateur reproduit le fondu entre prises et le suivi de régime du jeu (voiture, curseur de régime, ralenti, montée en régime, rupteur). Accessible aussi depuis le panneau **Son** du menu. Seule la banque de la voiture active est téléchargée (6 à 8 MP3), et deux sources moteur tournent au plus en jeu.

Les pops and bangs ne sont plus un souffle filtré ni une rafale : chaque coup est une **détonation sourde et courte** (corps filtré bas vers 160-280 Hz, petite arête vers 750-1 500 Hz, coup de pression sinusoïdal qui tombe de 88 à 40 Hz). Au lever de pied, une à trois détonations espacées de 110 à 280 ms sortent selon le régime et la pétarade de la voiture, jamais huit d'affilée ; et le **fart de DSG** est une dent de scie dont la hauteur s'effondre à travers un passe-bas résonant, avec la claque des embrayages et un thump grave par-dessus. Une montée de rapport sous charge déclenche le fart puis un bang sur les voitures qui en ont, et le kart reste silencieux côté échappement.

Le lever de pied est détecté **au franchissement d'un seuil**, pas sur un saut d'une image à l'autre : les pédales sont lissées, donc l'ancien test (« plus de 55 % à l'image précédente, moins de 12 % maintenant ») ne se déclenchait jamais, et ni les pops ni le flutter ne sortaient. Un temps de garde de 0,9 s et une hystérésis empêchent une pédale qui tremble autour du seuil de mitrailler les pops en continu.

## Contenu

- **Carte ouverte** de 2 km × 2 km : ville quadrillée avec immeubles, ceinture routière de campagne avec dénivelé, zone industrielle avec un grand pad de drift, quais, arbres et collines. Les rues qui finissent en rase campagne se terminent sur un **rond de retournement** en béton au lieu d'un bord d'asphalte coupé net.
- **Route du Col** : un massif au sud-ouest, gravi par une route à **lacets** de 1,18 km — quatre épingles, pentes jusqu'à 14,5 % — qui débouche sur un plateau sommital aménagé en aire de drift. Départ au pied du col, ou directement au sommet, depuis le menu.
- **Boucle Rallye** : une spéciale en terre de 790 m dans les collines du sud-est, reliée à la ceinture par une piste en gravier. Départ « Rallye » dans le menu.
- **Circuit de Suzuka** : le tracé 2001 au complet — les esses, Degner, la hairpin, Spoon, le 130R, la chicane Casio et le **croisement en huit** — avec ses tribunes, ses stands, ses panneaux et son parc (grande roue, montagnes russes). Il a sa **propre carte** (`?map=suzuka`) : un plateau de campagne de 2,4 km entouré de collines, où la piste est **à l'échelle du modèle** (1 unité = 1 m — 8 m de large, 1,6 km de tour) au lieu d'être rétrécie. « Circuit · Suzuka » dans le menu y bascule, « Retour en ville » en revient — et le sol déborde du monde jouable de 80 m en **barrière rocheuse** à 50° : on ne peut plus sortir de la carte ni tomber dans le vide. Le modèle (12,5 Mo, meshopt + textures WebP embarquées, 183 000 triangles, 300 matériaux) **porte son propre relief** : sa dalle d'herbe, ses bacs à gravier et son asphalte sont échantillonnés au chargement sur une grille de 4 m, le terrain de jeu se tient juste **sous** cette surface — il ne peut donc jamais percer la piste — et se raccorde au terrain naturel par un **talus de 45 m** sur tout le pourtour. Un trimesh Rapier du modèle entier rend la piste praticable, et le revêtement se lit sous les roues : **asphalte** sur la piste, **terre** dans les bacs à gravier, herbe dans le parc.
- **Surfaces** : l'asphalte, la terre et l'herbe ne donnent pas la même adhérence. Sur la terre, le grip tombe à 62 % de celui du bitume, la résistance au roulement triple et l'angle de glissement de pic s'élargit : la voiture glisse plus tôt mais pardonne davantage. L'herbe est encore plus glissante (47 %). Les pneus tout-terrain compensent en partie cette perte.
- **Sol photographié** : l'herbe du terrain est une **photo de sol** (Poliigon, fournie par le propriétaire du dépôt) réduite à 1024 px, avec ses cartes de normale et de rugosité à 512 px — 400 Ko au total, servis depuis `public/textures/grass/`. Elle remplace la texture de bruit dessinée sur canvas et se répète tous les ~6 m.
- **Quartiers habités** : chaque rue ouverte est bordée de **maisons à toit de tuiles** (160 environ, toutes en `InstancedMesh`), et chacune des quinze impasses se termine sur un **commerce** avec auvent et enseigne lumineuse, planté juste derrière le rond de retournement et tourné vers le conducteur : le bout de la rue est une destination, plus un rond au milieu d'un champ. Les fenêtres s'allument chaudement (carte émissive dédiée) et chaque lampadaire du kit porte une tête lumineuse : les rues se lisent comme un village, pas comme un circuit entre deux champs.
- **Mobilier urbain** : lampadaires, feux tricolores, panneaux stop et de rue, passages piétons, chantiers (cônes, barrières, clôtures, balises) et bennes viennent du **City Kit Roads de Kenney** ; **436 pièces** placées le long des routes et aux carrefours, avec un collider pour celles que la voiture peut percuter.
- **Lignes électriques** : poteaux tous les 41 m sur l'accotement de la ceinture et de la route du Col, reliés par les câbles du kit étirés sur la portée.
- **Fumée de pneus** : une roue qui patine ou qui glisse émet de la fumée blanche sur le bitume et de la poussière ocre sur la terre et l'herbe, avec une densité qui suit le taux de glissement et la charge du pneu. En ligne droite, rien ne fume : c'est le patinage qu'on voit, pas la vitesse.
- **Dix voitures** : les dix modèles GLB du showroom, du V12 Apollo IE à la 911 Turbo de 1975. Chaque modèle est normalisé au chargement : le corps est centré sur l'empattement, les roues sont extraites et recentrées sur leurs moyeux pour tourner et braquer, l'échelle découle de l'empattement réel du modèle et le châssis suit ces mêmes cotes. Les modèles n'arrivent pas tous nez devant : chacun porte son **lacet** au registre, et la voiture de secours procédurale reste le filet de sécurité si un fichier manque. Le Mazda 787B n'est pas au showroom : son GLB est un maillage unique nommé « bodywithnowheels », treize primitives fusionnées sur toute la voiture — il n'y a aucun moyeu à extraire, donc ni échelle à mesurer ni points de contact à poser.
- **Tours chrono** : sur la carte du circuit, la conduite libre se roule au chrono. Une ligne est posée devant la sortie des stands ; le premier franchissement lance le tour, chaque tour repasse le plan dans le bon sens (fenêtre latérale de 14 m, rien à l'arrêt ni à contresens), et le panneau affiche le tour en cours, le dernier temps et le meilleur. Le meilleur tour de Suzuka est mémorisé dans le navigateur.
- **Pilote** : le GLB fourni est une femme debout, une main sur la hanche ; l'étirer sur un squelette deviné cassait la cuisse et laissait un bras dans le vide. Il est donc **découpé** au lieu d'être déformé : torse, tête, cuisses, tibias et bottes deviennent des pièces rigides qui pivotent autour des vraies articulations (hanche, genou, cheville), avec des rotules de cuir aux jonctions. Les bras, impossibles à sauver (un bras pendant, un bras sur la hanche), sont refaits en manches de cuir et **placés par IK à deux os** sur les poignées mesurées du guidon : les gants tiennent la barre, suivent le braquage et la baisse de fourche, et les bottes sont posées sur les repose-pieds. Le torse se penche sur le réservoir à l'accélération, se redresse au freinage et s'écrase en wheelie.
- **Supermotard** : un gros monocylindre de 68 Nm, 210 kg pilote compris, empattement 1,48 m, sur un modèle GLB de CRF. Les deux roues tournent (pneu compris : la carcasse du pneu avant est un nœud séparé dans le GLB, elle est remontée dans la roue) et l'**ensemble directionnel** — fourche, tés, guidon, garde-boue, étrier et roue — pivote autour de l'axe de direction réel, mesuré du moyeu au té supérieur. La moto suit la **pente** : les normales de contact des deux roues donnent le tangage et le roulis du sol, lissés et ajoutés au wheelie et à l'inclinaison. Les **suspensions** travaillent visiblement : le châssis s'écrase sur ses ressorts, le fourreau inférieur coulisse dans les tubes et ressort en wheelie, et la pilote accompagne le mouvement (penchée dans le virage, avancée sur le réservoir à l'accélération, en arrière au freinage). La **mise sur l'angle** est progressive — constante de temps à l'entrée, plus lente à la remise droite, plafond de vitesse angulaire — et le **grip latéral baisse avec l'angle** (cercle de frottement, ~72 % à l'angle maximum) : la moto élargit au lieu de tourner sur des rails. Le **wheelie** est un pendule autour du contact arrière : le coup d'embrayage (`Espace`) casse l'appui de la roue avant, l'accélérateur choisit l'angle en continu (gaz au fond : jusqu'à la bavette, sans palier intermédiaire), le frein repose. Passé le point d'équilibre (~53°) la moto bascule ; à ~71° la queue touche et la retient comme un wheeleur de stunt, et seule la poignée de frein la ramène. Le **stoppie** est le mouvement inverse : un freinage très fort en ligne droite fait pivoter la moto sur sa roue avant (jusqu'à ~31°), le ressort de rappel la repose dès que le frein se relâche ; braquer le guidon pendant le stoppie fait pivoter la moto sur l'avant et referme l'angle. Une bavette (au-delà de 71°) allume les **étincelles** sous le carénage arrière et rapporte des points, avec multiplicateur et combo comme le drift.
- **Score stunt** : la roue avant levée rapporte au prorata de l'angle et de la vitesse, le multiplicateur monte tant que le wheelie tient, et les points se bancarisent quand l'avant retombe. Un looping ou un choc perd la série. Le panneau remplace le score de drift dès qu'on est sur la moto.
- **Conduite libre** : départ au centre-ville, circulation libre, réapparition en cas de tonneau.
- **Drift** : score basé sur l'angle de dérive réel et la vitesse, multiplicateur qui monte tant que le dérapage continue, points perdus en cas de choc.
- **Course** : 2 tours sur la ceinture, 12 portiques de contrôle, compte à rebours, chrono au tour, meilleur tour sauvegardé en local.
- **HUD** : vitesse, **régime en tr/min avec la zone rouge de la préparation**, rapport, mini-carte, chrono, score de drift, messages.
- **Son** : moteur joué à partir de **prises à régime constant**, dont la vitesse de lecture suit le compte-tours et dont les deux prises voisines se fondent à puissance constante, filtre de charge, admission, échappement (plus bruyant avec la ligne d'atelier), turbo qui monte en pression, **flutter** et dump valve au lever de pied, **fart de boîte DSG** à chaque montée de rapport, **pops and bangs** à la décélération et au rupteur, **claquement d'embrayage** au coup de levier de la moto (frappe métallique + chaîne qui se tend), crissement de pneus sur le bitume, grondement de gravier et cailloux sur la terre, vent, impacts.

## Technique

- [Vite](https://vite.dev/) + TypeScript, [Three.js](https://threejs.org/) 0.186 pour le rendu, [Rapier](https://rapier.rs/) 0.21 (WASM) comme solveur de corps rigides.
- Simulation physique à **pas fixe de 120 Hz**, rendu découplé.
- **Modèle de pneus** : formule magique de Pacejka simplifiée, angle de dérive et taux de glissement combinés dans une ellipse de friction, sensibilité à la charge. Les forces sont appliquées au point de contact. La raideur de dérive (`B`) était dix fois trop forte : 1 % de glissement donnait déjà 80 % de la force de pic, donc une roue très légèrement trop lente freinait la voiture comme un étrier. Elle est maintenant réaliste, et la part latérale de l'effort est élargie pour qu'un pneu qui patine conserve son grip en virage au lieu de tout perdre d'un coup.
- **Châssis** : masse et suspensions tirées du réglage d'atelier, centre de gravité bas, 4 roues rayon-castées, ressorts/amortisseurs (débattement de 11 à 24 cm selon les suspensions), butées de compression progressives, barres anti-roulis avant/arrière, appui et traînée aérodynamiques, résistance au roulement.
- **Pneus** : chaque gamme a son coefficient d'adhérence *et* son angle de glissement de pic — les semi-slicks mordent tôt, les pneus drift encaissent des angles bien plus grands avant de décrocher. Les **tout-terrain** portent en plus un multiplicateur `looseGrip` appliqué hors bitume : ils perdent 8 % sur l'asphalte mais gagnent 45 % sur la terre et l'herbe, alors qu'ils étaient auparavant *moins* adhérents que les pneus de route jusque dans le gravier.
- **Aires de drift** : le pad de la zone industrielle est au niveau de la rue qui le dessert, et le plateau sommital au niveau du dernier lacet ; les deux sont nivelés, puis **re-nivelés après le creusement des routes**. Le col empile ses lacets : un lacet inférieur passe sous le sommet et son remblai de 32 m tirait le terrain 2 à 5 m sous le disque de béton, d'où la voiture qui passait à travers. Un cylindre mince donne en plus au béton sommital sa propre collision, pour que la dalle reste solide jusqu'au bord malgré le maillage grossier du terrain. L'asphalte, lui, gagne toujours sur le terrain : aucune route ne disparaît sous sa propre épaule.
- **Terrain du col** : la route est posée sur une plateforme taillée dans la pente (7,6 m à plat, remblai fondu sur 32 m) ; son profil est ajusté par un lissage sous contrainte de pente maximale, donc elle reste roulable et raccordée à la ceinture. Le terrain est aplati sous chaque route et sa hauteur est interpolée **le long du segment**, pas prise au point d'échantillonnage le plus proche : c'était la source des triangles d'herbe qui remontaient à travers l'asphalte dans les virages.
- **Direction** : la limite de braquage et la vitesse de la crémaillère baissent avec la vitesse pour éviter le tête-à-queue au moindre coup de volant sur autoroute, **sauf en contre-braquage** : dès que le volant tourne contre la glisse, toute la lock est disponible et la crémaillère accélère. C'est ce qui permet de rattraper un drift : avec 41° de braquage on tient jusqu'à ~35° d'angle, avec le kit grand angle (66°) jusqu'à ~55°.
- **Marche arrière** : sélectionnée à l'arrêt, limitée à ~27 km/h, l'accélérateur freine puis repasse en première ; le frein moteur s'oppose au sens de rotation réel des roues (il poussait auparavant la voiture en arrière).
- **Transmission** : courbe de couple, embrayage progressif au démarrage (le régime de lancement suit le pic de couple et laisse patiner jusqu'à ~55 km/h), boîte auto pilotée par la vitesse des roues motrices (un burnout sur place reste en première), rupteur à coupure cyclique, frein moteur, ABS, frein à main qui verrouille l'essieu arrière (le drift vient de la perte d'adhérence latérale, pas d'une animation).
- **Transmission intégrale** : chaque voiture a sa répartition avant/arrière (`driveFront`) — 40 % à l'avant sur l'Aventador, 50 % sur la i20 N Rally2, rien sur la RX-7. L'essieu avant est couplé par un embrayage, pas par un crabot : il porte sa propre inertie et une fraction de celle du moteur.
- **Inertie du volant moteur** : elle est répercutée sur les roues **dans la mesure où l'embrayage est fermé** et partagée entre les deux roues de l'essieu. Avant, chaque roue portait à elle seule l'inertie du moteur à travers la première (plus d'une tonne équivalente) et l'embrayage était considéré comme collé dès l'arrêt : toutes les voitures semblaient lourdes et lentes à s'élancer (Aventador : 5,5 s au 0-100, 3,4 s maintenant).
- **Contrôle de traction** : **roue par roue**, pas essieu par essieu. Avec un différentiel ouvert la roue intérieure délestée patine toujours la première, et un seul pneu qui patine emportait le grip latéral de tout l'essieu : c'est le « crabe », la voiture qui glisse en diagonale à 5 km/h avec le volant tourné. Chaque roue est plafonnée à la force que sa propre bande de roulement peut passer au glissement cible, puis corrigée proportionnellement au-delà. Il ne s'efface **que** au frein à main ou quand le joueur le coupe (`T`, bouton de la pause, témoin **TCS** éteint) : le couper dès 20° de glisse (comme avant) relâchait justement les quatre roues au moment où le rallye en a besoin, et le drift s'auto-entretenait. Coupé, il laisse le patinage libre — c'est ce qu'il faut pour un burnout ou pour tenir un angle.
- **Collision du châssis** : la caisse est un volume pour les murs, les bâtiments et les autres voitures, **pas un plancher**. Elle ignore le groupe de collision du sol tant que la voiture est sur ses roues (les pneus, eux, sont des raycasts) et ne reprend le terrain qu'au-delà de 53° de roulis, quand c'est bien la caisse qui touche. C'était le **« mur invisible »** : sous le plongeon du freinage, le nez entrait dans le maillage du terrain, et un châssis qui résout une pénétration contre un trimesh supprime toute la vitesse en un seul tick — jusqu'à 87 km/h perdus d'un coup.
- **Rendu** : ciel de Preetham + carte d'environnement PMREM, matériaux PBR (peinture vernie), ombres dynamiques qui suivent la voiture, brouillard de distance, MSAA du canvas, tone mapping ACES. Rendu direct à la canvas (pas de chaîne de post-traitement) : c'était la source de surcoût GPU et de frames noires. Le pixel ratio est plafonné à 1,25 et une régulation automatique baisse la résolution puis les ombres si la machine tient moins de 48 fps.
- **Fumée et étincelles** : deux `THREE.Points`, 420 bouffées (180 en `fx=low`) et 260 étincelles (120 en `fx=low`), textures dessinées sur canvas, taille, opacité et teinte par particule dans un shader ; aucun fichier ni appel de dessin supplémentaire par bouffée.
- **Moto** : le corps Rapier ne tourne qu'autour de l'axe vertical (le roulis et le tangage sont des états simulés), pour que les deux taches de contact restent exactement sous les roues dessinées. Le lacet est plafonné par le grip disponible avec une marge sous la limite de frottement (`v·ω ≈ 0,82 µg`, sinon la moto dérive comme une voiture), le roulis affiché en découle (`atan(v·ω/g)`), et le tangage suit un pendule autour du contact arrière que le pilote tient en modulant les gaz : l'appui de la roue avant verrouille l'équilibre à plat, le couple d'essieu casse cet appui, la consigne d'angle suit l'accélérateur (limitée par le couple disponible et par le grip de la surface) et le frein exerce un couple de rappel. Le couple envoyé à la roue arrière est plafonné par le cercle de frottement, sinon la moto patine à la limite sur l'herbe au lieu d'avancer. La géométrie visuelle s'articule en trois pivots — ligne de contact, roulis, wheelie — auxquels s'ajoutent le tangage et le roulis du terrain et la course des suspensions, afin qu'aucune pose ne décolle la roue arrière. Sur herbe et sur terre, la moto de cross garde un `looseGrip` de 1,35 et une résistance au roulement réduite : elle peut enfin poser sa roue hors du bitume.
- **Assets** : le terrain et les effets audio sont générés par code au chargement. La voiture sélectionnée, la moto, le pilote et la végétation sont chargées depuis `public/models/vehicles/`, `public/models/rider/` et `public/models/vegetation/`, les bâtiments depuis `public/models/buildings/`, le circuit depuis `public/models/tracks/`, le mobilier de rue depuis `public/models/kenney-city-roads/` (15 modèles GLB, une seule texture palette) et les prises de son depuis `public/audio/` (dont les prises de moteur par régime de `public/audio/engines/`), et la page d'écoute `public/audio-preview.html`. Les maisons, leurs toits, les commerces et les têtes de lampadaires sont des `InstancedMesh` : sept draw calls pour tout l'habitat. **Arbres et herbe** : les six arbres (deux feuillus basse définition, quatre bouleaux) et deux touffes d'herbe sont extraits du GLB, normalisés à un mètre et dessinés en `InstancedMesh` ; 780 arbres et 2 400 touffes en qualité normale (140 et 600 avec `?fx=low`), avec des colliders de tronc. Les touffes ne sont dessinées qu'autour de la voiture — 58 m de rayon, 320 touffes au plus, les plus proches d'abord : toutes à la fois, elles font treize millions de triangles par image et figent une carte graphique faible ; autour de la voiture, le total de la scène tombe de 18,3 à 5,7 millions. Les anciens arbres procéduraux (cylindre + icosaèdre) ont disparu : le modèle fourni les remplace partout. **Zones de forêt** : six bosquets de 55 à 100 m de rayon reçoivent un peu plus de la moitié des arbres, en semis gaussien (dense au centre, clairsemé aux bords) ; le reste borde les routes, la spéciale en terre et les prairies. Les bouleaux du GLB sont très clairs : leur albédo est baissé et légèrement réchauffé pour qu'ils ne ressortent plus en blanc sur l'herbe. Le GLB d'herbe utilise `KHR_materials_pbrSpecularGlossiness`, que three n'implémente pas : ses textures diffuses sont relues depuis le parseur et reconstruites en matériaux standards. Si un modèle ou un son manque, le jeu démarre quand même (voiture de secours, couche synthétique seule).
- **Modèles de voiture** : le chargeur (`render/carModel.ts`) cuit les transformations du GLB dans les géométries, applique le lacet qui amène le nez sur −Z, met les roues à l'échelle de l'empattement du châssis puis les recentre sur leurs moyeux ; la caisse est posée pour que les pneus touchent le même plan que les points de contact de la physique. Les roues sont trouvées par leur **nom** quand le modèle en porte un (`Wheel1A`, `bone_wheel_BL`, `rims#wheelBL`…), sinon par leur **forme et leur position** : rond, bas, dans un coin du modèle, et il faut que les quatre coins soient pourvus — c'est `render/wheels.ts`, testable hors navigateur. Changer de voiture recharge un modèle à la demande et libère l'ancien.
- **i20 N** : le fichier d'origine est un diorama de démonstration (deux voitures, socle, matériaux spec/gloss que three.js ne lit plus). `scripts/convert-i20.py` en extrait une seule voiture, sépare les quatre roues de la caisse (les étriers restent fixes), convertit les matériaux en métal/rugosité, supprime les tangentes inutiles et recompresse les textures : 21 Mo de glTF deviennent un GLB de 4,4 Mo.
- **Circuit** : le GLB est compressé en `EXT_meshopt_compression` (géométrie) et `EXT_texture_webp` (308 textures), tous deux **requis** — il faut donc `MeshoptDecoder` sur le `GLTFLoader`, sans quoi la piste n'arrive simplement pas. Les 183 000 triangles ne sont pas interrogés au raycast pour trouver le sol : leurs sommets sont rastérisés dans une grille de 4 m (la cote la plus basse par case, puis quelques passes de dilation qui bouchent les trous et étalent le talus vers l'extérieur), et c'est cette grille que le terrain de jeu consomme. Le collider est un **seul trimesh statique** de 550 000 indices, construit en ~250 ms, dans le groupe de collision du sol : les pneus mordent, la coque ignore. **Deux cartes** : `src/game/maps.ts` lit `?map=` une fois au chargement, et `layout.ts` en déduit la taille du monde, la grille de terrain, la place du circuit et les éléments de la ville (`villageFeaturesOn`). La carte de la ville n'a plus de circuit du tout — ni dalle, ni revêtement, ni emprise. La grille de terrain déborde du monde jouable de 80 m et s'y redresse en **barrière à 50°** (`layout.borderHeight`) : un mur-collider ne retient rien ici, la coque ne collisionne qu'avec le groupe `WORLD` et les roues lisent le sol au rayon sur le groupe `GROUND`.
- **Déterminisme** : la carte est générée avec une graine fixe ; elle est identique à chaque partie.

### Structure

```
src/
  main.ts              boucle de jeu, modes, caméra, audio, HUD
  physics/             pneus, transmission, véhicule et moto Rapier, dynamique du wheelie
  render/              voiture et moto procédurales, chargeurs GLB (voiture, moto, pilote), fumée, étincelles, matériaux, ciel
  core/                entrées clavier/manette/tactile, caméra
  game/                drift, stunt, course, HUD, audio (+ DSP, mixage, panneau), atelier voiture et moto, catalogues
  world/               terrain, routes, ville, mobilier de rue, végétation instanciée
tests/                 physique et logique de jeu (Node)
scripts/smoke.mjs      test de fumée navigateur (Playwright)
```

## Développement

```bash
npm ci
npm run dev        # serveur de dev
npm run build      # typecheck + build de production dans dist/
npm run preview    # sert le build
npm test           # 247 tests Node : pneus, boîte, rupteur, véhicule, suspension, drift, stunt, wheelie/lean de la moto, marche arrière, réglages, surfaces, tracé du col, aires de drift, fins de rues, adhérence roue par roue et contrôle de traction (on/off), départ arrêté, « crabe », pneus tout-terrain, collision du châssis, profils sonores par voiture, prises moteur, mixage audio et test de livraison audio (format téléphone, raccords, montée 1 000→8 000 tr/min)
npm run audio:verify  # relance seulement le test de livraison audio (Python 3 + numpy, scipy, soundfile requis)
```

Test navigateur (optionnel) :

```bash
npx playwright install chromium
npm run dev &
node scripts/smoke.mjs
```

Le test de fumée vérifie le démarrage, le menu, le chargement du modèle de voiture et ses cotes, le changement de voiture au showroom, le preset Chrono (slicks), le mobilier Kenney, les ronds de retournement, les **quartiers habités** (maisons et commerces), le **décodage des deux prises turbo**, la fumée au patinage, le **commutateur TCS**, le panneau de mixage (un fader par famille, mémorisation, réinitialisation), l'atelier (catégories, application d'une pièce), la conduite au clavier avec des roues qui tournent, le HUD (dont le compte-tours), le compte à rebours de la course, les départs sur le col, sur la spéciale en terre (surface « terre » confirmée, **sans wheelspin interminable**) et au sommet — dont la planéité et la solidité du béton sur tout le disque —, ainsi que le déclenchement des effets sonores. Il passe aussi sur la **moto** : HUD de stunt, inclination en virage, wheelie au bouton, bavette avec étincelles, frein qui repose l'avant, et retour à une voiture par l'atelier. Dans un environnement sans GPU, Chromium utilise SwiftShader : le rendu tourne alors à 1–2 fps et les contrôles temporels du test sont volontairement larges.

## Déploiement (GitHub Pages)

Le workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) construit le jeu, lance les tests et publie `dist/` à chaque push sur `main`.

1. Pousser sur `main`.
2. Le site est publié sur `https://<compte>.github.io/SP95/`.

Le build utilise la variable `GITHUB_PAGES=true` pour définir le `base` Vite sur `/SP95/`. L'étape `configure-pages` est lancée avec `enablement: true` : elle active Pages en mode « GitHub Actions » au premier déploiement, sans réglage manuel.

> **Dépôt privé :** GitHub Pages n'est pas disponible sur l'offre gratuite pour un dépôt privé. Le dépôt doit rester public pour que le déploiement fonctionne.

## Crédits

- **City Kit Roads 2.2** de [Kenney](https://www.kenney.nl) — licence [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Les modèles et leur licence sont dans `public/models/kenney-city-roads/`.
- **The Human Deer** de [ceeleste](https://sketchfab.com/ceeleste) — licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), source [Sketchfab](https://sketchfab.com/3d-models/the-human-deer-7644694337404bb18eb68e6b637740a1). C'est le cerf du col, dans `public/models/animals/` : normalisé à 3,4 m au chargement, pattes au sol, son animation d'origine jouée en boucle.
- **Hyundai i20** (« Hyundai I20 ») par [ANDREO12](https://sketchfab.com/ANDREO12) — licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), source [Sketchfab](https://sketchfab.com/models/c1f8bb74d4ef4ec9aa56a6ad159476c3) ; modifié (une seule voiture conservée, roues séparées, matériaux convertis, textures recompressées). L'attribution est conservée dans les métadonnées du GLB.
- **Prises de moteur** — enregistrements réels (Ford Mustang Mach 1, Ford Galaxie, BMW M Coupé, Mazda MX-5, Honda CR-Z à échappement Spoon, Hyundai Kona, Audi R8 et Lamborghini Huracán Performante) publiés sur Wikimedia Commons sous [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) et sur Freesound (CC0 ou attribution) ; les banques V12, flat-6, V8 et birotor sont synthétisées hors ligne par un modèle source-filtre (train d'impulsions d'allumage, modes résonants fixes, bruits synchronisés), sans aucun échantillon enregistré. Auteurs, sources de référence et méthode dans `public/audio/engines/CREDITS.md`. Prises réelles découpées à régime constant, recalées en hauteur, bouclées par repli continu, alignées en phase et égalisées en sonie ; toutes encodées en MP3 mono 44,1 kHz.
- **Boucles kart et moto** par [vinish.dev](https://vinish.dev/free-sound-effects/car-engine-loops) — licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), même crédit.
- **Lamborghini Aventador** — modèle « CAR Model » d'Ignition Labs, fourni par le propriétaire du dépôt. Licence à confirmer.
- **Mazda RX-7 FD** — modèle d'IvOfficial, fourni par le propriétaire du dépôt. Licence à confirmer.
- **Ford GT 2005** (`vecarz.com`), **Porsche 911 930 Turbo** (1975), **Toyota AE86 Trueno** (Project D), **Civic Type R FK8** (vaho-17), **GR Yaris** (2021), **Audi RS7-R ABT** (2022), **Apollo Project Evo** (2022) — modèles fournis par le propriétaire du dépôt, licence à confirmer.
- Les fichiers sources sont conservés dans `assets/` (dont `assets/source/` pour les archives) ; les modèles servis sont rangés par usage dans `public/models/vehicles/`, `public/models/rider/`, `public/models/buildings/` et `public/models/vegetation/`.

## Limites connues

- **Modèles fournis par l'utilisateur** : seule la i20 N porte une licence explicite (Sketchfab, CC BY 4.0) ; l'Aventador, la RX-7 et les huit modèles ajoutés au showroom n'en ont pas dans leurs fichiers. Vérifier les droits avant toute redistribution commerciale.
- La peinture d'atelier ne recolore pas les modèles texturés : la teinte vient de leurs textures.
- Pas de dégâts, pas d'adversaires IA pour l'instant.
- La ceinture, la route du col et la spéciale en terre sont des surfaces visuelles posées sur le terrain ; la physique roule sur le terrain aplati au niveau de la route (3 cm d'écart sur la plaine, 9 cm sur le col et le gravier). Les deux aires de drift, elles, ont leur propre collider au niveau du béton.
- **Feux arrière** : les trois modèles ont leurs feux peints dans la carrosserie (l'Aventador et la i20 n'ont aucun nœud de feu, la RX-7 n'a que ses optiques avant en matériau émissif). Ils ne s'allument donc pas au freinage : les rectangles émissifs ajoutés par-dessus flottaient derrière la caisse et ont été retirés.
- **Sons fournis** : les deux prises de décharge turbo de `public/audio/` viennent du propriétaire du dépôt ; leur licence n'est pas documentée. Les prises réelles (`v8gt`, `i6`, `i4civic`, `i4na`, `k24`, `v10`) sont sous CC BY 3.0 (Wikimedia Commons) ou attribution (Freesound) ; les quatre banques synthétisées (`v12`, `flat6`, `v8`, `rotary`) ne redistribuent aucun échantillon enregistré ; les boucles kart et moto sont sous CC BY 4.0 (vinish.dev). Le moteur dépend de ces fichiers : si une prise manque, les prises voisines prennent le relais ; la synthèse ne revient que si aucune prise n'est à portée de régime.
- Les textures de sol sont peintes par code : herbe, terre et asphalte se répètent, il n'y a pas de mélange de matériaux aux transitions.
- La spéciale rallye est une boucle : pas de chrono ni de copilote pour l'instant.
- Le col a des glissières au modèle fourni, posées là où le relief chute fortement (emplacements estimés, OSM ne les relève pas) ; la spéciale en terre n'en a pas : sortir de la route en épingle envoie la voiture dans la pente ou dans l'herbe (la touche `R` la remet sur la route).
- Le plateau sommital est volontairement nu : c'est une aire de drift, pas un village.
- Les performances dépendent du GPU : avec les maisons des quartiers en plus des immeubles, une carte intégrée peut descendre sous 60 fps (la régulation baisse alors la qualité toute seule).
- **Frein à main et fumée** : le contrôle de traction garde un départ en ligne droite propre, donc la fumée ne sort plus au simple démarrage : il faut un burnout (frein à main, ou antipatinage coupé avec `T`) ou une glisse.
- Testé automatiquement (physique + fumée navigateur) ; l'appréciation visuelle et le ressenti au volant restent à valider sur une vraie machine.
- **Boucle d'amélioration** : elle tourne dans la session de l'agent, pas dans un processus de fond. Rien ne se relance tout seul quand *aucune* session n'est ouverte (pas d'ordonnanceur ici) : c'est la session suivante qui reprend, et elle reprend sans qu'on lui raconte où le travail s'est arrêté.

## Agents

Deux skills vivent dans `skills/` pour un agent qui reprend ce dépôt (voir aussi `AGENTS.md` et `docs/backlog.md`) :

- **`session-recovery`** : la marche à suivre quand une session casse (runner redémarré, tour interrompu, worktree sale). Reprendre l'état sans refaire le travail déjà fait, ne jamais écraser les fichiers du propriétaire, et rendre la main avec un état vérifié.
- **`idle-improve`** : quoi faire quand l'agent n'a plus rien à faire. Il prend la première entrée de `docs/backlog.md`, améliore le jeu sur *un* point, le vérifie, le commit, et enchaîne — sans attendre de prompt.

La boucle n'a besoin d'aucune clé API ni d'aucun CLI externe : c'est l'agent lui-même qui l'exécute, dans son tour. `scripts/agent-loop.mjs` ne fait que garder l'état durable et refuser les gestes risqués :

```
node scripts/agent-loop.mjs                    # état, battement, prochaine entrée
node scripts/agent-loop.mjs --start            # réclame l'entrée (refusé si l'arbre est sale)
node scripts/agent-loop.mjs --beat --note "…"  # battement pendant le cycle
node scripts/agent-loop.mjs --finish --commit <sha> --note "…"
node scripts/agent-loop.mjs --blocked --reason "…"   # deux échecs sur la même cause
```

L'état vit dans `docs/agent-loop.md`, versionné : il survit à un runner tué et à un `git clone` ailleurs. Un battement de plus de 12 minutes sur un cycle `running` signale une session morte en plein travail — la suivante reprend cette entrée-là, pas la suivante du backlog.

## Crédits

- [Three.js](https://threejs.org/) — MIT.
- [Rapier](https://rapier.rs/) — Apache-2.0.
- Tous les autres contenus sont générés par le code de ce dépôt.
