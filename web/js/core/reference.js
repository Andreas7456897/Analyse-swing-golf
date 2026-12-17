// Comparaison des mesures aux plages de référence (references.json) et à l'historique perso.

export const CLUBS = [
  { id: 'driver', label: 'Driver', group: 'driver' },
  { id: 'bois3', label: 'Bois 3', group: 'bois' },
  { id: 'bois5', label: 'Bois 5', group: 'bois' },
  { id: 'hybride', label: 'Hybride', group: 'hybride' },
  ...[4, 5, 6, 7, 8, 9].map((n) => ({ id: `fer${n}`, label: `Fer ${n}`, group: 'fers' })),
  { id: 'pw', label: 'PW', group: 'wedges' },
  { id: 'gw', label: 'GW', group: 'wedges' },
  { id: 'sw', label: 'SW', group: 'wedges' },
  { id: 'lw', label: 'LW', group: 'wedges' },
];

export const clubById = (id) => CLUBS.find((c) => c.id === id) || CLUBS[0];

/**
 * Renvoie la plage de référence pour une mesure, ou null.
 * { p10, p25, p50, p75, p90, n, source }
 */
export function findReference(refs, metric, clubId) {
  const group = clubById(clubId).group;
  if (metric.id === 'tempo') {
    const g = refs.club_groups.golfdb[group];
    const r = refs.tempo[g] || refs.tempo.all;
    return r && { ...r, source: `GolfDB, pros (${g || 'tous clubs'}), n = ${r.n}` };
  }
  // Plages mesurées sur les pros de GolfDB avec le code de l'app : prioritaires si disponibles.
  const pro = refs.pros?.[`${metric.view}:${metric.id}:${group}`];
  if (pro) return { ...pro, source: `GolfDB, pros (${group}), n = ${pro.n}` };
  const g = refs.club_groups.caddieset[group];
  const r = refs.metrics[`${metric.view}:${metric.id}:${g}`];
  if (!r) return null;
  const note = g !== group ? ` (pas de données ${group} : on utilise ${g})` : '';
  return { ...r, source: `CaddieSet, coups droits de ${r.golfers ?? 8} golfeurs (${g}, ${r.n} coups)${note}` };
}

/**
 * Statut : 'ok' dans p10–p90, 'warn' juste en dehors, 'bad' nettement en dehors.
 * La marge « juste en dehors » vaut la moitié de l'écart entre la médiane et la borne.
 */
export function rate(value, ref) {
  if (!ref) return { status: 'none', z: 0 };
  if (value >= ref.p10 && value <= ref.p90) return { status: 'ok', z: 0, side: 0 };
  const below = value < ref.p10;
  const edge = below ? ref.p10 : ref.p90;
  const half = Math.abs((below ? ref.p50 - ref.p10 : ref.p90 - ref.p50)) || 1;
  const z = Math.abs(value - edge) / half; // en « demi-plages »
  return { status: z <= 0.5 ? 'warn' : 'bad', z, side: below ? -1 : 1 };
}

/**
 * Repères estimés par le projet (pas de données publiées comparables) : ce sont exactement
 * les seuils des règles du coach, affichés comme tels (« à calibrer »). lo/hi = bornes de la
 * zone visée (null = pas de borne de ce côté), span = écart au-delà duquel c'est « hors plage ».
 */
export const HEURISTIC_RANGES = {
  'face:hip_sway_top': { lo: -12, hi: null, span: 20 },
  'face:head_move_top': { lo: -30, hi: 10, span: 20 },
  'face:hands_ahead_impact': { lo: -5, hi: null, span: 20, groups: ['fers', 'wedges', 'hybride'] },
  'face:finish_balance': { lo: -25, hi: null, span: 30 },
  'dtl:hip_toward_ball_impact': { lo: null, hi: 12, span: 20 },
  'dtl:spine_angle_change_impact': { lo: -12, hi: null, span: 10 },
  'dtl:hand_path_downswing': { lo: null, hi: 8, span: 20 },
  'dtl:head_height_impact': { lo: -6, hi: 5, span: 6 },
};

export function heuristicReference(metric, clubId) {
  const h = HEURISTIC_RANGES[`${metric.view}:${metric.id}`];
  if (!h || (h.groups && !h.groups.includes(clubById(clubId).group))) return null;
  // Bornes d'affichage pour la barre : un côté ouvert est montré jusqu'au bord.
  const p10 = h.lo ?? h.hi - 2 * h.span, p90 = h.hi ?? h.lo + 2 * h.span;
  return { p10, p50: (p10 + p90) / 2, p90, lo: h.lo, hi: h.hi, span: h.span, heuristic: true,
    source: 'Repère estimé par l’app (pas encore de données de pros comparables), à calibrer' };
}

function rateHeuristic(value, h) {
  const d = h.lo != null && value < h.lo ? h.lo - value : h.hi != null && value > h.hi ? value - h.hi : 0;
  if (!d) return { status: 'ok', z: 0, side: 0 };
  const side = h.lo != null && value < h.lo ? -1 : 1;
  return { status: d <= h.span * 0.5 ? 'warn' : 'bad', z: d / h.span, side };
}

// Côté « sans danger » : dépasser la plage de ce côté n'est pas un défaut (bras plus tendu, mains plus en avant).
const FINE_SIDE = { lead_arm_impact: 1, lead_arm_midback: 1, hands_ahead_impact: 1 };

/** Ajoute ref + statut à chaque mesure, et la comparaison à la référence perso. */
export function compare(metrics, refs, clubId, personal = null) {
  return metrics.map((m) => {
    const ref = (refs ? findReference(refs, m, clubId) : null) || heuristicReference(m, clubId);
    let r = m.lowConfidence ? { status: 'low', z: 0, side: 0 } : ref?.heuristic ? rateHeuristic(m.value, ref) : rate(m.value, ref);
    if ((r.status === 'warn' || r.status === 'bad') && r.side === FINE_SIDE[m.id]) r = { status: 'ok', z: 0, side: r.side, beyond: true };
    const p = personal?.[m.id];
    return { ...m, refRange: ref, ...r, personal: p ?? null, deltaPersonal: p ? m.value - p.p50 : null };
  });
}

/** Référence perso : médiane et dispersion des mesures de tes swings marqués « bon coup ». */
export function personalReference(analyses, clubId, view) {
  const group = clubById(clubId).group;
  const pool = analyses.filter((a) => a.good && a.view === view && clubById(a.club).group === group);
  if (pool.length < 3) return null;
  const by = {};
  for (const a of pool) for (const m of a.metrics) (by[m.id] ||= []).push(m.value);
  const out = {};
  for (const [id, v] of Object.entries(by)) {
    const s = v.slice().sort((x, y) => x - y);
    out[id] = { p50: s[s.length >> 1], n: s.length };
  }
  return out;
}
