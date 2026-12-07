import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AgXToneMapping, NoColorSpace, SRGBColorSpace, type ToneMapping } from 'three';
import { SCENE_TONE_MAPPING, configureRenderer } from '../src/render/colorPipeline.ts';

test('the renderer is configured for AgX and sRGB', () => {
  // Objet nu : la configuration couleur se teste sans contexte WebGL. Ce test
  // couvre le chemin que makeRenderer appelle réellement, pas seulement la
  // constante : revenir à ACES dans le renderer casse ici.
  const renderer = {
    toneMapping: 0 as ToneMapping,
    toneMappingExposure: 0,
    outputColorSpace: NoColorSpace,
  };
  configureRenderer(renderer);
  assert.equal(SCENE_TONE_MAPPING, AgXToneMapping);
  assert.equal(renderer.toneMapping, AgXToneMapping);
  assert.equal(renderer.toneMappingExposure, 1);
  assert.equal(renderer.outputColorSpace, SRGBColorSpace);
});
