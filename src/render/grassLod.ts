/**
 * Choix des touffes d'herbe à dessiner autour de la voiture.
 *
 * L'herbe pèse treize millions de triangles par image quand toutes les touffes
 * sont dessinées : une carte graphique d'ordinateur portable n'y arrive pas, et
 * la page se fige. Une touffe fait un mètre de haut : à soixante mètres, elle
 * couvre quelques pixels. On ne garde donc que les touffes proches, les plus
 * proches d'abord, dans une limite de budget.
 *
 * Le tri vit ici, sans scène ni DOM, pour être testable seul.
 */

export interface GrassSpot {
  x: number;
  z: number;
}

/**
 * Remplit `out` avec les indices des touffes à dessiner, de la plus proche à la
 * plus lointaine, et renvoie combien il en a écrit.
 */
export function pickVisibleGrass(
  spots: readonly GrassSpot[],
  x: number,
  z: number,
  sight: number,
  max: number,
  out: number[],
): number {
  const limit = sight * sight;
  const chosen: { index: number; distance: number }[] = [];
  for (let i = 0; i < spots.length; i++) {
    const dx = spots[i].x - x;
    const dz = spots[i].z - z;
    const distance = dx * dx + dz * dz;
    if (distance <= limit) chosen.push({ index: i, distance });
  }
  chosen.sort((a, b) => a.distance - b.distance);
  const take = Math.min(max, chosen.length);
  for (let i = 0; i < take; i++) out[i] = chosen[i].index;
  return take;
}
