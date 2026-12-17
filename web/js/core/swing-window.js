// Repère où se trouve le swing dans une vidéo longue (ralenti iPhone, plusieurs secondes
// d'attente), à partir d'un premier passage rapide à faible cadence.

/**
 * times : instants (s) ; frames : poses normalisées ([x, y, z, v] × 33) ou null.
 * Retourne [début, fin] en secondes : la zone de mouvement des mains autour du pic,
 * élargie de `margin` secondes de chaque côté et limitée à `maxSpan` secondes.
 */
export function findSwingWindow(times, frames, { margin = 1.5, maxSpan = 24, minSpan = 4 } = {}) {
  const raw = frames.map((f) => (f ? { x: (f[15][0] + f[16][0]) / 2, y: (f[15][1] + f[16][1]) / 2 } : null));
  // Médiane sur 3 échantillons : un poignet mal placé sur une seule image ne crée pas de faux pic.
  const med3 = (a, b, c) => a + b + c - Math.min(a, b, c) - Math.max(a, b, c);
  const hands = raw.map((h, i) => {
    const p = raw[i - 1], q = raw[i + 1];
    return h && p && q ? { x: med3(p.x, h.x, q.x), y: med3(p.y, h.y, q.y) } : h;
  });
  const speed = hands.map((h, i) => {
    const p = hands[i - 1];
    return h && p ? Math.hypot(h.x - p.x, h.y - p.y) / Math.max(1e-3, times[i] - times[i - 1]) : 0;
  });
  const end = times[times.length - 1];
  // Pic = mains qui descendent le plus vite (la descente du swing), pas un geste quelconque.
  let peak = 0;
  const down = (i) => (hands[i] && hands[i - 1] && hands[i].y > hands[i - 1].y ? speed[i] : 0);
  for (let i = 1; i < speed.length; i++) if (down(i) > down(peak)) peak = i;
  if (down(peak) === 0) for (let i = 1; i < speed.length; i++) if (speed[i] > speed[peak]) peak = i;
  if (speed[peak] === 0) return [0, Math.min(end, maxSpan)];
  // Zone de mouvement : on s'étend tant que les mains bougent (au-delà de 10 % du pic),
  // en tolérant de courtes pauses (le sommet du backswing, le finish).
  const thr = speed[peak] * 0.1;
  const extend = (from, dir) => {
    let i = from, quiet = 0;
    while (i + dir >= 0 && i + dir < speed.length && quiet < 3) {
      i += dir;
      quiet = speed[i] > thr ? 0 : quiet + 1;
    }
    return i;
  };
  // Marges larges (au moins la moitié de la zone de mouvement) : couper l'adresse ou le finish
  // coûte bien plus cher que d'analyser quelques secondes de trop.
  const a0 = times[extend(peak, -1)], a1 = times[extend(peak, 1)];
  const extra = Math.max(margin, 0.5 * (a1 - a0));
  let t0 = Math.max(0, a0 - 1.5 * extra);
  let t1 = Math.min(end, a1 + extra);
  if (t1 - t0 < minSpan) { const c = (t0 + t1) / 2; t0 = Math.max(0, c - minSpan / 2); t1 = Math.min(end, t0 + minSpan); }
  if (t1 - t0 > maxSpan) { // on garde la zone la plus proche du pic
    const tp = times[peak];
    t0 = Math.max(0, tp - maxSpan * 0.6); t1 = Math.min(end, t0 + maxSpan);
  }
  return [t0, t1];
}
