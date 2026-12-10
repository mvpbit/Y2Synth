import test from 'node:test';
import assert from 'node:assert/strict';
import { euclidean, normalize, normalizeTrack, changeTrack, stepDuration, DEFAULTS } from '../src/rhythm.mjs';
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
  const result = changeTrack({ tracks: [{ steps: 16, hits: 15, rotate: 15 }] }, 0, 'steps', -12).tracks[0];
  assert.equal(result.steps, 4); assert.equal(result.hits, 4); assert.equal(result.rotate, 3);
  assert.equal(changeTrack(DEFAULTS, 0, 'rotate', -1).tracks[0].rotate, 15);
  assert.equal(normalize({ steps: NaN, hits: Infinity, bpm: -200, voice: 99, volume: 400 }).bpm, 40);
  assert.equal(normalizeTrack({ steps: 1, hits: 900 }).hits, 1);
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

test('independent track edits and legacy migration preserve the other voices', () => {
  const result = changeTrack(DEFAULTS, 1, 'hits', 3);
  assert.equal(result.tracks[1].hits, 5);
  assert.deepEqual(result.tracks[0], DEFAULTS.tracks[0]);
  assert.deepEqual(result.tracks[2], DEFAULTS.tracks[2]);
  assert.equal(DEFAULTS.tracks[1].hits, 2);
  const migrated = normalize({ voice: 2, steps: 7, hits: 3, rotate: 2, bpm: 127, volume: 60 });
  assert.deepEqual(migrated.tracks[2], { steps: 7, hits: 3, rotate: 2 });
  assert.deepEqual(migrated.tracks[0], DEFAULTS.tracks[0]);
  assert.equal(migrated.bpm, 127);
  assert.equal(normalize({ tracks: [null, 'bad', { steps: 0, hits: 99 }] }).tracks[2].hits, 1);
});
test('one clock schedules simultaneous voices and independent 3/4/5-step cycles', () => {
  const calls = [], config = normalize({ bpm: 120, tracks: [3, 4, 5].map(steps => ({ steps, hits: 1, rotate: 0 })) });
  const engine = new RhythmEngine(config, { playVoice: (ctx, output, voice, time) => {
    calls.push({ voice, time }); return { cancel() {} };
  }});
  engine.context = { currentTime: 0 }; engine.state = 'playing'; engine.nextTime = 0.035;
  for (let tick = 0; tick < 60; tick++) {
    engine.context.currentTime = tick * .125;
    engine.schedule();
  }
  assert.deepEqual(calls.slice(0, 3), [0, 1, 2].map(voice => ({ voice, time: .035 })));
  for (let voice = 0; voice < 3; voice++) {
    const notes = calls.filter(note => note.voice === voice);
    assert.equal(notes.length, 60 / (voice + 3));
    notes.forEach((note, i) => assert.ok(Math.abs(note.time - (.035 + i * (voice + 3) * .125)) < 1e-9));
  }
  assert.equal(engine.nextStep, 60);
  engine.setConfig(changeTrack(config, 1, 'steps', 3));
  assert.equal(engine.nextStep, 60, 'editing a track must not restart the shared clock');
});
test('pause resumes all tracks at the first unsounded tick; stop resets every playhead', () => {
  const previousCancel = globalThis.cancelAnimationFrame;
  globalThis.cancelAnimationFrame = () => {};
  try {
    let stopped; let cancelled = 0;
    const engine = new RhythmEngine(DEFAULTS, { onStep: event => { stopped = event; } });
    engine.context = { currentTime: 1 }; engine.nextStep = 10;
    engine.queue = [{ step: 8, time: .9 }, { step: 9, time: 1.05 }];
    engine.notes = [{ cancel() { cancelled++; } }];
    engine.pause(); assert.equal(engine.nextStep, 9); assert.equal(cancelled, 1);
    engine.stop(); assert.equal(engine.nextStep, 0);
    assert.deepEqual(stopped.tracks, Array.from({ length: 3 }, () => ({ step: -1, hit: false })));
  } finally { globalThis.cancelAnimationFrame = previousCancel; }
});
