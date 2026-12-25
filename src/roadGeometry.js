import { ROADS, JUNCTIONS } from './cityData.js';

const _length = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

function densify(points, step) {
  const dense = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const len = _length(a, b);
    const n = Math.max(1, Math.ceil(len / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      dense.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  dense.push(points[points.length - 1].slice());
  return dense;
}

function makeArcTable(points) {
  const cum = [0];
  for (let i = 1; i < points.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  }
  return cum;
}

function closestOnPolyline(points, x, z) {
  let best = { dist: Infinity, s: 0, px: 0, pz: 0, tx: 0, tz: 1 };
  let acc = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const ax = points[i][0], az = points[i][1];
    const bx = points[i + 1][0], bz = points[i + 1][1];
    const dx = bx - ax, dz = bz - az;
    const l2 = dx * dx + dz * dz;
    const len = Math.sqrt(l2);
    if (len < 1e-9) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    const px = ax + dx * t, pz = az + dz * t;
    const dist = Math.hypot(x - px, z - pz);
    if (dist < best.dist) {
      best = { dist, s: acc + len * t, px, pz, tx: dx / len, tz: dz / len };
    }
    acc += len;
  }
  return best;
}

export function buildRoadNetwork() {
  const net = { roads: {}, junctions: {}, cuts: {}, junctionRoads: {} };

  for (const [jid, j] of Object.entries(JUNCTIONS)) {
    net.junctions[jid] = { ...j, id: jid, roads: [] };
  }
  for (const [rid, r] of Object.entries(ROADS)) {
    for (const jid of r.junctions) {
      if (!net.junctionRoads[jid]) net.junctionRoads[jid] = [];
      net.junctionRoads[jid].push(rid);
      net.junctions[jid].roads.push(rid);
    }
  }
  for (const [jid, j] of Object.entries(net.junctions)) {
    const maxHw = Math.max(...j.roads.map((rid) => ROADS[rid].hw));
    net.cuts[jid] = maxHw + 2.4;
  }

  for (const [rid, def] of Object.entries(ROADS)) {
    const points = densify(def.points, 0.75);
    const cum = makeArcTable(points);
    const road = {
      id: rid, ...def, dense: points, cum, length: cum[cum.length - 1],
      juncS: {}, laneCount: def.lanes.length,
      laneWidth: def.width / (def.lanes.length * 2 + 2 * 0.25),
    };
    for (const jid of def.junctions) {
      const j = JUNCTIONS[jid];
      const hit = closestOnPolyline(points, j.x, j.z);
      road.juncS[jid] = hit.s;
    }
    net.roads[rid] = road;
  }
  return net;
}

export const NET = buildRoadNetwork();

export function roadPointAt(road, s) {
  const L = road.length;
  s = Math.max(0, Math.min(L, s));
  // Dense spacing is nearly uniform; binary search arc table for exactness.
  const cum = road.cum;
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= s) lo = mid; else hi = mid;
  }
  const a = road.dense[lo], b = road.dense[hi];
  const segLen = cum[hi] - cum[lo] || 1;
  const t = (s - cum[lo]) / segLen;
  const x = a[0] + (b[0] - a[0]) * t;
  const z = a[1] + (b[1] - a[1]) * t;
  const tx = (b[0] - a[0]) / segLen, tz = (b[1] - a[1]) / segLen;
  return { x, z, tx, tz };
}

// Point on a travel lane. `sForward` is measured along the road's stored point order.
// `dir` is +1 (forward) or -1 (reverse along the stored centerline).
// Right-hand traffic: right normal of travel direction (fx,fz) is (-fz, fx).
export function lanePoint(road, dir, laneIdx, sForward) {
  const c = roadPointAt(road, sForward);
  const fx = c.tx * dir, fz = c.tz * dir;
  const rx = -fz, rz = fx;
  const off = road.lanes[laneIdx] || road.lanes[0];
  return {
    x: c.x + rx * off, z: c.z + rz * off,
    fx, fz, rx, rz, yaw: Math.atan2(fx, fz),
  };
}

export function laneYaw(road, dir, laneIdx, sForward) {
  return lanePoint(road, dir, laneIdx, sForward).yaw;
}

export function junctionCut(jid) {
  return NET.cuts[jid];
}

export function roadSAtJunction(rid, jid) {
  return NET.roads[rid].juncS[jid];
}

function legEnds(leg) {
  const road = NET.roads[leg.road];
  const dir = leg.dir;
  const laneIdx = leg.lane || 0;
  const sFrom = road.juncS[leg.fromJ] + dir * NET.cuts[leg.fromJ];
  const sTo = road.juncS[leg.toJ] - dir * NET.cuts[leg.toJ];
  const length = Math.abs(sTo - sFrom);
  return { road, dir, laneIdx, sFrom, sTo, length };
}

// Builds a dense closed-loop traffic route from symbolic legs:
//   { road, dir, lane, fromJ, toJ }
// Returns route samples with cumulative distance, per-sample speed limits and
// signal stop points. Consecutive legs are joined with a smooth cubic Bezier.
export function buildRoute(legs) {
  const n = legs.length;
  const legsPrepared = legs.map((leg, i) => {
    const next = legs[(i + 1) % n];
    if (next.fromJ !== leg.toJ) {
      throw new Error(`Route discontinuity: ${leg.toJ} -> ${next.fromJ}`);
    }
    return legEnds(leg);
  });

  const points = [];
  const limits = [];
  const stops = [];
  let sTotal = 0;

  const push = (x, z, limit, force = false) => {
    if (points.length) {
      const last = points[points.length - 1];
      const d = Math.hypot(x - last.x, z - last.z);
      if (d < 1e-4) return;
      if (!force && d < 0.02) return;
      sTotal += d;
    }
    points.push({ x, z, s: sTotal });
    limits.push(limit);
  };

  for (let i = 0; i < n; i++) {
    const leg = legs[i], lp = legsPrepared[i];
    const { road, dir, laneIdx, sFrom, sTo, length } = lp;
    const speedBase = road.speed * (laneIdx > 0 ? 0.86 : 1);
    const count = Math.max(2, Math.round(length / 0.8));
    for (let k = 0; k <= count; k++) {
      const u = k / count;
      const p = lanePoint(road, dir, laneIdx, sFrom + (sTo - sFrom) * u);
      const along = u * length;
      const edge = Math.min(along, length - along);
      const lim = edge < 6 ? Math.min(speedBase, 5.0) : speedBase;
      push(p.x, p.z, lim, k === 0);
    }
    const end = lanePoint(road, dir, laneIdx, sTo);
    const nextLp = legsPrepared[(i + 1) % n];
    const nextStart = lanePoint(nextLp.road, nextLp.dir, nextLp.laneIdx, nextLp.sFrom);

    if (JUNCTIONS[leg.toJ] && JUNCTIONS[leg.toJ].signal) {
      stops.push({
        s: sTotal, junction: leg.toJ,
        axis: road.id === 'avenue' ? 'EW' : 'NS',
      });
    }

    // Cubic Bezier connector through the junction.
    const dist = Math.hypot(nextStart.x - end.x, nextStart.z - end.z);
    const k = Math.max(2.2, dist * 0.42);
    const c1x = end.x + end.fx * k, c1z = end.z + end.fz * k;
    const c2x = nextStart.x - nextStart.fx * k, c2z = nextStart.z - nextStart.fz * k;
    const steps = 14;
    for (let j = 1; j <= steps; j++) {
      const t = j / steps, u = 1 - t;
      const x = u * u * u * end.x + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * nextStart.x;
      const z = u * u * u * end.z + 3 * u * u * t * c1z + 3 * u * t * t * c2z + t * t * t * nextStart.z;
      push(x, z, 4.7, j === steps);
    }
  }

  // If closing connector ended at the first sample, remove the duplicated endpoint.
  if (points.length > 2) {
    const a = points[0], b = points[points.length - 1];
    if (Math.hypot(a.x - b.x, a.z - b.z) < 0.03) {
      points.pop();
      limits.pop();
      sTotal = points[points.length - 1].s;
    }
  }
  points.forEach((p) => { p.s = p.s; });

  const cum = points.map((p) => p.s);
  return { points, limits, stops, cum, length: cum[cum.length - 1] };
}

function wrapS(route, s) {
  const L = route.length;
  s %= L;
  if (s < 0) s += L;
  return s;
}

function findSegment(cum, s) {
  let lo = 0, hi = cum.length - 1;
  if (s <= cum[0]) return 0;
  if (s >= cum[hi]) return hi - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= s) lo = mid; else hi = mid;
  }
  return lo;
}

export function sampleRoute(route, s) {
  s = wrapS(route, s);
  const i = findSegment(route.cum, s);
  const j = (i + 1) % route.points.length;
  const a = route.points[i], b = route.points[j];
  const segLen = (j === 0 ? route.length : b.s) - a.s || 1;
  const localS = s - a.s;
  const t = Math.max(0, Math.min(1, localS / segLen));
  const x = a.x + (b.x - a.x) * t;
  const z = a.z + (b.z - a.z) * t;
  const tx0 = b.x - a.x, tz0 = b.z - a.z;
  const tl = Math.hypot(tx0, tz0) || 1;
  const k = Math.max(0, Math.min(route.limits.length - 1, i));
  return {
    x, z, yaw: Math.atan2(tx0 / tl, tz0 / tl),
    tx: tx0 / tl, tz: tz0 / tl,
    limit: route.limits[i],
    wrappedS: s,
  };
}

// Closest projection of a world point onto a slice of the closed route ahead of `fromS`.
// Returns route distance ahead (d can be negative slightly behind) and signed lateral offset.
export function projectOnRoute(route, fromS, px, pz, behind = 2, ahead = 28) {
  const L = route.length;
  const count = route.points.length;
  const iStart = findSegment(route.cum, wrapS(route, fromS - behind)) - 1;
  let best = null;
  let sAccBase = wrapS(route, fromS - behind);
  // Iterate segments in unwrapped coordinates relative to fromS.
  // Build an index offset so wrap-around is handled cleanly.
  const wrapOffset = Math.floor((fromS - behind) / L);
  const baseArc = (idx) => {
    // unwrapped arc length for point index idx near fromS-behind
    const cyc = Math.floor(idx / count) + wrapOffset;
    const ii = ((idx % count) + count) % count;
    return route.cum[ii] + cyc * L;
  };
  const endArc = fromS + ahead;
  for (let k = -1; k < count + 1; k++) {
    const idx = iStart + k;
    const i0 = ((idx % count) + count) % count;
    const i1 = (i0 + 1) % count;
    let aS = baseArc(idx);
    let bS = aS + ((i1 === 0 ? route.length : route.cum[i1]) - route.cum[i0]);
    if (aS > endArc) break;
    if (aS < fromS - behind - 0.01) continue;
    const ax = route.points[i0].x, az = route.points[i0].z;
    const bx = route.points[i1].x, bz = route.points[i1].z;
    const dx = bx - ax, dz = bz - az;
    const l2 = dx * dx + dz * dz;
    const len = Math.sqrt(l2) || 1e-6;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
    const cx = ax + dx * t, cz = az + dz * t;
    const ds = aS + len * t;
    const d = ds - fromS;
    if (d < -behind || d > ahead) continue;
    const tx = dx / len, tz = dz / len;
    // right vector = (-tz, tx)
    const lat = (px - cx) * (-tz) + (pz - cz) * tx;
    const alongDiff = (px - cx) * tx + (pz - cz) * tz;
    const dist = Math.hypot(px - cx, pz - cz);
    if (!best || dist < best.dist) best = { d, lat, dist, alongDiff, s: ds };
  }
  return best;
}

// Generate lane-aligned recovery points along every street segment.
export function buildRecoveryCandidates() {
  const out = [];
  for (const road of Object.values(NET.roads)) {
    const js = road.junctions.slice().sort((a, b) => road.juncS[a] - road.juncS[b]);
    for (let seg = 0; seg < js.length - 1; seg++) {
      const a = road.juncS[js[seg]] + NET.cuts[js[seg]] + 3.5;
      const b = road.juncS[js[seg + 1]] - NET.cuts[js[seg + 1]] - 3.5;
      if (b - a < 1) continue;
      for (const dir of [1, -1]) {
        for (let lane = 0; lane < road.laneCount; lane++) {
          for (let s = a; s <= b + 0.01; s += 4.5) {
            const p = lanePoint(road, dir, lane, s);
            out.push({ x: p.x, z: p.z, yaw: p.yaw, road: road.id, dir, lane, s, sx: s });
          }
        }
      }
    }
  }
  return out;
}

export function pointInRect(x, z, r) {
  return x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
}

export function angleDelta(from, to) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
export function lerp(a, b, t) { return a + (b - a) * t; }
export function damp(current, target, rate, dt) {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}
export function dampAngle(current, target, rate, dt) {
  return current + angleDelta(current, target) * (1 - Math.exp(-rate * dt));
}
