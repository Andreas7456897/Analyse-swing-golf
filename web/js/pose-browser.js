// Extraction de la pose image par image dans Safari, avec MediaPipe (exécuté sur l'iPhone).

import { FilesetResolver, PoseLandmarker } from '../vendor/mediapipe/vision_bundle.mjs';
import { findSwingWindow } from './core/swing-window.js';

let landmarkerPromise = null;
// En mode VIDEO, MediaPipe exige des timestamps croissants pendant toute la vie du modèle,
// y compris d'une vidéo à l'autre : on utilise donc une horloge propre, toujours croissante.
let lastTs = 0;

async function create(delegate) {
  const files = await FilesetResolver.forVisionTasks(new URL('../vendor/mediapipe/wasm', import.meta.url).href);
  return PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: new URL('../models/pose_landmarker_full.task', import.meta.url).href, delegate },
    runningMode: 'VIDEO', numPoses: 1,
    minPoseDetectionConfidence: 0.5, minTrackingConfidence: 0.5,
  });
}

export function loadLandmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = create('GPU').catch(() => create('CPU'));
    landmarkerPromise.catch(() => { landmarkerPromise = null; });
  }
  return landmarkerPromise;
}

const seek = (video, t) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => { cleanup(); reject(new Error('La vidéo ne répond pas (seek).')); }, 4000);
  const done = () => { cleanup(); resolve(); };
  const cleanup = () => { clearTimeout(timer); video.removeEventListener('seeked', done); };
  video.addEventListener('seeked', done);
  video.currentTime = t;
});

export function loadVideo(file) {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.muted = true; video.playsInline = true; video.preload = 'auto';
    video.src = URL.createObjectURL(file);
    video.onloadeddata = () => resolve(video);
    video.onerror = () => reject(new Error('Format vidéo non lu par Safari.'));
  });
}

async function detectAt(video, landmarker, t) {
  await seek(video, t);
  lastTs = Math.max(lastTs + 1, Math.round(performance.now()));
  const lm = landmarker.detectForVideo(video, lastTs).landmarks?.[0];
  return lm ? lm.map((p) => [+p.x.toFixed(5), +p.y.toFixed(5), +(p.z ?? 0).toFixed(5), +(p.visibility ?? 1).toFixed(3)]) : null;
}

/**
 * Analyse la vidéo à pas fixe (60 i/s par défaut, au plus maxFrames images).
 * Vidéo longue (ralenti iPhone…) : un premier passage rapide repère le swing,
 * puis seule cette zone est analysée finement.
 * onProgress(fraction). Retourne { frames, fps, width, height, duration, times, window }.
 */
export async function extractPoses(video, { targetFps = 60, maxFrames = 720, speed = 1, onProgress = () => {} } = {}) {
  const k = Math.max(1, speed || 1); // ralenti déclaré : un swing dure k fois plus longtemps dans la vidéo
  const landmarker = await loadLandmarker();
  const duration = video.duration;
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('Durée de vidéo inconnue.');
  if (duration > 180) throw new Error('Vidéo trop longue (plus de 3 min) : coupe-la autour du swing dans Photos.');
  let t0 = 0, t1 = duration, share = 0;
  if (duration > 12 * k) {
    const nc = Math.min(240, Math.ceil(duration * 5)); // ~5 images/s
    const times = [], frames = [];
    for (let i = 0; i < nc; i++) {
      const t = Math.min(duration - 0.001, ((i + 0.5) * duration) / nc);
      times.push(t); frames.push(await detectAt(video, landmarker, t));
      if (i % 4 === 0) onProgress((0.25 * (i + 1)) / nc);
    }
    if (frames.filter(Boolean).length < 5) throw new Error('Golfeur introuvable dans la vidéo : vérifie que tout ton corps est visible.');
    [t0, t1] = findSwingWindow(times, frames, { margin: 1.5 * k, minSpan: 4 * k, maxSpan: Math.max(24, 5 * k) });
    share = 0.25;
  }
  const span = t1 - t0;
  const n = Math.min(maxFrames, Math.max(2, Math.floor(span * targetFps)));
  const dt = span / n;
  const frames = [], times = [];
  let missing = 0;
  for (let i = 0; i < n; i++) {
    const t = Math.min(duration - 0.001, t0 + i * dt + dt / 2);
    const f = await detectAt(video, landmarker, t);
    frames.push(f); times.push(t);
    if (!f) missing++;
    if (i % 4 === 0) onProgress(share + ((1 - share) * (i + 1)) / n);
  }
  onProgress(1);
  return { frames, fps: 1 / dt, width: video.videoWidth, height: video.videoHeight, duration, times, window: [t0, t1], missing };
}

/** Petite vignette JPEG (data URL) d'une image de la vidéo. */
export async function thumbnail(video, t, w = 240) {
  await seek(video, t);
  const c = document.createElement('canvas');
  c.width = w; c.height = Math.round((video.videoHeight / video.videoWidth) * w);
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7);
}
