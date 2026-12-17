// Feedback « façon prof », généré par des règles à partir des mesures (aucune IA payante).
//
// Chaque règle s'appuie soit sur une plage de référence sourcée (statut ok/warn/bad),
// soit sur un seuil heuristique v0 explicitement marqué comme tel, à calibrer avec tes swings.
// On remonte à la cause la plus en amont : un défaut à l'adresse passe avant un défaut à l'impact.

import { explainMetric } from './explain.js';

// Mesures déjà couvertes par une règle dédiée ci-dessous.
const COVERED = new Set(['tempo', 'stance_ratio', 'hip_sway_top', 'head_move_top', 'hands_ahead_impact', 'finish_balance', 'lead_arm_midback', 'spine_angle_address', 'hip_toward_ball_impact', 'spine_angle_change_impact', 'hand_path_downswing', 'head_height_impact']);

const PHASE_WEIGHT = { address: 1.3, top: 1.15, midback: 1.15, middown: 1.1, impact: 1.0, finish: 0.8 };

const byId = (ms) => Object.fromEntries(ms.map((m) => [m.id, m]));
const sev = (m) => (m && m.status === 'bad' ? 1 : m && m.status === 'warn' ? 0.5 : 0);
// Une règle fondée sur une plage de référence ne s'applique que si la plage existe et que la mesure en sort.
const outOfRange = (m) => Boolean(m?.refRange) && (m.status === 'warn' || m.status === 'bad');
const over = (v, t, span) => (v > t ? Math.min(1, 0.4 + (v - t) / span) : 0);

const RULES = [
  // ---------- Commun ----------
  {
    id: 'tempo', phase: 'top',
    test: (M) => {
      const m = M.tempo; if (!outOfRange(m)) return null;
      const fast = m.side < 0;
      return {
        severity: sev(m) * 0.9,
        title: fast ? 'Backswing trop rapide par rapport à la descente' : 'Backswing très lent par rapport à la descente',
        why: `Ton tempo est de ${m.value.toFixed(1)}:1. Chez les pros (GolfDB), il se situe entre ${m.refRange.p10.toFixed(1)} et ${m.refRange.p90.toFixed(1)}:1.`,
        drill: 'Compte « un-deux-trois » à la montée et « quatre » à l’impact, en swings d’entraînement puis avec balle. Un métronome à environ 70 bpm aide aussi.',
      };
    },
  },
  // ---------- Face-on ----------
  {
    id: 'stance', phase: 'address', view: 'face',
    test: (M) => {
      const m = M.stance_ratio; if (!outOfRange(m)) return null;
      const narrow = m.side < 0;
      return {
        severity: sev(m),
        title: narrow ? 'Stance trop étroit pour ce club' : 'Stance trop large pour ce club',
        why: `Tes pieds sont écartés de ${m.value.toFixed(2)} × la largeur d'épaules. Sur les coups droits de référence, c'est entre ${m.refRange.p10.toFixed(2)} et ${m.refRange.p90.toFixed(2)}.`,
        drill: 'Pose deux bâtons d’alignement au sol pour repérer la bonne largeur, puis répète ta mise en place 10 fois sans balle.',
      };
    },
  },
  {
    id: 'sway', phase: 'top', view: 'face',
    test: (M) => {
      const m = M.hip_sway_top; if (!m || m.lowConfidence) return null;
      const s = over(-m.value, 12, 20); if (!s) return null;
      return {
        severity: s, heuristic: true,
        title: 'Les hanches glissent vers l’arrière au backswing (sway)',
        why: `Au sommet, ton bassin s'est décalé de ${Math.abs(m.value).toFixed(0)} % de la largeur d'épaules à l’opposé de la cible. On cherche à tourner autour de la jambe arrière plutôt qu'à glisser.`,
        drill: 'Place un sac ou une chaise contre l’extérieur de ta hanche arrière. Fais ton backswing sans la toucher, en sentant le poids à l’intérieur du pied arrière.',
      };
    },
  },
  {
    id: 'head_top', phase: 'top', view: 'face',
    test: (M) => {
      const m = M.head_move_top; if (!m || m.lowConfidence) return null;
      // Un léger recul de la tête au backswing est normal ; vers la cible, c'est un « reverse pivot ».
      const s = m.value > 0 ? over(m.value, 10, 20) : over(-m.value, 30, 25); if (!s) return null;
      return {
        severity: s * 0.8, heuristic: true,
        title: 'La tête se déplace beaucoup au backswing',
        why: `Ta tête a bougé de ${Math.abs(m.value).toFixed(0)} % de la largeur d'épaules entre l’adresse et le sommet. Un léger déplacement vers l’arrière est normal, un grand mouvement rend le contact irrégulier.`,
        drill: 'Fais-toi filmer avec un repère vertical (bâton ou ligne) sur la vidéo au niveau de ta tête, et garde ta tête dans cette zone sur des demi-swings.',
      };
    },
  },
  {
    id: 'hands_behind', phase: 'impact', view: 'face', clubs: ['fers', 'wedges', 'hybride'],
    test: (M) => {
      const m = M.hands_ahead_impact; if (!m || m.lowConfidence) return null;
      const s = over(-m.value, 5, 20); if (!s) return null;
      return {
        severity: s, heuristic: true,
        title: 'Mains en retard à l’impact (le club « dépasse » les mains)',
        why: `À l'impact, tes mains sont ${Math.abs(m.value).toFixed(0)} % de largeur d'épaules derrière leur position d'adresse. Avec les fers, on cherche des mains légèrement devant la balle pour comprimer la balle.`,
        drill: 'Exercice du sac d’impact (ou d’une serviette pliée) : arrive avec les mains devant la tête de club et garde la position 2 secondes. Ensuite, fais des demi-swings en gardant cette sensation.',
      };
    },
  },
  {
    id: 'hang_back', phase: 'finish', view: 'face',
    test: (M) => {
      const m = M.finish_balance; if (!m || m.lowConfidence) return null;
      const s = over(-m.value, 25, 30); if (!s) return null;
      return {
        severity: s, heuristic: true,
        title: 'Le poids reste sur le pied arrière au finish',
        why: `Au finish, ton bassin est à ${Math.abs(m.value).toFixed(0)} % de largeur d'épaules derrière ton pied avant. Le poids devrait être presque entièrement sur le pied avant.`,
        drill: 'Finis chaque swing en équilibre sur le pied avant, le talon arrière décollé, et tiens la position 3 secondes. Si tu perds l’équilibre, ralentis le swing.',
      };
    },
  },
  {
    id: 'lead_arm', phase: 'midback', view: 'face',
    test: (M) => {
      const m = M.lead_arm_midback; if (!outOfRange(m) || m.side > 0) return null;
      return {
        severity: sev(m) * 0.8,
        title: 'Bras avant très plié au backswing',
        why: `Ton coude avant fait ${m.value.toFixed(0)}° au mi-backswing. Sur les coups droits de référence, c’est entre ${m.refRange.p10.toFixed(0)}° et ${m.refRange.p90.toFixed(0)}°. Un bras trop plié réduit l’amplitude et rend le retour à la balle moins régulier.`,
        drill: 'Fais des backswings jusqu’à bras parallèle au sol en gardant le bras avant « long » sans le raidir, puis remonte vers le sommet en tournant les épaules.',
      };
    },
  },
  // ---------- Down-the-line ----------
  {
    id: 'posture', phase: 'address', view: 'dtl',
    test: (M) => {
      const m = M.spine_angle_address; if (!outOfRange(m)) return null;
      const upright = m.side < 0;
      return {
        severity: sev(m),
        title: upright ? 'Posture trop droite à l’adresse' : 'Buste trop penché à l’adresse',
        why: `Ton buste est penché de ${m.value.toFixed(0)}° vers l’avant. Sur les coups droits de référence avec ce club, c’est entre ${m.refRange.p10.toFixed(0)}° et ${m.refRange.p90.toFixed(0)}°. Attention : cet angle dépend aussi de la position exacte de la caméra.`,
        drill: 'Club contre la colonne (tête, haut du dos et bassin en contact), puis penche-toi depuis les hanches en gardant le contact jusqu’à ce que les bras pendent librement sous les épaules.',
      };
    },
  },
  {
    id: 'early_ext', phase: 'impact', view: 'dtl',
    test: (M) => {
      const h = M.hip_toward_ball_impact, c = M.spine_angle_change_impact;
      const s1 = h && !h.lowConfidence ? over(h.value, 12, 20) : 0;
      const s2 = c && !c.lowConfidence ? (outOfRange(c) && c.side < 0 ? sev(c) : over(-c.value, 12, 10)) : 0;
      const s = Math.max(s1, s2); if (!s) return null;
      const parts = [];
      if (h && s1) parts.push(`ton bassin avance de ${h.value.toFixed(0)} % de la longueur du tronc vers la balle`);
      if (c && s2) parts.push(`ton buste se redresse de ${Math.abs(c.value).toFixed(0)}°`);
      return {
        severity: s, heuristic: !(c && outOfRange(c)),
        title: 'Le bassin avance vers la balle à l’impact (early extension)',
        why: `Entre l'adresse et l'impact, ${parts.join(' et ')}. Ça oblige les mains à compenser et donne des contacts irréguliers (gratte, top, shank).`,
        drill: 'Place une chaise (ou un sac) juste derrière tes fesses à l’adresse. Fais des swings lents en gardant les fesses en contact jusqu’après l’impact.',
      };
    },
  },
  {
    id: 'ott', phase: 'middown', view: 'dtl',
    test: (M, ctx) => {
      const m = M.hand_path_downswing; if (!m || m.lowConfidence) return null;
      let s = over(m.value, 8, 20);
      const path = Number.isFinite(ctx.trackman?.clubPath) ? ctx.trackman.clubPath * (ctx.leftHanded ? -1 : 1) : NaN;
      if (Number.isFinite(path) && path < -2) s = Math.max(s, 0.6);
      if (!s) return null;
      const tm = Number.isFinite(path) ? ` Trackman le confirme : chemin de club de ${path.toFixed(1)}° (de l'extérieur vers l'intérieur pour toi).` : '';
      return {
        severity: s, heuristic: !Number.isFinite(path),
        title: 'Tendance over-the-top : les mains partent vers la balle en début de descente',
        why: `En descente, tes mains passent ${m.value.toFixed(0)} % de la longueur du tronc plus loin du corps qu'à la montée.${tm} C'est la cause classique du slice et des coups tirés.`,
        drill: 'Pump drill : monte au sommet, redescends les mains jusqu’à la hanche arrière en laissant le coude arrière revenir près du corps, 3 fois, puis frappe. Tu peux aussi poser un bâton d’alignement au sol, pointé à droite de la cible, pour guider un chemin de l’intérieur.',
      };
    },
  },
  {
    id: 'head_dip', phase: 'impact', view: 'dtl',
    test: (M) => {
      const m = M.head_height_impact; if (!m) return null;
      if (m.lowConfidence) return null;
      const s = Math.max(over(-m.value, 6, 6), over(m.value, 5, 6)); if (!s) return null;
      const dip = m.value < 0;
      return {
        severity: s * 0.8, heuristic: true,
        title: dip ? 'La tête descend vers la balle' : 'La tête se relève avant l’impact',
        why: `Ta tête ${dip ? 'descend' : 'monte'} de ${Math.abs(m.value).toFixed(1)} % de ta taille entre l'adresse et l'impact. La hauteur du point bas du swing change avec, ce qui rend le contact irrégulier.`,
        drill: dip ? 'Garde tes jambes actives et pousse le sol en descente : fais des swings à 50 % en gardant la tête à la même hauteur.' : 'Garde la poitrine vers la balle jusqu’après l’impact, avec l’exercice de la chaise derrière les fesses.',
      };
    },
  },
];

// Règles qui utilisent seulement les données Trackman (lois du vol de balle).
function trackmanNotes(raw, clubGroup, leftHanded) {
  const notes = [];
  if (!raw) return notes;
  // Pour un gaucher, on ramène chemin et face dans la convention d'un droitier.
  const k = leftHanded ? -1 : 1;
  const tm = { ...raw, clubPath: raw.clubPath * k, faceAngle: raw.faceAngle * k };
  if (Number.isFinite(tm.clubPath) && Number.isFinite(tm.faceAngle)) {
    const ftp = tm.faceAngle - tm.clubPath;
    const curve = Math.abs(ftp) < 2 ? 'peu d’effet' : ftp > 0 ? 'un effet qui l’éloigne de ton corps (fade ou slice)' : 'un effet qui la ramène vers ton corps (draw ou hook)';
    notes.push(`La balle part surtout dans la direction de la face (${tm.faceAngle.toFixed(1)}°). Elle prend ensuite ${curve}, car la face est à ${ftp.toFixed(1)}° du chemin de club.`);
  }
  if (Number.isFinite(tm.attackAngle)) {
    if (clubGroup === 'driver' && tm.attackAngle < -1) notes.push(`Angle d'attaque de ${tm.attackAngle.toFixed(1)}° au driver : tu frappes en descendant. Avec la balle plus avancée et un tee plus haut, tu gagnes souvent du carry.`);
    if (clubGroup !== 'driver' && tm.attackAngle > 0) notes.push(`Angle d'attaque de +${tm.attackAngle.toFixed(1)}° avec un fer : tu frappes en remontant, souvent signe d'un poids resté derrière ou d'un « scoop ».`);
  }
  return notes;
}

/**
 * metrics : sortie de compare(). ctx : { view, clubGroup, trackman, level }.
 * Retourne { priorities: [...≤3], strengths: [...], notes: [...], summary }.
 */
export function coach(metrics, ctx) {
  const M = byId(metrics);
  const found = [];
  for (const r of RULES) {
    if (r.view && r.view !== ctx.view) continue;
    if (r.clubs && !r.clubs.includes(ctx.clubGroup)) continue;
    const res = r.test(M, ctx);
    if (res && res.severity > 0) {
      found.push({ id: r.id, phase: r.phase, ...res, score: res.severity * (PHASE_WEIGHT[r.phase] || 1) });
    }
  }
  // Toute autre mesure hors de sa plage de référence (sourcée) a aussi son conseil, tiré de sa fiche :
  // le score et le coach parlent ainsi des mêmes choses.
  for (const m of metrics) {
    if (COVERED.has(m.id) || !m.refRange || m.refRange.heuristic || (m.status !== 'bad' && m.status !== 'warn')) continue;
    const x = explainMetric(m);
    if (!x.tip) continue;
    const severity = sev(m) * 0.6;
    found.push({ id: `gen_${m.id}`, phase: m.phase, severity, score: severity * (PHASE_WEIGHT[m.phase] || 1),
      title: `${m.label} : ${m.status === 'bad' ? 'hors de la plage de référence' : 'un peu hors de la plage'}`, why: x.verdict, drill: x.tip });
  }
  found.sort((a, b) => b.score - a.score);
  const priorities = found.slice(0, 3);

  const strengths = metrics
    .filter((m) => m.status === 'ok')
    .slice(0, 3)
    .map((m) => `${m.label} : ${m.refRange?.heuristic ? 'dans la zone visée' : 'comme les joueurs de référence'} ✓`);

  const notes = trackmanNotes(ctx.trackman, ctx.clubGroup, ctx.leftHanded);
  let summary;
  if (!priorities.length) summary = 'Aucun défaut majeur détecté sur les mesures disponibles. Continue à filmer pour construire ta référence perso.';
  else if (priorities[0].heuristic) summary = `Piste n°1 : ${priorities[0].title.toLowerCase()}. Le repère utilisé est encore estimé : vérifie sur la vidéo que tu le vois aussi, puis travaille-le en premier.`;
  else summary = `Priorité n°1 : ${priorities[0].title.toLowerCase()}. On travaille ça d'abord, le reste suit souvent.`;
  return { priorities, strengths, notes, summary };
}

export function fmt(m) {
  const v = m.value.toFixed(m.decimals ?? 0);
  return m.unit === ':1' ? `${v}:1` : `${v} ${m.unit}`;
}
