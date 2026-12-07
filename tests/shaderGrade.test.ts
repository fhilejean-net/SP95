import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AgXToneMapping } from 'three';
import { GRADE_SHADER, SCENE_TONE_MAPPING } from '../src/render/shaderGrade.ts';

test('the scene renders through AgX, not ACES', () => {
  // ACES ramenait les ciels au cyan et les carrosseries chaudes à l'orange :
  // c'est ce que la demande a fait disparaître. La constante est la seule
  // source du renderer, donc ce test garde le look en place.
  assert.equal(SCENE_TONE_MAPPING, AgXToneMapping);
});

test('the grade pass follows the renderer tone mapping instead of hardcoding one', () => {
  const source = GRADE_SHADER.fragmentShader;
  // `toneMapping()` est l'alias injecté par three pour le tone mapping du
  // renderer. Le rendu direct et la passe couleur ne peuvent pas diverger.
  assert.match(source, /toneMapping\(\s*linear\s*\)/);
  for (const name of ['ACESFilmicToneMapping', 'AgXToneMapping', 'NeutralToneMapping']) {
    assert.ok(!source.includes(name), `${name} must come from the renderer, not the pass`);
  }
});

test('the grade desaturates highlights and protects saturated colours', () => {
  const source = GRADE_SHADER.fragmentShader;
  // Sans ces deux garde-fous, saturation > 1 pousse ciels et carrosseries au
  // fluo : c'est exactement le défaut que les profils doivent éviter.
  assert.match(source, /smoothstep\(\s*0\.7,\s*1\.0,\s*luma\s*\)/);
  assert.match(source, /smoothstep\(\s*0\.08,\s*0\.55,\s*chroma\s*\)/);
  assert.match(source, /uHighlight/);
});
