// Rapport texte (pour Drive, ou à coller dans Claude pour en discuter).

import { PHASES } from './events.js';
import { fmt } from './coach.js';
import { clubById } from './reference.js';
import { scoreSwing } from './score.js';

const VIEW = { face: 'de face', dtl: 'de derrière (down-the-line)' };
const STATUS = { ok: 'dans la plage', warn: 'un peu hors plage', bad: 'hors plage', none: 'pas de référence', low: 'mesure peu fiable' };

export function reportText(a) {
  const L = [];
  const d = new Date(a.date);
  L.push(`Analyse de swing du ${d.toLocaleDateString('fr-FR')} à ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`);
  L.push(`Club : ${clubById(a.club).label}. Vue : ${VIEW[a.view]}. ${a.leftHanded ? 'Gaucher' : 'Droitier'}.${a.good ? ' Marqué comme bon coup.' : ''}`);
  const sc = scoreSwing(a.metrics);
  if (sc.global != null) L.push(`Score : ${sc.global}/100 (${sc.groups.filter((g) => g.score != null).map((g) => `${g.label} ${g.score}`).join(', ')}).`);
  L.push('');
  L.push(`Résumé : ${a.feedback.summary}`);
  a.feedback.priorities.forEach((p, i) => {
    L.push('');
    L.push(`Priorité ${i + 1} : ${p.title}`);
    L.push(`  Pourquoi : ${p.why}`);
    L.push(`  Exercice : ${p.drill}`);
  });
  if (a.feedback.strengths.length) { L.push(''); L.push('Points forts :'); a.feedback.strengths.forEach((s) => L.push(`  - ${s}`)); }
  if (a.feedback.notes.length) { L.push(''); L.push('Trackman :'); a.feedback.notes.forEach((s) => L.push(`  - ${s}`)); }
  L.push('');
  L.push('Mesures :');
  for (const m of a.metrics) {
    const ph = PHASES.find((p) => p.id === m.phase)?.label || m.phase;
    const R = m.refRange, d = m.decimals;
    const ref = !R ? '' : !R.heuristic ? ` | référence ${R.p10.toFixed(d)}–${R.p90.toFixed(d)} (${R.source})`
      : ` | zone visée estimée ${R.lo != null ? `≥ ${R.lo.toFixed(d)}` : ''}${R.lo != null && R.hi != null ? ' et ' : ''}${R.hi != null ? `≤ ${R.hi.toFixed(d)}` : ''} (à calibrer)`;
    L.push(`  - [${ph}] ${m.label} : ${fmt(m)} (${STATUS[m.status] || m.status})${ref}`);
  }
  if (a.trackman && Object.keys(a.trackman).length) {
    L.push(''); L.push(`Données Trackman : ${Object.entries(a.trackman).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  }
  if (a.warnings?.length) { L.push(''); L.push('Limites :'); a.warnings.forEach((w) => L.push(`  - ${w}`)); }
  L.push('');
  L.push('Méthode : pose MediaPipe sur l’iPhone, phases détectées automatiquement (v0), références GolfDB (pros) et CaddieSet (coups droits). Les seuils marqués « v0 » sont des heuristiques à calibrer.');
  return L.join('\n');
}

export function sheetRow(a) {
  const M = Object.fromEntries(a.metrics.map((m) => [m.id, +m.value.toFixed(2)]));
  return [new Date(a.date).toISOString().slice(0, 16).replace('T', ' '), clubById(a.club).label, a.view === 'face' ? 'face' : 'dtl',
    a.good ? 'oui' : '', M.tempo ?? '', a.feedback.priorities[0]?.title ?? '', a.feedback.priorities[1]?.title ?? '',
    a.trackman?.carry ?? '', a.trackman?.clubPath ?? '', JSON.stringify(M)];
}
