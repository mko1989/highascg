# WO-1137 — Caspar memory leak: 24 h harder GUI soak with Visuals shm rings routed to Caspar layers
**Area:** caspar-build, godot-client, engine
**Status: IN PROGRESS (30.11.26 11:57 → 01.12 11:57, unit highascg-gui-soak, out ~/.highascg/soak/gui-vis-2026-11-30T10-43-54)**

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

## Cleanup (at the end)

Send off, Live source off, then clear the solo routes and remove the Visuals layers (back to the empty stack). Delete the
SOAK visuals look. PGM goes back to the look that was on at the start (TŁO BAZWE). Relaunch the GUI plain. Diff the
project against `project-before-vis.json`.
