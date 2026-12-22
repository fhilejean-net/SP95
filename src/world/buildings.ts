/**
 * The city's buildings, from the Sketchfab packs in public/models/buildings.
 *
 * Each pack is a small diorama: the skyscraper set is a row of miniature
 * towers, the other two are street blocks. Every top-level child is therefore
 * one building. It is baked into its own local space (base on y = 0, centred on
 * the footprint) and reused as an instanced prototype, so the whole town costs
 * a few dozen draw calls instead of a few hundred.
 *
 * The models that are only a facade — four walls with no back — get a massing
 * block behind them: a driver looking down the street sees the modelled front,
 * and the alley side stays solid instead of showing the inside of an empty
 * shell.
 *
 * La variété vient de trois ajouts, tous instanciés : une teinte par bâtiment
 * (verre bleu, pierre chaude, brique, grès), un soubassement de pierre à
 * l'échelle de la rue pour les tours et une couronne de toit (acrotère, édicule
 * technique, mât) qui casse la silhouette de boîte grise. Les façades de rue
 * gardent leur masse arrière, désormais collée au dos de la façade.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import RAPIER from '@dimforge/rapier3d-compat';
import { heightAt, nearestRoad } from './layout.ts';
import type { EnvironmentMaterials } from '../render/materials.ts';
import { loadGlb, prefetchGlb } from '../render/glbCache.ts';

const MODELS = `${import.meta.env.BASE_URL}models/buildings`;
/** Les deux packs de la ville, dans l'ordre où ils sont posés. */
const PACKS = ['skyline_towers.glb', 'street_fronts.glb'] as const;

/** One lot the town planner hands to the kit: footprint, height and ground. */
export interface BuildingLot {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  y: number;
}

export interface BuildingSummary {
  models: number;
  instances: number;
  triangles: number;
}

/**
 * Ce qu'un bâtiment posé offre au décor de rue (enseignes, vitrines, auvents).
 *
 * `faceX/faceZ` est le point au sol au milieu de la face tournée vers la route,
 * `outX/outZ` sa normale sortante et `halfWidth` la demi-largeur de cette face.
 * `podiumOut` est la profondeur du soubassement devant le nu de la façade : les
 * vitrines se posent sur le soubassement, pas derrière lui.
 */
export interface PlacedBuilding {
  x: number;
  z: number;
  kind: 'tower' | 'facade';
  protoName: string;
  height: number;
  baseY: number;
  yaw: number;
  footprintX: number;
  footprintZ: number;
  faceX: number;
  faceZ: number;
  outX: number;
  outZ: number;
  halfWidth: number;
  podiumOut: number;
}

/** Filled in by `buildBuildings`, read by the smoke test. */
export const BUILDINGS: BuildingSummary = { models: 0, instances: 0, triangles: 0 };

interface Part {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

type Look = 'glass' | 'warm' | 'stone' | 'facade';

interface Prototype {
  name: string;
  kind: 'tower' | 'facade';
  /** Famille de teintes : le verre ne se teinte pas comme la pierre. */
  look: Look;
  size: THREE.Vector3;
  parts: Part[];
}

const loader = new GLTFLoader();

/** Bakes one node of the pack into its own space, base at y = 0. */
function bake(node: THREE.Object3D): { parts: Part[]; size: THREE.Vector3 } | null {
  node.updateWorldMatrix(true, true);
  const group = new THREE.Group();
  node.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry.clone();
    geometry.applyMatrix4(mesh.matrixWorld);
    group.add(new THREE.Mesh(geometry, mesh.material as THREE.Material));
  });
  if (group.children.length === 0) return null;

  const box = new THREE.Box3().setFromObject(group);
  const size = box.getSize(new THREE.Vector3());
  // The dioramas ship with their own ground plane and a lamp post: neither is
  // a building, and both are far wider than they are tall.
  if (size.y < 0.6 || size.x < 0.4 || size.z < 0.4) return null;
  if (size.y < 10 && size.y / Math.max(size.x, size.z) < 0.12) return null;

  const centre = box.getCenter(new THREE.Vector3());
  for (const child of group.children) {
    (child as THREE.Mesh).geometry.translate(-centre.x, -box.min.y, -centre.z);
  }

  // One draw call per material: the tower shells are split into glass, frame
  // and roof, which all share the same texture atlas entry.
  const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const child of group.children) {
    const mesh = child as THREE.Mesh;
    const material = mesh.material as THREE.Material;
    const list = byMaterial.get(material) ?? [];
    list.push(mesh.geometry as THREE.BufferGeometry);
    byMaterial.set(material, list);
  }

  const parts: Part[] = [];
  for (const [material, geometries] of byMaterial) {
    const merged = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries, false);
    if (merged) parts.push({ geometry: merged, material });
    else for (const geometry of geometries) parts.push({ geometry, material });
  }

  return { parts, size };
}

async function loadPack(
  file: string,
  kind: Prototype['kind'],
  keep: (name: string) => boolean,
): Promise<Prototype[]> {
  let gltf;
  try {
    gltf = await loadGlb(loader, `${MODELS}/${file}`, 'high');
  } catch (error) {
    console.warn(`Pack de bâtiments indisponible : ${file}`, error);
    return [];
  }
  gltf.scene.updateMatrixWorld(true);
  // The packs wrap their content in a chain of empty roots (Sketchfab_model,
  // the .fbx node, RootNode): the buildings are the children of the last one.
  let container: THREE.Object3D = gltf.scene;
  while (container.children.length === 1) container = container.children[0];

  const prototypes: Prototype[] = [];
  for (const node of container.children) {
    if (!keep(node.name ?? '')) continue;
    const baked = bake(node);
    if (!baked) continue;
    for (const part of baked.parts) {
      const material = part.material as THREE.MeshStandardMaterial;
      if (material.map) {
        material.map.anisotropy = 4;
        material.map.needsUpdate = true;
      }
    }
    const name = node.name ?? file;
    prototypes.push({
      name,
      kind,
      look: lookFor(name, kind),
      size: baked.size,
      parts: baked.parts,
    });
  }
  return prototypes;
}

/** Classe un prototype par famille de teinte, d'après son nom dans le pack. */
function lookFor(name: string, kind: Prototype['kind']): Look {
  if (kind === 'facade') return 'facade';
  if (/glass|skyscraper/i.test(name)) return 'glass';
  if (/Residential/i.test(name)) return 'warm';
  return 'stone';
}

let cached: Prototype[] | null = null;

/**
 * Commande les deux packs avant que la ville les demande. Le terrain se
 * construit pendant le téléchargement, au lieu de l'attendre.
 */
export function prefetchBuildingKit(): void {
  // Priorité haute : les immeubles font partie de ce qu'il faut pour conduire.
  for (const file of PACKS) prefetchGlb(`${MODELS}/${file}`, 'high');
}

export async function loadBuildingKit(): Promise<Prototype[]> {
  if (cached) return cached;
  const [towers, fronts] = await Promise.all([
    loadPack('skyline_towers.glb', 'tower', (name) => !/^(Lamp|Plane)/.test(name)),
    loadPack('street_fronts.glb', 'facade', (name) => /[Bb]uild/.test(name)),
  ]);
  cached = [...towers, ...fronts];
  return cached;
}

/**
 * Palettes de teintes par famille. Une texture de tour est presque toujours
 * grise ou bleutée : la multiplier par une teinte chaude donne une pierre de
 * taille, une teinte froide un verre d'acier, sans repeindre le modèle.
 */
const TINTS: Record<Exclude<Look, 'facade'>, [number, number, number][]> = {
  glass: [
    [0.78, 0.9, 1.0],
    [0.72, 0.86, 0.92],
    [0.9, 0.94, 0.98],
    [0.66, 0.78, 0.9],
    [0.86, 0.9, 0.84],
  ],
  warm: [
    [1.1, 0.94, 0.78],
    [1.06, 0.86, 0.72],
    [1.04, 0.98, 0.9],
    [0.94, 0.86, 0.78],
    [1.0, 0.9, 0.8],
  ],
  stone: [
    [1.08, 1.02, 0.92],
    [1.0, 0.93, 0.84],
    [0.9, 0.94, 0.98],
    [1.04, 0.95, 0.86],
    [1.0, 1.0, 1.0],
    [0.96, 0.86, 0.78],
  ],
};

const FACADE_TINTS: [number, number, number][] = [
  [1.04, 0.9, 0.78],
  [0.98, 0.82, 0.7],
  [1.0, 0.96, 0.9],
  [0.86, 0.9, 0.94],
  [0.96, 0.86, 0.78],
];

const PODIUM_TINTS: [number, number, number][] = [
  [0.96, 0.86, 0.72],
  [0.88, 0.74, 0.62],
  [0.84, 0.84, 0.82],
  [1.0, 0.95, 0.87],
  [0.78, 0.68, 0.58],
];

interface DetailSpec {
  x: number;
  y: number;
  z: number;
  yaw: number;
  sx: number;
  sy: number;
  sz: number;
  tint: [number, number, number];
}

/**
 * Places the kit on the lots the planner produced. Returns the summary and the
 * placed footprints so the street decor can dress the road-facing faces.
 */
export async function buildBuildings(
  scene: THREE.Scene,
  world: RAPIER.World,
  mats: EnvironmentMaterials,
  lots: BuildingLot[],
  rand: () => number,
): Promise<BuildingSummary & { placed: PlacedBuilding[] }> {
  const prototypes = await loadBuildingKit();
  if (prototypes.length === 0) {
    console.warn('Aucun bâtiment modélisé : la ville reste en boîtes.');
    return fallbackBoxes(scene, world, mats, lots);
  }

  const towers = prototypes.filter((p) => p.kind === 'tower');
  const facades = prototypes.filter((p) => p.kind === 'facade');
  const picks = new Map<Prototype, { matrix: THREE.Matrix4; tint: THREE.Color }[]>();
  const masses: THREE.Matrix4[] = [];
  const plazas: THREE.BufferGeometry[] = [];
  const colliders: { x: number; y: number; z: number; yaw: number; hx: number; hy: number; hz: number }[] = [];
  const crowns: DetailSpec[] = [];
  const penthouses: DetailSpec[] = [];
  const masts: DetailSpec[] = [];
  const podiums: DetailSpec[] = [];
  const placed: PlacedBuilding[] = [];
  const recent: { x: number; z: number; proto: Prototype }[] = [];
  const tan = new THREE.Vector3(0, 1, 0);
  let triangleTotal = 0;

  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const matrix = new THREE.Matrix4();

  /** Tire un prototype sans répéter celui d'un bâtiment voisin. */
  const pickProto = (pool: Prototype[], lot: BuildingLot): Prototype => {
    const fallback = pool[0];
    for (let attempt = 0; attempt < 8; attempt++) {
      const candidate = pool[Math.floor(rand() * pool.length) % pool.length];
      const clash = recent.some(
        (entry) => entry.proto === candidate && Math.hypot(entry.x - lot.x, entry.z - lot.z) < 36,
      );
      if (!clash) return candidate;
    }
    return fallback;
  };

  for (const lot of lots) {
    // Tall lots become towers, low ones a modelled street wall. The scale is
    // capped by the lot on every axis, so nothing overhangs its block.
    const useTower = lot.h >= 21 || facades.length === 0;
    const pool = useTower ? towers : facades;
    if (pool.length === 0) continue;
    const proto = pickProto(pool, lot);
    recent.push({ x: lot.x, z: lot.z, proto });

    // A facade is thin along x and long along z: its width is driven by the
    // lot, not by the model's own footprint.
    const width = proto.kind === 'facade' ? Math.max(lot.w, lot.d) : lot.w;
    const uniform = Math.min(
      lot.h / proto.size.y,
      width / (proto.kind === 'facade' ? proto.size.z : proto.size.x),
      lot.d / proto.size.z,
    );
    const s = Math.max(0.1, uniform * 0.94);
    const height = proto.size.y * s;

    let yaw: number;
    if (proto.kind === 'facade') {
      const road = nearestRoad(lot.x, lot.z);
      const dx = road.x - lot.x;
      const dz = road.z - lot.z;
      // The modelled fronts look down their own +x.
      yaw = Math.hypot(dx, dz) > 0.5 ? Math.atan2(-dz, dx) : 0;
    } else {
      yaw = Math.floor(rand() * 4) * (Math.PI / 2);
    }

    const baseY = lot.y - 0.8;
    position.set(lot.x, baseY, lot.z);
    quaternion.setFromAxisAngle(tan, yaw);
    scale.set(s, s, s);
    const matrix = new THREE.Matrix4().compose(position, quaternion, scale);

    // Teinte : palette de la famille du prototype, avec un léger écart de
    // luminosité par bâtiment pour que deux tours jumelles ne se confondent pas.
    let tint: THREE.Color;
    if (proto.kind === 'facade') {
      const [r, g, b] = FACADE_TINTS[Math.floor(rand() * FACADE_TINTS.length)];
      const jitter = 0.94 + rand() * 0.12;
      tint = new THREE.Color().setRGB(r * jitter, g * jitter, b * jitter);
    } else {
      const palette = TINTS[proto.look as Exclude<Look, 'facade'>];
      const [r, g, b] = palette[Math.floor(rand() * palette.length)];
      const jitter = 0.95 + rand() * 0.1;
      tint = new THREE.Color().setRGB(r * jitter, g * jitter, b * jitter);
    }

    const list = picks.get(proto) ?? [];
    list.push({ matrix, tint });
    picks.set(proto, list);

    const footprintX = proto.size.x * s;
    const footprintZ = proto.size.z * s;
    const topY = baseY + height;
    let massingDepth = 0;
    if (proto.kind === 'facade') {
      // Behind the facade, capped so the block never spills onto the road. Le
      // bloc est collé au dos de la façade : centré à une demi-profondeur en
      // arrière, il ne laisse plus de vide entre le décor et sa masse.
      massingDepth = Math.min(14, Math.max(4, lot.d - footprintX));
      const back = new THREE.Vector3(-(footprintX / 2 + massingDepth / 2), 0, 0).applyAxisAngle(tan, yaw);
      const mass = new THREE.Matrix4().compose(
        position.clone().add(back),
        quaternion,
        new THREE.Vector3(massingDepth, height, footprintZ * 0.98),
      );
      masses.push(mass);
    }

    // --- Couronne de toit et silhouette ------------------------------------
    // Les tours du kit s'affinent vers le haut : une couronne à l'échelle du
    // pied déborde comme un chapeau trop large. Elle est donc posée à 78 % de
    // l'emprise, ce qui lit comme un étage en retrait, et non comme une dalle.
    // Sa teinte dérive de celle de l'immeuble : un chapeau de pierre blanche
    // sur une tour de verre bleu se voyait de loin.
    const shrink = proto.kind === 'facade' ? 0.985 : 0.78;
    const crownSX = footprintX * shrink + 0.18;
    const crownSZ = footprintZ * shrink + 0.18;
    const crownH = 0.6 + rand() * 0.5;
    crowns.push({
      x: lot.x,
      y: topY + crownH / 2 - 0.08,
      z: lot.z,
      yaw,
      sx: crownSX,
      sy: crownH,
      sz: crownSZ,
      tint: [
        Math.min(1.12, tint.r * 0.86 + 0.07),
        Math.min(1.12, tint.g * 0.86 + 0.07),
        Math.min(1.12, tint.b * 0.86 + 0.07),
      ],
    });

    // Soubassement de pierre à l'échelle de la rue : les tours s'assoient sur
    // un socle de 4 à 5 m, les façades de rue sur un bandeau haut de 3,7 m qui
    // porte vitrines et enseignes.
    const hasPodium = (proto.kind === 'tower' && height >= 14) || (proto.kind === 'facade' && height >= 7.5);
    let podiumOut = 0;
    if (hasPodium) {
      const [pr, pg, pb] = PODIUM_TINTS[Math.floor(rand() * PODIUM_TINTS.length)];
      if (proto.kind === 'tower') {
        podiumOut = 0.55;
        const podiumH = 4.2 + rand() * 0.9;
        podiums.push({
          x: lot.x,
          y: baseY + podiumH / 2,
          z: lot.z,
          yaw,
          sx: footprintX + podiumOut * 2,
          sy: podiumH,
          sz: footprintZ + podiumOut * 2,
          tint: [pr, pg, pb],
        });
      } else {
        podiumOut = 0.24;
        const fx = Math.cos(yaw);
        const fz = -Math.sin(yaw);
        podiums.push({
          x: lot.x + fx * (footprintX / 2 + 0.12),
          y: baseY + 1.85,
          z: lot.z + fz * (footprintX / 2 + 0.12),
          yaw,
          sx: 0.24,
          sy: 3.7,
          sz: footprintZ * 0.985,
          tint: [pr, pg, pb],
        });
      }
    }

    const hasPenthouse = rand() < 0.5;
    let penthouseX = lot.x;
    let penthouseZ = lot.z;
    let penthouseH = 0;
    if (hasPenthouse) {
      const px = (rand() - 0.5) * footprintX * 0.28;
      const pz = (rand() - 0.5) * footprintZ * 0.28;
      const rot = new THREE.Vector3(px, 0, pz).applyAxisAngle(tan, yaw);
      const shade = 0.4 + rand() * 0.16;
      const phH = 2.2 + rand() * 2.4;
      penthouseH = phH;
      penthouseX = lot.x + rot.x;
      penthouseZ = lot.z + rot.z;
      penthouses.push({
        x: penthouseX,
        y: topY + phH / 2 - 0.05,
        z: penthouseZ,
        yaw,
        sx: Math.min(crownSX * 0.62, footprintX * (0.3 + rand() * 0.2)),
        sy: phH,
        sz: Math.min(crownSZ * 0.62, footprintZ * (0.3 + rand() * 0.2)),
        tint: [shade, shade * 1.02, shade * 1.08],
      });
    }

    if (proto.kind === 'tower' && rand() < 0.28) {
      // Le mât sort du toit (ou de l'édicule technique s'il y en a un) : jamais
      // suspendu au-dessus du vide.
      const mastH = 4.5 + rand() * 8;
      const base = topY + (hasPenthouse ? penthouseH : -0.05);
      masts.push({
        x: penthouseX,
        y: base + mastH / 2,
        z: penthouseZ,
        yaw,
        sx: 0.26,
        sy: mastH,
        sz: 0.26,
        tint: [0.2, 0.2, 0.22],
      });
    }

    // --- Face tournée vers la route, pour les enseignes et vitrines ---------
    const road = nearestRoad(lot.x, lot.z);
    let outX: number;
    let outZ: number;
    let faceX: number;
    let faceZ: number;
    let halfWidth: number;
    if (proto.kind === 'facade') {
      outX = Math.cos(yaw);
      outZ = -Math.sin(yaw);
      faceX = lot.x + outX * (footprintX / 2 + podiumOut + 0.02);
      faceZ = lot.z + outZ * (footprintX / 2 + podiumOut + 0.02);
      halfWidth = footprintZ / 2;
    } else {
      // Tours : yaw multiple de 90°, donc les faces sont alignées sur les axes.
      const dx = road.x - lot.x;
      const dz = road.z - lot.z;
      const alongX = Math.abs(dx) >= Math.abs(dz);
      const odd = Math.abs(Math.cos(yaw)) < 0.5;
      const worldX = odd ? footprintZ : footprintX;
      const worldZ = odd ? footprintX : footprintZ;
      if (alongX) {
        outX = dx >= 0 ? 1 : -1;
        outZ = 0;
        faceX = lot.x + outX * (worldX / 2 + podiumOut);
        faceZ = lot.z;
        halfWidth = worldZ / 2;
      } else {
        outX = 0;
        outZ = dz >= 0 ? 1 : -1;
        faceX = lot.x;
        faceZ = lot.z + outZ * (worldZ / 2 + podiumOut);
        halfWidth = worldX / 2;
      }
    }
    placed.push({
      x: lot.x,
      z: lot.z,
      kind: proto.kind,
      protoName: proto.name,
      height,
      baseY,
      yaw,
      footprintX,
      footprintZ,
      faceX,
      faceZ,
      outX,
      outZ,
      halfWidth,
      podiumOut,
    });

    // A paved apron under every block: a tower standing straight on the grass
    // reads as a prop dropped on a lawn, the same tower on concrete reads as a
    // street. The apron follows the terrain vertex by vertex, so it cannot
    // float on one side of a slope.
    const apronDepth = proto.kind === 'facade' ? footprintX + massingDepth + 2 : footprintX + 2.6;
    const apronWidth = footprintZ + 2.2;
    const apron = new THREE.PlaneGeometry(apronDepth, apronWidth, 5, 5);
    apron.rotateX(-Math.PI / 2);
    apron.translate(proto.kind === 'facade' ? -massingDepth * 0.5 : 0, 0, 0);
    apron.rotateY(yaw);
    apron.translate(lot.x, 0, lot.z);
    const vertices = apron.getAttribute('position');
    const uvs = apron.getAttribute('uv');
    for (let i = 0; i < vertices.count; i++) {
      const vx = vertices.getX(i);
      const vz = vertices.getZ(i);
      vertices.setY(i, heightAt(vx, vz) + 0.05);
      uvs.setXY(i, uvs.getX(i) * (apronDepth / 7), uvs.getY(i) * (apronWidth / 7));
    }
    apron.computeVertexNormals();
    plazas.push(apron);

    const halfX = (footprintX * Math.abs(Math.cos(yaw)) + footprintZ * Math.abs(Math.sin(yaw))) / 2;
    const halfZ = (footprintX * Math.abs(Math.sin(yaw)) + footprintZ * Math.abs(Math.cos(yaw))) / 2;
    colliders.push({
      x: lot.x + (proto.kind === 'facade' ? -Math.cos(yaw) * massingDepth * 0.5 : 0),
      z: lot.z + (proto.kind === 'facade' ? Math.sin(yaw) * massingDepth * 0.5 : 0),
      y: baseY + height / 2,
      yaw,
      hx: halfX + (proto.kind === 'facade' ? Math.abs(Math.cos(yaw)) * massingDepth * 0.5 : podiumOut),
      hy: height / 2,
      hz: halfZ + (proto.kind === 'facade' ? Math.abs(Math.sin(yaw)) * massingDepth * 0.5 : podiumOut),
    });
  }

  const tintColor = new THREE.Color();
  for (const [proto, matrices] of picks) {
    for (const part of proto.parts) {
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, matrices.length);
      mesh.name = `city-${proto.name}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      for (let i = 0; i < matrices.length; i++) {
        mesh.setMatrixAt(i, matrices[i].matrix);
        mesh.setColorAt(i, matrices[i].tint);
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      scene.add(mesh);
    }
    const tris = proto.parts.reduce((sum, part) => {
      const index = part.geometry.getIndex();
      return sum + (index ? index.count : part.geometry.getAttribute('position').count) / 3;
    }, 0);
    triangleTotal += tris * matrices.length;
  }

  // --- Détails de toit et soubassements, en InstancedMesh -------------------
  const box = new THREE.BoxGeometry(1, 1, 1);
  const trimMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.06 });
  const podiumMaterial = mats.concrete.clone();
  podiumMaterial.color.setHex(0xffffff);
  podiumMaterial.roughness = 0.88;

  const instancedDetails = (
    specs: DetailSpec[],
    material: THREE.Material,
    name: string,
    tintMode: 'instance' | 'material',
  ): void => {
    if (specs.length === 0) return;
    const mesh = new THREE.InstancedMesh(box, material, specs.length);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i];
      position.set(spec.x, spec.y, spec.z);
      quaternion.setFromAxisAngle(tan, spec.yaw);
      scale.set(spec.sx, spec.sy, spec.sz);
      matrix.compose(position, quaternion, scale);
      mesh.setMatrixAt(i, matrix);
      if (tintMode === 'instance') {
        tintColor.setRGB(spec.tint[0], spec.tint[1], spec.tint[2]);
        mesh.setColorAt(i, tintColor);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    scene.add(mesh);
    triangleTotal += 12 * specs.length;
  };
  instancedDetails(crowns, trimMaterial, 'city-crowns', 'instance');
  instancedDetails(penthouses, trimMaterial, 'city-penthouses', 'instance');
  instancedDetails(masts, trimMaterial, 'city-masts', 'instance');
  instancedDetails(podiums, podiumMaterial, 'city-podiums', 'instance');
  if (podiumMaterial.map) podiumMaterial.map.repeat.set(2, 2);

  if (masses.length > 0) {
    // The massing block reuses the town's window material: a flat grey slab
    // behind a modelled facade reads as a bunker from the alley side.
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mats.buildingLow, masses.length);
    mesh.name = 'city-facade-masses';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    for (let i = 0; i < masses.length; i++) mesh.setMatrixAt(i, masses[i]);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    scene.add(mesh);
  }

  if (plazas.length > 0) {
    const merged = mergeGeometries(plazas, false);
    const mesh = new THREE.Mesh(merged ?? plazas[0], mats.concrete);
    mesh.name = 'city-plazas';
    mesh.receiveShadow = true;
    if (!merged) for (const geometry of plazas.slice(1)) scene.add(new THREE.Mesh(geometry, mats.concrete));
    scene.add(mesh);
  }

  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  quaternion.identity();
  for (const c of colliders) {
    quaternion.setFromAxisAngle(tan, c.yaw);
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(c.hx, c.hy, c.hz)
        .setTranslation(c.x, c.y, c.z)
        .setRotation({ x: quaternion.x, y: quaternion.y, z: quaternion.z, w: quaternion.w })
        .setFriction(0.7),
      body,
    );
  }

  BUILDINGS.models = prototypes.length;
  BUILDINGS.instances = colliders.length;
  BUILDINGS.triangles = Math.round(triangleTotal);
  return { ...BUILDINGS, placed };
}

/** Last resort: the flat instanced boxes the town used before the packs. */
function fallbackBoxes(
  scene: THREE.Scene,
  world: RAPIER.World,
  mats: EnvironmentMaterials,
  lots: BuildingLot[],
): BuildingSummary & { placed: PlacedBuilding[] } {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const mesh = new THREE.InstancedMesh(geometry, mats.buildingMid, Math.max(1, lots.length));
  mesh.count = lots.length;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < lots.length; i++) {
    const lot = lots[i];
    matrix.compose(
      new THREE.Vector3(lot.x, lot.y + lot.h / 2 - 1.2, lot.z),
      new THREE.Quaternion(),
      new THREE.Vector3(lot.w, lot.h, lot.d),
    );
    mesh.setMatrixAt(i, matrix);
  }
  mesh.computeBoundingSphere();
  scene.add(mesh);

  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  for (const lot of lots) {
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(lot.w / 2, lot.h / 2, lot.d / 2)
        .setTranslation(lot.x, lot.y + lot.h / 2 - 1.2, lot.z)
        .setFriction(0.7),
      body,
    );
  }
  BUILDINGS.models = 0;
  BUILDINGS.instances = lots.length;
  BUILDINGS.triangles = 12 * lots.length;
  return { ...BUILDINGS, placed: [] };
}
