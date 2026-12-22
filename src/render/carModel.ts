import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CarVisual } from './car.ts';
import type { CarDef } from '../game/cars.ts';
import type { VehicleSpec } from '../physics/vehicle.ts';
import { reflectionIntensity, type ReflectionFamily } from './reflections.ts';
import { loadGlb, prefetchGlb } from './glbCache.ts';
import { ledDotsTexture } from './ledTexture.ts';
import type { SkyLighting } from './sky.ts';
import {
  clusterWheels,
  contactHubs,
  pickWheels,
  wheelAxle,
  wheelLayout,
  type Box3Data,
  type WheelCandidate,
  type WheelPick,
  type WheelPose,
} from './wheels.ts';

/**
 * Turns a modelled car into the same `CarVisual` contract the procedural car
 * answers to.
 *
 * The model is baked into car space: every mesh's world transform is applied
 * to its geometry, so the wheel pieces can be re-parented onto hub-centred
 * groups and spun. Scale comes from the wheelbase, so a model authored at any
 * size lands on the physics contact patches; the body is then dropped until
 * its wheels touch the same plane.
 *
 * La recherche des roues vit dans `wheels.ts` : elle ne dépend ni de Three ni de
 * Vite, et se teste donc hors navigateur. Ici, les noms de nœuds ne servent que
 * de piste — plusieurs packs récents les écrivent faux (une « roue avant gauche »
 * qui contient les quatre, quatre groupes vides et les maillages ailleurs) —,
 * donc c'est la position réelle des pièces qui décide du coin.
 */

export type { Box3Data, WheelCandidate, WheelPick } from './wheels.ts';

const loader = new GLTFLoader();
// Filet de sécurité : un GLB compressé en meshopt (géométrie) sans décodeur
// arrive vide. Les voitures actuelles ne le sont plus, mais le décodeur reste
// branché pour tout modèle ajouté plus tard.
loader.setMeshoptDecoder(MeshoptDecoder);
// BASE_URL keeps the models reachable at the dev root and under /SP95/ on Pages.
const MODEL_ROOT = import.meta.env.BASE_URL;

interface RearLampSet {
  brakeLights: THREE.Mesh[];
  reverseLight: THREE.Mesh;
}

/** Un matériau qui porte une optique arrière dans les packs de voitures. */
const LAMP_MATERIAL =
  /light|lamp|tail(?![a-z])|stop|reverse|clignot|red_glass|glass_red|amber_glass|ambar_glass|illum|emission/i;
/** Ce qui contient « light » sans être un feu arrière. */
const NOT_LAMP_MATERIAL =
  /head|front|gauge|dashboard|interior|window|underlighting|underglow|under_light|glass_light|side\s*light/i;
/** Taille maximale d'un masque de feu : au-delà, on ne gagne aucun détail. */
const MASK_MAX = 512;
/** Un feu de position reste allumé ; le stop monte au freinage. */
const BRAKE_REST_OPACITY = 0.38;

/**
 * Trame LED pour les optiques unies : un maillage de points dans l'espace de
 * la voiture. Elle ne dépend pas des UV du modèle, donc elle marche aussi sur
 * les matières de feu sans texture (Yaris, R34, Supra, RS7).
 */
const LED_VERTEX = `
varying vec3 vLocal;
varying vec3 vNormal;
void main() {
  vLocal = position;
  vNormal = normal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const LED_FRAGMENT = `
uniform float uOpacity;
uniform vec3 uColor;
varying vec3 vLocal;
varying vec3 vNormal;
void main() {
  vec3 n = normalize(vNormal);
  vec2 p = abs(n.y) > 0.5 ? vLocal.xz : (abs(n.x) > 0.5 ? vLocal.zy : vLocal.xy);
  vec2 cell = abs(fract(p * 70.0) - 0.5);
  float dot = smoothstep(0.46, 0.16, length(cell));
  vec3 color = mix(uColor * 0.42, uColor, dot);
  gl_FragColor = vec4(color, uOpacity * (0.45 + 0.55 * dot));
}
`;

/** Optique unie : une trame de points, sans dépendre des UV du modèle. */
function ledLampMaterial(color: THREE.ColorRepresentation, opacity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: opacity },
      uColor: { value: new THREE.Color(color) },
    },
    vertexShader: LED_VERTEX,
    fragmentShader: LED_FRAGMENT,
    transparent: true,
    depthWrite: false,
    // Pas d'addition : sur une optique claire, le rouge additif vire au rose.
    // Le mélange normal garde des points francs.
    blending: THREE.NormalBlending,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
}

/**
 * Les feux ne sont pas des plaques à poser au hasard : sur la plupart des
 * modèles, l'optique est un morceau de carrosserie avec sa propre matière et
 * sa propre texture. On découpe donc, dans la géométrie réellement dessinée,
 * les triangles arrière de ces matières, et on les recouvre d'un masque rouge
 * pris sur leur texture. Le feu suit alors exactement la forme, la pente et la
 * place de l'optique — y compris les Y de l'Aventador, dont les feux sont
 * peints dans la texture de carrosserie.
 *
 * Les masques sont mis en cache par texture : une voiture ne paie le décodage
 * qu'une fois, et deux optiques qui partagent une texture partagent le masque.
 */
interface RedMasks {
  /** Masque large : une matière d'optique, même sombre, reste un feu. */
  loose?: THREE.CanvasTexture | null;
  /** Masque strict : dans une peinture, l'orange de la carrosserie est exclu. */
  strict?: THREE.CanvasTexture | null;
}
const redMasks = new WeakMap<THREE.Texture, RedMasks>();

function redPixel(r: number, g: number, b: number, strict: boolean): boolean {
  if (r <= (strict ? 45 : 40)) return false;
  // Large dans une matière d'optique : un feu sombre ou légèrement orangé
  // reste un feu. Strict dans la peinture : l'orange de la carrosserie sort.
  return g < r * (strict ? 0.3 : 0.55) && b < r * (strict ? 0.25 : 0.55);
}

function redDominant(color: THREE.Color | undefined | null, strict = false): boolean {
  const green = strict ? 0.3 : 0.55;
  const blue = strict ? 0.25 : 0.55;
  return Boolean(color && color.r > 0.015 && color.g < color.r * green && color.b < color.r * blue);
}

/** Masque alpha des pixels rouges d'une texture, à la résolution d'un détail. */
function redMask(texture: THREE.Texture, strict: boolean): THREE.CanvasTexture | null {
  const level = strict ? 'strict' : 'loose';
  const cached = redMasks.get(texture);
  if (cached && cached[level] !== undefined) return cached[level]!;
  const source = texture.image as
    | (CanvasImageSource & { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number })
    | undefined;
  const width = source?.width || source?.naturalWidth || 0;
  const height = source?.height || source?.naturalHeight || 0;
  if (!source || width < 1 || height < 1) {
    redMasks.set(texture, { ...cached, [level]: null });
    return null;
  }
  const scale = Math.min(1, MASK_MAX / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) {
    redMasks.set(texture, { ...cached, [level]: null });
    return null;
  }
  try {
    context.drawImage(source, 0, 0, w, h);
  } catch {
    // Texture compressée ou d'un autre origine : le repli s'en occupe.
    redMasks.set(texture, { ...cached, [level]: null });
    return null;
  }
  const image = context.getImageData(0, 0, w, h);
  const pixels = image.data;
  let found = false;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] > 24 && redPixel(pixels[i], pixels[i + 1], pixels[i + 2], strict)) {
      // Rouge franc : la teinte du modèle reste lisible sous le voile.
      pixels[i] = 255;
      pixels[i + 1] = 28;
      pixels[i + 2] = 36;
      pixels[i + 3] = 255;
      found = true;
    } else {
      pixels[i + 3] = 0;
    }
  }
  const result: RedMasks = { ...cached };
  if (!found) {
    result[level] = null;
    redMasks.set(texture, result);
    return null;
  }
  context.putImageData(image, 0, 0);
  // Copie du masque plein : elle sert de voile rouge sous les points. Sans
  // elle, une optique fine (les barres du RX-7) ne garde que quelques points.
  const solid = document.createElement('canvas');
  solid.width = w;
  solid.height = h;
  const solidContext = solid.getContext('2d');
  if (solidContext) solidContext.drawImage(canvas, 0, 0);
  // Trame LED : on garde la forme du feu, mais par points. Le fond de
  // l'optique reste visible entre les points, ce qui distingue une LED d'un
  // simple aplat rouge.
  const dots = document.createElement('canvas');
  dots.width = 3;
  dots.height = 3;
  const dotsContext = dots.getContext('2d');
  if (dotsContext) {
    dotsContext.fillStyle = '#fff';
    dotsContext.fillRect(0, 0, 2, 2);
    context.globalCompositeOperation = 'destination-in';
    const pattern = context.createPattern(dots, 'repeat');
    if (pattern) {
      context.fillStyle = pattern;
      context.fillRect(0, 0, w, h);
    }
    context.globalCompositeOperation = 'source-over';
  }
  if (solidContext) {
    context.globalAlpha = 0.35;
    context.drawImage(solid, 0, 0);
    context.globalAlpha = 1;
  }
  const mask = new THREE.CanvasTexture(canvas);
  mask.flipY = texture.flipY;
  mask.wrapS = texture.wrapS;
  mask.wrapT = texture.wrapT;
  mask.colorSpace = THREE.NoColorSpace;
  mask.needsUpdate = true;
  result[level] = mask;
  redMasks.set(texture, result);
  return mask;
}

/** Triangles arrière d'un maillage, avec leurs UV pour le masque. */
interface RearSubset {
  positions: number[];
  uvs: number[] | null;
  minX: number;
  maxX: number;
}

function rearSubset(
  mesh: THREE.Mesh,
  tailStart: number,
  minY: number,
  maxY: number,
  centreX: number,
  halfWidth: number,
  centerGap: number,
): RearSubset | null {
  const geometry = mesh.geometry;
  const position = geometry.attributes.position as THREE.BufferAttribute | undefined;
  if (!position) return null;
  const uv = geometry.attributes.uv as THREE.BufferAttribute | undefined;
  const index = geometry.index;
  const count = index ? index.count : position.count;
  const positions: number[] = [];
  const uvs: number[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  for (let i = 0; i < count; i += 3) {
    const a = index ? index.getX(i) : i;
    const b = index ? index.getX(i + 1) : i + 1;
    const c = index ? index.getX(i + 2) : i + 2;
    const ax = position.getX(a);
    const ay = position.getY(a);
    const az = position.getZ(a);
    const bx = position.getX(b);
    const by = position.getY(b);
    const bz = position.getZ(b);
    const cx = position.getX(c);
    const cy = position.getY(c);
    const cz = position.getZ(c);
    const centerX = (ax + bx + cx) / 3;
    const centerY = (ay + by + cy) / 3;
    const centerZ = (az + bz + cz) / 3;
    if (centerZ < tailStart || centerY < minY || centerY > maxY) continue;
    if (centerGap > 0 && Math.abs(centerX - centreX) < halfWidth * centerGap) continue;
    const abx = bx - ax;
    const aby = by - ay;
    const abz = bz - az;
    const acx = cx - ax;
    const acy = cy - ay;
    const acz = cz - az;
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    // Une face tournée vers l'avant n'est pas une optique arrière.
    if (nz <= 0.03 * Math.hypot(nx, ny, nz)) continue;
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    if (uv) uvs.push(uv.getX(a), uv.getY(a), uv.getX(b), uv.getY(b), uv.getX(c), uv.getY(c));
    if (centerX < minX) minX = centerX;
    if (centerX > maxX) maxX = centerX;
  }
  if (positions.length === 0) return null;
  return { positions, uvs: uv ? uvs : null, minX, maxX };
}

function subsetGeometry(subset: RearSubset, withUv: boolean): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(subset.positions, 3));
  // Le shader LED des optiques unies a besoin de la normale de chaque face.
  geometry.computeVertexNormals();
  if (withUv && subset.uvs) {
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(subset.uvs, 2));
  }
  return geometry;
}

/** Matériau d'un feu : masque rouge de sa texture, ou couleur rouge unie. */
function brakeOverlayMaterial(
  material: THREE.Material,
  strict: boolean,
): THREE.Material | null {
  const standard = material as THREE.MeshStandardMaterial;
  let mask: THREE.CanvasTexture | null = null;
  for (const texture of [standard.emissiveMap, standard.map]) {
    if (!texture) continue;
    mask = redMask(texture, strict);
    if (mask) break;
  }
  if (!mask && !redDominant(standard.color, strict) && !redDominant(standard.emissive, strict)) {
    return null;
  }
  if (!mask) return ledLampMaterial(0xff0a10, BRAKE_REST_OPACITY);
  return new THREE.MeshBasicMaterial({
    map: mask,
    color: mask ? 0xffffff : 0xff1c26,
    transparent: true,
    opacity: BRAKE_REST_OPACITY,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
}

function addBrakeOverlay(
  group: THREE.Group,
  subset: RearSubset,
  material: THREE.Material,
  strict: boolean,
): THREE.Mesh | null {
  const overlayMaterial = brakeOverlayMaterial(material, strict);
  if (!overlayMaterial) return null;
  const withUv = Boolean((overlayMaterial as THREE.MeshBasicMaterial).map);
  const overlay = new THREE.Mesh(subsetGeometry(subset, withUv), overlayMaterial);
  overlay.name = 'brake-light-overlay';
  overlay.userData.source = (material as THREE.Material).name ?? '';
  overlay.renderOrder = 2;
  overlay.frustumCulled = false;
  group.add(overlay);
  return overlay;
}

/**
 * Voile rouge uni sur une optique dont la texture mélange plusieurs couleurs
 * (Trueno : rouge, orange et vert dans la même matière). Le masque de texture
 * ne gardait que les pixels rouges et laissait des trous verts au milieu du
 * feu ; ici, la géométrie de l'optique est recouverte en entier par la trame
 * LED. La forme et la découpe arrière restent celles du modèle.
 */
function addSolidBrakeOverlay(
  group: THREE.Group,
  subset: RearSubset,
  material: THREE.Material,
): THREE.Mesh {
  const overlay = new THREE.Mesh(
    subsetGeometry(subset, false),
    ledLampMaterial(0xff0a10, BRAKE_REST_OPACITY),
  );
  overlay.name = 'brake-light-overlay';
  overlay.userData.source = material.name ?? '';
  overlay.renderOrder = 2;
  overlay.frustumCulled = false;
  group.add(overlay);
  return overlay;
}

/**
 * Cherche les optiques arrière dans le modèle, pas devant lui.
 *
 * 1. Les matières qui s'appellent « light », « tail », « red_glass »… portent
 *    les feux : on prend leurs triangles tournés vers l'arrière.
 * 2. Si une voiture n'a pas de matière de feu (Aventador, RX-7), le feu est
 *    peint dans la texture de carrosserie : on prend les triangles arrière du
 *    corps et le masque rouge y découpe les optiques.
 * 3. Si la voiture n'a aucun pixel rouge (F1, CR-Z), on garde les deux
 *    plaques de secours, posées par rayon sur la façade. Le kart n'a aucun feu
 *    stop : le mode `none` ne pose rien du tout.
 */
function addRearLamps(
  group: THREE.Group,
  config?: CarDef['rearLamps'],
  wheelGroups: THREE.Object3D[] = [],
): RearLampSet {
  const emptyReverse = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshStandardMaterial({ visible: false }),
  );
  emptyReverse.visible = false;

  const mode = config?.mode ?? 'plates';
  if (mode === 'none') return { brakeLights: [], reverseLight: emptyReverse };
  if (mode === 'plates') return addFallbackRearLamps(group, config?.plates, wheelGroups);

  const wheelParts = new Set<THREE.Object3D>();
  for (const wheel of wheelGroups) wheel.traverse((part) => wheelParts.add(part));
  const body: THREE.Mesh[] = [];
  group.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || wheelParts.has(mesh) || !mesh.visible) return;
    if (!mesh.geometry.attributes.position) return;
    if (Array.isArray(mesh.material)) return;
    const material = mesh.material as THREE.Material;
    const isLamp = LAMP_MATERIAL.test(material.name ?? '') && !NOT_LAMP_MATERIAL.test(material.name ?? '');
    // Une vitre ou un phare transparent laisserait voir le feu à travers ;
    // une optique transparente, elle, doit rester dans le lot.
    if (material.transparent && !isLamp) return;
    body.push(mesh);
  });
  if (!body.length) return { brakeLights: [], reverseLight: emptyReverse };

  group.updateMatrixWorld(true);
  const box = new THREE.Box3();
  for (const mesh of body) box.expandByObject(mesh);
  if (box.isEmpty()) return { brakeLights: [], reverseLight: emptyReverse };

  const width = box.max.x - box.min.x;
  const height = box.max.y - box.min.y;
  const depth = box.max.z - box.min.z;
  const centreX = (box.min.x + box.max.x) / 2;
  const halfWidth = width / 2;
  // On reste large : un aileron est horizontal (normale en Y), donc il ne
  // passe pas le test de normale, même s'il recule la caisse.
  const tailStart = box.min.z + depth * 0.6;
  // La peinture se lit sur la bande des feux : sous la lunette et au-dessus
  // du pare-chocs. Le capot moteur et l'aileron de l'Apollo sont orange, mais
  // ils sont hors de cette bande.
  const paintMode = mode === 'paint';
  const band = config?.band;
  const minY = box.min.y + height * (band ? band[0] : paintMode ? 0.36 : 0.24);
  const maxY = box.min.y + height * (band ? band[1] : paintMode ? 0.75 : 0.94);
  // Le feu de recul garde la bande large : il peut être plus bas que les stops.
  const reverseMinY = box.min.y + height * 0.24;
  const reverseMaxY = box.min.y + height * 0.94;
  const materialMode = mode === 'material';
  const centerGap = materialMode ? (config?.centerGap ?? 0) : 0;
  const wanted = (config?.materials ?? []).map((name) => name.toLowerCase());

  interface Candidate {
    material: THREE.Material;
    subset: RearSubset;
    lamp: boolean;
    reverse: boolean;
  }
  const candidates: Candidate[] = [];
  for (const mesh of body) {
    const material = mesh.material as THREE.Material;
    const name = material.name ?? '';
    const lower = name.toLowerCase();
    const lamp = LAMP_MATERIAL.test(name) && !NOT_LAMP_MATERIAL.test(name);
    const reverse = /reverse/i.test(name);
    const configured = wanted.some((entry) => lower.includes(entry));
    if (materialMode && !configured && !reverse) continue;
    if (paintMode && lamp && !reverse) continue;
    // En peinture, on ne lit que les textures : une matière unie rouge peut
    // couvrir toute la carrosserie (l'Apollo), pas seulement les feux.
    if (paintMode && !(material as THREE.MeshStandardMaterial).map) continue;
    const subset = rearSubset(
      mesh,
      tailStart,
      reverse ? reverseMinY : minY,
      reverse ? reverseMaxY : maxY,
      centreX,
      halfWidth,
      reverse ? 0 : centerGap,
    );
    if (!subset) continue;
    candidates.push({ material, subset, lamp, reverse });
  }
  if (!candidates.length) return addFallbackRearLamps(group);

  const brakeLights: THREE.Mesh[] = [];
  const reverseGeometries: THREE.BufferGeometry[] = [];
  for (const candidate of candidates) {
    if (candidate.reverse) {
      reverseGeometries.push(subsetGeometry(candidate.subset, false));
      continue;
    }
    // Le masque est strict dans la peinture (l'orange ne doit pas s'allumer),
    // large dans une vraie matière d'optique (un feu sombre reste un feu).
    const overlay = config?.solid
      ? addSolidBrakeOverlay(group, candidate.subset, candidate.material)
      : addBrakeOverlay(group, candidate.subset, candidate.material, !candidate.lamp);
    if (overlay) brakeLights.push(overlay);
  }

  if (!brakeLights.length) return addFallbackRearLamps(group);

  // Feu de recul : la matière « reverse » donne sa géométrie exacte. Il reste
  // éteint tant que la marche arrière n'est pas engagée.
  let reverseLight: THREE.Mesh = emptyReverse;
  if (reverseGeometries.length) {
    const geometry =
      reverseGeometries.length === 1
        ? reverseGeometries[0]
        : mergeGeometries(reverseGeometries, false) ?? reverseGeometries[0];
    const material = ledLampMaterial(0xffffff, 0);
    reverseLight = new THREE.Mesh(geometry, material);
    reverseLight.name = 'reverse-light-overlay';
    reverseLight.renderOrder = 2;
    reverseLight.frustumCulled = false;
    group.add(reverseLight);
  }

  return { brakeLights, reverseLight };
}

/**
 * Repli : deux plaques posées au rayon sur la façade arrière, pour les modèles
 * sans aucun feu dessiné (kart, F1, CR-Z).
 */
function addFallbackRearLamps(
  group: THREE.Group,
  plates?: { x: number; y: number; width: number; height: number }[],
  wheelGroups: THREE.Object3D[] = [],
): RearLampSet {
  const emptyReverse = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshStandardMaterial({ visible: false }),
  );
  emptyReverse.visible = false;

  // Les roues sont des groupes : leurs maillages ne doivent pas arrêter le
  // rayon, sinon le feu se pose sur le pneu au lieu de la carrosserie.
  const wheelParts = new Set<THREE.Object3D>();
  for (const wheel of wheelGroups) wheel.traverse((part) => wheelParts.add(part));
  const body: THREE.Mesh[] = [];
  group.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || wheelParts.has(mesh) || !mesh.visible) return;
    if (!mesh.geometry.attributes.position) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    // Une vitre ou un phare transparent laisserait voir le feu à travers.
    if (materials.some((material) => material?.transparent || /glass|window|vitre/i.test(material?.name ?? ''))) {
      return;
    }
    body.push(mesh);
  });
  if (!body.length) {
    group.add(emptyReverse);
    return { brakeLights: [], reverseLight: emptyReverse };
  }

  group.updateMatrixWorld(true);
  const box = new THREE.Box3();
  for (const mesh of body) box.expandByObject(mesh);
  if (box.isEmpty()) {
    group.add(emptyReverse);
    return { brakeLights: [], reverseLight: emptyReverse };
  }

  const width = box.max.x - box.min.x;
  const height = box.max.y - box.min.y;
  const centreX = (box.min.x + box.max.x) / 2;
  const halfWidth = width / 2;
  const depth = 0.032;
  const lampWidth = Math.max(0.14, Math.min(0.3, width * 0.18));
  const lampHeight = Math.max(0.055, Math.min(0.11, lampWidth * 0.4));
  const raycaster = new THREE.Raycaster();
  const normal = new THREE.Vector3();

  /** Première face arrière rencontrée à cette abscisse et cette hauteur. */
  const rearAt = (x: number, y: number): { point: THREE.Vector3; normal: THREE.Vector3 } | null => {
    raycaster.set(new THREE.Vector3(x, y, box.max.z + 1.5), new THREE.Vector3(0, 0, -1));
    raycaster.far = 3.2;
    const hits = raycaster.intersectObjects(body, false);
    let best: { point: THREE.Vector3; normal: THREE.Vector3; z: number } | null = null;
    for (const hit of hits) {
      if (!hit.face) continue;
      normal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld).normalize();
      // Une face presque parallèle au rayon est un flanc, pas l'arrière.
      if (Math.abs(normal.z) < 0.15) continue;
      // Le maillage est double face : on retourne la normale vers l'extérieur.
      if (normal.z < 0) normal.negate();
      if (!best || hit.point.z > best.z) {
        best = { point: hit.point.clone(), normal: normal.clone(), z: hit.point.z };
      }
    }
    return best ? { point: best.point, normal: best.normal } : null;
  };

  const brakeMaterial = new THREE.MeshStandardMaterial({
    color: 0x350206,
    emissive: 0xff1820,
    emissiveIntensity: 0.55,
    emissiveMap: ledDotsTexture(),
    roughness: 0.3,
    metalness: 0.04,
  });

  // Pose mesurée à la main sur un modèle sans optique : une petite plaque à
  // l'endroit exact du feu (le feu de pluie de la F1, par exemple).
  if (plates?.length) {
    const brakeLights: THREE.Mesh[] = [];
    for (const plate of plates) {
      const hit = rearAt(box.min.x + plate.x * width, box.min.y + plate.y * height);
      if (!hit) continue;
      const lamp = new THREE.Mesh(
        new THREE.BoxGeometry(
          Math.max(0.02, plate.width * width),
          Math.max(0.02, plate.height * height),
          depth,
        ),
        brakeMaterial,
      );
      lamp.position.copy(hit.point).addScaledVector(hit.normal, depth * 0.5 + 0.008);
      lamp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), hit.normal);
      lamp.name = 'brake-light-manual';
      group.add(lamp);
      brakeLights.push(lamp);
    }
    group.add(emptyReverse);
    return { brakeLights, reverseLight: emptyReverse };
  }

  /** Meilleure surface arrière à une hauteur donnée, en partant de l'aile. */
  const sideHit = (side: -1 | 1, yRatio: number) => {
    for (const xRatio of [0.62, 0.48, 0.34, 0.22]) {
      const hit = rearAt(centreX + side * halfWidth * xRatio, box.min.y + height * yRatio);
      if (hit) return hit;
    }
    return null;
  };

  // Cherche la surface la plus haute de chaque côté : un feu posé sur le
  // pare-chocs plutôt que sur la bande arrière se lit comme un feu de
  // brouillard, pas comme un feu stop.
  const brakeLights: THREE.Mesh[] = [];
  let leftHit: { point: THREE.Vector3; normal: THREE.Vector3 } | null = null;
  let rightHit: { point: THREE.Vector3; normal: THREE.Vector3 } | null = null;
  for (const yRatio of [0.58, 0.52, 0.46, 0.4, 0.34]) {
    const left = sideHit(-1, yRatio);
    const right = sideHit(1, yRatio);
    if (left) leftHit = left;
    if (right) rightHit = right;
    if (left && right) break;
  }

  for (const side of [-1, 1] as const) {
    const hit = side < 0 ? leftHit : rightHit;
    if (!hit) continue;
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(lampWidth, lampHeight, depth), brakeMaterial);
    lamp.position.copy(hit.point).addScaledVector(hit.normal, depth * 0.5 + 0.008);
    lamp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), hit.normal);
    lamp.name = side < 0 ? 'brake-light-left' : 'brake-light-right';
    group.add(lamp);
    brakeLights.push(lamp);
  }

  // Feu de recul blanc au centre. Il reste éteint tant que la marche arrière
  // n'est pas engagée ; `updateCarVisual` monte son émission.
  const reverseHit = rearAt(centreX, box.min.y + height * 0.5);
  let reverseLight = emptyReverse;
  if (reverseHit) {
    const reverseMaterial = new THREE.MeshStandardMaterial({
      color: 0xd8dde4,
      emissive: 0xffffff,
      emissiveIntensity: 0,
      roughness: 0.35,
      metalness: 0.02,
    });
    reverseLight = new THREE.Mesh(
      new THREE.BoxGeometry(lampWidth * 0.48, lampHeight * 0.52, depth * 0.8),
      reverseMaterial,
    );
    reverseLight.position
      .copy(reverseHit.point)
      .addScaledVector(reverseHit.normal, depth * 0.4 + 0.008);
    reverseLight.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), reverseHit.normal);
    reverseLight.name = 'reverse-light';
    group.add(reverseLight);
  } else {
    group.add(reverseLight);
  }

  return { brakeLights, reverseLight };
}

/** Un maillage qui sent la roue : pneu, jante, moyeu, disque. */
const NAMED_WHEEL_PARTS = /wheel|tyre|tire|tread|roue|jante|\brims?\b|rim|moyeu|hub/i;
/** Ce qui ne tourne pas avec la roue : étrier, passage de roue, suspension. */
const FIXED_WHEEL_PARTS = /caliper|calliper|étrier|etrier|wheelhouse|well|fender|suspension|arche|arch/i;
/**
 * Un rayon de roue fait 7 à 8 % de la longueur d'une voiture, quel que soit
 * l'échelle du fichier. Ces bornes sont donc relatives au modèle, pas en mètres.
 */
const WHEEL_RADIUS_MIN_RATIO = 0.055;
const WHEEL_RADIUS_MAX_RATIO = 0.22;
/** Une pièce muette (jante, écrou) tient dans le pneu ; une aile dépasse. */
const WHEEL_CONTAINMENT = 1.02;
/** Peinture vernie : une couche de clearcoat par-dessus la couleur de base. */
const PAINT_MATERIAL = /paint|body|colou?r|carrosserie|peinture|textured/i;
/**
 * Réflexions des matières qui ne sont pas de la peinture.
 *
 * Attention : `scene.environmentIntensity` (0,3) n'est pas un plafond, c'est un
 * écrasement. Le rendu réécrit `envMapIntensity` avec cette valeur dès qu'une
 * matière n'a pas son propre `envMap` (voir `WebGLRenderer`), donc tous les
 * réglages par matière de ce fichier étaient ignorés et toute la voiture
 * reflétait le ciel à 30 %. On attache donc la carte du ciel à chaque matière
 * (`dressMaterial`) pour retrouver la main.
 */
const GLASS_MATERIAL = /glass|window|vitre|pare-?brise|windshield/i;
const GLOSS_MATERIAL = /chrome|metal|m[eé]tal|rim|jante|exhaust|silver|alu/i;
const TYRE_MATERIAL = /tyre|tire|rubber|pneu|tread|gum/i;
/**
 * Peinture : métallisée, vernie, et c'est la couleur qui teinte le reflet.
 *
 * Mesuré à l'écran sur la Supra, même scène, même soleil : une base non
 * métallique (metalness 0,03) avec le ciel à 1,0 sort pêche — l'éclairage
 * indirect *diffus* du ciel s'ajoute à la teinte et AgX désature ce qui est
 * trop clair. Une base métallisée n'a presque plus de diffus : le ciel s'y
 * réfléchit mais *teinté par la couleur de la voiture*, donc le reflet est
 * orange au lieu d'être blanc. À 0,65 la carrosserie redevient d'un orange
 * profond avec une virgule de soleil et un dégradé de ciel sur l'aile.
 *
 * Le vernis (clearcoat 1,0, rugosité 0,035) est la seconde couche : c'est lui
 * qui donne le côté « mouillé » sur les arêtes, et il reste fin pour ne pas
 * rajouter un voile blanc par-dessus la teinte.
 */
const PAINT_CLEARCOAT = 1;
const PAINT_CLEARCOAT_ROUGHNESS = 0.035;
const PAINT_ROUGHNESS = 0.27;
const PAINT_METALNESS = 0.65;
/** Spéculaire de la couche de base, sous le vernis. */
const PAINT_SPECULAR = 0.4;
/**
 * La livrée de la Supra F&F est un orange très jaune ; sous le soleil chaud et
 * l'AgX, il vire à la pêche. Une teinte légèrement plus rouge rend la
 * carrosserie orange sans toucher aux autres voitures.
 */
const SUPRA_PAINT_TINT = new THREE.Color(0xffd8b8);
const WHITE_PAINT = new THREE.Color(0xffffff);

/** Famille de reflet d'une matière, d'après le nom de son nœud. */
function reflectionFamily(name: string): ReflectionFamily {
  if (TYRE_MATERIAL.test(name)) return 'tyre';
  if (GLASS_MATERIAL.test(name)) return 'glass';
  if (GLOSS_MATERIAL.test(name)) return 'metal';
  return 'matte';
}

/**
 * Attache la carte du ciel à une matière, avec l'intensité de sa famille.
 *
 * Sans `envMap` propre, le rendu impose `scene.environmentIntensity` et la
 * matière ne peut plus dire qu'elle réfléchit plus (jante) ou moins (pneu) que
 * le reste de la scène. L'intensité vient de `reflections.ts`, qui la fait
 * suivre le preset du ciel.
 */
function dressMaterial(material: THREE.Material, sky: SkyLighting | null): THREE.Material {
  if (!sky || !(material instanceof THREE.MeshStandardMaterial)) return material;
  material.envMap = sky.texture;
  material.envMapIntensity = reflectionIntensity(
    reflectionFamily(material.name ?? ''),
    sky.intensity,
  );
  return material;
}

/**
 * Convertit une peinture en matériau physique verni. Les autres matières
 * (pneus, jantes, verre) sont rendues telles quelles : un clearcoat sur un pneu
 * le rend huileux.
 */
function glossPaint(material: THREE.Material, sky: SkyLighting | null = null): THREE.Material {
  if (!(material instanceof THREE.MeshStandardMaterial)) return material;
  if (material.transparent || !PAINT_MATERIAL.test(material.name ?? '')) return material;
  // On recopie champ par champ, pas `copy()` : `MeshPhysicalMaterial.copy()`
  // attend une *physique* en source et lit `source.clearcoatNormalScale`, que
  // toute `MeshStandardMaterial` n'a pas — la peinture de la voiture par défaut
  // plantait là et le jeu retombait sur la voiture de secours.
  const paint = new THREE.MeshPhysicalMaterial({
    name: material.name,
    color: (material.color ? material.color.clone() : WHITE_PAINT.clone()).multiply(
      /supra/i.test(material.name ?? '') ? SUPRA_PAINT_TINT : WHITE_PAINT,
    ),
    map: material.map ?? null,
    normalMap: material.normalMap ?? null,
    normalScale: material.normalScale ? material.normalScale.clone() : new THREE.Vector2(1, 1),
    aoMap: material.aoMap ?? null,
    aoMapIntensity: material.aoMapIntensity ?? 1,
    roughnessMap: material.roughnessMap ?? null,
    roughness: PAINT_ROUGHNESS,
    // La carte de métal du GLB rendait le vernis réfléchissant : sur une
    // carrosserie peinte elle n'a pas de sens, on garde une teinte saturée.
    metalnessMap: null,
    // Forcée, pas bornée : la peinture de la Supra est déclarée à 0,05 de métal
    // dans le GLB, et une base non métallique est justement celle qui se lave.
    metalness: PAINT_METALNESS,
    emissive: material.emissive ? material.emissive.clone() : new THREE.Color(0x000000),
    emissiveMap: material.emissiveMap ?? null,
    emissiveIntensity: material.emissiveIntensity ?? 1,
    alphaMap: material.alphaMap ?? null,
    side: material.side,
    transparent: material.transparent,
    opacity: material.opacity,
    alphaTest: material.alphaTest,
    depthWrite: material.depthWrite,
    clearcoat: PAINT_CLEARCOAT,
    clearcoatRoughness: PAINT_CLEARCOAT_ROUGHNESS,
    // `envMap` sur la matière : le rendu ne réécrit plus l'intensité.
    envMap: sky?.texture ?? null,
    envMapIntensity: sky ? reflectionIntensity('paint', sky.intensity) : 1,
  });
  // La couche de base reste diélectrique et discrète : le miroitement de la
  // peinture vient du vernis au-dessus, pas d'un second miroir qui blanchirait
  // la couleur sous le plein soleil.
  if (material instanceof THREE.MeshPhysicalMaterial) {
    paint.specularIntensity = Math.min(material.specularIntensity, PAINT_SPECULAR);
    paint.specularColor.copy(material.specularColor);
    paint.ior = material.ior;
  }
  return paint;
}

/**
 * Déquantifie une géométrie avant toute transformation.
 *
 * Les GLB compressés (`EXT_meshopt_compression` + `KHR_mesh_quantization`)
 * rangent les positions en entiers 16 bits *normalisés* : le GPU divise par
 * 32767 à l'affichage, mais `BufferAttribute.getX()` rend l'entier brut. Une
 * matrice appliquée là-dessus donne des sommets à ±32767 que le tableau
 * d'origine ne peut pas recevoir — la voiture explose en morceaux éparpillés.
 * On convertit donc chaque attribut normalisé en flottants, une fois, avant
 * de cuire la moindre transformée.
 */
function dequantizeGeometry(geometry: THREE.BufferGeometry): void {
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    const source = attribute as THREE.BufferAttribute;
    if (!source.normalized) continue;
    const array = source.array as ArrayLike<number>;
    const scale = 1 / normalizedDenominator(array as never);
    const out = new Float32Array(source.count * source.itemSize);
    for (let i = 0; i < out.length; i++) out[i] = array[i] * scale;
    geometry.setAttribute(name, new THREE.BufferAttribute(out, source.itemSize, false));
  }
}

/** Le diviseur qu'un GPU applique à un attribut normalisé. */
function normalizedDenominator(array: ArrayLike<number>): number {
  switch (Object.prototype.toString.call(array)) {
    case '[object Int8Array]':
      return 127;
    case '[object Uint8Array]':
    case '[object Uint8ClampedArray]':
      return 255;
    case '[object Int16Array]':
      return 32767;
    case '[object Uint16Array]':
      return 65535;
    case '[object Int32Array]':
      return 2147483647;
    case '[object Uint32Array]':
      return 4294967295;
    default:
      return 1;
  }
}

/** Positions et indices d'une géométrie, pour le regroupement des moyeux. */
function geometryPart(geometry: THREE.BufferGeometry): {
  positions: ArrayLike<number>;
  indices: ArrayLike<number>;
} {
  const position = geometry.attributes.position as THREE.BufferAttribute;
  if (geometry.index) return { positions: position.array, indices: geometry.index.array };
  const indices = new Uint32Array(position.count);
  for (let i = 0; i < position.count; i++) indices[i] = i;
  return { positions: position.array, indices };
}

/** Extrait un sous-ensemble de triangles en gardant position, normale et UV. */
function subGeometry(source: THREE.BufferGeometry, vertices: number[]): THREE.BufferGeometry {
  const position = source.attributes.position as THREE.BufferAttribute;
  const normal = source.attributes.normal as THREE.BufferAttribute | undefined;
  const uv = source.attributes.uv as THREE.BufferAttribute | undefined;
  const part = new THREE.BufferGeometry();
  const positions = new Float32Array(vertices.length * 3);
  const normals = normal ? new Float32Array(vertices.length * 3) : null;
  const uvs = uv ? new Float32Array(vertices.length * 2) : null;
  vertices.forEach((vertex, index) => {
    positions[index * 3] = position.getX(vertex);
    positions[index * 3 + 1] = position.getY(vertex);
    positions[index * 3 + 2] = position.getZ(vertex);
    if (normal && normals) {
      normals[index * 3] = normal.getX(vertex);
      normals[index * 3 + 1] = normal.getY(vertex);
      normals[index * 3 + 2] = normal.getZ(vertex);
    }
    if (uv && uvs) {
      uvs[index * 2] = uv.getX(vertex);
      uvs[index * 2 + 1] = uv.getY(vertex);
    }
  });
  part.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  if (normals) part.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  if (uvs) part.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  part.computeBoundingBox();
  return part;
}

/**
 * Distance du sommet le plus éloigné d'un moyeu, dans le plan de la roue.
 *
 * La boîte englobante d'un pneu est un carré autour d'un cercle : ses coins
 * mesurent √2 fois le rayon. Une jante passait donc pour une pièce 41 % trop
 * grande, était refusée, et restait collée à la carrosserie — les pneus
 * tournaient, les jantes non. La mesure se fait sur les vrais sommets.
 */
function radialExtent(geometry: THREE.BufferGeometry, hub: THREE.Vector3): number {
  const position = geometry.attributes.position as THREE.BufferAttribute;
  let farthest = 0;
  for (let i = 0; i < position.count; i++) {
    const radius = Math.hypot(position.getY(i) - hub.y, position.getZ(i) - hub.z);
    if (radius > farthest) farthest = radius;
  }
  return farthest;
}

/**
 * Découpe des roues dans des maillages qui ne les nomment pas.
 *
 * Le kart livre six objets muets, dont aucun ne s'appelle « roue » et dont
 * chacun traverse la voiture. On ne peut donc pas les prendre en bloc : on
 * garde les triangles qui tiennent **entiers** dans le cylindre d'un moyeu
 * (largeur et rayon), et tout le reste retourne à la carrosserie. Sans ce
 * test, le découpage vidait la caisse.
 */
function carveWheels(
  meshes: THREE.Mesh[],
  geometries: Map<THREE.Mesh, THREE.BufferGeometry>,
  picks: WheelPick[],
): {
  body: { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[] }[];
  wheels: {
    geometry: THREE.BufferGeometry;
    material: THREE.Material | THREE.Material[];
    corner: number;
  }[];
} | null {
  const body: { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[] }[] = [];
  const wheels: {
    geometry: THREE.BufferGeometry;
    material: THREE.Material | THREE.Material[];
    corner: number;
  }[] = [];
  for (const mesh of meshes) {
    const source = geometries.get(mesh)!;
    const position = source.attributes.position as THREE.BufferAttribute;
    const index = source.index;
    const count = index ? index.count : position.count;
    const rest: number[] = [];
    const buckets: number[][] = [[], [], [], []];
    for (let i = 0; i < count; i += 3) {
      const a = index ? index.getX(i) : i;
      const b = index ? index.getX(i + 1) : i + 1;
      const c = index ? index.getX(i + 2) : i + 2;
      let corner = -1;
      for (let k = 0; k < picks.length; k++) {
        const pick = picks[k];
        const halfWidth = (pick.halfWidth ?? pick.radius * 0.6) * 1.15;
        let inside = true;
        for (const vertex of [a, b, c]) {
          if (Math.abs(position.getX(vertex) - pick.hub[0]) > halfWidth) {
            inside = false;
            break;
          }
          const dy = position.getY(vertex) - pick.hub[1];
          const dz = position.getZ(vertex) - pick.hub[2];
          if (Math.hypot(dy, dz) > pick.radius * 1.1) {
            inside = false;
            break;
          }
        }
        if (inside) {
          corner = k;
          break;
        }
      }
      if (corner < 0) rest.push(a, b, c);
      else buckets[corner].push(a, b, c);
    }
    if (rest.length > 0) body.push({ geometry: subGeometry(source, rest), material: mesh.material });
    for (let k = 0; k < picks.length; k++) {
      // Un maillage ne contient pas forcément les quatre roues (le siège n'en
      // a aucune) : on émet les morceaux non vides et on contrôle à la fin.
      if (buckets[k].length === 0) continue;
      wheels.push({
        geometry: subGeometry(source, buckets[k]),
        material: mesh.material,
        corner: picks[k].corner,
      });
    }
  }
  // Chaque coin doit avoir reçu de la matière : sinon le découpage a raté une
  // roue, et mieux vaut des roues procédurales qu'une voiture à trois pattes.
  if (new Set(wheels.map((piece) => piece.corner)).size !== picks.length) return null;
  return { body, wheels };
}

function meshList(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh && mesh.visible) out.push(mesh);
  });
  return out;
}

/**
 * Masque la dalle plate que certains packs posent sous la voiture.
 *
 * La Supra embarque un plan « under lighting » large comme la caisse et posé à
 * sa cote la plus basse : en jeu il se lit comme un socle noir sous les roues.
 * Le showroom masquait déjà cette dalle ; en course elle restait visible. Même
 * règle ici : une surface plate, plus large que la voiture sur les deux axes
 * et collée à son point bas.
 */
function hideGroundSlabs(root: THREE.Object3D): void {
  const whole = new THREE.Box3().setFromObject(root);
  if (whole.isEmpty()) return;
  const wholeSize = whole.getSize(new THREE.Vector3());
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const box = new THREE.Box3().setFromObject(mesh);
    const size = box.getSize(new THREE.Vector3());
    if (size.y >= Math.max(size.x, size.z) * 0.02) return;
    if (size.x <= wholeSize.x * 0.8 || size.z <= wholeSize.z * 0.8) return;
    if (box.min.y >= whole.min.y + wholeSize.y * 0.05) return;
    mesh.visible = false;
  });
}

function bounds(geometries: THREE.BufferGeometry[]): THREE.Box3 {
  const box = new THREE.Box3();
  for (const geometry of geometries) {
    geometry.computeBoundingBox();
    if (geometry.boundingBox) box.union(geometry.boundingBox);
  }
  return box;
}

/**
 * Découpe un maillage qui contient les quatre roues en quatre morceaux.
 *
 * La F1 de McLaren livre ses jantes, ses pneus et ses flancs en un maillage
 * par matière : chaque maillage couvre les quatre coins. La détection ne peut
 * pas voir quatre roues dans une boîte de cinq mètres de long, et le rendu ne
 * peut pas faire tourner une pièce qui contient les quatre. On répartit donc
 * les triangles par quadrant autour du centre de la voiture.
 *
 * Les géométries sont déjà cuites en repère voiture quand cette fonction
 * tourne : le quadrant se lit directement en x/z.
 */
function splitWheelMesh(
  geometry: THREE.BufferGeometry,
  centreX: number,
  centreZ: number,
): THREE.BufferGeometry[] {
  const position = geometry.attributes.position as THREE.BufferAttribute;
  const normal = geometry.attributes.normal as THREE.BufferAttribute | undefined;
  const uv = geometry.attributes.uv as THREE.BufferAttribute | undefined;
  const index = geometry.index;
  const count = index ? index.count : position.count;
  const groups: number[][] = [[], [], [], []];
  for (let i = 0; i < count; i += 3) {
    const a = index ? index.getX(i) : i;
    const b = index ? index.getX(i + 1) : i + 1;
    const c = index ? index.getX(i + 2) : i + 2;
    const x = (position.getX(a) + position.getX(b) + position.getX(c)) / 3;
    const z = (position.getZ(a) + position.getZ(b) + position.getZ(c)) / 3;
    const corner = (x >= centreX ? 1 : 0) + (z >= centreZ ? 2 : 0);
    groups[corner].push(a, b, c);
  }
  const parts: THREE.BufferGeometry[] = [];
  for (const group of groups) {
    if (group.length === 0) continue;
    const out = new THREE.BufferGeometry();
    const positions = new Float32Array(group.length * 3);
    const normals = normal ? new Float32Array(group.length * 3) : null;
    const uvs = uv ? new Float32Array(group.length * 2) : null;
    group.forEach((vertex, k) => {
      positions[k * 3] = position.getX(vertex);
      positions[k * 3 + 1] = position.getY(vertex);
      positions[k * 3 + 2] = position.getZ(vertex);
      if (normal && normals) {
        normals[k * 3] = normal.getX(vertex);
        normals[k * 3 + 1] = normal.getY(vertex);
        normals[k * 3 + 2] = normal.getZ(vertex);
      }
      if (uv && uvs) {
        uvs[k * 2] = uv.getX(vertex);
        uvs[k * 2 + 1] = uv.getY(vertex);
      }
    });
    out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    if (normals) out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    if (uvs) out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    out.computeBoundingBox();
    parts.push(out);
  }
  return parts;
}

/**
 * Repli pour les modèles dont les roues ne peuvent pas être extraites.
 *
 * La Hoonicorn est riggée (peau liée à un squelette) : ses maillages sont en
 * pose de repos et traversent toute la voiture. Le kart, lui, sort d'un export
 * normalisé dans une boîte de 2×2×2. Dans les deux cas il n'y a aucun moyeu
 * mesurable. On garde la carrosserie du modèle — mise à l'échelle de la fiche,
 * posée sur le sol — et on perce les quatre passages de roue pour y monter des
 * roues procédurales : elles tournent, braquent et ont le bon rayon physique.
 */
function buildFallbackCar(
  spec: VehicleSpec,
  meshes: THREE.Mesh[],
  geometries: Map<THREE.Mesh, THREE.BufferGeometry>,
  body: THREE.Box3,
  /** Abscisse des essieux dans le repère du modèle : le milieu des deux est
   *  ramené à l'origine, comme le fait le découpage, sinon les roues
   *  procédurales tombent à côté des passages de roue. */
  axleZ: number | null = null,
  /** Moyeux mesurés sur le modèle (kart) : positions, rayon et voie réels. */
  picks: WheelPick[] | null = null,
  /** Pose explicite des roues (kart), prioritaire sur la mesure. */
  wheelPose: WheelPose[] | null = null,
  /** Décalage vertical de la caisse seule, en mètres (voir CarDef.bodyLift). */
  bodyLift = 0,
  /** Ciel de la scène : sa carte et l'intensité à laquelle elle est envoyée. */
  sky: SkyLighting | null = null,
): CarVisual {
  // Où poser les roues (pose explicite, mesure, puis fiche) et de combien
  // translater la carrosserie pour que ses passages tombent sur les moyeux.
  const layout = wheelLayout({
    spec,
    body: {
      min: [body.min.x, body.min.y, body.min.z],
      max: [body.max.x, body.max.y, body.max.z],
    },
    axleZ,
    picks,
    pose: wheelPose,
  });
  const { scale, width, carveHalf, radius } = layout;
  const hubRadius = layout.carveRadius;
  const hubs = layout.hubs.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const offset = new THREE.Vector3(layout.offset[0], layout.offset[1], layout.offset[2]);

  const group = new THREE.Group();
  group.name = 'car';
  let paintMaterial: THREE.MeshStandardMaterial | null = null;

  let carvedTriangles = 0;
  for (const mesh of meshes) {
    const source = geometries.get(mesh)!;
    const position = source.attributes.position as THREE.BufferAttribute;
    const normal = source.attributes.normal as THREE.BufferAttribute | undefined;
    const uv = source.attributes.uv as THREE.BufferAttribute | undefined;
    const index = source.index;
    const count = index ? index.count : position.count;
    const kept: number[] = [];
    for (let i = 0; i < count; i += 3) {
      const a = index ? index.getX(i) : i;
      const b = index ? index.getX(i + 1) : i + 1;
      const c = index ? index.getX(i + 2) : i + 2;
      const x = position.getX(a) * scale + offset.x;
      const y = position.getY(a) * scale + offset.y;
      const z = position.getZ(a) * scale + offset.z;
      let inside = false;
      for (const hub of hubs) {
        if (Math.abs(x - hub.x) > carveHalf) continue;
        if (Math.hypot(y - hub.y, z - hub.z) < hubRadius * 1.18) inside = true;
        if (inside) break;
      }
      if (!inside) kept.push(a, b, c);
      else carvedTriangles++;
    }
    if (kept.length === 0) continue;
    const part = new THREE.BufferGeometry();
    const positions = new Float32Array(kept.length * 3);
    const normals = normal ? new Float32Array(kept.length * 3) : null;
    const uvs = uv ? new Float32Array(kept.length * 2) : null;
    kept.forEach((vertex, k) => {
      positions[k * 3] = position.getX(vertex) * scale + offset.x;
      // La caisse seule peut être relevée : la découpe des passages de roue,
      // elle, reste faite sur la cote d'origine, donc les roues ne changent pas.
      positions[k * 3 + 1] = position.getY(vertex) * scale + offset.y + bodyLift;
      positions[k * 3 + 2] = position.getZ(vertex) * scale + offset.z;
      if (normal && normals) {
        normals[k * 3] = normal.getX(vertex);
        normals[k * 3 + 1] = normal.getY(vertex);
        normals[k * 3 + 2] = normal.getZ(vertex);
      }
      if (uv && uvs) {
        uvs[k * 2] = uv.getX(vertex);
        uvs[k * 2 + 1] = uv.getY(vertex);
      }
    });
    part.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    if (normals) part.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    if (uvs) part.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    part.computeVertexNormals();
    const sourceMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const materials = sourceMaterials.map((material) => dressMaterial(material, sky));
    const glossed = materials.map((entry) => glossPaint(entry, sky));
    const bodyMesh = new THREE.Mesh(part, Array.isArray(mesh.material) ? glossed : glossed[0]);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    group.add(bodyMesh);
    const candidate = materials.find((entry) => /body|paint|colou?r/i.test(entry.name ?? ''));
    if (!paintMaterial && candidate instanceof THREE.MeshStandardMaterial) paintMaterial = candidate;
  }

  // Le plancher, mesuré sur les maillages de caisse déjà posés (les roues ne
  // sont pas encore ajoutées). La bande basse donne l'empreinte : les ailes,
  // le siège ou le volant ne doivent pas élargir la plaque.
  let bodyFloor: CarVisual['bodyFloor'];
  {
    const low = new THREE.Box3();
    for (const child of group.children) {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry.attributes.position) continue;
      low.expandByObject(mesh);
    }
    if (!low.isEmpty()) {
      // Deux bandes, parce qu'elles ne mesurent pas la même chose : la largeur
      // est celle du **plancher** (1 cm au-dessus du point bas), la longueur
      // celle de la carrosserie basse (2 cm). Prendre la largeur à 2 cm donnait
      // 1,24 m — la largeur des pods, qui débordent de 11 cm au-delà des roues :
      // un trottoir sous un pod soulevait alors une caisse que ses roues
      // n'avaient jamais touché, et le roulis+levée se renvoyait la balle
      // jusqu'à 0,6 m de haut.
      const pan = new THREE.Box3();
      const skirt = new THREE.Box3();
      const point = new THREE.Vector3();
      for (const child of group.children) {
        const mesh = child as THREE.Mesh;
        const attribute = mesh.isMesh ? mesh.geometry.attributes.position : undefined;
        if (!attribute) continue;
        for (let i = 0; i < attribute.count; i++) {
          point.fromBufferAttribute(attribute, i);
          if (point.y < low.min.y + 0.01) pan.expandByPoint(point);
          if (point.y < low.min.y + 0.02) skirt.expandByPoint(point);
        }
      }
      bodyFloor = {
        y: low.min.y,
        halfX: Math.max(Math.abs(pan.min.x), Math.abs(pan.max.x)),
        zMin: skirt.min.z,
        zMax: skirt.max.z,
      };
    }
  }

  if (carvedTriangles < 200) {
    console.warn(`fallback: aucune roue dessinée n'a pu être retirée (${carvedTriangles} triangles)`);
  }
  const tyre = dressMaterial(
    new THREE.MeshStandardMaterial({ name: 'tyre', color: 0x141517, roughness: 0.9, metalness: 0.02 }),
    sky,
  );
  // Jantes dorées : c'est la seule voiture qui passe par ce repli, et ses
  // jantes d'origine sont jaunes. Des disques gris faisaient accessoire.
  const rim = dressMaterial(
    new THREE.MeshStandardMaterial({ name: 'rim', color: 0xd0a52a, roughness: 0.28, metalness: 0.82 }),
    sky,
  );
  const wheelGroups: THREE.Group[] = [];
  for (const hub of hubs) {
    const wheel = new THREE.Group();
    wheel.rotation.order = 'YXZ';
    wheel.position.copy(hub);
    // Un cylindre lisse tourne sans que rien ne le montre : à la poursuite, on
    // ne voyait pas les roues tourner. Des crampons saillants sur la bande de
    // roulement et six rayons dorés sur la face donnent le repère visuel. Tout
    // est fusionné en deux maillages par roue, pas vingt-deux.
    const tread: THREE.BufferGeometry[] = [];
    // La bande est rentrée sous les crampons : le rayon de roulement reste
    // `radius`, sinon les crampons creusaient la route de onze millimètres.
    const band = new THREE.CylinderGeometry(radius * 0.95, radius * 0.95, width, 20);
    band.rotateZ(Math.PI / 2);
    tread.push(band);
    for (let i = 0; i < 10; i++) {
      const angle = (i / 10) * Math.PI * 2;
      const block = new THREE.BoxGeometry(width * 0.9, radius * 0.14, radius * 0.22);
      block.rotateX(angle);
      block.translate(0, Math.cos(angle) * radius * 0.93, Math.sin(angle) * radius * 0.93);
      tread.push(block);
    }
    const tyreMesh = new THREE.Mesh(mergeGeometries(tread), tyre);
    tyreMesh.castShadow = true;
    wheel.add(tyreMesh);
    const spokes: THREE.BufferGeometry[] = [];
    const cap = new THREE.CylinderGeometry(radius * 0.22, radius * 0.22, width * 1.06, 12);
    cap.rotateZ(Math.PI / 2);
    spokes.push(cap);
    for (let i = 0; i < 3; i++) {
      const angle = (i / 3) * Math.PI;
      const bar = new THREE.BoxGeometry(width * 1.04, radius * 1.5, radius * 0.16);
      bar.rotateX(angle);
      spokes.push(bar);
    }
    const rimMesh = new THREE.Mesh(mergeGeometries(spokes), rim);
    rimMesh.castShadow = true;
    wheel.add(rimMesh);
    group.add(wheel);
    wheelGroups.push(wheel);
  }

  const lamps = addRearLamps(group, { mode: 'plates' }, wheelGroups);
  const brakeLights = lamps.brakeLights;
  const reverseLight = lamps.reverseLight;

  return {
    group,
    wheels: wheelGroups,
    mounts: wheelGroups.map((wheel) => ({ x: wheel.position.x, z: wheel.position.z })),
    brakeLights,
    reverseLight,
    bodyFloor,
    setPaint: (color: number) => {
      paintMaterial?.color.setHex(color);
    },
    setWheelRadius: (next: number) => {
      const factor = next / radius;
      for (const wheel of wheelGroups) wheel.scale.setScalar(factor);
    },
    dispose: () => {
      group.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
      });
    },
  };
}

/**
 * Commande la voiture choisie avant le « Prêt ». Un modèle de série pèse une
 * dizaine de mégaoctets : le télécharger après le monde rajoutait son temps de
 * réseau au chargement de la carte, alors qu'il peut arriver en parallèle.
 */
export function prefetchCarModel(def: CarDef): void {
  // Priorité haute : sans la voiture, rien ne démarre.
  prefetchGlb(`${MODEL_ROOT}${def.model}`, 'high');
}

export async function loadCarVisual(
  def: CarDef,
  spec: VehicleSpec,
  /** Ciel de la scène : sa carte et l'intensité à laquelle elle est envoyée. */
  sky: SkyLighting | null = null,
): Promise<CarVisual> {
  const gltf = await loadGlb(loader, `${MODEL_ROOT}${def.model}`, 'high');
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  // La dalle plate sous la caisse se retire avant de mesurer quoi que ce soit :
  // elle élargirait le plancher et la boîte de la carrosserie.
  hideGroundSlabs(root);
  // Models are authored nose-first in their own direction; the game drives
  // toward -Z, and the wheel mounts are placed from that.
  const yaw = new THREE.Matrix4().makeRotationY(def.yaw);

  // --- Which mesh is a wheel, and where its hub is -----------------------
  const meshes = meshList(root);
  const geometries = new Map<THREE.Mesh, THREE.BufferGeometry>();
  for (const mesh of meshes) {
    // Cloning keeps models that share a geometry from fighting over the bake.
    const geometry = mesh.geometry.clone();
    dequantizeGeometry(geometry);
    geometry.applyMatrix4(mesh.matrixWorld);
    geometry.applyMatrix4(yaw);
    geometries.set(mesh, geometry);
  }

  const boxOf = (geometry: THREE.BufferGeometry): Box3Data => {
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    return { min: [box.min.x, box.min.y, box.min.z], max: [box.max.x, box.max.y, box.max.z] };
  };
  const box3Of = (mesh: THREE.Mesh): THREE.Box3 => {
    const data = boxOf(geometries.get(mesh)!);
    return new THREE.Box3(
      new THREE.Vector3(data.min[0], data.min[1], data.min[2]),
      new THREE.Vector3(data.max[0], data.max[1], data.max[2]),
    );
  };
  /** Nom du nœud, de ses parents et de ses matériaux, là où se cache « wheel ». */
  const labelOf = (mesh: THREE.Mesh): string => {
    const parts: string[] = [];
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) if (material?.name) parts.push(material.name);
    let node: THREE.Object3D | null = mesh;
    while (node && node !== root) {
      if (node.name) parts.push(node.name);
      node = node.parent;
    }
    return parts.join(' ');
  };

  const labels = new Map<THREE.Mesh, string>();
  for (const mesh of meshes) labels.set(mesh, labelOf(mesh));

  // Les modèles dont les quatre roues partagent un maillage par matière : on
  // les découpe avant de mesurer quoi que ce soit, sinon la boîte englobante
  // d'une « roue » fait la longueur de la voiture et la détection échoue.
  const whole = bounds([...geometries.values()]);
  const wholeSize = whole.getSize(new THREE.Vector3());
  const wholeCentre = whole.getCenter(new THREE.Vector3());
  for (const mesh of [...meshes]) {
    if (!/wheel|tyre|tire|tread|\brim/i.test(labels.get(mesh)!)) continue;
    const geometry = geometries.get(mesh)!;
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    // Une roue seule tient dans un coin ; un maillage qui **traverse le centre**
    // de la voiture en contient au moins deux (les packs fusionnent souvent les
    // deux roues d'un même côté). C'est ce croisement qui décide, pas la taille
    // du maillage : sur la CR-Z, deux pneus ne font que la moitié de la
    // longueur et passaient sous l'ancien seuil.
    const marginX = wholeSize.x * 0.05;
    const marginZ = wholeSize.z * 0.05;
    const crossesX = box.min.x < wholeCentre.x - marginX && box.max.x > wholeCentre.x + marginX;
    const crossesZ = box.min.z < wholeCentre.z - marginZ && box.max.z > wholeCentre.z + marginZ;
    if (!crossesX && !crossesZ) continue;
    const parts = splitWheelMesh(geometry, wholeCentre.x, wholeCentre.z);
    if (parts.length < 2) continue;
    meshes.splice(meshes.indexOf(mesh), 1);
    geometries.delete(mesh);
    for (const part of parts) {
      const piece = new THREE.Mesh(part, mesh.material);
      meshes.push(piece);
      geometries.set(piece, part);
      labels.set(piece, labels.get(mesh) ?? 'wheel');
    }
  }

  const body = bounds([...geometries.values()]);
  const bodyCentre = body.getCenter(new THREE.Vector3());
  const modelLength = Math.max(body.max.x - body.min.x, body.max.z - body.min.z);
  const owner = new Map<THREE.Mesh, number>();

  // Une pose explicite est **la** référence, pas un dernier recours : sur le
  // kart, la mesure par le sol gonfle le rayon (18,9 au lieu de 13,9) et le
  // découpage emportait des bouts de pare-chocs, qui tournaient ensuite avec
  // la jante. Les essieux du GLB sont connus ; on s'y tient. C'est le seul
  // appel qui lit `def.wheelPose` : la détection ne le voit jamais.
  if (def.wheelPose) {
    console.log(`${def.id}: pose de roues explicite — ${def.wheelPose.length} essieux du modèle`);
    return buildFallbackCar(
      spec,
      meshes,
      geometries,
      body,
      null,
      null,
      def.wheelPose,
      def.bodyLift ?? 0,
      sky,
    );
  }

  // Le volant, la roue de secours et les roues des portières vivent dans la
  // moitié haute du modèle ; les vraies roues touchent le sol.
  const isWheelPiece = (mesh: THREE.Mesh): boolean => {
    const label = labels.get(mesh)!;
    if (!NAMED_WHEEL_PARTS.test(label) || FIXED_WHEEL_PARTS.test(label)) return false;
    const centre = box3Of(mesh).getCenter(new THREE.Vector3());
    // Une roue est basse **et** dans un coin : le volant, le pneu de secours et
    // les pièces centrales d'un modèle ne doivent pas tirer un moyeu au milieu
    // de la caisse.
    if (centre.y > bodyCentre.y) return false;
    // Un morceau central (pneu de secours, pièce de cockpit) ne doit pas
    // entrer dans le coin où il se trouve : il décalerait le moyeu. Une roue
    // est décalée sur *les deux* axes par rapport au centre de la caisse.
    if (Math.abs(centre.x - bodyCentre.x) < (body.max.x - body.min.x) * 0.15) return false;
    return Math.abs(centre.z - bodyCentre.z) > modelLength * 0.15;
  };

  // 0 FL, 1 FR, 2 RL, 3 RR — quartiers mesurés depuis le centre de la caisse,
  // car plusieurs modèles sont authorés décalés par rapport à l'origine.
  const cornerOf = (mesh: THREE.Mesh): number => {
    const centre = box3Of(mesh).getCenter(new THREE.Vector3());
    return (centre.x >= bodyCentre.x ? 1 : 0) + (centre.z >= bodyCentre.z ? 2 : 0);
  };

  const corners: THREE.Mesh[][] = [[], [], [], []];
  for (const mesh of meshes) if (isWheelPiece(mesh)) corners[cornerOf(mesh)].push(mesh);

  let hubs: THREE.Vector3[] = [];
  let radii: number[] = [];
  let halfWidths: number[] = [];

  const cornerBoxes = (): THREE.Box3[] =>
    corners.map((list) => bounds(list.map((mesh) => geometries.get(mesh)!)));

  if (corners.every((list) => list.length > 0)) {
    const boxes = cornerBoxes();
    hubs = boxes.map((box) => box.getCenter(new THREE.Vector3()));
    radii = boxes.map((box) => (box.max.y - box.min.y) / 2);
    halfWidths = boxes.map((box) => (box.max.x - box.min.x) / 2);
  }

  const plausible =
    radii.length === 4 &&
    radii.every(
      (radius) =>
        radius > modelLength * WHEEL_RADIUS_MIN_RATIO &&
        radius < modelLength * WHEEL_RADIUS_MAX_RATIO,
    );

  if (!plausible) {
    // Rien ne s'appelle « wheel » dans ce fichier : on retombe sur la forme des
    // pièces (`wheels.ts`), qui mesure des moyeux symétriques.
    corners.forEach((list) => list.splice(0));
    const bodyData: Box3Data = {
      min: [body.min.x, body.min.y, body.min.z],
      max: [body.max.x, body.max.y, body.max.z],
    };
    const candidates: WheelCandidate[] = meshes.map((mesh) => ({
      name: labels.get(mesh)!,
      box: boxOf(geometries.get(mesh)!),
    }));
    let detected = pickWheels(candidates, bodyData);
    let carvedWheels = false;
    /** Milieu des essieux mesurés, en unités du modèle, pour le repli. */
    let measuredAxleZ: number | null = null;
    /** Les quatre moyeux mesurés : le repli doit poser ses roues dessus. */
    let measuredPicks: WheelPick[] | null = null;
    if (!detected) {
      // Modèles qui livrent leurs quatre roues dans un maillage par matière :
      // la boîte d'une telle pièce fait la taille de la voiture. On regroupe
      // alors les sommets bas en quatre moyeux, puis on répartit les triangles
      // de **ces pièces-là** — jamais ceux de la carrosserie, qui resterait
      // éclatée.
      // Un fichier sans le moindre nom de roue (le kart) : toutes les pièces
      // un peu grandes sont candidates. Sinon on ne touche qu'aux pièces qui
      // s'appellent « wheel », comme avant.
      const namedParts = meshes.some((mesh) => NAMED_WHEEL_PARTS.test(labels.get(mesh)!));
      const merged = meshes.filter((mesh) => {
        const label = labels.get(mesh)!;
        if (FIXED_WHEEL_PARTS.test(label)) return false;
        if (namedParts && !NAMED_WHEEL_PARTS.test(label)) return false;
        const box = box3Of(mesh);
        const span = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
        return span > modelLength * 0.15;
      });
      const parts = merged.map((mesh) => geometryPart(geometries.get(mesh)!));
      const clusters =
        parts.length > 0
          ? namedParts
            ? clusterWheels(parts, bodyData)
            : // Aucun nom de roue : seul le sol dit où elles sont.
              contactHubs(parts, bodyData)
          : null;
      if (!clusters) {
        // Le kart a un nom qui sent la roue sur une pièce qui traverse toute
        // la voiture : le regroupement par noms échoue et le filtre ne garde
        // qu'une pièce. Le sol, lui, dit exactement où sont les quatre pneus.
        // On mesure donc sur **toutes** les pièces, mais seulement pour le
        // repli : on ne découpe pas la carrosserie du kart en morceaux.
        const allParts = meshes
          .filter((mesh) => !FIXED_WHEEL_PARTS.test(labels.get(mesh)!))
          .map((mesh) => geometryPart(geometries.get(mesh)!));
        const hull = allParts.length > 0 ? contactHubs(allParts, bodyData) : null;
        if (hull) {
          measuredPicks = hull;
          measuredAxleZ = (hull[0].hub[2] + hull[2].hub[2]) / 2;
        }
      }
      if (clusters) {
        measuredPicks = clusters;
        measuredAxleZ = (clusters[0].hub[2] + clusters[2].hub[2]) / 2;
      }
      const carved = clusters ? carveWheels(merged, geometries, clusters) : null;
      if (clusters && carved) {
        for (const mesh of merged) {
          meshes.splice(meshes.indexOf(mesh), 1);
          geometries.delete(mesh);
        }
        for (const piece of carved.body) {
          const mesh = new THREE.Mesh(piece.geometry, piece.material);
          meshes.push(mesh);
          geometries.set(mesh, piece.geometry);
          labels.set(mesh, 'body');
        }
        for (const piece of carved.wheels) {
          const mesh = new THREE.Mesh(piece.geometry, piece.material);
          meshes.push(mesh);
          geometries.set(mesh, piece.geometry);
          labels.set(mesh, 'wheel');
          owner.set(mesh, piece.corner);
        }
        detected = clusters;
        carvedWheels = true;
        console.log(
          `${def.id}: ${clusters.length} moyeux découpés dans ${merged.length} maillages ` +
            `(${carved.wheels.length} morceaux de roue)`,
        );
      }
    }
    if (!detected) {
      // Le kart est fait de six objets muets qui traversent tous la voiture :
      // aucun cylindre ne peut en isoler les roues sans emporter un bas de
      // caisse ou l'échappement, qui tournent alors avec la jante. On garde la
      // carrosserie entière et on monte des roues procédurales dans ses
      // passages — recadrées sur les essieux mesurés, comme le découpage.
      console.warn(
        `${def.id}: roues non extraites — roues procédurales montées sur la carrosserie ` +
          `(moyeux mesurés : ${measuredPicks?.length ?? 0}, axleZ ${measuredAxleZ})`,
      );
      return buildFallbackCar(
        spec,
        meshes,
        geometries,
        body,
        measuredAxleZ,
        measuredPicks,
        null,
        0,
        sky,
      );
    }
    hubs = detected.map((pick) => new THREE.Vector3(pick.hub[0], pick.hub[1], pick.hub[2]));
    radii = detected.map(() => detected[0].radius);
    halfWidths = detected.map(() => detected[0].radius * 0.5);
    // Chaque pièce rejoint le moyeu le plus proche, à condition de tenir dans
    // son pneu. Un découpage par cylindre a déjà posé les morceaux de roue.
    if (!carvedWheels) for (const mesh of meshes) {
      const box = box3Of(mesh);
      let best = -1;
      let bestDistance = Infinity;
      for (let index = 0; index < 4; index++) {
        const hub = hubs[index];
        const farthest = radialExtent(geometries.get(mesh)!, hub);
        if (farthest > radii[index] * WHEEL_CONTAINMENT) continue;
        const distance = farthest;
        if (Math.abs(box.max.x - hub.x) > halfWidths[index] * 1.3) continue;
        if (Math.abs(box.min.x - hub.x) > halfWidths[index] * 1.3) continue;
        if (distance < bestDistance) {
          bestDistance = distance;
          best = index;
        }
      }
      if (best >= 0) owner.set(mesh, best);
    }
    console.log(
      `${def.id}: roues mesurées à la forme — ` +
        detected.map((pick) => `coin ${pick.corner}`).join(', ') +
        `, rayon ${detected[0].radius.toFixed(3)}, ${owner.size} maillages`,
    );
  } else {
    // Les pièces reconnues rejoignent leur coin.
    for (let index = 0; index < 4; index++) {
      for (const mesh of corners[index]) owner.set(mesh, index);
    }

    // Puis les pièces muettes (jante, disque, écrou) qui tiennent **tout
    // entières** dans le cylindre d'une roue la suivent. Le test porte sur le
    // coin des boîtes le plus éloigné du moyeu : une aile ou un bas de caisse,
    // qui passent à côté du pneu, n'y entrent pas.
    for (const mesh of meshes) {
      if (owner.has(mesh) || FIXED_WHEEL_PARTS.test(labels.get(mesh)!)) continue;
      const box = box3Of(mesh);
      let best = -1;
      let bestDistance = Infinity;
      for (let index = 0; index < 4; index++) {
        const hub = hubs[index];
        if (Math.abs(box.max.x - hub.x) > halfWidths[index] * 1.25) continue;
        if (Math.abs(box.min.x - hub.x) > halfWidths[index] * 1.25) continue;
        const farthest = radialExtent(geometries.get(mesh)!, hub);
        if (farthest > radii[index] * WHEEL_CONTAINMENT) continue;
        const distance = farthest;
        if (distance < bestDistance) {
          bestDistance = distance;
          best = index;
        }
      }
      if (best >= 0) owner.set(mesh, best);
    }

    console.log(
      `${def.id}: roues détectées — ` +
        hubs
          .map((hub, index) => `coin ${index} moyeu ${hub.toArray().map((v) => v.toFixed(3)).join(',')}`)
          .join(' · ') +
        ` rayon ${radii[0].toFixed(3)}, ${owner.size} maillages`,
    );
  }

  if (owner.size === 0) throw new Error(`${def.id}: no wheel geometry`);

  const wheelBoxes = (): THREE.Box3[] => {
    const boxes: THREE.Box3[] = [];
    for (let i = 0; i < 4; i++) {
      const assigned = meshes.filter((mesh) => owner.get(mesh) === i);
      if (assigned.length === 0) throw new Error(`${def.id}: wheel ${i} is empty`);
      boxes.push(bounds(assigned.map((mesh) => geometries.get(mesh)!)));
    }
    return boxes;
  };

  // Le modèle peut être authoré à n'importe quelle échelle — le trueno arrive
  // en centimètres, la Ford GT en unités de 4 m. C'est donc le rapport à la
  // taille du modèle qui dit si la mesure a un sens, pas une valeur en mètres.
  const boxes = wheelBoxes();
  const wheelHubs = boxes.map((box) => box.getCenter(new THREE.Vector3()));
  // Les deux côtés mesurent l'empattement : leur moyenne résiste à un coin mal
  // découpé, là où la seule paire de gauche le suivrait.
  const measuredBase =
    (Math.abs(wheelHubs[0].z - wheelHubs[2].z) + Math.abs(wheelHubs[1].z - wheelHubs[3].z)) / 2;
  if (!(measuredBase > modelLength * 0.15)) {
    throw new Error(`${def.id}: wheelbase not found`);
  }
  const scale = spec.wheelbase / measuredBase;

  // Les moyeux sont mis à l'échelle à partir de leur position **mesurée avant**
  // le facteur : recomputer les boîtes après `geometry.scale()` donnait des
  // centres faux sur les modèles quantifiés (l'empattement s'effondrait à
  // zéro et les roues se retrouvaient au milieu de la caisse).
  const preHubs = wheelHubs.map((hub) => hub.clone());
  const preRadius = radii[0];
  for (const geometry of geometries.values()) geometry.scale(scale, scale, scale);
  for (let i = 0; i < 4; i++) wheelHubs[i] = preHubs[i].clone().multiplyScalar(scale);

  // --- Axe réel des roues -------------------------------------------------
  // La 911 de série arrive avec du carrossage dans la géométrie. Le groupe de
  // roue ne sait tourner qu'autour de l'axe X de la voiture ; si la roue est
  // inclinée dans son maillage, elle dandine et paraît tordue. On mesure l'axe
  // de chaque roue (plus petite dispersion des sommets), puis on tourne sa
  // géométrie autour du moyeu pour l'aligner sur X. Les autres modèles gardent
  // leur authoring : seul `def.straightenWheels` active la correction.
  const wheelAxes: (THREE.Vector3 | null)[] = [null, null, null, null];
  if (def.straightenWheels) {
    for (let i = 0; i < 4; i++) {
      const parts = meshes
        .filter((mesh) => owner.get(mesh) === i)
        .map((mesh) => geometryPart(geometries.get(mesh)!));
      const hub = wheelHubs[i];
      const axle = wheelAxle(parts, [hub.x, hub.y, hub.z]);
      wheelAxes[i] = new THREE.Vector3(axle[0], axle[1], axle[2]).normalize();
      const tilt = (Math.acos(Math.min(1, Math.abs(axle[0]))) * 180) / Math.PI;
      console.log(
        `${def.id}: roue ${i} redressée — axe ${axle.map((v) => v.toFixed(2)).join(', ')} ` +
          `(${tilt.toFixed(1)}° hors de X)`,
      );
    }
  }

  // --- Ride height --------------------------------------------------------
  // The body origin sits at the physics body's centre of mass, not on the
  // ground: the wheels hang at `0.12 - restLength` below it, exactly where
  // updateCarVisual puts the procedural ones.
  const restLength = spec.rideHeight + (spec.mass * 9.81) / (4 * spec.springK);
  const hubY = 0.12 - restLength;
  const frontRadius = preRadius * scale;
  const shift = new THREE.Vector3(
    -(wheelHubs[0].x + wheelHubs[1].x) / 2,
    hubY - wheelHubs[0].y,
    -(wheelHubs[0].z + wheelHubs[2].z) / 2,
  );

  const group = new THREE.Group();
  group.name = 'car';
  const wheelGroups: THREE.Group[] = [];
  let paintMaterial: THREE.MeshStandardMaterial | null = null;

  for (const mesh of meshes) {
    const geometry = geometries.get(mesh)!;
    const sourceMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const materials = sourceMaterials.map((material) => dressMaterial(material, sky));
    const material = Array.isArray(mesh.material) ? materials : materials[0];
    const index = owner.get(mesh);
    if (index === undefined) {
      geometry.translate(shift.x, shift.y, shift.z);
      // La peinture vernie : le clearcoat capte le ciel même quand la couleur
      // de base est mate, ce qui distingue une carrosserie d'un aplat de
      // plastique. Il ne s'applique qu'au maillage nommé comme la peinture, et
      // jamais à un matériau transparent (vitres, optiques).
      const glossed = Array.isArray(material)
        ? material.map((entry) => glossPaint(entry, sky))
        : glossPaint(material, sky);
      const body = new THREE.Mesh(geometry, glossed);
      body.castShadow = true;
      body.receiveShadow = true;
      group.add(body);
      const paintCandidate = Array.isArray(material)
        ? material.find((entry) => /body|paint|colou?r/i.test(entry.name))
        : material;
      if (
        !paintMaterial &&
        paintCandidate instanceof THREE.MeshStandardMaterial &&
        /body|paint|colou?r/i.test(paintCandidate.name)
      ) {
        paintMaterial = paintCandidate;
      }
    } else {
      // Hub-local vertices, so the group can spin and steer around the hub.
      geometry.translate(-wheelHubs[index].x, -wheelHubs[index].y, -wheelHubs[index].z);
      const axle = wheelAxes[index];
      if (axle) {
        // Le moyeu est à l'origine : la rotation redresse la roue sans la
        // déplacer. Le groupe tourne ensuite autour de X, comme la physique.
        geometry.applyQuaternion(
          new THREE.Quaternion().setFromUnitVectors(axle, new THREE.Vector3(1, 0, 0)),
        );
      }
      const wheel = new THREE.Mesh(geometry, material);
      wheel.castShadow = true;
      wheel.receiveShadow = true;
      let wheelGroup = wheelGroups[index];
      if (!wheelGroup) {
        wheelGroup = new THREE.Group();
        wheelGroup.rotation.order = 'YXZ';
        wheelGroup.position.copy(wheelHubs[index]).add(shift);
        wheelGroups[index] = wheelGroup;
        group.add(wheelGroup);
      }
      wheelGroup.add(wheel);
    }
  }

  // --- Lamps --------------------------------------------------------------
  // Les feux sont lus sur le modèle : matières d'optique ou pixels rouges de
  // la carrosserie. Le repli pose deux plaques si rien n'est trouvé.
  const lamps = addRearLamps(group, def.rearLamps, wheelGroups);
  const brakeLights = lamps.brakeLights;
  const reverseLight = lamps.reverseLight;

  const mounts = wheelGroups.map((wheel) => ({ x: wheel.position.x, z: wheel.position.z }));
  const modelRadius = frontRadius;

  return {
    group,
    wheels: wheelGroups,
    mounts,
    brakeLights,
    reverseLight,
    setPaint: (color: number) => {
      paintMaterial?.color.setHex(color);
    },
    setWheelRadius: (radius: number) => {
      const factor = radius / modelRadius;
      for (const wheel of wheelGroups) wheel.scale.setScalar(factor);
    },
    dispose: () => {
      group.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
        const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of list) {
          if (!material) continue;
          material.dispose();
          const map = (material as THREE.MeshStandardMaterial).map;
          map?.dispose();
        }
      });
    },
  };
}
