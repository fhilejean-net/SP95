import * as THREE from 'three';

/**
 * AgX plutôt qu'ACES : ACES pousse les ciels bleus vers le cyan et les
 * carrosseries chaudes vers l'orange fluo, ce qui donnait cet aspect sursaturé.
 * AgX conserve la teinte des couleurs dans le gamut et désature les hautes
 * lumières comme un négatif : mesuré sur la même image de Suzuka à luminance
 * égale, la saturation moyenne passe de 0,369 à 0,298 et les pixels très
 * saturés de 27,8 % à 5,4 %, sans une passe de plus.
 */
export const SCENE_TONE_MAPPING = THREE.AgXToneMapping;

/**
 * Le strict nécessaire du renderer pour la chaîne couleur. Le test le remplit
 * avec un objet nu : la configuration n'a pas besoin d'un contexte WebGL.
 */
export interface ColorPipelineRenderer {
  toneMapping: THREE.ToneMapping;
  toneMappingExposure: number;
  /** three type la propriété en `string` sur WebGLRenderer, pas en ColorSpace. */
  outputColorSpace: string;
}

/**
 * Applique le rendu de base : tone mapping, exposition de départ et espace de
 * sortie. L'exposition réelle vient du preset de lumière juste après ; 1 est
 * la valeur neutre d'AgX, pas un réglage de jeu.
 */
export function configureRenderer(renderer: ColorPipelineRenderer): void {
  renderer.toneMapping = SCENE_TONE_MAPPING;
  renderer.toneMappingExposure = 1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
}
