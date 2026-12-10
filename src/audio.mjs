import { normalize, euclidean, stepDuration } from './rhythm.mjs';

// Synthesized percussion: no samples, external models or network requests.
export function percussion(context, output, voice, time, accent = 1, noiseBuffer) {
  const sources = [];
  const transient = context.createGain();
  transient.connect(output);
  const nodes = [transient];
  let remaining = 0;
  const register = (source, end) => {
    sources.push(source); remaining++;
    source.onended = () => {
      source.disconnect();
      if (--remaining === 0) nodes.forEach(node => node.disconnect());
    };
    source.start(time); source.stop(end);
  };
  const envelope = (gain, peak, length) => {
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(peak * accent, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + length);
  };
  if (voice === 0) {
    const osc = context.createOscillator();
    osc.frequency.setValueAtTime(145, time);
    osc.frequency.exponentialRampToValueAtTime(45, time + 0.11);
    envelope(transient, 0.8, 0.32);
    osc.connect(transient); register(osc, time + 0.34);
  } else {
    if (!noiseBuffer) {
      noiseBuffer = context.createBuffer(1, Math.ceil(context.sampleRate * 0.3), context.sampleRate);
      const samples = noiseBuffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    }
    const noise = context.createBufferSource(); noise.buffer = noiseBuffer;
    const filter = context.createBiquadFilter(); nodes.push(filter);
    filter.type = 'highpass'; filter.frequency.value = voice === 1 ? 1200 : 6500;
    noise.connect(filter); filter.connect(transient);
    envelope(transient, voice === 1 ? 0.42 : 0.25, voice === 1 ? 0.16 : 0.045);
    register(noise, time + (voice === 1 ? 0.19 : 0.065));
    if (voice === 1) {
      const osc = context.createOscillator(), body = context.createGain(); nodes.push(body);
      osc.type = 'triangle'; osc.frequency.setValueAtTime(185, time);
      osc.frequency.exponentialRampToValueAtTime(120, time + 0.08);
      envelope(body, 0.22, 0.09);
      osc.connect(body); body.connect(output); register(osc, time + 0.11);
    }
  }
  return { cancel(at = context.currentTime) { for (const source of sources) { try { source.stop(at); } catch {} } } };
}

export class RhythmEngine {
  constructor(config, { onStep = () => {}, onState = () => {}, contextFactory, playVoice = percussion } = {}) {
    this.playVoice = playVoice; this.setConfig(config); this.onStep = onStep; this.onState = onState;
    this.contextFactory = contextFactory || (() => new (window.AudioContext || window.webkitAudioContext)());
    this.state = 'stopped'; this.epoch = 0; this.nextStep = 0; this.nextTime = 0;
    this.queue = []; this.notes = []; this.timer = null; this.frame = null;
  }
  setConfig(config) {
    this.config = normalize(config);
    this.patterns = this.config.tracks.map(track => euclidean(track.steps, track.hits, track.rotate));
    if (this.master) this.master.gain.setTargetAtTime(this.config.volume / 100 * 0.35, this.context.currentTime, 0.015);
  }
  announce(state) { this.state = state; this.onState(state); }
  async play() {
    if (this.state === 'playing' || this.state === 'starting') return;
    const epoch = ++this.epoch;
    this.announce('starting');
    try {
      if (!this.context) {
        this.context = this.contextFactory();
        this.master = this.context.createGain();
        this.master.gain.value = this.config.volume / 100 * 0.35;
        this.master.connect(this.context.destination);
        this.noise = this.context.createBuffer(1, Math.ceil(this.context.sampleRate * 0.3), this.context.sampleRate);
        const samples = this.noise.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      }
      await this.context.resume();
      if (epoch !== this.epoch) return;
      if (this.context.state !== 'running') throw new Error('Audio could not start. Press Play again.');
      this.nextTime = this.context.currentTime + 0.035;
      this.announce('playing'); this.schedule();
      this.timer = setInterval(() => this.schedule(), 25);
      this.draw();
    } catch (error) {
      if (epoch === this.epoch) this.announce('stopped');
      throw error;
    }
  }
  schedule() {
    if (this.state !== 'playing') return;
    const now = this.context.currentTime;
    // Never burst a backlog after an interrupted/background timer.
    if (this.nextTime < now - 0.05) this.nextTime = now + 0.02;
    this.notes = this.notes.filter(note => note.until > now);
    while (this.nextTime < now + 0.075) {
      const step = this.nextStep, time = this.nextTime;
      const tracks = this.config.tracks.map((track, voice) => {
        const position = step % track.steps, hit = this.patterns[voice][position];
        if (hit) {
          const note = this.playVoice(this.context, this.master, voice, time, position === 0 ? 1 : 0.85, this.noise);
          this.notes.push({ ...note, until: time + 0.4 });
        }
        return { step: position, hit };
      });
      this.queue.push({ step, time, tracks });
      this.nextStep = step + 1;
      this.nextTime += stepDuration(this.config.bpm);
    }
  }
  draw() {
    if (this.state !== 'playing') return;
    let latest;
    while (this.queue.length && this.queue[0].time <= this.context.currentTime) latest = this.queue.shift();
    if (latest) this.onStep(latest);
    this.frame = requestAnimationFrame(() => this.draw());
  }
  pause(reset = false) {
    ++this.epoch; clearInterval(this.timer); cancelAnimationFrame(this.frame);
    this.timer = null; this.frame = null;
    // Resume from the first step that has not yet sounded, even if scheduled.
    const future = this.queue.find(event => event.time > (this.context?.currentTime ?? 0));
    if (future) this.nextStep = future.step;
    for (const note of this.notes) note.cancel();
    this.notes = []; this.queue = [];
    if (reset) { this.nextStep = 0; this.onStep({ step: -1, tracks: this.config.tracks.map(() => ({ step: -1, hit: false })) }); }
    this.announce(reset ? 'stopped' : 'paused');
  }
  stop() { this.pause(true); }
  toggle() { return this.state === 'playing' || this.state === 'starting' ? this.pause() : this.play(); }
}
