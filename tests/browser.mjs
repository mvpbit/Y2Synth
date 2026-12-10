import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import assert from 'node:assert/strict';

const root = resolve('dist');
const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    // Exercise the real GitHub Pages subdirectory, not just an origin root.
    if (!pathname.startsWith('/Y2Synth/')) { response.writeHead(404).end(); return; }
    const path = resolve(root, `.${pathname.slice('/Y2Synth'.length) === '/' ? '/index.html' : pathname.slice('/Y2Synth'.length)}`);
    if (!path.startsWith(root + '/')) { response.writeHead(403).end(); return; }
    const data = await readFile(path);
    response.writeHead(200, { 'Content-Type': { '.html': 'text/html', '.css': 'text/css', '.mjs': 'text/javascript' }[extname(path)] || 'application/octet-stream' }); response.end(data);
  } catch { response.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/Y2Synth/`;
await mkdir('test-results', { recursive: true });
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1100, height: 1000 } });
const errors = []; page.on('pageerror', error => errors.push(error.message));
page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
try {
  await page.goto(url);
  await page.waitForSelector('.step');
  // Published entry assets and every imported module must use the build version.
  const assets = await page.evaluate(() => ({
    css: document.querySelector('link[rel=stylesheet]').href,
    app: document.querySelector('script[type=module]').src,
    background: getComputedStyle(document.body).backgroundColor,
    modules: performance.getEntriesByType('resource').map(entry => entry.name).filter(name => new URL(name).pathname.endsWith('.mjs')),
  }));
  const version = new URL(assets.css).searchParams.get('v');
  assert.match(version, /^[a-f0-9]{12}$/);
  assert.equal(new URL(assets.app).searchParams.get('v'), version);
  assert.ok(assets.modules.length >= 3);
  for (const module of assets.modules) assert.equal(new URL(module).searchParams.get('v'), version);
  assert.equal(assets.background, 'rgb(247, 246, 242)');
  assert.deepEqual(await page.locator('#display').evaluate(el => [el.offsetWidth, el.offsetHeight]), [480, 360]);
  const track = i => page.locator(`[data-track="${i}"]`);
  assert.equal(await page.locator('.track').count(), 3);
  for (let i = 0; i < 3; i++) {
    assert.equal(await track(i).locator('.step').count(), 16);
    assert.equal(await track(i).locator('.step.hit').count(), [4, 2, 8][i]);
  }
  // One Euclid entry opens an editor; cancel restores the complete track.
  await page.keyboard.press('Enter'); await page.keyboard.press('ArrowDown');
  assert.equal(await page.locator('#value-steps').textContent(), '17');
  await page.keyboard.press('Escape');
  assert.equal(await track(0).locator('.step').count(), 16);
  assert.equal(await page.locator('#euclid-editor').isVisible(), false);
  // Independent Snare length, density and rotation; OK advances within Euclid.
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowUp'); // 15 steps
  await page.keyboard.press('Enter'); await page.keyboard.press('ArrowDown'); // 3 hits
  await page.keyboard.press('Enter'); await page.keyboard.press('ArrowDown'); // rotation 5
  await page.keyboard.press('Enter');
  assert.equal(await track(1).locator('.euclid-value').textContent(), '3 / 15  +5');
  assert.equal(await track(0).locator('.euclid-value').textContent(), '4 / 16  +0');
  assert.equal(await track(2).locator('.euclid-value').textContent(), '8 / 16  +2');
  // Wheel scroll edits the active field; Return restores its snapshot.
  await page.locator('#confirm').click();
  await page.locator('#wheel').hover(); await page.mouse.wheel(0, 30);
  await page.waitForFunction(() => document.querySelector('#value-steps').textContent === '16');
  await page.locator('#back').click();
  assert.equal(await track(1).locator('.step').count(), 15);
  const box = await page.locator('#wheel').boundingBox();
  const point = angle => [box.x + box.width / 2 + Math.cos(angle) * box.width * .43, box.y + box.height / 2 + Math.sin(angle) * box.height * .43];
  await page.mouse.move(...point(-2.4)); await page.mouse.down(); await page.mouse.move(...point(-2.05), { steps: 6 }); await page.mouse.up();
  assert.equal(await track(2).getAttribute('aria-pressed'), 'true');
  await page.locator('#play').click();
  await page.waitForFunction(() => document.querySelector('#transport-status').textContent === 'PLAYING');
  await page.waitForFunction(() => [...document.querySelectorAll('.step.current')].length === 3);
  await page.waitForFunction(() => Number(document.querySelector('.step-readout').textContent) >= 3);
  // Editing one voice while playing leaves all three playheads active.
  await track(2).click(); await page.locator('[data-field="hits"]').click();
  await page.keyboard.press('ArrowDown'); await page.locator('#done').click();
  assert.equal(await track(2).locator('.step.hit').count(), 9);
  assert.equal(await page.locator('#transport-status').textContent(), 'PLAYING');
  await page.locator('#play').click(); assert.equal(await page.locator('#transport-status').textContent(), 'PAUSED');
  const paused = await page.locator('.step-readout').allTextContents(); await page.waitForTimeout(220);
  assert.deepEqual(await page.locator('.step-readout').allTextContents(), paused);
  await page.locator('#play').click(); await page.waitForFunction(() => document.querySelector('#transport-status').textContent === 'PLAYING');
  await page.locator('#stop').click(); assert.equal(await page.locator('#transport-status').textContent(), 'STOPPED');
  assert.deepEqual(await page.locator('.step-readout').allTextContents(), ['—', '—', '—']);
  assert.equal(await page.locator('.step.current').count(), 0);
  // Render actual synthesis through Web Audio; measure sound and silence.
  const audio = await page.evaluate(async () => {
    const { percussion, RhythmEngine } = await import('./src/audio.mjs');
    const values = [];
    for (let voice = 0; voice < 3; voice++) {
      const ctx = new OfflineAudioContext(1, 24000, 48000);
      percussion(ctx, ctx.destination, voice, 0.05);
      const data = (await ctx.startRendering()).getChannelData(0);
      let peak = 0, energy = 0, tail = 0;
      for (let i = 0; i < data.length; i++) { peak = Math.max(peak, Math.abs(data[i])); energy += data[i] ** 2; if (i > 22000) tail += data[i] ** 2; }
      values.push({ voice, peak, energy, tail });
    }
    const ctx = new OfflineAudioContext(1, 24000, 48000);
    const { euclidean } = await import('./src/rhythm.mjs');
    euclidean(16, 0).forEach((hit, step) => { if (hit) percussion(ctx, ctx.destination, 0, step / 100); });
    const silent = (await ctx.startRendering()).getChannelData(0).every(x => x === 0);
    // Render three simultaneous voices through the actual scheduler/mix bus.
    const mixed = new OfflineAudioContext(1, 24000, 48000);
    const engine = new RhythmEngine({ volume: 100, tracks: [0, 1, 2].map(() => ({ steps: 16, hits: 1, rotate: 0 })) });
    engine.context = mixed; engine.master = mixed.createGain(); engine.master.gain.value = .35;
    engine.master.connect(mixed.destination); engine.state = 'playing'; engine.nextTime = .05;
    engine.schedule();
    const simultaneous = engine.notes.length;
    const data = (await mixed.startRendering()).getChannelData(0);
    const mixPeak = data.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);
    return { values, silent, simultaneous, mixPeak };
  });
  for (const result of audio.values) { assert.ok(result.energy > 0.01); assert.ok(result.peak < 1); assert.ok(result.tail < 0.00001); }
  assert.ok(audio.silent); assert.equal(audio.simultaneous, 3); assert.ok(audio.mixPeak > .01 && audio.mixPeak < 1);
  await page.screenshot({ path: 'test-results/desktop.png', fullPage: true });
  // Persistence and no unwanted autoplay after reload.
  await page.waitForTimeout(220); await page.reload(); await page.waitForSelector('.step');
  assert.equal(await track(1).locator('.euclid-value').textContent(), '3 / 15  +5');
  assert.equal(await track(2).locator('.step.hit').count(), 9);
  assert.equal(await page.locator('#transport-status').textContent(), 'STOPPED');
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(100);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const screen = await page.locator('.display-viewport').boundingBox();
    assert.ok(Math.abs(screen.width / screen.height - 4 / 3) < 0.01);
    await page.screenshot({ path: `test-results/mobile-${width}.png`, fullPage: true });
  }
  // The former single-track preset migrates to the matching voice only.
  await page.evaluate(() => {
    localStorage.removeItem('y2synth.euclidean.v2');
    localStorage.setItem('y2synth.euclidean.v1', JSON.stringify({ voice: 1, steps: 7, hits: 3, rotate: 2, bpm: 123 }));
  });
  await page.reload(); await page.waitForSelector('.step');
  assert.equal(await track(1).locator('.euclid-value').textContent(), '3 / 7  +2');
  assert.equal(await track(0).locator('.euclid-value').textContent(), '4 / 16  +0');
  assert.equal(await page.locator('#value-bpm').textContent(), '123');
  assert.deepEqual(errors, []);
  await writeFile('test-results/report.json', JSON.stringify({ passed: true, audio, errors }, null, 2));
  console.log('Browser checks passed: wheel, edit/cancel, transport, actual audio, persistence, 480×360 and mobile.');
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
