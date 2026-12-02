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
 *   ?alien=crimson     use one robe style for every trial
 *   ?labels=1          show object name / action / alien name above the animation (for piloting)
 *   ?local=1           download the data as a CSV at the end instead of sending it to DataPipe
 */

// =============================================================================
// CONFIG
// =============================================================================
const CONFIG = {
  N_TRIALS: 4,

  // DataPipe (https://pipe.jspsych.org) sends each participant's CSV to your OSF project.
  // Paste your experiment ID here. Leave it empty to download the CSV in the browser instead (for testing).
  DATAPIPE_EXPERIMENT_ID: "",

  // Where to send participants when they finish. Any %SURVEY_CODE% in it is replaced with the participant's
  // SONA survey code, so SONA can grant credit automatically. For SONA, copy the "client-side completion URL"
  // from the study's Website page and put %SURVEY_CODE% where it says XXXX, e.g.
  //   "https://<school>.sona-systems.com/webstudy_credit.aspx?experiment_id=123&credit_token=abc&survey_code=%SURVEY_CODE%"
  // For Prolific: "https://app.prolific.com/submissions/complete?cc=XXXX".
  // Leave it empty to just show a thank-you message.
  COMPLETION_URL: "",

  // PLACEHOLDER: the question asked after every animation. Replace it once the design is decided.
  RESPONSE_PROMPT: "In your own words, describe what happened in the animation.",

  CONSENT_HTML: `
    <h2>Consent to participate</h2>
    <p>PLACEHOLDER: replace this with your IRB-approved consent text (study purpose, procedures,
    duration, risks, compensation, confidentiality, voluntary participation and contact information).</p>
    <p>By clicking "I agree" you confirm that you are at least 18 years old and agree to take part.</p>`,

  INSTRUCTIONS_HTML: `
    <h2>Instructions</h2>
    <p>You will watch {N} short animations of a cartoon alien interacting with an object.
    Each animation lasts about 20 seconds. Please watch each one carefully.</p>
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
const showLabels = params.get("labels") === "1";
const saveLocally = params.get("local") === "1" || !CONFIG.DATAPIPE_EXPERIMENT_ID;
const trials = AlienAnim.randomTrials(CONFIG.N_TRIALS, seed, alienParam);

const jsPsych = initJsPsych({
  on_finish: () => {
    if (completionUrl) window.location.href = completionUrl;
  },
});
jsPsych.data.addProperties({
  participant_id: participantId,
  survey_code: surveyCode,
  seed,
  study_id: params.get("STUDY_ID") || "",
  session_id: params.get("SESSION_ID") || "",
  user_agent: navigator.userAgent,
});

// =============================================================================
// Custom plugin: plays one animation, ends when it has finished
// =============================================================================
class AlienAnimationPlugin {
  static info = {
    name: "alien-animation",
    parameters: {
      // index into `trials`; the spec itself isn't passed as a parameter because jsPsych would
      // evaluate the functions inside it (obj.outline) as dynamic parameters and break them
      trial_index: { type: jsPsychModule.ParameterType.INT, default: undefined },
      show_labels: { type: jsPsychModule.ParameterType.BOOL, default: false },
    },
  };

  constructor(jsPsych) {
    this.jsPsych = jsPsych;
  }

  trial(display_element, trial) {
    const { style, obj } = trials[trial.trial_index];
    display_element.innerHTML = '<canvas id="anim-canvas"></canvas>';
    const canvas = display_element.querySelector("#anim-canvas");
    AlienAnim.play(canvas, style, obj, { showLabels: trial.show_labels }).then(({ duration_s, frames }) => {
      display_element.innerHTML = "";
      this.jsPsych.finishTrial({
        alien: style.name,
        object_shape: obj.name,
        object_color: obj.color,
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

timeline.push({
  type: jsPsychHtmlButtonResponse,
  stimulus: `<div class="study-text">${CONFIG.CONSENT_HTML}</div>`,
  choices: ["I agree"],
  data: { phase: "consent" },
});

timeline.push({
  type: jsPsychHtmlButtonResponse,
  stimulus: `<div class="study-text">${CONFIG.INSTRUCTIONS_HTML.replace("{N}", CONFIG.N_TRIALS)}</div>`,
  choices: ["Start"],
  data: { phase: "instructions" },
});

trials.forEach((spec, i) => {
  const info = { phase: "trial", trial_number: i + 1, alien: spec.style.name, object_shape: spec.obj.name, object_color: spec.obj.color };
  timeline.push({
    type: jsPsychHtmlButtonResponse,
    stimulus: `<p>Animation ${i + 1} of ${CONFIG.N_TRIALS}</p>`,
    choices: ["Play"],
    data: { ...info, phase: "ready" },
  });
  timeline.push({ type: AlienAnimationPlugin, trial_index: i, show_labels: showLabels, data: info });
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
