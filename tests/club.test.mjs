import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeYolo, trackClubhead, clubAt } from '../web/js/core/club-track.js';

test('decodeYolo : garde la classe demandée, en coordonnées normalisées, sans doublons', () => {
  const n = 4, rows = 7;
  const d = new Float32Array(rows * n);
  const set = (i, x, y, w, h, c0, c1, c2) => { [x, y, w, h, c0, c1, c2].forEach((v, r) => { d[r * n + i] = v; }); };
  set(0, 320, 320, 20, 20, 0.9, 0.1, 0.0);
  set(1, 322, 321, 22, 20, 0.8, 0.1, 0.0); // doublon de la boîte 0
  set(2, 100, 500, 20, 20, 0.3, 0.6, 0.0); // plutôt un « club »
  set(3, 600, 40, 10, 10, 0.4, 0.0, 0.1);
  const out = decodeYolo(d, [1, rows, n], 0);
  assert.equal(out.length, 2);
  assert.ok(Math.abs(out[0].x - 0.5) < 1e-6 && out[0].c > 0.89);
  assert.ok(Math.abs(out[1].x - 600 / 640) < 1e-6);
});

test('trackClubhead : suit la vraie tête malgré un faux positif loin des mains', () => {
  const samples = [];
  for (let i = 0; i < 30; i++) {
    const a = (i / 29) * Math.PI; // arc de cercle autour des mains
    const hands = { x: 0.5, y: 0.5 };
    const real = { x: 0.5 + 0.3 * Math.cos(a), y: 0.5 + 0.3 * Math.sin(a), c: 0.6 };
    const fake = { x: 0.05, y: 0.05, c: 0.7 }; // poteau, reflet…
    const cands = i === 12 ? [fake] : [fake, real]; // image 12 : la tête manque
    samples.push({ t: i / 30, cands, hands });
  }
  const tr = trackClubhead(samples, { scale: 0.25 });
  assert.equal(tr.length, 30);
  for (let i = 0; i < 30; i++) {
    assert.ok(tr[i], `image ${i} trouvée`);
    assert.ok(tr[i].x > 0.15, `image ${i} : pas le faux positif`);
  }
  assert.ok(tr[12].filled, 'le trou est bouché par interpolation');
});

test('clubAt : interpole entre deux échantillons et refuse les instants trop loin', () => {
  const club = { times: [0, 0.1, 0.2], head: [[0, 0, 0.9], [1, 1, 0.9], null] };
  const p = clubAt(club, 0.05, 0.1);
  assert.ok(Math.abs(p.x - 0.5) < 1e-9 && Math.abs(p.y - 0.5) < 1e-9);
  assert.equal(clubAt(club, 0.6, 0.1), null);
});
