import { DEFAULTS, VOICES, normalize, euclidean, change, changeTrack } from './rhythm.mjs';
import { RhythmEngine } from './audio.mjs';

const $ = selector => document.querySelector(selector);
const fields = ['steps', 'hits', 'rotate'];
const storageKey = 'y2synth.euclidean.v2';
let config = normalize(DEFAULTS);
try {
  const saved = JSON.parse(localStorage.getItem(storageKey) || localStorage.getItem('y2synth.euclidean.v1'));
  if (saved && typeof saved === 'object') config = normalize(saved);
} catch { /* Storage is optional. */ }
let selected = 0, editing = false, fieldIndex = 0, snapshot = null, currentStep = -1;
let wheelAngle = 0, saveTimer;
const svgNS = 'http://www.w3.org/2000/svg';
const engine = new RhythmEngine(config, {
  onStep: ({ step }) => { currentStep = step; drawPosition(); },
  onState: state => {
    $('#transport-status').textContent = state.toUpperCase();
    $('#transport-status').dataset.playing = String(state === 'playing');
    $('#play').setAttribute('aria-pressed', String(state === 'playing'));
    $('#audio-caption').textContent = { playing: 'Kick + Snare + Hat', paused: 'Пауза', stopped: 'Нажми Play, чтобы услышать ритм', starting: 'Включаю звук…' }[state];
    announce(state === 'playing' ? 'Три дорожки играют' : state === 'paused' ? 'Пауза' : state === 'stopped' ? 'Стоп' : 'Включаю звук');
  },
});
function announce(text) { $('#announcement').textContent = text; }
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { localStorage.setItem(storageKey, JSON.stringify(config)); } catch {} }, 180);
}
function drawPatterns() {
  document.querySelectorAll('.track').forEach((button, voice) => {
    const track = config.tracks[voice], group = button.querySelector('.step-markers');
    group.replaceChildren();
    euclidean(track.steps, track.hits, track.rotate).forEach((hit, step) => {
      const angle = step / track.steps * Math.PI * 2 - Math.PI / 2;
      const circle = document.createElementNS(svgNS, 'circle');
      for (const [key, value] of Object.entries({ cx: 72 + Math.cos(angle) * 54, cy: 72 + Math.sin(angle) * 54,
        r: track.steps > 24 ? 2.8 : 4, class: `step ${hit ? 'hit' : 'rest'}`, 'data-step': step })) circle.setAttribute(key, value);
      group.append(circle);
    });
    button.querySelector('.euclid-value').textContent = `${track.hits} / ${track.steps}  +${track.rotate}`;
    button.querySelector('svg').setAttribute('aria-label', `${VOICES[voice]}: ${track.hits} ударов, ${track.steps} шагов, сдвиг ${track.rotate}`);
  });
  drawPosition();
}
function drawPosition() {
  document.querySelectorAll('.track').forEach((button, voice) => {
    const step = currentStep >= 0 ? currentStep % config.tracks[voice].steps : -1;
    button.querySelectorAll('.step').forEach(circle => circle.classList.toggle('current', Number(circle.dataset.step) === step));
    button.querySelector('.step-readout').textContent = step >= 0 ? String(step + 1).padStart(2, '0') : '—';
  });
}
function render() {
  document.querySelectorAll('.track').forEach((button, i) => {
    button.classList.toggle('selected', selected === i);
    button.setAttribute('aria-pressed', String(selected === i));
  });
  $('#overview').hidden = editing && selected < 3;
  $('#euclid-editor').hidden = !(editing && selected < 3);
  $('#tempo').classList.toggle('selected', selected === 3);
  $('#tempo').classList.toggle('editing', selected === 3 && editing);
  $('#tempo').setAttribute('aria-pressed', String(selected === 3));
  $('#value-bpm').textContent = config.bpm;
  if (selected < 3) {
    $('#editor-title').textContent = `${VOICES[selected]} / Euclid`;
    fields.forEach((field, i) => {
      $(`#value-${field}`).textContent = config.tracks[selected][field];
      $(`[data-field="${field}"]`).classList.toggle('editing', fieldIndex === i);
      $(`[data-field="${field}"]`).setAttribute('aria-pressed', String(fieldIndex === i));
    });
  }
  $('#selection-hint').textContent = selected < 3 ? `${VOICES[selected]} · OK → Euclid` : editing ? 'Колесо → BPM · OK → готово' : 'Общий темп · OK → изменить';
  $('#mode-label').textContent = editing ? 'EDIT' : 'SELECT';
  $('#control-hint').textContent = editing ? 'OK: NEXT / DONE · RETURN: CANCEL' : 'WHEEL: TRACK · OK: EUCLID';
  $('#volume-readout').textContent = `VOL ${config.volume}`;
  drawPatterns();
}
function update(next) { config = normalize(next); engine.setConfig(config); render(); persist(); }
function turn(direction) {
  if (editing) update(selected < 3 ? changeTrack(config, selected, fields[fieldIndex], direction) : change(config, 'bpm', direction));
  else { selected = Math.max(0, Math.min(3, selected + direction)); render(); }
  wheelAngle += direction * 12; $('#wheel').style.setProperty('--wheel-angle', `${wheelAngle}deg`);
  announce(selected < 3 ? `${VOICES[selected]}: ${editing ? fields[fieldIndex] + ' ' + config.tracks[selected][fields[fieldIndex]] : 'Euclid'}` : `Tempo ${config.bpm}`);
}
function done() { editing = false; snapshot = null; render(); announce('Изменение сохранено'); }
function confirm() {
  if (!editing) { snapshot = normalize(config); editing = true; fieldIndex = 0; }
  else if (selected < 3 && fieldIndex < 2) fieldIndex++;
  else { done(); return; }
  render();
}
function back() {
  if (editing) { const restore = snapshot; editing = false; snapshot = null; update(restore); announce('Изменение отменено'); }
  else { selected = 0; render(); }
}
async function toggle() {
  $('#error').hidden = true;
  try { await engine.toggle(); }
  catch { $('#error').textContent = 'Не удалось включить звук. Нажми Play ещё раз; проверь поддержку Web Audio.'; $('#error').hidden = false; }
}
$('#confirm').addEventListener('click', confirm);
$('#done').addEventListener('click', done);
$('#back').addEventListener('click', back);
$('#previous').addEventListener('click', () => turn(-1));
$('#next').addEventListener('click', () => turn(1));
$('#stop').addEventListener('click', () => engine.stop());
$('#volume-up').addEventListener('click', () => { update(change(config, 'volume', 5)); announce(`Громкость ${config.volume}`); });
$('#volume-down').addEventListener('click', () => { update(change(config, 'volume', -5)); announce(`Громкость ${config.volume}`); });
document.querySelectorAll('.track').forEach((button, i) => button.addEventListener('click', () => {
  if (editing) done();
  selected = i; confirm();
}));
$('#tempo').addEventListener('click', () => {
  if (editing && selected === 3) { done(); return; }
  if (editing) done();
  selected = 3; confirm();
});
fields.forEach((field, i) => $(`[data-field="${field}"]`).addEventListener('click', () => { fieldIndex = i; render(); }));

let holdTimer, longPress = false;
const play = $('#play');
play.addEventListener('pointerdown', event => {
  longPress = false; play.setPointerCapture(event.pointerId);
  holdTimer = setTimeout(() => { longPress = true; engine.stop(); }, 650);
});
play.addEventListener('pointerup', () => clearTimeout(holdTimer));
play.addEventListener('pointercancel', () => { clearTimeout(holdTimer); longPress = true; });
play.addEventListener('lostpointercapture', () => clearTimeout(holdTimer));
play.addEventListener('click', () => { if (!longPress) toggle(); longPress = false; });

const wheel = $('#wheel');
let lastAngle = null, dragDelta = 0, scrollDelta = 0;
const angleAt = event => { const rect = wheel.getBoundingClientRect(); return Math.atan2(event.clientY - rect.top - rect.height / 2, event.clientX - rect.left - rect.width / 2); };
wheel.addEventListener('pointerdown', event => {
  if (event.target.closest('button') || !event.isPrimary) return;
  lastAngle = angleAt(event); dragDelta = 0;
  wheel.classList.add('dragging'); wheel.setPointerCapture(event.pointerId);
});
wheel.addEventListener('pointermove', event => {
  if (lastAngle === null) return;
  const angle = angleAt(event); let delta = angle - lastAngle;
  if (delta > Math.PI) delta -= 2 * Math.PI;
  if (delta < -Math.PI) delta += 2 * Math.PI;
  lastAngle = angle; dragDelta += delta;
  while (Math.abs(dragDelta) >= Math.PI / 16) { const direction = Math.sign(dragDelta); turn(direction); dragDelta -= direction * Math.PI / 16; }
});
const endDrag = () => { lastAngle = null; wheel.classList.remove('dragging'); };
wheel.addEventListener('pointerup', endDrag); wheel.addEventListener('pointercancel', endDrag); wheel.addEventListener('lostpointercapture', endDrag);
wheel.addEventListener('wheel', event => {
  event.preventDefault(); scrollDelta += (event.deltaY || event.deltaX) * (event.deltaMode === 1 ? 16 : 1);
  if (Math.abs(scrollDelta) >= 24) { turn(Math.sign(scrollDelta)); scrollDelta = 0; }
}, { passive: false });
document.addEventListener('keydown', event => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.target.closest('a,input,textarea,select')) return;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) { event.preventDefault(); turn(event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1); }
  else if (event.key === 'Enter' && !event.repeat && !event.target.closest('#play,#stop,#volume-up,#volume-down,#back,#previous,#next,#done')) { event.preventDefault(); confirm(); }
  else if (event.key === ' ' && !event.repeat) { event.preventDefault(); toggle(); }
  else if (event.key === 'Escape') { event.preventDefault(); back(); }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && ['playing', 'starting'].includes(engine.state)) engine.pause();
});
window.addEventListener('pagehide', () => engine.stop());
const viewport = $('.display-viewport');
new ResizeObserver(() => { $('#display').style.transform = `scale(${viewport.clientWidth / 480})`; }).observe(viewport);
render();
