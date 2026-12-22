import type { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Téléchargement des GLB, partagé et compté.
 *
 * Une carte demandait ses modèles un par un, chacun attendant le précédent :
 * les 19 Mo des tours ne partaient qu'une fois le terrain terminé, puis les
 * 11 Mo de l'herbe, puis la voiture. Ici un fichier peut être commandé dès le
 * premier écran et relu au moment voulu — sans second téléchargement — et les
 * octets reçus font avancer la barre au lieu de la laisser figée.
 *
 * Les demandes sont triées : la voiture, les bâtiments et le mobilier partent
 * tout de suite ; ce qui est marqué `low` (le décor lointain) attend qu'elles
 * soient reçues. Sur un lien lent, les arbres n'ont pas à voler la bande
 * passante à ce qui est nécessaire pour commencer à conduire.
 */

export interface DownloadSnapshot {
  /** Fichiers demandés, fichiers terminés, octets reçus, taille annoncée. */
  files: number;
  done: number;
  bytes: number;
  total: number;
}

/** Ordre de téléchargement : essentiel, normal, décor différé. */
export type DownloadPriority = 'high' | 'normal' | 'low';

const PRIORITY_RANK: Record<DownloadPriority, number> = { high: 0, normal: 1, low: 2 };

interface Transfer {
  loaded: number;
  total: number;
  done: boolean;
}

interface QueuedRequest {
  url: string;
  priority: DownloadPriority;
  resolve: (buffer: ArrayBuffer) => void;
  reject: (error: unknown) => void;
}

const buffers = new Map<string, Promise<ArrayBuffer>>();
const transfers = new Map<string, Transfer>();
/** Demandes pas encore parties : promues ou attendues selon leur priorité. */
const waiting: QueuedRequest[] = [];
/** Téléchargements essentiels en cours : le décor attend qu'ils finissent. */
let essentialActive = 0;
let pumping = false;
let lowTimer: ReturnType<typeof setTimeout> | null = null;
let listener: ((snapshot: DownloadSnapshot) => void) | null = null;
let scheduled = false;
let lastNotify = 0;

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

/**
 * Prévient l'affichage sans attendre la prochaine image : un calcul long qui
 * bloque le fil principal gelait aussi `requestAnimationFrame`, et l'écran
 * restait sur « 0.0 Mo » alors que les octets étaient déjà là. Les jalons
 * (début, fin d'un fichier) passent tout de suite ; les morceaux intermédiaires
 * sont regroupés toutes les 80 ms.
 */
function notify(immediate = false): void {
  if (!listener) return;
  const now = performance.now();
  if (immediate || now - lastNotify >= 80) {
    lastNotify = now;
    listener(downloadSnapshot());
    return;
  }
  if (scheduled) return;
  scheduled = true;
  setTimeout(() => {
    scheduled = false;
    lastNotify = performance.now();
    listener?.(downloadSnapshot());
  }, 80);
}

async function fetchBuffer(url: string, priority: DownloadPriority): Promise<ArrayBuffer> {
  // L'indication de priorité est ignorée par les navigateurs qui ne la
  // connaissent pas ; la file d'attente ci-dessous fait le tri de toute façon.
  const init: RequestInit = priority === 'normal' ? {} : ({ priority } as RequestInit);
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`${url} : HTTP ${response.status}`);
  const announced = Number(response.headers.get('content-length') ?? 0);
  const transfer: Transfer = { loaded: 0, total: announced, done: false };
  transfers.set(url, transfer);
  notify(true);

  if (!response.body) {
    const buffer = await response.arrayBuffer();
    transfer.loaded = buffer.byteLength;
    transfer.total = buffer.byteLength;
    transfer.done = true;
    notify(true);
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
  notify(true);
  return joined.buffer;
}

function startRequest(request: QueuedRequest): void {
  const essential = request.priority !== 'low';
  if (essential) essentialActive++;
  const settle = (): void => {
    if (essential) essentialActive--;
    pumpQueue(true);
  };
  void fetchBuffer(request.url, request.priority).then(
    (buffer) => {
      settle();
      request.resolve(buffer);
    },
    (error) => {
      settle();
      request.reject(error);
    },
  );
}

/**
 * Fait partir les demandes en attente. Les essentielles (haute et normale)
 * partent ensemble ; les basses attendent qu'il ne reste plus rien d'essentiel
 * à recevoir. `allowLow` reste faux tant qu'une demande essentielle peut
 * encore être déposée dans le même tour : un préchargement de décor ne doit
 * pas partir avant la voiture simplement parce qu'il a été écrit en premier.
 * Une demande promue entre-temps repart à sa nouvelle place.
 */
function pumpQueue(allowLow: boolean): void {
  if (pumping) return;
  pumping = true;
  try {
    for (let i = 0; i < waiting.length; ) {
      const request = waiting[i];
      if (request.priority === 'low') {
        const blocked =
          !allowLow || essentialActive > 0 || waiting.some((entry) => entry.priority !== 'low');
        if (blocked) {
          i++;
          continue;
        }
      }
      waiting.splice(i, 1);
      startRequest(request);
    }
  } finally {
    pumping = false;
  }
  if (waiting.length > 0 && lowTimer === null) {
    lowTimer = setTimeout(() => {
      lowTimer = null;
      pumpQueue(true);
    }, 0);
  }
}

/**
 * Commande un fichier, ou rejoint la commande déjà passée. Une demande faite
 * en priorité plus haute qu'une demande encore en attente la fait monter dans
 * la file.
 */
export function preloadGlb(
  url: string,
  priority: DownloadPriority = 'normal',
): Promise<ArrayBuffer> {
  let entry = buffers.get(url);
  if (entry) {
    const queued = waiting.find((request) => request.url === url);
    if (queued && PRIORITY_RANK[priority] < PRIORITY_RANK[queued.priority]) {
      queued.priority = priority;
      pumpQueue(false);
    }
    return entry;
  }
  entry = new Promise<ArrayBuffer>((resolve, reject) => {
    waiting.push({ url, priority, resolve, reject });
  }).catch((error) => {
    // Un échec ne doit pas condamner la session : la prochaine demande
    // repartira du réseau, et l'appelant verra l'erreur.
    buffers.delete(url);
    transfers.delete(url);
    notify(true);
    throw error;
  });
  // Personne n'a encore branché de gestionnaire : sans ce tampon, un échec
  // d'un préchargement lancé sans `catch` remonterait en rejet non géré.
  entry.catch(() => {});
  buffers.set(url, entry);
  pumpQueue(false);
  return entry;
}

/** Commande un fichier dont on n'a pas encore besoin. Un échec est sans effet. */
export function prefetchGlb(url: string, priority: DownloadPriority = 'normal'): void {
  void preloadGlb(url, priority).catch(() => {});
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
export async function loadGlb(
  loader: GLTFLoader,
  url: string,
  priority: DownloadPriority = 'normal',
): Promise<GLTF> {
  const buffer = await preloadGlb(url, priority);
  const path = url.slice(0, url.lastIndexOf('/') + 1);
  const gltf = await loader.parseAsync(buffer, path);
  buffers.delete(url);
  return gltf;
}
