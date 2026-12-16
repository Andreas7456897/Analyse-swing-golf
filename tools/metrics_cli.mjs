// Calcule les mesures de l'app pour une pose + des phases connues (utilisé par
// training/pro_references.py pour mesurer les pros de GolfDB avec le même code que l'app).
// Usage : node tools/metrics_cli.mjs < entrée.json > sortie.json
//   entrée : [{ id, view: 'face'|'dtl', frames, width, height, fps, events: {address,...} }]
import { prepareFrames } from '../web/js/core/signal.js';
import { computeMetrics } from '../web/js/core/metrics.js';

let raw = '';
process.stdin.on('data', (c) => { raw += c; });
process.stdin.on('end', () => {
  const out = [];
  for (const s of JSON.parse(raw)) {
    try {
      const frames = prepareFrames(s.frames, s.width, s.height, { smoothWin: Math.max(1, Math.round(s.fps / 60)) });
      const { metrics } = computeMetrics(frames, s.events, s.fps, s.view);
      out.push({ id: s.id, metrics: Object.fromEntries(metrics.filter((m) => !m.lowConfidence).map((m) => [m.id, m.value])) });
    } catch (e) { out.push({ id: s.id, error: e.message }); }
  }
  process.stdout.write(JSON.stringify(out));
});
