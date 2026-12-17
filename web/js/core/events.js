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
  { id: 'toeup', label: 'Départ' },
  { id: 'midback', label: 'Mi-montée' },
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
  // Facteur de ralenti probable (descente réelle d'environ 0,3 s) : 2, 4 ou 8.
  const guess = [2, 4, 8].reduce((b, k) => (Math.abs(Math.log(down / 0.3 / k)) < Math.abs(Math.log(down / 0.3 / b)) ? k : b), 2);
  if (slowMotion) warnings.push(`Vidéo ralentie probable (sans doute ×${guess}) : le tempo n’est pas utilisé. Choisis « Ralenti ×${guess} » pour le retrouver.`);
  return { confidence: Math.max(0, confidence), warnings, slowMotion, slowGuess: slowMotion ? guess : 1 };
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
  const bodyH = median(frames.filter((_, i) => i % 5 === 0).map((f) => Math.abs(mid(f[LM.lAnkle], f[LM.rAnkle]).y - f[LM.nose].y))) || Math.abs(mid(f0[LM.lAnkle], f0[LM.rAnkle]).y - f0[LM.nose].y) || 1;

  // 1. Pic de vitesse des mains = descente, juste avant l'impact. On ne retient que les mains
  //    qui descendent : la traversée (mains qui remontent vite) peut aller aussi vite.
  const downSpeed = speed.map((v, i) => (i > 0 && hy[i] > hy[i - 1] ? v : 0));
  // Sommet = mains au plus haut avant un pic. On remonte le temps depuis le pic tant que
  // les mains ne sont pas nettement redescendues : indépendant de la vitesse de la vidéo.
  const topBefore = (pk) => {
    let t = pk, j = pk;
    const limit = Math.max(0, pk - Math.round(20 * fps));
    while (j > limit) {
      j--;
      if (hy[j] < hy[t]) t = j;
      else if (hy[j] > hy[t] + 0.3 * bodyH) break;
    }
    return t;
  };
  // Plusieurs pics possibles (ralenti iPhone : avant et après le swing, la vidéo repasse à vitesse
  // normale et un geste anodin y paraît très rapide). Le swing = la plus grande chute des mains
  // (sommet -> impact) ; à chute comparable, le premier dans le temps.
  const maxDown = Math.max(...downSpeed);
  const gap = Math.max(2, Math.round(0.3 * fps));
  const cands = [];
  for (let i = 1; i < n - 1; i++) {
    if (downSpeed[i] < 0.3 * maxDown || downSpeed[i] < downSpeed[i - 1] || downSpeed[i] < downSpeed[i + 1]) continue;
    const last = cands[cands.length - 1];
    if (last && i - last.i < gap) { if (downSpeed[i] > downSpeed[last.i]) cands[cands.length - 1] = { i }; continue; }
    cands.push({ i });
  }
  if (!cands.length) cands.push({ i: argMax(downSpeed) });
  for (const c of cands) {
    c.top = topBefore(c.i);
    c.drop = hy[argMax(hy, c.i, Math.min(n - 1, c.i + Math.round(0.25 * fps)))] - hy[c.top];
  }
  const bestDrop = Math.max(...cands.map((c) => c.drop));
  const chosen = cands.find((c) => c.drop >= 0.6 * bestDrop);
  const peak = chosen.i;
  const peakSpeed = speed[peak];
  if (peakSpeed < bodyH * 1.5) warnings.push('Mouvement des mains faible : la vidéo contient-elle un swing complet ?');
  // Au sommet, les mains restent un moment presque immobiles (très visible au ralenti) :
  // le sommet retenu est la fin de ce plateau, quand la descente commence vraiment.
  // Plateau = période continue après le point le plus haut où les mains restent à moins de 3 %
  // de la taille du corps de ce point (tolère le tremblement des points au ralenti).
  let plateauEnd = chosen.top;
  while (plateauEnd + 1 < peak && hy[plateauEnd + 1] <= hy[chosen.top] + 0.03 * bodyH) plateauEnd++;
  // Le club finit de monter pendant que les mains sont déjà presque immobiles : on se place
  // aux 7/10 du plateau (calé à l'œil sur le swing de test et sur un ralenti iPhone).
  const top = Math.round(chosen.top + 0.7 * (plateauEnd - chosen.top));

  // 3. Impact = mains au plus bas après le sommet, peu après le pic de vitesse.
  //    S : facteur de ralenti apparent (descente d'environ 0,3 s à vitesse réelle), pour adapter les fenêtres.
  let impact = argMax(hy, top, Math.min(n - 1, peak + Math.round(0.25 * fps)));
  const S = Math.min(10, Math.max(1, (impact - top) / fps / 0.35));
  if (S > 1.5) impact = argMax(hy, top, Math.min(n - 1, peak + Math.round(0.25 * fps * S)));

  // 4. Adresse : on prend la plus longue période calme dans les 2,5 s avant le sommet
  //    (mains immobiles), puis le dernier instant où les mains sont encore à cette position.
  const calm = peakSpeed * 0.06;
  const sspeed = smooth1d(speed, Math.max(1, Math.round(0.05 * fps * S)));
  const winFrom = Math.max(0, top - Math.round(2.5 * fps * S));
  const winTo = Math.max(winFrom, top - Math.round(0.3 * fps * S));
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
  if (best[1] - best[0] < 0.2 * fps * S) warnings.push('Pas de vraie pause à l’adresse détectée : la phase d’adresse est approximative.');
  if (address === 0 && speed[0] >= calm) warnings.push("L'adresse n'est pas visible au début de la vidéo.");

  // 5. Finish = mains hautes et immobiles après l'impact.
  const after = Math.min(n - 1, impact + Math.round(3 * fps * S));
  const highest = argMin(hy, impact, after);
  // Premier instant où les mains arrivent (presque) à leur point le plus haut : au finish tenu,
  // elles restent ensuite sur un plateau où le bruit déplacerait le maximum.
  // Finish = premier instant où les mains sont au-dessus des épaules et ralentissent nettement ;
  // sinon, le point le plus haut atteint.
  let finish = -1;
  for (let j = impact + 1; j <= after; j++) {
    const shY = (frames[j][LM.lShoulder].y + frames[j][LM.rShoulder].y) / 2;
    if (hy[j] < shY && sspeed[j] < 2 * calm) { finish = j; break; }
  }
  if (finish < 0) {
    finish = highest;
    const capF = Math.min(after, finish + Math.round(0.5 * fps * S));
    while (finish < capF && speed[finish] > calm) finish++;
  }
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
  return { frames: ev, confidence: check.confidence, slowMotion: check.slowMotion, slowGuess: check.slowGuess, warnings: [...warnings, ...check.warnings], method: 'heuristic', debug: { peak, peakSpeed, bodyH } };
}

/**
 * Phases recalées à la main : manual = { impact: 412, ... } (indices d'image).
 * Les phases intermédiaires non recalées sont replacées avec la répartition GolfDB.
 * Retourne le même format que detectEvents, ou une erreur lisible si l'ordre est impossible.
 */
export function applyManualEvents(auto, manual, fps) {
  const ev = { ...auto };
  for (const k of ['address', 'top', 'impact', 'finish']) if (Number.isInteger(manual[k])) ev[k] = manual[k];
  const at = (a, b, r) => Math.min(b - 1, Math.max(a + 1, Math.round(a + (b - a) * r)));
  ev.toeup = at(ev.address, ev.top, GOLFDB_TIMING.toeup);
  ev.midback = at(ev.address, ev.top, GOLFDB_TIMING.midback);
  ev.middown = at(ev.top, ev.impact, GOLFDB_TIMING.middown);
  ev.midfollow = at(ev.impact, ev.finish, GOLFDB_TIMING.midfollow);
  for (const k of ['toeup', 'midback', 'middown', 'midfollow']) if (Number.isInteger(manual[k])) ev[k] = manual[k];
  const order = PHASES.map((p) => ev[p.id]);
  const bad = order.findIndex((v, i) => i > 0 && v <= order[i - 1]);
  if (bad > 0) return { error: `« ${PHASES[bad].label} » doit venir après « ${PHASES[bad - 1].label} ».` };
  const check = plausibility(ev, fps);
  // L'utilisateur a vérifié les phases : la confiance est pleine, seules les alertes de durée restent.
  return { frames: ev, confidence: 1, slowMotion: check.slowMotion, slowGuess: check.slowGuess, warnings: check.warnings.filter((w) => !w.startsWith('Ordre')), method: 'manual' };
}

/** Tempo = durée backswing / durée descente (ratio, sans unité). */
export function tempo(ev) {
  return (ev.top - ev.address) / Math.max(1, ev.impact - ev.top);
}

export { median };
