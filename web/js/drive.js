// Enregistrement des analyses dans Google Drive (gratuit, compte Google d'Andreas).
//
// Pré-requis (une fois) : créer un « ID client OAuth » de type Application Web dans
// Google Cloud Console (gratuit), avec l'adresse de l'app comme origine JavaScript autorisée,
// puis le coller dans Réglages. Voir docs/google-drive.md.

import { getSetting, setSetting } from './store.js';

const SCOPE = 'https://www.googleapis.com/auth/drive';
// Dossier « Analyse Swing Golf » créé le 16/12/2026 et ses sous-dossiers.
export const DRIVE_DEFAULTS = {
  root: '19ElQXWgdfdv0nJFC2cUVkTg_r2EiVWxV',
  originals: '1kE2WXDw7Iw1CrlCJlxemdv_eU6vKSHxe',
  analyses: '1wjOVHy3ZikJgKGz9eMtUkXSfg0yKtZJK',
  trackman: '15Px8pxkbJISdHAZ9i0yT2N81MF74bYi3',
};

let token = null, tokenExp = 0;

function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.onload = resolve;
    s.onerror = () => reject(new Error('Connexion à Google impossible (réseau ?).'));
    document.head.appendChild(s);
  });
}

export async function isConfigured() { return Boolean(await getSetting('driveClientId', '')); }

async function getToken() {
  if (token && Date.now() < tokenExp - 60e3) return token;
  const clientId = await getSetting('driveClientId', '');
  if (!clientId) throw new Error('Ajoute ton ID client Google dans Réglages pour activer Drive.');
  await loadGis();
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId, scope: SCOPE,
      callback: (r) => {
        if (r.error) return reject(new Error('Connexion Google refusée.'));
        token = r.access_token; tokenExp = Date.now() + r.expires_in * 1000;
        setSetting('driveConnected', true);
        resolve(token);
      },
    });
    client.requestAccessToken({ prompt: '' });
  });
}

async function api(url, opts = {}) {
  const t = await getToken();
  const r = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${t}`, ...(opts.headers || {}) } });
  if (!r.ok) throw new Error(`Drive a refusé l'opération (${r.status}).`);
  return r.json();
}

async function createFolder(name, parent) {
  return api('https://www.googleapis.com/drive/v3/files', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: [parent] }),
  });
}

async function upload(name, blob, parent, mime) {
  const meta = { name, parents: [parent] };
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
  form.append('file', blob, name);
  return api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink', { method: 'POST', body: form });
}

/**
 * Enregistre un swing : vidéo d'origine, vidéo annotée, rapport texte et JSON, capture Trackman.
 * Ajoute aussi une ligne dans le Google Sheets de suivi s'il est configuré.
 */
export async function saveToDrive({ baseName, original, annotated, reportText, reportJson, trackmanImage, sheetRow }) {
  const ids = { ...DRIVE_DEFAULTS, ...(await getSetting('driveFolders', {})) };
  const folder = await createFolder(baseName, ids.analyses);
  const ext = (b) => (b.type.includes('mp4') ? 'mp4' : b.type.includes('quicktime') ? 'mov' : 'webm');
  if (original) await upload(`${baseName}.${ext(original)}`, original, ids.originals);
  if (annotated) await upload(`${baseName}_annotee.${ext(annotated)}`, annotated, folder.id);
  await upload(`${baseName}_rapport.txt`, new Blob([reportText], { type: 'text/plain' }), folder.id);
  await upload(`${baseName}_mesures.json`, new Blob([JSON.stringify(reportJson, null, 1)], { type: 'application/json' }), folder.id);
  if (trackmanImage) await upload(`${baseName}_trackman.${trackmanImage.type.includes('png') ? 'png' : 'jpg'}`, trackmanImage, ids.trackman);
  const sheetId = await getSetting('driveSheetId', '');
  if (sheetId && sheetRow) {
    await api(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/A1:append?valueInputOption=USER_ENTERED`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: [sheetRow] }),
    });
  }
  return `https://drive.google.com/drive/folders/${folder.id}`;
}
