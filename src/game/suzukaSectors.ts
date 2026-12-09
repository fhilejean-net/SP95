/**
 * Les neuf secteurs de Suzuka : huit portes coupent le tour aux sorties de
 * virage, la ligne de départ-arrivée ferme le dernier.
 *
 * Le modèle de Suzuka n'a pas d'axe de piste exploitable (contrairement au
 * circuit plat). Des portes posées sur l'asphalte sont donc plus sûres qu'un
 * découpage en pourcentage de longueur : elles restent sur le bon virage même
 * si le modèle change d'échelle. Chaque porte a un sens de franchissement pour
 * ne pas se déclencher au passage voisin, notamment au croisement.
 */

export interface SectorGate {
  /** Indice du secteur que cette porte ferme. */
  sector: number;
  name: string;
  x: number;
  y: number;
  z: number;
  /** Demi-largeur de la ligne, en mètres. */
  halfWidth: number;
  /** Sens de course attendu à la porte, normalisé. */
  forwardX: number;
  forwardZ: number;
}

interface GatePoint {
  x: number;
  y: number;
  z: number;
}

/** Points centraux mesurés sur l'asphalte du modèle de Suzuka. */
const GATE_POINTS: GatePoint[] = [
  { x: 470, y: -13.3, z: 951 },
  { x: 486, y: 11.0, z: 248.5 },
  { x: 451, y: 21.3, z: 50 },
  { x: -217, y: 25.5, z: -271 },
  { x: -312, y: 28.6, z: -518 },
  { x: -372, y: 33.2, z: -744 },
  { x: -337, y: 34.2, z: -920 },
  { x: 303, y: 30.8, z: -23 },
];

/** Noms courts affichés dans le panneau des secteurs. */
export const SUZUKA_SECTOR_NAMES = [
  'T1-T2',
  'Esses',
  'Degner',
  'Hairpin',
  'Spoon',
  'Ouest',
  '130R',
  'Arrière',
  'Chicane',
];

export const SUZUKA_GATES: SectorGate[] = GATE_POINTS.map((point, index) => {
  const next = GATE_POINTS[index + 1];
  const previous = GATE_POINTS[index - 1] ?? point;
  const dx = next ? next.x - point.x : point.x - previous.x;
  const dz = next ? next.z - point.z : point.z - previous.z;
  const length = Math.hypot(dx, dz) || 1;
  return {
    sector: index,
    name: SUZUKA_SECTOR_NAMES[index],
    x: point.x,
    y: point.y,
    z: point.z,
    halfWidth: 16,
    forwardX: dx / length,
    forwardZ: dz / length,
  };
});

export interface GatePosition {
  x: number;
  y: number;
  z: number;
}

/**
 * Vrai quand le segment `previous` -> `current` traverse la porte dans le bon
 * sens, assez près de son centre et à la bonne hauteur.
 *
 * La hauteur compte : au croisement de Suzuka, deux ponts se superposent en
 * X/Z. Une porte de la boucle supérieure ne doit pas se fermer depuis le pont
 * inférieur.
 */
export function crossedSectorGate(
  previous: GatePosition,
  current: GatePosition,
  gate: SectorGate,
  verticalTolerance = 5,
): boolean {
  const before = (previous.x - gate.x) * gate.forwardX + (previous.z - gate.z) * gate.forwardZ;
  const after = (current.x - gate.x) * gate.forwardX + (current.z - gate.z) * gate.forwardZ;
  // Le sens est celui de la course : une porte ne se ferme pas à l'envers.
  if (before > 0 || after <= 0) return false;
  const t = before / (before - after);
  const x = previous.x + (current.x - previous.x) * t;
  const z = previous.z + (current.z - previous.z) * t;
  const y = previous.y + (current.y - previous.y) * t;
  // Distance latérale à la ligne de porte, le long de sa normale.
  const lateral = (x - gate.x) * -gate.forwardZ + (z - gate.z) * gate.forwardX;
  return Math.abs(lateral) <= gate.halfWidth && Math.abs(y - gate.y) <= verticalTolerance;
}
