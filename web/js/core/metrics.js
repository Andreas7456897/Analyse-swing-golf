// Mesures biomécaniques par vue et par phase.
//
// Convention : on travaille toujours comme pour un droitier. Pour un gaucher, l'image
// est retournée en miroir avant l'analyse (prepareFrames({mirror:true})).
// « lead » = côté cible (gauche du droitier), « trail » = côté opposé.
// Les distances sont normalisées (largeur d'épaules en face-on, longueur du tronc en DTL)
// pour ne pas dépendre de la distance à la caméra.

import { LM, mid, dist, jointAngle, angleToHorizontal, tiltFromVertical } from './signal.js';
import { tempo } from './events.js';

const P = (f) => ({
  head: f[LM.nose],
  ls: f[LM.lShoulder], rs: f[LM.rShoulder], le: f[LM.lElbow], re: f[LM.rElbow],
  lw: f[LM.lWrist], rw: f[LM.rWrist], lh: f[LM.lHip], rh: f[LM.rHip],
  lk: f[LM.lKnee], rk: f[LM.rKnee], la: f[LM.lAnkle], ra: f[LM.rAnkle],
  sh: mid(f[LM.lShoulder], f[LM.rShoulder]), hip: mid(f[LM.lHip], f[LM.rHip]),
  hands: mid(f[LM.lWrist], f[LM.rWrist]),
});

// Visibilité moyenne d'un ensemble de points (0..1), pour estimer la confiance.
// Un point reconstruit par le nettoyage (visibilité ~0) rend la mesure peu fiable à lui seul.
const vis = (f, ids) => (ids.some((i) => (f[i].v ?? 1) < 0.1) ? 0 : ids.reduce((s, i) => s + (f[i].v ?? 1), 0) / ids.length);

/**
 * Devine la vue à partir de la largeur d'épaules visible à l'adresse.
 * Face-on : épaules bien séparées. DTL : épaules quasi superposées.
 */
export function guessView(frames, ev) {
  const a = P(frames[ev.address]);
  const ratio = Math.abs(a.ls.x - a.rs.x) / (dist(a.sh, a.hip) || 1);
  return { view: ratio > 0.35 ? 'face' : 'dtl', ratio };
}

/** Calcule toutes les mesures pour une vue donnée ('face' ou 'dtl'). */
export function computeMetrics(frames, ev, fps, view) {
  const at = (k) => P(frames[ev[k]]);
  const a = at('address');
  const out = [];
  const warnings = [];
  let flipped = false; // de face : les mains partent du mauvais côté pour la latéralité choisie
  const add = (m) => out.push({ decimals: 0, ...m });
  // Confiance d'une mesure = visibilité moyenne la plus faible parmi les points utilisés.
  const cf = (phases, ids) => Math.min(...phases.map((ph) => vis(frames[ev[ph]], ids)));
  const ARM_L = [LM.lShoulder, LM.lElbow, LM.lWrist];
  const LEG_R = [LM.rHip, LM.rKnee, LM.rAnkle];
  const TORSO = [LM.lShoulder, LM.rShoulder, LM.lHip, LM.rHip];

  add({ id: 'tempo', phase: 'top', label: 'Tempo (montée / descente)', unit: ':1', decimals: 1,
    value: tempo(ev), help: 'Durée de la montée divisée par celle de la descente.' });
  add({ id: 'backswing_time', phase: 'top', label: 'Durée de la montée', unit: 's', decimals: 2,
    value: (ev.top - ev.address) / fps });

  if (view === 'face') {
    const shW = Math.abs(a.ls.x - a.rs.x) || 1;
    // Sens de la cible : le backswing emmène les mains côté trail.
    const top = at('top');
    let tdir = 1;
    // Médiane sur toute la montée : un poignet mal placé au sommet ne retourne pas tout.
    const dxs = [];
    for (let i = ev.address + 1; i <= ev.top; i++) dxs.push(P(frames[i]).hands.x - a.hands.x);
    const s = [...dxs].sort((p, q) => p - q);
    if ((s[s.length >> 1] ?? top.hands.x - a.hands.x) > 0) { tdir = -1; }
    if (tdir === -1) flipped = true;
    const dx = (p, q) => ((p.x - q.x) * tdir) / shW; // + = vers la cible
    const imp = at('impact'), fin = at('finish');

    add({ id: 'stance_ratio', phase: 'address', label: 'Largeur de stance / épaules', unit: '×', decimals: 2,
      value: Math.abs(a.la.x - a.ra.x) / shW, ref: 'STANCE-RATIO', conf: cf(['address'], [LM.lAnkle, LM.rAnkle, LM.lShoulder, LM.rShoulder]) });
    add({ id: 'shoulder_tilt_address', phase: 'address', label: 'Inclinaison des épaules', unit: '°',
      value: angleToHorizontal(a.ls, a.rs), ref: 'SHOULDER-ANGLE' });
    add({ id: 'spine_tilt_address', phase: 'address', label: 'Colonne inclinée côté opposé à la cible', unit: '°',
      value: -tdir * tiltFromVertical(a.hip, a.sh) });
    add({ id: 'hip_sway_top', phase: 'top', label: 'Déplacement des hanches au sommet', unit: '% ép.',
      value: dx(top.hip, a.hip) * 100, help: 'Négatif = les hanches partent à l’opposé de la cible (sway).' });
    add({ id: 'head_move_top', phase: 'top', label: 'Déplacement de la tête au sommet', unit: '% ép.',
      value: dx(top.head, a.head) * 100 });
    add({ id: 'trail_knee_top', phase: 'top', label: 'Flexion genou arrière au sommet', unit: '°',
      value: jointAngle(top.rh, top.rk, top.ra), ref: 'RIGHT-LEG-ANGLE', conf: cf(['top'], LEG_R) });
    add({ id: 'lead_arm_midback', phase: 'midback', label: 'Bras avant (coude) à mi-montée', unit: '°',
      value: jointAngle(at('midback').ls, at('midback').le, at('midback').lw), ref: 'LEFT-ARM-ANGLE',
      conf: cf(['midback'], ARM_L) });
    add({ id: 'hip_slide_impact', phase: 'impact', label: 'Hanches vers la cible à l’impact', unit: '% ép.',
      value: dx(imp.hip, a.hip) * 100 });
    add({ id: 'head_move_impact', phase: 'impact', label: 'Déplacement de la tête à l’impact', unit: '% ép.',
      value: dx(imp.head, a.head) * 100 });
    add({ id: 'hands_ahead_impact', phase: 'impact', label: 'Mains en avant à l’impact (vs adresse)', unit: '% ép.',
      value: dx(imp.hands, a.hands) * 100, help: 'Indicateur de shaft lean : positif = mains devant leur position d’adresse.' });
    add({ id: 'shoulder_tilt_impact', phase: 'impact', label: 'Inclinaison des épaules à l’impact', unit: '°',
      value: angleToHorizontal(imp.ls, imp.rs), ref: 'SHOULDER-ANGLE' });
    add({ id: 'lead_arm_impact', phase: 'impact', label: 'Bras avant (coude) à l’impact', unit: '°',
      value: jointAngle(imp.ls, imp.le, imp.lw), ref: 'LEFT-ARM-ANGLE', conf: cf(['impact'], ARM_L) });
    add({ id: 'finish_balance', phase: 'finish', label: 'Hanches au-dessus du pied avant au finish', unit: '% ép.',
      value: dx(fin.hip, fin.la) * 100, help: 'Proche de 0 = poids transféré sur le pied avant. Négatif = resté en arrière.' });
  } else {
    const torso = dist(a.sh, a.hip) || 1;
    // Côté balle : les mains pendent devant les hanches à l'adresse.
    const bdir = Math.sign(a.hands.x - a.hip.x) || 1;
    const bend = (p) => Math.abs(tiltFromVertical(p.hip, p.sh));
    const toBall = (p, q) => ((p.x - q.x) * bdir) / torso;
    const imp = at('impact'), top = at('top');
    const bodyH = Math.abs(mid(a.la, a.ra).y - a.head.y) || 1;

    add({ id: 'spine_angle_address', phase: 'address', label: 'Angle de colonne (penché en avant)', unit: '°',
      value: bend(a), conf: cf(['address'], TORSO),
      help: 'Dépend de la hauteur et de la position de la caméra : compare-le surtout à tes propres swings.' });
    add({ id: 'trail_knee_address', phase: 'address', label: 'Flexion genou arrière à l’adresse', unit: '°',
      value: jointAngle(a.rh, a.rk, a.ra), ref: 'LOWER-ANGLE', conf: cf(['address'], LEG_R) });
    add({ id: 'head_height_top', phase: 'top', label: 'Hauteur de tête au sommet (vs adresse)', unit: '% taille', decimals: 1,
      value: ((a.head.y - top.head.y) / bodyH) * 100, help: 'Négatif = la tête descend.' });
    // Chemin des mains comparé à la même hauteur (mi-chemin entre l'adresse et le sommet),
    // à la montée puis à la descente : on évite ainsi le biais du plan incliné.
    const handsAt = (i) => P(frames[i]).hands;
    const yMid = (a.hands.y + top.hands.y) / 2;
    const closest = (from, to) => {
      let best = from;
      for (let i = from; i <= to; i++) if (Math.abs(handsAt(i).y - yMid) < Math.abs(handsAt(best).y - yMid)) best = i;
      return best;
    };
    const iUp = closest(ev.address, ev.top), iDown = closest(ev.top, ev.impact);
    add({ id: 'hand_path_downswing', phase: 'middown', label: 'Mains vers la balle en descente (vs montée)', unit: '% tronc',
      value: toBall(handsAt(iDown), handsAt(iUp)) * 100,
      help: 'Positif = les mains descendent plus loin du corps qu’à la montée : tendance over-the-top.' });
    add({ id: 'spine_angle_change_impact', phase: 'impact', label: 'Variation de l’angle de colonne à l’impact', unit: '°',
      value: bend(imp) - bend(a),
      help: 'Négatif = le buste se redresse (perte de posture).' });
    add({ id: 'hip_toward_ball_impact', phase: 'impact', label: 'Hanches vers la balle à l’impact', unit: '% tronc',
      value: toBall(imp.rh, a.rh) * 100, conf: cf(['address', 'impact'], [LM.rHip]),
      help: 'Hanche arrière (côté caméra). Positif = le bassin avance vers la balle (early extension).' });
    add({ id: 'head_height_impact', phase: 'impact', label: 'Hauteur de tête à l’impact (vs adresse)', unit: '% taille', decimals: 1,
      value: ((a.head.y - imp.head.y) / bodyH) * 100 });
  }
  for (const m of out) {
    m.view = view;
    m.conf = m.conf ?? 1;
    m.lowConfidence = m.conf < 0.5;
  }
  return { metrics: out.filter((m) => Number.isFinite(m.value)), warnings, flipped };
}
