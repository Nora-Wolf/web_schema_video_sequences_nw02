/*
 * Online study: participants watch the alien animations.
 *
 * Edit the CONFIG block below; everything else can stay as is.
 *
 * URL parameters (all optional):
 *   ?survey_code=...   SONA's unique participant code (SONA fills it in, see README); used as the
 *                      participant ID and passed back to SONA on the completion link
 *   ?PROLIFIC_PID=...  or  ?participant=...   participant ID, saved with the data
 *   ?seed=123          reproduce a participant's exact pairings (the seed is saved with the data)
 *   ?alien=crimson     use one alien style (collar, trim, robe shape, tentacle) for every trial; the robe colour is still random
 *   ?version=B         force study version A or B (see CONFIG.VERSIONS) instead of assigning it from the participant ID
 *   ?squash=slight     show one squash variation in every trial (typical, slight, alternative or
 *                      inconsistent) instead of drawing it with the version's proportions; for testing
 *   ?test_each=1       test mode: each squash variation in turn with the smallest variations, then the midpoint,
 *                      then the largest (see CONFIG.TEST_SHOW_EACH_VARIATION);
 *                      ?test_each=0 turns it off even when the CONFIG switch is on
 *   ?local=1           local test run (automatic when index.html is opened from this computer, i.e. file://
 *                      or localhost): the consent step doesn't wait for the Qualtrics form, the data downloads
 *                      as a CSV at the end instead of going to DataPipe, and there's no redirect to SONA/Prolific.
 *                      Combine with the test setting, e.g. ?test_each=1&local=1
 */

// =============================================================================
// CONFIG
// =============================================================================
const CONFIG = {
  // Number of sequences. Every squash variation must get at least 2 (N_TRIALS x its share below >= 2), so it can
  // be tested on both memory-test types (see MEMORY_TEST); even counts per variation keep it fully balanced.
  N_TRIALS: 24,

  // The sequences are split into this many blocks (24 / 3 = 8 per block); each block's animations are followed by a
  // memory test on just that block's sequences (see MEMORY_TEST). Every block gets the squash variations and test
  // types as evenly as possible, e.g. 24 at 25% each = 2 of each variation per block, 1 tested on action and 1 on
  // color. Saved as block. 1 = all animations first, then one memory test on all of them.
  N_BLOCKS: 3,

  // Study versions: the share of each variation of the "3. Squash" scene. Each participant is assigned one version
  // at random from their participant ID (the same ID always gets the same version; see "Setup" below), and gets
  // exactly these proportions of N_TRIALS (rounded), in a random order; e.g. 24 trials at 25% each = 6 of each.
  // These are relative weights, so they don't have to add up to 1 (e.g. 3/1/1/1 = 50%/16.7%/16.7%/16.7%).
  // Set one to 0 to never show it. Saved as version; the variation shown is saved as squash_variation.
  //   typical      - jumps onto the square from a distance and squashes it flat
  //   slight       - takes a few steps closer, hops onto the square and squashes it flat
  //   alternative  - grabs the square by each end, lifts it and pulls the ends apart (wider and flatter)
  //   inconsistent - steps up to the square, grabs its side and tips it over towards the viewer
  VERSIONS: {
    A: { typical: 1, slight: 1, alternative: 1, inconsistent: 1 }, // 25% each (24 trials: 6/6/6/6)
    B: { typical: 3, slight: 1, alternative: 1, inconsistent: 1 }, // 50% typical (24 trials: 12/4/4/4)
  },

  // TEST SETTING. true = instead of random trials, show 12: for each squash version in turn (typical, slight,
  // alternative, inconsistent), every variation (object size, push distance, toss height and distance, squash
  // movement and amount, peel skin and speed, tentacle) at its smallest (-40%), then at the midpoint, then at its
  // largest (+40%). Saved as variation_level = min / mid / max. N_TRIALS, VERSIONS and ?squash= are
  // ignored. Keep it false for real data collection. It can also be turned on for one visit with ?test_each=1 (or
  // off with ?test_each=0) without editing this file. Saved as test_each.
  TEST_SHOW_EACH_VARIATION: false,

  // DataPipe (https://pipe.jspsych.org) sends each participant's CSV to your OSF project.
  // Paste your experiment ID here. Leave it empty to download the CSV in the browser instead (for testing).
  DATAPIPE_EXPERIMENT_ID: "eYEAkMxKoK37",

  // Where to send participants when they finish. Any %SURVEY_CODE% in it is replaced with the participant's
  // SONA survey code, so SONA can grant credit automatically. For SONA, copy the "client-side completion URL"
  // from the study's Website page and put %SURVEY_CODE% where it says XXXX, e.g.
  //   "https://<school>.sona-systems.com/webstudy_credit.aspx?experiment_id=123&credit_token=abc&survey_code=%SURVEY_CODE%"
  // For Prolific: "https://app.prolific.com/submissions/complete?cc=XXXX".
  // Leave it empty to just show a thank-you message.
  COMPLETION_URL: "https://ucdavis.sona-systems.com/webstudy_credit.aspx?experiment_id=4056&credit_token=62cd1cae424b44d4b6840975cc69b4b0&survey_code=%SURVEY_CODE%",

  // Consent is given on a Qualtrics form that opens in a new tab. The participant ID is added to the link
  // as ?survey_code=..., so in Qualtrics add an Embedded Data field named survey_code at the TOP of the
  // Survey Flow (value left blank). The form's End of Survey must redirect to
  //   https://nora-wolf.github.io/web_schema_video_sequences_nw02/consent_done.html?pid=${e://Field/survey_code}&rid=${e://Field/ResponseID}
  // That page tells this tab the form was submitted; only then does the "I agree" button work.
  // It also shows a short code that can be typed in here if the tabs cannot talk to each other.
  QUALTRICS_CONSENT_URL: "https://ucdavis.co1.qualtrics.com/jfe/form/SV_515TG8x1reKH16S",
  CONSENT_CODE_SALT: "alien-consent", // must match consent_done.html

  // Short description of today's study, shown above the consent-form link.
  CONSENT_HTML: `
    <h2>Consent to participate</h2>
    <p>In this study you will watch short animations of a cartoon alien interacting with an object.</p>`,

  // Shown after the consent form, before the first animation: one screen per entry, in order.
  // Every screen but the last has a "Next" button; the last one has "Start".
  INSTRUCTIONS_HTML: [
    `<h2>Instructions</h2>
    <p>In this study, you will be learning about what typically happens on an alien planet. The aliens will
    interact with objects in their environment to complete a specific goal. Your objective is to figure out the
    sequence of steps needed to achieve this goal.</p>`,
    `<h2>Instructions</h2>
    <p>Imagine watching someone prepare a meal in a kitchen full of unfamiliar gadgets. Even if you don’t
    recognize the specific tools, you would notice that certain tools are used to chop, others to heat, and
    others to store—all working towards preparing the food in a certain way, though you might even not know
    whether it is food or not if it’s an alien in a weird, unusual room. In this experiment, you will observe
    aliens interacting with novel objects to achieve an underlying goal. Pay attention to the role each object
    plays in reaching that outcome.</p>`,
    `<h2>Instructions</h2>
    <p>Please pay close attention to each video, since you will be tested on what you saw later on.</p>`,
  ],

  // FREE RECALL TEST, after each block of animations, before the recognition memory test (MEMORY_TEST): a new
  // alien (one not seen in any video, a different one each time) and N_STEPS text boxes, one per step, in which
  // participants write what this alien should do. First an instructions screen (INSTRUCTIONS_HTML + the alien),
  // then the test screen (PROMPT_HTML, the alien, the boxes). Every box must be filled in.
  // Saved with phase = "free_recall": block, recall_alien (style name), recall_robe_color, recall_step_1 ... _5.
  FREE_RECALL: {
    ENABLED: true,
    N_STEPS: 5,
    INSTRUCTIONS_HTML: `
      <h2>Memory test</h2>
      <p>This alien wants to also successfully complete the sequence of actions. On the next screen, describe what
      it should do for each step.</p>
      <p>If there are multiple options for what it can do for any step, list all of the options.</p>`,
    PROMPT_HTML: `
      <p>This alien wants to also successfully complete the sequence of actions. Describe what it should do for
      each step.</p>
      <p>If there are multiple options for what it can do for any step, list all of the options.</p>`,
  },

  // MEMORY TEST, after each block of animations (see N_BLOCKS), on that block's sequences only (hits and false
  // alarms). Each sequence is tested on ONE type, half of
  // the sequences each, crossed with the squash variations (each variation is tested on both types):
  //   action   - which squash variation the alien did; the lure shows one of the other three (picked at random)
  //   color    - the object's colour; the lure shows it in a shade of a colour family not used in that sequence
  // Every tested sequence gets two probes: the target (exactly what was shown) and a lure (only the tested feature
  // changed). Each probe shows the alien on its own with FOCUS_HTML for the tested type (which feature to pay
  // attention to), then a clip of just its squash scene, then asks QUESTION for that type (FOCUS_HTML repeated).
  // Within each block's test, the probes are in random order, with the types intermixed and never the same alien
  // twice in a row. INSTRUCTIONS_HTML comes before the first test, AGAIN_HTML before the later ones, and
  // NEXT_BLOCK_HTML after each test that is followed by more animations.
  // "Yes" to a target = hit, "Yes" to a lure = false alarm. Saved with phase = "memory_test".
  MEMORY_TEST: {
    ENABLED: true,
    INSTRUCTIONS_HTML: `
      <h2>Memory test</h2>
      <p>Now we will test your memory for the videos you just watched.</p>
      <p>Each time, you will first see one of the aliens. Then you will see a short clip of that alien squashing
      the square.</p>
      <p>Before each clip, we will tell you what to pay attention to: either <b>the alien's action</b> (how it
      squashed the square) or <b>the color of the object</b>. Some clips show the same action or color you saw with
      that alien. Others are different.</p>
      <p>Each time, say whether it is the same as what you saw with that alien.</p>`,
    AGAIN_HTML: `
      <h2>Memory test</h2>
      <p>Now we will test your memory for the videos you just watched (since the last memory test), in the same
      way as before.</p>
      <p>Each time, pay attention to what we ask you to (<b>the alien's action</b> or <b>the color of the
      object</b>) and say whether it is the same as what you saw with that alien.</p>`,
    NEXT_BLOCK_HTML: `
      <h2>More videos</h2>
      <p>That is the end of this memory test. Next, you will watch some more videos of the aliens.</p>
      <p>Please pay close attention to each video, since you will be tested on what you saw.</p>`,
    CUE_HTML: "<p>Remember the video you watched with <b>this alien</b>.</p>",
    // per test type: what to pay attention to (shown before the clip and with the question) and the question
    FOCUS_HTML: {
      action: "<p>This time, pay attention to <b>the alien's action</b>: how it squashes the square.</p>",
      color: "<p>This time, pay attention to <b>the color of the object</b>.</p>",
    },
    QUESTION: {
      action: "Is this the same action you saw this alien do?",
      color: "Is the object the same color as the one you saw with this alien?",
    },
    YES: "Yes, the same",
    NO: "No, different",
  },

  // Questions asked once at the end, after all the animations, one per page, each on a 1-7 scale.
  // [item_id, question, label for 1, label for 7, ask for an explanation?]. Higher numbers mean MORE of what the
  // question asks about, so Sequence_Clarity is the one item where a high score is good; reverse it if combining
  // items. A blank line in a question starts a new paragraph. With explanation = true, a required text box below
  // the scale asks participants to explain their answer. Saved as perception_item, perception_rating and
  // perception_explanation (one row per question).
  PERCEPTION_QUESTIONS: [
    ["Effort", "How much effort did you put into completing this task, on a scale from 1 to 7?\n\n(Note: Your answer will not affect the credit you receive for this study.)",
      "No effort at all", "A great deal of effort", false],
    ["Memory_Test_Difficulty", "Overall, how difficult were the memory tests, on a scale from 1 to 7?",
      "Very easy", "Very difficult", false],
    ["Study_Confusion", "Overall, how confusing was this study, on a scale from 1 to 7?",
      "Not at all confusing", "Extremely confusing", true],
    ["Sequence_Clarity", "How clearly did you understand what was happening in the sequences, on a scale from 1 to 7?",
      "Not at all clearly", "Very clearly", true],
  ],
  // Asked on the last page with a required text box (saved as additional_comments).
  ADDITIONAL_COMMENTS_QUESTION: "Is there anything else you would like to tell us or comment on about this study?",
};

// =============================================================================
// Setup
// =============================================================================
const params = new URLSearchParams(window.location.search);
const surveyCode = params.get("survey_code") || "";
const participantId =
  surveyCode || params.get("PROLIFIC_PID") || params.get("participant") || Math.random().toString(36).slice(2, 10);
// local test run: opened from this computer (file:// or a local server), or ?local=1
const localRun =
  params.get("local") === "1" || location.protocol === "file:" || ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
const completionUrl = localRun ? "" : CONFIG.COMPLETION_URL.replaceAll("%SURVEY_CODE%", encodeURIComponent(surveyCode));
const seed = params.has("seed") ? Number(params.get("seed")) : Math.floor(Math.random() * 2 ** 31);
const alienParam = AlienAnim.ALIENS_BY_NAME[params.get("alien")] ? params.get("alien") : null;
const saveLocally = localRun || !CONFIG.DATAPIPE_EXPERIMENT_ID;
// Study version (see CONFIG.VERSIONS): ?version=A / ?version=B forces one; otherwise it's picked at random from a
// hash of the participant ID, so each ID always gets the same version (e.g. if they reload) and the versions split
// about evenly across participants.
const versionNames = Object.keys(CONFIG.VERSIONS);
const hashString = (s) => {
  let h = 0x811c9dc5; // FNV-1a
  for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 0x01000193);
  return h >>> 0;
};
const version = versionNames.includes(params.get("version"))
  ? params.get("version")
  : versionNames[hashString(participantId) % versionNames.length];
const squashParam = AlienAnim.SQUASH_VARIATIONS.includes(params.get("squash")) ? params.get("squash") : null;
const testEach = params.has("test_each") ? params.get("test_each") === "1" : CONFIG.TEST_SHOW_EACH_VARIATION;
// test mode: no random trials, just the 12 test sequences (each squash variation x smallest / midpoint / largest)
const generated = AlienAnim.randomTrials(testEach ? 0 : CONFIG.N_TRIALS, seed, alienParam, {
  squashProbs: CONFIG.VERSIONS[version],
  squashExact: true,
  squash: squashParam,
  levels: testEach ? ["min", "mid", "max"] : [],
  extraAliens: CONFIG.N_BLOCKS, // new aliens for the free recall tests, one per block (see CONFIG.FREE_RECALL)
});
const recallAliens = generated.extraAliens;

// ---- blocks and memory-test types (see CONFIG.N_BLOCKS and CONFIG.MEMORY_TEST) ----
// Seeded by the participant's seed, so a session's blocks and test can be reproduced too.
const MEMORY_TYPES = ["action", "color"];
const memoryRng = AlienAnim.mulberry32(seed ^ 0x2545f491);
const shuffled = (arr) => {
  const a = arr.slice();
  for (let j = a.length - 1; j > 0; j--) {
    const k = Math.floor(memoryRng() * (j + 1));
    [a[j], a[k]] = [a[k], a[j]];
  }
  return a;
};
const nBlocks = Math.max(1, Math.min(CONFIG.N_BLOCKS, generated.length));
// Test type per sequence: the sequences grouped by squash variation (variations in random order, sequences in
// random order within each), the types dealt in a shuffled cycle, so each type gets half overall and every
// variation with 2 or more sequences is tested on both types (equally often when it has an even number). Within
// each variation the sequences are then grouped by type, and the whole list is dealt to the blocks in turn
// (starting at a random block): the blocks get equal numbers (within 1), and each variation x type is spread over
// the blocks as evenly as possible, e.g. 24 at 25% each = every block has 1 sequence of each variation x type.
const types = shuffled(MEMORY_TYPES);
let dealt = 0;
const typeOfGen = [];
const dealOrder = shuffled(AlienAnim.SQUASH_VARIATIONS).flatMap((v) => {
  const ids = shuffled(generated.map((t, i) => i).filter((i) => generated[i].squash === v));
  ids.forEach((i) => { typeOfGen[i] = types[dealt++ % types.length]; });
  return types.flatMap((ty) => ids.filter((i) => typeOfGen[i] === ty));
});
const firstBlock = Math.floor(memoryRng() * nBlocks);
const blockOfGen = [];
dealOrder.forEach((i, n) => { blockOfGen[i] = (firstBlock + n) % nBlocks; });
// test mode keeps its fixed order and is just cut into consecutive blocks
if (testEach) generated.forEach((t, i) => { blockOfGen[i] = Math.floor((i * nBlocks) / generated.length); });
// study order: block 1, then block 2, ...; random order within each block (fixed order in test mode)
const studyOrder = [...Array(nBlocks).keys()].flatMap((b) => {
  const ids = generated.map((t, i) => i).filter((i) => blockOfGen[i] === b);
  return testEach ? ids : shuffled(ids);
});
const trials = studyOrder.map((i) => ({ ...generated[i], block: blockOfGen[i] + 1, memory_type: typeOfGen[i] }));
const nTrials = trials.length;

// ---- memory test probes (see CONFIG.MEMORY_TEST): one memory test after each block, on that block's sequences ----
const buildProbes = () => {
  const blocks = [...Array(nBlocks).keys()].map((b) => {
    const probes = [];
    trials.forEach((t, i) => {
      if (t.block !== b + 1) return;
      const type = t.memory_type;
      const base = { trial_index: i, block: t.block, type, style: t.style, floor: t.floor, obj: t.obj, vary: t.vary, squash: t.squash };
      probes.push({ ...base, probe: "target" });
      const lure = { ...base, probe: "lure" };
      if (type === "action") {
        lure.squash = shuffled(AlienAnim.SQUASH_VARIATIONS.filter((v) => v !== t.squash))[0];
      } else {
        // a shade (same ranges as the object colours) of a family not used in this sequence (object, robe)
        const fam = shuffled(AlienAnim.COLOR_FAMILIES.filter((f) => ![t.obj.color_family, t.style.robe_family].includes(f)))[0];
        const { h, s: sat, l } = AlienAnim.OBJECT_HSL[fam];
        const u = (lo, hi) => lo + (hi - lo) * memoryRng();
        lure.obj = AlienAnim.makeObject("square", AlienAnim.hslHex((u(...h) + 360) % 360, u(...sat), u(...l)), t.obj.width, t.obj.height);
        lure.obj.color_family = fam;
      }
      probes.push(lure);
    });
    // random order within the block's test, never the same alien twice in a row (when possible)
    let best = shuffled(probes);
    for (let tries = 0; tries < 1000 && best.some((p, j) => j && p.trial_index === best[j - 1].trial_index); tries++) best = shuffled(probes);
    return best;
  });
  return blocks.flat();
};
const probes = CONFIG.MEMORY_TEST.ENABLED ? buildProbes() : [];
for (const v of AlienAnim.SQUASH_VARIATIONS) {
  const shown = trials.filter((t) => t.squash === v).length;
  if (probes.length && shown && shown < MEMORY_TYPES.length) console.warn(`only ${shown} "${v}" sequence(s): not every memory-test type can be tested on it; raise N_TRIALS`);
}

const jsPsych = initJsPsych({
  on_finish: () => {
    if (completionUrl) window.location.href = completionUrl;
  },
});
jsPsych.data.addProperties({
  participant_id: participantId,
  survey_code: surveyCode,
  seed,
  version,
  test_each: testEach,
  local_run: localRun,
  study_id: params.get("STUDY_ID") || "",
  session_id: params.get("SESSION_ID") || "",
  user_agent: navigator.userAgent,
});

// =============================================================================
// Custom plugin: plays one animation, ends when it has finished
// =============================================================================
// data columns for the trial's object (the same one in every scene): object_shape, object_color, object_color_family
const objectInfo = (obj) => ({ object_shape: obj.name, object_color: obj.color, object_color_family: obj.color_family });
// data columns for the variation factors (1 = the default look): object_size, push_dist, toss_height, toss_dist,
// squash_motion, squash_amount, peel_skin, peel_speed, end_antenna
const varyInfo = (vary) =>
  Object.fromEntries(Object.keys(vary).flatMap((a) => Object.entries(vary[a]).map(([k, v]) => [`${a}_${k}`, Math.round(v * 1000) / 1000])));

class AlienAnimationPlugin {
  static info = {
    name: "alien-animation",
    parameters: {
      // index into `trials`; the spec itself isn't passed as a parameter because jsPsych would
      // evaluate the functions inside it (obj.outline) as dynamic parameters and break them
      trial_index: { type: jsPsychModule.ParameterType.INT, default: undefined },
      // memory test: index into `probes` instead; plays only the squash scene of that probe
      probe_index: { type: jsPsychModule.ParameterType.INT, default: null },
    },
  };

  constructor(jsPsych) {
    this.jsPsych = jsPsych;
  }

  trial(display_element, trial) {
    if (trial.probe_index !== null) {
      // memory test clip: only the squash scene of the probe
      const { style, obj, floor, vary, squash } = probes[trial.probe_index];
      display_element.innerHTML = '<canvas id="anim-canvas"></canvas>';
      AlienAnim.play(display_element.querySelector("#anim-canvas"), style, obj, { floor, vary, squash, scenes: ["squash"] })
        .then(({ duration_s, frames }) => {
          display_element.innerHTML = "";
          this.jsPsych.finishTrial({ animation_duration_s: Math.round(duration_s * 1000) / 1000, animation_frames: frames });
        });
      return;
    }
    const { style, obj, floor, vary, squash, level } = trials[trial.trial_index];
    display_element.innerHTML = '<canvas id="anim-canvas"></canvas>';
    const canvas = display_element.querySelector("#anim-canvas");
    AlienAnim.play(canvas, style, obj, { floor, vary, squash }).then(({ duration_s, frames }) => {
      display_element.innerHTML = "";
      this.jsPsych.finishTrial({
        alien: style.name,
        robe_color: style.robe,
        robe_color_family: style.robe_family,
        tentacle: style.tentacle,
        face_width: style.face_w,
        face_length: style.face_h,
        squash_variation: squash,
        variation_level: level,
        ...objectInfo(obj),
        ...varyInfo(vary),
        animation_duration_s: Math.round(duration_s * 1000) / 1000,
        animation_frames: frames,
        mean_fps: Math.round((frames / duration_s) * 10) / 10,
      });
    });
  }
}

// =============================================================================
// Timeline
// =============================================================================
const timeline = [];

// ---- consent (Qualtrics form in a new tab; see CONFIG.QUALTRICS_CONSENT_URL) ----
// consent_done.html (the form's redirect target, same site) stores a flag in localStorage under
// consentKey. This page polls for it and unlocks "I agree". Fallback: the code shown on that page,
// which is the first 6 hex digits of SHA-256("<participant id>|<salt>").
const consentKey = `consent_done_${participantId}`;
const consentUrl = `${CONFIG.QUALTRICS_CONSENT_URL}?survey_code=${encodeURIComponent(participantId)}`;
const readConsentFlag = () => {
  try { return JSON.parse(localStorage.getItem(consentKey)); } catch (e) { return null; }
};
const consentCode = async () => {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${participantId}|${CONFIG.CONSENT_CODE_SALT}`));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 6).toUpperCase();
};
let consentOpenedAt = null;
let consentSignal = null; // "page" (flag from consent_done.html), "code" (typed in) or "local" (local test run)

timeline.push({
  type: jsPsychHtmlButtonResponse,
  stimulus: `<div class="study-text">${CONFIG.CONSENT_HTML}
    <ol>
      <li>Open the consent form. It opens in a new tab.<br>
        <a class="jspsych-btn" id="consent-open" href="${consentUrl}" target="_blank" rel="noopener"
          style="display:inline-block;text-decoration:none;margin-top:6px">Open the consent form</a></li>
      <li>Read the consent form, complete it and submit it. At the end it says that your consent has been recorded.</li>
      <li>Come back to this tab and click the button below.</li>
    </ol>
    <p id="consent-wait"><i>The button below works once the consent form has been submitted.</i></p>
    <p id="consent-code-box" hidden>Submitted the form but the button is still grey? Type the code shown at the
      end of the consent form: <input id="consent-code" size="8" maxlength="6" autocomplete="off"></p></div>`,
  choices: ["I completed the consent form and agree to take part"],
  data: { phase: "consent" },
  on_load: () => {
    // jsPsych 7 listens for clicks on a wrapper div around the button, so lock that too (jsPsych 8 has none)
    const btn = document.querySelector("#jspsych-html-button-response-btngroup button");
    const wrapper = document.getElementById("jspsych-html-button-response-button-0") || btn;
    const wait = document.getElementById("consent-wait");
    btn.disabled = true;
    wrapper.style.pointerEvents = "none";
    let timer = null;
    const unlock = (how) => {
      if (consentSignal) return;
      consentSignal = how;
      btn.disabled = false;
      wrapper.style.pointerEvents = "";
      wait.innerHTML = "<b>Thank you, we received your consent form. Please click the button below.</b>";
      document.getElementById("consent-code-box").hidden = true;
      clearInterval(timer);
      window.removeEventListener("storage", onStorage);
    };
    const check = () => { if (readConsentFlag()) unlock("page"); };
    const onStorage = (ev) => { if (ev.key === consentKey) check(); };
    // local test run: the Qualtrics form redirects to the live site, which can't reach this page, so don't wait
    if (localRun) {
      unlock("local");
      wait.innerHTML = "<b>Local test run: the consent form check is skipped.</b>";
      return;
    }
    window.addEventListener("storage", onStorage);
    timer = setInterval(check, 1000);
    check(); // already submitted (e.g. this page was reloaded)
    document.getElementById("consent-open").addEventListener("click", () => {
      consentOpenedAt = consentOpenedAt || Date.now();
      if (consentSignal) return;
      wait.innerHTML = "<i>Waiting for the consent form to be submitted&hellip;</i>";
      setTimeout(() => { if (!consentSignal) document.getElementById("consent-code-box").hidden = false; }, 30000);
    });
    document.getElementById("consent-code").addEventListener("input", async (ev) => {
      if (ev.target.value.trim().toUpperCase() === (await consentCode())) unlock("code");
    });
  },
  on_finish: (d) => {
    const flag = readConsentFlag();
    d.consent_form_opened = consentOpenedAt !== null;
    d.consent_form_ms = consentOpenedAt ? Date.now() - consentOpenedAt : null;
    d.consent_signal = consentSignal;
    d.qualtrics_response_id = flag ? flag.rid : null;
  },
});

CONFIG.INSTRUCTIONS_HTML.forEach((html, k, pages) => {
  timeline.push({
    type: jsPsychHtmlButtonResponse,
    stimulus: `<div class="study-text">${html}</div>`,
    choices: [k === pages.length - 1 ? "Start" : "Next"],
    data: { phase: "instructions", instructions_page: k + 1 },
  });
});

const escapeHtml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const round3 = (v) => Math.round(v * 1000) / 1000;

// Test runs only (?test_each=1 or a local test run): a second button on each "Animation N of M" page jumps
// straight to this block's memory tests; the block's remaining animations are skipped. Real participants never see it.
const canSkipVideos = testEach || localRun;
const videosSkipped = Array(nBlocks).fill(false);

// ---- the study: for each block (CONFIG.N_BLOCKS), its animations, then the memory test on them ----
for (let b = 1; b <= nBlocks; b++) {
  // before every block but the first: CONFIG.MEMORY_TEST.NEXT_BLOCK_HTML (only when there are memory tests)
  if (b > 1 && (probes.length || CONFIG.FREE_RECALL.ENABLED)) {
    timeline.push({
      type: jsPsychHtmlButtonResponse,
      stimulus: `<div class="study-text">${CONFIG.MEMORY_TEST.NEXT_BLOCK_HTML}</div>`,
      choices: ["Continue"],
      data: { phase: "next_block", block: b },
    });
  }

  trials.forEach((spec, i) => {
    if (spec.block !== b) return;
    const info = { phase: "trial", block: b, trial_number: i + 1, memory_type: probes.length ? spec.memory_type : null, alien: spec.style.name, robe_color: spec.style.robe, robe_color_family: spec.style.robe_family, tentacle: spec.style.tentacle, face_width: spec.style.face_w, face_length: spec.style.face_h, squash_variation: spec.squash, variation_level: spec.level, ...objectInfo(spec.obj), ...varyInfo(spec.vary) };
    timeline.push({
      conditional_function: () => !videosSkipped[b - 1],
      timeline: [
        {
          type: jsPsychHtmlButtonResponse,
          stimulus: `<p>Animation ${i + 1} of ${nTrials}</p>`,
          choices: canSkipVideos ? ["Play", "Skip to the memory test (test only)"] : ["Play"],
          data: { ...info, phase: "ready" },
          on_finish: (d) => {
            if (d.response === 1) videosSkipped[b - 1] = d.skipped_to_memory_test = true;
          },
        },
        { timeline: [{ type: AlienAnimationPlugin, trial_index: i, data: info }], conditional_function: () => !videosSkipped[b - 1] },
      ],
    });
  });

  // ---- free recall test (CONFIG.FREE_RECALL): a new alien, what should it do in each step? ----
  if (CONFIG.FREE_RECALL.ENABLED) {
    const alien = recallAliens[b - 1];
    const alienHtml = (id) => `<div class="recall-alien"><canvas id="${id}"></canvas></div>`;
    const recallInfo = { block: b, recall_alien: alien.name, recall_robe_color: alien.robe, recall_robe_color_family: alien.robe_family };
    timeline.push({
      type: jsPsychHtmlButtonResponse,
      stimulus: `<div class="study-text">${CONFIG.FREE_RECALL.INSTRUCTIONS_HTML}</div>${alienHtml("recall-alien-intro")}`,
      choices: ["Start"],
      data: { ...recallInfo, phase: "free_recall_instructions" },
      on_load: () => AlienAnim.drawAlien(document.getElementById("recall-alien-intro"), alien),
    });
    const boxes = [...Array(CONFIG.FREE_RECALL.N_STEPS).keys()].map((k) =>
      `<label class="recall-step"><b>Step ${k + 1}</b><textarea name="step_${k + 1}" rows="7" required></textarea></label>`).join("");
    timeline.push({
      type: jsPsychSurveyHtmlForm,
      preamble: `<div class="study-text">${CONFIG.FREE_RECALL.PROMPT_HTML}</div>${alienHtml("recall-alien")}`,
      html: `<div class="recall-steps">${boxes}</div>`,
      button_label: "Submit",
      data: { ...recallInfo, phase: "free_recall" },
      on_load: () => AlienAnim.drawAlien(document.getElementById("recall-alien"), alien),
      on_finish: (d) => {
        for (let k = 1; k <= CONFIG.FREE_RECALL.N_STEPS; k++) d[`recall_step_${k}`] = (d.response[`step_${k}`] || "").trim();
      },
    });
  }

  // ---- memory test on this block's sequences (CONFIG.MEMORY_TEST) ----
  const blockProbes = probes.map((p, j) => ({ p, j })).filter(({ p }) => p.block === b);
  if (!blockProbes.length) continue;
  timeline.push({
    type: jsPsychHtmlButtonResponse,
    stimulus: `<div class="study-text">${b === 1 ? CONFIG.MEMORY_TEST.INSTRUCTIONS_HTML : CONFIG.MEMORY_TEST.AGAIN_HTML}</div>`,
    choices: ["Start the memory test"],
    data: { phase: "memory_instructions", block: b },
  });
  blockProbes.forEach(({ p, j }, k) => {
    const t = trials[p.trial_index];
    const info = {
      block: p.block,
      memory_probe_number: k + 1,     // within this block's memory test
      trial_number: p.trial_index + 1, // the sequence being tested (its number in the study order)
      memory_type: p.type,             // action / color
      probe_type: p.probe,             // target / lure
      alien: t.style.name, robe_color: t.style.robe, robe_color_family: t.style.robe_family,
      tentacle: t.style.tentacle, face_width: t.style.face_w, face_length: t.style.face_h,
      // what the sequence showed ...
      squash_variation: t.squash, object_color: t.obj.color, object_color_family: t.obj.color_family,
      squash_amount: round3(t.vary.squash.amount), squash_motion: round3(t.vary.squash.motion),
      // ... and what this probe shows (the same, except the tested feature on a lure)
      probe_squash_variation: p.squash, probe_object_color: p.obj.color, probe_object_color_family: p.obj.color_family,
      probe_squash_amount: round3(p.vary.squash.amount), probe_squash_motion: round3(p.vary.squash.motion),
    };
    // the alien on its own, as the cue
    timeline.push({
      type: jsPsychHtmlButtonResponse,
      stimulus: `<p>Memory test ${k + 1} of ${blockProbes.length}</p>${CONFIG.MEMORY_TEST.CUE_HTML}<canvas class="anim-canvas" id="alien-cue"></canvas>${CONFIG.MEMORY_TEST.FOCUS_HTML[p.type]}`,
      choices: ["Play the clip"],
      data: { ...info, phase: "memory_cue" },
      on_load: () => AlienAnim.drawAlien(document.getElementById("alien-cue"), p.style, p.floor),
    });
    // a clip of the squash scene, then the question
    timeline.push({ type: AlienAnimationPlugin, trial_index: p.trial_index, probe_index: j, data: { ...info, phase: "memory_clip" } });
    timeline.push({
      type: jsPsychHtmlButtonResponse,
      stimulus: `${CONFIG.MEMORY_TEST.FOCUS_HTML[p.type]}<p><b>${escapeHtml(CONFIG.MEMORY_TEST.QUESTION[p.type])}</b></p>`,
      choices: [CONFIG.MEMORY_TEST.YES, CONFIG.MEMORY_TEST.NO],
      data: { ...info, phase: "memory_test" },
      on_finish: (d) => {
        d.said_same = d.response === 0; // the first button = "same"
        d.correct = d.said_same === (p.probe === "target");
        d.memory_outcome = p.probe === "target"
          ? (d.said_same ? "hit" : "miss")
          : (d.said_same ? "false_alarm" : "correct_rejection");
      },
    });
  });
}

// ---- end-of-study questions (CONFIG.PERCEPTION_QUESTIONS, then CONFIG.ADDITIONAL_COMMENTS_QUESTION) ----
const paragraphs = (s) => s.split(/\n\s*\n/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("");

CONFIG.PERCEPTION_QUESTIONS.forEach(([item, question, lowLabel, highLabel, explain], i) => {
  const points = [1, 2, 3, 4, 5, 6, 7]
    .map((n) => `<label class="likert-point"><span>${n}</span><input type="radio" name="rating" value="${n}" required></label>`)
    .join("");
  timeline.push({
    type: jsPsychSurveyHtmlForm,
    preamble: `<div class="study-text">${paragraphs(question)}</div>`,
    html: `<div class="likert">
        <div class="likert-points">${points}</div>
        <div class="likert-ends"><span>1 = ${escapeHtml(lowLabel)}</span><span>7 = ${escapeHtml(highLabel)}</span></div>
      </div>
      ${explain ? `<div class="study-text"><p><label for="explanation">Please explain your answer:</label></p>
        <textarea id="explanation" name="explanation" rows="4" required></textarea></div>` : ""}`,
    button_label: "Continue",
    data: { phase: "perception", perception_item: item, perception_number: i + 1 },
    on_finish: (d) => {
      d.perception_rating = Number(d.response.rating);
      d.perception_explanation = explain ? d.response.explanation.trim() : null;
    },
  });
});

timeline.push({
  type: jsPsychSurveyHtmlForm,
  preamble: `<div class="study-text">${paragraphs(CONFIG.ADDITIONAL_COMMENTS_QUESTION)}</div>`,
  html: `<div class="study-text"><textarea name="additional_comments" rows="6" aria-label="Additional comments" required></textarea>
    <p><i>If there is nothing to add, please type &ldquo;none&rdquo;.</i></p></div>`,
  button_label: "Continue",
  data: { phase: "additional_comments" },
  on_finish: (d) => { d.additional_comments = d.response.additional_comments.trim(); },
});

// save data
if (saveLocally) {
  timeline.push({
    type: jsPsychHtmlButtonResponse,
    stimulus: localRun
      ? "<p>Local test run: the data will download to this computer as a CSV (nothing is sent to DataPipe).</p>"
      : "<p>Test mode: no DataPipe ID is set, so the data will download to this computer as a CSV.</p>",
    choices: ["Download data"],
    on_finish: () => jsPsych.data.get().localSave("csv", `alien_actions_${participantId}.csv`),
  });
} else {
  timeline.push({
    type: jsPsychHtmlButtonResponse,
    stimulus: "<p>Saving your responses&hellip;</p>",
    choices: [],
    on_load: () => {
      const data = jsPsych.data.get().csv();
      const send = (attempt) =>
        fetch("https://pipe.jspsych.org/api/data/", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "*/*" },
          body: JSON.stringify({
            experimentID: CONFIG.DATAPIPE_EXPERIMENT_ID,
            filename: `${participantId}_${Date.now()}.csv`,
            data,
          }),
        })
          .then((r) => { if (!r.ok) throw new Error(r.status); })
          .catch((e) => (attempt < 3 ? new Promise((ok) => setTimeout(ok, 1500)).then(() => send(attempt + 1)) : Promise.reject(e)));
      send(1)
        .then(() => jsPsych.finishTrial({ phase: "save", saved: true }))
        .catch(() => {
          // last resort: let the participant download the file so nothing is lost
          jsPsych.getDisplayElement().innerHTML =
            "<p>Sorry, your responses could not be uploaded. Please download them and send the file to the researcher.</p>" +
            '<button class="jspsych-btn" id="dl">Download data</button>';
          document.getElementById("dl").onclick = () => {
            jsPsych.data.get().localSave("csv", `alien_actions_${participantId}.csv`);
            jsPsych.finishTrial({ phase: "save", saved: false });
          };
        });
    },
  });
}

timeline.push({
  type: jsPsychHtmlButtonResponse,
  stimulus: completionUrl
    ? "<p>Thank you! Click below to return to the study platform and record your completion.</p>"
    : "<p>Thank you for taking part! You can now close this window.</p>",
  choices: completionUrl ? ["Finish"] : [],
  data: { phase: "end" },
});

jsPsych.run(timeline);
