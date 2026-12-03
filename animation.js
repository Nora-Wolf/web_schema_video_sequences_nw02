/*
 * The alien vector puppet pushes, tosses, squashes and peels one object -- the same square, in a random
 * colour, throughout. The alien is on screen from the start and stays there: each action starts where the
 * previous one left the alien and the square. The floor is one colour throughout.
 *
 * CURRENT ORDER OF ACTIONS (keep this list in sync with the list returned by buildTimeline):
 *   1. Push            - standing behind the square, puts both hands on its side, pushes it back and forth (2x)
 *                                                                [varies: push distance]
 *   2. Toss            - picks the square up where it is, steps back with it, winds up and throws it; it lands
 *                        on the ground to the right              [varies: throw height, throw distance]
 *   3. Jump & squash   - one of four variations per trial (chances: JUMP_VARIATION_PROBS, or
 *                        CONFIG.JUMP_VARIATION_PROBS in experiment.js); each leaves it equally flat:
 *        typical      - jumps onto the square from where it threw it, squashes it flat and hops down behind it
 *        slight       - takes a few steps closer, hops onto it, squashes it flat and hops down
 *        alternative  - steps up behind it, grabs it by each end, lifts it, pulls the ends apart so it gets
 *                       wider and flatter, then lowers it and lets go (it drops back onto the ground)
 *        inconsistent - steps up to it, puts both hands on its side and tips it 90 degrees over towards the viewer
 *                                                                [varies: jump height, squash amount]
 *   4. Peel            - steps up to the squashed square, puts both hands on its side, lifts it, peels the
 *                        whole skin (front face included) off from left to right, and drops the skin on the
 *                        ground                                  [varies: skin thickness, peel speed]
 *   The square's size also varies (once per trial, the same in every scene).
 *   Each varied value is drawn per trial, independently of the others, uniform within +/-20% of the current
 *   value (VARY).
 *   The square is a random shade of a random colour family (red, orange, yellow, green, blue, purple); the
 *   alien's robe is a random shade of a second family and the floor a random pastel of a third (no family twice
 *   in a trial); no exact shade ever repeats in the experiment (object, robe or floor).
 * Then, not an action:
 *   End result         - places the peeled square it is holding across its neck (one end in each hand), lets
 *                        go with the near hand so the front drapes down like a scarf, bends the other end round
 *                        the back of its neck with the far hand; the tentacle on top of its head grows; then a
 *                        little cheer (arms raised, two small hops).   [varies: how much the tentacle grows]
 *
 * Every frame is a list of filled outlines sorted by z-order, drawn on a <canvas>.
 *
 * Public API (window.AlienAnim):
 *   ALIENS, OBJECT_SHAPES, OBJECT_HSL, COLOR_FAMILIES, FLOOR_HSL, VARY, VARY_PARAMS, ACTIONS, SCENES, SCENE_LABELS,
 *   JUMP_VARIATIONS, JUMP_VARIATION_PROBS
 *   makeObject(shape, color)            -> one object
 *   randomTrials(n, seed, alienName, opts) -> [{style, obj, floor, floor_family, vary, jump}, ...]; floor = floor colour
 *                                          (the same in every scene), vary = {object|action: {param: factor}},
 *                                          jump = jump variation; opts = {jumpProbs, jump, jumpEach}
 *   play(canvas, style, obj, opts)      -> Promise resolving to {duration_s, frames} when the animation ends;
 *                                          opts = {push, floor, vary, jump}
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
  };
  // every action uses the same object: a square
  const ACTIONS = ["push", "toss", "jump", "peel"];

  // the scenes: the four actions, then the end result
  const SCENE_LABELS = { push: "1. Push", toss: "2. Toss", jump: "3. Jump & squash", peel: "4. Peel", end: "End result" };
  const SCENES = Object.keys(SCENE_LABELS);

  // Colours are drawn at random (see randomTrials): hue, saturation and lightness each uniform in these ranges.
  // The object gets a random colour family (primary + secondary colours), and any shade within that family's
  // ranges. Lightness is set per family so each still reads as its
  // colour (e.g. dark yellow would look olive). The floor gets a pastel of its family: the family's hue range,
  // with FLOOR_HSL's saturation and lightness.
  const OBJECT_HSL = {
    red: { h: [-8, 8], s: [0.6, 0.9], l: [0.3, 0.45] },
    orange: { h: [20, 34], s: [0.8, 1], l: [0.42, 0.55] },
    yellow: { h: [48, 58], s: [0.85, 1], l: [0.45, 0.58] },
    green: { h: [100, 140], s: [0.45, 0.8], l: [0.22, 0.4] },
    blue: { h: [208, 232], s: [0.55, 0.85], l: [0.3, 0.45] },
    purple: { h: [268, 290], s: [0.4, 0.7], l: [0.28, 0.42] },
  };
  const COLOR_FAMILIES = Object.keys(OBJECT_HSL);
  // The alien's robe gets a random shade (same ranges) of a family other than the object's; the back of
  // the robe / far sleeve is the same shade with lightness scaled by ROBE_BACK_L.
  const ROBE_BACK_L = 0.82;
  const FLOOR_HSL = { s: [0.4, 0.8], l: [0.8, 0.9] };

  // Per-trial variation: every factor is uniform in [1 - VARY, 1 + VARY], so the current look is the midpoint.
  // object.size scales the square (in every scene); the per-action ones are listed in buildTimeline.
  const VARY = 0.2;
  const VARY_PARAMS = {
    object: ["size"], push: ["dist"], toss: ["height", "dist"], jump: ["height", "squash"], peel: ["skin", "speed"],
    end: ["antenna"],
  };
  const NO_VARY = Object.fromEntries(Object.entries(VARY_PARAMS).map(([a, ks]) => [a, Object.fromEntries(ks.map((k) => [k, 1]))]));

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
  const SQUASH_AMOUNT = 0.6; // fraction of the square's height squashed away (it ends at 0.4 of its height)
  const FIG_X = 0.0;
  const PUSH_X = 1.9; // where the square stands for the push (and where the toss throws it to, by default)
  const PUSH_DIST = 0.6;
  const PUSH_REPS = 2;
  const SKIN = 0.04; // thickness of the peeled skin
  // The jump & squash scene comes in four variations; one is drawn per trial (see randomTrials). Each leaves
  // the square the same (squashed) height:
  //   typical      - jumps onto the square from a distance and squashes it flat
  //   slight       - takes a few steps closer, hops onto the square and squashes it flat
  //   alternative  - grabs the square by each end, lifts it and pulls the ends apart so it gets wider and flatter
  //   inconsistent - steps up to the square, grabs its side and tips it over towards the viewer
  const JUMP_VARIATIONS = ["typical", "slight", "alternative", "inconsistent"];
  // Default chance of each variation (relative weights; they don't have to add up to 1).
  // experiment.js passes its own CONFIG.JUMP_VARIATION_PROBS, which is the one to edit for the study.
  const JUMP_VARIATION_PROBS = { typical: 0.25, slight: 0.25, alternative: 0.25, inconsistent: 0.25 };
  const STRETCH_WIDEN = 1.0; // alternative: the square gets wider by this times the height it loses
  const TIP_PERSPECTIVE = 0.4; // inconsistent: how much narrower the far edge of the tipping top face looks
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
  /** `len1` (optional) shortens the near arm (as if bent towards the viewer), e.g. to bring a hand to the neck. */
  function skeleton(x, foot_y, crouch, arm, lean = 0, feet = null, arm2 = null, len2 = ARM, len1 = ARM) {
    const hip = [x, foot_y + (THIGH + SHIN) * (1 - 0.5 * crouch)];
    const legs = [-0.1, 0.1].map((dx, i) => {
      const foot = feet ? feet[i] : [x + dx, foot_y];
      return [hip, kneePosition(hip, foot), foot];
    });
    const up = [Math.sin(lean), Math.cos(lean)];
    const shoulder = add(hip, mul(up, TORSO));
    const arm_root = sub(shoulder, mul(up, ARM_DROP));
    const arms = [[arm, len1], [arm2 ?? arm + 0.15, len2]].map(([a, len]) => [arm_root, add(arm_root, mul([Math.sin(a), -Math.cos(a)], len))]);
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

  /**
   * Flight time of a ballistic arc from p0 to p1 whose peak rises k times as high above p0 as the arc
   * that takes baseT (same gravity, so a higher arc also takes longer).
   */
  function arcDuration(p0, p1, baseT, k) {
    const vy0 = (p1[1] - p0[1] + 0.5 * GRAVITY * baseT ** 2) / baseT;
    const rise = Math.max((k * vy0 ** 2) / (2 * GRAVITY), p1[1] - p0[1] + 0.01);
    const vy = Math.sqrt(2 * GRAVITY * rise);
    return (vy + Math.sqrt(vy ** 2 + 2 * GRAVITY * (p0[1] - p1[1]))) / GRAVITY;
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

  /** [r, g, b] (0-255) of a CSS colour, or null if it can't be read. */
  function rgbOf(color) {
    try {
      const c = document.createElement("canvas").getContext("2d");
      c.fillStyle = color;
      const hex = c.fillStyle;
      if (hex[0] !== "#") return null;
      return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    } catch (e) {
      return null;
    }
  }
  /** Mix a CSS colour with white (to = 255) or black (to = 0) by f. */
  function mixColor(color, to, f) {
    const v = rgbOf(color);
    return v ? `rgb(${v.map((x) => Math.round(x + (to - x) * f)).join(",")})` : color;
  }
  /** shadeOf(color)(k): the colour lightened by k (k > 0) or darkened by -k (k < 0); parses the colour once. */
  function shadeOf(color) {
    const v = rgbOf(color);
    if (!v) return () => color;
    return (k) => `rgb(${v.map((x) => Math.round(x + ((k > 0 ? 255 : 0) - x) * Math.abs(k))).join(",")})`;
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
   * obj: the one object (a square) used in every scene. The alien stays on screen throughout: each action
   * starts where the previous one left the alien and the object.
   * pushStyle: how the alien moves the object in "1. Push":
   *   "arms"  - (default) feet stay planted; the arms (and a little body rock) push the object
   *   "glide" - alien and object slide together, feet gliding along the ground
   * vary: per-action factors (1 = the current look; see VARY_PARAMS and randomTrials). Object size is already
   * in obj; the others, each drawn independently, are push.dist (how far it is pushed), toss.height (peak of the
   * throw), toss.dist (how far it is thrown), jump.height (peak of the jump), jump.squash (how much of the square
   * is squashed away), peel.skin (skin thickness), peel.speed (how fast the skin is peeled off) and end.antenna
   * (how much the tentacle grows).
   * jumpVariation: which version of "3. Jump & squash" to show, one of JUMP_VARIATIONS (default "typical").
   */
  function buildTimeline(obj, pushStyle = "arms", vary = NO_VARY, jumpVariation = "typical") {
    if (!JUMP_VARIATIONS.includes(jumpVariation)) throw new Error(`unknown jump variation "${jumpVariation}"`);
    const V = (a, k) => vary?.[a]?.[k] ?? 1;
    // where the tossed square lands (and stays for the jump & squash, peel and end result): toss.dist scales
    // how far it is thrown, from where it leaves the hand, independently of how high (toss.height)
    const throwFrom = held(FIG_X, 0, 0, 2.4, obj.height).obj_x;
    const LAND_X = throwFrom + (PUSH_X - throwFrom) * V("toss", "dist");
    const Q = obj;                    // the square (pushed, tossed, squashed, peeled, worn)
    const hq = Q.height;
    const hs = Q.height * (1 - SQUASH_AMOUNT * V("jump", "squash")); // squashed square (all jump variations)
    const stretchGrow = STRETCH_WIDEN * (Q.height - hs); // how much wider the "alternative" variation pulls it
    const { toss, jump, push, peel } = SCENE_LABELS;
    const pose = (fig_x, foot_y, crouch, arm, lean = 0, o = {}) => ({ fig_x, foot_y, crouch, arm, lean, ...o });
    const ground = (o, oh) => ({ obj: o, obj_x: LAND_X, obj_bottom: 0, obj_h: oh });

    const groundAt = (o, oh, x) => ({ obj: o, obj_x: x, obj_bottom: 0, obj_h: oh });

    // --- walking: the alien is on screen from the start and stays there, stepping between actions
    const WALK_SPEED = 1.3, STRIDE = 0.36, WALK_LIFT = 0.07;
    // Gait with the hips at x, walking from x0 to x1. Feet are given as if facing right (a walk to the
    // left is drawn mirrored with face = -1); swing in [-1, 1] is how far the arms swing.
    const gait = (x, x0, x1) => {
      const done = Math.abs(x - x0), left = Math.abs(x1 - x);
      const amp = Math.min(ease(clip(left / STRIDE, 0, 1)), ease(clip(done / STRIDE, 0, 1))); // first/last step
      const f = done / (2 * STRIDE);                    // gait cycles walked so far
      // each foot: swing forward (lifted) for half a cycle, then stay planted while the hips pass over it
      const feet = [0, 0.5].map((ph, i) => {
        const p = (((f + ph) % 1) + 1) % 1;
        let dx, dy = 0;
        if (p < 0.5) {
          const t = p / 0.5;
          dx = -STRIDE / 2 + STRIDE * ease(t);
          dy = WALK_LIFT * Math.sin(PI * t);
        } else {
          dx = STRIDE / 2 - (STRIDE * (p - 0.5)) / 0.5;
        }
        return [x + (i ? 0.1 : -0.1) + amp * dx, amp * dy];
      });
      // arms swing opposite to the legs
      const swing = ((feet[1][0] - x - 0.1) / (STRIDE / 2)) * amp;
      return { feet, crouch: 0.1 * amp, swing };
    };
    // walk (facing right) from x0 to x1
    const stepFn = (x0, x1, scene) => (u) => {
      const x = lerp(x0, x1, u);
      const g = gait(x, x0, x1);
      return pose(x, 0, g.crouch, 0.15 + 0.3 * g.swing, 0, { feet: g.feet, arm2: 0.3 - 0.3 * g.swing, ...scene });
    };
    // feet for stepping backwards (still facing right) with the hips at x, going from x0 to x1 < x0
    const backFeet = (x, x0, x1) => gait(-x, -x0, -x1).feet.map(([fx, fy]) => [-fx, fy]).reverse();
    // step backwards (still facing right) from x0 to x1 < x0
    const backStepFn = (x0, x1, scene) => (u) => {
      const x = lerp(x0, x1, u);
      const g = gait(-x, -x0, -x1);
      return pose(x, 0, g.crouch, 0.15 - 0.3 * g.swing, 0, { feet: backFeet(x, x0, x1), arm2: 0.3 + 0.3 * g.swing, ...scene });
    };
    // a segment stepping from x0 to x1: forwards if x1 is to the right, otherwise backwards (no turning round)
    const stepTo = (label, x0, x1, scene) =>
      [Math.abs(x1 - x0) / WALK_SPEED, label, x1 >= x0 ? stepFn(x0, x1, scene) : backStepFn(x0, x1, scene)];
    // blend between two poses (e in [0, 1]); scene gives the object fields
    const feetOf = (p) => p.feet || [[p.fig_x - 0.1, p.foot_y], [p.fig_x + 0.1, p.foot_y]];
    const blendPose = (p0, p1, e, scene) => {
      const f0 = feetOf(p0), f1 = feetOf(p1);
      return pose(lerp(p0.fig_x, p1.fig_x, e), lerp(p0.foot_y, p1.foot_y, e), lerp(p0.crouch, p1.crouch, e),
        lerp(p0.arm, p1.arm, e), lerp(p0.lean, p1.lean, e), {
          feet: [lerpP(f0[0], f1[0], e), lerpP(f0[1], f1[1], e)],
          arm2: lerp(p0.arm2 ?? p0.arm + 0.15, p1.arm2 ?? p1.arm + 0.15, e),
          len2: lerp(p0.len2 ?? ARM, p1.len2 ?? ARM, e),
          len1: lerp(p0.len1 ?? ARM, p1.len1 ?? ARM, e),
          ...scene,
        });
    };

    // --- contact with an object's near side (used by toss, push and peel); the object stands at ox
    const C = PUSH_CROUCH, A = PUSH_ARM;
    const farReach = (root, target) => {
      const v = sub(target, root);
      return { arm2: Math.atan2(v[0], -v[1]), len2: Math.min(norm(v) / (PALM / ARM), ARM) };
    };
    const contact = (o, oh, ox = LAND_X) => {
      const [lean, offset] = pushPose(o, oh);
      const behind = ox - offset;
      // palm targets on the object's near side (both hands), and the far arm that reaches them
      const nearT = add([ox, 0], sideContact(o, oh, PUSH_NEAR_Y));
      const farT = add([ox, 0], sideContact(o, oh, PUSH_FAR_Y));
      const farStart = farReach(skeleton(behind, 0, C, A, lean).arms[0][0], farT);
      // blend the far arm from its default (near arm + 0.15) to touching the object
      const farBlend = (a, e) => ({ arm2: lerp(a + 0.15, farStart.arm2, e), len2: lerp(ARM, farStart.len2, e) });
      const touching = () => pose(behind, 0, C, A, lean, { ...groundAt(o, oh, ox), ...farStart });
      return { o, oh, ox, lean, behind, nearT, farT, farStart, farBlend, touching };
    };
    // bend down from standing until both hands touch the object's side
    const bendTo = (c, scene) => (u) => {
      const e = ease(u), a = lerp(0.15, A, e);
      return pose(c.behind, 0, lerp(0, C, e), a, lerp(0, c.lean, e), { ...scene, ...c.farBlend(a, e) });
    };
    // Crouched with the hips at hipX and the given feet: torso lean + arm angles solved so both palms touch the
    // left side of object o (only its unit_xy and width are used) drawn oh tall with its bottom-centre at (ox, 0).
    // `leans` (optional) is the [min, max] torso lean to search (the push uses [0, 1.5]).
    const sidePose = (o, oh, ox, hipX, feet, scene, leans = null) => {
      const nearT = add([ox, 0], sideContact(o, oh, PUSH_NEAR_Y));
      const farT = add([ox, 0], sideContact(o, oh, PUSH_FAR_Y));
      const hip = skeleton(hipX, 0, C, 0).hip;
      const rootAt = (ln) => skeleton(hipX, 0, C, 0, ln).arms[0][0];
      // the shoulder gets closer to the target as the torso leans further, up to leaning straight at it
      let [lo, hi] = leans || [-0.6, Math.min(1.5, Math.atan2(nearT[0] - hip[0], nearT[1] - hip[1]))];
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        if (norm(sub(nearT, rootAt(mid))) > PALM) lo = mid;
        else hi = mid;
      }
      const ln = (lo + hi) / 2;
      const root = rootAt(ln), v = sub(nearT, root);
      return pose(hipX, 0, C, Math.atan2(v[0], -v[1]), ln, { feet, ...farReach(root, farT), ...scene });
    };

    // --- bend down to an object, put both hands on its side and lift it into the near hand (z: object's z)
    const pickUp = (cl, z) => {
      const { o, oh, ox, behind: bx } = cl;
      const heldAt = (c, a, ln = 0) => {
        const hand = skeleton(bx, 0, c, a, ln).hand;
        return [hand[0] + 0.1, hand[1] - 0.12];
      };
      const bendDown = (u) => {
        const e = ease(u), a = lerp(0.15, A, e);
        return pose(bx, 0, lerp(0, C, e), a, lerp(0, cl.lean, e), { ...groundAt(o, oh, ox), ...cl.farBlend(a, e) });
      };
      // the object moves with the near palm; its grip slides from the side to the usual held position
      const gripStart = sub([ox, 0], cl.nearT);
      const nearPalm = (c, a, ln) => palmOf(skeleton(bx, 0, c, a, ln).arms[0]);
      const gripEnd = sub(heldAt(0, 1.3), nearPalm(0, 1.3, 0));
      const lift = (u) => {
        const e = ease(u);
        const c = lerp(C, 0, e), a = lerp(A, 1.3, e), ln = lerp(cl.lean, 0, e);
        const [x, b] = add(nearPalm(c, a, ln), lerpP(gripStart, gripEnd, ease(clip((u - 0.25) / 0.75, 0, 1))));
        return pose(bx, 0, c, a, ln, { obj: o, obj_x: x, obj_bottom: b, obj_h: oh, obj_z: z, ...cl.farBlend(a, 1 - e) });
      };
      return { heldAt, bendDown, lift };
    };

    // --- toss: pick the square up where the push left it (the alien is already there), step backwards
    // with it to FIG_X, then throw it
    const ct = contact(Q, hq, PUSH_X);
    const pt = pickUp(ct, TOSS_Z);
    const carryBack = (u) => {
      const x = lerp(ct.behind, FIG_X, u), c = gait(-x, -ct.behind, -FIG_X).crouch;
      return pose(x, 0, c, 1.3, 0, { feet: backFeet(x, ct.behind, FIG_X), obj: Q, ...held(x, 0, c, 1.3, hq) });
    };
    const heldT = (c, a) => ({ obj: Q, ...held(FIG_X, 0, c, a, hq) });
    const hold = () => pose(FIG_X, 0, 0, 1.3, 0, heldT(0, 1.3));
    const windup = (u) => {
      const c = lerp(0, 0.45, ease(u)), a = lerp(1.3, 0.8, ease(u));
      return pose(FIG_X, 0, c, a, 0, heldT(c, a));
    };
    const throwFn = (u) => {
      const c = lerp(0.45, 0, ease(u)), a = lerp(0.8, 2.4, ease(u));
      return pose(FIG_X, 0, c, a, 0, heldT(c, a));
    };
    const release = held(FIG_X, 0, 0, 2.4, hq);
    const flight_t = arcDuration([release.obj_x, release.obj_bottom], [LAND_X, 0], 1.0, V("toss", "height"));
    const flight = (u) => {
      const [x, b] = ballistic([release.obj_x, release.obj_bottom], [LAND_X, 0], flight_t, u * flight_t);
      return pose(FIG_X, 0, 0, lerp(2.4, 0.15, ease(u / 0.5)), 0, { obj: Q, obj_x: x, obj_bottom: b, obj_h: hq, obj_z: TOSS_Z });
    };
    const rest = () => pose(FIG_X, 0, 0, 0.15, 0, ground(Q, hq));

    // --- jump & squash
    const jump_t = arcDuration([FIG_X, 0], [LAND_X, hq], 0.8, V("jump", "height"));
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

    // --- push back and forth
    const cp = contact(Q, hq, PUSH_X);
    const behind = cp.behind, lean = cp.lean;
    // the same spot relative to the square once it has been thrown to LAND_X
    const landBehind = behind + (LAND_X - PUSH_X);
    const hop_t = 0.6;
    // hop down off the squashed square, landing behind it
    const hopDown = (u) => {
      const [x, y] = ballistic([LAND_X, hs], [landBehind, 0], hop_t, u * hop_t);
      return pose(x, y, 0.15 + 0.25 * Math.sin(PI * u), lerp(0.2, 0.15, ease(u)), 0, ground(Q, hs));
    };
    const atPush = groundAt(Q, hq, PUSH_X);
    const bend = bendTo(cp, atPush);
    const pushed = (dd) => ({ obj: Q, obj_x: PUSH_X + dd, obj_bottom: 0, obj_h: hq });
    const plantedFeet = [[behind - 0.1, 0], [behind + 0.1, 0]];
    // "arms": feet planted, hips rock forward a little, torso lean + arm angle solved so the palms stay on the object's side
    const reachPose = (dd) => sidePose(Q, hq, PUSH_X + dd, behind + 0.4 * dd, plantedFeet, pushed(dd), [0, 1.5]);
    const slide = (d0, d1) => (u) => {
      const dd = lerp(d0, d1, ease(u));
      if (pushStyle === "arms") return reachPose(dd);
      return pose(behind + dd, 0, C, A, lean, { ...pushed(dd), ...cp.farStart });
    };
    const straighten = (u) => {
      const e = ease(u), a = lerp(A, 0.15, e);
      return pose(behind, 0, lerp(C, 0, e), a, lerp(lean, 0, e), { ...atPush, ...cp.farBlend(a, 1 - e) });
    };
    const done = () => pose(behind, 0, 0, 0.15, 0, atPush);

    // ======================================================================
    // "3. Jump & squash": the four variations (JUMP_VARIATIONS); each leaves the square hs tall
    // ======================================================================
    const startQ = ground(Q, hq);
    // typical & slight: once on top, squash it, then hop down behind it
    const squashSegs = [
      [0.3, jump, squash], [0.5, jump, recover], [0.8, jump, stand],
      [hop_t, jump, hopDown], [0.4, jump, () => pose(landBehind, 0, 0, 0.15, 0, ground(Q, hs))],
    ];

    // slight: stop where the typical jump starts, take a few steps closer, then a small hop up onto the square.
    // The hop springs up (drifting forward a little) until the feet are above the square's top, then moves
    // forward over it and lands in the middle, so the feet always clear its near corner.
    const HOP_GAP = 0.5; // gap between the hips and the square's near side when hopping
    const HOP_X = LAND_X - Q.width / 2 - HOP_GAP, HOP_DRIFT = HOP_GAP - 0.32;
    const hopRise = Math.max((hq + 0.3) * V("jump", "height"), hq + 0.12);
    const hopVy = Math.sqrt(2 * GRAVITY * hopRise), hopDesc = Math.sqrt(hopVy ** 2 - 2 * GRAVITY * hq);
    const hopT = (hopVy + hopDesc) / GRAVITY, hopUp = (hopVy - hopDesc) / GRAVITY; // landing; passing the top
    const hopCrouch = (u) => pose(HOP_X, 0, lerp(0, 0.45, ease(u)), lerp(0.15, -0.5, ease(u)), 0, startQ);
    const hopAir = (u) => {
      const t = u * hopT, y = hopVy * t - 0.5 * GRAVITY * t * t;
      let x;
      if (t < hopUp) x = HOP_X + (HOP_DRIFT * t) / hopUp;
      else { // cubic from the drift speed to a stop at the middle of the square
        const s = (t - hopUp) / (hopT - hopUp), m0 = (HOP_DRIFT / hopUp) * (hopT - hopUp);
        x = (2 * s ** 3 - 3 * s ** 2 + 1) * (HOP_X + HOP_DRIFT) + (s ** 3 - 2 * s ** 2 + s) * m0 + (-2 * s ** 3 + 3 * s ** 2) * LAND_X;
      }
      const c = u < 0.15 ? lerp(0.45, 0.2, u / 0.15) : 0.2 + 0.3 * Math.sin((PI * (u - 0.15)) / 0.85);
      return pose(x, y, c, lerp(-0.5, 2.6, ease(u / 0.6)), 0, startQ);
    };

    // inconsistent: walk up to the square's side and put both hands on it (as for the push)
    const cq = contact(Q, hq);
    const qx = cq.behind;
    const bendQ = bendTo(cq, startQ);
    // then let go and stand up straight
    const letGo = (from, to, scene) => (u) => blendPose(from, to, ease(u), scene);

    // alternative: step up behind the middle of the square, crouch and grab it by each end (near hand on the
    // right end, far hand on the left end), stand up lifting it, then pull the ends apart so it gets wider and
    // flatter; lower it a little and let go, and it drops back onto the ground where it was. Throughout, the
    // square is drawn in front of the alien's body (but behind its head and near arm), so both ends show.
    const BOX_FRONT_Z = 3.4;
    const startQf = { ...startQ, obj_z: BOX_FRONT_Z };
    const GRIP = 0.75;                                      // grip height on each end, as a fraction of its height
    const SHOULDER_UP = TORSO - ARM_DROP;                   // arm roots above the hips (standing straight)
    const hipY = (c) => (THIGH + SHIN) * (1 - 0.5 * c);
    const plantedMid = [[LAND_X - 0.1, 0], [LAND_X + 0.1, 0]];
    // the square w wide and oh tall, its bottom-centre at (LAND_X, b)
    const boxAt = (w, oh, b) => ({ obj: Q, obj_z: BOX_FRONT_Z, obj_xy: Q.unit_xy.map(([ux, uy]) => [LAND_X + ux * w, b + uy * oh]) });
    // arm angle and length (longer than usual only if the square is pulled wider than the arms span) to a palm target
    const aim = (root, t) => { const v = sub(t, root); return [Math.atan2(v[0], -v[1]), norm(v) / (PALM / ARM)]; };
    // both hands on the ends of a w wide square, gripping at height gy, crouching c
    const gripPose = (c, w, gy, scene) => {
      const root = [LAND_X, hipY(c) + SHOULDER_UP];
      const [a1, l1] = aim(root, [LAND_X + w / 2 + PALM_GAP, gy]), [a2, l2] = aim(root, [LAND_X - w / 2 - PALM_GAP, gy]);
      return pose(LAND_X, 0, c, a1, 0, { feet: plantedMid, len1: l1, arm2: a2, len2: l2, ...scene });
    };
    // how far below the arm roots the hands are when the arms are straight (full length) and the palms dx apart
    const armDrop = (dx) => Math.sqrt(Math.max(PALM ** 2 - dx ** 2, 0));
    const drop0 = armDrop(Q.width / 2 + PALM_GAP);
    const crouchGrab = clip(2 * (1 - (GRIP * hq + drop0 - SHOULDER_UP) / (THIGH + SHIN)), 0, 1.4);
    const liftedB = (c) => hipY(c) + SHOULDER_UP - drop0 - GRIP * hq; // the square's bottom while lifted, unstretched
    const standMid = (scene) => pose(LAND_X, 0, 0, 0.15, 0, { feet: plantedMid, ...scene });
    const grabbed = gripPose(crouchGrab, Q.width, GRIP * hq, startQf);
    const grabEnds = (u) => blendPose(standMid(startQf), grabbed, ease(u), startQf);
    const liftUp = (u) => {
      const c = lerp(crouchGrab, 0, ease(u)), b = liftedB(c);
      return gripPose(c, Q.width, b + GRIP * hq, boxAt(Q.width, hq, b));
    };
    // pulling the ends apart while standing: the arms stay straight, so the square rises a little as it widens
    const stretchAt = (e) => {
      const w = Q.width + stretchGrow * e, oh = lerp(hq, hs, e);
      const gy = lerp(liftedB(0) + GRIP * hq, hipY(0) + SHOULDER_UP - armDrop(w / 2 + PALM_GAP), e);
      return { w, oh, gy, b: gy - GRIP * oh };
    };
    const pullApart = (u) => { const s = stretchAt(ease(u)); return gripPose(0, s.w, s.gy, boxAt(s.w, s.oh, s.b)); };
    const wide = stretchAt(1), wideW = wide.w;
    const LOWER_C = 0.8;
    const lowered = (e) => {
      const c = lerp(0, LOWER_C, e), dy = hipY(0) - hipY(c);
      return { c, gy: wide.gy - dy, b: wide.b - dy };
    };
    const lowerDown = (u) => { const l = lowered(ease(u)); return gripPose(l.c, wideW, l.gy, boxAt(wideW, hs, l.b)); };
    // let go: the hands open out and the square falls straight down to the ground
    const dropB = lowered(1).b, fallT = Math.sqrt((2 * Math.max(dropB, 0.01)) / GRAVITY);
    const heldLow = lowerDown(1), stretchedEnd = boxAt(wideW, hs, 0);
    const crouchedRest = pose(LAND_X, 0, LOWER_C, 0.15, 0, { feet: plantedMid });
    const LET_GO_T = fallT + 0.15; // the fall, then a moment on the ground
    const letGoWide = (u) =>
      blendPose(heldLow, crouchedRest, ease(u), boxAt(wideW, hs, Math.max(dropB - 0.5 * GRAVITY * (u * LET_GO_T) ** 2, 0)));
    const standUpWide = (u) => blendPose(crouchedRest, standMid(stretchedEnd), ease(u), stretchedEnd);
    const stoodStretch = standMid(stretchedEnd);

    // inconsistent: tip it over towards the viewer (90 degrees about its bottom front edge). It is a box hs deep,
    // so lying down it is hs tall: its front face tilts away (shrinking, darker) and its top face comes into view
    // (lit from above, its far edge narrower) until that top face is the one facing the viewer.
    const shadeQ = shadeOf(Q.color);
    const tipFaces = (th) => {
      const x0 = LAND_X - Q.width / 2, x1 = LAND_X + Q.width / 2;
      const yf = hq * Math.cos(th), yb = yf + hs * Math.sin(th);
      const inset = (TIP_PERSPECTIVE * hs * Math.cos(th) * Q.width) / 2;
      const face = (z, pts, k) => ({ z, pts, fill: shadeQ(k), stroke: "black", lw: 1.5, closed: true });
      const out = [];
      if (yf > 1e-4) out.push(face(2, [[x0, 0], [x1, 0], [x1, yf], [x0, yf]], -0.45 * Math.sin(th)));
      if (yb - yf > 1e-4) out.push(face(2.001, [[x0, yf], [x1, yf], [x1 - inset, yb], [x0 + inset, yb]], 0.35 * Math.cos(th)));
      return out;
    };
    const plantedQ = [[qx - 0.1, 0], [qx + 0.1, 0]];
    const tip = (u) => {
      const th = (PI / 2) * ease(u);
      return sidePose(Q, hq * Math.cos(th) + hs * Math.sin(th), LAND_X, qx, plantedQ, { obj: null, extra: tipFaces(th) });
    };
    const tipped = sidePose(Q, hs, LAND_X, qx, plantedQ, ground(Q, hs));
    const stoodTip = pose(qx, 0, 0, 0.15, 0, ground(Q, hs));

    const jumpSegs = {
      // all start where the toss left the alien: standing at FIG_X, the square on the ground at LAND_X
      typical: [[0.45, jump, crouchDown], [jump_t, jump, airborne], ...squashSegs],
      slight: [
        [(HOP_X - FIG_X) / WALK_SPEED, jump, stepFn(FIG_X, HOP_X, startQ)],
        [0.35, jump, hopCrouch], [hopT, jump, hopAir], ...squashSegs,
      ],
      alternative: [
        stepTo(jump, FIG_X, LAND_X, startQf), [0.6, jump, grabEnds], [0.3, jump, () => grabbed],
        [0.7, jump, liftUp], [1.6, jump, pullApart], [0.3, jump, () => pullApart(1)], [0.5, jump, lowerDown],
        [LET_GO_T, jump, letGoWide], [0.5, jump, standUpWide], [0.8, jump, () => stoodStretch],
      ],
      inconsistent: [
        stepTo(jump, FIG_X, qx, startQ), [0.5, jump, bendQ], [0.3, jump, cq.touching],
        [1.6, jump, tip], [0.3, jump, () => tipped], [0.6, jump, letGo(tipped, stoodTip, ground(Q, hs))],
        [1.0, jump, () => stoodTip],
      ],
    }[jumpVariation];
    // where each variation leaves the alien standing
    const jumpEndX = { typical: landBehind, slight: landBehind, alternative: LAND_X, inconsistent: qx }[jumpVariation];

    // --- pick up the squashed square, then peel off the whole skin. It is where and as the jump & squash left
    // it: hs tall, and wider if the "alternative" variation pulled it out (it stays centred on LAND_X).
    const slabGrow = jumpVariation === "alternative" ? stretchGrow : 0;
    const Qs = slabGrow ? makeObject("square", Q.color, Q.width + slabGrow, hs) : Q;
    const PEEL_X = LAND_X;
    const cl = contact(Qs, hs, PEEL_X);
    const bx = cl.behind;
    const HELD_Z = 3.55; // between the far arm (behind) and the near arm (in front)
    const { heldAt, bendDown, lift } = pickUp(cl, HELD_Z);
    const objStart = resampleClosed(Qs.outline(0, 0, hs));
    const HOLD_A = 1.3;
    const base = heldAt(0, HOLD_A); // bottom-centre of the object in the near hand
    const LAYER = SKIN * V("peel", "skin"); // thickness of the skin (the peeled object is this much smaller)
    const toCW = (loop) => shift([loop[0], ...loop.slice(1).reverse()], base);
    const outerCW = toCW(objStart);
    const innerCW = toCW(resampleClosed(insetCCW(Qs.outline(0, 0, hs), LAYER)));
    const flesh = lighten(Q.color, 0.45);
    const underside = darken(Q.color, 0.25);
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
    const held_ = (o) => pose(bx, 0, 0, HOLD_A, 0, { obj: Qs, obj_z: HELD_Z, ...o });

    const reachPeel = (u) => {
      const e = ease(u);
      return held_({ obj_xy: outerCW, arm2: lerp(FAR_REST, peelStart.arm2, e), len2: lerp(ARM, peelStart.len2, e) });
    };
    const peeling = (u) => {
      const { skin, flap, hand } = peelAt(ease(u));
      const extra = [];
      if (skin.length > 2) extra.push(shapeOf(HELD_Z + 0.001, skin, Q.color));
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

    // ======================================================================
    // End result: carrying on from the peel (the alien still holds the peeled square, the skin lies on the
    // ground). It places the square straight across its neck, holding one end in each hand; lets go with the near
    // hand, so the front part drapes into a band with one end hanging down the front; then the far hand bends the
    // other end round the back of the neck, where it hangs down the back. The tentacle on top of its head grows,
    // and it cheers: both arms up, two little hops.
    // ======================================================================
    const END = SCENE_LABELS.end;
    const SCARF_Z = HELD_Z;    // as held in the peel: behind the near arm, in front of the head (below the eyes
                               // and mouth, which it never reaches)
    const SCARF_BACK_Z = 3.04; // the part behind the neck: behind the body and the far arm
    // the tentacle's stalk grows to this many times its usual length (end.antenna scales how much it grows)
    const ANTENNA_GROWN = 1 + 1.2 * V("end", "antenna");
    const Lp = makeObject("square", flesh, Qs.width - 2 * LAYER, hs - 2 * LAYER); // the peeled square
    const ih = Lp.height;
    const ex = bx;
    const upright = skeleton(ex, 0, 0, 0);
    const S = upright.shoulder, armRoot = upright.arms[0][0];
    // arm angle and length that put a palm at the target point
    const reachTo = (target) => {
      const v = sub(target, armRoot);
      return [Math.atan2(v[0], -v[1]), Math.min(norm(v) / (PALM / ARM), ARM)];
    };
    const palmAt = (a, len) => palmOf(skeleton(ex, 0, 0, a, 0, null, null, ARM, len).arms[0]);
    const REST_NEAR = 0.15, REST_FAR = 0.3;

    // placed on the neck: straight across it, its middle at the neck, low enough to stay below the eyes
    const neckAt = [S[0], Math.min(S[1] - 0.02, S[1] + 0.1 - ih)];
    const placedL = neckAt[0] - Lp.width / 2, placedR = neckAt[0] + Lp.width / 2, midY = neckAt[1] + ih / 2;
    const nearEnd = add([placedR, midY], [PALM_GAP, 0]), farEnd = add([placedL, midY], [-PALM_GAP, 0]);
    const [nearA, nearL] = reachTo(nearEnd), [farA, farL] = reachTo(farEnd);
    // the square's bottom-centre: in the near hand as the peel left it, then on the neck
    const liftedAt = [base[0], base[1] + LAYER];
    const gripFrom = sub(liftedAt, palmAt(1.3, ARM)), gripTo = sub(neckAt, palmAt(nearA, nearL));

    // the scarf, relative to the shoulder; how far its ends hang down follows the square's width
    const tail = clip((0.3 * Lp.width) / 0.7, 0.22, 0.5), back = 0.8 * tail;
    const fringe = (x0, x1, y) => linspace(x0, x1, 9).slice(1, -1).map((x, i) => [x, y - (i % 2 ? 0 : 0.045)]);
    const scarfFront = shift([
      [-0.17, 0.07], [-0.08, 0.05], [0, 0.045], [0.09, 0.05], [0.18, 0.075], [0.21, 0.01], [0.18, -0.05],
      [0.2, -tail / 2], [0.21, -tail], ...fringe(0.21, 0.05, -tail), [0.05, -tail], [0.06, -tail / 2], [0.06, -0.06],
      [0, -0.06], [-0.08, -0.045], [-0.17, -0.02],
    ], S);
    const scarfBack = shift([
      [-0.08, 0.06], [-0.17, 0.05], [-0.28, -back / 2], [-0.36, -back], ...fringe(-0.36, -0.2, -back), [-0.2, -back],
      [-0.16, -back / 2], [-0.08, -0.03],
    ], S);
    const scarfShape = (z, pts) => ({ z, pts, fill: flesh, stroke: INK, lw: 1.5, closed: true });
    // once placed, the square is two parts, split at the back of the neck: the front part (band and front end)
    // and the back part (bent round behind the neck)
    const SPLIT_X = S[0] - 0.12;
    const rect = (x0, x1) => [[x0, neckAt[1]], [x1, neckAt[1]], [x1, neckAt[1] + ih], [x0, neckAt[1] + ih]];
    const frontFrom = resampleClosed(rect(SPLIT_X, placedR)), frontTo = resampleClosed(scarfFront);
    const backFrom = resampleClosed(rect(placedL, SPLIT_X)), backTo = resampleClosed(scarfBack);
    // ef: how far the front has draped, eb: how far the back has been bent round; dy lifts it all (for the hops)
    const scarf = (ef, eb, dy = 0) => ({
      obj: null,
      extra: [
        pile,
        scarfShape(SCARF_Z, shift(lerpPts(frontFrom, frontTo, ef), [0, dy])),
        scarfShape(SCARF_BACK_Z, shift(lerpPts(backFrom, backTo, eb), [0, dy])),
      ],
    });

    // 1. raise the square from the near hand and place it across the neck, the near hand on its front end and
    //    the far hand reaching round to its back end
    const raise = (u) => {
      const e = ease(u), a = lerp(1.3, nearA, e), len = lerp(ARM, nearL, e);
      const [x, b] = add(palmAt(a, len), lerpP(gripFrom, gripTo, e));
      return pose(ex, 0, 0, a, 0, {
        len1: len, arm2: lerp(1.3 + 0.15, farA, e), len2: lerp(ARM, farL, e),
        obj: Lp, obj_x: x, obj_bottom: b, obj_h: ih, obj_z: SCARF_Z, extra: [pile],
      });
    };
    const placed = pose(ex, 0, 0, nearA, 0, { len1: nearL, arm2: farA, len2: farL, ...scarf(0, 0) });
    // 2. let go with the near hand: the front part drapes round the front of the neck and hangs down
    const drapeFront = (u) => {
      const e = ease(u);
      return pose(ex, 0, 0, lerp(nearA, REST_NEAR, e), 0, { len1: lerp(nearL, ARM, e), arm2: farA, len2: farL, ...scarf(e, 0) });
    };
    // 3. the far hand bends the back part round behind the neck, then goes back down
    const backEnd = add(S, [-0.3, -back + 0.04]);
    const bendBack = (u) => {
      const e = ease(u);
      const hand = add(lerpP(farEnd, backEnd, e), mul([-0.12, 0.1], Math.sin(PI * e)));
      const [a2, l2] = reachTo(hand);
      return pose(ex, 0, 0, REST_NEAR, 0, { arm2: a2, len2: l2, ...scarf(1, e) });
    };
    const worn = scarf(1, 1);
    const standing = (o = {}) => pose(ex, 0, 0, REST_NEAR, 0, { ...worn, ...o });
    const farDown = (u) => blendPose(bendBack(1), standing(), ease(u), worn);
    // 4. the tentacle grows, overshooting a little before it settles
    const backOut = (u) => 1 + 2.70158 * (u - 1) ** 3 + 1.70158 * (u - 1) ** 2;
    const grow = (u) => standing({ antenna: lerp(1, ANTENNA_GROWN, backOut(u)) });
    // 5. a little cheer: both arms up in a V, two little hops with the arms pumping, then arms down
    const grown = { antenna: ANTENNA_GROWN };
    const CHEER_NEAR = 2.0, CHEER_FAR = -2.0, HOP = 0.12; // arms wide enough to clear the face
    const cheerPose = (k, dy = 0, pump = 0) =>
      pose(ex, dy, 0, lerp(REST_NEAR, CHEER_NEAR + pump, k), 0, { arm2: lerp(REST_FAR, CHEER_FAR - pump, k), ...scarf(1, 1, dy), ...grown });
    const armsUp = (u) => cheerPose(ease(u));
    const hops = (u) => {
      const ph = (2 * u) % 1; // two hops
      return cheerPose(1, HOP * Math.sin(PI * ph), 0.2 * Math.sin(PI * ph));
    };
    const armsDown = (u) => cheerPose(1 - ease(u));
    const endSegs = [
      [0.9, END, raise], [0.3, END, () => placed], [0.7, END, drapeFront], [1.2, END, bendBack], [0.5, END, farDown],
      [0.4, END, () => standing()], [1.4, END, grow], [0.3, END, () => standing(grown)],
      [0.4, END, armsUp], [1.0, END, hops], [0.5, END, armsDown], [1.0, END, () => standing(grown)],
    ];

    const pushes = [];
    const { dur } = PUSH_STYLE[pushStyle] || PUSH_STYLE.arms;
    const dist = (PUSH_STYLE[pushStyle] || PUSH_STYLE.arms).dist * V("push", "dist");
    for (let i = 0; i < PUSH_REPS; i++) pushes.push([dur, push, slide(0, dist)], [dur, push, slide(dist, 0)]);

    return [
      // the alien starts on screen, standing behind the square
      [0.6, push, done],
      [0.5, push, bend], [0.3, push, cp.touching], ...pushes, [0.5, push, straighten], [0.6, push, done],
      [0.5, toss, pt.bendDown], [0.3, toss, ct.touching], [0.8, toss, pt.lift],
      [(ct.behind - FIG_X) / WALK_SPEED, toss, carryBack], [0.3, toss, hold], [0.4, toss, windup], [0.25, toss, throwFn], [flight_t, toss, flight], [0.6, toss, rest],
      ...jumpSegs,
      // (after the "alternative" variation the alien steps back out from behind the square)
      stepTo(peel, jumpEndX, bx, { ...groundAt(Qs, hs, PEEL_X), ...(jumpVariation === "alternative" ? { obj_z: BOX_FRONT_Z } : {}) }),
      [0.5, peel, bendDown], [0.3, peel, cl.touching], [0.8, peel, lift], [0.3, peel, () => held_({ obj_xy: outerCW })],
      [0.5, peel, reachPeel], [2.2 / V("peel", "speed"), peel, peeling], [0.8, peel, dropPeel], [1.2, peel, peeled],
      ...endSegs,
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
    const skel = skeleton(s.fig_x, s.foot_y, s.crouch, s.arm, s.lean, s.feet, s.arm2, s.len2 ?? ARM, s.len1 ?? ARM);
    skel.antenna = s.antenna ?? 1.0;
    const shapes = alienShapes(skel, style);
    // face: 1 = facing right, -1 = facing left (mirrored about the hips); in between while turning
    const face = s.face ?? 1;
    if (face !== 1) for (const sh of shapes) sh.pts = sh.pts.map(([x, y]) => [s.fig_x + (x - s.fig_x) * face, y]);
    if (s.obj) {
      const objPts = s.obj_xy || s.obj.outline(s.obj_x, s.obj_bottom, s.obj_h);
      shapes.push({ z: s.obj_z ?? 2, pts: objPts, fill: s.obj_fill || s.obj.color, stroke: "black", lw: 1.5, closed: true, alpha: s.obj_alpha ?? 1 });
    }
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

  function drawFrame(ctx, style, s, floor = GROUND) {
    // s.view (optional) = [left, right] x range to show, zoomed about the ground line (default XLIM)
    const [vx0, vx1] = s.view || XLIM;
    const k = W / (vx1 - vx0);
    const X = (x) => (x - vx0) * k;
    const Y = (y) => YLIM[1] * PX_PER_UNIT - y * k;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = floor;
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
   * obj: the square used in every scene (see makeObject / randomTrials).
   * opts.push: push style, "arms" (default) or "glide" (see buildTimeline).
   * opts.floor: the floor's CSS colour (the same in every scene).
   * opts.vary: per-action variation factors (see buildTimeline); default is no variation.
   * opts.jump: which jump & squash variation to show (JUMP_VARIATIONS); default "typical".
   */
  function play(canvas, style, obj, opts = {}) {
    const ctx = setupCanvas(canvas);
    const timeline = buildTimeline(obj, opts.push, opts.vary, opts.jump);
    const total = totalDuration(timeline);
    let frames = 0, t0 = null;
    return new Promise((resolve) => {
      function tick(now) {
        if (t0 === null) t0 = now;
        const t = (now - t0) / 1000;
        const [, s] = stateAt(timeline, Math.min(t, total));
        drawFrame(ctx, style, s, opts.floor || GROUND);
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

  /** "#rrggbb" for hue h in [0, 360), saturation s and lightness l in [0, 1]. */
  function hslHex(h, s, l) {
    const a = s * Math.min(l, 1 - l);
    const f = (n) => {
      const k = (n + h / 30) % 12;
      const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return Math.round(v * 255).toString(16).padStart(2, "0");
    };
    return `#${f(0)}${f(8)}${f(4)}`;
  }

  /**
   * n trials of {style, obj, floor, floor_family, vary, jump}. Aliens, colours, variation and jump variation each
   * have their own random stream. Colours: each trial draws three different colour families (COLOR_FAMILIES):
   * one for the object (a square; obj.color_family), one for the robe (style.robe_family; style is a copy of the
   * alien style with its robe / robe_back recoloured) and one for the floor (floor_family). Hue, saturation and
   * lightness are uniform within the family's OBJECT_HSL ranges (floor: the family's hue range, with FLOOR_HSL's
   * saturation and lightness). No exact shade is used twice in the whole set of trials. vary:
   * {object|action: {param: factor}} (VARY_PARAMS), each factor drawn independently, uniform in
   * [1 - VARY, 1 + VARY]; obj is already scaled by vary.object.size.
   * jump: the jump & squash variation, drawn independently per trial with chances opts.jumpProbs
   * ({typical, slight, alternative, inconsistent} relative weights; default JUMP_VARIATION_PROBS), or opts.jump
   * for every trial. opts.jumpEach (testing): trial i shows JUMP_VARIATIONS[i % 4] instead, so n = 4 shows each
   * variation once, in order; it overrides opts.jump and opts.jumpProbs.
   */
  function randomTrials(n, seed, alienName, opts = {}) {
    const rng = mulberry32(seed);
    const colorRng = mulberry32(seed ^ 0x5f1004);
    const varyRng = mulberry32(seed ^ 0x3c6ef3);
    const jumpRng = mulberry32(seed ^ 0x1b8735);
    const probs = opts.jumpProbs || JUMP_VARIATION_PROBS;
    for (const k of Object.keys(probs)) if (!JUMP_VARIATIONS.includes(k)) throw new Error(`unknown jump variation "${k}"`);
    const weights = JUMP_VARIATIONS.map((k) => probs[k] ?? 0);
    const totalW = weights.reduce((a, b) => a + b, 0);
    if (weights.some((w) => !(w >= 0)) || !(totalW > 0)) throw new Error("jump variation chances must be >= 0 and not all 0");
    if (opts.jump && !JUMP_VARIATIONS.includes(opts.jump)) throw new Error(`unknown jump variation "${opts.jump}"`);
    const pickJump = () => {
      let r = jumpRng() * totalW;
      const i = weights.findIndex((w) => (r -= w) < 0);
      return JUMP_VARIATIONS[i < 0 ? weights.findLastIndex((w) => w > 0) : i];
    };
    const choice = (arr) => arr[Math.floor(rng() * arr.length)];
    const used = new Set();
    const newColor = ({ h, s, l }) => {
      const u = (lo, hi) => lo + (hi - lo) * colorRng();
      let c;
      do c = hslHex((u(...h) + 360) % 360, u(...s), u(...l)); while (used.has(c));
      used.add(c);
      return c;
    };
    // robe: a shade in its family plus a darker version of it for the back / far arm; neither used before
    const newRobe = ({ h, s, l }) => {
      const u = (lo, hi) => lo + (hi - lo) * colorRng();
      let robe, back;
      do {
        const hh = (u(...h) + 360) % 360, ss = u(...s), ll = u(...l);
        robe = hslHex(hh, ss, ll);
        back = hslHex(hh, ss, ll * ROBE_BACK_L);
      } while (used.has(robe) || used.has(back) || robe === back);
      used.add(robe);
      used.add(back);
      return { robe, robe_back: back };
    };
    // three different colour families, for the object, the robe and the floor: partial Fisher-Yates shuffle
    const pickFamilies = () => {
      const fams = COLOR_FAMILIES.slice();
      for (let j = 0; j < 3; j++) {
        const k = j + Math.floor(colorRng() * (fams.length - j));
        [fams[j], fams[k]] = [fams[k], fams[j]];
      }
      return { family: fams[0], robeFamily: fams[1], floorFamily: fams[2] };
    };
    const out = [];
    for (let i = 0; i < n; i++) {
      const base = alienName ? ALIENS_BY_NAME[alienName] : choice(ALIENS);
      const { family, robeFamily, floorFamily } = pickFamilies();
      const style = { ...base, ...newRobe(OBJECT_HSL[robeFamily]), robe_family: robeFamily };
      const color = newColor(OBJECT_HSL[family]);
      const floor = newColor({ h: OBJECT_HSL[floorFamily].h, ...FLOOR_HSL });
      const vary = Object.fromEntries(Object.entries(VARY_PARAMS).map(([a, ks]) => [
        a, Object.fromEntries(ks.map((k) => [k, 1 - VARY + 2 * VARY * varyRng()])),
      ]));
      const jump = pickJump(); // drawn even when opts.jump is set, so the other trials' draws don't change
      const [w, h] = OBJECT_SHAPES.square.default_size;
      const obj = makeObject("square", color, w * vary.object.size, h * vary.object.size);
      obj.color_family = family;
      const fixed = opts.jumpEach ? JUMP_VARIATIONS[i % JUMP_VARIATIONS.length] : opts.jump;
      out.push({ style, obj, floor, floor_family: floorFamily, vary, jump: fixed || jump });
    }
    return out;
  }

  global.AlienAnim = {
    ALIENS, ALIENS_BY_NAME, OBJECT_SHAPES, OBJECT_HSL, COLOR_FAMILIES, FLOOR_HSL, VARY, VARY_PARAMS, ACTIONS, SCENES, SCENE_LABELS,
    JUMP_VARIATIONS, JUMP_VARIATION_PROBS,
    makeObject, randomTrials, play, buildTimeline, stateAt, totalDuration, sceneShapes, skeleton,
    setupCanvas, drawFrame,
  };
})(typeof window !== "undefined" ? window : this);
