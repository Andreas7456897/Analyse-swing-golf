import { chromium } from 'playwright-core';
const [url, out] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const errs = []; p.on('console', (m) => m.type() === 'error' && errs.push(m.text())); p.on('pageerror', (e) => errs.push(String(e)));
// La base IndexedDB n'existe que dans le profil du test e2e : on refait une analyse rapide.
await p.goto(url + '#/new');
await p.setInputFiles('#file', 'tests/fixtures/golfdb_test_video.mp4');
await p.click('[data-club="driver"]'); await p.click('[data-speed="1"]'); await p.click('#go');
await p.waitForURL(/#\/result\//, { timeout: 300000 }); await p.waitForTimeout(2000);
for (const ph of ['address', 'top', 'middown', 'impact']) {
  await p.click(`[data-ph="${ph}"]`); await p.waitForTimeout(900);
  await p.locator('#cv').screenshot({ path: `${out}/cv-${ph}.png` });
}
console.log(errs.length ? errs : 'ok'); await b.close();
