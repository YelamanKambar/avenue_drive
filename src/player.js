import * as THREE from 'three';
import { CAR_DIMS, createCarModel, setBrakeLights } from './carModel.js';
import { clamp, lerp, damp } from './roadGeometry.js';

const MAX_FORWARD = 31.5;      // m/s (~113 km/h)
const MAX_REVERSE = 8.6;       // m/s (~31 km/h)
const BRAKE_DECEL = 14.5;      // m/s^2
const HANDBRAKE_DECEL = 6.0;
const WHEELBASE = CAR_DIMS.wheelbase;

export class PlayerCar {
  constructor(scene, world) {
    this.world = world;
    this.model = createCarModel({ style: 'player', color: 0xe85b2a, accent: 0xf6e7c8, plate: 'SUN-24' });
    this.group = this.model.group;
    scene.add(this.group);

    this.pos = new THREE.Vector3();
    this.y = 0.03;
    this.yaw = 0;
    this.vx = 0; this.vz = 0;
    this.vLong = 0; this.vLat = 0;
    this.omega = 0;
    this.steerAngle = 0;
    this.steerTarget = 0;
    this.driveDir = 1;
    this.wheelSpin = 0;
    this.brakingLight = false;
    this.reversingLight = false;
    this.handbrake = false;
    this.isBraking = false;
    this.hold = false;
    this.lastImpact = 0;
    this.impactSerial = 0;
    this.recoverSerial = 0;
  }

  resetAt(x, z, yaw) {
    this.pos.set(x, 0, z);
    this.yaw = yaw;
    this.vx = this.vz = 0;
    this.vLong = this.vLat = 0;
    this.omega = 0;
    this.steerAngle = 0; this.steerTarget = 0;
    this.driveDir = 1;
    this.wheelSpin = 0;
    this.brakingLight = false; this.reversingLight = false; this.isBraking = false; this.hold = false;
    this.y = this.world.groundHeightAt(x, z) + 0.03;
    this.syncVisual(0);
  }

  get speed() { return Math.hypot(this.vx, this.vz); }
  get speedKmh() { return this.speed * 3.6; }
  get gear() { return this.vLong < -0.25 ? 'R' : 'D'; }

  step(dt, controls, trafficObstacles) {
    const { throttle, brake, steer, handbrake, wEdge, sEdge } = controls;
    this.handbrake = !!handbrake;

    // Engaging reverse requires a fresh press while the car is already stopped:
    // holding S through a stop only holds the car, so waiting at a light can
    // never turn into an accidental reverse.
    if (sEdge && this.vLong <= 0.02) this.driveDir = -1;
    if (wEdge && this.vLong >= -0.02) this.driveDir = 1;

    // Local velocity relative to the current body heading.
    let fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    let rx = -fz, rz = fx;
    let vLong = this.vx * fx + this.vz * fz;
    let vLat = this.vx * rx + this.vz * rz;

    let braking = 0;
    let hold = false;
    let engine = 0;
    const pressingW = throttle && !brake;
    const pressingS = brake && !throttle;

    // Symmetric to the brake-to-hold rule: holding accelerate while reversing
    // brakes down to a stop, then pulls away forward again without a re-press.
    if (this.driveDir === -1 && pressingW && vLong >= -0.02) this.driveDir = 1;

    if (this.driveDir === 1) {
      if (pressingW) {
        if (vLong < -0.02) braking = BRAKE_DECEL;
        else engine = 10.2 * (1 - Math.pow(clamp(vLong / MAX_FORWARD, 0, 1), 2.2));
      } else if (pressingS) {
        if (vLong > 0.02) braking = BRAKE_DECEL;
        else { vLong = 0; hold = true; }
      } else if (throttle && brake) {
        hold = true; vLong = 0;
      }
    } else {
      if (pressingS) {
        if (vLong > 0.02) braking = BRAKE_DECEL;
        else engine = -5.9 * (1 - Math.pow(clamp(-vLong / MAX_REVERSE, 0, 1), 1.6));
      } else if (pressingW) {
        if (vLong < -0.02) braking = BRAKE_DECEL;
        else { vLong = 0; hold = true; }
      } else if (throttle && brake) {
        hold = true; vLong = 0;
      }
    }

    if (braking > 0) {
      const dv = braking * dt;
      if (vLong > 0) vLong = Math.max(0, vLong - dv);
      else if (vLong < 0) vLong = Math.min(0, vLong + dv);
    } else if (!hold) {
      vLong += engine * dt;
      // Rolling resistance + aerodynamic drag; releasing the throttle coasts.
      const drag = 0.42 + 0.0027 * vLong * Math.abs(vLong);
      if (Math.abs(vLong) <= drag * dt) vLong = 0;
      else vLong -= Math.sign(vLong) * drag * dt;
    } else {
      vLong = 0;
    }

    if (handbrake) {
      const dv = HANDBRAKE_DECEL * dt;
      if (Math.abs(vLong) <= dv) vLong = 0;
      else vLong -= Math.sign(vLong) * dv;
    }
    vLong = clamp(vLong, -MAX_REVERSE, MAX_FORWARD);
    if (Math.abs(vLong) < 0.025 && !engine) vLong = 0;

    // Progressive, speed-sensitive steering. The front wheels ease to the target.
    const speedAbs = Math.abs(vLong);
    const maxSteer = Math.max(0.085, 0.62 / (1 + speedAbs * 0.22));
    this.steerTarget = steer * maxSteer;
    const steerRate = Math.abs(steer) > 0.01 ? 3.9 : 4.8;
    const steerDiff = this.steerTarget - this.steerAngle;
    this.steerAngle += clamp(steerDiff, -steerRate * dt, steerRate * dt);

    // Lateral tyre grip. Handbrake lowers rear grip so the tail steps out.
    let grip = lerp(9.4, 6.2, clamp(speedAbs / 28, 0, 1));
    if (handbrake) grip = 1.18;
    vLat *= Math.exp(-grip * dt);
    if (Math.abs(vLat) < 0.018) vLat = 0;

    // Yaw from bicycle geometry; drifts get extra rotation and slower response.
    const drifting = handbrake && speedAbs > 3.0;
    const targetOmega = -(vLong / WHEELBASE) * Math.tan(this.steerAngle) * (drifting ? 1.85 : 1.0);
    const yawResponse = handbrake ? 3.0 : 10.5;
    this.omega = damp(this.omega, targetOmega, yawResponse, dt);
    this.omega = clamp(this.omega, -2.25, 2.25);
    if (Math.abs(vLong) < 0.04 && !handbrake) this.omega = damp(this.omega, 0, 18, dt);

    // Rebuild world velocity in the pre-rotation frame, then rotate the body.
    // Keeping world velocity fixed while yaw changes is what produces a slide;
    // lateral grip then pulls the velocity back in line with the body.
    this.vx = fx * vLong + rx * vLat;
    this.vz = fz * vLong + rz * vLat;
    this.pos.x += this.vx * dt;
    this.pos.z += this.vz * dt;
    this.yaw += this.omega * dt;
    if (this.yaw > Math.PI) this.yaw -= Math.PI * 2;
    if (this.yaw < -Math.PI) this.yaw += Math.PI * 2;

    // Keep local values cached for HUD and next step.
    this.vLong = vLong; this.vLat = vLat;
    this.isBraking = braking > 0;
    this.hold = hold;

    this.resolveCollisions(trafficObstacles);
    this.vLong = this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw);
    this.vLat = this.vx * -Math.cos(this.yaw) + this.vz * Math.sin(this.yaw);

    const targetY = this.world.groundHeightAt(this.pos.x, this.pos.z) + 0.03;
    this.y = damp(this.y, targetY, 16, dt);

    this.brakingLight = braking > 0 || handbrake || (hold && ((this.driveDir === 1 && pressingS) || (this.driveDir === -1 && pressingW)));
    this.reversingLight = vLong < -0.2;
    this.wheelSpin += (vLong * dt) / CAR_DIMS.wheelRadius;
    this.syncVisual();
  }

  syncVisual(dt = 1) {
    this.group.position.set(this.pos.x, this.y, this.pos.z);
    this.group.rotation.y = this.yaw;
    const m = this.model;
    m.fl.pivot.rotation.y = -this.steerAngle;
    m.fr.pivot.rotation.y = -this.steerAngle;
    for (const w of m.allWheels) w.wheel.rotation.x = this.wheelSpin;
    setBrakeLights(m, this.brakingLight, this.reversingLight);
  }

  resolveCollisions(trafficObstacles) {
    const r = CAR_DIMS.circleRadius;
    const offsets = CAR_DIMS.circleOffsets;
    let worstImpact = 0;
    const cols = this.world.colliders;

    for (let iter = 0; iter < 3; iter++) {
      const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
      for (const off of offsets) {
        for (let pass = 0; pass < 2; pass++) {
          let list, count;
          if (pass === 0) { list = cols; count = list.length; }
          else { list = trafficObstacles; count = list ? list.length : 0; }
          for (let i = 0; i < count; i++) {
            const col = list[i];
            const cx = this.pos.x + fx * off;
            const cz = this.pos.z + fz * off;
            const dx = cx - col.x, dz = cz - col.z;
            const broad = (col.boundR || Math.hypot(col.hx || 0, col.hz || 0)) + r + 0.5;
            if (dx * dx + dz * dz > broad * broad) continue;

            let nx, nz, pen;
            if (col.type === 'circle') {
              const d = Math.hypot(dx, dz);
              const maxD = r + col.r;
              if (d >= maxD) continue;
              if (d < 1e-5) { nx = 1; nz = 0; } else { nx = dx / d; nz = dz / d; }
              pen = maxD - d;
            } else {
              const cy = Math.cos(col.yaw || 0), sy = Math.sin(col.yaw || 0);
              const lx = dx * cy - dz * sy;
              const lz = dx * sy + dz * cy;
              const qx = clamp(lx, -col.hx, col.hx);
              const qz = clamp(lz, -col.hz, col.hz);
              let ox = lx - qx, oz = lz - qz;
              let ld = Math.hypot(ox, oz);
              let lnx, lnz;
              if (ld < 1e-6) {
                // Circle centre is inside the box: exit through the nearest face.
                const px = col.hx - Math.abs(lx), pz = col.hz - Math.abs(lz);
                if (px < pz) { lnx = Math.sign(lx) || 1; lnz = 0; pen = px + r; }
                else { lnx = 0; lnz = Math.sign(lz) || 1; pen = pz + r; }
              } else {
                if (ld >= r) continue;
                lnx = ox / ld; lnz = oz / ld;
                pen = r - ld;
              }
              nx = lnx * cy + lnz * sy;
              nz = -lnx * sy + lnz * cy;
            }

            // Positional correction.
            this.pos.x += nx * pen;
            this.pos.z += nz * pen;

            // Velocity response at the contact point.
            const rvx = this.vx - (col.vx || 0);
            const rvz = this.vz - (col.vz || 0);
            const vn = rvx * nx + rvz * nz;
            if (vn < 0) {
              const j = -(1 + 0.12) * vn;
              this.vx += nx * j;
              this.vz += nz * j;
              // Slight tangential scrub so scraping a wall costs a little speed.
              const tx = -nz, tz = nx;
              const vt = this.vx * tx + this.vz * tz;
              this.vx -= tx * vt * 0.045;
              this.vz -= tz * vt * 0.045;
              // Torque from off-centre contact helps the nose glance away.
              const relx = fx * off - nx * r;
              const relz = fz * off - nz * r;
              const torque = relz * nx - relx * nz;
              this.omega = clamp(this.omega + clamp(torque * (-vn) * 0.055, -1.2, 1.2), -2.25, 2.25);
              worstImpact = Math.max(worstImpact, -vn);
            }
          }
        }
      }
    }

    if (worstImpact > 0.5) {
      this.lastImpact = worstImpact;
      this.impactSerial++;
    }
  }

  // Finds a clear lane-aligned point near the car and resets there.
  recover(candidates, trafficList) {
    const scored = candidates.map((c) => {
      const dx = c.x - this.pos.x, dz = c.z - this.pos.z;
      const headingPenalty = Math.abs(Math.atan2(Math.sin(c.yaw - this.yaw), Math.cos(c.yaw - this.yaw))) * 4.5;
      return { c, score: Math.hypot(dx, dz) + headingPenalty };
    }).sort((a, b) => a.score - b.score);

    let chosen = null;
    // First pass: clear of static objects and traffic. Second pass ignores traffic
    // only as a last resort so recovery never fails next to a wall.
    for (let pass = 0; pass < 2 && !chosen; pass++) {
      for (const { c } of scored) {
        if (pass === 0 && this.isBlockedByTraffic(c, trafficList)) continue;
        if (this.isPoseClear(c.x, c.z, c.yaw, 0.12)) { chosen = c; break; }
      }
    }
    if (!chosen) chosen = scored[0]?.c;
    if (!chosen) return false;
    this.resetAt(chosen.x, chosen.z, chosen.yaw);
    this.recoverSerial++;
    return true;
  }

  isBlockedByTraffic(c, trafficList) {
    if (!trafficList) return false;
    for (const t of trafficList) {
      if (Math.hypot(t.x - c.x, t.z - c.z) < 5.2) return true;
    }
    return false;
  }

  isPoseClear(x, z, yaw, margin = 0.1) {
    const r = CAR_DIMS.circleRadius + margin;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    for (const off of CAR_DIMS.circleOffsets) {
      const cx = x + fx * off, cz = z + fz * off;
      for (const col of this.world.colliders) {
        if (col.noRecover) continue;
        const dx = cx - col.x, dz = cz - col.z;
        const broad = (col.boundR || Math.hypot(col.hx || 0, col.hz || 0)) + r + 0.3;
        if (dx * dx + dz * dz > broad * broad) continue;
        if (col.type === 'circle') {
          if (Math.hypot(dx, dz) < r + col.r) return false;
        } else {
          const cy = Math.cos(col.yaw || 0), sy = Math.sin(col.yaw || 0);
          const lx = dx * cy - dz * sy;
          const lz = dx * sy + dz * cy;
          const qx = clamp(lx, -col.hx, col.hx), qz = clamp(lz, -col.hz, col.hz);
          if (Math.hypot(lx - qx, lz - qz) < r) return false;
        }
      }
    }
    return true;
  }
}
