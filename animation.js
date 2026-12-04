/*
 * The alien vector puppet pushes, tosses, squashes and peels one object -- the same square, in a random
 * colour, throughout. The alien is on screen from the start and stays there: each action starts where the
 * previous one left the alien and the square. The floor is one colour throughout.
 *
 * CURRENT ORDER OF ACTIONS (keep this list in sync with the list returned by buildTimeline):
 *   1. Push            - standing behind the square, puts both hands on its side, pushes it back and forth (2x)
 *                                                                [varies: push distance]
 *   2. Toss            - picks the square up where it is, winds up and throws it from there; it lands on the
 *                        ground to the right              [varies: throw height, throw distance]
 *   3. Squash          - one of four variations per trial (chances: SQUASH_VARIATION_PROBS, or
 *                        CONFIG.SQUASH_VARIATION_PROBS in experiment.js); each leaves it equally flat:
 *        typical      - jumps onto the square from where it threw it, squashes it flat and hops down behind it
 *        slight       - takes a few steps closer, hops onto it, squashes it flat and hops down
 *        alternative  - steps up in front of it, grabs it by each end (far hand on the left end, near hand
 *                       on the right end), lifts it, pulls the ends apart so it gets wider and flatter, then
 *                       lowers it and lets go (it drops back onto the ground)
 *        inconsistent - steps up to it, puts both hands on its side and tips it 90 degrees over towards the viewer
 *                                                     [varies: squash amount; and each variation's own movement
 *                                                      (squash.motion): jump height / hop height / how far it is
 *                                                      stretched / how fast it tips over]
 *   4. Peel            - steps up to the squashed square, puts both hands on its side, lifts it, peels the
 *                        whole skin (front face included) off from left to right, and drops the skin on the
 *                        ground                                  [varies: skin thickness, peel speed]
 *   The square's size also varies (once per trial, the same in every scene).
 *   Each varied value is drawn per trial, independently of the others, uniform within +/-40% of the current
 *   value (VARY); the stage fits every combination, so nothing goes off screen (a draw that did would be redrawn,
 *   as a safeguard). Test version only: 12
 *   sequences -- for each squash variation in turn (typical, slight, alternative, inconsistent): every varied value
 *   at -40% (smallest), then at the midpoint, then at +40% (largest; all at the full +40%, nothing lowered) -- see
 *   VARY_LEVELS.
 *   The square is a random shade of a random colour family (red, orange, yellow, green, blue, purple); the
 *   alien's robe is a random shade of a second family (never the same family in a trial); no exact shade ever
 *   repeats in the experiment (object or robe). The floor is white.
 *   Each trial has its own background scene behind the stage (BACKGROUNDS, e.g. blue trees, spaceships, green moon
 *   system, purple mountains; 24 of them, none repeated while any are left), drawn faintly above the floor line.
 * Then, not an action:
 *   End result         - places the peeled square it is holding across the front of its neck with its near
 *                        (left) hand, moves that hand forward to the square's front end and pushes it back round
 *                        the neck, so the back part wraps behind the neck and the front covers the full width of
 *                        the collar (the square stays a flat band, stretched a little if too short to reach round;
 *                        it is drawn over the arms, only the near hand on top; the far arm stays down); the
 *                        tentacle on top of its head grows; then a
 *                        little cheer (both arms raised forward, two small hops).   [varies: how much the tentacle grows]
 *                        After the "inconsistent" squash variation instead: the tentacle droops (goes limp and flops
 *                        over the back of its head) and it looks sad (head bowed, frown, sad brows); no cheer.
 *                                                                [varies: how far the tentacle droops]
 *
 * Every frame is a list of filled outlines sorted by z-order, drawn on a <canvas>.
 *
 * Public API (window.AlienAnim):
 *   BACKGROUND_NAMES (the background scenes), ALIENS, RECALL_ALIENS, TENTACLE_SHAPES, FACE_VARY, OBJECT_SHAPES, OBJECT_HSL, COLOR_FAMILIES, VARY, VARY_PARAMS, ACTIONS, SCENES, SCENE_LABELS,
 *   SQUASH_VARIATIONS, SQUASH_VARIATION_PROBS, VARY_LEVELS
 *   makeObject(shape, color)            -> one object
 *   randomTrials(n, seed, alienName, opts) -> [{style, obj, floor, background, vary, squash, level}, ...]; floor =
 *                                          floor colour (white), background = background name, vary = {object|action: {param:
 *                                          factor}}, squash = squash variation, level = "min"/"mid"/"max" for the test
 *                                          sequences from opts.levels, else ""; the array's extraAliens property
 *                                          holds opts.extraAliens more alien styles; opts = {extraAliens, squashProbs, squashExact,
 *                                          squash, squashEach, levels, backgrounds}
 *   play(canvas, style, obj, opts)      -> Promise resolving to {duration_s, frames, max_frame_gap_ms} when the animation ends;
 *                                          opts = {push, floor, background, vary, squash, scenes}; scenes (optional, e.g.
 *                                          ["squash"]) plays only those scenes (used for the memory test clips)
 *   drawAlien(canvas, style, floor, background) -> draws a still of the alien on its own (no object), standing on
 *                                          the floor, in front of the background (optional)
 *   drawSquashResult(canvas, style, obj, opts) -> a still of the end result of the squash (opts = {floor, background, vary,
 *                                          squash}): the squashed square with the alien standing beside it, i.e.
 *                                          the moment the alien has stepped up to it for the peel (after the
 *                                          "alternative" variation it steps back out from in front of the square,
 *                                          so it doesn't hide it); not used by the study at the moment
 *   mulberry32(seed), hslHex(h, s, l)   -> seeded random numbers / colour helper (used by experiment.js)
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
  const ACTIONS = ["push", "toss", "squash", "peel"];

  // the scenes: the four actions, then the end result
  const SCENE_LABELS = { push: "1. Push", toss: "2. Toss", squash: "3. Squash", peel: "4. Peel", end: "End result" };
  const SCENES = Object.keys(SCENE_LABELS);

  // Colours are drawn at random (see randomTrials): hue, saturation and lightness each uniform in these ranges.
  // The object gets a random colour family (primary + secondary colours), and any shade within that family's
  // ranges. Lightness is set per family so each still reads as its
  // colour (e.g. dark yellow would look olive). The floor is white (GROUND).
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
  // Per-trial face size: the head's width (style.face_w) and length (style.face_h) are each scaled by a factor
  // uniform in [1 - FACE_VARY, 1 + FACE_VARY].
  const FACE_VARY = 0.1;

  // Per-trial variation: every factor is uniform in [1 - VARY, 1 + VARY], so the current look is the midpoint.
  // object.size scales the square (in every scene); the per-action ones are listed in buildTimeline.
  const VARY = 0.4;
  const VARY_PARAMS = {
    object: ["size"], push: ["dist"], toss: ["height", "dist"], squash: ["motion", "amount"], peel: ["skin", "speed"],
    end: ["antenna"],
  };
  const fixedVary = (f) => Object.fromEntries(Object.entries(VARY_PARAMS).map(([a, ks]) => [a, Object.fromEntries(ks.map((k) => [k, f]))]));
  const NO_VARY = fixedVary(1);
  // Test sequences with every factor set to the same level (see randomTrials opts.levels): the smallest variation,
  // the midpoint (the current look) and the largest variation.
  const VARY_LEVELS = { min: 1 - VARY, mid: 1, max: 1 + VARY };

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
  const PUSH_X = 0.95; // where the square stands for the push (the alien picks it up and throws it from there)
  const LAND_X0 = 1.9; // where the toss throws it to, by default
  const PUSH_REPS = 2;
  const SKIN = 0.04; // thickness of the peeled skin
  // The squash scene comes in four variations; one is drawn per trial (see randomTrials). Each leaves
  // the square the same (squashed) height:
  //   typical      - jumps onto the square from a distance and squashes it flat
  //   slight       - takes a few steps closer, hops onto the square and squashes it flat
  //   alternative  - grabs the square by each end, lifts it and pulls the ends apart so it gets wider and flatter
  //   inconsistent - steps up to the square, grabs its side and tips it over towards the viewer
  const SQUASH_VARIATIONS = ["typical", "slight", "alternative", "inconsistent"];
  // Default chance of each variation (relative weights; they don't have to add up to 1).
  // experiment.js passes its own CONFIG.SQUASH_VARIATION_PROBS, which is the one to edit for the study.
  const SQUASH_VARIATION_PROBS = { typical: 0.25, slight: 0.25, alternative: 0.25, inconsistent: 0.25 };
  const STRETCH_WIDEN = 0.5; // alternative: the square gets wider by this times the height it loses
  const TIP_PERSPECTIVE = 0.4; // inconsistent: how much narrower the far edge of the tipping top face looks
  // push: how far the object moves each way, and how long each one-way push takes (s)
  const PUSH = { dist: 0.35, dur: 0.7 };
  const GRAVITY = 9.8;
  const INK = "#1a1a1a";
  const GROUND = "#ffffff";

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
        flare: 0.33, length: 0.72, tentacle: "curl" },
      o
    );
  }

  // robe shapes for the extra combos below: how far the hem spreads (flare) and where it falls (length)
  const ROBE_SHAPES = {
    short: { flare: 0.3, length: 0.62 },
    standard: { flare: 0.33, length: 0.72 },
    wide: { flare: 0.4, length: 0.72 },
    long: { flare: 0.3, length: 0.82 },
  };

  const BASE_ALIENS = [
    robeStyle("classic", "#efe7d2", "#d9cfb5", "#3f5f7a", "#c9962b", { tentacle: "curl" }),
    robeStyle("crimson", "#b8433a", "#963630", "#d9a84a", "#2f8a5f", { collar: "pointed", tentacle: "fork" }),
    robeStyle("forest", "#6f9a63", "#57804e", "#6b4a2b", "#e0a030", { flare: 0.4, tentacle: "curly" }),
    robeStyle("midnight", "#34406b", "#27305a", "#c8ccd6", "#e6c35a", { flare: 0.28, length: 0.8, tentacle: "wavy" }),
    robeStyle("lavender", "#bba6d8", "#9d89bc", "#5b3f7a", "#e07aa0", { collar: "pointed", flare: 0.38, tentacle: "bobble" }),
    robeStyle("sunset", "#e58f45", "#c7773a", "#2f7f7f", "#f4ead0", { tentacle: "zigzag" }),
    robeStyle("monk", "#8a6a48", "#6f5438", "#d8c49a", "#a8c0d0", { length: 0.82, flare: 0.36, tentacle: "swirl" }),
    robeStyle("mint", "#bfe3d0", "#a0c9b4", "#c0504d", "#3f5f7a", { collar: "pointed", flare: 0.3, length: 0.62, tentacle: "loop" }),
  ];
  const ROBE_BASES = Object.fromEntries(BASE_ALIENS.map((a) => [a.name, a]));
  // a base style's trim colour with another collar, robe shape and tentacle
  const combo = ([base, collar, shape, tentacle]) => {
    const b = ROBE_BASES[base];
    const name = `${base}-${collar === b.collar ? "" : collar + "-"}${shape}`;
    return robeStyle(name, b.robe, b.robe_back, b.trim, b.accent, { collar, ...ROBE_SHAPES[shape], tentacle });
  };
  const ALIENS = [
    ...BASE_ALIENS,
    // More combos: each style's trim colour on two other robe shapes (collar x short / standard / wide / long),
    // so the three styles sharing a trim colour all have different robe shapes and different tentacles
    // (TENTACLE_SHAPES). Robe colours are random per trial.
    ...[
      ["classic", "pointed", "long", "zigzag"], ["classic", "pointed", "short", "spring"],
      ["crimson", "round", "long", "swirl"], ["crimson", "round", "short", "curly"],
      ["forest", "pointed", "standard", "bobble"], ["forest", "pointed", "short", "loop"],
      ["midnight", "pointed", "wide", "fork"], ["midnight", "round", "short", "spring"],
      ["lavender", "round", "standard", "swirl"], ["lavender", "round", "long", "loop"],
      ["sunset", "pointed", "wide", "wavy"], ["sunset", "pointed", "long", "fork"],
      ["monk", "pointed", "wide", "spring"], ["monk", "round", "short", "curl"],
      ["mint", "round", "wide", "zigzag"], ["mint", "round", "long", "bobble"],
    ].map(combo),
  ];
  // Aliens for the free recall tests only (never in a video; see randomTrials opts.extraAliens): new combinations
  // of the same features (trim colour, collar, robe shape, tentacle). Each shares at most 2 of these 4 features with
  // any video alien (video aliens share up to 3 with each other) and at most 1 with the other recall aliens.
  const RECALL_ALIENS = [
    ["midnight", "pointed", "standard", "curly"],
    ["classic", "round", "wide", "fork"],
    ["crimson", "pointed", "long", "curl"],
  ].map(combo);
  const ALIENS_BY_NAME = Object.fromEntries([...ALIENS, ...RECALL_ALIENS].map((a) => [a.name, a]));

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

  /**
   * Outline of a stroke along `pts` whose width tapers from w0 to w1 (central-difference tangents).
   * roundEnd: close the w1 end with a semicircle (bulging past the last point) instead of a flat cut.
   */
  function ribbon(pts, w0, w1, roundEnd = false) {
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
    const cap = [];
    if (roundEnd) {
      // semicircle from the left edge round the tip to the right edge
      const t = sub(pts[n - 1], pts[n - 2]), dir = mul(t, 1 / norm(t)), nv = [-dir[1], dir[0]], r = w1 / 2;
      for (const a of linspace(0, PI, 12).slice(1, -1)) {
        cap.push(add(pts[n - 1], add(mul(nv, r * Math.cos(a)), mul(dir, r * Math.sin(a)))));
      }
    }
    return [...left, ...cap, ...right.reverse()];
  }

  const HEAD_W = 0.21, HEAD_H = 0.28;
  const HEAD_XY = linspace(0, 2 * PI, 60, false).map((t) => {
    const hy = -HEAD_H * Math.cos(t);
    return [HEAD_W * Math.sin(t) * (1 - 0.3 * ((hy / HEAD_H + 1) / 2) ** 2), hy];
  });
  // Tentacle shapes (style.tentacle): the centreline from the top of the head up, {pts, w0, w1, ...}. The ribbon
  // tapers from width w0 to w1. Optional:
  //   knob      radius of a ball on the tip
  //   stalkLen  the stalk is the first stalkLen of the tentacle (along it): growing stretches only the stalk and
  //             drooping bends only the stalk; the rest (a coil, a fork's tines) rides on top unchanged. Without
  //             it, growing stretches the tentacle up to height `stalk` (default ANTENNA_STALK) and drooping bends
  //             the whole length.
  //   limp      how it droops: "unroll" (the curl straightens out as it flops over) or "bend" (it flops over
  //             keeping its own shape, its wiggles shrunk to the fraction `keep` when limp)
  //   turnScale drooping turns it over by only this fraction of the usual amount (so a short stalk doesn't
  //             tip a big coil or fork right down behind the head, out of sight)
  //   branch    a second tine, {fork, pts}: drawn from the main tentacle's point nearest `fork`, turning with it
  const ANT_BASE = HEAD_H - 0.06;
  const ANTENNA_STALK = 0.26;
  const antAt = (pts) => pts.map(([x, y]) => [x, ANT_BASE + y]);
  // straight segments through the corners, n points each (keeps the corners sharp)
  const polyline = (corners, n = 5) => corners.slice(1).flatMap((q, i) =>
    linspace(0, 1, n, false).map((u) => add(corners[i], mul(sub(q, corners[i]), u)))).concat([corners[corners.length - 1]]);
  // a straight stalk up to height h (n points, not including its top)
  const stalkTo = (h, n = 6) => linspace(0, h, n, false).map((y) => [0, y]);
  const CURLY_STALK = 0.13, CURLY_TURNS = 1.3;
  const SWIRL_STALK = 0.09, SWIRL_R = 0.15, SWIRL_TURNS = 1.8;
  const SPRING_STALK = 0.05, SPRING_TURNS = 2.5;
  const TENTACLES = {
    // the original: a stalk with a hook at the top
    curl: { pts: smooth(antAt([[0, 0], [-0.025, 0.14], [-0.005, 0.26], [0.06, 0.32], [0.125, 0.305], [0.145, 0.25], [0.115, 0.215]])), w0: 0.09, w1: 0.045, limp: "unroll" },
    // a sharp zig-zag
    zigzag: { pts: antAt(polyline([[0, 0], [0, 0.05], [0.08, 0.13], [-0.05, 0.22], [0.075, 0.31], [0.01, 0.37]], 7)), w0: 0.075, w1: 0.045, limp: "bend", keep: 0.5 },
    // a straight stalk ending in a small spiral coil, winding inwards clockwise
    curly: {
      pts: antAt([
        ...stalkTo(CURLY_STALK),
        ...linspace(0, 1, 44).map((u) => {
          const th = PI - u * CURLY_TURNS * 2 * PI, r = 0.085 - 0.05 * u;
          return [0.085 + r * Math.cos(th), CURLY_STALK + r * Math.sin(th)];
        }),
      ]),
      stalkLen: CURLY_STALK, w0: 0.075, w1: 0.035, limp: "bend",
    },
    // a smooth wave, swinging wider towards the tip
    wavy: { pts: antAt(linspace(0, 0.34, 30).map((y) => [0.05 * (0.3 + y / 0.34) * Math.sin((2 * PI * y) / 0.23), y])), w0: 0.08, w1: 0.045, limp: "bend", keep: 0.5 },
    // a straight stalk, leaning forward a little, with a ball on the end
    bobble: { pts: smooth(antAt([[0, 0], [0.008, 0.1], [0.025, 0.2], [0.05, 0.27]])), w0: 0.07, w1: 0.04, knob: 0.055, limp: "bend" },
    // a coiled spring: loops stacked up the tentacle, getting smaller towards the tip; growing stretches the
    // whole spring
    spring: {
      pts: smooth(antAt([
        ...stalkTo(SPRING_STALK, 4),
        ...linspace(0, 1, 110).map((u) => {
          // each turn is a flat loop (an ellipse seen from the side), the loops rising 0.26 in all
          const th = u * SPRING_TURNS * 2 * PI, r = 0.09 - 0.035 * u;
          return [r * Math.sin(th), SPRING_STALK + 0.26 * u + 0.04 * (1 - Math.cos(th))];
        }),
      ]), 1),
      stalk: Infinity, w0: 0.045, w1: 0.03, limp: "bend", turnScale: 0.6,
    },
    // a stalk that forks into two tines: the front one curves up and hooks back, the back one leans away
    fork: {
      pts: smooth(antAt([[0, 0], [0, 0.07], [0.005, 0.13], [0.045, 0.2], [0.085, 0.25], [0.1, 0.3], [0.08, 0.33]])),
      branch: { fork: [0.005, 0.13], pts: smooth(antAt([[0.005, 0.13], [-0.035, 0.2], [-0.065, 0.26], [-0.06, 0.3]])) },
      stalkLen: 0.13, w0: 0.08, w1: 0.04, limp: "bend", turnScale: 0.55,
    },
    // a stalk that ties one loop, then rises to a hooked tip
    loop: {
      pts: smooth(antAt([[0, 0], [0, 0.09], [0.07, 0.18], [0.03, 0.28], [-0.07, 0.27], [-0.09, 0.17], [-0.02, 0.12],
        [0.08, 0.16], [0.13, 0.25], [0.12, 0.33], [0.075, 0.36]])),
      stalkLen: 0.09, w0: 0.07, w1: 0.04, limp: "bend", keep: 0.6, turnScale: 0.6,
    },
    // a short stalk ending in a big flat spiral, about as wide as the head, winding inwards anticlockwise
    swirl: {
      pts: smooth(antAt([
        ...stalkTo(SWIRL_STALK, 5),
        ...linspace(0, 1, 90).map((u) => {
          const th = -PI / 2 + u * SWIRL_TURNS * 2 * PI, r = SWIRL_R * (1 - 0.8 * u);
          return [r * Math.cos(th), SWIRL_STALK + SWIRL_R + r * Math.sin(th)];
        }),
      ]), 1),
      stalkLen: SWIRL_STALK, w0: 0.07, w1: 0.03, limp: "bend", turnScale: 0.5,
    },
  };
  // precompute: stalk lift / bend length, and each branch as offsets in the frame of its fork point
  const frameAt = (pts, i) => {
    const t = sub(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]), ey = mul(t, 1 / norm(t));
    return [pts[i], [ey[1], -ey[0]], ey]; // origin, across, along
  };
  for (const T of Object.values(TENTACLES)) {
    if (T.stalkLen != null) {
      const c = cumlen(T.pts);
      T.lift = c.map((v) => Math.min(v, T.stalkLen));
      T.bendN = Math.max(1, c.findIndex((v) => v >= T.stalkLen));
    }
    if (T.branch) {
      const fork = [T.branch.fork[0], ANT_BASE + T.branch.fork[1]];
      let at = 0;
      T.pts.forEach((p, i) => { if (norm(sub(p, fork)) < norm(sub(T.pts[at], fork))) at = i; });
      const [o, ex, ey] = frameAt(T.pts, at);
      T.branch.at = at;
      T.branch.local = T.branch.pts.map((p) => { const d = sub(p, o); return [d[0] * ex[0] + d[1] * ex[1], d[0] * ey[0] + d[1] * ey[1]]; });
    }
  }
  const TENTACLE_SHAPES = Object.keys(TENTACLES);
  /** The branch tine of tentacle T, placed on its (grown / drooped) main centreline pts. */
  function branchPts(T, pts) {
    const [o, ex, ey] = frameAt(pts, T.branch.at);
    return T.branch.local.map(([u, v]) => add(o, add(mul(ex, u), mul(ey, v))));
  }
  /**
   * droop (0..1): how far the tentacle has gone limp. Limp, it leaves the head pointing up, then arcs over
   * backwards (evenly, its curl gone) until its tip has turned `turn` radians, hanging down behind the head.
   */
  function antennaPts(growth, droop = 0, turn = 2.8, shape = "curl") {
    const T = TENTACLES[shape];
    const pts = T.pts.map(([x, y], i) => [x, y + (growth - 1) * (T.lift ? T.lift[i] : Math.min(y - ANT_BASE, T.stalk ?? ANTENNA_STALK))]);
    if (!droop) return pts;
    turn *= T.turnScale ?? 1;
    // "unroll": blend each segment's direction (not the points, which would fold the curl through itself), so
    // the curl unrolls as the tentacle bends over. Limp, the direction turns evenly from straight up to `turn`
    // past it. "bend": each segment turns by the same amount as the unrolled one would turn from straight up,
    // so the tentacle bends over with its zig-zag / wave / coil kept (scaled by `keep`).
    const total = cumlen(pts)[T.bendN ?? pts.length - 1];
    const out = [pts[0]];
    let s = 0, prev = null;
    for (let i = 1; i < pts.length; i++) {
      const seg = sub(pts[i], pts[i - 1]), len = norm(seg);
      let a = Math.atan2(seg[1], seg[0]);
      if (prev !== null) a += 2 * PI * Math.round((prev - a) / (2 * PI)); // unwrapped along the tentacle
      prev = a;
      const limpA = PI / 2 + turn * Math.min((s + len / 2) / total, 1);
      s += len;
      const b = T.limp === "bend"
        ? PI / 2 + (a - PI / 2) * (1 - (1 - (T.keep ?? 1)) * droop) + droop * (limpA - PI / 2)
        : lerp(a, limpA, droop);
      out.push(add(out[i - 1], [len * Math.cos(b), len * Math.sin(b)]));
    }
    return out;
  }

  const COLLAR_HALF = 0.19; // half the collar's width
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
      // skel.handZ (optional): the near hand is drawn again at that z, so it shows on top of something (the
      // scarf) that covers the rest of the arm
      if (i === 0 && skel.handZ != null) part(skel.handZ, ellipse(at(0.88), 0.075, 0.075), skin);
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
      part(3.3, shift(tilt([[-COLLAR_HALF, 0.06], [COLLAR_HALF, 0.06], [0.17, 0], [0.03, -0.14], [-0.15, 0]]), S), st.trim);
    } else {
      part(3.3, shift(tilt(ellipse([0, 0.02], COLLAR_HALF, 0.075)), S), st.trim);
    }

    // head; style.face_w / face_h (per trial, see randomTrials) scale its width and length (its bottom stays on
    // the neck, the tentacle on its top). The eyes and mouth spread out with its width but keep their height
    // above the neck, so a longer / shorter face has a higher / lower forehead (and the end result's scarf
    // never covers the mouth).
    const fw = st.face_w ?? 1, fh = st.face_h ?? 1;
    const face = (pts) => pts.map(([x, y]) => [x * fw, y - HEAD_H * (fh - 1)]);
    const hcen = add(S, tilt([0.02, 0.05 + HEAD_H * fh]));
    // sad (0..1): the head bows a little, the mouth turns into a frown and sad brows appear
    const sad = skel.sad ?? 0;
    const headTilt = (v) => shift(rotate(v, -0.5 * L - 0.18 * sad), hcen);
    part(3.5, headTilt(HEAD_XY.map(([x, y]) => [x * fw, y * fh])), YELLOW);
    const tentName = st.tentacle in TENTACLES ? st.tentacle : "curl", tent = TENTACLES[tentName];
    const onTop = (pts) => shift(pts, [0, HEAD_H * (fh - 1)]); // the tentacle sits on top of the head
    const ant = antennaPts(skel.antenna ?? 1.0, skel.droop ?? 0, skel.droopTurn, tentName);
    part(3.4, headTilt(onTop(ribbon(ant, tent.w0, tent.w1, true))), YELLOW);
    if (tent.branch) {
      const wf = lerp(tent.w0, tent.w1, tent.branch.at / (ant.length - 1));
      part(3.39, headTilt(onTop(ribbon(branchPts(tent, ant), wf * 0.9, tent.w1, true))), YELLOW);
    }
    if (tent.knob) part(3.41, headTilt(onTop(ellipse(ant[ant.length - 1], tent.knob, tent.knob))), YELLOW);
    for (const [ex, ey] of face(EYES)) {
      part(3.6, headTilt(ellipse([ex, ey], EYE_R, EYE_R)), EYE);
      part(3.61, headTilt(ellipse([ex + 0.017, ey + 0.02], 0.016, 0.016, 16)), "white", false);
    }
    const [mx, my] = face([[0.035, -0.17]])[0];
    const smile = arc([mx, my], 0.05, -PI * 0.8, -PI * 0.25);
    const frown = arc([mx, my - 0.055], 0.05, PI * 0.8, PI * 0.25);
    shapes.push({ z: 3.62, pts: headTilt(sad ? lerpPts(smile, frown, sad) : smile), fill: null, stroke: INK, lw: 2, closed: false });
    if (sad > 0) {
      // brows over the upper eyes, their inner ends raised
      for (const [p, q] of [[[-0.085, 0.082], [-0.01, 0.082 + 0.03 * sad]], [[0.15, 0.082], [0.075, 0.082 + 0.03 * sad]]]) {
        const [p2, q2] = face([p, q]);
        shapes.push({ z: 3.62, pts: headTilt([p2, q2]), fill: null, stroke: INK, lw: 2, closed: false, alpha: sad });
      }
    }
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

  // z of the object while pushed, tossed or tipped over: in front of the far arm (so that arm is always behind
  // it), behind the body and the near arm
  const TOSS_Z = 3.1;

  function held(fig_x, foot_y, crouch, arm, obj, h) {
    const [x, b] = add(palmOf(skeleton(fig_x, foot_y, crouch, arm).arms[0]), holdGrip(obj.width, h));
    return { obj_x: x, obj_bottom: b, obj_h: h, obj_z: TOSS_Z };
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
  const PALM = 0.88 * ARM;
  // Whenever a hand touches the object, the palm centre is GRIP_IN inside the object's edge, so well over half
  // the palm is across the edge (it reads as touching / gripping it, not hovering next to it).
  // PALM_GAP is the palm centre's distance outside the edge it touches (negative = inside).
  const GRIP_IN = 0.025, PALM_GAP = -GRIP_IN;
  // Holding an object w wide and h tall in the near hand: its bottom-centre relative to the palm. The palm is on
  // its near (left) side, at least `inset` inside its edge, and no higher than half way up it.
  const HOLD_DX = 0.19, HOLD_DY = 0.146;
  const holdGrip = (w, h, inset = GRIP_IN) => [Math.min(HOLD_DX, w / 2 - inset), -Math.min(HOLD_DY, h / 2)];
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
   * In "1. Push" the feet stay planted; the arms (and a little body rock) push the object.
   * vary: per-action factors (1 = the current look; see VARY_PARAMS and randomTrials). Object size is already
   * in obj; the others, each drawn independently, are push.dist (how far it is pushed), toss.height (peak of the
   * throw), toss.dist (how far it is thrown), squash.motion (each squash variation's own
   * movement: how high the typical jump rises above the square, how high the slight hop clears it, how much
   * wider the alternative pulls it, how fast the inconsistent tips it over), squash.amount (how much of the square
   * is squashed away), peel.skin (skin thickness), peel.speed (how fast the skin is peeled off) and end.antenna
   * (how much the tentacle grows).
   * squashVariation: which version of "3. Squash" to show, one of SQUASH_VARIATIONS (default "typical").
   */
  function buildTimeline(obj, vary = NO_VARY, squashVariation = "typical") {
    if (!SQUASH_VARIATIONS.includes(squashVariation)) throw new Error(`unknown squash variation "${squashVariation}"`);
    const V = (a, k) => vary?.[a]?.[k] ?? 1;
    // where the tossed square lands (and stays for the squash, peel and end result): toss.dist scales
    // how far it is thrown, from where it leaves the hand, independently of how high (toss.height)
    // the alien throws from where it stands for the push (behind the square), so it needs no step back
    const FIG_X = PUSH_X - pushPose(obj, obj.height)[1];
    const throwFrom = held(FIG_X, 0, 0, 2.4, obj, obj.height).obj_x;
    const LAND_X = throwFrom + (LAND_X0 - throwFrom) * V("toss", "dist");
    const Q = obj;                    // the square (pushed, tossed, squashed, peeled, worn)
    const hq = Q.height;
    const hs = Q.height * (1 - SQUASH_AMOUNT * V("squash", "amount")); // squashed square (all squash variations)
    // how much wider the "alternative" variation pulls it: squash.motion scales it
    const stretchGrow = STRETCH_WIDEN * (Q.height - hs) * V("squash", "motion");
    const { toss, push, peel } = SCENE_LABELS, sq = SCENE_LABELS.squash;
    const pose = (fig_x, foot_y, crouch, arm, lean = 0, o = {}) => ({ fig_x, foot_y, crouch, arm, lean, ...o });
    const ground = (o, oh) => ({ obj: o, obj_x: LAND_X, obj_bottom: 0, obj_h: oh });

    const groundAt = (o, oh, x, z = undefined) => ({ obj: o, obj_x: x, obj_bottom: 0, obj_h: oh, obj_z: z });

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

    // --- contact with an object's near side (used by toss, push and peel); the object stands at ox, drawn at z
    const C = PUSH_CROUCH, A = PUSH_ARM;
    const farReach = (root, target) => {
      const v = sub(target, root);
      return { arm2: Math.atan2(v[0], -v[1]), len2: norm(v) / (PALM / ARM) }; // longer than usual only if out of reach
    };
    const contact = (o, oh, ox = LAND_X, z = undefined) => {
      const [lean, offset] = pushPose(o, oh);
      const behind = ox - offset;
      // palm targets on the object's near side (both hands), and the far arm that reaches them
      const nearT = add([ox, 0], sideContact(o, oh, PUSH_NEAR_Y));
      const farT = add([ox, 0], sideContact(o, oh, PUSH_FAR_Y));
      const farStart = farReach(skeleton(behind, 0, C, A, lean).arms[0][0], farT);
      // blend the far arm from its default (near arm + 0.15) to touching the object
      const farBlend = (a, e) => ({ arm2: lerp(a + 0.15, farStart.arm2, e), len2: lerp(ARM, farStart.len2, e) });
      const touching = () => pose(behind, 0, C, A, lean, { ...groundAt(o, oh, ox, z), ...farStart });
      return { o, oh, ox, z, lean, behind, nearT, farT, farStart, farBlend, touching };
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

    // --- bend down to an object, put both hands on its side and lift it into the near hand (z: object's z;
    // inset: how far inside the object's near edge the palm holds it). farOn (optional, a function returning
    // the far palm's target relative to the object's bottom-centre once held): the far hand stays on the
    // object while it is lifted, sliding from its side to that point, so the far arm moves with the object
    // like the near arm; without it the far hand lets go and that arm goes back down.
    const pickUp = (cl, z, inset = GRIP_IN, farOn = null) => {
      const { o, oh, ox, behind: bx } = cl;
      const heldAt = (c, a, ln = 0) => add(palmOf(skeleton(bx, 0, c, a, ln).arms[0]), holdGrip(o.width, oh, inset));
      const bendDown = (u) => {
        const e = ease(u), a = lerp(0.15, A, e);
        return pose(bx, 0, lerp(0, C, e), a, lerp(0, cl.lean, e), { ...groundAt(o, oh, ox, cl.z), ...cl.farBlend(a, e) });
      };
      // the object moves with the near palm; its grip slides from the side to the usual held position
      const gripStart = sub([ox, 0], cl.nearT);
      const nearPalm = (c, a, ln) => palmOf(skeleton(bx, 0, c, a, ln).arms[0]);
      const gripEnd = sub(heldAt(0, 1.3), nearPalm(0, 1.3, 0));
      const farFrom = sub(cl.farT, [ox, 0]);
      const lift = (u) => {
        const e = ease(u), g = ease(clip((u - 0.25) / 0.75, 0, 1));
        const c = lerp(C, 0, e), a = lerp(A, 1.3, e), ln = lerp(cl.lean, 0, e);
        const [x, b] = add(nearPalm(c, a, ln), lerpP(gripStart, gripEnd, g));
        const far = farOn
          ? farReach(skeleton(bx, 0, c, a, ln).arms[1][0], add([x, b], lerpP(farFrom, farOn(), g)))
          : cl.farBlend(a, 1 - e);
        return pose(bx, 0, c, a, ln, { obj: o, obj_x: x, obj_bottom: b, obj_h: oh, obj_z: z, ...far });
      };
      return { heldAt, bendDown, lift };
    };

    // --- toss: pick the square up where the push left it (the alien is already there, at FIG_X) and throw it
    const ct = contact(Q, hq, PUSH_X, TOSS_Z);
    const pt = pickUp(ct, TOSS_Z);
    const heldT = (c, a) => ({ obj: Q, ...held(FIG_X, 0, c, a, Q, hq) });
    const hold = () => pose(FIG_X, 0, 0, 1.3, 0, heldT(0, 1.3));
    const windup = (u) => {
      const c = lerp(0, 0.45, ease(u)), a = lerp(1.3, 0.8, ease(u));
      return pose(FIG_X, 0, c, a, 0, heldT(c, a));
    };
    const throwFn = (u) => {
      const c = lerp(0.45, 0, ease(u)), a = lerp(0.8, 2.4, ease(u));
      return pose(FIG_X, 0, c, a, 0, heldT(c, a));
    };
    const release = held(FIG_X, 0, 0, 2.4, Q, hq);
    const flight_t = arcDuration([release.obj_x, release.obj_bottom], [LAND_X, 0], 1.0, V("toss", "height"));
    const flight = (u) => {
      const [x, b] = ballistic([release.obj_x, release.obj_bottom], [LAND_X, 0], flight_t, u * flight_t);
      return pose(FIG_X, 0, 0, lerp(2.4, 0.15, ease(u / 0.5)), 0, { obj: Q, obj_x: x, obj_bottom: b, obj_h: hq, obj_z: TOSS_Z });
    };
    const rest = () => pose(FIG_X, 0, 0, 0.15, 0, ground(Q, hq));

    // --- squash
    // typical: squash.motion scales how high the jump rises above the square's top (so it always clears it)
    const baseVy = (hq + 0.5 * GRAVITY * 0.8 ** 2) / 0.8, baseRise = baseVy ** 2 / (2 * GRAVITY);
    const jump_t = arcDuration([FIG_X, 0], [LAND_X, hq], 0.8, (hq + (baseRise - hq) * V("squash", "motion")) / baseRise);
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
    const cp = contact(Q, hq, PUSH_X, TOSS_Z);
    const behind = cp.behind, lean = cp.lean;
    // the same spot relative to the square once it has been thrown to LAND_X
    const landBehind = behind + (LAND_X - PUSH_X);
    const hop_t = 0.6;
    // hop down off the squashed square, landing behind it
    const hopDown = (u) => {
      const [x, y] = ballistic([LAND_X, hs], [landBehind, 0], hop_t, u * hop_t);
      return pose(x, y, 0.15 + 0.25 * Math.sin(PI * u), lerp(0.2, 0.15, ease(u)), 0, ground(Q, hs));
    };
    const atPush = groundAt(Q, hq, PUSH_X, TOSS_Z);
    const bend = bendTo(cp, atPush);
    const pushed = (dd) => groundAt(Q, hq, PUSH_X + dd, TOSS_Z);
    const plantedFeet = [[behind - 0.1, 0], [behind + 0.1, 0]];
    // feet planted, hips rock forward a little, torso lean + arm angle solved so the palms stay on the object's side
    const reachPose = (dd) => sidePose(Q, hq, PUSH_X + dd, behind + 0.4 * dd, plantedFeet, pushed(dd), [0, 1.5]);
    const slide = (d0, d1) => (u) => reachPose(lerp(d0, d1, ease(u)));
    const straighten = (u) => {
      const e = ease(u), a = lerp(A, 0.15, e);
      return pose(behind, 0, lerp(C, 0, e), a, lerp(lean, 0, e), { ...atPush, ...cp.farBlend(a, 1 - e) });
    };
    const done = () => pose(behind, 0, 0, 0.15, 0, atPush);

    // ======================================================================
    // "3. Squash": the four variations (SQUASH_VARIATIONS); each leaves the square hs tall
    // ======================================================================
    const startQ = ground(Q, hq);
    // typical & slight: once on top, squash it, then hop down behind it
    const squashSegs = [
      [0.3, sq, squash], [0.5, sq, recover], [0.8, sq, stand],
      [hop_t, sq, hopDown], [0.4, sq, () => pose(landBehind, 0, 0, 0.15, 0, ground(Q, hs))],
    ];

    // slight: stop where the typical jump starts, take a few steps closer, then a small hop up onto the square.
    // The hop springs up (drifting forward a little) until the feet are above the square's top, then moves
    // forward over it and lands in the middle, so the feet always clear its near corner.
    const HOP_GAP = 0.5; // gap between the hips and the square's near side when hopping
    const HOP_X = LAND_X - Q.width / 2 - HOP_GAP, HOP_DRIFT = HOP_GAP - 0.32;
    const hopRise = hq + 0.3 * V("squash", "motion"); // squash.motion scales how high the hop clears the square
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

    // inconsistent: walk up to the square's side and put both hands on it (as for the push; the square is drawn
    // in front of the far arm throughout, as in the push)
    const startQt = { ...startQ, obj_z: TOSS_Z }, endQt = { ...ground(Q, hs), obj_z: TOSS_Z };
    const cq = contact(Q, hq, LAND_X, TOSS_Z);
    const qx = cq.behind;
    const bendQ = bendTo(cq, startQt);
    // then let go and stand up straight
    const letGo = (from, to, scene) => (u) => blendPose(from, to, ease(u), scene);

    // alternative: step up in front of the middle of the square, crouch and grab it by each end (the far hand
    // on the left end, the near hand on the right end), stand up lifting it, then pull the ends apart
    // so it gets wider and flatter; lower it a little and let go, and it drops back onto the ground where it
    // was. Throughout, the square is drawn behind the whole alien (both arms in front of it).
    const BOX_BEHIND_Z = 2;
    const startQf = { ...startQ, obj_z: BOX_BEHIND_Z };
    const GRIP = 0.75;                                      // grip height on each end, as a fraction of its height
    const SHOULDER_UP = TORSO - ARM_DROP;                   // arm roots above the hips (standing straight)
    const hipY = (c) => (THIGH + SHIN) * (1 - 0.5 * c);
    const plantedMid = [[LAND_X - 0.1, 0], [LAND_X + 0.1, 0]];
    // the square w wide and oh tall, its bottom-centre at (LAND_X, b)
    const boxAt = (w, oh, b) => ({ obj: Q, obj_z: BOX_BEHIND_Z, obj_xy: Q.unit_xy.map(([ux, uy]) => [LAND_X + ux * w, b + uy * oh]) });
    // arm angle and length (longer than usual only if the square is pulled wider than the arms span) to a palm target
    const aim = (root, t) => { const v = sub(t, root); return [Math.atan2(v[0], -v[1]), norm(v) / (PALM / ARM)]; };
    // both hands on the ends of a w wide square (far hand on the left end, near hand on the right end),
    // gripping at height gy, crouching c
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
      if (yf > 1e-4) out.push(face(TOSS_Z, [[x0, 0], [x1, 0], [x1, yf], [x0, yf]], -0.45 * Math.sin(th)));
      if (yb - yf > 1e-4) out.push(face(TOSS_Z + 0.001, [[x0, yf], [x1, yf], [x1 - inset, yb], [x0 + inset, yb]], 0.35 * Math.cos(th)));
      return out;
    };
    const plantedQ = [[qx - 0.1, 0], [qx + 0.1, 0]];
    // the outline of the tipping box as drawn (its top face narrows with perspective), so the hands stay on it
    const tipOutline = (th) => {
      const yf = hq * Math.cos(th), yb = yf + hs * Math.sin(th);
      const k = (TIP_PERSPECTIVE * hs * Math.cos(th)) / 2, f = yf / yb;
      return { width: Q.width, unit_xy: [[-0.5, 0], [0.5, 0], [0.5, f], [0.5 - k, 1], [-0.5 + k, 1], [-0.5, f]] };
    };
    const tip = (u) => {
      const th = (PI / 2) * ease(u);
      return sidePose(tipOutline(th), hq * Math.cos(th) + hs * Math.sin(th), LAND_X, qx, plantedQ, { obj: null, extra: tipFaces(th) });
    };
    const tipped = sidePose(Q, hs, LAND_X, qx, plantedQ, endQt);
    const stoodTip = pose(qx, 0, 0, 0.15, 0, endQt);

    const variationSegs = {
      // all start where the toss left the alien: standing at FIG_X, the square on the ground at LAND_X
      typical: [[0.45, sq, crouchDown], [jump_t, sq, airborne], ...squashSegs],
      slight: [
        [(HOP_X - FIG_X) / WALK_SPEED, sq, stepFn(FIG_X, HOP_X, startQ)],
        [0.35, sq, hopCrouch], [hopT, sq, hopAir], ...squashSegs,
      ],
      alternative: [
        stepTo(sq, FIG_X, LAND_X, startQf), [0.6, sq, grabEnds], [0.3, sq, () => grabbed],
        [0.7, sq, liftUp], [1.6, sq, pullApart], [0.3, sq, () => pullApart(1)], [0.5, sq, lowerDown],
        [LET_GO_T, sq, letGoWide], [0.5, sq, standUpWide], [0.8, sq, () => stoodStretch],
      ],
      inconsistent: [
        stepTo(sq, FIG_X, qx, startQt), [0.5, sq, bendQ], [0.3, sq, cq.touching],
        [1.6 / V("squash", "motion"), sq, tip], // squash.motion scales how fast it tips over
        [0.3, sq, () => tipped], [0.6, sq, letGo(tipped, stoodTip, endQt)],
        [1.0, sq, () => stoodTip],
      ],
    }[squashVariation];
    // where each variation leaves the alien standing
    const squashEndX = { typical: landBehind, slight: landBehind, alternative: LAND_X, inconsistent: qx }[squashVariation];

    // --- pick up the squashed square, then peel off the whole skin. It is where and as the squash left
    // it: hs tall, and wider if the "alternative" variation pulled it out (it stays centred on LAND_X).
    const slabGrow = squashVariation === "alternative" ? stretchGrow : 0;
    const Qs = slabGrow ? makeObject("square", Q.color, Q.width + slabGrow, hs) : Q;
    const PEEL_X = LAND_X;
    const cl = contact(Qs, hs, PEEL_X);
    const bx = cl.behind;
    const HELD_Z = 3.04; // behind both arms (so both hands show on top of it) and the body
    // thickness of the skin (the peeled object is this much smaller); capped so a very flat square keeps some flesh
    const LAYER = Math.min(SKIN * V("peel", "skin"), hs / 4);
    // held past the skin, so the near palm still grips the peeled square once the skin is off; the far hand
    // stays on the square as it is lifted and ends on the corner of the skin it peels from
    const { heldAt, bendDown, lift } = pickUp(cl, HELD_Z, GRIP_IN + LAYER, () => sub(peelAt(0).hand, base));
    const objStart = resampleClosed(Qs.outline(0, 0, hs));
    const HOLD_A = 1.3;
    const base = heldAt(0, HOLD_A); // bottom-centre of the object in the near hand
    const toCW = (loop) => shift([loop[0], ...loop.slice(1).reverse()], base);
    const outerCW = toCW(objStart);
    const innerCW = toCW(resampleClosed(insetCCW(Qs.outline(0, 0, hs), LAYER)));
    const flesh = lighten(Q.color, 0.45);
    const underside = darken(Q.color, 0.25);
    const shapeOf = (z, pts, fill) => ({ z, pts, fill, stroke: INK, lw: 1.5, closed: true });

    // The whole skin (front face included) comes off as one sheet. A vertical peel line sweeps across
    // the object from its near (left) edge to its far edge. Skin the line has passed is lifted off and
    // laid back towards the alien along FOLD, showing its darker underside; the far hand holds the
    // sheet by its top-left corner (the palm a little inside the corner, so it overlaps the sheet).
    const n = [1, 0];
    const dot = (p) => p[0];
    const corner = outerCW.reduce((m, p) => (p[0] < m[0] - 1e-6 || (Math.abs(p[0] - m[0]) <= 1e-6 && p[1] > m[1]) ? p : m));
    const s0 = dot(corner), s1 = Math.max(...outerCW.map(dot));
    const FOLD = [-0.85, 0.45]; // back towards the alien and up (it is also tilted out towards the viewer)
    const fold = (p, sf) => { const d = sf - dot(p); return add(add(p, mul(n, d)), mul(FOLD, d)); };
    // where the far palm holds the sheet (folding squeezes it sideways by -FOLD[0], hence the wider inset)
    const gripPt = add(corner, [GRIP_IN / -FOLD[0], -Math.min(GRIP_IN, hs / 2)]);
    const peelAt = (e) => {
      const sf = lerp(s0, s1 + 1e-6, e);
      return {
        skin: clipHalf(outerCW, n, sf),                                  // still on the object
        flap: clipHalf(outerCW, n, sf, true).map((p) => fold(p, sf)),     // peeled off, folded up
        hand: fold(gripPt, sf),
      };
    };

    const farRoot = skeleton(bx, 0, 0, HOLD_A).arms[1][0];
    const farArm = (target) => {
      const v = sub(target, farRoot);
      return { arm2: Math.atan2(v[0], -v[1]), len2: norm(v) / (PALM / ARM) }; // longer than usual only if out of reach
    };
    const FAR_REST = HOLD_A + 0.15;
    const peelStart = farArm(peelAt(0).hand);
    const held_ = (o) => pose(bx, 0, 0, HOLD_A, 0, { obj: Qs, obj_z: HELD_Z, ...o });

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
    // End result: carrying on from the peel (the alien still holds the peeled square in its near (left) hand,
    // the skin lies on the ground). It places the square straight across the front of its neck with that hand;
    // the hand moves forward to the square's front end, then pushes it back, so the square slides round the
    // neck: the part that passes the back of the neck goes behind it and bends down a little. Worn, its front
    // covers the full width of the collar. The square stays a flat band (one too short to reach round the neck
    // is stretched a little as it is pushed round); the far arm stays down at its side throughout. It is drawn
    // over both arms (only the near hand shows on top of it). The tentacle on top of its head
    // grows, and it cheers: both arms raised forward, two little hops.
    // ======================================================================
    const END = SCENE_LABELS.end;
    const SCARF_Z = 3.87;      // in front of the near arm and the head (below the eyes and mouth, which it never
                               // reaches)
    const HAND_Z = 3.9;        // the near hand, on top of the scarf
    const SCARF_BACK_Z = 3.04; // the part behind the neck: behind the body and the far arm
    // the tentacle's stalk grows to this many times its usual length (end.antenna scales how much it grows)
    const ANTENNA_GROWN = 1 + 1.2 * V("end", "antenna");
    // after the "inconsistent" variation it droops instead: limp, its tip turns over backwards by this much
    // (radians; end.antenna scales how much it droops)
    const DROOP_TURN = 3.2 * (0.7 + 0.3 * V("end", "antenna"));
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

    // Worn, the band in front runs across the full width of the collar, from just behind its back edge
    // (SPLIT_X; the rest goes behind the neck) to just past its front edge (FRONT_END), and at least MIN_BACK
    // of it goes behind the neck (a square too short for that is stretched to wornW as it is pushed round).
    const NECK_HALF = COLLAR_HALF + 0.02;
    const SPLIT_X = S[0] - NECK_HALF;
    const FRONT_END = S[0] + NECK_HALF;
    const MIN_BACK = 0.1;
    const wornW = Math.max(Lp.width, FRONT_END - SPLIT_X + MIN_BACK);
    // placed on the neck: straight across it, centred on the neck, low enough to stay below the eyes (a square
    // narrower than the collar then ends just short of FRONT_END and is stretched out to it as it is pushed round)
    const placedR = S[0] + Lp.width / 2;
    const neckAt = [placedR - Lp.width / 2, Math.min(S[1] - 0.02, S[1] + 0.1 - ih)];
    const midY = neckAt[1] + ih / 2;
    const nearEnd = [placedR + PALM_GAP, midY];
    const [nearA, nearL] = reachTo(nearEnd);
    // the square's bottom-centre: in the near hand as the peel left it, then on the neck
    const liftedAt = [base[0], base[1] + LAYER];
    const gripFrom = sub(liftedAt, palmAt(1.3, ARM)), gripTo = sub(neckAt, palmAt(nearA, nearL));

    // Pushed round the neck: the square slides back (left) until its front end is at FRONT_END. The part left
    // of SPLIT_X is drawn behind the body and turned down by up to BEND about it; the rest stays a straight
    // band in front.
    const BEND = 0.5;
    const scarfShape = (z, pts) => ({ z, pts, fill: flesh, stroke: INK, lw: 1.5, closed: true });
    // e: how far it has been pushed round (0 = as placed, 1 = worn); dy lifts it all (for the hops)
    // The part behind the neck is one band with the front: it carries straight on from under the front part
    // (BACK_OVERLAP of it hidden there), then bends down smoothly over BEND_LEN (radius >= 2x its height, so its
    // inner edge never folds) to BEND, and runs on straight.
    const BACK_OVERLAP = 0.04;
    const BEND_LEN = Math.max(0.15, ih);
    const scarf = (e, dy = 0) => {
      const r = lerp(placedR, FRONT_END, e), l = r - lerp(Lp.width, wornW, e), y0 = neckAt[1], y1 = y0 + ih;
      const extra = [pile];
      const fl = Math.max(l, SPLIT_X);
      const front = [[fl, y0], [r, y0], [r, y1], [fl, y1]];
      if (l < SPLIT_X - 1e-4) {
        // centre line, from inside the front part leftwards round the back of the neck
        const ang = BEND * e, backLen = SPLIT_X - l, N = 40;
        const center = [[SPLIT_X + BACK_OVERLAP, midY], [SPLIT_X, midY]], dirs = [0, 0];
        for (let i = 1; i <= N; i++) {
          const s0 = (backLen * (i - 1)) / N, s1 = (backLen * i) / N;
          const th = ang * Math.min((s0 + s1) / 2 / BEND_LEN, 1);
          center.push(add(center[center.length - 1], [-(s1 - s0) * Math.cos(th), -(s1 - s0) * Math.sin(th)]));
          dirs.push(ang * Math.min(s1 / BEND_LEN, 1));
        }
        const up = (th) => [-Math.sin(th), Math.cos(th)]; // the band's top side, for a band heading left at th
        const top = center.map((c, i) => add(c, mul(up(dirs[i]), ih / 2)));
        const bottom = center.map((c, i) => sub(c, mul(up(dirs[i]), ih / 2)));
        extra.push(scarfShape(SCARF_BACK_Z, shift([...top, ...bottom.reverse()], [0, dy])));
        // the front part: filled, but outlined only along its top, front end and bottom, so it runs on into the
        // back part with no seam
        extra.push({ ...scarfShape(SCARF_Z, shift(front, [0, dy])), stroke: null });
        extra.push({ z: SCARF_Z + 0.001, pts: shift([[fl, y0], [r, y0], [r, y1], [fl, y1]], [0, dy]), fill: null, stroke: INK, lw: 1.5, closed: false });
      } else {
        extra.push(scarfShape(SCARF_Z, shift(front, [0, dy])));
      }
      return { obj: null, extra };
    };

    // 1. raise the square with the near hand and place it across the front of the neck (the far arm goes down)
    // (the far arm goes down first; the square comes in front of the body only once that arm is out of the way)
    const raise = (u) => {
      const e = ease(u), a = lerp(1.3, nearA, e), len = lerp(ARM, nearL, e), f = ease(clip(3 * u, 0, 1));
      const [x, b] = add(palmAt(a, len), lerpP(gripFrom, gripTo, e));
      return pose(ex, 0, 0, a, 0, {
        len1: len, arm2: lerp(1.3 + 0.15, REST_FAR, f),
        obj: Lp, obj_x: x, obj_bottom: b, obj_h: ih, obj_z: u < 1 / 3 ? HELD_Z : SCARF_Z, extra: [pile],
      });
    };
    const nearPose = (hand, o) => { const [a, len] = reachTo(hand); return pose(ex, 0, 0, a, 0, { len1: len, arm2: REST_FAR, ...o }); };
    const placed = nearPose(nearEnd, scarf(0));
    // 2. the near hand moves forward, off the square's front end
    const FWD = 0.12;
    const handOut = add(nearEnd, [FWD, 0]);
    const handForward = (u) => nearPose(lerpP(nearEnd, handOut, ease(u)), scarf(0));
    // 3. then pushes it back round the neck: the hand closes in on the front end, then moves with it
    const pushRound = (u) => {
      const e = ease(u);
      const s = clip((e - 0.25) / 0.75, 0, 1);  // how far the square has been pushed
      const end = [lerp(placedR, FRONT_END, s) + PALM_GAP, midY];
      const hand = e < 0.25 ? lerpP(handOut, nearEnd, e / 0.25) : end;
      return nearPose(hand, scarf(s));
    };
    const worn = scarf(1);
    const pushedHand = [FRONT_END + PALM_GAP, midY];
    const standing = (o = {}) => pose(ex, 0, 0, REST_NEAR, 0, { arm2: REST_FAR, ...worn, ...o });
    const nearDown = (u) => blendPose(nearPose(pushedHand, worn), standing(), ease(u), worn);
    // 4. the tentacle grows, overshooting a little before it settles
    const backOut = (u) => 1 + 2.70158 * (u - 1) ** 3 + 1.70158 * (u - 1) ** 2;
    const grow = (u) => standing({ antenna: lerp(1, ANTENNA_GROWN, backOut(u)) });
    // 5. a little cheer: both arms raised forward, two little hops with the arms pumping, then arms down
    const grown = { antenna: ANTENNA_GROWN };
    const CHEER_NEAR = 2.0, CHEER_FAR = 2.25, HOP = 0.12; // both forward and up, low enough to clear the face
    const cheerPose = (k, dy = 0, pump = 0) =>
      pose(ex, dy, 0, lerp(REST_NEAR, CHEER_NEAR + pump, k), 0, { arm2: lerp(REST_FAR, CHEER_FAR + pump, k), ...scarf(1, dy), ...grown });
    const armsUp = (u) => cheerPose(ease(u));
    const hops = (u) => {
      const ph = (2 * u) % 1; // two hops
      return cheerPose(1, HOP * Math.sin(PI * ph), 0.2 * Math.sin(PI * ph));
    };
    const armsDown = (u) => cheerPose(1 - ease(u));
    // after the "inconsistent" variation, instead of 4. and 5.: the tentacle droops and the alien looks sad
    // (head bowed, frown, sad brows), then stays like that
    const sadPose = (k) => standing({ droop: k, droop_turn: DROOP_TURN, sad: k });
    const droop = (u) => sadPose(ease(u));
    const happyEnd = [
      [1.4, END, grow], [0.3, END, () => standing(grown)],
      [0.4, END, armsUp], [1.0, END, hops], [0.5, END, armsDown], [1.0, END, () => standing(grown)],
    ];
    const sadEnd = [[1.6, END, droop], [2.5, END, () => sadPose(1)]];
    const endSegs = [
      [0.9, END, raise], [0.3, END, () => placed], [0.5, END, handForward], [1.2, END, pushRound], [0.3, END, () => pushRound(1)],
      [0.5, END, nearDown], [0.4, END, () => standing()],
      ...(squashVariation === "inconsistent" ? sadEnd : happyEnd),
    ].map(([d, label, fn]) => [d, label, (u) => ({ ...fn(u), hand_z: HAND_Z })]); // the near hand shows over the scarf

    const pushes = [];
    const { dur } = PUSH;
    const dist = PUSH.dist * V("push", "dist");
    for (let i = 0; i < PUSH_REPS; i++) pushes.push([dur, push, slide(0, dist)], [dur, push, slide(dist, 0)]);

    return [
      // the alien starts on screen, standing behind the square
      [0.6, push, done],
      [0.5, push, bend], [0.3, push, cp.touching], ...pushes, [0.5, push, straighten], [0.6, push, done],
      [0.5, toss, pt.bendDown], [0.3, toss, ct.touching], [0.8, toss, pt.lift],
      [0.3, toss, hold], [0.4, toss, windup], [0.25, toss, throwFn], [flight_t, toss, flight], [0.6, toss, rest],
      ...variationSegs,
      // (after the "alternative" variation the alien steps back out from in front of the square)
      stepTo(peel, squashEndX, bx, groundAt(Qs, hs, PEEL_X)),
      [0.5, peel, bendDown], [0.3, peel, cl.touching], [0.8, peel, lift], [0.3, peel, () => held_({ obj_xy: outerCW, ...peelStart })],
      [2.2 / V("peel", "speed"), peel, peeling], [0.8, peel, dropPeel], [1.2, peel, peeled],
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
  // XLIM is centred so the extreme variations (every factor at -40% or +40%, any squash variation, any alien) leave
  // about the same room at the left and right edges (~0.14); the top keeps ~0.15 and the floor strip shows below.
  const XLIM = [-1.46, 3.34], YLIM = [-0.4, 4.1];
  const PX_PER_UNIT = 160;                          // 720 px tall canvas
  const W = (XLIM[1] - XLIM[0]) * PX_PER_UNIT;      // 768
  const H = (YLIM[1] - YLIM[0]) * PX_PER_UNIT;      // 720
  const PT = 100 / 72;                              // points -> px at 100 dpi

  // ===========================================================================
  // Backgrounds: every sequence gets its own scene behind the stage (see randomTrials), an extra cue for the
  // memory test besides the alien. The scenery is drawn only above the floor line (the floor stays white, so the
  // action area looks the same in every trial), in light colours, and washed with white (BG_FADE) so the alien
  // and the square stand out from it.
  // ===========================================================================
  const BG_FADE = 0.3;
  const BX0 = XLIM[0] - 0.3, BX1 = XLIM[1] + 0.3; // drawn a little past the stage edges

  /** Drawing helpers for a background, in stage units (x right, y up from the floor line). */
  function bgPainter(ctx, X, Y, k) {
    const path = (pts, closed = true) => {
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
      if (closed) ctx.closePath();
    };
    const fill = (c) => { ctx.fillStyle = c; ctx.fill(); };
    const stroke = (c, w) => { ctx.strokeStyle = c; ctx.lineWidth = w * k; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.stroke(); };
    const g = {
      sky(top, bottom) {
        const gr = ctx.createLinearGradient(0, Y(YLIM[1]), 0, Y(0));
        gr.addColorStop(0, top);
        gr.addColorStop(1, bottom);
        ctx.fillStyle = gr;
        ctx.fillRect(0, 0, W, Y(0));
      },
      poly(pts, c) { path(pts); fill(c); },
      // a skyline: the points, closed down to the floor line at both stage edges
      ground(pts, c) { g.poly([[BX0, 0], [BX0, pts[0][1]], ...pts, [BX1, pts[pts.length - 1][1]], [BX1, 0]], c); },
      // rolling hills: base + amp * sin(freq * x + phase), closed down to the floor line
      wave(base, amp, freq, phase, c) {
        const pts = [];
        for (let x = BX0; x <= BX1 + 1e-9; x += 0.05) pts.push([x, base + amp * Math.sin(freq * x + phase)]);
        g.ground(pts, c);
      },
      rect(x0, y0, x1, y1, c) { g.poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], c); },
      circle(x, y, r, c) { ctx.beginPath(); ctx.arc(X(x), Y(y), r * k, 0, 2 * PI); fill(c); },
      ellipse(x, y, rx, ry, c, rot = 0) { ctx.beginPath(); ctx.ellipse(X(x), Y(y), rx * k, ry * k, -rot, 0, 2 * PI); fill(c); },
      // part of an ellipse's outline, from angle a0 to a1 (anticlockwise, in stage terms)
      ellipseLine(x, y, rx, ry, rot, a0, a1, c, w) { ctx.beginPath(); ctx.ellipse(X(x), Y(y), rx * k, ry * k, -rot, -a0, -a1, true); stroke(c, w); },
      line(pts, c, w) { path(pts, false); stroke(c, w); },
      arc(x, y, r, a0, a1, c, w) { ctx.beginPath(); ctx.arc(X(x), Y(y), r * k, -a0, -a1, true); stroke(c, w); },
      alpha(a) { ctx.globalAlpha = a; },
      // small dots scattered over the upper sky (the same every frame: seeded)
      stars(n, c, seed, y0 = 2.2) {
        const r = mulberry32(seed);
        for (let i = 0; i < n; i++) g.circle(lerp(XLIM[0], XLIM[1], r()), lerp(y0, YLIM[1], r()), 0.015 + 0.02 * r(), c);
      },
    };
    return g;
  }

  // reusable pieces of scenery
  const cloud = (g, x, y, s, c = "#ffffff") => {
    g.circle(x - 0.25 * s, y, 0.2 * s, c); g.circle(x + 0.25 * s, y, 0.22 * s, c);
    g.circle(x, y + 0.1 * s, 0.28 * s, c); g.ellipse(x, y - 0.08 * s, 0.45 * s, 0.12 * s, c);
  };
  const mountain = (g, x, h, w, c) => g.poly([[x - w, 0], [x, h], [x + w, 0]], c);

  const BACKGROUNDS = [
    { name: "blue trees", draw(g) {
      g.sky("#d9ecff", "#f4f9ff");
      g.wave(0.9, 0.15, 1.3, 0.5, "#c3d8f0");
      for (const [x, h, r] of [[-1.15, 1.2, 0.42], [-0.35, 1.7, 0.5], [0.55, 1.1, 0.38], [1.45, 1.9, 0.55], [2.35, 1.3, 0.45], [3.15, 1.6, 0.48]]) {
        g.rect(x - 0.06, 0, x + 0.06, h, "#8d6e55");
        g.circle(x - 0.5 * r, h - 0.1, 0.7 * r, "#3f74bd");
        g.circle(x + 0.5 * r, h - 0.05, 0.7 * r, "#3f74bd");
        g.circle(x, h + 0.2, r, "#4f86cf");
        g.circle(x - 0.2 * r, h + 0.2 + 0.35 * r, 0.4 * r, "#7aa8e6");
      }
    } },
    { name: "spaceships", draw(g) {
      g.sky("#e6e0ff", "#f8f6ff");
      g.stars(30, "#c4b8f5", 11);
      g.wave(0.35, 0.08, 2, 0, "#d7d0f0");
      for (const [x, y, s] of [[-0.6, 3.4, 1.6], [1.4, 3.75, 1.1], [2.65, 2.75, 1.7], [0.6, 2.35, 0.8]]) {
        g.ellipse(x, y + 0.07 * s, 0.22 * s, 0.17 * s, "#a9def7");
        g.ellipse(x, y, 0.52 * s, 0.11 * s, "#7f879c");
        g.ellipse(x, y + 0.03 * s, 0.4 * s, 0.05 * s, "#b9c0d1");
        for (const d of [-0.32, -0.11, 0.11, 0.32]) g.circle(x + d * s, y - 0.035 * s, 0.035 * s, "#ffcf3d");
      }
    } },
    { name: "green moon system", draw(g) {
      g.sky("#dfe9ea", "#f5fafa");
      g.stars(25, "#bcd6bd", 23);
      g.ellipseLine(2.35, 3.05, 1.5, 0.55, 0.2, 0, 2 * PI, "#b5d8b5", 0.02);
      g.circle(2.35, 3.05, 0.8, "#69b86a");
      g.circle(2.15, 3.3, 0.45, "#7fc77f");
      g.circle(2.7, 2.75, 0.18, "#58a85a");
      g.circle(1.95, 2.65, 0.1, "#58a85a");
      g.circle(0.4, 3.6, 0.24, "#9bd49b");
      g.circle(-0.8, 2.85, 0.17, "#4f9e52");
      g.circle(1.0, 2.35, 0.12, "#b5e2b0");
      g.circle(-0.2, 3.85, 0.08, "#7cc47c");
      g.wave(0.3, 0.06, 1.6, 1, "#cfe3d0");
    } },
    { name: "purple mountains", draw(g) {
      g.sky("#efe4f7", "#fbf7fd");
      g.ground([[-1.8, 1.2], [-1.0, 2.6], [-0.4, 1.7], [0.4, 3.0], [1.1, 1.9], [1.9, 2.8], [2.6, 1.8], [3.3, 2.5], [3.7, 1.6]], "#c7aee0");
      g.ground([[-1.8, 0.6], [-0.8, 1.6], [0.0, 0.9], [0.9, 1.8], [1.7, 0.8], [2.5, 1.5], [3.7, 0.7]], "#9c78c4");
    } },
    { name: "pink crystals", draw(g) {
      g.sky("#fdeaf2", "#fff8fb");
      for (const [x, w, h, t] of [[-1.1, 0.35, 1.6, -0.15], [-0.75, 0.28, 1.0, 0.2], [0.3, 0.4, 2.2, 0.1], [0.75, 0.3, 1.3, 0.3],
        [1.9, 0.45, 1.8, -0.2], [2.3, 0.3, 1.1, 0.15], [3.0, 0.4, 2.0, 0.05]]) {
        g.poly([[x - w / 2, 0], [x + w / 2, 0], [x + w / 2 + t, h * 0.8], [x + t, h], [x - w / 2 + t, h * 0.8]], "#f19bc0");
        g.poly([[x, 0], [x + w / 2, 0], [x + w / 2 + t, h * 0.8], [x + t, h]], "#f7c3da");
      }
    } },
    { name: "red mushrooms", draw(g) {
      g.sky("#fff0e8", "#fffaf6");
      g.wave(0.2, 0.05, 2, 0, "#f2dccf");
      for (const [x, h, r] of [[-1.0, 1.3, 0.6], [0.2, 0.8, 0.4], [1.3, 1.7, 0.75], [2.6, 1.1, 0.55], [3.25, 0.6, 0.3]]) {
        g.rect(x - 0.15 * r, 0, x + 0.15 * r, h, "#f1e2c6");
        g.poly(linspace(0, PI, 24).map((a) => [x + r * Math.cos(a), h + 0.65 * r * Math.sin(a)]), "#d9574a");
        g.circle(x - 0.45 * r, h + 0.25 * r, 0.1 * r, "#fff6ee");
        g.circle(x + 0.1 * r, h + 0.45 * r, 0.12 * r, "#fff6ee");
        g.circle(x + 0.55 * r, h + 0.18 * r, 0.08 * r, "#fff6ee");
      }
    } },
    { name: "orange volcanoes", draw(g) {
      g.sky("#ffe9d6", "#fff7ef");
      for (const [x, h, wt, wb] of [[0.0, 2.3, 0.3, 1.6], [2.5, 1.5, 0.22, 1.1]]) {
        for (const [dx, dy, r] of [[0.05, 0.35, 0.2], [0.25, 0.75, 0.28], [0.05, 1.2, 0.34]]) g.circle(x + dx, h + dy, r * wt / 0.3, "#d8d0c9");
        g.poly([[x - wb, 0], [x - wt, h], [x + wt, h], [x + wb, 0]], "#d88a4f");
        g.poly([[x - wt, h], [x + wt, h], [x + wt * 0.4, h - 0.35], [x, h - 0.15], [x - wt * 0.5, h - 0.45]], "#f5b942");
      }
    } },
    { name: "yellow city", draw(g) {
      g.sky("#fff8d9", "#fffdf3");
      [[-1.4, 0.5, 1.6, 1], [-0.8, 0.35, 2.4, 0], [-0.35, 0.6, 1.2, 1], [0.45, 0.4, 2.9, 0], [1.0, 0.55, 1.7, 1],
        [1.75, 0.3, 2.2, 0], [2.2, 0.6, 1.4, 1], [2.95, 0.4, 2.6, 0]].forEach(([x0, w, h, dome], i) => {
        const x = x0 + w / 2;
        if (dome) g.circle(x, h, w / 2, "#f0d878");
        else { g.line([[x, h], [x, h + 0.35]], "#c9a42c", 0.03); g.circle(x, h + 0.38, 0.05, "#c9a42c"); }
        g.rect(x0, 0, x0 + w, h, i % 2 ? "#d4ad32" : "#e6c34a");
        for (let y = 0.3; y < h - 0.15; y += 0.35) for (let wx = x0 + 0.1; wx < x0 + w - 0.12; wx += 0.18) g.rect(wx, y, wx + 0.08, y + 0.14, "#fff1b8");
      });
    } },
    { name: "green cacti", draw(g) {
      g.sky("#fff3d6", "#fffbf0");
      g.circle(-0.6, 3.5, 0.35, "#ffd98a");
      g.wave(0.5, 0.15, 1.1, 0.3, "#f0d9a6");
      g.wave(0.25, 0.1, 1.7, 2, "#e8cc90");
      for (const [x, h, s] of [[-1.0, 1.8, 1], [0.7, 1.2, 0.8], [1.9, 2.2, 1.1], [3.0, 1.0, 0.7]]) {
        g.line([[x, 0], [x, h]], "#5e9e5e", 0.22 * s);
        g.line([[x, h * 0.45], [x - 0.3 * s, h * 0.45], [x - 0.3 * s, h * 0.75]], "#5e9e5e", 0.15 * s);
        g.line([[x, h * 0.6], [x + 0.28 * s, h * 0.6], [x + 0.28 * s, h * 0.85]], "#5e9e5e", 0.15 * s);
      }
    } },
    { name: "floating islands", draw(g) {
      g.sky("#d8f0ff", "#f3fbff");
      cloud(g, 0.0, 3.6, 0.8); cloud(g, 3.0, 3.7, 0.6);
      g.wave(0.25, 0.05, 2, 0, "#c6e3f2");
      for (const [x, y, w] of [[-0.8, 2.8, 0.55], [1.2, 3.4, 0.4], [2.6, 2.4, 0.6], [0.5, 1.9, 0.3]]) {
        g.poly([[x - w, y], [x + w, y], [x + 0.15 * w, y - 1.0 * w], [x - 0.2 * w, y - 0.7 * w]], "#b48a6a");
        g.ellipse(x, y, w * 1.03, 0.12 * w, "#7fc77a");
        g.rect(x + 0.3 * w - 0.02, y, x + 0.3 * w + 0.02, y + 0.35 * w, "#8d6e55");
        g.circle(x + 0.3 * w, y + 0.45 * w, 0.2 * w, "#5fae5a");
      }
    } },
    { name: "ocean sunset", draw(g) {
      g.sky("#ffcfb3", "#ffeedd");
      g.circle(1.0, 1.45, 0.8, "#ffb46b");
      g.rect(BX0, 0, BX1, 1.4, "#8ac0dc");
      for (const [y, w] of [[1.25, 0.5], [1.05, 0.4], [0.85, 0.32], [0.65, 0.25], [0.45, 0.18]]) g.line([[1.0 - w, y], [1.0 + w, y]], "#ffd1a1", 0.04);
      const r = mulberry32(5);
      for (let i = 0; i < 14; i++) { const x = lerp(XLIM[0], XLIM[1], r()), y = lerp(0.2, 1.3, r()); if (Math.abs(x - 1) > 0.6) g.line([[x - 0.12, y], [x + 0.12, y]], "#b3d9ea", 0.03); }
    } },
    { name: "sand pyramids", draw(g) {
      g.sky("#fdf0d4", "#fffaf0");
      for (const [x, h] of [[-0.6, 1.6], [1.3, 2.4], [2.9, 1.2]]) {
        const w = h * 0.9;
        g.poly([[x - w, 0], [x, h], [x + w * 0.35, 0]], "#e6c47f");
        g.poly([[x + w * 0.35, 0], [x, h], [x + w, 0]], "#c9a35c");
      }
      g.wave(0.15, 0.04, 2, 0, "#efdcae");
    } },
    { name: "spiral trees", draw(g) {
      g.sky("#e2f2f0", "#f6fbfa");
      g.wave(0.3, 0.07, 1.5, 0.8, "#cfe6e2");
      for (const [x, h, r, lean, dir] of [[-1.1, 1.6, 0.42, 0.25, 1], [-0.1, 2.3, 0.5, -0.3, -1], [0.9, 1.3, 0.34, 0.2, 1],
        [1.95, 2.0, 0.48, 0.3, -1], [3.0, 1.5, 0.42, -0.25, 1]]) {
        // a thin trunk that wiggles up, then a canopy rolled up like a snail shell
        g.line(linspace(0, 1, 16).map((t) => [x + lean * t + 0.08 * Math.sin(3 * PI * t), h * t]), "#8d6e55", 0.07);
        const top = [x + lean, h + r * 0.9];
        g.circle(top[0], top[1], r, "#9fd2cc");
        g.line(linspace(0, 1, 60).map((t) => {
          const a = dir * (-PI / 2 + 5 * PI * t);
          return [top[0] + r * (1 - t) * 0.92 * Math.cos(a), top[1] + r * (1 - t) * 0.92 * Math.sin(a)];
        }), "#3c8f8a", 0.09);
      }
    } },
    { name: "rock arches", draw(g) {
      g.sky("#fde6d8", "#fff6f0");
      g.ground([[-1.8, 1.4], [-0.7, 1.4], [-0.5, 0.8], [2.0, 0.8], [2.2, 1.9], [3.7, 1.9]], "#eebfa3");
      g.arc(0.9, 0, 1.3, 0, PI, "#c46f4b", 0.45);
      g.arc(2.9, 0, 0.6, 0, PI, "#c46f4b", 0.28);
      g.poly([[-1.2, 0], [-1.1, 1.0], [-0.95, 1.1], [-0.85, 0]], "#c46f4b");
    } },
    { name: "flower hills", draw(g) {
      g.sky("#e9f6ff", "#f8fcff");
      cloud(g, 2.4, 3.5, 0.7, "#ffffff");
      g.wave(1.0, 0.25, 1.2, 0, "#b9e3a9");
      g.wave(0.5, 0.2, 1.6, 2, "#98d28a");
      const r = mulberry32(17), cols = ["#f7a6c8", "#fff3a0", "#ffffff"];
      for (let i = 0; i < 40; i++) { const x = lerp(XLIM[0], XLIM[1], r()); g.circle(x, lerp(0.06, 0.32 + 0.2 * Math.sin(1.6 * x + 2), r()), 0.06 + 0.03 * r(), cols[i % 3]); }
    } },
    { name: "hot-air balloons", draw(g) {
      g.sky("#dff4f7", "#f6fcfd");
      g.wave(0.35, 0.1, 1.4, 0.7, "#cbe6d9");
      for (const [x, y, s] of [[-0.9, 3.1, 1], [0.95, 3.6, 0.7], [2.45, 2.7, 1.15], [0.2, 2.3, 0.5]]) {
        g.line([[x - 0.28 * s, y - 0.3 * s], [x - 0.08 * s, y - 0.7 * s]], "#8a7a6a", 0.012);
        g.line([[x + 0.28 * s, y - 0.3 * s], [x + 0.08 * s, y - 0.7 * s]], "#8a7a6a", 0.012);
        g.ellipse(x, y, 0.38 * s, 0.45 * s, "#5fbfb9");
        g.ellipse(x, y, 0.14 * s, 0.45 * s, "#a6e0dc");
        g.rect(x - 0.09 * s, y - 0.82 * s, x + 0.09 * s, y - 0.68 * s, "#a9825e");
      }
    } },
    { name: "palm trees", draw(g) {
      g.sky("#ffe7c8", "#fff6ea");
      g.circle(2.6, 2.2, 0.45, "#ffcf8a");
      g.wave(0.2, 0.05, 1.5, 0, "#f3dcb0");
      for (const [x, h, lean] of [[-0.9, 2.3, 0.3], [0.4, 1.6, -0.25], [1.6, 2.6, 0.35], [3.0, 1.9, -0.3]]) {
        const trunk = linspace(0, 1, 12).map((t) => [x + lean * t * t, h * t]);
        g.line(trunk, "#a37b55", 0.12);
        const [tx, ty] = trunk[trunk.length - 1];
        for (const a of [0.25, 0.85, PI - 0.85, PI - 0.25, PI / 2 + 0.15]) {
          g.ellipse(tx + 0.38 * Math.cos(a), ty + 0.38 * Math.sin(a) - 0.12, 0.42, 0.08, "#5fa865", a < PI / 2 ? a - 0.35 : a + 0.35);
        }
      }
    } },
    { name: "tentacle plants", draw(g) {
      g.sky("#f6f1e4", "#fcfaf4");
      g.wave(0.25, 0.06, 1.7, 1, "#ece2c8");
      for (const [x, h, w, dir] of [[-1.1, 1.8, 0.2, 1], [-0.2, 1.2, 0.15, -1], [0.9, 2.4, 0.22, 1], [2.0, 1.5, 0.17, -1], [3.0, 2.0, 0.2, 1]]) {
        // a wavy stem that tapers and curls over at the top
        const pts = linspace(0, 1, 20).map((t) => [x + dir * 0.18 * Math.sin(2 * PI * t), h * t]);
        const [px, py] = pts[pts.length - 1], r0 = 0.28 * h / 2;
        for (const t of linspace(0, 1, 18).slice(1)) {
          const a = PI * 1.7 * t, r = r0 * (1 - 0.65 * t);
          pts.push([px + dir * (r0 - r * Math.cos(a)), py + r * Math.sin(a)]);
        }
        for (let i = 1; i < pts.length; i++) g.line([pts[i - 1], pts[i]], "#a0814c", lerp(w, 0.03, i / pts.length));
        for (let i = 3; i < 18; i += 3) g.circle(pts[i][0] - dir * w * 0.25 * (1 - i / pts.length), pts[i][1], w * 0.15 * (1 - i / pts.length), "#f0dcb8");
      }
    } },
    { name: "giant flowers", draw(g) {
      g.sky("#f1faea", "#fbfdf8");
      g.wave(0.2, 0.06, 2, 0, "#cfe8c0");
      for (const [x, h, r] of [[-1.0, 2.2, 0.35], [0.0, 1.5, 0.28], [1.0, 2.8, 0.4], [2.1, 1.8, 0.32], [3.0, 2.5, 0.36]]) {
        g.line([[x, 0], [x, h]], "#6ba86b", 0.06);
        g.ellipse(x + 0.15, h * 0.35, 0.18, 0.06, "#6ba86b", 0.5);
        for (let j = 0; j < 8; j++) { const a = (j * PI) / 4; g.ellipse(x + 0.6 * r * Math.cos(a), h + 0.6 * r * Math.sin(a), 0.5 * r, 0.25 * r, "#f4a65f", a); }
        g.circle(x, h, 0.42 * r, "#ffd166");
      }
    } },
    { name: "ringed planet", draw(g) {
      g.sky("#dcefef", "#f4fafa");
      g.stars(40, "#b2d6d6", 29);
      g.ellipseLine(1.0, 3.0, 1.35, 0.3, 0.25, 0, PI, "#a8d8d6", 0.12);
      g.circle(1.0, 3.0, 0.7, "#4fa9a7");
      g.ellipseLine(1.0, 3.0, 1.35, 0.3, 0.25, PI, 2 * PI, "#a8d8d6", 0.12);
      g.circle(-0.8, 2.2, 0.15, "#7cc1bf");
      g.wave(0.3, 0.08, 1.8, 0.5, "#c4dede");
    } },
    { name: "snowy peaks", draw(g) {
      g.sky("#e8f0f7", "#f8fbfd");
      for (const [x, h, w] of [[-0.1, 2.6, 1.0], [1.9, 2.0, 0.9], [3.4, 1.6, 0.7]]) mountain(g, x, h, w, "#bcc7d3");
      for (const [x, h, w] of [[-1.0, 2.2, 1.1], [0.9, 3.1, 1.3], [2.8, 2.5, 1.2]]) {
        mountain(g, x, h, w, "#97a6b6");
        g.poly([[x - w * 0.3, h * 0.7], [x - w * 0.12, h * 0.77], [x, h * 0.68], [x + w * 0.12, h * 0.76], [x + w * 0.3, h * 0.7], [x, h]], "#ffffff");
      }
    } },
    { name: "jellyfish", draw(g) {
      g.sky("#e7e6f8", "#f8f8fd");
      g.wave(0.3, 0.06, 1.8, 0.5, "#dcd8f0");
      [[-0.8, 3.3, 1], [1.05, 3.7, 0.7], [2.6, 2.85, 1.1], [0.3, 2.35, 0.55]].forEach(([x, y, s], n) => {
        for (const d of [-0.28, -0.1, 0.1, 0.28]) {
          g.line(linspace(0, 1, 14).map((t) => [x + d * s + 0.07 * s * Math.sin(2.5 * PI * t + d * 9 + n), y - 1.0 * s * t]), "#e6a8dc", 0.03);
        }
        g.poly(linspace(0, PI, 24).map((a) => [x + 0.42 * s * Math.cos(a), y + 0.45 * s * Math.sin(a)]), "#d77fc8");
        g.poly(linspace(0, PI, 24).map((a) => [x + 0.22 * s * Math.cos(a), y + 0.25 * s * Math.sin(a)]), "#ecb3e3");
        for (const d of [-0.32, -0.16, 0, 0.16, 0.32]) g.circle(x + d * s, y, 0.08 * s, "#d77fc8");
      });
    } },
    { name: "castle towers", draw(g) {
      g.sky("#f1ebfa", "#fbf9fe");
      g.rect(BX0, 0, BX1, 0.9, "#cbc3d8");
      for (let x = BX0; x < BX1; x += 0.3) g.rect(x, 0.9, x + 0.15, 1.02, "#cbc3d8");
      for (const [x, w, h] of [[-1.0, 0.5, 2.0], [0.6, 0.6, 2.6], [2.3, 0.5, 1.9], [3.2, 0.35, 1.4]]) {
        g.rect(x - w / 2, 0, x + w / 2, h, "#b7add0");
        g.line([[x, h + w * 1.2], [x, h + w * 1.2 + 0.3]], "#8b7bb6", 0.02);
        g.poly([[x, h + w * 1.2 + 0.3], [x + 0.2, h + w * 1.2 + 0.24], [x, h + w * 1.2 + 0.18]], "#8b7bb6");
        g.poly([[x - w / 2 - 0.06, h], [x + w / 2 + 0.06, h], [x, h + w * 1.2]], "#8b7bb6");
        g.rect(x - 0.05, h - 0.5, x + 0.05, h - 0.25, "#8f86a6");
      }
    } },
    { name: "aurora", draw(g) {
      g.sky("#dde5f3", "#f4f6fb");
      g.stars(30, "#c5cde3", 37);
      for (const [b, ph, c] of [[2.6, 0, "#9fe0c0"], [3.1, 1.7, "#c1b3ec"], [2.2, 3.1, "#a8dcd8"]]) {
        const top = [], bot = [];
        for (let x = BX0; x <= BX1 + 1e-9; x += 0.05) {
          const y = b + 0.35 * Math.sin(1.3 * x + ph);
          top.push([x, y + 0.45 + 0.1 * Math.sin(3 * x + ph)]);
          bot.push([x, y]);
        }
        g.alpha(0.6);
        g.poly([...bot, ...top.reverse()], c);
        g.alpha(1);
      }
      g.wave(0.6, 0.18, 1.3, 0.2, "#8e9fc6");
      g.wave(0.3, 0.1, 1.9, 1.4, "#7b8db8");
    } },
  ];
  const BACKGROUNDS_BY_NAME = Object.fromEntries(BACKGROUNDS.map((b) => [b.name, b]));
  const BACKGROUND_NAMES = BACKGROUNDS.map((b) => b.name);

  /** Draws the named background over the sky (above the floor line); "" / null leaves it white. */
  function drawBackground(ctx, name, X, Y, k) {
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, W, H);
    const bg = name && BACKGROUNDS_BY_NAME[name];
    if (!name) return;
    if (!bg) throw new Error(`unknown background "${name}"`);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, Y(0));
    ctx.clip();
    bg.draw(bgPainter(ctx, X, Y, k));
    ctx.globalAlpha = BG_FADE;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, W, Y(0));
    ctx.restore();
  }

  /** Every shape in the scene for a given state, sorted back-to-front. */
  function sceneShapes(style, s) {
    const skel = skeleton(s.fig_x, s.foot_y, s.crouch, s.arm, s.lean, s.feet, s.arm2, s.len2 ?? ARM, s.len1 ?? ARM);
    skel.antenna = s.antenna ?? 1.0;
    skel.droop = s.droop ?? 0;
    skel.droopTurn = s.droop_turn;
    skel.sad = s.sad ?? 0;
    skel.handZ = s.hand_z;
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

  function drawFrame(ctx, style, s, floor = GROUND, background = null) {
    // s.view (optional) = [left, right] x range to show, zoomed about the ground line (default XLIM)
    const [vx0, vx1] = s.view || XLIM;
    const k = W / (vx1 - vx0);
    const X = (x) => (x - vx0) * k;
    const Y = (y) => YLIM[1] * PX_PER_UNIT - y * k;
    drawBackground(ctx, background, X, Y, k);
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
   * opts.floor: the floor's CSS colour (the same in every scene).
   * opts.background: the name of the background (BACKGROUNDS) drawn behind the stage; default none (white).
   * opts.vary: per-action variation factors (see buildTimeline); default is no variation.
   * opts.squash: which squash variation to show (SQUASH_VARIATIONS); default "typical".
   * opts.scenes (optional): play only these scenes, e.g. ["squash"], starting where the previous scene left off.
   */
  function play(canvas, style, obj, opts = {}) {
    const ctx = setupCanvas(canvas);
    let timeline = buildTimeline(obj, opts.vary, opts.squash);
    // opts.scenes: play only these scenes (each segment is labelled with its scene, SCENE_LABELS)
    if (opts.scenes) {
      const labels = opts.scenes.map((k) => SCENE_LABELS[k]);
      timeline = timeline.filter(([, label]) => labels.includes(label));
    }
    const total = totalDuration(timeline);
    let frames = 0, t0 = null, prev = null, maxGap = 0;
    return new Promise((resolve) => {
      function tick(now) {
        if (t0 === null) t0 = now;
        // longest time between two frames: a big gap means the animation stalled or the tab was hidden
        if (prev !== null) maxGap = Math.max(maxGap, now - prev);
        prev = now;
        const t = (now - t0) / 1000;
        const [, s] = stateAt(timeline, Math.min(t, total));
        drawFrame(ctx, style, s, opts.floor || GROUND, opts.background);
        frames++;
        if (t < total) requestAnimationFrame(tick);
        else resolve({ duration_s: t, frames, max_frame_gap_ms: Math.round(maxGap) });
      }
      requestAnimationFrame(tick);
    });
  }

  /** A still of the alien on its own (no object), standing in the middle of the stage on the floor, in front of
   * the named background (optional; default none, i.e. white). */
  function drawAlien(canvas, style, floor = GROUND, background = null) {
    const ctx = setupCanvas(canvas);
    drawFrame(ctx, style, { fig_x: (XLIM[0] + XLIM[1]) / 2, foot_y: 0, crouch: 0, arm: 0.15, lean: 0 }, floor, background);
  }

  /** A still of the squash's end result: the end of the first peel segment (the alien steps up beside the
   * squashed square, before touching it); opts as for play. */
  function drawSquashResult(canvas, style, obj, opts = {}) {
    const ctx = setupCanvas(canvas);
    const seg = buildTimeline(obj, opts.vary, opts.squash).find(([, l]) => l === SCENE_LABELS.peel);
    drawFrame(ctx, style, seg[2](1.0), opts.floor || GROUND, opts.background);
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

  /** True if every frame of the animation stays inside the drawn stage (XLIM, YLIM). */
  function onStage(style, obj, vary, squash) {
    for (const [, , fn] of buildTimeline(obj, vary, squash)) {
      for (let u = 0; u <= 1.0001; u += 0.05) {
        for (const sh of sceneShapes(style, fn(Math.min(u, 1)))) {
          for (const [x, y] of sh.pts) if (x < XLIM[0] || x > XLIM[1] || y < YLIM[0] || y > YLIM[1]) return false;
        }
      }
    }
    return true;
  }

  /**
   * n trials of {style, obj, floor, background, vary, squash, level}. Aliens, colours, variation and squash variation each
   * have their own random stream. Colours: each trial draws two different colour families (COLOR_FAMILIES):
   * one for the object (a square; obj.color_family) and one for the robe (style.robe_family; style is a copy of the
   * alien style with its robe / robe_back recoloured). Hue, saturation and lightness are uniform within the
   * family's OBJECT_HSL ranges. floor is always GROUND (white). No exact shade is used twice in the whole set of trials. style.face_w / face_h:
   * the face's width / length factors, each uniform in [1 - FACE_VARY, 1 + FACE_VARY] (own random stream). vary:
   * {object|action: {param: factor}} (VARY_PARAMS), each factor drawn independently, uniform in
   * [1 - VARY, 1 + VARY]; obj is already scaled by vary.object.size. A draw that would take any part of the
   * animation off the stage is redrawn (onStage); the stage fits every combination, so this is only a safeguard.
   * squash: the squash variation, drawn independently per trial with chances opts.squashProbs
   * ({typical, slight, alternative, inconsistent} relative weights; default SQUASH_VARIATION_PROBS), or opts.squash
   * for every trial. opts.squashEach (testing): trial i shows SQUASH_VARIATIONS[i % 4] instead, so n = 4 shows each
   * variation once, in order; it overrides opts.squash and opts.squashProbs.
   * opts.squashExact: instead of drawing each trial independently, deal exact counts in proportion to the chances
   * (n x chance, rounded by largest remainder, ties broken at random) in a random order, e.g. n = 12 at 25% each =
   * exactly 3 of each variation. Used by the study so every variation gets every memory-test type.
   * opts.levels (testing), e.g. ["min", "mid", "max"]: after the n trials, for each squash variation in turn (in
   * SQUASH_VARIATIONS order), one trial per level (VARY_LEVELS, in the order given) with every variation factor (object size included) set
   * to that level; these trials have level set ("min" / "mid" / "max"; the others have level ""). If that would
   * take the animation off the stage (it doesn't with the current stage; this is a safeguard for later changes),
   * squash.motion is lowered in 0.01 steps until it fits, all other factors
   * staying at the level.
   * background: the name of the trial's background (BACKGROUNDS), dealt from a shuffled deck (own random stream),
   * so every trial has a different one while there are any left (24); opts.backgrounds = false: none ("").
   * opts.extraAliens = k: also draws k aliens from RECALL_ALIENS (styles never used in the trials), in random
   * order and with a random robe colour, returned as the array's extraAliens property (the study shows them in its
   * free recall tests). Drawn last, so the trials don't change.
   */
  function randomTrials(n, seed, alienName, opts = {}) {
    const rng = mulberry32(seed);
    const colorRng = mulberry32(seed ^ 0x5f1004);
    const varyRng = mulberry32(seed ^ 0x3c6ef3);
    const squashRng = mulberry32(seed ^ 0x1b8735);
    const faceRng = mulberry32(seed ^ 0x2d9e1a);
    const bgRng = mulberry32(seed ^ 0x6a09e6);
    // backgrounds are dealt from a shuffled deck of BACKGROUNDS, so no background repeats until all of them have
    // been used (then a new shuffled deck); opts.backgrounds = false gives every trial none (white)
    let bgDeck = [];
    const nextBackground = () => {
      if (!bgDeck.length) {
        bgDeck = BACKGROUND_NAMES.slice();
        for (let j = bgDeck.length - 1; j > 0; j--) {
          const k = Math.floor(bgRng() * (j + 1));
          [bgDeck[j], bgDeck[k]] = [bgDeck[k], bgDeck[j]];
        }
      }
      const b = bgDeck.pop();
      return opts.backgrounds === false ? "" : b;
    };
    const faceSize = () => {
      const f = () => Math.round((1 - FACE_VARY + 2 * FACE_VARY * faceRng()) * 1000) / 1000;
      return { face_w: f(), face_h: f() };
    };
    const probs = opts.squashProbs || SQUASH_VARIATION_PROBS;
    for (const k of Object.keys(probs)) if (!SQUASH_VARIATIONS.includes(k)) throw new Error(`unknown squash variation "${k}"`);
    const weights = SQUASH_VARIATIONS.map((k) => probs[k] ?? 0);
    const totalW = weights.reduce((a, b) => a + b, 0);
    if (weights.some((w) => !(w >= 0)) || !(totalW > 0)) throw new Error("squash variation chances must be >= 0 and not all 0");
    if (opts.squash && !SQUASH_VARIATIONS.includes(opts.squash)) throw new Error(`unknown squash variation "${opts.squash}"`);
    let pickSquash = () => {
      let r = squashRng() * totalW;
      const i = weights.findIndex((w) => (r -= w) < 0);
      return SQUASH_VARIATIONS[i < 0 ? weights.findLastIndex((w) => w > 0) : i];
    };
    if (opts.squashExact) {
      const exact = weights.map((w) => (n * w) / totalW);
      const counts = exact.map(Math.floor);
      // the leftover trials go to the largest remainders (ties in random order)
      const byRemainder = exact.map((x, k) => [x - counts[k], squashRng(), k]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
      for (let j = 0; j < n - counts.reduce((a, b) => a + b, 0); j++) counts[byRemainder[j][2]]++;
      const dealt = SQUASH_VARIATIONS.flatMap((v, k) => Array(counts[k]).fill(v));
      for (let j = dealt.length - 1; j > 0; j--) {
        const k = Math.floor(squashRng() * (j + 1));
        [dealt[j], dealt[k]] = [dealt[k], dealt[j]];
      }
      pickSquash = () => dealt.shift();
    }
    // Aliens are dealt from a shuffled deck of ALIENS, so no alien style repeats until all of them have been used
    // (then a new shuffled deck); a repeated style gets a robe colour family it hasn't had yet (see below), so
    // every alien in the set looks different and can cue its own sequence in the memory test.
    let deck = [];
    const nextAlien = () => {
      if (alienName) return ALIENS_BY_NAME[alienName];
      if (!deck.length) {
        deck = ALIENS.slice();
        for (let j = deck.length - 1; j > 0; j--) {
          const k = Math.floor(rng() * (j + 1));
          [deck[j], deck[k]] = [deck[k], deck[j]];
        }
      }
      return deck.pop();
    };
    const robeFamiliesUsed = {}; // alien style name -> robe families it has had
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
    // two different colour families, for the object and the robe: partial Fisher-Yates shuffle
    // The robe family is redrawn if this alien style already had it (while it still has unused families).
    const pickFamilies = (styleName) => {
      const had = (robeFamiliesUsed[styleName] ||= new Set());
      let fams;
      for (let tries = 0; tries < 100; tries++) {
        fams = COLOR_FAMILIES.slice();
        for (let j = 0; j < 2; j++) {
          const k = j + Math.floor(colorRng() * (fams.length - j));
          [fams[j], fams[k]] = [fams[k], fams[j]];
        }
        if (!had.has(fams[1]) || had.size >= COLOR_FAMILIES.length) break;
      }
      had.add(fams[1]);
      return { family: fams[0], robeFamily: fams[1] };
    };
    const out = [];
    for (let i = 0; i < n; i++) {
      const base = nextAlien();
      const { family, robeFamily } = pickFamilies(base.name);
      const style = { ...base, ...newRobe(OBJECT_HSL[robeFamily]), robe_family: robeFamily, ...faceSize() };
      const color = newColor(OBJECT_HSL[family]);
      const floor = GROUND;
      const variation = pickSquash(); // drawn even when opts.squash is set, so the other trials' draws don't change
      const fixed = opts.squashEach ? SQUASH_VARIATIONS[i % SQUASH_VARIATIONS.length] : opts.squash;
      // variation: redrawn until the whole animation stays on stage (a safeguard; the stage fits every combination)
      const [w, h] = OBJECT_SHAPES.square.default_size;
      let vary, obj;
      for (let tries = 0; tries < 100; tries++) {
        vary = Object.fromEntries(Object.entries(VARY_PARAMS).map(([a, ks]) => [
          a, Object.fromEntries(ks.map((k) => [k, 1 - VARY + 2 * VARY * varyRng()])),
        ]));
        obj = makeObject("square", color, w * vary.object.size, h * vary.object.size);
        if (onStage(style, obj, vary, fixed || variation)) break;
      }
      obj.color_family = family;
      out.push({ style, obj, floor, background: nextBackground(), vary, squash: fixed || variation, level: "" });
    }
    // test sequences: each squash variation in turn, at every level (drawn after the n trials, so those don't change)
    for (const variation of SQUASH_VARIATIONS) for (const level of opts.levels || []) {
      if (!(level in VARY_LEVELS)) throw new Error(`unknown variation level "${level}"`);
      const f = VARY_LEVELS[level];
      const base = nextAlien();
      const { family, robeFamily } = pickFamilies(base.name);
      const style = { ...base, ...newRobe(OBJECT_HSL[robeFamily]), robe_family: robeFamily, ...faceSize() };
      const color = newColor(OBJECT_HSL[family]);
      const floor = GROUND;
      const [w, h] = OBJECT_SHAPES.square.default_size;
      const vary = fixedVary(f);
      const obj = makeObject("square", color, w * f, h * f);
      while (!onStage(style, obj, vary, variation) && vary.squash.motion > 1) {
        vary.squash.motion = Math.max(1, Math.round((vary.squash.motion - 0.01) * 100) / 100);
      }
      obj.color_family = family;
      out.push({ style, obj, floor, background: nextBackground(), vary, squash: variation, level });
    }
    // free recall aliens: RECALL_ALIENS in random order (repeated, in a new robe colour family, if more are asked for)
    const recallDeck = RECALL_ALIENS.slice();
    for (let j = recallDeck.length - 1; j > 0; j--) {
      const k = Math.floor(rng() * (j + 1));
      [recallDeck[j], recallDeck[k]] = [recallDeck[k], recallDeck[j]];
    }
    out.extraAliens = [];
    for (let i = 0; i < (opts.extraAliens || 0); i++) {
      const base = recallDeck[i % recallDeck.length];
      const { robeFamily } = pickFamilies(base.name);
      out.extraAliens.push({ ...base, ...newRobe(OBJECT_HSL[robeFamily]), robe_family: robeFamily, ...faceSize() });
    }
    return out;
  }

  global.AlienAnim = {
    ALIENS, RECALL_ALIENS, ALIENS_BY_NAME, TENTACLE_SHAPES, FACE_VARY, OBJECT_SHAPES, OBJECT_HSL, COLOR_FAMILIES, VARY, VARY_PARAMS, ACTIONS, SCENES, SCENE_LABELS,
    SQUASH_VARIATIONS, SQUASH_VARIATION_PROBS, VARY_LEVELS, BACKGROUND_NAMES,
    makeObject, randomTrials, play, drawAlien, drawSquashResult, buildTimeline, stateAt, totalDuration, sceneShapes, skeleton,
    setupCanvas, drawFrame, mulberry32, hslHex,
  };
})(typeof window !== "undefined" ? window : this);
