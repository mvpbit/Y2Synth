import test from 'node:test';
import assert from 'node:assert/strict';
import { euclidean, normalize, change, stepDuration, DEFAULTS } from '../src/rhythm.mjs';
import { RhythmEngine } from '../src/audio.mjs';

test('all supported rhythms have exact pulse counts and maximally even cyclic gaps', () => {
  for (let steps = 1; steps <= 32; steps++) for (let hits = 0; hits <= steps; hits++) {
    const pattern = euclidean(steps, hits);
    assert.equal(pattern.length, steps);
    assert.equal(pattern.filter(Boolean).length, hits);
    const indices = pattern.flatMap((hit, i) => hit ? [i] : []);
    if (hits) {
      const gaps = indices.map((index, i) => ((indices[(i + 1) % hits] - index + steps) % steps) || steps);
      assert.ok(Math.max(...gaps) - Math.min(...gaps) <= 1, `E(${hits},${steps})`);
    }
    for (let rotation = 0; rotation < steps; rotation++) {
      const rotated = euclidean(steps, hits, rotation);
      assert.deepEqual(rotated, pattern.map((_, i) => pattern[(i - rotation + steps) % steps]));
    }
  }
});
test('known rhythms and silence', () => {
  assert.deepEqual(euclidean(8, 3), [true, false, false, true, false, false, true, false]);
  assert.deepEqual(euclidean(16, 4), Array.from({ length: 16 }, (_, i) => i % 4 === 0));
  assert.ok(euclidean(16, 0).every(x => !x));
  assert.ok(euclidean(16, 16).every(Boolean));
});
test('shrinking a cycle clamps hits, wraps rotation, and never leaves invalid values', () => {
  const result = change({ ...DEFAULTS, steps: 16, hits: 15, rotate: 15 }, 'steps', -12);
  assert.equal(result.steps, 4); assert.equal(result.hits, 4); assert.equal(result.rotate, 3);
  assert.equal(change({ ...DEFAULTS, rotate: 0 }, 'rotate', -1).rotate, 15);
  assert.equal(normalize({ steps: NaN, hits: Infinity, bpm: -200, voice: 99, volume: 400 }).bpm, 40);
  assert.equal(normalize({ steps: 1, hits: 900 }).hits, 1);
});
test('tempo uses sixteenth-note steps, independent of cycle length', () => {
  assert.equal(stepDuration(120), 0.125);
  assert.equal(stepDuration(240), 0.0625);
  assert.equal(stepDuration(40) * 16, 6);
});
test('stop during asynchronous audio resume prevents late playback', async () => {
  let resolveResume;
  const previousCancel = globalThis.cancelAnimationFrame;
  globalThis.cancelAnimationFrame = () => {};
  try {
    const context = { state: 'suspended', currentTime: 0, sampleRate: 100,
      createGain: () => ({ gain: {}, connect() {} }),
      createBuffer: () => ({ getChannelData: () => new Float32Array(30) }),
      resume: () => new Promise(resolve => { resolveResume = () => { context.state = 'running'; resolve(); }; }),
    };
    const engine = new RhythmEngine(DEFAULTS, { contextFactory: () => context });
    const pending = engine.play(); assert.equal(engine.state, 'starting');
    engine.stop(); resolveResume(); await pending;
    assert.equal(engine.state, 'stopped'); assert.equal(engine.nextStep, 0); assert.equal(engine.timer, null);
  } finally { globalThis.cancelAnimationFrame = previousCancel; }
});
