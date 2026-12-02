/*
 * Browser port of simple_actions.py: the alien vector puppet tosses, squashes, pushes and wraps an object.
 *
 * The geometry, poses and timings are a line-by-line port of the Python (same names where possible),
 * so a change in one can be copied to the other. Every frame is a list of filled outlines sorted by
 * z-order (matplotlib's zorder), drawn on a <canvas>.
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
  const STRIP_LEN = 0.9;
  const STRIP_W = 0.1;
  const ANTENNA_GROWTH = 2.6;
  const GRAVITY = 9.8;
  const INK = "#1a1a1a";
  const GROUND = "#d9d7d0";

  const THIGH = 0.5, SHIN = 0.5;
  const TORSO = 0.8, ARM = 0.7, NECK = 0.06, HEAD_R = 0.2;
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

  function skeleton(x, foot_y, crouch, arm, lean = 0) {
    const hip = [x, foot_y + (THIGH + SHIN) * (1 - 0.5 * crouch)];
    const legs = [-0.1, 0.1].map((dx) => {
      const foot = [x + dx, foot_y];
      return [hip, kneePosition(hip, foot), foot];
    });
    const up = [Math.sin(lean), Math.cos(lean)];
    const shoulder = add(hip, mul(up, TORSO));
    const arm_root = sub(shoulder, mul(up, ARM_DROP));
    const arms = [arm, arm + 0.15].map((a) => [arm_root, add(arm_root, mul([Math.sin(a), -Math.cos(a)], ARM))]);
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
      { name, robe, robe_back, trim, accent, stripe: "center", collar: "round", belt: true,
        hem_band: false, hood: false, flare: 0.33, length: 0.72 },
      o
    );
  }

  const ALIENS = [
    robeStyle("classic", "#efe7d2", "#d9cfb5", "#3f5f7a", "#c9962b"),
    robeStyle("crimson", "#b8433a", "#963630", "#d9a84a", "#2f8a5f", { stripe: "sash", collar: "pointed", hem_band: true }),
    robeStyle("forest", "#6f9a63", "#57804e", "#6b4a2b", "#e0a030", { stripe: "none", hood: true, flare: 0.4 }),
    robeStyle("midnight", "#34406b", "#27305a", "#c8ccd6", "#e6c35a", { hem_band: true, flare: 0.28, length: 0.8 }),
    robeStyle("lavender", "#bba6d8", "#9d89bc", "#5b3f7a", "#e07aa0", { stripe: "none", collar: "pointed", belt: false, hem_band: true, flare: 0.38 }),
    robeStyle("sunset", "#e58f45", "#c7773a", "#2f7f7f", "#f4ead0", { stripe: "sash", hood: true }),
    robeStyle("monk", "#8a6a48", "#6f5438", "#d8c49a", "#a8c0d0", { stripe: "none", hood: true, length: 0.82, flare: 0.36 }),
    robeStyle("mint", "#bfe3d0", "#a0c9b4", "#c0504d", "#3f5f7a", { collar: "pointed", belt: false, flare: 0.3, length: 0.62 }),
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

  /** Outline of a stroke along `pts` whose width tapers from w0 to w1 (numpy.gradient tangents). */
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
   * z-orders match the Python AlienPuppet.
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
    if (st.stripe === "center")
      part(3.21, [add(S, tilt([-0.035, 0])), add(S, tilt([0.035, 0])), add(hem, [0.06, -0.025]), add(hem, [-0.06, -0.025])], st.trim);
    if (st.belt)
      part(3.22, [add(bl, tilt([0, 0.035])), add(br, tilt([0, 0.035])), add(br, tilt([0.01, -0.035])), add(bl, tilt([-0.01, -0.035]))], st.trim);
    if (st.stripe === "sash")
      part(3.21, [add(S, tilt([0.02, 0.03])), add(S, tilt([0.12, 0])), add(B, tilt([-0.07, -0.05])), add(B, tilt([-0.19, 0.03]))], st.trim);
    if (st.hem_band) {
      const band = 0.07;
      const up = (p, q) => add(p, mul(sub(q, p), Math.min(band / Math.max(q[1] - p[1], 1e-6), 1)));
      part(3.215, [hl, hc, hr, up(hr, front[front.length - 1]), add(hc, [0, band]), up(hl, bl)], st.trim);
    }
    if (st.collar === "pointed") {
      part(3.3, shift(tilt([[-0.19, 0.06], [0.19, 0.06], [0.17, 0], [0.03, -0.14], [-0.15, 0]]), S), st.trim);
      part(3.31, shift(tilt(ellipse([0.03, -0.075], 0.03, 0.03)), S), st.accent);
    } else {
      part(3.3, shift(tilt(ellipse([0, 0.02], 0.19, 0.075)), S), st.trim);
      part(3.31, shift(tilt(ellipse([0.03, -0.035], 0.03, 0.03)), S), st.accent);
    }

    // head
    const hcen = add(S, tilt([0.02, 0.05 + HEAD_H]));
    const headTilt = (v) => shift(rotate(v, -0.5 * L), hcen);
    part(3.5, headTilt(HEAD_XY), YELLOW);
    if (st.hood) part(3.28, headTilt(ellipse([-0.1, -0.12], 0.22, 0.21)), st.robe_back);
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
    // numpy.interp for increasing s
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

  const SCARF_N = 40;
  const SCARF_PTS = resamplePath(
    smooth([[-0.17, 0.1], [-0.05, 0.05], [0.08, 0.05], [0.17, 0.07], [0.2, 0.0], [0.16, -0.14], [0.19, -0.3]]),
    SCARF_N
  );

  function stripPts(centre) {
    return linspace(-STRIP_LEN / 2, STRIP_LEN / 2, SCARF_N).map((dx) => [centre[0] + dx, centre[1]]);
  }

  const PUSH_CROUCH = 1.0, PUSH_ARM = 0.25;

  function pushPose(obj, obj_h) {
    const xf = -0.18;
    const target = [xf * obj.width, topAt(obj, xf) * obj_h + 0.07];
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

  /** List of [duration_s, action_label, state_fn(u in [0, 1]) -> state]. */
  function buildTimeline(obj) {
    const h = obj.height;
    const hs = h * SQUASH_RATIO;
    const toss = "1. Toss", jump = "2. Jump & squash", push = "3. Push", wrap = "4. Wrap & grow";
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
    const slide = (d0, d1) => (u) => {
      const dd = lerp(d0, d1, ease(u));
      return pose(behind + dd, 0, C, A, lean, { obj_x: LAND_X + dd, obj_bottom: 0, obj_h: hs });
    };
    const straighten = (u) => {
      const e = ease(u);
      return pose(behind, 0, lerp(C, 0, e), lerp(A, 0.15, e), lerp(lean, 0, e), onGround(hs));
    };
    const done = () => pose(behind, 0, 0, 0.15, 0, onGround(hs));

    // --- wrap it round the neck, then grow the tentacle
    const SCARF_Z = 3.55;
    const heldAt = (c, a, ln = 0) => {
      const hand = skeleton(behind, 0, c, a, ln).hand;
      return [hand[0] + 0.1, hand[1] - 0.12];
    };
    const scarf = (line) => ribbon(line, STRIP_W, STRIP_W);
    const bendDown = (u) => {
      const e = ease(u);
      return pose(behind, 0, lerp(0, C, e), lerp(0.15, A, e), lerp(0, lean, e), onGround(hs));
    };
    const lift = (u) => {
      const e = ease(u);
      const c = lerp(C, 0, e), a = lerp(A, 1.3, e), ln = lerp(lean, 0, e);
      const [x, b] = lerpP([LAND_X, 0], heldAt(c, a, ln), e);
      return pose(behind, 0, c, a, ln, { obj_x: x, obj_bottom: b, obj_h: hs });
    };
    const objStart = resampleClosed(obj.outline(0, 0, hs));
    const stripStart = resampleClosed(scarf(stripPts([0, hs / 2])));
    const stretch = (u) => {
      const e = ease(u);
      const a = lerp(1.3, 1.5, e);
      return pose(behind, 0, 0, a, 0, { obj_xy: shift(lerpPts(objStart, stripStart, e), heldAt(0, a)), obj_z: SCARF_Z });
    };
    const S = skeleton(behind, 0, 0, 0).shoulder;
    const neckFront = add(S, [0.05, 0.07]);
    const raiseUp = (u) => {
      const e = ease(u);
      const a = lerp(1.5, 1.9, e);
      const centre = lerpP(add(heldAt(0, a), [0, hs / 2]), neckFront, e);
      return pose(behind, 0, 0, a, 0, { obj_xy: scarf(stripPts(centre)), obj_z: SCARF_Z });
    };
    const wrappedLine = shift(SCARF_PTS, S);
    const wind = (u) => {
      const e = ease(u);
      const line = lerpPts(stripPts(neckFront), wrappedLine, e);
      return pose(behind, 0, 0, lerp(1.9, 1.6, e), 0, { obj_xy: scarf(line), obj_z: SCARF_Z });
    };
    const wrapped = scarf(wrappedLine);
    const letGo = (u) => pose(behind, 0, 0, lerp(1.6, 0.15, ease(u)), 0, { obj_xy: wrapped, obj_z: SCARF_Z });
    const grow = (u) => {
      const g = ease(u / 0.8) + 0.08 * Math.sin(PI * clip((u - 0.6) / 0.4, 0, 1));
      return pose(behind, 0, 0.08 * Math.sin(PI * u), 0.15, 0, { obj_xy: wrapped, obj_z: SCARF_Z, antenna: lerp(1.0, ANTENNA_GROWTH, g) });
    };
    const admire = () => pose(behind, 0, 0, 0.15, 0, { obj_xy: wrapped, obj_z: SCARF_Z, antenna: ANTENNA_GROWTH });

    const pushes = [];
    for (let i = 0; i < PUSH_REPS; i++) pushes.push([0.7, push, slide(0, PUSH_DIST)], [0.7, push, slide(PUSH_DIST, 0)]);

    return [
      [0.8, toss, hold], [0.4, toss, windup], [0.25, toss, throwFn], [flight_t, toss, flight], [0.6, toss, rest],
      [0.45, jump, crouchDown], [jump_t, jump, airborne], [0.3, jump, squash], [0.5, jump, recover], [0.8, jump, stand],
      [hop_t, push, hopDown], [0.5, push, bend], ...pushes, [0.5, push, straighten], [1.0, push, done],
      [0.5, wrap, bendDown], [0.7, wrap, lift], [0.7, wrap, stretch], [0.6, wrap, raiseUp],
      [0.9, wrap, wind], [0.5, wrap, letGo], [0.4, wrap, admire], [1.5, wrap, grow], [1.5, wrap, admire],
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
  const PX_PER_UNIT = 160;                          // matches the Python figure (7.2 in tall at 100 dpi)
  const W = (XLIM[1] - XLIM[0]) * PX_PER_UNIT;      // 768
  const H = (YLIM[1] - YLIM[0]) * PX_PER_UNIT;      // 720
  const PT = 100 / 72;                              // matplotlib points -> px at 100 dpi

  /** Every shape in the scene for a given state, sorted back-to-front. */
  function sceneShapes(style, obj, s) {
    const skel = skeleton(s.fig_x, s.foot_y, s.crouch, s.arm, s.lean);
    skel.antenna = s.antenna ?? 1.0;
    const shapes = alienShapes(skel, style);
    const objPts = s.obj_xy || obj.outline(s.obj_x, s.obj_bottom, s.obj_h);
    shapes.push({ z: s.obj_xy ? s.obj_z : 2, pts: objPts, fill: obj.color, stroke: "black", lw: 1.5, closed: true });
    // stable sort keeps insertion order for equal z (as matplotlib does)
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
   */
  function play(canvas, style, obj, opts = {}) {
    const ctx = setupCanvas(canvas);
    const timeline = buildTimeline(obj);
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
  };
})(typeof window !== "undefined" ? window : this);
