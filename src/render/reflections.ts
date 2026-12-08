/**
 * Ce que la voiture renvoie du ciel, par famille de matière.
 *
 * Ce fichier ne dépend ni de Three ni de Vite : c'est du calcul pur, donc il se
 * teste hors navigateur, et c'est ici que vivent les nombres plutôt que dans le
 * constructeur des matières.
 */

/** Les familles de matières qui ne répondent pas de la même façon au ciel. */
export type ReflectionFamily = 'paint' | 'metal' | 'glass' | 'matte' | 'tyre';

/**
 * Intensité d'environnement sous laquelle ces valeurs ont été mesurées à
 * l'écran : celle d'`apres-midi`.
 */
export const REFLECTION_REFERENCE = 0.3;

/**
 * Intensités mesurées, par famille.
 *
 * La peinture est métallisée, donc presque sans diffus : elle renvoie le ciel
 * teinté par sa propre couleur, et 0,75 lui suffit pour briller sans se laver.
 * Une jante ou un échappement est du métal nu, qui prend le ciel presque plein
 * (1,45) ; une vitre le renvoie tel quel (1,3) — c'est ce qui fait une vitre.
 * Le reste (plastique, tissu, sièges) reste mat à 0,55, et le pneu à 0,3 : un
 * pneu qui miroite fait faux.
 */
const BASE: Record<ReflectionFamily, number> = {
  paint: 0.75,
  metal: 1.45,
  glass: 1.3,
  matte: 0.55,
  tyre: 0.3,
};

/**
 * Intensité d'environnement d'une famille pour un ciel donné.
 *
 * Les constantes ci-dessus sont attachées à la matière pour échapper à
 * `scene.environmentIntensity`, qui les écrasait — mais attachées en dur, elles
 * ne suivraient plus le preset du tout. La nuit (`nuit-col`, 0,06) la scène ne
 * reçoit presque plus rien : une peinture restée à 0,75 renverrait douze fois
 * plus de lumière que le décor, et c'est le preset par défaut de la carte de
 * montagne. On suit donc le ciel, avec un plancher de 0,2 pour garder un reflet
 * sous la lune au lieu d'un miroir mort.
 *
 * Le facteur ne monte pas au-dessus de 1 : passé la référence, les valeurs
 * n'ont pas été mesurées, et un ciel couvert (0,42) poussait le chrome à 2,03,
 * soit un miroir. Une scène plus lumineuse n'a pas besoin d'une voiture qui
 * reflète plus qu'elle.
 */
export function reflectionIntensity(
  family: ReflectionFamily,
  environmentIntensity: number,
): number {
  const scale = Math.min(1, Math.max(0.2, environmentIntensity / REFLECTION_REFERENCE));
  return BASE[family] * scale;
}
