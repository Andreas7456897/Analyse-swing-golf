// Dessin de la vidéo annotée : squelette, repères d'adresse, trajectoire des mains.

import { LM } from './core/signal.js';
import { PHASES } from './core/events.js';
import { liveChecks } from './core/live.js';
import { clubAt } from './core/club-track.js';
import { calloutsFor, fadeAt, lm, smoothPath, rotateTo } from './core/focus.js';

const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32]];
const C = { bone: 'rgba(255,255,255,0.85)', joint: '#7BD389', ref: 'rgba(255,255,255,0.7)', back: '#7DB7F0', down: '#C9A7F5', text: '#fff' };
// Couleur d'un contrôle en direct : vert = dans la zone, orange = limite, rouge = hors zone.
const ST = { ok: '#7BD389', warn: '#F2C14E', bad: '#F26D5B' };
const KEY_PHASES = ['address', 'top', 'impact', 'finish'];
// Club : shaft et trace de la tête (jaune à la montée, orange à la descente).
const CL = { shaft: '#FFD166', back: '#FFE29A', down: '#FF8C42', plane: 'rgba(255,209,102,0.75)' };

export class AnnotatedPlayer {
  /**
   * analysis : { pose: {frames (normalisées), times}, events, view }
   */
  constructor(canvas, video, analysis) {
    this.canvas = canvas; this.video = video; this.a = analysis;
    this.live = liveChecks(analysis.pose.frames, analysis.events, analysis.view, analysis.pose.width || 1, analysis.pose.height || 1);
    this.ctx = canvas.getContext('2d');
    // 'simple' : seulement les repères utiles ; 'full' : avec le squelette complet.
    this.mode = 'simple';
    this.autoStop = true; this.holding = false; this.holdTimer = null;
    // Fenêtre d'affichage des étiquettes autour d'une phase : ~0,15 s de swing réel.
    const fps = analysis.pose.fps || 30, k = analysis.speed || 1;
    this.win = Math.max(3, Math.round(0.15 * fps * k));
    this.callouts = Object.fromEntries(PHASES.map((p) => [p.id, calloutsFor(analysis.metrics || [], p.id)]));
    // Trajectoires lissées (~0,02 s de swing réel) pour un tracé fluide.
    const half = Math.max(1, Math.round(0.02 * fps * k));
    const fr = analysis.pose.frames;
    const two = (f, u, v) => (f?.[u] && f?.[v] ? { x: (f[u][0] + f[v][0]) / 2, y: (f[u][1] + f[v][1]) / 2 } : null);
    this.handsS = smoothPath(fr.map((f) => two(f, LM.lWrist, LM.rWrist)), half);
    this.headS = smoothPath(fr.map((f) => (f?.[LM.nose] ? { x: f[LM.nose][0], y: f[LM.nose][1] } : null)), half);
    // Tracé du club, seulement si la tête a été trouvée sur une bonne partie du swing.
    const ct = analysis.clubTrack;
    this.club = ct && ct.found >= Math.max(8, 0.4 * ct.n) ? ct : null;
    if (this.club) { const ts = this.club.times; this.clubDt = 2.5 * (ts[ts.length - 1] - ts[0]) / Math.max(1, ts.length - 1); }
    this.raf = null;
    this.onFrame = null;
    const resize = () => {
      // Au plus 1080 px sur le grand côté : assez net, et l'export vidéo reste léger.
      const k = Math.min(1, 1080 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.round(video.videoWidth * k); canvas.height = Math.round(video.videoHeight * k);
      this.draw();
    };
    if (video.readyState >= 1) resize(); else video.addEventListener('loadedmetadata', resize, { once: true });
    // Instant exact de l'image affichée : sur iPhone, currentTime peut être en avance sur l'image
    // réellement décodée, ce qui décalait le squelette par rapport au golfeur.
    this.mediaTime = null;
    video.addEventListener('seeking', () => { this.mediaTime = null; });
    video.addEventListener('seeked', () => this.draw());
    if (video.requestVideoFrameCallback) {
      // La boucle s'arrête d'elle-même quand le lecteur quitte la page.
      const tick = (now, meta) => { if (!video.isConnected) return; this.mediaTime = meta.mediaTime; if (video.paused) this.draw(); video.requestVideoFrameCallback(tick); };
      video.requestVideoFrameCallback(tick);
    }
  }

  get currentTime() { return this.mediaTime ?? this.video.currentTime; }

  // Index de pose le plus proche du temps courant.
  indexAt(t) {
    const times = this.a.pose.times;
    let lo = 0, hi = times.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (times[m] < t) lo = m + 1; else hi = m; }
    if (lo > 0 && Math.abs(times[lo - 1] - t) < Math.abs(times[lo] - t)) lo--;
    return lo;
  }

  timeOfPhase(id) { return this.a.pose.times[this.a.events[id]]; }

  pt(f, i) {
    const p = f?.[i];
    return p && { x: p[0] * this.canvas.width, y: p[1] * this.canvas.height, v: p[3] };
  }

  draw() {
    const { ctx, canvas, video } = this;
    if (!canvas.width) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const i = this.indexAt(this.currentTime);
    const frames = this.a.pose.frames;
    const f = frames[i];
    const ev = this.a.events;
    const s = canvas.width / 400; // épaisseur de trait proportionnelle à la vidéo
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const L = this.live[i] || {};
    const col = (k) => ST[L[k]] || C.ref;
    const inSwing = i >= ev.address && i <= ev.finish;

    // 1. Repères figés à l'adresse (pointillés fins), qui prennent en direct la couleur du contrôle.
    const a = frames[ev.address];
    if (a) {
      ctx.setLineDash([7 * s, 6 * s]); ctx.lineWidth = 2 * s;
      const hip = mid(this.pt(a, LM.lHip), this.pt(a, LM.rHip));
      const sh = mid(this.pt(a, LM.lShoulder), this.pt(a, LM.rShoulder));
      const head = this.pt(a, LM.nose);
      const r = 0.045 * canvas.height;
      if (this.a.view === 'dtl') {
        const k = 1.6;
        ctx.strokeStyle = col('spine');
        line(ctx, hip.x - (sh.x - hip.x) * 0.3, hip.y - (sh.y - hip.y) * 0.3, hip.x + (sh.x - hip.x) * k, hip.y + (sh.y - hip.y) * k);
        const ball = Math.sign(mid(this.pt(a, LM.lWrist), this.pt(a, LM.rWrist)).x - hip.x) || 1;
        const backX = hip.x - ball * 0.12 * Math.hypot(sh.x - hip.x, sh.y - hip.y);
        ctx.strokeStyle = col('hip');
        line(ctx, backX, hip.y - canvas.height * 0.12, backX, hip.y + canvas.height * 0.25);
        ctx.strokeStyle = col('head');
        line(ctx, head.x - 0.08 * canvas.height, head.y - r, head.x + 0.08 * canvas.height, head.y - r);
      } else {
        ctx.strokeStyle = col('head');
        line(ctx, head.x, head.y - canvas.height * 0.1, head.x, head.y + canvas.height * 0.15);
        ctx.strokeStyle = col('hip');
        line(ctx, hip.x, hip.y - canvas.height * 0.12, hip.x, hip.y + canvas.height * 0.3);
      }
      ctx.strokeStyle = col('head');
      ctx.beginPath(); ctx.arc(head.x, head.y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      if (inSwing) {
        tag(ctx, 'Tête', head.x + r + 4 * s, head.y - r, s, col('head'));
      }
    }

    // 2. Tête actuelle : petit cercle plein qui suit la tête (lissé).
    const hd = this.headS[i];
    if (hd && inSwing) {
      ctx.fillStyle = col('head'); ctx.globalAlpha = 0.9;
      ctx.beginPath(); ctx.arc(hd.x * canvas.width, hd.y * canvas.height, 3.5 * s, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }

    // 3. Trace des mains, lissée et continue (bleu à la montée, couleur du chemin à la descente).
    const to = Math.min(i, ev.finish);
    if (to > ev.address) {
      const hs = this.handsS;
      const P = (k) => hs[k] && { x: hs[k].x * canvas.width, y: hs[k].y * canvas.height };
      const seg = (from, end, color) => {
        let started = false;
        ctx.beginPath();
        for (let k = from; k <= end; k++) {
          const p = P(k); if (!p) { started = false; continue; }
          if (!started) { ctx.moveTo(p.x, p.y); started = true; } else ctx.lineTo(p.x, p.y);
        }
        ctx.strokeStyle = color; ctx.stroke();
      };
      // Liseré sombre pour que le trait reste lisible sur tous les fonds.
      ctx.lineWidth = 6 * s; ctx.globalAlpha = 0.35;
      seg(ev.address, to, '#000');
      ctx.globalAlpha = 1; ctx.lineWidth = 3.4 * s;
      seg(ev.address, Math.min(to, ev.top), C.back);
      if (to > ev.top) {
        // Descente : morceaux colorés selon le contrôle de chemin (vue de derrière), sinon violet.
        let k0 = ev.top;
        for (let k = ev.top + 1; k <= to; k++) {
          const c = ST[this.live[k]?.path] || C.down, cn = k < to ? ST[this.live[k + 1]?.path] || C.down : null;
          if (c !== cn) { seg(k0, k, c); k0 = k; }
        }
      }
      const h = P(to);
      if (h && i <= ev.finish) {
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(h.x, h.y, 5 * s, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = i <= ev.top ? C.back : C.down; ctx.beginPath(); ctx.arc(h.x, h.y, 3.2 * s, 0, Math.PI * 2); ctx.fill();
      }
    }

    if (this.club) this.drawClub(i);

    // 4. Squelette complet (option) : allégé, sans les points du visage.
    if (f && this.mode === 'full') {
      ctx.strokeStyle = C.bone; ctx.lineWidth = 2.2 * s; ctx.globalAlpha = 0.8;
      for (const [u, v] of BONES) {
        const p = this.pt(f, u), q = this.pt(f, v);
        if (p && q) line(ctx, p.x, p.y, q.x, q.y);
      }
      ctx.globalAlpha = 1;
    }

    // 5. Autour de chaque phase : les points qui comptent, surlignés, avec une étiquette courte.
    this.drawCallouts(i, f, s);

    // Nom de la phase la plus proche.
    const ph = nearestPhase(ev, i, this.win);
    if (ph) {
      const label = PHASES.find((p) => p.id === ph).label;
      ctx.font = `700 ${16 * s}px -apple-system, sans-serif`;
      const w = ctx.measureText(label).width + 20 * s;
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; roundRect(ctx, 10 * s, canvas.height - 40 * s, w, 30 * s, 15 * s); ctx.fill();
      ctx.fillStyle = C.text; ctx.fillText(label, 20 * s, canvas.height - 19 * s);
    }
    this.onFrame?.(i);
  }

  drawCallouts(i, f, s) {
    if (!f) return;
    const { ctx, canvas } = this, ev = this.a.events, lh = !!this.a.leftHanded;
    const pt = (side, part) => this.pt(f, lm(side, part, lh));
    const hipC = mid(this.pt(f, LM.lHip), this.pt(f, LM.rHip)), shC = mid(this.pt(f, LM.lShoulder), this.pt(f, LM.rShoulder));
    const bodyX = hipC.x;
    const placed = []; // étiquettes déjà posées sur cette image, pour éviter qu'elles se chevauchent
    for (const ph of PHASES) {
      const alpha = fadeAt(i, ev[ph.id], this.win);
      if (!alpha) continue;
      const cs = this.callouts[ph.id];
      cs.forEach((c) => {
        const color = ST[c.status];
        ctx.globalAlpha = alpha;
        let anchor;
        if (c.focus.chain) {
          const pts = c.focus.chain.map(([side, part]) => pt(side, part)).filter(Boolean);
          if (pts.length < 2) return;
          ctx.strokeStyle = '#000'; ctx.lineWidth = 7 * s; ctx.globalAlpha = alpha * 0.35;
          ctx.beginPath(); pts.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
          ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = 4 * s;
          ctx.beginPath(); pts.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
          ctx.fillStyle = '#fff';
          for (const p of pts) { ctx.beginPath(); ctx.arc(p.x, p.y, 3.6 * s, 0, Math.PI * 2); ctx.fill(); }
          anchor = pts[Math.floor(pts.length / 2)];
          if (c.target && alpha > 0.5) this.drawTarget(c, pts, s, alpha);
        } else if (c.focus.spine) {
          ctx.strokeStyle = color; ctx.lineWidth = 4 * s;
          line(ctx, hipC.x, hipC.y, shC.x, shC.y);
          anchor = mid(hipC, shC);
        } else {
          const p = c.focus.point === 'head' ? this.pt(f, LM.nose) : c.focus.point === 'hip' ? hipC : mid(this.pt(f, LM.lWrist), this.pt(f, LM.rWrist));
          ctx.strokeStyle = color; ctx.lineWidth = 3 * s;
          ctx.beginPath(); ctx.arc(p.x, p.y, 9 * s, 0, Math.PI * 2); ctx.stroke();
          anchor = p;
        }
        // Étiquette sur le côté, reliée au point par un trait.
        const dir = anchor.x >= bodyX ? 1 : -1;
        ctx.font = `700 ${13 * s}px -apple-system, sans-serif`;
        const w = ctx.measureText(c.text).width + 18 * s, h = 26 * s;
        let x = anchor.x + dir * 34 * s - (dir < 0 ? w : 0);
        x = Math.max(6 * s, Math.min(canvas.width - w - 6 * s, x));
        let y = anchor.y - 30 * s;
        y = Math.max(50 * s, Math.min(canvas.height - 50 * s - h, y));
        const hit = (yy) => placed.some((r) => x < r.x + r.w && x + w > r.x && yy < r.y + r.h + 4 * s && yy + h + 4 * s > r.y);
        for (let k = 0; k < 12 && hit(y); k++) y += (k % 2 ? -1 : 1) * (k + 1) * (h + 6 * s) * (k % 2 ? 1 : 1);
        y = Math.max(50 * s, Math.min(canvas.height - 50 * s - h, y));
        placed.push({ x, y, w, h });
        ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 1.6 * s;
        line(ctx, anchor.x, anchor.y, dir > 0 ? x : x + w, y + h / 2);
        ctx.fillStyle = 'rgba(20,20,20,0.78)'; roundRect(ctx, x, y, w, h, h / 2); ctx.fill();
        ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x + 10 * s, y + h / 2, 3.5 * s, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.fillText(c.text, x + 17 * s, y + h / 2 + 4.5 * s);
      });
    }
    ctx.globalAlpha = 1;
  }

  drawClub(i) {
    const { ctx, canvas } = this;
    const s = canvas.width / 400;
    const ct = this.club, ev = this.a.events, frames = this.a.pose.frames, times = this.a.pose.times;
    const t = this.currentTime, tTop = times[ev.top];
    const P = (h) => ({ x: h[0] * canvas.width, y: h[1] * canvas.height });
    // Plan du shaft à l'adresse (vue de derrière) : prolongement du shaft, de la tête de club vers le haut.
    if (this.a.view === 'dtl') {
      const h0 = clubAt(ct, times[ev.address], this.clubDt), m0 = handPt(this, frames[ev.address]);
      if (h0 && m0) {
        const p0 = { x: h0.x * canvas.width, y: h0.y * canvas.height };
        ctx.setLineDash([10 * s, 7 * s]); ctx.lineWidth = 2.2 * s; ctx.strokeStyle = CL.plane;
        line(ctx, p0.x, p0.y, p0.x + (m0.x - p0.x) * 2.6, p0.y + (m0.y - p0.y) * 2.6);
        ctx.setLineDash([]);
      }
    }
    // Trace de la tête de club depuis l'adresse.
    ctx.lineWidth = 2.6 * s;
    for (let k = 1; k < ct.times.length && ct.times[k] <= t + 1e-3; k++) {
      const a = ct.head[k - 1], b = ct.head[k];
      if (!a || !b || ct.times[k] - ct.times[k - 1] > this.clubDt) continue;
      ctx.strokeStyle = ct.times[k] <= tTop ? CL.back : CL.down;
      ctx.globalAlpha = Math.min(1, 0.45 + Math.min(a[2], b[2]));
      const p = P(a), q = P(b); line(ctx, p.x, p.y, q.x, q.y);
    }
    ctx.globalAlpha = 1;
    // Shaft à l'instant affiché : des mains à la tête de club.
    const h = clubAt(ct, t, this.clubDt), m = handPt(this, frames[i]);
    if (h && m && t >= ct.times[0] - this.clubDt && t <= ct.times[ct.times.length - 1] + this.clubDt) {
      const p = { x: h.x * canvas.width, y: h.y * canvas.height };
      ctx.strokeStyle = CL.shaft; ctx.lineWidth = 3.2 * s; ctx.globalAlpha = h.c < 0.3 ? 0.55 : 1;
      line(ctx, m.x, m.y, p.x, p.y);
      ctx.fillStyle = CL.shaft; ctx.beginPath(); ctx.arc(p.x, p.y, 5 * s, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  // Ton angle (chiffre) et la position visée (pointillés verts + éventail de la zone visée).
  drawTarget(c, pts, s, alpha) {
    const { ctx } = this, t = c.target;
    const GREEN = 'rgba(123,211,137,', fmt = (v) => (t.unit === '×' ? v.toFixed(2) + '×' : Math.round(v) + '°');
    const zone = `${t.estimated ? 'zone estimée' : 'visé'} ${t.lo == null ? '≤ ' + fmt(t.hi) : t.hi == null ? '≥ ' + fmt(t.lo) : fmt(t.lo) + '–' + fmt(t.hi)}`;
    const label = (text, x, y, color) => {
      ctx.font = `700 ${12 * s}px -apple-system, sans-serif`;
      const w = ctx.measureText(text).width + 12 * s;
      ctx.fillStyle = 'rgba(0,0,0,0.7)'; roundRect(ctx, x - w / 2, y - 10 * s, w, 20 * s, 10 * s); ctx.fill();
      ctx.fillStyle = color; ctx.fillText(text, x - w / 2 + 6 * s, y + 4 * s);
    };
    ctx.save(); ctx.globalAlpha = alpha;
    if (pts.length === 3 && t.unit === '°') {
      // Angle d'articulation : éventail vert = zone visée, pointillés = position visée la plus proche.
      const [a, b, cc] = pts, len = Math.hypot(cc.x - b.x, cc.y - b.y);
      const lo = t.lo ?? t.hi - 30, hi = t.hi ?? Math.min(180, t.lo + 30);
      const a1 = rotateTo(a, b, cc, lo), a2 = rotateTo(a, b, cc, hi);
      ctx.fillStyle = GREEN + '0.22)';
      ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.arc(b.x, b.y, len, Math.min(a1, a2), Math.max(a1, a2)); ctx.closePath(); ctx.fill();
      if (t.goal != null) {
        const g = rotateTo(a, b, cc, t.goal);
        ctx.setLineDash([6 * s, 5 * s]); ctx.strokeStyle = GREEN + '1)'; ctx.lineWidth = 3 * s;
        line(ctx, b.x, b.y, b.x + Math.cos(g) * len, b.y + Math.sin(g) * len); ctx.setLineDash([]);
      }
      label(fmt(t.value), b.x, b.y + 22 * s, '#fff');
      const tip = { x: b.x + Math.cos(a2) * len * 1.08, y: b.y + Math.sin(a2) * len * 1.08 };
      label(zone, tip.x, tip.y, GREEN + '1)');
    } else if (pts.length === 2 && t.unit === '°') {
      // Inclinaison des épaules : ligne visée autour du milieu, même sens de pente.
      const [p, q] = pts, m = mid(p, q), half = Math.hypot(q.x - p.x, q.y - p.y) / 2;
      if (t.goal != null) {
        const sg = Math.sign((q.y - p.y) * (q.x - p.x)) || 1, ang = sg * (t.goal * Math.PI) / 180;
        const dx = Math.cos(ang) * half * 1.3, dy = Math.sin(ang) * half * 1.3;
        ctx.setLineDash([6 * s, 5 * s]); ctx.strokeStyle = GREEN + '1)'; ctx.lineWidth = 3 * s;
        line(ctx, m.x - dx, m.y - dy, m.x + dx, m.y + dy); ctx.setLineDash([]);
      }
      label(`${fmt(t.value)} · ${zone}`, m.x, m.y - 22 * s, '#fff');
    } else if (pts.length === 2 && t.unit === '×') {
      // Écart des pieds : repères verts de la largeur visée, centrés entre les chevilles.
      const f = this.a.pose.frames[this.indexAt(this.currentTime)];
      const sh = Math.abs(this.pt(f, LM.lShoulder).x - this.pt(f, LM.rShoulder).x);
      const [p, q] = pts, m = mid(p, q);
      for (const r of [t.lo, t.hi].filter((v) => v != null)) {
        for (const sgn of [-1, 1]) {
          const x = m.x + (sgn * r * sh) / 2;
          ctx.strokeStyle = GREEN + '1)'; ctx.lineWidth = 2.5 * s; ctx.setLineDash([4 * s, 4 * s]);
          line(ctx, x, m.y - 14 * s, x, m.y + 10 * s); ctx.setLineDash([]);
        }
      }
      label(`${fmt(t.value)} · ${zone}`, m.x, m.y + 26 * s, '#fff');
    }
    ctx.restore();
  }

  play(rate = 1) {
    clearTimeout(this.holdTimer); this.holding = false;
    this.video.playbackRate = rate;
    this.video.play();
    this.rate = rate;
    let last = this.indexAt(this.currentTime);
    const loop = () => {
      this.draw();
      if (this.video.paused || this.video.ended) return;
      // Arrêt sur image d'environ 1,2 s à chaque phase clé, puis la lecture reprend.
      const i = this.indexAt(this.currentTime);
      const hit = this.autoStop && KEY_PHASES.find((ph) => { const k = this.a.events[ph]; return k > last && k <= i; });
      last = i;
      if (hit) {
        this.video.pause(); this.holding = true;
        this.video.currentTime = this.a.pose.times[this.a.events[hit]];
        this.holdTimer = setTimeout(() => { if (this.holding) this.play(this.rate); }, 1200);
        return;
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  /** En lecture, ou à l'arrêt sur une phase (et repart tout seul). */
  get playing() { return !this.video.paused || this.holding; }

  pause() { clearTimeout(this.holdTimer); this.holding = false; this.video.pause(); cancelAnimationFrame(this.raf); this.draw(); }

  async seekTo(t) {
    this.pause();
    this.video.currentTime = Math.max(0, Math.min(this.video.duration - 0.001, t));
  }

  step(dir) {
    const i = this.indexAt(this.currentTime) + dir;
    const t = this.a.pose.times[Math.max(0, Math.min(this.a.pose.times.length - 1, i))];
    return this.seekTo(t);
  }

  /** Enregistre la vidéo annotée (MediaRecorder sur le canvas). Retourne un Blob ou null. */
  async record(rate = 0.5) {
    if (!window.MediaRecorder || !this.canvas.captureStream) return null;
    const type = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported?.(t));
    if (!type) return null;
    const stream = this.canvas.captureStream(30);
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6e6 });
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const stopped = new Promise((r) => { rec.onstop = r; });
    const t0 = Math.max(0, this.timeOfPhase('address') - 0.5);
    const t1 = Math.min(this.video.duration, this.timeOfPhase('finish') + 0.6);
    await this.seekTo(t0);
    const auto = this.autoStop; this.autoStop = false;
    rec.start();
    this.play(rate);
    await new Promise((resolve) => {
      const check = () => (this.video.currentTime >= t1 || this.video.ended ? resolve() : requestAnimationFrame(check));
      check();
    });
    this.pause(); this.autoStop = auto;
    rec.stop();
    await stopped;
    return new Blob(chunks, { type: type.split(';')[0] });
  }
}

function nearestPhase(ev, i, win = 3) {
  let best = null, bd = Infinity;
  for (const p of PHASES) { const d = Math.abs(ev[p.id] - i); if (d < bd) { bd = d; best = p.id; } }
  return bd <= win * 0.5 ? best : null;
}
// Petite étiquette de repère (« Tête », « Bassin »).
function tag(ctx, text, x, y, s, color) {
  ctx.font = `600 ${11 * s}px -apple-system, sans-serif`;
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  const w = ctx.measureText(text).width + 10 * s;
  roundRect(ctx, x, y - 9 * s, w, 18 * s, 9 * s); ctx.fill();
  ctx.fillStyle = color; ctx.fillText(text, x + 5 * s, y + 4 * s);
}
function handPt(self, f) { const p = self.pt(f, LM.lWrist), q = self.pt(f, LM.rWrist); return p && q && mid(p, q); }
function mid(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
function line(ctx, x1, y1, x2, y2) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
