// Repère où se trouve le swing dans une vidéo longue (ralenti iPhone, plusieurs secondes
// d'attente), à partir d'un premier passage rapide à faible cadence.

/**
 * times : instants (s) ; frames : poses normalisées ([x, y, z, v] × 33) ou null.
 * Retourne [début, fin] en secondes : la zone de mouvement des mains autour du pic,
 * élargie de `margin` secondes de chaque côté et limitée à `maxSpan` secondes.
 */
export function findSwingWindow(times, frames, { margin = 1.5, maxSpan = 24, minSpan = 4 } = {}) {
  const hands = frames.map((f) => (f ? { x: (f[15][0] + f[16][0]) / 2, y: (f[15][1] + f[16][1]) / 2 } : null));
  const speed = hands.map((h, i) => {
    const p = hands[i - 1];
    return h && p ? Math.hypot(h.x - p.x, h.y - p.y) / Math.max(1e-3, times[i] - times[i - 1]) : 0;
  });
  const end = times[times.length - 1];
  let peak = 0;
  for (let i = 1; i < speed.length; i++) if (speed[i] > speed[peak]) peak = i;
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
  let t0 = Math.max(0, times[extend(peak, -1)] - margin);
  let t1 = Math.min(end, times[extend(peak, 1)] + margin);
  if (t1 - t0 < minSpan) { const c = (t0 + t1) / 2; t0 = Math.max(0, c - minSpan / 2); t1 = Math.min(end, t0 + minSpan); }
  if (t1 - t0 > maxSpan) { // on garde la zone la plus proche du pic
    const tp = times[peak];
    t0 = Math.max(0, tp - maxSpan * 0.6); t1 = Math.min(end, t0 + maxSpan);
  }
  return [t0, t1];
}
