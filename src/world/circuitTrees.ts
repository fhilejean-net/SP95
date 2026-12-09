/**
 * Remplace la forêt « carton » du relevé de Suzuka.
 *
 * Le GLB livre ses 5 000 arbres dans **un seul maillage** (`TREE09`) : chaque
 * arbre est une ou deux plaques verticales de 4 à 20 triangles, sans texture,
 * colorées d'un vert sombre. À hauteur de pare-chocs, on ne voit que des
 * rectangles. On garde le maillage dans le collider (la voiture bute toujours
 * sur les mêmes troncs) mais on le retire du rendu, et on replante les mêmes
 * positions avec deux vrais arbres low-poly, instanciés en deux appels de
 * dessin : un feuillu à deux houppes et un conifère à trois étages.
 *
 * Les positions sont retrouvées en découpant le maillage fusionné en
 * composantes connexes. Les deux plaques d'un même arbre sont fusionnées
 * (centres à moins de 2 m) pour ne pas planter deux arbres au même endroit.
 * Tout est déterministe : même forêt à chaque chargement.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface TreeSpot {
  x: number;
  z: number;
  base: number;
  height: number;
  width: number;
}

export interface SuzukaTrees {
  /** Arbres plantés après fusion des plaques. */
  trees: number;
  /** Plaques du maillage d'origine. */
  components: number;
  broadleaf: number;
  conifer: number;
  /** Triangles ajoutés au rendu. */
  triangles: number;
}

/** Cellule de la grille de fusion des deux plaques d'un même arbre. */
const MERGE_CELL = 2.5;
/** Deux composantes plus proches que ça sont le même arbre. */
const MERGE_RADIUS = 2.1;
/** Hauteur sous laquelle une composante est un buisson, pas un arbre. */
const MIN_TREE_HEIGHT = 3.5;
/** Hauteur au-dessus de laquelle la composante est un décor, pas un arbre. */
const MAX_TREE_HEIGHT = 55;

/**
 * Découpe un maillage fusionné en arbres individuels.
 *
 * On soude les sommets par position (au centimètre) avant de faire l'union des
 * triangles : les plaques d'un arbre ne partagent pas forcément d'index, mais
 * elles se touchent au sol. Chaque composante donne une boîte ; les composantes
 * trop larges pour leur hauteur sont des massifs ou des talus, pas des arbres.
 */
export function extractTreeSpots(mesh: THREE.Mesh): TreeSpot[] {
  const geometry = mesh.geometry;
  const positions = geometry.attributes.position;
  const index = geometry.index;
  if (!positions || positions.count < 3) return [];
  mesh.updateWorldMatrix(true, false);

  const parent: number[] = [];
  const vertices: number[] = [];
  const keys = new Map<string, number>();
  const point = new THREE.Vector3();
  const find = (value: number): number => {
    let root = value;
    while (parent[root] !== root) root = parent[root];
    while (parent[value] !== root) {
      const next = parent[value];
      parent[value] = root;
      value = next;
    }
    return root;
  };
  const union = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };
  const idOf = (vertex: number): number => {
    point.fromBufferAttribute(positions, vertex).applyMatrix4(mesh.matrixWorld);
    const key = `${Math.round(point.x * 100)}:${Math.round(point.y * 100)}:${Math.round(point.z * 100)}`;
    let id = keys.get(key);
    if (id === undefined) {
      id = parent.length;
      keys.set(key, id);
      parent.push(id);
      vertices.push(point.x, point.y, point.z);
    }
    return id;
  };

  const count = index ? index.count : positions.count;
  for (let i = 0; i + 2 < count; i += 3) {
    const a = idOf(index ? index.getX(i) : i);
    const b = idOf(index ? index.getX(i + 1) : i + 1);
    const c = idOf(index ? index.getX(i + 2) : i + 2);
    union(a, b);
    union(b, c);
    union(a, c);
  }

  const bounds = new Map<number, {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
  }>();
  for (let id = 0; id < parent.length; id++) {
    const root = find(id);
    let box = bounds.get(root);
    if (!box) {
      box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
      bounds.set(root, box);
    }
    const x = vertices[id * 3];
    const y = vertices[id * 3 + 1];
    const z = vertices[id * 3 + 2];
    if (x < box.minX) box.minX = x;
    if (x > box.maxX) box.maxX = x;
    if (y < box.minY) box.minY = y;
    if (y > box.maxY) box.maxY = y;
    if (z < box.minZ) box.minZ = z;
    if (z > box.maxZ) box.maxZ = z;
  }

  const spots: TreeSpot[] = [];
  for (const box of bounds.values()) {
    const height = box.maxY - box.minY;
    const width = Math.max(box.maxX - box.minX, box.maxZ - box.minZ);
    if (height < MIN_TREE_HEIGHT || height > MAX_TREE_HEIGHT) continue;
    // Une plaque d'arbre est haute et étroite ; une bande de sol ou un talus
    // est large et bas. Les deux plaques croisées d'un arbre restent sous ce
    // seuil.
    if (width > height * 2.5) continue;
    spots.push({
      x: (box.minX + box.maxX) / 2,
      z: (box.minZ + box.maxZ) / 2,
      base: box.minY,
      height,
      width,
    });
  }
  return spots;
}

/**
 * Fusionne les deux plaques d'un même arbre. On trie par hauteur décroissante
 * pour garder la plus grande et écarter sa voisine. Une grille de 2,5 m évite
 * de comparer 5 000 positions deux à deux.
 */
export function mergeTreeSpots(spots: TreeSpot[]): TreeSpot[] {
  const sorted = spots.slice().sort((a, b) => b.height - a.height);
  const kept: TreeSpot[] = [];
  const cells = new Map<string, number[]>();
  for (const spot of sorted) {
    const gx = Math.floor(spot.x / MERGE_CELL);
    const gz = Math.floor(spot.z / MERGE_CELL);
    let duplicate = false;
    for (let dz = -1; dz <= 1 && !duplicate; dz++) {
      for (let dx = -1; dx <= 1 && !duplicate; dx++) {
        const list = cells.get(`${gx + dx}:${gz + dz}`);
        if (!list) continue;
        for (const index of list) {
          const other = kept[index];
          if (Math.hypot(other.x - spot.x, other.z - spot.z) > MERGE_RADIUS) continue;
          // Deux plaques d'un même arbre ont la même hauteur à quelques
          // centimètres près ; deux arbres voisins peuvent différer.
          if (Math.abs(other.height - spot.height) > Math.max(2.5, spot.height * 0.18)) continue;
          duplicate = true;
          break;
        }
      }
    }
    if (duplicate) continue;
    const index = kept.length;
    kept.push(spot);
    const key = `${gx}:${gz}`;
    const list = cells.get(key);
    if (list) list.push(index);
    else cells.set(key, [index]);
  }
  return kept;
}

/** Couleur de sommet sur une géométrie non indexée. */
function paint(geometry: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const source = geometry.index ? geometry.toNonIndexed() : geometry;
  source.deleteAttribute('uv');
  const count = source.attributes.position.count;
  const tint = new THREE.Color(color);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = tint.r;
    colors[i * 3 + 1] = tint.g;
    colors[i * 3 + 2] = tint.b;
  }
  source.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return source;
}

/** Petit arbre feuillu : tronc + deux houppes irrégulières. */
function broadleafGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.055, 0.085, 0.5, 5, 1, true);
  trunk.translate(0, 0.25, 0);
  parts.push(paint(trunk, 0x493927));

  const lower = new THREE.IcosahedronGeometry(0.44, 0);
  lower.scale(1, 0.88, 1);
  lower.translate(0, 0.63, 0);
  parts.push(paint(lower, 0x3c5a2d));

  const upper = new THREE.IcosahedronGeometry(0.3, 0);
  upper.scale(0.95, 0.8, 0.95);
  upper.translate(0.07, 0.93, -0.04);
  parts.push(paint(upper, 0x4a6b35));

  const merged = mergeGeometries(parts, false);
  if (!merged) throw new Error('Géométrie de feuillu vide');
  merged.computeBoundingSphere();
  return merged;
}

/** Conifère : tronc + trois étages de cônes. */
function coniferGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.05, 0.08, 0.43, 5, 1, true);
  trunk.translate(0, 0.215, 0);
  parts.push(paint(trunk, 0x433323));

  const levels: [number, number, number][] = [
    [0.5, 0.58, 0.46],
    [0.38, 0.5, 0.67],
    [0.25, 0.42, 0.86],
  ];
  for (const [radius, height, y] of levels) {
    const cone = new THREE.ConeGeometry(radius, height, 6, 1, true);
    cone.translate(0, y, 0);
    parts.push(paint(cone, y > 0.8 ? 0x456a37 : y > 0.6 ? 0x35542c : 0x2d4a26));
  }

  const merged = mergeGeometries(parts, false);
  if (!merged) throw new Error('Géométrie de conifère vide');
  merged.computeBoundingSphere();
  return merged;
}

/** Nombre reproductible entre 0 et 1 pour une position. */
function hash(x: number, z: number): number {
  const value = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return value - Math.floor(value);
}

/**
 * Cache le maillage `TREE09` et plante les arbres de remplacement.
 * Le maillage d'origine reste dans la scène et dans le collider : seuls ses
 * pixels disparaissent. La voiture continue donc de buter sur les troncs.
 */
export function buildSuzukaTrees(scene: THREE.Scene, root: THREE.Object3D): SuzukaTrees | null {
  const sources: THREE.Mesh[] = [];
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materialName = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material)?.name ?? '';
    if (materialName === 'TREE09' || mesh.name === 'suzuka_2001_293') sources.push(mesh);
  });
  const source = sources[0];
  if (!source) return null;

  const components = extractTreeSpots(source);
  const spots = mergeTreeSpots(components);
  if (spots.length === 0) return null;

  const broadleafSpots: TreeSpot[] = [];
  const coniferSpots: TreeSpot[] = [];
  for (const spot of spots) {
    // 68 % de feuillus : la forêt de Suzuka n'est pas une sapinière.
    if (hash(spot.x, spot.z) < 0.68) broadleafSpots.push(spot);
    else coniferSpots.push(spot);
  }

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    metalness: 0,
    flatShading: true,
  });

  let triangles = 0;
  const plant = (variant: 'broadleaf' | 'conifer', list: TreeSpot[]): void => {
    if (list.length === 0) return;
    const geometry = variant === 'broadleaf' ? broadleafGeometry() : coniferGeometry();
    const normalized = variant === 'broadleaf' ? 1.12 : 1.07;
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    mesh.name = `suzuka-trees-${variant}`;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < list.length; i++) {
      const spot = list[i];
      const jitter = 0.86 + hash(spot.z, spot.x) * 0.3;
      const size = (spot.height / normalized) * jitter;
      position.set(spot.x, spot.base - 0.12, spot.z);
      quaternion.setFromAxisAngle(up, hash(spot.x + 13.7, spot.z - 8.1) * Math.PI * 2);
      scale.setScalar(size);
      matrix.compose(position, quaternion, scale);
      mesh.setMatrixAt(i, matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    scene.add(mesh);
    triangles += geometry.attributes.position.count / 3 * list.length;
  };

  plant('broadleaf', broadleafSpots);
  plant('conifer', coniferSpots);

  // Le maillage d'origine est masqué après la construction du collider : la
  // forêt de rectangles disparaît, les collisions restent à leur place.
  source.visible = false;

  return {
    trees: spots.length,
    components: components.length,
    broadleaf: broadleafSpots.length,
    conifer: coniferSpots.length,
    triangles,
  };
}
