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
 *   ?alien=crimson     use one alien style (collar, trim, shape) for every trial; the robe colour is still random
 *   ?squash=slight     show one squash variation in every trial (typical, slight, alternative or
 *                      inconsistent) instead of drawing it with CONFIG.SQUASH_VARIATION_PROBS; for testing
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
  N_TRIALS: 4,

  // Chance of each version of the "3. Squash" scene, drawn independently for every trial.
  // These are relative weights, so they don't have to add up to 1 (e.g. 3/1/1/1 = 50%/16.7%/16.7%/16.7%).
  // Set one to 0 to never show it. The version shown is saved in the data as squash_variation.
  SQUASH_VARIATION_PROBS: {
    typical: 0.25,      // jumps onto the square from a distance and squashes it flat
    slight: 0.25,       // takes a few steps closer, hops onto the square and squashes it flat
    alternative: 0.25,  // grabs the square by each end, lifts it and pulls the ends apart (wider and flatter)
    inconsistent: 0.25, // steps up to the square, grabs its side and tips it over towards the viewer
  },

  // TEST SETTING. true = instead of random trials, show 12: for each squash version in turn (typical, slight,
  // alternative, inconsistent), every variation (object size, push distance, toss height and distance, squash
  // movement and amount, peel skin and speed, tentacle) at its smallest (-40%), then at the midpoint, then at its
  // largest (+40%). Saved as variation_level = min / mid / max. N_TRIALS, SQUASH_VARIATION_PROBS and ?squash= are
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

  // Shown after the consent form, before the first animation.
  INSTRUCTIONS_HTML: `
    <h2>Instructions</h2>
    <p>In this study, you will be learning about what typically happens on an alien planet. The aliens will
    interact with objects in their environment to complete a specific goal. Your objective is to figure out the
    sequence of steps needed to achieve this goal.</p>
    <p>Imagine watching someone prepare a meal in a kitchen full of unfamiliar gadgets. Even if you don’t
    recognize the specific tools, you would notice that certain tools are used to chop, others to heat, and
    others to store—all working towards preparing the food in a certain way, though you might even not know
    whether it is food or not if it’s an alien in a weird, unusual room. In this experiment, you will observe
    aliens interacting with novel objects to achieve an underlying goal. Pay attention to the role each object
    plays in reaching that outcome.</p>
    <p>Please pay close attention to each video, since you will be tested on what you saw later on.</p>`,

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
const squashParam = AlienAnim.SQUASH_VARIATIONS.includes(params.get("squash")) ? params.get("squash") : null;
const testEach = params.has("test_each") ? params.get("test_each") === "1" : CONFIG.TEST_SHOW_EACH_VARIATION;
// test mode: no random trials, just the 12 test sequences (each squash variation x smallest / midpoint / largest)
const trials = AlienAnim.randomTrials(testEach ? 0 : CONFIG.N_TRIALS, seed, alienParam, {
  squashProbs: CONFIG.SQUASH_VARIATION_PROBS,
  squash: squashParam,
  levels: testEach ? ["min", "mid", "max"] : [],
});
const nTrials = trials.length;

const jsPsych = initJsPsych({
  on_finish: () => {
    if (completionUrl) window.location.href = completionUrl;
  },
});
jsPsych.data.addProperties({
  participant_id: participantId,
  survey_code: surveyCode,
  seed,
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
// data columns for the floor colour (the same in every scene) and its colour family
const floorInfo = (floor, family) => ({ floor_color: floor, floor_color_family: family });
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
    },
  };

  constructor(jsPsych) {
    this.jsPsych = jsPsych;
  }

  trial(display_element, trial) {
    const { style, obj, floor, floor_family, vary, squash, level } = trials[trial.trial_index];
    display_element.innerHTML = '<canvas id="anim-canvas"></canvas>';
    const canvas = display_element.querySelector("#anim-canvas");
    AlienAnim.play(canvas, style, obj, { floor, vary, squash }).then(({ duration_s, frames }) => {
      display_element.innerHTML = "";
      this.jsPsych.finishTrial({
        alien: style.name,
        robe_color: style.robe,
        robe_color_family: style.robe_family,
        squash_variation: squash,
        variation_level: level,
        ...objectInfo(obj),
        ...floorInfo(floor, floor_family),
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

timeline.push({
  type: jsPsychHtmlButtonResponse,
  stimulus: `<div class="study-text">${CONFIG.INSTRUCTIONS_HTML}</div>`,
  choices: ["Start"],
  data: { phase: "instructions" },
});

trials.forEach((spec, i) => {
  const info = { phase: "trial", trial_number: i + 1, alien: spec.style.name, robe_color: spec.style.robe, robe_color_family: spec.style.robe_family, squash_variation: spec.squash, variation_level: spec.level, ...objectInfo(spec.obj), ...floorInfo(spec.floor, spec.floor_family), ...varyInfo(spec.vary) };
  timeline.push({
    type: jsPsychHtmlButtonResponse,
    stimulus: `<p>Animation ${i + 1} of ${nTrials}</p>`,
    choices: ["Play"],
    data: { ...info, phase: "ready" },
  });
  timeline.push({ type: AlienAnimationPlugin, trial_index: i, data: info });
});

// ---- end-of-study questions (CONFIG.PERCEPTION_QUESTIONS, then CONFIG.ADDITIONAL_COMMENTS_QUESTION) ----
const escapeHtml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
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
