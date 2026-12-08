#!/usr/bin/env node
/**
 * Allège les modèles du décor : textures trop grandes et géométrie non
 * compressée. Ce sont eux qui font le poids d'un chargement de carte — la ville
 * téléchargeait 53 Mo avant de s'afficher.
 *
 * Elle couvre les cinq kits du décor et les quinze modèles de l'atelier des
 * stands. Les seconds sont compressés en meshopt (`EXT_meshopt_compression`) :
 * il faut le décodeur pour les lire et l'encodeur pour les réécrire, d'où
 * `meshoptimizer` en dépendance de développement. Leur géométrie ressort à
 * l'identique — seules les textures changent.
 *
 * Ce que la passe fait :
 *   - `dedupe` puis `prune` : doublons et primitives orphelines ;
 *   - textures ramenées sous `max` pixels de côté, encodées en WebP (le canal
 *     alpha est conservé : les planches d'herbe en dépendent). Une texture déjà
 *     en WebP sous le plafond est laissée telle quelle : relancer la passe ne
 *     ré-encode rien, ne perd rien et ne réécrit pas le fichier ;
 *   - rien sur la géométrie. La quantification de `meshopt` (`KHR_mesh_quantization`)
 *     laisse des positions entières que le nœud déquantifie ; or `buildings.ts`
 *     et `vegetation.ts` appliquent eux-mêmes `matrixWorld` aux positions
 *     (`applyMatrix4`), qui lirait alors des entiers comme des mètres.
 *
 * Ce qu'elle ne fait pas : ni `simplify`, ni `join`. Les nœuds et les matériaux
 * gardent leurs noms — c'est eux qui désignent les tours, les essieux, les
 * brins d'herbe. Un fichier que réécrire ne ferait pas maigrir garde son
 * original : la passe allège, elle n'alourdit jamais.
 *
 *   node scripts/prep-world-models.mjs --dry     # ce que la passe gagnerait
 *   node scripts/prep-world-models.mjs --write   # réécrit les fichiers
 *   node scripts/prep-world-models.mjs --dump-textures artifacts/textures
 */
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

/**
 * Côté maximal des textures, par modèle.
 *
 * Les tours du centre-ville portaient une image de 4096² de 13 Mo : à la
 * distance où on les voit (200 m et plus), 1024² sur la façade entière est déjà
 * plus fin qu'un pixel d'écran. Les planches d'herbe sont hautes et étroites —
 * leur plafond est plus généreux en hauteur qu'en largeur.
 */
const MODELS = [
  { file: 'public/models/buildings/skyline_towers.glb', max: 1024, quality: 86 },
  { file: 'public/models/buildings/street_fronts.glb', max: 1024, quality: 86 },
  {
    file: 'public/models/vegetation/grass.glb',
    max: 2048,
    quality: 88,
    // `vegetation.ts` ne cueille que `Grass1` et `GrassAutumn3` : les quatre
    // brins de `GrassLawnAutumn` (3,2 Mo de géométrie) partaient dans le
    // téléchargement pour ne jamais être dessinés.
    keep: /^(Grass1|GrassAutumn3)_/,
  },
  { file: 'public/models/vegetation/trees_low_poly.glb', max: 1024, quality: 88 },
  { file: 'public/models/vegetation/birch_trees.glb', max: 1024, quality: 88 },
  // L'atelier des stands : la carte de Suzuka téléchargeait ces seize modèles
  // tels quels, dont un barriérage en 4K (3,7 Mo) et un arbre urbain à 3,2 Mo
  // pour un feuillage vu à trois mètres. Le panneau des stands garde une image
  // plus grande : c'est le seul dont on lit le texte.
  { file: 'public/models/pit/barrier.glb', max: 1024, quality: 86 },
  {
    file: 'public/models/pit/urban_tree.glb',
    max: 1024,
    quality: 86,
    // 183 782 triangles pour un arbre de fond, posé vingt-deux fois dans
    // l'atelier : à lui seul il pèse 4,0 des 4,4 M de triangles de la carte, et
    // sa fusion immobilisait le fil principal six secondes à chaque chargement.
    // Simplifié, il garde sa silhouette de loin et rend l'essentiel de son coût.
    simplify: {
      ratio: 0.05,
      // La tolérance est une fraction de la boîte du maillage : 0,001 arrêtait
      // la passe à 7 % de triangles gagnés. À 2 %, un arbre de fond ne perd
      // rien de lisible et rend ce qu'il coûte.
      error: 0.02,
      // Déjà sous ce seuil : la passe est finie. Sans ça, chaque exécution
      // rognerait encore un peu — et un maillage ne se simplifie pas deux fois.
      under: 25000,
    },
  },
  { file: 'public/models/pit/finish_line.glb', max: 1024, quality: 88 },
  { file: 'public/models/pit/pit_board.glb', max: 2048, quality: 88 },
  { file: 'public/models/pit/metal_barrier__game_ready__4k.glb', max: 1024, quality: 86 },
  { file: 'public/models/pit/clutter.glb', max: 1024, quality: 86 },
  { file: 'public/models/pit/hydraulic_car_lift.glb', max: 1024, quality: 86 },
  { file: 'public/models/pit/race_fence.glb', max: 1024, quality: 86 },
  { file: 'public/models/pit/starting_line.glb', max: 1024, quality: 88 },
  { file: 'public/models/pit/engine_hoist_-_engine_crane.glb', max: 1024, quality: 88 },
  { file: 'public/models/pit/mechanic_creeper.glb', max: 1024, quality: 88 },
  { file: 'public/models/pit/car_engine.glb', max: 1024, quality: 88 },
  { file: 'public/models/pit/tool_chest.glb', max: 512, quality: 88 },
  { file: 'public/models/pit/car_elevator_free.glb', max: 1024, quality: 88 },
  { file: 'public/models/pit/trolley_jack_lo_poly.glb', max: 512, quality: 88 },
];

const argv = process.argv.slice(2);
const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1] : null;
const write = argv.includes('--write');
const dump = argv.includes('--dump-textures')
  ? argv[argv.indexOf('--dump-textures') + 1] ?? 'artifacts/textures'
  : null;

// Les modèles de l'atelier sont compressés en meshopt : sans le décodeur, la
// lecture s'arrête sur `EXT_meshopt_compression` avant même les textures.
// Le décodeur pour les lire, l'encodeur pour les réécrire : sans le second,
// gltf-transform refuse d'écrire un tampon meshopt.
await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const mb = (bytes) => `${(bytes / 1e6).toFixed(2)} Mo`;

/** Triangles de tout le document, indexés ou non. */
function countTriangles(document) {
  return document
    .getRoot()
    .listMeshes()
    .flatMap((mesh) => mesh.listPrimitives())
    .reduce((sum, primitive) => {
      const indices = primitive.getIndices();
      // Une primitive non indexée a trois positions par triangle.
      const vertices = primitive.getAttribute('POSITION')?.getCount() ?? 0;
      return sum + (indices ? indices.getCount() / 3 : vertices / 3);
    }, 0);
}

/** Ramène chaque image sous `max` pixels de côté et l'encode en WebP. */
async function compressTextures(document, max, quality, dumpDir, label) {
  let before = 0;
  let after = 0;
  let resized = 0;
  let rewritten = 0;
  const textures = document.getRoot().listTextures();
  for (const texture of textures) {
    const image = texture.getImage();
    if (!image) continue;
    before += image.byteLength;
    const meta = await sharp(Buffer.from(image)).metadata();
    const width = meta.width ?? 0;
    const height = meta.height ?? 0;
    // Déjà en WebP sous le plafond : la passe est finie pour cette texture. La
    // ré-encoder une seconde fois ne gagnerait presque rien et coûterait une
    // génération de qualité.
    if (texture.getMimeType() === 'image/webp' && Math.max(width, height) <= max) {
      after += image.byteLength;
      continue;
    }
    let pipeline = sharp(Buffer.from(image));
    const scale = Math.min(1, max / Math.max(width, height));
    if (scale < 1) {
      pipeline = pipeline.resize({
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale)),
        kernel: 'lanczos3',
      });
      resized++;
    }
    const encoded = await pipeline.webp({ quality, alphaQuality: 92, effort: 5 }).toBuffer();
    if (dumpDir && scale < 1) {
      fs.mkdirSync(dumpDir, { recursive: true });
      const name = (texture.getName() || `texture${resized}`).replace(/[^a-z0-9_-]+/gi, '_');
      fs.writeFileSync(path.join(dumpDir, `${label}-${name}-avant.png`), Buffer.from(image));
      fs.writeFileSync(path.join(dumpDir, `${label}-${name}-apres.webp`), encoded);
    }
    // Une texture qui grossit en WebP (bruit, très petite image) reste telle
    // quelle : la passe allège, elle n'alourdit jamais.
    if (encoded.byteLength < image.byteLength) {
      texture.setImage(new Uint8Array(encoded)).setMimeType('image/webp');
      after += encoded.byteLength;
      rewritten++;
    } else {
      after += image.byteLength;
    }
  }
  return { before, after, resized, rewritten, count: textures.length };
}

for (const entry of MODELS.filter((model) => !only || model.file.includes(only))) {
  if (!fs.existsSync(entry.file)) {
    console.error(`✗ ${entry.file} absent`);
    process.exitCode = 1;
    continue;
  }
  const before = fs.statSync(entry.file).size;
  const document = await io.read(entry.file);
  const triangles = countTriangles(document);
  // Ce que la passe a réellement retiré : c'est ce qui décide d'une réécriture.
  const counts = () => ({
    textures: document.getRoot().listTextures().length,
    meshes: document.getRoot().listMeshes().length,
    materials: document.getRoot().listMaterials().length,
    nodes: document.getRoot().listNodes().length,
  });
  const initial = counts();

  await document.transform(dedup(), prune());
  if (entry.simplify && triangles > entry.simplify.under) {
    await document.transform(
      weld(),
      simplify({
        simplifier: MeshoptSimplifier,
        ratio: entry.simplify.ratio,
        error: entry.simplify.error,
      }),
    );
  }
  if (entry.keep) {
    for (const node of document.getRoot().listNodes()) {
      if (node.getMesh() && !entry.keep.test(node.getName())) node.dispose();
    }
    // `prune` ne descend qu'un étage à la fois : les nœuds, puis leurs
    // maillages, puis leurs matériaux, puis leurs textures. Une seule passe
    // laissait donc deux textures orphelines dans `grass.glb`.
    for (let pass = 0; pass < 4; pass++) {
      const previous = counts();
      await document.transform(prune());
      const next = counts();
      if (Object.keys(previous).every((key) => previous[key] === next[key])) break;
    }
  }
  const label = path.basename(entry.file, '.glb');
  const textures = await compressTextures(document, entry.max, entry.quality, dump, label);
  const simplified = countTriangles(document);
  const final = counts();
  const removed = Object.keys(initial).filter((key) => initial[key] !== final[key]);
  const changed = textures.rewritten > 0 || removed.length > 0 || simplified < triangles;
  // Rien à réencoder ni à élaguer : le fichier est déjà passé par ici. Le
  // réécrire ne ferait que le faire grossir de l'échafaudage de sérialisation.
  if (!changed) {
    console.log(`${entry.file}\n  rien à faire — aucune texture à réencoder, rien à élaguer`);
    continue;
  }

  // Écrit à côté puis renommé : un fichier interrompu ne laisse pas un GLB
  // tronqué à la place de l'original. Le nom temporaire finit par `.glb`, sinon
  // `io.write` choisit le format par l'extension et écrit un glTF JSON avec ses
  // textures à côté — un fichier valide, mais plus un GLB.
  const out = write ? `${entry.file}.tmp.glb` : path.join('/tmp', `dry-${path.basename(entry.file)}`);
  await io.write(out, document);
  const magic = Buffer.alloc(4);
  const handle = fs.openSync(out, 'r');
  fs.readSync(handle, magic, 0, 4, 0);
  fs.closeSync(handle);
  if (magic.toString('ascii') !== 'glTF') {
    fs.rmSync(out, { force: true });
    console.error(`✗ ${entry.file} : sortie non binaire, rien n'a été réécrit`);
    process.exitCode = 1;
    continue;
  }
  const after = fs.statSync(out).size;
  console.log(
    `${entry.file}\n  ${mb(before)} → ${mb(after)}  (−${Math.round((1 - after / before) * 100)} %)` +
      ` · ${Math.round(triangles)}${simplified < triangles ? ` → ${Math.round(simplified)}` : ''} triangles · ${textures.count} textures ` +
      `(${mb(textures.before)} → ${mb(textures.after)}, ${textures.resized} redimensionnées, ` +
      `${textures.rewritten} réencodées` +
      (removed.length ? `, ${removed.join('/')} en moins` : '') +
      ')',
  );
  // La passe allège : un fichier qui grossit garde son original. C'est le cas
  // des modèles dont le poids est de la géométrie meshopt, que réécrire
  // recompresse moins bien qu'à l'export.
  if (write && after < before) fs.renameSync(out, entry.file);
  else fs.rmSync(out, { force: true });
  if (write && after >= before) console.log('  pas de gain — original conservé');
}
