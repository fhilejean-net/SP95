#!/usr/bin/env node
/**
 * Rend une vignette studio par voiture du registre, à partir de son GLB.
 *
 *   npm run dev                                  # Vite sur 127.0.0.1:3000
 *   node --experimental-strip-types scripts/car-thumbs.mjs
 *
 * Le rendu tourne dans Chromium (SwiftShader), pas dans le jeu : le carrousel
 * ne charge ainsi aucune géométrie 3D, seulement des images de quelques Ko.
 * Sortie : public/cars/<id>.webp, fond transparent.
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';
import { CARS } from '../src/game/cars.ts';

const base = process.env.THUMB_BASE ?? 'http://127.0.0.1:3000/';
const out = 'public/cars';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  args: [
    '--no-sandbox',
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--disable-dev-shm-usage',
  ],
});
const page = await browser.newPage({ viewport: { width: 1040, height: 700 } });
page.on('pageerror', (error) => console.error('pageerror:', error.message));
page.on('console', (message) => {
  if (message.type() === 'error') console.error('console:', message.text());
});

await page.goto(new URL('scripts/car-thumbs.html', base).toString(), { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__thumbsReady === true, null, { timeout: 120_000 });
const canvas = page.locator('canvas');

for (const car of CARS) {
  const started = Date.now();
  const url = new URL(car.model, base).toString();
  try {
    await page.evaluate(([source, yaw]) => window.captureCar(source, yaw), [url, car.yaw]);
    const png = await canvas.screenshot({ omitBackground: true });
    await sharp(png)
      .resize(760, 471, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality: 86, alphaQuality: 90, effort: 5 })
      .toFile(`${out}/${car.id}.webp`);
    console.log(`${car.id}: ok (${((Date.now() - started) / 1000).toFixed(1)} s)`);
  } catch (error) {
    console.error(`${car.id}: échec — ${error.message}`);
  }
}

await browser.close();
