# Online version of the alien actions study

A browser port of `../simple_actions.py` wrapped in a [jsPsych](https://www.jspsych.org) experiment.
Each participant gets their own random alien/object/colour pairings, drawn from a seed that is
saved with the data, so any session can be replayed.

| File | What it is |
|---|---|
| `index.html` | The page participants open |
| `animation.js` | The puppet, objects and timeline, ported line by line from the Python script |
| `experiment.js` | The study: consent, instructions, trials, saving data. **Edit the `CONFIG` block at the top.** |
| `consent_done.html` | Page the Qualtrics consent form redirects to; it unlocks "I agree" in the study tab |

## Try it locally
Open `index.html` in a browser. Useful URL parameters: `?labels=1` shows the action labels,
`?seed=5` repeats a set of pairings, and `?alien=crimson` fixes the robe style.
With no DataPipe ID set, the data downloads as a CSV at the end.

## Before you collect data
1. Replace `RESPONSE_PROMPT` with your real question.
   **Consent** is given on the Qualtrics form in `QUALTRICS_CONSENT_URL`, which opens in a new tab with
   `?survey_code=<participant id>`. In Qualtrics: (a) Survey Flow → add an Embedded Data field `survey_code`
   at the top, with its value left blank; (b) End of Survey → Redirect to a URL:
   `https://nora-wolf.github.io/web_schema_video_sequences_nw02/consent_done.html?pid=${e://Field/survey_code}&rid=${e://Field/ResponseID}`.
   "I agree" in the study unlocks only after that page loads. If it doesn't unlock, participants can type the
   6-character code shown on `consent_done.html`.
2. **Data storage:** create a free [DataPipe](https://pipe.jspsych.org) experiment linked to an OSF
   project. Paste its ID into `DATAPIPE_EXPERIMENT_ID` and enable data collection in DataPipe.
   Each participant's data then arrives in OSF as a CSV file.
3. **Recruitment (SONA):** paste this into the study's **Study URL** field:
   `https://nora-wolf.github.io/web_schema_video_sequences_nw02/index.html?survey_code=%SURVEY_CODE%`
   SONA replaces `%SURVEY_CODE%` with each participant's unique code, which is saved as `participant_id`
   and `survey_code` in the data. To grant credit automatically, set `COMPLETION_URL` to SONA's
   client-side completion URL with `%SURVEY_CODE%` in place of `XXXX` (see the comment in `experiment.js`).
4. **Recruitment (Prolific):** for Prolific, set `COMPLETION_URL` to your completion link. Then use this
   study URL in Prolific: `https://nora-wolf.github.io/web_schema_video_sequences_nw02/index.html?PROLIFIC_PID={{%PROLIFIC_PID%}}&STUDY_ID={{%STUDY_ID%}}&SESSION_ID={{%SESSION_ID%}}`

## Hosting (GitHub Pages)
The study is live at **https://nora-wolf.github.io/web_schema_video_sequences_nw02/**.

It's served from the public repo `Nora-Wolf/web_schema_video_sequences_nw02`, which is this folder.
To publish changes, commit them and run `git push` from this folder. After a minute, GitHub Pages
picks up the change.

## Keeping it in sync with the Python script
`animation.js` mirrors `simple_actions.py` function for function. If you change poses, timings or
robe styles in Python, make the same edit in JS. A numerical check during the port matched the
Python output to within 1e-15.
