import * as THREE from 'three';
import { signalStateAt, JUNCTIONS } from './cityData.js';
import {
  NET, buildRoute, sampleRoute, projectOnRoute, angleDelta, clamp,
} from './roadGeometry.js';
import { createCarModel, setBrakeLights } from './carModel.js';

const CAR_FRONT = 2.3;        // distance from route point (stop line) to stopped car centre
const GAP_CENTER = 5.65;      // minimum centre-to-centre gap to the vehicle ahead
const ACCEL = 3.1;
const BRAKE = 5.8;
const COMFORT = 2.9;

const L = (road, dir, lane, fromJ, toJ) => ({ road, dir, lane, fromJ, toJ });

const AVENUE_EAST = (lane) => [
  L('avenue', 1, lane, 'avMaple', 'avOak'),
  L('avenue', 1, lane, 'avOak', 'avHill'),
  L('hill', 1, 0, 'avHill', 'slHill'),
  L('southLoop', -1, 0, 'slHill', 'slOak'),
  L('southLoop', -1, 0, 'slOak', 'slMaple'),
  L('maple', -1, 0, 'slMaple', 'avMaple'),
];

const ROUTE_DEFS = [
  {
    name: 'Avenue East inner', style: 'sedan', color: 0x3a6c8e, accent: 0xe7d8bd, plate: 'AVN-21',
    startFrac: 0.035, speedMul: 1.0, legs: AVENUE_EAST(0),
  },
  {
    name: 'Avenue East outer', style: 'taxi', color: 0xe3ad2f, accent: 0x26282c, plate: 'TAXI-7',
    startFrac: 0.44, speedMul: 0.92, legs: AVENUE_EAST(1),
  },
  {
    name: 'Avenue West', style: 'van', color: 0x4d7d68, accent: 0xeee1c8, plate: 'BAY-44',
    startFrac: 0.035, speedMul: 0.93,
    legs: [
      L('avenue', -1, 0, 'avHill', 'avOak'),
      L('avenue', -1, 0, 'avOak', 'avWest'),
      L('westDr', 1, 0, 'avWest', 'slWest'),
      L('southLoop', 1, 0, 'slWest', 'slHill'),
      L('hill', -1, 0, 'slHill', 'avHill'),
    ],
  },
  {
    name: 'Oak Southbound', style: 'sedan', color: 0xb84e3b, accent: 0xf0e3ca, plate: 'OAK-12',
    startFrac: 0.06, speedMul: 0.98,
    legs: [
      L('oak', 1, 0, 'nlOak', 'avOak'),
      L('oak', 1, 0, 'avOak', 'slOak'),
      L('southLoop', 1, 0, 'slOak', 'slHill'),
      L('hill', -1, 0, 'slHill', 'nlHill'),
      L('northLoop', -1, 0, 'nlHill', 'nlOak'),
    ],
  },
  {
    name: 'Oak Northbound', style: 'hatch', color: 0xd9d2c3, accent: 0x324247, plate: 'OAK-31',
    startFrac: 0.27, speedMul: 0.97,
    legs: [
      L('oak', -1, 0, 'slOak', 'avOak'),
      L('oak', -1, 0, 'avOak', 'nlOak'),
      L('northLoop', -1, 0, 'nlOak', 'nlMaple'),
      L('maple', 1, 0, 'nlMaple', 'slMaple'),
      L('southLoop', 1, 0, 'slMaple', 'slOak'),
    ],
  },
  {
    name: 'Crescent Cruiser', style: 'sedan', color: 0x7b5e8c, accent: 0xf0dfc2, plate: 'CRES-5',
    startFrac: 0.23, speedMul: 0.95,
    legs: [
      L('northLoop', 1, 0, 'nlHill', 'nlEast'),
      L('crescent', 1, 0, 'nlEast', 'avEast'),
      L('crescent', 1, 0, 'avEast', 'slEast'),
      L('southLoop', -1, 0, 'slEast', 'slHill'),
      L('hill', -1, 0, 'slHill', 'nlHill'),
    ],
  },
];

class TrafficCar {
  constructor(scene, def, index) {
    this.name = def.name;
    this.index = index;
    this.route = buildRoute(def.legs);
    this.s = def.startFrac * this.route.length;
    this.speed = 0;
    this.speedMul = def.speedMul;
    this.blocked = false;
    this.braking = false;
    this.stopReason = '';
    this.x = 0; this.z = 0; this.yaw = 0;
    this.vx = 0; this.vz = 0;
    this.steerVisual = 0;
    this.wheelSpin = 0;
    this.model = createCarModel({
      style: def.style, color: def.color, accent: def.accent, plate: def.plate,
      castShadow: true,
    });
    this.model.group.position.y = 0.022;
    scene.add(this.model.group);
    this.place(this.s);
    this.placeOnRoute(def.startFrac * this.route.length);
  }

  place(s) {
    const p = sampleRoute(this.route, s);
    this.x = p.x; this.z = p.z; this.yaw = p.yaw;
    this.model.group.position.set(p.x, 0.022, p.z);
    this.model.group.rotation.y = p.yaw;
  }
  placeOnRoute(s) { this.place(s); }

  update(dt, simTime, signal, player, allCars) {
    const route = this.route;
    const pHere = sampleRoute(route, this.s);

    // Plan for upcoming speed limits and bends: allow comfortable braking distance.
    let target = pHere.limit * this.speedMul;
    for (let d = 2; d <= 30; d += 2.5) {
      const lim = sampleRoute(route, this.s + d).limit * this.speedMul;
      const allowed = Math.sqrt(lim * lim + 2 * COMFORT * d);
      if (allowed < target) target = allowed;
    }
    let reason = 'cruise';

    // Signals: park the front bumper just before the stop line.
    for (const st of route.stops) {
      let dStop = st.s - this.s;
      if (dStop < -0.1) dStop += route.length;
      if (dStop < 0 || dStop > 62) continue;
      const state = signal[st.axis];
      const avail = dStop - CAR_FRONT;
      if (avail < 0) continue; // already past the line
      let mustStop = false;
      if (state === 'red') mustStop = true;
      else if (state === 'yellow') {
        // Go only if stopping would require an uncomfortably hard stop.
        const stopDist = (this.speed * this.speed) / (2 * 5.2) + 2.2;
        mustStop = avail > stopDist - 1.0;
      }
      if (mustStop) {
        const slow = avail <= 0.3 ? 0 : Math.sqrt(2 * COMFORT * (avail - 0.25));
        if (slow < target) { target = slow; reason = `signal-${st.axis}`; }
      }
      break;
    }

    // Vehicles ahead in the same lane corridor (other traffic + the player).
    let bestGap = Infinity, aheadCar = null;
    for (const other of allCars) {
      if (other === this) continue;
      const pr = projectOnRoute(route, this.s, other.x, other.z, 1.5, 30);
      if (pr && Math.abs(pr.lat) < 1.95 && pr.d > -0.2 && pr.d < bestGap) { bestGap = pr.d; aheadCar = other; }
    }
    if (player) {
      const pr = projectOnRoute(route, this.s, player.pos.x, player.pos.z, 1.5, 30);
      if (pr && Math.abs(pr.lat) < 2.0 && pr.d > -0.2 && pr.d < bestGap) { bestGap = pr.d; aheadCar = 'player'; }
    }
    if (aheadCar) {
      const avail = bestGap - GAP_CENTER;
      const slow = avail <= 0.15 ? 0 : Math.sqrt(2 * 3.0 * (avail - 0.05));
      if (slow < target) { target = slow; reason = aheadCar === 'player' ? 'player-ahead' : 'car-ahead'; }
    }

    target = Math.max(0, target);
    this.blocked = reason !== 'cruise';
    this.stopReason = target < 0.15 ? reason : 'cruise';

    // Longitudinal controller.
    if (target > this.speed) {
      this.speed = Math.min(target, this.speed + ACCEL * dt);
    } else {
      this.speed = Math.max(target, this.speed - BRAKE * dt);
    }
    if (this.speed < 0.08 && target < 0.2) this.speed = 0;
    if (reason === 'cruise' && this.speed > 14.5) this.speed = Math.max(12, this.speed - BRAKE * dt);

    this.braking = target < this.speed - 0.15 || (this.speed < 0.12 && target < 0.2);
    this.s += this.speed * dt;
    if (this.s >= route.length) this.s -= route.length;
    if (this.s < 0) this.s += route.length;

    const p = sampleRoute(route, this.s);
    this.x = p.x; this.z = p.z; this.yaw = p.yaw;
    this.vx = Math.sin(p.yaw) * this.speed;
    this.vz = Math.cos(p.yaw) * this.speed;

    // Visuals: body, steering, wheels and brake lamps.
    const g = this.model.group;
    g.position.set(p.x, 0.022, p.z);
    g.rotation.y = p.yaw;
    const pAhead = sampleRoute(route, this.s + 2.4);
    const steer = clamp(angleDelta(p.yaw, pAhead.yaw) * 1.1, -0.55, 0.55);
    this.steerVisual += (steer - this.steerVisual) * Math.min(1, dt * 8);
    this.model.fl.pivot.rotation.y = this.steerVisual;
    this.model.fr.pivot.rotation.y = this.steerVisual;
    this.wheelSpin += (this.speed * dt) / this.model.wheelRadius;
    for (const w of this.model.allWheels) w.wheel.rotation.x = this.wheelSpin;
    setBrakeLights(this.model, this.braking, false);
  }

  getObstacle() {
    return {
      type: 'box', x: this.x, z: this.z, yaw: this.yaw,
      hx: 0.93, hz: 2.15, vx: this.vx, vz: this.vz, boundR: 2.35,
    };
  }
}

export class TrafficSystem {
  constructor(scene) {
    this.cars = [];
    ROUTE_DEFS.forEach((def, i) => this.cars.push(new TrafficCar(scene, def, i)));
    this.obstacles = [];
    this.lastSignal = null;
    this._refreshObstacles();
  }

  _refreshObstacles() {
    this.obstacles = this.cars.map((c) => c.getObstacle());
  }

  update(dt, simTime, player) {
    const signal = signalStateAt(simTime);
    this.lastSignal = signal;
    for (const car of this.cars) car.update(dt, simTime, signal, player, this.cars);
    this._refreshObstacles();
  }

  getDebug() {
    return this.cars.map((c) => ({
      name: c.name, x: +c.x.toFixed(2), z: +c.z.toFixed(2), s: +c.s.toFixed(1),
      speed: +c.speed.toFixed(2), reason: c.stopReason, routeLen: +c.route.length.toFixed(1),
      stops: c.route.stops.map((s) => ({ s: +s.s.toFixed(1), axis: s.axis })),
    }));
  }
}
