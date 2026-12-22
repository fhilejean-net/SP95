import assert from 'node:assert/strict';
import { test } from 'node:test';

// Le module notifie la progression dans une image. Hors navigateur il n'y a pas
// de `requestAnimationFrame` : on le remplace par un appel immédiat, sinon le
// premier téléchargement lève avant d'avoir rendu son tampon.
(globalThis as { requestAnimationFrame?: (callback: () => void) => number }).requestAnimationFrame = (
  callback,
) => {
  callback();
  return 0;
};

const { downloadSnapshot, loadGlb, preloadGlb, watchDownloads } = await import(
  '../src/render/glbCache.ts'
);

/** Un `fetch` de test : compte les appels et rend les octets demandés. */
function stubFetch(handler: (url: string) => Promise<Response>): { calls: string[] } {
  const calls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    return handler(url);
  }) as typeof fetch;
  return { calls };
}

const response = (bytes: number): Response =>
  new Response(new Uint8Array(bytes), {
    headers: { 'content-length': String(bytes) },
  });

const loader = {
  parseAsync: async (buffer: ArrayBuffer, path: string) => ({ path, bytes: buffer.byteLength }),
} as unknown as Parameters<typeof loadGlb>[0];

test('deux demandes du même fichier ne font qu’un téléchargement', async () => {
  const { calls } = stubFetch(async () => response(4096));
  const [first, second] = await Promise.all([
    preloadGlb('/models/a.glb'),
    preloadGlb('/models/a.glb'),
  ]);
  assert.equal(calls.length, 1, 'le second appel doit rejoindre le premier');
  assert.equal(first, second, 'les deux appelants lisent le même tampon');
  assert.equal(first.byteLength, 4096);
});

test('la progression compte les fichiers et les octets reçus', async () => {
  stubFetch(async () => response(1_500_000));
  const snapshots: { files: number; done: number; bytes: number }[] = [];
  watchDownloads((snapshot) => snapshots.push({ ...snapshot }));
  await preloadGlb('/models/b.glb');
  const last = downloadSnapshot();
  assert.equal(last.files, 2, 'le fichier précédent est toujours compté');
  assert.equal(last.bytes > 0, true, 'les octets reçus doivent être comptés');
  assert.equal(snapshots.at(-1)?.done, 2);
});

test('un échec ne condamne pas la session : la demande suivante repart', async () => {
  let attempts = 0;
  const { calls } = stubFetch(async () => {
    attempts += 1;
    if (attempts === 1) return new Response('', { status: 503 });
    return response(64);
  });
  await assert.rejects(preloadGlb('/models/c.glb'), /HTTP 503/);
  const retry = await preloadGlb('/models/c.glb');
  assert.equal(calls.length, 2, 'un échec doit retirer l’entrée du cache');
  assert.equal(retry.byteLength, 64);
});

test('loadGlb rend le graphe et le dossier du fichier', async () => {
  stubFetch(async () => response(256));
  const gltf = (await loadGlb(loader, '/models/voitures/supra.glb')) as unknown as {
    path: string;
    bytes: number;
  };
  assert.equal(gltf.path, '/models/voitures/');
  assert.equal(gltf.bytes, 256);
});

test('le décor attend que la voiture et la ville soient reçues', async () => {
  const calls: string[] = [];
  const release = new Map<string, () => void>();
  globalThis.fetch = ((input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    return new Promise<Response>((resolve) => release.set(url, () => resolve(response(128))));
  }) as typeof fetch;

  const decor = preloadGlb('/models/decor.glb', 'low');
  const car = preloadGlb('/models/voiture.glb', 'high');
  const city = preloadGlb('/models/ville.glb', 'normal');
  // Le décor, déposé en premier, ne part pas avant les deux essentielles.
  assert.deepEqual(calls, ['/models/voiture.glb', '/models/ville.glb']);

  release.get('/models/ville.glb')?.();
  await city;
  assert.equal(calls.includes('/models/decor.glb'), false, 'le décor attend encore la voiture');

  release.get('/models/voiture.glb')?.();
  await car;
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(calls, ['/models/voiture.glb', '/models/ville.glb', '/models/decor.glb']);
  release.get('/models/decor.glb')?.();
  assert.equal((await decor).byteLength, 128);
});

test('une demande essentielle promeut un décor encore en attente', async () => {
  let release: (() => void) | null = null;
  const calls: string[] = [];
  globalThis.fetch = ((input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    return new Promise<Response>((resolve) => {
      release = () => resolve(response(64));
    });
  }) as typeof fetch;
  const fire = (): void => {
    if (release) release();
  };

  const first = preloadGlb('/models/herbe.glb', 'low');
  assert.deepEqual(calls, [], 'le décor seul attend le tour suivant');
  const promoted = preloadGlb('/models/herbe.glb');
  assert.equal(first, promoted, 'la demande promue réutilise la même attente');
  assert.deepEqual(calls, ['/models/herbe.glb']);
  fire();
  assert.equal((await promoted).byteLength, 64);
  // Sans seconde demande, le décor finit par partir tout seul.
  const alone = preloadGlb('/models/arbre.glb', 'low');
  await new Promise((resolve) => setTimeout(resolve, 5));
  fire();
  assert.equal((await alone).byteLength, 64);
});
