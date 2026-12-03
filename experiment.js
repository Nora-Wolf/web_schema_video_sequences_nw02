/*
 * Online study: participants watch the alien animations and answer a question after each one.
 *
 * Edit the CONFIG block below; everything else can stay as is.
 *
 * URL parameters (all optional):
 *   ?survey_code=...   SONA's unique participant code (SONA fills it in, see README); used as the
 *                      participant ID and passed back to SONA on the completion link
 *   ?PROLIFIC_PID=...  or  ?participant=...   participant ID, saved with the data
 *   ?seed=123          reproduce a participant's exact pairings (the seed is saved with the data)
 *   ?alien=crimson     use one alien style (collar, trim, shape) for every trial; the robe colour is still random
 *   ?push=glide        push style in "1. Push": arms (default, feet planted) or glide (alien slides along)
 *   ?jump=slight       show one jump & squash variation in every trial (typical, slight, alternative or
 *                      inconsistent) instead of drawing it with CONFIG.JUMP_VARIATION_PROBS; for testing
 *   ?end=full          show this version of the end result (short or full) instead of CONFIG.END_VERSION; for testing
 *   ?local=1           download the data as a CSV at the end instead of sending it to DataPipe
 */

// =============================================================================
// CONFIG
// =============================================================================
const CONFIG = {
  N_TRIALS: 4,

  // Chance of each version of the "3. Jump & squash" scene, drawn independently for every trial.
  // These are relative weights, so they don't have to add up to 1 (e.g. 3/1/1/1 = 50%/16.7%/16.7%/16.7%).
  // Set one to 0 to never show it. The version shown is saved in the data as jump_variation.
  JUMP_VARIATION_PROBS: {
    typical: 0.25,      // walks in, jumps onto the square from a distance and squashes it flat
    slight: 0.25,       // walks in, takes a few steps closer, hops onto the square and squashes it flat
    alternative: 0.25,  // walks in, grabs the square's side and pulls it out wider and flatter
    inconsistent: 0.25, // walks in, grabs the square's side and tips it over towards the viewer
  },

  // Which version of the end result (all four objects built into a hovercraft) to show in every trial:
  //   "short" - the hexagon is pushed over to the circle, then the square and triangle are carried over
  //   "full"  - the original: all three pieces carried over one by one, with turns and pauses
  // The version shown is saved in the data as end_version.
  END_VERSION: "short",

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

  // PLACEHOLDER: the question asked after every animation. Replace it once the design is decided.
  RESPONSE_PROMPT: "In your own words, describe what happened in the animation.",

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
    <p>In this study you will watch short animations of a cartoon alien interacting with an object and
    answer a question after each one.</p>`,

  INSTRUCTIONS_HTML: `
    <h2>Instructions</h2>
    <p>You will watch {N} short animations of a cartoon alien interacting with an object.
    Please watch each one carefully.</p>
    <p>After each animation you will be asked a short question about it.</p>`,
};

// =============================================================================
// Setup
// =============================================================================
const params = new URLSearchParams(window.location.search);
const surveyCode = params.get("survey_code") || "";
const participantId =
  surveyCode || params.get("PROLIFIC_PID") || params.get("participant") || Math.random().toString(36).slice(2, 10);
const completionUrl = CONFIG.COMPLETION_URL.replaceAll("%SURVEY_CODE%", encodeURIComponent(surveyCode));
const seed = params.has("seed") ? Number(params.get("seed")) : Math.floor(Math.random() * 2 ** 31);
const alienParam = AlienAnim.ALIENS_BY_NAME[params.get("alien")] ? params.get("alien") : null;
const pushStyle = params.get("push") === "glide" ? "glide" : "arms";
const saveLocally = params.get("local") === "1" || !CONFIG.DATAPIPE_EXPERIMENT_ID;
const jumpParam = AlienAnim.JUMP_VARIATIONS.includes(params.get("jump")) ? params.get("jump") : null;
const endVersion = AlienAnim.END_VERSIONS.includes(params.get("end")) ? params.get("end") : CONFIG.END_VERSION;
const trials = AlienAnim.randomTrials(CONFIG.N_TRIALS, seed, alienParam, {
  jumpProbs: CONFIG.JUMP_VARIATION_PROBS,
  jump: jumpParam,
});

const jsPsych = initJsPsych({
  on_finish: () => {
    if (completionUrl) window.location.href = completionUrl;
  },
});
jsPsych.data.addProperties({
  participant_id: participantId,
  survey_code: surveyCode,
  seed,
  push_style: pushStyle,
  end_version: endVersion,
  study_id: params.get("STUDY_ID") || "",
  session_id: params.get("SESSION_ID") || "",
  user_agent: navigator.userAgent,
});

// =============================================================================
// Custom plugin: plays one animation, ends when it has finished
// =============================================================================
// data columns for a trial's objects: toss_shape, toss_color, toss_color_family, jump_shape, ...
const objectInfo = (objs) =>
  Object.fromEntries(AlienAnim.ACTIONS.flatMap((a) => [
    [`${a}_shape`, objs[a].name], [`${a}_color`, objs[a].color], [`${a}_color_family`, objs[a].color_family],
  ]));
// data columns for each scene's floor: toss_floor, jump_floor, push_floor, peel_floor, end_floor
const floorInfo = (floors) => Object.fromEntries(AlienAnim.SCENES.map((sc) => [`${sc}_floor`, floors[sc]]));
// data columns for each action's variation factors (1 = the default look): toss_size, toss_height, jump_squash, ...
const varyInfo = (vary) =>
  Object.fromEntries(AlienAnim.ACTIONS.flatMap((a) => Object.entries(vary[a]).map(([k, v]) => [`${a}_${k}`, Math.round(v * 1000) / 1000])));

class AlienAnimationPlugin {
  static info = {
    name: "alien-animation",
    parameters: {
      // index into `trials`; the spec itself isn't passed as a parameter because jsPsych would
      // evaluate the functions inside it (objs.*.outline) as dynamic parameters and break them
      trial_index: { type: jsPsychModule.ParameterType.INT, default: undefined },
    },
  };

  constructor(jsPsych) {
    this.jsPsych = jsPsych;
  }

  trial(display_element, trial) {
    const { style, objs, floors, vary, jump } = trials[trial.trial_index];
    display_element.innerHTML = '<canvas id="anim-canvas"></canvas>';
    const canvas = display_element.querySelector("#anim-canvas");
    AlienAnim.play(canvas, style, objs, { push: pushStyle, floors, vary, jump, end: endVersion }).then(({ duration_s, frames }) => {
      display_element.innerHTML = "";
      this.jsPsych.finishTrial({
        alien: style.name,
        robe_color: style.robe,
        robe_color_family: style.robe_family,
        jump_variation: jump,
        ...objectInfo(objs),
        ...floorInfo(floors),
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
let consentSignal = null; // "page" (flag from consent_done.html) or "code" (typed in)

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
  stimulus: `<div class="study-text">${CONFIG.INSTRUCTIONS_HTML.replace("{N}", CONFIG.N_TRIALS)}</div>`,
  choices: ["Start"],
  data: { phase: "instructions" },
});

trials.forEach((spec, i) => {
  const info = { phase: "trial", trial_number: i + 1, alien: spec.style.name, robe_color: spec.style.robe, robe_color_family: spec.style.robe_family, jump_variation: spec.jump, ...objectInfo(spec.objs), ...floorInfo(spec.floors), ...varyInfo(spec.vary) };
  timeline.push({
    type: jsPsychHtmlButtonResponse,
    stimulus: `<p>Animation ${i + 1} of ${CONFIG.N_TRIALS}</p>`,
    choices: ["Play"],
    data: { ...info, phase: "ready" },
  });
  timeline.push({ type: AlienAnimationPlugin, trial_index: i, data: info });
  timeline.push({
    type: jsPsychSurveyText,
    questions: [{ prompt: CONFIG.RESPONSE_PROMPT, rows: 4, columns: 60, required: true, name: "response" }],
    data: { ...info, phase: "response" },
  });
});

// save data
if (saveLocally) {
  timeline.push({
    type: jsPsychHtmlButtonResponse,
    stimulus: "<p>Test mode: no DataPipe ID is set, so the data will download to this computer as a CSV.</p>",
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
