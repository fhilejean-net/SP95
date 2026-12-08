#!/usr/bin/env node
/**
 * Allège les modèles du décor : textures trop grandes et géométrie non
 * compressée. Ce sont eux qui font le poids d'un chargement de carte — la ville
 * téléchargeait 53 Mo avant de s'afficher.
 *
 * Ce que la passe fait :
 *   - `dedupe` puis `prune` : doublons et primitives orphelines ;
 *   - textures ramenées sous `max` pixels de côté, encodées en WebP (le canal
 *     alpha est conservé : les planches d'herbe en dépendent) ;
 *   - rien sur la géométrie. La quantification de `meshopt` (`KHR_mesh_quantization`)
 *     laisse des positions entières que le nœud déquantifie ; or `buildings.ts`
 *     et `vegetation.ts` appliquent eux-mêmes `matrixWorld` aux positions
 *     (`applyMatrix4`), qui lirait alors des entiers comme des mètres.
 *
 * Ce qu'elle ne fait pas : ni `simplify`, ni `join`. Les nœuds et les matériaux
 * gardent leurs noms — c'est eux qui désignent les tours, les essieux, les
 * brins d'herbe.
 *
 *   node scripts/prep-world-models.mjs --dry     # ce que la passe gagnerait
 *   node scripts/prep-world-models.mjs --write   # réécrit les fichiers
 *   node scripts/prep-world-models.mjs --dump-textures artifacts/textures
 */
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune } from '@gltf-transform/functions';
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
];

const argv = process.argv.slice(2);
const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1] : null;
const write = argv.includes('--write');
const dump = argv.includes('--dump-textures')
  ? argv[argv.indexOf('--dump-textures') + 1] ?? 'artifacts/textures'
  : null;

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

const mb = (bytes) => `${(bytes / 1e6).toFixed(2)} Mo`;

/** Ramène chaque image sous `max` pixels de côté et l'encode en WebP. */
async function compressTextures(document, max, quality, dumpDir, label) {
  let before = 0;
  let after = 0;
  let resized = 0;
  const textures = document.getRoot().listTextures();
  for (const texture of textures) {
    const image = texture.getImage();
    if (!image) continue;
    before += image.byteLength;
    const meta = await sharp(Buffer.from(image)).metadata();
    const width = meta.width ?? 0;
    const height = meta.height ?? 0;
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
    } else {
      after += image.byteLength;
    }
  }
  return { before, after, resized, count: textures.length };
}

for (const entry of MODELS.filter((model) => !only || model.file.includes(only))) {
  if (!fs.existsSync(entry.file)) {
    console.error(`✗ ${entry.file} absent`);
    process.exitCode = 1;
    continue;
  }
  const before = fs.statSync(entry.file).size;
  const document = await io.read(entry.file);
  const triangles = document
    .getRoot()
    .listMeshes()
    .flatMap((mesh) => mesh.listPrimitives())
    .reduce((sum, primitive) => {
      const indices = primitive.getIndices();
      return sum + (indices ? indices.getCount() / 3 : 0);
    }, 0);

  await document.transform(dedup(), prune());
  if (entry.keep) {
    for (const node of document.getRoot().listNodes()) {
      if (node.getMesh() && !entry.keep.test(node.getName())) node.dispose();
    }
    await document.transform(prune());
  }
  const label = path.basename(entry.file, '.glb');
  const textures = await compressTextures(document, entry.max, entry.quality, dump, label);

  const out = write ? entry.file : path.join('/tmp', `dry-${path.basename(entry.file)}`);
  await io.write(out, document);
  const after = fs.statSync(out).size;
  console.log(
    `${entry.file}\n  ${mb(before)} → ${mb(after)}  (−${Math.round((1 - after / before) * 100)} %)` +
      ` · ${Math.round(triangles)} triangles · ${textures.count} textures ` +
      `(${mb(textures.before)} → ${mb(textures.after)}, ${textures.resized} redimensionnées)`,
  );
  if (!write) fs.rmSync(out, { force: true });
}
