// Tests du cœur d'analyse (Node, sans navigateur) : node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { analyzeSwing } from '../web/js/core/analyze.js';
import { prepareFrames, jointAngle, tiltFromVertical } from '../web/js/core/signal.js';
import { detectEvents } from '../web/js/core/events.js';
import { parseTrackmanText } from '../web/js/core/trackman.js';
import { rate } from '../web/js/core/reference.js';
import { coach } from '../web/js/core/coach.js';
import { reportText } from '../web/js/core/report.js';

const pose = JSON.parse(fs.readFileSync(new URL('./fixtures/golfdb_test_video.pose.json', import.meta.url)));
const refs = JSON.parse(fs.readFileSync(new URL('../web/data/references.json', import.meta.url)));

test('géométrie de base', () => {
  assert.equal(Math.round(jointAngle({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 })), 90);
  assert.equal(Math.round(jointAngle({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 })), 180);
  assert.equal(Math.round(tiltFromVertical({ x: 0, y: 10 }, { x: 10, y: 0 })), 45);
});

test('phases détectées dans l’ordre et proches du visuel (swing GolfDB de test)', () => {
  const f = prepareFrames(pose.frames, pose.width, pose.height);
  const { frames: ev, confidence } = detectEvents(f, pose.fps);
  const order = ['address', 'toeup', 'midback', 'top', 'middown', 'impact', 'midfollow', 'finish'].map((k) => ev[k]);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  // Repères vérifiés à l'œil : sommet ≈ 114–122 (club au plus loin vers 115–119, descente engagée à 122), impact ≈ 136–142.
  assert.ok(ev.top >= 112 && ev.top <= 122, `sommet ${ev.top}`);
  assert.ok(ev.impact >= 135 && ev.impact <= 143, `impact ${ev.impact}`);
  assert.ok(ev.address >= 55 && ev.address <= 75, `adresse ${ev.address}`);
  assert.ok(confidence > 0.5);
});

test('analyse complète : vue devinée, mesures, feedback', () => {
  const r = analyzeSwing({ ...pose, club: 'driver', refs, view: 'auto' });
  assert.equal(r.view, 'dtl');
  assert.ok(r.metrics.length >= 5);
  // Descente de 0,7 s sur ce clip : vidéo ralentie, donc tempo et durées retirés.
  assert.equal(r.slowMotion, true);
  assert.ok(!r.metrics.some((m) => m.id === 'tempo'));
  assert.ok(r.metrics.every((m) => Number.isFinite(m.value)));
  assert.ok(r.feedback.priorities.length <= 3);
  assert.ok(reportText({ ...r, date: new Date().toISOString(), good: false, trackman: null }).includes('Mesures'));
});

test('un gaucher est analysé en miroir sans erreur', () => {
  const mirrored = { ...pose, frames: pose.frames.map((f) => f && f.map(([x, y, z, v]) => [1 - x, y, z, v])) };
  const a = analyzeSwing({ ...pose, club: 'fer7', refs, view: 'dtl' });
  const b = analyzeSwing({ ...mirrored, club: 'fer7', refs, view: 'dtl', leftHanded: true });
  assert.deepEqual(a.events, b.events);
  const A = Object.fromEntries(a.metrics.map((m) => [m.id, m.value]));
  for (const m of b.metrics) assert.ok(Math.abs(m.value - A[m.id]) < 1e-6, m.id);
});

test('statut par rapport à une plage', () => {
  const ref = { p10: 10, p50: 20, p90: 30 };
  assert.equal(rate(20, ref).status, 'ok');
  assert.equal(rate(32, ref).status, 'warn');
  assert.equal(rate(45, ref).status, 'bad');
  assert.equal(rate(5, null).status, 'none');
});

test('lecture Trackman : libellés, côtés L/R, valeur sur la ligne suivante', () => {
  const v = parseTrackmanText('CLUB SPEED\n92.3 mph\nAttack Ang. -2.1 deg\nClub Path 4.3 L\nFace Ang. 1.2 R\nSpin Rate 2650 rpm\nSpin Axis 3.4 R\nCarry 201,5 m');
  assert.equal(v.clubSpeed, 92.3); assert.equal(v.attackAngle, -2.1); assert.equal(v.clubPath, -4.3);
  assert.equal(v.faceAngle, 1.2); assert.equal(v.spinRate, 2650); assert.equal(v.spinAxis, 3.4); assert.equal(v.carry, 201.5);
});

test('le coach utilise Trackman pour confirmer un chemin extérieur-intérieur', () => {
  const metrics = [{ id: 'hand_path_downswing', value: 2, status: 'none', view: 'dtl' }];
  const f = coach(metrics, { view: 'dtl', clubGroup: 'fers', trackman: { clubPath: -5, faceAngle: -1 } });
  assert.equal(f.priorities[0].id, 'ott');
  assert.ok(f.notes.some((n) => n.includes('chemin')));
});

test('sans fichier de références, l’analyse ne plante pas', () => {
  const r = analyzeSwing({ ...pose, club: 'fer7', refs: null, view: 'face' });
  assert.ok(Array.isArray(r.feedback.priorities));
});

test('vidéo qui commence en plein swing : pas de conseil inventé', () => {
  const cut = { ...pose, frames: pose.frames.slice(100) };
  const r = analyzeSwing({ ...cut, club: 'driver', refs, view: 'dtl' });
  assert.ok(r.eventConfidence < 0.5 || r.warnings.length > 0);
  if (r.eventConfidence < 0.5) assert.equal(r.feedback.priorities.length, 0);
});

test('timestamps : deux analyses de suite donnent le même résultat', () => {
  const a = analyzeSwing({ ...pose, club: 'driver', refs, view: 'dtl' });
  const b = analyzeSwing({ ...pose, club: 'driver', refs, view: 'dtl' });
  assert.deepEqual(a.events, b.events);
});

test('ralenti déclaré : la cadence réelle est corrigée et le tempo revient', () => {
  const r = analyzeSwing({ ...pose, speed: 2, club: 'driver', refs, view: 'auto' });
  assert.equal(r.speed, 2);
  assert.equal(r.slowMotion, false);
  assert.ok(r.metrics.some((m) => m.id === 'tempo'));
  assert.ok(r.events.top >= 112 && r.events.top <= 122, `sommet ${r.events.top}`);
  assert.ok(r.events.impact >= 135 && r.events.impact <= 143, `impact ${r.events.impact}`);
});

test('vidéo longue : la fenêtre du swing est retrouvée', async () => {
  const { findSwingWindow } = await import('../web/js/core/swing-window.js');
  // Clip de test sous-échantillonné à ~5 i/s, précédé de 10 s et suivi de 8 s d'attente.
  const step = Math.round(pose.fps / 5);
  const idleA = pose.frames.find(Boolean), idleB = [...pose.frames].reverse().find(Boolean);
  const frames = [], times = [];
  for (let i = 0; i < 50; i++) { frames.push(idleA); times.push(i * 0.2); }
  for (let i = 0; i < pose.frames.length; i += step) { frames.push(pose.frames[i]); times.push(10 + i / pose.fps); }
  const tEnd = times.at(-1);
  for (let i = 1; i <= 40; i++) { frames.push(idleB); times.push(tEnd + i * 0.2); }
  const [t0, t1] = findSwingWindow(times, frames);
  assert.ok(t0 <= 10 + 60 / pose.fps && t1 >= 10 + 180 / pose.fps, `fenêtre ${t0.toFixed(1)}–${t1.toFixed(1)}`);
  assert.ok(t1 - t0 < 20);
});

test('ralenti non déclaré (×4) : les phases restent trouvées', async () => {
  const { resampleUniform } = await import('../web/js/core/resample.js');
  const slow = resampleUniform(pose.frames.map((_, i) => (4 * i) / pose.fps), pose.frames, { minFps: pose.fps, maxFps: pose.fps, maxFrames: 5000 });
  assert.ok(Math.abs(slow.frames.length - 4 * pose.frames.length) < 8);
  const f = prepareFrames(slow.frames, pose.width, pose.height);
  const { frames: ev } = detectEvents(f, slow.fps);
  assert.ok(ev.top >= 4 * 112 && ev.top <= 4 * 122, `sommet ${ev.top / 4}`);
  assert.ok(ev.impact >= 4 * 135 && ev.impact <= 4 * 143, `impact ${ev.impact / 4}`);
  assert.ok(ev.address >= 4 * 50 && ev.address <= 4 * 80, `adresse ${ev.address / 4}`);
});

test('rééchantillonnage : pas constant, poses interpolées, trous conservés', async () => {
  const { resampleUniform } = await import('../web/js/core/resample.js');
  const p = (x) => Array.from({ length: 33 }, () => [x, 0.5, 0, 1]);
  const r = resampleUniform([0, 0.1, 0.2, 0.3, 1.0, 1.1], [p(0), p(0.1), p(0.2), p(0.3), p(1), p(1.1)]);
  assert.ok(Math.abs(r.fps - 10) < 0.5);
  assert.ok(Math.abs(r.frames[1][0][0] - 0.1) < 1e-3);
  assert.equal(r.frames[6], null); // 0,6 s : trou de 0,7 s, on ne devine pas
});
