// Débogage : extrait les poses d'une vidéo dans Chrome headless avec le code de l'app,
// puis écrit poses + phases en JSON. Usage : node tools/debug_video.mjs <url app> <vidéo> <sortie.json> [ralenti] [play|seek]
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const [url, video, out, speed = '1', mode = 'play'] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
page.on('console', (m) => console.log('[page]', m.text()));
await page.goto(url);
await page.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; i.id = 'f'; document.body.appendChild(i); });
await page.setInputFiles('#f', video);
const res = await page.evaluate(async ([speed, mode]) => {
  const { loadVideo, extractPoses } = await import('./js/pose-browser.js');
  const { analyzeSwing } = await import('./js/core/analyze.js');
  const file = document.getElementById('f').files[0];
  const v = await loadVideo(file);
  if (mode === 'seek') v.requestVideoFrameCallback = undefined;
  const t = performance.now();
  const pose = await extractPoses(v, { speed: Number(speed) });
  const r = analyzeSwing({ ...pose, speed: Number(speed), club: 'fer7', view: 'auto' });
  return { pose, r, ms: performance.now() - t };
}, [speed, mode]);
fs.writeFileSync(out, JSON.stringify(res));
const { pose, r } = res;
console.log('method', pose.method, 'raw', pose.rawCount, 'n', pose.frames.length, 'fps', pose.fps.toFixed(1), 'window', pose.window, 'missing', pose.missing, 'ms', Math.round(res.ms));
console.log('view', r.view, 'conf', r.eventConfidence, 'method', r.eventMethod);
for (const [k, i] of Object.entries(r.events)) console.log(k, i, pose.times[i]);
console.log(r.warnings);
await browser.close();
