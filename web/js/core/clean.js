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
  // Échelle indépendante de la vue (de derrière, les épaules se superposent) : longueur du tronc.
  const torso = q(out.filter(Boolean).map((f) => d([(f[11][0] + f[12][0]) / 2, (f[11][1] + f[12][1]) / 2], [(f[23][0] + f[24][0]) / 2, (f[23][1] + f[24][1]) / 2])), 0.75) || shoulderW;
  const maxGap = 0.45 * torso; // deux poignets sur le même grip : jamais plus loin que ça

  // Poignets : passe avant et passe arrière, chaque poignet comparé à sa propre trajectoire
  // prédite (position + vitesse) et à la longueur de son avant-bras. On ne corrige que si les
  // deux passes désignent le même poignet fautif ; sinon les mains sont marquées peu fiables.
  const fwd = wristPass(out, [...out.keys()], d, maxGap, torso, Lf);
  const bwd = wristPass(out, [...out.keys()].reverse(), d, maxGap, torso, Lf);
  let fixes = 0;
  for (let i = 0; i < out.length; i++) {
    const f = out[i];
    if (!f || fwd[i] == null) continue;
    // Passes en désaccord : on tranche par la visibilité si elle est nettement différente.
    const vdiff = f[WR[0]][3] - f[WR[1]][3];
    const pick = fwd[i] === bwd[i] ? fwd[i] : Math.abs(vdiff) > 0.3 ? (vdiff < 0 ? 0 : 1) : null;
    if (pick != null) {
      const bad = pick, good = 1 - bad, g = f[WR[good]];
      f[WR[bad]] = [g[0], g[1], g[2], Math.min(g[3], 0.6)];
      for (let k = 0; k < 3; k++) f[HAND_PTS[bad][k]] = f[HAND_PTS[good][k]].slice();
    } else {
      // Désaccord : on ne devine pas, les mesures qui utilisent les poignets seront « peu fiables ».
      for (const w of WR) f[w] = [f[w][0], f[w][1], f[w][2], 0.05];
    }
    fixes++;
  }
  // Coudes : un coude incompatible avec la longueur du bras est replacé pour l'affichage,
  // mais marqué invisible : aucun angle de bras n'est calculé à partir d'un coude reconstruit.
  for (const f of out) {
    if (!f) continue;
    for (const s of [0, 1]) {
      const S = f[SH[s]], E = f[EL[s]], W = f[WR[s]];
      if (!(Lu[s] && Lf[s])) continue;
      if (d(S, E) > 1.35 * Lu[s] || d(E, W) > 1.35 * Lf[s]) {
        const e = elbowFrom(S, W, Lu[s], Lf[s], E, asp);
        f[EL[s]] = [e[0], e[1], E[2], 0.05];
        fixes++;
      }
    }
  }
  return { frames: out, fixes };
}

// Désigne, pour chaque image où les poignets sont trop écartés, le poignet fautif (0 = gauche,
// 1 = droit), en parcourant les images dans l'ordre donné.
function wristPass(frames, order, d, maxGap, shoulderW, Lf) {
  const res = new Array(frames.length).fill(null);
  const tr = [null, null], vel = [[0, 0], [0, 0]];
  const update = (s, p) => {
    if (tr[s]) vel[s] = [0.6 * vel[s][0] + 0.4 * (p[0] - tr[s][0]), 0.6 * vel[s][1] + 0.4 * (p[1] - tr[s][1])];
    tr[s] = [p[0], p[1]];
  };
  for (const i of order) {
    const f = frames[i];
    if (!f) continue;
    const W = [f[WR[0]], f[WR[1]]];
    if (d(W[0], W[1]) <= maxGap || !tr[0] || !tr[1]) { update(0, W[0]); update(1, W[1]); continue; }
    const err = [0, 1].map((s) => {
      const pred = [tr[s][0] + vel[s][0], tr[s][1] + vel[s][1]];
      const fore = Lf[s] ? d(f[EL[s]], W[s]) / Lf[s] : 1;
      return d(W[s], pred) / shoulderW + Math.max(0, fore - 1.3) + (1 - W[s][3]) * 0.2;
    });
    const bad = err[0] > err[1] ? 0 : 1, good = 1 - bad;
    res[i] = bad;
    update(good, W[good]);
    update(bad, W[good]); // les deux mains tiennent le grip : la vraie position du fautif est là
  }
  return res;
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
