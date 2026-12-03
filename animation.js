/*
 * The alien vector puppet pushes, tosses, squashes and peels -- a different object for each action:
 * a triangle (push), a circle (toss), a square (jump & squash) and a hexagon (peel), each in its own
 * random colour. Each action is its own scene: the alien walks in from off-screen left to the object,
 * does the action, then the screen cuts to the next scene.
 *
 * CURRENT ORDER OF ACTIONS (keep this list in sync with the list returned by buildTimeline):
 *   1. Push (triangle)          - walks in, puts both hands on the object's side, pushes it back and forth (2x)
 *                                                                [varies: size, push distance]
 *   2. Toss (circle)            - walks in to the object, picks it up, winds up and throws it; it lands on the
 *                                 ground to the right                          [varies: size, throw height]
 *   3. Jump & squash (square)   - one of four variations per trial (chances: JUMP_VARIATION_PROBS, or
 *                                 CONFIG.JUMP_VARIATION_PROBS in experiment.js); each leaves it equally flat:
 *        typical      - walks in, jumps onto the object, squashes it flat and hops down behind it
 *        slight       - walks in, takes a few steps closer, hops onto it, squashes it flat and hops down
 *        alternative  - walks in, puts both hands on its side and pulls it out wider and flatter
 *        inconsistent - walks in, puts both hands on its side and tips it 90 degrees over towards the viewer
 *                                                                [varies: size, jump height, squash amount]
 *   4. Peel (hexagon)           - walks in, puts both hands on its side, lifts it, peels the whole skin (front face
 *                                 included) off from left to right, and drops the skin on the ground
 *                                                                [varies: size, skin thickness]
 *   Each varied value is drawn per trial, uniform within +/-20% of the current value (VARY).
 *   Each object in a trial is a different colour family (red, orange, yellow, green, blue, purple -- no family
 *   twice in a trial), in a random shade of it; the alien's robe is a random shade of a fifth family, different
 *   from all four objects; floor colours are random pastels; no exact colour ever repeats.
 * Then, not an action:
 *   End result                  - walks in to all four objects (as the actions left them), carries the hexagon,
 *                                 square and triangle over to the circle and builds them into one hovercraft,
 *                                 hops on and flies away to the right. Two versions (END_VERSIONS; opts.end, or
 *                                 CONFIG.END_VERSION in experiment.js):
 *        short (default) - the hexagon lies near the circle and is pushed over to it; the alien steps
 *                          backwards (no turning) to fetch the square and triangle, no pauses, flies straight off
 *        full            - carries all three pieces over, turning round to fetch each one, hovers before flying
 *                                 The layout (where pieces lie and fit in the craft) follows the objects' sizes;
 *                                 if they don't fit on screen, this scene zooms out.
 *
 * Every frame is a list of filled outlines sorted by z-order, drawn on a <canvas>.
 *
 * Public API (window.AlienAnim):
 *   ALIENS, OBJECT_SHAPES, OBJECT_HSL, COLOR_FAMILIES, FLOOR_HSL, VARY, VARY_PARAMS, ACTION_SHAPES, ACTIONS, SCENES, SCENE_LABELS,
 *   JUMP_VARIATIONS, JUMP_VARIATION_PROBS, END_VERSIONS
 *   makeObject(shape, color)            -> one object
 *   makeObjectSet(colours, sizes)       -> {toss, jump, push, peel} objects for a trial
 *   randomTrials(n, seed, alienName, opts) -> [{style, objs, floors, vary, jump}, ...]; floors = {scene: floor
 *                                          colour}, vary = {action: {param: factor}}, jump = jump variation;
 *                                          opts = {jumpProbs, jump}
 *   play(canvas, style, objs, opts)     -> Promise resolving to {duration_s, frames} when the animation ends;
 *                                          opts = {push, floors, vary, jump, end}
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
  // each action uses its own object
  const ACTION_SHAPES = { push: "triangle", toss: "circle", jump: "square", peel: "hexagon" };
  const ACTIONS = Object.keys(ACTION_SHAPES);

  // each scene (the four actions, then the end result) has its own floor colour
  const SCENE_LABELS = { push: "1. Push", toss: "2. Toss", jump: "3. Jump & squash", peel: "4. Peel", end: "End result" };
  const SCENES = Object.keys(SCENE_LABELS);
  const SCENE_OF_LABEL = Object.fromEntries(SCENES.map((k) => [SCENE_LABELS[k], k]));

  // Colours are drawn at random (see randomTrials): hue, saturation and lightness each uniform in these ranges.
  // Each object in a trial gets a different colour family (primary + secondary colours: no family twice in a
  // trial), and any shade within that family's ranges. Lightness is set per family so each still reads as its
  // colour (e.g. dark yellow would look olive). Floors get pastel / lighter shades of any hue.
  const OBJECT_HSL = {
    red: { h: [-8, 8], s: [0.6, 0.9], l: [0.3, 0.45] },
    orange: { h: [20, 34], s: [0.8, 1], l: [0.42, 0.55] },
    yellow: { h: [48, 58], s: [0.85, 1], l: [0.45, 0.58] },
    green: { h: [100, 140], s: [0.45, 0.8], l: [0.22, 0.4] },
    blue: { h: [208, 232], s: [0.55, 0.85], l: [0.3, 0.45] },
    purple: { h: [268, 290], s: [0.4, 0.7], l: [0.28, 0.42] },
  };
  const COLOR_FAMILIES = Object.keys(OBJECT_HSL);
  // The alien's robe gets a random shade (same ranges) of a family none of that trial's objects use; the back of
  // the robe / far sleeve is the same shade with lightness scaled by ROBE_BACK_L.
  const ROBE_BACK_L = 0.82;
  const FLOOR_HSL = { h: [0, 360], s: [0.4, 0.8], l: [0.82, 0.92] };

  // Per-trial variation of each action (not the end result): every factor is uniform in [1 - VARY, 1 + VARY],
  // so the current look is the midpoint. size scales the object; the others are listed in buildTimeline.
  const VARY = 0.2;
  const VARY_PARAMS = { toss: ["size", "height"], jump: ["size", "height", "squash"], push: ["size", "dist"], peel: ["size", "skin"] };
  const NO_VARY = Object.fromEntries(ACTIONS.map((a) => [a, Object.fromEntries(VARY_PARAMS[a].map((k) => [k, 1]))]));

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

  /**
   * One object per action: colors = {toss, jump, push, peel} -> {toss: obj, jump: obj, ...}.
   * sizes (optional) = {toss, jump, push, peel} scale factors (1 = the shape's default size).
   */
  function makeObjectSet(colors, sizes = {}) {
    return Object.fromEntries(ACTIONS.map((a) => {
      const sh = ACTION_SHAPES[a], k = sizes[a] ?? 1;
      const [w, h] = OBJECT_SHAPES[sh].default_size;
      return [a, makeObject(sh, colors[a], w * k, h * k)];
    }));
  }

  // ===========================================================================
  // Settings
  // ===========================================================================
  const SQUASH_AMOUNT = 0.6; // fraction of the square's height squashed away (it ends at 0.4 of its height)
  const FIG_X = 0.0;
  const LAND_X = 1.9;
  const PUSH_DIST = 0.6;
  const PUSH_REPS = 2;
  const SKIN = 0.04; // thickness of the peeled skin
  // The jump & squash scene comes in four variations; one is drawn per trial (see randomTrials). Each leaves
  // the square the same (squashed) height:
  //   typical      - walks in, jumps onto the square from a distance and squashes it flat
  //   slight       - walks in, takes a few steps closer, hops onto the square and squashes it flat
  //   alternative  - walks in, grabs the square's side with both hands and pulls it out wider and flatter
  //   inconsistent - walks in, grabs the square's side and tips it over towards the viewer
  const JUMP_VARIATIONS = ["typical", "slight", "alternative", "inconsistent"];
  // Default chance of each variation (relative weights; they don't have to add up to 1).
  // experiment.js passes its own CONFIG.JUMP_VARIATION_PROBS, which is the one to edit for the study.
  const JUMP_VARIATION_PROBS = { typical: 0.25, slight: 0.25, alternative: 0.25, inconsistent: 0.25 };
  // The end result comes in two versions (see buildTimeline): "short" (default) and the original "full" one.
  const END_VERSIONS = ["short", "full"];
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
   * objs: {toss, jump, push, peel}, one object per action (see makeObjectSet). Each action is its own
   * scene: the alien walks in from off-screen left to the object, then acts; the next scene is a cut.
   * pushStyle: how the alien moves the object in "1. Push":
   *   "arms"  - (default) feet stay planted; the arms (and a little body rock) push the object
   *   "glide" - alien and object slide together, feet gliding along the ground
   * vary: per-action factors (1 = the current look; see VARY_PARAMS and randomTrials). Object size is already
   * in objs; the others are toss.height (peak of the throw), jump.height (peak of the jump), jump.squash
   * (how much of the square is squashed away), push.dist (how far it is pushed) and peel.skin (skin thickness).
   * jumpVariation: which version of "3. Jump & squash" to show, one of JUMP_VARIATIONS (default "typical").
   * endVersion: which version of the end result to show, one of END_VERSIONS (default "short").
   */
  function buildTimeline(objs, pushStyle = "arms", vary = NO_VARY, jumpVariation = "typical", endVersion = "short") {
    if (!JUMP_VARIATIONS.includes(jumpVariation)) throw new Error(`unknown jump variation "${jumpVariation}"`);
    if (!END_VERSIONS.includes(endVersion)) throw new Error(`unknown end version "${endVersion}"`);
    const V = (a, k) => vary?.[a]?.[k] ?? 1;
    const T = objs.toss, Q = objs.jump, P = objs.push, L = objs.peel;
    const ht = T.height;              // tossed circle
    const hs = Q.height * (1 - SQUASH_AMOUNT * V("jump", "squash")); // squashed square (all jump variations)
    const stretchGrow = STRETCH_WIDEN * (Q.height - hs); // how much wider the "alternative" variation pulls it
    const hp = P.height;              // pushed triangle
    const hl = L.height;              // peeled hexagon
    const { toss, jump, push, peel } = SCENE_LABELS;
    const pose = (fig_x, foot_y, crouch, arm, lean = 0, o = {}) => ({ fig_x, foot_y, crouch, arm, lean, ...o });
    const ground = (o, oh) => ({ obj: o, obj_x: LAND_X, obj_bottom: 0, obj_h: oh });

    const groundAt = (o, oh, x) => ({ obj: o, obj_x: x, obj_bottom: 0, obj_h: oh });

    // --- walk in from off-screen left, stopping with the hips at x1; `scene` is the object on the ground
    const WALK_FROM = XLIM[0] - 0.7, WALK_SPEED = 1.3, STRIDE = 0.36, WALK_LIFT = 0.07;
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
    const walkIn = (label, x1, scene) => [(x1 - WALK_FROM) / WALK_SPEED, label, stepFn(WALK_FROM, x1, scene)];
    // feet for stepping backwards (still facing right) with the hips at x, going from x0 to x1 < x0
    const backFeet = (x, x0, x1) => gait(-x, -x0, -x1).feet.map(([fx, fy]) => [-fx, fy]).reverse();
    // blend between two poses (e in [0, 1]); scene gives the object fields
    const feetOf = (p) => p.feet || [[p.fig_x - 0.1, p.foot_y], [p.fig_x + 0.1, p.foot_y]];
    const blendPose = (p0, p1, e, scene) => {
      const f0 = feetOf(p0), f1 = feetOf(p1);
      return pose(lerp(p0.fig_x, p1.fig_x, e), lerp(p0.foot_y, p1.foot_y, e), lerp(p0.crouch, p1.crouch, e),
        lerp(p0.arm, p1.arm, e), lerp(p0.lean, p1.lean, e), {
          feet: [lerpP(f0[0], f1[0], e), lerpP(f0[1], f1[1], e)],
          arm2: lerp(p0.arm2 ?? p0.arm + 0.15, p1.arm2 ?? p1.arm + 0.15, e),
          len2: lerp(p0.len2 ?? ARM, p1.len2 ?? ARM, e),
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

    // --- toss: the circle lies on the ground just in front of where the alien stops (FIG_X)
    const TOSS_X = FIG_X + pushPose(T, ht)[1];
    const ct = contact(T, ht, TOSS_X);
    const pt = pickUp(ct, TOSS_Z);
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
    const flight_t = arcDuration([release.obj_x, release.obj_bottom], [LAND_X, 0], 1.0, V("toss", "height"));
    const flight = (u) => {
      const [x, b] = ballistic([release.obj_x, release.obj_bottom], [LAND_X, 0], flight_t, u * flight_t);
      return pose(FIG_X, 0, 0, lerp(2.4, 0.15, ease(u / 0.5)), 0, { obj: T, obj_x: x, obj_bottom: b, obj_h: ht, obj_z: TOSS_Z });
    };
    const rest = () => pose(FIG_X, 0, 0, 0.15, 0, ground(T, ht));

    // --- jump & squash (the square)
    const hq = Q.height;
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

    // --- push back and forth (the triangle)
    const cp = contact(P, hp);
    const behind = cp.behind, lean = cp.lean;
    const hop_t = 0.6;
    // hop down off the squashed square, landing behind it
    const hopDown = (u) => {
      const [x, y] = ballistic([LAND_X, hs], [behind, 0], hop_t, u * hop_t);
      return pose(x, y, 0.15 + 0.25 * Math.sin(PI * u), lerp(0.2, 0.15, ease(u)), 0, ground(Q, hs));
    };
    const bend = bendTo(cp, ground(P, hp));
    const pushed = (dd) => ({ obj: P, obj_x: LAND_X + dd, obj_bottom: 0, obj_h: hp });
    const plantedFeet = [[behind - 0.1, 0], [behind + 0.1, 0]];
    // "arms": feet planted, hips rock forward a little, torso lean + arm angle solved so the palms stay on the object's side
    const reachPose = (dd) => sidePose(P, hp, LAND_X + dd, behind + 0.4 * dd, plantedFeet, pushed(dd), [0, 1.5]);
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

    // ======================================================================
    // "3. Jump & squash": the four variations (JUMP_VARIATIONS); each leaves the square hs tall
    // ======================================================================
    const startQ = ground(Q, hq);
    // typical & slight: once on top, squash it, then hop down behind it
    const squashSegs = [
      [0.3, jump, squash], [0.5, jump, recover], [0.8, jump, stand],
      [hop_t, jump, hopDown], [0.4, jump, () => pose(behind, 0, 0, 0.15, 0, ground(Q, hs))],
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

    // alternative & inconsistent: walk up to the square's side and put both hands on it (as for the push)
    const cq = contact(Q, hq);
    const qx = cq.behind;
    const bendQ = bendTo(cq, startQ);
    // then let go and stand up straight
    const letGo = (from, to, scene) => (u) => blendPose(from, to, ease(u), scene);

    // alternative: pull its near side out (stepping back) while the far side stays put, so it gets wider and flatter
    const rightQ = LAND_X + Q.width / 2;
    const stretchedQ = (e) => {
      const w = Q.width + stretchGrow * e, oh = lerp(hq, hs, e), ox = rightQ - w / 2;
      const pts = Q.unit_xy.map(([ux, uy]) => [ox + ux * w, uy * oh]);
      return { o: { unit_xy: Q.unit_xy, width: w }, oh, ox, scene: { obj: Q, obj_xy: pts } };
    };
    const pull = (u) => {
      const e = ease(u), s = stretchedQ(e), x = qx - stretchGrow * e;
      return sidePose(s.o, s.oh, s.ox, x, backFeet(x, qx, qx - stretchGrow), s.scene);
    };
    const pulled = pull(1), stretchedEnd = stretchedQ(1).scene;
    const stoodStretch = pose(qx - stretchGrow, 0, 0, 0.15, 0, stretchedEnd);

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
      typical: [walkIn(jump, FIG_X, startQ), [0.45, jump, crouchDown], [jump_t, jump, airborne], ...squashSegs],
      slight: [
        walkIn(jump, FIG_X, startQ), [0.4, jump, () => pose(FIG_X, 0, 0, 0.15, 0, startQ)],
        [(HOP_X - FIG_X) / WALK_SPEED, jump, stepFn(FIG_X, HOP_X, startQ)],
        [0.35, jump, hopCrouch], [hopT, jump, hopAir], ...squashSegs,
      ],
      alternative: [
        walkIn(jump, qx, startQ), [0.5, jump, bendQ], [0.3, jump, cq.touching],
        [1.6, jump, pull], [0.3, jump, () => pulled], [0.6, jump, letGo(pulled, stoodStretch, stretchedEnd)],
        [1.0, jump, () => stoodStretch],
      ],
      inconsistent: [
        walkIn(jump, qx, startQ), [0.5, jump, bendQ], [0.3, jump, cq.touching],
        [1.6, jump, tip], [0.3, jump, () => tipped], [0.6, jump, letGo(tipped, stoodTip, ground(Q, hs))],
        [1.0, jump, () => stoodTip],
      ],
    }[jumpVariation];

    // --- pick up the hexagon, then peel off the whole skin
    const cl = contact(L, hl);
    const bx = cl.behind;
    const HELD_Z = 3.55; // between the far arm (behind) and the near arm (in front)
    const { heldAt, bendDown, lift } = pickUp(cl, HELD_Z);
    const objStart = resampleClosed(L.outline(0, 0, hl));
    const HOLD_A = 1.3;
    const base = heldAt(0, HOLD_A); // bottom-centre of the object in the near hand
    const LAYER = SKIN * V("peel", "skin"); // thickness of the skin (the peeled object is this much smaller)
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

    // ======================================================================
    // End result: the four objects, as the actions left them, become one hovercraft. Everything here
    // (where the objects lie, where each one goes in the craft, where the alien stands) is worked out
    // from the objects' actual sizes, which vary from trial to trial.
    //   "full"  - carries all three pieces over, turning round to fetch each one, then hovers before flying off
    //   "short" - the hexagon lies near the circle and is pushed over to it; the alien steps backwards (no
    //             turning) to fetch the square and the triangle, with no pauses, and flies straight off
    // ======================================================================
    const END = SCENE_LABELS.end;
    const quick = endVersion === "short";
    // the peeled hexagon (skin off) as an object of its own
    const inner = insetCCW(L.outline(0, 0, hl), LAYER);
    const ix = inner.map((p) => p[0]), iy = inner.map((p) => p[1]);
    const iw = Math.max(...ix) - Math.min(...ix), ih = Math.max(...iy) - Math.min(...iy), iy0 = Math.min(...iy);
    const Lp = makeObject("hexagon", flesh, iw, ih);
    Lp.unit_xy = inner.map(([x, y]) => [x / iw, (y - iy0) / ih]);
    // the squashed square (wider if it was stretched out in the "alternative" jump variation)
    const slabGrow = jumpVariation === "alternative" ? stretchGrow : 0;
    const slab = slabGrow ? makeObject("square", Q.color, Q.width + slabGrow, hs) : Q;
    const items = { circle: { o: T, h: ht }, hex: { o: Lp, h: ih }, slab: { o: slab, h: hs }, tri: { o: P, h: hp } };

    // [left, right] of object o (drawn oh tall, bottom-centre at x = 0) at height y, or null if y misses it
    const spanAt = (o, oh, y) => {
      let lo = Infinity, hi = -Infinity;
      const u = o.unit_xy;
      for (let i = 0; i < u.length; i++) {
        const [x0, y0] = u[i], [x1, y1] = u[(i + 1) % u.length];
        const Y0 = y0 * oh, Y1 = y1 * oh;
        if (y < Math.min(Y0, Y1) - 1e-9 || y > Math.max(Y0, Y1) + 1e-9) continue;
        const xs = Math.abs(Y1 - Y0) < 1e-12 ? [x0, x1] : [x0 + ((y - Y0) / (Y1 - Y0)) * (x1 - x0)];
        for (const x of xs) { lo = Math.min(lo, x * o.width); hi = Math.max(hi, x * o.width); }
      }
      return lo <= hi ? [lo, hi] : null;
    };

    // the craft: hexagon and circle side by side (just touching), the squashed square as a deck on top,
    // the triangle a fin at the back of the deck
    const CIRC_X = XLIM[1] - 0.25 - T.width / 2;
    let touch = 0;
    for (const y of linspace(0, Math.min(ht, ih), 61)) {
      const a = spanAt(Lp, ih, y), b = spanAt(T, ht, y);
      if (a && b) touch = Math.max(touch, a[1] - b[0]);
    }
    const HEX_X = CIRC_X - touch;
    // the deck rests on the taller of the two (both, if they're the same height); it stays centred over where
    // they meet unless that would leave more than three quarters of it hanging past the part it rests on
    const DECK_B = Math.max(ht, ih), DECK_TOP = DECK_B + hs;
    const support = [];
    if (ih >= DECK_B - 1e-3) support.push(...spanAt(Lp, ih, ih).map((v) => HEX_X + v));
    if (ht >= DECK_B - 1e-3) support.push(...spanAt(T, ht, ht).map((v) => CIRC_X + v));
    const junction = (HEX_X + Lp.width / 2 + CIRC_X - T.width / 2) / 2;
    const DECK_X = clip(junction, Math.min(...support) - slab.width / 4, Math.max(...support) + slab.width / 4);
    const deckL = DECK_X - slab.width / 2, deckR = DECK_X + slab.width / 2;
    // fin flush with the back of the deck, or centred on it if it's wider than the deck
    const FIN_X = P.width <= slab.width ? deckL + P.width / 2 : DECK_X;
    // where the alien stands on the deck: just in front of the fin's peak, feet on the deck
    const RIDE_X = clip(FIN_X + 0.3 * P.width + 0.12, deckL + 0.12, deckR - 0.12);

    // where everything lies at the start: the circle already in place, the others in a row to its left with a
    // gap between each. "full": hexagon, square, triangle (hexagon nearest the craft). "short": the hexagon
    // lies HEX_PUSH short of its place in the craft (it gets pushed over), then the square and the triangle.
    const HEX_PUSH = 0.3;
    const pos = { circle: [CIRC_X, 0] };
    {
      let edge = HEX_X - Lp.width / 2 - (quick ? HEX_PUSH : 0.2);
      if (quick) { pos.hex = [HEX_X - HEX_PUSH, 0]; edge -= 0.12; }
      for (const k of quick ? ["slab", "tri"] : ["hex", "slab", "tri"]) {
        const w = items[k].o.width;
        pos[k] = [edge - w / 2, 0];
        edge -= w + 0.12;
      }
    }
    // if big objects push the row (and the alien fetching the triangle) off the left of the screen, zoom out
    // for this scene so it all fits; the ground line and the right edge stay where they are
    const leftmost = contact(P, hp, pos.tri[0]).behind - 0.3;
    const VIEW = leftmost < XLIM[0] ? [leftmost, XLIM[1]] : null;

    const objShape = (k, x, b, z = 2, dx = 0, dy = 0) => {
      const { o, h } = items[k];
      return { z, pts: o.outline(x + dx, b + dy, h), fill: o.color, stroke: "black", lw: 1.5, closed: true };
    };
    const freeze = () => Object.fromEntries(Object.entries(pos).map(([k, v]) => [k, [...v]]));
    const lying = (p, skip, dx = 0, dy = 0) =>
      Object.keys(p).filter((k) => k !== skip).map((k) => objShape(k, p[k][0], p[k][1], 2, dx, dy));
    const endSegs = [];
    const seg = (d, fn) => endSegs.push([d, END, VIEW ? (u) => ({ ...fn(u), view: VIEW }) : fn]);
    let ax = (VIEW ? VIEW[0] : XLIM[0]) - 0.7; // where the alien is between steps (it walks in from off-screen)

    // a one-object state (from the pick-up helpers) drawn among the other objects
    const among = (fn, key) => {
      const p = freeze();
      return (u) => {
        const s = fn(u);
        return { ...s, obj: null, extra: [...lying(p, key), objShape(key, s.obj_x, s.obj_bottom, s.obj_z ?? 2)] };
      };
    };
    // the carried object, held in the near hand; face mirrors it about the hips
    const carried = (key, x, c, a, face) => {
      const hd = held(x, 0, c, a, items[key].h);
      return objShape(key, x + (hd.obj_x - x) * face, hd.obj_bottom, TOSS_Z);
    };
    // walk to x1 (turned towards it, or stepping backwards while still facing right if `back`)
    const walkTo = (x1, carry = null, back = false) => {
      const x0 = ax, dir = back ? 1 : Math.sign(x1 - x0) || 1, p = freeze();
      seg(Math.abs(x1 - x0) / WALK_SPEED, (u) => {
        const x = lerp(x0, x1, u);
        let g = gait(x, x0, x1);
        if (back) {
          const feet = backFeet(x, x0, x1);
          g = { feet, crouch: gait(-x, -x0, -x1).crouch, swing: (feet[1][0] - x - 0.1) / (STRIDE / 2) };
        }
        const extra = lying(p, carry);
        if (carry) extra.push(carried(carry, x, g.crouch, 1.3, dir));
        const arm = carry ? 1.3 : 0.15 + 0.3 * g.swing, arm2 = carry ? 1.45 : 0.3 - 0.3 * g.swing;
        return pose(x, 0, g.crouch, arm, 0, { feet: g.feet, arm2, face: dir, obj: null, extra });
      });
      ax = x1;
    };
    const turn = (k0, k1, carry = null) => {
      const x = ax, p = freeze();
      seg(0.35, (u) => {
        const k = lerp(k0, k1, ease(u));
        const extra = lying(p, carry);
        if (carry) extra.push(carried(carry, x, 0, 1.3, k));
        return pose(x, 0, 0, carry ? 1.3 : 0.15, 0, { face: k, obj: null, extra });
      });
    };
    // go back (left) to an object, pick it up and carry it to the right, stopping with the hips at xTo
    const fetch = (key, xTo) => {
      const { o, h } = items[key];
      const c = contact(o, h, pos[key][0]), pk = pickUp(c, TOSS_Z);
      if (quick) walkTo(c.behind, null, c.behind < ax);
      else if (c.behind < ax) { turn(1, -1); walkTo(c.behind); turn(-1, 1); } else walkTo(c.behind);
      if (quick) { seg(0.4, among(pk.bendDown, key)); seg(0.6, among(pk.lift, key)); }
      else { seg(0.5, among(pk.bendDown, key)); seg(0.3, among(c.touching, key)); seg(0.8, among(pk.lift, key)); }
      walkTo(xTo, key);
    };
    // set the object down on the ground at tx
    const putDown = (key, tx) => {
      const { o, h } = items[key];
      const c = contact(o, h, tx), pk = pickUp(c, TOSS_Z);
      fetch(key, c.behind);
      pos[key] = [tx, 0];
      if (quick) { seg(0.6, among((u) => pk.lift(1 - u), key)); seg(0.4, among((u) => pk.bendDown(1 - u), key)); }
      else { seg(0.8, among((u) => pk.lift(1 - u), key)); seg(0.3, among(c.touching, key)); seg(0.5, among((u) => pk.bendDown(1 - u), key)); }
    };
    // the crouch and arm angle that put the held object's bottom-centre at (tx, ty), and where to stand
    const reachFor = (tx, ty) => {
      let c = 0, cosA = 1;
      for (; c <= 1.0001; c += 0.05) {
        cosA = (skeleton(0, 0, c, 0).arms[0][0][1] - (ty + 0.12)) / ARM;
        if (cosA <= 0.8) break;
      }
      c = Math.min(c, 1);
      const a = Math.acos(clip(cosA, -1, 1));
      return { x: tx - skeleton(0, 0, c, a).hand[0] - 0.1, c, a };
    };
    // set the object on top of the others, its bottom-centre at (tx, ty)
    const placeOn = (key, tx, ty) => {
      const r = reachFor(tx, ty);
      fetch(key, r.x);
      pos[key] = [tx, ty];
      const p = freeze();
      seg(quick ? 0.5 : 0.7, (u) => {
        const e = ease(u), c = lerp(0, r.c, e), a = lerp(1.3, r.a, e);
        return pose(r.x, 0, c, a, 0, { obj: null, extra: [...lying(p, key), carried(key, r.x, c, a, 1)] });
      });
      seg(quick ? 0.4 : 0.5, (u) => {
        const e = ease(u);
        return pose(r.x, 0, lerp(r.c, 0, e), lerp(r.a, 0.15, e), 0, { obj: null, extra: [...lying(p, key), objShape(key, tx, ty, TOSS_Z)] });
      });
    };

    // "short": walk in to the hexagon, put both hands on its side and push it over to the circle (as in the
    // push action: feet planted, arms and a little body rock do the pushing), then stand up
    const pushHex = () => {
      const x0 = pos.hex[0], d = HEX_X - x0, c = contact(Lp, ih, x0), p = freeze();
      const scene = (ox) => ({ obj: null, extra: [...lying(p, "hex"), objShape("hex", ox, 0)] });
      const feet = [[c.behind - 0.1, 0], [c.behind + 0.1, 0]];
      const at = (dd) => sidePose(Lp, ih, x0 + dd, c.behind + 0.4 * dd, feet, scene(x0 + dd), [0, 1.5]);
      walkTo(c.behind);
      seg(0.4, bendTo(c, scene(x0)));
      seg(0.7, (u) => at(d * ease(u)));
      const pushed = at(d), stood = pose(c.behind + 0.4 * d, 0, 0, 0.15, 0, scene(HEX_X));
      seg(0.4, (u) => blendPose(pushed, stood, ease(u), scene(HEX_X)));
      pos.hex = [HEX_X, 0];
      ax = stood.fig_x;
    };

    if (quick) pushHex();
    else putDown("hex", HEX_X);
    placeOn("slab", DECK_X, DECK_B);
    placeOn("tri", FIN_X, DECK_TOP);

    // hop up onto the deck (the arc rises a little above the deck, however high the deck is)
    {
      const p = freeze(), x0 = ax;
      const vy = Math.sqrt(2 * GRAVITY * (DECK_TOP + 0.22));
      const hopT = (vy + Math.sqrt(vy ** 2 - 2 * GRAVITY * DECK_TOP)) / GRAVITY;
      const extra = lying(p);
      seg(0.45, (u) => pose(x0, 0, lerp(0, 0.6, ease(u)), lerp(0.15, -0.6, ease(u)), 0, { obj: null, extra }));
      seg(hopT, (u) => {
        const [x, y] = ballistic([x0, 0], [RIDE_X, DECK_TOP], hopT, u * hopT);
        const c = u < 0.15 ? lerp(0.6, 0.2, u / 0.15) : 0.2 + 0.25 * Math.sin((PI * (u - 0.15)) / 0.85);
        return pose(x, y, c, lerp(-0.6, 1.2, ease(u / 0.6)), 0, { obj: null, extra });
      });
      seg(0.4, (u) => pose(RIDE_X, DECK_TOP, lerp(0.2, 0.15, u) + 0.3 * Math.sin(PI * u), lerp(1.2, 0.6, ease(u)), 0, { obj: null, extra }));
    }

    // hover up on a cushion of air, then fly off to the right
    {
      const p = freeze();
      const x0 = HEX_X - Lp.width / 2, x1 = CIRC_X + T.width / 2;
      const HOVER = 0.3;
      let clock = 0;
      const puffs = (t, dx, k) => linspace(x0, x1, 5).map((xi, i) => {
        const ph = (((t * 1.6 + i * 0.37) % 1) + 1) % 1;
        const r = 0.06 + 0.14 * ph;
        return { z: 1.9, pts: ellipse([xi + dx + (i % 2 ? 1 : -1) * 0.2 * ph, 0.04 + 0.05 * ph], 1.5 * r, 0.6 * r, 24),
                 fill: "#9aa3ae", stroke: null, lw: 0, closed: true, alpha: 0.9 * (1 - ph) * k };
      });
      const craft = (dur, fn) => {
        const t0 = clock;
        clock += dur;
        seg(dur, (u) => {
          const t = t0 + u * dur;
          const { dx, dy, k, lean, arm, arm2 } = fn(u);
          const yy = dy + 0.025 * Math.sin(2 * PI * 1.2 * t) * k;
          return pose(RIDE_X + dx, DECK_TOP + yy, 0.15, arm, lean, { arm2, obj: null, extra: [...lying(p, null, dx, yy), ...puffs(t, dx, k)] });
        });
      };
      // far enough that the whole craft leaves the screen
      const flyDist = Math.max(4.2, (VIEW ? VIEW[1] : XLIM[1]) - x0 + 0.5);
      craft(quick ? 0.8 : 1.2, (u) => ({ dx: 0, dy: HOVER * ease(u), k: ease(u), lean: 0, arm: 0.6, arm2: 0.75 }));
      if (!quick) craft(0.8, () => ({ dx: 0, dy: HOVER, k: 1, lean: 0, arm: 0.6, arm2: 0.75 }));
      craft(1.6, (u) => ({ dx: flyDist * u * u, dy: HOVER, k: 1, lean: -0.15 * ease(u / 0.3), arm: lerp(0.6, -0.5, ease(u / 0.3)), arm2: lerp(0.75, -0.35, ease(u / 0.3)) }));
    }

    const pushes = [];
    const { dur } = PUSH_STYLE[pushStyle] || PUSH_STYLE.arms;
    const dist = (PUSH_STYLE[pushStyle] || PUSH_STYLE.arms).dist * V("push", "dist");
    for (let i = 0; i < PUSH_REPS; i++) pushes.push([dur, push, slide(0, dist)], [dur, push, slide(dist, 0)]);

    return [
      walkIn(push, behind, ground(P, hp)),
      [0.5, push, bend], [0.3, push, cp.touching], ...pushes, [0.5, push, straighten], [1.0, push, done],
      walkIn(toss, FIG_X, groundAt(T, ht, TOSS_X)),
      [0.5, toss, pt.bendDown], [0.3, toss, ct.touching], [0.8, toss, pt.lift],
      [0.5, toss, hold], [0.4, toss, windup], [0.25, toss, throwFn], [flight_t, toss, flight], [0.6, toss, rest],
      ...jumpSegs,
      walkIn(peel, bx, ground(L, hl)),
      [0.5, peel, bendDown], [0.3, peel, cl.touching], [0.8, peel, lift], [0.3, peel, () => held_({ obj_xy: outerCW })],
      [0.5, peel, reachPeel], [2.2, peel, peeling], [0.8, peel, dropPeel], [1.2, peel, peeled],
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
    const skel = skeleton(s.fig_x, s.foot_y, s.crouch, s.arm, s.lean, s.feet, s.arm2, s.len2 ?? ARM);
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
   * objs: one object per action, {toss, jump, push, peel} (see makeObjectSet).
   * opts.push: push style, "arms" (default) or "glide" (see buildTimeline).
   * opts.floors: {toss, jump, push, peel, end} floor CSS colours.
   * opts.vary: per-action variation factors (see buildTimeline); default is no variation.
   * opts.jump: which jump & squash variation to show (JUMP_VARIATIONS); default "typical".
   * opts.end: which version of the end result to show (END_VERSIONS); default "short".
   */
  function play(canvas, style, objs, opts = {}) {
    const ctx = setupCanvas(canvas);
    const timeline = buildTimeline(objs, opts.push, opts.vary, opts.jump, opts.end);
    const total = totalDuration(timeline);
    let frames = 0, t0 = null;
    return new Promise((resolve) => {
      function tick(now) {
        if (t0 === null) t0 = now;
        const t = (now - t0) / 1000;
        const [label, s] = stateAt(timeline, Math.min(t, total));
        const f = opts.floors && opts.floors[SCENE_OF_LABEL[label]];
        drawFrame(ctx, style, s, f || GROUND);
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
   * n trials of {style, objs, floors, vary, jump}. Aliens, colours, variation and jump variation each have their
   * own random stream. Colours: each object gets a different colour family (COLOR_FAMILIES) within a trial,
   * stored as obj.color_family; hue, saturation and lightness uniform within that family's OBJECT_HSL ranges
   * (floors: FLOOR_HSL). style is a copy of the alien style with its robe / robe_back recoloured in a family no
   * object in the trial uses (style.robe_family). No exact colour is used twice in the whole set of trials. vary: {action: {param: factor}}, each
   * factor uniform in [1 - VARY, 1 + VARY]; objs are already scaled by vary[action].size.
   * jump: the jump & squash variation, drawn independently per trial with chances opts.jumpProbs
   * ({typical, slight, alternative, inconsistent} relative weights; default JUMP_VARIATION_PROBS), or opts.jump
   * for every trial.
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
    // a different colour family for each object and the robe: partial Fisher-Yates shuffle of COLOR_FAMILIES
    const pickFamilies = () => {
      const fams = COLOR_FAMILIES.slice();
      for (let j = 0; j <= ACTIONS.length; j++) {
        const k = j + Math.floor(colorRng() * (fams.length - j));
        [fams[j], fams[k]] = [fams[k], fams[j]];
      }
      return { families: Object.fromEntries(ACTIONS.map((a, j) => [a, fams[j]])), robeFamily: fams[ACTIONS.length] };
    };
    const out = [];
    for (let i = 0; i < n; i++) {
      const base = alienName ? ALIENS_BY_NAME[alienName] : choice(ALIENS);
      const { families, robeFamily } = pickFamilies();
      const style = { ...base, ...newRobe(OBJECT_HSL[robeFamily]), robe_family: robeFamily };
      const colors = Object.fromEntries(ACTIONS.map((a) => [a, newColor(OBJECT_HSL[families[a]])]));
      const floors = Object.fromEntries(SCENES.map((sc) => [sc, newColor(FLOOR_HSL)]));
      const vary = Object.fromEntries(ACTIONS.map((a) => [
        a, Object.fromEntries(VARY_PARAMS[a].map((k) => [k, 1 - VARY + 2 * VARY * varyRng()])),
      ]));
      const sizes = Object.fromEntries(ACTIONS.map((a) => [a, vary[a].size]));
      const jump = pickJump(); // drawn even when opts.jump is set, so the other trials' draws don't change
      const objs = makeObjectSet(colors, sizes);
      for (const a of ACTIONS) objs[a].color_family = families[a];
      out.push({ style, objs, floors, vary, jump: opts.jump || jump });
    }
    return out;
  }

  global.AlienAnim = {
    ALIENS, ALIENS_BY_NAME, OBJECT_SHAPES, OBJECT_HSL, COLOR_FAMILIES, FLOOR_HSL, VARY, VARY_PARAMS, ACTION_SHAPES, ACTIONS, SCENES, SCENE_LABELS,
    JUMP_VARIATIONS, JUMP_VARIATION_PROBS, END_VERSIONS,
    makeObject, makeObjectSet, randomTrials, play, buildTimeline, stateAt, totalDuration, sceneShapes, skeleton,
    setupCanvas, drawFrame,
  };
})(typeof window !== "undefined" ? window : this);
