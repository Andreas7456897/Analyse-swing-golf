import test from 'node:test';
import assert from 'node:assert/strict';
import { calloutsFor, fadeAt, lm, smoothPath } from '../web/js/core/focus.js';

test('calloutsFor : problèmes d’abord, une étiquette par partie du corps, mesures peu fiables écartées', () => {
  const ms = [
    { id: 'head_move_impact', phase: 'impact', status: 'ok', conf: 0.9 },
    { id: 'head_height_impact', phase: 'impact', status: 'bad', conf: 0.9 },
    { id: 'lead_arm_impact', phase: 'impact', status: 'warn', conf: 0.1 },
    { id: 'shoulder_tilt_impact', phase: 'impact', status: 'warn', conf: 0.8 },
    { id: 'tempo', phase: 'impact', status: 'bad' },
  ];
  const c = calloutsFor(ms, 'impact');
  assert.deepEqual(c.map((x) => x.text), ['Tête à corriger', 'Épaules à surveiller']);
});

test('lm : côté cible selon la main du joueur', () => {
  assert.equal(lm('lead', 'Elbow'), 13);
  assert.equal(lm('lead', 'Elbow', true), 14);
  assert.equal(lm('trail', 'Knee'), 26);
});

test('fadeAt et smoothPath', () => {
  assert.equal(fadeAt(10, 10, 6), 1);
  assert.equal(fadeAt(20, 10, 6), 0);
  assert.ok(fadeAt(15, 10, 6) > 0 && fadeAt(15, 10, 6) < 1);
  const p = smoothPath([{ x: 0, y: 0 }, { x: 3, y: 0 }, null, { x: 6, y: 0 }], 1);
  assert.equal(p[1].x, 1.5); assert.equal(p[2], null);
});

test('targetOf et rotateTo : position visée seulement hors zone, dans le bon sens', async () => {
  const { targetOf, rotateTo } = await import('../web/js/core/focus.js');
  const t = targetOf({ id: 'trail_knee_top', value: 140, unit: '°', status: 'bad', side: -1, refRange: { p10: 152, p90: 172 } });
  assert.equal(t.goal, 152);
  assert.equal(targetOf({ id: 'trail_knee_top', value: 160, unit: '°', status: 'ok', side: 0, refRange: { p10: 152, p90: 172 } }).goal, null);
  assert.equal(targetOf({ id: 'tempo', value: 3, status: 'ok', refRange: { p10: 2, p90: 4 } }), null);
  // a au-dessus de b, c à droite (90°) : viser 180° doit pointer vers le bas.
  const g = rotateTo({ x: 0, y: -1 }, { x: 0, y: 0 }, { x: 1, y: 0 }, 180);
  assert.ok(Math.abs(Math.sin(g) - 1) < 1e-9);
});
