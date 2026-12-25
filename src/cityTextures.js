import * as THREE from 'three';

const _cache = new Map();

function canvasTex(key, w, h, draw, opts = {}) {
  if (_cache.has(key)) return _cache.get(key);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = opts.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = opts.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  _cache.set(key, tex);
  return tex;
}

function rng(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function hexToRgb(hex) {
  if (typeof hex === 'number') hex = '#' + hex.toString(16).padStart(6, '0');
  const m = hex.replace('#', '');
  return [parseInt(m.slice(0, 2), 16), parseInt(m.slice(2, 4), 16), parseInt(m.slice(4, 6), 16)];
}
function rgb(a, alpha = 1) { return `rgba(${a[0] | 0},${a[1] | 0},${a[2] | 0},${alpha})`; }
function shade(hex, amt) {
  const c = hexToRgb(hex).map((v) => Math.max(0, Math.min(255, v + amt)));
  return rgb(c);
}
function mix(hexA, hexB, t) {
  const a = hexToRgb(hexA), b = hexToRgb(hexB);
  return rgb(a.map((v, i) => v + (b[i] - v) * t));
}

export function asphaltTexture() {
  return canvasTex('asphalt', 256, 256, (g, w, h) => {
    g.fillStyle = '#4b4d50'; g.fillRect(0, 0, w, h);
    const r = rng(11);
    for (let i = 0; i < 5200; i++) {
      const v = r();
      g.fillStyle = v > 0.55 ? `rgba(255,245,225,${0.025 + r() * 0.05})` : `rgba(10,12,16,${0.04 + r() * 0.09})`;
      const s = 1 + r() * 2.2;
      g.fillRect(r() * w, r() * h, s, s);
    }
    g.strokeStyle = 'rgba(20,22,25,0.18)'; g.lineWidth = 1;
    for (let i = 0; i < 5; i++) {
      g.beginPath();
      let x = r() * w, y = r() * h;
      g.moveTo(x, y);
      for (let k = 0; k < 4; k++) { x += (r() - 0.5) * 40; y += 12 + r() * 24; g.lineTo(x, y); }
      g.stroke();
    }
  }, { repeat: true });
}

export function concreteTexture() {
  return canvasTex('concrete', 256, 256, (g, w, h) => {
    g.fillStyle = '#c8bdae'; g.fillRect(0, 0, w, h);
    const r = rng(29);
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = r() > 0.5 ? `rgba(255,250,240,${0.03 + r() * 0.06})` : `rgba(70,62,55,${0.025 + r() * 0.055})`;
      g.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 3);
    }
    g.strokeStyle = 'rgba(92,82,72,0.34)'; g.lineWidth = 3;
    g.strokeRect(1.5, 1.5, w - 3, h - 3);
    g.strokeStyle = 'rgba(255,250,240,0.18)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(4, 4); g.lineTo(w - 4, 4); g.moveTo(4, 4); g.lineTo(4, h - 4); g.stroke();
  }, { repeat: true });
}

export function grassTexture() {
  return canvasTex('grass', 256, 256, (g, w, h) => {
    g.fillStyle = '#78945f'; g.fillRect(0, 0, w, h);
    const r = rng(53);
    for (let i = 0; i < 3400; i++) {
      const dark = r() > 0.5;
      g.fillStyle = dark ? `rgba(43,74,41,${0.05 + r() * 0.12})` : `rgba(178,190,112,${0.05 + r() * 0.12})`;
      const x = r() * w, y = r() * h;
      g.fillRect(x, y, 1.5, 3 + r() * 5);
    }
    for (let i = 0; i < 80; i++) {
      g.fillStyle = `rgba(245,215,120,${0.05 + r() * 0.1})`;
      g.beginPath(); g.arc(r() * w, r() * h, 1 + r() * 2, 0, 7); g.fill();
    }
  }, { repeat: true });
}

export function paverTexture() {
  return canvasTex('paver', 256, 256, (g, w, h) => {
    g.fillStyle = '#c9a98d'; g.fillRect(0, 0, w, h);
    const r = rng(97);
    const sz = 32;
    for (let y = 0; y < h; y += sz) {
      for (let x = 0; x < w; x += sz) {
        const off = ((y / sz) % 2) * (sz / 2);
        const tone = 0.82 + r() * 0.22;
        g.fillStyle = `rgba(${188 * tone | 0},${158 * tone | 0},${132 * tone | 0},1)`;
        g.fillRect(x + off + 1, y + 1, sz - 2, sz - 2);
        if (off) g.fillRect(x + off - w + 1, y + 1, sz - 2, sz - 2);
      }
    }
    g.strokeStyle = 'rgba(88,70,56,0.28)'; g.lineWidth = 1.5;
    for (let y = 0; y <= h; y += sz) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  }, { repeat: true });
}

export function facadeTexture(opts) {
  const {
    base = '#c7a476', trim = '#eadcc4', windowColor = '#27404c',
    cols = 4, rows = 3, style = 'apartment', awning = '#a44832', seed = 7,
  } = opts;
  const key = `facade:${base}:${trim}:${windowColor}:${cols}:${rows}:${style}:${awning}:${seed}`;
  return canvasTex(key, 256, Math.max(192, rows * 96), (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    const r = rng(seed * 131 + 17);
    // Subtle plaster/brick mottling.
    for (let i = 0; i < 900; i++) {
      g.fillStyle = r() > 0.5 ? 'rgba(255,245,225,0.045)' : 'rgba(40,25,18,0.05)';
      g.fillRect(r() * w, r() * h, 2 + r() * 8, 1 + r() * 4);
    }
    const rowH = h / rows;
    const colW = w / cols;
    if (style === 'deco') {
      g.fillStyle = shade(base, -22);
      for (let c = 0; c <= cols; c++) g.fillRect(c * colW - 2, 0, 4, h);
      g.fillStyle = trim;
      for (let c = 0; c < cols; c++) g.fillRect(c * colW + colW * 0.18, 6, colW * 0.64, 4);
    }
    // Top cornice.
    g.fillStyle = trim; g.fillRect(0, 0, w, 10);
    g.fillStyle = shade(base, -36); g.fillRect(0, 10, w, 4);

    for (let row = 0; row < rows; row++) {
      const y0 = row * rowH;
      const isGround = row === rows - 1;
      // Floor band.
      g.fillStyle = 'rgba(255,240,220,0.18)'; g.fillRect(0, y0 + 12, w, 2);
      g.fillStyle = 'rgba(45,25,20,0.16)'; g.fillRect(0, y0 + rowH - 4, w, 4);

      if (isGround && style === 'shop') {
        // Shopfront glazing, door, striped awning.
        g.fillStyle = shade(base, 30); g.fillRect(0, y0 + 14, w, rowH - 20);
        for (let c = 0; c < cols; c++) {
          const x = c * colW + colW * 0.12, ww = colW * 0.76;
          const yy = y0 + rowH * 0.36, wh = rowH * 0.5;
          g.fillStyle = '#3a2a24'; g.fillRect(x - 3, yy - 3, ww + 6, wh + 6);
          const grd = g.createLinearGradient(x, yy, x + ww, yy + wh);
          grd.addColorStop(0, '#f0c27f'); grd.addColorStop(0.45, '#56707a'); grd.addColorStop(1, '#20343d');
          g.fillStyle = grd; g.fillRect(x, yy, ww, wh);
          if (c === 0) {
            g.fillStyle = '#392821'; g.fillRect(x + ww * 0.34, yy + 2, ww * 0.3, wh - 2);
            g.fillStyle = '#d9b56f'; g.fillRect(x + ww * 0.6, yy + wh * 0.52, 4, 8);
          }
          g.fillStyle = 'rgba(30,45,50,0.8)'; g.fillRect(x, yy, 3, wh); g.fillRect(x + ww / 2 - 1, yy, 2, wh);
        }
        // Awning band.
        const steps = cols * 2;
        for (let s = 0; s < steps; s++) {
          g.fillStyle = s % 2 ? awning : trim;
          g.fillRect((s * w) / steps, y0 + rowH * 0.12, w / steps + 1, rowH * 0.25);
        }
        g.fillStyle = shade(awning, -40); g.fillRect(0, y0 + rowH * 0.12 + rowH * 0.25, w, 4);
        continue;
      }

      if (style === 'brick' || style === 'shop') {
        g.strokeStyle = 'rgba(40,20,15,0.10)'; g.lineWidth = 1;
        for (let y = y0 + 16; y < y0 + rowH; y += 9) {
          g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
        }
      }
      for (let c = 0; c < cols; c++) {
        const cw = colW;
        const ww = cw * (style === 'deco' ? 0.42 : 0.5);
        const wh = rowH * (style === 'house' ? 0.42 : 0.46);
        const x = c * cw + (cw - ww) / 2;
        const y = y0 + rowH * (isGround ? 0.3 : 0.24);
        if (isGround && style === 'house' && c === Math.floor(cols / 2)) {
          // Front door.
          const dw = cw * 0.38, dx = c * cw + (cw - dw) / 2;
          g.fillStyle = trim; g.fillRect(dx - 4, y - 4, dw + 8, wh + 18);
          g.fillStyle = shade(awning, -10); g.fillRect(dx, y, dw, wh + 14);
          g.fillStyle = '#e8c77a'; g.beginPath(); g.arc(dx + dw * 0.75, y + wh * 0.55, 3, 0, 7); g.fill();
          g.fillStyle = 'rgba(40,25,20,0.3)'; g.fillRect(dx - cw * 0.09, y + wh + 12, dw + cw * 0.18, 5);
          continue;
        }
        // Frame and sill.
        g.fillStyle = trim; g.fillRect(x - 4, y - 4, ww + 8, wh + 8);
        const gx = g.createLinearGradient(x, y, x + ww, y + wh);
        const lit = r() < 0.22;
        if (lit) { gx.addColorStop(0, '#ffdf9a'); gx.addColorStop(1, '#d9944f'); }
        else { gx.addColorStop(0, mix(windowColor, '#9fc2cc', 0.45)); gx.addColorStop(0.55, windowColor); gx.addColorStop(1, shade(windowColor, -18)); }
        g.fillStyle = gx; g.fillRect(x, y, ww, wh);
        g.fillStyle = trim; g.fillRect(x + ww / 2 - 1.5, y, 3, wh); g.fillRect(x, y + wh * 0.48 - 1.5, ww, 3);
        g.fillStyle = shade(base, -42); g.fillRect(x - 6, y + wh + 4, ww + 12, 4);
        if (style === 'apartment' && !isGround) {
          // Juliet balcony.
          g.fillStyle = 'rgba(30,28,28,0.65)'; g.fillRect(x - 5, y + wh - 4, ww + 10, 3);
          for (let b = 0; b <= 6; b++) g.fillRect(x - 4 + (ww + 8) * (b / 6), y + wh - 14, 2, 13);
        }
      }
    }
    // Base plinth.
    g.fillStyle = shade(base, -35); g.fillRect(0, h - 9, w, 9);
  });
}

export function towerTexture() {
  return canvasTex('tower', 256, 512, (g, w, h) => {
    g.fillStyle = '#a6563f'; g.fillRect(0, 0, w, h);
    const r = rng(303);
    for (let y = 0; y < h; y += 12) {
      for (let x = (Math.floor(y / 12) % 2) * 16; x < w; x += 32) {
        g.fillStyle = `rgba(${120 + r() * 30 | 0},${60 + r() * 20 | 0},${42 + r() * 16 | 0},0.22)`;
        g.fillRect(x + 1, y + 1, 30, 10);
      }
    }
    // Stone string courses.
    for (const y of [20, 145, 340, 488]) {
      g.fillStyle = '#e6d3b5'; g.fillRect(0, y, w, 14);
      g.fillStyle = 'rgba(70,40,28,0.3)'; g.fillRect(0, y + 14, w, 4);
    }
    // Tall arched windows on two levels.
    for (const [cx, cy, ww, wh] of [[70, 190, 34, 92], [186, 190, 34, 92], [128, 52, 42, 70], [70, 382, 34, 74], [186, 382, 34, 74]]) {
      g.fillStyle = '#ead9bd';
      g.fillRect(cx - 3, cy - 3, ww + 6, wh + 6);
      g.beginPath(); g.arc(cx + ww / 2, cy + 6, ww / 2 + 3, Math.PI, 0); g.fill();
      g.fillStyle = '#263b45';
      g.fillRect(cx, cy + 6, ww, wh - 6);
      g.beginPath(); g.arc(cx + ww / 2, cy + 6, ww / 2, Math.PI, 0); g.fill();
      g.fillStyle = 'rgba(160,205,215,0.32)'; g.fillRect(cx + 3, cy + 12, ww * 0.3, wh - 20);
      g.fillStyle = '#ead9bd'; g.fillRect(cx + ww / 2 - 2, cy, 4, wh);
    }
    // Quoins.
    g.fillStyle = '#dcc7a8';
    for (let y = 0; y < h; y += 44) { g.fillRect(0, y, 20, 24); g.fillRect(w - 20, y + 22, 20, 24); }
  });
}

export function clockFaceTexture() {
  return canvasTex('clockface', 256, 256, (g, w, h) => {
    const cx = 128, cy = 128, R = 120;
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#3d2e28'; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill();
    g.fillStyle = '#f6e8c9'; g.beginPath(); g.arc(cx, cy, R - 10, 0, 7); g.fill();
    g.strokeStyle = '#4a372c';
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      const major = i % 5 === 0;
      g.lineWidth = major ? 5 : 2;
      g.beginPath();
      g.moveTo(cx + Math.sin(a) * (R - (major ? 30 : 22)), cy - Math.cos(a) * (R - (major ? 30 : 22)));
      g.lineTo(cx + Math.sin(a) * (R - 15), cy - Math.cos(a) * (R - 15));
      g.stroke();
    }
    g.fillStyle = '#3d2e28'; g.font = 'bold 30px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const [n, a] of [[12, 0], [3, Math.PI / 2], [6, Math.PI], [9, -Math.PI / 2]]) {
      g.fillText(String(n), cx + Math.sin(a) * (R - 44), cy - Math.cos(a) * (R - 44) + 2);
    }
    // 5:40 in the afternoon.
    const hourA = ((5 + 40 / 60) / 12) * Math.PI * 2;
    const minA = (40 / 60) * Math.PI * 2;
    g.lineCap = 'round'; g.strokeStyle = '#2a2320';
    g.lineWidth = 11; g.beginPath(); g.moveTo(cx, cy);
    g.lineTo(cx + Math.sin(hourA) * 58, cy - Math.cos(hourA) * 58); g.stroke();
    g.lineWidth = 7; g.beginPath(); g.moveTo(cx, cy);
    g.lineTo(cx + Math.sin(minA) * 86, cy - Math.cos(minA) * 86); g.stroke();
    g.fillStyle = '#b64a32'; g.beginPath(); g.arc(cx, cy, 9, 0, 7); g.fill();
    g.strokeStyle = 'rgba(94,62,44,0.25)'; g.lineWidth = 2; g.beginPath(); g.arc(cx + 4, cy + 3, 26, 0.4, 2.1); g.stroke();
  });
}

export function bayHaloTexture() {
  return canvasTex('bayHalo', 256, 448, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    // soft inner fill
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, 'rgba(255,190,85,0.05)');
    grd.addColorStop(0.55, 'rgba(255,190,85,0.25)');
    grd.addColorStop(1, 'rgba(255,205,110,0.12)');
    g.fillStyle = grd;
    roundRect(g, 12, 12, w - 24, h - 24, 26); g.fill();
    // glowing double outline
    g.shadowColor = 'rgba(255,176,64,0.95)'; g.shadowBlur = 18;
    g.strokeStyle = '#ffd07a'; g.lineWidth = 9;
    roundRect(g, 13, 13, w - 26, h - 26, 24); g.stroke();
    g.shadowBlur = 0;
    g.strokeStyle = 'rgba(255,250,225,0.85)'; g.lineWidth = 2.5;
    roundRect(g, 24, 24, w - 48, h - 48, 16); g.stroke();
    // corner brackets
    g.strokeStyle = '#fff4d6'; g.lineWidth = 7; g.lineCap = 'round';
    const B = 42;
    for (const [x, y, sx, sy] of [[28, 34, 1, 1], [w - 28, 34, -1, 1], [28, h - 34, 1, -1], [w - 28, h - 34, -1, -1]]) {
      g.beginPath(); g.moveTo(x + sx * B, y); g.lineTo(x, y); g.lineTo(x, y + sy * B); g.stroke();
    }
    // chevrons pointing toward the back of the bay
    g.strokeStyle = 'rgba(255,225,160,0.88)'; g.lineWidth = 12; g.lineJoin = 'round';
    for (let i = 0; i < 3; i++) {
      const y = 168 + i * 58;
      g.beginPath(); g.moveTo(78, y); g.lineTo(128, y + 34); g.lineTo(178, y); g.stroke();
    }
    g.fillStyle = '#fff1cf'; g.font = 'bold 30px Trebuchet MS, sans-serif'; g.textAlign = 'center';
    g.fillText('DELIVERY', 128, 72);
  });
  function roundRect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r); g.closePath();
  }
}

export function signTexture(text, opts = {}) {
  const { bg = '#7d3b2c', fg = '#f8ead0', sub = '', border = '', seed = 1, w = 512, h = 128 } = opts;
  return canvasTex(`sign:${text}:${bg}:${fg}:${sub}:${w}:${h}:${seed}`, w, h, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    const r = rng(seed * 73 + 5);
    for (let i = 0; i < 80; i++) {
      g.fillStyle = r() > 0.5 ? 'rgba(255,245,225,0.04)' : 'rgba(20,15,12,0.06)';
      g.fillRect(r() * w, r() * h, 4 + r() * 28, 1 + r() * 3);
    }
    if (border) { g.strokeStyle = border; g.lineWidth = 7; g.strokeRect(7, 7, w - 14, h - 14); }
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    const size = sub ? h * 0.42 : h * 0.5;
    g.font = `bold ${size}px Georgia, 'Times New Roman', serif`;
    g.fillText(text, w / 2, sub ? h * 0.4 : h * 0.53);
    if (sub) {
      g.font = `600 ${h * 0.17}px 'Trebuchet MS', sans-serif`;
      g.globalAlpha = 0.92;
      g.fillText(sub, w / 2, h * 0.77);
      g.globalAlpha = 1;
    }
  });
}

export function priceSignTexture() {
  return canvasTex('priceSign', 256, 512, (g, w, h) => {
    g.fillStyle = '#f7ecd6'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#d44d2b'; g.fillRect(0, 0, w, 162);
    g.fillStyle = '#fff3d9'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold 92px Georgia, serif'; g.fillText('SOL', w / 2, 70);
    g.font = 'bold 27px Trebuchet MS, sans-serif'; g.fillText('FUEL · COFFEE · ICE', w / 2, 132);
    g.fillStyle = '#2f3333';
    g.font = 'bold 30px Trebuchet MS, sans-serif';
    g.textAlign = 'left';
    g.fillText('REGULAR', 26, 212); g.fillText('PREMIUM', 26, 292); g.fillText('DIESEL', 26, 372);
    g.fillStyle = '#cf4426'; g.textAlign = 'right'; g.font = 'bold 58px Trebuchet MS, sans-serif';
    g.fillText('1.89', 230, 212); g.fillText('2.29', 230, 292); g.fillText('2.09', 230, 372);
    g.fillStyle = '#d44d2b'; g.fillRect(0, 432, w, 80);
    g.fillStyle = '#fff3d9'; g.textAlign = 'center'; g.font = 'bold 28px Trebuchet MS, sans-serif';
    g.fillText('OPEN LATE · AIR · WASH', w / 2, 472);
  });
}

export function stallNumberTexture(label) {
  return canvasTex(`stall:${label}`, 128, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(245,236,216,0.85)'; g.font = 'bold 40px Trebuchet MS, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, w / 2, h / 2 + 2);
  });
}

export function makePaverMaterial(tint = 0xffffff) {
  const t = paverTexture().clone();
  t.needsUpdate = true;
  return new THREE.MeshStandardMaterial({ map: t, color: tint, roughness: 0.92 });
}

// reset cache between hot reloads / tests if needed
export function _clearTextureCache() { _cache.clear(); }
