import * as THREE from 'three';

export const CAR_DIMS = {
  halfW: 0.92,
  halfL: 2.14,
  wheelbase: 2.76,
  wheelRadius: 0.36,
  circleOffsets: [-1.22, 0, 1.22],
  circleRadius: 0.93,
};

function profileGeometry(points, depth, bevel = 0.05, bevelSegments = 2) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel,
    bevelSegments, steps: 1, curveSegments: 1,
  });
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function makePlateTexture(text) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 80;
  const g = c.getContext('2d');
  g.fillStyle = '#f7ead0'; g.fillRect(0, 0, 256, 80);
  g.strokeStyle = '#2a2622'; g.lineWidth = 6; g.strokeRect(5, 5, 246, 70);
  g.fillStyle = '#2a2622'; g.font = 'bold 46px Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 128, 43);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function blobShadowTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 8, 64, 64, 62);
  grd.addColorStop(0, 'rgba(0,0,0,0.62)');
  grd.addColorStop(0.62, 'rgba(0,0,0,0.34)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
let _blobTex = null;

function addBox(parent, mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0, cast = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = cast;
  parent.add(m);
  return m;
}

function addWheel(parent, x, z, radius, width, mats, detailed = true) {
  const pivot = new THREE.Group();
  pivot.position.set(x, radius, z);
  const wheel = new THREE.Group();
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, detailed ? 16 : 12);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, mats.tire);
  tire.castShadow = true;
  wheel.add(tire);
  const rimGeo = new THREE.CylinderGeometry(radius * 0.6, radius * 0.6, width + 0.025, detailed ? 12 : 9);
  rimGeo.rotateZ(Math.PI / 2);
  wheel.add(new THREE.Mesh(rimGeo, mats.rim));
  if (detailed) {
    for (let i = 0; i < 5; i++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(width + 0.04, radius * 0.16, radius * 1.12), mats.spoke);
      spoke.rotation.x = (i / 5) * Math.PI;
      wheel.add(spoke);
    }
    const hubGeo = new THREE.CylinderGeometry(radius * 0.2, radius * 0.2, width + 0.06, 10);
    hubGeo.rotateZ(Math.PI / 2);
    wheel.add(new THREE.Mesh(hubGeo, mats.spoke));
  }
  pivot.add(wheel);
  parent.add(pivot);
  return { pivot, wheel };
}

// Procedural low-poly cars. Local forward is +Z, wheels rest on y = 0.
export function createCarModel(options = {}) {
  const {
    color = 0xe85d2a, accent = 0xf4e3c2, style = 'player',
    plate = 'SUN-24', castShadow = true,
  } = options;
  const isPlayer = style === 'player';
  const isVan = style === 'van';
  const isHatch = style === 'hatch';
  const isTaxi = style === 'taxi';

  const group = new THREE.Group();
  group.name = isPlayer ? 'PlayerCar' : `CivilianCar_${style}`;

  const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.42, metalness: 0.32 });
  const accentMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.55, metalness: 0.08 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1b1c20, roughness: 0.62, metalness: 0.25 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x15262e, roughness: 0.12, metalness: 0.72, emissive: 0x0a161c, emissiveIntensity: 0.35,
  });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xc9c2b3, roughness: 0.25, metalness: 0.85 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x2d2e32, roughness: 0.45, metalness: 0.7 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.92 });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfff3cf, emissive: 0xffe6a8, emissiveIntensity: 1.35, roughness: 0.3, toneMapped: false,
  });
  const tailHousingMat = new THREE.MeshStandardMaterial({ color: 0x26080a, roughness: 0.5, metalness: 0.3 });
  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0x8f0b12, emissive: 0xff1524, emissiveIntensity: 0.72, roughness: 0.28, toneMapped: false,
  });
  const reverseMat = new THREE.MeshStandardMaterial({
    color: 0xd9d4c8, emissive: 0xfff7e6, emissiveIntensity: 0.0, roughness: 0.3, toneMapped: false,
  });
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xffa22b, emissive: 0xff8a00, emissiveIntensity: 0.7, toneMapped: false,
  });

  // Lower body silhouette.
  const lowerPts = [
    [-2.01, 0.23], [-2.16, 0.40], [-2.14, 0.80], [-1.98, 0.89],
    [1.18, 0.92], [1.95, 0.815], [2.16, 0.67], [2.17, 0.43],
    [2.04, 0.23],
  ];
  const lower = new THREE.Mesh(profileGeometry(lowerPts, 1.74, 0.06, 2), bodyMat);
  lower.castShadow = castShadow; lower.receiveShadow = false;
  group.add(lower);

  // Cabin silhouette (dark glass with a body-colour roof skin and pillars).
  let cabinPts, roofBox, pillarZs;
  if (isVan) {
    cabinPts = [[-2.02, 0.88], [-1.94, 1.62], [-1.45, 1.84], [0.52, 1.82], [1.05, 0.9]];
    roofBox = { w: 1.62, h: 0.07, d: 3.25, z: -0.62, y: 1.845 };
    pillarZs = [-0.95, 0.25];
  } else if (isHatch) {
    cabinPts = [[-1.86, 0.88], [-1.62, 1.32], [-1.02, 1.5], [0.22, 1.5], [0.82, 0.89]];
    roofBox = { w: 1.5, h: 0.065, d: 1.2, z: -0.42, y: 1.52 };
    pillarZs = [-0.25];
  } else {
    cabinPts = [[-1.68, 0.86], [-1.03, 1.36], [0.1, 1.42], [0.82, 0.88]];
    roofBox = { w: 1.48, h: 0.065, d: 1.06, z: -0.43, y: 1.435 };
    pillarZs = [-0.2];
  }
  const cabin = new THREE.Mesh(profileGeometry(cabinPts, 1.46, 0.05, 2), glassMat);
  cabin.castShadow = castShadow;
  group.add(cabin);

  addBox(group, bodyMat, roofBox.w, roofBox.h, roofBox.d, 0, roofBox.y, roofBox.z, 0, 0, 0, castShadow);
  for (const pz of pillarZs) {
    addBox(group, bodyMat, 1.58, isVan ? 0.9 : 0.58, 0.11, 0, isVan ? 1.38 : 1.16, pz, 0, 0, 0, false);
  }
  // Beltline trim.
  addBox(group, isTaxi ? darkMat : accentMat, 0.035, 0.035, 2.9, 0.932, 0.905, -0.28, 0, 0, 0, false);
  addBox(group, isTaxi ? darkMat : accentMat, 0.035, 0.035, 2.9, -0.932, 0.905, -0.28, 0, 0, 0, false);

  if (isPlayer || isTaxi) {
    // Twin bonnet / roof / deck stripes.
    const stripe = isPlayer ? accentMat : darkMat;
    for (const sx of [-0.23, 0.23]) {
      addBox(group, stripe, 0.2, 0.016, 0.78, sx, 0.883, 1.57, 0.13, 0, 0, false);
      addBox(group, stripe, 0.2, 0.016, 0.92, sx, roofBox.y + 0.038, -0.43, 0, 0, 0, false);
      addBox(group, stripe, 0.2, 0.016, 0.36, sx, 0.908, -1.77, -0.05, 0, 0, false);
    }
  }

  // Front bumper, splitter and grille.
  addBox(group, darkMat, 1.84, 0.11, 0.34, 0, 0.22, 2.02, 0, 0, 0, castShadow);
  addBox(group, darkMat, 0.82, 0.14, 0.07, 0, 0.55, 2.155, 0, 0, 0, false);
  addBox(group, chromeMat, 0.86, 0.025, 0.075, 0, 0.625, 2.16, 0, 0, 0, false);
  for (const sx of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.075, 16), headMat);
    hl.rotation.x = Math.PI / 2;
    hl.position.set(sx * 0.61, 0.685, 2.13);
    group.add(hl);
    addBox(group, chromeMat, 0.32, 0.3, 0.04, sx * 0.61, 0.685, 2.11, 0, 0, 0, false);
    addBox(group, amberMat, 0.19, 0.07, 0.05, sx * 0.78, 0.51, 2.12, 0, 0, 0, false);
  }

  // Rear light panel, quad round lamps, plate and exhausts.
  addBox(group, tailHousingMat, 1.64, 0.27, 0.07, 0, 0.72, -2.145, 0, 0, 0, false);
  for (const sx of [-1, 1]) {
    for (const off of [0.52, 0.71]) {
      const tl = new THREE.Mesh(new THREE.CylinderGeometry(0.102, 0.102, 0.08, 16), brakeMat);
      tl.rotation.x = Math.PI / 2;
      tl.position.set(sx * off, 0.72, -2.185);
      group.add(tl);
    }
    addBox(group, reverseMat, 0.15, 0.055, 0.055, sx * 0.3, 0.54, -2.16, 0, 0, 0, false);
    const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.24, 10), chromeMat);
    ex.rotation.x = Math.PI / 2;
    ex.position.set(sx * 0.42, 0.255, -2.1);
    group.add(ex);
  }
  const plateMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.145, 0.035),
    [darkMat, darkMat, darkMat, darkMat,
      new THREE.MeshStandardMaterial({ map: makePlateTexture(plate), roughness: 0.6 }),
      darkMat],
  );
  plateMesh.position.set(0, 0.56, -2.195);
  plateMesh.rotation.y = Math.PI;
  group.add(plateMesh);
  addBox(group, darkMat, 1.76, 0.155, 0.22, 0, 0.31, -2.05, 0, 0, 0, castShadow);
  addBox(group, darkMat, 1.7, 0.05, 0.32, 0, 0.24, -1.96, 0, 0, 0, false);

  // Side mirrors.
  addBox(group, bodyMat, 0.18, 0.1, 0.16, 0.97, 0.97, 0.62, 0, 0.2, 0, false);
  addBox(group, bodyMat, 0.18, 0.1, 0.16, -0.97, 0.97, 0.62, 0, -0.2, 0, false);

  if (isPlayer) {
    // Rear wing gives the player's coupe its signature silhouette.
    for (const sx of [-1, 1]) {
      addBox(group, darkMat, 0.06, 0.24, 0.12, sx * 0.6, 1.03, -1.94, -0.24, 0, 0, false);
      addBox(group, darkMat, 0.055, 0.17, 0.4, sx * 0.85, 1.2, -1.99, 0, 0, 0, false);
    }
    addBox(group, bodyMat, 1.72, 0.065, 0.36, 0, 1.17, -1.99, -0.08, 0, 0, castShadow);
    // Hood vents and front canards.
    addBox(group, darkMat, 0.34, 0.018, 0.2, 0, 0.886, 1.16, 0.13, 0, 0, false);
    for (const sx of [-1, 1]) {
      addBox(group, darkMat, 0.07, 0.07, 0.3, sx * 0.8, 0.34, 2.14, 0, 0, 0, false);
    }
  }

  if (isTaxi) {
    addBox(group, amberMat, 0.68, 0.2, 0.28, 0, 1.57, -0.32, 0, 0, 0, false);
    addBox(group, darkMat, 0.82, 0.06, 0.32, 0, 1.45, -0.32, 0, 0, 0, false);
  }
  if (isVan) {
    // Roof rack for visual variety.
    for (const rz of [-1.5, 0.2]) addBox(group, darkMat, 1.5, 0.045, 0.06, 0, 1.93, rz, 0, 0, 0, false);
    for (const sx of [-0.72, 0.72]) addBox(group, darkMat, 0.045, 0.07, 1.8, sx, 1.92, -0.65, 0, 0, 0, false);
  }

  // Wheels.
  const wheelMats = { tire: tireMat, rim: rimMat, spoke: chromeMat };
  const radius = isVan ? 0.38 : 0.36;
  const width = 0.26;
  const fl = addWheel(group, -0.86, 1.38, radius, width, wheelMats, isPlayer);
  const fr = addWheel(group, 0.86, 1.38, radius, width, wheelMats, isPlayer);
  const rl = addWheel(group, -0.86, -1.38, radius, width, wheelMats, isPlayer);
  const rr = addWheel(group, 0.86, -1.38, radius, width, wheelMats, isPlayer);

  // Soft grounding blob (cheap AO under each vehicle).
  if (!_blobTex) _blobTex = blobShadowTexture();
  const blobMat = new THREE.MeshBasicMaterial({
    map: _blobTex, transparent: true, depthWrite: false, opacity: 0.62,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 5.1), blobMat);
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.015;
  blob.renderOrder = 2;
  group.add(blob);

  return {
    group, brakeMat, reverseMat, headMat, bodyMat, accentMat,
    wheels: { fl, fr, rl, rr }, fl, fr, rl, rr,
    frontPivots: [fl.pivot, fr.pivot],
    allWheels: [fl, fr, rl, rr],
    wheelRadius: radius,
  };
}

export function setBrakeLights(model, braking, reversing = false) {
  model.brakeMat.emissiveIntensity = braking ? 3.6 : 0.72;
  model.reverseMat.emissiveIntensity = reversing ? 2.6 : 0.0;
}
