/**
 * A small 2D rigid-body engine for boxes, after Erin Catto's Box2D-Lite:
 * separating-axis contacts clipped to at most two points per pair, solved by
 * sequential impulses (accumulated and clamped, Coulomb friction, warm started
 * across steps, Baumgarte position correction). Used by src/_helpers/tiltWorld.ts.
 * Units are whatever the caller picks; y points down, angles are radians.
 */

/** A box: centre, turn, velocities and half-sizes. Static when `invMass` is 0. */
export interface Body {
  x: number;
  y: number;
  angle: number;
  vx: number;
  vy: number;
  w: number;
  hx: number;
  hy: number;
  invMass: number;
  invI: number;
}

/** One contact point between two bodies; the normal points from the first body to the second. */
export interface Contact {
  x: number;
  y: number;
  nx: number;
  ny: number;
  separation: number; // negative when the boxes overlap
  id: number; // reference face and incident corner: equal ids across steps are the same contact
  pn: number; // accumulated normal impulse
  pt: number; // accumulated friction impulse
  massN: number;
  massT: number;
  bias: number;
}

/** A touching pair, kept across steps so its impulses warm-start the next one. */
export interface Arbiter {
  a: Body;
  b: Body;
  contacts: Contact[];
}

const ITERATIONS = 20; // solver passes per step: with fewer, a column eight boxes high leans and drifts
const FRICTION = 0.2; // Coulomb coefficient: plastic on plastic, under tan(14°) so a chip on the floor slides at proto-tilt's full tilt
const SLOP = 0.01; // overlap left alone, so resting contacts don't flicker on and off
const BIAS = 0.2; // share of the remaining overlap pushed out per step (Baumgarte)
const REL_TOL = 0.95; // a later axis must be clearly better to become the reference face ...
const ABS_TOL = 0.01; // ... so the reference doesn't flip between near-equal faces

/** A box of density 1, at rest; static when not `dynamic`. */
export function makeBox(x: number, y: number, angle: number, hx: number, hy: number, dynamic: boolean): Body {
  const mass = 4 * hx * hy;
  const inertia = (mass * (hx * hx + hy * hy)) / 3; // m(w² + h²)/12 with w = 2hx, h = 2hy
  return { x, y, angle, vx: 0, vy: 0, w: 0, hx, hy, invMass: dynamic ? 1 / mass : 0, invI: dynamic ? 1 / inertia : 0 };
}

/** A segment end on the incident face, with the id of the feature that made it. */
interface ClipPoint {
  x: number;
  y: number;
  id: number;
}

/** How far a box reaches from its centre along the unit axis (ux, uy). */
const reach = (body: Body, c: number, s: number, ux: number, uy: number) =>
  body.hx * Math.abs(c * ux + s * uy) + body.hy * Math.abs(-s * ux + c * uy);

/**
 * Cuts segment `seg` back to where n·p <= offset; empty when it lies wholly outside.
 * A cut end keeps its corner's id, so a contact that slides past a side plane keeps warm-starting.
 */
function clip(seg: ClipPoint[], nx: number, ny: number, offset: number): ClipPoint[] {
  const d = seg.map((p) => nx * p.x + ny * p.y - offset);
  if (d[0] > 0 && d[1] > 0) return [];
  return seg.map((p, i) => {
    if (d[i] <= 0) return p;
    const q = seg[1 - i], t = d[i] / (d[i] - d[1 - i]);
    return { x: p.x + t * (q.x - p.x), y: p.y + t * (q.y - p.y), id: p.id };
  });
}

/** Box-versus-box separating-axis test: the 0 to 2 contacts between `a` and `b`, normal from a to b. */
export function collide(a: Body, b: Body): Contact[] {
  const ca = Math.cos(a.angle), sa = Math.sin(a.angle);
  const cb = Math.cos(b.angle), sb = Math.sin(b.angle);
  const axes = [[ca, sa], [-sa, ca], [cb, sb], [-sb, cb]]; // a's x and y, then b's
  const dx = b.x - a.x, dy = b.y - a.y;
  let best = -1, bestSep = 0, sign = 1;
  for (let k = 0; k < 4; k++) {
    const [ux, uy] = axes[k];
    const d = dx * ux + dy * uy;
    const sep = Math.abs(d) - reach(a, ca, sa, ux, uy) - reach(b, cb, sb, ux, uy);
    if (sep > 0) return [];
    const own = k < 2 ? a : b;
    if (best < 0 || sep > REL_TOL * bestSep + ABS_TOL * (k % 2 ? own.hy : own.hx)) {
      best = k;
      bestSep = sep;
      sign = d > 0 ? 1 : -1;
    }
  }

  // The reference face is on the box that owns the best axis; the incident face is the other box's face most against it.
  const [ref, inc] = best < 2 ? [a, b] : [b, a];
  const nx = sign * axes[best][0], ny = sign * axes[best][1];
  const fx = ref === a ? nx : -nx, fy = ref === a ? ny : -ny;
  const [sx, sy] = axes[best ^ 1];
  const front = ref.x * fx + ref.y * fy + (best % 2 ? ref.hy : ref.hx);
  const side = ref.x * sx + ref.y * sy;
  const sideHalf = best % 2 ? ref.hx : ref.hy;

  const ci = inc === a ? ca : cb, si = inc === a ? sa : sb;
  const lx = -(ci * fx + si * fy), ly = -(-si * fx + ci * fy);
  const edge = Math.abs(lx) > Math.abs(ly) ? (lx > 0 ? 0 : 2) : ly > 0 ? 1 : 3; // +x, +y, -x, -y
  /** Corner k of the incident box in world space; edge e runs from corner e to corner e + 1. */
  const corner = (k: number): ClipPoint => {
    const px = (k < 2 ? 1 : -1) * inc.hx, py = (k === 1 || k === 2 ? 1 : -1) * inc.hy;
    return { x: inc.x + ci * px - si * py, y: inc.y + si * px + ci * py, id: k };
  };
  const seg = clip(clip([corner(edge), corner((edge + 1) % 4)], -sx, -sy, sideHalf - side), sx, sy, sideHalf + side);

  const face = best * 2 + (sign > 0 ? 1 : 0);
  return seg.flatMap((p) => {
    const separation = p.x * fx + p.y * fy - front;
    if (separation > 0) return [];
    // The point moves onto the reference face, so both bodies push at the same place.
    return [{ x: p.x - separation * fx, y: p.y - separation * fy, nx, ny, separation, id: face * 4 + p.id, pn: 0, pt: 0, massN: 0, massT: 0, bias: 0 }];
  });
}

/** The two bodies' relative velocity at contact `c`, along (ux, uy). */
function relativeVelocity(a: Body, b: Body, c: Contact, ux: number, uy: number): number {
  const dvx = b.vx - b.w * (c.y - b.y) - a.vx + a.w * (c.y - a.y);
  const dvy = b.vy + b.w * (c.x - b.x) - a.vy - a.w * (c.x - a.x);
  return dvx * ux + dvy * uy;
}

/** Applies impulse (px, py) at contact `c`: plus to b, minus to a. */
function push(a: Body, b: Body, c: Contact, px: number, py: number): void {
  a.vx -= a.invMass * px;
  a.vy -= a.invMass * py;
  a.w -= a.invI * ((c.x - a.x) * py - (c.y - a.y) * px);
  b.vx += b.invMass * px;
  b.vy += b.invMass * py;
  b.w += b.invI * ((c.x - b.x) * py - (c.y - b.y) * px);
}

/** The effective mass of the pair at contact `c` along (ux, uy). */
function effectiveMass(a: Body, b: Body, c: Contact, ux: number, uy: number): number {
  const ra = (c.x - a.x) * uy - (c.y - a.y) * ux; // r × u
  const rb = (c.x - b.x) * uy - (c.y - b.y) * ux;
  return 1 / (a.invMass + b.invMass + a.invI * ra * ra + b.invI * rb * rb);
}

// Each body's bounding-box half-sizes, rewritten every step; kept between steps so a step allocates no arrays for them.
let reachX = new Float64Array(0);
let reachY = new Float64Array(0);

/** Finds the touching pairs and refreshes `arbiters`; a contact seen last step keeps its impulses. */
function findContacts(bodies: Body[], arbiters: Map<number, Arbiter>): void {
  const n = bodies.length;
  if (reachX.length < n) [reachX, reachY] = [new Float64Array(n), new Float64Array(n)];
  // Pairs whose bounding boxes miss skip collide.
  bodies.forEach((body, i) => {
    const c = Math.abs(Math.cos(body.angle)), s = Math.abs(Math.sin(body.angle));
    reachX[i] = c * body.hx + s * body.hy;
    reachY[i] = s * body.hx + c * body.hy;
  });
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = bodies[i], b = bodies[j];
      if (!a.invMass && !b.invMass) continue;
      const key = i * n + j;
      const near = Math.abs(b.x - a.x) <= reachX[i] + reachX[j] && Math.abs(b.y - a.y) <= reachY[i] + reachY[j];
      const contacts = near ? collide(a, b) : [];
      if (!contacts.length) {
        arbiters.delete(key);
        continue;
      }
      const arbiter = arbiters.get(key);
      if (!arbiter) {
        arbiters.set(key, { a, b, contacts });
        continue;
      }
      for (const c of contacts) {
        const seen = arbiter.contacts.find((o) => o.id === c.id);
        if (seen) [c.pn, c.pt] = [seen.pn, seen.pt];
      }
      arbiter.contacts = contacts;
    }
  }
}

/** Advances every body `dt` seconds under gravity (gx, gy); `arbiters` carries contacts between calls. */
export function stepBodies(bodies: Body[], arbiters: Map<number, Arbiter>, gx: number, gy: number, dt: number): void {
  findContacts(bodies, arbiters);
  for (const body of bodies) {
    if (!body.invMass) continue;
    body.vx += gx * dt;
    body.vy += gy * dt;
  }
  for (const { a, b, contacts } of arbiters.values()) {
    for (const c of contacts) {
      c.massN = effectiveMass(a, b, c, c.nx, c.ny);
      c.massT = effectiveMass(a, b, c, c.ny, -c.nx);
      c.bias = (-BIAS / dt) * Math.min(0, c.separation + SLOP);
      push(a, b, c, c.pn * c.nx + c.pt * c.ny, c.pn * c.ny - c.pt * c.nx); // warm start
    }
  }
  for (let pass = 0; pass < ITERATIONS; pass++) {
    for (const { a, b, contacts } of arbiters.values()) {
      for (const c of contacts) {
        const pn = Math.max(0, c.pn + c.massN * (c.bias - relativeVelocity(a, b, c, c.nx, c.ny)));
        push(a, b, c, (pn - c.pn) * c.nx, (pn - c.pn) * c.ny);
        c.pn = pn;
        const limit = FRICTION * c.pn;
        const pt = Math.max(-limit, Math.min(limit, c.pt - c.massT * relativeVelocity(a, b, c, c.ny, -c.nx)));
        push(a, b, c, (pt - c.pt) * c.ny, -(pt - c.pt) * c.nx);
        c.pt = pt;
      }
    }
  }
  for (const body of bodies) {
    body.x += body.vx * dt;
    body.y += body.vy * dt;
    body.angle += body.w * dt;
  }
}
