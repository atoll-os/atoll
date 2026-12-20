// The motion of the shade's edit mode as plain maths, without Clutter: a damped spring that takes over the finger's
// velocity when a dragged tile is dropped, and the constants of the drag (plan: docs/plans/shade-collapse.md, decision 5,
// #115). The vocabulary is Priel's: hold, slop, lift, settle, cancel. The spring has the parameters of Ebb's (damping
// ratio, stiffness, mass, start velocity); Ebb itself does not load in gnome-shell, so this is a port of the behaviour.
//
// All times are in ms and all lengths in logical px, as the numbers of the plan's table; a spring runs in seconds inside
// and takes and gives ms and px/ms at its edge. The feel is for the phone to decide: these are proposals.

export const LIFT_HOLD = 300;
export const HOLD_SLOP = 16;
export const LIFT_SCALE = 1.06;
export const LIFT_TIME = 200;
export const SLIDE_TIME = 250;
export const EDGE_ZONE = 48;
// px/ms (600 px/s)
export const EDGE_SPEED = 0.6;
export const SNAP_BACK_TIME = 250;
export const CROSSFADE_TIME = 200;
export const DROP_SPRING = Object.freeze({damping: 1.0, stiffness: 400, mass: 1});

// the spring is at rest once it is this close to its target (px) and this slow (px/s)
const REST_DISTANCE = 0.1;
const REST_SPEED = 1;
// no spring runs longer than this (s), whatever its parameters
const MAX_DURATION = 5;

// A spring from FROM to TO, started at VELOCITY (px/ms). `valueAt(ms)` and `velocityAt(ms)` give the position and the
// velocity (px/ms) after MS; `duration` (ms) is when it is at rest, finite. Critically damped (damping 1) it never
// crosses TO unless the start velocity carries it across; under 1 it overshoots and rings; over 1 it creeps.
export class Spring {
    constructor({from, to, velocity = 0, damping = DROP_SPRING.damping, stiffness = DROP_SPRING.stiffness,
        mass = DROP_SPRING.mass} = {}) {
        if (!(stiffness > 0) || !(mass > 0) || !(damping >= 0))
            throw new RangeError('a spring needs stiffness and mass above 0 and damping from 0');
        this.from = from;
        this.to = to;
        // the displacement from the target and its speed, in px and px/s
        this._x0 = from - to;
        this._v0 = velocity * 1000;
        this._w0 = Math.sqrt(stiffness / mass);
        this._zeta = damping;
        this.duration = this._findDuration();
    }

    // displacement and speed from the target at T seconds
    _state(t) {
        const {_x0: x0, _v0: v0, _w0: w0, _zeta: zeta} = this;
        const decay = Math.exp(-zeta * w0 * t);
        if (Math.abs(zeta - 1) < 1e-9) {
            const c = v0 + w0 * x0;
            return [(x0 + c * t) * decay, (c - w0 * (x0 + c * t)) * decay];
        }
        if (zeta < 1) {
            const wd = w0 * Math.sqrt(1 - zeta * zeta);
            const b = (v0 + zeta * w0 * x0) / wd;
            const cos = Math.cos(wd * t);
            const sin = Math.sin(wd * t);
            return [decay * (x0 * cos + b * sin),
                decay * (v0 * cos - (zeta * w0 * v0 + w0 * w0 * x0) / wd * sin)];
        }
        const root = w0 * Math.sqrt(zeta * zeta - 1);
        const r1 = -zeta * w0 + root;
        const r2 = -zeta * w0 - root;
        const c2 = (v0 - r1 * x0) / (r2 - r1);
        const c1 = x0 - c2;
        return [c1 * Math.exp(r1 * t) + c2 * Math.exp(r2 * t), c1 * r1 * Math.exp(r1 * t) + c2 * r2 * Math.exp(r2 * t)];
    }

    // ms after which the spring is at rest: scanned in steps, so that a ringing spring is not taken for resting while it
    // crosses its target
    _findDuration() {
        if (Math.abs(this._x0) < REST_DISTANCE && Math.abs(this._v0) < REST_SPEED)
            return 0;
        const step = 0.004;
        let rest = null;
        for (let t = 0; t <= MAX_DURATION; t += step) {
            const [x, v] = this._state(t);
            if (Math.abs(x) < REST_DISTANCE && Math.abs(v) < REST_SPEED) {
                rest ??= t;
            } else {
                rest = null;
            }
        }
        return Math.ceil((rest ?? MAX_DURATION) * 1000);
    }

    get atRest() {
        return this.duration === 0;
    }

    valueAt(ms) {
        if (ms >= this.duration)
            return this.to;
        return this.to + this._state(Math.max(0, ms) / 1000)[0];
    }

    // px/ms
    velocityAt(ms) {
        if (ms >= this.duration)
            return 0;
        return this._state(Math.max(0, ms) / 1000)[1] / 1000;
    }
}

// What the gap does while a lifted tile is dragged: the slot (0 to COUNT - 1) that the dragged tile's centre is in,
// given the centre's coordinate POS along an axis of slots of SIZE each, starting at 0; CURRENT is the slot the gap is in.
// The gap moves only once the centre is more than HYSTERESIS into the other slot, so that a finger resting on a border
// does not flip it back and forth.
export function slotFor(pos, size, count, current, hysteresis) {
    const raw = Math.min(count - 1, Math.max(0, Math.floor(pos / size)));
    if (raw === current)
        return current;
    // how far past the border towards RAW the centre is
    const border = raw > current ? (current + 1) * size : current * size;
    const depth = raw > current ? pos - border : border - pos;
    return depth > hysteresis ? raw : current;
}

// The slot edge scrolling of a drag at coordinate POS in a view of EXTENT: px/ms, negative towards the start, 0 outside
// the edge zones, up to EDGE_SPEED at the edge itself.
export function edgeScroll(pos, extent) {
    if (pos < EDGE_ZONE)
        return -EDGE_SPEED * Math.min(1, (EDGE_ZONE - pos) / EDGE_ZONE);
    if (pos > extent - EDGE_ZONE)
        return EDGE_SPEED * Math.min(1, (pos - (extent - EDGE_ZONE)) / EDGE_ZONE);
    return 0;
}
