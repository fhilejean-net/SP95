import * as THREE from 'three';
import { smoothTrackHeights } from './trackSmooth.ts';

/**
 * Surface roulable du circuit, reconstruite à partir des triangles d'asphalte.
 *
 * Le modèle est un relevé de Suzuka : 51 m de dénivelé, des tabliers qui se
 * croisent en huit, des dalles de trente mètres pour quatre sommets et des cotes
 * quantifiées. Deux défauts en sortaient, tous deux visibles au volant :
 *
 * - Une grille bâtie par *primitive* mélange les tabliers quand un même maillage
 *   porte le pont et la route du dessous. Un quad reliait alors les deux niveaux
 *   par une rampe à 257 % : c'est le monticule invisible qui envoyait la voiture
 *   dans les panneaux, puis la laissait retomber à travers la piste.
 * - Un quad n'était émis que si ses quatre coins appartenaient au maillage : au
 *   bord de l'asphalte, une bande de trois mètres n'avait aucune collision et la
 *   voiture y tombait.
 *
 * Ici les triangles sont d'abord soudés en **tabliers** (composantes connexes
 * par position), puis chaque tablier reçoit sa propre grille, lissée et fermée
 * sur elle-même. Aucun quad ne franchit donc deux niveaux, et la grille est
 * close partout où l'asphalte existe. Un quad dont les coins s'écartent de plus
 * de `MAX_QUAD_SPREAD` reste une anomalie de relevé : il est écarté plutôt que
 * de servir de tremplin.
 */

/** Case de la grille, en mètres. */
const ROAD_CELL = 3;
/**
 * Écart de cote toléré entre les coins d'un quad. Une route de course ne dépasse
 * pas 15 % de pente, soit 0,45 m par case ; 1,6 m laisse passer les raccords de
 * vibreurs et refuse tout ce qui relie deux tabliers.
 */
const MAX_QUAD_SPREAD = 1.6;
/**
 * Écart maximal d'un nœud à la médiane de son voisinage, par passe de
 * limitation. Le lissage médian laisse passer des bosses d'un mètre au raccord
 * de deux tabliers — de quoi envoyer la voiture dans les panneaux ; trois passes
 * à 30 cm ramènent la piste sous 20 % de pente sans toucher aux montées
 * régulières, où la médiane vaut la cote du nœud.
 */
const MAX_STEP = 0.3;
const LIMIT_PASSES = 3;
/** Deux sommets plus proches que ça sont le même point du maillage. */
export const WELD = 0.01;
/** Épaisseur au-dessus du sol en dessous de laquelle rien ne peut bloquer. */
const PHANTOM_MIN_LIFT = 0.08;
/** Au-delà, ce n'est plus un obstacle posé sur la piste (pont, passerelle). */
const PHANTOM_MAX_LIFT = 3.5;
/**
 * Un triangle n'est un obstacle *posé à plat* que s'il regarde le ciel. Sans ce
 * filtre, le nettoyage retirait aussi tout ce qui se dresse au bord de la
 * piste — barrières, panneaux, arbres, marshals : 12 923 triangles de décor ont
 * disparu du rendu et du collider, et le joueur a vu la moitié des textures
 * s'évaporer. Une paroi verticale n'a jamais bloqué la piste en travers.
 */
const PHANTOM_FLATNESS = 0.55;
/** Écart au-delà duquel deux fronts du collet ne se rejoignent pas. */
const COLLAR_MAX_GAP = 0.5;
/**
 * Composante verticale minimale de la normale d'une face **roulable**. En
 * dessous (38° de pente), c'est une paroi ou une languette de relevé : mur de la
 * voie des stands, côté de vibreur, arête de marquage. Une roue n'y roule pas et
 * le rayon ne doit pas la lire comme un sol — sur les 2 995 triangles
 * d'asphalte, 118 sont dans ce cas et faisaient sauter la caisse.
 */
const MIN_UPWARD = 0.8;

export interface RoadSurface {
  vertices: Float32Array;
  indices: Uint32Array;
  triangles: number;
  /** Pente la plus forte entre deux nœuds d'un même tablier, en %. */
  maxGrade: number;
  /** Tabliers distincts trouvés dans l'asphalte. */
  decks: number;
  /** Quads écartés parce qu'ils reliaient deux niveaux. */
  dropped: number;
}

function nodeKey(i: number, j: number): number {
  return (i + 100000) * 1000000 + (j + 100000);
}

function nodeCell(key: number): [number, number] {
  return [Math.floor(key / 1000000) - 100000, (key % 1000000) - 100000];
}

/** Cote médiane : un vibreur isolé ne tire pas la trame à lui. */
function median(values: number[]): number {
  values.sort((a, b) => a - b);
  return values[values.length >> 1];
}

export function buildRoadSurface(
  meshes: THREE.Mesh[],
  collar = 0,
  filledDrop = 0,
): RoadSurface {
  const point = new THREE.Vector3();
  const xs: number[] = [];
  const ys: number[] = [];
  const zs: number[] = [];
  /** Triangles du fichier, en indices globaux de sommet. */
  const faces: number[] = [];

  for (const mesh of meshes) {
    const positions = mesh.geometry.attributes.position;
    if (!positions || positions.count < 3) continue;
    const start = xs.length;
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
      xs.push(point.x);
      ys.push(point.y);
      zs.push(point.z);
    }
    const index = mesh.geometry.index;
    if (index) {
      for (let i = 0; i + 2 < index.count; i += 3) {
        faces.push(start + index.getX(i), start + index.getX(i + 1), start + index.getX(i + 2));
      }
    } else {
      for (let i = 0; i + 2 < positions.count; i += 3) {
        faces.push(start + i, start + i + 1, start + i + 2);
      }
    }
  }

  // 1. Soudure par position : deux primitives voisines partagent la même arête
  // logique sans partager leurs indices, et les tuiles du fichier sont
  // quantifiées. Sans cette soudure, un tablier se couperait à chaque couture.
  const total = xs.length;
  const parent = new Int32Array(total);
  for (let i = 0; i < total; i++) parent[i] = i;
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
  const welded = new Map<string, number>();
  for (let i = 0; i < total; i++) {
    const key = `${Math.round(xs[i] / WELD)}:${Math.round(ys[i] / WELD)}:${Math.round(zs[i] / WELD)}`;
    const other = welded.get(key);
    if (other === undefined) welded.set(key, i);
    else union(other, i);
  }
  welded.clear();

  // 2. Tabliers : les triangles reliés par au moins un sommet soudé.
  const byRoot = new Map<number, number[]>();
  for (let f = 0; f < faces.length; f += 3) {
    union(faces[f], faces[f + 1]);
    union(faces[f + 1], faces[f + 2]);
  }
  for (let f = 0; f < faces.length; f += 3) {
    const root = find(faces[f]);
    const list = byRoot.get(root);
    if (list) list.push(f);
    else byRoot.set(root, [f]);
  }

  const vertices: number[] = [];
  const indices: number[] = [];
  /** Coins fabriqués hors asphalte : ils seront enfoncés sous l'herbe. */
  const filledVertices = new Set<number>();
  let maxGrade = 0;
  let dropped = 0;
  let decks = 0;

  for (const deckFaces of byRoot.values()) {
    if (deckFaces.length === 0) continue;
    // 3. Rasterisation : chaque nœud de la grille prend la cote du triangle du
    // tablier qui le contient, lue barycentriquement.
    const nodes = new Map<number, number>();
    const cellNodes = new Map<number, number[]>();
    for (const f of deckFaces) {
      const a = faces[f];
      const b = faces[f + 1];
      const c = faces[f + 2];
      const ax = xs[a];
      const bx = xs[b];
      const cx = xs[c];
      const az = zs[a];
      const bz = zs[b];
      const cz = zs[c];
      const ay = ys[a];
      const by = ys[b];
      const cy = ys[c];
      const denom = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      if (Math.abs(denom) < 1e-9) continue;
      const i0 = Math.ceil(Math.min(ax, bx, cx) / ROAD_CELL);
      const i1 = Math.floor(Math.max(ax, bx, cx) / ROAD_CELL);
      const j0 = Math.ceil(Math.min(az, bz, cz) / ROAD_CELL);
      const j1 = Math.floor(Math.max(az, bz, cz) / ROAD_CELL);
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const key = nodeKey(i, j);
          if (nodes.has(key)) continue;
          const px = i * ROAD_CELL;
          const pz = j * ROAD_CELL;
          const alpha = ((pz - az) * (cx - ax) - (px - ax) * (cz - az)) / denom;
          const beta = ((bz - az) * (px - ax) - (bx - ax) * (pz - az)) / denom;
          if (alpha < -1e-6 || beta < -1e-6 || alpha + beta > 1 + 1e-6) continue;
          nodes.set(key, ay + (by - ay) * alpha + (cy - ay) * beta);
          const cell = nodeKey(Math.floor(px / ROAD_CELL), Math.floor(pz / ROAD_CELL));
          const list = cellNodes.get(cell);
          if (list) list.push(key);
          else cellNodes.set(cell, [key]);
        }
      }
    }
    if (nodes.size === 0) continue;
    decks++;

    /** Voisins d'un nœud dans *ce* tablier, lus dans une carte donnée. */
    const neighbours = (key: number, source: Map<number, number>): number[] => {
      const out: number[] = [];
      const [i, j] = nodeCell(key);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const list = cellNodes.get(nodeKey(i + dx, j + dz));
          if (!list) continue;
          for (const other of list) {
            const value = source.get(other);
            if (value !== undefined) out.push(value);
          }
        }
      }
      return out;
    };

    // Médiane des nœuds bruts : elle garde les bords et la montée du tour, mais
    // recopie une alternance de marches. La moyenne, calculée sur les médianes,
    // efface cette alternance sans baisser la piste.
    const medians = new Map<number, number>();
    for (const [key, height] of nodes) {
      const samples = neighbours(key, nodes);
      medians.set(key, samples.length > 0 ? median(samples) : height);
    }
    let smoothed = new Map<number, number>();
    for (const [key, height] of medians) {
      const samples = neighbours(key, medians);
      let sum = 0;
      for (const sample of samples) sum += sample;
      smoothed.set(key, samples.length > 0 ? sum / samples.length : height);
    }

    // Limiteur de pente : aucune bosse ne survit plus de trois passes. Il ne
    // touche pas une montée régulière (médiane = cote du nœud), il rabote les
    // picots laissés par les raccords de tuiles et par les deux tabliers.
    for (let pass = 0; pass < LIMIT_PASSES; pass++) {
      const limited = new Map<number, number>();
      for (const [key, height] of smoothed) {
        const samples = neighbours(key, smoothed);
        const middle = samples.length > 0 ? median(samples) : height;
        limited.set(key, Math.max(middle - MAX_STEP, Math.min(middle + MAX_STEP, height)));
      }
      smoothed = limited;
    }

    // 3b. Collet : la plaque déborde de `collar` cases autour du dernier nœud
    // connu, à *sa* cote, propagée de proche en proche. Une roue qui sort du
    // treillis lit alors encore la piste au lieu de l'estimation par cases du
    // modèle — qui remontait au niveau de l'herbe voisine, surélevait la caisse
    // de trente centimètres et la faisait décoller au premier virage.
    //
    // La propagation se fait par voisinage orthogonal : chaque case reprend la
    // cote de la case qui l'a atteinte. La version précédente donnait à chaque
    // case la cote du nœud d'asphalte le plus proche, jusqu'à trois cases plus
    // loin — donc, au bord d'un virage, la cote d'un nœud situé de l'autre côté
    // du virage ou du pont. Il en sortait des coins de 4,9 m et 58° collés au
    // bord de la piste : les roues extérieures montaient dessus, la caisse se
    // mettait de travers et la voiture décollait à chaque courbe.
    if (collar > 0) {
      let frontier = [...smoothed.keys()];
      for (let step = 0; step < collar && frontier.length > 0; step++) {
        const next: number[] = [];
        for (const key of frontier) {
          const height = smoothed.get(key) as number;
          const [i, j] = nodeCell(key);
          for (const other of [
            nodeKey(i + 1, j),
            nodeKey(i - 1, j),
            nodeKey(i, j + 1),
            nodeKey(i, j - 1),
          ]) {
            if (smoothed.has(other)) continue;
            // Deux fronts de collet peuvent se rejoindre sous le pont ou entre
            // les deux branches d'une épingle. Le premier arrivé impose sa
            // cote ; la cellule voisine du second front gardait la sienne et il
            // restait une falaise de sept mètres. On ne remplit pas une case
            // qui toucherait une case déjà remplie à une autre altitude : mieux
            // vaut un trou à neuf mètres de la piste qu'un mur invisible.
            let conflict = false;
            const [kx, kz] = nodeCell(other);
            for (const near of [
              nodeKey(kx + 1, kz),
              nodeKey(kx - 1, kz),
              nodeKey(kx, kz + 1),
              nodeKey(kx, kz - 1),
            ]) {
              const value = smoothed.get(near);
              if (value !== undefined && Math.abs(value - height) > COLLAR_MAX_GAP) {
                conflict = true;
                break;
              }
            }
            if (conflict) continue;
            smoothed.set(other, height);
            next.push(other);
          }
        }
        frontier = next;
      }
    }

    // 4. Quads : trois coins suffisent, le quatrième prend leur moyenne. Un bord
    // d'asphalte est donc couvert jusqu'à son dernier nœud, sans trou de trois
    // mètres où la voiture tombait.
    const vertexOf = new Map<number, number>();
    for (const [key] of smoothed) {
      const [i, j] = nodeCell(key);
      const grid = [
        { key: nodeKey(i, j), x: i * ROAD_CELL, z: j * ROAD_CELL },
        { key: nodeKey(i + 1, j), x: (i + 1) * ROAD_CELL, z: j * ROAD_CELL },
        { key: nodeKey(i, j + 1), x: i * ROAD_CELL, z: (j + 1) * ROAD_CELL },
        { key: nodeKey(i + 1, j + 1), x: (i + 1) * ROAD_CELL, z: (j + 1) * ROAD_CELL },
      ];
      const corners: { vertex: number; height: number }[] = [];
      let known = 0;
      let sum = 0;
      for (const corner of grid) {
        const height = smoothed.get(corner.key);
        if (height === undefined) continue;
        known++;
        sum += height;
      }
      if (known < 3) continue;
      const fill = sum / known;
      for (const corner of grid) {
        const sampled = smoothed.get(corner.key);
        const height = sampled ?? fill;
        const id = vertexOf.get(corner.key);
        if (id !== undefined) {
          corners.push({ vertex: id, height });
          continue;
        }
        const vertex = vertices.length / 3;
        vertexOf.set(corner.key, vertex);
        vertices.push(corner.x, height, corner.z);
        // Avec un collet nul, un coin sans cote est forcément *hors* de
        // l'asphalte : on l'enfonce plus bas que l'herbe pour que le quads de
        // bord ne forme pas une chaussée invisible au-dessus du bas-côté.
        if (sampled === undefined) filledVertices.add(vertex);
        corners.push({ vertex, height });
      }
      const heights = corners.map((corner) => corner.height);
      const spread = Math.max(...heights) - Math.min(...heights);
      if (spread > MAX_QUAD_SPREAD) {
        dropped++;
        continue;
      }
      indices.push(corners[0].vertex, corners[2].vertex, corners[1].vertex);
      indices.push(corners[1].vertex, corners[2].vertex, corners[3].vertex);
      for (const [first, second] of [
        [corners[0], corners[2]],
        [corners[2], corners[3]],
        [corners[3], corners[1]],
        [corners[1], corners[0]],
      ]) {
        const grade = (Math.abs(first.height - second.height) / ROAD_CELL) * 100;
        if (grade > maxGrade) maxGrade = grade;
      }
    }
  }

  if (filledDrop > 0) {
    for (const vertex of filledVertices) vertices[vertex * 3 + 1] -= filledDrop;
  }

  return {
    vertices: new Float32Array(vertices),
    indices: new Uint32Array(indices),
    triangles: indices.length / 3,
    maxGrade,
    decks,
    dropped,
  };
}

/**
 * Surface roulable brute : les triangles de l'asphalte eux-mêmes.
 *
 * La trame de 3 m (`buildRoadSurface`) avait deux défauts mesurés au banc sur
 * Suzuka : 23 quads écartés et 16 % de l'asphalte sans aucune collision — des
 * trous où les quatre rayons de roue ne trouvent plus rien, la voiture tombe
 * dessous puis remonte d'un coup — et des rampes à 52 % là où le lissage
 * raccordait deux tuiles voisines. Ces rampes sont les bosses que le joueur
 * sentait dans les virages.
 *
 * Ici la roue lit exactement le maillage que le joueur voit : aucune bosse
 * inventée, aucun trou, et 2 995 triangles au lieu de 13 250. Les faces
 * verticales ne sont pas roulables et sont écartées ; les sommets sont soudés à
 * 1 cm pour fermer les coutures de quantification entre tuiles, et une face
 * orientée vers le bas est retournée pour que le rayon de roue lise une normale
 * vers le ciel.
 */
export function buildRoadMesh(meshes: THREE.Mesh[]): RoadSurface {
  const point = new THREE.Vector3();
  const source: number[] = [];
  const faces: number[] = [];
  for (const mesh of meshes) {
    const positions = mesh.geometry.attributes.position;
    if (!positions || positions.count < 3) continue;
    const start = source.length / 3;
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
      source.push(point.x, point.y, point.z);
    }
    const index = mesh.geometry.index;
    const count = index ? index.count : positions.count;
    for (let i = 0; i + 2 < count; i += 3) {
      faces.push(
        start + (index ? index.getX(i) : i),
        start + (index ? index.getX(i + 1) : i + 1),
        start + (index ? index.getX(i + 2) : i + 2),
      );
    }
  }

  // Soudure : deux tuiles qui se touchent sans partager leurs sommets laissent
  // une fissure de quelques centimètres où le rayon de roue passe au travers.
  const welded = new Map<string, number>();
  const remap = new Int32Array(source.length / 3);
  const vertices: number[] = [];
  for (let v = 0; v < remap.length; v++) {
    const x = source[v * 3];
    const y = source[v * 3 + 1];
    const z = source[v * 3 + 2];
    const key = `${Math.round(x / WELD)}:${Math.round(y / WELD)}:${Math.round(z / WELD)}`;
    const known = welded.get(key);
    if (known !== undefined) {
      remap[v] = known;
      continue;
    }
    const id = vertices.length / 3;
    welded.set(key, id);
    vertices.push(x, y, z);
    remap[v] = id;
  }

  const indices: number[] = [];
  let maxGrade = 0;
  let dropped = 0;
  let decks = 0;
  for (const mesh of meshes) if (mesh.geometry.attributes.position?.count) decks++;
  for (let f = 0; f < faces.length; f += 3) {
    const a = remap[faces[f]];
    const b = remap[faces[f + 1]];
    const c = remap[faces[f + 2]];
    if (a === b || b === c || a === c) {
      dropped++;
      continue;
    }
    const ax = vertices[a * 3];
    const ay = vertices[a * 3 + 1];
    const az = vertices[a * 3 + 2];
    const bx = vertices[b * 3];
    const by = vertices[b * 3 + 1];
    const bz = vertices[b * 3 + 2];
    const cx = vertices[c * 3];
    const cy = vertices[c * 3 + 1];
    const cz = vertices[c * 3 + 2];
    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = cx - ax;
    const vy = cy - ay;
    const vz = cz - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz);
    const upward = length > 1e-9 ? Math.abs(ny) / length : 0;
    if (upward < MIN_UPWARD) {
      dropped++;
      continue;
    }
    // Une face du modèle peut être authorée à l'envers : la roue lirait une
    // normale vers le bas et la suspension pousserait dans le sol.
    if (ny < 0) indices.push(a, c, b);
    else indices.push(a, b, c);
    const grade = Math.tan(Math.acos(Math.min(1, upward))) * 100;
    if (grade > maxGrade) maxGrade = grade;
  }

  return {
    vertices: new Float32Array(vertices),
    indices: new Uint32Array(indices),
    triangles: indices.length / 3,
    maxGrade,
    decks,
    dropped,
  };
}

/**
 * Lisse le relief de la **trame roulable**, puis repose ces cotes sur les
 * maillages d'asphalte.
 *
 * L'ordre compte. Le découpage des faces fantômes de `buildRoadMesh` se fait
 * sur la géométrie brute : un raccord de tablier escarpé y est écarté. Lissée
 * d'abord, cette rampe passait sous le seuil de pente, la face était conservée
 * et la couture redevenait un pli de 59° en pleine ligne droite. On lisse donc
 * la trame **après** la découpe, puis on réécrit la même cote dans les sommets
 * du rendu : la roue et l'œil voient toujours exactement la même surface.
 */
export function smoothRoadSurface(
  road: RoadSurface,
  meshes: THREE.Mesh[],
): { moved: number; maxShift: number } {
  const raw = road.vertices;
  const smoothed = smoothTrackHeights(raw);
  let moved = 0;
  let maxShift = 0;
  for (let i = 0; i < raw.length; i += 3) {
    const shift = Math.abs(smoothed[i + 1] - raw[i + 1]);
    if (shift > maxShift) maxShift = shift;
    if (shift > 1e-4) moved++;
  }
  if (moved === 0) return { moved, maxShift };

  // Nœuds de la trame par X/Z (la clé de soudure de `buildRoadMesh`) : un même
  // pilier peut porter deux tabliers, on garde celui qui est à la bonne cote.
  const nodes = new Map<string, number[]>();
  for (let v = 0; v < raw.length / 3; v++) {
    const key = `${Math.round(raw[v * 3] / WELD)}:${Math.round(raw[v * 3 + 2] / WELD)}`;
    const list = nodes.get(key) ?? [];
    list.push(v);
    nodes.set(key, list);
  }

  const point = new THREE.Vector3();
  const local = new THREE.Vector3();
  const inverse = new THREE.Matrix4();
  for (const mesh of meshes) {
    const attribute = mesh.geometry.attributes.position as THREE.BufferAttribute | undefined;
    if (!attribute) continue;
    mesh.updateMatrixWorld(true);
    inverse.copy(mesh.matrixWorld).invert();
    let touched = false;
    for (let i = 0; i < attribute.count; i++) {
      point.fromBufferAttribute(attribute, i).applyMatrix4(mesh.matrixWorld);
      // La clé exacte peut manquer d'un centimètre (arrondi du maillage face à
      // celui de la soudure) : on regarde les huit cases autour avant de laisser
      // le sommet brut. Deux sommets de Suzuka tombaient dans ce trou, sur la
      // couture de la ligne droite.
      let best = -1;
      let bestDy = 2.01;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const list = nodes.get(
            `${Math.round(point.x / WELD) + dx}:${Math.round(point.z / WELD) + dz}`,
          );
          if (!list) continue;
          for (const v of list) {
            const dy = Math.abs(raw[v * 3 + 1] - point.y);
            if (dy < bestDy) {
              bestDy = dy;
              best = v;
            }
          }
        }
      }
      if (best < 0 || Math.abs(smoothed[best * 3 + 1] - point.y) < 1e-4) continue;
      local.set(point.x, smoothed[best * 3 + 1], point.z).applyMatrix4(inverse);
      attribute.setXYZ(i, local.x, local.y, local.z);
      touched = true;
    }
    if (!touched) continue;
    attribute.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
    mesh.geometry.computeBoundingSphere();
    mesh.geometry.computeBoundingBox();
  }

  road.vertices.set(smoothed);
  // Le lissage peut incliner une face au-delà du seuil de roulabilité (le
  // ruban de 20 cm qui couvre la couture de la ligne droite passait de 59° à
  // 79°). Ces faces ne sont pas de la route : on les retire de la trame, comme
  // `buildRoadMesh` le fait à la construction, et on recalcule la pente max.
  const kept: number[] = [];
  let maxGrade = 0;
  for (let t = 0; t + 2 < road.indices.length; t += 3) {
    const a = road.indices[t];
    const b = road.indices[t + 1];
    const c = road.indices[t + 2];
    const ux = smoothed[b * 3] - smoothed[a * 3];
    const uy = smoothed[b * 3 + 1] - smoothed[a * 3 + 1];
    const uz = smoothed[b * 3 + 2] - smoothed[a * 3 + 2];
    const vx = smoothed[c * 3] - smoothed[a * 3];
    const vy = smoothed[c * 3 + 1] - smoothed[a * 3 + 1];
    const vz = smoothed[c * 3 + 2] - smoothed[a * 3 + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz);
    if (length < 1e-9) continue;
    const upward = Math.abs(ny) / length;
    if (upward < MIN_UPWARD) {
      road.dropped++;
      continue;
    }
    maxGrade = Math.max(maxGrade, Math.tan(Math.acos(Math.min(1, upward))) * 100);
    // Une face du modèle peut être authorée à l'envers : la roue lirait une
    // normale vers le bas et la suspension pousserait dans le sol.
    if (ny < 0) kept.push(a, c, b);
    else kept.push(a, b, c);
  }
  road.indices = new Uint32Array(kept);
  road.triangles = kept.length / 3;
  road.maxGrade = maxGrade;
  return { moved, maxShift };
}

export type RoadQuery = (x: number, z: number, reference?: number) => number | null;

export interface TrimmedMesh {
  material: string;
  triangles: number;
}

/**
 * Retire des maillages de gravier et de sable les triangles qui reposent sur
 * l'asphalte.
 *
 * Le relevé pose quelques plaques de gravier à la cote exacte de la piste : à
 * l'écran, elles se lisent comme des taches de béton clair sur le bitume, et la
 * roue les prend pour le sol. On les enlève du rendu **et** de la trame
 * hors-piste (la géométrie est partagée par les deux). Un triangle n'est retiré
 * que si un de ses points tombe sur l'asphalte, à moins de 60 cm au-dessus :
 * les bacs à gravier voisins restent intacts.
 */
export function trimLooseOnTrack(meshes: THREE.Mesh[], query: RoadQuery): number {
  let removed = 0;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (const mesh of meshes) {
    mesh.updateWorldMatrix(true, false);
    const geometry = mesh.geometry;
    const positions = geometry.attributes.position;
    const index = geometry.index;
    if (!positions) continue;
    const count = index ? index.count : positions.count;
    const kept: number[] = [];
    let cut = 0;
    for (let i = 0; i + 2 < count; i += 3) {
      const ia = index ? index.getX(i) : i;
      const ib = index ? index.getX(i + 1) : i + 1;
      const ic = index ? index.getX(i + 2) : i + 2;
      a.fromBufferAttribute(positions, ia).applyMatrix4(mesh.matrixWorld);
      b.fromBufferAttribute(positions, ib).applyMatrix4(mesh.matrixWorld);
      c.fromBufferAttribute(positions, ic).applyMatrix4(mesh.matrixWorld);
      const samples: [number, number, number][] = [
        [a.x, a.y, a.z],
        [b.x, b.y, b.z],
        [c.x, c.y, c.z],
        [(a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, (a.z + b.z + c.z) / 3],
      ];
      let onTrack = false;
      for (const [x, y, z] of samples) {
        const level = query(x, z, y);
        if (level === null) continue;
        const lift = y - level;
        if (lift > -0.05 && lift < 0.6) {
          onTrack = true;
          break;
        }
      }
      if (onTrack) {
        cut++;
        continue;
      }
      kept.push(ia, ib, ic);
    }
    if (cut === 0) continue;
    geometry.setIndex(kept);
    removed += cut;
  }
  return removed;
}

/**
 * Retire du décor les triangles qui se dressent **sur** la piste.
 *
 * Le bloc sans texture sous le pont n'est pas une primitive à part : c'est un
 * morceau d'un très gros maillage, donc aucune liste de matériaux ne pouvait
 * l'attraper. On le prend par la géométrie : un triangle de structure dont le
 * centre tombe sur l'asphalte, entre 8 cm et 3,5 m au-dessus de lui, traverse la
 * piste. Il sort du rendu *et* du collider — c'est ce qui débloquait le passage
 * sous le pont, et ce qui faisait buter la caisse sur des dalles invisibles.
 */
export function trimPhantoms(
  meshes: THREE.Mesh[],
  query: RoadQuery,
  keep: Set<THREE.Mesh>,
): TrimmedMesh[] {
  const trimmed: TrimmedMesh[] = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (const mesh of meshes) {
    if (keep.has(mesh)) continue;
    const geometry = mesh.geometry;
    const positions = geometry.attributes.position;
    if (!positions) continue;
    const index = geometry.index;
    const count = index ? index.count : positions.count;
    const kept: number[] = [];
    let removed = 0;
    for (let i = 0; i + 2 < count; i += 3) {
      const ia = index ? index.getX(i) : i;
      const ib = index ? index.getX(i + 1) : i + 1;
      const ic = index ? index.getX(i + 2) : i + 2;
      a.fromBufferAttribute(positions, ia).applyMatrix4(mesh.matrixWorld);
      b.fromBufferAttribute(positions, ib).applyMatrix4(mesh.matrixWorld);
      c.fromBufferAttribute(positions, ic).applyMatrix4(mesh.matrixWorld);
      // Normale géométrique : seule une dalle à plat traverse la piste.
      const ux = b.x - a.x;
      const uy = b.y - a.y;
      const uz = b.z - a.z;
      const vx = c.x - a.x;
      const vy = c.y - a.y;
      const vz = c.z - a.z;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const length = Math.hypot(nx, ny, nz);
      if (length < 1e-9 || Math.abs(ny) / length < PHANTOM_FLATNESS) {
        kept.push(ia, ib, ic);
        continue;
      }
      const x = (a.x + b.x + c.x) / 3;
      const y = (a.y + b.y + c.y) / 3;
      const z = (a.z + b.z + c.z) / 3;
      const level = query(x, z, y);
      const lift = level === null ? null : y - level;
      if (lift !== null && lift > PHANTOM_MIN_LIFT && lift < PHANTOM_MAX_LIFT) {
        removed++;
        continue;
      }
      kept.push(ia, ib, ic);
    }
    if (removed === 0) continue;
    geometry.setIndex(kept);
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    trimmed.push({ material: material?.name || mesh.name || '?', triangles: removed });
  }
  return trimmed;
}
