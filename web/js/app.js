// Application : écrans, navigation et enchaînement de l'analyse.

import { analyzeSwing } from './core/analyze.js';
import { PHASES } from './core/events.js';
import { CLUBS, clubById } from './core/reference.js';
import { fmt } from './core/coach.js';
import { TM_FIELDS } from './core/trackman.js';
import { reportText, sheetRow } from './core/report.js';
import { loadVideo, extractPoses, thumbnail, loadLandmarker } from './pose-browser.js';
import { AnnotatedPlayer } from './overlay.js';
import * as store from './store.js';

const $app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const VIEW_LABEL = { face: 'De face', dtl: 'De derrière' };
const STATUS_LABEL = { ok: 'Dans la plage', warn: 'Un peu hors plage', bad: 'Hors plage', none: 'Pas encore de référence', low: 'Mesure peu fiable (point caché)' };

let refsPromise = fetch(new URL('../data/references.json', import.meta.url)).then((r) => r.json()).catch(() => null);
const modelPromise = fetch(new URL('../models/events.json', import.meta.url)).then((r) => (r.ok ? r.json() : null)).catch(() => null);
let draft = null; // swing en préparation
let player = null; // lecteur de l'écran résultat

// ---------------------------------------------------------------- navigation
const routes = {
  '': home, new: newSwing, analyzing: analyzing, result: result, history: history, settings: settings, guide: guide,
};
async function render() {
  player?.pause(); player = null;
  const [, name = '', arg] = location.hash.split('/');
  document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === (name || 'home')));
  window.scrollTo(0, 0);
  try { await (routes[name] || home)(arg); } catch (e) { console.error(e); $app.innerHTML = `<div class="card warnings"><h3>Oups</h3><p>${esc(e.message)}</p><a class="btn secondary" href="#/">Retour</a></div>`; }
}
addEventListener('hashchange', render);
const go = (h) => { if (location.hash === h) render(); else location.hash = h; };

export function toast(msg, ms = 2600) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; t.setAttribute('role', 'status');
  document.body.appendChild(t); setTimeout(() => t.remove(), ms);
}

// ---------------------------------------------------------------- accueil
async function home() {
  const list = await store.listAnalyses();
  const last = list.slice(0, 3);
  $app.innerHTML = `
    <section class="hero">
      <p class="muted small">Ton coach de swing, sur ton iPhone</p>
      <h1>Analyse ton swing</h1>
      <p class="muted">Choisis une vidéo de face ou de derrière. L'analyse tourne sur ton téléphone : rien n'est envoyé ailleurs.</p>
      <a class="btn" href="#/new">Analyser un swing</a>
    </section>
    ${last.length ? `<h2>Dernières analyses</h2>${last.map(itemHtml).join('')}
      <a class="btn ghost" href="#/history">Voir ma progression</a>` : `
    <div class="card">
      <h3>Premier swing ?</h3>
      <p class="muted">Pour une analyse fiable : iPhone sur trépied à hauteur des mains, à 3–4 m, objectif 1x, tout le corps et le club dans le cadre.</p>
      <a class="btn secondary" href="#/guide">Comment bien filmer</a>
    </div>`}`;
}

function itemHtml(a) {
  const d = new Date(a.date);
  const p = a.feedback.priorities[0];
  return `<a class="item" href="#/result/${a.id}">
    <img src="${a.thumb || ''}" alt="">
    <div><div class="t">${esc(clubById(a.club).label)} · ${VIEW_LABEL[a.view]}</div>
    <div class="s">${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} · ${p ? esc(p.title) : 'Aucun défaut majeur'}</div></div>
    ${a.good ? '<span class="star" aria-label="Bon coup">★</span>' : ''}</a>`;
}

// ---------------------------------------------------------------- nouveau swing
async function newSwing() {
  draft ||= { club: await store.getSetting('lastClub', 'fer7'), view: await store.getSetting('lastView', 'auto'), trackman: {} };
  loadLandmarker().catch(() => {}); // on précharge le modèle pendant que l'utilisateur choisit
  $app.innerHTML = `
    <h1>Nouveau swing</h1>
    <label class="label" for="file">1. Vidéo</label>
    <div class="picker" id="picker">
      ${draft.file ? `<video id="preview" muted playsinline controls></video><span class="small muted">Touchez pour changer</span>` : `<span class="icon" aria-hidden="true">🎬</span><strong>Choisir une vidéo</strong><span class="small muted">Photos, ou filmer maintenant</span>`}
      <input id="file" type="file" accept="video/*" aria-label="Choisir une vidéo">
    </div>
    <span class="label">2. Club</span>
    <div class="chips" role="group" aria-label="Club">${CLUBS.map((c) => `<button class="chip" data-club="${c.id}" aria-pressed="${c.id === draft.club}">${c.label}</button>`).join('')}</div>
    <span class="label">3. Vue</span>
    <div class="segmented" role="group" aria-label="Vue caméra">
      ${[['auto', 'Auto'], ['face', 'De face'], ['dtl', 'De derrière']].map(([v, l]) => `<button data-view="${v}" aria-pressed="${v === draft.view}">${l}</button>`).join('')}
    </div>
    <details class="card" ${Object.keys(draft.trackman).length ? 'open' : ''}>
      <summary>Données Trackman (facultatif)</summary>
      <p class="muted small" style="margin-top:8px">Ajoute une capture d'écran : les valeurs sont lues automatiquement, puis tu peux les corriger.</p>
      <div class="picker" style="min-height:90px"><strong>${draft.trackmanFile ? 'Capture ajoutée ✓' : 'Ajouter une capture'}</strong><input id="tmfile" type="file" accept="image/*" aria-label="Capture Trackman"></div>
      <p id="tmstatus" class="small muted"></p>
      <div class="grid2" id="tmfields">${tmFields(draft.trackman)}</div>
    </details>
    <button class="btn" id="go" ${draft.file ? '' : 'disabled'}>Lancer l'analyse</button>
    <p class="small muted" style="text-align:center;margin-top:8px">Compte 30 s à 2 min selon la longueur de la vidéo.</p>`;

  if (draft.file) document.getElementById('preview').src = URL.createObjectURL(draft.file);
  document.getElementById('file').onchange = (e) => { draft.file = e.target.files[0]; newSwing(); };
  $app.querySelectorAll('[data-club]').forEach((b) => b.onclick = () => { draft.club = b.dataset.club; $app.querySelectorAll('[data-club]').forEach((x) => x.setAttribute('aria-pressed', x === b)); });
  $app.querySelectorAll('[data-view]').forEach((b) => b.onclick = () => { draft.view = b.dataset.view; $app.querySelectorAll('[data-view]').forEach((x) => x.setAttribute('aria-pressed', x === b)); });
  bindTmFields(draft.trackman);
  document.getElementById('tmfile').onchange = async (e) => {
    draft.trackmanFile = e.target.files[0];
    const st = document.getElementById('tmstatus');
    st.textContent = 'Lecture de la capture…';
    try {
      const { readTrackman } = await import('./ocr.js');
      const { values } = await readTrackman(draft.trackmanFile);
      Object.assign(draft.trackman, values);
      document.getElementById('tmfields').innerHTML = tmFields(draft.trackman);
      bindTmFields(draft.trackman);
      const n = Object.keys(values).length;
      st.textContent = n ? `${n} valeurs lues. Vérifie-les avant de lancer.` : 'Aucune valeur reconnue : saisis-les à la main.';
    } catch (err) { st.textContent = `Lecture impossible (${err.message}). Saisis les valeurs à la main.`; }
  };
  document.getElementById('go').onclick = () => go('#/analyzing');
}

function tmFields(v) {
  return TM_FIELDS.filter((f) => !['faceToPath', 'launchDirection', 'total'].includes(f.id)).map((f) => `
    <div class="field"><label for="tm-${f.id}">${f.label}${f.unit ? ` (${f.unit})` : ''}</label>
    <input id="tm-${f.id}" data-tm="${f.id}" type="number" inputmode="decimal" step="any" value="${v[f.id] ?? ''}"></div>`).join('');
}
function bindTmFields(target) {
  $app.querySelectorAll('[data-tm]').forEach((i) => i.oninput = () => {
    const x = parseFloat(i.value.replace(',', '.'));
    if (Number.isFinite(x)) target[i.dataset.tm] = x; else delete target[i.dataset.tm];
  });
}

// ---------------------------------------------------------------- analyse en cours
async function analyzing() {
  if (!draft?.file) return go('#/new');
  const steps = ['Chargement du modèle de pose', 'Détection du golfeur image par image', 'Phases, mesures et feedback'];
  $app.innerHTML = `
    <h1>Analyse en cours</h1>
    <p class="muted">Garde l'écran allumé et l'app ouverte.</p>
    <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100"><div id="bar"></div></div>
    <p id="pct" class="small muted">0 %</p>
    <ol class="steps">${steps.map((s, i) => `<li id="st${i}">${s}</li>`).join('')}</ol>`;
  const setStep = (i) => steps.forEach((_, k) => { const el = document.getElementById(`st${k}`); el.className = k < i ? 'done' : k === i ? 'active' : ''; });
  const setPct = (p) => { document.getElementById('bar').style.width = `${p}%`; document.getElementById('pct').textContent = `${Math.round(p)} %`; };
  let wakeLock = null;
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* facultatif */ }
  try {
    setStep(0); setPct(2);
    const [video] = await Promise.all([loadVideo(draft.file), loadLandmarker()]);
    setStep(1); setPct(8);
    const pose = await extractPoses(video, { onProgress: (f) => setPct(8 + f * 82) });
    setStep(2); setPct(92);
    const [refs, leftHanded, history, eventModel] = await Promise.all([refsPromise, store.getSetting('leftHanded', false), store.listAnalyses(), modelPromise]);
    const tm = Object.keys(draft.trackman).length ? { ...draft.trackman } : null;
    const r = analyzeSwing({ ...pose, view: draft.view, club: draft.club, leftHanded, trackman: tm, refs, history, eventModel });
    const id = `${Date.now().toString(36)}`;
    const thumb = await thumbnail(video, pose.times[r.events.impact]);
    const a = {
      id, date: new Date().toISOString(), club: draft.club, view: r.view, viewChoice: draft.view, leftHanded, good: false,
      events: r.events, eventConfidence: r.eventConfidence, metrics: r.metrics, feedback: r.feedback, warnings: r.warnings,
      trackman: tm, pose: { frames: pose.frames, times: pose.times, fps: pose.fps, width: pose.width, height: pose.height }, thumb,
    };
    await store.saveAnalysis(a);
    await store.saveVideo(id, draft.file);
    if (draft.trackmanFile) await store.saveVideo(`${id}_tm`, draft.trackmanFile);
    await store.setSetting('lastClub', draft.club); await store.setSetting('lastView', draft.view);
    store.requestPersistence();
    setPct(100);
    draft = null;
    go(`#/result/${id}`);
  } catch (e) {
    console.error(e);
    $app.innerHTML = `<h1>Analyse impossible</h1><div class="card warnings"><p>${esc(e.message)}</p>
      <p class="small muted">Vérifie que tout ton corps est visible et que la vidéo contient un swing complet.</p></div>
      <a class="btn" href="#/new">Réessayer</a> <a class="btn ghost" href="#/guide">Conseils de tournage</a>`;
  } finally { wakeLock?.release?.(); }
}

// ---------------------------------------------------------------- résultat
async function result(id) {
  const a = await store.getAnalysis(id);
  if (!a) return go('#/');
  const blob = await store.getVideo(id);
  const worstByPhase = {};
  const rank = { bad: 3, warn: 2, ok: 1 };
  for (const m of a.metrics) if (rank[m.status] > (rank[worstByPhase[m.phase]] || 0)) worstByPhase[m.phase] = m.status;
  const tab = sessionStorage.getItem('tab') || 'coach';
  $app.innerHTML = `
    <div class="player"><canvas id="cv" aria-label="Vidéo annotée"></canvas><video id="vd" muted playsinline preload="auto"></video>
      <span class="badge">${esc(clubById(a.club).label)} · ${VIEW_LABEL[a.view]}</span></div>
    <div class="controls">
      <button id="prev" aria-label="Image précédente">‹</button>
      <button id="play" aria-label="Lecture">▶</button>
      <button id="next" aria-label="Image suivante">›</button>
      <input id="scrub" type="range" min="0" max="1000" value="0" aria-label="Position">
      <button id="speed" aria-label="Vitesse">¼×</button>
    </div>
    <div class="phases" role="group" aria-label="Phases">${PHASES.map((p) => `<button data-ph="${p.id}" class="has-${worstByPhase[p.id] || 'none'}"><span class="dot"></span>${p.label}</button>`).join('')}</div>
    <div class="tabs"><div class="segmented" role="tablist">
      ${[['coach', 'Coach'], ['metrics', 'Mesures'], ['more', 'Plus']].map(([k, l]) => `<button role="tab" data-tab="${k}" aria-pressed="${k === tab}">${l}</button>`).join('')}
    </div></div>
    <div id="panel"></div>`;

  const panel = document.getElementById('panel');
  const show = (k) => {
    sessionStorage.setItem('tab', k);
    $app.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tab === k));
    panel.innerHTML = k === 'coach' ? coachHtml(a) : k === 'metrics' ? metricsHtml(a) : moreHtml(a);
    if (k === 'more') bindMore(a, blob);
    if (k === 'metrics') panel.querySelectorAll('[data-goto]').forEach((b) => b.onclick = () => jump(b.dataset.goto));
  };
  $app.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => show(b.dataset.tab));
  show(tab);

  if (!blob) { document.querySelector('.player').innerHTML = '<p class="muted" style="padding:20px">Vidéo introuvable sur cet appareil.</p>'; return; }
  const video = document.getElementById('vd');
  video.src = URL.createObjectURL(blob);
  await new Promise((r) => { video.onloadeddata = r; });
  player = new AnnotatedPlayer(document.getElementById('cv'), video, a);
  const scrub = document.getElementById('scrub');
  let rate = 0.25;
  player.onFrame = (i) => {
    scrub.value = Math.round((video.currentTime / video.duration) * 1000);
    document.getElementById('play').textContent = video.paused ? '▶' : '❚❚';
    const ph = PHASES.find((p) => a.events[p.id] === i);
    if (ph) $app.querySelectorAll('[data-ph]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.ph === ph.id));
  };
  const jump = (ph) => player.seekTo(player.timeOfPhase(ph));
  $app.querySelectorAll('[data-ph]').forEach((b) => b.onclick = () => jump(b.dataset.ph));
  document.getElementById('play').onclick = () => (video.paused ? player.play(rate) : player.pause());
  document.getElementById('prev').onclick = () => player.step(-1);
  document.getElementById('next').onclick = () => player.step(1);
  document.getElementById('speed').onclick = (e) => { rate = rate === 1 ? 0.25 : 1; e.target.textContent = rate === 1 ? '1×' : '¼×'; if (!video.paused) player.play(rate); };
  scrub.oninput = () => player.seekTo((scrub.value / 1000) * video.duration);
  video.onended = () => player.pause();
  await jump(a.feedback.priorities[0]?.phase || 'impact');
}

function coachHtml(a) {
  const f = a.feedback;
  const lowConf = a.eventConfidence < 0.6;
  return `
    <div class="card"><p class="summary">${esc(f.summary)}</p>
      ${f.strengths.length ? `<ul class="list-check">${f.strengths.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}</div>
    ${f.priorities.map((p, i) => `
      <div class="card prio p${i + 1}">
        <h3><span class="num">${i + 1}</span>${esc(p.title)}</h3>
        <p>${esc(p.why)}</p>
        <div class="drill"><b>Exercice</b><br>${esc(p.drill)}</div>
        <span class="tag">${PHASES.find((x) => x.id === p.phase)?.label}</span>${p.heuristic ? '<span class="tag heur">Seuil à calibrer</span>' : '<span class="tag">Référence sourcée</span>'}
      </div>`).join('')}
    ${f.notes.length ? `<div class="card"><h3>Ce que dit Trackman</h3>${f.notes.map((n) => `<p>${esc(n)}</p>`).join('')}</div>` : ''}
    ${a.warnings.length || lowConf ? `<div class="card warnings"><h3>À savoir sur cette analyse</h3>
      ${lowConf ? '<p>Les phases du swing ont été détectées avec une confiance faible : vérifie-les avec les boutons de phase.</p>' : ''}
      ${a.warnings.map((w) => `<p>${esc(w)}</p>`).join('')}</div>` : ''}`;
}

function metricsHtml(a) {
  const byPhase = PHASES.map((p) => [p, a.metrics.filter((m) => m.phase === p.id)]).filter(([, ms]) => ms.length);
  return byPhase.map(([p, ms]) => `
    <div class="card"><h3>${p.label} <button class="btn ghost" style="display:inline;width:auto;min-height:0;padding:0 0 0 8px;font-size:14px" data-goto="${p.id}">voir ▸</button></h3>
    ${ms.map((m) => {
      const r = m.refRange;
      let bar = '';
      if (r) {
        const lo = Math.min(r.p10, m.value), hi = Math.max(r.p90, m.value);
        const pad = (hi - lo) * 0.15 || 1;
        const X = (v) => ((v - (lo - pad)) / (hi - lo + 2 * pad)) * 100;
        bar = `<div class="range" aria-hidden="true"><div class="band" style="left:${X(r.p10)}%;width:${X(r.p90) - X(r.p10)}%"></div><div class="mark" style="left:${X(m.value)}%"></div></div>`;
      }
      return `<div class="metric"><span class="st ${m.status}" aria-label="${STATUS_LABEL[m.status]}"></span><span>${esc(m.label)}</span><span class="val">${fmt(m)}</span>${bar}
        <span class="sub">${r ? `Réf. ${r.p10.toFixed(m.decimals)}–${r.p90.toFixed(m.decimals)} ${m.unit === ':1' ? '' : esc(m.unit)} · ${esc(r.source)}` : STATUS_LABEL[m.status]}${m.personal ? ` · Ta réf. perso : ${m.personal.p50.toFixed(m.decimals)}` : ''}${m.help ? `<br>${esc(m.help)}` : ''}</span></div>`;
    }).join('')}</div>`).join('');
}

function moreHtml(a) {
  return `
    <div class="card">
      <button class="btn secondary" id="good">${a.good ? '★ Bon coup (référence perso)' : '☆ Marquer comme bon coup'}</button>
      <p class="small muted" style="margin-top:8px">Tes bons coups deviennent ta référence personnelle pour ce club (à partir de 3).</p>
    </div>
    <div class="card"><h3>Partager et sauvegarder</h3>
      <button class="btn secondary" id="copy">Copier le rapport</button>
      <p class="small muted" style="margin:6px 0 12px">À coller dans Claude pour en discuter.</p>
      <button class="btn secondary" id="export">Exporter la vidéo annotée</button>
      <p class="small muted" id="exportst" style="margin:6px 0 12px"></p>
      <button class="btn secondary" id="drive">Enregistrer dans Google Drive</button>
      <p class="small muted" id="drivest" style="margin-top:6px"></p>
    </div>
    <div class="card"><h3>Corriger l'analyse</h3>
      <span class="label" style="margin-top:4px">Club</span>
      <div class="chips">${CLUBS.map((c) => `<button class="chip" data-club="${c.id}" aria-pressed="${c.id === a.club}">${c.label}</button>`).join('')}</div>
      <span class="label">Vue</span>
      <div class="segmented">${['face', 'dtl'].map((v) => `<button data-view="${v}" aria-pressed="${v === a.view}">${VIEW_LABEL[v]}</button>`).join('')}</div>
      <span class="label">Trackman</span>
      <div class="grid2">${tmFields(a.trackman || {})}</div>
      <button class="btn" id="recompute" style="margin-top:14px">Recalculer</button>
    </div>
    <button class="btn danger" id="del">Supprimer cette analyse</button>`;
}

function bindMore(a, blob) {
  const edit = { club: a.club, view: a.view, trackman: { ...(a.trackman || {}) } };
  bindTmFields(edit.trackman);
  $app.querySelectorAll('#panel [data-club]').forEach((b) => b.onclick = () => { edit.club = b.dataset.club; $app.querySelectorAll('#panel [data-club]').forEach((x) => x.setAttribute('aria-pressed', x === b)); });
  $app.querySelectorAll('#panel [data-view]').forEach((b) => b.onclick = () => { edit.view = b.dataset.view; $app.querySelectorAll('#panel [data-view]').forEach((x) => x.setAttribute('aria-pressed', x === b)); });
  document.getElementById('recompute').onclick = async () => {
    const [refs, history, eventModel] = await Promise.all([refsPromise, store.listAnalyses(), modelPromise]);
    const tm = Object.keys(edit.trackman).length ? edit.trackman : null;
    const r = analyzeSwing({ ...a.pose, view: edit.view, club: edit.club, leftHanded: a.leftHanded, trackman: tm, refs, history: history.filter((h) => h.id !== a.id), eventModel });
    Object.assign(a, { club: edit.club, view: r.view, trackman: tm, events: r.events, eventConfidence: r.eventConfidence, metrics: r.metrics, feedback: r.feedback, warnings: r.warnings });
    await store.saveAnalysis(a);
    sessionStorage.setItem('tab', 'coach');
    toast('Analyse recalculée'); render();
  };
  document.getElementById('good').onclick = async (e) => {
    a.good = !a.good; await store.saveAnalysis(a);
    e.target.textContent = a.good ? '★ Bon coup (référence perso)' : '☆ Marquer comme bon coup';
  };
  document.getElementById('copy').onclick = async () => {
    const text = reportText(a);
    try { await navigator.clipboard.writeText(text); toast('Rapport copié'); } catch { if (navigator.share) navigator.share({ text }); }
  };
  document.getElementById('export').onclick = async () => {
    const st = document.getElementById('exportst');
    if (!player) return;
    st.textContent = 'Enregistrement au ralenti… ne quitte pas l’écran.';
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const out = await player.record(0.5);
    if (!out) { st.textContent = "Ton navigateur ne permet pas l'export vidéo."; return; }
    a._annotated = out;
    const file = new File([out], `swing_${a.id}.${out.type.includes('mp4') ? 'mp4' : 'webm'}`, { type: out.type });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }).catch(() => {}); st.textContent = 'Vidéo prête.'; } else {
      const url = URL.createObjectURL(out); st.innerHTML = `<a href="${url}" download="${file.name}">Télécharger la vidéo annotée</a>`;
    }
  };
  document.getElementById('drive').onclick = async () => {
    const st = document.getElementById('drivest');
    try {
      const drive = await import('./drive.js');
      if (!(await drive.isConfigured())) { st.innerHTML = 'Drive n’est pas encore configuré : <a href="#/settings">Réglages</a>.'; return; }
      st.textContent = 'Envoi vers Drive…';
      const d = new Date(a.date);
      const baseName = `${d.toISOString().slice(0, 10)}_${a.club}_${a.view}_${a.id}`;
      const url = await drive.saveToDrive({
        baseName, original: blob, annotated: a._annotated || null, reportText: reportText(a),
        reportJson: { ...a, pose: undefined, thumb: undefined, _annotated: undefined }, trackmanImage: await store.getVideo(`${a.id}_tm`), sheetRow: sheetRow(a),
      });
      st.innerHTML = `Enregistré ✓ <a href="${url}" target="_blank" rel="noopener">Ouvrir dans Drive</a>`;
    } catch (e) { st.textContent = e.message; }
  };
  document.getElementById('del').onclick = async () => {
    if (!confirm('Supprimer cette analyse et sa vidéo de cet iPhone ?')) return;
    await store.deleteAnalysis(a.id); go('#/history');
  };
}

// ---------------------------------------------------------------- progrès
async function history() {
  const all = await store.listAnalyses();
  if (!all.length) { $app.innerHTML = '<h1>Progrès</h1><div class="empty">Pas encore d’analyse.<br><br><a class="btn" href="#/new">Analyser un swing</a></div>'; return; }
  const clubs = [...new Set(all.map((a) => a.club))];
  const club = sessionStorage.getItem('hclub') && clubs.includes(sessionStorage.getItem('hclub')) ? sessionStorage.getItem('hclub') : clubs[0];
  const list = all.filter((a) => a.club === club);
  const metricIds = [...new Map(list.flatMap((a) => a.metrics.map((m) => [m.id, m]))).values()];
  const mid = sessionStorage.getItem('hmetric') && metricIds.some((m) => m.id === sessionStorage.getItem('hmetric')) ? sessionStorage.getItem('hmetric') : 'tempo';
  $app.innerHTML = `
    <h1>Progrès</h1>
    <div class="chips" style="margin-top:12px">${clubs.map((c) => `<button class="chip" data-hc="${c}" aria-pressed="${c === club}">${clubById(c).label}</button>`).join('')}</div>
    <div class="card"><label class="label" for="hm" style="margin-top:0">Mesure suivie</label>
      <select id="hm" style="width:100%;min-height:44px;border-radius:10px;background:var(--surface-2);color:var(--text);border:1px solid var(--line);font:inherit;padding:0 10px">
        ${metricIds.map((m) => `<option value="${m.id}" ${m.id === mid ? 'selected' : ''}>${esc(m.label)} (${m.view === 'face' ? 'face' : 'derrière'})</option>`).join('')}
      </select>
      ${chartSvg(list.slice().reverse(), mid)}</div>
    <h2>${list.length} swing${list.length > 1 ? 's' : ''} · ${esc(clubById(club).label)}</h2>
    ${list.map(itemHtml).join('')}`;
  $app.querySelectorAll('[data-hc]').forEach((b) => b.onclick = () => { sessionStorage.setItem('hclub', b.dataset.hc); render(); });
  document.getElementById('hm').onchange = (e) => { sessionStorage.setItem('hmetric', e.target.value); render(); };
}

function chartSvg(list, metricId) {
  const pts = list.map((a) => ({ a, m: a.metrics.find((m) => m.id === metricId) })).filter((p) => p.m);
  if (pts.length < 2) return '<p class="small muted" style="margin-top:12px">Il faut au moins 2 swings avec cette mesure pour tracer une courbe.</p>';
  const ref = pts[pts.length - 1].m.refRange;
  const vals = pts.map((p) => p.m.value).concat(ref ? [ref.p10, ref.p90] : []);
  const lo = Math.min(...vals), hi = Math.max(...vals), pad = (hi - lo) * 0.1 || 1;
  const W = 320, H = 150, Y = (v) => H - 10 - ((v - lo + pad) / (hi - lo + 2 * pad)) * (H - 20), X = (i) => 10 + (i / (pts.length - 1)) * (W - 20);
  const band = ref ? `<rect x="0" width="${W}" y="${Y(ref.p90)}" height="${Y(ref.p10) - Y(ref.p90)}" fill="rgba(123,211,137,0.15)"/>` : '';
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.m.value).toFixed(1)}`).join('');
  const last = pts[pts.length - 1].m;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Évolution : dernière valeur ${fmt(last)}">${band}
    <path d="${path}" fill="none" stroke="#EEF3EF" stroke-width="2"/>
    ${pts.map((p, i) => `<circle cx="${X(i)}" cy="${Y(p.m.value)}" r="${p.a.good ? 5 : 3.5}" fill="${p.a.good ? '#F2C14E' : '#7BD389'}"/>`).join('')}
    </svg><p class="small muted">Bande verte : plage de référence. Points jaunes : bons coups. Dernière valeur : ${fmt(last)}.</p>`;
}

// ---------------------------------------------------------------- réglages
async function settings() {
  const left = await store.getSetting('leftHanded', false);
  const clientId = await store.getSetting('driveClientId', '');
  const sheetId = await store.getSetting('driveSheetId', '');
  const n = (await store.listAnalyses()).length;
  let usage = '';
  try { const e = await navigator.storage?.estimate(); if (e) usage = `${(e.usage / 1e6).toFixed(0)} Mo utilisés sur cet iPhone.`; } catch { /* */ }
  $app.innerHTML = `
    <h1>Réglages</h1>
    <span class="label">Je joue</span>
    <div class="segmented"><button data-hand="0" aria-pressed="${!left}">Droitier</button><button data-hand="1" aria-pressed="${left}">Gaucher</button></div>
    <p class="small muted" style="margin-top:6px">Pour un gaucher, l’image est retournée avant l’analyse pour utiliser les mêmes références.</p>
    <div class="card"><h3>Google Drive</h3>
      <p class="small muted">Sauvegarde de tes analyses dans le dossier « Analyse Swing Golf ». Configuration unique, gratuite (voir le guide fourni avec l'app).</p>
      <div class="field"><label for="cid">ID client OAuth Google</label><input id="cid" type="text" autocomplete="off" value="${esc(clientId)}" placeholder="xxxx.apps.googleusercontent.com"></div>
      <div class="field" style="margin-top:10px"><label for="sid">ID du Google Sheets de suivi (facultatif)</label><input id="sid" type="text" autocomplete="off" value="${esc(sheetId)}"></div>
      <button class="btn secondary" id="savedrive" style="margin-top:12px">Enregistrer</button>
    </div>
    <div class="card"><h3>Mes données</h3>
      <p class="small muted">${n} analyse${n > 1 ? 's' : ''}. ${usage}</p>
      <div class="btn-row"><button class="btn secondary" id="exp">Exporter</button><label class="btn secondary" style="position:relative">Importer<input id="imp" type="file" accept="application/json" style="position:absolute;inset:0;opacity:0"></label></div>
    </div>
    <a class="btn secondary" href="#/guide">Comment bien filmer</a>
    <p class="small muted" style="margin-top:20px">Méthode : pose MediaPipe (Google) calculée sur l’iPhone. Références : GolfDB (1 400 swings de pros, tempo) et CaddieSet (1 757 coups avec données de balle). Les seuils marqués « à calibrer » sont des heuristiques du projet.</p>`;
  $app.querySelectorAll('[data-hand]').forEach((b) => b.onclick = async () => { await store.setSetting('leftHanded', b.dataset.hand === '1'); render(); });
  document.getElementById('savedrive').onclick = async () => {
    await store.setSetting('driveClientId', document.getElementById('cid').value.trim());
    await store.setSetting('driveSheetId', document.getElementById('sid').value.trim());
    toast('Réglages Drive enregistrés');
  };
  document.getElementById('exp').onclick = async () => {
    const data = (await store.listAnalyses()).map((a) => ({ ...a, _annotated: undefined }));
    const file = new File([JSON.stringify(data)], `analyses-swing-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) navigator.share({ files: [file] }).catch(() => {});
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); }
  };
  document.getElementById('imp').onchange = async (e) => {
    try {
      const data = JSON.parse(await e.target.files[0].text());
      for (const a of data) if (a.id && a.metrics) await store.saveAnalysis(a);
      toast(`${data.length} analyses importées (sans les vidéos)`); render();
    } catch { toast('Fichier invalide'); }
  };
}

// ---------------------------------------------------------------- guide de tournage
function guide() {
  $app.innerHTML = `
    <h1>Bien filmer son swing</h1>
    <div class="card"><h3>Réglages iPhone</h3><ul>
      <li>Mode Vidéo normal (60 i/s si possible). Le ralenti marche aussi, mais il peut fausser le tempo.</li>
      <li>Objectif 1x, jamais 0,5x (il déforme les angles).</li>
      <li>Bonne lumière, pour limiter le flou.</li>
      <li>Coupe la vidéo autour du swing dans Photos (2 à 6 s idéalement).</li></ul></div>
    <div class="card"><h3>De face</h3><ul>
      <li>Caméra face à toi, perpendiculaire à la ligne de jeu, centrée sur ton buste.</li>
      <li>À hauteur des mains, à 3–4 m.</li></ul></div>
    <div class="card"><h3>De derrière</h3><ul>
      <li>Caméra derrière toi, dans l’axe de la cible, visant tes mains.</li>
      <li>Même hauteur et même distance à chaque fois, pour pouvoir comparer.</li></ul></div>
    <div class="card"><h3>Dans le cadre</h3><ul>
      <li>Tout le corps, de la tête aux pieds, avec de la marge pour le club au sommet et au finish.</li>
      <li>Une seule personne dans l’image, et une tenue qui contraste avec le fond.</li></ul></div>
    <a class="btn" href="#/new">Analyser un swing</a>`;
}

// ---------------------------------------------------------------- démarrage
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
render();
