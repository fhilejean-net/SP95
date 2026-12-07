/**
 * Les profils de rendu proposés dans le panneau Graphismes.
 *
 * Chaque profil couleur tient dans **une seule** passe plein écran : pas de
 * bloom, pas de flou de profondeur, pas de seconde scène. « Nature » n'ajoute
 * aucun passage. Le but est de pouvoir embellir l'image sans transformer un
 * téléphone en radiateur.
 */

export type ShaderPresetId = 'nature' | 'cinema' | 'vif';

export interface ShaderGrade {
  contrast: number;
  saturation: number;
  /** Chaleur des hautes lumières, en espace d'affichage (0 = neutre). */
  warmth: number;
  /** Froideur des ombres (0 = neutre). Le contraste des teintes fait le look. */
  shadowTint: number;
  /**
   * Part de la couleur que les hautes lumières rendent au blanc, comme un
   * capteur réel. C'est ce qui empêche un ciel ou un panneau de virer au fluo.
   */
  highlight: number;
  vignette: number;
  grain: number;
  /** Courbe en S qui densifie les noirs (0 = linéaire). */
  crush: number;
}

export interface ShaderPreset {
  id: ShaderPresetId;
  label: string;
  detail: string;
  /** Coût affiché au joueur : le nombre de passes est le vrai budget. */
  cost: string;
  grade: ShaderGrade | null;
}

export const SHADER_PRESETS: readonly ShaderPreset[] = [
  {
    id: 'nature',
    label: 'Nature',
    detail: 'Le rendu d’origine, sans post-traitement.',
    cost: '0 passe',
    grade: null,
  },
  {
    id: 'cinema',
    label: 'Cinéma',
    detail: 'Ombres un peu froides, hautes lumières chaudes, contraste doux et grain fin.',
    cost: '1 passe · léger',
    grade: {
      contrast: 1.06,
      saturation: 1.0,
      warmth: 0.05,
      shadowTint: 0.16,
      highlight: 0.18,
      vignette: 0.22,
      grain: 0.012,
      crush: 0.08,
    },
  },
  {
    id: 'vif',
    label: 'Vif',
    detail: 'Un peu plus de contraste et de couleur, sans pousser les teintes déjà vives.',
    cost: '1 passe · léger',
    grade: {
      contrast: 1.08,
      saturation: 1.08,
      warmth: 0.01,
      shadowTint: 0.02,
      highlight: 0.1,
      vignette: 0.05,
      grain: 0,
      crush: 0.04,
    },
  },
];

export const SHADER_STORAGE_KEY = 'sp95.shader';
export const DEFAULT_SHADER: ShaderPresetId = 'nature';

export function parseShaderPreset(value: unknown): ShaderPresetId | null {
  if (typeof value !== 'string') return null;
  const found = SHADER_PRESETS.find((preset) => preset.id === value);
  return found ? found.id : null;
}

export function findShaderPreset(id: ShaderPresetId): ShaderPreset {
  return SHADER_PRESETS.find((preset) => preset.id === id) ?? SHADER_PRESETS[0];
}

/** `?shader=cinema` sert aux captures et au contrôle, sans toucher au stockage. */
export function shaderFromSearch(search: string): ShaderPresetId | null {
  return parseShaderPreset(new URLSearchParams(search).get('shader'));
}

type ReadableStorage = Pick<Storage, 'getItem'>;
type WritableStorage = Pick<Storage, 'setItem'>;

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadShaderPreset(
  storage: ReadableStorage | null = defaultStorage(),
  search = typeof window === 'undefined' ? '' : window.location.search,
): ShaderPresetId {
  const requested = shaderFromSearch(search);
  if (requested) return requested;
  if (!storage) return DEFAULT_SHADER;
  try {
    return parseShaderPreset(storage.getItem(SHADER_STORAGE_KEY)) ?? DEFAULT_SHADER;
  } catch {
    return DEFAULT_SHADER;
  }
}

export function saveShaderPreset(
  id: ShaderPresetId,
  storage: WritableStorage | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(SHADER_STORAGE_KEY, id);
  } catch {
    // Stockage plein ou navigation privée : le choix vaut pour la session.
  }
}
