// Stockage local (IndexedDB) : analyses, vidéos et réglages. Tout reste sur l'iPhone.

const DB = 'swing-app', VER = 2;
let dbp;
function db() {
  dbp ||= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = (e) => {
      const d = r.result;
      if (e.oldVersion < 1) {
        d.createObjectStore('analyses', { keyPath: 'id' });
        d.createObjectStore('videos');
        d.createObjectStore('kv');
      }
      // v2 : les poses (lourdes) sont rangées à part, pour que les listes restent légères.
      if (e.oldVersion < 2) d.createObjectStore('poses');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbp;
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const s = t.objectStore(store);
    const req = fn(s);
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
  });
}

export async function saveAnalysis(a) {
  const { pose, _annotated, ...light } = a;
  if (pose) await tx('poses', 'readwrite', (s) => s.put(pose, a.id));
  return tx('analyses', 'readwrite', (s) => s.put(light));
}
export async function getAnalysis(id) {
  const a = await tx('analyses', 'readonly', (s) => s.get(id));
  if (!a) return a;
  const pose = a.pose || await tx('poses', 'readonly', (s) => s.get(id));
  return { ...a, pose };
}
export const deleteAnalysis = async (id) => {
  await tx('analyses', 'readwrite', (s) => s.delete(id));
  await tx('poses', 'readwrite', (s) => s.delete(id));
  await tx('videos', 'readwrite', (s) => { s.delete(id); return s.delete(`${id}_tm`); });
};
export const listAnalyses = async () => ((await tx('analyses', 'readonly', (s) => s.getAll())) || []).sort((a, b) => b.date.localeCompare(a.date));
export const saveVideo = (id, blob) => tx('videos', 'readwrite', (s) => s.put(blob, id));
export const getVideo = (id) => tx('videos', 'readonly', (s) => s.get(id));
export const getSetting = async (k, def) => (await tx('kv', 'readonly', (s) => s.get(k))) ?? def;
export const setSetting = (k, v) => tx('kv', 'readwrite', (s) => s.put(v, k));

export async function requestPersistence() {
  try { if (navigator.storage?.persist) await navigator.storage.persist(); } catch { /* facultatif */ }
}
