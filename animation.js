/*
 * The alien vector puppet tosses, squashes, pushes, peels and squeezes an object.
 *
 * Every frame is a list of filled outlines sorted by z-order, drawn on a <canvas>.
 *
 * Public API (window.AlienAnim):
 *   ALIENS, OBJECT_SHAPES, OBJECT_COLORS
 *   makeObject(shape, color)            -> object for a trial
 *   randomTrials(n, seed, alienName)    -> [{style, obj}, ...]
 *   play(canvas, style, obj, opts)      -> Promise resolving to {duration_s, frames} when the animation ends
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
  };
  const OBJECT_COLORS = ["red", "blue", "green", "orange", "purple", "pink", "teal", "brown", "black", "white"];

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

  function held(fig_x, foot_y, crouch, arm, h) {
    const hand = skeleton(fig_x, foot_y, crouch, arm).hand;
    return { obj_x: hand[0] + 0.1, obj_bottom: hand[1] - 0.12, obj_h: h };
  }

  function topAt(obj, xf) {
    const u = obj.unit_xy;
    const ys = [];
    for (let i = 0; i < u.length; i++) {
      const [x0, y0] = u[i], [x1, y1] = u[(i + 1) % u.length];
      if (x0 !== x1 && Math.min(x0, x1) <= xf && xf <= Math.max(x0, x1)) ys.push(y0 + ((xf - x0) / (x1 - x0)) * (y1 - y0));
    }
    return Math.max(...ys);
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

  function resamplePath(pts, n) {
    const s = cumlen(pts);
    const t = linspace(0, s[s.length - 1], n);
    const X = interp(t, s, pts.map((p) => p[0])), Y = interp(t, s, pts.map((p) => p[1]));
    return X.map((x, i) => [x, Y[i]]);
  }

  /** A lighter tint of a CSS colour (mix with white by f), for the inside of a peeled object. */
  function lighten(color, f) {
    try {
      const c = document.createElement("canvas").getContext("2d");
      c.fillStyle = color;
      const hex = c.fillStyle;
      if (hex[0] !== "#") return color;
      const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      return `rgb(${v.map((x) => Math.round(x + (255 - x) * f)).join(",")})`;
    } catch (e) {
      return color;
    }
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

  const LIQUID = "#7cc7e8";

  const PUSH_CROUCH = 1.0, PUSH_ARM = 0.25;

  function pushPose(obj, obj_h) {
    const xf = -0.18;
    // the drawn palm's lowest point sits ~0.02 above the skeleton hand, so aim just below the top
    const target = [xf * obj.width, topAt(obj, xf) * obj_h - 0.01];
    const hand = (lean) => skeleton(0, 0, PUSH_CROUCH, PUSH_ARM, lean).hand;
    let lo = 0, hi = 1.3;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (hand(mid)[1] > target[1]) lo = mid;
      else hi = mid;
    }
    const lean = (lo + hi) / 2;
    return [lean, hand(lean)[0] - target[0]];
  }

  /**
   * List of [duration_s, action_label, state_fn(u in [0, 1]) -> state].
   * pushStyle: how the alien moves the object in "3. Push":
   *   "arms"  - (default) feet stay planted; the arms (and a little body rock) push the object
   *   "glide" - alien and object slide together, feet gliding along the ground
   */
  function buildTimeline(obj, pushStyle = "arms") {
    const h = obj.height;
    const hs = h * SQUASH_RATIO;
    const toss = "1. Toss", jump = "2. Jump & squash", push = "3. Push", peel = "4. Peel", squeeze = "5. Squeeze";
    const pose = (fig_x, foot_y, crouch, arm, lean = 0, o = {}) => ({ fig_x, foot_y, crouch, arm, lean, ...o });

    // --- toss
    const hold = () => pose(FIG_X, 0, 0, 1.3, 0, held(FIG_X, 0, 0, 1.3, h));
    const windup = (u) => {
      const c = lerp(0, 0.45, ease(u)), a = lerp(1.3, 0.8, ease(u));
      return pose(FIG_X, 0, c, a, 0, held(FIG_X, 0, c, a, h));
    };
    const throwFn = (u) => {
      const c = lerp(0.45, 0, ease(u)), a = lerp(0.8, 2.4, ease(u));
      return pose(FIG_X, 0, c, a, 0, held(FIG_X, 0, c, a, h));
    };
    const release = held(FIG_X, 0, 0, 2.4, h);
    const flight_t = 1.0;
    const flight = (u) => {
      const [x, b] = ballistic([release.obj_x, release.obj_bottom], [LAND_X, 0], flight_t, u * flight_t);
      return pose(FIG_X, 0, 0, lerp(2.4, 0.15, ease(u / 0.5)), 0, { obj_x: x, obj_bottom: b, obj_h: h });
    };
    const rest = () => pose(FIG_X, 0, 0, 0.15, 0, { obj_x: LAND_X, obj_bottom: 0, obj_h: h });

    // --- jump & squash
    const onGround = (oh) => ({ obj_x: LAND_X, obj_bottom: 0, obj_h: oh });
    const jump_t = 0.8;
    const crouchDown = (u) => pose(FIG_X, 0, lerp(0, 0.7, ease(u)), lerp(0.15, -0.7, ease(u)), 0, onGround(h));
    const airborne = (u) => {
      const [x, y] = ballistic([FIG_X, 0], [LAND_X, h], jump_t, u * jump_t);
      const c = u < 0.15 ? lerp(0.7, 0.2, u / 0.15) : 0.2 + 0.3 * Math.sin((PI * (u - 0.15)) / 0.85);
      return pose(x, y, c, lerp(-0.7, 2.6, ease(u / 0.6)), 0, onGround(h));
    };
    const squash = (u) => {
      const oh = lerp(h, hs, ease(u));
      return pose(LAND_X, oh, lerp(0.2, 0.65, ease(u)), lerp(2.6, 1.4, ease(u)), 0, onGround(oh));
    };
    const recover = (u) => pose(LAND_X, hs, lerp(0.65, 0, ease(u)), lerp(1.4, 0.2, ease(u)), 0, onGround(hs));
    const stand = () => pose(LAND_X, hs, 0, 0.2, 0, onGround(hs));

    // --- push back and forth
    const [lean, offset] = pushPose(obj, hs);
    const behind = LAND_X - offset;
    const hop_t = 0.6;
    const C = PUSH_CROUCH, A = PUSH_ARM;
    const hopDown = (u) => {
      const [x, y] = ballistic([LAND_X, hs], [behind, 0], hop_t, u * hop_t);
      return pose(x, y, 0.15 + 0.25 * Math.sin(PI * u), lerp(0.2, -0.5, ease(u)), 0, onGround(hs));
    };
    const bend = (u) => {
      const e = ease(u);
      return pose(behind, 0, lerp(0.15, C, e), lerp(-0.5, A, e), lerp(0, lean, e), onGround(hs));
    };
    const pushed = (dd) => ({ obj_x: LAND_X + dd, obj_bottom: 0, obj_h: hs });
    const plantedFeet = [[behind - 0.1, 0], [behind + 0.1, 0]];
    // "arms": feet planted, hips rock forward a little, torso lean + arm angle solved so the hand stays on the object
    const handStart = skeleton(behind, 0, C, A, lean).hand;
    const reachPose = (dd) => {
      const hipX = behind + 0.4 * dd;
      const target = add(handStart, [dd, 0]);
      const rootAt = (ln) => skeleton(hipX, 0, C, 0, ln).arms[0][0];
      let lo = 0, hi = 1.5; // the shoulder gets closer to the target as the torso leans further
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        if (norm(sub(target, rootAt(mid))) > ARM) lo = mid;
        else hi = mid;
      }
      const ln = (lo + hi) / 2;
      const v = sub(target, rootAt(ln));
      return pose(hipX, 0, C, Math.atan2(v[0], -v[1]), ln, { feet: plantedFeet, ...pushed(dd) });
    };
    const slide = (d0, d1) => (u) => {
      const dd = lerp(d0, d1, ease(u));
      if (pushStyle === "arms") return reachPose(dd);
      return pose(behind + dd, 0, C, A, lean, pushed(dd));
    };
    const straighten = (u) => {
      const e = ease(u);
      return pose(behind, 0, lerp(C, 0, e), lerp(A, 0.15, e), lerp(lean, 0, e), onGround(hs));
    };
    const done = () => pose(behind, 0, 0, 0.15, 0, onGround(hs));

    // --- pick it up, then peel off the outer layer
    const HELD_Z = 3.55; // between the far arm (behind) and the near arm (in front)
    const heldAt = (c, a, ln = 0) => {
      const hand = skeleton(behind, 0, c, a, ln).hand;
      return [hand[0] + 0.1, hand[1] - 0.12];
    };
    const bendDown = (u) => {
      const e = ease(u);
      return pose(behind, 0, lerp(0, C, e), lerp(0.15, A, e), lerp(0, lean, e), onGround(hs));
    };
    const lift = (u) => {
      const e = ease(u);
      const c = lerp(C, 0, e), a = lerp(A, 1.3, e), ln = lerp(lean, 0, e);
      const [x, b] = lerpP([LAND_X, 0], heldAt(c, a, ln), e);
      return pose(behind, 0, c, a, ln, { obj_x: x, obj_bottom: b, obj_h: hs, obj_z: HELD_Z });
    };
    const objStart = resampleClosed(obj.outline(0, 0, hs));
    const HOLD_A = 1.3;
    const base = heldAt(0, HOLD_A); // bottom-centre of the object in the near hand
    const LAYER = 0.04;             // thickness of the peel
    // clockwise from the top-left corner, so the peel runs along the top first
    const toCW = (loop) => shift([loop[0], ...loop.slice(1).reverse()], base);
    const outerCW = toCW(objStart);
    const innerCW = toCW(resampleClosed(insetCCW(obj.outline(0, 0, hs), LAYER)));
    const midCW = outerCW.map((p, i) => lerpP(p, innerCW[i], 0.5));
    const N = outerCW.length;
    const perimeter = cumlen([...midCW, midCW[0]])[N];
    const flesh = lighten(obj.color, 0.45);
    const shapeOf = (z, pts, fill) => ({ z, pts, fill, stroke: INK, lw: 1.5, closed: true });

    const farRoot = skeleton(behind, 0, 0, HOLD_A).arms[1][0];
    const farArm = (target) => {
      const v = sub(target, farRoot);
      return { arm2: Math.atan2(v[0], -v[1]), len2: Math.min(norm(v), ARM) };
    };
    const FAR_REST = HOLD_A + 0.15;
    const peelStart = farArm(midCW[0]);
    const PULL_A = 2.3; // far arm raised up and forward, holding the end of the peel
    const pullHand = (e) => {
      const a = lerp(peelStart.arm2, PULL_A, e), len = lerp(peelStart.len2, ARM, e);
      return add(farRoot, mul([Math.sin(a), -Math.cos(a)], len));
    };
    // centre line of the peeled strip: from where it is still attached, up to the hand, the rest hanging down
    const peelLine = (k, hand, L) => {
      const A = midCW[k % N];
      const extra = L - norm(sub(hand, A));
      const pts = [A, hand];
      if (extra > 0.01) pts.push(add(hand, [0.03, -0.5 * extra]), add(hand, [0, -extra]));
      return resamplePath(pts, 40);
    };
    const strip = (line) => shapeOf(HELD_Z + 0.002, ribbon(line, LAYER, LAYER), obj.color);
    const held_ = (o) => pose(behind, 0, 0, HOLD_A, 0, { obj_z: HELD_Z, ...o });

    const reachPeel = (u) => {
      const e = ease(u);
      return held_({ obj_xy: outerCW, arm2: lerp(FAR_REST, peelStart.arm2, e), len2: lerp(ARM, peelStart.len2, e) });
    };
    const peeling = (u) => {
      const e = ease(u);
      const k = Math.min(Math.floor(u * N), N - 1);
      const hand = pullHand(e);
      const ring = [...outerCW.slice(k), outerCW[0], innerCW[0], ...innerCW.slice(k).reverse()];
      const extra = [shapeOf(HELD_Z + 0.001, ring, obj.color)];
      if (u * perimeter > 0.03) extra.push(strip(peelLine(k, hand, u * perimeter)));
      return held_({ obj_xy: innerCW, obj_fill: flesh, ...farArm(hand), extra });
    };
    const releasedLine = peelLine(N - 1, pullHand(1), perimeter);
    const pileLine = linspace(-0.22, 0.22, 40).map((x, i) => [base[0] + 0.05 + x, 0.03 + 0.07 * Math.abs(Math.sin((5 * PI * i) / 39))]);
    const pile = strip(pileLine);
    const dropPeel = (u) => {
      const e = ease(u);
      const line = lerpPts(releasedLine, pileLine, u * u);
      return held_({ obj_xy: innerCW, obj_fill: flesh, arm2: lerp(PULL_A, FAR_REST, e), extra: [strip(line)] });
    };
    const peeled = () => held_({ obj_xy: innerCW, obj_fill: flesh, extra: [pile] });

    // --- squeeze it with both hands; liquid spurts out of the top and pools on the ground
    const SQ_T = 3.2;
    const PULSES = [0.9, 2.3];          // times of the two hardest squeezes (s)
    const squeezeAt = (t) => PULSES.reduce((m, tc) => Math.max(m, Math.exp(-(((t - tc) / 0.35) ** 2))), 0);
    const grip = skeleton(behind, 0, 0, HOLD_A).hand;
    const cx = base[0];
    const squeezed = (k) =>
      innerCW.map(([x, y]) => [cx + (x - cx) * (1 - 0.5 * k * Math.exp(-(((y - grip[1]) / 0.12) ** 2))), base[1] + (y - base[1]) * (1 + 0.35 * k)]);
    const topY = Math.max(...squeezed(1).map((p) => p[1]));
    const spout = [cx + 0.02, topY];
    const hash = (i) => { const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };
    const drops = [];
    PULSES.forEach((tc, j) => {
      for (let i = 0; i < 14; i++) {
        const q = 14 * j + i;
        drops.push({ te: tc - 0.25 + (0.5 * i) / 14, vx: 0.35 + 0.6 * hash(q), vy: 1.6 + 1.2 * hash(q + 100) });
      }
    });
    drops.forEach((d) => {
      // time to fall from the spout back to the ground
      d.tl = (d.vy + Math.sqrt(d.vy ** 2 + 2 * GRAVITY * spout[1])) / GRAVITY;
      d.xl = spout[0] + d.vx * d.tl;
    });
    const puddleX = drops.reduce((s, d) => s + d.xl, 0) / drops.length;
    const puddle = (frac) => ({ z: 1.5, pts: ellipse([puddleX, 0.02], 0.4 * Math.sqrt(frac), 0.035), fill: LIQUID, stroke: INK, lw: 1.0, closed: true });
    const squeezing = (u) => {
      const t = u * SQ_T, k = squeezeAt(t);
      const a = HOLD_A - 0.07 * k;
      const extra = [pile];
      let landed = 0;
      for (const d of drops) {
        const dt = t - d.te;
        if (dt <= 0) continue;
        if (dt >= d.tl) { landed++; continue; }
        const p = [spout[0] + d.vx * dt, spout[1] + d.vy * dt - 0.5 * GRAVITY * dt * dt];
        extra.push({ z: HELD_Z + 0.003, pts: ellipse(p, 0.03, 0.03, 16), fill: LIQUID, stroke: INK, lw: 1.0, closed: true });
      }
      if (landed) extra.push(puddle(landed / drops.length));
      return pose(behind, 0, 0.06 * k, a, 0, { obj_xy: squeezed(k), obj_fill: flesh, obj_z: HELD_Z, arm2: a, extra });
    };
    const squeezedDone = () => ({ ...squeezing(1), extra: [pile, puddle(1)] });

    const pushes = [];
    const { dist, dur } = PUSH_STYLE[pushStyle] || PUSH_STYLE.arms;
    for (let i = 0; i < PUSH_REPS; i++) pushes.push([dur, push, slide(0, dist)], [dur, push, slide(dist, 0)]);

    return [
      [0.8, toss, hold], [0.4, toss, windup], [0.25, toss, throwFn], [flight_t, toss, flight], [0.6, toss, rest],
      [0.45, jump, crouchDown], [jump_t, jump, airborne], [0.3, jump, squash], [0.5, jump, recover], [0.8, jump, stand],
      [hop_t, push, hopDown], [0.5, push, bend], ...pushes, [0.5, push, straighten], [1.0, push, done],
      [0.5, peel, bendDown], [0.7, peel, lift], [0.3, peel, () => held_({ obj_xy: outerCW })],
      [0.5, peel, reachPeel], [2.2, peel, peeling], [0.8, peel, dropPeel], [0.6, peel, peeled],
      [SQ_T, squeeze, squeezing], [1.2, squeeze, squeezedDone],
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
  function sceneShapes(style, obj, s) {
    const skel = skeleton(s.fig_x, s.foot_y, s.crouch, s.arm, s.lean, s.feet, s.arm2, s.len2 ?? ARM);
    skel.antenna = s.antenna ?? 1.0;
    const shapes = alienShapes(skel, style);
    const objPts = s.obj_xy || obj.outline(s.obj_x, s.obj_bottom, s.obj_h);
    shapes.push({ z: s.obj_z ?? 2, pts: objPts, fill: s.obj_fill || obj.color, stroke: "black", lw: 1.5, closed: true });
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

  function drawFrame(ctx, style, obj, label, s, showLabels) {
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
    for (const sh of sceneShapes(style, obj, s)) {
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

    if (showLabels) {
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const text = (str, y, pt, font, color) => {
        ctx.font = `${font} ${pt * PT}px "DejaVu Sans", Helvetica, Arial, sans-serif`;
        ctx.fillStyle = color;
        ctx.fillText(str, X(1.0), Y(y));
      };
      text(obj.label.charAt(0).toUpperCase() + obj.label.slice(1), 4.0, 18, "bold", INK);
      text(label, 3.7, 13, "", "#52514e");
      text(`${style.name} alien`, 3.45, 11, "italic", "#8a8984");
    }
  }

  /**
   * Play one trial's animation on `canvas`. Resolves when it has finished.
   * opts.showLabels: draw object name / action / alien name at the top (off by default for studies).
   * opts.push: push style, "arms" (default) or "glide" (see buildTimeline).
   */
  function play(canvas, style, obj, opts = {}) {
    const ctx = setupCanvas(canvas);
    const timeline = buildTimeline(obj, opts.push);
    const total = totalDuration(timeline);
    let frames = 0, t0 = null;
    return new Promise((resolve) => {
      function tick(now) {
        if (t0 === null) t0 = now;
        const t = (now - t0) / 1000;
        const [label, s] = stateAt(timeline, Math.min(t, total));
        drawFrame(ctx, style, obj, label, s, !!opts.showLabels);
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
    const shapes = Object.keys(OBJECT_SHAPES);
    const out = [];
    for (let i = 0; i < n; i++) {
      const style = alienName ? ALIENS_BY_NAME[alienName] : choice(ALIENS);
      out.push({ style, obj: makeObject(choice(shapes), choice(OBJECT_COLORS)) });
    }
    return out;
  }

  global.AlienAnim = {
    ALIENS, ALIENS_BY_NAME, OBJECT_SHAPES, OBJECT_COLORS,
    makeObject, randomTrials, play, buildTimeline, stateAt, totalDuration, sceneShapes, skeleton,
    setupCanvas, drawFrame,
  };
})(typeof window !== "undefined" ? window : this);
