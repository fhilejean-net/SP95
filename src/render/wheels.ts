/**
 * Retrouve les quatre roues d'un modèle, sans connaître son authoring.
 *
 * Module pur (ni Three.js, ni Vite) : la détection est ainsi testable hors
 * navigateur, et `carModel.ts` n'a plus qu'à l'appliquer au modèle chargé.
 */

export interface Box3Data {
  min: [number, number, number];
  max: [number, number, number];
}

export interface WheelCandidate {
  /** Nom du nœud (ou de sa chaîne de parents), pour repérer les roues nommées. */
  name: string;
  box: Box3Data;
}

export interface WheelPick {
  /** 0 FL, 1 FR, 2 RL, 3 RR — en repère voiture (nez vers -Z, +X à droite). */
  corner: 0 | 1 | 2 | 3;
  hub: [number, number, number];
  radius: number;
  /** Demi-largeur réellement mesurée du paquet de sommets, en unités du modèle. */
  halfWidth?: number;
}

/** Un nœud ou un matériau qui sent la roue : jante, pneu, disque, frein. */
export const WHEEL_NAME =
  /wheel|tyre|tire|roue|jante|\brim\b|rims|hub|disk|disc|brake|etrier|étrier/i;

/**
 * D'abord les candidats dont le nom sent la roue (les modèles de Sketchfab en
 * portent souvent : `Wheel1A`, `bone_wheel_BL`, `SM_Hub_RR`, `rims#wheelBL`),
 * sinon tous ceux qui en ont la forme : un objet rond, bas, dans un coin du
 * modèle. Les quatre coins doivent être pourvus, sinon on renvoie null — mieux
 * vaut la voiture de secours qu'une roue fantôme au milieu de la caisse.
 */
export function pickWheels(candidates: WheelCandidate[], body: Box3Data): WheelPick[] | null {
  const size = [0, 1, 2].map((axis) => body.max[axis] - body.min[axis]);
  const length = Math.max(size[0], size[2]);
  const centre = [0, 1, 2].map((axis) => (body.min[axis] + body.max[axis]) / 2);
  const groundY = body.min[1];

  const shaped = candidates
    .map((candidate) => {
      const span = [0, 1, 2].map((axis) => candidate.box.max[axis] - candidate.box.min[axis]);
      const mid = [0, 1, 2].map((axis) => (candidate.box.min[axis] + candidate.box.max[axis]) / 2);
      const diameter = Math.max(span[0], span[1], span[2]);
      const sorted = [...span].sort((a, b) => b - a);
      const box = { name: candidate.name, span, mid, diameter, sorted };
      // Un pneu : rond (les deux grandes cotes se ressemblent), pas épais, bas
      // sur le véhicule et de taille plausible devant la longueur du modèle.
      if (diameter < length * 0.05 || diameter > length * 0.34) return null;
      if (sorted[1] < sorted[0] * 0.45) return null;
      if (sorted[2] > sorted[0] * 0.8) return null;
      if (mid[1] > groundY + size[1] * 0.5) return null;
      return box;
    })
    .filter((box): box is NonNullable<typeof box> => box !== null);

  const named = shaped.filter((box) => WHEEL_NAME.test(box.name));
  const pool = named.length >= 4 ? named : shaped;
  if (pool.length < 4) return null;

  const corners: { corner: 0 | 1 | 2 | 3; boxes: typeof pool }[] = [
    { corner: 0, boxes: [] },
    { corner: 1, boxes: [] },
    { corner: 2, boxes: [] },
    { corner: 3, boxes: [] },
  ];
  for (const box of pool) {
    const right = box.mid[0] >= centre[0];
    const rear = box.mid[2] >= centre[2];
    const corner = (right ? 1 : 0) + (rear ? 2 : 0);
    corners[corner].boxes.push(box);
  }
  if (corners.some((entry) => entry.boxes.length === 0)) return null;

  // Première passe : la plus grosse pièce ronde de chaque coin. Sur certains
  // modèles c'est un garde-boue, un rétroviseur bas ou une pièce de carrosserie
  // — d'où la deuxième passe.
  const first = corners.map(({ boxes }) =>
    boxes.reduce((best, box) => (box.diameter > best.diameter ? box : best), boxes[0]),
  );

  // Deuxième passe : on recale chaque coin sur la géométrie **médiane** des
  // quatre. Une voiture est symétrique : le miroir des trois autres coins dit
  // où est vraiment le quatrième moyeu, et de quel rayon.
  const halfTrack = median(first.map((box) => Math.abs(box.mid[0])));
  const axleZ = [
    median([first[0].mid[2], first[1].mid[2]]),
    median([first[2].mid[2], first[3].mid[2]]),
  ];
  const hubY = median(first.map((box) => box.mid[1]));
  const radius = median(first.map((box) => box.diameter)) / 2;

  const picks: WheelPick[] = corners.map(({ corner, boxes }) => {
    const targetZ = axleZ[corner < 2 ? 0 : 1];
    const targetX = halfTrack * (corner === 1 || corner === 3 ? 1 : -1);
    let best = boxes[0];
    let bestCost = Infinity;
    for (const box of boxes) {
      const cost =
        Math.abs(box.mid[0] - targetX) / Math.max(halfTrack, 1e-3) +
        Math.abs(box.mid[2] - targetZ) / Math.max(length, 1e-3) +
        Math.abs(box.mid[1] - hubY) / Math.max(size[1], 1e-3) +
        Math.abs(box.diameter - radius * 2) / Math.max(radius * 2, 1e-3);
      if (cost < bestCost) {
        bestCost = cost;
        best = box;
      }
    }
    const hub: [number, number, number] = [best.mid[0], best.mid[1], best.mid[2]];
    return { corner, hub, radius };
  });
  return picks.sort((a, b) => a.corner - b.corner);
}

/** Médiane : résiste à un coin aberrant là où la moyenne le suivrait. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Positions d'une pièce, déjà cuites en repère voiture. */
export interface WheelPart {
  positions: ArrayLike<number>;
  indices: ArrayLike<number>;
}

export type AxleVec = [number, number, number];

/**
 * Axe d'une roue, mesuré sur ses sommets.
 *
 * Une roue est un cylindre : la dispersion des sommets est faible le long de
 * son axe (la largeur) et forte dans le plan du pneu. Le plus petit vecteur
 * propre de la covariance donne donc l'axe réel, même si l'artiste a laissé
 * de la carrosserie inclinée dans le modèle (la 911 arrive avec du carrossage).
 *
 * Renvoie +X si la mesure n'est pas concluante : c'est l'axe attendu dans le
 * repère de la voiture, et le jeu y ramène les roues qui le demandent.
 */
export function wheelAxle(parts: WheelPart[], hub: AxleVec): AxleVec {
  let xx = 0;
  let xy = 0;
  let xz = 0;
  let yy = 0;
  let yz = 0;
  let zz = 0;
  let count = 0;
  for (const part of parts) {
    const stride = Math.max(1, Math.floor(part.indices.length / 12000));
    for (let i = 0; i < part.indices.length; i += stride) {
      const vertex = part.indices[i] * 3;
      const x = part.positions[vertex] - hub[0];
      const y = part.positions[vertex + 1] - hub[1];
      const z = part.positions[vertex + 2] - hub[2];
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      xx += x * x;
      xy += x * y;
      xz += x * z;
      yy += y * y;
      yz += y * z;
      zz += z * z;
      count += 1;
    }
  }
  if (count < 32) return [1, 0, 0];
  const axle = smallestEigenvector([
    [xx / count, xy / count, xz / count],
    [xy / count, yy / count, yz / count],
    [xz / count, yz / count, zz / count],
  ]);
  const length = Math.hypot(axle[0], axle[1], axle[2]);
  return length > 1e-9 ? [axle[0] / length, axle[1] / length, axle[2] / length] : [1, 0, 0];
}

/** Plus petit vecteur propre d'une matrice symétrique 3×3 (Jacobi cyclique). */
function smallestEigenvector(matrix: number[][]): AxleVec {
  const a = matrix.map((row) => row.slice());
  const vectors = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  for (let sweep = 0; sweep < 12; sweep++) {
    let p = 0;
    let q = 1;
    let largest = Math.abs(a[0][1]);
    if (Math.abs(a[0][2]) > largest) {
      p = 0;
      q = 2;
      largest = Math.abs(a[0][2]);
    }
    if (Math.abs(a[1][2]) > largest) {
      p = 1;
      q = 2;
      largest = Math.abs(a[1][2]);
    }
    if (largest < 1e-12) break;
    const theta = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]);
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const app = a[p][p];
    const aqq = a[q][q];
    const apq = a[p][q];
    for (let k = 0; k < 3; k++) {
      if (k === p || k === q) continue;
      const akp = a[k][p];
      const akq = a[k][q];
      a[k][p] = c * akp - s * akq;
      a[p][k] = a[k][p];
      a[k][q] = s * akp + c * akq;
      a[q][k] = a[k][q];
    }
    a[p][p] = c * c * app - 2 * s * c * apq + s * s * aqq;
    a[q][q] = s * s * app + 2 * s * c * apq + c * c * aqq;
    a[p][q] = 0;
    a[q][p] = 0;
    for (let k = 0; k < 3; k++) {
      const vkp = vectors[k][p];
      const vkq = vectors[k][q];
      vectors[k][p] = c * vkp - s * vkq;
      vectors[k][q] = s * vkp + c * vkq;
    }
  }
  let smallest = 0;
  for (let i = 1; i < 3; i++) {
    if (a[i][i] < a[smallest][smallest]) smallest = i;
  }
  return [vectors[0][smallest], vectors[1][smallest], vectors[2][smallest]];
}

/**
 * Retrouve quatre moyeux dans des pièces qui contiennent plusieurs roues.
 *
 * La F1 livre ses quatre jantes dans un maillage par matière : la boîte d'une
 * telle pièce fait la taille de la voiture, et un découpage par quadrant
 * ramassait les demi-arbres avec les roues (des morceaux de deux mètres de
 * long). On regroupe donc les **sommets bas** en quatre paquets (k-means sur
 * x/z, amorcé par les quadrants) : les roues sont les seules masses basses et
 * extérieures, ce qui donne un moyeu par coin.
 *
 * Renvoie `null` si les paquets ne ressemblent pas à quatre roues : mieux vaut
 * des roues procédurales qu'un découpage au hasard.
 */
export function clusterWheels(
  parts: WheelPart[],
  body: Box3Data,
  options: { outboard?: number } = {},
): WheelPick[] | null {
  const outboard = options.outboard ?? 0;
  const size = [0, 1, 2].map((axis) => body.max[axis] - body.min[axis]);
  const length = Math.max(size[0], size[2]);
  const centre = [0, 1, 2].map((axis) => (body.min[axis] + body.max[axis]) / 2);
  if (!(length > 0)) return null;

  const xs: number[] = [];
  const ys: number[] = [];
  const zs: number[] = [];
  for (const part of parts) {
    const count = part.indices.length;
    const step = Math.max(1, Math.floor(count / 24000));
    for (let i = 0; i < count; i += step) {
      const vertex = part.indices[i] * 3;
      const x = part.positions[vertex];
      const y = part.positions[vertex + 1];
      const z = part.positions[vertex + 2];
      // Une roue touche le sol : tout ce qui est au-dessus de la ceinture de
      // caisse est un pare-brise, un aileron ou un casque.
      if (!(y <= centre[1])) continue;
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      // Une roue est une masse *extérieure* et basse. Sans ce filtre, le
      // plancher et le moteur du kart noient les quatre paquets : le
      // regroupement rendait quatre quartiers de châssis, donc aucun moyeu.
      if (outboard > 0 && Math.abs(x - centre[0]) < size[0] * outboard) continue;
      xs.push(x);
      ys.push(y);
      zs.push(z);
    }
  }
  if (xs.length < 200) return null;

  // Amorçage : moyenne de chaque quadrant autour du centre de la caisse.
  const centres = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ].map(([sx, sz]) => {
    let n = 0;
    let mx = 0;
    let mz = 0;
    for (let i = 0; i < xs.length; i++) {
      if ((xs[i] >= centre[0] ? 1 : -1) !== sx) continue;
      if ((zs[i] >= centre[2] ? 1 : -1) !== sz) continue;
      mx += xs[i];
      mz += zs[i];
      n++;
    }
    return n > 0 ? [mx / n, mz / n] : [centre[0] + sx * length * 0.3, centre[2] + sz * length * 0.3];
  });

  const assignment = new Int8Array(xs.length).fill(-1);
  for (let iteration = 0; iteration < 18; iteration++) {
    let moved = 0;
    for (let i = 0; i < xs.length; i++) {
      let best = 0;
      let bestDistance = Infinity;
      for (let k = 0; k < 4; k++) {
        const dx = xs[i] - centres[k][0];
        const dz = zs[i] - centres[k][1];
        const distance = dx * dx + dz * dz;
        if (distance < bestDistance) {
          bestDistance = distance;
          best = k;
        }
      }
      if (assignment[i] !== best) {
        assignment[i] = best;
        moved++;
      }
    }
    for (let k = 0; k < 4; k++) {
      let n = 0;
      let mx = 0;
      let mz = 0;
      for (let i = 0; i < xs.length; i++) {
        if (assignment[i] !== k) continue;
        mx += xs[i];
        mz += zs[i];
        n++;
      }
      if (n > 0) centres[k] = [mx / n, mz / n];
    }
    if (moved === 0) break;
  }

  const picks: WheelPick[] = [];
  const halfWidths: number[] = [];
  for (let k = 0; k < 4; k++) {
    let n = 0;
    let sumX = 0;
    let sumY = 0;
    let sumZ = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    for (let i = 0; i < xs.length; i++) {
      if (assignment[i] !== k) continue;
      sumX += xs[i];
      sumY += ys[i];
      sumZ += zs[i];
      minX = Math.min(minX, xs[i]);
      maxX = Math.max(maxX, xs[i]);
      n++;
    }
    if (n < 50) return null;
    const hubX = sumX / n;
    const hubY = sumY / n;
    const hubZ = sumZ / n;
    let radius = 0;
    for (let i = 0; i < xs.length; i++) {
      if (assignment[i] !== k) continue;
      // Le rayon se lit dans le plan de la roue (y/z), pas en largeur.
      radius = Math.max(radius, Math.hypot(ys[i] - hubY, zs[i] - hubZ));
    }
    if (!(radius > length * 0.04) || !(radius < length * 0.25)) return null;
    const corner = ((hubX >= centre[0] ? 1 : 0) + (hubZ >= centre[2] ? 2 : 0)) as 0 | 1 | 2 | 3;
    const halfWidth = (maxX - minX) / 2;
    picks.push({ corner, hub: [hubX, hubY, hubZ], radius, halfWidth });
    halfWidths.push(halfWidth);
  }

  // Quatre coins distincts, sinon le regroupement a avalé deux roues ensemble.
  if (new Set(picks.map((pick) => pick.corner)).size !== 4) return null;
  const halfTrack = picks.reduce((sum, pick) => sum + Math.abs(pick.hub[0]), 0) / 4;
  if (!(halfTrack > length * 0.08)) return null;
  return picks.sort((a, b) => a.corner - b.corner);
}

/**
 * Retrouve quatre moyeux par les zones de contact au sol.
 *
 * Un kart n'a aucun nom de roue et ses six objets traversent toute la
 * voiture : ni les noms ni les boîtes ne disent où sont les roues. Ce qui les
 * trahit, c'est le sol — seules les roues y touchent. On prend donc la bande
 * la plus basse du modèle, on la regroupe en quatre paquets (x/z), puis on
 * mesure chaque roue sur la colonne de sommets qui lui correspond : sa hauteur
 * donne le diamètre, sa largeur donne la demi-largeur.
 */
export function contactHubs(parts: WheelPart[], body: Box3Data): WheelPick[] | null {
  const size = [0, 1, 2].map((axis) => body.max[axis] - body.min[axis]);
  const length = Math.max(size[0], size[2]);
  const centre = [0, 1, 2].map((axis) => (body.min[axis] + body.max[axis]) / 2);
  const groundY = body.min[1];
  if (!(length > 0) || !(size[0] > 0)) return null;

  const band = groundY + size[1] * 0.14;
  const xs: number[] = [];
  const zs: number[] = [];
  for (const part of parts) {
    const count = part.indices.length;
    const step = Math.max(1, Math.floor(count / 20000));
    for (let i = 0; i < count; i += step) {
      const vertex = part.indices[i] * 3;
      const y = part.positions[vertex + 1];
      if (!(y <= band)) continue;
      const x = part.positions[vertex];
      const z = part.positions[vertex + 2];
      if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
      xs.push(x);
      zs.push(z);
    }
  }
  if (xs.length < 120) return null;

  const centres = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ].map(([sx, sz]) => {
    let n = 0;
    let mx = 0;
    let mz = 0;
    for (let i = 0; i < xs.length; i++) {
      if ((xs[i] >= centre[0] ? 1 : -1) !== sx) continue;
      if ((zs[i] >= centre[2] ? 1 : -1) !== sz) continue;
      mx += xs[i];
      mz += zs[i];
      n++;
    }
    return n > 0 ? [mx / n, mz / n] : [centre[0] + sx * length * 0.3, centre[2] + sz * length * 0.3];
  });

  const assignment = new Int8Array(xs.length).fill(-1);
  for (let iteration = 0; iteration < 18; iteration++) {
    let moved = 0;
    for (let i = 0; i < xs.length; i++) {
      let best = 0;
      let bestDistance = Infinity;
      for (let k = 0; k < 4; k++) {
        const dx = xs[i] - centres[k][0];
        const dz = zs[i] - centres[k][1];
        const distance = dx * dx + dz * dz;
        if (distance < bestDistance) {
          bestDistance = distance;
          best = k;
        }
      }
      if (assignment[i] !== best) {
        assignment[i] = best;
        moved++;
      }
    }
    for (let k = 0; k < 4; k++) {
      let n = 0;
      let mx = 0;
      let mz = 0;
      for (let i = 0; i < xs.length; i++) {
        if (assignment[i] !== k) continue;
        mx += xs[i];
        mz += zs[i];
        n++;
      }
      if (n > 0) centres[k] = [mx / n, mz / n];
    }
    if (moved === 0) break;
  }

  const window = Math.max(size[0] * 0.15, length * 0.04);
  const picks: WheelPick[] = [];
  for (let k = 0; k < 4; k++) {
    let n = 0;
    let sumX = 0;
    let sumZ = 0;
    for (let i = 0; i < xs.length; i++) {
      if (assignment[i] !== k) continue;
      sumX += xs[i];
      sumZ += zs[i];
      n++;
    }
    if (n < 20) return null;
    const hubX = sumX / n;
    const hubZ = sumZ / n;

    // La colonne de sommets au-dessus de ce contact : c'est la roue.
    let top = groundY;
    let minX = Infinity;
    let maxX = -Infinity;
    for (const part of parts) {
      const count = part.indices.length;
      const step = Math.max(1, Math.floor(count / 30000));
      for (let i = 0; i < count; i += step) {
        const vertex = part.indices[i] * 3;
        const x = part.positions[vertex];
        const z = part.positions[vertex + 2];
        if (Math.abs(x - hubX) > window || Math.abs(z - hubZ) > window) continue;
        const y = part.positions[vertex + 1];
        if (y > top) top = y;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
    }
    const radius = (top - groundY) / 2;
    const halfWidth = (maxX - minX) / 2;
    if (!(halfWidth > 0)) return null;
    const corner = ((hubX >= centre[0] ? 1 : 0) + (hubZ >= centre[2] ? 2 : 0)) as 0 | 1 | 2 | 3;
    picks.push({ corner, hub: [hubX, groundY + radius, hubZ], radius, halfWidth });
  }
  if (new Set(picks.map((pick) => pick.corner)).size !== 4) return null;

  // Une voiture est symétrique. Sur le kart, la carrosserie au-dessus des
  // roues avant gonflait leur hauteur (rayons 17,8 et 12,5 pour un même pneu) :
  // la médiane des quatre mesures redonne quatre roues identiques et des
  // moyeux alignés, au lieu de suivre le défaut du modèle.
  const radius = median(picks.map((pick) => pick.radius));
  const halfWidth = median(picks.map((pick) => pick.halfWidth ?? radius * 0.5));
  const halfTrack = median(picks.map((pick) => Math.abs(pick.hub[0] - centre[0])));
  const frontZ = median(picks.filter((pick) => pick.corner < 2).map((pick) => pick.hub[2]));
  const rearZ = median(picks.filter((pick) => pick.corner >= 2).map((pick) => pick.hub[2]));
  if (!(radius > length * 0.04) || !(radius < length * 0.25)) return null;
  if (!(halfTrack > length * 0.08)) return null;
  if (!(Math.abs(rearZ - frontZ) > length * 0.15)) return null;

  return picks
    .map((pick) => ({
      corner: pick.corner,
      hub: [
        centre[0] + (pick.corner % 2 === 1 ? halfTrack : -halfTrack),
        groundY + radius,
        pick.corner >= 2 ? rearZ : frontZ,
      ] as [number, number, number],
      radius,
      halfWidth,
    }))
    .sort((a, b) => a.corner - b.corner);
}

/** Une pose de roues écrite à la main, en unités du modèle. */
export interface WheelPose {
  x: number;
  z: number;
  radius: number;
  halfWidth?: number;
}

/** Ce que `wheelLayout` a besoin de lire dans la fiche physique. */
export interface LayoutSpec {
  bodyHalf: { z: number };
  rideHeight: number;
  mass: number;
  springK: number;
  wheelRadius: number;
  track: number;
  wheelbase: number;
}

export interface WheelLayout {
  /** Facteur modèle → mètres, appliqué à la géométrie de la carrosserie. */
  scale: number;
  /** Moyeux en repère voiture, en mètres (x, y, z). */
  hubs: [number, number, number][];
  /** Rayon du pneu dessiné, en mètres. */
  radius: number;
  /** Rayon du cylindre qui découpe les roues du modèle. */
  carveRadius: number;
  /** Largeur du pneu procédural, en mètres. */
  width: number;
  /** Demi-largeur du cylindre de découpe, en mètres. */
  carveHalf: number;
  /** Translation de la carrosserie pour poser ses roues sur les moyeux. */
  offset: [number, number, number];
}

/**
 * Où poser les roues d'un modèle, et comment y amener la carrosserie.
 *
 * Trois sources, par ordre de confiance : la pose écrite à la main, la mesure
 * sur le modèle, puis la fiche. Une pose explicite **remplace** la mesure — sur
 * le kart, la mesure par le sol gonfle le rayon (18,9 au lieu de 13,9) parce
 * que la carrosserie passe au-dessus des pneus ; le découpage prenait alors des
 * bouts de pare-chocs pour des roues, qui tournaient avec la jante.
 *
 * La fonction est pure : ni Three ni GLB, et donc testable hors navigateur.
 */
export function wheelLayout(input: {
  spec: LayoutSpec;
  body: Box3Data;
  /** Abscisse du milieu des essieux mesurés, si la détection en a trouvé une. */
  axleZ: number | null;
  picks: WheelPick[] | null;
  pose: WheelPose[] | null;
}): WheelLayout {
  const { spec, body } = input;
  const size = [0, 1, 2].map((axis) => body.max[axis] - body.min[axis]);
  const centre = [0, 1, 2].map((axis) => (body.min[axis] + body.max[axis]) / 2);
  const length = Math.max(size[2], size[0] * 0.9, 1e-4);
  const scale = (spec.bodyHalf.z * 2) / length;
  const restLength = spec.rideHeight + (spec.mass * 9.81) / (4 * spec.springK);
  const hubY = 0.12 - restLength;
  const radius = spec.wheelRadius;

  const measured = input.picks && input.picks.length === 4 ? input.picks : null;
  const pose = input.pose && input.pose.length === 4 ? input.pose : null;
  const axle = pose ? (pose[0].z + pose[2].z) / 2 : (input.axleZ ?? centre[2]);

  // L'ordre est celui de la physique : FL, FR, RL, RR.
  const hubs: [number, number, number][] = pose
    ? pose.map((wheel) => [(wheel.x - centre[0]) * scale, hubY, (wheel.z - axle) * scale])
    : measured
      ? measured.map((pick) => [
          (pick.hub[0] - centre[0]) * scale,
          hubY,
          (pick.hub[2] - axle) * scale,
        ])
      : [
          [-spec.track / 2, hubY, -spec.wheelbase / 2],
          [spec.track / 2, hubY, -spec.wheelbase / 2],
          [-spec.track / 2, hubY, spec.wheelbase / 2],
          [spec.track / 2, hubY, spec.wheelbase / 2],
        ];

  const carveRadius = pose
    ? pose[0].radius * scale
    : measured
      ? measured[0].radius * scale
      : radius;
  // La demi-largeur suit la roue mesurée quand elle existe : sans elle, le
  // cylindre de découpe tolérait ±0,168 m autour du moyeu, soit le double de la
  // demi-largeur réelle d'une roue de kart (0,084 m), et rabotait les flancs de
  // caisse autour d'elle.
  const halfWidth = pose
    ? Math.abs(pose[0].halfWidth ?? pose[0].radius) * scale
    : Math.max(0.08, radius * 0.275);
  const width = halfWidth * 2;
  // Sans pose, on garde la tolérance large d'avant (0,168 m) : mieux vaut
  // raboter un peu de caisse que laisser une roue figée dans la carrosserie.
  const carveHalf = pose ? halfWidth * 1.15 : Math.max(0.16, radius * 0.55) * 1.05;

  // Le centre de roue du modèle tombe exactement sur le moyeu physique, donc le
  // bas du pneu dessiné sur le bas du pneu procédural (et sur le sol).
  const scaledMinY = body.min[1] * scale;
  const modelHubY = pose
    ? (body.min[1] + pose[0].radius) * scale
    : measured
      ? measured[0].hub[1] * scale
      : null;

  return {
    scale,
    hubs,
    radius,
    carveRadius,
    width,
    carveHalf,
    offset: [
      -centre[0] * scale,
      modelHubY === null ? hubY - radius + 0.03 - scaledMinY : hubY - modelHubY,
      -axle * scale,
    ],
  };
}
