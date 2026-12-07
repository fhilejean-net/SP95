import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Le pilote modélisé.
 *
 * Le GLB est un homme en T-pose, en une seule peau mais sept matériaux (veste,
 * jean, gants, lunettes, cheveux, chaussures). Il n'a ni squelette ni
 * animation : le déformer avec un squelette deviné étire le maillage.
 *
 * Le maillage est donc découpé en morceaux rigides, chacun pivotant autour
 * d'une vraie articulation (hanche, genou, cheville, nuque). Un morceau garde
 * sa forme, rien ne peut s'étirer, et des rotules en cuir cachent les coupes.
 *
 * Les bras sont la seule partie qui ne survit pas à la découpe : ils sont
 * tendus à l'horizontale et il en faut deux sur les poignées. Ils sont refaits
 * en manches de cuir, et une IK à deux os règle chaque bras sur le guidon.
 */

export interface RiderPose {
  /** Bike lean, positive to the right, radians. */
  lean: number;
  /** Wheelie pitch, positive nose-up. */
  pitch: number;
  /** Longitudinally smoothed acceleration, m/s². */
  accel: number;
  brake: number;
  steer: number;
  time: number;
}

/** Attachment points, in the rider's own space, refreshed by the bike. */
export interface RiderAnchors {
  gripL: THREE.Vector3;
  gripR: THREE.Vector3;
  footL: THREE.Vector3;
  footR: THREE.Vector3;
}

export interface RiderVisual {
  group: THREE.Group;
  anchors: RiderAnchors;
  update(pose: RiderPose): void;
  dispose(): void;
}

/** Standing height of the source mesh, in metres. */
const HEIGHT = 1.78;
/** Source mesh height, in model units. */
const SOURCE_HEIGHT = 181.5;
/** Source units per metre. */
const UNIT = HEIGHT / SOURCE_HEIGHT;

/**
 * Joint heights as a fraction of the standing height. Measured on this mesh:
 * the jeans end at 0.57 H and the shoulders sit at 0.80 H.
 */
const HIP = 0.55;
/** Height of the hip line above the rider group's origin, metres. */
export const RIDER_HIP_HEIGHT = HIP * HEIGHT;
const KNEE = 0.3;
const ANKLE = 0.11;
const SHOULDER = 0.8;
const NECK = 0.87;
/** Beyond this |x| the mesh is an outstretched arm, not a torso. */
const ARM_CUT = 0.15;
/** Above this height the arms start. */
const ARM_CUT_Y = 0.72;

const loader = new GLTFLoader();
const MODEL_ROOT = import.meta.env.BASE_URL;

const DOWN = new THREE.Vector3(0, -1, 0);

type Piece = 'torso' | 'head' | 'thighL' | 'thighR' | 'shinL' | 'shinR' | 'footL' | 'footR';

const PIECES: Piece[] = ['torso', 'head', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR'];

function quatFromTo(from: THREE.Vector3, to: THREE.Vector3): THREE.Quaternion {
  return new THREE.Quaternion().setFromUnitVectors(from, to.clone().normalize());
}

/** A tapered leather sleeve, hung from its joint. */
function sleeve(length: number, top: number, bottom: number): THREE.BufferGeometry {
  const geometry = new THREE.CylinderGeometry(top, bottom, length, 10, 1, false);
  geometry.translate(0, -length / 2, 0);
  return geometry;
}

interface Surface {
  material: THREE.Material;
  positions: Float32Array;
  normals: Float32Array;
  uv: Float32Array | null;
  /** Triangles of each piece, as indices into this surface. */
  pieces: Map<Piece, number[]>;
}

export async function loadRiderVisual(): Promise<RiderVisual | null> {
  let gltf;
  try {
    gltf = await loader.loadAsync(`${MODEL_ROOT}models/rider/rider.glb`);
  } catch (error) {
    console.warn('Modèle de pilote indisponible.', error);
    return null;
  }

  const source = gltf.scene;
  source.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  source.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) meshes.push(child as THREE.Mesh);
  });
  if (meshes.length === 0) return null;

  const hipY = HIP * HEIGHT;
  const kneeY = KNEE * HEIGHT;
  const ankleY = ANKLE * HEIGHT;
  const shoulderY = SHOULDER * HEIGHT;
  const neckY = NECK * HEIGHT;

  const surfaces: Surface[] = [];
  const vertex = new THREE.Vector3();
  const normal = new THREE.Vector3();

  // Le cadrage est commun à tous les matériaux : chaque mesh est une partie du
  // même corps (veste, jean, tête…), et recentrer chacun sur lui-même empile
  // les morceaux les uns sur les autres.
  let modelMinX = Infinity;
  let modelMaxX = -Infinity;
  let modelMinY = Infinity;
  let modelMinZ = Infinity;
  let modelMaxZ = -Infinity;
  const rotations = new Map<THREE.Mesh, THREE.Matrix4>();
  for (const mesh of meshes) {
    const rotate = new THREE.Matrix4().makeRotationY(Math.PI).multiply(mesh.matrixWorld);
    rotations.set(mesh, rotate);
    const position = mesh.geometry.getAttribute('position');
    if (!position) continue;
    for (let i = 0; i < position.count; i++) {
      vertex.set(position.getX(i), position.getY(i), position.getZ(i)).applyMatrix4(rotate);
      modelMinX = Math.min(modelMinX, vertex.x);
      modelMaxX = Math.max(modelMaxX, vertex.x);
      modelMinY = Math.min(modelMinY, vertex.y);
      modelMinZ = Math.min(modelMinZ, vertex.z);
      modelMaxZ = Math.max(modelMaxZ, vertex.z);
    }
  }
  const originX = (modelMinX + modelMaxX) / 2;
  const originZ = (modelMinZ + modelMaxZ) / 2;
  const originY = modelMinY;

  for (const mesh of meshes) {
    const original = mesh.geometry;
    const position = original.getAttribute('position');
    const normalAttribute = original.getAttribute('normal');
    const uvAttribute = original.getAttribute('uv');
    if (!position) continue;
    const count = position.count;

    // Espace modèle -> espace pilote : debout, pieds à y = 0, centré sur la
    // colonne, face vers -Z comme la moto. Le modèle regarde +Z (les lunettes
    // et les chaussures sont du côté +Z), d'où la rotation de 180°.
    const rotate = rotations.get(mesh)!;
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(rotate);
    const baked = new Float32Array(count * 3);
    const bakedNormals = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      vertex.set(position.getX(i), position.getY(i), position.getZ(i)).applyMatrix4(rotate);
      baked[i * 3] = vertex.x;
      baked[i * 3 + 1] = vertex.y;
      baked[i * 3 + 2] = vertex.z;
      if (normalAttribute) {
        normal.set(normalAttribute.getX(i), normalAttribute.getY(i), normalAttribute.getZ(i));
        normal.applyMatrix3(normalMatrix).normalize();
      } else {
        normal.set(0, 1, 0);
      }
      bakedNormals[i * 3] = normal.x;
      bakedNormals[i * 3 + 1] = normal.y;
      bakedNormals[i * 3 + 2] = normal.z;
    }
    for (let i = 0; i < count; i++) {
      baked[i * 3] = (baked[i * 3] - originX) * UNIT;
      baked[i * 3 + 1] = (baked[i * 3 + 1] - originY) * UNIT;
      baked[i * 3 + 2] = (baked[i * 3 + 2] - originZ) * UNIT;
    }

    const index = original.index?.array as ArrayLike<number> | undefined;
    const indices = index ?? Uint32Array.from({ length: count }, (_, i) => i);
    const triangles = Math.floor(indices.length / 3);
    const pieces = new Map<Piece, number[]>();
    for (const piece of PIECES) pieces.set(piece, []);

    for (let t = 0; t < triangles; t++) {
      const a = indices[t * 3];
      const b = indices[t * 3 + 1];
      const c = indices[t * 3 + 2];
      const cx = (baked[a * 3] + baked[b * 3] + baked[c * 3]) / 3;
      const cy = (baked[a * 3 + 1] + baked[b * 3 + 1] + baked[c * 3 + 1]) / 3;
      const side = cx > 0 ? 'L' : 'R';
      if (cy < ankleY) pieces.get(`foot${side}` as Piece)!.push(a, b, c);
      else if (cy < kneeY) pieces.get(`shin${side}` as Piece)!.push(a, b, c);
      else if (cy < hipY) pieces.get(`thigh${side}` as Piece)!.push(a, b, c);
      else if (cy > ARM_CUT_Y && Math.abs(cx) > ARM_CUT * HEIGHT) continue;
      else if (cy > neckY) pieces.get('head')!.push(a, b, c);
      else pieces.get('torso')!.push(a, b, c);
    }

    const material = (mesh.material as THREE.MeshStandardMaterial).clone();
    material.roughness = Math.max(0.32, material.roughness);
    material.envMapIntensity = 0.9;
    if (material.map) material.map.anisotropy = 4;
    material.needsUpdate = true;

    surfaces.push({
      material,
      positions: baked,
      normals: bakedNormals,
      uv: uvAttribute ? Float32Array.from(uvAttribute.array as ArrayLike<number>) : null,
      pieces,
    });
  }

  // --- Assemble the pieces --------------------------------------------------
  const geometryOf = (surface: Surface, piece: Piece): THREE.BufferGeometry => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(surface.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(surface.normals, 3));
    if (surface.uv) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(surface.uv, 2));
    geometry.setIndex(surface.pieces.get(piece)!);
    geometry.computeBoundingSphere();
    return geometry;
  };

  /** One pivot, with every material that belongs to that piece inside it. */
  const pieceGroup = (piece: Piece, joint: THREE.Vector3, parent: THREE.Object3D, parentOrigin: THREE.Vector3): THREE.Group => {
    const holder = new THREE.Group();
    holder.position.copy(joint).sub(parentOrigin);
    for (const surface of surfaces) {
      if (surface.pieces.get(piece)!.length === 0) continue;
      const mesh = new THREE.Mesh(geometryOf(surface, piece), surface.material);
      mesh.position.copy(joint).multiplyScalar(-1);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      holder.add(mesh);
    }
    parent.add(holder);
    return holder;
  };

  const leather = new THREE.MeshStandardMaterial({
    color: 0x141419,
    roughness: 0.78,
    metalness: 0,
    envMapIntensity: 0.18,
  });
  // Les manches reprennent le cuir sombre de la veste : des manches bleu-gris
  // se lisaient comme des pièces rapportées sur une veste noire.
  const sleeveMaterial = new THREE.MeshStandardMaterial({
    color: 0x1b1d22,
    roughness: 0.7,
    metalness: 0.02,
    envMapIntensity: 0.12,
  });
  const gloveMaterial = new THREE.MeshStandardMaterial({
    color: 0x17181d,
    roughness: 0.5,
    metalness: 0.03,
    envMapIntensity: 0.16,
  });

  const group = new THREE.Group();
  group.name = 'rider';

  // root (saddle) -> pelvis (hip line) -> spine (torso) -> head, arms.
  //                \-> thighs -> shins -> boots
  const pelvis = new THREE.Group();
  pelvis.position.set(0, hipY, 0);
  group.add(pelvis);
  const spine = new THREE.Group();
  pelvis.add(spine);

  const hipOrigin = new THREE.Vector3(0, hipY, 0);
  pieceGroup('torso', hipOrigin, spine, hipOrigin);
  const headGroup = pieceGroup('head', new THREE.Vector3(0, neckY, 0), spine, hipOrigin);

  const ball = (radius: number): THREE.Mesh => new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 9), leather);

  const thighLen = hipY - kneeY;
  const shinLen = kneeY - ankleY;
  /** Longueurs anatomiques du bras, en mètres, pour ce pilote de 1,78 m. */
  const armUpper = 0.3;
  const armFore = 0.27;

  interface Limb {
    side: number;
    thigh: THREE.Group;
    shin: THREE.Group;
    boot: THREE.Group;
    shoulder: THREE.Group;
    forearm: THREE.Group;
    foreArm: THREE.Mesh;
    cuff: THREE.Mesh;
    glove: THREE.Group;
  }
  const limbs: Limb[] = [];

  for (const side of [1, -1]) {
    const suffix = side > 0 ? 'L' : 'R';
    const hipJoint = new THREE.Vector3(side * 0.088, hipY, 0);
    const kneeJoint = new THREE.Vector3(side * 0.09, kneeY, 0);
    const ankleJoint = new THREE.Vector3(side * 0.09, ankleY, 0);

    const thighGroup = pieceGroup(`thigh${suffix}` as Piece, hipJoint, pelvis, hipOrigin);
    const shinGroup = new THREE.Group();
    shinGroup.position.set(0, -thighLen, 0);
    thighGroup.add(shinGroup);
    for (const surface of surfaces) {
      if (surface.pieces.get(`shin${suffix}` as Piece)!.length === 0) continue;
      const mesh = new THREE.Mesh(geometryOf(surface, `shin${suffix}` as Piece), surface.material);
      mesh.position.copy(kneeJoint).multiplyScalar(-1);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      shinGroup.add(mesh);
    }

    const bootGroup = new THREE.Group();
    bootGroup.position.set(0, -shinLen, 0);
    shinGroup.add(bootGroup);
    for (const surface of surfaces) {
      if (surface.pieces.get(`foot${suffix}` as Piece)!.length === 0) continue;
      const mesh = new THREE.Mesh(geometryOf(surface, `foot${suffix}` as Piece), surface.material);
      mesh.position.copy(ankleJoint).multiplyScalar(-1);
      mesh.castShadow = true;
      bootGroup.add(mesh);
    }

    // Rotules sous les coupes : elles suivent l'articulation, pas le morceau.
    const hipBall = ball(0.085);
    hipBall.position.copy(hipJoint).sub(hipOrigin);
    pelvis.add(hipBall);
    shinGroup.add(ball(0.07));
    thighGroup.add(ball(0.075));

    // L'épaule est au bord de la veste, pas contre le sternum : à 0,19 les
    // manches semblaient sortir de la poitrine et les bras croisaient le cadre.
    const shoulderJoint = new THREE.Vector3(side * 0.225, shoulderY - 0.015, 0);
    const shoulder = new THREE.Group();
    shoulder.position.copy(shoulderJoint).sub(hipOrigin);
    spine.add(shoulder);
    const deltoid = new THREE.Mesh(new THREE.SphereGeometry(0.07, 14, 10), sleeveMaterial);
    deltoid.position.set(-side * 0.01, -0.02, 0.004);
    deltoid.scale.set(1.02, 0.88, 1.02);
    deltoid.castShadow = true;
    shoulder.add(deltoid);

    const upperArm = new THREE.Mesh(sleeve(armUpper, 0.05, 0.043), sleeveMaterial);
    upperArm.castShadow = true;
    shoulder.add(upperArm);

    const forearm = new THREE.Group();
    forearm.position.set(0, -armUpper, 0);
    shoulder.add(forearm);
    const foreArm = new THREE.Mesh(sleeve(armFore, 0.045, 0.037), sleeveMaterial);
    foreArm.castShadow = true;
    forearm.add(foreArm);
    // Coude : une rotule de cuir plus large que la manche casse la ligne du
    // tuyau et marque l'articulation.
    const elbow = ball(0.045);
    elbow.scale.set(1.05, 1, 1.05);
    elbow.castShadow = true;
    forearm.add(elbow);

    // Main posée sur la poignée : paume au-dessus du guidon, quatre doigts
    // qui passent devant, pouce côté réservoir. Le groupe est orienté dans
    // `update` sur l'axe réel du guidon, sinon les doigts flottent à côté.
    const glove = new THREE.Group();
    glove.position.set(0, -armFore, 0);
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10), gloveMaterial);
    palm.scale.set(0.75, 0.55, 1.05);
    palm.position.set(0.005, 0.022, 0);
    palm.castShadow = true;
    glove.add(palm);
    const heel = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 8), gloveMaterial);
    heel.position.set(-0.03, 0.012, 0);
    heel.castShadow = true;
    glove.add(heel);
    for (let finger = 0; finger < 4; finger++) {
      const joint = -0.033 + finger * 0.022;
      const capsule = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.04, 4, 6), gloveMaterial);
      capsule.position.set(0.034, -0.004, joint);
      capsule.castShadow = true;
      glove.add(capsule);
      const knuckle = new THREE.Mesh(new THREE.SphereGeometry(0.011, 7, 5), gloveMaterial);
      knuckle.position.set(0.028, 0.024, joint);
      knuckle.castShadow = true;
      glove.add(knuckle);
    }
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.035, 4, 6), gloveMaterial);
    thumb.rotation.z = Math.PI / 2;
    thumb.position.set(-0.012, 0.004, -side * 0.046);
    thumb.castShadow = true;
    glove.add(thumb);
    forearm.add(glove);

    // Manchette de cuir au poignet : elle couvre la jonction manche-gant.
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.037, 0.055, 12), leather);
    cuff.position.y = -armFore + 0.03;
    cuff.castShadow = true;
    forearm.add(cuff);

    limbs.push({ side, thigh: thighGroup, shin: shinGroup, boot: bootGroup, shoulder, forearm, foreArm, cuff, glove });
  }

  const anchors: RiderAnchors = {
    gripL: new THREE.Vector3(0.24, 1.02, -0.3),
    gripR: new THREE.Vector3(-0.24, 1.02, -0.3),
    footL: new THREE.Vector3(0.2, 0.36, 0.06),
    footR: new THREE.Vector3(-0.2, 0.36, 0.06),
  };

  // --- IK -------------------------------------------------------------------
  const dir = new THREE.Vector3();
  const mid = new THREE.Vector3();
  const bend = new THREE.Vector3();
  const lowerDir = new THREE.Vector3();
  const inverse = new THREE.Quaternion();
  const boneInverse = new THREE.Quaternion();
  const spineInverse = new THREE.Quaternion();
  const hipPoint = new THREE.Vector3();
  const target = new THREE.Vector3();
  const armTarget = new THREE.Vector3();

  /** Two-bone IK: `goal` and `rootJoint` in the parent's space. */
  const solve = (
    upper: THREE.Object3D,
    lower: THREE.Object3D,
    rootJoint: THREE.Vector3,
    goal: THREE.Vector3,
    upperLen: number,
    lowerLen: number,
    bendHint: THREE.Vector3,
  ): void => {
    dir.copy(goal).sub(rootJoint);
    let distance = dir.length();
    const reach = upperLen + lowerLen - 1e-3;
    const minimum = Math.abs(upperLen - lowerLen) + 1e-3;
    if (distance < 1e-4) {
      dir.set(0, -1, 0);
      distance = 1e-4;
    } else if (distance > reach) {
      dir.multiplyScalar(reach / distance);
      distance = reach;
    } else if (distance < minimum) {
      dir.multiplyScalar(minimum / distance);
      distance = minimum;
    }
    dir.multiplyScalar(1 / distance);

    const cos = (upperLen * upperLen + distance * distance - lowerLen * lowerLen) / (2 * upperLen * distance);
    const along = upperLen * Math.max(-1, Math.min(1, cos));
    const height = Math.sqrt(Math.max(0, upperLen * upperLen - along * along));

    bend.copy(bendHint).addScaledVector(dir, -bendHint.dot(dir));
    if (bend.lengthSq() < 1e-6) bend.set(0, 0, -1);
    bend.normalize();

    mid.copy(rootJoint).addScaledVector(dir, along).addScaledVector(bend, height);
    upper.quaternion.copy(quatFromTo(DOWN, mid.clone().sub(rootJoint).normalize()));

    lowerDir.copy(goal).sub(mid).normalize();
    boneInverse.copy(upper.quaternion).invert();
    lowerDir.applyQuaternion(boneInverse);
    lower.quaternion.copy(quatFromTo(DOWN, lowerDir));
  };

  // Le pilote regarde -Z : ses genoux sortent donc vers l'avant (-Z) entre la
  // hanche et le repose-pied, sinon la jambe se plie à l'envers.
  const legBend = new THREE.Vector3(0, -0.4, -1);
  const armBend = new THREE.Vector3(0, -0.5, -0.1);
  // Orientation de la main : la paume suit le guidon (axe X de la moto) et
  // reste au-dessus, les doigts devant. Sans cela le poing tournait avec
  // l'avant-bras et se présentait de travers sur la poignée.
  const handBikeQuat = new THREE.Quaternion();
  const handParentQuat = new THREE.Quaternion();
  const handInverse = new THREE.Quaternion();
  const handBar = new THREE.Vector3();
  const handUp = new THREE.Vector3();
  const handX = new THREE.Vector3();
  const handY = new THREE.Vector3();
  const handZ = new THREE.Vector3();
  const handMatrix = new THREE.Matrix4();

  return {
    group,
    anchors,
    update(pose: RiderPose) {
      const load = Math.max(-1, Math.min(1, pose.accel / 9));
      const brace = Math.max(0, Math.min(1, pose.brake));
      const wheelie = Math.max(0, Math.min(1, pose.pitch / 0.9));
      const breathe = Math.sin(pose.time * 2.1) * 0.012;

      // Le buste avance sur le guidon : c'est ce qui laisse aux bras la
      // distance d'un coude plié, au lieu de les tendre vers les poignées.
      spine.rotation.x = 0.3 + load * 0.15 - brace * 0.09 - wheelie * 0.22 + breathe;
      spine.rotation.z = -pose.lean * 0.3;
      spine.rotation.y = pose.steer * 0.12;
      headGroup.rotation.x = -spine.rotation.x * 0.75;
      headGroup.rotation.z = pose.lean * 0.24;

      pelvis.rotation.z = -pose.lean * 0.1;
      pelvis.rotation.x = -pose.pitch * 0.16;

      inverse.copy(pelvis.quaternion).invert();
      spineInverse.copy(spine.quaternion).invert();

      for (const limb of limbs) {
        const left = limb.side > 0;

        target.copy(left ? anchors.footL : anchors.footR).sub(hipOrigin);
        target.applyQuaternion(inverse);
        hipPoint.set(limb.side * 0.088, 0, 0);
        solve(limb.thigh, limb.shin, hipPoint, target, thighLen, shinLen, legBend);
        limb.boot.quaternion.copy(limb.thigh.quaternion).multiply(limb.shin.quaternion).invert();

        armTarget.copy(left ? anchors.gripL : anchors.gripR).sub(hipOrigin).applyQuaternion(inverse);
        armTarget.applyQuaternion(spineInverse);
        hipPoint.copy(limb.shoulder.position);
        // Coudes sortis et hauts : un pilote ne les colle pas à la taille.
        armBend.set(limb.side * 0.6, -0.25, -0.15);
        const reachToGrip = armTarget.distanceTo(hipPoint);
        // Longueurs fixes : c'est la distance épaule-poignet qui plie le coude.
        // Avant, chaque bras s'allongeait jusqu'à 1,06 × cette distance, donc
        // restait presque droit quelles que soient les poignées.
        const upperLen = armUpper;
        // Le bras s'allonge de 3 cm au maximum quand le pilote s'accroche
        // (wheelie, freinage), pour que les gants ne décollent pas du guidon.
        const foreLen = Math.min(0.3, Math.max(armFore, reachToGrip - upperLen));
        solve(limb.shoulder, limb.forearm, hipPoint, armTarget, upperLen, foreLen, armBend);
        limb.foreArm.scale.y = foreLen / armFore;
        limb.forearm.position.y = -upperLen;
        limb.cuff.position.y = -foreLen + 0.03;
        limb.glove.position.y = -foreLen;
        const bike = group.parent;
        if (bike) {
          bike.updateWorldMatrix(true, false);
          bike.getWorldQuaternion(handBikeQuat);
        } else {
          handBikeQuat.identity();
        }
        limb.forearm.updateWorldMatrix(true, false);
        limb.forearm.getWorldQuaternion(handParentQuat);
        handInverse.copy(handParentQuat).invert();
        // Le guidon tourne avec la direction : l'axe des gants doit suivre,
        // pas rester sur l'axe X fixe de la moto.
        handBar
          .set(Math.cos(pose.steer), 0, Math.sin(pose.steer))
          .applyQuaternion(handBikeQuat)
          .applyQuaternion(handInverse);
        handUp.set(0, 1, 0).applyQuaternion(handBikeQuat).applyQuaternion(handInverse);
        handZ.copy(handBar).normalize();
        handX.crossVectors(handUp, handZ).normalize();
        handY.crossVectors(handZ, handX).normalize();
        handMatrix.makeBasis(handX, handY, handZ);
        limb.glove.quaternion.setFromRotationMatrix(handMatrix);
      }
    },
    dispose() {
      group.traverse((child) => {
        const part = child as THREE.Mesh;
        if (part.isMesh) part.geometry.dispose();
      });
      for (const surface of surfaces) surface.material.dispose();
      leather.dispose();
      sleeveMaterial.dispose();
      gloveMaterial.dispose();
    },
  };
}
