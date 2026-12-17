// Ce que la vidéo montre autour de chaque phase : pour chaque mesure, les quelques points
// concernés (segments à surligner) et une étiquette courte, façon « Bras avant ✓ ».
// Pur (sans DOM) pour être testé dans Node.

import { LM } from './signal.js';

// side 'lead' = côté cible (gauche du droitier), 'trail' = côté opposé.
const ARM = (side) => ({ chain: [[side, 'Shoulder'], [side, 'Elbow'], [side, 'Wrist']] });
const LEG = (side) => ({ chain: [[side, 'Hip'], [side, 'Knee'], [side, 'Ankle']] });
const SHOULDERS = { chain: [['lead', 'Shoulder'], ['trail', 'Shoulder']] };
const SPINE = { spine: true };
const HIPS = { point: 'hip' };
const HEAD = { point: 'head' };
const HANDS = { point: 'hands' };
const FEET = { chain: [['lead', 'Ankle'], ['trail', 'Ankle']] };

export const FOCUS = {
  lead_arm_midback: { name: 'Bras avant', ...ARM('lead') },
  lead_arm_impact: { name: 'Bras avant', ...ARM('lead') },
  trail_knee_address: { name: 'Genou arrière', ...LEG('trail') },
  trail_knee_top: { name: 'Genou arrière', ...LEG('trail') },
  shoulder_tilt_address: { name: 'Épaules', ...SHOULDERS },
  shoulder_tilt_impact: { name: 'Épaules', ...SHOULDERS },
  spine_tilt_address: { name: 'Buste', ...SPINE },
  spine_angle_address: { name: 'Buste penché', ...SPINE },
  spine_angle_change_impact: { name: 'Buste penché', ...SPINE },
  stance_ratio: { name: 'Écart des pieds', ...FEET },
  hip_sway_top: { name: 'Bassin', ...HIPS },
  hip_slide_impact: { name: 'Bassin', ...HIPS },
  hip_toward_ball_impact: { name: 'Bassin', ...HIPS },
  finish_balance: { name: 'Équilibre', ...HIPS },
  head_move_top: { name: 'Tête', ...HEAD },
  head_move_impact: { name: 'Tête', ...HEAD },
  head_height_top: { name: 'Tête', ...HEAD },
  head_height_impact: { name: 'Tête', ...HEAD },
  hands_ahead_impact: { name: 'Mains', ...HANDS },
  hand_path_downswing: { name: 'Chemin des mains', ...HANDS },
};

export const STATUS_WORD = { ok: '✓', warn: 'à surveiller', bad: 'à corriger' };
const RANK = { bad: 0, warn: 1, ok: 2 };

/** Landmark MediaPipe d'un côté ('lead' | 'trail') et d'une partie ('Shoulder'…), selon la main du joueur. */
export function lm(side, part, leftHanded = false) {
  const left = (side === 'lead') !== !!leftHanded; // droitier : lead = gauche
  return LM[(left ? 'l' : 'r') + part];
}

/**
 * Étiquettes à afficher pour une phase : au plus `max` mesures de cette phase, les problèmes d'abord.
 * Retourne [{ id, status, text, focus }].
 */
export function calloutsFor(metrics, phase, max = 3) {
  return metrics
    .filter((m) => m.phase === phase && FOCUS[m.id] && m.status in RANK && !(m.conf < 0.3))
    .sort((a, b) => RANK[a.status] - RANK[b.status])
    // Une seule étiquette par partie du corps (ex. « Tête » une fois).
    .filter((m, i, arr) => arr.findIndex((x) => FOCUS[x.id].name === FOCUS[m.id].name) === i)
    .slice(0, max)
    .map((m) => ({ id: m.id, status: m.status, text: `${FOCUS[m.id].name} ${STATUS_WORD[m.status]}`, focus: FOCUS[m.id], target: targetOf(m) }));
}

/** Opacité d'une étiquette selon la distance (en images) à la phase : pleine sur la phase, puis s'efface. */
export function fadeAt(i, center, win) {
  const d = Math.abs(i - center);
  if (d > win) return 0;
  return d <= win * 0.5 ? 1 : 1 - (d - win * 0.5) / (win * 0.5);
}

/** Lissage d'une trajectoire de points {x,y} (moyenne glissante, trous conservés). */
export function smoothPath(pts, half) {
  if (half < 1) return pts;
  return pts.map((p, i) => {
    if (!p) return null;
    let sx = 0, sy = 0, n = 0;
    for (let k = i - half; k <= i + half; k++) { const q = pts[k]; if (q) { sx += q.x; sy += q.y; n++; } }
    return { x: sx / n, y: sy / n };
  });
}

/**
 * Position visée pour une mesure d'angle ou d'écart : { value, lo, hi, goal, estimated } ou null.
 * goal = la borne la plus proche quand on est hors zone (null si on est dans la zone).
 * Seulement pour les mesures qu'on sait redessiner sur l'image (angles d'articulation,
 * inclinaison des épaules, écart des pieds).
 */
const DRAWABLE = new Set(['lead_arm_midback', 'lead_arm_impact', 'trail_knee_address', 'trail_knee_top',
  'shoulder_tilt_address', 'shoulder_tilt_impact', 'stance_ratio']);
export function targetOf(m) {
  const r = m.refRange;
  if (!DRAWABLE.has(m.id) || !r || !Number.isFinite(m.value)) return null;
  const lo = r.lo !== undefined ? r.lo : r.p10, hi = r.hi !== undefined ? r.hi : r.p90;
  const out = m.status === 'warn' || m.status === 'bad';
  const goal = !out ? null : m.side < 0 ? lo : hi;
  return { value: m.value, lo, hi, goal: goal ?? null, unit: m.unit, estimated: !!r.heuristic };
}

/** Direction (angle en radians, repère de l'écran) d'un segment tourné autour de b pour que l'angle a-b-c vaille `deg`. */
export function rotateTo(a, b, c, deg) {
  const base = Math.atan2(a.y - b.y, a.x - b.x);
  const cur = Math.atan2(c.y - b.y, c.x - b.x);
  let d = cur - base; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
  return base + Math.sign(d || 1) * (deg * Math.PI) / 180;
}
