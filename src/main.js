import * as THREE from 'three';
import {
  DESTINATIONS, SPAWN, signalStateAt,
} from './cityData.js';
import { buildCity } from './city.js';
import { buildRecoveryCandidates, clamp } from './roadGeometry.js';
import { PlayerCar } from './player.js';
import { CAR_DIMS } from './carModel.js';
import { TrafficSystem } from './traffic.js';
import { ChaseCamera } from './camera.js';
import { Input } from './input.js';
import { Hud, fmtTime } from './hud.js';

const STEP = 1 / 60;                  // fixed simulation timestep
const MAX_FRAME_DELTA = 0.1;          // clamp long frames (tab switches, hitches)
const DPR_CAP = 1.6;                  // pixel-ratio cap for modest GPU cost
const DELIVERY_DWELL = 0.7;           // seconds fully inside bay + nearly still
const STILL_SPEED = 0.6;              // m/s (~2 km/h) counts as nearly stationary
const BAY_TOLERANCE = 0.04;           // metres of slack on the painted bay edge
const HINT_KEY = 'avenueDrive.hintDismissed.v1';
const PLAY_BOUNDS = { x0: -114.2, x1: 145.2, z0: -79.6, z1: 79.6 };

function boot() {
  const canvas = document.getElementById('scene');
  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: true, powerPreference: 'high-performance', alpha: false, stencil: false,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_CAP));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf1bd91);
  const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.12, 760);

  // World, vehicles, camera, input.
  const world = buildCity(scene);
  const player = new PlayerCar(scene, world);
  const traffic = new TrafficSystem(scene);
  const chase = new ChaseCamera(camera, world.colliders);
  const recoveryCandidates = buildRecoveryCandidates();
  const input = new Input(window);

  // Delivery state machine.
  const delivery = {
    index: 0, tripTime: 0, dwell: 0, progress: 0, completed: 0, history: [],
  };
  const state = {
    ready: false, paused: false, insideBay: false,
  };

  const hud = new Hud({
    world,
    onResume: () => setPaused(false),
    onToggleHint: () => toggleHint(),
    onDismissHint: () => setHintVisible(false, true),
  });

  function setPaused(paused) {
    if (state.paused === paused) return;
    state.paused = paused;
    input.clear();
    accumulator = 0;
    if (paused) {
      const dest = DESTINATIONS[delivery.index];
      hud.setPaused(true, {
        sub: `Next stop: ${dest.name} · ${dest.district}`,
        stats: [
          { label: 'Delivery', value: `${delivery.index + 1} / ${DESTINATIONS.length}` },
          { label: 'Trip time', value: fmtTime(delivery.tripTime) },
          { label: 'Completed', value: String(delivery.completed) },
        ],
      });
    } else {
      hud.setPaused(false);
      lastFrame = performance.now();
    }
  }

  function toggleHint() { setHintVisible(!hud.hintVisible, true); }
  function setHintVisible(visible, persist) {
    hud.setHintVisible(visible);
    if (persist) {
      try { localStorage.setItem(HINT_KEY, visible ? '0' : '1'); } catch { /* storage unavailable */ }
    }
  }

  // -------------------------------------------------------------------------
  // Delivery helpers: bay-local geometry, containment and completion
  // -------------------------------------------------------------------------
  function bayLocal(dest, x, z) {
    const dx = x - dest.bay.x, dz = z - dest.bay.z;
    const c = Math.cos(dest.bay.yaw), s = Math.sin(dest.bay.yaw);
    return { lx: dx * c - dz * s, lz: dx * s + dz * c };
  }

  // True only when all four corners of the car's footprint sit inside the bay.
  function carInsideBay(dest, car) {
    const bay = dest.bay;
    const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
    const rx = -fz, rz = fx;
    const hw = CAR_DIMS.halfW, hl = CAR_DIMS.halfL;
    for (let i = 0; i < 4; i++) {
      const sx = (i === 0 || i === 3) ? 1 : -1;
      const sz = i < 2 ? 1 : -1;
      const cx = car.pos.x + rx * hw * sx + fx * hl * sz;
      const cz = car.pos.z + rz * hw * sx + fz * hl * sz;
      const l = bayLocal(dest, cx, cz);
      if (Math.abs(l.lx) > bay.hx + BAY_TOLERANCE) return false;
      if (Math.abs(l.lz) > bay.hz + BAY_TOLERANCE) return false;
    }
    return true;
  }

  function completeDelivery(dest) {
    const trip = delivery.tripTime;
    delivery.completed++;
    delivery.history.push({ id: dest.id, name: dest.name, time: trip, at: simTime });
    delivery.index = (delivery.index + 1) % DESTINATIONS.length;
    delivery.tripTime = 0;
    delivery.dwell = 0;
    delivery.progress = 0;
    state.insideBay = false;
    const next = DESTINATIONS[delivery.index];
    world.setActiveDestination(delivery.index);
    hud.setObjective(next, delivery.index, DESTINATIONS.length);
    hud.toast({
      badge: '✓',
      title: `Delivered to ${dest.name}`,
      sub: `Trip time <b>${fmtTime(trip)}</b> &nbsp;·&nbsp; Next stop: ${next.name}, ${next.district}`,
      duration: 5600,
    });
  }

  function updateDelivery(dt) {
    const dest = DESTINATIONS[delivery.index];
    delivery.tripTime += dt;
    const inside = carInsideBay(dest, player);
    state.insideBay = inside;
    const still = player.speed < STILL_SPEED;
    if (inside && still) {
      delivery.dwell += dt;
    } else {
      // Leaving the bay or rolling off bleeds progress quickly so a brief pass
      // through the paint never counts as a delivery.
      delivery.dwell = Math.max(0, delivery.dwell - dt * 3.0);
    }
    delivery.progress = clamp(delivery.dwell / DELIVERY_DWELL, 0, 1);
    if (delivery.dwell >= DELIVERY_DWELL) completeDelivery(dest);
  }

  function recoverPlayer() {
    const ok = player.recover(recoveryCandidates, traffic.obstacles);
    if (ok) {
      chase.snap(player);
      delivery.dwell = 0;
      delivery.progress = 0;
      state.insideBay = false;
    }
    return ok;
  }

  // -------------------------------------------------------------------------
  // Simulation stepping
  // -------------------------------------------------------------------------
  let simTime = 0;
  let accumulator = 0;
  let lastFrame = performance.now();
  let fps = 0, fpsAccum = 0, fpsFrames = 0;
  let frameSerial = 0;

  function stepSim(dt) {
    simTime += dt;

    // Edge-triggered controls are handed to the first fixed step after a press.
    const wEdge = input.wEdge, sEdge = input.sEdge;
    input.endEdges();
    if (input.consumeRecover()) recoverPlayer();

    const controls = {
      throttle: input.actions.up,
      brake: input.actions.down,
      steer: input.steer,
      handbrake: input.actions.handbrake,
      wEdge, sEdge,
    };

    traffic.update(dt, simTime, player);
    player.step(dt, controls, traffic.obstacles);

    // Safety net: the boundary walls should make this unreachable.
    const p = player.pos;
    if (p.x < PLAY_BOUNDS.x0 || p.x > PLAY_BOUNDS.x1 || p.z < PLAY_BOUNDS.z0 || p.z > PLAY_BOUNDS.z1) {
      p.x = clamp(p.x, PLAY_BOUNDS.x0, PLAY_BOUNDS.x1);
      p.z = clamp(p.z, PLAY_BOUNDS.z0, PLAY_BOUNDS.z1);
      player.vx = 0; player.vz = 0; player.vLong = 0; player.vLat = 0;
    }

    updateDelivery(dt);
  }

  function updateHud(signal) {
    const dest = DESTINATIONS[delivery.index];
    hud.update({
      player, signal, dest, traffic: traffic.cars,
      tripTime: delivery.tripTime,
      progress: delivery.progress,
      insideBay: state.insideBay,
      distM: Math.hypot(player.pos.x - dest.bay.x, player.pos.z - dest.bay.z),
    });
  }

  function frame(now) {
    requestAnimationFrame(frame);
    frameSerial++;
    const rawDt = (now - lastFrame) / 1000;
    lastFrame = now;
    const dt = clamp(Number.isFinite(rawDt) ? rawDt : 0, 0, MAX_FRAME_DELTA);

    if (dt > 0) {
      fpsAccum += rawDt; fpsFrames++;
      if (fpsAccum >= 0.5) { fps = fpsFrames / fpsAccum; fpsAccum = 0; fpsFrames = 0; }
    }

    if (!state.paused) {
      accumulator += dt;
      let steps = 0;
      while (accumulator >= STEP && steps < 8) {
        stepSim(STEP);
        accumulator -= STEP;
        steps++;
      }
      if (steps >= 8) accumulator = 0; // drop an unrecoverable backlog
      chase.update(dt, player);
    }

    const signal = signalStateAt(simTime);
    world.update(now * 0.001, signal);
    renderer.render(scene, camera);
    updateHud(signal);
  }

  // -------------------------------------------------------------------------
  // Resize
  // -------------------------------------------------------------------------
  function onResize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_CAP));
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', onResize);

  // -------------------------------------------------------------------------
  // Input hooks, spawn and first frame
  // -------------------------------------------------------------------------
  input.on('pause', () => setPaused(!state.paused));
  input.on('hint', () => toggleHint());

  player.resetAt(SPAWN.x, SPAWN.z, SPAWN.yaw);
  chase.snap(player);
  world.setActiveDestination(0);
  hud.setObjective(DESTINATIONS[0], 0, DESTINATIONS.length);

  let hintDismissed = false;
  try { hintDismissed = localStorage.getItem(HINT_KEY) === '1'; } catch { /* ignore */ }
  hud.setHintVisible(!hintDismissed);

  // Initial signal + delivery state before the first rendered frame.
  world.updateSignals(signalStateAt(0));
  updateDelivery(0);
  delivery.tripTime = 0; // do not count pre-start frames

  // -------------------------------------------------------------------------
  // Debug / test API (read-mostly; used by automated verification)
  // -------------------------------------------------------------------------
  function snapshot() {
    const dest = DESTINATIONS[delivery.index];
    const sig = signalStateAt(simTime);
    return {
      ready: state.ready, paused: state.paused, simTime, fps,
      signal: sig,
      player: {
        x: player.pos.x, z: player.pos.z, y: player.y, yaw: player.yaw,
        speed: player.speed, speedKmh: player.speedKmh, vLong: player.vLong, vLat: player.vLat,
        omega: player.omega, steerAngle: player.steerAngle, driveDir: player.driveDir, gear: player.gear,
        handbrake: player.handbrake, braking: player.brakingLight, reversing: player.reversingLight,
        impactSerial: player.impactSerial, recoverSerial: player.recoverSerial,
      },
      camera: {
        x: camera.position.x, y: camera.position.y, z: camera.position.z, fov: camera.fov,
        yaw: chase.yaw, dist: chase.dist, occ: chase.occ,
        lookX: chase.look.x, lookY: chase.look.y, lookZ: chase.look.z,
      },
      delivery: {
        index: delivery.index, id: dest.id, name: dest.name, tripTime: delivery.tripTime,
        dwell: delivery.dwell, progress: delivery.progress, insideBay: state.insideBay,
        completed: delivery.completed,
        history: delivery.history.map((h) => ({ id: h.id, name: h.name, time: h.time, at: h.at })),
      },
      traffic: traffic.getDebug(),
      render: { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, fps, frame: frameSerial },
      hintVisible: hud.hintVisible,
      colliders: world.colliders.length,
    };
  }

  window.__cityDrive = {
    THREE, scene, camera, renderer, world, player, traffic, chase, input, hud, delivery, state,
    snapshot,
    getState: snapshot,
    teleport(x, z, yaw = 0, opts = {}) {
      player.resetAt(x, z, yaw);
      chase.snap(player);
      if (!opts.keepTrip) delivery.tripTime = 0;
      delivery.dwell = 0; delivery.progress = 0;
      accumulator = 0;
      updateDelivery(0);
      return snapshot();
    },
    setSpeed(ms) {
      const fx = Math.sin(player.yaw), fz = Math.cos(player.yaw);
      player.vx = fx * ms; player.vz = fz * ms;
      player.vLong = ms; player.vLat = 0;
      if (ms < -0.05) player.driveDir = -1;
      return snapshot();
    },
    setSimTime(t) { simTime = t; accumulator = 0; return signalStateAt(simTime); },
    // Fast-forward the simulation deterministically (test helper; no rendering
    // happens between steps, the next animation frame draws the result).
    advance(seconds) {
      const steps = Math.max(0, Math.min(60 * 900, Math.round(seconds / STEP)));
      for (let i = 0; i < steps; i++) stepSim(STEP);
      accumulator = 0;
      chase.update(0.016, player);
      world.updateSignals(signalStateAt(simTime));
      return snapshot();
    },
    setDestination(i) {
      delivery.index = ((i % DESTINATIONS.length) + DESTINATIONS.length) % DESTINATIONS.length;
      delivery.dwell = 0; delivery.progress = 0; delivery.tripTime = 0;
      state.insideBay = false;
      world.setActiveDestination(delivery.index);
      hud.setObjective(DESTINATIONS[delivery.index], delivery.index, DESTINATIONS.length);
      return snapshot();
    },
    setPaused(p) { setPaused(!!p); return state.paused; },
    setHintVisible(v) { setHintVisible(!!v, false); return hud.hintVisible; },
    signalAt(t) { return signalStateAt(t); },
    carInBay() { return carInsideBay(DESTINATIONS[delivery.index], player); },
    bayLocalOf(x, z) { return bayLocal(DESTINATIONS[delivery.index], x, z); },
    snapCamera() { chase.snap(player); },
  };

  // Resolve the first couple of frames before revealing the game so textures
  // and shaders are compiled.
  state.ready = true;
  requestAnimationFrame((t) => {
    lastFrame = t;
    frame(t);
    requestAnimationFrame(() => hud.hideLoading());
  });
}

try {
  boot();
} catch (err) {
  console.error('[Avenue Drive] Failed to start:', err);
  const title = document.getElementById('loading-title');
  if (title) title.textContent = `Could not start: ${err && err.message ? err.message : err}`;
  window.__cityDriveError = String(err && err.stack ? err.stack : err);
}
