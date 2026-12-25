import * as THREE from 'three';
import {
  facadeTexture, towerTexture, clockFaceTexture, signTexture, priceSignTexture,
  paverTexture, grassTexture,
} from './cityTextures.js';

const Y = 0.14; // sidewalk / block top height

function repeatingMat(tex, rx, ry, color = 0xffffff, extra = {}) {
  const t = tex.clone(); t.needsUpdate = true; t.repeat.set(rx, ry);
  return new THREE.MeshStandardMaterial({ map: t, color, roughness: 0.92, ...extra });
}

function makeBench(ctx, x, z, yaw, parent = ctx.scene) {
  const g = new THREE.Group();
  g.position.set(x, Y, z); g.rotation.y = yaw;
  const wood = ctx.mats.wood, dark = ctx.mats.dark;
  ctx.box(g, wood, 2.3, 0.09, 0.56, 0, 0.48, 0, { cast: true });
  ctx.box(g, wood, 2.3, 0.42, 0.08, 0, 0.77, -0.27, { cast: true, rx: -0.12 });
  for (const sx of [-0.9, 0.9]) {
    ctx.box(g, dark, 0.08, 0.5, 0.56, sx, 0.25, 0, { cast: false });
    ctx.box(g, dark, 0.08, 0.5, 0.08, sx, 0.74, -0.27, { cast: false });
  }
  parent.add(g);
  ctx.collider({ type: 'box', x, z, hx: 1.2, hz: 0.38, yaw });
  return g;
}

function makePlanter(ctx, x, z, size = 1.5, parent = ctx.scene) {
  ctx.box(parent, ctx.mats.stone, size, 0.56, size, x, Y + 0.28, z, { cast: true });
  ctx.box(parent, ctx.mats.hedge, size - 0.18, 0.46, size - 0.18, x, Y + 0.78, z, { cast: true });
  ctx.box(parent, ctx.mats.hedgeLight, size - 0.55, 0.2, size - 0.55, x, Y + 1.05, z, { cast: false });
  ctx.collider({ type: 'box', x, z, hx: size / 2, hz: size / 2, yaw: 0 });
}

function addPlaneSign(ctx, parent, text, opts, w, h, x, y, z, ry = 0, doubleSided = false) {
  const mat = new THREE.MeshStandardMaterial({
    map: signTexture(text, opts), roughness: 0.72, side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.position.set(x, y, z); mesh.rotation.y = ry;
  parent.add(mesh);
  return mesh;
}

// ---------------------------------------------------------------------------
// Landmark 1: Sol Station petrol station (north-west of Meridian & Maple).
// ---------------------------------------------------------------------------
export function buildGasStation(ctx) {
  const CX = -77.5, CZ = -23.5;

  // Forecourt canopy.
  ctx.box(ctx.scene, ctx.mats.cream, 13.4, 0.34, 10.8, CX, 5.42, CZ, { cast: true });
  const fh = 0.62, ft = 0.3;
  ctx.box(ctx.scene, ctx.mats.coral, 14.1, fh, ft, CX, 5.45, CZ - 5.55, { cast: true });
  ctx.box(ctx.scene, ctx.mats.coral, 14.1, fh, ft, CX, 5.45, CZ + 5.55, { cast: true });
  ctx.box(ctx.scene, ctx.mats.coral, ft, fh, 11.1, CX - 6.9, 5.45, CZ, { cast: true });
  ctx.box(ctx.scene, ctx.mats.coral, ft, fh, 11.1, CX + 6.9, 5.45, CZ, { cast: true });
  ctx.box(ctx.scene, ctx.mats.cream, 14.2, 0.11, 0.12, CX, 5.45, CZ - 5.72, { cast: false });
  ctx.box(ctx.scene, ctx.mats.cream, 14.2, 0.11, 0.12, CX, 5.45, CZ + 5.72, { cast: false });
  ctx.box(ctx.scene, ctx.mats.cream, 0.12, 0.11, 11.3, CX - 7.07, 5.45, CZ, { cast: false });
  ctx.box(ctx.scene, ctx.mats.cream, 0.12, 0.11, 11.3, CX + 7.07, 5.45, CZ, { cast: false });
  for (const dx of [-3.9, 0, 3.9]) {
    ctx.box(ctx.scene, ctx.mats.warmLight, 2.0, 0.06, 0.42, CX + dx, 5.22, CZ, { cast: false });
  }

  // Canopy columns.
  for (const [dx, dz] of [[-5.9, -4.45], [5.9, -4.45], [-5.9, 4.45], [5.9, 4.45]]) {
    ctx.cyl(ctx.scene, ctx.mats.cream, 0.27, 0.3, 5.15, 10, CX + dx, Y + 2.57, CZ + dz, { cast: true });
    ctx.cyl(ctx.scene, ctx.mats.coral, 0.33, 0.33, 0.5, 10, CX + dx, Y + 0.25, CZ + dz, { cast: true });
    ctx.collider({ type: 'circle', x: CX + dx, z: CZ + dz, r: 0.36 });
  }

  // Pump islands (solid obstacles).
  for (const dx of [-3.1, 3.1]) {
    const px = CX + dx, pz = CZ;
    ctx.box(ctx.scene, ctx.mats.concrete, 1.0, 0.2, 4.6, px, Y + 0.1, pz, { cast: false });
    ctx.box(ctx.scene, ctx.mats.coral, 1.02, 0.16, 0.22, px, Y + 0.16, pz - 2.24, { cast: false });
    ctx.box(ctx.scene, ctx.mats.coral, 1.02, 0.16, 0.22, px, Y + 0.16, pz + 2.24, { cast: false });
    // Pump body.
    ctx.box(ctx.scene, ctx.mats.pumpBody, 0.72, 1.72, 0.56, px, Y + 1.06, pz, { cast: true });
    ctx.box(ctx.scene, ctx.mats.coral, 0.8, 0.3, 0.64, px, Y + 1.98, pz, { cast: true });
    ctx.box(ctx.scene, ctx.mats.cream, 0.8, 0.12, 0.64, px, Y + 1.78, pz, { cast: false });
    ctx.box(ctx.scene, ctx.mats.screen, 0.46, 0.3, 0.04, px, Y + 1.45, pz + 0.295, { cast: false });
    ctx.box(ctx.scene, ctx.mats.screen, 0.46, 0.3, 0.04, px, Y + 1.45, pz - 0.295, { cast: false });
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        ctx.cyl(ctx.scene, ctx.mats.dark, 0.05, 0.05, 1.2, 6, px + sx * 0.42, Y + 1.0, pz + sz * 0.22, { cast: false });
        ctx.box(ctx.scene, ctx.mats.dark, 0.2, 0.34, 0.12, px + sx * 0.47, Y + 1.25, pz + sz * 0.22, { cast: false });
      }
    }
    // Yellow bollards at island ends.
    for (const sz of [-1, 1]) {
      ctx.cyl(ctx.scene, ctx.mats.yellow, 0.1, 0.11, 0.9, 8, px, Y + 0.5, pz + sz * 2.1, { cast: true });
    }
    ctx.collider({ type: 'box', x: px, z: pz, hx: 0.62, hz: 2.35, yaw: 0 });
  }

  // Kiosk with shopfront glazing and roof sign.
  const kx = -93.9, kz = -52.6, kw = 10.6, kd = 12.0, kh = 4.0;
  const fTex = facadeTexture({
    base: '#ead8b9', trim: '#f8eedb', cols: 3, rows: 1, style: 'shop',
    awning: '#d44d2b', seed: 41,
  });
  const fMat = new THREE.MeshStandardMaterial({ map: fTex, roughness: 0.8 });
  const roofMat = ctx.mats.coral;
  const kiosk = new THREE.Mesh(
    new THREE.BoxGeometry(kw, kh, kd),
    [fMat, fMat, roofMat, roofMat, fMat, fMat],
  );
  kiosk.position.set(kx, Y + kh / 2, kz); kiosk.castShadow = true; kiosk.receiveShadow = true;
  ctx.scene.add(kiosk);
  ctx.box(ctx.scene, ctx.mats.cream, kw + 0.7, 0.24, kd + 0.7, kx, Y + kh + 0.12, kz, { cast: true });
  ctx.box(ctx.scene, ctx.mats.coral, kw + 0.8, 0.18, kd + 0.8, kx, Y + kh + 0.04, kz, { cast: false });
  ctx.box(ctx.scene, ctx.mats.metal, 1.5, 0.65, 1.1, kx - 2.4, Y + kh + 0.55, kz + 2.0, { cast: true });
  ctx.box(ctx.scene, ctx.mats.metal, 0.9, 0.4, 0.9, kx + 2.2, Y + kh + 0.45, kz - 2.2, { cast: true });
  ctx.collider({ type: 'box', x: kx, z: kz, hx: kw / 2 + 0.15, hz: kd / 2 + 0.15, yaw: 0, tall: true });
  const signG = new THREE.Group(); signG.position.set(kx, Y + kh + 1.1, kz + kd / 2 + 0.12);
  addPlaneSign(ctx, signG, 'SOL STATION', { bg: '#c94728', fg: '#fff2d8', sub: 'FUEL · COFFEE · CAR WASH', border: '#f6dfb9', w: 768, h: 160 }, 8.6, 1.25, 0, 0, 0.14);
  ctx.box(signG, ctx.mats.coral, 8.8, 1.42, 0.2, 0, 0, 0, { cast: true });
  ctx.scene.add(signG);
  // A second sign facing the forecourt.
  addPlaneSign(ctx, ctx.scene, 'SOL STATION', { bg: '#c94728', fg: '#fff2d8', w: 768, h: 160 }, 7.2, 1.05, kx + kw / 2 + 0.03, Y + kh + 1.1, kz, Math.PI / 2);

  // Tall price pylon near the Avenue corner - visible straight down Maple Street.
  const px = -68.0, pz = -13.2;
  ctx.box(ctx.scene, ctx.mats.dark, 0.34, 4.4, 0.34, px, Y + 2.2, pz, { cast: true });
  ctx.box(ctx.scene, ctx.mats.coral, 2.25, 4.35, 0.36, px, Y + 6.45, pz, { cast: true });
  const priceMat = new THREE.MeshStandardMaterial({ map: priceSignTexture(), roughness: 0.62 });
  for (const side of [-1, 1]) {
    const face = new THREE.Mesh(new THREE.PlaneGeometry(2.05, 4.1), priceMat);
    face.position.set(px, Y + 6.45, pz + side * 0.19);
    face.rotation.y = side === 1 ? 0 : Math.PI;
    ctx.scene.add(face);
  }
  ctx.box(ctx.scene, ctx.mats.concrete, 1.2, 0.22, 1.2, px, Y + 0.11, pz, { cast: false });
  ctx.collider({ type: 'box', x: px, z: pz, hx: 0.48, hz: 0.48, yaw: 0, tall: false });

  // A parked customer car in the back of the forecourt.
  ctx.parkedCars.push({ x: -69.4, z: -52.2, yaw: 0, style: 'hatch', color: 0x3f6b78, plate: 'BAY-19' });
}

// ---------------------------------------------------------------------------
// Landmark 2: Clock tower and paved square beside Meridian Avenue.
// ---------------------------------------------------------------------------
export function buildClockSquare(ctx) {
  // The tower stands on the corner of the square nearest Maple Street and
  // Meridian Avenue, so it greets drivers arriving from either road.
  const TX = -46.8, TZ = -17.0;

  // Paved square inset inside the sidewalk slab.
  const bx0 = -50.4, bx1 = -7.8, bz0 = -28.8, bz1 = -10.2;
  const w = bx1 - bx0, d = bz1 - bz0;
  const pav = repeatingMat(paverTexture(), w / 7, d / 7, 0xffffff, { roughness: 0.94 });
  const plaza = ctx.box(ctx.scene, pav, w, 0.016, d, (bx0 + bx1) / 2, Y + 0.012, (bz0 + bz1) / 2, { cast: false, receive: true });
  plaza.receiveShadow = true;

  // Tower group positioned on the square.
  const g = new THREE.Group(); g.position.set(TX, Y, TZ); ctx.scene.add(g);
  const stone = ctx.mats.stone, cream = ctx.mats.cream, dark = ctx.mats.dark;

  ctx.box(g, stone, 6.2, 0.72, 6.2, 0, 0.36, 0, { cast: true });
  ctx.box(g, stone, 5.4, 0.22, 5.4, 0, 0.83, 0, { cast: false });

  const tTex = towerTexture();
  const shaftMat = new THREE.MeshStandardMaterial({ map: tTex, roughness: 0.86 });
  const shaft = new THREE.Mesh(
    new THREE.BoxGeometry(4.8, 8.9, 4.8),
    [shaftMat, shaftMat, stone, stone, shaftMat, shaftMat],
  );
  shaft.position.set(0, 0.88 + 4.45, 0); shaft.castShadow = true; shaft.receiveShadow = true;
  g.add(shaft);
  // Corner buttresses add depth to the silhouette.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    ctx.box(g, stone, 0.55, 8.9, 0.55, sx * 2.33, 0.88 + 4.45, sz * 2.33, { cast: true });
  }
  ctx.box(g, stone, 5.15, 0.32, 5.15, 0, 9.86, 0, { cast: true });

  // Clock stage.
  ctx.box(g, cream, 5.15, 2.35, 5.15, 0, 11.17, 0, { cast: true });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    ctx.box(g, stone, 0.42, 2.35, 0.42, sx * 2.47, 11.17, sz * 2.47, { cast: false });
  }
  const faceMat = new THREE.MeshStandardMaterial({
    map: clockFaceTexture(), transparent: true, alphaTest: 0.35, roughness: 0.7, side: THREE.DoubleSide,
  });
  const faceGeo = new THREE.CircleGeometry(1.42, 36);
  const faces = [
    [0, 11.2, 2.59, 0], [0, 11.2, -2.59, Math.PI],
    [2.59, 11.2, 0, Math.PI / 2], [-2.59, 11.2, 0, -Math.PI / 2],
  ];
  for (const [fx, fy, fz, ry] of faces) {
    const m = new THREE.Mesh(faceGeo, faceMat);
    m.position.set(fx, fy, fz); m.rotation.y = ry; g.add(m);
  }
  // Clock hands as real geometry, readable in the round.
  ctx.box(g, stone, 5.85, 0.42, 5.85, 0, 12.5, 0, { cast: true });

  // Open belfry with louvred arches.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    ctx.box(g, stone, 0.72, 2.7, 0.72, sx * 1.72, 14.05, sz * 1.72, { cast: true });
  }
  for (const side of [-1, 1]) {
    ctx.box(g, stone, 4.15, 0.38, 0.42, 0, 13.0, side * 2.0, { cast: true });
    ctx.box(g, stone, 4.15, 0.34, 0.42, 0, 15.28, side * 2.0, { cast: true });
    ctx.box(g, stone, 0.42, 2.7, 0.7, side * 2.0, 14.05, 0, { cast: true });
    ctx.box(g, dark, 2.6, 2.05, 0.12, 0, 14.12, side * 0.32, { cast: false });
    ctx.box(g, dark, 0.12, 2.05, 2.6, side * 0.32, 14.12, 0, { cast: false });
    for (const yy of [13.55, 14.08, 14.61]) {
      ctx.box(g, ctx.mats.bronze, 2.45, 0.1, 0.16, 0, yy, side * 0.42, { cast: false });
      ctx.box(g, ctx.mats.bronze, 0.16, 0.1, 2.45, side * 0.42, yy, 0, { cast: false });
    }
  }
  ctx.box(g, stone, 4.95, 0.34, 4.95, 0, 15.62, 0, { cast: true });

  // Copper-patina spire and gilded finial.
  const roofMat = ctx.mats.copper;
  const roofGeo = new THREE.ConeGeometry(4.05, 6.7, 4, 1);
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.rotation.y = Math.PI / 4; roof.position.set(0, 15.79 + 3.35, 0); roof.castShadow = true;
  g.add(roof);
  // A small dormer on the south face of the spire.
  ctx.box(g, cream, 0.8, 0.9, 0.7, 0, 16.6, 1.7, { cast: false, rx: 0.32 });
  ctx.box(g, dark, 0.45, 0.6, 0.08, 0, 16.6, 2.06, { cast: false, rx: 0.32 });
  ctx.cyl(g, ctx.mats.gold, 0.07, 0.07, 1.5, 8, 0, 23.1, 0, { cast: true });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), ctx.mats.gold);
  ball.position.set(0, 23.15, 0); g.add(ball);
  ctx.box(g, ctx.mats.gold, 0.06, 0.06, 1.0, 0, 23.95, 0.1, { cast: false });
  ctx.box(g, ctx.mats.gold, 0.06, 0.4, 0.3, 0, 23.95, 0.45, { cast: false });

  ctx.collider({ type: 'box', x: TX, z: TZ, hx: 3.15, hz: 3.15, yaw: 0, tall: true });

  // Low planters, benches and shade trees frame the open east side of the
  // square; nothing tall sits on the sight line from Maple Street to the clock.
  makePlanter(ctx, -48.2, -27.0, 1.5);
  makePlanter(ctx, -27.2, -27.1, 1.5);
  makePlanter(ctx, -9.9, -26.6, 1.5);
  makePlanter(ctx, -9.9, -12.2, 1.5);
  makePlanter(ctx, -27.4, -11.4, 1.5);
  makeBench(ctx, -40.0, -27.0, 0);
  makeBench(ctx, -20.0, -27.0, 0);
  makeBench(ctx, -36.4, -11.5, Math.PI);
  makeBench(ctx, -17.4, -11.5, Math.PI);
  makeBench(ctx, -9.5, -19.4, -Math.PI / 2);
  ctx.trees.push(
    { x: -36.4, z: -24.0, scale: 1.05, color: 0 },
    { x: -13.6, z: -22.4, scale: 1.08, color: 1 },
    { x: -31.0, z: -15.2, scale: 0.86, color: 2 },
  );
}

// ---------------------------------------------------------------------------
// Landmark 3: Alder Park with tall perimeter trees and a fountain.
// ---------------------------------------------------------------------------
export function buildPark(ctx) {
  const x0 = 7.1, x1 = 50.9, z0 = 9.5, z1 = 64.9;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;

  const lawnMat = repeatingMat(grassTexture(), w / 9, d / 9, 0xffffff, { roughness: 0.98 });
  const lawn = ctx.box(ctx.scene, lawnMat, w - 1.5, 0.02, d - 1.5, cx, Y + 0.012, cz, { cast: false, receive: true });
  lawn.receiveShadow = true;

  // Gravel paths crossing at the fountain plaza.
  const gravel = ctx.mats.gravel;
  ctx.box(ctx.scene, gravel, 2.5, 0.026, d - 3.2, cx, Y + 0.02, cz, { cast: false });
  ctx.box(ctx.scene, gravel, w - 3.2, 0.026, 2.3, cx, Y + 0.019, cz, { cast: false });
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(5.8, 36), gravel);
  plaza.rotation.x = -Math.PI / 2; plaza.position.set(cx, Y + 0.036, cz); plaza.receiveShadow = true;
  ctx.scene.add(plaza);

  // Fountain: stone basin, water, pedestal and bowl.
  ctx.cyl(ctx.scene, ctx.mats.stone, 2.9, 3.05, 0.62, 14, cx, Y + 0.36, cz, { cast: true });
  ctx.cyl(ctx.scene, ctx.mats.cream, 2.98, 2.98, 0.14, 14, cx, Y + 0.7, cz, { cast: true });
  ctx.cyl(ctx.scene, ctx.mats.water, 2.55, 2.55, 0.08, 14, cx, Y + 0.72, cz, { cast: false });
  ctx.cyl(ctx.scene, ctx.mats.stone, 0.55, 0.7, 1.75, 10, cx, Y + 1.55, cz, { cast: true });
  ctx.cyl(ctx.scene, ctx.mats.stone, 1.5, 0.45, 0.46, 12, cx, Y + 2.58, cz, { cast: true });
  ctx.cyl(ctx.scene, ctx.mats.water, 1.38, 1.38, 0.07, 12, cx, Y + 2.76, cz, { cast: false });
  ctx.cyl(ctx.scene, ctx.mats.stone, 0.2, 0.28, 0.7, 8, cx, Y + 3.05, cz, { cast: true });
  ctx.cyl(ctx.scene, ctx.mats.waterJet, 0.16, 0.05, 1.15, 8, cx, Y + 3.85, cz, { cast: false });
  ctx.collider({ type: 'circle', x: cx, z: cz, r: 3.12, tall: false });

  // Flower beds on the plaza edge.
  const flowers = [[-4.8, -4.8, 0xe9a23b], [4.8, -4.8, 0xd9646b], [-4.8, 4.8, 0xf0c75e], [4.8, 4.8, 0xd9646b]];
  for (const [dx, dz, col] of flowers) {
    const fm = new THREE.MeshStandardMaterial({ color: col, roughness: 0.9 });
    ctx.cyl(ctx.scene, fm, 0.95, 0.95, 0.14, 10, cx + dx, Y + 0.11, cz + dz, { cast: false });
  }

  makeBench(ctx, cx, cz - 7.6, 0);
  makeBench(ctx, cx, cz + 7.6, Math.PI);
  makeBench(ctx, cx - 7.8, cz, Math.PI / 2);
  makeBench(ctx, cx + 7.8, cz, -Math.PI / 2);

  // Tall, mature trees line the park edges (the landmark silhouette).
  const edge = [
    [11.6, 13.2], [18.8, 13.2], [39.2, 13.2], [46.4, 13.2],
    [11.6, 61.0], [18.8, 61.0], [39.2, 61.0], [46.4, 61.0],
    [10.4, 22.0], [10.4, 30.8], [10.4, 43.2], [10.4, 52.0],
    [47.6, 22.0], [47.6, 30.8], [47.6, 43.2], [47.6, 52.0],
  ];
  edge.forEach(([tx, tz], i) => {
    ctx.trees.push({ x: tx, z: tz, scale: 1.32 + ((i * 37) % 10) * 0.028, color: i % 3, park: true });
  });
  // A few smaller ornamental trees inside the corners.
  ctx.trees.push({ x: 18.0, z: 48.2, scale: 0.85, color: 1 }, { x: 40.0, z: 25.8, scale: 0.9, color: 0 });

  // Low rope fence posts at path entrances add detail without blocking the view.
  for (const [fx, fz] of [[cx - 1.9, 12.2], [cx + 1.9, 12.2], [cx - 1.9, 62.2], [cx + 1.9, 62.2]]) {
    ctx.cyl(ctx.scene, ctx.mats.dark, 0.08, 0.09, 0.9, 6, fx, Y + 0.45, fz, { cast: true });
  }
}
