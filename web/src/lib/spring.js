// Interruptible, velocity-aware springs in Apple's terms:
//   damping  — damping ratio (1 = no overshoot, <1 = bounce)
//   response — seconds to roughly reach the target (not a fixed duration)
// A spring always animates from its current on-screen value and keeps its
// velocity when re-targeted, so gestures can grab and reverse it at any moment.

export const reducedMotion =
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export const SPRING = {
  default: { damping: 1, response: 0.38 },
  snappy: { damping: 1, response: 0.28 },
  sheet: { damping: 0.86, response: 0.36 },
  flick: { damping: 0.8, response: 0.38 },
  bouncy: { damping: 0.62, response: 0.42 },
  gentle: { damping: 1, response: 0.6 },
};

export class Spring {
  constructor(value = 0, onUpdate, opts = {}) {
    this.x = value;
    this.v = 0;
    this.target = value;
    this.onUpdate = onUpdate;
    this.damping = opts.damping ?? 1;
    this.response = opts.response ?? 0.38;
    this.restDelta = opts.restDelta ?? 0.05;
    this.raf = 0;
    this.last = 0;
    this.resolve = null;
    this.step = this.step.bind(this);
  }

  get value() { return this.x; }
  get velocity() { return this.v; }
  get moving() { return this.raf !== 0; }

  /** Jump to a value immediately (used while a finger drives the value 1:1). */
  set(value, velocity = 0) {
    this.stop();
    this.x = value;
    this.target = value;
    this.v = velocity;
    this.onUpdate?.(value);
  }

  /** Animate to target. Returns a promise resolved when it settles. */
  to(target, opts = {}) {
    this.target = target;
    if (opts.damping != null) this.damping = opts.damping;
    if (opts.response != null) this.response = opts.response;
    if (opts.velocity != null) this.v = opts.velocity;
    if (reducedMotion) {
      this.set(target);
      return Promise.resolve();
    }
    if (!this.raf) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.step);
    }
    return new Promise((res) => {
      const prev = this.resolve;
      this.resolve = () => { prev?.(); res(); };
    });
  }

  stop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  step(now) {
    const dt = Math.min(0.064, (now - this.last) / 1000);
    this.last = now;
    const k = (2 * Math.PI / this.response) ** 2; // stiffness (mass = 1)
    const c = (4 * Math.PI * this.damping) / this.response; // damping coefficient
    const n = Math.max(1, Math.ceil(dt / 0.002));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      const a = -k * (this.x - this.target) - c * this.v;
      this.v += a * h;
      this.x += this.v * h;
    }
    if (Math.abs(this.v) < this.restDelta * 10 && Math.abs(this.x - this.target) < this.restDelta) {
      this.x = this.target;
      this.v = 0;
      this.raf = 0;
      this.onUpdate?.(this.x);
      const r = this.resolve;
      this.resolve = null;
      r?.();
      return;
    }
    this.onUpdate?.(this.x);
    this.raf = requestAnimationFrame(this.step);
  }
}

/** Where a flick would come to rest (Apple's projection, UIScrollView-like deceleration). */
export function project(velocity, decelerationRate = 0.998) {
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/** Progressive resistance past a boundary. */
export function rubberband(overshoot, dimension, constant = 0.55) {
  const sign = Math.sign(overshoot);
  const o = Math.abs(overshoot);
  return (sign * (o * dimension * constant)) / (dimension + constant * o);
}

export const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
export const lerp = (a, b, t) => a + (b - a) * t;
