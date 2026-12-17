// Orchestration de l'analyse : poses brutes -> phases -> mesures -> comparaison -> feedback.
// Fonction pure, utilisée par l'app (navigateur) et par les tests (Node).

import { prepareFrames, swapAllLeftRight, LM } from './signal.js';
import { applyManualEvents, detectEvents } from './events.js';
import { computeMetrics, guessView } from './metrics.js';
import { compare, clubById, personalReference } from './reference.js';
import { coach } from './coach.js';

/**
 * Prépare les poses et calcule les mesures pour des phases données.
 * Partagé par l'app et par l'entraînement (tools/metrics_cli.mjs), pour mesurer les pros
 * exactement comme on mesure l'utilisateur.
 */
export function measure(frames, ev, fps, view) {
  const warnings = [];
  const a = frames[ev.address];
  if (view === 'dtl') {
    // De derrière, le côté arrière (droit pour un droitier) est le plus proche de la caméra.
    // Si le modèle dit l'inverse à l'adresse, son étiquetage gauche/droite est inversé.
    const zR = a[LM.rShoulder].z + a[LM.rHip].z, zL = a[LM.lShoulder].z + a[LM.lHip].z;
    if (zR > zL) frames = swapAllLeftRight(frames);
  } else if (a[LM.lShoulder].x < a[LM.rShoulder].x) {
    // De face, un droitier a son épaule gauche (côté cible) à droite de l'image.
    frames = swapAllLeftRight(frames);
    warnings.push("Gauche et droite semblaient inversés sur la vidéo : corrigé automatiquement. Vérifie la latéralité dans les réglages si les mesures te paraissent étranges.");
  }
  const r = computeMetrics(frames, ev, fps, view);
  return { frames, metrics: r.metrics, warnings: [...warnings, ...r.warnings], flipped: r.flipped };
}

/**
 * input : { frames, width, height, fps, speed?, view?: 'face'|'dtl'|'auto', club, leftHanded, trackman, refs, history, eventModel }
 * manual : phases recalées à la main ({ impact: 412, ... }).
 * speed : facteur de ralenti déclaré (1 = vitesse réelle, 4 = 120 i/s, 8 = 240 i/s).
 * Les images sont échantillonnées en temps vidéo : en temps réel, la cadence vaut fps × speed.
 */
export function analyzeSwing(input) {
  const r = analyzeOnce(input);
  // De face, si les mains partent du mauvais côté, c'est presque toujours la latéralité :
  // on refait l'analyse dans l'autre sens plutôt que de donner des mesures inversées.
  if (r.view === 'face' && r.flipped) {
    const lh = !input.leftHanded;
    const r2 = analyzeOnce({ ...input, leftHanded: lh });
    if (!r2.flipped) {
      r2.warnings.unshift(`Ce swing ressemble à celui d'un ${lh ? 'gaucher' : 'droitier'} : il a été analysé comme tel. Si c'est faux, vérifie la latéralité dans Réglages.`);
      return r2;
    }
  }
  return r;
}

function analyzeOnce(input) {
  const speed = [1, 2, 4, 8].includes(Number(input.speed)) ? Number(input.speed) : 1;
  const fps = input.fps * speed;
  const { width, height, club = 'fer7', leftHanded = false, trackman = null, refs = null, history = [] } = input;
  const prepared = prepareFrames(input.frames, width, height, { mirror: leftHanded, smoothWin: Math.max(1, Math.round(fps / 60)) });
  let events = detectEvents(prepared, fps, input.eventModel || null);
  const auto = events.frames;
  if (input.manual && Object.keys(input.manual).length) {
    const m = applyManualEvents(auto, input.manual, fps);
    if (m.error) throw new Error(m.error);
    events = m;
  }
  const guessed = guessView(prepared, events.frames);
  const view = !input.view || input.view === 'auto' ? guessed.view : input.view;
  const warnings = [...events.warnings];
  if (input.view && input.view !== 'auto' && input.view !== guessed.view) {
    warnings.push(`La vue choisie (${input.view === 'face' ? 'de face' : 'de derrière'}) ne ressemble pas à la vidéo : vérifie ce choix.`);
  }
  const m = measure(prepared, events.frames, fps, view);
  warnings.push(...m.warnings);
  let metrics = m.metrics;
  // Vidéo ralentie : les durées ne veulent plus rien dire.
  if (events.slowMotion) metrics = metrics.filter((x) => x.id !== 'tempo' && x.id !== 'backswing_time');
  const personal = personalReference(history, club, view);
  const compared = compare(metrics, refs, club, personal);
  const clubGroup = clubById(club).group;
  let feedback;
  if (events.confidence < 0.5) {
    feedback = {
      priorities: [], strengths: [], notes: [],
      summary: events.slowMotion
        ? `Je n'ai pas réussi à repérer les phases du swing avec assez de certitude. La vidéo semble filmée au ralenti (sans doute ×${events.slowGuess}) : choisis cette vitesse pour relancer le calcul, ou recale les phases à la main sous la vidéo.`
        : "Je n'ai pas réussi à repérer les phases du swing avec assez de certitude, donc pas de conseil cette fois. Vérifie que la vidéo montre un swing complet, de l'adresse au finish, ou recale les phases à la main sous la vidéo.",
    };
  } else {
    feedback = coach(compared, { view, clubGroup, trackman, leftHanded });
  }
  return {
    view, viewGuess: guessed, club, leftHanded, fps, speed,
    events: events.frames, eventConfidence: events.confidence, eventMethod: events.method, autoEvents: auto, flipped: Boolean(m.flipped), slowMotion: Boolean(events.slowMotion), slowGuess: events.slowGuess || 1,
    metrics: compared, feedback, warnings, personalN: personal ? Object.values(personal)[0]?.n : 0,
  };
}
