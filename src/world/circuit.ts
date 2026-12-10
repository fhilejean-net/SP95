/**
 * Le circuit de Suzuka (modèle 2001) posé dans les champs à l'est de la
 * ceinture. Le modèle porte son propre sol : dalles d'herbe, bac à gravier,
 * asphalte, avec ses collines (jusqu'à une quarantaine de mètres entre le point
 * bas et le point haut). Plutôt que d'aplatir le monde autour, on échantillonne
 * cette dalle au chargement et le terrain de jeu la suit, puis un trimesh Rapier
 * la rend praticable.
 *
 * Tout passe par le même balayage de sommets : pas de raycast, une dalle de
 * 1,8 million de triangles répondrait en minutes.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import RAPIER from '@dimforge/rapier3d-compat';
import {
  CIRCUIT,
  CIRCUIT_FADE,
  naturalHeightAt,
  terrainBaseHeight,
  type SurfaceKind,
} from './layout.ts';
import { GROUP_GROUND, GROUP_WORLD } from '../physics/vehicle.ts';
import { buildSuzukaTrees } from './circuitTrees.ts';
import { createAsphaltTexture } from '../render/materials.ts';
import { loadGlb, prefetchGlb } from '../render/glbCache.ts';
import {
  buildRoadMesh,
  buildRoadSurface,
  smoothRoadSurface,
  trimLooseOnTrack,
  trimPhantoms,
  type RoadSurface,
} from './roadSurface.ts';

// BASE_URL garde le modèle résolvable sous /SP95/ sur GitHub Pages ; en test
// Node, import.meta.env n'existe pas et le chemin retombe sur la racine.
const BASE = import.meta.env?.BASE_URL ?? '/';
const CIRCUIT_URL = `${BASE}models/tracks/suzuka-2001.glb`;

/** Pas de la grille d'échantillonnage de la dalle, en mètres monde. */
const SAMPLE_STEP = 4;
/**
 * Le terrain de jeu se tient sous la dalle : seule la surface du modèle est
 * visible, et le sol de secours ne doit jamais percer au travers. À 0,3 m il
 * perçait : l'herbe du terrain remontait à travers l'asphalte en plaques qui
 * clignotaient sous les roues et faisaient buter la voiture sur du vide.
 *
 * À 1,2 m la marge creusait une tranchée visible entre la piste et les murs, et
 * la voiture y tombait en se prenant un mur : 0,3 m suffisent, puisque la cote
 * d'une case est déjà le minimum de tout son voisinage.
 */
const GROUND_MARGIN = 0.3;
/**
 * La cote d'une case est aussi prise dans son voisinage : le terrain est
 * échantillonné tous les ~6 m et la dalle tous les 4 m, donc une interpolation
 * entre deux nœuds peut passer au-dessus de la dalle à côté d'une marche
 * (muret, vibreur, escalier de tribune), ou *par-dessus* un passage étroit — les
 * deux pistes du croisement en huit se superposent, et la route du dessus
 * faisait tenir le terrain à son niveau au-dessus de celle du dessous : 3,3 m
 * d'herbe en travers de la piste. Le voisinage doit donc couvrir au moins une
 * maille de terrain de rayon (±2 cases de 4 m pour ~6 m de maille).
 */
const GROUND_WINDOW = 2;
/**
 * Décor à plat posé *sur* la piste : épaisseur et emprise maximales d'une
 * plaque, et hauteur à partir de laquelle elle flotte au-dessus du sol. Une
 * plaque plus épaisse qu'un vibreur est un ouvrage, pas un marquage ; une plaque
 * de plus de 80 m est un revêtement, pas un décor. 0,12 m est l'ordre du défaut
 * de fabrication de ces tuiles photo : en dessous, la plaque et l'asphalte sont
 * à la même cote et il n'y a rien à corriger.
 */
const DECAL_MAX_THICK = 2.5;
const DECAL_MAX_SPAN = 80;
const DECAL_LIFT = 0.12;
/**
 * Passes de comblement : les premières bouchent les trous de la dalle, les
 * suivantes étalent le raccord de CIRCUIT_FADE mètres autour d'elle.
 */
const HOLE_PASSES = 3;
const FADE_PASSES = Math.ceil(CIRCUIT_FADE / SAMPLE_STEP) + HOLE_PASSES;
/**
 * Bande de cases ajoutée *autour* de l'emprise du modèle. Sans elle, le talus
 * de raccord tombait dans la première case du terrain naturel : la grille
 * interpolait d'un coup du niveau de la dalle (plus d'un mètre sous la piste)
 * au relief des collines, et cette pente ressortait à travers le pourtour du
 * circuit.
 */
const CELL_MARGIN = FADE_PASSES + 1;

/**
 * Textures qui portent de l'asphalte roulable. `roadd` est la dalle de la
 * ligne droite des stands : sans elle dans la liste, elle gardait son matériau
 * d'origine, un aplat noir qui avalait la piste au départ de Suzuka.
 */
const ASPHALT_IMAGES = /^(road0[1-7]|roadx|roadd|pitroad|grdr|grdrtop|groove00|skidslong)$/;
/**
 * Tuiles d'asphalte qui font *la piste* — celles qu'on repose en trame unique.
 * Les vibreurs (`grdr`), les bandes de gomme (`groove00`, `skidslong`) et les
 * bacs à gravier gardent leur texture : ce sont des décors, pas du revêtement.
 */
const TRACK_IMAGES = /^(road0[1-7]|roadx|roadd|pitroad)$/;
/**
 * Une répétition d'asphalte tous les 10 m. Le grain du carreau se réduit en gris
 * uni à distance ; plus la trame est large, moins l'œil peut compter les
 * répétitions en enfilade sur une ligne droite.
 */
const TRACK_TILE = 10;
/**
 * En dessous de cette image, une grande surface n'est plus une matière : le
 * modèle en a quinze à soixante-quatre pixels étalées sur des centaines de
 * mètres (terrassements, glissières, murs du pont), et à l'échelle réelle elles
 * se lisent comme un bloc vide.
 */
const RETILE_MAX_PIXELS = 128 * 128;
/** Taille au-delà de laquelle une texture de quelques pixels est étirée. */
const RETILE_MIN_SIZE = 8;
/** Répétition des textures retuilées, en mètres. */
const RETILE_METRES = 4;
/** Bac à gravier et terre : ça freine, ça ne tient pas. */
const LOOSE_IMAGES = /^(rf_sand01|rf_sand02|sand|gravel|rmbl)/;
/** Tout ce qui porte le sol du modèle (herbe, eau, sable, asphalte). */
const GROUND_IMAGES = /^(grass|green|sand|rf_|water|rmbl|road0[1-7]|roadx|roadd|pitroad|grdr|groove|skid)/;
/**
 * Décors posés à plat par-dessus le dallage photo : la gomme de la trajectoire
 * (`groove00`, `skidslong`) et les traces de pneus (`tyres_add`). Ils étaient
 * écrits pour le dallage d'origine ; sur la piste uniforme ils se lisent comme
 * une texture cassée étalée sur l'asphalte, et leur place dans le collider
 * faisait buter les roues dessus. La piste uniforme les remplace : masqués.
 */
const OVERLAY_IMAGES = /^(groove00|skidslong|tyres_add)/;
/**
 * Le maillage `suzuka_2001_groove` porte la gomme et la trajectoire : ses
 * matériaux (`skidmark2`, `skidmark`, `groove`) n'ont **aucune image**. La règle
 * par image ne les voyait donc pas, et ce voile noir restait posé sur la piste,
 * cachant l'asphalte refait. On les masque aussi par nom de matériau.
 */
const OVERLAY_MATERIALS = /^(groove|skidmark)/i;
/**
 * Primitives que le fichier laisse sans image ou qui portent une texture de
 * repérage — planche d'étiquettes `node`, panneau stop, bande `line4` — et qui
 * se lisent comme des blocs défectueux posés dans le décor ou sur la piste.
 * Masquées, elles sortent du rendu **et** du collider.
 */
const HIDDEN_PRIMITIVES = new Set([
  'towerdisplay2',
  // Planche d'étiquettes de l'export (« TOP », « FRONTAL », sens interdit) :
  // de simples cubes de repérage, dont un de deux mètres au milieu de la route
  // sous le pont, qui envoyait la caisse dans les airs. Hors rendu et collider.
  'NODE.001',
  ...Array.from({ length: 11 }, (_, index) => `BOX${String(index + 1).padStart(2, '0')}`),
  // Bande noire à plat sur la voie des stands. Le relevé au pixel a montré que
  // c'est `line4`, posé 7 cm au-dessus de l'asphalte, qui la dessine ; les
  // repères blancs du quadrillage (`grid`) restent donc dessinés.
  'line4',
]);

/** Groupes de collision du terrain : les pneus mordent, la coque ignore. */
const GROUND_GROUP = (GROUP_GROUND << 16) | 0xffff;

/**
 * Hauteur du bas-côté sous le bord de l'asphalte, en mètres. La surface
 * hors-piste est une trame de collision distincte : elle doit passer *sous* la
 * piste là où les deux se recouvrent, sinon la roue peut lire l'herbe au-dessus
 * du bitume au raccord. Deux centimètres suffisent — un vrai bord d'asphalte a
 * cet ordre d'épaisseur. La marge précédente (12 cm de couronne + 6 cm
 * d'enfoncement, soit 18 cm) faisait une marche que la roue extérieure prenait
 * en pleine sortie de virage : la caisse sautait à chaque fois qu'on élargissait.
 */
const VERGE_SEAM_DROP = 0.02;

/** Pose du départ sur la ligne droite des stands, en repère du modèle. */
const START_LOCAL = { x: 500, z: 430, heading: Math.PI };

/**
 * Cote de la surface visible du circuit (asphalte, herbe, bac à gravier) : le
 * terrain de jeu est plus bas, mais une voiture doit repartir de la piste.
 */
let floorAt: ((x: number, z: number, reference?: number) => number | null) | null = null;

export function circuitFloor(x: number, z: number, reference?: number): number | null {
  return floorAt ? floorAt(x, z, reference) : null;
}

/**
 * Cote de la dalle une fois fondue dans le terrain, à `distance` mètres de son
 * bord : c'est le talus qui raccorde le circuit au reste du monde.
 */
/**
 * UV planaires de la piste, pris dans le repère du monde : une répétition tous
 * les `tile` mètres. Deux primitives voisines partagent donc la même trame, et
 * le raccord entre leurs tuiles photo disparaît.
 */
export function trackUv(x: number, z: number, tile: number): [number, number] {
  return [x / tile, z / tile];
}

export function fadeGround(plate: number, base: number, distance: number): number {
  const t = Math.min(1, Math.max(0, distance) / CIRCUIT_FADE);
  return plate * (1 - t) + base * t;
}

/** Mètres à plat autour de la piste, puis pente maximale de la zone d'élargissement. */
export const VERGE_FLAT = 4;
export const VERGE_GRADE = 0.25;
const VERGE_FADE = 14;
const VERGE_FADE_SPAN = 4;

/**
 * Cote d'un sommet du bas-côté, bornée par une pente maximale depuis le bord de
 * l'asphalte. À moins de `VERGE_FLAT` mètres la surface est plate, au niveau du
 * bord ; au-delà elle ne peut monter ou descendre que de `VERGE_GRADE`, puis
 * retrouve le relief du modèle entre 10 et 14 m. Un talus ne peut donc plus
 * former de marche au ras de la piste, et une vraie colline reste une colline.
 */
export function vergeHeight(y: number, level: number, distance: number): number {
  const allowed = Math.max(0, distance - VERGE_FLAT) * VERGE_GRADE + VERGE_SEAM_DROP;
  const clamped = Math.min(level + allowed, Math.max(level - allowed, y));
  const keep = Math.min(1, Math.max(0, (VERGE_FADE - distance) / VERGE_FADE_SPAN));
  return y + (clamped - y) * keep;
}

/**
 * Cote d'une trame roulable sous un point, avec un test barycentrique correct.
 *
 * C'est l'unique lecture de cote de piste du jeu : roues, filet de secours et
 * nivellement du bas-côté passent tous par elle. La copie qui vivait dans
 * `roadSurface.ts` utilisait des coordonnées barycentriques valables pour une
 * seule orientation de triangle — elle a été supprimée plutôt que corrigée,
 * pour qu'il n'en reste qu'une. Ici les coordonnées sont normalisées (alpha
 * pour a, beta pour b, le reste pour c), donc le test est indépendant du sens
 * d'enroulement du triangle.
 */
export function createSurfaceQuery(
  surface: RoadSurface,
): (x: number, z: number, reference?: number) => number | null {
  const { vertices, indices } = surface;
  const buckets = new Map<number, number[]>();
  const keyOf = (i: number, j: number): number => (i + 100000) * 1000000 + (j + 100000);
  for (let t = 0; t < surface.triangles; t++) {
    const a = indices[t * 3];
    const b = indices[t * 3 + 1];
    const c = indices[t * 3 + 2];
    const minX = Math.min(vertices[a * 3], vertices[b * 3], vertices[c * 3]);
    const maxX = Math.max(vertices[a * 3], vertices[b * 3], vertices[c * 3]);
    const minZ = Math.min(vertices[a * 3 + 2], vertices[b * 3 + 2], vertices[c * 3 + 2]);
    const maxZ = Math.max(vertices[a * 3 + 2], vertices[b * 3 + 2], vertices[c * 3 + 2]);
    for (let gx = Math.floor(minX / 8); gx <= Math.floor(maxX / 8); gx++) {
      for (let gz = Math.floor(minZ / 8); gz <= Math.floor(maxZ / 8); gz++) {
        const key = keyOf(gx, gz);
        const list = buckets.get(key);
        if (list) list.push(t);
        else buckets.set(key, [t]);
      }
    }
  }

  return (x, z, reference) => {
    const list = buckets.get(keyOf(Math.floor(x / 8), Math.floor(z / 8)));
    if (!list) return null;
    const ceiling = reference === undefined ? Infinity : reference + 0.05;
    let best = -Infinity;
    for (const t of list) {
      const a = indices[t * 3];
      const b = indices[t * 3 + 1];
      const c = indices[t * 3 + 2];
      const ax = vertices[a * 3];
      const ay = vertices[a * 3 + 1];
      const az = vertices[a * 3 + 2];
      const bx = vertices[b * 3];
      const by = vertices[b * 3 + 1];
      const bz = vertices[b * 3 + 2];
      const cx = vertices[c * 3];
      const cy = vertices[c * 3 + 1];
      const cz = vertices[c * 3 + 2];
      const denom = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(denom) < 1e-9) continue;
      const alpha = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / denom;
      const beta = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / denom;
      if (alpha < -1e-4 || beta < -1e-4 || alpha + beta > 1 + 1e-4) continue;
      const height = ay * alpha + by * beta + cy * (1 - alpha - beta);
      if (height <= ceiling && height > best) best = height;
    }
    return best === -Infinity ? null : best;
  };
}

export interface CircuitHandles {
  /** Départ sur la ligne droite des stands, en coordonnées monde. */
  spawn: { x: number; z: number; heading: number };
  /**
   * Axe de la piste pour la mini-carte, relevé sur l'asphalte : les portes de
   * secteur ne sont que huit points, et les relier à la règle coupait les esses
   * et le croisement. Ce tracé suit les triangles de la piste, virage par
   * virage, et garde les deux tabliers séparés. Absent du circuit plat, qui
   * fournit déjà ses propres échantillons.
   */
  map?: { x: number; y: number; z: number }[];
  meshes: number;
  triangles: number;
  loadMs: number;
  buildMs: number;
}

interface ModelJson {
  materials: { name?: string; pbrMetallicRoughness?: { baseColorTexture?: { index: number } } }[];
  textures: { source?: number; extensions?: { EXT_texture_webp?: { source: number } } }[];
  images: { name?: string }[];
}

/**
 * Le relevé de Suzuka est un modèle double-face quantifié dont les tuiles de
 * route n'ont pas de normales exploitables : celles du fichier sont nulles ou
 * tournées vers le sol. L'asphalte uniforme ne recevait alors ni soleil ni ciel
 * et sortait noir. Une tuile de piste est horizontale : on force une normale
 * verticale, que le grain de la texture et le bump viennent ensuite détailler.
 */
function flattenTrackNormals(mesh: THREE.Mesh): void {
  const normals = mesh.geometry.attributes.normal;
  if (!normals) return;
  for (let i = 0; i < normals.count; i++) normals.setXYZ(i, 0, 1, 0);
  normals.needsUpdate = true;
}

/** Nom de la texture de base color de chaque matériau, par nom glTF. */
function imageNames(json: ModelJson): Map<string, string> {
  const out = new Map<string, string>();
  json.materials.forEach((material, index) => {
    const ref = material.pbrMetallicRoughness?.baseColorTexture;
    if (!ref) return;
    const texture = json.textures[ref.index];
    const source = texture?.source ?? texture?.extensions?.EXT_texture_webp?.source;
    out.set(material.name ?? `mat${index}`, json.images[source ?? -1]?.name ?? '');
  });
  return out;
}

/**
 * Teinte de secours des matériaux du circuit qui n'ont aucune texture de couleur
 * dans le fichier (relevé à l'inspection du GLB : DIANTA02, DIANTA03, TREE09,
 * PIT_LOGO_REAR, ZHUANPAN09). Sans ça ils sortent en aplat, blancs pour les
 * arbres, gris clair pour les câbles et leur bloc sous le pont.
 */
type Grain = 'steel' | 'foliage' | 'plate';

const TEXTURELESS_FIX: Record<string, { color: number; roughness: number; grain: Grain }> = {
  DIANTA02: { color: 0x6c7178, roughness: 0.7, grain: 'steel' },
  DIANTA03: { color: 0x262a2f, roughness: 0.8, grain: 'steel' },
  TREE09: { color: 0x53703f, roughness: 0.92, grain: 'foliage' },
  PIT_LOGO_REAR: { color: 0xd9ddd4, roughness: 0.85, grain: 'plate' },
  ZHUANPAN09: { color: 0x1f4b6b, roughness: 0.7, grain: 'plate' },
};

/**
 * Grain procédural pour les matériaux que le fichier laisse sans aucune texture :
 * sans lui ils sortent en aplat, et un aplat gris de plusieurs mètres sous un
 * pont se lit comme un bloc vide. Le motif est projeté sur les UV d'origine de
 * la primitive, donc il suit la forme du maillage.
 */
function grainTexture(grain: Grain, anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const palettes: Record<Grain, [string, string, string]> = {
    steel: ['#71767d', '#82878e', '#5c6168'],
    foliage: ['#3f5c33', '#4f7340', '#2f4a24'],
    plate: ['#c9cec4', '#d9ddd4', '#aeb4aa'],
  };
  const [base, light, dark] = palettes[grain];
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 128, 128);
  let seed = 12345;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = rand() > 0.5 ? light : dark;
    ctx.globalAlpha = 0.25 + rand() * 0.5;
    const size = 1 + rand() * (grain === 'foliage' ? 4 : 2);
    ctx.fillRect(rand() * 128, rand() * 128, size, size);
  }
  ctx.globalAlpha = 1;
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}

/**
 * Surface roulable : grille dense posée sur les triangles d'asphalte du modèle.
 *
 * Pourquoi tout ce détour : les positions du fichier sont quantifiées et ses
 * dalles sont longues (trente mètres pour quatre sommets). Un collider qui
 * reprend la topologie brute garde les marches de quantification — la voiture
 * décollait sur des « escaliers » —, et une trame posée sur les carreaux du
 * fichier laissait des trous là où une dalle n'a aucun sommet dans ses cases
 * intermédiaires : la voiture tombait à travers la piste. Ici les deux défauts
 * disparaissent : les triangles d'asphalte servent à *couvrir* la grille
 * (chaque nœud prend sa cote par interpolation dans le triangle qui le
 * contient, comme un vrai relevé du sol), puis le relief court est effacé sur
 * la grille même, en deux passes de voisinage (médiane puis moyenne, sur le
 * même tablier — voir `ROAD_LEVEL_TOL`) : la couture entre deux tuiles est
 * accordée, parce que le voisinage lit les maillages voisins. Un quad dont un
 * coin manque emprunte sa cote au maillage voisin de même niveau — c'est ce qui
 * rattrape la case que deux tuilesadjacentes ne couvrent pas toutes deux. La
 * montée du tour traverse le lissage ; les marches et les raccords de tuiles ne
 * la traversent plus.
 */
/** Vrai si tous les UV du maillage tiennent dans la case [0,1] de sa texture. */
function uvInTile(mesh: THREE.Mesh): boolean {
  const uv = mesh.geometry.attributes.uv;
  if (!uv) return false;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    if (u < -0.002 || u > 1.002 || v < -0.002 || v > 1.002) return false;
  }
  return true;
}

/**
 * Rétablit la découpe alpha que l'export du relevé a perdue.
 *
 * 62 matières du fichier portent une texture avec un canal alpha — le grillage
 * des clôtures, le disque ajouré de la grande roue, les panneaux et les cartes
 * de fond — mais se déclarent **opaques** : l'`alphaMode` n'a pas survécu à
 * l'export. Three les dessinait donc en cartes pleines, et le joueur voyait un
 * disque gris à la place de la grande roue et des murs noirs à la place des
 * grilles. On ne touche qu'aux matières dont l'image a réellement des pixels
 * transparents (un liseré d'anticrénelage fait 1 % de pixels clairs, une vraie
 * découpe bien plus).
 */
function applyMissingAlphaCutouts(root: THREE.Object3D): number {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return 0;
  const seen = new Set<THREE.Material>();
  let cut = 0;
  root.traverse((object) => {
    if (!(object as THREE.Mesh).isMesh) return;
    const mesh = object as THREE.Mesh;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const standard = material as THREE.MeshStandardMaterial;
      if (!standard || seen.has(standard)) continue;
      seen.add(standard);
      if (standard.transparent || standard.alphaTest > 0 || !standard.map?.image) continue;
      let clear = 0;
      try {
        context.clearRect(0, 0, 64, 64);
        context.drawImage(standard.map.image as CanvasImageSource, 0, 0, 64, 64);
        const data = context.getImageData(0, 0, 64, 64).data;
        for (let i = 3; i < data.length; i += 4) if (data[i] < 32) clear++;
      } catch {
        continue;
      }
      if (clear < 64 * 64 * 0.03) continue;
      standard.alphaTest = 0.5;
      standard.needsUpdate = true;
      cut++;
    }
  });
  return cut;
}

/** Commande la dalle du circuit pendant que le terrain se prépare. */
export function prefetchCircuit(): void {
  prefetchGlb(CIRCUIT_URL);
}

export async function buildCircuit(
  scene: THREE.Scene,
  world: RAPIER.World,
  options: { anisotropy: number; mapWaypoints?: { x: number; z: number }[] },
): Promise<CircuitHandles> {
  const loadStarted = performance.now();
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loadGlb(loader, CIRCUIT_URL);
  const loadMs = performance.now() - loadStarted;

  const root = gltf.scene;
  /** Un grain par famille de matériau sans texture, partagé entre primitives. */
  const grains = new Map<Grain, THREE.CanvasTexture>();
  const imageOf = imageNames((gltf.parser as unknown as { json: ModelJson }).json);
  const nameOf = (mesh: THREE.Mesh): string => {
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    return imageOf.get(material?.name ?? '') ?? '';
  };

  // 1. Classement, et hauteur de la dalle dans le repère du modèle, avant pose.
  root.updateMatrixWorld(true);
  const groundMeshes: THREE.Mesh[] = [];
  const asphaltMeshes: THREE.Mesh[] = [];
  const looseMeshes: THREE.Mesh[] = [];
  /** Décors à plat masqués : hors rendu, hors collider, hors cote du sol. */
  const overlayMeshes: THREE.Mesh[] = [];
  /** Primitives de repérage ou sans texture retirées (bloc sous le pont, boîtes NODE). */
  const hiddenPrimitives: string[] = [];
  let plateTop = -Infinity;
  let plateBottom = Infinity;
  let triangles = 0;
  let meshes = 0;

  const point = new THREE.Vector3();
  root.traverse((object) => {
    if (!(object as THREE.Mesh).isMesh) return;
    const mesh = object as THREE.Mesh;
    meshes++;
    const geometry = mesh.geometry;
    triangles += (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3;
    const materialName =
      (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material)?.name ?? '';
    const image = nameOf(mesh);
    if (
      OVERLAY_IMAGES.test(image) ||
      OVERLAY_MATERIALS.test(materialName) ||
      HIDDEN_PRIMITIVES.has(materialName)
    ) {
      mesh.visible = false;
      overlayMeshes.push(mesh);
      if (HIDDEN_PRIMITIVES.has(materialName)) hiddenPrimitives.push(materialName);
      return;
    }
    if (ASPHALT_IMAGES.test(image)) asphaltMeshes.push(mesh);
    else if (LOOSE_IMAGES.test(image)) looseMeshes.push(mesh);
    if (!GROUND_IMAGES.test(image)) return;
    groundMeshes.push(mesh);
    const positions = geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
      if (point.y > plateTop) plateTop = point.y;
      if (point.y < plateBottom) plateBottom = point.y;
    }
  });

  // 1b. Les primitives qui regardent le ciel sont des surfaces roulables.
  //
  // Le modèle range la piste, ses vibreurs, ses marquages et ses herbes dans des
  // primitives dont l'image ne porte qu'un numéro : 271 des 308 images du
  // fichier ne disent rien, et tout ce qui n'était reconnu par aucune liste
  // finissait dans le collider des **murs**. Le châssis y cognait les plaques
  // posées à plat sur la piste — la voiture butait sur une dalle à ras
  // l'asphalte et se déséquilibrait, exactement ce qu'on voyait. On classe donc
  // aussi par la géométrie : une primitive dont les normales regardent le ciel
  // est une surface (les roues roulent dessus, la coque l'ignore), une primitive
  // aux normales horizontales reste une structure.
  const normalMatrix = new THREE.Matrix3();
  const sampleNormal = new THREE.Vector3();
  /** Surfaces reconnues par leur nom : elles font foi sous une plaque flottante. */
  const trustedMeshes = [...groundMeshes, ...looseMeshes];
  /** Plaques classées surface par leurs normales, à vérifier contre le sol. */
  const surfaceCandidates: THREE.Mesh[] = [];
  let surfacesAdded = 0;
  root.traverse((object) => {
    if (!(object as THREE.Mesh).isMesh) return;
    const mesh = object as THREE.Mesh;
    if (overlayMeshes.includes(mesh)) return;
    if (asphaltMeshes.includes(mesh) || looseMeshes.includes(mesh) || groundMeshes.includes(mesh)) return;
    const attribute = mesh.geometry.attributes.normal;
    const positions = mesh.geometry.attributes.position;
    if (!attribute || attribute.count !== positions.count) return;
    normalMatrix.getNormalMatrix(mesh.matrixWorld);
    const step = Math.max(1, Math.floor(attribute.count / 240));
    let up = 0;
    let sampled = 0;
    for (let i = 0; i < attribute.count; i += step) {
      sampleNormal.fromBufferAttribute(attribute, i).applyMatrix3(normalMatrix);
      if (sampleNormal.y > 0.55) up++;
      sampled++;
    }
    if (sampled > 0 && up / sampled >= 0.6) {
      // Elle rejoint le sol de secours : c'est la surface que la roue lit.
      groundMeshes.push(mesh);
      surfaceCandidates.push(mesh);
      surfacesAdded++;
    }
  });
  console.log(`Circuit : ${surfacesAdded} primitives classées surfaces par leurs normales`);

  // 2. Pose : la dalle se centre sur le terrain naturel de l'emprise, sans le
  // déplacer de travers (les collines du modèle restent ces collines-là).
  const natural = naturalHeightAt(CIRCUIT.cx, CIRCUIT.cz);
  const centreY = ((plateTop + plateBottom) / 2) * CIRCUIT.scale;
  root.scale.setScalar(CIRCUIT.scale);
  root.rotation.y = CIRCUIT.yaw;
  root.position.set(CIRCUIT.cx, natural - centreY, CIRCUIT.cz);
  root.updateMatrixWorld(true);
  scene.add(root);

  // 2b. Deux plaques, une seule couche visible. L'asphalte et les vibreurs
  // gardent leur trame, celle qui a été réglée sur la piste ; l'herbe, le bac à
  // gravier et le reste du sol forment une seconde trame, posée 6 cm plus bas
  // pour que l'asphalte gagne là où les deux se recouvrent. Avant, seule la
  // première existait : herbe et vibreurs n'avaient aucune collision et la
  // voiture tombait dans le décor du dessous.
  // La trame de 3 m est abandonnée pour la piste elle-même : au banc, elle
  // laissait 16 % de l'asphalte sans collision (la voiture tombait dessous) et
  // inventait des rampes à 52 % entre deux tuiles (les bosses au volant). La
  // roue lit maintenant les triangles de l'asphalte, soudés et redressés :
  // exactement la surface que le joueur voit, sans trou ni bosse ajoutée.
  //
  // Seuls les neuf maillages de chaussée, malgré `ASPHALT_IMAGES` qui accepte
  // aussi `grdr`. Mesuré sur le GLB : `grdr` fait 30 175 m² dont 26 734 de
  // faces **verticales**, et ses faces horizontales sont à +1,15 m au-dessus de
  // la piste (de -5,9 à +8,5 m) ; 11 m² à peine la recouvrent. C'est une
  // structure — barrière, poutre, tribune — et l'ajouter à la trame roulable
  // faisait d'elle la cote de référence de `phantomQuery`, donc effaçait des
  // triangles posés sur la piste.
  const trackSurface = asphaltMeshes.filter((mesh) => TRACK_IMAGES.test(nameOf(mesh)));
  const road = buildRoadMesh(trackSurface);
  // Le relevé range ses sommets sur une grille verticale de 18 cm : la piste
  // monte par marches et deux triangles voisins se rencontrent à 30-60°. Une
  // roue de 14 cm à 135 km/h est catapultée par ces plis. Le lissage vient
  // **après** la découpe des faces fantômes (voir `smoothRoadSurface`) et
  // repose la même cote dans le rendu : la roue lit la surface que l'on voit.
  const smoothed = smoothRoadSurface(road, trackSurface);
  if (smoothed.moved > 0) {
    console.log(
      `Piste : relief lissé sur ${smoothed.moved} nœuds ` +
        `(${(smoothed.maxShift * 100).toFixed(0)} cm au maximum)`,
    );
  }
  // Plus de variante « sans enfoncement des quads de bord » : la surface brute
  // n'a pas de quads de bord. Elle sert de cote de référence pour la couronne
  // d'herbe et pour mesurer ce qui flotte au-dessus de la chaussée.
  const roadCore = road;
  const phantomQuery = createSurfaceQuery(roadCore);
  // Référence du raccord : la même plaque avec une case de collet, pour
  // connaître la cote de l'asphalte jusqu'à trois mètres *hors* de la piste. Le
  // nœud de piste le plus proche peut être trois mètres plus haut sur une pente
  // à 10 %, et la couronne prenait alors cette cote-là : il restait une marche
  // de trente centimètres au bord. La plaque à collet, elle, prolonge la cote
  // exacte du bord, sans pente inventée.
  const roadApron = buildRoadSurface(
    asphaltMeshes.filter((mesh) => TRACK_IMAGES.test(nameOf(mesh))),
    1,
  );
  const apronQuery = createSurfaceQuery(roadApron);
  const roadQuery = createSurfaceQuery(road);
  const looseTrimmed = trimLooseOnTrack(looseMeshes, roadQuery);
  if (looseTrimmed > 0) {
    console.log(`Circuit : ${looseTrimmed} triangles de gravier posés sur la piste retirés`);
  }
  console.log(
    `Piste : ${road.triangles} triangles d'asphalte sur ${road.decks} maillages, pente max ` +
      `${road.maxGrade.toFixed(1)} %, ${road.dropped} faces non roulables écartées`,
  );
  if (hiddenPrimitives.length) {
    console.log(`Circuit : primitives défectueuses retirées (${hiddenPrimitives.join(', ')})`);
  }

  // Tous les maillages passent par ici : le décor (murs, gradins, panneaux) a les
  // mêmes réglages de texture que la piste, sinon il garde un filtrage qui bave
  // à distance et des matériaux sans map qui sortent en aplat.
  root.traverse((object) => {
    if (!(object as THREE.Mesh).isMesh) return;
    const mesh = object as THREE.Mesh;
    mesh.receiveShadow = true;
    // 183 000 triangles dans la passe d'ombres coûteraient plus qu'ils ne rendent.
    mesh.castShadow = false;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const standard = material as THREE.MeshStandardMaterial;
      const fix = TEXTURELESS_FIX[standard.name];
      if (fix && !standard.map) {
        standard.color.setHex(fix.color);
        standard.roughness = fix.roughness;
        standard.metalness = 0;
        let grain = grains.get(fix.grain);
        if (!grain) {
          grain = grainTexture(fix.grain, options.anisotropy);
          grains.set(fix.grain, grain);
        }
        standard.map = grain;
      }
      // Le modèle est un atlas de tuiles photo : chaque primitive a ses UV dans
      // la case [0,1]. Une UV qui dépasse d'un cheveu (elles sont quantifiées
      // dans ce fichier) fait répéter la texture et bave d'un bord de tuile sur
      // l'autre — d'où des morceaux de piste qui n'ont pas l'air à leur place.
      // On épingle les textures des primitives dont les UV tiennent dans la case.
      // Un logo est une plaque posée sur un fond (le panneau FUJI-TV sur le
      // mur, par exemple). Les deux faces sont au même plan : le test de
      // profondeur hésite et le panneau clignote. On pousse la plaque vers la
      // caméra d'un fragment pour qu'elle gagne toujours.
      if (/logo|fuji|sign|flag|banner|274|lgedge|digital|video/i.test(`${standard.name} ${standard.map?.name ?? ''}`)) {
        standard.polygonOffset = true;
        standard.polygonOffsetFactor = -2;
        standard.polygonOffsetUnits = -2;
      }
      const clamp = uvInTile(mesh);
      for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap']) {
        const texture = standard[key as 'map'];
        if (!texture) continue;
        texture.anisotropy = options.anisotropy;
        if (clamp) texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
      }
      standard.needsUpdate = true;
    }
  });

  const cutouts = applyMissingAlphaCutouts(root);
  console.log(`Circuit : ${cutouts} matières passées en découpe alpha (alphaMode absent du relevé)`);

  // Diagnostic : les matières que le parseur laisse sans image après toutes
  // les retouches. Le relief et la distance font le reste à l'écran, mais une
  // liste courte dit exactement quelle famille retoucher (voir TEXTURELESS_FIX).
  const bareMaterials = new Set<string>();
  root.traverse((object) => {
    if (!(object as THREE.Mesh).isMesh) return;
    const materials = Array.isArray((object as THREE.Mesh).material)
      ? (object as THREE.Mesh).material
      : [(object as THREE.Mesh).material];
    for (const material of materials as THREE.MeshStandardMaterial[]) {
      if (material.map || TEXTURELESS_FIX[material.name] || HIDDEN_PRIMITIVES.has(material.name)) continue;
      bareMaterials.add(material.name);
    }
  });
  if (bareMaterials.size > 0) {
    console.log(
      `Circuit : ${bareMaterials.size} matières restées sans image — ` +
        `${[...bareMaterials].slice(0, 14).join(', ')}${bareMaterials.size > 14 ? '…' : ''}`,
    );
  }

  // 3. Grille d'échantillonnage du sol, en coordonnées modèle puis monde.
  const halfX = CIRCUIT.plateHalfX;
  const halfZ = CIRCUIT.plateHalfZ;
  const columns = Math.ceil((halfX * 2) / (SAMPLE_STEP / CIRCUIT.scale)) + CELL_MARGIN * 2;
  const rows = Math.ceil((halfZ * 2) / (SAMPLE_STEP / CIRCUIT.scale)) + CELL_MARGIN * 2;
  const cells = columns * rows;
  const groundY = new Float32Array(cells).fill(Infinity);
  const surfaceY = new Float32Array(cells).fill(-Infinity);
  const covered = new Uint8Array(cells);
  /** 0 sous la dalle, puis 1, 2, 3… cases plus loin dans le raccord. */
  const ring = new Uint8Array(cells).fill(255);
  const asphaltMask = new Uint8Array(cells);
  const looseMask = new Uint8Array(cells);
  const stepLocal = SAMPLE_STEP / CIRCUIT.scale;
  const cos = Math.cos(CIRCUIT.yaw);
  const sin = Math.sin(CIRCUIT.yaw);

  const cellOf = (x: number, z: number, out: { cx: number; cz: number }): boolean => {
    const dx = x - CIRCUIT.cx;
    const dz = z - CIRCUIT.cz;
    const lx = (dx * cos - dz * sin) / CIRCUIT.scale;
    const lz = (dx * sin + dz * cos) / CIRCUIT.scale;
    out.cx = CELL_MARGIN + Math.floor((lx + halfX) / stepLocal);
    out.cz = CELL_MARGIN + Math.floor((lz + halfZ) / stepLocal);
    return out.cx >= 0 && out.cx < columns && out.cz >= 0 && out.cz < rows;
  };

  /** Vrai dans l'emprise du modèle, pas dans la bande de talus qui l'entoure. */
  const insidePlate = (x: number, z: number): boolean => {
    const dx = x - CIRCUIT.cx;
    const dz = z - CIRCUIT.cz;
    const lx = (dx * cos - dz * sin) / CIRCUIT.scale;
    const lz = (dx * sin + dz * cos) / CIRCUIT.scale;
    return Math.abs(lx) <= halfX && Math.abs(lz) <= halfZ;
  };

  const cell = { cx: 0, cz: 0 };
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();

  /** Cases couvertes par une boîte au sol, bornées à la grille. */
  const cellBounds = (maxX: number, maxZ: number, out: { x1: number; z1: number }): boolean => {
    if (!cellOf(maxX, maxZ, cell)) return false;
    out.x1 = Math.min(columns - 1, Math.max(0, cell.cx));
    out.z1 = Math.min(rows - 1, Math.max(0, cell.cz));
    return true;
  };

  // Le point le plus bas de chaque case : le terrain reste sous l'herbe comme
  // sous l'asphalte, donc il ne peut pas percer la piste par en dessous.
  for (const mesh of groundMeshes) {
    const positions = mesh.geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
      if (!cellOf(point.x, point.z, cell)) continue;
      const index = cell.cz * columns + cell.cx;
      covered[index] = 1;
      ring[index] = 0;
      if (point.y < groundY[index]) groundY[index] = point.y;
      if (point.y > surfaceY[index]) surfaceY[index] = point.y;
    }
  }

  // Revêtement : on marque la surface couverte par chaque triangle, ce qui suit
  // la piste d'assez près pour que la roue sache où elle roule.
  const mark = (mesh: THREE.Mesh, mask: Uint8Array): void => {
    const positions = mesh.geometry.attributes.position;
    const index = mesh.geometry.index;
    const count = index ? index.count : positions.count;
    for (let i = 0; i < count; i += 3) {
      const ia = index ? index.getX(i) : i;
      const ib = index ? index.getX(i + 1) : i + 1;
      const ic = index ? index.getX(i + 2) : i + 2;
      a.fromBufferAttribute(positions, ia).applyMatrix4(mesh.matrixWorld);
      b.fromBufferAttribute(positions, ib).applyMatrix4(mesh.matrixWorld);
      c.fromBufferAttribute(positions, ic).applyMatrix4(mesh.matrixWorld);
      if (
        !cellOf(
          Math.min(a.x, b.x, c.x),
          Math.min(a.z, b.z, c.z),
          cell,
        )
      ) {
        continue;
      }
      const fromX = Math.max(0, cell.cx);
      const fromZ = Math.max(0, cell.cz);
      if (!cellBounds(Math.max(a.x, b.x, c.x), Math.max(a.z, b.z, c.z), far)) continue;
      for (let cz = fromZ; cz <= far.z1; cz++) {
        for (let cx = fromX; cx <= far.x1; cx++) mask[cz * columns + cx] = 1;
      }
    }
  };
  const far = { x1: 0, z1: 0 };
  for (const mesh of asphaltMeshes) mark(mesh, asphaltMask);
  for (const mesh of looseMeshes) mark(mesh, looseMask);

  // Les cases sans sommet (grands triangles, trous dans la dalle) prennent la
  // cote la plus basse du voisinage : à nouveau, jamais au-dessus de la piste.
  // Les passes suivantes étalent cette cote vers l'extérieur : c'est le talus
  // qui raccorde la dalle au terrain, sinon elle se termine sur une falaise.
  for (let pass = 1; pass <= FADE_PASSES; pass++) {
    const filled = covered.slice();
    for (let cz = 0; cz < rows; cz++) {
      for (let cx = 0; cx < columns; cx++) {
        const index = cz * columns + cx;
        if (covered[index] || ring[index] !== 255) continue;
        let best = Infinity;
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = cx + dx;
            const nz = cz + dz;
            if (nx < 0 || nx >= columns || nz < 0 || nz >= rows) continue;
            const neighbour = nz * columns + nx;
            if (!covered[neighbour]) continue;
            if (groundY[neighbour] < best) best = groundY[neighbour];
          }
        }
        if (best === Infinity) continue;
        groundY[index] = best;
        filled[index] = 1;
        ring[index] = Math.min(255, pass);
      }
    }
    covered.set(filled);
  }

  // 2b. Aucun trou dans l'emprise. La propagation ci-dessus s'arrête à
  // FADE_PASSES cases ; les grandes dalles d'herbe du modèle n'ont pas de sommet
  // avant cela. `CIRCUIT.ground` renvoyait alors null pour ces cases et
  // `heightAt` retombait sur le relief naturel : une colline de quinze mètres
  // traversait l'herbe de la dalle, à côté de la piste — le « second sol » qui
  // envoyait la voiture en l'air. On comble ces cases depuis la case couverte
  // la plus proche, sans jamais sortir de l'emprise ni dépasser le niveau local.
  const queued = new Uint8Array(cells);
  const queue: number[] = [];
  const insideCell = (cx: number, cz: number): boolean => {
    const lx = (cx - CELL_MARGIN + 0.5) * stepLocal - halfX;
    const lz = (cz - CELL_MARGIN + 0.5) * stepLocal - halfZ;
    return Math.abs(lx) <= halfX && Math.abs(lz) <= halfZ;
  };
  for (let cz = 0; cz < rows; cz++) {
    for (let cx = 0; cx < columns; cx++) {
      const index = cz * columns + cx;
      if (covered[index] || !insideCell(cx, cz)) continue;
      let best = Infinity;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx;
          const nz = cz + dz;
          if (nx < 0 || nx >= columns || nz < 0 || nz >= rows) continue;
          const neighbour = nz * columns + nx;
          if (!covered[neighbour] || groundY[neighbour] >= best) continue;
          best = groundY[neighbour];
        }
      }
      if (best === Infinity) continue;
      groundY[index] = best;
      covered[index] = 1;
      ring[index] = 0;
      queued[index] = 1;
      queue.push(index);
    }
  }
  for (let head = 0; head < queue.length; head++) {
    const index = queue[head];
    const cx = index % columns;
    const cz = (index / columns) | 0;
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nx >= columns || nz < 0 || nz >= rows) continue;
      const neighbour = nz * columns + nx;
      if (covered[neighbour] || queued[neighbour] || !insideCell(nx, nz)) continue;
      groundY[neighbour] = groundY[index];
      covered[neighbour] = 1;
      ring[neighbour] = 0;
      queued[neighbour] = 1;
      queue.push(neighbour);
    }
  }

  // La cote de la surface *visible* suit le même chemin, mais avec le maximum du
  // voisinage. Les grandes dalles d'herbe n'ont aucun sommet à l'intérieur de la
  // plupart des cases : sans cette propagation, `surfaceY` resterait vide
  // presque partout, `circuitFloor` ne renverrait rien et la voiture serait
  // posée sur le terrain de secours — plus d'un mètre sous la piste — avant
  // d'être remontée par le collider. Poser un peu haut est sans conséquence
  // (la voiture retombe sur la piste), poser sous l'asphalte ne l'est pas.
  for (let pass = 0; pass < FADE_PASSES; pass++) {
    const known = surfaceY.slice();
    let progressed = false;
    for (let cz = 0; cz < rows; cz++) {
      for (let cx = 0; cx < columns; cx++) {
        const index = cz * columns + cx;
        if (surfaceY[index] !== -Infinity) continue;
        let best = -Infinity;
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = cx + dx;
            const nz = cz + dz;
            if (nx < 0 || nx >= columns || nz < 0 || nz >= rows) continue;
            const value = known[nz * columns + nx];
            if (value > best) best = value;
          }
        }
        if (best !== -Infinity) {
          surfaceY[index] = best;
          progressed = true;
        }
      }
    }
    if (!progressed) break;
  }

  // Cote brute d'une case, relevée avant l'élargissement : elle sert à mesurer
  // la hauteur d'une plaque au-dessus du sol. La grille élargie est descendue de
  // tout son voisinage et fausserait la mesure dès qu'une pente s'en mêle.
  const rawGround = groundY.slice();

  // Le sol de secours passe sous la dalle : la cote de chaque case est ramenée
  // au minimum de son voisinage (voir GROUND_WINDOW).
  const lowered = groundY.slice();
  for (let cz = 0; cz < rows; cz++) {
    for (let cx = 0; cx < columns; cx++) {
      const index = cz * columns + cx;
      let best = groundY[index];
      for (let dz = -GROUND_WINDOW; dz <= GROUND_WINDOW; dz++) {
        for (let dx = -GROUND_WINDOW; dx <= GROUND_WINDOW; dx++) {
          const nx = cx + dx;
          const nz = cz + dz;
          if (nx < 0 || nx >= columns || nz < 0 || nz >= rows) continue;
          const value = groundY[nz * columns + nx];
          if (value < best) best = value;
        }
      }
      lowered[index] = best;
    }
  }
  groundY.set(lowered);

  // 3b. Décors à plat posés *sur* la piste. Le modèle range sous des noms muets
  // des plaques fines — marquages, gomme, raccords de tuile — qui flottent
  // au-dessus du revêtement. Elles passaient dans le collider du sol : la roue
  // prenait leur bord comme une marche, la caisse sautillait et se déséquilibrait
  // en pleine ligne droite, et à l'écran la plaque z-fightait avec l'asphalte,
  // d'où les damiers qui bougent sous la voiture. Une plaque n'est un décor que
  // si une surface reconnue passe *sous* elle : sinon c'est elle le sol.
  const trustedCells = new Uint8Array(cells);
  for (const mesh of trustedMeshes) {
    const positions = mesh.geometry.attributes.position;
    const stride = Math.max(1, Math.floor(positions.count / 8000));
    for (let i = 0; i < positions.count; i += stride) {
      point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
      if (!cellOf(point.x, point.z, cell)) continue;
      trustedCells[cell.cz * columns + cell.cx] = 1;
    }
  }

  const plateBox = new THREE.Box3();
  const plateSize = new THREE.Vector3();
  const decals: string[] = [];
  for (const mesh of surfaceCandidates) {
    plateBox.setFromObject(mesh);
    plateBox.getSize(plateSize);
    if (plateSize.y > DECAL_MAX_THICK) continue;
    if (Math.max(plateSize.x, plateSize.z) > DECAL_MAX_SPAN) continue;
    const positions = mesh.geometry.attributes.position;
    const stride = Math.max(1, Math.floor(positions.count / 200));
    let sampled = 0;
    let overGround = 0;
    let lifted = 0;
    for (let i = 0; i < positions.count; i += stride) {
      point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
      if (!cellOf(point.x, point.z, cell)) continue;
      sampled++;
      // La plus basse des surfaces reconnues autour de la case : c'est le sol.
      let level = Infinity;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cell.cx + dx;
          const nz = cell.cz + dz;
          if (nx < 0 || nx >= columns || nz < 0 || nz >= rows) continue;
          const index = nz * columns + nx;
          if (!trustedCells[index]) continue;
          if (rawGround[index] < level) level = rawGround[index];
        }
      }
      if (level === Infinity) continue;
      overGround++;
      if (point.y - level > DECAL_LIFT) lifted++;
    }
    if (sampled < 4 || overGround / sampled < 0.5) continue;
    if (lifted / overGround < 0.5) continue;
    mesh.visible = false;
    overlayMeshes.push(mesh);
    const at = groundMeshes.indexOf(mesh);
    if (at >= 0) groundMeshes.splice(at, 1);
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    decals.push(nameOf(mesh) || material?.name || 'sans nom');
  }
  if (decals.length) {
    console.log(`Circuit : ${decals.length} décors à plat retirés du sol (${decals.join(', ')})`);
  }

  CIRCUIT.ground = (x, z) => {
    if (!cellOf(x, z, cell)) return null;
    const index = cell.cz * columns + cell.cx;
    if (!covered[index]) return null;
    const plate = groundY[index] - GROUND_MARGIN;
    // Le raccord ne concerne que le pourtour : dans l'emprise du modèle, la cote
    // reste celle du sol de secours, même loin de tout sommet échantillonné.
    // Sinon le talus remontait vers le relief naturel *à l'intérieur* du
    // circuit — sur la carte du circuit, les collines du bord montent à 50 m, et
    // le terrain traversait la piste à leur niveau (3 m d'herbe en travers de
    // l'asphalte au nord du tracé).
    if (insidePlate(x, z)) return plate;
    const distance = Math.max(0, ring[index] - HOLE_PASSES) * SAMPLE_STEP;
    if (distance <= 0) return plate;
    return fadeGround(plate, terrainBaseHeight(x, z), distance);
  };

  floorAt = (x, z) => {
    // La surface du modèle n'existe que dans son emprise : dans le talus, c'est
    // le terrain qui est la surface du jeu.
    if (!insidePlate(x, z) || !cellOf(x, z, cell)) return null;
    const index = cell.cz * columns + cell.cx;
    if (!covered[index] || surfaceY[index] === -Infinity) return null;
    return surfaceY[index];
  };

  // La cote analytique suit la trame lissée quand elle existe : le filet des
  // roues et le collider lisent alors exactement la même surface, et une roue
  // qui rate un triangle ne se retrouve plus quelques centimètres à côté.
  const modelFloor = floorAt;
  floorAt = (x, z, reference) => {
    const road = roadQuery(x, z, reference);
    if (road !== null) return road;
    const model = modelFloor(x, z);
    if (model === null) return null;
    // Le maximum de la case peut être le tablier du croisement ou un toit :
    // une surface au-dessus de ce qui interroge n'est pas son sol.
    if (reference !== undefined && model > reference + 0.05) return null;
    return model;
  };

  CIRCUIT.surface = (x, z): SurfaceKind | null => {
    if (!insidePlate(x, z) || !cellOf(x, z, cell)) return null;
    const index = cell.cz * columns + cell.cx;
    if (!covered[index]) return null;
    if (asphaltMask[index]) return 'asphalte';
    if (looseMask[index]) return 'terre';
    return 'herbe';
  };

  // 4. Deux trimeshes : le sol (herbe, asphalte, terre) dans le groupe du sol,
  // et tout le reste — murs, glissières, gradins, piliers — dans le groupe des
  // structures. Avant, le modèle entier n'était que dans le premier et le
  // châssis ne collisionne qu'avec le second : les murs n'avaient aucune
  // collision, on les traversait sans rien sentir.
  const buildStarted = performance.now();
  const allMeshes: THREE.Mesh[] = [];
  root.traverse((object) => {
    if (!(object as THREE.Mesh).isMesh) return;
    const mesh = object as THREE.Mesh;
    if (overlayMeshes.includes(mesh)) return;
    allMeshes.push(mesh);
  });
  const surfaceMeshes = new Set<THREE.Mesh>([...groundMeshes, ...asphaltMeshes, ...looseMeshes]);

  // Ce qui se dresse *sur* la piste n'est pas du décor : le bloc sans texture
  // sous le pont traversait la chaussée, et des dalles à ras l'asphalte faisaient
  // buter la caisse. On les retire du rendu et du collider par la géométrie —
  // aucune liste de matériaux ne pouvait les attraper, ils font partie de gros
  // maillages partagés avec les murs.
  const trimmed = trimPhantoms(allMeshes, phantomQuery, surfaceMeshes);
  if (trimmed.length) {
    const removed = trimmed.reduce((sum, entry) => sum + entry.triangles, 0);
    console.log(
      `Circuit : ${removed} triangles posés sur la piste retirés (` +
        `${trimmed.map((entry) => `${entry.material}×${entry.triangles}`).join(', ')})`,
    );
  }

  const appendTrimesh = (list: THREE.Mesh[], groups: number): number => {
    if (list.length === 0) return 0;
    let vertexTotal = 0;
    let indexTotal = 0;
    for (const mesh of list) {
      vertexTotal += mesh.geometry.attributes.position.count;
      const index = mesh.geometry.index;
      indexTotal += index ? index.count : mesh.geometry.attributes.position.count;
    }
    const vertices = new Float32Array(vertexTotal * 3);
    const indices = new Uint32Array(indexTotal);
    let vertexOffset = 0;
    let indexOffset = 0;
    for (const mesh of list) {
      const positions = mesh.geometry.attributes.position;
      for (let i = 0; i < positions.count; i++) {
        point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
        vertices[(vertexOffset + i) * 3] = point.x;
        vertices[(vertexOffset + i) * 3 + 1] = point.y;
        vertices[(vertexOffset + i) * 3 + 2] = point.z;
      }
      const index = mesh.geometry.index;
      if (index) {
        for (let i = 0; i < index.count; i++) indices[indexOffset + i] = vertexOffset + index.getX(i);
        indexOffset += index.count;
      } else {
        for (let i = 0; i < positions.count; i++) indices[indexOffset + i] = vertexOffset + i;
        indexOffset += positions.count;
      }
      vertexOffset += positions.count;
    }
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    world.createCollider(
      RAPIER.ColliderDesc.trimesh(vertices, indices)
        .setFriction(0.95)
        .setRestitution(0.02)
        .setCollisionGroups(groups),
      body,
    );
    return indexTotal / 3;
  };

  /**
   * Dalle pleine et plate sous tout le circuit. Le trimesh de la piste avait des
   * trous et des arêtes qui faisaient décoller la voiture ; une dalle ne peut ni
   * manquer ni rebondir : restitution nulle, friction d'asphalte.
   */
  /** Pose la trame lissée comme surface roulable. */
  const appendFlatRoad = (surface: RoadSurface, groups: number, drop = 0): number => {
    if (surface.triangles === 0) return 0;
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    // `drop` enfonce une plaque sous l'autre : la roue lit toujours la plus
    // haute, donc l'asphalte passe avant l'herbe à leur recouvrement.
    const vertices =
      drop === 0
        ? surface.vertices
        : surface.vertices.map((value, index) => (index % 3 === 1 ? value - drop : value));
    world.createCollider(
      RAPIER.ColliderDesc.trimesh(vertices, surface.indices)
        .setFriction(0.95)
        .setRestitution(0)
        .setCollisionGroups(groups),
      body,
    );
    return surface.triangles;
  };

  // Le sol que lisent les roues est la trame lissée du bitume, seule : ni la
  // surface brute du modèle (marches de quantification), ni une dalle plate (la
  // piste monte et descend), ni l'herbe (ses collines passaient à travers).
  const groundTriangles = appendFlatRoad(road, GROUND_GROUP);
  // Le reste du sol : herbe, gravier, vibreurs lointains. Même trame, 6 cm sous
  // l'asphalte ; sans elle, une roue qui sort de la piste ne trouve plus rien.
  const offTrack = buildRoadSurface(
    [...looseMeshes, ...groundMeshes.filter((mesh) => !asphaltMeshes.includes(mesh))],
    1,
  );
  // Le sol du modèle remonte parfois au-dessus de l'asphalte juste au bord
  // (talus, vibreur, herbe tassée). La roue y lisait une bosse et la voiture
  // décollait en sortie de virage. On ramène les nœuds proches de la piste
  // sous son niveau : le bas-côté reste plat jusqu'au gravier, puis reprend le
  // relief naturel au-delà du collet.
  for (let i = 0; i < offTrack.vertices.length; i += 3) {
    // Le collet sans enfoncement (`roadCore`) : la cote de référence du bord,
    // pas celle des quads de bord déjà rabaissés sous l'herbe.
    const level = phantomQuery(offTrack.vertices[i], offTrack.vertices[i + 2]);
    if (level === null) continue;
    const cap = level - VERGE_SEAM_DROP;
    if (offTrack.vertices[i + 1] > cap) offTrack.vertices[i + 1] = cap;
  }

  // Zone d'élargissement : la trame d'herbe est lissée sur des cases de 3 m,
  // mais elle garde les vibreurs et les bosses du modèle, et surtout les talus
  // qui bordent la piste. Les roues extérieures les prenaient en pleine sortie
  // de virage : la caisse sautait ou butait sur un mur d'herbe.
  //
  // On ne fond plus la cote vers l'asphalte avec un garde-fou « écart > 1 m » :
  // ce garde-fou laissait justement passer les pires marches (1,4 m au bord,
  // mesurées au banc). La zone d'élargissement est maintenant bornée par une
  // *pente* : à plat sur les premiers mètres, puis 25 % au maximum depuis la
  // cote du bord, et retour progressif au relief du modèle au-delà de 10 m.
  // Aucun talus ne peut donc plus former de mur au ras de l'asphalte, et une
  // vraie colline reste une colline à quinze mètres.
  {
    const CELL = 12;
    const REACH = 12;
    const buckets = new Map<number, number[]>();
    const keyOf = (gx: number, gz: number): number => (gx + 10000) * 100000 + (gz + 10000);
    // La trame à collet, pas les sommets de l'asphalte brut : une tuile du
    // modèle fait trente mètres, donc ses quatre sommets sont bien trop
    // clairsemés pour servir de référence à douze mètres autour de la piste.
    const nodes = roadApron.vertices;
    for (let i = 0; i < nodes.length; i += 3) {
      const key = keyOf(Math.floor(nodes[i] / CELL), Math.floor(nodes[i + 2] / CELL));
      const list = buckets.get(key);
      if (list) list.push(i);
      else buckets.set(key, [i]);
    }
    const reachSq = REACH * REACH;
    for (let i = 0; i < offTrack.vertices.length; i += 3) {
      const x = offTrack.vertices[i];
      const y = offTrack.vertices[i + 1];
      const z = offTrack.vertices[i + 2];
      const gx = Math.floor(x / CELL);
      const gz = Math.floor(z / CELL);
      let best = -1;
      let bestSq = reachSq;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const list = buckets.get(keyOf(gx + dx, gz + dz));
          if (!list) continue;
          for (const n of list) {
            const ox = nodes[n] - x;
            const oz = nodes[n + 2] - z;
            const d = ox * ox + oz * oz;
            if (d < bestSq) {
              bestSq = d;
              best = n;
            }
          }
        }
      }
      if (best < 0) continue;
      // La cote du bord, prolongée par le collet quand il couvre le point ; le
      // nœud le plus proche ne sert que de repli au-delà du collet.
      const apron = apronQuery(x, z);
      const level = apron ?? nodes[best + 1];
      let height = vergeHeight(y, level, Math.sqrt(bestSq));
      // Filet final : un sommet d'herbe qui tombe au-dessus de l'asphalte ne
      // doit jamais former une lèvre sous la roue. On ne rabat que les sommets
      // du *même* niveau (moins de 80 cm d'écart) : la banque d'herbe qui passe
      // sept mètres au-dessus de la route, sous le pont, n'est pas concernée.
      const under = roadQuery(x, z);
      if (under !== null && Math.abs(height - under) < 0.8) {
        height = Math.min(height, under - VERGE_SEAM_DROP);
      }
      offTrack.vertices[i + 1] = height;
    }
  }
  // Les berges du pont passent au-dessus de la route basse : deux sommets au
  // niveau de l'asphalte, un sept mètres plus haut. La face traverse la voie et
  // la roue la lit comme un tremplin — c'est le saut sous le pont. On retire de
  // la trame hors-piste les triangles dont un point tombe sur l'asphalte entre
  // 8 cm et 3 m au-dessus : la dalle et les murs du pont restent dans le
  // collider des structures. La trame d'asphalte, elle, couvre toujours la voie.
  {
    const kept: number[] = [];
    let dropped = 0;
    const vertices = offTrack.vertices;
    for (let t = 0; t + 2 < offTrack.indices.length; t += 3) {
      const ia = offTrack.indices[t];
      const ib = offTrack.indices[t + 1];
      const ic = offTrack.indices[t + 2];
      const samples: [number, number, number][] = [
        [vertices[ia * 3], vertices[ia * 3 + 1], vertices[ia * 3 + 2]],
        [vertices[ib * 3], vertices[ib * 3 + 1], vertices[ib * 3 + 2]],
        [vertices[ic * 3], vertices[ic * 3 + 1], vertices[ic * 3 + 2]],
        [
          (vertices[ia * 3] + vertices[ib * 3] + vertices[ic * 3]) / 3,
          (vertices[ia * 3 + 1] + vertices[ib * 3 + 1] + vertices[ic * 3 + 1]) / 3,
          (vertices[ia * 3 + 2] + vertices[ib * 3 + 2] + vertices[ic * 3 + 2]) / 3,
        ],
      ];
      let blocked = false;
      for (const [x, y, z] of samples) {
        const level = roadQuery(x, z, y);
        if (level === null) continue;
        const lift = y - level;
        if (lift > 0.08 && lift < 3) {
          blocked = true;
          break;
        }
      }
      if (blocked) {
        dropped++;
        continue;
      }
      kept.push(ia, ib, ic);
    }
    if (dropped > 0) {
      offTrack.indices = new Uint32Array(kept);
      offTrack.triangles = kept.length / 3;
      console.log(`Circuit : ${dropped} triangles de berge au-dessus de la piste retirés du sol`);
    }
  }
  const offTrackTriangles = appendFlatRoad(offTrack, GROUND_GROUP, VERGE_SEAM_DROP);
  console.log(
    `Circuit : sol hors piste ${offTrackTriangles} triangles d'herbe et de gravier ` +
      `(${offTrack.decks} tabliers, pente max ${offTrack.maxGrade.toFixed(1)} %)`,
  );
  // Le châssis est membre de GROUP_WORLD et filtre sur GROUP_WORLD (voir
  // CHASSIS_UPRIGHT) : les murs doivent porter exactement ce couple.
  const wallTriangles = appendTrimesh(
    allMeshes.filter((mesh) => !surfaceMeshes.has(mesh)),
    (GROUP_WORLD << 16) | GROUP_WORLD,
  );
  console.log(
    `Circuit : ${Math.round(groundTriangles)} triangles de sol, ` +
      `${Math.round(wallTriangles)} de structures (murs et décor) dans le collider`,
  );

  // 5. Piste uniforme. Le modèle en a une mosaïque de tuiles photo dont les gris
  // ne se raccordent pas : à l'échelle réelle (1 unité = 1 m) ça se lit comme des
  // plaques, et c'est ce que le joueur voit. On repose l'asphalte en UV planaires
  // pris dans le monde sur une seule matière pour toute la piste : plus aucun
  // raccord entre primitives. La pénombre des bords viendra des ombres portées
  // (entrée du backlog), pas de la mosaïque.
  const asphaltMap = createAsphaltTexture();
  asphaltMap.anisotropy = options.anisotropy;
  const trackMaterial = new THREE.MeshStandardMaterial({
    map: asphaltMap,
    // Le même carreau servait de carte de bosse. À lumière rasante, le reflet
    // spéculaire des cailloux formait une bande blanche de plusieurs mètres qui
    // se lisait comme une plaque de béton posée sur la piste. L'asphalte reste
    // mat : pas de bosse, rugosité 1, aucun reflet d'environnement.
    roughness: 1,
    metalness: 0,
    envMapIntensity: 0,
    // La piste est la surface la plus haute : un léger décalage de profondeur
    // évite qu'un sol coplanaire (herbe tassée, gravier) clignote au travers à
    // distance, quand la précision du tampon de profondeur ne sépare plus 2 cm.
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    // Le relevé de Suzuka est double face et plusieurs tuiles de route ont
    // leur sens de triangle retourné. En simple face, la piste disparaissait
    // purement et simplement : on voyait le dessous noir du décor à travers.
    side: THREE.DoubleSide,
  });
  let trackQuads = 0;
  /** Maillages qui portent réellement la piste (et non les vibreurs). */
  const trackMeshes: THREE.Mesh[] = [];
  for (const mesh of asphaltMeshes) {
    if (!TRACK_IMAGES.test(nameOf(mesh))) continue;
    trackMeshes.push(mesh);
    const uv = mesh.geometry.attributes.uv;
    const positions = mesh.geometry.attributes.position;
    if (!uv || uv.count !== positions.count) continue;
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
      const [u, v] = trackUv(point.x, point.z, TRACK_TILE);
      uv.setXY(i, u, v);
    }
    uv.needsUpdate = true;
    flattenTrackNormals(mesh);
    mesh.material = trackMaterial;
    trackQuads++;
  }
  console.log(`Piste : asphalte uniforme sur ${trackQuads} maillages (trame de ${TRACK_TILE} m)`);

  // 6. Textures étirées. Terrain, glissières, murs du pont : le modèle porte une
  // image de 16 à 64 px sur des centaines de mètres, ce qui ne se lit plus comme
  // une matière mais comme un aplat — c'est ce qui restait de « blocs sans
  // texture ». On garde leur image et on refait les UV en projection planaire,
  // sur le plan de la face la plus large (déduit de la boîte englobante), avec
  // une répétition tous les RETILE_METRES mètres.
  const box = new THREE.Box3();
  const size = new THREE.Vector3();
  const scratch = new THREE.Vector3();
  let retiled = 0;
  for (const mesh of allMeshes) {
    if (surfaceMeshes.has(mesh)) continue;
    const material = (
      Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
    ) as THREE.MeshStandardMaterial;
    const map = material?.map;
    const image = map?.image as { width?: number; height?: number } | undefined;
    if (!map || !image?.width || !image.height) continue;
    if (image.width * image.height > RETILE_MAX_PIXELS) continue;
    box.setFromObject(mesh);
    box.getSize(size);
    if (Math.max(size.x, size.y, size.z) < RETILE_MIN_SIZE) continue;
    // Une trame ne se pose que sur un mur, une glissière, un talus. Une plaque
    // horizontale — marquage, dalle, gomme — recevait des UV projetés à la
    // verticale et se lisait comme une texture cassée posée sur la piste.
    if (size.y < Math.max(size.x, size.z) * 0.2) continue;
    // L'axe le plus fin est la normale de la face : on projette sur les deux autres.
    const thin = size.x <= size.y && size.x <= size.z ? 0 : size.y <= size.z ? 1 : 2;
    const axisA = thin === 2 ? 0 : thin === 1 ? 0 : 2;
    const axisB = thin === 0 ? 1 : 2;
    const uv = mesh.geometry.attributes.uv;
    const positions = mesh.geometry.attributes.position;
    if (!uv || uv.count !== positions.count) continue;
    for (let i = 0; i < positions.count; i++) {
      scratch.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
      uv.setXY(i, scratch.getComponent(axisA) / RETILE_METRES, scratch.getComponent(axisB) / RETILE_METRES);
    }
    uv.needsUpdate = true;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.needsUpdate = true;
    retiled++;
  }
  console.log(`Matières : ${retiled} maillages retuiles à ${RETILE_METRES} m (textures étirées)`);

  // 7. Départ : la ligne droite des stands, dans le repère du monde.
  const spawnX = CIRCUIT.cx + (START_LOCAL.x * cos + START_LOCAL.z * sin) * CIRCUIT.scale;
  const spawnZ = CIRCUIT.cz + (-START_LOCAL.x * sin + START_LOCAL.z * cos) * CIRCUIT.scale;
  const spawn = {
    x: spawnX,
    z: spawnZ,
    heading: START_LOCAL.heading + CIRCUIT.yaw,
  };
  // Le tracé de la carte est calculé sur la trame d'asphalte, pas sur les huit
  // portes : le chemin le plus court entre deux portes suit les triangles de
  // la piste. Sans lui, la ligne droite entre deux portes coupait les esses.
  const map = traceTrackMap(road, [
    { x: spawn.x, z: spawn.z },
    ...(options.mapWaypoints ?? []),
  ]);

  // 8. Forêt de Suzuka : le relevé livre ses arbres en plaques vertes dans un
  // seul maillage. On masque ce maillage (son collider est déjà posé) et on
  // replante les mêmes positions en vrais arbres low-poly instanciés.
  const forest = buildSuzukaTrees(scene, root);
  if (forest) {
    triangles += forest.triangles;
    meshes += (forest.broadleaf > 0 ? 1 : 0) + (forest.conifer > 0 ? 1 : 0);
    console.log(
      `Arbres : ${forest.trees} arbres 3D plantés sur ${forest.components} plaques ` +
        `(${forest.broadleaf} feuillus, ${forest.conifer} conifères)`,
    );
  }

  // Diagnostic des scripts de test (voir scripts/probe-*.mjs) : le classement
  // des maillages, tel qu'il a servi à bâtir le collider.
  (globalThis as unknown as { __sp95Circuit?: unknown }).__sp95Circuit = {
    root,
    groundMeshes,
    asphaltMeshes,
    looseMeshes,
    overlayMeshes,
    trackMeshes,
    // Sondes des scripts : cotes réellement lues par les roues, trame qui sert
    // de collider, et écart entre les deux (voir `scripts/tmp-track-audit.mjs`).
    floorAt,
    roadHeightAt: roadQuery,
    flatRoad: road,
    roadCore,
    offTrack,
    spawn,
    // Tracé exact de la mini-carte ; il sert aussi de référence aux secteurs.
    map,
    plate: {
      cx: CIRCUIT.cx,
      cz: CIRCUIT.cz,
      halfX: CIRCUIT.plateHalfX,
      halfZ: CIRCUIT.plateHalfZ,
      scale: CIRCUIT.scale,
      yaw: CIRCUIT.yaw,
    },
  };

  return {
    spawn,
    map,
    meshes,
    triangles: Math.round(triangles),
    loadMs: Math.round(loadMs),
    buildMs: Math.round(performance.now() - buildStarted),
  };
}

/**
 * Axe de la piste pour la mini-carte, par plus court chemin sur les triangles
 * d'asphalte. Chaque triangle est un nœud, deux triangles qui partagent une
 * arête sont voisins : le chemin suit donc les virages et les deux tabliers du
 * croisement en huit restent séparés (leurs sommets ont des cotes distinctes).
 *
 * Un A* par tronçon entre deux portes suffit ; 3 000 triangles, huit tronçons.
 */
function traceTrackMap(
  road: RoadSurface,
  waypoints: { x: number; z: number }[],
): { x: number; y: number; z: number }[] {
  const count = road.triangles;
  if (count < 4 || waypoints.length < 2) return [];
  const vertices = road.vertices;
  const indices = road.indices;
  const nodes: { x: number; y: number; z: number }[] = [];
  for (let triangle = 0; triangle < count; triangle++) {
    let x = 0;
    let y = 0;
    let z = 0;
    for (let corner = 0; corner < 3; corner++) {
      const vertex = indices[triangle * 3 + corner] * 3;
      x += vertices[vertex];
      y += vertices[vertex + 1];
      z += vertices[vertex + 2];
    }
    nodes.push({ x: x / 3, y: y / 3, z: z / 3 });
  }

  // Adjacence par arête partagée : deux triangles voisins se suivent sur la
  // même dalle. L'asphalte est livré en dix maillages : leurs sommets de bord
  // ont le même X/Y/Z mais des indices différents. Sans soudure, la boucle
  // était coupée à la ligne de départ et l'A* faisait le tour par l'autre
  // côté, ce qui dessinait deux fois la piste. On soude donc les positions.
  const welded = new Map<string, number>();
  let nextWelded = 0;
  const weld = (vertex: number): number => {
    const x = vertices[vertex * 3];
    const y = vertices[vertex * 3 + 1];
    const z = vertices[vertex * 3 + 2];
    // Tolérance de 1 cm : assez large pour les arrondis du relevé, assez
    // fine pour ne pas coller deux tabliers qui se croisent à des cotes
    // différentes.
    const key = `${Math.round(x * 100)}:${Math.round(y * 100)}:${Math.round(z * 100)}`;
    const existing = welded.get(key);
    if (existing !== undefined) return existing;
    welded.set(key, nextWelded);
    return nextWelded++;
  };
  const edgeTriangles = new Map<string, number[]>();
  const addEdge = (a: number, b: number, triangle: number): void => {
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    const list = edgeTriangles.get(key);
    if (list) list.push(triangle);
    else edgeTriangles.set(key, [triangle]);
  };
  for (let triangle = 0; triangle < count; triangle++) {
    const a = weld(indices[triangle * 3]);
    const b = weld(indices[triangle * 3 + 1]);
    const c = weld(indices[triangle * 3 + 2]);
    addEdge(a, b, triangle);
    addEdge(b, c, triangle);
    addEdge(c, a, triangle);
  }
  const neighbours: number[][] = Array.from({ length: count }, () => []);
  for (const list of edgeTriangles.values()) {
    if (list.length < 2) continue;
    for (const a of list) {
      for (const b of list) if (a !== b) neighbours[a].push(b);
    }
  }

  // Le réseau d'asphalte contient aussi des plaques isolées (voie des stands,
  // raccords). Le plus grand ensemble connexe est la piste : on y choisit les
  // nœuds, sinon le départ tombait sur une plaque déconnectée et aucun chemin
  // n'existait vers la première porte.
  const component = new Int32Array(count).fill(-1);
  let trackComponent = -1;
  let trackSize = 0;
  for (let startNode = 0; startNode < count; startNode++) {
    if (component[startNode] !== -1) continue;
    const queue = [startNode];
    component[startNode] = startNode;
    let size = 0;
    for (let head = 0; head < queue.length; head++) {
      const node = queue[head];
      size++;
      for (const next of neighbours[node]) {
        if (component[next] !== -1) continue;
        component[next] = startNode;
        queue.push(next);
      }
    }
    if (size > trackSize) {
      trackSize = size;
      trackComponent = startNode;
    }
  }

  const nearest = (point: { x: number; z: number }): number => {
    let best = 0;
    let bestDistance = Infinity;
    for (let index = 0; index < count; index++) {
      if (component[index] !== trackComponent) continue;
      const node = nodes[index];
      const distance = Math.hypot(node.x - point.x, node.z - point.z);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    }
    return best;
  };

  const route = (start: number, goal: number): number[] | null => {
    const distance = new Float64Array(count).fill(Infinity);
    const parent = new Int32Array(count).fill(-1);
    const closed = new Uint8Array(count);
    distance[start] = 0;
    const heuristic = (node: number): number =>
      Math.hypot(nodes[node].x - nodes[goal].x, nodes[node].z - nodes[goal].z);
    const heap: number[] = [];
    const scores: number[] = [];
    const push = (node: number, score: number): void => {
      heap.push(node);
      scores.push(score);
      let index = heap.length - 1;
      while (index > 0) {
        const up = (index - 1) >> 1;
        if (scores[up] <= scores[index]) break;
        [heap[up], heap[index]] = [heap[index], heap[up]];
        [scores[up], scores[index]] = [scores[index], scores[up]];
        index = up;
      }
    };
    const pop = (): number => {
      const first = heap[0];
      const last = heap.pop()!;
      const lastScore = scores.pop()!;
      if (heap.length > 0) {
        heap[0] = last;
        scores[0] = lastScore;
        let index = 0;
        for (;;) {
          const left = index * 2 + 1;
          const right = left + 1;
          let smallest = index;
          if (left < heap.length && scores[left] < scores[smallest]) smallest = left;
          if (right < heap.length && scores[right] < scores[smallest]) smallest = right;
          if (smallest === index) break;
          [heap[smallest], heap[index]] = [heap[index], heap[smallest]];
          [scores[smallest], scores[index]] = [scores[index], scores[smallest]];
          index = smallest;
        }
      }
      return first;
    };
    push(start, heuristic(start));
    while (heap.length > 0) {
      const current = pop();
      if (current === goal) {
        const path: number[] = [];
        for (let node = goal; node !== -1; node = parent[node]) path.push(node);
        return path.reverse();
      }
      if (closed[current]) continue;
      closed[current] = 1;
      for (const next of neighbours[current]) {
        if (closed[next]) continue;
        const step = Math.hypot(
          nodes[next].x - nodes[current].x,
          nodes[next].y - nodes[current].y,
          nodes[next].z - nodes[current].z,
        );
        const candidate = distance[current] + step;
        if (candidate >= distance[next]) continue;
        distance[next] = candidate;
        parent[next] = current;
        push(next, candidate + heuristic(next));
      }
    }
    return null;
  };

  // On ne garde que des nœuds de piste : une porte peut être mesurée à
  // quelques mètres de l'asphalte, et l'ajouter telle quelle faisait un saut
  // dans le tracé. Le départ est lui aussi ramené sur le nœud le plus proche.
  const first = nearest(waypoints[0]);
  let previous = first;
  const map: { x: number; y: number; z: number }[] = [
    { x: nodes[first].x, y: nodes[first].y, z: nodes[first].z },
  ];
  for (let index = 1; index < waypoints.length; index++) {
    const target = nearest(waypoints[index]);
    const path = route(previous, target);
    if (!path) {
      console.log(`Carte : tronçon ${index} sans chemin, on garde le nœud de piste`);
      map.push({ x: nodes[target].x, y: nodes[target].y, z: nodes[target].z });
    } else {
      for (const node of path) {
        const point = nodes[node];
        const last = map[map.length - 1];
        // Un point tous les 8 m suffit : la mini-carte arrondit ensuite la
        // ligne, et 3 000 points n'apporteraient que du bruit.
        if (!last || Math.hypot(point.x - last.x, point.z - last.z) >= 8) {
          map.push({ x: point.x, y: point.y, z: point.z });
        }
      }
    }
    // Le nœud d'arrivée est toujours ajouté : sans lui, le tronçon suivant
    // partait d'un point qui n'était pas le dernier dessiné et la ligne sautait.
    const endpoint = nodes[target];
    const last = map[map.length - 1];
    if (!last || Math.hypot(endpoint.x - last.x, endpoint.z - last.z) > 0.5) {
      map.push({ x: endpoint.x, y: endpoint.y, z: endpoint.z });
    }
    previous = target;
  }
  // On renvoie la boucle ouverte : le premier point est la grille, le dernier
  // la sortie du dernier virage. Le dessin referme la ligne droite de départ,
  // qui n'a pas d'asphalte sous la grille et ne peut donc pas être tracée par
  // l'A*. Un doublon du premier point ferait une tangente nulle à la spline.
  return map.length >= 4 ? map : [];
}
