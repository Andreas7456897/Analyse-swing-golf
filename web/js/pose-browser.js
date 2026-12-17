// Extraction de la pose image par image dans Safari, avec MediaPipe (exécuté sur l'iPhone).

import { FilesetResolver, PoseLandmarker } from '../vendor/mediapipe/vision_bundle.mjs';
import { findSwingWindow } from './core/swing-window.js';
import { resampleUniform } from './core/resample.js';
import { cleanPose } from './core/clean.js';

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

export const seek = (video, t) => new Promise((resolve, reject) => {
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

const toArr = (lm) => (lm ? lm.map((p) => [+p.x.toFixed(5), +p.y.toFixed(5), +(p.z ?? 0).toFixed(5), +(p.visibility ?? 1).toFixed(3)]) : null);
// Horodatage envoyé au modèle : le temps réel du swing (temps vidéo / ralenti), pour que son
// lissage temporel interne corresponde au vrai mouvement. passBase sépare les passes.
let passBase = 0, passK = 1;
const newPass = (k) => { passBase = lastTs + 1000; passK = k; };
const detectNow = (video, landmarker, mt = null) => {
  lastTs = mt == null ? lastTs + 33 : Math.max(lastTs + 1, passBase + Math.round((mt * 1000) / passK));
  return toArr(landmarker.detectForVideo(video, lastTs).landmarks?.[0]);
};

// Attend que l'image demandée soit vraiment affichée (sur iPhone, l'événement « seeked »
// arrive parfois avant la nouvelle image). Retourne l'instant exact de l'image, si connu.
export const nextFrame = (video, ms = 250) => new Promise((resolve) => {
  if (!video.requestVideoFrameCallback) return resolve(null);
  const timer = setTimeout(() => resolve(null), ms);
  video.requestVideoFrameCallback((now, meta) => { clearTimeout(timer); resolve(meta.mediaTime); });
});

async function detectAt(video, landmarker, t) {
  const shown = nextFrame(video);
  await seek(video, t);
  let mt = await shown;
  if (mt == null || Math.abs(mt - t) > 0.1) {
    // Image pas encore affichée (ou une autre) : on attend une image de plus.
    const again = await nextFrame(video, 300);
    if (again != null) mt = again;
  }
  return { t: mt ?? t, f: detectNow(video, landmarker, mt ?? t) };
}

/**
 * Lecture continue de la vidéo : chaque image réellement affichée est analysée avec son
 * instant exact (bien plus fiable sur iPhone que des sauts successifs dans la vidéo).
 * Retourne { times, frames } ou null si la lecture n'est pas possible (on se rabat alors sur les sauts).
 */
function playPass(video, landmarker, t0, t1, targetDt, maxRate, maxFrames, onProgress, k = 1) {
  if (!video.requestVideoFrameCallback) return Promise.resolve(null);
  newPass(k);
  return new Promise((resolve) => {
    const times = [], frames = [];
    let last = -1, finished = false, watchdog, ema = null;
    const finish = (ok) => {
      if (finished) return;
      finished = true; clearTimeout(watchdog); video.pause(); video.playbackRate = 1;
      resolve(ok && times.length > 10 ? { times, frames } : null);
    };
    const covered = () => last >= t1 - 0.1 * (t1 - t0);
    const arm = () => { clearTimeout(watchdog); watchdog = setTimeout(() => finish(covered()), 4000); };
    video.addEventListener('ended', () => finish(covered()), { once: true });
    // Vitesse de lecture adaptée au temps de calcul : on vise une image analysée toutes les targetDt
    // secondes de vidéo, que l'iPhone soit rapide ou lent.
    const adapt = () => {
      const want = Math.min(maxRate, Math.max(0.0625, targetDt / ((ema / 1000) * 1.25)));
      if (Math.abs(want - video.playbackRate) / video.playbackRate > 0.15) video.playbackRate = want;
    };
    const take = (t) => {
      const s = performance.now();
      const f = detectNow(video, landmarker, t);
      const ms = performance.now() - s;
      ema = ema == null ? ms : ema * 0.8 + ms * 0.2;
      last = t; times.push(t); frames.push(f);
    };
    const onFrame = (now, meta) => {
      if (finished) return;
      const t = meta.mediaTime;
      if (t > last + 1e-4 && t >= t0 - 0.02) {
        take(t); adapt();
        onProgress(Math.min(1, (t - t0) / (t1 - t0)));
      }
      if (t >= t1) return finish(true);
      if (times.length >= maxFrames) return finish(covered());
      arm();
      video.requestVideoFrameCallback(onFrame);
    };
    (async () => {
      try {
        const shown = nextFrame(video, 400);
        await seek(video, t0);
        const mt = await shown;
        // Première détection avant de lancer la lecture : le modèle se « chauffe » (compilation GPU)
        // sans que la vidéo avance, et on mesure la vitesse de calcul.
        take(mt ?? video.currentTime); take(mt ?? video.currentTime); times.pop(); frames.pop();
        last = times[0];
        video.playbackRate = Math.min(maxRate, Math.max(0.0625, targetDt / ((ema / 1000) * 1.25)));
        video.requestVideoFrameCallback(onFrame);
        arm();
        await video.play();
      } catch { finish(false); }
    })();
  });
}

async function seekPass(video, landmarker, t0, t1, n, onProgress, k = 1) {
  newPass(k);
  const dt = (t1 - t0) / n;
  const times = [], frames = [];
  let last = -1;
  for (let i = 0; i < n; i++) {
    const { t, f } = await detectAt(video, landmarker, Math.min(video.duration - 0.001, t0 + i * dt + dt / 2));
    if (t > last + 1e-4) { times.push(t); frames.push(f); last = t; } // image déjà vue : ignorée
    if (i % 4 === 0) onProgress((i + 1) / n);
  }
  return { times, frames };
}

/**
 * Analyse la vidéo (lecture continue, ou sauts image par image en secours).
 * Vidéo longue (ralenti iPhone…) : un premier passage rapide repère le swing,
 * puis seule cette zone est analysée finement. Les poses sont remises à pas constant.
 * onProgress(fraction). Retourne { frames, fps, width, height, duration, times, window, method }.
 */
export async function extractPoses(video, { speed = 1, onProgress = () => {} } = {}) {
  const k = Math.max(1, speed || 1); // ralenti déclaré : un swing dure k fois plus longtemps dans la vidéo
  const landmarker = await loadLandmarker();
  const duration = video.duration;
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('Durée de vidéo inconnue.');
  if (duration > 180) throw new Error('Vidéo trop longue (plus de 3 min) : coupe-la autour du swing dans Photos.');
  // La vidéo doit être dans la page (invisible) pour que Safari décode et affiche ses images.
  let host = null;
  if (!video.isConnected) {
    host = video; video.setAttribute('aria-hidden', 'true');
    Object.assign(video.style, { position: 'fixed', left: '0', bottom: '0', width: '2px', height: '2px', opacity: '0.01', pointerEvents: 'none' });
    document.body.appendChild(video);
  }
  try {
    let t0 = 0, t1 = duration, share = 0;
    // Jusqu'à 40 s (ralenti iPhone non déclaré compris) on analyse tout : c'est le plus sûr.
    if (duration > 40 * k) {
      const nc = Math.min(240, Math.ceil(duration * 5)); // ~5 images/s
      const coarse = await seekPass(video, landmarker, 0, duration, nc, (f) => onProgress(0.25 * f), k);
      if (coarse.frames.filter(Boolean).length < 5) throw new Error('Golfeur introuvable dans la vidéo : vérifie que tout ton corps est visible.');
      [t0, t1] = findSwingWindow(coarse.times, coarse.frames, { margin: 1.5 * k, minSpan: 4 * k, maxSpan: Math.max(24, 5 * k) });
      share = 0.25;
    }
    const prog = (f) => onProgress(share + (1 - share) * f);
    // Cible : ~240 images/s en temps réel (1/60 s de vidéo à vitesse normale, 1/30 s en ralenti ×8).
    let raw = await playPass(video, landmarker, t0, t1, Math.min(1 / 30, k / 240), 1, 4000, prog, k);
    let method = 'play';
    if (!raw) {
      method = 'seek';
      raw = await seekPass(video, landmarker, t0, t1, Math.min(720, Math.max(2, Math.floor((t1 - t0) * 60))), prog, k);
    }
    const missing = raw.frames.filter((f) => !f).length;
    const u = resampleUniform(raw.times, raw.frames, { maxFps: 120 * k });
    // Mains sur le même grip, coudes compatibles avec la longueur des bras, sauts d'une image supprimés.
    const c = cleanPose(u.frames, video.videoWidth, video.videoHeight, { fps: u.fps * k });
    onProgress(1);
    return { frames: c.frames, fixes: c.fixes, fps: u.fps, times: u.times, width: video.videoWidth, height: video.videoHeight, duration, window: [t0, t1], missing, method, rawCount: raw.times.length };
  } finally {
    host?.remove();
  }
}

/** Petite vignette JPEG (data URL) d'une image de la vidéo. */
export async function thumbnail(video, t, w = 240) {
  // Safari ne peint les images que d'une vidéo présente dans la page.
  const attached = !video.isConnected;
  if (attached) {
    Object.assign(video.style, { position: 'fixed', left: '0', bottom: '0', width: '2px', height: '2px', opacity: '0.01', pointerEvents: 'none' });
    document.body.appendChild(video);
  }
  const shown = nextFrame(video);
  await seek(video, t);
  await shown;
  const c = document.createElement('canvas');
  c.width = w; c.height = Math.round((video.videoHeight / video.videoWidth) * w);
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
  if (attached) video.remove();
  return c.toDataURL('image/jpeg', 0.7);
}

/** Libère la mémoire d'une vidéo chargée par loadVideo (gros fichiers au ralenti). */
export function releaseVideo(video) {
  try { const u = video.src; video.pause(); video.removeAttribute('src'); video.load(); if (u.startsWith('blob:')) URL.revokeObjectURL(u); } catch { /* rien */ }
}
