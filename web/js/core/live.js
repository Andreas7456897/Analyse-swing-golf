// Contrôles image par image pour colorer la vidéo en direct (vert / orange / rouge),
// avec les mêmes zones visées que les mesures (HEURISTIC_RANGES, à calibrer).

import { HEURISTIC_RANGES } from './reference.js';

const H = (k) => HEURISTIC_RANGES[k];
function band(v, h, { lo = h.lo, hi = h.hi } = {}) {
  if (!Number.isFinite(v)) return null;
  const d = lo != null && v < lo ? lo - v : hi != null && v > hi ? v - hi : 0;
  return d === 0 ? 'ok' : d <= h.span * 0.5 ? 'warn' : 'bad';
}
const P = (f, i, W, Hh) => f && { x: f[i][0] * W, y: f[i][1] * Hh };
const mid = (a, b) => a && b && { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };

/**
 * frames : poses normalisées ; ev : phases ; view : 'face' | 'dtl'.
 * Retourne un tableau (une entrée par image) : { head, hip, spine, path } -> statut ou null,
 * plus pathSeg[i] : statut du segment de trajectoire des mains arrivant à l'image i (descente, vue de derrière).
 */
export function liveChecks(frames, ev, view, W = 1, Hh = 1) {
  const n = frames.length;
  const out = Array.from({ length: n }, () => ({ head: null, hip: null, spine: null, path: null }));
  const a = frames[ev.address];
  if (!a) return out;
  const A = {
    head: P(a, 0, W, Hh), hip: mid(P(a, 23, W, Hh), P(a, 24, W, Hh)), sh: mid(P(a, 11, W, Hh), P(a, 12, W, Hh)),
    hands: mid(P(a, 15, W, Hh), P(a, 16, W, Hh)), rh: P(a, 24, W, Hh), la: P(a, 27, W, Hh), ra: P(a, 28, W, Hh),
  };
  const end = Math.min(n - 1, ev.impact);
  if (view === 'face') {
    const shW = Math.abs(P(a, 11, W, Hh).x - P(a, 12, W, Hh).x) || 1;
    const dxs = [];
    for (let i = ev.address + 1; i <= ev.top; i++) if (frames[i]) dxs.push(mid(P(frames[i], 15, W, Hh), P(frames[i], 16, W, Hh)).x - A.hands.x);
    dxs.sort((p, q) => p - q);
    const tdir = (dxs[dxs.length >> 1] ?? 0) > 0 ? -1 : 1; // sens de la cible (médiane sur la montée)
    for (let i = ev.address; i <= end; i++) {
      const f = frames[i]; if (!f) continue;
      const head = ((P(f, 0, W, Hh).x - A.head.x) * tdir / shW) * 100;
      const hip = ((mid(P(f, 23, W, Hh), P(f, 24, W, Hh)).x - A.hip.x) * tdir / shW) * 100;
      const backswing = i <= ev.top;
      out[i].head = band(head, H('face:head_move_top'));
      // Le bassin ne doit pas glisser vers l'arrière à la montée ; en descente il avance, c'est normal.
      // Le bassin ne doit pas glisser vers l'arrière à la montée ; en descente il avance vers la cible.
      out[i].hip = backswing ? band(hip, H('face:hip_sway_top')) : band(hip, H('face:hip_sway_top'), { lo: 0 });
    }
  } else {
    const torso = Math.hypot(A.sh.x - A.hip.x, A.sh.y - A.hip.y) || 1;
    const bdir = Math.sign(A.hands.x - A.hip.x) || 1;
    const bodyH = Math.abs(mid(A.la, A.ra).y - A.head.y) || 1;
    const bend = (hip, sh) => Math.abs((Math.atan2(sh.x - hip.x, -(sh.y - hip.y)) * 180) / Math.PI);
    const bend0 = bend(A.hip, A.sh);
    for (let i = ev.address; i <= end; i++) {
      const f = frames[i]; if (!f) continue;
      const hip = mid(P(f, 23, W, Hh), P(f, 24, W, Hh)), sh = mid(P(f, 11, W, Hh), P(f, 12, W, Hh));
      out[i].head = band(((A.head.y - P(f, 0, W, Hh).y) / bodyH) * 100, H('dtl:head_height_impact'));
      out[i].spine = band(bend(hip, sh) - bend0, H('dtl:spine_angle_change_impact'));
      // Bassin (milieu des hanches, indépendant de l'étiquetage gauche/droite) vers la balle.
      if (i >= ev.top) out[i].hip = band(((hip.x - A.hip.x) * bdir / torso) * 100, H('dtl:hip_toward_ball_impact'));
    }
    // Chemin des mains en descente comparé à la montée, à la même hauteur.
    const up = [];
    for (let i = ev.address; i <= ev.top; i++) { const h = frames[i] && mid(P(frames[i], 15, W, Hh), P(frames[i], 16, W, Hh)); if (h) up.push(h); }
    for (let i = ev.top + 1; i <= end; i++) {
      const h = frames[i] && mid(P(frames[i], 15, W, Hh), P(frames[i], 16, W, Hh)); if (!h || !up.length) continue;
      let best = up[0];
      for (const u of up) if (Math.abs(u.y - h.y) < Math.abs(best.y - h.y)) best = u;
      out[i].path = band(((h.x - best.x) * bdir / torso) * 100, H('dtl:hand_path_downswing'));
    }
  }
  return out;
}
