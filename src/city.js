import * as THREE from 'three';
import {
  ROADS, JUNCTIONS, DESTINATIONS, SIGNAL_CYCLE, LANDMARKS, WORLD_BOUNDS,
} from './cityData.js';
import { NET, roadPointAt } from './roadGeometry.js';
import {
  asphaltTexture, concreteTexture, grassTexture, facadeTexture, signTexture,
  bayHaloTexture, clockFaceTexture, stallNumberTexture, priceSignTexture,
} from './cityTextures.js';
import { buildGasStation, buildClockSquare, buildPark } from './landmarks.js';
import { createCarModel } from './carModel.js';

const Y = 0.14;                       // sidewalk / block slab top
const ROAD_Y = 0.022;                 // lowest road ribbon
const ROAD_STEP = 0.002;              // vertical separation between overlapping ribbons
const DISC_Y = ROAD_Y + 0.026;        // junction discs cap the ribbons (0.048)
const MARK_Y = ROAD_Y + 0.040;        // centre of road paint boxes (0.062)
const ROAD_GROUND = 0.044;            // wheel-contact reference on asphalt
const LOT_TOP = 0.158;
const PLAY = { x0: -115.2, x1: 146.2, z0: -80.4, z1: 80.4 };

// Raised pavement cells (road edge to road edge). Their outer 2.8 m form the
// sidewalks; lots, landmarks and buildings sit inside the content rectangles.
const CELLS = [
  { id: 'A_n', x0: -103.7, x1: -62.3, z0: -67.7, z1: -6.5 },
  { id: 'B_n', x0: -53.7, x1: -4.3, z0: -67.7, z1: -39.9 },
  { id: 'clock', x0: -53.7, x1: -4.3, z0: -32.1, z1: -6.5 },
  { id: 'C_n1', x0: 4.3, x1: 53.7, z0: -67.7, z1: -39.9 },
  { id: 'C_n2', x0: 4.3, x1: 53.7, z0: -32.1, z1: -6.5 },
  { id: 'A_s1', x0: -103.7, x1: -62.3, z0: 6.5, z1: 32.0 },
  { id: 'A_s2', x0: -103.7, x1: -62.3, z0: 40.0, z1: 67.7 },
  { id: 'market', x0: -53.7, x1: -4.3, z0: 6.5, z1: 32.0 },
  { id: 'B_s', x0: -53.7, x1: -4.3, z0: 40.0, z1: 67.7 },
  { id: 'park', x0: 4.3, x1: 53.7, z0: 6.5, z1: 67.7 },
  { id: 'D_n', x0: 62.3, x1: 113.8, z0: -64.9, z1: -6.5 },
  { id: 'D_n2', x0: 62.3, x1: 105.5, z0: -67.7, z1: -64.9 },
  { id: 'D_s', x0: 62.3, x1: 113.8, z0: 6.5, z1: 64.9 },
  { id: 'D_s2', x0: 62.3, x1: 105.5, z0: 64.9, z1: 67.7 },
];

// ---------------------------------------------------------------------------
// Small geometry helpers
// ---------------------------------------------------------------------------
function box(parent, mat, w, h, d, x, y, z, opts = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  if (opts.rx) m.rotation.x = opts.rx;
  if (opts.ry) m.rotation.y = opts.ry;
  if (opts.rz) m.rotation.z = opts.rz;
  m.castShadow = opts.cast !== undefined ? opts.cast : false;
  m.receiveShadow = opts.receive !== undefined ? opts.receive : true;
  parent.add(m);
  return m;
}

function cyl(parent, mat, rTop, rBottom, h, seg, x, y, z, opts = {}) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, seg), mat);
  m.position.set(x, y, z);
  if (opts.rx) m.rotation.x = opts.rx;
  if (opts.ry) m.rotation.y = opts.ry;
  if (opts.rz) m.rotation.z = opts.rz;
  m.castShadow = opts.cast !== undefined ? opts.cast : false;
  m.receiveShadow = opts.receive !== undefined ? opts.receive : true;
  parent.add(m);
  return m;
}

function std(color, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });
}

function rep(tex, rx, ry, extra = {}) {
  const t = tex.clone(); t.needsUpdate = true; t.repeat.set(rx, ry);
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.94, ...extra });
}

function ribbonGeometry(road, y) {
  const pts = road.dense;
  const pos = [], uv = [], idx = [];
  const hw = road.width / 2;
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1];
    const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    if (i > 0) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    const nx = -tz, nz = tx;
    const p = pts[i];
    pos.push(p[0] + nx * hw, y, p[1] + nz * hw, p[0] - nx * hw, y, p[1] - nz * hw);
    uv.push(0, s / 7, 1, s / 7);
    if (i < pts.length - 1) {
      const k = i * 2;
      idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function gableGeometry(w, d, rise) {
  const hw = w / 2, hd = d / 2;
  const A = [-hw, 0, -hd], B = [hw, 0, -hd], C = [hw, 0, hd], D = [-hw, 0, hd];
  const R1 = [-hw, rise, 0], R2 = [hw, rise, 0];
  const tris = [
    D, C, R2, D, R2, R1,          // south slope
    B, A, R1, B, R1, R2,          // north slope
    A, D, R1,                     // west gable
    C, B, R2,                     // east gable
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3));
  geo.computeVertexNormals();
  return geo;
}

// ---------------------------------------------------------------------------
// Simplified parked car (few draw calls, static).
// ---------------------------------------------------------------------------
function makeSimpleParkedCar(color, style, plateText) {
  const g = new THREE.Group();
  const bodyMat = std(color, { roughness: 0.48, metalness: 0.25 });
  const glassMat = std(0x1a2c34, { roughness: 0.15, metalness: 0.65 });
  const darkMat = std(0x1c1e22, { roughness: 0.8 });
  const tireMat = std(0x151518, { roughness: 0.95 });
  const rimMat = std(0xa9a69c, { roughness: 0.4, metalness: 0.6 });
  const tailMat = std(0x8b1016, { emissive: 0xff1524, emissiveIntensity: 0.35 });
  const headMat = std(0xfff0cc, { emissive: 0xffe4a6, emissiveIntensity: 0.8 });
  const van = style === 'van', hatch = style === 'hatch';
  const bodyH = van ? 0.82 : 0.56;
  const bodyY = van ? 0.72 : 0.6;
  box(g, bodyMat, 1.8, bodyH, van ? 4.45 : 4.2, 0, bodyY, 0, { cast: true });
  if (van) {
    box(g, bodyMat, 1.74, 0.9, 3.4, 0, 1.53, -0.35, { cast: true });
    box(g, glassMat, 1.76, 0.52, 2.6, 0, 1.58, -0.55, { cast: false });
    box(g, bodyMat, 1.66, 0.08, 3.0, 0, 1.99, -0.45, { cast: true });
    box(g, bodyMat, 0.08, 0.56, 0.14, 0.84, 1.58, 0.25, { cast: false });
    box(g, bodyMat, 0.08, 0.56, 0.14, -0.84, 1.58, 0.25, { cast: false });
  } else {
    const cabL = hatch ? 2.25 : 2.0;
    const cabZ = hatch ? -0.42 : -0.3;
    box(g, glassMat, 1.54, 0.52, cabL, 0, 1.13, cabZ, { cast: true });
    box(g, bodyMat, 1.5, 0.08, hatch ? 1.55 : 1.28, 0, 1.42, cabZ - 0.05, { cast: true });
    box(g, bodyMat, 0.09, 0.56, 0.16, 0.77, 1.13, cabZ + 0.1, { cast: false });
    box(g, bodyMat, 0.09, 0.56, 0.16, -0.77, 1.13, cabZ + 0.1, { cast: false });
  }
  // Wheels (simple two-piece, no spin needed).
  for (const sx of [-1, 1]) {
    for (const sz of [1.34, -1.34]) {
      cyl(g, tireMat, 0.35, 0.35, 0.25, 12, sx * 0.86, 0.35, sz, { rz: Math.PI / 2, cast: true });
      cyl(g, rimMat, 0.19, 0.19, 0.27, 10, sx * 0.86, 0.35, sz, { rz: Math.PI / 2, cast: false });
    }
    box(g, headMat, 0.36, 0.16, 0.05, sx * 0.58, 0.66, 2.115, { cast: false });
    box(g, tailMat, 0.34, 0.15, 0.05, sx * 0.58, 0.68, -(van ? 2.235 : 2.11), { cast: false });
  }
  box(g, darkMat, 1.72, 0.14, 0.16, 0, 0.34, 2.13, { cast: false });
  box(g, darkMat, 1.72, 0.14, 0.16, 0, 0.34, van ? -2.24 : -2.12, { cast: false });
  if (plateText) {
    const p = box(g, std(0xf2e4c8), 0.44, 0.14, 0.03, 0, 0.56, van ? -2.335 : -2.16, { cast: false });
    p.receiveShadow = false;
  }
  return g;
}

// ===========================================================================
// Main city builder
// ===========================================================================
export function buildCity(scene) {
  const colliders = [];
  const treeList = [];
  const parkedCars = [];
  const lotRects = [];
  const obj = {};

  const ctx = {
    scene, colliders, trees: treeList, parkedCars,
    collider(c) {
      c.boundR = c.type === 'circle' ? c.r : Math.hypot(c.hx, c.hz);
      if (c.yaw === undefined) c.yaw = 0;
      colliders.push(c);
      return c;
    },
    box: (parent, mat, w, h, d, x, y, z, opts) => box(parent, mat, w, h, d, x, y, z, opts),
    cyl: (parent, mat, rT, rB, h, seg, x, y, z, opts) => cyl(parent, mat, rT, rB, h, seg, x, y, z, opts),
    mats: {
      cream: std(0xf2e3c7, { roughness: 0.8 }),
      stone: std(0xd6c7b1, { roughness: 0.9 }),
      coral: std(0xd55330, { roughness: 0.65 }),
      copper: std(0x4f938a, { roughness: 0.5, metalness: 0.28, flatShading: true }),
      gold: std(0xe4b74d, { roughness: 0.3, metalness: 0.7 }),
      bronze: std(0x6e553a, { roughness: 0.5, metalness: 0.5 }),
      dark: std(0x292b30, { roughness: 0.7 }),
      metal: std(0x8a8f92, { roughness: 0.45, metalness: 0.55 }),
      wood: std(0x8c5c38, { roughness: 0.82 }),
      hedge: std(0x3f6a3f, { roughness: 0.95 }),
      hedgeLight: std(0x5e894a, { roughness: 0.95 }),
      yellow: std(0xe6b23a, { roughness: 0.65 }),
      gravel: std(0xd3bd98, { roughness: 0.98 }),
      water: std(0x3f95b0, { roughness: 0.18, metalness: 0.2, emissive: 0x0d3644, emissiveIntensity: 0.35 }),
      waterJet: std(0xd1eff5, { roughness: 0.2, emissive: 0x9bd8e6, emissiveIntensity: 0.5, transparent: true, opacity: 0.85 }),
      warmLight: std(0xffe9bd, { emissive: 0xffd58c, emissiveIntensity: 1.5 }),
      pumpBody: std(0xefe3cf, { roughness: 0.55 }),
      screen: std(0x13262b, { roughness: 0.3, emissive: 0x214650, emissiveIntensity: 0.5 }),
      concrete: std(0xb9b0a2, { roughness: 0.95 }),
    },
  };
  // Concrete texture on landmark material.
  ctx.mats.concrete.map = concreteTexture();

  // -------------------------------------------------------------------------
  // Sky, fog, lights and far backdrop
  // -------------------------------------------------------------------------
  scene.fog = new THREE.Fog(0xf1bd91, 105, 285);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x3f73ae) },
      midColor: { value: new THREE.Color(0xe7a983) },
      horizonColor: { value: new THREE.Color(0xffd7a3) },
      sunDir: { value: new THREE.Vector3(-0.55, 0.22, 0.36).normalize() },
      sunColor: { value: new THREE.Color(0xffe0a8) },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec3 vDir;
      uniform vec3 topColor; uniform vec3 midColor; uniform vec3 horizonColor;
      uniform vec3 sunDir; uniform vec3 sunColor;
      void main() {
        float h = clamp(vDir.y, -0.05, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.18, h));
        col = mix(col, topColor, smoothstep(0.10, 0.72, h));
        float sd = max(dot(normalize(vDir), normalize(sunDir)), 0.0);
        col += sunColor * (pow(sd, 180.0) * 0.85 + pow(sd, 9.0) * 0.25);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(420, 28, 16), skyMat);
  scene.add(sky);

  const hemi = new THREE.HemisphereLight(0xc4d8f2, 0x7c6047, 1.38);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffd0a0, 3.05);
  sun.position.set(-88, 62, 48);
  sun.target.position.set(8, 0, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -138; sun.shadow.camera.right = 138;
  sun.shadow.camera.top = 98; sun.shadow.camera.bottom = -98;
  sun.shadow.camera.near = 10; sun.shadow.camera.far = 280;
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.045;
  scene.add(sun, sun.target);
  const fill = new THREE.DirectionalLight(0x9bb9e6, 0.38);
  fill.position.set(70, 35, -60);
  scene.add(fill);

  // Base meadow.
  const groundTex = grassTexture().clone(); groundTex.needsUpdate = true; groundTex.repeat.set(110, 110);
  const baseGround = new THREE.Mesh(
    new THREE.PlaneGeometry(900, 900),
    new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1.0, color: 0xd9d3bd }),
  );
  baseGround.rotation.x = -Math.PI / 2;
  baseGround.position.y = -0.02;
  baseGround.receiveShadow = true;
  scene.add(baseGround);

  // Soft distant hills blending into the haze.
  const hillMats = [std(0x8f927e, { roughness: 1 }), std(0x9c8c7b, { roughness: 1 }), std(0x7f8f86, { roughness: 1 })];
  const hills = [
    [-240, 155, 160, 38], [-85, 275, 200, 44], [140, 300, 230, 50], [325, 195, 190, 40],
    [355, -40, 170, 34], [225, -235, 190, 44], [-30, -310, 235, 52], [-255, -180, 195, 42], [-335, 20, 175, 38],
  ];
  hills.forEach(([hx, hz, r, h], i) => {
    const hill = new THREE.Mesh(new THREE.ConeGeometry(r, h, 11, 1), hillMats[i % 3]);
    hill.position.set(hx, h / 2 - 4, hz);
    hill.rotation.y = i * 0.7;
    hill.scale.z = 0.82;
    scene.add(hill);
  });

  // -------------------------------------------------------------------------
  // Roads, junction surfaces, pavement slabs
  // -------------------------------------------------------------------------
  const asphalt = asphaltTexture();
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphalt, roughness: 0.96, color: 0xffffff,
  });
  let roadIdx = 0;
  for (const road of Object.values(NET.roads)) {
    const y = ROAD_Y + roadIdx * ROAD_STEP;
    const mesh = new THREE.Mesh(ribbonGeometry(road, y), roadMat);
    mesh.receiveShadow = true;
    mesh.name = `road_${road.id}`;
    scene.add(mesh);
    roadIdx++;
  }
  // Rounded pavement fillets at every junction.
  const discGeoCache = new Map();
  for (const [jid, j] of Object.entries(JUNCTIONS)) {
    const maxHw = Math.max(...NET.junctions[jid].roads.map((rid) => ROADS[rid].hw));
    const r = Math.round(maxHw * 10) / 10;
    if (!discGeoCache.has(r)) discGeoCache.set(r, new THREE.CircleGeometry(r, 28));
    const disc = new THREE.Mesh(discGeoCache.get(r), roadMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(j.x, DISC_Y, j.z);
    disc.receiveShadow = true;
    scene.add(disc);
  }

  // Raised pavement cells with textured concrete tops.
  const concrete = concreteTexture();
  const curbMat = std(0xb7ad9f, { roughness: 0.92 });
  for (const c of CELLS) {
    const w = c.x1 - c.x0, d = c.z1 - c.z0;
    const topMat = rep(concrete, Math.max(1, Math.round(w / 3.4)), Math.max(1, Math.round(d / 3.4)));
    const topMatSide = curbMat;
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(w, Y, d),
      [topMatSide, topMatSide, topMat, topMatSide, topMatSide, topMatSide],
    );
    slab.position.set((c.x0 + c.x1) / 2, Y / 2, (c.z0 + c.z1) / 2);
    slab.receiveShadow = true; slab.castShadow = false;
    scene.add(slab);
  }

  // Asphalt overlays for parking lots and the petrol forecourt.
  const lotRectsDefs = [
    { x0: -100.2, x1: -66.0, z0: -64.0, z1: -10.4 },
    DESTINATIONS[0].lot,
    DESTINATIONS[1].lot,
    DESTINATIONS[2].lot,
  ];
  for (const r of lotRectsDefs) {
    lotRects.push(r);
    const w = r.x1 - r.x0, d = r.z1 - r.z0;
    const mat = rep(asphalt, Math.max(1, w / 6), Math.max(1, d / 6), { color: 0xd8d4cc });
    box(scene, mat, w, 0.018, d, (r.x0 + r.x1) / 2, Y + 0.009, (r.z0 + r.z1) / 2, { cast: false, receive: true });
  }
  // Short driveway aprons linking the Avenue / Loop sidewalk edge to each lot.
  for (const dest of DESTINATIONS) {
    const e = dest.entrance;
    const horizontal = dest.id === 'market'; // entrance on Avenue side -> apron along z
    const mat = rep(asphalt, 1, 1, { color: 0xcfcbc2 });
    if (horizontal) box(scene, mat, e.w, 0.02, 0.85, e.x, Y + 0.01, 9.86, { cast: false });
    else box(scene, mat, e.w, 0.02, 0.85, e.x, Y + 0.01, e.roadZ < 0 ? -64.68 : 64.68, { cast: false });
  }
  // Forecourt apron on the Avenue side.
  box(scene, rep(asphalt, 1, 1, { color: 0xcfcbc2 }), 8.0, 0.02, 0.9, -89.0, Y + 0.01, -10.0, { cast: false });

  // -------------------------------------------------------------------------
  // Road markings (single instanced mesh per paint colour)
  // -------------------------------------------------------------------------
  const marks = { white: [], yellow: [] };
  const mark = (kind, x, z, w, l, yaw = 0, y = MARK_Y) => marks[kind].push({ x, z, w, l, yaw, y });
  const local2World = (cx, cz, yaw, lx, lz) => ({
    x: cx + lx * Math.cos(yaw) + lz * Math.sin(yaw),
    z: cz - lx * Math.sin(yaw) + lz * Math.cos(yaw),
  });

  const avenueRoad = NET.roads.avenue;
  const aveOrder = ['avWest', 'avMaple', 'avOak', 'avHill', 'avEast'];
  // Double yellow centre line, lane dashes and edge lines on the Avenue.
  for (let i = 0; i < aveOrder.length - 1; i++) {
    const sA = avenueRoad.juncS[aveOrder[i]] + NET.cuts[aveOrder[i]] + 0.45;
    const sB = avenueRoad.juncS[aveOrder[i + 1]] - NET.cuts[aveOrder[i + 1]] - 0.45;
    const xA = roadPointAt(avenueRoad, sA).x, xB = roadPointAt(avenueRoad, sB).x;
    const len = xB - xA, midX = (xA + xB) / 2;
    for (const dz of [-0.17, 0.17]) mark('yellow', midX, dz, 0.13, len, Math.PI / 2);
    for (const dz of [-5.86, 5.86]) mark('white', midX, dz, 0.12, len, Math.PI / 2);
    for (const dz of [-3.2, 3.2]) {
      for (let x = xA + 0.8; x < xB - 2.0; x += 5.0) {
        mark('white', x + 1.2, dz, 0.12, 2.4, Math.PI / 2);
      }
    }
  }
  // Yellow centre dashes on every other street, clipped around junctions.
  for (const road of Object.values(NET.roads)) {
    if (road.id === 'avenue') continue;
    const jS = Object.values(road.juncS).sort((a, b) => a - b);
    const intervals = jS.map((s, i) => {
      const jid = Object.keys(road.juncS).find((k) => road.juncS[k] === s);
      return [Math.max(0, s - NET.cuts[jid] - 0.45), Math.min(road.length, s + NET.cuts[jid] + 0.45)];
    });
    let cursor = 0.8;
    for (const [a, b] of intervals) {
      for (let s = cursor; s + 2.2 <= a - 0.4; s += 4.7) {
        const p = roadPointAt(road, s + 1.1);
        mark('yellow', p.x, p.z, 0.12, 2.2, Math.atan2(p.tx, p.tz));
      }
      cursor = Math.max(cursor, b + 0.5);
    }
    for (let s = cursor; s + 2.2 <= road.length - 0.5; s += 4.7) {
      const p = roadPointAt(road, s + 1.1);
      mark('yellow', p.x, p.z, 0.12, 2.2, Math.atan2(p.tx, p.tz));
    }
  }

  // Crosswalk + stop line helper for an approach to a junction.
  const approach = (jid, roadId, dir, withStop = true, withCrosswalk = true) => {
    const road = NET.roads[roadId];
    const sJ = road.juncS[jid];
    const cut = NET.cuts[jid];
    const jHw = Math.max(...NET.junctions[jid].roads.map((rid) => ROADS[rid].hw));
    if (withCrosswalk) {
      const sC = sJ - dir * (jHw + 1.28);
      const p = roadPointAt(road, sC);
      const fx = p.tx * dir, fz = p.tz * dir;
      const rx = -fz, rz = fx;
      const yaw = Math.atan2(fx, fz);
      const edge = road.width / 2 - 0.62;
      for (let off = -edge; off <= edge + 0.01; off += 1.1) {
        mark('white', p.x + rx * off, p.z + rz * off, 0.56, 2.0, yaw);
      }
    }
    if (withStop) {
      const sL = sJ - dir * (cut + 0.06);
      const p = roadPointAt(road, sL);
      const fx = p.tx * dir, fz = p.tz * dir;
      const rx = -fz, rz = fx;
      const yaw = Math.atan2(fx, fz);
      const laneSpan = road.width / 2 - 0.55;
      const off = (road.width / 2) / 2 + 0.05;
      mark('white', p.x + rx * off, p.z + rz * off, laneSpan, 0.44, yaw);
    }
  };

  // Signalised four-way junction: crosswalks and stop lines on all approaches.
  for (const dir of [1, -1]) {
    approach('avOak', 'avenue', dir);
    approach('avOak', 'oak', dir);
    // Unsignalised Avenue crossings at Maple and Hill.
    approach('avMaple', 'avenue', dir, false, true);
    approach('avMaple', 'maple', dir, true, true);
    approach('avHill', 'avenue', dir, false, true);
    approach('avHill', 'hill', dir, true, true);
    approach('libOak', 'oak', dir, false, true);
    approach('libOak', 'library', dir, true, true);
  }
  // Quiet T-junctions and stop-controlled approaches.
  approach('avWest', 'avenue', -1);
  approach('avEast', 'avenue', 1);
  approach('mktOak', 'market', 1);
  approach('mktWest', 'market', -1);
  approach('libMaple', 'library', -1);
  approach('libHill', 'library', 1);
  approach('nlMaple', 'maple', -1, true, false);
  approach('slMaple', 'maple', 1, true, false);

  // Parking bays: destination outlines, plus ordinary stall lines.
  const addBayOutline = (bay, y = 0.171, kind = 'white') => {
    const c = Math.cos(bay.yaw), s = Math.sin(bay.yaw);
    const W = bay.hx * 2, L = bay.hz * 2;
    const put = (lx, lz, w, l, yw) => {
      mark(kind, bay.x + lx * c + lz * s, bay.z - lx * s + lz * c, w, l, yw, y);
    };
    put(0, bay.hz + 0.1, W + 0.36, 0.16, bay.yaw);
    put(0, -bay.hz - 0.1, W + 0.36, 0.16, bay.yaw);
    put(-bay.hx - 0.1, 0, 0.16, L + 0.14, bay.yaw);
    put(bay.hx + 0.1, 0, 0.16, L + 0.14, bay.yaw);
  };
  for (const d of DESTINATIONS) addBayOutline(d.bay);

  // Corner Market stalls (bay long axis = Z, along the south edge of the lot).
  for (const lx of [-15.2, -21.8, -27.5, -33.3, -39.1]) {
    mark('white', lx, 25.28, 0.13, 6.7, 0, 0.171);
  }
  mark('white', -27.15, 28.68, 24.2, 0.13, Math.PI / 2, 0.171);
  // Crescent Books / Riverside Depot stalls (bay long axis = X, east edge).
  for (const lz of [-46.0, -50.8, -55.0, -59.2]) {
    mark('white', 103.8, lz, 0.13, 6.8, Math.PI / 2, 0.171);
  }
  mark('white', 107.26, -52.6, 0.13, 13.3, 0, 0.171);
  for (const lz of [49.4, 54.2, 58.4, 62.6]) {
    mark('white', 103.8, lz, 0.13, 6.8, Math.PI / 2, 0.171);
  }
  mark('white', 107.26, 56.0, 0.13, 13.3, 0, 0.171);

  function buildMarkInstances(kind, mat) {
    const list = marks[kind];
    const geo = new THREE.BoxGeometry(1, 0.007, 1);
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    const dummy = new THREE.Object3D();
    list.forEach((m, i) => {
      dummy.position.set(m.x, m.y, m.z);
      dummy.rotation.set(0, m.yaw, 0);
      dummy.scale.set(m.w, 1, m.l);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
  }
  const whitePaint = new THREE.MeshStandardMaterial({ color: 0xf0eadc, roughness: 0.78 });
  const yellowPaint = new THREE.MeshStandardMaterial({ color: 0xf0b93f, roughness: 0.8 });
  buildMarkInstances('white', whitePaint);
  buildMarkInstances('yellow', yellowPaint);

  // -------------------------------------------------------------------------
  // Buildings: procedurally textured facades, low-poly roofs and shop signs
  // -------------------------------------------------------------------------
  const BUILDINGS = [
    // North of Library Lane (Maple–Oak and Oak–Hill)
    { x: -40.4, z: -53.6, w: 18.2, d: 14.8, floors: 3, color: '#c26b50', trim: '#eddcc3', roof: 0x5a4640, style: 'apartment', seed: 101, front: 'south' },
    { x: -21.0, z: -53.6, w: 17.6, d: 14.8, floors: 3, color: '#95a888', trim: '#efe3cb', roof: 0x4d5748, style: 'apartment', seed: 102, front: 'south' },
    { x: 17.8, z: -53.6, w: 18.6, d: 14.8, floors: 3, color: '#7592a1', trim: '#eee1cb', roof: 0x3f4b54, style: 'apartment', seed: 103, front: 'south' },
    { x: 39.3, z: -53.6, w: 20.0, d: 14.8, floors: 3, color: '#c68f86', trim: '#f3e2cb', roof: 0x5b4644, style: 'apartment', seed: 104, front: 'south' },
    // Shops facing Meridian Avenue from the north
    { x: 18.5, z: -19.6, w: 20.2, d: 17.2, floors: 3, color: '#b56b4d', trim: '#ead9bd', roof: 0x493b36, style: 'shop', awn: 0xa44630, seed: 105, front: 'south',
      sign: { text: 'ALDER BOOKS', sub: 'BOOKS · MAPS · COFFEE', bg: '#2f4b4c', fg: '#f6e5c4', border: '#d9b775' } },
    { x: 39.8, z: -19.7, w: 19.2, d: 17.0, floors: 4, color: '#cf9f5d', trim: '#f3e4c9', roof: 0x51453b, style: 'shop', awn: 0x3d7672, seed: 106, front: 'south',
      sign: { text: 'SUNSET BAKERY', sub: 'FRESH DAILY SINCE 1962', bg: '#7d3b2c', fg: '#fbeed6' } },
    // Market Row north side (west of Maple)
    { x: -91.5, z: 19.5, w: 16.2, d: 17.0, floors: 4, color: '#a95f48', trim: '#ecd8bd', roof: 0x473b36, style: 'shop', awn: 0xd19a3e, seed: 107, front: 'north',
      sign: { text: 'HARBOR GROCER', sub: 'MARKET STREET', bg: '#31423a', fg: '#f6e6c8' } },
    { x: -74.1, z: 19.5, w: 15.4, d: 17.0, floors: 3, color: '#5d8a8b', trim: '#ebdcc4', roof: 0x37484a, style: 'shop', awn: 0xc85c3c, seed: 108, front: 'north',
      sign: { text: 'TIDE & THREAD', sub: 'HOMEWARES', bg: '#273f48', fg: '#f6e6c8' } },
    // South-west residential pair
    { x: -90.0, z: 53.5, w: 19.0, d: 18.0, floors: 2, color: '#d8c09a', trim: '#f6ebd8', roof: 0x8f5a45, style: 'house', awn: 0x8a4a33, seed: 109, roofType: 'gable', rise: 3.4, front: 'south' },
    { x: -72.5, z: 53.5, w: 12.6, d: 19.0, floors: 3, color: '#c67b62', trim: '#f0dfc8', roof: 0x55423c, style: 'apartment', seed: 110, front: 'south' },
    // Corner Market building (faces the Avenue and its own parking lot)
    { x: -46.75, z: 19.9, w: 7.1, d: 17.0, floors: 2, color: '#ecd7af', trim: '#fcf1dd', roof: 0x7a4534, style: 'shop', awn: 0xc8462d, seed: 111, front: 'north',
      sign: { text: 'CORNER MARKET', sub: 'FINE FOODS & FLOWERS', bg: '#8a3328', fg: '#fbeed6', border: '#efcf93', w: 768, h: 144, hWorld: 0.82 },
      sign2: { text: 'CORNER MARKET', sub: 'FINE FOODS & FLOWERS', bg: '#8a3328', fg: '#fbeed6', border: '#efcf93', w: 768, h: 144, hWorld: 0.82, face: 'east' } },
    // South of Market Street
    { x: -39.6, z: 53.5, w: 19.4, d: 18.0, floors: 2, color: '#9bae8a', trim: '#f0e4d0', roof: 0x7b4c3a, style: 'house', awn: 0x6d4735, seed: 112, roofType: 'gable', rise: 3.2, front: 'north' },
    { x: -18.8, z: 53.5, w: 18.2, d: 18.0, floors: 3, color: '#d3a097', trim: '#f4e4cf', roof: 0x5b4744, style: 'apartment', seed: 113, front: 'north' },
    // East Crescent north block (Crescent Books faces its car park)
    { x: 77.5, z: -25.65, w: 19.0, d: 26.3, floors: 4, color: '#4f8088', trim: '#ecdcc1', roof: 0x34484e, style: 'shop', awn: 0xd9a441, seed: 114, front: 'north',
      sign: { text: 'CRESCENT BOOKS', sub: 'STORIES BY THE BAY', bg: '#213e45', fg: '#f6e6c8', border: '#d8b273' } },
    { x: 99.4, z: -26.4, w: 20.4, d: 24.8, floors: 3, color: '#c97b5e', trim: '#f2e1c8', roof: 0x54423d, style: 'deco', seed: 115, front: 'north',
      sign: { text: 'BAYFRONT STUDIO', sub: 'PRINT · DESIGN · GALLERY', bg: '#3d4f57', fg: '#f6e6c8' } },
    // South-east block (Riverside Depot faces its lot)
    { x: 77.5, z: 25.8, w: 19.0, d: 26.4, floors: 4, color: '#5f7e92', trim: '#eedec5', roof: 0x394650, style: 'shop', awn: 0xd9a441, seed: 116, front: 'south',
      sign: { text: 'RIVERSIDE DEPOT', sub: 'FREIGHT · STORAGE · SUPPLY', bg: '#7a3a2d', fg: '#f9ead2', border: '#e7c58c' } },
    { x: 99.4, z: 26.5, w: 20.4, d: 25.0, floors: 3, color: '#ba6c50', trim: '#f0dfc7', roof: 0x4d3f3a, style: 'deco', seed: 117, front: 'south',
      sign: { text: 'EAST GATE HALL', sub: 'MARKET & WORKSHOPS', bg: '#3d4f57', fg: '#f6e6c8' } },
  ];

  const awnCream = std(0xf4e7ce, { roughness: 0.82 });

  function addFacadeSign(b, sign, faceOverride) {
    const face = faceOverride || sign.face || b.front || 'south';
    const along = (face === 'north' || face === 'south') ? b.w : b.d;
    const sw = Math.min(sign.wWorld || 11.5, along - 1.15);
    const sh = sign.hWorld || 0.82;
    const y = sign.yWorld || (Y + 3.52);
    const mat = new THREE.MeshStandardMaterial({
      map: signTexture(sign.text, { bg: sign.bg, fg: sign.fg, sub: sign.sub || '', border: sign.border || '', w: sign.w || 768, h: sign.h || 160 }),
      roughness: 0.7,
    });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), mat);
    let px, pz, ry, nx, nz;
    if (face === 'south') { px = b.x; pz = b.z + b.d / 2 + 0.075; ry = 0; nx = 0; nz = 1; }
    else if (face === 'north') { px = b.x; pz = b.z - b.d / 2 - 0.075; ry = Math.PI; nx = 0; nz = -1; }
    else if (face === 'east') { px = b.x + b.w / 2 + 0.075; pz = b.z; ry = Math.PI / 2; nx = 1; nz = 0; }
    else { px = b.x - b.w / 2 - 0.075; pz = b.z; ry = -Math.PI / 2; nx = -1; nz = 0; }
    plane.position.set(px, y, pz); plane.rotation.y = ry;
    scene.add(plane);
    // Backing board.
    const bw = (face === 'east' || face === 'west') ? 0.09 : sw + 0.22;
    const bd = (face === 'east' || face === 'west') ? sw + 0.22 : 0.09;
    box(scene, ctx.mats.dark, bw, sh + 0.16, bd, px - nx * 0.05, y, pz - nz * 0.05, { cast: true });
  }

  function addAwning(b) {
    if (!b.awn) return;
    const face = b.front || 'south';
    const along = (face === 'north' || face === 'south') ? b.w : b.d;
    const aw = Math.min(along - 1.15, 16.5);
    const segs = Math.max(4, Math.round(aw / 1.05));
    const seg = aw / segs;
    const proj = 1.05;
    const cA = std(b.awn, { roughness: 0.82 }), cB = awnCream;
    for (let i = 0; i < segs; i++) {
      const t = -aw / 2 + (i + 0.5) * seg;
      const mat = i % 2 === 0 ? cA : cB;
      if (face === 'south') box(scene, mat, seg + 0.012, 0.11, proj, b.x + t, Y + 3.02, b.z + b.d / 2 + proj * 0.44, { rx: 0.24, cast: true });
      else if (face === 'north') box(scene, mat, seg + 0.012, 0.11, proj, b.x + t, Y + 3.02, b.z - b.d / 2 - proj * 0.44, { rx: -0.24, cast: true });
      else if (face === 'east') box(scene, mat, proj, 0.11, seg + 0.012, b.x + b.w / 2 + proj * 0.44, Y + 3.02, b.z + t, { rz: -0.24, cast: true });
      else box(scene, mat, proj, 0.11, seg + 0.012, b.x - b.w / 2 - proj * 0.44, Y + 3.02, b.z + t, { rz: 0.24, cast: true });
    }
  }

  for (const b of BUILDINGS) {
    const { x, z, w, d, floors } = b;
    const H = floors * 3.15 + 0.45;
    const cols = Math.max(2, Math.round(w / 2.35));
    const tex = facadeTexture({
      base: b.color, trim: b.trim, cols, rows: floors, style: b.style,
      windowColor: b.style === 'deco' ? '#203943' : '#29434e',
      awning: b.awn ? '#' + b.awn.toString(16).padStart(6, '0') : '#a44832',
      seed: b.seed,
    });
    const fMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.83 });
    const rMat = std(b.roof, { roughness: 0.86 });
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(w, H, d),
      [fMat, fMat, rMat, rMat, fMat, fMat],
    );
    body.position.set(x, Y + H / 2, z);
    body.castShadow = true; body.receiveShadow = true;
    scene.add(body);
    ctx.collider({ type: 'box', x, z, hx: w / 2, hz: d / 2, yaw: 0, tall: true });

    const roofY = Y + H;
    if (b.roofType === 'gable') {
      box(scene, rMat, w + 0.8, 0.16, d + 0.8, x, roofY + 0.08, z, { cast: true });
      const roof = new THREE.Mesh(gableGeometry(w + 0.95, d + 0.95, b.rise || 3.0), rMat);
      roof.position.set(x, roofY + 0.16, z); roof.castShadow = true; roof.receiveShadow = true;
      scene.add(roof);
      // Chimney.
      box(scene, std(0x9c5b45, { roughness: 0.9 }), 0.62, 2.0, 0.62, x + w * 0.24, roofY + 1.7, z - d * 0.12, { cast: true });
      box(scene, ctx.mats.stone, 0.78, 0.16, 0.78, x + w * 0.24, roofY + 2.76, z - d * 0.12, { cast: true });
      // Small dormer.
      box(scene, rMat, 1.4, 0.75, 1.1, x - w * 0.18, roofY + 1.15, z + d * 0.16, { cast: true });
      box(scene, std(0x21363f, { roughness: 0.25, metalness: 0.5 }), 0.72, 0.5, 0.06, x - w * 0.18, roofY + 1.18, z + d * 0.16 + 0.57, { cast: false });
    } else {
      // Parapet cap and roof clutter.
      box(scene, rMat, w + 0.34, 0.27, d + 0.34, x, roofY + 0.1, z, { cast: true });
      const rr = (b.seed * 7) % 5;
      const ux = x + (rr - 2) * 0.9, uz = z + ((b.seed * 3) % 3 - 1) * 1.3;
      box(scene, ctx.mats.metal, 2.0, 0.75, 1.35, ux, roofY + 0.6, uz, { cast: true });
      box(scene, ctx.mats.dark, 1.1, 0.28, 0.9, ux - 1.3, roofY + 0.37, uz + 0.8, { cast: false });
      if (b.style === 'deco') {
        // Stepped Art-Deco crown.
        box(scene, rMat, w * 0.56, 0.9, d * 0.4, x, roofY + 0.68, z, { cast: true });
        box(scene, rMat, w * 0.3, 0.75, d * 0.24, x, roofY + 1.5, z, { cast: true });
        box(scene, ctx.mats.cream, w * 0.34, 0.13, d * 0.27, x, roofY + 1.12, z, { cast: false });
      }
      if (b.style === 'apartment' && b.seed % 2 === 1) {
        cyl(scene, ctx.mats.wood, 0.7, 0.7, 1.5, 10, x + w * 0.28, roofY + 1.2, z - d * 0.15, { cast: true });
        box(scene, ctx.mats.dark, 1.6, 0.12, 1.6, x + w * 0.28, roofY + 2.02, z - d * 0.15, { cast: true });
      }
    }
    addAwning(b);
    if (b.sign) addFacadeSign(b, b.sign);
    if (b.sign2) addFacadeSign(b, b.sign2, b.sign2.face);
  }

  // -------------------------------------------------------------------------
  // Landmarks and landmark-specific props
  // -------------------------------------------------------------------------
  buildGasStation(ctx);
  buildClockSquare(ctx);
  buildPark(ctx);

  // Street trees along the Avenue and outer verges.
  const streetTrees = [
    [-97.0, -8.0, 0.96, 0], [-72.4, -8.05, 1.0, 1], [-37.0, -8.0, 0.92, 2],
    [13.2, -8.05, 0.95, 1], [45.2, -8.0, 0.98, 3],
    [-73.2, 8.0, 0.96, 2], [-15.0, 8.05, 0.95, 0],
    [65.4, -8.2, 0.94, 1],
    [-64.3, 49.5, 0.9, 1], [6.0, -50.0, 0.9, 0], [6.0, 41.0, 0.92, 2], [64.3, -58.0, 0.92, 3],
  ];
  for (const [tx, tz, sc, ci] of streetTrees) treeList.push({ x: tx, z: tz, scale: sc, color: ci });

  // Extra meadow trees inside the boundary, east of the Crescent.
  for (const [tx, tz, sc, ci] of [[131, -66, 1.15, 1], [139, -63, 1.25, 2], [132, 66, 1.2, 0], [140, 62, 1.1, 3]]) {
    treeList.push({ x: tx, z: tz, scale: sc, color: ci });
  }

  // Backdrop tree belts just outside the low boundary wall.
  let bseed = 987654321;
  const rnd = () => { bseed = (bseed * 16807) % 2147483647; return bseed / 2147483647; };
  for (let x = -108; x <= 140; x += 10.5) {
    const jx = x + (rnd() - 0.5) * 5;
    if (rnd() < 0.9) treeList.push({ x: jx, z: -85.2 - rnd() * 4.5, scale: 1.05 + rnd() * 0.55, color: Math.floor(rnd() * 4), ground: -0.02, collide: false });
    if (rnd() < 0.9) treeList.push({ x: jx + 4, z: 85.0 + rnd() * 4.5, scale: 1.05 + rnd() * 0.55, color: Math.floor(rnd() * 4), ground: -0.02, collide: false });
    if (rnd() < 0.65) treeList.push({ x: jx - 2, z: -92.5 - rnd() * 4, scale: 1.25 + rnd() * 0.4, color: Math.floor(rnd() * 4), ground: -0.02, collide: false });
    if (rnd() < 0.65) treeList.push({ x: jx + 2, z: 92.0 + rnd() * 4, scale: 1.25 + rnd() * 0.4, color: Math.floor(rnd() * 4), ground: -0.02, collide: false });
  }
  for (let z = -70; z <= 70; z += 10.5) {
    const jz = z + (rnd() - 0.5) * 5;
    if (rnd() < 0.9) treeList.push({ x: -119.5 - rnd() * 4.5, z: jz, scale: 1.05 + rnd() * 0.5, color: Math.floor(rnd() * 4), ground: -0.02, collide: false });
    if (rnd() < 0.9) treeList.push({ x: 150.5 + rnd() * 4.5, z: jz, scale: 1.05 + rnd() * 0.5, color: Math.floor(rnd() * 4), ground: -0.02, collide: false });
    if (rnd() < 0.6) treeList.push({ x: -127 - rnd() * 4, z: jz + 3, scale: 1.25 + rnd() * 0.4, color: Math.floor(rnd() * 4), ground: -0.02, collide: false });
    if (rnd() < 0.6) treeList.push({ x: 158 + rnd() * 4, z: jz - 3, scale: 1.25 + rnd() * 0.4, color: Math.floor(rnd() * 4), ground: -0.02, collide: false });
  }

  // Parked cars (low-poly, static, real colliders).
  parkedCars.push(
    { x: -30.3, z: 25.3, yaw: 0, style: 'sedan', color: 0x365a6b, plate: 'MRK-12' },
    { x: -36.2, z: 25.3, yaw: 0, style: 'van', color: 0xcbb58e, plate: 'MRK-08' },
    { x: 103.8, z: -57.1, yaw: Math.PI / 2, style: 'hatch', color: 0xb14c3a, plate: 'BAY-07' },
    { x: 77.4, z: -53.0, yaw: 0, style: 'sedan', color: 0x8fa2a8, plate: 'BAY-22' },
    { x: 103.8, z: 60.5, yaw: -Math.PI / 2, style: 'hatch', color: 0x4f6c56, plate: 'RIV-03' },
    { x: 77.4, z: 53.4, yaw: Math.PI, style: 'sedan', color: 0xc4ad86, plate: 'RIV-15' },
  );
  for (const p of parkedCars) {
    const car = makeSimpleParkedCar(p.color, p.style, p.plate);
    car.position.set(p.x, LOT_TOP + 0.004, p.z);
    car.rotation.y = p.yaw;
    scene.add(car);
    ctx.collider({ type: 'box', x: p.x, z: p.z, hx: 0.93, hz: 2.16, yaw: p.yaw, tall: false });
  }

  // -------------------------------------------------------------------------
  // Signalised junction: Meridian Avenue x Oak Street
  // -------------------------------------------------------------------------
  const lampColors = {
    red: { on: 0xff2f2f, off: 0x3c1414 },
    yellow: { on: 0xffc21c, off: 0x3d2c0e },
    green: { on: 0x25e57d, off: 0x0d3722 },
  };
  const lampMats = { EW: {}, NS: {} };
  for (const axis of ['EW', 'NS']) {
    for (const c of ['red', 'yellow', 'green']) {
      lampMats[axis][c] = new THREE.MeshStandardMaterial({
        color: lampColors[c].off, emissive: lampColors[c].on, emissiveIntensity: 0.04,
        roughness: 0.35, toneMapped: false,
      });
    }
  }
  const lampGeo = new THREE.SphereGeometry(0.165, 14, 10);
  const signalPoleMat = std(0x2e3236, { roughness: 0.6, metalness: 0.4 });
  const signalHousingMat = std(0x22252a, { roughness: 0.7 });
  const sigPoles = [];

  function addSignalApproach(poleX, poleZ, headX, headZ, headYaw, axis) {
    // Pole, base and mast arm.
    cyl(scene, signalPoleMat, 0.12, 0.17, 6.2, 10, poleX, Y + 3.12, poleZ, { cast: true });
    cyl(scene, signalPoleMat, 0.25, 0.32, 0.55, 10, poleX, Y + 0.27, poleZ, { cast: true });
    const ax = headX - poleX, az = headZ - poleZ;
    const armLen = Math.hypot(ax, az);
    const armYaw = Math.atan2(ax, az);
    box(scene, signalPoleMat, 0.12, 0.12, armLen, poleX + ax / 2, 6.12, poleZ + az / 2, { ry: armYaw, cast: true });
    // Signal head (local +Z faces approaching traffic).
    const head = new THREE.Group();
    head.position.set(headX, 5.35, headZ); head.rotation.y = headYaw;
    box(head, signalHousingMat, 0.82, 1.98, 0.08, 0, 0, -0.21, { cast: false });
    box(head, std(0x2b2d30, { roughness: 0.65 }), 0.56, 1.72, 0.34, 0, 0, 0, { cast: true });
    box(head, ctx.mats.yellow, 0.63, 0.07, 0.36, 0, 0.89, 0, { cast: false });
    box(head, ctx.mats.yellow, 0.63, 0.07, 0.36, 0, -0.89, 0, { cast: false });
    const ys = { red: 0.54, yellow: 0, green: -0.54 };
    for (const c of ['red', 'yellow', 'green']) {
      const lamp = new THREE.Mesh(lampGeo, lampMats[axis][c]);
      lamp.scale.set(1, 1, 0.42);
      lamp.position.set(0, ys[c], 0.19);
      head.add(lamp);
      box(head, signalHousingMat, 0.4, 0.055, 0.3, 0, ys[c] + 0.17, 0.33, { cast: false });
    }
    scene.add(head);
    ctx.collider({ type: 'circle', x: poleX, z: poleZ, r: 0.32 });
    sigPoles.push({ x: poleX, z: poleZ });
  }
  // Eastbound (faces west), westbound (faces east), southbound (faces north), northbound (faces south).
  addSignalApproach(8.6, 10.5, 8.6, 4.2, -Math.PI / 2, 'EW');
  addSignalApproach(-8.6, -10.5, -8.6, -4.2, Math.PI / 2, 'EW');
  addSignalApproach(-10.5, 8.6, -2.6, 8.6, Math.PI, 'NS');
  addSignalApproach(10.5, -8.6, 2.6, -8.6, 0, 'NS');

  function updateSignalVisual(state) {
    for (const axis of ['EW', 'NS']) {
      for (const c of ['red', 'yellow', 'green']) {
        const on = state[axis] === c;
        const m = lampMats[axis][c];
        m.color.setHex(on ? lampColors[c].on : lampColors[c].off);
        m.emissiveIntensity = on ? 3.4 : 0.04;
      }
    }
  }

  // -------------------------------------------------------------------------
  // Trees (instanced trunks + three low-poly canopy puffs per tree)
  // -------------------------------------------------------------------------
  {
    const n = treeList.length;
    const trunks = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.22, 0.35, 3.2, 7),
      std(0x6c4a34, { roughness: 0.96 }), n,
    );
    const canopies = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94, flatShading: true }),
      n * 3,
    );
    const palette = [
      new THREE.Color(0x4d7747), new THREE.Color(0x64894c),
      new THREE.Color(0x7c9855), new THREE.Color(0x456b49),
    ];
    const layers = [
      [0.0, 4.35, 0.0, 2.35, 2.1, 2.35],
      [1.12, 3.56, 0.42, 1.65, 1.55, 1.65],
      [-1.0, 3.72, -0.5, 1.55, 1.42, 1.55],
    ];
    const dummy = new THREE.Object3D();
    treeList.forEach((t, i) => {
      const s = t.scale || 1;
      const gy = t.ground !== undefined ? t.ground : Y;
      dummy.position.set(t.x, gy + 1.6 * s, t.z);
      dummy.rotation.set(0, (i * 1.37) % 6.283, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      for (let k = 0; k < 3; k++) {
        const L = layers[k];
        dummy.position.set(t.x + L[0] * s, gy + L[1] * s, t.z + L[2] * s);
        dummy.rotation.set(((i + k) * 0.41) % 0.7, (i * 1.9 + k * 2.1) % 6.283, 0);
        dummy.scale.set(L[3] * s, L[4] * s, L[5] * s);
        dummy.updateMatrix();
        canopies.setMatrixAt(i * 3 + k, dummy.matrix);
        const col = palette[(t.color || 0) % palette.length].clone();
        col.offsetHSL(0, ((i * 13) % 7 - 3) * 0.008, ((i * 17) % 9 - 4) * 0.011);
        canopies.setColorAt(i * 3 + k, col);
      }
      if (t.collide !== false) ctx.collider({ type: 'circle', x: t.x, z: t.z, r: 0.43 * s });
    });
    trunks.castShadow = true; trunks.receiveShadow = true;
    canopies.castShadow = true; canopies.receiveShadow = true;
    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
    if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
    trunks.frustumCulled = false; canopies.frustumCulled = false;
    scene.add(trunks, canopies);
  }

  // -------------------------------------------------------------------------
  // Street lamps, hydrants and low-poly street furniture
  // -------------------------------------------------------------------------
  {
    const lampSpots = [
      [-63.35, -7.55], [-52.65, -7.55], [-63.35, 7.55], [-52.65, 7.55],
      [-5.35, -7.55], [5.35, -7.55], [-5.35, 7.55], [5.35, 7.55],
      [52.65, -7.55], [63.35, -7.55], [52.65, 7.55], [63.35, 7.55],
      [-5.35, -66.65], [5.35, -66.65], [-5.35, 66.65], [5.35, 66.65],
      [52.65, -66.65], [63.35, -66.65], [52.65, 66.65], [63.35, 66.65],
      [-63.35, 66.65], [-52.65, 66.65], [-63.35, -40.95], [-63.35, -31.05],
    ];
    const n = lampSpots.length;
    const poleMat = std(0x2c3035, { roughness: 0.6, metalness: 0.45 });
    const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.065, 0.11, 5.1, 7), poleMat, n);
    const bases = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.22, 0.48, 8), poleMat, n);
    const caps = new THREE.InstancedMesh(new THREE.ConeGeometry(0.34, 0.3, 8), poleMat, n);
    const lanterns = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.24, 10, 7),
      std(0xffe6ad, { emissive: 0xffcb78, emissiveIntensity: 1.8, roughness: 0.4 }), n,
    );
    const d = new THREE.Object3D();
    lampSpots.forEach(([lx, lz], i) => {
      d.rotation.set(0, 0, 0);
      d.position.set(lx, Y + 2.55, lz); d.scale.set(1, 1, 1); d.updateMatrix(); poles.setMatrixAt(i, d.matrix);
      d.position.set(lx, Y + 0.24, lz); d.updateMatrix(); bases.setMatrixAt(i, d.matrix);
      d.position.set(lx, Y + 5.8, lz); d.updateMatrix(); caps.setMatrixAt(i, d.matrix);
      d.position.set(lx, Y + 5.38, lz); d.updateMatrix(); lanterns.setMatrixAt(i, d.matrix);
      ctx.collider({ type: 'circle', x: lx, z: lz, r: 0.27 });
    });
    [poles, bases, caps, lanterns].forEach((m) => { m.frustumCulled = false; scene.add(m); });
  }
  // Fire hydrants.
  const hydrantMat = std(0xc63c2e, { roughness: 0.55, metalness: 0.2 });
  for (const [hx, hz] of [[-47.0, -8.05], [24.5, 8.05], [67.4, -8.1]]) {
    cyl(scene, hydrantMat, 0.13, 0.16, 0.62, 8, hx, Y + 0.31, hz, { cast: true });
    cyl(scene, hydrantMat, 0.06, 0.16, 0.16, 8, hx, Y + 0.7, hz, { cast: true });
    cyl(scene, hydrantMat, 0.07, 0.07, 0.48, 6, hx, Y + 0.44, hz, { rz: Math.PI / 2, cast: false });
    ctx.collider({ type: 'circle', x: hx, z: hz, r: 0.24 });
  }

  // -------------------------------------------------------------------------
  // Low boundary wall, hedge and rear scenography (explains the district edge)
  // -------------------------------------------------------------------------
  {
    const wallMat = rep(concrete, 1, 26, { color: 0xd9c8aa, roughness: 0.9 });
    const capMat = std(0xc0ad8f, { roughness: 0.88 });
    const hedge = std(0x44693f, { roughness: 0.96 });
    const walls = [
      { x: -115.8, z: 0, w: 1.2, d: 162.8 },
      { x: 146.8, z: 0, w: 1.2, d: 162.8 },
      { x: 15.5, z: -81.0, w: 263.8, d: 1.2 },
      { x: 15.5, z: 81.0, w: 263.8, d: 1.2 },
    ];
    for (const wl of walls) {
      box(scene, wallMat, wl.w, 1.05, wl.d, wl.x, 0.52, wl.z, { cast: true, receive: true });
      box(scene, capMat, wl.w + 0.22, 0.14, wl.d + 0.22, wl.x, 1.11, wl.z, { cast: true });
      ctx.collider({ type: 'box', x: wl.x, z: wl.z, hx: wl.w / 2, hz: wl.d / 2, yaw: 0, noRecover: true });
    }
    // Clipped hedge just outside the wall.
    box(scene, hedge, 2.2, 1.15, 164, -118.2, 0.55, 0, { cast: true });
    box(scene, hedge, 2.2, 1.15, 164, 149.2, 0.55, 0, { cast: true });
    box(scene, hedge, 269, 1.15, 2.2, 15.5, 0.55, -83.5, { cast: true });
    box(scene, hedge, 269, 1.15, 2.2, 15.5, 0.55, 83.5, { cast: true });
  }

  // -------------------------------------------------------------------------
  // Delivery bay highlights (one active at a time)
  // -------------------------------------------------------------------------
  const haloMap = bayHaloTexture();
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xffc35a, toneMapped: false, transparent: true, opacity: 0.92 });
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffe2a3, toneMapped: false, transparent: true, opacity: 0.8 });
  const highlights = DESTINATIONS.map((dest) => {
    const bay = dest.bay;
    const group = new THREE.Group();
    group.position.set(bay.x, LOT_TOP + 0.036, bay.z); group.rotation.y = bay.yaw;
    const mat = new THREE.MeshBasicMaterial({
      map: haloMap, transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(bay.hx * 2 + 0.62, bay.hz * 2 + 0.62), mat);
    plane.rotation.x = -Math.PI / 2; plane.renderOrder = 4;
    group.add(plane);
    group.visible = false;
    scene.add(group);

    const beacon = new THREE.Group();
    beacon.position.set(bay.x, 3.25, bay.z);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.44, 0.78, 4), beaconMat);
    cone.rotation.x = Math.PI; beacon.add(cone);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.05, 6, 24), ringMat);
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.15; beacon.add(ring);
    beacon.visible = false;
    scene.add(beacon);
    return { group, plane, mat, beacon, cone, ring };
  });

  // -------------------------------------------------------------------------
  // Ground height sampling, animation hooks and world export
  // -------------------------------------------------------------------------
  function groundHeightAt(x, z) {
    for (let i = 0; i < CELLS.length; i++) {
      const c = CELLS[i];
      if (x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1) return Y;
    }
    return ROAD_GROUND;
  }

  let activeIndex = 0;
  function setActiveDestination(index) {
    activeIndex = ((index % highlights.length) + highlights.length) % highlights.length;
    highlights.forEach((h, i) => {
      h.group.visible = i === activeIndex;
      h.beacon.visible = i === activeIndex;
    });
  }

  function update(time, signalState) {
    if (signalState) updateSignalVisual(signalState);
    const h = highlights[activeIndex];
    if (h) {
      const pulse = 0.5 + 0.5 * Math.sin(time * 3.1);
      h.mat.opacity = 0.48 + 0.26 * pulse;
      h.beacon.position.y = 3.25 + 0.2 * Math.sin(time * 2.3);
      h.cone.rotation.y = time * 0.9;
      const rs = 1 + 0.1 * Math.sin(time * 3.3);
      h.ring.scale.set(rs, rs, 1);
      h.ring.material.opacity = 0.55 + 0.3 * pulse;
    }
  }
  setActiveDestination(0);

  // Start with a valid signal frame for the initial time.
  updateSignalVisual(SIGNAL_CYCLE[0]);

  const world = {
    colliders, lotRects, trees: treeList, cells: CELLS, buildings: BUILDINGS,
    groundHeightAt, update, setActiveDestination,
    updateSignals: updateSignalVisual,
    heights: { sidewalk: Y, road: ROAD_Y, lot: LOT_TOP },
  };
  return world;
}
