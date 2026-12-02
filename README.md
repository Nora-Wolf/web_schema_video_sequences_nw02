# Online version of the alien actions study

A browser port of `../simple_actions.py` wrapped in a [jsPsych](https://www.jspsych.org) experiment.
Each participant gets their own random alien/object/colour pairings, drawn from a seed that is
saved with the data, so any session can be replayed.

| File | What it is |
|---|---|
| `index.html` | The page participants open |
| `animation.js` | The puppet, objects and timeline, ported line by line from the Python script |
| `experiment.js` | The study: consent, instructions, trials, saving data. **Edit the `CONFIG` block at the top.** |

## Try it locally
Open `index.html` in a browser. Useful URL parameters: `?labels=1` shows the action labels,
`?seed=5` repeats a set of pairings, and `?alien=crimson` fixes the robe style.
With no DataPipe ID set, the data downloads as a CSV at the end.

## Before you collect data
1. Replace `CONSENT_HTML` with your IRB-approved text and `RESPONSE_PROMPT` with your real question.
2. **Data storage:** create a free [DataPipe](https://pipe.jspsych.org) experiment linked to an OSF
   project. Paste its ID into `DATAPIPE_EXPERIMENT_ID` and enable data collection in DataPipe.
   Each participant's data then arrives in OSF as a CSV file.
3. **Recruitment (SONA):** paste this into the study's **Study URL** field:
   `https://nora-wolf.github.io/schema_project_2/web/index.html?survey_code=%SURVEY_CODE%`
   SONA replaces `%SURVEY_CODE%` with each participant's unique code, which is saved as `participant_id`
   and `survey_code` in the data. To grant credit automatically, set `COMPLETION_URL` to SONA's
   client-side completion URL with `%SURVEY_CODE%` in place of `XXXX` (see the comment in `experiment.js`).
4. **Recruitment (Prolific):** for Prolific, set `COMPLETION_URL` to your completion link. Then use this
   study URL in Prolific: `https://…/index.html?PROLIFIC_PID={{%PROLIFIC_PID%}}&STUDY_ID={{%STUDY_ID%}}&SESSION_ID={{%SESSION_ID%}}`

## Get a link (GitHub Pages, free)
1. Push this repo to GitHub.
2. Go to **Settings → Pages → Build and deployment**, set Source to *Deploy from a branch*, choose `main` / `/ (root)`, and save.
3. After a minute, the study is live at `https://<your-username>.github.io/<repo-name>/web/`.

As an alternative, [Cognition.run](https://www.cognition.run) hosts jsPsych studies and stores the data for you.
Paste in `animation.js` and `experiment.js`, then add the two plugin script URLs from `index.html`.

## Keeping it in sync with the Python script
`animation.js` mirrors `simple_actions.py` function for function. If you change poses, timings or
robe styles in Python, make the same edit in JS. A numerical check during the port matched the
Python output to within 1e-15.
