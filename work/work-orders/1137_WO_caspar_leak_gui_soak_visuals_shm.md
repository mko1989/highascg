# WO-1137 — Caspar memory leak: 24 h harder GUI soak with Visuals shm rings routed to Caspar layers
**Area:** caspar-build, godot-client, engine
**Status: DONE (01.12.26 — 22.2 h on the box, 1531 actions / 375 takes / 0 errors, no spike; ended early by the owner. The show-day logs show why no soak reproduced it: see Why the soaks missed it)**

Owner, 30.11, after [WO-1135](./1135_WO_caspar_leak_gui_soak_sdi_cams.md) (82 h, no spike): *"The soak can run for another
24h. Make it more hard on the box. Use visuals as shm output and then routed to Caspar layers."*

## Investigation

- Neither the WO-1133 API soak nor the WO-1135 GUI + SDI soak played a Visuals ring in Caspar. The Visuals tab writes its
  canvas as `/dev/shm/highascg-visuals` (WO-883, Live source), each solo layer position as `visuals-L<n>` (WO-1051), and
  Send plays the canvas on the screen's PGM channel (WO-863). Caspar reads them with the WO-742 shm producer, one per layer
  that plays it. A ring that closes (route back to Main, Live source off) leaves the producer without signal until a new
  ring with that name opens.
- The project had no Visuals stack (`project.visuals.layers` empty, `output.ring` false) before this run.

## What was done

- **Setup through the GUI** (relaunched with the 99_remote listener, as in WO-1135). The Visuals stack is L1 Tunnel,
  L2 Particles, L3 Starfield, L4 Rings, at Render "Screen size", so each ring is 3840×768 at 50 fps. Live source is on;
  L2–L4 are routed Own (rings `visuals-L2..L4`) and L1 stays in the main canvas. Send is on (ch 2 layer 1, under the
  looks).
- New look **SOAK visuals** (L10 `shm://visuals`, L11–L13 `shm://visuals-L4/L3/L2`). Taking it puts 4 shm producers on
  PGM, and the PRV it came from has 4 more. Pre-setup project snapshot:
  `<out>/project-before-vis.json`.
- `tools/soak/soak-gui-visuals.js` (new): Visuals tab actions through the real GUI.
  - Swap a layer's visual: select it, then double-click a scene or library shader in Sources ▸ Visuals (shader compile,
    scene load). Sometimes it opens a folder or scrolls first.
  - Mute and unmute a layer.
  - Move an opacity fader, then put it back at 100 %.
  - Route L2–L4 to Main for 5–90 s and back to Own: the ring drains, closes and reopens under Caspar's producer.
  - Live source off for 5–40 s, then on: all layer rings close and reopen.
  - `repairRoutes()` puts L2–L4 back on Own before each route action and at the end.
- `tools/soak/soak-gui.js`:
  - `--visuals`: busy = 45 % Visuals actions, else the WO-1135 mix. Show = 30 % swaps / routes / mutes.
  - `--hard`: busy waits 2–12 s (was 3–25), show waits 30–150 s (was 60–300). Block weights busy 5 / show 3 / quiet 1;
    quiet lasts 5–20 min (was 10–45).
  - `--cams-look 'SOAK visuals'` makes the soak look the one that is staged, taken and edited (drags + undo).
- Side find, fixed: [WO-1138](./1138_WO_visuals_live_source_switch_stuck_on_air.md). While Send was on, the Live source
  switch could not be turned back on.

## What was VERIFIED

- Each Visuals action ran once on the box before the start:
  - `visSwap` ×2: project layers changed as clicked.
  - `visMute`: the eye came back.
  - `visOpacity`: back to 1.0.
  - `visRoute` L4: `/dev/shm/highascg-visuals-L4` was removed and recreated. `INFO 3` showed `visuals-L4 signal false`,
    then true.
  - `visLive` (after the WO-1138 fix): all 4 rings came back. `INFO 2` had layer 1 `visuals` plus the soak look's 4 shm
    layers, all `signal true`.
  - stage + TAKE of SOAK visuals.
- Run started 30.11 11:57 CET: `--until 2026-12-01T11:57 --cams-look 'SOAK visuals' --visuals --hard`.

### Check-ins

- **30.11 12:53 (0.93 h):**
  - Counts: 65 actions, 20 takes, 0 driver errors, 0 refusals, 0 bursts.
  - Memory: Caspar RSS band 6.55–7.59 GB, Godot 2.06 GB, MemAvailable 50 GB.
  - All 4 rings present.
  - Found [WO-1139](./1139_WO_shm_ring_layer_collapsed_on_save.md): from 12:15 every SOAK visuals stage / take failed with
    `LOADBG … SHM:/VISUALS → 404` (4 per take). A project save had stored the rings as `shm:/visuals`, so PRV / PGM
    played nothing for that look.
  - Fixed and node restarted twice (12:55, 13:19). From 13:19 the look plays its 4 rings again (`signal true`).
  - The 12:15–13:19 window did not exercise the Caspar shm producer on the soak look. Send on ch2 layer 1 kept playing
    `shm://visuals` throughout.
  - The 12:55 restart moved the pointer to the screen centre, so the driver logged `owner-active` and paused about
    10 min.
- **30.11 15:53 (3.9 h):**
  - Counts: 168 actions, 55 takes, 0 errors, 0 refusals, 0 bursts, 0 valves, 0 GUI relaunches.
  - Same Caspar PID 10563.
  - Since 13:19 there have been 104 `SHM NAME visuals…` loads and 0 `404`s.
  - Visuals events: vis-swap 17, vis-route 7, vis-live 4, no state mismatch, no route repair.
  - The only `owner-active` events are the two from my node restarts.
  - Caspar RSS by hour: 6.55–7.59, 6.65–7.45, 6.96–7.70, 7.26–7.94 GB.
    - The floor rise (+0.5 GB) is not anonymous memory. The anon floor stays at 2.65–2.9 GB.
    - It is file mappings (2.03 → 2.27 GB) and shmem (2.01 → 2.25 GB, the soak look's rings mapped again from 13:19).
  - Godot 2.06 → 2.24 GB. MemAvailable 51.8 GB.
  - All 4 rings present, and INFO 2 `visuals` signal true.
  - :0 shows `TAKE ok`.
- **30.11 18:53 (6.9 h):**
  - Counts: 335 actions, 102 takes, 0 errors, 0 refusals, 0 bursts, 0 valves, 0 GUI relaunches.
  - Same Caspar PID 10563.
  - Since 15:53: 180 `SHM NAME visuals…` loads and 0 `404`s. vis-swap 36, vis-route 11, vis-live 2, no mismatch, no repair,
    no owner-active.
  - Caspar RSS by hour (CET 14–18): 6.96–7.70, 7.26–8.03, 7.03–7.80, 7.20–7.95, 7.25–8.38 GB.
    - The floor is flat at about 7.0–7.3 GB.
    - Anon floor 2.55–2.86 GB, file 2.27 GB (stopped growing), shmem 2.12–2.25 GB.
  - Godot 2.23 GB. MemAvailable 51.3 GB.
  - 4 rings present, and INFO 2 `visuals` signal true.
  - :0 shows the Visuals tab with 4 shader layers and L2–L4 on Own.
- **30.11 21:53 (9.9 h):**
  - Counts: 619 actions, 163 takes, 0 errors, 0 refusals, 0 bursts, 0 valves, 0 GUI relaunches.
  - Same Caspar PID 10563.
  - Since 18:53: 240 `SHM NAME visuals…` loads. vis-swap 73, vis-route 20, vis-live 14, no mismatch, no repair, no
    owner-active.
  - The one `404` since 18:53 is the [WO-1136](./1136_WO_decklink_restart_play_race.md) DeckLink race: START at 20:37:41,
    `Could not enable video input` → `404 PLAY FAILED`, retry at +277 ms → `202 PLAY OK`, old producer `Destroyed` at .513.
    `INFO 4` afterwards: decklink, path 1, has_signal true, audio levels present.
  - Caspar RSS by hour (CET 18–21): 7.25–8.38, 7.44–8.36, 7.49–8.53, 7.50–8.35 GB.
    - The floor steps +0.2 GB at 19:00, then is flat at 7.44–7.50 GB.
    - That step is file mappings 2.27 → 2.45 GB and shmem 2.12 → 2.30 GB. Anon is flat at 2.68–2.73 GB.
  - Godot 2.24 GB (flat for 5 h). MemAvailable 50.9 GB.
  - 4 rings present, and INFO 2 `visuals` signal true.
  - :0 shows the Live tab with `TAKE ok`.
- **01.12 00:53 (12.9 h):**
  - Counts: 839 actions, 214 takes, 0 errors, 0 refusals, 0 bursts, 0 valves, 0 GUI relaunches.
  - Same Caspar PID 10563.
  - Since 21:53: 168 `SHM NAME visuals…` loads and 0 `404`s (both day logs). vis-swap 43, vis-route 21, vis-live 12, no
    mismatch, no repair, no owner-active.
  - 1 DeckLink START; its first PLAY won.
  - Caspar RSS by hour (CET 21–00): 7.50–8.35, 7.62–8.50, 7.57–8.54, 7.70–8.33 GB.
    - The floor creeps about +0.07 GB/h (7.50 → 7.70 over 3 h).
    - Anon floor 2.73 → 2.82 GB, shmem 2.31 → 2.41 GB, file flat at 2.46 GB. Watch it at the next check-ins.
  - Godot 2.25 GB (flat). MemAvailable 51.0 GB.
  - 4 rings present, and INFO 2 `visuals` signal true.
  - :0 shows the Live tab with `TAKE ok`.
- **01.12 03:53 (15.9 h):**
  - Counts: 1063 actions, 272 takes, 0 errors, 0 refusals, 0 bursts, 0 valves, 0 GUI relaunches.
  - Same Caspar PID 10563.
  - Since 00:53: 288 `SHM NAME visuals…` loads. vis-swap 33, vis-route 18, vis-live 8, no mismatch, no repair, no
    owner-active.
  - The one `404` is again the WO-1136 DeckLink race: START 03:18:09, `Could not enable video input`, retry +277 ms
    `202 PLAY OK`, old producer `Destroyed` +.2 s.
  - SOAK visuals on PGM at the time of the check: INFO 2 `visuals`, `-L4`, `-L3`, `-L2` all signal true, and the
    :0 PGM monitor showed the shader.
  - Caspar RSS by hour (CET 00–03): 7.70–8.41, 7.69–8.52, 7.71–8.54, 7.75–8.57 GB.
    - The creep seen at 00:53 has slowed to about +0.02 GB/h (7.70 → 7.75).
    - Anon floor 2.65–2.93 GB, no trend. Shmem 2.31–2.58 GB, depends on what is on air. File flat at 2.46 GB.
  - Godot 2.26 GB. MemAvailable 51.0 GB.
- **01.12 06:53 (18.9 h):**
  - Counts: 1358 actions, 333 takes, 0 errors, 0 refusals, 0 bursts, 0 valves, 0 GUI relaunches.
  - Same Caspar PID 10563.
  - Since 03:53: 212 `SHM NAME visuals…` loads and 0 `404`s. vis-swap 63, vis-route 22, vis-live 18, no mismatch, no repair,
    no owner-active.
  - 1 DeckLink START, which won its first PLAY.
  - Caspar RSS by hour (CET 03–06): 7.75–8.57, 7.64–8.53, 7.65–8.59, 7.91–8.79 GB.
    - The floor step at 06:00 (+0.26 GB) is file mappings (2.46 → 2.56 GB, newly opened media) and shmem (2.58 GB).
    - Anon floor 2.74–2.88 GB, flat.
  - Godot 2.27 GB. MemAvailable 51.2 GB.
  - 4 rings present, and INFO 2 `visuals` signal true.
  - :0 shows the Visuals tab with 4 shader layers.
- **01.12 09:53 (21.9 h):**
  - Counts: 1524 actions, 371 takes, 0 errors, 0 refusals, 0 bursts, 0 valves, 0 GUI relaunches.
  - Same Caspar PID 10563.
  - Since 06:53: 132 `SHM NAME visuals…` loads and 0 `404`s. vis-swap 32, vis-route 19, vis-live 6, no mismatch, no repair,
    no owner-active, no DeckLink START.
  - SOAK visuals was on PGM at the time of the check: INFO 2 `visuals`, `-L4`, `-L3`, `-L2` all signal true.
  - Caspar RSS by hour (CET 06–09): 7.91–8.79, 8.02–8.72, 7.70–8.63, 8.07–8.79 GB.
    - The anon floor swings 2.72–3.10 GB hour to hour (no monotone climb), with file 2.56 GB and shmem 2.41 GB.
  - Godot 2.27 GB (flat since 21:00). MemAvailable 51.2 GB.
  - :0 shows the Visuals tab with 4 shader layers and the canvas preview live.

## Results

The run was ended early by the owner on 01.12 at 10:06 CET (SIGTERM; the driver took TŁO BAZWE to PGM on exit).
- **Totals:** 22.2 h of driver time, 1531 actions, 375 takes, 0 action errors, 0 refusals, 0 bursts, 0 valve restarts,
  0 GUI relaunches. One Caspar process throughout (pid 10563, up since 26.11).
- **Report:** `node tools/soak/soak-report.js ~/.highascg/soak/gui-vis-2026-11-30T10-43-54`. As in WO-1135, "failed 375"
  is the GUI-run artefact (GUI take events carry no `ok` field).

- **No spike.** RSS went 6936 → 8762 MB, max 9003 MB. MemAvailable stayed at or above 50.9 GB.
  - The report's "≥ 500 MB in 10 min" rows are the take saw-tooth (load next look, then unload old), spread over all looks
    and phases. None continued.
  - Per-look step 60 s after a take (median): SOAK visuals −111 MB (101 takes, the most-taken look), reklamy +86, intro +68.
- **Slopes over the run:** RSS +52 MB/h, anon +14.8, shmem +18.8, GPU +20 MiB/h.
  - smaps start → end: `[anon]` +768 MB (+76 mappings), `/dev/nvidiactl` +542 MB (+52), heap +6 MB.
  - Threads 249 → 399. These are the shm producers (8 per SOAK visuals take, 4 on PRV + 4 on PGM) and their buffers.
  - The anon floor per hour moved 2.55 → 3.10 GB with no monotone climb.
  - The floor rises came in steps with new media / rings (file 2.03 → 2.56 GB, shmem 2.01 → 2.41 GB).
  - That is ~0.05 GB/h. It is not the 4–8 GB/h of the show-day events.
- **Visuals shm rings in Caspar layers had no memory effect.** 1100+ `SHM NAME visuals…` loads, 60+ ring close/reopen
  cycles (route to Main and back, Live source off/on) and ~300 visual swaps behind live rings left no step that stayed.
- **Side finds, both fixed during the run:**
  - [WO-1138](./1138_WO_visuals_live_source_switch_stuck_on_air.md): the Live source switch was stuck on air.
  - [WO-1139](./1139_WO_shm_ring_layer_collapsed_on_save.md): a project save stored `shm://visuals` as `shm:/visuals`, so
    takes sent `SHM:/VISUALS` and got 404. Takes failed 12:15–13:19 on 30.11.
  - WO-1136's DeckLink retry recovered both lost races in this run (20:37:41 and 03:18:09).

## Why the soaks missed it (01.12, from the Caspar logs)

WO-1133 (45 h API), WO-1135 (82 h GUI + SDI) and this run (22 h GUI + Visuals) all ran **after 21.11**. The show-day
events (30.7 GB in 3.6 h on 13.11, 15 GB in 1.8 h on 17.11, the OOM at ~50 GB on 20.11) all happened **before** it. On
those days Caspar was receiving load that none of the soaks had. Counted from `~/highascg/log/caspar_2026-11-*.log`
(lines `Received message from`):

- **`INFO 2` once a second, around the clock, 11.11 → 20.11 20:16.**
  - 54k–105k INFO per day, exactly 3600 per hour even at night (20.11: 72 107 of 72 264 are `INFO 2`).
  - From 21.11 it is 0–108 per day. Soak days: 169 in total.
  - Source: the Zoom bridge's return-feed check (`src/zoom/zoom-audio.js`), stopped by WO-1130 (31565fb7,
    20.11 20:07). The node restart that loaded WO-1130 is the 20:16 cut-off.
- **The Zoom bridge's STREAM consumer on PGM: `ADD 2-9277 STREAM udp://127.0.0.1:52232 -vn -codec:a pcm_s16le …`.**
  - 11 800 ADDs on 11.11 alone (the check re-adding it), and a few per day after that.
  - Present in the 17.11 event windows (5 adds at 14:18).
  - 0 in all soak days. Only `port_720` / `751` are on the channels now.
- **The 17.11 event had almost no playout traffic.**
  - The two runs that day (14:18 → 15:58 and 16:02 → 18:21, build 8a2e29372) contain 6–8k INFO, 300 CINF, 21–32 PRINT,
    the Zoom consumer, a dozen MIXER commands and 3 DeckLink PLAYs. No look cycling.
  - The 13.11 window (07:57 → 11:33) does have looks, but also 13k INFO.
  - So every soak drove the traffic that the 17.11 event lacked (takes, looks, editor, PRV clears, DeckLink starts,
    Visuals rings). It never ran what the event windows share: the Zoom bridge and its 1 Hz `INFO 2`.
- **Rate check (a hint, not proof).** 30.7 GB / 3.6 h ≈ 2.4 MB/s and 15 GB / 1.8 h ≈ 2.3 MB/s, the same steady rate twice.
  That is the order of raw 48 kHz channel audio (16 ch × 4 B × 48 000 = 3.1 MB/s), which an audio consumer that stops
  draining would pile up. A video-frame leak would be far faster (one 3840×768 frame is 11.8 MB).
- **Builds.** 13.11 and the 17.11 runs before 19:14 were 8a2e29372. The 20.11 OOM was 2b608f13a, the build all soaks
  ran on. So the build alone does not explain the difference.

**Next (not run):** an A/B on the box with the Zoom bridge path and nothing else.
1. `ADD 2-9277 STREAM …` exactly as `zoom-audio.js` sends it, with no reader on :52232 and then with pw-cat reading.
2. Separately, `INFO 2` at 1 Hz through node.
Watch Caspar RSS per minute in each arm. A 2.3 MB/s climb in one arm names the trigger.

## Cleanup (at the end)

Send off, Live source off, then clear the solo routes and remove the Visuals layers (back to the empty stack). Delete the
SOAK visuals look. PGM goes back to the look that was on at the start (TŁO BAZWE). Relaunch the GUI plain. Diff the
project against `project-before-vis.json`.

**Done 01.12 10:06–10:12, through the GUI** (remote listener; layer removal and look delete by direct click, since the
driver's deny list blocks them):
- Send to screen off. `visuals_on_air.json` is gone and ch2 layer 1 is `empty`.
- Live source off. No `highascg-visuals*` in /dev/shm.
- L2–L4 routed back to Main. Live source had to go on for a moment, because the route toggles only exist while it is
  on. `output.solo` is gone.
- 4 Visuals layers removed.
- SOAK visuals deleted (confirm dialog "Delete look "SOAK visuals"?" → OK). 9 looks left.
- PGM is TŁO BAZWE (ch 3).
- `visuals.sync` had drifted to −40 (a random driver click). Set back to 0 with `POST /api/project/autosave`
  (rev 1454 → 1455).
- GUI relaunched plain (`run-client.sh --autostart --tab=Live`, no `--e2e`). Screenshot: 9 looks, TAKE idle.
- Diff vs the pre-setup project: `project-before-vis.json` was written after the Visuals stack was built, so the
  reference is the WO-1135 baseline `~/.highascg/soak/gui-baseline/project-before.json` (26.11). After sorting keys and
  rounding floats, the project is identical to it. The only exceptions are `rev` / `savedAt` and `visuals.params`, which
  are live audio-driven values.
