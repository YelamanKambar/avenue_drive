// Shared city coordinates. Rendering, traffic routes, collisions, deliveries and
// the minimap all read from this single description of the district.

function cubicBezier(p0, p1, p2, p3, steps) {
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const x = u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0];
    const z = u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1];
    out.push([x, z]);
  }
  return out;
}

// Sweeping eastern edge of the district: a smooth C-shaped crescent.
const crescentNorth = cubicBezier([104, -72], [130, -65.5], [138, -42], [138, 0], 28);
const crescentSouth = cubicBezier([138, 0], [138, 42], [130, 65.5], [104, 72], 28).slice(1);
const CRESCENT_POINTS = crescentNorth.concat(crescentSouth);

export const WORLD_BOUNDS = { minX: -120, maxX: 151, minZ: -85, maxZ: 85 };

export const ROADS = {
  avenue: {
    name: 'Meridian Avenue', kind: 'avenue', width: 13, hw: 6.5, lanes: [1.6, 4.8],
    speed: 12.5, points: [[-108, 0], [138, 0]],
    junctions: ['avWest', 'avMaple', 'avOak', 'avHill', 'avEast'],
  },
  maple: {
    name: 'Maple Street', kind: 'street', width: 8.6, hw: 4.3, lanes: [2.15],
    speed: 9.0, points: [[-58, -72], [-58, 72]],
    junctions: ['nlMaple', 'libMaple', 'avMaple', 'mktMaple', 'slMaple'],
  },
  oak: {
    name: 'Oak Street', kind: 'street', width: 8.6, hw: 4.3, lanes: [2.15],
    speed: 9.0, points: [[0, -72], [0, 72]],
    junctions: ['nlOak', 'libOak', 'avOak', 'mktOak', 'slOak'],
  },
  hill: {
    name: 'Hill Street', kind: 'street', width: 8.6, hw: 4.3, lanes: [2.15],
    speed: 9.0, points: [[58, -72], [58, 72]],
    junctions: ['nlHill', 'libHill', 'avHill', 'slHill'],
  },
  northLoop: {
    name: 'North Loop', kind: 'street', width: 8.6, hw: 4.3, lanes: [2.15],
    speed: 9.0, points: [[-108, -72], [104, -72]],
    junctions: ['nlWest', 'nlMaple', 'nlOak', 'nlHill', 'nlEast'],
  },
  southLoop: {
    name: 'South Loop', kind: 'street', width: 8.6, hw: 4.3, lanes: [2.15],
    speed: 9.0, points: [[-108, 72], [104, 72]],
    junctions: ['slWest', 'slMaple', 'slOak', 'slHill', 'slEast'],
  },
  westDr: {
    name: 'West Drive', kind: 'street', width: 8.6, hw: 4.3, lanes: [2.15],
    speed: 9.5, points: [[-108, -72], [-108, 72]],
    junctions: ['nlWest', 'avWest', 'mktWest', 'slWest'],
  },
  crescent: {
    name: 'Crescent Drive', kind: 'crescent', width: 9.0, hw: 4.5, lanes: [2.25],
    speed: 10.5, points: CRESCENT_POINTS,
    junctions: ['nlEast', 'avEast', 'slEast'],
  },
  library: {
    name: 'Library Lane', kind: 'lane', width: 7.8, hw: 3.9, lanes: [1.95],
    speed: 8.0, points: [[-58, -36], [58, -36]],
    junctions: ['libMaple', 'libOak', 'libHill'],
  },
  market: {
    name: 'Market Street', kind: 'lane', width: 8.0, hw: 4.0, lanes: [2.0],
    speed: 8.0, points: [[-108, 36], [0, 36]],
    junctions: ['mktWest', 'mktMaple', 'mktOak'],
  },
};

export const JUNCTIONS = {
  nlWest: { x: -108, z: -72, name: 'North Loop / West Drive' },
  nlMaple: { x: -58, z: -72, name: 'North Loop / Maple' },
  nlOak: { x: 0, z: -72, name: 'North Loop / Oak' },
  nlHill: { x: 58, z: -72, name: 'North Loop / Hill' },
  nlEast: { x: 104, z: -72, name: 'North Loop / Crescent' },

  libMaple: { x: -58, z: -36, name: 'Library / Maple' },
  libOak: { x: 0, z: -36, name: 'Library / Oak' },
  libHill: { x: 58, z: -36, name: 'Library / Hill' },

  avWest: { x: -108, z: 0, name: 'Meridian / West Drive' },
  avMaple: { x: -58, z: 0, name: 'Meridian / Maple' },
  avOak: { x: 0, z: 0, name: 'Clock Square Crossing', signal: true },
  avHill: { x: 58, z: 0, name: 'Meridian / Hill' },
  avEast: { x: 138, z: 0, name: 'Meridian / Crescent' },

  mktWest: { x: -108, z: 36, name: 'Market / West Drive' },
  mktMaple: { x: -58, z: 36, name: 'Market / Maple' },
  mktOak: { x: 0, z: 36, name: 'Market / Oak' },

  slWest: { x: -108, z: 72, name: 'South Loop / West Drive' },
  slMaple: { x: -58, z: 72, name: 'South Loop / Maple' },
  slOak: { x: 0, z: 72, name: 'South Loop / Oak' },
  slHill: { x: 58, z: 72, name: 'South Loop / Hill' },
  slEast: { x: 104, z: 72, name: 'South Loop / Crescent' },
};

// The single fully signal-controlled junction (Meridian Avenue x Oak Street).
export const SIGNAL_CYCLE = [
  { EW: 'green', NS: 'red', dur: 10 },
  { EW: 'yellow', NS: 'red', dur: 2.5 },
  { EW: 'red', NS: 'red', dur: 1 },
  { EW: 'red', NS: 'green', dur: 10 },
  { EW: 'red', NS: 'yellow', dur: 2.5 },
  { EW: 'red', NS: 'red', dur: 1 },
];
export const SIGNAL_OFFSET = 3.0;

export function signalStateAt(simTime) {
  let t = (simTime + SIGNAL_OFFSET) % 27;
  if (t < 0) t += 27;
  let acc = 0;
  for (let i = 0; i < SIGNAL_CYCLE.length; i++) {
    const p = SIGNAL_CYCLE[i];
    if (t < acc + p.dur) return { EW: p.EW, NS: p.NS, phase: i, remaining: acc + p.dur - t };
    acc += p.dur;
  }
  return { EW: 'green', NS: 'red', phase: 0, remaining: 0 };
}

export const SPAWN = { x: -60.15, z: -51.5, yaw: 0 };

// Bay local axes: +Z is the long axis. Half extents hx (width) and hz (length).
export const DESTINATIONS = [
  {
    id: 'market',
    name: 'Corner Market',
    district: 'Market Row',
    color: '#ffb347',
    bay: { x: -18.5, z: 25.0, hx: 1.95, hz: 3.25, yaw: 0 },
    lot: { x0: -42.6, z0: 10.1, x1: -7.9, z1: 28.9 },
    entrance: { x: -29.5, z: 10.1, w: 8.0, roadZ: 9.5 },
    hint: 'Roll onto Meridian Avenue, then turn right into the Corner Market lot.',
  },
  {
    id: 'books',
    name: 'Crescent Books',
    district: 'East Crescent',
    color: '#ffcf6e',
    bay: { x: 103.8, z: -48.4, hx: 1.95, hz: 3.25, yaw: Math.PI / 2 },
    lot: { x0: 72.5, z0: -64.6, x1: 110.4, z1: -41.8 },
    entrance: { x: 88.5, z: -64.6, w: 8.0, roadZ: -64.9 },
    hint: 'Take North Loop east. The lot entrance is on the south side before the Crescent.',
  },
  {
    id: 'depot',
    name: 'Riverside Depot',
    district: 'South Loop',
    color: '#ffb347',
    bay: { x: 103.8, z: 52.0, hx: 1.95, hz: 3.25, yaw: Math.PI / 2 },
    lot: { x0: 72.5, z0: 42.2, x1: 110.4, z1: 64.6 },
    entrance: { x: 88.5, z: 64.6, w: 8.0, roadZ: 64.9 },
    hint: 'Follow South Loop east from Hill Street. The depot lot is on the north side.',
  },
];

export const LANDMARKS = {
  gas: { x: -77.5, z: -23.5, label: 'Sol Station' },
  clock: { x: -46.8, z: -17.0, label: 'Clock Tower' },
  park: { x: 29, z: 37, label: 'Alder Park' },
  depot: { x: 89, z: 25, label: 'Riverside' },
};

export const DISTRICT = {
  label: 'Alder Bay',
  tagline: 'Late afternoon deliveries',
};
