// Test de bout en bout dans Chrome headless : envoi d'une vidéo -> écran résultat.
// Usage : node tests/e2e.mjs <url> <video> <dossier captures> [facteur de ralenti 1|4|8]
import { chromium } from 'playwright-core';
const [url, video, out, speed = '1'] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(url + '#/');
await page.screenshot({ path: `${out}/1-accueil.png` });
await page.goto(url + '#/new');
await page.screenshot({ path: `${out}/2a-nouveau-vide.png` });
await page.setInputFiles('#file', video);
await page.click('[data-club="driver"]');
await page.click(`[data-speed="${speed}"]`);
await page.screenshot({ path: `${out}/2-nouveau.png`, fullPage: true });
await page.click('#go');
await page.waitForTimeout(4000);
await page.screenshot({ path: `${out}/3-analyse.png` });
await page.waitForURL(/#\/result\//, { timeout: 240000 });
await page.waitForTimeout(2500);
const info = await page.evaluate(async () => {
  const store = await import('./js/store.js');
  const [x] = await store.listAnalyses();
  const a = await store.getAnalysis(x.id);
  return { events: a.events, times: Object.fromEntries(Object.entries(a.events).map(([k, i]) => [k, a.pose.times[i]?.toFixed(2)])), n: a.pose.times.length, fps: a.pose.fps, speed: a.speed, conf: a.eventConfidence, tempo: a.metrics.find((m) => m.id === 'tempo')?.value, club: a.clubTrack && { found: a.clubTrack.found, n: a.clubTrack.n } };
});
console.log('Analyse :', JSON.stringify(info));
await page.screenshot({ path: `${out}/4-coach.png`, fullPage: true });
await page.click('[data-tab="metrics"]');
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}/5-mesures.png`, fullPage: true });
await page.click('[data-ph="top"]');
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/6-sommet.png` });
for (const ph of ['address', 'midback', 'middown', 'impact']) { await page.click(`[data-ph="${ph}"]`); await page.waitForTimeout(800); await page.screenshot({ path: `${out}/6-${ph}.png` }); }
// Recalage manuel : on avance de 2 images et on replace le sommet.
await page.click('.adjust summary');
await page.click('#next'); await page.waitForTimeout(300); await page.click('#next'); await page.waitForTimeout(300);
await page.click('#setph');
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/6b-recale.png`, fullPage: true });
if (!(await page.$('#resetph'))) errors.push('recalage manuel : bouton « revenir » absent');
await page.click('[data-tab="more"]');
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}/7-plus.png`, fullPage: true });
await page.goto(url + '#/history');
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/8-progres.png`, fullPage: true });
await page.goto(url + '#/settings');
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}/9-reglages.png`, fullPage: true });
await page.goto(url + '#/');
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}/10-accueil-apres.png`, fullPage: true });
console.log('Erreurs console :', errors.length ? errors : 'aucune');
await browser.close();
