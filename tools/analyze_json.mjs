// Analyse un fichier de poses (sortie de training/extract_pose.py) avec le code de l'app.
// Usage : node tools/analyze_json.mjs poses.json sortie.json [ralenti] [vue]
import fs from 'node:fs';
import { analyzeSwing } from '../web/js/core/analyze.js';
import { cleanPose } from '../web/js/core/clean.js';
const [inp, out, speed = '1', view = 'auto'] = process.argv.slice(2);
const pose = JSON.parse(fs.readFileSync(inp));
pose.times ||= pose.frames.map((_, i) => i / pose.fps);
if (!process.env.RAW) { const c = cleanPose(pose.frames, pose.width, pose.height, { fps: pose.fps * Number(speed) }); pose.frames = c.frames; console.log('corrections', c.fixes); }
const refs = JSON.parse(fs.readFileSync(new URL('../web/data/references.json', import.meta.url)));
const r = analyzeSwing({ ...pose, speed: Number(speed), club: 'fer7', view, refs });
fs.writeFileSync(out, JSON.stringify({ pose, r }));
console.log('view', r.view, 'conf', r.eventConfidence, Object.entries(r.events).map(([k, i]) => `${k}:${pose.times[i].toFixed(2)}`).join(' '));
console.log(r.warnings.join('\n'));
