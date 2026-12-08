import type { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Téléchargement des GLB, partagé et compté.
 *
 * Une carte demandait ses modèles un par un, chacun attendant le précédent :
 * les 19 Mo des tours ne partaient qu'une fois le terrain terminé, puis les
 * 11 Mo de l'herbe, puis la voiture. Ici un fichier peut être commandé dès le
 * premier écran et relu au moment voulu — sans second téléchargement — et les
 * octets reçus font avancer la barre au lieu de la laisser figée.
 */

export interface DownloadSnapshot {
  /** Fichiers demandés, fichiers terminés, octets reçus, taille annoncée. */
  files: number;
  done: number;
  bytes: number;
  total: number;
}

interface Transfer {
  loaded: number;
  total: number;
  done: boolean;
}

const buffers = new Map<string, Promise<ArrayBuffer>>();
const transfers = new Map<string, Transfer>();
let listener: ((snapshot: DownloadSnapshot) => void) | null = null;
let scheduled = false;

export function downloadSnapshot(): DownloadSnapshot {
  let bytes = 0;
  let total = 0;
  let done = 0;
  for (const transfer of transfers.values()) {
    bytes += transfer.loaded;
    total += transfer.total;
    if (transfer.done) done++;
  }
  return { files: transfers.size, done, bytes, total };
}

/** Branche l'affichage de la progression, et lui donne l'état tout de suite. */
export function watchDownloads(update: (snapshot: DownloadSnapshot) => void): void {
  listener = update;
  update(downloadSnapshot());
}

/** Une seule notification par image, quel que soit le nombre de morceaux reçus. */
function notify(): void {
  if (!listener || scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    listener?.(downloadSnapshot());
  });
}

async function fetchBuffer(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} : HTTP ${response.status}`);
  const announced = Number(response.headers.get('content-length') ?? 0);
  const transfer: Transfer = { loaded: 0, total: announced, done: false };
  transfers.set(url, transfer);
  notify();

  if (!response.body) {
    const buffer = await response.arrayBuffer();
    transfer.loaded = buffer.byteLength;
    transfer.total = buffer.byteLength;
    transfer.done = true;
    notify();
    return buffer;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    transfer.loaded = received;
    // Certains hébergeurs répondent sans `Content-Length` : le total grandit
    // alors avec les octets reçus, plutôt que d'afficher une barre fausse.
    transfer.total = Math.max(announced, received);
    notify();
  }
  const joined = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  transfer.done = true;
  transfer.total = Math.max(transfer.total, received);
  notify();
  return joined.buffer;
}

/** Commande un fichier, ou rejoint la commande déjà passée. */
export function preloadGlb(url: string): Promise<ArrayBuffer> {
  let entry = buffers.get(url);
  if (!entry) {
    entry = fetchBuffer(url).catch((error) => {
      // Un échec ne doit pas condamner la session : la prochaine demande
      // repartira du réseau, et l'appelant verra l'erreur.
      buffers.delete(url);
      transfers.delete(url);
      notify();
      throw error;
    });
    buffers.set(url, entry);
  }
  return entry;
}

/** Commande un fichier dont on n'a pas encore besoin. Un échec est sans effet. */
export function prefetchGlb(url: string): void {
  void preloadGlb(url).catch(() => {});
}

/**
 * Lit un GLB déjà commandé (ou le commande) et rend le graphe prêt à l'emploi.
 *
 * L'entrée est relâchée après lecture : le graphe garde des vues sur le tampon
 * parsé, donc l'octet n'est pas recopié, mais la table ne retient pas non plus
 * un fichier dont plus personne n'a besoin — et une carte qui revient sur le
 * même modèle le relit depuis le cache HTTP. `path` reste le dossier du
 * fichier, pour les rares GLB qui référencent une texture à côté d'eux.
 */
export async function loadGlb(loader: GLTFLoader, url: string): Promise<GLTF> {
  const buffer = await preloadGlb(url);
  const path = url.slice(0, url.lastIndexOf('/') + 1);
  const gltf = await loader.parseAsync(buffer, path);
  buffers.delete(url);
  return gltf;
}
