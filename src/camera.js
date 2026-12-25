import * as THREE from 'three';
import { angleDelta, clamp, damp, dampAngle } from './roadGeometry.js';

// Is a camera point inside (or within `margin` of) a tall static obstacle?
function pointBlocked(x, y, z, colliders, margin) {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (!c.tall) continue;
    const dx = x - c.x, dz = z - c.z;
    const r = c.boundR + margin + 0.2;
    if (dx * dx + dz * dz > r * r) continue;
    if (c.type === 'circle') {
      if (Math.hypot(dx, dz) < c.r + margin) return true;
    } else {
      const cy = Math.cos(c.yaw || 0), sy = Math.sin(c.yaw || 0);
      const lx = dx * cy - dz * sy;
      const lz = dx * sy + dz * cy;
      if (Math.abs(lx) < c.hx + margin && Math.abs(lz) < c.hz + margin) return true;
    }
  }
  return false;
}

export class ChaseCamera {
  constructor(camera, colliders) {
    this.camera = camera;
    this.colliders = colliders;
    this.yaw = 0;
    this.dist = 6.7;
    this.pos = new THREE.Vector3(0, 3, -8);
    this.look = new THREE.Vector3();
    this.occ = 1;          // smoothed obstruction multiplier (1 = fully out)
    this.occTarget = 1;
    this.shake = 0;
    this.lastImpactSerial = -1;
    this.baseFov = 58;
    this._desired = new THREE.Vector3();
    this._lookTarget = new THREE.Vector3();
    this._posTarget = new THREE.Vector3();
  }

  // Compute orbit target values for the current player state.
  _targets(player) {
    const speed = player.speed;
    const vLong = player.vLong;
    const reversing = vLong < -0.35;
    const fx = Math.sin(player.yaw), fz = Math.cos(player.yaw);

    // Follow the body heading; during fast forward slides blend a little toward
    // the velocity heading so drifts read clearly without the camera whipping.
    let yawTarget = player.yaw;
    if (!reversing && speed > 3.5) {
      const velYaw = Math.atan2(player.vx, player.vz);
      const slip = angleDelta(player.yaw, velYaw);
      const blend = clamp((speed - 3.5) / 16, 0, 1) * 0.42;
      yawTarget = player.yaw + clamp(slip, -0.7, 0.7) * blend;
    }
    // Reversing keeps the camera behind the car's nose (no 180° flip); it just
    // backs off a little further and lifts to keep the tail in view.
    const dist = 6.7 + clamp(speed / 31, 0, 1) * 1.55 + (reversing ? 0.55 : 0);
    const height = 2.82 + clamp(speed / 31, 0, 1) * 0.34 + (reversing ? 0.32 : 0);
    const ahead = reversing ? -0.6 : 2.1 + clamp(speed * 0.115, 0, 3.3);
    this._lookTarget.set(
      player.pos.x + fx * ahead,
      player.y + 1.18 + (reversing ? 0.1 : 0),
      player.pos.z + fz * ahead,
    );
    return { yawTarget, dist, height, reversing };
  }

  snap(player) {
    const t = this._targets(player);
    this.yaw = t.yawTarget;
    this.dist = t.dist;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    this.pos.set(player.pos.x - fx * t.dist, player.y + t.height, player.pos.z - fz * t.dist);
    this.look.copy(this._lookTarget);
    this.occ = 1; this.occTarget = 1;
    this.shake = 0;
    this.lastImpactSerial = player.impactSerial;
    this.apply();
  }

  update(dt, player) {
    const t = this._targets(player);
    this.yaw = dampAngle(this.yaw, t.yawTarget, t.reversing ? 5.5 : 6.8, dt);
    this.dist = damp(this.dist, t.dist, 3.2, dt);

    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    // Pivot around a point slightly above the car so tall obstacles are checked
    // from the car's shoulder outward toward the desired camera position.
    const px = player.pos.x, pz = player.pos.z;
    const targetY = player.y + 1.3;
    this._desired.set(px - fx * this.dist, player.y + t.height, pz - fz * this.dist);

    // Analytic obstruction pull-in: march from the car out to the desired spot
    // and stop just before entering a tall collider (with a margin).
    const margin = 0.55;
    let allowed = 1;
    const steps = 22;
    for (let i = 1; i <= steps; i++) {
      const f = i / steps;
      const cx = px + (this._desired.x - px) * f;
      const cy = targetY + (this._desired.y - targetY) * f;
      const cz = pz + (this._desired.z - pz) * f;
      if (pointBlocked(cx, cy, cz, this.colliders, margin)) {
        allowed = Math.max(0.16, (i - 1) / steps - 0.03);
        break;
      }
    }
    this.occTarget = allowed;
    // Pull in quickly to avoid clipping; ease back out gently once clear.
    const rate = this.occTarget < this.occ ? 20 : 2.6;
    this.occ = damp(this.occ, this.occTarget, rate, dt);

    const ox = px + (this._desired.x - px) * this.occ;
    const oz = pz + (this._desired.z - pz) * this.occ;
    // When pulled in, keep the camera from dropping into the car roof.
    const lift = (1 - this.occ) * 0.7;
    const oy = targetY + (this._desired.y - targetY) * this.occ + lift;
    this._posTarget.set(ox, oy, oz);

    // Smooth follow. Higher rate when pulled in so it never lags inside a wall.
    const follow = this.occ < 0.85 ? 18 : 10.5;
    this.pos.x = damp(this.pos.x, this._posTarget.x, follow, dt);
    this.pos.y = damp(this.pos.y, this._posTarget.y, 9, dt);
    this.pos.z = damp(this.pos.z, this._posTarget.z, follow, dt);
    // Hard safety clamp: if the smoothed position still sits in a collider,
    // project it back along the segment toward the car.
    if (pointBlocked(this.pos.x, this.pos.y, this.pos.z, this.colliders, 0.3)) {
      for (let f = 0.92; f >= 0.16; f -= 0.06) {
        const cx = px + (this.pos.x - px) * f;
        const cz = pz + (this.pos.z - pz) * f;
        if (!pointBlocked(cx, this.pos.y, cz, this.colliders, 0.35)) {
          this.pos.x = cx; this.pos.z = cz;
          break;
        }
      }
    }
    this.look.x = damp(this.look.x, this._lookTarget.x, 11, dt);
    this.look.y = damp(this.look.y, this._lookTarget.y, 9, dt);
    this.look.z = damp(this.look.z, this._lookTarget.z, 11, dt);

    // Impact shake: a quick decaying jolt on hard hits.
    if (player.impactSerial !== this.lastImpactSerial) {
      this.lastImpactSerial = player.impactSerial;
      const mag = clamp((player.lastImpact - 1.5) / 9, 0.12, 1);
      this.shake = Math.max(this.shake, mag * 0.34);
    }
    this.shake = Math.max(0, this.shake - dt * (0.7 + this.shake * 4.5));

    // Gentle speed-based field of view.
    const targetFov = this.baseFov + clamp(player.speed / 31, 0, 1) * 7;
    if (Math.abs(this.camera.fov - targetFov) > 0.02) {
      this.camera.fov = damp(this.camera.fov, targetFov, 3.2, dt);
      this.camera.updateProjectionMatrix();
    }
    this.apply();
  }

  apply() {
    const s = this.shake;
    const t = performance.now() * 0.001;
    const sx = s > 0.001 ? Math.sin(t * 57.3) * s : 0;
    const sy = s > 0.001 ? Math.sin(t * 71.1 + 1.3) * s * 0.8 : 0;
    this.camera.position.set(this.pos.x + sx, this.pos.y + sy, this.pos.z);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.look.x + sx * 0.35, this.look.y + sy * 0.35, this.look.z);
  }
}
