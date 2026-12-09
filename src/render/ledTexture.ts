import * as THREE from 'three';

let dots: THREE.DataTexture | null = null;

/**
 * Trame de points lumineux pour les feux : un aspect LED, pas un aplat.
 * Une DataTexture évite le canvas, donc la texture reste utilisable hors DOM.
 */
export function ledDotsTexture(): THREE.DataTexture {
  if (dots) return dots;
  const width = 32;
  const height = 16;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      // Un point clair tous les 4 px, sur un fond sombre : la matière
      // d'optique garde sa couleur entre les points.
      const on = x % 4 < 2 && y % 4 < 2;
      data[i] = on ? 255 : 0;
      data[i + 1] = on ? 255 : 0;
      data[i + 2] = on ? 255 : 0;
      data[i + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  dots = texture;
  return texture;
}
