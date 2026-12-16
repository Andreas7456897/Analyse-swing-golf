// Enregistrement des analyses dans Google Drive (gratuit, compte Google de l'utilisateur).
//
// Autorisation minimale « drive.file » : l'app ne voit que les fichiers qu'elle a créés.
// Elle crée donc elle-même, au premier envoi, son dossier « Analyse Swing Golf (app) »
// avec ses sous-dossiers et un Google Sheets de suivi, puis réutilise ces éléments.
//
// Pré-requis (une fois) : un « ID client OAuth » de type Application Web (Google Cloud
// Console, gratuit), à coller dans Réglages. Voir docs/google-drive.md.

import { getSetting, setSetting } from './store.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const ROOT_NAME = 'Analyse Swing Golf (app)';
const SUB = { originals: '01_Videos_originales', analyses: '02_Analyses', trackman: '03_Trackman' };
const SHEET_HEADER = ['Date', 'Club', 'Vue', 'Bon coup', 'Tempo', 'Priorité 1', 'Priorité 2', 'Carry', 'Chemin de club', 'Mesures (JSON)'];

let token = null, tokenExp = 0;
let client = null, clientId = '';
let pending = null; // { resolve, reject } de la demande d'autorisation en cours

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

/**
 * À appeler dès l'affichage de l'écran : charge Google et prépare le client,
 * pour que la fenêtre d'autorisation s'ouvre directement au toucher (Safari bloque
 * les fenêtres qui ne suivent pas immédiatement un geste de l'utilisateur).
 */
export async function prepare() {
  clientId = await getSetting('driveClientId', '');
  if (!clientId) return false;
  await loadGis();
  client = window.google.accounts.oauth2.initTokenClient({
    client_id: clientId, scope: SCOPE,
    callback: (r) => {
      const p = pending; pending = null;
      if (r.error) return p?.reject(new Error('Connexion Google refusée.'));
      token = r.access_token; tokenExp = Date.now() + r.expires_in * 1000;
      p?.resolve(token);
    },
    error_callback: (e) => {
      const p = pending; pending = null;
      p?.reject(new Error(e?.type === 'popup_closed' ? 'Fenêtre Google fermée avant la fin.' : 'Fenêtre Google bloquée ou fermée.'));
    },
  });
  return true;
}

/** À appeler en tout premier dans le gestionnaire du toucher, sans « await » avant. */
export function authorize() {
  if (token && Date.now() < tokenExp - 60e3) return Promise.resolve(token);
  if (!client) return Promise.reject(new Error('Google Drive n’est pas prêt : réessaie dans un instant.'));
  return new Promise((resolve, reject) => {
    pending = { resolve, reject };
    client.requestAccessToken({ prompt: '' });
  });
}

async function api(url, opts = {}) {
  if (!token) throw new Error('Pas connecté à Google.');
  const r = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${token}`, ...(opts.headers || {}) } });
  if (!r.ok) throw new Error(`Drive a refusé l'opération (${r.status}).`);
  return r.json();
}

async function exists(id) {
  try { const f = await api(`https://www.googleapis.com/drive/v3/files/${id}?fields=id,trashed`); return !f.trashed; } catch { return false; }
}

async function createFile(name, mimeType, parent) {
  return api('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType, ...(parent ? { parents: [parent] } : {}) }),
  });
}

// Crée (une seule fois) l'arborescence de l'app et le Google Sheets de suivi.
async function ensureTree() {
  const saved = await getSetting('driveTree', null);
  if (saved && await exists(saved.root)) return saved;
  const root = await createFile(ROOT_NAME, 'application/vnd.google-apps.folder');
  const tree = { root: root.id };
  for (const [k, name] of Object.entries(SUB)) tree[k] = (await createFile(name, 'application/vnd.google-apps.folder', root.id)).id;
  tree.sheet = (await createFile('Suivi des swings', 'application/vnd.google-apps.spreadsheet', root.id)).id;
  await appendRow(tree.sheet, SHEET_HEADER);
  await setSetting('driveTree', tree);
  return tree;
}

async function appendRow(sheetId, row) {
  return api(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/A1:append?valueInputOption=USER_ENTERED`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values: [row] }),
  });
}

async function upload(name, blob, parent) {
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify({ name, parents: [parent] })], { type: 'application/json' }));
  form.append('file', blob, name);
  return api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', body: form });
}

/**
 * Enregistre un swing : vidéo d'origine, vidéo annotée, rapport texte et JSON, capture Trackman,
 * et une ligne dans le Google Sheets de suivi. Il faut avoir appelé authorize() avant.
 */
export async function saveToDrive({ baseName, original, annotated, reportText, reportJson, trackmanImage, sheetRow }) {
  const tree = await ensureTree();
  const folder = await createFile(baseName, 'application/vnd.google-apps.folder', tree.analyses);
  const ext = (b) => (b.type.includes('mp4') ? 'mp4' : b.type.includes('quicktime') ? 'mov' : 'webm');
  if (original) await upload(`${baseName}.${ext(original)}`, original, tree.originals);
  if (annotated) await upload(`${baseName}_annotee.${ext(annotated)}`, annotated, folder.id);
  await upload(`${baseName}_rapport.txt`, new Blob([reportText], { type: 'text/plain' }), folder.id);
  await upload(`${baseName}_mesures.json`, new Blob([JSON.stringify(reportJson, null, 1)], { type: 'application/json' }), folder.id);
  if (trackmanImage) await upload(`${baseName}_trackman.${trackmanImage.type.includes('png') ? 'png' : 'jpg'}`, trackmanImage, tree.trackman);
  if (sheetRow) await appendRow(tree.sheet, sheetRow);
  return `https://drive.google.com/drive/folders/${folder.id}`;
}
