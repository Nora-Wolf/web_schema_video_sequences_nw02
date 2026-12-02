/*
 * The alien vector puppet tosses, squashes, pushes and peels -- a different object for each action:
 * a triangle (toss), a square (jump & squash), a hexagon (push) and a circle (peel), each in its own
 * random colour. Between actions the old object fades out and the next one fades in where it lay.
 *
 * CURRENT ORDER OF ACTIONS (keep this list in sync with the list returned by buildTimeline):
 *   1. Toss            - holds the object, winds up and throws it; it lands on the ground to the right
 *   2. Jump & squash   - jumps onto the object, squashes it flat and hops down behind it
 *   3. Push            - puts both hands on the object's side, pushes it back and forth (2x)
 *   4. Peel            - puts both hands on its side, lifts it, peels the whole skin (front face included)
 *                        off from left to right, and drops the skin on the ground
 *
 * Every frame is a list of filled outlines sorted by z-order, drawn on a <canvas>.
 *
 * Public API (window.AlienAnim):
 *   ALIENS, OBJECT_SHAPES, OBJECT_COLORS, ACTION_SHAPES, ACTIONS
 *   makeObject(shape, color)            -> one object
 *   makeObjectSet({toss, jump, push, peel} colours) -> {toss, jump, push, peel} objects for a trial
 *   randomTrials(n, seed, alienName)    -> [{style, objs}, ...]
 *   play(canvas, style, objs, opts)     -> Promise resolving to {duration_s, frames} when the animation ends
 */
(function (global) {
  "use strict";

  // ===========================================================================
  // Small vector helpers (points are [x, y] arrays)
  // ===========================================================================
  const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const mul = (a, k) => [a[0] * k, a[1] * k];
  const norm = (a) => Math.hypot(a[0], a[1]);
  const lerp = (a, b, u) => a + (b - a) * u;
  const lerpP = (a, b, u) => [lerp(a[0], b[0], u), lerp(a[1], b[1], u)];
  const lerpPts = (A, B, u) => A.map((p, i) => lerpP(p, B[i], u));
  const shift = (pts, d) => pts.map((p) => add(p, d));
  const clip = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  const linspace = (a, b, n, endpoint = true) => {
    const out = [];
    const den = endpoint ? n - 1 : n;
    for (let i = 0; i < n; i++) out.push(den === 0 ? a : a + ((b - a) * i) / den);
    return out;
  };
  const PI = Math.PI;

  // ===========================================================================
  // Objects
  // ===========================================================================
  const OBJECT_SHAPES = {
    square: { unit_xy: [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]], default_size: [0.7, 0.7] },
    triangle: { unit_xy: [[-0.5, 0], [0.5, 0], [0, 1]], default_size: [0.8, 0.7] },
    hexagon: { unit_xy: [[-0.25, 0], [0.25, 0], [0.5, 0.5], [0.25, 1], [-0.25, 1], [-0.5, 0.5]], default_size: [0.8, 0.7] },
    circle: {
      unit_xy: Array.from({ length: 48 }, (_, i) => {
        const th = -PI / 2 + (2 * PI * i) / 48;
        return [0.5 * Math.cos(th), 0.5 + 0.5 * Math.sin(th)];
      }),
      default_size: [0.7, 0.7],
    },
  };
  const OBJECT_COLORS = ["red", "blue", "green", "orange", "purple", "pink", "teal", "brown", "black", "white"];
  // each action uses its own object
  const ACTION_SHAPES = { toss: "triangle", jump: "square", push: "hexagon", peel: "circle" };
  const ACTIONS = Object.keys(ACTION_SHAPES);

  function makeObject(shape, color, width, height) {
    const s = OBJECT_SHAPES[shape];
    const obj = {
      name: shape,
      color,
      unit_xy: s.unit_xy,
      width: width || s.default_size[0],
      height: height || s.default_size[1],
      label: `${color} ${shape}`,
    };
    obj.outline = (x, bottom, h) => obj.unit_xy.map(([ux, uy]) => [x + ux * obj.width, bottom + uy * h]);
    return obj;
  }

  /** One object per action: colors = {toss, jump, push, peel} -> {toss: obj, jump: obj, ...}. */
  function makeObjectSet(colors) {
    return Object.fromEntries(ACTIONS.map((a) => [a, makeObject(ACTION_SHAPES[a], colors[a])]));
  }

  // ===========================================================================
  // Settings
  // ===========================================================================
  const SQUASH_RATIO = 0.4;
  const FIG_X = 0.0;
  const LAND_X = 1.9;
  const PUSH_DIST = 0.6;
  const PUSH_REPS = 2;
  // per push style: how far the object moves each way, and how long each one-way push takes (s)
  const PUSH_STYLE = { glide: { dist: PUSH_DIST, dur: 0.7 }, arms: { dist: 0.35, dur: 0.7 } };
  const GRAVITY = 9.8;
  const INK = "#1a1a1a";
  const GROUND = "#d9d7d0";

  const THIGH = 0.5, SHIN = 0.5;
  const TORSO = 0.8, ARM = 0.8, NECK = 0.06, HEAD_R = 0.2;
  const ARM_DROP = 0.13;

  // ===========================================================================
  // Skeleton
  // ===========================================================================
  function kneePosition(hip, foot) {
    const d_vec = sub(foot, hip);
    const d = norm(d_vec);
    if (d >= THIGH + SHIN - 1e-9) return add(hip, mul(d_vec, THIGH / (THIGH + SHIN)));
    const a = (THIGH ** 2 - SHIN ** 2 + d ** 2) / (2 * d);
    const h = Math.sqrt(Math.max(THIGH ** 2 - a ** 2, 0));
    const perp = [-d_vec[1] / d, d_vec[0] / d];
    return add(add(hip, mul(d_vec, a / d)), mul(perp, h));
  }

  /** `feet` (optional) overrides the two foot positions (e.g. feet planted while the body moves); default is x -/+ 0.1. */
  /** `arm2` / `len2` (optional) override the far arm's angle and length (default arm + 0.15, full length). */
  function skeleton(x, foot_y, crouch, arm, lean = 0, feet = null, arm2 = null, len2 = ARM) {
    const hip = [x, foot_y + (THIGH + SHIN) * (1 - 0.5 * crouch)];
    const legs = [-0.1, 0.1].map((dx, i) => {
      const foot = feet ? feet[i] : [x + dx, foot_y];
      return [hip, kneePosition(hip, foot), foot];
    });
    const up = [Math.sin(lean), Math.cos(lean)];
    const shoulder = add(hip, mul(up, TORSO));
    const arm_root = sub(shoulder, mul(up, ARM_DROP));
    const arms = [[arm, ARM], [arm2 ?? arm + 0.15, len2]].map(([a, len]) => [arm_root, add(arm_root, mul([Math.sin(a), -Math.cos(a)], len))]);
    const head = add(shoulder, mul(up, NECK + HEAD_R));
    return { hip, shoulder, head, legs, arms, lean, hand: arms[0][1] };
  }

  // ===========================================================================
  // Vector puppet geometry
  // ===========================================================================
  const YELLOW = "#f2c230", YELLOW_BACK = "#d6a520";
  const EYE = "#15171c", OUTLINE_W = 2.0;

  function robeStyle(name, robe, robe_back, trim, accent, o = {}) {
    return Object.assign(
      { name, robe, robe_back, trim, accent, collar: "round",
        flare: 0.33, length: 0.72 },
      o
    );
  }

  const ALIENS = [
    robeStyle("classic", "#efe7d2", "#d9cfb5", "#3f5f7a", "#c9962b"),
    robeStyle("crimson", "#b8433a", "#963630", "#d9a84a", "#2f8a5f", { collar: "pointed" }),
    robeStyle("forest", "#6f9a63", "#57804e", "#6b4a2b", "#e0a030", { flare: 0.4 }),
    robeStyle("midnight", "#34406b", "#27305a", "#c8ccd6", "#e6c35a", { flare: 0.28, length: 0.8 }),
    robeStyle("lavender", "#bba6d8", "#9d89bc", "#5b3f7a", "#e07aa0", { collar: "pointed", flare: 0.38 }),
    robeStyle("sunset", "#e58f45", "#c7773a", "#2f7f7f", "#f4ead0"),
    robeStyle("monk", "#8a6a48", "#6f5438", "#d8c49a", "#a8c0d0", { length: 0.82, flare: 0.36 }),
    robeStyle("mint", "#bfe3d0", "#a0c9b4", "#c0504d", "#3f5f7a", { collar: "pointed", flare: 0.3, length: 0.62 }),
  ];
  const ALIENS_BY_NAME = Object.fromEntries(ALIENS.map((a) => [a.name, a]));

  function arc(c, r, a0, a1, n = 14) {
    return linspace(a0, a1, n).map((th) => [c[0] + r * Math.cos(th), c[1] + r * Math.sin(th)]);
  }

  function capsule(p0, p1, r0, r1) {
    const ang = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
    return [...arc(p1, r1, ang - PI / 2, ang + PI / 2), ...arc(p0, r0, ang + PI / 2, ang + (3 * PI) / 2)];
  }

  function armWithHand(p0, c, w, r, n = 40) {
    const ang = Math.atan2(c[1] - p0[1], c[0] - p0[0]);
    const gap = Math.asin(w / r);
    return [...arc(p0, w, ang + PI / 2, ang + (3 * PI) / 2), ...arc(c, r, ang + PI + gap, ang + 3 * PI - gap, n)];
  }

  /** Rotate a point or a list of points counter-clockwise about the origin by `ang`. */
  function rotate(xy, ang) {
    const c = Math.cos(ang), s = Math.sin(ang);
    const r = (p) => [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
    return typeof xy[0] === "number" ? r(xy) : xy.map(r);
  }

  function ellipse(c, rx, ry, n = 40) {
    return linspace(0, 2 * PI, n, false).map((th) => [c[0] + rx * Math.cos(th), c[1] + ry * Math.sin(th)]);
  }

  function smooth(pts, iterations = 3) {
    for (let k = 0; k < iterations; k++) {
      const out = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) {
        out.push(add(mul(pts[i], 0.75), mul(pts[i + 1], 0.25)));
        out.push(add(mul(pts[i], 0.25), mul(pts[i + 1], 0.75)));
      }
      out.push(pts[pts.length - 1]);
      pts = out;
    }
    return pts;
  }

  /** Outline of a stroke along `pts` whose width tapers from w0 to w1 (central-difference tangents). */
  function ribbon(pts, w0, w1) {
    const n = pts.length;
    const widths = linspace(w0, w1, n);
    const left = [], right = [];
    for (let i = 0; i < n; i++) {
      let t;
      if (i === 0) t = sub(pts[1], pts[0]);
      else if (i === n - 1) t = sub(pts[n - 1], pts[n - 2]);
      else t = mul(sub(pts[i + 1], pts[i - 1]), 0.5);
      const len = norm(t);
      const nv = [-t[1] / len, t[0] / len];
      const half = widths[i] / 2;
      left.push(add(pts[i], mul(nv, half)));
      right.push(sub(pts[i], mul(nv, half)));
    }
    return [...left, ...right.reverse()];
  }

  const HEAD_W = 0.21, HEAD_H = 0.28;
  const HEAD_XY = linspace(0, 2 * PI, 60, false).map((t) => {
    const hy = -HEAD_H * Math.cos(t);
    return [HEAD_W * Math.sin(t) * (1 - 0.3 * ((hy / HEAD_H + 1) / 2) ** 2), hy];
  });
  const ANTENNA_PTS = smooth([
    [0, HEAD_H - 0.06], [-0.025, HEAD_H + 0.08], [-0.005, HEAD_H + 0.2], [0.06, HEAD_H + 0.26],
    [0.125, HEAD_H + 0.245], [0.145, HEAD_H + 0.19], [0.115, HEAD_H + 0.155],
  ]);
  const ANTENNA_STALK = 0.26;

  function antennaPts(growth) {
    const base = ANTENNA_PTS[0][1];
    return ANTENNA_PTS.map(([x, y]) => [x, y + (growth - 1) * Math.min(y - base, ANTENNA_STALK)]);
  }

  const EYES = [[-0.035, 0.02], [0.1, 0.02], [-0.035, -0.115], [0.1, -0.115]];
  const EYE_R = 0.052;

  /**
   * All shapes of the alien for one pose, as {z, pts, fill, stroke, lw, closed}.
   */
  function alienShapes(skel, st) {
    const shapes = [];
    const part = (z, pts, fill, edge = true) =>
      shapes.push({ z, pts, fill, stroke: edge ? INK : null, lw: OUTLINE_W, closed: true });

    const S = skel.shoulder, H = skel.hip;
    const meanOf = (k) => mul(add(skel.legs[0][k], skel.legs[1][k]), 0.5);
    const knees = meanOf(1), feet = meanOf(2);

    // legs: legs[0] is the far one (darker)
    skel.legs.forEach(([, knee, foot], i) => {
      const c = i === 0 ? YELLOW_BACK : YELLOW;
      part(3.0 + 0.02 * i, capsule(knee, add(foot, [0, 0.06]), 0.06, 0.045), c);
      part(3.01 + 0.02 * i, ellipse(add(foot, [0.07, 0.045]), 0.13, 0.055), c);
    });

    // arms: arms[0] is the near arm (holds the object), arms[1] the far one
    const armZ = [[3.85, YELLOW, st.robe], [3.05, YELLOW_BACK, st.robe_back]];
    skel.arms.forEach(([sh, hand], i) => {
      const [z, skin, cloth] = armZ[i];
      const d = sub(hand, sh);
      const at = (f) => add(sh, mul(d, f));
      part(z, armWithHand(at(0.55), at(0.88), 0.045, 0.075), skin);
      part(z + 0.002, capsule(sh, at(0.6), 0.075, 0.095), cloth);
      part(z + 0.003, capsule(at(0.53), at(0.62), 0.1, 0.1), st.trim);
    });

    // robe
    const hem = add(knees, mul(sub(feet, knees), st.length));
    const L = skel.lean;
    const tilt = (v) => rotate(v, -L);
    const B = add(H, tilt([0, 0.28]));
    const tl = add(S, tilt([-0.13, 0.02])), tr = add(S, tilt([0.13, 0.02]));
    const bl = add(B, tilt([-0.2, 0])), br = add(B, tilt([0.2, 0]));
    const hl = add(hem, [-st.flare, 0]), hc = add(hem, [0, -0.03]);
    let hr = add(hem, [st.flare, 0]);
    const kn = skel.legs[0][1][0] >= skel.legs[1][1][0] ? skel.legs[0][1] : skel.legs[1][1];
    const cover = add(kn, [0.1, 0.06]);
    const u = clip((cover[1] - br[1]) / (hr[1] - br[1]), 0, 1);
    cover[0] = Math.max(cover[0], br[0] + u * (hr[0] - br[0]));
    hr = [Math.max(hr[0], cover[0]), Math.min(hr[1], kn[1] - 0.04)];
    const d = sub(cover, tr), p = sub(br, tr);
    const front = d[0] * p[1] - d[1] * p[0] > 0 ? [tr, br, cover] : [tr, cover];
    part(3.2, [tl, ...front, hr, hc, hl, bl], st.robe);
    // band along the hem
    const band = 0.07;
    const up = (p, q) => add(p, mul(sub(q, p), Math.min(band / Math.max(q[1] - p[1], 1e-6), 1)));
    part(3.215, [hl, hc, hr, up(hr, front[front.length - 1]), add(hc, [0, band]), up(hl, bl)], st.trim);
    if (st.collar === "pointed") {
      part(3.3, shift(tilt([[-0.19, 0.06], [0.19, 0.06], [0.17, 0], [0.03, -0.14], [-0.15, 0]]), S), st.trim);
    } else {
      part(3.3, shift(tilt(ellipse([0, 0.02], 0.19, 0.075)), S), st.trim);
    }

    // head
    const hcen = add(S, tilt([0.02, 0.05 + HEAD_H]));
    const headTilt = (v) => shift(rotate(v, -0.5 * L), hcen);
    part(3.5, headTilt(HEAD_XY), YELLOW);
    const ant = antennaPts(skel.antenna ?? 1.0);
    part(3.4, headTilt(ribbon(ant, 0.09, 0.045)), YELLOW);
    part(3.41, headTilt(ellipse(ant[ant.length - 1], 0.032, 0.032)), YELLOW);
    for (const [ex, ey] of EYES) {
      part(3.6, headTilt(ellipse([ex, ey], EYE_R, EYE_R)), EYE);
      part(3.61, headTilt(ellipse([ex + 0.017, ey + 0.02], 0.016, 0.016, 16)), "white", false);
    }
    shapes.push({ z: 3.62, pts: headTilt(arc([0.035, -0.17], 0.05, -PI * 0.8, -PI * 0.25)), fill: null, stroke: INK, lw: 2, closed: false });
    return shapes;
  }

  // ===========================================================================
  // Timeline
  // ===========================================================================
  function ease(u) {
    u = clip(u, 0, 1);
    return u * u * (3 - 2 * u);
  }

  function ballistic(p0, p1, duration, t) {
    const vx = (p1[0] - p0[0]) / duration;
    const vy = (p1[1] - p0[1] + 0.5 * GRAVITY * duration ** 2) / duration;
    return [p0[0] + vx * t, p0[1] + vy * t - 0.5 * GRAVITY * t ** 2];
  }

  // z of the object while tossed: in front of the far arm, behind the body and the near arm
  const TOSS_Z = 3.1;

  function held(fig_x, foot_y, crouch, arm, h) {
    const hand = skeleton(fig_x, foot_y, crouch, arm).hand;
    return { obj_x: hand[0] + 0.1, obj_bottom: hand[1] - 0.12, obj_h: h, obj_z: TOSS_Z };
  }

  function interp(t, s, v) {
    // linear interpolation of v at positions t, for increasing s
    let j = 0;
    return t.map((ti) => {
      while (j < s.length - 2 && s[j + 1] < ti) j++;
      const span = s[j + 1] - s[j];
      const f = span > 0 ? clip((ti - s[j]) / span, 0, 1) : 0;
      return lerp(v[j], v[j + 1], f);
    });
  }

  function cumlen(loop) {
    const s = [0];
    for (let i = 1; i < loop.length; i++) s.push(s[i - 1] + norm(sub(loop[i], loop[i - 1])));
    return s;
  }

  function resampleClosed(xy, n = 160) {
    let area = 0;
    for (let i = 0; i < xy.length; i++) {
      const a = xy[i], b = xy[(i + 1) % xy.length];
      area += a[0] * b[1] - b[0] * a[1];
    }
    if (area < 0) xy = [...xy].reverse();
    let k = 0;
    xy.forEach((p, i) => { if (p[1] - p[0] > xy[k][1] - xy[k][0]) k = i; });
    xy = [...xy.slice(k), ...xy.slice(0, k)];
    const loop = [...xy, xy[0]];
    const s = cumlen(loop);
    const t = linspace(0, s[s.length - 1], n, false);
    const X = interp(t, s, loop.map((p) => p[0])), Y = interp(t, s, loop.map((p) => p[1]));
    return X.map((x, i) => [x, Y[i]]);
  }

  /** Mix a CSS colour with white (to = 255) or black (to = 0) by f. */
  function mixColor(color, to, f) {
    try {
      const c = document.createElement("canvas").getContext("2d");
      c.fillStyle = color;
      const hex = c.fillStyle;
      if (hex[0] !== "#") return color;
      const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      return `rgb(${v.map((x) => Math.round(x + (to - x) * f)).join(",")})`;
    } catch (e) {
      return color;
    }
  }
  /** A lighter tint of a CSS colour, for the flesh of a peeled object. */
  const lighten = (color, f) => mixColor(color, 255, f);
  /** A darker shade of a CSS colour, for the underside of the peeled skin. */
  const darken = (color, f) => mixColor(color, 0, f);

  /** The part of polygon `poly` where dot(p, n) >= s (or <= s when `below`), Sutherland-Hodgman. */
  function clipHalf(poly, n, s, below = false) {
    const f = (p) => (below ? -1 : 1) * (p[0] * n[0] + p[1] * n[1] - s);
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const fa = f(a), fb = f(b);
      if (fa >= 0) out.push(a);
      if ((fa >= 0) !== (fb >= 0)) out.push(lerpP(a, b, fa / (fa - fb)));
    }
    return out;
  }

  /** Move each edge of a counter-clockwise polygon (its corner points) inwards by d, mitred at the corners. */
  function insetCCW(loop, d) {
    const n = loop.length;
    const inward = (a, b) => { const t = sub(b, a), L = norm(t); return [-t[1] / L, t[0] / L]; };
    return loop.map((p, i) => {
      const n1 = inward(loop[(i - 1 + n) % n], p), n2 = inward(p, loop[(i + 1) % n]);
      const m = add(n1, n2), L = norm(m);
      if (L < 1e-9) return add(p, mul(n1, d));
      const dir = mul(m, 1 / L);
      return add(p, mul(dir, d / (dir[0] * n1[0] + dir[1] * n1[1])));
    });
  }

  const PUSH_CROUCH = 1.0, PUSH_ARM = 0.25;
  // the drawn palm is a circle of radius 0.075 centred 0.88 of the way along the arm
  const PALM = 0.88 * ARM, PALM_GAP = 0.068;
  // heights (fraction of the object's height) where the near and far palms touch its side
  const PUSH_NEAR_Y = 0.45, PUSH_FAR_Y = 0.8;
  const palmOf = ([root, hand]) => add(root, mul(sub(hand, root), PALM / ARM));

  /**
   * Where a palm centre should be to touch the object's left (near) side at height fraction yu,
   * relative to the object's bottom-centre.
   */
  function sideContact(obj, obj_h, yu) {
    const u = obj.unit_xy;
    let best = null;
    for (let i = 0; i < u.length; i++) {
      const [x0, y0] = u[i], [x1, y1] = u[(i + 1) % u.length];
      if (y0 === y1 || yu < Math.min(y0, y1) || yu > Math.max(y0, y1)) continue;
      const x = x0 + ((yu - y0) / (y1 - y0)) * (x1 - x0);
      if (!best || x < best.x) best = { x, e: [(x1 - x0) * obj.width, (y1 - y0) * obj_h] };
    }
    let n = [-best.e[1], best.e[0]];
    if (n[0] > 0) n = mul(n, -1);
    return add([best.x * obj.width, yu * obj_h], mul(n, PALM_GAP / norm(n)));
  }

  /** Torso lean that puts the near palm on the object's side, and the hip's offset behind the object. */
  function pushPose(obj, obj_h) {
    const target = sideContact(obj, obj_h, PUSH_NEAR_Y);
    const palm = (lean) => palmOf(skeleton(0, 0, PUSH_CROUCH, PUSH_ARM, lean).arms[0]);
    let lo = 0, hi = 1.5;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (palm(mid)[1] > target[1]) lo = mid;
      else hi = mid;
    }
    const lean = (lo + hi) / 2;
    return [lean, palm(lean)[0] - target[0]];
  }

  /**
   * List of [duration_s, action_label, state_fn(u in [0, 1]) -> state].
   * objs: {toss, jump, push, peel}, one object per action (see makeObjectSet). Between actions the
   * old object fades out and the next one fades in where it lay.
   * pushStyle: how the alien moves the object in "3. Push":
   *   "arms"  - (default) feet stay planted; the arms (and a little body rock) push the object
   *   "glide" - alien and object slide together, feet gliding along the ground
   */
  function buildTimeline(objs, pushStyle = "arms") {
    const T = objs.toss, Q = objs.jump, P = objs.push, L = objs.peel;
    const ht = T.height;              // tossed triangle
    const hs = Q.height * SQUASH_RATIO; // squashed square
    const hp = P.height;              // pushed hexagon
    const hl = L.height;              // peeled circle
    const toss = "1. Toss", jump = "2. Jump & squash", push = "3. Push", peel = "4. Peel";
    const pose = (fig_x, foot_y, crouch, arm, lean = 0, o = {}) => ({ fig_x, foot_y, crouch, arm, lean, ...o });
    const ground = (o, oh) => ({ obj: o, obj_x: LAND_X, obj_bottom: 0, obj_h: oh });

    // old object fades out, then the new one fades in; the alien stands (and steps from x0 to x1)
    const SWAP_T = 0.8;
    const swap = (A, ha, B, hb, x0, x1) => (u) => {
      const first = u < 0.5;
      const step = Math.sin(PI * clip((u - 0.25) / 0.5, 0, 1));
      return pose(lerp(x0, x1, ease((u - 0.25) / 0.5)), 0, 0.12 * step * (x0 !== x1), 0.15, 0, {
        ...(first ? ground(A, ha) : ground(B, hb)),
        obj_alpha: first ? 1 - ease(u / 0.5) : ease((u - 0.5) / 0.5),
      });
    };

    // --- toss
    const heldT = (c, a) => ({ obj: T, ...held(FIG_X, 0, c, a, ht) });
    const hold = () => pose(FIG_X, 0, 0, 1.3, 0, heldT(0, 1.3));
    const windup = (u) => {
      const c = lerp(0, 0.45, ease(u)), a = lerp(1.3, 0.8, ease(u));
      return pose(FIG_X, 0, c, a, 0, heldT(c, a));
    };
    const throwFn = (u) => {
      const c = lerp(0.45, 0, ease(u)), a = lerp(0.8, 2.4, ease(u));
      return pose(FIG_X, 0, c, a, 0, heldT(c, a));
    };
    const release = held(FIG_X, 0, 0, 2.4, ht);
    const flight_t = 1.0;
    const flight = (u) => {
      const [x, b] = ballistic([release.obj_x, release.obj_bottom], [LAND_X, 0], flight_t, u * flight_t);
      return pose(FIG_X, 0, 0, lerp(2.4, 0.15, ease(u / 0.5)), 0, { obj: T, obj_x: x, obj_bottom: b, obj_h: ht, obj_z: TOSS_Z });
    };
    const rest = () => pose(FIG_X, 0, 0, 0.15, 0, ground(T, ht));

    // --- jump & squash (the square)
    const hq = Q.height;
    const jump_t = 0.8;
    const crouchDown = (u) => pose(FIG_X, 0, lerp(0, 0.7, ease(u)), lerp(0.15, -0.7, ease(u)), 0, ground(Q, hq));
    const airborne = (u) => {
      const [x, y] = ballistic([FIG_X, 0], [LAND_X, hq], jump_t, u * jump_t);
      const c = u < 0.15 ? lerp(0.7, 0.2, u / 0.15) : 0.2 + 0.3 * Math.sin((PI * (u - 0.15)) / 0.85);
      return pose(x, y, c, lerp(-0.7, 2.6, ease(u / 0.6)), 0, ground(Q, hq));
    };
    const squash = (u) => {
      const oh = lerp(hq, hs, ease(u));
      return pose(LAND_X, oh, lerp(0.2, 0.65, ease(u)), lerp(2.6, 1.4, ease(u)), 0, ground(Q, oh));
    };
    const recover = (u) => pose(LAND_X, hs, lerp(0.65, 0, ease(u)), lerp(1.4, 0.2, ease(u)), 0, ground(Q, hs));
    const stand = () => pose(LAND_X, hs, 0, 0.2, 0, ground(Q, hs));

    // --- contact with an object's near side (used by push and peel)
    const C = PUSH_CROUCH, A = PUSH_ARM;
    const farReach = (root, target) => {
      const v = sub(target, root);
      return { arm2: Math.atan2(v[0], -v[1]), len2: Math.min(norm(v) / (PALM / ARM), ARM) };
    };
    const contact = (o, oh) => {
      const [lean, offset] = pushPose(o, oh);
      const behind = LAND_X - offset;
      // palm targets on the object's near side (both hands), and the far arm that reaches them
      const nearT = add([LAND_X, 0], sideContact(o, oh, PUSH_NEAR_Y));
      const farT = add([LAND_X, 0], sideContact(o, oh, PUSH_FAR_Y));
      const farStart = farReach(skeleton(behind, 0, C, A, lean).arms[0][0], farT);
      // blend the far arm from its default (near arm + 0.15) to touching the object
      const farBlend = (a, e) => ({ arm2: lerp(a + 0.15, farStart.arm2, e), len2: lerp(ARM, farStart.len2, e) });
      const touching = () => pose(behind, 0, C, A, lean, { ...ground(o, oh), ...farStart });
      return { lean, behind, nearT, farT, farStart, farBlend, touching };
    };

    // --- push back and forth (the hexagon)
    const cp = contact(P, hp);
    const behind = cp.behind, lean = cp.lean;
    const hop_t = 0.6;
    // hop down off the squashed square, landing where the alien will push from
    const hopDown = (u) => {
      const [x, y] = ballistic([LAND_X, hs], [behind, 0], hop_t, u * hop_t);
      return pose(x, y, 0.15 + 0.25 * Math.sin(PI * u), lerp(0.2, 0.15, ease(u)), 0, ground(Q, hs));
    };
    const bend = (u) => {
      const e = ease(u), a = lerp(0.15, A, e);
      return pose(behind, 0, lerp(0, C, e), a, lerp(0, lean, e), { ...ground(P, hp), ...cp.farBlend(a, e) });
    };
    const pushed = (dd) => ({ obj: P, obj_x: LAND_X + dd, obj_bottom: 0, obj_h: hp });
    const plantedFeet = [[behind - 0.1, 0], [behind + 0.1, 0]];
    // "arms": feet planted, hips rock forward a little, torso lean + arm angle solved so the palms stay on the object's side
    const reachPose = (dd) => {
      const hipX = behind + 0.4 * dd;
      const target = add(cp.nearT, [dd, 0]);
      const rootAt = (ln) => skeleton(hipX, 0, C, 0, ln).arms[0][0];
      let lo = 0, hi = 1.5; // the shoulder gets closer to the target as the torso leans further
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        if (norm(sub(target, rootAt(mid))) > PALM) lo = mid;
        else hi = mid;
      }
      const ln = (lo + hi) / 2;
      const root = rootAt(ln), v = sub(target, root);
      const far = farReach(root, add(cp.farT, [dd, 0]));
      return pose(hipX, 0, C, Math.atan2(v[0], -v[1]), ln, { feet: plantedFeet, ...pushed(dd), ...far });
    };
    const slide = (d0, d1) => (u) => {
      const dd = lerp(d0, d1, ease(u));
      if (pushStyle === "arms") return reachPose(dd);
      return pose(behind + dd, 0, C, A, lean, { ...pushed(dd), ...cp.farStart });
    };
    const straighten = (u) => {
      const e = ease(u), a = lerp(A, 0.15, e);
      return pose(behind, 0, lerp(C, 0, e), a, lerp(lean, 0, e), { ...ground(P, hp), ...cp.farBlend(a, 1 - e) });
    };
    const done = () => pose(behind, 0, 0, 0.15, 0, ground(P, hp));

    // --- pick up the circle, then peel off the whole skin
    const cl = contact(L, hl);
    const bx = cl.behind;
    const HELD_Z = 3.55; // between the far arm (behind) and the near arm (in front)
    const heldAt = (c, a, ln = 0) => {
      const hand = skeleton(bx, 0, c, a, ln).hand;
      return [hand[0] + 0.1, hand[1] - 0.12];
    };
    const bendDown = (u) => {
      const e = ease(u), a = lerp(0.15, A, e);
      return pose(bx, 0, lerp(0, C, e), a, lerp(0, cl.lean, e), { ...ground(L, hl), ...cl.farBlend(a, e) });
    };
    // the object moves with the near palm; its grip slides from the side to the usual held position
    const gripStart = sub([LAND_X, 0], cl.nearT);
    const nearPalm = (c, a, ln) => palmOf(skeleton(bx, 0, c, a, ln).arms[0]);
    const gripEnd = sub(heldAt(0, 1.3), nearPalm(0, 1.3, 0));
    const lift = (u) => {
      const e = ease(u);
      const c = lerp(C, 0, e), a = lerp(A, 1.3, e), ln = lerp(cl.lean, 0, e);
      const [x, b] = add(nearPalm(c, a, ln), lerpP(gripStart, gripEnd, ease(clip((u - 0.25) / 0.75, 0, 1))));
      return pose(bx, 0, c, a, ln, { obj: L, obj_x: x, obj_bottom: b, obj_h: hl, obj_z: HELD_Z, ...cl.farBlend(a, 1 - e) });
    };
    const objStart = resampleClosed(L.outline(0, 0, hl));
    const HOLD_A = 1.3;
    const base = heldAt(0, HOLD_A); // bottom-centre of the object in the near hand
    const LAYER = 0.04;             // thickness of the skin (the peeled object is this much smaller)
    const toCW = (loop) => shift([loop[0], ...loop.slice(1).reverse()], base);
    const outerCW = toCW(objStart);
    const innerCW = toCW(resampleClosed(insetCCW(L.outline(0, 0, hl), LAYER)));
    const flesh = lighten(L.color, 0.45);
    const underside = darken(L.color, 0.25);
    const shapeOf = (z, pts, fill) => ({ z, pts, fill, stroke: INK, lw: 1.5, closed: true });

    // The whole skin (front face included) comes off as one sheet. A vertical peel line sweeps across
    // the object from its near (left) edge to its far edge. Skin the line has passed is lifted off and
    // laid back towards the alien along FOLD, showing its darker underside; the far hand holds the
    // sheet by its top-left corner.
    const n = [1, 0];
    const dot = (p) => p[0];
    const corner = outerCW.reduce((m, p) => (p[0] < m[0] - 1e-6 || (Math.abs(p[0] - m[0]) <= 1e-6 && p[1] > m[1]) ? p : m));
    const s0 = dot(corner), s1 = Math.max(...outerCW.map(dot));
    const FOLD = [-0.85, 0.45]; // back towards the alien and up (it is also tilted out towards the viewer)
    const fold = (p, sf) => { const d = sf - dot(p); return add(add(p, mul(n, d)), mul(FOLD, d)); };
    const peelAt = (e) => {
      const sf = lerp(s0, s1 + 1e-6, e);
      return {
        skin: clipHalf(outerCW, n, sf),                                  // still on the object
        flap: clipHalf(outerCW, n, sf, true).map((p) => fold(p, sf)),     // peeled off, folded up
        hand: fold(corner, sf),
      };
    };

    const farRoot = skeleton(bx, 0, 0, HOLD_A).arms[1][0];
    const farArm = (target) => {
      const v = sub(target, farRoot);
      return { arm2: Math.atan2(v[0], -v[1]), len2: Math.min(norm(v) / (PALM / ARM), ARM) };
    };
    const FAR_REST = HOLD_A + 0.15;
    const peelStart = farArm(corner);
    const held_ = (o) => pose(bx, 0, 0, HOLD_A, 0, { obj: L, obj_z: HELD_Z, ...o });

    const reachPeel = (u) => {
      const e = ease(u);
      return held_({ obj_xy: outerCW, arm2: lerp(FAR_REST, peelStart.arm2, e), len2: lerp(ARM, peelStart.len2, e) });
    };
    const peeling = (u) => {
      const { skin, flap, hand } = peelAt(ease(u));
      const extra = [];
      if (skin.length > 2) extra.push(shapeOf(HELD_Z + 0.001, skin, L.color));
      if (flap.length > 2) extra.push(shapeOf(HELD_Z + 0.002, flap, underside));
      return held_({ obj_xy: innerCW, obj_fill: flesh, ...farArm(hand), extra });
    };
    // once fully peeled the sheet is dropped and lands crumpled on the ground
    const released = peelAt(1);
    // each point of the sheet goes to the same angle around a low, lumpy heap (flat on the ground)
    const mid = mul(released.flap.reduce(add, [0, 0]), 1 / released.flap.length);
    const pileXY = released.flap.map((p) => {
      const th = Math.atan2(p[1] - mid[1], p[0] - mid[0]);
      const top = Math.max(Math.sin(th), 0) * (0.08 + 0.025 * Math.sin(5 * th));
      return [base[0] + 0.05 + 0.24 * Math.cos(th), 0.005 + top];
    });
    const pile = shapeOf(HELD_Z + 0.002, pileXY, underside);
    const dropPeel = (u) => {
      const e = ease(u);
      const sheet = shapeOf(HELD_Z + 0.002, lerpPts(released.flap, pileXY, u * u), underside);
      return held_({ obj_xy: innerCW, obj_fill: flesh, ...farArm(released.hand), arm2: lerp(farArm(released.hand).arm2, FAR_REST, e), len2: lerp(farArm(released.hand).len2, ARM, e), extra: [sheet] });
    };
    const peeled = () => held_({ obj_xy: innerCW, obj_fill: flesh, extra: [pile] });

    const pushes = [];
    const { dist, dur } = PUSH_STYLE[pushStyle] || PUSH_STYLE.arms;
    for (let i = 0; i < PUSH_REPS; i++) pushes.push([dur, push, slide(0, dist)], [dur, push, slide(dist, 0)]);

    return [
      [0.8, toss, hold], [0.4, toss, windup], [0.25, toss, throwFn], [flight_t, toss, flight], [0.6, toss, rest],
      [SWAP_T, jump, swap(T, ht, Q, hq, FIG_X, FIG_X)],
      [0.45, jump, crouchDown], [jump_t, jump, airborne], [0.3, jump, squash], [0.5, jump, recover], [0.8, jump, stand],
      [hop_t, jump, hopDown], [0.4, jump, () => pose(behind, 0, 0, 0.15, 0, ground(Q, hs))],
      [SWAP_T, push, swap(Q, hs, P, hp, behind, behind)],
      [0.5, push, bend], [0.3, push, cp.touching], ...pushes, [0.5, push, straighten], [1.0, push, done],
      [SWAP_T, peel, swap(P, hp, L, hl, behind, bx)],
      [0.5, peel, bendDown], [0.3, peel, cl.touching], [0.8, peel, lift], [0.3, peel, () => held_({ obj_xy: outerCW })],
      [0.5, peel, reachPeel], [2.2, peel, peeling], [0.8, peel, dropPeel], [1.2, peel, peeled],
    ];
  }

  function stateAt(timeline, t) {
    for (const [duration, label, fn] of timeline) {
      if (t < duration) return [label, fn(t / duration)];
      t -= duration;
    }
    const [, label, fn] = timeline[timeline.length - 1];
    return [label, fn(1.0)];
  }

  const totalDuration = (timeline) => timeline.reduce((s, [d]) => s + d, 0);

  // ===========================================================================
  // Rendering
  // ===========================================================================
  const XLIM = [-1.4, 3.4], YLIM = [-0.4, 4.1];
  const PX_PER_UNIT = 160;                          // 720 px tall canvas
  const W = (XLIM[1] - XLIM[0]) * PX_PER_UNIT;      // 768
  const H = (YLIM[1] - YLIM[0]) * PX_PER_UNIT;      // 720
  const PT = 100 / 72;                              // points -> px at 100 dpi

  /** Every shape in the scene for a given state, sorted back-to-front. */
  function sceneShapes(style, s) {
    const skel = skeleton(s.fig_x, s.foot_y, s.crouch, s.arm, s.lean, s.feet, s.arm2, s.len2 ?? ARM);
    skel.antenna = s.antenna ?? 1.0;
    const shapes = alienShapes(skel, style);
    const objPts = s.obj_xy || s.obj.outline(s.obj_x, s.obj_bottom, s.obj_h);
    shapes.push({ z: s.obj_z ?? 2, pts: objPts, fill: s.obj_fill || s.obj.color, stroke: "black", lw: 1.5, closed: true, alpha: s.obj_alpha ?? 1 });
    if (s.extra) shapes.push(...s.extra);
    // stable sort keeps insertion order for equal z
    return shapes.sort((a, b) => a.z - b.z);
  }

  function setupCanvas(canvas) {
    const dpr = global.devicePixelRatio || 1;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  }

  function drawFrame(ctx, style, s) {
    const X = (x) => (x - XLIM[0]) * PX_PER_UNIT;
    const Y = (y) => (YLIM[1] - y) * PX_PER_UNIT;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = GROUND;
    ctx.fillRect(0, Y(0), W, H - Y(0));
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5 * PT;
    ctx.beginPath();
    ctx.moveTo(0, Y(0));
    ctx.lineTo(W, Y(0));
    ctx.stroke();

    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (const sh of sceneShapes(style, s)) {
      if (sh.alpha === 0) continue;
      ctx.globalAlpha = sh.alpha ?? 1;
      ctx.beginPath();
      sh.pts.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
      if (sh.closed) ctx.closePath();
      if (sh.fill) {
        ctx.fillStyle = sh.fill;
        ctx.fill();
      }
      if (sh.stroke) {
        ctx.strokeStyle = sh.stroke;
        ctx.lineWidth = sh.lw * PT;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  /**
   * Play one trial's animation on `canvas`. Resolves when it has finished.
   * objs: one object per action, {toss, jump, push, peel} (see makeObjectSet).
   * opts.push: push style, "arms" (default) or "glide" (see buildTimeline).
   */
  function play(canvas, style, objs, opts = {}) {
    const ctx = setupCanvas(canvas);
    const timeline = buildTimeline(objs, opts.push);
    const total = totalDuration(timeline);
    let frames = 0, t0 = null;
    return new Promise((resolve) => {
      function tick(now) {
        if (t0 === null) t0 = now;
        const t = (now - t0) / 1000;
        const [, s] = stateAt(timeline, Math.min(t, total));
        drawFrame(ctx, style, s);
        frames++;
        if (t < total) requestAnimationFrame(tick);
        else resolve({ duration_s: t, frames });
      }
      requestAnimationFrame(tick);
    });
  }

  // ===========================================================================
  // Random trials (seeded, so a participant's pairings can be reproduced)
  // ===========================================================================
  function mulberry32(seed) {
    return function () {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function randomTrials(n, seed, alienName) {
    const rng = mulberry32(seed);
    const choice = (arr) => arr[Math.floor(rng() * arr.length)];
    const out = [];
    for (let i = 0; i < n; i++) {
      const style = alienName ? ALIENS_BY_NAME[alienName] : choice(ALIENS);
      // a different random colour for each action's object (no repeats within a trial)
      const pool = [...OBJECT_COLORS];
      const colors = {};
      for (const a of ACTIONS) colors[a] = pool.splice(Math.floor(rng() * pool.length), 1)[0];
      out.push({ style, objs: makeObjectSet(colors) });
    }
    return out;
  }

  global.AlienAnim = {
    ALIENS, ALIENS_BY_NAME, OBJECT_SHAPES, OBJECT_COLORS, ACTION_SHAPES, ACTIONS,
    makeObject, makeObjectSet, randomTrials, play, buildTimeline, stateAt, totalDuration, sceneShapes, skeleton,
    setupCanvas, drawFrame,
  };
})(typeof window !== "undefined" ? window : this);
