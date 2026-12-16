// Détection des 8 phases du swing (convention GolfDB) à partir de la trajectoire des mains.
//
// Les 4 phases clés (adresse, sommet, impact, finish) sont trouvées par la cinématique
// des mains. Les 4 phases intermédiaires sont placées avec la répartition temporelle
// médiane mesurée sur les 1 400 swings annotés de GolfDB (training/build_references.py).
// C'est une méthode v0 : un modèle entraîné (training/train_events.py) la remplacera.

import { LM, mid, smooth1d, argMin, argMax, median } from './signal.js';
import { predict, decode } from './event-model.js';

export const PHASES = [
  { id: 'address', label: 'Adresse' },
  { id: 'toeup', label: 'Takeaway' },
  { id: 'midback', label: 'Mi-backswing' },
  { id: 'top', label: 'Sommet' },
  { id: 'middown', label: 'Mi-descente' },
  { id: 'impact', label: 'Impact' },
  { id: 'midfollow', label: 'Mi-traversée' },
  { id: 'finish', label: 'Finish' },
];

// Médianes GolfDB (n = 1 400) : position relative de chaque phase intermédiaire.
export const GOLFDB_TIMING = {
  toeup: 0.5, // (toeup - address) / (top - address)
  midback: 0.693, // (midback - address) / (top - address)
  middown: 0.567, // (middown - top) / (impact - top)
  midfollow: 0.114, // (midfollow - impact) / (finish - impact)
};

/**
 * frames : sortie de prepareFrames (pixels).
 * fps : images par seconde de la séquence analysée.
 * Retourne { frames: {address, toeup, ...}, confidence: 0..1, warnings: [] }.
 */
export function detectEvents(frames, fps, model = null) {
  if (model && frames.length >= 16) {
    // Le modèle a été entraîné à ~30 i/s : on lui donne la même cadence, puis on revient aux indices d'origine.
    const step = Math.max(1, fps / (model.fps || 30));
    const idx = [];
    for (let t = 0; t < frames.length; t += step) idx.push(Math.round(t));
    const pos = decode(predict(model, idx.map((i) => frames[i]))).map((p) => idx[p]);
    const ev = Object.fromEntries(PHASES.map((p, i) => [p.id, pos[i]]));
    const check = plausibility(ev, fps);
    if (check.confidence >= 0.6) return { frames: ev, ...check, method: 'model' };
    // Résultat du modèle peu plausible : on repasse sur la méthode cinématique.
  }
  return heuristicEvents(frames, fps);
}

// Contrôle de cohérence : ordre des phases et durées (backswing 0,4–2,5 s, descente 0,12–0,8 s).
function plausibility(ev, fps) {
  const warnings = [];
  let confidence = 1;
  const order = PHASES.map((p) => ev[p.id]);
  if (order.some((v, i) => i > 0 && v <= order[i - 1])) { confidence = 0.1; warnings.push('Ordre des phases incohérent.'); }
  const back = (ev.top - ev.address) / fps, down = (ev.impact - ev.top) / fps;
  if (back < 0.4 || back > 2.5) { confidence -= 0.3; warnings.push(`Backswing inhabituel (${back.toFixed(2)} s).`); }
  if (down < 0.12 || down > 0.8) { confidence -= 0.3; warnings.push(`Descente inhabituelle (${down.toFixed(2)} s).`); }
  // Une descente de pro dure 0,25–0,35 s ; au-delà de 0,5 s, la vidéo est très probablement ralentie.
  const slowMotion = down > 0.5;
  if (slowMotion) warnings.push('Vidéo ralentie probable : le tempo n’est pas utilisé. Si tu as filmé au ralenti, choisis « Ralenti ×4 » ou « ×8 » (Corriger l’analyse) pour le retrouver.');
  return { confidence: Math.max(0, confidence), warnings, slowMotion };
}

function heuristicEvents(frames, fps) {
  const n = frames.length;
  const warnings = [];
  const hands = frames.map((f) => mid(f[LM.lWrist], f[LM.rWrist]));
  const w = Math.max(1, Math.round(fps / 30));
  const hy = smooth1d(hands.map((h) => h.y), w);
  const hx = smooth1d(hands.map((h) => h.x), w);
  const speed = hy.map((_, i) => (i === 0 ? 0 : Math.hypot(hx[i] - hx[i - 1], hy[i] - hy[i - 1]) * fps));

  // Échelle : taille du corps (nez → chevilles) à la première image.
  const f0 = frames[0];
  const bodyH = Math.abs(mid(f0[LM.lAnkle], f0[LM.rAnkle]).y - f0[LM.nose].y) || 1;

  // 1. Pic de vitesse des mains = descente, juste avant l'impact.
  const peak = argMax(speed);
  const peakSpeed = speed[peak];
  if (peakSpeed < bodyH * 1.5) warnings.push('Mouvement des mains faible : la vidéo contient-elle un swing complet ?');

  // 2. Sommet = mains au plus haut (y minimal) dans les 2 s avant le pic.
  const top = argMin(hy, Math.max(0, peak - Math.round(2 * fps)), peak);

  // 3. Impact = mains au plus bas après le sommet, peu après le pic de vitesse.
  const impact = argMax(hy, top, Math.min(n - 1, peak + Math.round(0.25 * fps)));

  // 4. Adresse : on prend la plus longue période calme dans les 2,5 s avant le sommet
  //    (mains immobiles), puis le dernier instant où les mains sont encore à cette position.
  const calm = peakSpeed * 0.06;
  const sspeed = smooth1d(speed, Math.max(1, Math.round(0.05 * fps)));
  const winFrom = Math.max(0, top - Math.round(2.5 * fps));
  const winTo = Math.max(winFrom, top - Math.round(0.3 * fps));
  let best = [winFrom, winFrom], runStart = -1;
  for (let i = winFrom; i <= winTo + 1; i++) {
    const isCalm = i <= winTo && sspeed[i] < calm;
    if (isCalm && runStart < 0) runStart = i;
    if (!isCalm && runStart >= 0) {
      if (i - runStart > best[1] - best[0]) best = [runStart, i];
      runStart = -1;
    }
  }
  if (best[1] === best[0]) {
    // Aucune période calme (vidéo qui commence en plein swing) : on prend l'instant le plus lent.
    const k = argMin(sspeed, winFrom, winTo);
    best = [k, k + 1];
    warnings.push("Pas d'adresse visible au début de la vidéo : filme quelques secondes avant le swing.");
  }
  const rest = { x: median(hx.slice(best[0], best[1])), y: median(hy.slice(best[0], best[1])) };
  let address = top;
  while (address > best[0] && Math.hypot(hx[address] - rest.x, hy[address] - rest.y) > 0.02 * bodyH) address--;
  if (best[1] - best[0] < 0.2 * fps) warnings.push('Pas de vraie pause à l’adresse détectée : la phase d’adresse est approximative.');
  if (address === 0 && speed[0] >= calm) warnings.push("L'adresse n'est pas visible au début de la vidéo.");

  // 5. Finish = mains hautes et immobiles après l'impact.
  const after = Math.min(n - 1, impact + Math.round(3 * fps));
  const highest = argMin(hy, impact, after);
  let finish = highest;
  while (finish < after && speed[finish] > calm) finish++;
  if (finish >= n - 1) warnings.push('Le finish semble coupé en fin de vidéo.');

  const at = (a, b, r) => Math.min(b - 1, Math.max(a + 1, Math.round(a + (b - a) * r)));
  const ev = {
    address, top, impact, finish,
    toeup: at(address, top, GOLFDB_TIMING.toeup),
    midback: at(address, top, GOLFDB_TIMING.midback),
    middown: at(top, impact, GOLFDB_TIMING.middown),
    midfollow: at(impact, finish, GOLFDB_TIMING.midfollow),
  };

  const check = plausibility(ev, fps);
  return { frames: ev, confidence: check.confidence, slowMotion: check.slowMotion, warnings: [...warnings, ...check.warnings], method: 'heuristic', debug: { peak, peakSpeed, bodyH } };
}

/** Tempo = durée backswing / durée descente (ratio, sans unité). */
export function tempo(ev) {
  return (ev.top - ev.address) / Math.max(1, ev.impact - ev.top);
}

export { median };
