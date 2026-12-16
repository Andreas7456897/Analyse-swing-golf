// Outils de signal et de géométrie, sans dépendance (navigateur et Node).

// Indices MediaPipe Pose (33 points).
export const LM = {
  nose: 0, lShoulder: 11, rShoulder: 12, lElbow: 13, rElbow: 14,
  lWrist: 15, rWrist: 16, lHip: 23, rHip: 24, lKnee: 25, rKnee: 26,
  lAnkle: 27, rAnkle: 28, lHeel: 29, rHeel: 30, lFoot: 31, rFoot: 32,
};

// Paires gauche/droite à échanger quand on retourne l'image (gaucher).
const SWAPS = [[1, 4], [2, 5], [3, 6], [7, 8], [9, 10], [11, 12], [13, 14], [15, 16],
  [17, 18], [19, 20], [21, 22], [23, 24], [25, 26], [27, 28], [29, 30], [31, 32]];

/**
 * Convertit la sortie brute (coordonnées normalisées) en pixels, comble les trous
 * par interpolation linéaire et lisse légèrement.
 * frames: Array<null | Array<[x, y, z, visibility]>>
 * Retourne Array<Array<{x, y, v}>> (même longueur), ou lève une erreur si trop peu de poses.
 */
export function prepareFrames(raw, width, height, { mirror = false, smoothWin = 1 } = {}) {
  const n = raw.length;
  const valid = raw.filter(Boolean).length;
  if (valid < Math.max(10, n * 0.5)) {
    throw new Error(`Golfeur détecté sur seulement ${valid}/${n} images`);
  }
  let frames = raw.map((f) => f && f.map(([x, y, z, v]) => ({
    x: (mirror ? 1 - x : x) * width, y: y * height, z: z ?? 0, v: v ?? 1,
  })));
  if (mirror) {
    frames = frames.map((f) => {
      if (!f) return f;
      const g = f.slice();
      for (const [a, b] of SWAPS) { g[a] = f[b]; g[b] = f[a]; }
      return g;
    });
  }
  frames = fillGaps(frames);
  frames = fixLeftRightSwaps(frames);
  return smoothWin > 0 ? smoothFrames(frames, smoothWin) : frames;
}

// Groupes de points gauche/droite qui s'échangent ensemble (bras, jambes).
const LIMB_GROUPS = [
  [[11, 12], [13, 14], [15, 16], [17, 18], [19, 20], [21, 22]],
  [[23, 24], [25, 26], [27, 28], [29, 30], [31, 32]],
];

/**
 * Le modèle de pose confond parfois gauche et droite d'une image à l'autre
 * (surtout de dos ou quand les bras se croisent). On garde, pour chaque membre,
 * l'étiquetage le plus continu avec l'image précédente.
 */
export function fixLeftRightSwaps(frames) {
  const out = [frames[0]];
  for (let i = 1; i < frames.length; i++) {
    const prev = out[i - 1];
    const cur = frames[i].slice();
    for (const group of LIMB_GROUPS) {
      let keep = 0, swap = 0;
      for (const [l, r] of group) {
        keep += dist(cur[l], prev[l]) + dist(cur[r], prev[r]);
        swap += dist(cur[l], prev[r]) + dist(cur[r], prev[l]);
      }
      if (swap < keep * 0.6) {
        for (const [l, r] of group) { const t = cur[l]; cur[l] = cur[r]; cur[r] = t; }
      }
    }
    out.push(cur);
  }
  return out;
}

/** Échange gauche/droite sur toutes les images (étiquetage inversé dès le départ). */
export function swapAllLeftRight(frames) {
  return frames.map((f) => {
    const g = f.slice();
    for (const group of LIMB_GROUPS) for (const [l, r] of group) { g[l] = f[r]; g[r] = f[l]; }
    return g;
  });
}

function fillGaps(frames) {
  const n = frames.length;
  const out = frames.slice();
  let prev = -1;
  for (let i = 0; i <= n; i++) {
    if (i < n && !out[i]) continue;
    // Trou entre prev et i
    for (let j = prev + 1; j < i; j++) {
      if (prev < 0) out[j] = out[i];
      else if (i >= n) out[j] = out[prev];
      else {
        const t = (j - prev) / (i - prev);
        out[j] = out[prev].map((p, k) => ({
          x: p.x + (out[i][k].x - p.x) * t, y: p.y + (out[i][k].y - p.y) * t, z: p.z, v: 0,
        }));
      }
    }
    prev = i;
  }
  return out;
}

// Moyenne glissante centrée de demi-largeur w, point par point.
export function smoothFrames(frames, w) {
  const n = frames.length;
  return frames.map((f, i) => f.map((_, k) => {
    let sx = 0, sy = 0, c = 0;
    for (let j = Math.max(0, i - w); j <= Math.min(n - 1, i + w); j++) {
      sx += frames[j][k].x; sy += frames[j][k].y; c++;
    }
    return { x: sx / c, y: sy / c, z: f[k].z, v: f[k].v };
  }));
}

export function smooth1d(a, w) {
  return a.map((_, i) => {
    let s = 0, c = 0;
    for (let j = Math.max(0, i - w); j <= Math.min(a.length - 1, i + w); j++) { s += a[j]; c++; }
    return s / c;
  });
}

export const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const deg = (r) => (r * 180) / Math.PI;

// Angle au sommet b (en degrés, 0–180) formé par a-b-c.
export function jointAngle(a, b, c) {
  const v1 = { x: a.x - b.x, y: a.y - b.y };
  const v2 = { x: c.x - b.x, y: c.y - b.y };
  const n = Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y);
  if (n === 0) return NaN;
  const cos = Math.min(1, Math.max(-1, (v1.x * v2.x + v1.y * v2.y) / n));
  return deg(Math.acos(cos));
}

// Angle (degrés) du segment a→b par rapport à l'horizontale, 0–90, sans signe.
export function angleToHorizontal(a, b) {
  return deg(Math.atan2(Math.abs(b.y - a.y), Math.abs(b.x - a.x)));
}

// Inclinaison signée du segment bas→haut par rapport à la verticale (degrés).
// Positif quand le haut est décalé vers +x. y de l'image va vers le bas.
export function tiltFromVertical(bottom, top) {
  return deg(Math.atan2(top.x - bottom.x, bottom.y - top.y));
}

export function argMin(a, from = 0, to = a.length - 1) {
  let best = from;
  for (let i = from; i <= to; i++) if (a[i] < a[best]) best = i;
  return best;
}

export function argMax(a, from = 0, to = a.length - 1) {
  let best = from;
  for (let i = from; i <= to; i++) if (a[i] > a[best]) best = i;
  return best;
}

export function median(a) {
  const s = a.filter((x) => Number.isFinite(x)).sort((x, y) => x - y);
  if (!s.length) return NaN;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
