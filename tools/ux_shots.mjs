// Captures de la vidéo annotée (normal + plein écran) après analyse d'une vidéo.
// Usage : node tools/ux_shots.mjs <url> <video> <dossier> [ralenti]
import { chromium } from 'playwright-core';
const [url, video, out, speed = '1'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
const errs = []; p.on('console', (m) => m.type() === 'error' && errs.push(m.text())); p.on('pageerror', (e) => errs.push(String(e)));
await p.goto(url + '#/new');
await p.setInputFiles('#file', video);
await p.click('[data-club="fer7"]').catch(() => p.click('[data-club="driver"]')); await p.click(`[data-speed="${speed}"]`); await p.click('#go');
await p.waitForURL(/#\/result\//, { timeout: 560000 }); await p.waitForTimeout(2000);
await p.screenshot({ path: `${out}/page.png` });
for (const ph of ['address', 'top', 'impact', 'finish']) {
  await p.click(`[data-ph="${ph}"]`); await p.waitForTimeout(900);
  await p.locator('#cv').screenshot({ path: `${out}/cv-${ph}.png` });
}
// Image entre deux phases (mi-descente + 2) : les étiquettes doivent s'effacer.
await p.click('#fsbtn'); await p.waitForTimeout(600);
await p.click('[data-ph="impact"]'); await p.waitForTimeout(900);
await p.screenshot({ path: `${out}/fs-impact.png` });
await p.click('#skel'); await p.waitForTimeout(400);
await p.screenshot({ path: `${out}/fs-impact-skel.png` });
// Arrêt automatique : on lance 3 images avant l'impact, la vidéo doit se figer sur l'impact.
await p.click('#skel'); await p.click('[data-ph="impact"]'); await p.waitForTimeout(500);
for (let k = 0; k < 3; k++) { await p.click('#prev'); await p.waitForTimeout(250); }
await p.click('#play'); await p.waitForTimeout(1000);
const hold = await p.evaluate(() => ({ paused: document.querySelector('#vd').paused, btn: document.querySelector('#play').textContent }));
console.log('arrêt automatique :', JSON.stringify(hold));
await p.screenshot({ path: `${out}/fs-hold.png` });
console.log(errs.length ? errs : 'ok'); await b.close();
