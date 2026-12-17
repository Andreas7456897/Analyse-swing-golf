// Application : écrans, navigation et enchaînement de l'analyse.

import { analyzeSwing } from './core/analyze.js';
import { PHASES } from './core/events.js';
import { CLUBS, clubById } from './core/reference.js';
import { scoreSwing, scoreWord } from './core/score.js';
import { explainMetric } from './core/explain.js';
import { fmt } from './core/coach.js';
import { TM_FIELDS } from './core/trackman.js';
import { reportText, sheetRow } from './core/report.js';
import { loadVideo, extractPoses, thumbnail, loadLandmarker, releaseVideo } from './pose-browser.js';
import { clubModelAvailable, detectClub } from './club-browser.js';
import { AnnotatedPlayer } from './overlay.js';
import * as store from './store.js';
import * as drive from './drive.js';

const $app = document.getElementById('app');
const safeThumb = (t) => (typeof t === 'string' && t.startsWith('data:image/') ? esc(t) : '');
const STATUSES = ['ok', 'warn', 'bad', 'none', 'low'];
const st = (x) => (STATUSES.includes(x) ? x : 'none');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const VIEW_LABEL = { face: 'De face', dtl: 'De derrière' };
const VIEW_HELP = {
  auto: "L'app reconnaît seule si tu es filmé de face ou de derrière.",
  face: 'Caméra en face de toi, comme si elle te regardait.',
  dtl: 'Caméra derrière toi, dans l’axe de la cible (on voit la balle partir au loin).',
};
const SPEEDS = [[1, 'Normale'], [4, 'Ralenti ×4'], [8, 'Ralenti ×8']];
const SPEED_HELP = {
  1: 'Vidéo filmée en mode Vidéo classique. Pas sûr ? Laisse « Normale » : l’app repère un ralenti probable et te propose la bonne vitesse.',
  4: 'Ralenti iPhone à 120 i/s. Le tempo est remis à la vitesse réelle.',
  8: 'Ralenti iPhone à 240 i/s (souvent le réglage par défaut : Réglages > Appareil photo > Enregistrer au ralenti). Le tempo est remis à la vitesse réelle.',
};
const speedButtons = (cur) => SPEEDS.map(([v, l]) => `<button data-speed="${v}" aria-pressed="${v === cur}">${l}</button>`).join('');
const STATUS_SHORT = { ok: 'Dans la plage', warn: 'Un peu hors plage', bad: 'Hors plage', none: 'Pas de repère', low: 'Peu fiable' };
const STATUS_LABEL = { ok: 'Dans la plage', warn: 'Un peu hors plage', bad: 'Hors plage', none: 'Pas encore de référence', low: 'Mesure peu fiable (point caché)' };

let refsPromise = fetch(new URL('../data/references.json', import.meta.url)).then((r) => r.json()).catch(() => null);
// Le modèle de phases n'est chargé que si l'entraînement l'a déclaré dans references.json.
const modelPromise = refsPromise.then((refs) => (refs?.event_model?.path ? fetch(new URL(`../${refs.event_model.path}`, import.meta.url)).then((r) => (r.ok ? r.json() : null)) : null)).catch(() => null);
let draft = null; // swing en préparation
let player = null; // lecteur de l'écran résultat
// URL de fichiers (vidéos) : libérées à chaque changement d'écran pour ne pas saturer la mémoire de l'iPhone.
let urls = [];
const objUrl = (b) => { const u = URL.createObjectURL(b); urls.push(u); return u; };

// ---------------------------------------------------------------- navigation
const routes = {
  '': home, new: newSwing, analyzing: analyzing, result: result, history: history, settings: settings, guide: guide,
};
async function render() {
  urls.forEach((u) => URL.revokeObjectURL(u)); urls = [];
  player?.pause(); player = null;
  const [, name = '', arg] = location.hash.split('/');
  const tabOf = { '': 'home', new: 'new', analyzing: 'new', result: 'history', history: 'history', settings: 'settings', guide: 'settings' };
  document.querySelectorAll('.tabbar a').forEach((a) => {
    const on = a.dataset.tab === (tabOf[name] || 'home');
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
  try { await (routes[name] || home)(arg); } catch (e) { console.error(e); $app.innerHTML = `<h1>Un problème est survenu</h1><div class="card warnings" role="alert"><p>${esc(e.message)}</p><p class="small muted">Tes analyses enregistrées ne sont pas touchées.</p><a class="btn secondary" href="#/">Retour à l’accueil</a></div>`; }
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
  const focus = list[0]?.feedback.priorities[0];
  $app.innerHTML = `
    <section class="hero">
      <p class="eyebrow">Ton coach de swing, sur ton iPhone</p>
      <h1>Analyse ton swing</h1>
      <p class="muted">Choisis une vidéo dans Photos, filmée de face ou de derrière. L'analyse se fait sur ton téléphone : rien n'est envoyé ailleurs.</p>
      <a class="btn" href="#/new">Analyser un swing</a>
    </section>
    ${focus ? `
    <section class="card focus" aria-labelledby="focus-t">
      <p class="eyebrow">À travailler en ce moment</p>
      <h3 id="focus-t">${esc(focus.title)}</h3>
      <div class="drill"><span class="drill-k">Exercice</span>${esc(focus.drill)}</div>
      <a class="btn ghost" href="#/result/${list[0].id}">Revoir ce swing</a>
    </section>` : ''}
    ${last.length ? `<h2>Dernières analyses</h2>${last.map(itemHtml).join('')}
      <a class="btn ghost" href="#/history">Voir ma progression par club</a>` : `
    <div class="card">
      <h3>Premier swing ?</h3>
      <p class="muted">Pour une analyse fiable : iPhone posé à hauteur des mains, à 3 ou 4 mètres, objectif 1x, avec tout le corps et le club dans l'image.</p>
      <a class="btn secondary" href="#/guide">Comment bien filmer</a>
    </div>`}`;
}

function itemHtml(a) {
  const d = new Date(a.date);
  const p = a.feedback.priorities[0];
  return `<a class="item" href="#/result/${a.id}">
    <img src="${safeThumb(a.thumb)}" alt="">
    <div class="item-body"><div class="t">${esc(clubById(a.club).label)} · ${VIEW_LABEL[a.view]}</div>
    <div class="s">${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} · ${p ? esc(p.title) : 'Aucun défaut majeur'}</div></div>
    ${a.good ? '<span class="star" role="img" aria-label="Bon coup">★</span>' : ''}<span class="chev" aria-hidden="true">›</span></a>`;
}

// ---------------------------------------------------------------- nouveau swing
async function newSwing() {
  draft ||= { club: await store.getSetting('lastClub', 'fer7'), view: await store.getSetting('lastView', 'auto'), speed: await store.getSetting('lastSpeed', 1), trackman: {} };
  loadLandmarker().catch(() => {}); // on précharge le modèle pendant que l'utilisateur choisit
  $app.innerHTML = `
    <h1>Nouveau swing</h1>
    <p class="muted">Quatre choix, puis l'analyse se lance.</p>
    <label class="label" for="file"><span class="step-n">1</span>Ta vidéo</label>
    <div class="picker${draft.file ? ' has-file' : ''}" id="picker">
      ${draft.file ? `<video id="preview" muted playsinline autoplay loop aria-hidden="true"></video>
        <span class="picker-cta">Changer de vidéo</span>` : `
        <svg class="picker-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="13" height="14" rx="2"/><path d="m16 10 5-3v10l-5-3"/></svg>
        <strong>Choisir une vidéo</strong><span class="small muted">Dans Photos, ou filmer maintenant</span>`}
      <input id="file" type="file" accept="video/*" aria-label="${draft.file ? 'Changer de vidéo' : 'Choisir une vidéo'}">
    </div>
    ${draft.file ? '' : '<p class="small muted hint">Astuce : une vidéo courte autour du swing s’analyse plus vite. Au ralenti, pas besoin de couper. <a href="#/guide">Comment bien filmer</a></p>'}
    <span class="label" id="club-l"><span class="step-n">2</span>Club utilisé</span>
    <div class="chips wrap" role="group" aria-labelledby="club-l">${CLUBS.map((c) => `<button class="chip" data-club="${c.id}" aria-pressed="${c.id === draft.club}">${c.label}</button>`).join('')}</div>
    <span class="label" id="view-l"><span class="step-n">3</span>Angle de la caméra</span>
    <div class="segmented" role="group" aria-labelledby="view-l">
      ${[['auto', 'Auto'], ['face', 'De face'], ['dtl', 'De derrière']].map(([v, l]) => `<button data-view="${v}" aria-pressed="${v === draft.view}">${l}</button>`).join('')}
    </div>
    <p class="small muted hint" id="viewhelp">${VIEW_HELP[draft.view]}</p>
    <span class="label" id="speed-l"><span class="step-n">4</span>Vitesse de la vidéo</span>
    <div class="segmented" role="group" aria-labelledby="speed-l">${speedButtons(draft.speed)}</div>
    <p class="small muted hint" id="speedhelp">${SPEED_HELP[draft.speed]}</p>
    <details class="card" ${Object.keys(draft.trackman).length ? 'open' : ''}>
      <summary>Données Trackman <span class="muted small">(facultatif)</span></summary>
      <p class="muted small" style="margin-top:8px">Si tu as tapé ce coup sur un Trackman, ajoute une capture d'écran : l'app lit les chiffres, puis tu peux les corriger. Le feedback tiendra compte du vol de balle.</p>
      <div class="picker small-picker"><strong>${draft.trackmanFile ? 'Capture ajoutée ✓ (toucher pour changer)' : 'Ajouter une capture'}</strong><input id="tmfile" type="file" accept="image/*" aria-label="Capture d'écran Trackman"></div>
      <p id="tmstatus" class="small muted" role="status"></p>
      <div class="grid2" id="tmfields">${tmFields(draft.trackman)}</div>
    </details>
    <div class="cta-bar">
      <button class="btn" id="go" ${draft.file ? '' : 'disabled aria-describedby="gohint"'}>Lancer l'analyse</button>
      <p class="small muted" id="gohint" style="text-align:center;margin:8px 0 0">${draft.file ? "Compte 30 s à 2 min selon la longueur de la vidéo." : "Choisis d'abord une vidéo."}</p>
    </div>`;

  if (draft.file) document.getElementById('preview').src = objUrl(draft.file);
  document.getElementById('file').onchange = (e) => { draft.file = e.target.files[0]; newSwing(); };
  $app.querySelectorAll('[data-club]').forEach((b) => b.onclick = () => { draft.club = b.dataset.club; $app.querySelectorAll('[data-club]').forEach((x) => x.setAttribute('aria-pressed', x === b)); });
  $app.querySelectorAll('[data-view]').forEach((b) => b.onclick = () => {
    draft.view = b.dataset.view; $app.querySelectorAll('[data-view]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    document.getElementById('viewhelp').textContent = VIEW_HELP[draft.view];
  });
  $app.querySelectorAll('[data-speed]').forEach((b) => b.onclick = () => {
    draft.speed = Number(b.dataset.speed); $app.querySelectorAll('[data-speed]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    document.getElementById('speedhelp').textContent = SPEED_HELP[draft.speed];
  });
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
    <p class="muted">Garde l'écran allumé et reste sur l'app jusqu'à la fin.</p>
    <div class="progress" id="prog" role="progressbar" aria-label="Avancement de l'analyse" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div id="bar"></div></div>
    <p id="pct" class="small muted" aria-hidden="true">0 %</p>
    <ol class="steps">${steps.map((s, i) => `<li id="st${i}">${s}</li>`).join('')}</ol>
    <div class="card tip"><p class="eyebrow">En attendant</p>
      <p class="small" style="margin:0">Tu recevras jusqu'à 3 priorités, classées de la plus importante à la moins importante, chacune avec un exercice. Commence toujours par la n° 1.</p></div>`;
  const setStep = (i) => steps.forEach((_, k) => {
    const el = document.getElementById(`st${k}`); el.className = k < i ? 'done' : k === i ? 'active' : '';
    if (k === i) el.setAttribute('aria-current', 'step'); else el.removeAttribute('aria-current');
  });
  let lastAnnounced = 0;
  const setPct = (p) => {
    document.getElementById('bar').style.width = `${p}%`; document.getElementById('pct').textContent = `${Math.round(p)} %`;
    // VoiceOver : on n'annonce que par paliers de 10 % pour ne pas saturer.
    if (Math.floor(p / 10) !== lastAnnounced || p >= 100) { lastAnnounced = Math.floor(p / 10); document.getElementById('prog').setAttribute('aria-valuenow', Math.round(p)); }
  };
  let wakeLock = null;
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* facultatif */ }
  try {
    setStep(0); setPct(2);
    const [video] = await Promise.all([loadVideo(draft.file), loadLandmarker()]);
    setStep(1); setPct(8);
    const pose = await extractPoses(video, { speed: draft.speed, onProgress: (f) => setPct(8 + f * 82) });
    setStep(2); setPct(92);
    const [refs, leftHanded, history, eventModel] = await Promise.all([refsPromise, store.getSetting('leftHanded', false), store.listAnalyses(), modelPromise]);
    const tm = Object.keys(draft.trackman).length ? { ...draft.trackman } : null;
    const r = analyzeSwing({ ...pose, speed: draft.speed, view: draft.view, club: draft.club, leftHanded, trackman: tm, refs, history, eventModel });
    // Tête de club (si le modèle est installé) : facultatif, une erreur ici ne bloque pas l'analyse.
    let clubTrack = null;
    // Seulement vu de derrière : c'est là que le tracé du club est utile, et le plus fiable.
    if (r.view === 'dtl' && await clubModelAvailable()) {
      try { clubTrack = await detectClub(video, pose, r.events, { onProgress: (f) => setPct(92 + f * 7) }); } catch (e) { console.warn('Club non détecté', e); }
    }
    const id = `${Date.now().toString(36)}`;
    const thumb = await thumbnail(video, pose.times[r.events.impact]);
    releaseVideo(video);
    const a = {
      id, date: new Date().toISOString(), club: draft.club, view: r.view, viewChoice: draft.view, speed: draft.speed, slowGuess: r.slowGuess, leftHanded: r.leftHanded, good: false,
      events: r.events, eventConfidence: r.eventConfidence, metrics: r.metrics, feedback: r.feedback, warnings: r.warnings,
      trackman: tm, pose: { frames: pose.frames, times: pose.times, fps: pose.fps, width: pose.width, height: pose.height }, clubTrack, thumb,
    };
    await store.saveAnalysis(a);
    await store.saveVideo(id, draft.file);
    if (draft.trackmanFile) await store.saveVideo(`${id}_tm`, draft.trackmanFile);
    await store.setSetting('lastClub', draft.club); await store.setSetting('lastView', draft.view); await store.setSetting('lastSpeed', draft.speed);
    store.requestPersistence();
    setPct(100);
    draft = null;
    go(`#/result/${id}`);
  } catch (e) {
    console.error(e);
    $app.innerHTML = `<h1>Analyse impossible</h1><div class="card warnings" role="alert"><p>${esc(e.message)}</p>
      <p class="small muted" style="margin:0">Le plus souvent, c'est que le corps n'est pas visible en entier, que la vidéo ne contient pas un swing complet, ou qu'elle est trop sombre. Ta vidéo et tes réglages sont gardés : tu peux réessayer ou en choisir une autre.</p></div>
      <a class="btn" href="#/new">Réessayer</a> <a class="btn ghost" href="#/guide">Conseils pour bien filmer</a>`;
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
  const d = new Date(a.date);
  let selPh = sessionStorage.getItem(`selph_${a.id}`) || a.feedback.priorities[0]?.phase || 'impact';
  $app.innerHTML = `
    <a class="back-link" href="#/history">‹ Mes swings</a>
    <h1 class="sr-only">Analyse du swing : ${esc(clubById(a.club).label)}, ${VIEW_LABEL[a.view].toLowerCase()}</h1>
    <div class="stage" id="stage">
    <div class="player"><canvas id="cv" role="img" aria-label="Vidéo de ton swing avec les lignes d'analyse"></canvas><video id="vd" muted playsinline preload="auto"></video>
      <span class="badge">${esc(clubById(a.club).label)} · ${VIEW_LABEL[a.view]} · ${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</span>
      <div class="player-tools"><button id="skel" class="chip-btn" aria-pressed="false">Squelette</button><button id="fsbtn" class="chip-btn" aria-label="Agrandir la vidéo">⤢</button></div></div>
    <div class="controls">
      <button id="prev" aria-label="Image précédente">‹</button>
      <button id="play" aria-label="Lecture">▶</button>
      <button id="next" aria-label="Image suivante">›</button>
      <input id="scrub" type="range" min="0" max="1000" value="0" aria-label="Position dans la vidéo">
      <button id="speed" class="speed" aria-label="Vitesse de lecture : lente">Lent</button>
    </div>
    <div class="phases" role="group" aria-label="Aller à une phase du swing">${PHASES.map((p) => `<button data-ph="${p.id}" class="has-${st(worstByPhase[p.id])}" aria-pressed="false" aria-label="${p.label}${worstByPhase[p.id] ? ` : ${PHASE_STATUS[worstByPhase[p.id]]}` : ''}"><span class="dot" aria-hidden="true"></span>${p.label}</button>`).join('')}</div>
    </div>
    <p class="legend small muted" aria-hidden="true"><span class="dot bad">✕</span>à corriger <span class="dot warn">!</span>à surveiller <span class="dot ok">✓</span>bien</p>
    <details class="legend-live"><summary>Lire la vidéo : vert = bien, orange = à surveiller, rouge = à corriger</summary>
      <p>Touche la vidéo pour l’agrandir. En lecture, la vidéo s’arrête un instant à l’adresse, au sommet, à l’impact et au finish. À chaque phase, les parties du corps qui comptent s’allument avec une étiquette (« Bras avant ✓ »).</p>
      <p>Pour les angles, le chiffre est le tien ; l’éventail vert montre la zone visée et les pointillés verts la position la plus proche à atteindre. Zone « visée » = mesurée sur de bons joueurs (CaddieSet) ; zone « estimée » = repère de l’app, à calibrer.</p>
      <p>Les pointillés montrent ta position à l’adresse (tête, bassin${a.view === 'dtl' ? ', buste' : ''}). Ils changent de couleur en direct : vert si tu restes dans la zone, orange à la limite, rouge si tu en sors.</p>
      <p>Trace des mains : bleu à la montée${a.view === 'dtl' ? ', puis vert ou rouge à la descente (rouge = les mains partent vers la balle trop tôt)' : ', violet à la descente'}.</p></details>
    <details class="adjust" ${a.eventConfidence < 0.6 ? 'open' : ''}><summary>Une phase tombe au mauvais moment ?</summary>
      <ol class="small muted adjust-steps"><li>Touche la phase à corriger, au-dessus.</li><li>Avance image par image avec ‹ ›.</li><li>Valide : les mesures et le coach sont recalculés.</li></ol>
      <div class="adjust-row"><button class="btn secondary" id="setph">Placer « ${phaseLabel(selPh)} » sur cette image</button>
      ${a.manual && Object.keys(a.manual).length ? '<button class="link-btn" id="resetph">Revenir aux phases automatiques</button>' : ''}</div>
    </details>
    <div class="tabs"><div class="segmented" role="tablist" aria-label="Détail de l'analyse">
      ${[['coach', 'Coach'], ['metrics', 'Mesures'], ['more', 'Plus']].map(([k, l]) => `<button role="tab" data-tab="${k}" aria-controls="panel" aria-selected="${k === tab}" aria-pressed="${k === tab}">${l}</button>`).join('')}
    </div></div>
    <div id="panel" role="tabpanel"></div>`;

  const panel = document.getElementById('panel');
  // Saut vers une phase : utilisable depuis le coach et les mesures, même avant que la vidéo soit prête.
  const jump = (ph, scrollUp = false) => {
    if (scrollUp) window.scrollTo({ top: 0, behavior: 'smooth' });
    return player?.seekTo(player.timeOfPhase(ph));
  };
  const show = (k) => {
    sessionStorage.setItem('tab', k);
    $app.querySelectorAll('[role="tab"]').forEach((b) => { b.setAttribute('aria-pressed', b.dataset.tab === k); b.setAttribute('aria-selected', b.dataset.tab === k); });
    panel.innerHTML = k === 'coach' ? coachHtml(a) : k === 'metrics' ? metricsHtml(a) : moreHtml(a);
    if (k === 'more') bindMore(a, blob);
    panel.querySelectorAll('[data-goto]').forEach((b) => b.onclick = () => jump(b.dataset.goto, true));
    panel.querySelectorAll('[data-speedfix]').forEach((b) => b.onclick = async () => {
      await reanalyze(a, { speed: Number(b.dataset.speedfix) }); toast(`Analyse recalculée en Ralenti ×${b.dataset.speedfix}`); render();
    });
  };
  $app.querySelectorAll('[role="tab"]').forEach((b) => b.onclick = () => show(b.dataset.tab));
  show(tab);

  if (!blob) { document.querySelector('.player').innerHTML = '<p class="muted" style="padding:20px">La vidéo n’est pas sur cet iPhone (analyse importée ou supprimée). Le feedback et les mesures restent disponibles ci-dessous.</p>'; document.querySelector('.controls').remove(); document.querySelector('.adjust')?.remove(); return; }
  const video = document.getElementById('vd');
  video.src = objUrl(blob);
  await new Promise((r) => { video.onloadeddata = r; });
  player = new AnnotatedPlayer(document.getElementById('cv'), video, a);
  const scrub = document.getElementById('scrub');
  const playBtn = document.getElementById('play');
  let rate = 0.25;
  let wasPaused = null;
  player.onFrame = (i) => {
    scrub.value = Math.round((video.currentTime / video.duration) * 1000);
    const paused = !player.playing;
    if (wasPaused !== paused) {
      wasPaused = paused;
      playBtn.textContent = paused ? '▶' : '❚❚';
      playBtn.setAttribute('aria-label', paused ? 'Lecture' : 'Pause');
    }
    const ph = PHASES.find((p) => a.events[p.id] === i);
    if (ph) $app.querySelectorAll('[data-ph]').forEach((b) => {
      const on = b.dataset.ph === ph.id;
      b.setAttribute('aria-pressed', on);
      if (on) b.parentElement.scrollTo({ left: b.offsetLeft - (b.parentElement.clientWidth - b.offsetWidth) / 2, behavior: 'smooth' });
    });
  };
  $app.querySelectorAll('[data-ph]').forEach((b) => b.onclick = () => {
    selPh = b.dataset.ph; sessionStorage.setItem(`selph_${a.id}`, selPh);
    document.getElementById('setph').textContent = `Placer « ${phaseLabel(selPh)} » sur cette image`;
    jump(selPh);
  });
  document.getElementById('setph').onclick = async () => {
    const idx = player.indexAt(player.currentTime);
    try {
      const before = scoreSwing(a.metrics).global, oldSt = Object.fromEntries(a.metrics.map((m) => [m.id, m.status]));
      await reanalyze(a, { manual: { ...(a.manual || {}), [selPh]: idx } });
      const after = scoreSwing(a.metrics).global, changed = a.metrics.filter((m) => oldSt[m.id] !== m.status).length;
      sessionStorage.setItem(`selph_${a.id}`, selPh); sessionStorage.setItem('jumpto', selPh);
      toast(`« ${phaseLabel(selPh)} » recalé${before != null && after != null && before !== after ? ` · score ${before} → ${after}` : ''} · ${changed ? `${changed} mesure${changed > 1 ? 's ont' : ' a'} changé de couleur` : 'aucune mesure n’a changé de couleur'}`, 4500); render();
    } catch (e) { toast(e.message, 4000); }
  };
  const resetBtn = document.getElementById('resetph');
  if (resetBtn) resetBtn.onclick = async () => { await reanalyze(a, { manual: {} }); toast('Phases automatiques rétablies'); render(); };
  playBtn.onclick = () => (player.playing ? player.pause() : player.play(rate));
  // Squelette complet (facultatif, retenu d'une analyse à l'autre).
  const skel = document.getElementById('skel');
  const setSkel = (on) => { player.mode = on ? 'full' : 'simple'; skel.setAttribute('aria-pressed', on); localStorage.setItem('skeleton', on ? '1' : ''); player.draw(); };
  setSkel(localStorage.getItem('skeleton') === '1');
  skel.onclick = () => setSkel(player.mode !== 'full');
  // Plein écran : la vidéo prend tout l'écran, commandes et phases en bas.
  const stage = document.getElementById('stage'), fsBtn = document.getElementById('fsbtn');
  const setFs = (on) => {
    stage.classList.toggle('fs', on); document.body.classList.toggle('noscroll', on);
    fsBtn.textContent = on ? '✕' : '⤢'; fsBtn.setAttribute('aria-label', on ? 'Fermer le plein écran' : 'Agrandir la vidéo');
    requestAnimationFrame(() => player.draw());
  };
  fsBtn.onclick = () => setFs(!stage.classList.contains('fs'));
  document.getElementById('cv').onclick = () => (stage.classList.contains('fs') ? playBtn.click() : setFs(true));
  const onKey = (e) => { if (e.key === 'Escape' && stage.isConnected) setFs(false); };
  document.addEventListener('keydown', onKey);
  document.getElementById('prev').onclick = () => player.step(-1);
  document.getElementById('next').onclick = () => player.step(1);
  document.getElementById('speed').onclick = (e) => {
    rate = rate === 1 ? 0.25 : 1;
    e.currentTarget.textContent = rate === 1 ? 'Normal' : 'Lent';
    e.currentTarget.setAttribute('aria-label', rate === 1 ? 'Vitesse de lecture : normale' : 'Vitesse de lecture : lente');
    if (player.playing) player.play(rate);
  };
  scrub.oninput = () => player.seekTo((scrub.value / 1000) * video.duration);
  video.onended = () => player.pause();
  const jt = sessionStorage.getItem('jumpto'); sessionStorage.removeItem('jumpto');
  await jump(jt || a.feedback.priorities[0]?.phase || 'impact');
}

// Relance le calcul (sans relire la vidéo) avec des réglages corrigés : club, vue, vitesse, phases.
async function reanalyze(a, patch = {}) {
  const [refs, history, eventModel] = await Promise.all([refsPromise, store.listAnalyses(), modelPromise]);
  const next = { club: a.club, view: a.view, speed: a.speed || 1, trackman: a.trackman || null, manual: a.manual || {}, ...patch };
  const r = analyzeSwing({ ...a.pose, speed: next.speed, view: next.view, club: next.club, leftHanded: a.leftHanded, trackman: next.trackman, refs, history: history.filter((h) => h.id !== a.id), eventModel, manual: next.manual });
  Object.assign(a, { club: next.club, speed: next.speed, view: r.view, leftHanded: r.leftHanded, slowGuess: r.slowGuess, trackman: next.trackman, manual: next.manual, events: r.events, eventConfidence: r.eventConfidence, metrics: r.metrics, feedback: r.feedback, warnings: r.warnings });
  await store.saveAnalysis(a);
  return a;
}

const PHASE_STATUS = { bad: 'un point à corriger', warn: 'un point à surveiller', ok: 'bien' };
const phaseLabel = (id) => PHASES.find((x) => x.id === id)?.label || '';

function coachHtml(a) {
  const f = a.feedback;
  const lowConf = a.eventConfidence < 0.6;
  const warn = a.warnings.length || lowConf ? `<div class="card warnings" role="note"><h3>À savoir sur cette analyse</h3>
      ${lowConf ? '<p>Les phases du swing ont été repérées avec peu de certitude. Touche les boutons de phase sous la vidéo pour vérifier, et recale-les si besoin (« Une phase tombe au mauvais moment ? »).</p>' : ''}
      ${a.warnings.map((w) => `<p>${esc(w)}</p>`).join('')}
      ${(a.slowGuess || 1) > 1 && (a.speed || 1) === 1 ? `<button class="btn secondary" data-speedfix="${a.slowGuess}">Relancer le calcul en Ralenti ×${a.slowGuess}</button>` : ''}</div>` : '';
  return `
    ${lowConf ? warn : ''}
    ${scoreHtml(a)}
    <div class="card coach-sum"><p class="eyebrow">Le mot du coach</p><p class="summary">${esc(f.summary)}</p>
      ${f.strengths.length ? `<p class="small muted" style="margin:12px 0 0">Ce qui va bien</p><ul class="list-check">${f.strengths.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}</div>
    ${f.priorities.length ? `<h2>${f.priorities.length > 1 ? `Tes ${f.priorities.length} priorités` : 'Ta priorité'}</h2>
      <p class="small muted" style="margin-top:-4px">Travaille-les dans l'ordre : la n° 1 a le plus d'effet sur tes coups.</p>` : ''}
    ${f.priorities.map((p, i) => `
      <article class="card prio p${i + 1}" aria-labelledby="prio-${i}">
        <h3 id="prio-${i}"><span class="num" aria-hidden="true">${i + 1}</span><span><span class="sr-only">Priorité ${i + 1} : </span>${esc(p.title)}</span></h3>
        <p class="why-k">Pourquoi</p>
        <p>${esc(p.why)}</p>
        <div class="drill"><span class="drill-k">Exercice</span>${esc(p.drill)}</div>
        <div class="prio-foot">
          ${p.phase ? `<button class="link-btn" data-goto="${p.phase}">Voir à la phase « ${phaseLabel(p.phase)} » ▸</button>` : ''}
          ${p.heuristic ? '<span class="tag heur" title="Seuil fixé par le projet, pas encore vérifié sur de nombreux swings">Repère estimé, à confirmer</span>' : ''}
        </div>
      </article>`).join('')}
    ${f.notes.length ? `<div class="card"><h3>Ce que dit le Trackman</h3>${f.notes.map((n) => `<p>${esc(n)}</p>`).join('')}</div>` : ''}
    ${lowConf ? '' : warn}`;
}

// Texte du repère : plage sourcée « a à b », ou zone visée estimée (souvent ouverte d'un côté).
function refText(r, d) {
  if (!r.heuristic) return `Repère : ${r.p10.toFixed(d)} à ${r.p90.toFixed(d)}`;
  if (r.lo != null && r.hi != null) return `Zone visée (estimée) : ${r.lo.toFixed(d)} à ${r.hi.toFixed(d)}`;
  return r.lo != null ? `Zone visée (estimée) : au moins ${r.lo.toFixed(d)}` : `Zone visée (estimée) : au plus ${r.hi.toFixed(d)}`;
}
const scoreClass = (s) => (s == null ? 'none' : s >= 70 ? 'ok' : s >= 50 ? 'warn' : 'bad');
function scoreHtml(a) {
  const sc = scoreSwing(a.metrics);
  const groups = sc.groups.filter((g) => g.items.length);
  return `<section class="card score-card" aria-label="Score du swing">
    <div class="score-top">
      <div class="score-ring ${scoreClass(sc.global)}" role="img" aria-label="${sc.global == null ? 'Pas de score' : `Score ${sc.global} sur 100`}"><span>${sc.global ?? '–'}</span><small>/100</small></div>
      <div><p class="eyebrow">Score du swing${sc.tentative ? ' · indicatif' : ''}</p><p class="score-word">${sc.global == null ? 'Pas assez de mesures fiables' : sc.tentative ? `${scoreWord(sc.global)}, à confirmer` : scoreWord(sc.global)}</p>
      <p class="small muted" style="margin:2px 0 0">Calculé sur ${sc.n} mesure${sc.n > 1 ? 's' : ''}${sc.est ? `, dont ${sc.est} avec un repère encore estimé` : ''}.${sc.missing.length ? ` Non mesuré sur cette vue : ${esc(sc.missing.join(', ').toLowerCase())}.` : ''} Sert à suivre tes progrès, pas à te comparer à un pro.</p></div>
    </div>
    ${groups.map((g) => { const todo = g.items.filter((i) => i.status === 'warn' || i.status === 'bad').length; return `<details class="score-row"><summary><span class="sr-label">${esc(g.label)}${todo ? `<small class="sr-todo"> · ${todo} point${todo > 1 ? 's' : ''} à travailler</small>` : ''}</span>
        <span class="sr-bar" aria-hidden="true"><span class="${scoreClass(g.score)}" style="width:${g.score ?? 0}%"></span></span>
        <span class="sr-val">${g.score ?? '–'}</span></summary>
        <ul class="sr-items">${g.items.map((i) => `<li><span class="st ${st(i.status)}" aria-hidden="true"></span>${esc(i.label)} <span class="muted">· ${i.pts == null ? (i.status === 'low' ? 'peu fiable, non compté' : 'pas de repère, non compté') : `${i.pts} pts`}${i.heuristic ? ' · repère estimé' : ''}</span></li>`).join('')}
        ${g.id === 'downswing' ? '<li class="muted">Le lag (angle entre l’avant-bras et le club) demande de suivre le club : pas encore mesuré.</li>' : ''}</ul></details>`; }).join('')}
    <p class="small muted" style="margin:8px 0 0">Dans la plage = 100 pts, un peu hors plage = 60, hors plage = 25. Touche une phase pour le détail.</p>
  </section>`;
}

function metricsHtml(a) {
  // Dans chaque phase : d'abord ce qui est à corriger, les mesures sans repère en dernier.
  const ORDER = { bad: 0, warn: 1, ok: 2, low: 3, none: 4 };
  const byPhase = PHASES.map((p) => [p, a.metrics.filter((m) => m.phase === p.id).sort((x, y) => (ORDER[x.status] ?? 5) - (ORDER[y.status] ?? 5))]).filter(([, ms]) => ms.length);
  if (!byPhase.length) return '<div class="empty">Aucune mesure disponible pour cette vidéo.</div>';
  return `
    <details class="card how">
      <summary>Comment lire ces mesures</summary>
      <div class="range demo" aria-hidden="true"><div class="band" style="left:25%;width:45%"></div><div class="mark" style="left:58%"></div></div>
      <p class="small">La <b class="ok-t">bande verte</b> montre la plage habituelle de joueurs de référence (pros ou bons coups mesurés). Le <b>trait blanc</b>, c'est toi. Si le trait est dans la bande, tout va bien.</p>
      <p class="small muted" style="margin:0">« Pas de repère » : la mesure est affichée pour suivre ta progression, mais on n'a pas encore de plage fiable pour la comparer.</p>
    </details>
    ${byPhase.map(([p, ms]) => `
    <section class="card" aria-label="${p.label}"><div class="ph-head"><h3>${p.label}</h3><button class="link-btn" data-goto="${p.id}" aria-label="Voir la phase ${p.label} dans la vidéo">Voir ▸</button></div>
    ${ms.map((m) => {
      const r = m.refRange;
      let bar = '';
      if (r) {
        const lo = Math.min(r.p10, m.value), hi = Math.max(r.p90, m.value);
        const pad = (hi - lo) * 0.15 || 1;
        const X = (v) => ((v - (lo - pad)) / (hi - lo + 2 * pad)) * 100;
        bar = `<div class="range" aria-hidden="true"><div class="band" style="left:${X(r.p10)}%;width:${X(r.p90) - X(r.p10)}%"></div><div class="mark" style="left:${X(m.value)}%"></div></div>`;
      }
      const unit = m.unit === ':1' ? '' : ` ${esc(m.unit)}`;
      return `<div class="metric">
        <span class="m-label">${esc(m.label)}</span><span class="val">${esc(fmt(m))}</span>${bar}
        <span class="sub"><span class="st-t ${st(m.status)}"><span class="st ${st(m.status)}" aria-hidden="true"></span>${STATUS_SHORT[m.status] || ''}</span>${r ? ` · ${refText(r, m.decimals)}${unit}` : ''}${m.personal ? ` · Ton habitude : ${m.personal.p50.toFixed(m.decimals)}` : ''}</span>
        ${(() => {
          const x = explainMetric(m);
          const out = m.status === 'warn' || m.status === 'bad';
          return `${out ? `<div class="mini ${st(m.status)}"><p>${esc(x.verdict)}</p>${x.tip ? `<p><b>À travailler :</b> ${esc(x.tip)}</p>` : ''}</div>` : ''}
          <details class="explain"><summary>Comprendre cette mesure</summary>
            ${x.what ? `<p><b>Ce que c’est :</b> ${esc(x.what)}${x.unit ? ` Mesuré ${esc(x.unit)}.` : ''}</p>` : ''}
            ${x.why ? `<p><b>Pourquoi ça compte :</b> ${esc(x.why)}</p>` : ''}
            ${out ? '' : `<p><b>Ton cas :</b> ${esc(x.verdict)}</p>`}
            ${r ? `<p class="src">Source : ${esc(r.source)}</p>` : ''}
          </details>`;
        })()}</div>`;
    }).join('')}</section>`).join('')}`;
}
const goodLabel = (good) => (good ? '★ Bon coup (repère perso)' : '☆ Marquer comme bon coup');

function moreHtml(a) {
  return `
    <div class="card">
      <button class="btn secondary" id="good" aria-pressed="${!!a.good}">${goodLabel(a.good)}</button>
      <p class="small muted" style="margin-top:8px">Marque tes coups réussis (bon contact, bonne trajectoire). À partir de 3 bons coups avec un même club, ils servent de repère personnel dans les mesures.</p>
    </div>
    <div class="card"><h3>Partager et sauvegarder</h3>
      <button class="btn secondary" id="export">Exporter la vidéo annotée</button>
      <p class="small muted" id="exportst" role="status" style="margin:6px 0 12px">La vidéo est rejouée au ralenti avec les lignes, puis enregistrée.</p>
      <button class="btn secondary" id="copy">Copier le rapport texte</button>
      <p class="small muted" style="margin:6px 0 12px">Pour le coller dans un message, des notes, ou Claude pour en discuter.</p>
      <button class="btn secondary" id="drive">Enregistrer dans Google Drive</button>
      <p class="small muted" id="drivest" role="status" style="margin-top:6px"></p>
    </div>
    <details class="card"><summary>Corriger l'analyse</summary>
      <p class="small muted" style="margin-top:8px">Mauvais club, angle, vitesse ou chiffres Trackman à ajouter ? Corrige ici, puis recalcule : la vidéo n'est pas réanalysée, c'est instantané.</p>
      <span class="label" id="eclub-l" style="margin-top:4px">Club</span>
      <div class="chips wrap" role="group" aria-labelledby="eclub-l">${CLUBS.map((c) => `<button class="chip" data-club="${c.id}" aria-pressed="${c.id === a.club}">${c.label}</button>`).join('')}</div>
      <span class="label" id="eview-l">Angle de la caméra</span>
      <div class="segmented" role="group" aria-labelledby="eview-l">${['face', 'dtl'].map((v) => `<button data-view="${v}" aria-pressed="${v === a.view}">${VIEW_LABEL[v]}</button>`).join('')}</div>
      <span class="label" id="espeed-l">Vitesse de la vidéo</span>
      <div class="segmented" role="group" aria-labelledby="espeed-l">${speedButtons(a.speed || 1)}</div>
      <span class="label">Trackman</span>
      <div class="grid2">${tmFields(a.trackman || {})}</div>
      <button class="btn" id="recompute" style="margin-top:14px">Recalculer</button>
    </details>
    <button class="btn danger" id="del">Supprimer cette analyse</button>`;
}

function bindMore(a, blob) {
  const edit = { club: a.club, view: a.view, speed: a.speed || 1, trackman: { ...(a.trackman || {}) } };
  bindTmFields(edit.trackman);
  $app.querySelectorAll('#panel [data-club]').forEach((b) => b.onclick = () => { edit.club = b.dataset.club; $app.querySelectorAll('#panel [data-club]').forEach((x) => x.setAttribute('aria-pressed', x === b)); });
  $app.querySelectorAll('#panel [data-view]').forEach((b) => b.onclick = () => { edit.view = b.dataset.view; $app.querySelectorAll('#panel [data-view]').forEach((x) => x.setAttribute('aria-pressed', x === b)); });
  $app.querySelectorAll('#panel [data-speed]').forEach((b) => b.onclick = () => { edit.speed = Number(b.dataset.speed); $app.querySelectorAll('#panel [data-speed]').forEach((x) => x.setAttribute('aria-pressed', x === b)); });
  document.getElementById('recompute').onclick = async () => {
    const tm = Object.keys(edit.trackman).length ? edit.trackman : null;
    await reanalyze(a, { club: edit.club, speed: edit.speed, view: edit.view, trackman: tm });
    sessionStorage.setItem('tab', 'coach');
    toast('Analyse recalculée'); render();
  };
  document.getElementById('good').onclick = async (e) => {
    const btn = e.currentTarget;
    a.good = !a.good; await store.saveAnalysis(a);
    btn.textContent = goodLabel(a.good); btn.setAttribute('aria-pressed', a.good);
    toast(a.good ? 'Marqué comme bon coup' : 'Ce n’est plus un bon coup de référence');
  };
  document.getElementById('copy').onclick = async () => {
    const text = reportText(a);
    try { await navigator.clipboard.writeText(text); toast('Rapport copié'); } catch { if (navigator.share) navigator.share({ text }); }
  };
  document.getElementById('export').onclick = async () => {
    const st = document.getElementById('exportst');
    if (!player) return;
    st.textContent = 'Enregistrement au ralenti… reste sur cet écran.';
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const out = await player.record(0.5);
    if (!out) { st.textContent = "Ton navigateur ne permet pas l'export vidéo."; return; }
    a._annotated = out;
    const file = new File([out], `swing_${a.id}.${out.type.includes('mp4') ? 'mp4' : 'webm'}`, { type: out.type });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }).catch(() => {}); st.textContent = 'Vidéo prête.'; } else {
      const url = objUrl(out); st.innerHTML = `<a href="${url}" download="${file.name}">Télécharger la vidéo annotée</a>`;
    }
  };
  let driveReady = false;
  drive.prepare().then((ok) => { driveReady = ok; }).catch(() => {});
  document.getElementById('drive').onclick = async () => {
    const st = document.getElementById('drivest');
    if (!driveReady) { st.innerHTML = 'Drive n’est pas encore configuré (ou pas encore prêt) : voir <a href="#/settings">Réglages</a>.'; return; }
    // L'autorisation doit partir tout de suite au toucher, avant tout « await ».
    const auth = drive.authorize();
    try {
      st.textContent = 'Connexion à Google…';
      await auth;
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
  if (!all.length) { $app.innerHTML = `<h1>Progrès</h1><div class="empty card">
    <svg class="empty-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19V9M10 19V5M16 19v-7M22 19H2"/></svg>
    <h3>Pas encore d’analyse</h3><p>Analyse quelques swings avec le même club : tu verras ici l’évolution de chaque mesure, club par club.</p>
    <a class="btn" href="#/new">Analyser un swing</a></div>`; return; }
  const clubs = [...new Set(all.map((a) => a.club))];
  const club = sessionStorage.getItem('hclub') && clubs.includes(sessionStorage.getItem('hclub')) ? sessionStorage.getItem('hclub') : clubs[0];
  // Le score global est suivi comme une mesure de plus.
  const list = all.filter((a) => a.club === club).map((a) => {
    const g = scoreSwing(a.metrics).global;
    return g == null ? a : { ...a, metrics: [{ id: 'score', label: 'Score du swing', value: g, unit: '/100', decimals: 0, view: a.view, phase: 'impact' }, ...a.metrics] };
  });
  const metricIds = [...new Map(list.flatMap((a) => a.metrics.map((m) => [m.id, m]))).values()];
  const mid = sessionStorage.getItem('hmetric') && metricIds.some((m) => m.id === sessionStorage.getItem('hmetric')) ? sessionStorage.getItem('hmetric') : (metricIds.some((m) => m.id === 'score') ? 'score' : 'tempo');
  $app.innerHTML = `
    <h1>Progrès</h1>
    <p class="muted">Choisis un club, puis la mesure à suivre.</p>
    <div class="chips" role="group" aria-label="Club" style="margin-top:12px">${clubs.map((c) => `<button class="chip" data-hc="${c}" aria-pressed="${c === club}">${clubById(c).label}</button>`).join('')}</div>
    <div class="card"><label class="label" for="hm" style="margin-top:0">Mesure suivie</label>
      <select id="hm" class="select">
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
  if (pts.length < 2) return `<p class="small muted" style="margin-top:12px">La courbe apparaît à partir de 2 swings avec cette mesure${pts.length ? ' (encore 1 à faire)' : ''}.</p>`;
  const ref = pts[pts.length - 1].m.refRange;
  const vals = pts.map((p) => p.m.value).concat(ref ? [ref.p10, ref.p90] : []);
  const lo = Math.min(...vals), hi = Math.max(...vals), pad = (hi - lo) * 0.1 || 1;
  const W = 320, H = 150, Y = (v) => H - 10 - ((v - lo + pad) / (hi - lo + 2 * pad)) * (H - 20), X = (i) => 10 + (i / (pts.length - 1)) * (W - 20);
  const band = ref ? `<rect x="0" width="${W}" y="${Y(ref.p90)}" height="${Y(ref.p10) - Y(ref.p90)}" fill="rgba(123,211,137,0.15)"/>` : '';
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.m.value).toFixed(1)}`).join('');
  const last = pts[pts.length - 1].m;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Évolution : dernière valeur ${esc(fmt(last))}">${band}
    <path d="${path}" fill="none" stroke="#EEF3EF" stroke-width="2"/>
    ${pts.map((p, i) => `<circle cx="${X(i)}" cy="${Y(p.m.value)}" r="${p.a.good ? 5 : 3.5}" fill="${p.a.good ? '#F2C14E' : '#7BD389'}"/>`).join('')}
    </svg><p class="small muted">Du plus ancien (à gauche) au plus récent (à droite). Bande verte : plage de référence. Points jaunes : tes bons coups. Dernière valeur : <b class="ink">${esc(fmt(last))}</b>.</p>`;
}

// ---------------------------------------------------------------- réglages
async function settings() {
  const left = await store.getSetting('leftHanded', false);
  const clientId = await store.getSetting('driveClientId', '');
  const n = (await store.listAnalyses()).length;
  let usage = '';
  try { const e = await navigator.storage?.estimate(); if (e) usage = `${(e.usage / 1e6).toFixed(0)} Mo utilisés sur cet iPhone.`; } catch { /* */ }
  $app.innerHTML = `
    <h1>Réglages</h1>
    <span class="label">Je joue</span>
    <div class="segmented"><button data-hand="0" aria-pressed="${!left}">Droitier</button><button data-hand="1" aria-pressed="${left}">Gaucher</button></div>
    <p class="small muted" style="margin-top:6px">Pour un gaucher, l’image est retournée avant l’analyse pour utiliser les mêmes références.</p>
    <div class="card"><h3>Google Drive</h3>
      <p class="small muted">Sauvegarde de tes analyses dans un dossier « Analyse Swing Golf (app) » que l’app crée dans ton Drive, avec un tableau de suivi. Configuration unique, gratuite (voir le guide fourni avec l'app).</p>
      <div class="field"><label for="cid">ID client OAuth Google</label><input id="cid" type="text" autocomplete="off" value="${esc(clientId)}" placeholder="xxxx.apps.googleusercontent.com"></div>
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
    toast('Réglages Drive enregistrés');
  };
  document.getElementById('exp').onclick = async () => {
    const data = (await store.listAnalyses()).map((a) => ({ ...a, _annotated: undefined }));
    const file = new File([JSON.stringify(data)], `analyses-swing-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) navigator.share({ files: [file] }).catch(() => {});
    else { const a = document.createElement('a'); a.href = objUrl(file); a.download = file.name; a.click(); }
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
      <li>Mode Vidéo normal (60 i/s si possible) ou Ralenti. Au ralenti, indique ×4 (120 i/s) ou ×8 (240 i/s) au moment de l’analyse pour garder un tempo juste.</li>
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
