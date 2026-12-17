// Score du swing : global sur 100, et par grande phase, à partir des mesures comparées.
// Une mesure dans la plage vaut 100, « un peu hors plage » 60, « hors plage » 25.
// Les mesures sans repère ou peu fiables ne comptent pas. C'est un indicateur de progression,
// pas une note absolue : il dépend des mesures disponibles pour la vue filmée.

export const SCORE_GROUPS = [
  { id: 'setup', label: 'Préparation', phases: ['address'], weight: 1 },
  { id: 'backswing', label: 'Montée', phases: ['toeup', 'midback', 'top'], weight: 1, exclude: ['tempo', 'backswing_time'] },
  { id: 'downswing', label: 'Transition et descente', phases: ['middown'], extra: ['tempo'], weight: 1.2 },
  { id: 'impact', label: 'Impact', phases: ['impact'], weight: 1.3 },
  { id: 'finish', label: 'Finish', phases: ['midfollow', 'finish'], weight: 0.7 },
];
const PTS = { ok: 100, warn: 60, bad: 25 };

export function scoreSwing(metrics) {
  const groups = SCORE_GROUPS.map((g) => {
    const ms = metrics.filter((m) => ((g.phases.includes(m.phase) && !(g.exclude || []).includes(m.id)) || (g.extra || []).includes(m.id)));
    const items = ms.map((m) => ({ id: m.id, label: m.label, status: m.status, pts: PTS[m.status] ?? null, heuristic: Boolean(m.refRange?.heuristic) }));
    const scored = items.filter((x) => x.pts != null);
    const score = scored.length ? Math.round(scored.reduce((s, x) => s + x.pts, 0) / scored.length) : null;
    return { id: g.id, label: g.label, weight: g.weight, score, n: scored.length, items };
  });
  const sc = groups.filter((g) => g.score != null);
  const n = sc.reduce((s, g) => s + g.n, 0);
  // Moins de 3 mesures notées : pas de note globale, elle ne voudrait rien dire.
  const global = n >= 3 ? Math.round(sc.reduce((s, g) => s + g.score * g.weight, 0) / sc.reduce((s, g) => s + g.weight, 0)) : null;
  // Score « indicatif » : peu de mesures, surtout des repères estimés, ou une phase non mesurée.
  const est = groups.flatMap((g) => g.items).filter((x) => x.pts != null && x.heuristic).length;
  const missing = groups.filter((g) => g.score == null).map((g) => g.label);
  const tentative = global != null && (n < 6 || est / n > 0.5 || missing.length > 0);
  return { global, n, est, missing, tentative, groups };
}

export const scoreWord = (s) => (s == null ? '' : s >= 85 ? 'Très bien' : s >= 70 ? 'Bien' : s >= 50 ? 'À travailler' : 'Priorité');
