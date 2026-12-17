// Remet des poses prises à des instants irréguliers (lecture vidéo, images sautées)
// sur une grille de temps régulière, nécessaire aux calculs de vitesse et de tempo.

/**
 * times : instants croissants (s) ; frames : poses ([x, y, z, v] × 33) ou null.
 * Retourne { times, frames, fps } à pas constant, au plus maxFrames images.
 */
export function resampleUniform(times, frames, { maxFps = 120, minFps = 10, maxFrames = 1500 } = {}) {
  const n = times.length;
  if (n < 2) return { times: [...times], frames: [...frames], fps: 30 };
  const dts = [];
  for (let i = 1; i < n; i++) dts.push(times[i] - times[i - 1]);
  dts.sort((a, b) => a - b);
  const medDt = dts[dts.length >> 1] || 1 / 30;
  const span = times[n - 1] - times[0];
  let fps = Math.min(maxFps, Math.max(minFps, 1 / medDt));
  if (span * fps > maxFrames) fps = maxFrames / span;
  const m = Math.max(2, Math.floor(span * fps) + 1);
  const dt = span / (m - 1);
  const maxGap = Math.max(2.5 * medDt, 1.5 * dt); // au-delà, on ne devine pas : pose manquante
  const outT = [], outF = [];
  let j = 0;
  for (let k = 0; k < m; k++) {
    const t = times[0] + k * dt;
    while (j < n - 2 && times[j + 1] < t) j++;
    const ta = times[j], tb = times[j + 1], fa = frames[j], fb = frames[j + 1];
    let f = null;
    if (fa && fb && tb - ta <= maxGap) {
      const w = tb > ta ? Math.min(1, Math.max(0, (t - ta) / (tb - ta))) : 0;
      f = fa.map((p, i) => p.map((v, c) => +(v + (fb[i][c] - v) * w).toFixed(5)));
    } else {
      const near = t - ta <= tb - t ? [fa, ta] : [fb, tb];
      if (near[0] && Math.abs(near[1] - t) <= medDt) f = near[0];
    }
    outT.push(+t.toFixed(4)); outF.push(f);
  }
  return { times: outT, frames: outF, fps: 1 / dt };
}
