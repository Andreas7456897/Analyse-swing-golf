// Lecture d'une capture Trackman sur l'iPhone (Tesseract, chargé seulement si besoin).

import { parseTrackmanText } from './core/trackman.js';

let workerPromise = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('Chargement OCR impossible.'));
    document.head.appendChild(s);
  });
}

async function worker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const base = new URL('../vendor/tesseract/', import.meta.url).href;
      if (!window.Tesseract) await loadScript(base + 'tesseract.min.js');
      return window.Tesseract.createWorker('eng', 1, {
        workerPath: base + 'worker.min.js',
        corePath: base + 'core/',
        langPath: base + 'lang/',
        gzip: true,
      });
    })();
    workerPromise.catch(() => { workerPromise = null; });
  }
  return workerPromise;
}

/** Retourne { values, text } ; values = champs Trackman reconnus. */
export async function readTrackman(file, onProgress = () => {}) {
  onProgress(0.1);
  const w = await worker();
  onProgress(0.4);
  const { data } = await w.recognize(file);
  onProgress(1);
  return { values: parseTrackmanText(data.text || ''), text: data.text || '' };
}
