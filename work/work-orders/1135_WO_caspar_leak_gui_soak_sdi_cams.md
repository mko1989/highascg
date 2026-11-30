# WO-1135 — Caspar memory leak: 85 h soak driven through the operator GUI, SDI cameras on DeckLink 1–3
**Area:** caspar-build, engine, video-io, godot-client
**Status: DONE 30.11: 82 h GUI soak with live SDI on DeckLink 1–3 did NOT reproduce the spike; side find WO-1136 (fixed)**

Owner, 26.11: *"i have more time now for another soak test to catch whats causing the memory spike. i want you to run
it by moving the mouse and clicking in gui like i would. it can run to at least monday morning so quite long. ive also
connected an sdi camera to 3 decklink ports so we can see if that has any effect."*

Follow-up to WO-1133 (45 h API-driven soak, leak NOT reproduced; next suspect DeckLink A/V resync) and WO-1132
(`~/.highascg/log/caspar-memory.jsonl`).

## Investigation

- Box state at start (26.11 19:19, up 23 min): Caspar RSS 4.1 GB; ch 4/5/6 = `PLAY n DECKLINK 1/2/3` (1080p50), the
  camera live on all three (`caspar print 4`: luma 90, nonblack 1.0). At start-up the log already showed
  `DeckLink 8K Pro [2|1080p5000] Excessive A/V sync drift detected (49ms), recreating filters to resync`, the
  message WO-1133 lined up with the 21.11 step.
- No look used the DeckLink inputs, so cameras alone would only exercise ch 4–6. A look **SOAK cams** (L10–L12 =
  DeckLink 1/2/3, spread across the 3840×768 Dioda canvas) was built in the GUI: + tile → drag each Sources ▸ Live
  DeckLink row onto the editor → nudge → right-click ▸ Rename. Taking it routes the three inputs into PGM/PRV.
- Fixed coordinates are not usable for 85 h: the Inspector width changes per tab/selection (look editor TAKE/Close
  moved 1474→1431 px) and the deck scrolls. **Slip during setup:** a right-click computed from a stale screenshot hit
  the "kurtyna" card and renamed it; renamed back at once and the project was diffed against the pre-test snapshot
  (`~/.highascg/soak/gui-baseline/project-before.json`): only the new look differs. Hence the driver never clicks a
  coordinate it did not get from a fresh control list.

## What was done

- The operator GUI on :0 was relaunched with its read-only listener (`--e2e=99_remote --e2e-remote-port=6299`,
  godot/client/e2e/scenarios/99_remote.gd): it reports every labelled control's screen rect; input stays real X
  (xdotool on :0). `tools/test-agent/ui` refuses :0 by design, so the soak has its own hands.
- `tools/soak/soak-gui-io.js` — eyes (list/state/ping), hands (curved eased pointer paths, off-centre clicks, drags,
  wheel), a DENY list every click passes (delete/remove/FTB/apply/reset/network/save/rename/server/…), owner-pointer
  detection (pause 10 min), GUI relaunch, burst diagnostics helpers.
- `tools/soak/soak-gui-actions.js` — operator actions: stage a look (thumbnail click) + TAKE, double-click take,
  ▶ take live, SOAK cams take, looks editor (browse layers; drags + ctrl+z / drag back ONLY in SOAK cams; 30 %
  TAKE from the editor), click empty deck space (clear PRV), tab visits (Timeline/Visuals/Previs wheel zoom/Audio/
  Devices/Settings, hover only), Audio ▸ DeckLink START (capture restart, at most every 40 min), Sources tabs + rows +
  scroll, Inspector ▸ Look/Layer presets, hover, overlay play-out.
- `tools/soak/soak-gui.js` — busy (15–50 min, action every 3–25 s) / show (30–90 min, take every 1–5 min) / quiet
  (10–45 min) blocks; samples.csv (+ godot pid/RSS), events.jsonl, smaps.jsonl in the WO-1133 formats
  (`soak-report.js` reads them); `bursts/<t>/` (smaps, status, INFO 1–6, caspar log tail, events tail, nvidia-smi,
  screenshot, per-thread CPU over 10 s) whenever RSS is 2 GB above its 30-min low (then every further 2 GB); valve:
  MemAvailable < 5 GB → capture + `caspar-systemd-control.sh restart` instead of a box-wide OOM.
- Run: `systemd-run --user --unit=highascg-gui-soak flock -o /tmp/highascg-gui.lock node tools/soak/soak-gui.js
  --until 2026-11-30T08:00 --out ~/.highascg/soak/gui-2026-11-26T19-42-00` (path also in
  `~/.highascg/soak/CURRENT-GUI-SOAK`). Stop early: `systemctl --user stop highascg-gui-soak` (SIGTERM → puts the
  starting PGM look back through the GUI).

## What was VERIFIED

- Each action run once on the box before the start: stage+TAKE SOAK cams, sources browse, ▶ take, double-click take,
  clear PRV, inspector pages, editor (intro: browse + TAKE; SOAK cams: 2 drags, layer fills identical before/after:
  x 0.25 / 0.01 / 0.49), tab visits Devices + Audio (START on DeckLink 3 → log `DeckLink 8K Pro [3|1080p5000]
  Initialized` … `Destroyed.`). DENY regex checked against real labels (presets pass, Reset crop / Apply to eno1 /
  Delete look refused).
- 4-min smoke of the whole driver (scratch out dir, burst threshold 3 MB): 10 actions, 6 takes, 0 errors, 0 refusals,
  burst folders complete. Caspar went 4.44 → 6.31 GB during those 4 minutes (cams look first taken, previews) — the
  WO-1133 plateau was 6–7 GB; watch whether it settles.

## Results

Run: unit started 26.11 19:42 CET, driver restarted once at 21:41 CET with the same out dir (14f58589 pointer-clamp /
TAKE fixes), ended by its deadline 30.11 08:00:14 CET. That is **82.3 h of driver time, 3275 actions, 1438 takes, 1 action error,
0 refusals, 0 bursts, 0 valve restarts, 0 GUI relaunches**. One Caspar process the whole time (pid 10563, no restart).
`node tools/soak/soak-report.js ~/.highascg/soak/gui-2026-11-26T19-42-00` (numbers below in the units of the check-ins:
KB/10⁶ written as "GB"):

- **No spike.** The live burst trigger (RSS 2 GB above its 30-minute low) never fired. RSS stayed in a 5.4–7.6 band
  (report: start 6171 MB, end 6954 MB, max 7381 MiB) with MemAvailable ≥ 52 GB throughout.
- **Saw-tooth = look mix.** Each PGM take loads the next look before the old one unloads. The report's "≥ 500 MB in 10 min"
  list (189 rows) is that swing, spread evenly over all phases and looks; none of them continued. RSS step 60 s after a take by
  look (median): reklamy +67 MB, FastTrack +23, qr +16, intro +15, TŁO BAZWE +6, zegarek +2, Cosy −43, PGRP27 −94,
  SOAK cams −105. Phase slopes (median per segment): busy −52, show −9, quiet +2 MB/h.
- **Floor drift is the GPU driver mapping, not heap.** Lowest RSS with threads ≤ 250, per 6 h: 5.42 (cold start) →
  5.72–5.95 (27.11) → 5.83–6.23 (28.11) → 6.07–6.33 (29.11–30.11). smaps start → end: `/dev/nvidiactl` +378 MB
  (1.27 → 1.65 GB, +84 mappings; Caspar GPU 1864 → 2166 MiB, mostly in the first 9 h then steps of 4–24 MiB),
  `[anon]` −223 MB, `[heap]` +5 MB, highascg shm / CEF / .so flat. Two anon rises during long show blocks (28.11
  19–23 h to 2.53 GB, 29.11 13–17 h to 3.01 GB) both fell back to 2.35 / 2.49 GB within 3 h. Overall slopes: RSS +6.4,
  anon +1.6, shmem +2.4 MB/h, GPU +2 MiB/h. That is a pool filling to peak concurrency, not a leak.
- **SDI cameras / DeckLink had no memory effect.** SOAK cams (3 × DeckLink route) was the most-taken look (396) and the
  lightest. 15 DeckLink STARTs (Audio tab, all three ports) gave no RSS / shmem / GPU step. The 85 min with DeckLink 1 dead
  (28.11) only lowered threads (249 → 214).
- **Side find: WO-1136.** DeckLink START sends STOP + PLAY back to back, and Caspar acks STOP before the old producer
  lets go of the card. START #8 (28.11 09:21) lost that race: `Could not enable video input` → 404, input dead until
  restarted. Fixed with a PLAY retry (411feff3). Of the 7 soak STARTs after the fix, 6 won the first PLAY and #14
  (30.11 02:03, DeckLink 2) lost it and recovered on the +250 ms retry. (Some check-ins above miscounted the clean
  post-fix STARTs by including node's startup PLAY / my manual one; the counts here are from events.jsonl.)
- **GUI driver:** 1 action error in 82 h (`no look card "SOAK cams" on screen`, a single miss), after the 26.11 fixes for
  negative pointer coordinates and a disabled TAKE. The GUI never had to be relaunched and no owner activity was seen.
- **soak-report.js caveats for GUI runs** (it was written for WO-1133's API soak): the header end time shows the
  driver start, and "failed 1464" counts every take because GUI take events carry no `ok` field. Neither affects the numbers above.

Conclusion: WO-1133 (45 h API) and WO-1135 (82 h real GUI + live SDI) both ran on the deployed build 2b608f13a without
the multi-GB spike. Neither normal operator traffic nor DeckLink A/V capture triggers it. It needs whatever the show day
had that both soaks lack. The WO-1132 per-minute logger (`~/.highascg/log/caspar-memory.jsonl`) stays on to catch it in
the wild, with mapping-level detail.

### Check-ins

- **26.11 21:41 (2.0 h).** Unit active, 55 actions / 26 takes, 0 bursts / valves / GUI relaunches. Caspar RSS saw-tooth
  5.4–6.6 GB per half hour, no upward drift; MemAvailable 53 GB; godot 1.5 GB flat. 11 action errors = two driver bugs,
  fixed and the unit restarted with the same `--out` (SIGTERM restored TŁO BAZWE first; counters in status.json restart,
  events/samples append):
  - `moveTo` bowed path stepped to x = −3 near the left edge → xdotool "unrecognized option '-3'"; the pointer stayed
    mid-path, so the owner detector paused the run 10 min (events 19:37 `owner-active` at 3,636 = the soak itself).
    Each path step is now clamped to the screen.
  - 9 × `"TAKE" is disabled`: staging the card already on PGM stages nothing. `cards()` now reads the card's meta label
    (`… · PGM`) and `stage()` skips that card; a disabled TAKE is logged as `stage (TAKE disabled)`, not an error.
- **27.11 00:41 (5.0 h).** Since the restart: 61 actions / 37 takes, 0 errors, 3 `stage (TAKE disabled)`, 0 bursts /
  valves / relaunches / owner pauses. Caspar RSS hourly band 21–23 h UTC (22:00–00:59 CET) = 6.20–6.80, 5.71–6.68, 5.82–6.74 GB (same
  saw-tooth, no drift); Caspar pid 10563 unchanged; MemAvailable 53 GB. Five show blocks in a row (random, not a bug),
  so no editor/DeckLink-START actions yet in this stretch.
- **27.11 03:41 (8.0 h).** 207 actions / 101 takes since the restart, 0 errors / refusals / bursts / valves /
  relaunches. A 48 + 16 min busy stretch ran the editor 8×, tab visits 11×, double-click / ▶ takes and one DeckLink
  START (01:22 UTC, x=438): RSS 6.67 → 6.68 GB around it, threads/fds flat, no jump. Hourly Caspar RSS max creeps
  6.68 → 6.74 → 6.88 → 6.90 → 6.99 GB (UTC 22–02 h), but anon is NOT drifting (hourly min 2.3–3.0 GB, the saw-tooth). The slow
  growth since start is elsewhere: file-backed 1.58 → 1.80 GB, shmem 1.39 → 1.61 GB, Caspar GPU 1732 → 2054 MiB. They rise
  in steps during busy stretches (21 h, 00–01 h UTC) and stay flat during show stretches. Only ~0.6 GB in 8 h, nowhere near
  the multi-GB spike; watch whether shmem / GPU keep stepping up with editor use.
- **27.11 06:41 (11.0 h).** 349 actions / 150 takes since the restart, 0 errors / refusals / bursts / valves /
  relaunches; busy 31+21+29 min and quiet stretches, editor 17× (SOAK cams drags + undo), clear-PRV 2×; no DeckLink START
  in this window (≥40 min spacing, p 0.35 per Audio visit). Caspar RSS hourly band UTC 03–05 h = 5.81–6.88, 5.88–6.73,
  6.24–6.83 GB: the max stopped creeping. Steps continue but are small: shmem 1.61 → 1.69 GB, GPU 2054 → 2118 MiB, file
  1.80 → 1.84 GB. Godot flat at 1.54 GB. The 10 `stage (TAKE disabled)` are all the named SOAK-cams stage while SOAK cams is
  already on PGM (the on-PGM skip applies to unnamed picks only). Harmless, left as is. Screenshot 06:41: SOAK cams on
  PGM with a live camera picture.
- **27.11 09:41 (14.0 h).** 507 actions / 217 takes since the restart, 0 errors / refusals / bursts / valves /
  relaunches; mostly busy (33+40+17 min). DeckLink START #2 at 06:19:30 UTC (x=526): RSS 6.07 → 6.10 GB, threads 273
  flat. Hourly band UTC 06–08 h = 5.77–7.11, 5.95–7.04, 6.13–6.99 GB. The 7.11 GB high (06:58:57) was mid-editor on zegarek (5
  layers, 400 threads), the same saw-tooth as all other highs: RSS tracks the number of live producer threads (249 idle
  ↔ 400–519 while a multi-layer look is staged/edited) and falls back when they go. shmem / file / GPU flat this window
  (1.69 GB / 1.84 GB / 2118 MiB): the step growth seen overnight has stalled.
- **27.11 12:41 (17.0 h).** 609 actions / 266 takes since the restart, 0 errors / refusals / bursts / valves /
  relaunches; busy 48 + 28 min, show 43 + 81 min. No DeckLink START this window. Hourly band UTC 08–11 h = 6.04–6.99,
  5.97–7.11, 6.13–7.09, 6.15–6.78 GB; shmem / file / GPU still flat (1.65 / 1.84 GB / 2118 MiB). Plateau holds.
- **27.11 15:41 (20.0 h).** 801 actions / 340 takes since the restart, 0 errors / refusals / bursts / valves /
  relaunches; busy-heavy window (31+22+44+49 min busy, 40 show, 10 quiet), editor 16×, tab visits 26×. DeckLink START #3 at
  11:41:37 UTC: RSS 6.31 → 6.34 GB, threads 304 flat. Hourly band UTC 11–14 h = 6.02–7.04, 5.94–6.96, 5.95–7.15,
  6.30–6.82 GB; shmem / file / GPU flat since ~05 h UTC (1.65 / 1.84 GB / 2118 MiB). Still no leak signature.
- **27.11 18:41 (23.0 h).** 1039 actions / 423 takes since the restart, 0 errors / refusals / bursts / valves /
  relaunches; busiest window yet (busy 49+46+43+17+25 min): editor 26×, tab visits 34×, ▶ 13×, double-click 15×, clear PRV 8×.
  DeckLink START #4 (15:11:44 UTC): RSS 6.25 → 6.28 GB, threads 273 flat. #5 (16:37:06): 6.58 → 6.69 GB over 2 min with
  threads flat at 408 (a 5-layer look staged a minute before). Hourly band UTC 14–17 h = 6.22–7.08, 6.05–7.08,
  6.05–7.18, 6.03–6.92 GB; GPU 2118 → 2122 MiB, shmem / file flat. Screenshot caught a Previs visit mid-action (wheel zoom
  is n up then n down).
- **27.11 21:41 (26.0 h).** 1122 actions / 460 takes since the restart, 0 errors / refusals / bursts / valves /
  relaunches; three show blocks (50+88+75 min). Hourly band UTC 17–20 h = 5.98–6.92, 5.96–7.08, 6.20–7.07, 6.37–7.07 GB
  (higher floor = multi-layer looks such as reklamy held on PGM during show blocks; threads ≥ 304); GPU / shmem / file
  flat. Live tab back after the Previs visit; reklamy on PGM.
- **28.11 00:41 (29.0 h).** 1240 actions / 522 takes since the restart, 0 errors / refusals / bursts / valves /
  relaunches; busy 35 + 47 min, show 39 + 31 min; no DeckLink START. Hourly band UTC 20–23 h = 6.25–7.07, 6.26–7.23,
  5.98–6.96, 5.90–6.94 GB. The 7.23 GB high is in the same saw-tooth (anon 3.74 GB; floor back to 5.90 within 2 h). GPU / shmem /
  file flat for 19 h.
- **28.11 03:41 (32.0 h).** 1381 actions / 587 takes since the restart, 0 errors / refusals / bursts / valves /
  relaunches. DeckLink START #6 (23:57:41 UTC, x=350: the third port, so each port has now been restarted at least once):
  RSS 6.30 → 6.24 → 6.29 GB, shmem 1.696 → 1.661 GB, threads 305 → 304. No effect. Hourly band UTC 23–02 h = 5.90–6.94,
  5.98–6.86, 5.98–7.01, 6.08–6.93 GB. Caspar GPU step log over the whole run: 1864 → 2140 MiB in 12 steps
  (+276 MiB / 30 h). Most came in the first 9 h (to 2118 by 05:06 UTC 27.11), then +4, +10, +8 MiB. shmem floor follows it
  (1.478 → 1.665 GB). Steps land in both show and busy blocks, not on DeckLink STARTs. It looks like a texture / host-buffer
  pool filling to peak concurrency and levelling off, not the multi-GB spike.
- **28.11 06:41 (35.0 h).** 1535 actions / 647 takes since the restart, 0 errors / refusals / bursts / valves /
  relaunches; mostly busy (19+42+26+27 min), quiet 10 + 44. DeckLink START #7 at 03:58:44 UTC (x=438). Hourly band UTC
  02–05 h = 6.08–6.93, 5.98–7.09, 6.04–6.95, 5.85–6.93 GB; GPU 2140 MiB / shmem 1.67 / file 1.86 GB flat for 5 h.
  SOAK cams layer x positions have wandered (drag-back is approximate: x = 0.25 / 0.05 / 0.46, y unchanged −0.203), all
  still on the canvas. Harmless: the look is deleted at cleanup.
- **28.11 09:41 (38.0 h).** 1636 actions / 687 takes since the restart, 0 errors / bursts / valves / relaunches.
  **DeckLink START #8 (08:21:31 UTC, DeckLink 1) FAILED**: `Could not enable video input` → `404 PLAY FAILED`, and the old
  producer was destroyed 0.5 s later. Channel 4 was left empty for 1 h 25 min (Caspar threads 249 → 214, RSS floor 5.87 GB). It is
  a re-PLAY race, not memory: WO-1136. Fixed (PLAY retry), node restarted 09:46 CET, DeckLink 1 back with signal. Hourly band
  UTC 05–08 h = 5.85–6.93, 5.97–7.02, 5.97–6.60, 5.87–7.07 GB; GPU / shmem / file flat.
- **28.11 12:41 (41.0 h).** 1752 actions / 743 takes since the restart, 0 errors / refusals / bursts / valves /
  relaunches; busy 38 min, show 55 + 73 min, quiet 23 min. No DeckLink START since #8. Hourly band UTC 09–11 h = 5.99–7.16,
  6.23–7.04, 6.01–7.10 GB (7.16 = run high since the restart, same saw-tooth, threads 304); GPU 2132 MiB / shmem 1.69 /
  file 1.89 GB flat. Node RSS 378 MB after its 09:46 restart. Screenshot: Live tab, zegarek on PGM, 10 looks, no dialog.
- **28.11 15:41 (44.0 h).** 1840 actions / 790 takes since the restart, 0 errors / refusals / bursts / valves /
  relaunches; show 65 + 52 min, busy 38 min. Still no DeckLink START since #8 (so the WO-1136 retry has not yet been seen on the
  soak path). Hourly band UTC 12–14 h = 6.06–6.85, 6.04–6.55, 5.95–6.87 GB; GPU 2132 MiB / shmem 1.69–1.70 / file 1.89 GB
  flat; node RSS 381 MB. Screenshot: Live tab, kurtyna on PGM, DeckLink 1–3 thumbnails live, 10 looks, no dialog.
- **28.11 18:41 (47.0 h).** 1930 actions / 829 takes since the restart, 0 errors / refusals / bursts / valves /
  relaunches; busy 15 + 29, quiet 29 + 34, show 35 + 35 min. No DeckLink START. Hourly band UTC 14–17 h = 5.95–6.87,
  6.45–6.65, 6.09–7.12, 6.54–7.08 GB. One GPU step 2132 → 2156 MiB at 14:58 UTC (first since 08 UTC; shmem 1.69 → 1.71 GB).
  Screenshot: SOAK cams on PGM and its tile reads black. `INFO 4/5/6` = decklink, has_signal true, and ch2 has the three route
  producers, so the picture is the camera itself (evening, the warehouse is probably dark), not a dead input. 10 looks, no dialog.
- **28.11 21:41 (50.0 h).** 2033 actions / 874 takes since the restart, 1 action error (19:17 UTC `no look card "SOAK cams"
  on screen`, a single miss, the next actions found it), 0 refusals / bursts / valves / relaunches. No DeckLink START. Hourly
  band UTC 17–20 h = 6.49–7.33, 6.23–7.25, 6.25–7.09, 6.38–7.14 GB. 7.33 GB is the run high (anon 3.72 GB, threads 439 = SOAK cams +
  multi-layer looks). Watch: the 6-hour RSS floor (lowest sample with threads ≤ 250) was 5.72–5.95 GB for 48 h and is
  6.23 GB so far in the 18 UTC block (anon floor 2.62 vs 2.27–2.45). GPU 2156 MiB / shmem 1.71 / file 1.90 GB flat. Screenshot:
  reklamy on PGM, SOAK cams on PRV, 10 looks, no dialog.
- **29.11 00:41 (53.0 h).** 2163 actions / 921 takes since the restart, 0 new errors (total 1), 0 refusals / bursts / valves /
  relaunches; busy 21 + 49, show 85, quiet 36 min. No DeckLink START. Hourly band UTC 21–23 h = 6.13–7.19, 6.33–7.18,
  6.37–7.16 GB. Floor trend (2-hour minimum with threads ≤ 250, UTC 28.11): 04 h 5.85, 08 h 5.83, 12 h 6.04, 16 h 6.10, 18 h 6.23,
  20 h 6.13, 22 h 6.33 GB. It is anon (2.27 → 2.67 GB); shmem 1.68 → 1.73 and file 1.87 → 1.92 GB barely move. That is about
  +0.5 GB in 14 h, not monotonic, against a flat 5.72–5.95 for the first 36 h. A slow anon creep (or the look mix), nowhere
  near the multi-GB spike (MemAvailable 53 GB). To compare in the final report. GPU 2156 MiB flat. Screenshot: SOAK cams on
  PGM, TŁO BAZWE on PRV, 10 looks, no dialog.
- **29.11 03:41 (56.0 h).** 2251 actions / 961 takes since the restart, 0 new errors (total 1), 0 refusals / bursts / valves /
  relaunches. DeckLink START #9 at 00:12:43 UTC (x=526, DeckLink 3): `STOP 6-3` / `CLEAR` / `PLAY 6-3 DECKLINK 3` → new
  producer `Initialized` .795, `202 PLAY OK`, old one `Destroyed` 0.47 s later. The first PLAY won, so no retry was needed (WO-1136
  still waiting for a lost race). Hourly band UTC 00–02 h = 6.08–7.09, 6.07–6.72, 6.14–7.05 GB. The floor came back down
  (6.48 at 23 h → 6.07 at 01 h, anon 2.41 GB), so the 53 h "creep" is not monotonic. Look-mix noise so far. GPU 2156 MiB /
  shmem 1.73 / file 1.92 GB flat. Screenshot: Cosy on PGM (COS_1 clip), TŁO BAZWE on PRV, 10 looks, no dialog.
- **29.11 06:41 (59.0 h).** 2374 actions / 1021 takes since the restart, 0 new errors (total 1), 0 refusals / bursts /
  valves / relaunches; show 86 + 38 min, busy 27 min. No DeckLink START. Hourly band UTC 02–05 h = 6.14–7.15, 6.14–7.21,
  6.28–7.21, 6.27–7.11 GB; floor 6.1–6.3 GB, the same band as the last 12 h. GPU 2156 MiB / shmem 1.73 / file 1.92 GB flat
  for 15 h. Screenshot: qr on PGM, SOAK cams on PRV (dark room, faint camera picture), 10 looks, no dialog.
- **29.11 09:41 (62.0 h).** 2566 actions / 1093 takes since the restart, 0 new errors (total 1), 0 refusals / bursts /
  valves / relaunches; busy 18 + 43 + 29 + 38, quiet 33 + 15 min. DeckLink START #10 at 07:50:59 UTC (DeckLink 1): new
  producer `Initialized` 16 ms after the PLAY, old `Destroyed` 0.47 s later. The first PLAY won again (WO-1136 retry still unexercised).
  Hourly band UTC 05–08 h = 6.13–7.11, 6.02–7.20, 6.21–7.32, 6.60–6.66 GB. 08 h is a quiet block holding zegarek (threads
  304, anon 2.93 GB). One GPU step 2156 → 2166 MiB (07 h). Screenshot: zegarek on PGM, PRV cleared, 10 looks, a source
  tooltip from the soak hover, no dialog.
- **29.11 12:41 (65.0 h).** 2631 actions / 1120 takes since the restart, 0 new errors (total 1), 0 refusals / bursts /
  valves / relaunches; quiet 32 + 37 + 33, show 46, busy 34 min. DeckLink START #11 at 10:41:05 UTC (DeckLink 3): `Initialized`
  24 ms after the PLAY, old `Destroyed` 0.46 s later. The first PLAY won (4 clean STARTs in a row since the fix). Hourly band
  UTC 08–11 h = 6.54–6.66, 6.41–7.42, 6.19–7.18, 6.24–7.02 GB. 7.42 GB is the new run high, during a show block; the floor is back
  to 6.2 GB. GPU 2166 MiB / shmem 1.74 / file 1.93 GB flat. Node RSS 421 MB (385 at 09:41). Screenshot: intro on PGM,
  SOAK cams on PRV. In daylight the camera picture is clear, which confirms the black tiles of 28.11 evening were the dark
  room. 10 looks, no dialog.
- **29.11 15:41 (68.0 h).** 2675 actions / 1140 takes since the restart (44 in 3 h: two long show blocks of 84 + 87 min,
  quiet 33 min), 0 new errors (total 1), 0 refusals / bursts / valves / relaunches. No DeckLink START. Hourly band UTC 11–14 h =
  6.24–7.44, 6.35–7.29, 6.50–7.45, 6.57–7.10 GB. Peaks 7.44 / 7.45 are new run highs by 0.03 GB. The hourly floor is rising again (anon
  min 2.53 → 2.90 GB) through the long show blocks, like 28.11 18–23 h, which fell back to 6.07 within 3 h. GPU
  2166 MiB / shmem 1.74 / file 1.93 GB flat. Screenshot: kurtyna on PGM, SOAK cams on PRV, 10 looks, no dialog.
- **29.11 18:41 (71.0 h).** 2752 actions / 1186 takes since the restart, 0 new errors (total 1), 0 refusals / bursts /
  valves / relaunches; show 89, busy 24, quiet 35 min. No DeckLink START. Hourly band UTC 14–17 h = 6.57–7.56, 6.55–7.39,
  6.45–7.42, 6.86–7.47 GB. 7.56 GB is the run high (threads 479); 17 h is a quiet block on intro with anon at least 3.19 GB.
  smaps.jsonl, lowest snapshot per 6 h: `[anon]` 2.25 / 2.37 / 2.39 / 2.44 / 2.34 / 2.40 / 2.21 / 2.30 / 2.53 / 2.35 / 2.38 /
  **2.79** GB (anon mappings 519 → 553). `[heap]` 31 → 34 MB, `/dev/nvidia*` 1.38 → 1.65 GB (the GPU pool steps), highascg
  shm / CEF / .so flat. So the only mover is anonymous mappings (`[anon]`: malloc arenas, thread stacks). It went 2.53 → 2.35 once before; whether 2.79 comes back
  down decides "slow anon creep" vs "look-mix noise" in the final report. Screenshot: intro on PGM, SOAK cams on PRV, 10 looks,
  no dialog.
- **29.11 21:41 (74.0 h).** 2839 actions / 1221 takes since the restart, 0 new errors (total 1), 0 refusals / bursts /
  valves / relaunches; busy 43, quiet 36 + 12 + 36 + 28, show 36 min. DeckLink START #12 at 18:16:28 UTC (DeckLink 1):
  `Initialized` 17 ms after the PLAY, old `Destroyed` 0.47 s later. The first PLAY won (6 clean since the fix). **The anon rise
  came back down:** hourly smaps `[anon]` minimum UTC 12–17 h = 2.79 / 2.87 / 2.91 / 2.87 / 3.01 / 2.85 GB (kurtyna / SOAK cams
  on PGM), then 18–20 h = 2.49 / 2.50 / 2.50 GB (mappings 580 → 553). RSS floor 6.18–6.23 GB. Look-mix noise for the second
  time, not a creep. GPU 2166 MiB / shmem 1.74 / file 1.93 GB flat. Screenshot: reklamy on PGM, PRV cleared, 10 looks,
  no dialog.
- **30.11 00:41 (77.0 h).** 2956 actions / 1279 takes since the restart, 0 new errors (total 1), 0 refusals / bursts /
  valves / relaunches; busy 25 + 28, quiet 28, show 67 + 63 min. DeckLink START #13 at 21:08:12 UTC (DeckLink 3): `Initialized`
  23 ms after the PLAY, old `Destroyed` 0.47 s later, so the first PLAY won (7 clean since the fix). Hourly band UTC 20–23 h =
  6.23–7.43, 6.27–7.15, 6.27–7.23, 6.24–7.07 GB; anon minimum 2.56–2.60 GB. GPU 2166 MiB / shmem 1.74 / file 1.93 GB flat.
  Screenshot: SOAK cams on PGM (dark room again), PGRP27 on PRV, 10 looks, no dialog.
- **30.11 03:41 (80.0 h).** 3111 actions / 1364 takes since the restart, 0 new errors (total 1), 0 refusals / bursts /
  valves / relaunches. DeckLink START #14 (01:03:14 UTC, DeckLink 2) **lost the race and recovered**: `Could not enable video
  input` → 404, retry +250 ms → `Initialized` / `202 PLAY OK`. No soak error; `INFO 5` has_signal true. WO-1136 is now DONE.
  START #15 (02:01:27 UTC, DeckLink 1) was clean. Hourly band UTC 00–02 h = 6.22–7.33, 6.23–7.35, 6.30–7.27 GB; anon minimum
  2.55–2.63 GB. GPU 2166 MiB / shmem 1.74 / file 1.93 GB flat. Screenshot: SOAK cams on PGM, zegarek on PRV, 10 looks, no dialog.
- **30.11 06:41 (83.0 h).** 3232 actions / 1418 takes since the restart, 0 new errors (total 1), 0 refusals / bursts /
  valves / relaunches; show 41 + 85 + 69, busy 48 min. No DeckLink START. Hourly band UTC 02–05 h = 6.30–7.31, 6.51–7.50,
  6.32–7.29, 6.26–7.32 GB (the 03 h floor is in an 85-min show block; back to 6.26 by 05 h). GPU 2166 MiB flat; shmem 1.77 / file 1.97 GB.
  Screenshot: SOAK cams on PGM, zegarek on PRV, 10 looks, no dialog.

## Cleanup at the end

Relaunch the GUI without the listener (kill godot, then `run-client.sh --autostart` per keep-godot-gui-open), delete
the SOAK cams look (or ask the owner), check PGM = TŁO BAZWE.

Done 30.11 08:01–08:02: SOAK cams deleted through the GUI (× → "Delete look \"SOAK cams\"?" → OK; the look list now matches
`~/.highascg/soak/gui-baseline/project-before.json` name for name). The driver's own finish took TŁO BAZWE to PGM (it is
on PGM). Godot relaunched plain (`--autostart`, no 6299 listener), nothing holds `/tmp/highascg-gui.lock`. Leftover empty
`media/_soak/` from WO-1133 removed. Soak data stays in `~/.highascg/soak/gui-2026-11-26T19-42-00/`.
