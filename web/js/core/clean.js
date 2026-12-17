// Nettoyage des poses brutes avant analyse et affichage.
//
// Le modèle de pose est entraîné sur des corps sans club : il lui arrive de prendre le
// shaft (ou un poteau derrière le joueur) pour un avant-bras, d'où un poignet « parti »
// au bout du club. Or au golf les deux mains tiennent le grip : on s'en sert comme contrainte.

const SH = [11, 12], EL = [13, 14], WR = [15, 16];
const HAND_PTS = [[17, 19, 21], [18, 20, 22]]; // auriculaire, index, pouce de chaque main

/**
 * frames : Array<null | Array<[x, y, z, v]>> en coordonnées normalisées.
 * width, height : taille de la vidéo (pour mesurer des distances réelles).
 * Retourne de nouvelles images corrigées (mêmes dimensions), et le nombre de corrections.
 */
export function cleanPose(frames, width, height, { fps = 30 } = {}) {
  const asp = height / width;
  const d = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * asp);
  let out = frames.map((f) => f && f.map((p) => p.slice()));
  out = medianFilter(out, Math.max(1, Math.round(fps / 60)));

  // Longueurs de bras de référence : les plus grandes valeurs « normales » vues (projection 2D).
  const upper = [[], []], fore = [[], []], shw = [];
  for (const f of out) {
    if (!f) continue;
    shw.push(d(f[11], f[12]));
    for (const s of [0, 1]) { upper[s].push(d(f[SH[s]], f[EL[s]])); fore[s].push(d(f[EL[s]], f[WR[s]])); }
  }
  const q = (a, p) => { const b = [...a].sort((x, y) => x - y); return b[Math.floor((b.length - 1) * p)] || 0; };
  const Lu = [q(upper[0], 0.75), q(upper[1], 0.75)], Lf = [q(fore[0], 0.75), q(fore[1], 0.75)];
  const shoulderW = q(shw, 0.75) || 0.1;
  const maxGap = 0.55 * shoulderW; // deux poignets sur le même grip : jamais plus loin que ça

  let fixes = 0;
  let hands = null; // position des mains à l'image précédente
  for (const f of out) {
    if (!f) continue;
    const L = f[WR[0]], R = f[WR[1]];
    if (d(L, R) > maxGap && hands) {
      // Un des deux poignets est faux : on garde celui qui suit la trajectoire des mains.
      const bad = d(L, hands) > d(R, hands) ? 0 : 1, good = 1 - bad;
      const g = f[WR[good]];
      f[WR[bad]] = [g[0], g[1], g[2], Math.min(g[3], 0.5)];
      for (let k = 0; k < 3; k++) f[HAND_PTS[bad][k]] = f[HAND_PTS[good][k]].slice();
      fixes++;
    }
    // Coudes : remis à une position compatible avec la longueur du bras et de l'avant-bras.
    for (const s of [0, 1]) {
      const S = f[SH[s]], E = f[EL[s]], W = f[WR[s]];
      if (!(Lu[s] && Lf[s])) continue;
      if (d(S, E) > 1.35 * Lu[s] || d(E, W) > 1.35 * Lf[s]) {
        const e = elbowFrom(S, W, Lu[s], Lf[s], E, asp);
        f[EL[s]] = [e[0], e[1], E[2], Math.min(E[3], 0.5)];
        fixes++;
      }
    }
    hands = [(f[15][0] + f[16][0]) / 2, (f[15][1] + f[16][1]) / 2];
  }
  return { frames: out, fixes };
}

// Coude : intersection des cercles (épaule, bras) et (poignet, avant-bras), la plus proche de l'estimation.
function elbowFrom(S, W, lu, lf, guess, asp) {
  const sx = S[0], sy = S[1] * asp, wx = W[0], wy = W[1] * asp;
  const D = Math.hypot(wx - sx, wy - sy) || 1e-6;
  const ux = (wx - sx) / D, uy = (wy - sy) / D;
  if (D >= lu + lf) { const t = lu / (lu + lf); return [sx + ux * D * t, (sy + uy * D * t) / asp]; }
  const a = (lu * lu - lf * lf + D * D) / (2 * D);
  const h = Math.sqrt(Math.max(0, lu * lu - a * a));
  const px = sx + ux * a, py = sy + uy * a;
  const c1 = [px - uy * h, py + ux * h], c2 = [px + uy * h, py - ux * h];
  const gx = guess[0], gy = guess[1] * asp;
  const c = Math.hypot(c1[0] - gx, c1[1] - gy) <= Math.hypot(c2[0] - gx, c2[1] - gy) ? c1 : c2;
  return [c[0], c[1] / asp];
}

// Médiane glissante par coordonnée : supprime les sauts d'une ou deux images.
function medianFilter(frames, half) {
  if (half < 1) return frames;
  const n = frames.length;
  return frames.map((f, i) => {
    if (!f) return f;
    const win = [];
    for (let j = Math.max(0, i - half); j <= Math.min(n - 1, i + half); j++) if (frames[j]) win.push(frames[j]);
    if (win.length < 3) return f;
    return f.map((p, k) => [0, 1, 2].map((c) => med(win.map((w) => w[k][c]))).concat([p[3]]));
  });
}
function med(a) { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; }
