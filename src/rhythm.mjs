export const VOICES = ['Kick', 'Snare', 'Hat'];
export const DEFAULTS = Object.freeze({ bpm: 110, volume: 45, tracks: Object.freeze([
  Object.freeze({ steps: 16, hits: 4, rotate: 0 }),
  Object.freeze({ steps: 16, hits: 2, rotate: 4 }),
  Object.freeze({ steps: 16, hits: 8, rotate: 2 }),
]) });
const integer = (value, fallback) => value != null && Number.isFinite(Number(value)) ? Math.round(Number(value)) : fallback;
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function normalizeTrack(input = {}, fallback = DEFAULTS.tracks[0]) {
  input = input && typeof input === 'object' ? input : {};
  const steps = clamp(integer(input.steps, fallback.steps), 1, 32);
  return { steps, hits: clamp(integer(input.hits, fallback.hits), 0, steps),
    rotate: ((integer(input.rotate, fallback.rotate) % steps) + steps) % steps };
}
export function normalize(input = {}) {
  input = input && typeof input === 'object' ? input : {};
  const tracks = DEFAULTS.tracks.map((fallback, i) => normalizeTrack(input.tracks?.[i], fallback));
  // Keep the user's old single-voice rhythm on its corresponding new track.
  if (!Array.isArray(input.tracks) && 'steps' in input) {
    tracks[clamp(integer(input.voice, 0), 0, 2)] = normalizeTrack(input);
  }
  return { bpm: clamp(integer(input.bpm, DEFAULTS.bpm), 40, 240),
    volume: clamp(integer(input.volume, DEFAULTS.volume), 0, 100), tracks };
}
// A Euclidean distribution, rotated clockwise. Step zero is at twelve o'clock.
export function euclidean(steps, hits, rotate = 0) {
  const c = normalizeTrack({ steps, hits, rotate });
  return Array.from({ length: c.steps }, (_, i) => {
    const source = (i - c.rotate + c.steps) % c.steps;
    return (source * c.hits) % c.steps < c.hits;
  });
}
export const stepDuration = bpm => 60 / clamp(bpm, 40, 240) / 4;
export function changeTrack(config, index, field, delta) {
  const next = normalize(config), track = next.tracks[index];
  if (!track || !['steps', 'hits', 'rotate'].includes(field)) return next;
  next.tracks[index] = normalizeTrack({ ...track, [field]: track[field] + delta });
  return next;
}
export function change(config, field, delta) {
  const next = normalize(config);
  if (field === 'bpm' || field === 'volume') next[field] += delta;
  return normalize(next);
}
