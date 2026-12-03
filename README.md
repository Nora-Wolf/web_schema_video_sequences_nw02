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

## Computers only
Phones and tablets see a "please use a computer" message before the consent form and can't go on; nothing is saved
for them (`COMPUTERS_ONLY` and `COMPUTERS_ONLY_HTML` in `CONFIG`). Add `?allow_mobile=1` to the URL to test on a phone.

## Full screen
After the consent form, participants must click **Switch to full screen** before they can go on (`FULLSCREEN`,
`FULLSCREEN_HTML` in `CONFIG`). If they leave full screen (e.g. with Esc), a "please return to full screen" cover
(`FULLSCREEN_RETURN_HTML`) hides the study until they click to go back. Browsers don't allow a page to block Esc
or enter full screen without a click, so leaving is recorded rather than prevented: `fullscreen_exit_count` and
`fullscreen_off_ms` on every screen (an animation keeps playing behind the cover). Full screen ends after the last
question. Set `FULLSCREEN: false` to turn it off.

## Free recall test
After each block's animations, before the recognition test below, a free recall test (settings in
`CONFIG.FREE_RECALL`): a new alien (one not in any video, a different one each block) and 5 text boxes, one per step,
in which participants write what this alien should do, listing every option if a step has several. Rows with
`phase = free_recall` hold the answers: `block`, `recall_alien`, `recall_step_1` ... `recall_step_5` (every box needs at least `FREE_RECALL.MIN_CHARS` = 5 characters, not counting leading/trailing spaces).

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

## Order of the videos and the memory tests
Everything below is drawn from the participant's `seed` (saved with the data), so `?seed=<that number>` replays
the same order. The code is in `experiment.js`, under "blocks and memory-test types" and "memory test probes".

**The session.** For each of the 3 blocks: the block's 8 videos, then the free recall test, then the memory test
on those 8 videos, then (except after the last block) a "next block" screen.

**The videos (learning).**
1. **Which variations.** The version sets exact counts out of 24: version A is 6 typical, 6 slight,
   6 alternative and 6 inconsistent; version B is 12 typical and 4 of each of the others.
2. **Test type for each video.** The four variations are put in random order, and the videos within each
   variation are shuffled. Then "action" and "color" are handed out alternately (which comes first is random),
   continuing from one variation to the next. So half the videos are tested on action and half on color, and
   every variation has as many action videos as color videos (version A: 3 and 3; version B: typical 6 and 6,
   the others 2 and 2).
3. **Blocks.** Within each variation the videos are grouped by test type (all action, then all color), and the
   whole list of 24 is dealt out to the blocks like cards (1, 2, 3, 1, 2, 3, ...), starting at a random block.
   Each block gets 8 videos.
   - **Version A:** every variation × test type has 3 videos, one per block, so **every block has exactly one video of
     each of the 8 variation × type combinations** (2 per variation, 1 tested on action, 1 on color).
   - **Version B:** every block has 4 typical videos (2 action, 2 color). But each of the other variation × type
     combinations has only 2 videos, so it appears in 2 of the 3 blocks, and the rare variations are not spread
     exactly evenly over the blocks.
4. **Order of play.** Block 1, then block 2, then block 3. Within a block the 8 videos are in random order,
   with no other rules (e.g. two videos of the same variation can play one after the other).

**The memory tests.**
- Each block's test covers only that block's 8 videos. Each video gives 2 probes, a **target** (exactly what was
  shown) and a **lure** (only the tested feature changed), so 16 probes per test.
  - Action lure: one of the other 3 squash variations, picked at random.
  - Color lure: a square from a color family that wasn't used in that video (neither the object's nor the
    robe's), at a random shade.
- The 16 probes are in random order, with action and color probes mixed. The one rule is that the same video
  (same alien) never comes twice in a row: the order is reshuffled until that holds (if 1000 shuffles all
  failed, the last one would be kept, which in practice doesn't happen with 8 videos).
- The test order is unrelated to the order the videos were watched in, and the target can come before or
  after the lure.

**Example: version A, `?seed=12345&version=A`.**

The 24 videos in the order they're shown (the alien is the cue in the memory test):

| # | Block | Alien | Squash variation | Tested on | Object color |
|---|---|---|---|---|---|
| 1 | 1 | sunset | alternative | action | green |
| 2 | 1 | classic-pointed-long | slight | action | green |
| 3 | 1 | classic-pointed-short | slight | color | blue |
| 4 | 1 | crimson-round-short | typical | action | orange |
| 5 | 1 | midnight | inconsistent | action | blue |
| 6 | 1 | crimson | inconsistent | color | red |
| 7 | 1 | classic | alternative | color | red |
| 8 | 1 | forest | typical | color | purple |
| 9 | 2 | monk-short | inconsistent | color | blue |
| 10 | 2 | mint-round-long | alternative | action | blue |
| 11 | 2 | mint | typical | action | orange |
| 12 | 2 | forest-pointed-short | inconsistent | action | blue |
| 13 | 2 | lavender-round-long | slight | color | orange |
| 14 | 2 | crimson-round-long | slight | action | orange |
| 15 | 2 | sunset-pointed-wide | typical | color | orange |
| 16 | 2 | lavender-round-standard | alternative | color | purple |
| 17 | 3 | forest-pointed-standard | inconsistent | action | green |
| 18 | 3 | midnight-short | slight | action | yellow |
| 19 | 3 | monk-pointed-wide | typical | action | red |
| 20 | 3 | midnight-pointed-wide | inconsistent | color | purple |
| 21 | 3 | sunset-pointed-long | alternative | color | orange |
| 22 | 3 | mint-round-wide | typical | color | purple |
| 23 | 3 | lavender | alternative | action | green |
| 24 | 3 | monk | slight | color | blue |

Each block has one video of each variation × type (e.g. block 1: alternative-action #1, slight-action #2,
slight-color #3, typical-action #4, inconsistent-action #5, inconsistent-color #6, alternative-color #7,
typical-color #8), and the order within the block is random.

Memory test after block 1 (after videos 1–8 and the free recall test):

| Probe | Video | Alien | Type | Target/lure | What is shown |
|---|---|---|---|---|---|
| 1 | #6 | crimson | color | lure | purple square (saw red) |
| 2 | #2 | classic-pointed-long | action | lure | typical (saw slight) |
| 3 | #5 | midnight | action | target | inconsistent |
| 4 | #7 | classic | color | target | red square |
| 5 | #8 | forest | color | target | purple square |
| 6 | #2 | classic-pointed-long | action | target | slight |
| 7 | #3 | classic-pointed-short | color | lure | red square (saw blue) |
| 8 | #1 | sunset | action | lure | inconsistent (saw alternative) |
| 9 | #8 | forest | color | lure | green square (saw purple) |
| 10 | #4 | crimson-round-short | action | lure | alternative (saw typical) |
| 11 | #5 | midnight | action | lure | slight (saw inconsistent) |
| 12 | #3 | classic-pointed-short | color | target | blue square |
| 13 | #4 | crimson-round-short | action | target | typical |
| 14 | #1 | sunset | action | target | alternative |
| 15 | #7 | classic | color | lure | blue square (saw red) |
| 16 | #6 | crimson | color | target | red square |

The memory tests after blocks 2 and 3 follow the same rules (A = action, C = color, T = target, L = lure):
- Block 2: #12 A-L, #16 C-L, #14 A-T, #9 C-L, #16 C-T, #13 C-L, #15 C-L, #14 A-L, #10 A-T, #11 A-L, #13 C-T,
  #11 A-T, #10 A-L, #12 A-T, #9 C-T, #15 C-T
- Block 3: #17 A-L, #19 A-T, #21 C-L, #23 A-L, #19 A-L, #18 A-L, #24 C-L, #18 A-T, #20 C-L, #21 C-T, #22 C-L,
  #20 C-T, #17 A-T, #24 C-T, #22 C-T, #23 A-T

## Data saved
One row per screen (`phase` says which part of the study it is). The data is uploaded to DataPipe after each
block's memory test (in the background, the participant doesn't wait) and again at the end, so the data of people who
stop part-way is kept. A session's files are named `<participant id>_<start time>_block1.csv`, `..._block2.csv`,
`..._block3.csv`, `..._complete.csv` (`_try2` / `_try3` if an upload had to be retried). Each file holds everything up
to that point, so for each participant use the `_complete` file, or else the highest `_block` one. Local test runs
just download one CSV at the end.
- **Every row:** participant and session (`participant_id`, `seed`, `version`, `start_time` in UTC, `timezone`,
  `session_attempt` = how many times this ID has opened the study in this browser, `page_load_type` = navigate / reload,
  `study_code_version`) and device (`user_agent`, `browser_brands`, `os_platform`, `is_mobile`, `touch_points`,
  `pointer_coarse`, `can_hover`, `screen_width/height`, `screen_avail_width/height`, `device_pixel_ratio`,
  `color_depth`, `color_gamut`, `dark_mode`, `reduced_motion`, `start_window_width/height`, `language(s)`,
  `cpu_cores`, `device_memory_gb`, `connection_type`).
- **Per screen:** `rt` (ms from the screen appearing to the response; jsPsych), `screen_duration_ms` (how long the
  screen was up, including animations), `time_elapsed`, `left_page_count/_ms` (switched tab or hid the window),
  `lost_focus_count/_ms` (window lost focus), `paste_count`, `first_input_ms` (time to start typing),
  `window_width/height`, `fullscreen`, `fullscreen_exit_count`, `fullscreen_off_ms` (left full screen).
- **Animations** (`trial`, `memory_clip`): `mean_fps`, `max_frame_gap_ms` (over ~100 ms = visible stutter),
  `stimulus_width_px/height_px` (how big it was shown).
- **Consent:** `consent_form_ms`, `consent_signal`, `qualtrics_response_id`, `consent_submitted_at`.
- **Summary row** (`phase = summary`, last): `total_ms`, `end_time`, time on each part (`consent_ms`,
  `instructions_ms`, `block<b>_videos_ms`, `block<b>_free_recall_ms`, `block<b>_memory_test_ms`, `questions_ms`),
  `fullscreen_ms`, totals of leaving the page / losing focus / pasting / leaving full screen, smallest window size, and video frame rate.
  Attention during animations only (for exclusion rules): `videos_left_page_ms`, `videos_lost_focus_ms`,
  `videos_fullscreen_off_ms`, `n_videos_with_away` (study animations during which they left the page, window or full
  screen at all), the same with `memory_clips_` for the memory-test clips, and `max_play_delay_ms` /
  `median_play_delay_ms` (time taken to press Play before each animation).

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
