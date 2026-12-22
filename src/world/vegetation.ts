import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  CITY,
  COL_VILLAGE,
  DIRT_TRACKS,
  MASSIF,
  MOUNTAIN_MAP,
  MOUNTAIN_ROADS,
  SAMPLED_ROADS,
  SUMMIT,
  WORLD_SIZE,
  circuitEdgeDistance,
  heightAt,
  padEdgeDistance,
  roadClearance,
  surfaceAt,
} from './layout.ts';
import { GROUP_WORLD } from '../physics/vehicle.ts';
import { loadGlb, prefetchGlb } from '../render/glbCache.ts';
import { pickVisibleGrass } from '../render/grassLod.ts';

/**
 * Trees and grass from the two models the art folder ships.
 *
 * Both GLBs are authored at survey scale: the trees are hundreds of units tall
 * and every clump of grass sits at its own spot in the file. Each named tree is
 * therefore baked out on its own, normalised to one metre, and then drawn as an
 * instanced mesh. The grass uses the `KHR_materials_pbrSpecularGlossiness`
 * extension, which three does not implement, so its diffuse textures are read
 * from the parser and rebuilt as standard materials: otherwise the whole lawn
 * comes out white.
 */

const loader = new GLTFLoader();
const MODEL_ROOT = import.meta.env.BASE_URL;
/** Les trois modèles de la végétation, commandés ensemble. */
const VEGETATION_MODELS = ['trees_low_poly.glb', 'birch_trees.glb', 'grass.glb'] as const;

/**
 * Commande la végétation pendant que le terrain se construit : l'herbe pèse
 * encore plusieurs mégaoctets, et elle n'arrivait qu'après la ville.
 */
export function prefetchVegetation(): void {
  // Priorité basse : les arbres et l'herbe attendent la voiture, les immeubles
  // et le mobilier ; `buildVegetation` les promeut en priorité normale au
  // moment où il les attend.
  for (const file of VEGETATION_MODELS) prefetchGlb(`${MODEL_ROOT}models/vegetation/${file}`, 'low');
}

export interface VegetationSummary {
  trees: number;
  grass: number;
}

interface Part {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

interface Variant {
  parts: Part[];
}

interface Placement {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Copies a mesh into plain floats and folds its world transform into them. */
function bakeMesh(mesh: THREE.Mesh, transform: THREE.Matrix4): THREE.BufferGeometry {
  const source = mesh.geometry;
  const position = source.getAttribute('position');
  const normal = source.getAttribute('normal');
  const uv = source.getAttribute('uv');
  const count = position.count;

  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = position.getX(i);
    positions[i * 3 + 1] = position.getY(i);
    positions[i * 3 + 2] = position.getZ(i);
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  if (normal) {
    const normals = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      normals[i * 3] = normal.getX(i);
      normals[i * 3 + 1] = normal.getY(i);
      normals[i * 3 + 2] = normal.getZ(i);
    }
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  }
  if (uv) {
    const uvs = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      uvs[i * 2] = uv.getX(i);
      uvs[i * 2 + 1] = uv.getY(i);
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }
  if (source.index) {
    const src = source.index.array as ArrayLike<number>;
    const index = new Uint32Array(src.length);
    index.set(src as unknown as ArrayLike<number>);
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
  }

  geometry.applyMatrix4(transform);
  geometry.computeBoundingSphere();
  return geometry;
}

/** Bakes one named subtree into a one-metre-tall, ground-anchored variant. */
function extractVariant(node: THREE.Object3D): Variant | null {
  node.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(node);
  const height = box.max.y - box.min.y;
  if (!(height > 0.01)) return null;
  const centre = box.getCenter(new THREE.Vector3());
  const scale = 1 / height;
  const normalise = new THREE.Matrix4()
    .makeScale(scale, scale, scale)
    .multiply(new THREE.Matrix4().makeTranslation(-centre.x, -box.min.y, -centre.z));

  const parts: Part[] = [];
  node.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    parts.push({
      geometry: bakeMesh(mesh, new THREE.Matrix4().multiplyMatrices(normalise, mesh.matrixWorld)),
      material: mesh.material as THREE.Material,
    });
  });
  return parts.length > 0 ? { parts } : null;
}

function instance(
  scene: THREE.Scene,
  variant: Variant,
  placements: Placement[],
  name: string,
  shadows: boolean,
): void {
  if (placements.length === 0) return;
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();

  for (const part of variant.parts) {
    const mesh = new THREE.InstancedMesh(part.geometry, part.material, placements.length);
    mesh.name = name;
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      position.set(p.x, p.y, p.z);
      quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw);
      scale.setScalar(p.scale);
      matrix.compose(position, quaternion, scale);
      mesh.setMatrixAt(i, matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    scene.add(mesh);
  }
}

/**
 * L'herbe est dessinée autour de la voiture, pas partout.
 *
 * Toutes les touffes à la fois font treize millions de triangles par image :
 * une carte graphique d'ordinateur portable se fige, la page ne répond même
 * plus. Une touffe fait un mètre de haut ; à soixante mètres elle tient en
 * quelques pixels. Chaque image ne garde donc que les touffes proches, triées
 * par distance et plafonnées — voir `pickVisibleGrass`.
 */
interface GrassLayer {
  /** Une touffe est plusieurs maillages (feuilles, tiges) : ils partagent le tri. */
  meshes: THREE.InstancedMesh[];
  placements: Placement[];
  spots: { x: number; z: number }[];
}

const grassLayers: GrassLayer[] = [];
let grassHidden = false;
const grassMatrix = new THREE.Matrix4();
const grassPosition = new THREE.Vector3();
const grassQuaternion = new THREE.Quaternion();
const grassScale = new THREE.Vector3();
const grassYaw = new THREE.Vector3(0, 1, 0);
const grassPick: number[] = [];
/** Rayon de dessin de l'herbe, en mètres. */
export const GRASS_SIGHT = 58;
/**
 * Touffes dessinées par variété, et non par maillage : une variété compte deux
 * ou trois maillages, et le plafond vaut pour la touffe entière. Deux variétés
 * font donc 320 touffes au plus (une touffe ≈ 5 400 triangles).
 */
export const GRASS_MAX = 160;
/** Distance où la touffe commence à rétrécir, pour ne pas surgir d'un coup. */
const GRASS_FADE = 12;

function plantGrass(scene: THREE.Scene, variant: Variant, placements: Placement[], name: string): void {
  if (placements.length === 0) return;
  const spots = placements.map((p) => ({ x: p.x, z: p.z }));
  const meshes: THREE.InstancedMesh[] = [];
  for (const part of variant.parts) {
    const mesh = new THREE.InstancedMesh(part.geometry, part.material, placements.length);
    mesh.name = name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    // Aucune touffe avant la première mesure de distance : sinon la première
    // image porterait encore les treize millions de triangles.
    mesh.count = 0;
    // La sphère de la couche couvre toutes les touffes, y compris celles qui ne
    // sont pas dessinées : le tri par distance remplace le tri par caméra, et
    // une couche coupée ne doit pas être rappelée par le frustum.
    mesh.frustumCulled = false;
    scene.add(mesh);
    meshes.push(mesh);
  }
  grassLayers.push({ meshes, placements, spots });
}

/** Garde seulement l'herbe proche de la voiture. Appelé quelques fois par seconde. */
export function updateGrassLod(x: number, z: number): void {
  if (grassHidden) return;
  for (const layer of grassLayers) {
    const take = pickVisibleGrass(layer.spots, x, z, GRASS_SIGHT, GRASS_MAX, grassPick);
    for (let i = 0; i < take; i++) {
      const p = layer.placements[grassPick[i]];
      // Rétrécissement au bord du rayon : une touffe apparaît en grain de
      // quelques pixels, puis grandit à l'approche, au lieu de surgir entière.
      const distance = Math.hypot(p.x - x, p.z - z);
      const fade = Math.min(1, Math.max(0, (GRASS_SIGHT - distance) / GRASS_FADE));
      grassPosition.set(p.x, p.y, p.z);
      grassQuaternion.setFromAxisAngle(grassYaw, p.yaw);
      grassScale.setScalar(p.scale * (0.2 + 0.8 * fade));
      grassMatrix.compose(grassPosition, grassQuaternion, grassScale);
      for (const mesh of layer.meshes) mesh.setMatrixAt(i, grassMatrix);
    }
    for (const mesh of layer.meshes) {
      mesh.count = take;
      mesh.visible = take > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

/** Coupe (`true`) ou rend (`false`) toute l'herbe, dernier recours du gouverneur. */
export function setGrassHidden(hidden: boolean): void {
  grassHidden = hidden;
  for (const layer of grassLayers) {
    for (const mesh of layer.meshes) mesh.visible = !hidden && mesh.count > 0;
  }
}

/** Touffes réellement dessinées, pour le diagnostic. */
export function grassDrawn(): number {
  if (grassHidden) return 0;
  return grassLayers.reduce((sum, layer) => sum + (layer.meshes[0]?.count ?? 0), 0);
}

/**
 * Tree contact shadows.
 *
 * Without a shadow map (the `?fx=low` mode turns it off), a tree standing on
 * grass has no contact with the ground at all: the forest reads as cut-outs
 * pasted over the hill. One soft blob per tree, merged into a single mesh,
 * grounds them for one draw call — the only budget that mode can afford, since
 * switching the shadow map back on would re-render the whole scene into it.
 */
function blobTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  if (context) {
    const gradient = context.createRadialGradient(32, 32, 2, 32, 32, 31);
    gradient.addColorStop(0, 'rgba(255, 255, 255, 0.8)');
    gradient.addColorStop(0.5, 'rgba(255, 255, 255, 0.3)');
    gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 64, 64);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function contactShadows(
  placements: Placement[][],
  heights: number[],
  sun: THREE.Vector3,
): THREE.Mesh | null {
  // La tache s'allonge dans l'axe de l'ombre réelle : le soleil est bas, donc
  // elle part du tronc vers l'opposé du soleil.
  const along = new THREE.Vector2(sun.x, sun.z);
  if (along.lengthSq() < 1e-6) along.set(0, 1);
  along.normalize();
  const across = new THREE.Vector2(-along.y, along.x);

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const corners: [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];

  for (let v = 0; v < placements.length; v++) {
    const height = heights[v] ?? 10;
    for (const p of placements[v]) {
      const h = height * p.scale;
      const radius = h * 0.21;
      const shift = h * 0.26;
      const cx = p.x + along.x * shift;
      const cz = p.z + along.y * shift;
      const base = positions.length / 3;
      for (const [u, w] of corners) {
        const ax = along.x * u * radius * 1.45 + across.x * w * radius;
        const az = along.y * u * radius * 1.45 + across.y * w * radius;
        // Chaque coin suit le terrain : une tache plane s'enterrerait en amont
        // d'une pente et flotterait en aval, ce qui est pire que pas d'ombre.
        positions.push(cx + ax, heightAt(cx + ax, cz + az) + 0.06, cz + az);
        uvs.push((u + 1) / 2, (w + 1) / 2);
      }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  if (positions.length === 0) return null;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      map: blobTexture(),
      color: 0x0d1a10,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      // Le sens d'enroulement dépend de l'azimut du soleil : une seule face et
      // la moitié des taches disparaîtrait selon l'heure.
      side: THREE.DoubleSide,
    }),
  );
  mesh.name = 'tree-contact-shadows';
  mesh.renderOrder = 1;
  return mesh;
}

/**
 * The grass model's materials use specular-glossiness: rebuild them from the
 * diffuse texture and cut the alpha instead of blending, which keeps the tufts
 * out of the transparency sort and lets them cast shadows.
 */
async function grassMaterials(gltf: Awaited<ReturnType<GLTFLoader['loadAsync']>>): Promise<Map<string, THREE.Material>> {
  const json = gltf.parser.json as {
    materials?: {
      name?: string;
      extensions?: {
        KHR_materials_pbrSpecularGlossiness?: { diffuseTexture?: { index: number } };
      };
    }[];
  };
  const out = new Map<string, THREE.Material>();
  for (const material of json.materials ?? []) {
    const extension = material.extensions?.KHR_materials_pbrSpecularGlossiness;
    const name = material.name ?? '';
    if (!extension?.diffuseTexture) continue;
    try {
      const texture = (await gltf.parser.getDependency('texture', extension.diffuseTexture.index)) as THREE.Texture;
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      out.set(
        name,
        new THREE.MeshStandardMaterial({
          map: texture,
          // The scan is autumn-dry; a pale green tint ties it to the painted
          // terrain instead of reading as straw dropped on a lawn.
          color: 0xd6e2b4,
          alphaTest: 0.12,
          side: THREE.DoubleSide,
          roughness: 0.95,
          metalness: 0,
        }),
      );
    } catch {
      // A missing texture is not a reason to lose the grass.
    }
  }
  return out;
}

/** Arbres du corridor OSM placés sur le terrain relevé, avec le modèle existant. */
export async function buildMollendruzTrees(
  scene: THREE.Scene,
  locations: number[][],
  ground: (x: number, z: number) => number,
): Promise<number> {
  const gltf = await loadGlb(loader, `${MODEL_ROOT}models/vegetation/trees_low_poly.glb`);
  gltf.scene.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      material.side = THREE.DoubleSide;
      material.transparent = false;
      material.alphaTest = 0.1;
      material.depthWrite = true;
      material.needsUpdate = true;
    }
  });
  const node = gltf.scene.getObjectByName('tree4');
  const variant = node ? extractVariant(node) : null;
  if (!variant) throw new Error('Modèle d’arbre tree4 absent');
  const placements = locations.map(([x, z, scale], i) => ({
    x, z, y: ground(x, z), scale: scale * 12, yaw: (i * 2.399963) % (2 * Math.PI),
  }));
  // Un groupe par cellule donne au frustum une vraie chance d'écarter les
  // arbres éloignés au lieu de dessiner toutes les instances d'un coup.
  const cells = new Map<string, Placement[]>();
  for (const placement of placements) {
    const key = `${Math.floor(placement.x / 128)},${Math.floor(placement.z / 128)}`;
    const group = cells.get(key) ?? [];
    group.push(placement);
    cells.set(key, group);
  }
  for (const group of cells.values()) instance(scene, variant, group, 'mollendruz-trees', false);
  return placements.length;
}

export async function buildVegetation(
  scene: THREE.Scene,
  world: RAPIER.World,
  lowFx: boolean,
  sun: THREE.Vector3,
): Promise<VegetationSummary> {
  const [trees, birches, grass] = await Promise.all([
    loadGlb(loader, `${MODEL_ROOT}models/vegetation/trees_low_poly.glb`),
    loadGlb(loader, `${MODEL_ROOT}models/vegetation/birch_trees.glb`),
    loadGlb(loader, `${MODEL_ROOT}models/vegetation/grass.glb`),
  ]);

  // Leaf cards are alpha-cut in the source; blending them would sort badly at
  // distance and self-shadow into black blotches. The birches also ship with a
  // very pale bark and paper-white leaves: at the scale they are drawn here
  // they read as ghosts against the grass, so their albedo is pulled down and
  // warmed until they sit in the same light as the terrain.
  for (const gltf of [trees, birches]) {
    const birch = gltf === birches;
    gltf.scene.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      const material = mesh.material as THREE.MeshStandardMaterial;
      material.side = THREE.DoubleSide;
      material.transparent = false;
      // The birch cards are almost all transparent pixels: a high cut-off
      // leaves only the dark twigs and the tree reads as a burnt skeleton.
      material.alphaTest = 0.1;
      material.depthWrite = true;
      if (birch) {
        material.color.multiplyScalar(0.72);
        material.color.offsetHSL(0.015, 0.04, 0);
        material.roughness = 0.92;
      }
      material.needsUpdate = true;
    });
  }

  // --- Tree variants ------------------------------------------------------
  const treeVariants: { variant: Variant; height: number }[] = [];
  const treeSources: [THREE.Object3D | undefined, number][] = [
    [trees.scene.getObjectByName('tree4'), 12],
    [trees.scene.getObjectByName('tree6'), 8.5],
    [birches.scene.getObjectByName('birch-1'), 11],
    [birches.scene.getObjectByName('birch-2'), 9.5],
    [birches.scene.getObjectByName('birch-3'), 6.5],
    [birches.scene.getObjectByName('birch-4'), 10],
  ];
  for (const [node, height] of treeSources) {
    if (!node) continue;
    const variant = extractVariant(node);
    if (variant) treeVariants.push({ variant, height });
  }

  const rand = mulberry32(0x5f95);
  // Le col est une carte forestière : plus d'arbres, et surtout plus serrés.
  const treeCount = lowFx ? 140 : MOUNTAIN_MAP ? 1150 : 780;
  /** Les routes qui bordent la forêt : les rues, le col, les spéciales. */
  const roadside = [...SAMPLED_ROADS, ...MOUNTAIN_ROADS, ...DIRT_TRACKS];
  const placements: Placement[][] = treeVariants.map(() => []);
  const trunks: { x: number; y: number; z: number; height: number; radius: number }[] = [];
  const spacing: { x: number; z: number }[] = [];

  // Forests, not wallpaper: six groves spread over the map, each one dense
  // enough that driving through it feels like a wood. The rest of the trees
  // still line the roads and fill the meadows.
  const forests = Array.from({ length: 6 }, () => {
    const angle = rand() * Math.PI * 2;
    const radius = 180 + rand() * 560;
    return {
      x: Math.cos(angle) * radius,
      z: Math.sin(angle) * radius,
      radius: 55 + rand() * 45,
    };
  });

  let attempts = 0;
  let placedTrees = 0;
  while (placedTrees < treeCount && attempts < treeCount * 50) {
    attempts++;
    // The massif keeps its forest, but most trunks now line the roads and the
    // dirt stages: that is the landscape the player actually drives through.
    const roll = rand();
    let x: number;
    let z: number;
    if (MOUNTAIN_MAP && roll < 0.78) {
      // La forêt suit le tracé, plutôt que de se concentrer au centre de la carte.
      const road = MOUNTAIN_ROADS[0];
      const point = road.points[Math.floor(rand() * road.points.length)];
      const angle = rand() * Math.PI * 2;
      const radius = 12 + rand() * 65;
      x = point.x + Math.cos(angle) * radius;
      z = point.z + Math.sin(angle) * radius;
    } else if (roll < 0.55) {
      // Inside a grove: gaussian scatter around its centre keeps the middle
      // dense and the edge ragged, which is how a forest thins out.
      const grove = forests[Math.floor(rand() * forests.length)];
      const spread = grove.radius * Math.sqrt(-2 * Math.log(1 - rand() * 0.94));
      const angle = rand() * Math.PI * 2;
      x = grove.x + Math.cos(angle) * spread;
      z = grove.z + Math.sin(angle) * spread;
    } else if (roll < 0.78) {
      const angle = rand() * Math.PI * 2;
      const radius = 25 + rand() * 300;
      x = MASSIF.cx + Math.cos(angle) * radius;
      z = MASSIF.cz + Math.sin(angle) * radius;
    } else if (roll < 0.86 && roadside.length > 0) {
      const road = roadside[Math.floor(rand() * roadside.length)];
      const point = road.points[Math.floor(rand() * road.points.length)];
      const angle = rand() * Math.PI * 2;
      const radius = road.def.width * 0.5 + 9 + rand() * 52;
      x = point.x + Math.cos(angle) * radius;
      z = point.z + Math.sin(angle) * radius;
    } else {
      const angle = rand() * Math.PI * 2;
      const radius = 120 + rand() * 820;
      x = Math.cos(angle) * radius;
      z = Math.sin(angle) * radius;
    }

    if (Math.abs(x) > WORLD_SIZE / 2 - 30 || Math.abs(z) > WORLD_SIZE / 2 - 30) continue;
    // Le parc du circuit a ses propres arbres : pas de forêt plantée dessus.
    if (circuitEdgeDistance(x, z) < 0) continue;
    // La ville n'existe que sur sa carte : ailleurs, son emprise ne doit pas
    // creuser un rectangle sans arbres au milieu de la forêt.
    if (!MOUNTAIN_MAP && x > CITY.minX - 8 && x < CITY.maxX + 8 && z > CITY.minZ - 8 && z < CITY.maxZ + 8) continue;
    if (Math.hypot(x - SUMMIT.cx, z - SUMMIT.cz) < SUMMIT.radius + 9) continue;
    if (MOUNTAIN_MAP && Math.hypot(x - COL_VILLAGE.cx, z - COL_VILLAGE.cz) < COL_VILLAGE.radius + 8) continue;
    if (!MOUNTAIN_MAP && padEdgeDistance(x, z) < 9) continue;
    // The housing lots sit a few metres off the pavement: near the city a
    // trunk needs a much wider berth, or the canopy comes out of a roof.
    const nearCity =
      !MOUNTAIN_MAP &&
      x > CITY.minX - 60 &&
      x < CITY.maxX + 60 &&
      z > CITY.minZ - 60 &&
      z < CITY.maxZ + 60;
    if (roadClearance(x, z) < (nearCity ? 16 : 7)) continue;
    if (surfaceAt(x, z).kind !== 'herbe') continue;

    const y = heightAt(x, z);
    const gx = heightAt(x + 3, z) - y;
    const gz = heightAt(x, z + 3) - y;
    if (Math.hypot(gx, gz) / 3 > 0.72) continue;
    if (spacing.some((other) => (other.x - x) ** 2 + (other.z - z) ** 2 < 7 * 7)) continue;

    const variantIndex = Math.floor(rand() * treeVariants.length);
    const variant = treeVariants[variantIndex];
    const scale = variant.height * (0.78 + rand() * 0.5);
    placements[variantIndex].push({ x, y, z, yaw: rand() * Math.PI * 2, scale });
    spacing.push({ x, z });
    trunks.push({ x, y, z, height: scale * 0.8, radius: Math.max(0.18, scale * 0.028) });
    placedTrees++;
  }

  const names = ['tree4', 'tree6', 'birch-1', 'birch-2', 'birch-3', 'birch-4'];
  treeVariants.forEach((entry, i) => {
    instance(scene, entry.variant, placements[i], `trees-${names[i] ?? i}`, !lowFx);
  });

  // En qualité normale le soleil projette de vraies ombres ; en `?fx=low` il
  // n'y a pas de shadow map du tout, donc les arbres flottent. Les flaques de
  // contact ne sont ajoutées que dans ce cas, sinon elles doubleraient l'ombre.
  if (lowFx) {
    const blobs = contactShadows(
      placements,
      treeVariants.map((entry) => entry.height),
      sun,
    );
    if (blobs) scene.add(blobs);
  }

  // Trunks are solid: a forest you can drive through is wallpaper. One static
  // body carries every collider, so the broad phase sees a single island.
  if (trunks.length > 0) {
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    for (const trunk of trunks) {
      world.createCollider(
        RAPIER.ColliderDesc.cylinder(trunk.height * 0.5, trunk.radius)
          .setTranslation(trunk.x, trunk.y + trunk.height * 0.5, trunk.z)
          .setCollisionGroups((GROUP_WORLD << 16) | GROUP_WORLD),
        body,
      );
    }
  }

  // --- Grass --------------------------------------------------------------
  const materialMap = await grassMaterials(grass);
  const grassVariants: Variant[] = [];
  for (const name of ['Grass1', 'GrassAutumn3']) {
    const node = grass.scene.getObjectByName(name);
    if (!node) continue;
    node.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      const original = mesh.material as THREE.Material;
      const replacement = materialMap.get(original.name);
      if (replacement) mesh.material = replacement;
    });
    const variant = extractVariant(node);
    if (variant) grassVariants.push(variant);
  }

  const grassPlacements: Placement[][] = grassVariants.map(() => []);
  const grassCount = lowFx ? 600 : 2400;
  const roads = roadside;
  let placedGrass = 0;
  attempts = 0;
  while (placedGrass < grassCount && attempts < grassCount * 60) {
    attempts++;
    // Most tufts line the verges of the asphalt and dirt roads: that is where
    // the player sees them from the saddle. A few fill the meadows.
    const alongRoad = roads.length > 0 && rand() < 0.78;
    let x: number;
    let z: number;
    let referenceHeight: number | null = null;
    if (alongRoad) {
      const road = roads[Math.floor(rand() * roads.length)];
      const points = road.points;
      const i = Math.floor(rand() * points.length);
      const a = points[i];
      const b = points[(i + 1) % points.length];
      const tx = b.x - a.x;
      const tz = b.z - a.z;
      const length = Math.hypot(tx, tz) || 1;
      const side = rand() < 0.5 ? -1 : 1;
      const offset = road.def.width * 0.5 + 0.6 + rand() * 4.2;
      x = a.x + (tz / length) * offset * side;
      z = a.z + (-tx / length) * offset * side;
      referenceHeight = a.y;
    } else {
      const angle = rand() * Math.PI * 2;
      const radius = 30 + rand() * 380;
      x = -480 + Math.cos(angle) * radius;
      z = -420 + Math.sin(angle) * radius;
    }

    if (Math.abs(x) > WORLD_SIZE / 2 - 30 || Math.abs(z) > WORLD_SIZE / 2 - 30) continue;
    if (circuitEdgeDistance(x, z) < 0) continue;
    if (surfaceAt(x, z).kind !== 'herbe') continue;
    if (roadClearance(x, z) < 0.4) continue;
    const y = heightAt(x, z);
    if (referenceHeight !== null && Math.abs(y - referenceHeight) > 1.6) continue;
    const gx = heightAt(x + 2, z) - y;
    const gz = heightAt(x, z + 2) - y;
    if (Math.hypot(gx, gz) / 2 > 0.65) continue;

    const variantIndex = Math.floor(rand() * grassVariants.length);
    grassPlacements[variantIndex].push({
      x,
      y,
      z,
      yaw: rand() * Math.PI * 2,
      scale: 0.9 + rand() * 0.9,
    });
    placedGrass++;
  }

  grassLayers.length = 0;
  grassHidden = false;
  grassVariants.forEach((variant, i) => {
    plantGrass(scene, variant, grassPlacements[i], `grass-${i}`);
  });

  return { trees: placedTrees, grass: placedGrass };
}
