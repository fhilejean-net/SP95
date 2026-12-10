/**
 * Les neuf secteurs de Suzuka, à distance égale sur le tracé de la piste.
 *
 * Le modèle de Suzuka n'a pas d'axe de piste dans ses données : la mini-carte
 * suit les triangles d'asphalte (voir `traceTrackMap`). Ce tracé est aussi la
 * référence des secteurs. On projette la voiture dessus à chaque image et la
 * distance parcourue depuis la ligne décide du secteur, comme sur un circuit
 * plat. Une frontière manquée ne peut donc plus bloquer le reste du tour.
 *
 * Le tracé est tourné pour commencer sur la ligne de départ-arrivée. Les huit
 * frontières tombent à 1/9, 2/9 … 8/9 de sa longueur ; la ligne ferme le
 * neuvième. Les repères affichés sur la mini-carte sont ces frontières.
 */

export interface MapPoint {
  x: number;
  /** Cote du tablier ; absente sur un tracé de secours à plat. */
  y?: number;
  z: number;
}

/** Nombre total de secteurs, dernier compris. */
export const SUZUKA_SECTOR_COUNT = 9;

/** Noms affichés dans le panneau : des parts égales, pas des virages. */
export const SUZUKA_SECTOR_NAMES = Array.from(
  { length: SUZUKA_SECTOR_COUNT },
  (_, index) => `S${index + 1}`,
);

/**
 * Repères du tour, dans le sens de la course, après la grille. Ce ne sont pas
 * les frontières de secteur : ils guident le tracé de la mini-carte sur
 * l'asphalte. L'ordre a été mesuré sur la piste : le premier virage, puis le
 * retour vers l'ouest, l'épingle et Spoon, avant les derniers virages. Le
 * dernier repère est la sortie du dernier virage ; la ligne droite de départ,
 * elle, n'a pas d'asphalte sous la grille et le dessin la referme tout droit.
 */
export const SUZUKA_MAP_WAYPOINTS: { x: number; z: number }[] = [
  { x: 470, z: 951 },
  { x: 303, z: -23 },
  { x: -312, z: -518 },
  { x: -372, z: -744 },
  { x: -337, z: -920 },
  { x: -217, z: -271 },
  { x: 451, z: 50 },
  { x: 486, z: 248.5 },
];

/**
 * Tracé de secours de la mini-carte, si le relevé d'asphalte échoue : la
 * grille, puis les repères. Le dessin referme la boucle par la ligne droite.
 */
export const SUZUKA_TRACK_MAP: { x: number; z: number }[] = [
  { x: 500, z: 430 },
  ...SUZUKA_MAP_WAYPOINTS,
];

export interface SuzukaProgress {
  /** Boucle tournée : le premier point est sur la ligne de départ. */
  points: MapPoint[];
  /** Longueur du tour, en mètres. */
  total: number;
  /** Distance de chaque frontière de secteur depuis la ligne. */
  boundaries: number[];
  /** Points des frontières, pour les repères de la mini-carte. */
  markers: { x: number; z: number }[];
  /**
   * Distance parcourue depuis la ligne, dans `[0, total)`. La projection est
   * faite en 3D : au croisement en huit, les deux tabliers partagent le même
   * X/Z et seule la cote les sépare.
   */
  distanceAt(x: number, y: number, z: number): number;
}

interface LoopLengths {
  lengths: number[];
  cumulative: number[];
  total: number;
}

function measureLoop(points: MapPoint[]): LoopLengths {
  const lengths: number[] = [];
  const cumulative: number[] = [0];
  let total = 0;
  for (let index = 0; index < points.length; index++) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    lengths.push(length);
    total += length;
    cumulative.push(total);
  }
  return { lengths, cumulative, total };
}

function pointAtDistance(
  points: MapPoint[],
  loop: LoopLengths,
  distance: number,
): { x: number; y: number; z: number } {
  const total = loop.total;
  let remaining = ((distance % total) + total) % total;
  let segment = 0;
  while (segment < loop.lengths.length - 1 && remaining > loop.lengths[segment]) {
    remaining -= loop.lengths[segment];
    segment += 1;
  }
  const a = points[segment];
  const b = points[(segment + 1) % points.length];
  const length = loop.lengths[segment];
  const t = length > 1e-6 ? Math.min(1, Math.max(0, remaining / length)) : 0;
  return {
    x: a.x + (b.x - a.x) * t,
    y: (a.y ?? 0) + ((b.y ?? 0) - (a.y ?? 0)) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

/**
 * Projette un point sur la boucle et renvoie sa distance depuis le début.
 * Le calcul se fait en 3D pour distinguer les deux tabliers du croisement.
 */
function projectOnLoop(
  points: MapPoint[],
  loop: LoopLengths,
  x: number,
  y: number,
  z: number,
): number {
  let best = Infinity;
  let bestDistance = 0;
  for (let index = 0; index < points.length; index++) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    const ay = a.y ?? 0;
    const by = b.y ?? 0;
    const dx = b.x - a.x;
    const dy = by - ay;
    const dz = b.z - a.z;
    const length2 = dx * dx + dy * dy + dz * dz;
    const t =
      length2 > 1e-9
        ? Math.min(1, Math.max(0, ((x - a.x) * dx + (y - ay) * dy + (z - a.z) * dz) / length2))
        : 0;
    const px = a.x + dx * t;
    const py = ay + dy * t;
    const pz = a.z + dz * t;
    const distance = (x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2;
    if (distance < best) {
      best = distance;
      bestDistance = loop.cumulative[index] + t * loop.lengths[index];
    }
  }
  return bestDistance;
}

/**
 * Prépare les secteurs : tourne la boucle pour partir de la ligne, calcule les
 * huit frontières égales et les repères de la mini-carte.
 */
export function buildSuzukaProgress(
  map: MapPoint[],
  startAt: { x: number; z: number },
): SuzukaProgress {
  if (map.length < 4) {
    return {
      points: map.slice(),
      total: 0,
      boundaries: [],
      markers: [],
      distanceAt: () => 0,
    };
  }
  // La ligne tombe sur le dernier tronçon, celui que le dessin referme. On
  // cherche le segment le plus proche en 2D : la hauteur de la ligne n'a pas
  // d'importance pour choisir le bon tronçon.
  let lineSegment = 0;
  let lineT = 0;
  let lineDistance = Infinity;
  for (let index = 0; index < map.length; index++) {
    const a = map[index];
    const b = map[(index + 1) % map.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const length2 = dx * dx + dz * dz;
    const t =
      length2 > 1e-9
        ? Math.min(1, Math.max(0, ((startAt.x - a.x) * dx + (startAt.z - a.z) * dz) / length2))
        : 0;
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const distance = Math.hypot(px - startAt.x, pz - startAt.z);
    if (distance < lineDistance) {
      lineDistance = distance;
      lineSegment = index;
      lineT = t;
    }
  }

  // Boucle tournée : la ligne, puis les points suivants. Le dernier point est
  // le début du tronçon coupé ; la fermeture revient à la ligne.
  const a = map[lineSegment];
  const b = map[(lineSegment + 1) % map.length];
  const points: MapPoint[] = [
    {
      x: a.x + (b.x - a.x) * lineT,
      y: (a.y ?? 0) + ((b.y ?? 0) - (a.y ?? 0)) * lineT,
      z: a.z + (b.z - a.z) * lineT,
    },
  ];
  for (let index = 1; index <= map.length; index++) {
    points.push(map[(lineSegment + index) % map.length]);
  }

  const loop = measureLoop(points);
  const boundaries = Array.from(
    { length: SUZUKA_SECTOR_COUNT - 1 },
    (_, index) => (loop.total * (index + 1)) / SUZUKA_SECTOR_COUNT,
  );
  const markers = boundaries.map((distance) => {
    const point = pointAtDistance(points, loop, distance);
    return { x: point.x, z: point.z };
  });

  return {
    points,
    total: loop.total,
    boundaries,
    markers,
    distanceAt: (x, y, z) => projectOnLoop(points, loop, x, y, z),
  };
}
