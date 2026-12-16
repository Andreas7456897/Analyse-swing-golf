// Extraction de la pose image par image dans Safari, avec MediaPipe (exécuté sur l'iPhone).

import { FilesetResolver, PoseLandmarker } from '../vendor/mediapipe/vision_bundle.mjs';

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

/**
 * Analyse la vidéo à pas fixe (60 i/s par défaut, au plus maxFrames images).
 * onProgress(fraction). Retourne { frames, fps, width, height, duration }.
 */
export async function extractPoses(video, { targetFps = 60, maxFrames = 720, onProgress = () => {} } = {}) {
  const landmarker = await loadLandmarker();
  const duration = video.duration;
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('Durée de vidéo inconnue.');
  if (duration > 20) throw new Error('Vidéo trop longue : coupe-la autour du swing (moins de 20 s) dans Photos.');
  const n = Math.min(maxFrames, Math.max(2, Math.floor(duration * targetFps)));
  const dt = duration / n;
  const frames = [];
  let missing = 0;
  for (let i = 0; i < n; i++) {
    const t = Math.min(duration - 0.001, i * dt + dt / 2);
    await seek(video, t);
    lastTs = Math.max(lastTs + 1, Math.round(performance.now()));
    const r = landmarker.detectForVideo(video, lastTs);
    const lm = r.landmarks?.[0];
    if (lm) frames.push(lm.map((p) => [+p.x.toFixed(5), +p.y.toFixed(5), +(p.z ?? 0).toFixed(5), +(p.visibility ?? 1).toFixed(3)]));
    else { frames.push(null); missing++; }
    if (i % 4 === 0) onProgress((i + 1) / n);
  }
  onProgress(1);
  return { frames, fps: 1 / dt, width: video.videoWidth, height: video.videoHeight, duration, times: frames.map((_, i) => i * dt + dt / 2), missing };
}

/** Petite vignette JPEG (data URL) d'une image de la vidéo. */
export async function thumbnail(video, t, w = 240) {
  await seek(video, t);
  const c = document.createElement('canvas');
  c.width = w; c.height = Math.round((video.videoHeight / video.videoWidth) * w);
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7);
}
