// Modèle appris de détection des 8 phases (réseau convolutif temporel sur la pose).
// Entraîné hors ligne par training/train_events.py (GolfDB), exporté en JSON
// (web/models/events.json). Si le fichier n'existe pas, l'app garde la méthode v0.

import { LM, mid, dist, median } from './signal.js';

const POINTS = [LM.nose, LM.lShoulder, LM.rShoulder, LM.lElbow, LM.rElbow, LM.lWrist, LM.rWrist,
  LM.lHip, LM.rHip, LM.lKnee, LM.rKnee, LM.lAnkle, LM.rAnkle];
export const N_FEATURES = POINTS.length * 4;

/**
 * Caractéristiques par image : positions relatives au bassin (normalisées par la longueur
 * médiane du tronc) et vitesses (normalisées par la vitesse maximale des mains).
 * Doit rester identique à features() dans training/train_events.py.
 */
export function features(frames) {
  const torso = median(frames.map((f) => dist(mid(f[LM.lShoulder], f[LM.rShoulder]), mid(f[LM.lHip], f[LM.rHip])))) || 1;
  const pos = frames.map((f) => {
    const c = mid(f[LM.lHip], f[LM.rHip]);
    return POINTS.flatMap((k) => [(f[k].x - c.x) / torso, (f[k].y - c.y) / torso]);
  });
  const vel = pos.map((p, i) => (i === 0 ? p.map(() => 0) : p.map((v, j) => v - pos[i - 1][j])));
  const handV = vel.map((v) => Math.hypot(v[10] + v[12], v[11] + v[13]) / 2);
  const vmax = Math.max(...handV) || 1;
  return pos.map((p, i) => [...p, ...vel[i].map((v) => v / vmax)]);
}

function conv1d(x, layer) {
  // x : [T][Cin] ; layer : { w: [Cout][Cin][K], b: [Cout], dil }
  const T = x.length, { w, b, dil = 1 } = layer;
  const K = w[0][0].length, pad = ((K - 1) * dil) >> 1;
  const out = new Array(T);
  for (let t = 0; t < T; t++) {
    const o = b.slice();
    for (let co = 0; co < w.length; co++) {
      let s = 0;
      const wc = w[co];
      for (let k = 0; k < K; k++) {
        const tt = t + k * dil - pad;
        if (tt < 0 || tt >= T) continue;
        const xi = x[tt];
        for (let ci = 0; ci < xi.length; ci++) s += wc[ci][k] * xi[ci];
      }
      o[co] += s;
    }
    out[t] = o;
  }
  return out;
}

/** Probabilités [T][9] (8 phases + « rien »). */
export function predict(model, frames) {
  let x = features(frames).map((v) => v.map((z, j) => (z - model.mean[j]) / model.std[j]));
  model.layers.forEach((layer, i) => {
    x = conv1d(x, layer);
    if (i < model.layers.length - 1) x = x.map((v) => v.map((z) => Math.max(0, z)));
  });
  return x.map((v) => { const m = Math.max(...v); const e = v.map((z) => Math.exp(z - m)); const s = e.reduce((a, b) => a + b, 0); return e.map((z) => z / s); });
}

/**
 * Positions des 8 phases, dans l'ordre, qui maximisent la somme des log-probabilités
 * (programmation dynamique). Identique à decode() dans train_events.py.
 */
export function decode(probs) {
  const T = probs.length, E = 8;
  const lp = probs.map((p) => p.slice(0, E).map((v) => Math.log(v + 1e-9)));
  let prev = lp.map((v) => v[0]);
  const back = [];
  for (let e = 1; e < E; e++) {
    const cur = new Array(T).fill(-Infinity), arg = new Array(T).fill(-1);
    let best = -Infinity, bi = -1;
    for (let t = 1; t < T; t++) {
      if (prev[t - 1] > best) { best = prev[t - 1]; bi = t - 1; }
      cur[t] = best + lp[t][e]; arg[t] = bi;
    }
    back.push(arg); prev = cur;
  }
  let t = prev.indexOf(Math.max(...prev));
  const pos = [t];
  for (let e = E - 2; e >= 0; e--) { t = back[e][t]; pos.unshift(t); }
  return pos;
}
