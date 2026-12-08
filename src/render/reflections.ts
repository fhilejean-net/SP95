/**
 * Intensité d'environnement sous laquelle les réflexions de ce dossier ont été
 * réglées à l'écran : c'est celle d'`apres-midi`.
 */
export const REFLECTION_REFERENCE = 0.3;

/**
 * Échelle des réflexions pour un ciel donné.
 *
 * Les intensités par famille (peinture, jantes, verre) sont mesurées sous
 * `apres-midi` (0,3). Ailleurs elles doivent suivre le ciel : la nuit
 * (`nuit-col`, 0,06) la scène ne reçoit presque plus rien, et une peinture
 * restée à 0,75 renvoyait alors douze fois plus de lumière que tout le décor —
 * la voiture devenait une lampe, et c'est le preset par défaut de la carte de
 * montagne. Le plancher de 0,2 laisse un reflet sous la lune au lieu d'un
 * miroir mort.
 */
export function reflectionScale(environmentIntensity: number): number {
  return Math.min(1.5, Math.max(0.2, environmentIntensity / REFLECTION_REFERENCE));
}
