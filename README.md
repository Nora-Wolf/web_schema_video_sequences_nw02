# Online version of the alien actions study

An animated alien actions study, run in the browser as a [jsPsych](https://www.jspsych.org) experiment.
Each participant gets their own random alien/object/colour pairings, drawn from a seed that is
saved with the data, so any session can be replayed.

Each participant is assigned **version A** (the four squash variations 25% each) or **version B** (50% typical,
the other three 16.7% each) at random from their participant ID, so the same ID always gets the same version.
The proportions are `VERSIONS` in the `CONFIG` block; the version is saved as `version`. Add `?version=A` or
`?version=B` to the URL to force one when testing.

| File | What it is |
|---|---|
| `index.html` | The page participants open |
| `animation.js` | The puppet, objects and timeline of actions |
| `experiment.js` | The study: consent, instructions, trials, saving data. **Edit the `CONFIG` block at the top.** |
| `consent_done.html` | Page the Qualtrics consent form redirects to; it unlocks "I agree" in the study tab |

## Try it locally
Open `index.html` in a browser. Useful URL parameters: `?seed=5` repeats a set of pairings, `?alien=crimson` fixes the robe style, and `?squash=slight` (or typical, alternative, inconsistent) shows one
squash variation in every trial.
**Test setting:** `?test_each=1` (or `TEST_SHOW_EACH_VARIATION: true` in `CONFIG`) shows 12 animations instead of
random ones: for each squash variation in turn, every variation (object size, movement distances, heights, speeds,
etc.) at its smallest, then at the midpoint, then at its largest (data column `variation_level`: min / mid /
max); `?test_each=0` turns it off. Keep the CONFIG switch
`false` when collecting data.
Opened from this computer (file:// or localhost), the study runs as a **local test run**: the consent step
doesn't wait for the Qualtrics form (its redirect goes to the live site, which can't reach a local copy), the data
downloads as a CSV at the end instead of going to DataPipe, and there's no redirect to SONA. So the test setting
works locally too: open `index.html?test_each=1`. Add `?local=1` to get the same behaviour on the live site.
The data column `local_run` marks these sessions.
In these test runs (and with `?test_each=1`), each "Animation N of M" page also has a **Skip to the memory test**
button that skips the rest of that block's animations (data column `skipped_to_memory_test`). Real participants don't see it.

## Free recall test
After each block's animations, before the recognition test below, a free recall test (settings in
`CONFIG.FREE_RECALL`): a new alien (one not in any video, a different one each block) and 5 text boxes, one per step,
in which participants write what this alien should do, listing every option if a step has several. Rows with
`phase = free_recall` hold the answers: `block`, `recall_alien`, `recall_step_1` ... `recall_step_5` (every box must be filled in).

## Memory test
The sequences are split into `CONFIG.N_BLOCKS` blocks (3 blocks of 8 by default). After each block's animations comes a
recognition test on just that block's sequences (hits and false alarms; settings in `CONFIG.MEMORY_TEST`), so the study
goes: 8 videos, free recall + memory test, 8 videos, free recall + memory test, 8 videos, free recall + memory test. Every block gets the squash variations and
test types as evenly as possible (at 25% each: 2 of each variation per block, one tested on action and one on color);
the `block` column says which block a row belongs to. Each
sequence is tested on one type, half each, crossed with the squash variations (each variation gets both types; the study deals each participant exact counts of each variation from their version in `VERSIONS`): **action** (which squash variation) or **color** (the object's
colour). Each tested sequence gets two
probes in random order within its block's test, intermixed with the others: the target (exactly what was shown) and a lure (only the
tested feature changed). A probe shows the alien on its own and tells the participant which feature to pay attention to
(`FOCUS_HTML`: the alien's action or the color of the object), then plays a clip of just its squash scene, then repeats the
feature and asks the question for that type (`QUESTION`). Rows with `phase = memory_test` hold the answer: `memory_type`,
`probe_type` (target / lure), `memory_outcome` (hit / miss / false_alarm / correct_rejection), the studied
values (`squash_variation`, `object_color`, `squash_amount`) and the probe's (`probe_...`).
Every sequence has a different alien style while there are styles left (24), so each alien cues one sequence.

## Before you collect data
1. **Consent** is given on the Qualtrics form in `QUALTRICS_CONSENT_URL`, which opens in a new tab with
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
