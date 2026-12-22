/**
 * Le décor de rue de la ville : enseignes, vitrines, auvents, voitures
 * stationnées, circulation et arbres d'alignement.
 *
 * Tout est procédural et instancié : une seule texture d'enseignes dessinée sur
 * canvas (noms de commerces français), deux devantures de boutique, des voitures
 * en quelques volumes arrondis fusionnés par matière et rendues en
 * `InstancedMesh`. Les voitures garées le long des trottoirs ont un collider
 * statique ; la circulation reste visuelle pour ne pas bousculer la physique du
 * joueur.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import RAPIER from '@dimforge/rapier3d-compat';
import { ROADS, SAMPLED_ROADS, heightAt, type SampledRoad } from './layout.ts';
import type { EnvironmentMaterials } from '../render/materials.ts';
import type { PlacedBuilding } from './buildings.ts';

/** Une enseigne de commerce déjà positionnée (bout d'impasse ou pied d'immeuble). */
export interface ShopSignSlot {
  x: number;
  y: number;
  z: number;
  /** Lacet d'un panneau dont la normale regarde la rue : atan2(outX, outZ). */
  yaw: number;
  width: number;
  height: number;
  /** Niveau du sol devant le commerce (pour poser devantures et auvents). */
  ground: number;
  /** Largeur de la façade du commerce. */
  span: number;
}

/** Compteurs exposés au test de fumée et aux tests unitaires. */
export const CITY_DECOR = {
  signs: 0,
  shopfronts: 0,
  awnings: 0,
  parked: 0,
  traffic: 0,
  trees: 0,
  parkedColliders: 0,
};

// ---------------------------------------------------------------------------
// Noms de commerces et atlas d'enseignes
// ---------------------------------------------------------------------------

/** Noms affichés sur les enseignes ; l'ordre fixe la cellule de l'atlas. */
export const SHOP_NAMES = [
  'BOULANGERIE',
  'CAFÉ DE LA GARE',
  'TABAC · PRESSE',
  'ÉPICERIE',
  'PHARMACIE',
  'GARAGE DU CENTRE',
  'FLEURISTE',
  'PIZZERIA ROMA',
  'COIFFEUR',
  'LIBRAIRIE',
  'BRASSERIE',
  'CRÊPERIE',
  'BOUCHERIE',
  'OPTICIEN',
  'CHOCOLATIER',
  'HÔTEL DU PORT',
  'CINÉMA',
  'AUTO-ÉCOLE',
  'TRAITEUR',
  'SALON DE THÉ',
  'ÉLECTRICITÉ',
  'MENUISERIE',
  'LAVERIE',
  'PÂTISSERIE',
  'GRAND CAFÉ',
  'FROMAGERIE',
  'PRIMEUR',
  'BANQUE',
  'IMMOBILIER',
  'RESTAURANT',
  'TAXI',
  'SUPÉRETTE',
] as const;

const SIGN_COLS = 4;
const SIGN_ROWS = Math.ceil(SHOP_NAMES.length / SIGN_COLS);

/** Fonds et textes des enseignes : commerces de quartier, enseigne lumineuse. */
const SIGN_PALETTES: { bg: string; fg: string; accent: string; serif: boolean }[] = [
  { bg: '#7c1d1f', fg: '#fff3d8', accent: '#e8c47a', serif: true },
  { bg: '#17382b', fg: '#f4eedb', accent: '#d8b25c', serif: true },
  { bg: '#1b2a45', fg: '#f3f1e8', accent: '#c9a24a', serif: true },
  { bg: '#111214', fg: '#f6ead0', accent: '#d9a34a', serif: false },
  { bg: '#efe3ca', fg: '#2c2118', accent: '#8f2d1f', serif: true },
  { bg: '#e5b33a', fg: '#22190c', accent: '#7a3a12', serif: false },
  { bg: '#2a4a5c', fg: '#f6f0e0', accent: '#e2b35a', serif: false },
  { bg: '#5a2039', fg: '#fbeedf', accent: '#e7b96a', serif: true },
  { bg: '#f2efe6', fg: '#1e2d50', accent: '#b23a2f', serif: false },
  { bg: '#223d6e', fg: '#ffffff', accent: '#e6c15c', serif: false },
  { bg: '#3b291b', fg: '#f3dfb8', accent: '#c98b4b', serif: true },
  { bg: '#0e3a44', fg: '#eff5ea', accent: '#e8bb62', serif: false },
];

function drawSignCell(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  index: number,
): void {
  const name = SHOP_NAMES[index % SHOP_NAMES.length];
  const palette = SIGN_PALETTES[index % SIGN_PALETTES.length];
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = palette.bg;
  ctx.fillRect(x, y, w, h);
  // Légère vignette verticale et liseré : une enseigne peinte, pas un aplat.
  const gradient = ctx.createLinearGradient(0, y, 0, y + h);
  gradient.addColorStop(0, 'rgba(255,255,255,0.12)');
  gradient.addColorStop(0.45, 'rgba(255,255,255,0)');
  gradient.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = gradient;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 4;
  ctx.strokeRect(x + 9, y + 9, w - 18, h - 18);
  ctx.strokeStyle = palette.fg;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x + 16, y + 16, w - 32, h - 32);
  ctx.globalAlpha = 1;

  // Texte ajusté à la largeur de la cellule. Le contour remplace l'ombre
  // décalée : aux petites tailles (enseigne de 5 m vue de loin), l'ombre
  // donnait un double texte brouillé.
  const family = palette.serif
    ? "Georgia, 'Times New Roman', serif"
    : "'Arial Black', 'Helvetica Neue', Arial, sans-serif";
  const light = (() => {
    const m = /^#(\w\w)(\w\w)(\w\w)$/.exec(palette.bg);
    if (!m) return false;
    const [r, g, b] = [m[1], m[2], m[3]].map((h) => parseInt(h, 16));
    return 0.299 * r + 0.587 * g + 0.114 * b > 150;
  })();
  let size = 72;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (; size >= 26; size -= 2) {
    ctx.font = `800 ${size}px ${family}`;
    if (ctx.measureText(name).width <= w - 64) break;
  }
  if (!light) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2, size * 0.05);
    ctx.strokeStyle = 'rgba(0,0,0,0.42)';
    ctx.strokeText(name, x + w / 2, y + h / 2 + 1);
  } else {
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1.5, size * 0.03);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.strokeText(name, x + w / 2, y + h / 2 + 1);
  }
  ctx.fillStyle = palette.fg;
  ctx.fillText(name, x + w / 2, y + h / 2 + 1);
  ctx.fillStyle = palette.accent;
  const bar = Math.min(w * 0.16, 84);
  ctx.fillRect(x + (w - bar) / 2, y + 20, bar, 4);
  ctx.restore();
}

function createSignAtlas(): THREE.CanvasTexture {
  // Cellule 4:1 comme les panneaux (5,6 × 1,4 m) : le texte n'est plus étiré.
  const canvas = document.createElement('canvas');
  const cellW = 512;
  const cellH = 128;
  canvas.width = SIGN_COLS * cellW;
  canvas.height = SIGN_ROWS * cellH;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1a1a1c';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < SHOP_NAMES.length; i++) {
    const col = i % SIGN_COLS;
    const row = Math.floor(i / SIGN_COLS);
    drawSignCell(ctx, col * cellW, row * cellH, cellW, cellH, i);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Devanture de boutique : baie vitrée chaude, meneaux sombres, silhouettes de
 * rayons et porte. Deux variantes côte à côte (0 = grande vitrine, 1 = vitrine
 * + porte), la géométrie choisit sa moitié par ses UV.
 */
function createShopfrontTexture(): THREE.CanvasTexture {
  const W = 1024;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#23211f';
  ctx.fillRect(0, 0, W, H);
  for (let variant = 0; variant < 2; variant++) {
    const ox = variant * 512;
    // Cadre de pierre sombre autour de la devanture.
    ctx.fillStyle = '#34302c';
    ctx.fillRect(ox + 6, 6, 500, 244);
    ctx.fillStyle = '#1c1a18';
    ctx.fillRect(ox + 16, 16, 480, 224);

    const drawPane = (px: number, py: number, pw: number, ph: number, lit: number) => {
      const g = ctx.createLinearGradient(0, py, 0, py + ph);
      g.addColorStop(0, `rgba(${Math.round(255 * lit)}, ${Math.round(214 * lit)}, ${Math.round(142 * lit)}, 1)`);
      g.addColorStop(0.55, `rgba(${Math.round(244 * lit)}, ${Math.round(176 * lit)}, ${Math.round(88 * lit)}, 1)`);
      g.addColorStop(1, `rgba(${Math.round(196 * lit)}, ${Math.round(128 * lit)}, ${Math.round(58 * lit)}, 1)`);
      ctx.fillStyle = g;
      ctx.fillRect(px, py, pw, ph);
      // Reflets obliques du verre.
      ctx.save();
      ctx.beginPath();
      ctx.rect(px, py, pw, ph);
      ctx.clip();
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      for (let k = 0; k < 2; k++) {
        const bx = px + pw * (0.18 + k * 0.42);
        ctx.beginPath();
        ctx.moveTo(bx, py);
        ctx.lineTo(bx + pw * 0.12, py);
        ctx.lineTo(bx - pw * 0.1, py + ph);
        ctx.lineTo(bx - pw * 0.22, py + ph);
        ctx.closePath();
        ctx.fill();
      }
      // Silhouettes de rayons et de marchandises derrière la vitre.
      ctx.fillStyle = 'rgba(60, 32, 14, 0.42)';
      for (let row = 0; row < 2; row++) {
        const sy = py + ph * (0.36 + row * 0.32);
        ctx.fillRect(px, sy, pw, 5);
        for (let item = 0; item < 7; item++) {
          const iw = pw * 0.08;
          const ih = ph * (0.1 + ((item * 7 + row * 3 + variant) % 5) * 0.022);
          ctx.fillRect(px + pw * (0.06 + item * 0.125), sy - ih, iw, ih);
        }
      }
      ctx.restore();
      // Meneau vertical central.
      ctx.fillStyle = '#1c1a18';
      ctx.fillRect(px + pw / 2 - 3, py, 6, ph);
    };

    if (variant === 0) {
      drawPane(ox + 30, 30, 452, 196, 1);
    } else {
      drawPane(ox + 30, 30, 300, 196, 0.96);
      // Porte vitrée sur la droite.
      ctx.fillStyle = '#152126';
      ctx.fillRect(ox + 342, 26, 140, 204);
      drawPane(ox + 354, 38, 116, 112, 0.9);
      ctx.fillStyle = '#0f1a1e';
      ctx.fillRect(ox + 354, 154, 116, 70);
      ctx.fillStyle = '#c9b27c';
      ctx.fillRect(ox + 460, 120, 5, 26);
    }
    // Bandeau de soubassement en pierre.
    ctx.fillStyle = '#4b443c';
    ctx.fillRect(ox + 16, 232, 480, 8);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Tissu rayé d'un auvent : bandes verticales claires et colorées. */
function createAwningTexture(color: string, cream: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 === 0 ? color : cream;
    ctx.fillRect(i * 16, 0, 16, 64);
  }
  // Ombre douce vers le bord libre.
  const g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

// ---------------------------------------------------------------------------
// Lots de quads fusionnés (enseignes, vitrines) en un seul appel de dessin
// ---------------------------------------------------------------------------

class QuadBatch {
  private positions: number[] = [];
  private normals: number[] = [];
  private uvs: number[] = [];
  private indices: number[] = [];
  private count = 0;

  /**
   * Ajoute un panneau vertical centré en (cx, cy, cz), de normale sortante
   * (ox, oz) et de largeur `w` le long de la tangente droite du panneau.
   */
  quad(
    cx: number,
    cy: number,
    cz: number,
    ox: number,
    oz: number,
    w: number,
    h: number,
    u0: number,
    v0: number,
    u1: number,
    v1: number,
  ): void {
    // Droite du spectateur placé devant le panneau (normale +Z → +X).
    const rx = oz;
    const rz = -ox;
    const hw = w / 2;
    const hh = h / 2;
    const base = this.count;
    this.positions.push(
      cx - rx * hw, cy - hh, cz - rz * hw,
      cx + rx * hw, cy - hh, cz + rz * hw,
      cx + rx * hw, cy + hh, cz + rz * hw,
      cx - rx * hw, cy + hh, cz - rz * hw,
    );
    this.normals.push(ox, 0, oz, ox, 0, oz, ox, 0, oz, ox, 0, oz);
    this.uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    this.count += 4;
  }

  get empty(): boolean {
    return this.count === 0;
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setIndex(this.indices);
    geometry.computeBoundingSphere();
    return geometry;
  }
}

// ---------------------------------------------------------------------------
// Voitures procédurales (styles, géométries fusionnées, couleurs)
// ---------------------------------------------------------------------------

interface CarStyle {
  name: string;
  L: number;
  W: number;
  bodyH: number;
  bottom: number;
  cabinL: number;
  cabinH: number;
  cabinZ: number;
  wheelR: number;
  axleF: number;
  axleR: number;
}

/** Quatre silhouettes courantes : citadine, berline, SUV, utilitaire. */
export const CAR_STYLES: readonly CarStyle[] = [
  { name: 'citadine', L: 3.9, W: 1.72, bodyH: 0.6, bottom: 0.3, cabinL: 1.9, cabinH: 0.6, cabinZ: 0.2, wheelR: 0.31, axleF: -1.22, axleR: 1.24 },
  { name: 'berline', L: 4.55, W: 1.8, bodyH: 0.62, bottom: 0.3, cabinL: 2.05, cabinH: 0.55, cabinZ: 0.16, wheelR: 0.32, axleF: -1.4, axleR: 1.42 },
  { name: 'suv', L: 4.45, W: 1.86, bodyH: 0.8, bottom: 0.38, cabinL: 2.3, cabinH: 0.62, cabinZ: 0.22, wheelR: 0.36, axleF: -1.36, axleR: 1.38 },
  { name: 'utilitaire', L: 4.95, W: 1.92, bodyH: 1.05, bottom: 0.36, cabinL: 3.0, cabinH: 0.82, cabinZ: 0.34, wheelR: 0.34, axleF: -1.6, axleR: 1.56 },
];

/** Teintes de carrosserie, avec un poids plus fort pour les gris et blancs. */
export const CAR_COLORS: readonly number[] = [
  0xeef0f1, 0xeef0f1, 0xdcdde0, 0xdcdde0, 0xbfc3c8, 0x9a9fa6, 0x6a7078,
  0x2e3338, 0x2e3338, 0x16181b, 0x16181b, 0x1f3557, 0x2f4d7a, 0x8f1f24,
  0xb02a2f, 0x365b3c, 0xc7a126, 0x3c6e6a, 0xd8b06a, 0x5b2c4a,
];

interface CarGeometries {
  body: THREE.BufferGeometry;
  trim: THREE.BufferGeometry;
}

function asPart(geometry: THREE.BufferGeometry, color?: number): THREE.BufferGeometry {
  const part = geometry.getIndex() ? geometry.toNonIndexed() : geometry.clone();
  if (!part.getAttribute('uv')) {
    const count = part.getAttribute('position').count;
    part.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  if (color !== undefined) {
    const tint = new THREE.Color(color);
    const count = part.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = tint.r;
      colors[i * 3 + 1] = tint.g;
      colors[i * 3 + 2] = tint.b;
    }
    part.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  return part;
}

function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!merged) throw new Error('cityDecor : fusion de géométrie impossible');
  return merged;
}

/**
 * Géométries d'un style de voiture : la carrosserie (peinte par instance) et
 * les accessoires (vitres, pneus, jantes, pare-chocs, feux, plaques) fusionnés
 * avec leurs couleurs en sommets.
 */
function buildCarGeometries(style: CarStyle): CarGeometries {
  const { L, W, bodyH, bottom, cabinL, cabinH, cabinZ, wheelR, axleF, axleR } = style;
  const top = bottom + bodyH;
  const bodyParts: THREE.BufferGeometry[] = [];
  const addBody = (geometry: THREE.BufferGeometry, x: number, y: number, z: number): void => {
    geometry.translate(x, y, z);
    bodyParts.push(asPart(geometry));
  };
  addBody(new RoundedBoxGeometry(W, bodyH, L, 2, 0.16), 0, bottom + bodyH / 2, 0);
  // Capot et malle : un volume plus bas devant et derrière la cabine donne la
  // ligne d'une voiture plutôt qu'un pavé sur roues.
  addBody(new RoundedBoxGeometry(W * 0.94, bodyH * 0.42, L * 0.24, 2, 0.1), 0, top - bodyH * 0.2, -L * 0.37);
  addBody(new RoundedBoxGeometry(W * 0.94, bodyH * 0.42, L * 0.18, 2, 0.1), 0, top - bodyH * 0.2, L * 0.4);
  // Toit peint et montants centraux.
  addBody(new RoundedBoxGeometry(W * 0.78, 0.12, cabinL * 0.74, 2, 0.05), 0, top + cabinH + 0.01, cabinZ);
  addBody(new THREE.BoxGeometry(W * 0.86, cabinH * 0.92, 0.14), 0, top + cabinH / 2 - 0.02, cabinZ - cabinL * 0.04);
  for (const side of [-1, 1]) {
    addBody(
      new RoundedBoxGeometry(0.18, 0.11, 0.22, 1, 0.04),
      side * (W / 2 + 0.06),
      top + 0.12,
      cabinZ - cabinL / 2 + 0.2,
    );
  }

  const trimParts: THREE.BufferGeometry[] = [];
  const addTrim = (geometry: THREE.BufferGeometry, color: number, x: number, y: number, z: number): void => {
    geometry.translate(x, y, z);
    trimParts.push(asPart(geometry, color));
  };
  // Vitrage : un volume sombre et brillant, légèrement plus étroit que la caisse.
  addTrim(new RoundedBoxGeometry(W * 0.84, cabinH, cabinL, 2, 0.13), 0x131c25, 0, top + cabinH / 2 - 0.02, cabinZ);
  // Pneus et jantes.
  for (const sx of [-1, 1]) {
    for (const az of [axleF, axleR]) {
      addTrim(new THREE.CylinderGeometry(wheelR, wheelR, 0.22, 12).rotateZ(Math.PI / 2), 0x141518, sx * (W / 2 - 0.11), wheelR, az);
      addTrim(new THREE.CylinderGeometry(wheelR * 0.52, wheelR * 0.52, 0.235, 8).rotateZ(Math.PI / 2), 0xb4b8be, sx * (W / 2 - 0.11), wheelR, az);
    }
  }
  // Pare-chocs, calandre, plaques.
  addTrim(new RoundedBoxGeometry(W * 1.0, 0.2, 0.3, 1, 0.06), 0x2b2d31, 0, bottom + 0.14, -L / 2 + 0.06);
  addTrim(new RoundedBoxGeometry(W * 1.0, 0.2, 0.3, 1, 0.06), 0x2b2d31, 0, bottom + 0.14, L / 2 - 0.06);
  addTrim(new THREE.BoxGeometry(W * 0.46, 0.15, 0.06), 0x0e0f11, 0, bottom + bodyH * 0.56, -L / 2 - 0.01);
  addTrim(new THREE.BoxGeometry(0.46, 0.11, 0.02), 0xe9e7df, 0, bottom + 0.16, -L / 2 - 0.155);
  addTrim(new THREE.BoxGeometry(0.46, 0.11, 0.02), 0xe9e7df, 0, bottom + 0.16, L / 2 + 0.155);
  // Feux avant (blanc chaud) et arrière (rouge).
  for (const sx of [-1, 1]) {
    addTrim(new THREE.BoxGeometry(0.34, 0.12, 0.07), 0xfff2cf, sx * (W / 2 - 0.34), bottom + bodyH * 0.62, -L / 2 - 0.012);
    addTrim(new THREE.BoxGeometry(0.34, 0.11, 0.07), 0xd2201f, sx * (W / 2 - 0.34), bottom + bodyH * 0.62, L / 2 + 0.012);
  }

  return { body: mergeParts(bodyParts), trim: mergeParts(trimParts) };
}

interface VehicleMaterials {
  paint: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
}

function createVehicleMaterials(): VehicleMaterials {
  return {
    paint: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.32,
      metalness: 0.38,
      envMapIntensity: 1.05,
    }),
    trim: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.46,
      metalness: 0.28,
      envMapIntensity: 0.85,
    }),
  };
}

interface VehicleFleet {
  meshes: { body: THREE.InstancedMesh; trim: THREE.InstancedMesh; count: number }[];
}

function createFleet(
  scene: THREE.Scene,
  geometries: CarGeometries[],
  materials: VehicleMaterials,
  counts: number[],
  name: string,
  dynamic: boolean,
): VehicleFleet {
  const meshes: VehicleFleet['meshes'] = [];
  for (let style = 0; style < geometries.length; style++) {
    const count = counts[style] ?? 0;
    const make = (geometry: THREE.BufferGeometry, material: THREE.Material, suffix: string): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, count));
      mesh.count = count;
      mesh.name = `city-${name}-${CAR_STYLES[style].name}-${suffix}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (dynamic) {
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        // Les voitures roulent hors de la sphère initiale : sans ça, elles
        // disparaîtraient dès que la caméra s'éloigne du point de départ.
        mesh.frustumCulled = false;
      }
      scene.add(mesh);
      return mesh;
    };
    const body = make(geometries[style].body, materials.paint, 'body');
    const trim = make(geometries[style].trim, materials.trim, 'trim');
    meshes.push({ body, trim, count });
  }
  return { meshes };
}

// ---------------------------------------------------------------------------
// Plans purs : voitures garées et circulation (testables hors navigateur)
// ---------------------------------------------------------------------------

export interface RoadRoute {
  road: SampledRoad;
  /** Distance cumulée de chaque point échantillonné le long du tracé. */
  cum: number[];
  total: number;
  closed: boolean;
}

export function roadRoute(road: SampledRoad): RoadRoute {
  const points = road.points;
  const cum: number[] = [0];
  for (let i = 1; i < points.length; i++) {
    cum.push(cum[i - 1] + points[i].distanceTo(points[i - 1]));
  }
  const closed = road.def.closed;
  const total = cum[cum.length - 1] + (closed && points.length > 1 ? points[0].distanceTo(points[points.length - 1]) : 0);
  return { road, cum, total, closed };
}

/** Point et tangente à la distance `s` le long d'un tracé échantillonné. */
export function routePose(route: RoadRoute, s: number): { x: number; y: number; z: number; tx: number; tz: number } {
  const points = route.road.points;
  const n = points.length;
  let dist = ((s % route.total) + route.total) % route.total;
  let index = 0;
  while (index < route.cum.length - 1 && route.cum[index + 1] < dist) index++;
  const a = points[index];
  const b = points[(index + 1) % n];
  const segStart = route.cum[index];
  let segLen: number;
  if (index < route.cum.length - 1) segLen = route.cum[index + 1] - segStart;
  else segLen = route.total - segStart;
  const t = segLen > 1e-6 ? (dist - segStart) / segLen : 0;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz) || 1;
  return {
    x: a.x + dx * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + dz * t,
    tx: dx / len,
    tz: dz / len,
  };
}

export interface ParkedCarPlan {
  style: number;
  roadId: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  color: number;
  length: number;
}

export interface TrafficCarPlan {
  style: number;
  routeIndex: number;
  dir: 1 | -1;
  s: number;
  speed: number;
  color: number;
}

interface NoGo {
  x: number;
  z: number;
  r: number;
}

/** Carrefours de la grille : les emplacements y sont interdits comme en vrai. */
function cityCrossings(): { x: number; z: number }[] {
  const straight = ROADS.filter((road) => road.kind === 'city' && road.points.length === 2 && !road.surface);
  const vertical = straight.filter((r) => Math.abs(r.points[0][0] - r.points[1][0]) < 0.01);
  const horizontal = straight.filter((r) => Math.abs(r.points[0][1] - r.points[1][1]) < 0.01);
  const out: { x: number; z: number }[] = [];
  for (const ns of vertical) {
    const x = ns.points[0][0];
    const zMin = Math.min(ns.points[0][1], ns.points[1][1]);
    const zMax = Math.max(ns.points[0][1], ns.points[1][1]);
    for (const ew of horizontal) {
      const z = ew.points[0][1];
      const xMin = Math.min(ew.points[0][0], ew.points[1][0]);
      const xMax = Math.max(ew.points[0][0], ew.points[1][0]);
      if (x < xMin || x > xMax || z < zMin || z > zMax) continue;
      out.push({ x, z });
    }
  }
  return out;
}

/** Routes où l'on gare et circule : la grille urbaine et ses avenues. */
export function isStreetRoad(road: SampledRoad): boolean {
  return road.def.kind === 'city' || road.def.kind === 'avenue';
}

const PARK_HALF_WIDTH = 0.9;
/** Demi-largeur de la voiture de circulation la plus large (utilitaire, 1,92 m). */
export const TRAFFIC_HALF_WIDTH = 0.96;

/**
 * Décalage latéral de la voie de circulation (m), du centre de la chaussée vers
 * la droite. La voie reste dans la bande libre entre les voitures garées des
 * deux côtés : la place de stationnement va jusqu'à `largeur/2 - 1,96 m` du
 * centre, et la circulation garde 0,12 m de marge avant cette limite. Sur une
 * rue de 10 m, la voie passe ainsi de 2,40 m à 1,96 m du centre ; sur une
 * avenue de 14 m, elle garde 24 % de la largeur.
 */
export function trafficLaneOffset(width: number): number {
  const parkedInner = width / 2 - 2 * PARK_HALF_WIDTH - 0.16;
  const maxLane = parkedInner - TRAFFIC_HALF_WIDTH - 0.12;
  return Math.max(width * 0.12, Math.min(width * 0.24, maxLane));
}

/**
 * Place les voitures le long des trottoirs, dans la bande de stationnement,
 * hors carrefours, ronds de retournement et spawn du joueur.
 */
export function planParkedCars(
  roads: SampledRoad[],
  rand: () => number,
  noGo: NoGo[],
): ParkedCarPlan[] {
  const crossings = cityCrossings().map((c) => ({ x: c.x, z: c.z, r: 17 }));
  const blocked = [...crossings, ...noGo];
  const parked: ParkedCarPlan[] = [];
  for (const road of roads) {
    if (!isStreetRoad(road)) continue;
    const route = roadRoute(road);
    const width = road.def.width;
    let s = 9 + rand() * 5;
    let side = rand() < 0.5 ? 1 : -1;
    while (s < route.total - 9) {
      if (rand() < 0.5) {
        const pose = routePose(route, s);
        // Normale droite du sens du tracé.
        const nx = -pose.tz;
        const nz = pose.tx;
        const lateral = width / 2 - PARK_HALF_WIDTH - 0.16;
        const x = pose.x + nx * side * lateral;
        const z = pose.z + nz * side * lateral;
        const clear = blocked.every((b) => Math.hypot(x - b.x, z - b.z) > b.r);
        if (clear) {
          const style = Math.floor(rand() * CAR_STYLES.length) % CAR_STYLES.length;
          const color = CAR_COLORS[Math.floor(rand() * CAR_COLORS.length)];
          // À droite on roule dans le sens du tracé, à gauche à contresens.
          const yaw = side > 0 ? Math.atan2(-pose.tx, -pose.tz) : Math.atan2(pose.tx, pose.tz);
          parked.push({ style, roadId: road.def.id, x, y: pose.y + 0.04, z, yaw, color, length: CAR_STYLES[style].L });
        }
      }
      s += 6.1 + rand() * 1.6;
      side = -side;
    }
  }
  return parked;
}

/**
 * Deux rectangles orientés (demi-largeur `ahw`, demi-longueur `ahl`) se
 * recoupent-ils ? Test d'axe séparateur sur les quatre axes des deux voitures.
 */
function carsOverlap(
  ax: number,
  az: number,
  ayaw: number,
  ahw: number,
  ahl: number,
  bx: number,
  bz: number,
  byaw: number,
  bhw: number,
  bhl: number,
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const axes: [number, number][] = [
    [Math.cos(ayaw), -Math.sin(ayaw)],
    [Math.sin(ayaw), Math.cos(ayaw)],
    [Math.cos(byaw), -Math.sin(byaw)],
    [Math.sin(byaw), Math.cos(byaw)],
  ];
  for (const [ux, uz] of axes) {
    const dist = Math.abs(dx * ux + dz * uz);
    const projA =
      ahw * Math.abs(Math.cos(ayaw) * ux - Math.sin(ayaw) * uz) +
      ahl * Math.abs(Math.sin(ayaw) * ux + Math.cos(ayaw) * uz);
    const projB =
      bhw * Math.abs(Math.cos(byaw) * ux - Math.sin(byaw) * uz) +
      bhl * Math.abs(Math.sin(byaw) * ux + Math.cos(byaw) * uz);
    if (dist >= projA + projB) return false;
  }
  return true;
}

/**
 * Vérifie qu'une voiture de circulation ne touche aucune voiture garée de sa
 * rue sur un tour complet. Dans les virages serrés (Quai Sud, Impasse de
 * l'Usine), la voie décalée coupe l'intérieur et frôlait la place de
 * stationnement : ces voitures-là ne sont pas mises en circulation.
 */
export function trafficPathClear(
  route: RoadRoute,
  car: Pick<TrafficCarPlan, 'dir' | 's' | 'style'>,
  parked: ParkedCarPlan[],
): boolean {
  const onRoad = parked.filter((p) => p.roadId === route.road.def.id);
  if (onRoad.length === 0) return true;
  const style = CAR_STYLES[car.style];
  const lane = trafficLaneOffset(route.road.def.width);
  const step = 1.2;
  const samples = Math.ceil(route.total / step);
  for (let i = 0; i < samples; i++) {
    let s = (car.s + car.dir * i * step) % route.total;
    if (s < 0) s += route.total;
    const pose = routePose(route, s);
    const tx = pose.tx * car.dir;
    const tz = pose.tz * car.dir;
    const x = pose.x - tz * lane;
    const z = pose.z + tx * lane;
    const yaw = Math.atan2(-tx, -tz);
    for (const p of onRoad) {
      if (Math.abs(p.x - x) > 7 || Math.abs(p.z - z) > 7) continue;
      if (carsOverlap(x, z, yaw, style.W / 2, style.L / 2, p.x, p.z, p.yaw, CAR_STYLES[p.style].W / 2, p.length / 2)) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Répartit une quinzaine de voitures en circulation sur les rues, une voie par
 * sens, à vitesse constante. La ceinture (course) en est exclue, ainsi que les
 * voitures dont la trajectoire toucherait une voiture garée (`parked`).
 */
export function planTraffic(
  routes: RoadRoute[],
  rand: () => number,
  avoid: NoGo[],
  parked: ParkedCarPlan[] = [],
): TrafficCarPlan[] {
  const cars: TrafficCarPlan[] = [];
  for (let r = 0; r < routes.length; r++) {
    if (!isStreetRoad(routes[r].road)) continue;
    const total = routes[r].total;
    const count = Math.max(1, Math.round(total / 190));
    for (let k = 0; k < count; k++) {
      const dir: 1 | -1 = k % 2 === 0 ? 1 : -1;
      let s = ((k + 0.5) / count) * total + (rand() - 0.5) * 24;
      s = ((s % total) + total) % total;
      // Personne ne démarre dans le dos du joueur.
      const pose = routePose(routes[r], s);
      for (const a of avoid) {
        if (Math.hypot(pose.x - a.x, pose.z - a.z) < a.r) s = (s + a.r + 28) % total;
      }
      const style = Math.floor(rand() * CAR_STYLES.length) % CAR_STYLES.length;
      const speed = 8.6 + rand() * 4.4;
      const color = CAR_COLORS[Math.floor(rand() * CAR_COLORS.length)];
      // Décale le départ de 18 m jusqu'à trois fois si la trajectoire frôle
      // une voiture garée ; sinon la voiture reste au garage.
      let placed: TrafficCarPlan | null = null;
      for (let attempt = 0; attempt < 4 && !placed; attempt++) {
        const candidate: TrafficCarPlan = { style, routeIndex: r, dir, s: (s + attempt * 18) % total, speed, color };
        if (trafficPathClear(routes[r], candidate, parked)) placed = candidate;
      }
      if (placed) cars.push(placed);
    }
  }
  return cars;
}

// ---------------------------------------------------------------------------
// Mise en scène
// ---------------------------------------------------------------------------

let trafficFleet: VehicleFleet | null = null;
let trafficRoutes: RoadRoute[] = [];
let trafficCars: TrafficCarPlan[] = [];

/** Où en est chaque voiture de circulation dans son style (index d'instance). */
let trafficSlots: number[] = [];
let lastTrafficTime = 0;
const trafficMatrix = new THREE.Matrix4();
const trafficQuat = new THREE.Quaternion();
const trafficPos = new THREE.Vector3();
const trafficScale = new THREE.Vector3(1, 1, 1);
const trafficUp = new THREE.Vector3(0, 1, 0);

function writeCarInstance(
  mesh: THREE.InstancedMesh,
  index: number,
  x: number,
  y: number,
  z: number,
  yaw: number,
): void {
  trafficPos.set(x, y, z);
  trafficQuat.setFromAxisAngle(trafficUp, yaw);
  trafficMatrix.compose(trafficPos, trafficQuat, trafficScale);
  mesh.setMatrixAt(index, trafficMatrix);
}

/** Avance la circulation ; appelé par `syncProps` à chaque image. */
export function updateCityTraffic(nowSeconds: number): void {
  if (!trafficFleet || trafficCars.length === 0) return;
  const dt = lastTrafficTime === 0 ? 0 : Math.min(0.1, Math.max(0, nowSeconds - lastTrafficTime));
  lastTrafficTime = nowSeconds;
  const dirty = new Set<number>();
  for (let i = 0; i < trafficCars.length; i++) {
    const car = trafficCars[i];
    const route = trafficRoutes[car.routeIndex];
    if (!route) continue;
    car.s += car.dir * car.speed * dt;
    if (car.s >= route.total) car.s -= route.total;
    if (car.s < 0) car.s += route.total;
    const pose = routePose(route, car.s);
    // Voie de droite : la circulation française roule à droite.
    const tx = pose.tx * car.dir;
    const tz = pose.tz * car.dir;
    const rx = -tz;
    const rz = tx;
    const lane = trafficLaneOffset(route.road.def.width);
    const x = pose.x + rx * lane;
    const z = pose.z + rz * lane;
    const yaw = Math.atan2(-tx, -tz);
    const slot = trafficSlots[i];
    const fleet = trafficFleet.meshes[car.style];
    if (!fleet || slot === undefined) continue;
    writeCarInstance(fleet.body, slot, x, pose.y + 0.045, z, yaw);
    writeCarInstance(fleet.trim, slot, x, pose.y + 0.045, z, yaw);
    dirty.add(car.style);
  }
  for (const style of dirty) {
    const fleet = trafficFleet.meshes[style];
    fleet.body.instanceMatrix.needsUpdate = true;
    fleet.trim.instanceMatrix.needsUpdate = true;
  }
}

interface DecorInput {
  buildings: PlacedBuilding[];
  shopSigns: ShopSignSlot[];
  /** Ronds de retournement à laisser libres. */
  ends: { x: number; z: number; radius: number }[];
  /** Position de départ du joueur, tenue dégagée. */
  spawn: { x: number; z: number };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildCityDecor(
  scene: THREE.Scene,
  world: RAPIER.World,
  mats: EnvironmentMaterials,
  _rand: () => number,
  input: DecorInput,
): void {
  const rand = mulberry32(0x5f95c17);
  const signBatch = new QuadBatch();
  const shopBatch = new QuadBatch();
  let signCursor = 1;
  const nextCell = (): number => {
    signCursor = (signCursor + 1 + Math.floor(rand() * 5)) % SHOP_NAMES.length;
    return signCursor;
  };
  const addSign = (
    batch: QuadBatch,
    x: number,
    y: number,
    z: number,
    yaw: number,
    width: number,
    height: number,
    cell: number,
  ): void => {
    const col = cell % SIGN_COLS;
    const row = Math.floor(cell / SIGN_COLS);
    const u0 = col / SIGN_COLS;
    const u1 = (col + 1) / SIGN_COLS;
    const vTop = 1 - row / SIGN_ROWS;
    const vBottom = 1 - (row + 1) / SIGN_ROWS;
    batch.quad(x, y, z, Math.sin(yaw), Math.cos(yaw), width, height, u0, vBottom, u1, vTop);
  };

  // --- Commerces en bout d'impasse : enseigne, devantures et auvents rayés --
  const awnings: { x: number; y: number; z: number; yaw: number; width: number; depth: number; variant: number }[] = [];
  for (const slot of input.shopSigns) {
    addSign(signBatch, slot.x, slot.y, slot.z, slot.yaw, slot.width, slot.height, nextCell());
    CITY_DECOR.signs++;
    // La façade du commerce était une boîte beige à trois panneaux plats :
    // elle reçoit les mêmes vitrines, auvents et enseignes que les pieds
    // d'immeubles, sur toute sa largeur.
    const nx = Math.sin(slot.yaw);
    const nz = Math.cos(slot.yaw);
    const rx = nz;
    const rz = -nx;
    const bays = 4;
    const bayW = slot.span / bays;
    for (let i = 0; i < bays; i++) {
      const off = -slot.span / 2 + (i + 0.5) * bayW;
      // L'enseigne est à 0,22 m devant la façade du commerce : la devanture se
      // pose 3 cm devant cette façade (0,19 m en retrait de l'enseigne), et
      // l'auvent juste sous l'enseigne, à la hauteur de l'ancien bandeau.
      const fx = slot.x - nx * 0.19 + rx * off;
      const fz = slot.z - nz * 0.19 + rz * off;
      const sw = Math.min(bayW * 0.8, 2.75);
      const variant = (i + Math.round(slot.x + slot.z)) & 1;
      const u0 = variant * 0.5;
      shopBatch.quad(fx, slot.ground + 1.72, fz, nx, nz, sw, 2.45, u0, 0, u0 + 0.5, 1);
      CITY_DECOR.shopfronts++;
      awnings.push({
        x: fx + nx * 0.71,
        y: slot.ground + 2.55,
        z: fz + nz * 0.71,
        yaw: slot.yaw,
        width: Math.min(bayW * 0.88, 3.0),
        depth: 1.35,
        variant: Math.floor(rand() * 4) % 4,
      });
      CITY_DECOR.awnings++;
    }
  }

  // --- Pieds d'immeubles : vitrines, enseignes, auvents, enseignes drapeau --
  for (const b of input.buildings) {
    if (b.height < 7.5 || b.halfWidth < 3) continue;
    // Normale (outX, outZ), tangente droite vue de la rue (rx, rz).
    const rx = b.outZ;
    const rz = -b.outX;
    const yawFacing = Math.atan2(b.outX, b.outZ);
    const bays = Math.max(1, Math.min(4, Math.floor((b.halfWidth * 2) / 5.4)));
    const bayW = (b.halfWidth * 2) / bays;
    for (let i = 0; i < bays; i++) {
      const off = -b.halfWidth + (i + 0.5) * bayW;
      const cx = b.faceX + rx * off + b.outX * 0.06;
      const cz = b.faceZ + rz * off + b.outZ * 0.06;
      // Vitrine de boutique : 3,5 m de large sur 2,4 m de haut.
      const sw = Math.min(bayW * 0.74, 3.6);
      const variant = (i + Math.floor(b.x + b.z)) & 1;
      const u0 = variant * 0.5;
      shopBatch.quad(cx, b.baseY + 1.72, cz, b.outX, b.outZ, sw, 2.45, u0, 0, u0 + 0.5, 1);
      CITY_DECOR.shopfronts++;
      // Enseigne au-dessus de la vitrine, au format 4:1 de l'atlas, posée sur
      // le haut de la devanture et contenue dans la bande de soubassement
      // (3,70 m) : elle ne dépasse plus dans le vide devant la façade haute.
      if (rand() < 0.92) {
        const signW = Math.min(bayW * 0.82, 3.0);
        const signH = signW / 4;
        addSign(
          signBatch,
          cx + b.outX * 0.03,
          b.baseY + 2.95 + signH / 2,
          cz + b.outZ * 0.03,
          yawFacing,
          signW,
          signH,
          nextCell(),
        );
        CITY_DECOR.signs++;
      }
      // Auvent rayé sur un peu plus d'une boutique sur deux.
      if (rand() < 0.5) {
        awnings.push({
          x: b.faceX + rx * off + b.outX * 0.66,
          y: b.baseY + 2.96,
          z: b.faceZ + rz * off + b.outZ * 0.66,
          yaw: yawFacing,
          width: Math.min(bayW * 0.82, 4.2),
          depth: 1.35,
          variant: Math.floor(rand() * 4) % 4,
        });
        CITY_DECOR.awnings++;
      }
    }
    // Enseigne drapeau, perpendiculaire à la façade, pour les immeubles assez hauts.
    if (b.height >= 12 && rand() < 0.42) {
      const edge = (rand() < 0.5 ? -1 : 1) * (b.halfWidth - 0.9);
      // Panneau horizontal 4:1 (même proportion que l'atlas) : texte non écrasé.
      const bx = b.faceX + rx * edge + b.outX * 1.08;
      const bz = b.faceZ + rz * edge + b.outZ * 1.08;
      for (const flip of [1, -1]) {
        // Deux faces dos à dos : le texte se lit des deux sens de la rue.
        addSign(
          signBatch,
          bx,
          b.baseY + 5.6,
          bz,
          Math.atan2(rx * flip, rz * flip),
          1.9,
          0.5,
          nextCell(),
        );
      }
      CITY_DECOR.signs += 2;
    }
  }

  if (!signBatch.empty) {
    const material = new THREE.MeshStandardMaterial({
      map: createSignAtlas(),
      emissive: 0xffffff,
      emissiveMap: null,
      emissiveIntensity: 0.3,
      roughness: 0.52,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    material.emissiveMap = material.map;
    const mesh = new THREE.Mesh(signBatch.build(), material);
    mesh.name = 'city-shop-signs';
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    scene.add(mesh);
  }

  if (!shopBatch.empty) {
    const texture = createShopfrontTexture();
    const material = new THREE.MeshStandardMaterial({
      map: texture,
      emissive: 0xffffff,
      emissiveMap: texture,
      emissiveIntensity: 0.36,
      roughness: 0.44,
      metalness: 0.05,
    });
    const mesh = new THREE.Mesh(shopBatch.build(), material);
    mesh.name = 'city-shopfronts';
    mesh.receiveShadow = true;
    scene.add(mesh);
  }

  // --- Auvents rayés --------------------------------------------------------
  if (awnings.length > 0) {
    const palette: [string, string][] = [
      ['#a32727', '#f1e6cf'],
      ['#245a3a', '#f1e6cf'],
      ['#27476f', '#eef1f2'],
      ['#c98b22', '#f6eedb'],
    ];
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const byVariant: typeof awnings[] = [[], [], [], []];
    for (const awning of awnings) byVariant[awning.variant].push(awning);
    const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.24);
    const yawQuat = new THREE.Quaternion();
    for (let v = 0; v < byVariant.length; v++) {
      const list = byVariant[v];
      if (list.length === 0) continue;
      const material = new THREE.MeshStandardMaterial({
        map: createAwningTexture(palette[v][0], palette[v][1]),
        roughness: 0.86,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.InstancedMesh(geometry, material, list.length);
      mesh.name = `city-awnings-${v}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        trafficPos.set(item.x, item.y, item.z);
        yawQuat.setFromAxisAngle(trafficUp, item.yaw);
        trafficQuat.copy(yawQuat).multiply(tilt);
        trafficScale.set(item.width, 0.1, item.depth);
        trafficMatrix.compose(trafficPos, trafficQuat, trafficScale);
        mesh.setMatrixAt(i, trafficMatrix);
      }
      trafficScale.set(1, 1, 1);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      scene.add(mesh);
    }
  }

  // --- Arbres d'alignement --------------------------------------------------
  const treeSpots: { x: number; y: number; z: number; scale: number; tint: number }[] = [];
  const crossings = cityCrossings();
  for (const road of SAMPLED_ROADS) {
    if (!isStreetRoad(road)) continue;
    const route = roadRoute(road);
    const width = road.def.width;
    let s = 5;
    let side = 1;
    while (s < route.total - 5) {
      const pose = routePose(route, s);
      const nx = -pose.tz;
      const nz = pose.tx;
      const x = pose.x + nx * side * (width / 2 + 3.4);
      const z = pose.z + nz * side * (width / 2 + 3.4);
      const offRoad = crossings.every((c) => Math.hypot(x - c.x, z - c.z) > 13);
      const offEnds = input.ends.every((e) => Math.hypot(x - e.x, z - e.z) > e.radius + 6);
      const offSpawn = Math.hypot(x - input.spawn.x, z - input.spawn.z) > 9;
      if (offRoad && offEnds && offSpawn) {
        const scale = 0.85 + rand() * 0.4;
        treeSpots.push({
          x,
          y: heightAt(x, z),
          z,
          scale,
          tint: rand(),
        });
      }
      s += 27 + rand() * 8;
      side = -side;
    }
  }
  if (treeSpots.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.2, 2.6, 6);
    trunkGeo.translate(0, 1.3, 0);
    const trunks = new THREE.InstancedMesh(trunkGeo, mats.trunk, treeSpots.length);
    trunks.name = 'city-tree-trunks';
    trunks.castShadow = true;
    const blobA = new THREE.IcosahedronGeometry(1.45, 2);
    blobA.translate(0, 3.9, 0);
    const blobB = new THREE.IcosahedronGeometry(1.05, 2);
    blobB.translate(0.55, 3.15, 0.3);
    const blobC = new THREE.IcosahedronGeometry(0.95, 2);
    blobC.translate(-0.5, 3.25, -0.25);
    // Les icosaèdres sont déjà non indexés : la fusion se fait telle quelle.
    const foliageGeo = mergeGeometries([blobA, blobB, blobC], false) ?? blobA;
    const foliageMat = mats.foliage.clone();
    foliageMat.color.setHex(0xffffff);
    const foliage = new THREE.InstancedMesh(foliageGeo, foliageMat, treeSpots.length);
    foliage.name = 'city-tree-foliage';
    foliage.castShadow = true;
    const greenTints = [0x3d5c2e, 0x49682f, 0x35502c, 0x566f34];
    const color = new THREE.Color();
    for (let i = 0; i < treeSpots.length; i++) {
      const spot = treeSpots[i];
      trafficPos.set(spot.x, spot.y, spot.z);
      trafficQuat.setFromAxisAngle(trafficUp, spot.tint * Math.PI * 2);
      trafficScale.set(spot.scale, spot.scale, spot.scale);
      trafficMatrix.compose(trafficPos, trafficQuat, trafficScale);
      trunks.setMatrixAt(i, trafficMatrix);
      foliage.setMatrixAt(i, trafficMatrix);
      color.setHex(greenTints[Math.floor(spot.tint * greenTints.length) % greenTints.length]);
      foliage.setColorAt(i, color);
    }
    trafficScale.set(1, 1, 1);
    trunks.instanceMatrix.needsUpdate = true;
    foliage.instanceMatrix.needsUpdate = true;
    if (foliage.instanceColor) foliage.instanceColor.needsUpdate = true;
    trunks.computeBoundingSphere();
    foliage.computeBoundingSphere();
    scene.add(trunks, foliage);
    CITY_DECOR.trees = treeSpots.length;
  }

  // --- Voitures garées et circulation --------------------------------------
  const geometries = CAR_STYLES.map(buildCarGeometries);
  const materials = createVehicleMaterials();
  const noGo: NoGo[] = [
    ...input.ends.map((e) => ({ x: e.x, z: e.z, r: e.radius + 6 })),
    { x: input.spawn.x, z: input.spawn.z, r: 11 },
  ];
  const parked = planParkedCars(SAMPLED_ROADS, rand, noGo);
  const parkedCounts = CAR_STYLES.map((_, style) => parked.filter((car) => car.style === style).length);
  const parkedFleet = createFleet(scene, geometries, materials, parkedCounts, 'parked', false);
  const parkedSlots = CAR_STYLES.map(() => 0);
  const carTint = new THREE.Color();
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  for (const car of parked) {
    const slot = parkedSlots[car.style]++;
    const fleet = parkedFleet.meshes[car.style];
    writeCarInstance(fleet.body, slot, car.x, car.y, car.z, car.yaw);
    writeCarInstance(fleet.trim, slot, car.x, car.y, car.z, car.yaw);
    carTint.setHex(car.color);
    fleet.body.setColorAt(slot, carTint);
    // Collider statique : la voiture garée se percute comme un obstacle.
    trafficQuat.setFromAxisAngle(trafficUp, car.yaw);
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.88, 0.72, car.length / 2)
        .setTranslation(car.x, car.y + 0.78, car.z)
        .setRotation({ x: trafficQuat.x, y: trafficQuat.y, z: trafficQuat.z, w: trafficQuat.w })
        .setFriction(0.6),
      body,
    );
  }
  for (const fleet of parkedFleet.meshes) {
    fleet.body.instanceMatrix.needsUpdate = true;
    fleet.trim.instanceMatrix.needsUpdate = true;
    if (fleet.body.instanceColor) fleet.body.instanceColor.needsUpdate = true;
    fleet.body.computeBoundingSphere();
    fleet.trim.computeBoundingSphere();
  }
  CITY_DECOR.parked = parked.length;
  CITY_DECOR.parkedColliders = parked.length;

  // `planTraffic` ignore lui-même les routes qui ne sont pas des rues : ses
  // index s'appliquent directement à `trafficRoutes`.
  trafficRoutes = SAMPLED_ROADS.map(roadRoute);
  trafficCars = planTraffic(trafficRoutes, rand, [{ x: input.spawn.x, z: input.spawn.z, r: 14 }], parked);
  const trafficCounts = CAR_STYLES.map((_, style) => trafficCars.filter((car) => car.style === style).length);
  trafficFleet = createFleet(scene, geometries, materials, trafficCounts, 'traffic', true);
  const trafficSlotsPerStyle = CAR_STYLES.map(() => 0);
  trafficSlots = [];
  for (const car of trafficCars) {
    const slot = trafficSlotsPerStyle[car.style]++;
    trafficSlots.push(slot);
    const fleet = trafficFleet.meshes[car.style];
    carTint.setHex(car.color);
    fleet.body.setColorAt(slot, carTint);
  }
  for (const fleet of trafficFleet.meshes) {
    if (fleet.body.instanceColor) fleet.body.instanceColor.needsUpdate = true;
  }
  CITY_DECOR.traffic = trafficCars.length;
  lastTrafficTime = 0;
  updateCityTraffic(performance.now() / 1000);
}
