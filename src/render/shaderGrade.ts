import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import type { ShaderGrade } from '../game/shaderSettings.ts';

/**
 * Tone mapping de la scène, en une seule source. `main.ts` l'assigne au
 * renderer et le test la compare à `THREE.AgXToneMapping` : revenir à ACES
 * casse la suite au lieu de ramener discrètement la sursaturation.
 */
export const SCENE_TONE_MAPPING = THREE.AgXToneMapping;

/**
 * Étalonnage couleur final. Quand il est actif, il **remplace** OutputPass :
 * la passe fait le tone mapping, la conversion sRGB et la retouche en une
 * seule fois. C'est le vrai budget d'un profil couleur — une passe plein écran,
 * pas deux.
 *
 * La passe n'écrit aucun tone mapping en dur : elle appelle l'alias
 * `toneMapping()` que three injecte pour le tone mapping du renderer (AgX).
 * Le rendu direct et la passe ne peuvent donc pas diverger, et changer le
 * renderer suffit à changer les deux.
 *
 * Le grade reste contenu : contraste doux, saturation qui n'amplifie pas les
 * teintes déjà franches, hautes lumières qui se rapprochent du blanc comme sur
 * un capteur réel. Aucun bloom, SSAO ou flou de profondeur, et un seul
 * échantillon de texture.
 */
export const GRADE_SHADER = {
  name: 'Sp95GradeShader',
  uniforms: {
    tDiffuse: { value: null },
    toneMappingExposure: { value: 1 },
    uContrast: { value: 1 },
    uSaturation: { value: 1 },
    uWarmth: { value: 0 },
    uShadowTint: { value: 0 },
    uHighlight: { value: 0.18 },
    uCrush: { value: 0 },
    uVignette: { value: 0 },
    uGrain: { value: 0 },
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uWarmth;
    uniform float uShadowTint;
    uniform float uHighlight;
    uniform float uCrush;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uTime;
    varying vec2 vUv;

    void main() {
      vec3 linear = texture2D(tDiffuse, vUv).rgb;
      // Alias injecté par three (toneMappingExposure compris) : la passe suit
      // exactement le tone mapping choisi par le renderer, AgX ici. Le garde
      // couvre un renderer passé en NoToneMapping : la passe reste alors
      // linéaire au lieu de ne pas compiler.
      #ifdef TONE_MAPPING
        vec3 mapped = toneMapping(linear);
      #else
        vec3 mapped = linear;
      #endif
      vec3 color = sRGBTransferOETF(vec4(mapped, 1.0)).rgb;

      // Contraste autour du gris moyen, puis saturation autour de la luma
      // Rec. 709. On borne le résultat à zéro : un contraste > 1 peut sortir
      // une composante négative, et la saturation la propagerait.
      color = max((color - 0.5) * uContrast + 0.5, 0.0);
      float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));

      // Vibrance : au-delà de 1, seules les couleurs encore sobres gagnent de
      // la saturation. Une carrosserie orange ou un vibreur rouge ne virent
      // pas au fluo, ce que faisait l'ancienne saturation globale à 1,45.
      float chroma = max(color.r, max(color.g, color.b)) - min(color.r, min(color.g, color.b));
      float protection = smoothstep(0.08, 0.55, chroma);
      float saturation = mix(uSaturation, 1.0, max(0.0, uSaturation - 1.0) * protection);
      color = mix(vec3(luma), color, saturation);

      // Un capteur réel désature les hautes lumières au lieu de les pousser au
      // fluo : c'est ce qui rendait les ciels et les panneaux irréels.
      float highlight = smoothstep(0.7, 1.0, luma);
      color = mix(color, vec3(luma), uHighlight * highlight);

      // Étalonnage croisé : ombres froides, hautes lumières chaudes. Les
      // facteurs restent proches de 1 ; le contraste des teintes fait le look,
      // pas une multiplication qui écrase les rouges.
      float shadowMask = 1.0 - smoothstep(0.0, 0.5, luma);
      float highlightMask = smoothstep(0.5, 1.0, luma);
      color *= mix(vec3(1.0), vec3(0.9, 0.97, 1.09), uShadowTint * shadowMask);
      color *= mix(vec3(1.0), vec3(1.05, 1.0, 0.94), uWarmth * highlightMask);

      // Courbe en S : les noirs se densifient, les blancs restent propres.
      color = mix(color, color * color * (3.0 - 2.0 * color), uCrush);

      // Vignette douce : elle guide l'œil au centre sans assombrir le HUD,
      // puisque le HUD est dessiné dans le DOM, après ce shader.
      vec2 offset = vUv - 0.5;
      float falloff = smoothstep(0.18, 0.72, dot(offset, offset));
      color *= 1.0 - falloff * uVignette;

      // Grain animé très fin. Le facteur 1024 garde des pixels de bruit, pas
      // de grosses taches visibles à 30 cm de l'écran.
      float grain = fract(sin(dot(vUv * 1024.0 + uTime * 60.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      color += grain * uGrain;

      gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
    }
  `,
};

export function createShaderGradePass(): ShaderPass {
  const pass = new ShaderPass(GRADE_SHADER);
  pass.enabled = false;
  return pass;
}

/**
 * Champ du profil → uniforme GLSL. Le `Record` est exhaustif à la
 * compilation : ajouter un champ à `ShaderGrade` sans le brancher ne compile
 * pas, au lieu de laisser silencieusement la valeur par défaut du shader.
 */
const GRADE_UNIFORMS: Record<keyof ShaderGrade, string> = {
  contrast: 'uContrast',
  saturation: 'uSaturation',
  warmth: 'uWarmth',
  shadowTint: 'uShadowTint',
  highlight: 'uHighlight',
  crush: 'uCrush',
  vignette: 'uVignette',
  grain: 'uGrain',
};

export function applyShaderGrade(pass: ShaderPass, grade: ShaderGrade): void {
  const uniforms = pass.uniforms as Record<string, { value: number }>;
  for (const key of Object.keys(GRADE_UNIFORMS) as (keyof ShaderGrade)[]) {
    uniforms[GRADE_UNIFORMS[key]].value = grade[key];
  }
}

export function updateShaderGradePass(
  pass: ShaderPass,
  seconds: number,
  exposure: number,
): void {
  const uniforms = pass.uniforms as Record<string, { value: number }>;
  uniforms.uTime.value = seconds;
  uniforms.toneMappingExposure.value = exposure;
}
