/**
 * Vérifie la lecture réelle des prises moteur dans un navigateur mobile émulé.
 *
 * Démarre un serveur local sur `public/`, ouvre `audio-preview.html` dans un
 * Chromium headless avec le profil iPhone (user-agent, viewport, tactile),
 * décode les 70 MP3 avec l'API Web Audio du navigateur puis joue réellement
 * une prise par banque (plus le kart et la moto) via un élément `<audio>` et
 * vérifie que la lecture avance sans erreur. Ce n'est pas un vrai iPhone/Safari
 * mais cela prouve que les fichiers sont décodables et jouables par un moteur
 * de navigateur mobile, sans OGG ni format exotique.
 *
 * Sortie : une ligne JSON {ok, decoded, played, errors}.
 */
import { createServer } from 'node:http';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(ROOT, 'public');

// Chromium du conteneur : la bibliothèque système est dans .sysroot.
const sysrootLibs = [
  join(ROOT, '.sysroot/root/usr/lib/x86_64-linux-gnu'),
  join(ROOT, '.sysroot/root/lib/x86_64-linux-gnu'),
].filter((p) => existsSync(p));
if (sysrootLibs.length && !process.env.LD_LIBRARY_PATH) {
  process.env.LD_LIBRARY_PATH = sysrootLibs.join(':');
}
const headlessShell = join(
  ROOT,
  '.browser-libs/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell',
);
const executablePath =
  process.env.SP95_CHROME || (existsSync(headlessShell) ? headlessShell : undefined);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.json': 'application/json',
  '.md': 'text/markdown; charset=utf-8',
};

const server = createServer((req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
    const path = resolve(PUBLIC, rel);
    if (!path.startsWith(PUBLIC)) {
      res.writeHead(403).end();
      return;
    }
    const body = readFileSync(path);
    res.writeHead(200, { 'Content-Type': MIME[extname(path)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const port = server.address().port;

const files = readdirSync(join(PUBLIC, 'audio/engines'))
  .filter((name) => name.endsWith('.mp3'))
  .sort();
// Une prise par banque, plus le kart et la moto.
const samplesToPlay = [
  'v12-8000.mp3',
  'flat6-4000.mp3',
  'v8-6000.mp3',
  'v8gt-3000.mp3',
  'i6-7000.mp3',
  'rotary-8000.mp3',
  'i4civic-6000.mp3',
  'i4na-8000.mp3',
  'k24-6000.mp3',
  'v10-9000.mp3',
  'kart_engine_loop.mp3',
  'motorbike_rev_loop.mp3',
].filter((name) => files.includes(name));

const errors = [];
let decoded = 0;
let played = 0;
let browser;
try {
  browser = await chromium.launch({
    executablePath,
    args: [
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--autoplay-policy=no-user-gesture-required',
      '--mute-audio',
    ],
  });
  const context = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await context.newPage();
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  await page.goto(`http://127.0.0.1:${port}/audio-preview.html`, {
    waitUntil: 'domcontentloaded',
    timeout: 30000,
  });
  const audioCount = await page.locator('audio').count();
  if (audioCount !== 70) errors.push(`aperçu : ${audioCount} lecteurs audio au lieu de 70`);

  const decodeReport = await page.evaluate(async (list) => {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    const out = { ok: 0, bad: [] };
    for (const name of list) {
      try {
        const res = await fetch(`audio/engines/${name}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = await res.arrayBuffer();
        const audio = await ctx.decodeAudioData(buf);
        if (!(audio.duration > 1.8 && audio.duration < 4.8)) {
          throw new Error(`durée ${audio.duration.toFixed(2)} s`);
        }
        if (audio.sampleRate !== 44100 || audio.numberOfChannels !== 1) {
          throw new Error(`format ${audio.sampleRate} Hz / ${audio.numberOfChannels} canal`);
        }
        out.ok++;
      } catch (err) {
        out.bad.push(`${name}: ${err.message}`);
      }
    }
    await ctx.close();
    return out;
  }, files);
  decoded = decodeReport.ok;
  for (const bad of decodeReport.bad) errors.push(`décodage ${bad}`);

  const playReport = await page.evaluate(async (list) => {
    const out = { ok: 0, bad: [], details: [] };
    for (const name of list) {
      const audio = document.createElement('audio');
      audio.preload = 'auto';
      audio.muted = true;
      audio.src = `audio/engines/${name}`;
      document.body.appendChild(audio);
      try {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('délai de chargement')), 12000);
          const done = () => {
            clearTimeout(timer);
            resolve();
          };
          audio.addEventListener('canplaythrough', done, { once: true });
          audio.addEventListener('loadeddata', done, { once: true });
          audio.addEventListener('error', () => reject(new Error('erreur de décodage')), {
            once: true,
          });
          audio.load();
        });
        await audio.play();
        await new Promise((done) => setTimeout(done, 280));
        const t = audio.currentTime;
        if (audio.error || !(t > 0.05) || audio.paused) {
          throw new Error(`lecture figée (t=${t.toFixed(3)}, paused=${audio.paused})`);
        }
        out.ok++;
        out.details.push(`${name}@${t.toFixed(2)}s`);
        audio.pause();
      } catch (err) {
        out.bad.push(`${name}: ${err.message}`);
      } finally {
        audio.remove();
      }
    }
    return out;
  }, samplesToPlay);
  played = playReport.ok;
  for (const bad of playReport.bad) errors.push(`lecture ${bad}`);
} catch (err) {
  errors.push(`navigateur : ${err.message}`);
} finally {
  if (browser) await browser.close().catch(() => {});
  server.close();
}

const result = {
  ok: errors.length === 0 && decoded === files.length && played === samplesToPlay.length,
  decoded,
  files: files.length,
  played,
  expected_played: samplesToPlay.length,
  errors,
};
console.log(JSON.stringify(result));
process.exitCode = result.ok ? 0 : 1;
