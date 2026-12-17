// Détection de la tête de club dans Safari (modèle YOLO entraîné sur Colab, exécuté sur l'iPhone).
// Facultatif : si models/club.onnx n'existe pas, l'app fonctionne comme avant, sans tracé du club.

import { seek, nextFrame } from './pose-browser.js';
import { LM } from './core/signal.js';
import { decodeYolo, trackClubhead } from './core/club-track.js';

const MODEL = new URL('../models/club.onnx', import.meta.url).href;
const MANIFEST = new URL('../models/models.json', import.meta.url).href;
const IN = 640;
const CLUBHEAD = 0;
let sessionPromise = null;

/** Le modèle de club est-il disponible ? (vérifié une fois) */
let available = null;
export async function clubModelAvailable() {
  if (available == null) {
    // models.json dit si le modèle est installé (évite une requête en erreur quand il ne l'est pas).
    try { available = !!(await (await fetch(MANIFEST)).json()).club; } catch { available = false; }
  }
  return available;
}

function loadSession() {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      const ort = await import('../vendor/onnxruntime/ort.wasm.min.mjs');
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.wasmPaths = new URL('../vendor/onnxruntime/', import.meta.url).href;
      const session = await ort.InferenceSession.create(MODEL, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
      return { ort, session };
    })();
    sessionPromise.catch(() => { sessionPromise = null; });
  }
  return sessionPromise;
}

const mid = (f, a, b) => (f?.[a] && f?.[b] ? { x: (f[a][0] + f[b][0]) / 2, y: (f[a][1] + f[b][1]) / 2 } : null);

/**
 * Cherche la tête de club entre l'adresse et le finish.
 * pose : { frames, times, width, height } ; events : indices des phases.
 * Retourne { times, head: [[x, y, conf] | null], n } (coordonnées normalisées) ou null.
 */
export async function detectClub(video, pose, events, { maxSamples = 120, onProgress = () => {} } = {}) {
  if (!(await clubModelAvailable())) return null;
  const { ort, session } = await loadSession();
  const { frames, times } = pose;
  const W = video.videoWidth, H = video.videoHeight;
  const i0 = Math.max(0, events.address), i1 = Math.min(frames.length - 1, events.finish ?? frames.length - 1);
  if (i1 <= i0) return null;
  // Échantillons répartis sur le swing, plus serrés autour de la descente (là où le club va vite).
  const idx = new Set();
  const nA = Math.round(maxSamples * 0.55), nB = maxSamples - nA;
  for (let k = 0; k < nA; k++) idx.add(Math.round(i0 + (k / (nA - 1)) * (i1 - i0)));
  const d0 = events.top ?? i0, d1 = Math.min(i1, (events.impact ?? i1) + Math.round(0.4 * (events.impact - d0 || 1)));
  for (let k = 0; k < nB; k++) idx.add(Math.round(d0 + (k / Math.max(1, nB - 1)) * (d1 - d0)));
  const list = [...idx].filter((i) => i >= i0 && i <= i1).sort((a, b) => a - b);

  // Taille du golfeur (épaules → chevilles à l'adresse) : sert à cadrer et à juger les distances.
  const fa = frames[i0];
  const sh = mid(fa, LM.lShoulder, LM.rShoulder), hp = mid(fa, LM.lHip, LM.rHip);
  const torso = sh && hp ? Math.hypot((sh.x - hp.x) * W, (sh.y - hp.y) * H) : 0.25 * H;
  const side = Math.min(Math.max(W, H), Math.round(5.2 * torso)); // carré qui contient le golfeur et le club levé
  const cnv = document.createElement('canvas'); cnv.width = IN; cnv.height = IN;
  const ctx = cnv.getContext('2d', { willReadFrequently: true });
  const buf = new Float32Array(3 * IN * IN);

  // La vidéo doit être dans la page pour que Safari peigne ses images.
  const host = !video.isConnected ? video : null;
  if (host) {
    Object.assign(video.style, { position: 'fixed', left: '0', bottom: '0', width: '2px', height: '2px', opacity: '0.01', pointerEvents: 'none' });
    document.body.appendChild(video);
  }
  const samples = [];
  try {
    for (let n = 0; n < list.length; n++) {
      const i = list[n], f = frames[i];
      const t = times[i];
      const shown = nextFrame(video);
      await seek(video, t);
      await shown;
      // Cadre centré sur le haut des hanches (le club monte au-dessus de la tête).
      const c = mid(f, LM.lHip, LM.rHip) || hp || { x: 0.5, y: 0.5 };
      let sx = Math.round(c.x * W - side / 2), sy = Math.round(c.y * H - side * 0.55);
      sx = Math.max(Math.min(0, W - side), Math.min(Math.max(0, W - side), sx));
      sy = Math.max(Math.min(0, H - side), Math.min(Math.max(0, H - side), sy));
      // Seule la partie du cadre qui est dans la vidéo est copiée (Safari refuse les cadres qui débordent).
      const ax = Math.max(0, sx), ay = Math.max(0, sy), bx = Math.min(W, sx + side), by = Math.min(H, sy + side);
      const k = IN / side;
      ctx.fillStyle = '#727272'; ctx.fillRect(0, 0, IN, IN);
      ctx.drawImage(video, ax, ay, bx - ax, by - ay, (ax - sx) * k, (ay - sy) * k, (bx - ax) * k, (by - ay) * k);
      const px = ctx.getImageData(0, 0, IN, IN).data;
      for (let p = 0, q = 0; p < IN * IN; p++, q += 4) {
        buf[p] = px[q] / 255; buf[IN * IN + p] = px[q + 1] / 255; buf[2 * IN * IN + p] = px[q + 2] / 255;
      }
      const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', buf, [1, 3, IN, IN]) });
      const o = out[session.outputNames[0]];
      const cands = decodeYolo(o.data, o.dims, CLUBHEAD).map((b) => ({
        x: (sx + b.x * side) / W, y: (sy + b.y * side) / H, c: b.c,
      }));
      samples.push({ t, cands, hands: mid(f, LM.lWrist, LM.rWrist) });
      onProgress((n + 1) / list.length);
    }
  } finally {
    host?.remove();
  }
  const track = trackClubhead(samples, { scale: torso / H, ar: W / H });
  const found = track.filter(Boolean).length;
  return {
    times: samples.map((s) => +s.t.toFixed(4)),
    head: track.map((p) => (p ? [+p.x.toFixed(4), +p.y.toFixed(4), +p.c.toFixed(2)] : null)),
    found, n: samples.length,
  };
}
