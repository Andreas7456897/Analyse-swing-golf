// Dessin de la vidéo annotée : squelette, repères d'adresse, trajectoire des mains.

import { LM } from './core/signal.js';
import { PHASES } from './core/events.js';
import { liveChecks } from './core/live.js';
import { clubAt } from './core/club-track.js';

const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32]];
const C = { bone: 'rgba(255,255,255,0.85)', joint: '#7BD389', ref: 'rgba(255,255,255,0.7)', back: '#7DB7F0', down: '#C9A7F5', text: '#fff' };
// Couleur d'un contrôle en direct : vert = dans la zone, orange = limite, rouge = hors zone.
const ST = { ok: '#7BD389', warn: '#F2C14E', bad: '#F26D5B' };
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

    // Repères figés à l'adresse.
    const a = frames[ev.address];
    // Chaque repère prend en direct la couleur du contrôle correspondant (blanc hors swing).
    const L = this.live[i] || {};
    const col = (k) => ST[L[k]] || C.ref;
    if (a) {
      ctx.setLineDash([8 * s, 6 * s]); ctx.lineWidth = 2.6 * s;
      const hip = mid(this.pt(a, LM.lHip), this.pt(a, LM.rHip));
      const sh = mid(this.pt(a, LM.lShoulder), this.pt(a, LM.rShoulder));
      const head = this.pt(a, LM.nose);
      if (this.a.view === 'dtl') {
        // Ligne de colonne prolongée + ligne des fesses (hanche arrière, verticale).
        const k = 1.6;
        ctx.strokeStyle = col('spine');
        line(ctx, hip.x - (sh.x - hip.x) * 0.3, hip.y - (sh.y - hip.y) * 0.3, hip.x + (sh.x - hip.x) * k, hip.y + (sh.y - hip.y) * k);
        const ball = Math.sign(mid(this.pt(a, LM.lWrist), this.pt(a, LM.rWrist)).x - hip.x) || 1;
        const backX = hip.x - ball * 0.12 * Math.hypot(sh.x - hip.x, sh.y - hip.y);
        ctx.strokeStyle = col('hip');
        line(ctx, backX, hip.y - canvas.height * 0.12, backX, hip.y + canvas.height * 0.25);
        // Hauteur de tête : ligne horizontale au sommet du crâne à l'adresse.
        ctx.strokeStyle = col('head');
        line(ctx, head.x - 0.08 * canvas.height, head.y - 0.045 * canvas.height, head.x + 0.08 * canvas.height, head.y - 0.045 * canvas.height);
      } else {
        ctx.strokeStyle = col('head');
        line(ctx, head.x, head.y - canvas.height * 0.1, head.x, head.y + canvas.height * 0.15);
        ctx.strokeStyle = col('hip');
        line(ctx, hip.x, hip.y - canvas.height * 0.12, hip.x, hip.y + canvas.height * 0.3);
      }
      ctx.strokeStyle = col('head');
      ctx.beginPath(); ctx.arc(head.x, head.y, 0.045 * canvas.height, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }

    // Trajectoire des mains depuis l'adresse (bleu = montée, rouge = descente).
    const from = ev.address, to = Math.min(i, ev.finish);
    for (let j = from + 1; j <= to; j++) {
      const p = handPt(this, frames[j - 1]), q = handPt(this, frames[j]);
      if (!p || !q) continue;
      // Montée en bleu ; descente colorée selon le chemin (vue de derrière), sinon violet.
      ctx.strokeStyle = j <= ev.top ? C.back : ST[this.live[j]?.path] || C.down; ctx.lineWidth = 3.4 * s;
      line(ctx, p.x, p.y, q.x, q.y);
    }

    if (this.club) this.drawClub(i);

    // Squelette.
    if (f) {
      ctx.strokeStyle = C.bone; ctx.lineWidth = 3 * s;
      for (const [u, v] of BONES) {
        const p = this.pt(f, u), q = this.pt(f, v);
        if (p && q) line(ctx, p.x, p.y, q.x, q.y);
      }
      ctx.fillStyle = C.joint;
      for (const k of [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
        const p = this.pt(f, k); if (!p) continue;
        ctx.globalAlpha = p.v < 0.5 ? 0.35 : 1;
        ctx.beginPath(); ctx.arc(p.x, p.y, 4 * s, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    // Nom de la phase la plus proche.
    const ph = nearestPhase(ev, i);
    if (ph) {
      const label = PHASES.find((p) => p.id === ph).label;
      ctx.font = `700 ${16 * s}px -apple-system, sans-serif`;
      const w = ctx.measureText(label).width + 20 * s;
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; roundRect(ctx, 10 * s, canvas.height - 40 * s, w, 30 * s, 15 * s); ctx.fill();
      ctx.fillStyle = C.text; ctx.fillText(label, 20 * s, canvas.height - 19 * s);
    }
    this.onFrame?.(i);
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

  play(rate = 1) {
    this.video.playbackRate = rate;
    this.video.play();
    const loop = () => { this.draw(); if (!this.video.paused && !this.video.ended) this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }

  pause() { this.video.pause(); cancelAnimationFrame(this.raf); this.draw(); }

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
    rec.start();
    this.play(rate);
    await new Promise((resolve) => {
      const check = () => (this.video.currentTime >= t1 || this.video.ended ? resolve() : requestAnimationFrame(check));
      check();
    });
    this.pause();
    rec.stop();
    await stopped;
    return new Blob(chunks, { type: type.split(';')[0] });
  }
}

function nearestPhase(ev, i) {
  let best = null, bd = Infinity;
  for (const p of PHASES) { const d = Math.abs(ev[p.id] - i); if (d < bd) { bd = d; best = p.id; } }
  return bd <= 3 ? best : null;
}
function handPt(self, f) { const p = self.pt(f, LM.lWrist), q = self.pt(f, LM.rWrist); return p && q && mid(p, q); }
function mid(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
function line(ctx, x1, y1, x2, y2) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
