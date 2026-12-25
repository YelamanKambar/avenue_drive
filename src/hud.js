import { ROADS, WORLD_BOUNDS, LANDMARKS, DESTINATIONS } from './cityData.js';
import { clamp } from './roadGeometry.js';

const LAMP_ORDER = ['red', 'yellow', 'green'];

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}

function fmtDist(m) {
  if (m >= 1000) return `${(m / 1000).toFixed(1)} km`;
  return `${Math.round(m)} m`;
}

export class Hud {
  constructor({ world, onResume, onToggleHint, onDismissHint }) {
    this.world = world;
    this.onResume = onResume;
    this.onToggleHint = onToggleHint;
    this.onDismissHint = onDismissHint;

    const $ = (id) => document.getElementById(id);
    this.el = {
      ui: $('ui'), loading: $('loading'), loadingTitle: $('loading-title'),
      objCard: $('objective'), objCount: $('obj-count'), objDistrict: $('obj-district'),
      objName: $('obj-name'), objHint: $('obj-hint'), objTime: $('obj-time'), objDist: $('obj-dist'),
      unload: $('unload'), unloadFill: $('unload-fill'), unloadLabel: $('unload-label'),
      toastWrap: $('toast-wrap'),
      signalCount: $('signal-count'),
      dashGear: $('dash-gear'), dashSpeed: $('dash-speed'), dashBar: $('dash-bar-fill'),
      flagBrake: $('flag-brake'), flagReverse: $('flag-reverse'), flagHandbrake: $('flag-handbrake'),
      hint: $('hint'), btnHint: $('btn-hint'), btnDismissHint: $('btn-dismiss-hint'),
      pause: $('pause'), pauseSub: $('pause-sub'), pauseStats: $('pause-stats'), btnResume: $('btn-resume'),
      canvas: $('minimap'),
    };
    this.ctx = this.el.canvas.getContext('2d');
    this.lamps = {
      EW: [...document.querySelectorAll('.signal-col[data-axis="EW"] .lamp')],
      NS: [...document.querySelectorAll('.signal-col[data-axis="NS"] .lamp')],
    };
    this._cache = new Map();
    this.map = this._makeMapper();
    this.hintVisible = true;
    this.paused = false;
    this.hintDismissedAt = 0;
    this._mapTick = 0;

    this.el.btnResume.addEventListener('click', () => this.onResume && this.onResume());
    this.el.btnHint.addEventListener('click', () => this.onToggleHint && this.onToggleHint());
    this.el.btnDismissHint.addEventListener('click', () => this.onDismissHint && this.onDismissHint());
  }

  _text(el, value) {
    if (this._cache.get(el) === value) return;
    this._cache.set(el, value);
    el.textContent = value;
  }

  _makeMapper() {
    const W = this.el.canvas.width, H = this.el.canvas.height;
    const b = WORLD_BOUNDS;
    const pad = 16;
    const bw = b.maxX - b.minX, bh = b.maxZ - b.minZ;
    const s = Math.min((W - pad * 2) / bw, (H - pad * 2) / bh);
    const ox = (W - bw * s) / 2, oy = (H - bh * s) / 2;
    return {
      s, X: (x) => ox + (x - b.minX) * s, Y: (z) => oy + (z - b.minZ) * s,
    };
  }

  // -------------------------------------------------------------------------
  // Static/update methods
  // -------------------------------------------------------------------------
  hideLoading() {
    this.el.loading.classList.add('done');
    this.el.ui.classList.add('ready');
  }

  failLoading(message) {
    this.el.loadingTitle.textContent = message;
  }

  setHintVisible(visible) {
    this.hintVisible = visible;
    this.el.hint.classList.toggle('hidden', !visible);
  }

  setObjective(dest, index, total) {
    this._text(this.el.objCount, `Delivery ${index + 1} of ${total}`);
    this._text(this.el.objDistrict, dest.district);
    this._text(this.el.objName, dest.name);
    this._text(this.el.objHint, dest.hint);
    this._text(this.el.objTime, '0:00');
    this._text(this.el.objDist, '— m');
    this.el.unload.hidden = true;
    this.el.objCard.classList.remove('flash');
    // Force a reflow so the flash animation can restart.
    void this.el.objCard.offsetWidth;
    this.el.objCard.classList.add('flash');
  }

  toast({ badge = '✓', title, sub = '', duration = 4800 }) {
    const wrap = this.el.toastWrap;
    // Keep at most two toasts stacked.
    while (wrap.children.length >= 2) wrap.removeChild(wrap.firstChild);
    const t = document.createElement('div');
    t.className = 'toast';
    t.innerHTML = `<div class="toast-badge"></div><div class="toast-body"><div class="toast-title"></div><div class="toast-sub"></div></div>`;
    t.querySelector('.toast-badge').textContent = badge;
    t.querySelector('.toast-title').innerHTML = title;
    t.querySelector('.toast-sub').innerHTML = sub;
    if (!sub) t.querySelector('.toast-sub').remove();
    wrap.appendChild(t);
    setTimeout(() => {
      t.classList.add('out');
      setTimeout(() => { if (t.parentNode === wrap) wrap.removeChild(t); }, 420);
    }, duration);
    return t;
  }

  setPaused(paused, info) {
    this.paused = paused;
    this.el.pause.hidden = !paused;
    if (paused && info) {
      this._text(this.el.pauseSub, info.sub || 'Take a breath. The bay will wait.');
      const stats = info.stats || [];
      this.el.pauseStats.innerHTML = '';
      for (const s of stats) {
        const d = document.createElement('div');
        d.className = 'stat';
        const a = document.createElement('span'); a.textContent = s.label;
        const b = document.createElement('b'); b.textContent = s.value;
        d.append(a, b);
        this.el.pauseStats.appendChild(d);
      }
      this.el.pauseStats.style.display = stats.length ? '' : 'none';
    }
  }

  update(v) {
    const p = v.player;
    const kmh = p.speed * 3.6;
    this._text(this.el.dashSpeed, String(Math.round(kmh)));
    const gear = p.vLong < -0.25 ? 'R' : 'D';
    this._text(this.el.dashGear, gear);
    this.el.dashGear.classList.toggle('reverse', gear === 'R');
    this.el.dashBar.style.width = `${clamp(kmh / 115, 0, 1) * 100}%`;
    this.el.flagBrake.classList.toggle('on', !!p.isBraking);
    this.el.flagReverse.classList.toggle('on', gear === 'R');
    this.el.flagHandbrake.classList.toggle('on', !!p.handbrake);

    // Signal widget.
    const sig = v.signal;
    for (const axis of ['EW', 'NS']) {
      const state = sig[axis];
      this.lamps[axis].forEach((el, i) => el.classList.toggle('on', LAMP_ORDER[i] === state));
    }
    this._text(this.el.signalCount, `${Math.ceil(sig.remaining)}s`);

    // Objective card readouts.
    this._text(this.el.objTime, fmtTime(v.tripTime));
    this._text(this.el.objDist, fmtDist(v.distM));
    const showUnload = v.insideBay || v.progress > 0.01;
    if (this.el.unload.hidden === showUnload) this.el.unload.hidden = !showUnload;
    if (showUnload) {
      const pct = Math.round(clamp(v.progress, 0, 1) * 100);
      if (this._cache.get('unloadPct') !== pct) {
        this._cache.set('unloadPct', pct);
        this.el.unloadFill.style.width = `${pct}%`;
      }
      const label = v.insideBay
        ? (v.progress >= 0.999 ? 'Unloaded!' : 'Unloading — hold still…')
        : 'Hold still inside the glowing bay…';
      this._text(this.el.unloadLabel, label);
    }

    // Minimap (cap to ~30 fps; the map is small).
    this._mapTick++;
    if (this._mapTick % 2 === 0) this.drawMinimap(v);
  }

  drawMinimap(v) {
    const g = this.ctx;
    const W = this.el.canvas.width, H = this.el.canvas.height;
    const { X, Y } = this.map;
    g.clearRect(0, 0, W, H);

    // Pavement cells / blocks for structure.
    for (const c of this.world.cells) {
      const tint = c.id === 'park' ? 'rgba(104, 168, 92, 0.20)'
        : c.id === 'A_n' ? 'rgba(255, 150, 90, 0.08)'
        : c.id === 'clock' ? 'rgba(255, 214, 140, 0.09)'
        : 'rgba(255, 226, 184, 0.055)';
      g.fillStyle = tint;
      const x0 = X(c.x0), y0 = Y(c.z0);
      g.fillRect(x0, y0, (c.x1 - c.x0) * this.map.s, (c.z1 - c.z0) * this.map.s);
    }

    // Roads: casing first, then the warm road fill.
    g.lineCap = 'round'; g.lineJoin = 'round';
    const wOf = (r) => (r.kind === 'avenue' ? 9.5 : r.kind === 'lane' ? 5.2 : r.kind === 'crescent' ? 6.4 : 6.2);
    g.strokeStyle = 'rgba(12, 8, 6, 0.9)';
    for (const r of Object.values(ROADS)) {
      g.lineWidth = wOf(r) + 2.8;
      g.beginPath();
      r.points.forEach(([x, z], i) => (i === 0 ? g.moveTo(X(x), Y(z)) : g.lineTo(X(x), Y(z))));
      g.stroke();
    }
    for (const r of Object.values(ROADS)) {
      g.strokeStyle = r.kind === 'avenue' ? '#f9cf8e' : '#e7d5b6';
      g.lineWidth = wOf(r);
      g.beginPath();
      r.points.forEach(([x, z], i) => (i === 0 ? g.moveTo(X(x), Y(z)) : g.lineTo(X(x), Y(z))));
      g.stroke();
    }
    // Avenue centre line.
    g.strokeStyle = 'rgba(70, 42, 22, 0.55)'; g.lineWidth = 1.1;
    g.setLineDash([7, 6]);
    g.beginPath(); g.moveTo(X(-108), Y(0)); g.lineTo(X(138), Y(0)); g.stroke();
    g.setLineDash([]);

    // Signalised crossing tick at Meridian x Oak.
    g.fillStyle = '#fff3dc';
    g.beginPath(); g.arc(X(0), Y(0), 4.2, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(30, 18, 10, 0.85)'; g.lineWidth = 1.6; g.stroke();

    // Landmark pins (small, unobtrusive).
    const pin = (lm, color) => {
      g.fillStyle = color;
      g.strokeStyle = 'rgba(22, 14, 9, 0.85)'; g.lineWidth = 2;
      g.beginPath(); g.arc(X(lm.x), Y(lm.z), 4, 0, Math.PI * 2); g.fill(); g.stroke();
    };
    pin(LANDMARKS.gas, '#ff8a5c');
    pin(LANDMARKS.clock, '#ffe0a0');

    // Traffic dots.
    if (v.traffic) {
      g.fillStyle = '#fbf3e4';
      g.strokeStyle = 'rgba(20, 13, 9, 0.8)'; g.lineWidth = 1.4;
      for (const c of v.traffic) {
        g.beginPath(); g.arc(X(c.x), Y(c.z), 3.3, 0, Math.PI * 2); g.fill(); g.stroke();
      }
    }

    // Active destination bay: pulsing halo + amber diamond.
    const dest = v.dest;
    if (dest) {
      const bx = X(dest.bay.x), by = Y(dest.bay.z);
      const t = performance.now() * 0.001;
      const pulse = (t * 0.9) % 1;
      g.strokeStyle = `rgba(255, 182, 72, ${0.85 * (1 - pulse)})`;
      g.lineWidth = 2.4;
      g.beginPath(); g.arc(bx, by, 8 + pulse * 16, 0, Math.PI * 2); g.stroke();
      g.save();
      g.translate(bx, by); g.rotate(Math.PI / 4);
      const sz = 7.4 + Math.sin(t * 4.2) * 0.8;
      g.fillStyle = '#ffb648';
      g.strokeStyle = '#2b1709'; g.lineWidth = 2.2;
      g.fillRect(-sz, -sz, sz * 2, sz * 2);
      g.strokeRect(-sz, -sz, sz * 2, sz * 2);
      g.restore();
    }

    // Player arrow.
    const pl = v.player;
    const px = X(pl.pos.x), py = Y(pl.pos.z);
    const glow = g.createRadialGradient(px, py, 1, px, py, 20);
    glow.addColorStop(0, 'rgba(255, 140, 80, 0.5)'); glow.addColorStop(1, 'rgba(255, 140, 80, 0)');
    g.fillStyle = glow;
    g.beginPath(); g.arc(px, py, 20, 0, Math.PI * 2); g.fill();
    g.save();
    g.translate(px, py);
    g.rotate(Math.atan2(Math.sin(pl.yaw), -Math.cos(pl.yaw)));
    g.beginPath();
    g.moveTo(0, -12); g.lineTo(8.4, 8.6); g.lineTo(0, 4.6); g.lineTo(-8.4, 8.6);
    g.closePath();
    g.fillStyle = '#ff7a45';
    g.strokeStyle = '#fff4e2'; g.lineWidth = 2.4; g.lineJoin = 'round';
    g.fill(); g.stroke();
    g.restore();

    // North indicator.
    g.fillStyle = 'rgba(250, 237, 214, 0.72)';
    g.font = '700 20px "Segoe UI", system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('N', W - 24, 26);
    g.beginPath();
    g.moveTo(W - 24, 44); g.lineTo(W - 29, 54); g.lineTo(W - 19, 54); g.closePath();
    g.fill();
  }
}

export { fmtTime, fmtDist };
