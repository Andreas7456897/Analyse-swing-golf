// Suivi de la tête de club à partir des détections du modèle (une liste de candidats par image).
// On choisit, image par image, la suite de candidats la plus cohérente (programmation dynamique) :
// confiance élevée, petits déplacements entre images proches, et tête de club pas trop loin des mains.

/** Décode la sortie brute YOLO (forme [1, 4 + nc, n]) en candidats d'une classe, triés par confiance. */
export function decodeYolo(data, dims, cls, { minConf = 0.15, maxOut = 5, inSize = 640 } = {}) {
  const [, rows, n] = dims;
  const nc = rows - 4;
  const out = [];
  for (let i = 0; i < n; i++) {
    const c = data[(4 + cls) * n + i];
    if (c < minConf) continue;
    // La classe doit être la plus probable pour cette boîte.
    let best = true;
    for (let k = 0; k < nc; k++) if (k !== cls && data[(4 + k) * n + i] > c) { best = false; break; }
    if (!best) continue;
    out.push({ x: data[i] / inSize, y: data[n + i] / inSize, w: data[2 * n + i] / inSize, h: data[3 * n + i] / inSize, c });
  }
  out.sort((a, b) => b.c - a.c);
  // Suppression des doublons (même objet vu par plusieurs cases du modèle).
  const keep = [];
  for (const b of out) {
    if (keep.some((k) => Math.hypot(k.x - b.x, k.y - b.y) < Math.max(0.5 * Math.max(k.w, k.h), 0.01))) continue;
    keep.push(b);
    if (keep.length >= maxOut) break;
  }
  return keep;
}

/**
 * samples : [{ t, cands: [{x, y, c}] (coordonnées normalisées de la vidéo), hands: {x, y} | null }]
 * scale : longueur de référence en hauteur d'image, par ex. la longueur du tronc.
 * Retourne pour chaque échantillon { x, y, c } ou null (tête non trouvée), lissé.
 */
export function trackClubhead(samples, { scale = 0.25, ar = 1, maxGap = 3 } = {}) {
  const n = samples.length;
  if (!n) return [];
  const MISS = 2.2; // coût d'une image sans tête retenue
  // ar = largeur / hauteur de la vidéo : les distances sont comptées en hauteurs d'image.
  const d = (a, b) => Math.hypot((a.x - b.x) * ar, a.y - b.y) / scale;
  // Coût d'un candidat seul : faible confiance, ou tête trop loin des mains (plus d'1,6 tronc).
  const unary = (s, p) => {
    let u = -Math.log(Math.max(p.c, 1e-3));
    if (s.hands) { const r = d(p, s.hands); if (r > 1.6) u += 3 * (r - 1.6); }
    return u;
  };
  // États : candidats + « absent » (dernier indice).
  const cost = [], back = [];
  for (let i = 0; i < n; i++) {
    const cs = samples[i].cands;
    const ci = new Array(cs.length + 1), bi = new Array(cs.length + 1);
    for (let j = 0; j <= cs.length; j++) {
      const u = j < cs.length ? unary(samples[i], cs[j]) : MISS;
      if (i === 0) { ci[j] = u; bi[j] = -1; continue; }
      const prev = samples[i - 1].cands, pc = cost[i - 1];
      let best = Infinity, arg = -1;
      for (let k = 0; k <= prev.length; k++) {
        let tr = 0;
        if (j < cs.length && k < prev.length) {
          // La tête de club va vite en descente : on tolère un grand saut, mais on pénalise les sauts absurdes.
          const jump = d(cs[j], prev[k]);
          tr = jump > 2.5 ? 4 + jump : 0.4 * jump;
        }
        const v = pc[k] + tr;
        if (v < best) { best = v; arg = k; }
      }
      ci[j] = best + u; bi[j] = arg;
    }
    cost.push(ci); back.push(bi);
  }
  // Remontée du meilleur chemin.
  let j = cost[n - 1].indexOf(Math.min(...cost[n - 1]));
  const path = new Array(n);
  for (let i = n - 1; i >= 0; i--) { path[i] = j; j = back[i][j]; }
  const raw = path.map((k, i) => (k < samples[i].cands.length ? { ...samples[i].cands[k] } : null));
  return smoothTrack(fillGaps(raw, samples.map((s) => s.t), maxGap));
}

// Bouche les trous courts (≤ maxGap images) par interpolation linéaire, en confiance réduite.
export function fillGaps(track, times, maxGap = 3) {
  const out = track.slice();
  let i = 0;
  while (i < out.length) {
    if (out[i]) { i++; continue; }
    let j = i; while (j < out.length && !out[j]) j++;
    const a = out[i - 1], b = out[j];
    if (a && b && j - i <= maxGap) {
      for (let k = i; k < j; k++) {
        const r = (times[k] - times[i - 1]) / (times[j] - times[i - 1] || 1);
        out[k] = { x: a.x + r * (b.x - a.x), y: a.y + r * (b.y - a.y), c: 0.5 * Math.min(a.c, b.c), filled: true };
      }
    }
    i = j;
  }
  return out;
}

// Lissage léger (moyenne pondérée 1-2-1) qui ne traverse pas les trous.
export function smoothTrack(track) {
  return track.map((p, i) => {
    if (!p) return null;
    const a = track[i - 1], b = track[i + 1];
    if (!a || !b) return p;
    return { ...p, x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4 };
  });
}

/** Position de la tête de club à l'instant t (interpolée entre deux échantillons proches). */
export function clubAt(club, t, maxDt = 0.2) {
  if (!club?.times?.length) return null;
  const { times, head } = club;
  let lo = 0, hi = times.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (times[m] < t) lo = m + 1; else hi = m; }
  const b = head[lo], a = lo > 0 ? head[lo - 1] : null;
  if (a && b && times[lo] >= t && t >= times[lo - 1]) {
    const r = (t - times[lo - 1]) / (times[lo] - times[lo - 1] || 1);
    return { x: a[0] + r * (b[0] - a[0]), y: a[1] + r * (b[1] - a[1]), c: Math.min(a[2], b[2]) };
  }
  const k = b && Math.abs(times[lo] - t) <= maxDt ? lo : a && Math.abs(times[lo - 1] - t) <= maxDt ? lo - 1 : -1;
  return k < 0 ? null : { x: head[k][0], y: head[k][1], c: head[k][2] };
}
