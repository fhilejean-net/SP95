/**
 * Lissage du relief d'une piste venue d'un modèle photo.
 *
 * Le relevé de Suzuka range ses sommets sur une grille verticale de **18 cm** :
 * la route monte par marches, et deux triangles voisins se rencontrent avec des
 * plis de 30 à 60°. Une roue de 14 cm qui les prend à 135 km/h est projetée en
 * l'air ; c'est le « bump » qu'on sentait dans le premier virage. Aucun réglage
 * de suspension ne peut gommer une marche de 18 cm : c'est la surface qui est
 * fausse.
 *
 * On ajuste donc un **plan local** sur chaque sommet (moindres carrés sur les
 * voisins à moins de `radius`) et on rapproche sa cote de ce plan. Un plan est
 * exact sur une pente régulière : la montée du tour, les dévers et les collines
 * ne bougent pas ; seuls les plis courts disparaissent. Le déplacement est borné
 * (`maxShift`) pour qu'un cas dégénéré ne puisse pas retourner un triangle.
 *
 * Le calcul est volontairement sans three ni Rapier : les bancs et les tests le
 * lisent directement.
 */

export interface TrackSmoothOptions {
  /** Rayon du voisinage, en mètres. Au-delà de ~15 m on aplatit les collines. */
  radius?: number;
  /** Passes de lissage. Deux passes valent un rayon deux fois plus grand. */
  passes?: number;
  /** Part du plan appliquée à chaque passe, 0..1. */
  blend?: number;
  /** Déplacement maximal d'un sommet, en mètres. */
  maxShift?: number;
  /**
   * Déplacement maximal d'un sommet de **bord** (asphalte face à l'herbe), en
   * mètres. Le bord n'est pas re-stampé sur l'herbe et les vibreurs : au-delà de
   * quelques centimètres, il s'ouvre une marche visible sur le côté de la piste.
   */
  edgeShift?: number;
  /**
   * Écart vertical au-delà duquel deux sommets au même X/Z appartiennent à deux
   * tabliers (un pont au-dessus de la piste) : ils ne se mélangent jamais.
   */
  deckGap?: number;
  /** Tolérance de soudure des X/Z, en mètres. */
  weld?: number;
}

const DEFAULTS: Required<TrackSmoothOptions> = {
  radius: 8,
  passes: 2,
  blend: 0.9,
  maxShift: 0.15,
  edgeShift: 0.05,
  deckGap: 2,
  weld: 0.05,
};

interface Node {
  x: number;
  y: number;
  z: number;
  originalY: number;
}

/**
 * Renvoie la cote lissée de chaque sommet, dans le même ordre que `positions`
 * (x, y, z). Les tableaux sont en coordonnées **monde** : le maillage entier de
 * la piste doit être traité d'un seul coup, sinon deux tuiles voisines se
 * lissent séparément et la couture reste une marche.
 *
 * Aucun indice n'est nécessaire : le voisinage se lit dans l'espace. Le relevé
 * est un patchwork de triangles qui ne partagent pas leurs arêtes aux coutures,
 * donc la topologie ne dit rien de fiable sur ce qui est un bord.
 */
export function smoothTrackHeights(
  positions: Float32Array,
  options: TrackSmoothOptions = {},
): Float32Array {
  const opts = { ...DEFAULTS, ...options };
  const count = positions.length / 3;
  const out = new Float32Array(positions.length);
  out.set(positions);
  if (count === 0) return out;

  // 1. Sommets uniques : même X/Z, même tablier. Le X/Z sert de clé parce que
  //    les primitives du modèle ne partagent pas leurs indices aux coutures.
  const nodeOf = new Int32Array(count).fill(-1);
  const nodes: Node[] = [];
  const byPlace = new Map<string, number[]>();
  const placeKey = (x: number, z: number): string =>
    `${Math.round(x / opts.weld)}:${Math.round(z / opts.weld)}`;
  for (let v = 0; v < count; v++) {
    const x = positions[v * 3];
    const y = positions[v * 3 + 1];
    const z = positions[v * 3 + 2];
    const key = placeKey(x, z);
    const list = byPlace.get(key) ?? [];
    let id = -1;
    for (const other of list) {
      if (Math.abs(nodes[other].originalY - y) <= opts.deckGap) {
        id = other;
        break;
      }
    }
    if (id < 0) {
      id = nodes.length;
      nodes.push({ x, y, z, originalY: y });
      list.push(id);
      byPlace.set(key, list);
    }
    nodeOf[v] = id;
  }

  // 2. Voisinage : une case de la taille du rayon suffit, trois par trois.
  const radius = Math.max(1, opts.radius);
  const grid = new Map<string, number[]>();
  nodes.forEach((node, id) => {
    const key = `${Math.floor(node.x / radius)}:${Math.floor(node.z / radius)}`;
    const list = grid.get(key) ?? [];
    list.push(id);
    grid.set(key, list);
  });

  for (let pass = 0; pass < Math.max(1, opts.passes); pass++) {
    const heights = nodes.map((node) => node.y);
    const next = heights.slice();
    for (let id = 0; id < nodes.length; id++) {
      const node = nodes[id];
      const cx = Math.floor(node.x / radius);
      const cz = Math.floor(node.z / radius);
      let n = 0;
      let sx = 0;
      let sz = 0;
      let sxx = 0;
      let szz = 0;
      let sxz = 0;
      let sy = 0;
      let sxy = 0;
      let szy = 0;
      // Angles des voisins : un sommet de bord n'a de voisins que d'un côté.
      const bearings: number[] = [];
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const list = grid.get(`${cx + dx}:${cz + dz}`);
          if (!list) continue;
          for (const other of list) {
            const q = nodes[other];
            // Deux tabliers superposés ne se lissent pas ensemble.
            if (Math.abs(heights[other] - heights[id]) > opts.deckGap) continue;
            const ox = q.x - node.x;
            const oz = q.z - node.z;
            if (ox * ox + oz * oz > radius * radius) continue;
            n++;
            bearings.push(Math.atan2(oz, ox));
            sx += ox;
            sz += oz;
            sxx += ox * ox;
            szz += oz * oz;
            sxz += ox * oz;
            sy += heights[other];
            sxy += ox * heights[other];
            szy += oz * heights[other];
          }
        }
      }
      if (n < 4) continue;
      // Un trou angulaire de plus de ~176° signifie que tous les voisins sont
      // d'un même côté : le sommet est sur le bord de l'asphalte. La géométrie
      // de la trame est un patchwork de triangles qui ne partagent pas leurs
      // arêtes, donc le test topologique classique (arête d'un seul triangle)
      // déclarait 93 % des sommets « bords » et ne protégeait rien.
      let openEdge = false;
      if (n >= 4) {
        bearings.sort((p, q) => p - q);
        let widest = bearings[0] + Math.PI * 2 - bearings[n - 1];
        for (let i = 1; i < n; i++) {
          widest = Math.max(widest, bearings[i] - bearings[i - 1]);
        }
        openEdge = widest > Math.PI * 0.98;
      }
      // y = a + b·x + c·z, par les moindres carrés (Cramer 3×3).
      const det = (m: number[]): number =>
        m[0] * (m[4] * m[8] - m[5] * m[7]) -
        m[1] * (m[3] * m[8] - m[5] * m[6]) +
        m[2] * (m[3] * m[7] - m[4] * m[6]);
      const matrix = [n, sx, sz, sx, sxx, sxz, sz, sxz, szz];
      const d = det(matrix);
      if (Math.abs(d) < 1e-6) continue;
      const column = (col: number, rhs: number[]): number => {
        const m = matrix.slice();
        for (let row = 0; row < 3; row++) m[row * 3 + col] = rhs[row];
        return det(m);
      };
      const plane = column(0, [sy, sxy, szy]) / d;
      const weight = opts.blend * (openEdge ? 0.5 : 1);
      const limit = openEdge ? opts.edgeShift : opts.maxShift;
      const wanted = heights[id] + (plane - heights[id]) * weight;
      next[id] = Math.max(
        node.originalY - limit,
        Math.min(node.originalY + limit, wanted),
      );
    }
    for (let id = 0; id < nodes.length; id++) nodes[id].y = next[id];
  }

  for (let v = 0; v < count; v++) out[v * 3 + 1] = nodes[nodeOf[v]].y;
  return out;
}
