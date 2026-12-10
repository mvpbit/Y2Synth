import { DEFAULTS, VOICES, normalize, euclidean, change } from './rhythm.mjs';
import { RhythmEngine } from './audio.mjs';

const $ = selector => document.querySelector(selector);
const fields = ['steps', 'hits', 'rotate', 'bpm', 'voice'];
const storageKey = 'y2synth.euclidean.v1';
let config = { ...DEFAULTS };
try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (saved && typeof saved === 'object') config = normalize(saved);
} catch { /* Private browsing and malformed storage must not prevent playback. */ }
let selected = 0, editing = false, snapshot = null, currentStep = -1, currentHit = false;
let wheelAngle = 0, saveTimer;
const svgNS = 'http://www.w3.org/2000/svg';
const engine = new RhythmEngine(config, {
  onStep: ({ step, hit }) => { currentStep = step; currentHit = hit; drawPosition(); },
  onState: state => {
    $('#transport-status').textContent = state.toUpperCase();
    $('#transport-status').dataset.playing = String(state === 'playing');
    $('#play').setAttribute('aria-pressed', String(state === 'playing'));
    $('#audio-caption').textContent = { playing: 'Ритм играет', paused: 'Пауза', stopped: 'Нажми Play, чтобы услышать ритм', starting: 'Включаю звук…' }[state];
    announce(state === 'playing' ? 'Ритм играет' : state === 'paused' ? 'Пауза' : state === 'stopped' ? 'Стоп' : 'Включаю звук');
  },
});

function announce(text) { $('#announcement').textContent = text; }
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { localStorage.setItem(storageKey, JSON.stringify(config)); } catch {} }, 180);
}
function drawPattern() {
  const pattern = euclidean(config.steps, config.hits, config.rotate);
  const group = $('#step-markers'); group.replaceChildren();
  pattern.forEach((hit, step) => {
    const angle = step / config.steps * Math.PI * 2 - Math.PI / 2;
    const x = 125 + Math.cos(angle) * 90, y = 118 + Math.sin(angle) * 90;
    const circle = document.createElementNS(svgNS, 'circle');
    for (const [key, value] of Object.entries({ cx: x, cy: y, r: config.steps > 24 ? 4.5 : 6, class: `step ${hit ? 'hit' : 'rest'}`, 'data-step': step })) circle.setAttribute(key, value);
    group.append(circle);
    if (step === 0) {
      const label = document.createElementNS(svgNS, 'text');
      label.setAttribute('x', x); label.setAttribute('y', y - 14); label.setAttribute('text-anchor', 'middle'); label.setAttribute('class', 'step-zero-label'); label.textContent = '1'; group.append(label);
    }
  });
  $('#pattern').setAttribute('aria-label', `${config.hits} ударов на ${config.steps} шагах, сдвиг ${config.rotate}. ${pattern.map(x => x ? '●' : '·').join(' ')}`);
  $('#pattern-name').textContent = `E(${config.hits},${config.steps}) · +${config.rotate}`;
  $('#voice-label').textContent = VOICES[config.voice].toUpperCase();
  drawPosition();
}
function drawPosition() {
  const step = currentStep >= 0 ? currentStep % config.steps : -1;
  document.querySelectorAll('.step').forEach(circle => circle.classList.toggle('current', Number(circle.dataset.step) === step));
  $('#step-readout').textContent = `${step >= 0 ? String(step + 1).padStart(2, '0') : '—'} / ${config.steps}`;
  $('#voice-label').style.opacity = currentHit && engine.state === 'playing' ? '1' : '.8';
}
function render() {
  fields.forEach((field, i) => {
    $(`#value-${field}`).textContent = field === 'voice' ? VOICES[config.voice] : config[field];
    const button = $(`[data-field="${field}"]`);
    button.classList.toggle('selected', i === selected);
    button.classList.toggle('editing', i === selected && editing);
    button.setAttribute('aria-pressed', String(i === selected));
    button.setAttribute('aria-description', `${field === 'voice' ? VOICES[config.voice] : config[field]}${i === selected && editing ? ', редактирование' : ''}`);
  });
  $('#mode-label').textContent = editing ? 'EDIT' : 'SELECT';
  $('#control-hint').textContent = editing ? 'OK: DONE · RETURN: CANCEL' : 'WHEEL: MOVE · OK: EDIT';
  $('#volume-readout').textContent = `VOL ${config.volume}`;
  drawPattern();
}
function update(next) { config = normalize(next); engine.setConfig(config); render(); persist(); }
function turn(direction) {
  if (editing) update(change(config, fields[selected], direction));
  else { selected = Math.max(0, Math.min(fields.length - 1, selected + direction)); render(); }
  wheelAngle += direction * 12; $('#wheel').style.setProperty('--wheel-angle', `${wheelAngle}deg`);
  announce(`${fields[selected]}: ${fields[selected] === 'voice' ? VOICES[config.voice] : config[fields[selected]]}`);
}
function confirm() {
  if (!editing) snapshot = { ...config };
  editing = !editing; render();
  announce(editing ? `Изменение ${fields[selected]}` : 'Изменение сохранено');
}
function back() {
  if (editing) { editing = false; update(snapshot); snapshot = null; announce('Изменение отменено'); }
  else { selected = 0; render(); }
}
async function toggle() {
  $('#error').hidden = true;
  try { await engine.toggle(); }
  catch { $('#error').textContent = 'Не удалось включить звук. Нажми Play ещё раз; проверь, что браузер поддерживает Web Audio.'; $('#error').hidden = false; }
}
$('#confirm').addEventListener('click', confirm);
$('#back').addEventListener('click', back);
$('#previous').addEventListener('click', () => turn(-1));
$('#next').addEventListener('click', () => turn(1));
$('#stop').addEventListener('click', () => engine.stop());
$('#volume-up').addEventListener('click', () => { update(change(config, 'volume', 5)); announce(`Громкость ${config.volume}`); });
$('#volume-down').addEventListener('click', () => { update(change(config, 'volume', -5)); announce(`Громкость ${config.volume}`); });
document.querySelectorAll('.parameter').forEach((button, i) => {
  button.addEventListener('click', () => {
    if (selected === i) confirm();
    else { selected = i; editing = true; snapshot = { ...config }; render(); }
  });
});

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
  else if (event.key === 'Enter' && !event.repeat && !event.target.closest('#play,#stop,#volume-up,#volume-down,#back,#previous,#next')) { event.preventDefault(); confirm(); }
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
