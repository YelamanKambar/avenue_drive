// Keyboard input: physical key codes, held actions, and one-shot edge flags.

const KEY_ACTIONS = {
  KeyW: 'up', ArrowUp: 'up',
  KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  Space: 'handbrake',
};

const PREVENT = new Set([
  'KeyW', 'KeyS', 'KeyA', 'KeyD', 'Space',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
]);

export class Input {
  constructor(target = window) {
    this.target = target;
    this.held = new Set();            // physical key codes currently down
    this.actions = { up: false, down: false, left: false, right: false, handbrake: false };
    this.wEdge = false;               // fresh accelerate press (for D engagement)
    this.sEdge = false;               // fresh brake/reverse press (for R engagement)
    this.recoverQueued = false;
    this.handlers = { pause: [], hint: [], resume: [] };

    this._onKeyDown = (e) => this.keyDown(e);
    this._onKeyUp = (e) => this.keyUp(e);
    this._onBlur = () => this.clear();
    this._onVisibility = () => { if (document.hidden) this.clear(); };
    target.addEventListener('keydown', this._onKeyDown);
    target.addEventListener('keyup', this._onKeyUp);
    target.addEventListener('blur', this._onBlur);
    document.addEventListener('visibilitychange', this._onVisibility);
  }

  on(name, fn) {
    if (!this.handlers[name]) this.handlers[name] = [];
    this.handlers[name].push(fn);
    return this;
  }

  emit(name, arg) {
    for (const fn of this.handlers[name] || []) fn(arg);
  }

  get steer() {
    return (this.actions.right ? 1 : 0) - (this.actions.left ? 1 : 0);
  }

  _recompute() {
    const a = { up: false, down: false, left: false, right: false, handbrake: false };
    for (const code of this.held) {
      const act = KEY_ACTIONS[code];
      if (act) a[act] = true;
    }
    return a;
  }

  keyDown(e) {
    const code = e.code;
    if (PREVENT.has(code)) e.preventDefault();
    const act = KEY_ACTIONS[code];

    if (act) {
      const wasActive = this.actions[act];
      this.held.add(code);
      this.actions = this._recompute();
      if (!e.repeat && !wasActive) {
        // Fresh press of an action that was not already held.
        if (act === 'up') this.wEdge = true;
        if (act === 'down') this.sEdge = true;
      }
      return;
    }

    if (e.repeat) return;
    if (code === 'KeyR') { this.recoverQueued = true; return; }
    if (code === 'Escape' || code === 'KeyP') { this.emit('pause'); return; }
    if (code === 'KeyH') { this.emit('hint'); return; }
  }

  keyUp(e) {
    const code = e.code;
    if (KEY_ACTIONS[code]) {
      this.held.delete(code);
      this.actions = this._recompute();
    }
  }

  // Clear every held key and pending edge (window blur, pause, tab switch).
  clear() {
    this.held.clear();
    this.actions = { up: false, down: false, left: false, right: false, handbrake: false };
    this.wEdge = false;
    this.sEdge = false;
    this.recoverQueued = false;
  }

  consumeRecover() {
    if (!this.recoverQueued) return false;
    this.recoverQueued = false;
    return true;
  }

  // Snapshot for the first fixed step of a frame, then edges are consumed.
  beginFrame() {
    return { wEdge: this.wEdge, sEdge: this.sEdge };
  }

  endEdges() {
    this.wEdge = false;
    this.sEdge = false;
  }

  destroy() {
    this.target.removeEventListener('keydown', this._onKeyDown);
    this.target.removeEventListener('keyup', this._onKeyUp);
    this.target.removeEventListener('blur', this._onBlur);
    document.removeEventListener('visibilitychange', this._onVisibility);
  }
}
