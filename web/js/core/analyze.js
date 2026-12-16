// Orchestration de l'analyse : poses brutes -> phases -> mesures -> comparaison -> feedback.
// Fonction pure, utilisée par l'app (navigateur) et par les tests (Node).

import { prepareFrames, swapAllLeftRight, LM } from './signal.js';
import { detectEvents } from './events.js';
import { computeMetrics, guessView } from './metrics.js';
import { compare, clubById, personalReference } from './reference.js';
import { coach } from './coach.js';

/**
 * input : { frames, width, height, fps, view?: 'face'|'dtl'|'auto', club, leftHanded, trackman, refs, history }
 */
export function analyzeSwing(input) {
  const { width, height, fps, club = 'fer7', leftHanded = false, trackman = null, refs = null, history = [] } = input;
  let frames = prepareFrames(input.frames, width, height, { mirror: leftHanded, smoothWin: Math.max(1, Math.round(fps / 60)) });
  const events = detectEvents(frames, fps, input.eventModel || null);
  const guessed = guessView(frames, events.frames);
  const view = !input.view || input.view === 'auto' ? guessed.view : input.view;
  const warnings = [...events.warnings];
  if (input.view && input.view !== 'auto' && input.view !== guessed.view) {
    warnings.push(`La vue choisie (${input.view === 'face' ? 'de face' : 'de derrière'}) ne ressemble pas à la vidéo : vérifie ce choix.`);
  }
  // De derrière (DTL), le côté arrière (droit pour un droitier) est le plus proche de la caméra.
  // Si le modèle dit l'inverse à l'adresse, son étiquetage gauche/droite est inversé.
  if (view === 'dtl') {
    const a = frames[events.frames.address];
    const zR = a[LM.rShoulder].z + a[LM.rHip].z, zL = a[LM.lShoulder].z + a[LM.lHip].z;
    if (zR > zL) frames = swapAllLeftRight(frames);
  }
  const { metrics, warnings: mw } = computeMetrics(frames, events.frames, fps, view);
  warnings.push(...mw);
  const personal = personalReference(history, club, view);
  const compared = compare(metrics, refs, club, personal);
  const feedback = coach(compared, { view, clubGroup: clubById(club).group, trackman });
  return {
    view, viewGuess: guessed, club, leftHanded, fps,
    events: events.frames, eventConfidence: events.confidence,
    metrics: compared, feedback, warnings, personalN: personal ? Object.values(personal)[0]?.n : 0,
    framesPx: frames, // pour dessiner les overlays
  };
}
