export const VOICES = ['Kick', 'Snare', 'Hi-hat'];
export const DEFAULTS = Object.freeze({ steps: 16, hits: 5, rotate: 0, bpm: 110, voice: 0, volume: 45 });
const integer = (value, fallback) => Number.isFinite(Number(value)) ? Math.round(Number(value)) : fallback;
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function normalize(input = {}) {
  const steps = clamp(integer(input.steps, DEFAULTS.steps), 1, 32);
  return {
    steps,
    hits: clamp(integer(input.hits, DEFAULTS.hits), 0, steps),
    rotate: ((integer(input.rotate, 0) % steps) + steps) % steps,
    bpm: clamp(integer(input.bpm, DEFAULTS.bpm), 40, 240),
    voice: clamp(integer(input.voice, 0), 0, VOICES.length - 1),
    volume: clamp(integer(input.volume, DEFAULTS.volume), 0, 100),
  };
}

// A Euclidean distribution, rotated clockwise. Step zero is at twelve o'clock.
// Exactly `hits` pulses; cyclic inter-onset gaps differ by at most one step.
export function euclidean(steps, hits, rotate = 0) {
  const c = normalize({ steps, hits, rotate });
  return Array.from({ length: c.steps }, (_, i) => {
    const source = (i - c.rotate + c.steps) % c.steps;
    return (source * c.hits) % c.steps < c.hits;
  });
}

export const stepDuration = bpm => 60 / clamp(bpm, 40, 240) / 4;
export function change(config, field, delta) {
  if (field === 'rotate') return normalize({ ...config, rotate: config.rotate + delta });
  const bounds = { steps: [1, 32], hits: [0, config.steps], bpm: [40, 240], voice: [0, 2], volume: [0, 100] };
  if (!bounds[field]) return normalize(config);
  return normalize({ ...config, [field]: clamp(config[field] + delta, ...bounds[field]) });
}
