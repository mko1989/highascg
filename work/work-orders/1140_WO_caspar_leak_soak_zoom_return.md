# WO-1140 — Caspar leak soak with the Zoom return on PGM (Zoom STREAM consumer, then plus the 1 Hz INFO)
**Area:** audio, amcp
**Status: DONE (02.12: ~20 h with the Zoom return on PGM, ~15 h of it with the 1 Hz INFO 2; no leak; ended early when the owner's project load restarted Caspar; fix in WO-1141)**

Follow-up of [WO-1137](./1137_WO_caspar_leak_gui_soak_visuals_shm.md). Three soaks (WO-1133/1135/1137, ~150 h) never
reproduced the show-day leak. The Caspar logs show the Zoom bridge ran on every leak day and in none of the soaks:
- the return-feed STREAM consumer `ADD 2-9277 STREAM udp://127.0.0.1:52232 … pcm_s16le`;
- the feed check's `INFO 2` at exactly 3600/h, until WO-1130 (31565fb7, 20.11 20:16).
The owner asked (01.12) for a soak with the Zoom output on.

## Investigation

- **Why the Zoom output was on at all.** `src/zoom/zoom-audio.js` saves `{enabled, feed}` to `~/.highascg/zoom-audio.json`.
  `restore()` turns it back on at every node start, "bring back what the operator left enabled". So after one Zoom
  test the return stayed attached to PGM across every restart, show or no show, until someone turned it off. On
  01.12 the file read `{"enabled":false,"feed":"pgm:1"}`.
- **What the INFO was for.** The return has a mix-minus guard. `syncFeed` sends `INFO <feed ch>` to see whether the
  feed plays the Zoom input (`udp://…:52233`, directly or through a `route://` two levels deep), because sending it back
  would echo. It also checks the reply for `port_9277` to see whether the consumer is still attached, which matters
  after a Caspar restart. Before WO-1130 this ran on the 2 s tick, so on the box it was 1 INFO/s around the clock.
  Since WO-1130 it runs only when the feed, the Caspar connection or OSC content changes, plus a 60 s backstop.
- Consumer ADDs per day (`grep "ADD [0-9]-9277"` in `~/highascg/log/caspar_*.log`):
  - 10.11–20.11: 1–17 per day, about one per Caspar start;
  - 11.11: one 400-ERROR storm of 11 788 between 12:54 and 18:xx;
  - 21.11 onward: none.
- Leak growth on 13.11 and 17.11 was ~2.3 MB/s, the same order as the consumer's raw audio. The ffmpeg STREAM consumer
  logs `Unused option ar=48000` and `Unused option vn=-codec:a` at every ADD (`-vn` takes no value). The real arguments
  differ from the intended ones.

## Plan / setup (01.12)

- Box baseline: `~/.highascg/soak/zoom-pre/project-before.json` (also `<out>/project-before-zoom.json`).
- Look **SOAK cams** re-created: L10–L12 = `route://4-1`, `route://5-2`, `route://6-3` (DeckLink 1–3), side by side on
  the 3840×768 canvas. Sent through the clients' own deck path (WS `scene_deck_sync`, as in set-look-source.js),
  because autosave cannot add looks. It shows in the GUI with live thumbnails.
- Zoom output turned on the way the UI does it: `POST /api/zoom/audio {"enabled":true,"feed":"pgm:1"}`.
  - Private PipeWire up; tap and feeder `pw-cat` running; node listening on UDP :52232.
  - `INFO 2` lists the consumer `udp://127.0.0.1:52232?pkt_size=1316`.
- Caspar restarted (`caspar-systemd-control.sh restart`) for a clean baseline: pid 10563 → 109892, RSS 3.0 GB.
  node re-added `2-9277` within 10 s.
- Soak: `systemd-run --user --unit=highascg-gui-soak flock -o /tmp/highascg-gui.lock node tools/soak/soak-gui.js
  --until 2026-12-02T12:00 --out ~/.highascg/soak/gui-zoom-2026-12-01T12-05 --cams-look 'SOAK cams' --hard`
  (`CURRENT-GUI-SOAK` points there).
- **Arm A, 12:03–16:00:** the Zoom return as the current code runs it, with the WO-1135 GUI operator mix on top.
- **Arm B, 16:00 → end:** arm A plus `INFO 2` once a second, the pre-WO-1130 show-day pattern.
  - Tool: `tools/soak/soak-info-poll.js` (new) sends it through node's AMCP (`/api/amcp/raw`), never its own :5250 socket.
  - Unit `highascg-info-poll`. It logs per minute to `<out>/info-poll.jsonl` and writes start/stop to events.jsonl.
- Reading: on show days the leak was ~8 GB/h. A spike in either arm shows within the hour, and the 2 GB burst capture
  records smaps, threads and logs.

## Check-ins

- **01.12 13:17 (1.2 h, arm A).**
  - Driver: 78 actions, 29 takes, 0 errors, 1 GUI relaunch (the start, to get the soak listener).
  - Caspar pid 109892 throughout. The Zoom consumer stays on `INFO 2`, the feeder `pw-cat` is alive, and
    `/api/zoom/audio` reports no error. There was 1 consumer ADD (the post-restart re-attach) and 279 `INFO 2` from
    node since 12:00 (the change-driven check).
  - **Burst 12:07 is warm-up, not the leak.** The first take (reklamy, HAP 3840×768 + PNGs) on the freshly restarted
    Caspar's empty PGM took RSS from 3.2 to 5.4 GB in one minute.
    - smaps 12:03→12:13: anon +899 MB, nvidiactl +734 MB.
    - Afterwards RSS sat at 5.1–6.1 GB per 10-min bin. The hourly bin maximum went 5677 → 6123 MB (+0.45 GB/h).
    - smaps 12:13→13:13: anon +684 MB, nvidiactl +77 MB.
  - Far below the show-day ~8 GB/h. Anon is worth watching: it went up and down with the looks on air, so it is not
    yet a slope.
- **01.12 16:17 (4.2 h: arm A complete, arm B 17 min).**
  - Driver: 342 actions, 131 takes, 0 errors, 3 DeckLink STARTs. No new bursts, valves or GUI relaunches. Caspar pid
    109892 throughout.
  - **Arm A (12:03–16:00, Zoom return only): no leak.**

    | Hour (CET) | RSS min–max (MB) | anon floor (MB) |
    |---|---|---|
    | 13 | 5250–6305 | 2217 |
    | 14 | 5214–6441 | 2137 |
    | 15 | 5337–6422 | 2135 |
    | 16 | 5526–6361 | 2325 |

    The hourly maximum holds at 6.3–6.4 GB. Anon moves with the looks on air; its floor is flat. The 13:17 "+684 MB
    anon" was not a slope.
  - **Arm B running.** `info-poll-start` came at 16:00:00. Since then 60/min, 0 errors, mean reply 3 ms. Caspar's log
    has 1089 `INFO 2` in the 16:xx hour so far. The consumer is still attached, the feeder `pw-cat` (pid 109150) is
    the same process, and `/api/zoom/audio` reports no error. The GUI looks normal (TŁO BAZWE on PGM, FastTrack on PRV).
- **01.12 19:17 (7.2 h; arm B 3.3 h).**
  - Driver: 662 actions, 270 takes, 1 error. The error is `no look card "SOAK cams" on screen` at 18:44, the same
    single miss WO-1135 had; the deck had scrolled. 4 DeckLink STARTs, and all three inputs have `has_signal true`. No
    new bursts or valves. Caspar pid 109892.
  - **Arm B (Zoom return + 1 Hz `INFO 2`): no leak.**

    | Hour (CET) | RSS min–max (MB) | anon floor (MB) |
    |---|---|---|
    | 17 | 5689–6790 | 2321 |
    | 18 | 5736–6659 | 2367 |
    | 19 | 5961–6674 | 2585 |

    The poller sent 11 821 `INFO 2` in 197 min with 0 errors, max mean reply 5 ms. Caspar's log has 3831/3948/3850
    `INFO 2` per hour for 17:00–19:59 CET, the show-day 3600/h plus node's own checks.
  - The anon floor drifts up ~0.1 GB/h since 14:00 (2135 → 2585 MB). That is two orders below the show-day rate. Watch
    whether it keeps going.
  - Threads swing 267–537 with the looks on air (SOAK cams vs HAP looks), with no upward trend. The consumer is
    attached, the same feeder `pw-cat` 109150 is running, and Zoom audio reports no error. GUI looks normal: SOAK cams
    (3 DeckLinks) on PGM, PGRP27 on PRV.
- **01.12 22:17 (10.2 h; arm B 6.3 h).**
  - Driver: 782 actions, 322 takes, still 1 error. No new event types. Caspar pid 109892.
  - **Arm B continues with no leak.**

    | Hour (CET) | RSS min–max (MB) | anon floor (MB) | note |
    |---|---|---|---|
    | 19 | 5928–6827 | 2552 | |
    | 20 | 5687–6651 | 2295 | |
    | 21 | 5611–6876 | 2219 | |
    | 22 | 6683–6770 | 3291 | quiet block, qr held on PGM and FastTrack on PRV |

    The 19:17 "anon floor +0.1 GB/h" did not continue: it is back to 2.2 GB, the arm-A level.
  - The poller sent 22 621 `INFO 2` in 377 min, 0 errors, max mean reply 6 ms. The consumer is attached, the same
    feeder `pw-cat` 109150 is running, Zoom audio reports no error, and the GUI looks normal.
- **02.12 01:17 (13.2 h; arm B 9.3 h).**
  - Driver: 911 actions, 390 takes, still 1 error. No new event types. Caspar pid 109892.
  - **Arm B continues with no leak.**

    | Hour (CET) | RSS min–max (MB) | anon floor (MB) |
    |---|---|---|
    | 22 | 5853–6785 | 2461 |
    | 23 | 6052–6962 | 2644 |
    | 00 | 5727–6832 | 2319 |
    | 01 | 5869–6905 | 2461 |

  - The poller sent 33 421 `INFO 2` in 557 min, 0 errors. The consumer is attached, the same feeder `pw-cat` 109150 is
    running, and Zoom audio reports no error.
  - Screenshot: SOAK cams on PGM shows black. All three inputs report `has_signal true`, and layers 10–12 are on ch 2.
    The cameras are filming the unlit warehouse at night; at 19:17 the same look showed an image.
- **02.12 04:17 (16.2 h; arm B 12.3 h).**
  - **Still no leak.**

    | Hour (CET) | RSS min–max (MB) | anon floor (MB) |
    |---|---|---|
    | 01 | 5844–6905 | 2397 |
    | 02 | 5931–6417 | 2468 |
    | 03 | 6037–6974 | 2573 |
    | 04 | 6131–7016 | 2667 |

    The anon floor is in its 2.1–2.7 GB band, a nudge up overnight that came back down after the 19:17 one.
  - The poller sent 44 221 `INFO 2` in 737 min, 0 errors. The consumer is attached, the same feeder `pw-cat` 109150 is
    running, and Zoom audio reports no error. Caspar pid 109892, no new bursts or valves.
  - **Driver: 112 action errors in one streak, 02:09–03:15 CET.** Then it recovered by itself; 0 errors after 03:15.
    - All of them needed the look deck: `no look card on screen`, `no look card "SOAK cams"`, `no such control on
      screen`, and `reading 'cx'` (a TAKE/Close button not in the list).
    - In the same hour, 23 tab visits, 19 source browses, 16 hovers and 5 inspector-page switches succeeded. So the Live
      tab was reachable but its deck/editor area was not in the GUI's element list.
    - The streak began right after an editor session on FastTrack (02:07:43, which took it) and a Settings tab visit
      (02:09:36). It ended after an inspector-page switch (03:15:35), and the next stage of SOAK cams worked.
    - No screenshot exists from the hour, so the state is not known. The 04:17 screenshot is normal: TŁO BAZWE on PGM,
      Cosy on PRV, 10 cards.
    - Fewer takes during that hour; the Caspar measurement itself was not affected.
    - Added a watcher, unit `highascg-soak-errshot` (`<out>/err-shot.sh`). It saves a :0 screenshot plus the event to
      `<out>/error-shots/` on any action-error, at most one per 3 min, so a repeat can be read.
- **02.12 06:44: extended to Thursday 03.12 10:00 (owner).**
  - Both units were restarted with the same `--out` and the new `--until`:
    - `highascg-gui-soak … --until 2026-12-03T10:00 --cams-look 'SOAK cams' --hard`;
    - `highascg-info-poll … --until 2026-12-03T10:00`, starting at once.
  - The INFO poll had a 0.05 s gap (`info-poll-stop` / `-start` in events.jsonl).
  - Run-1 driver totals are in `<out>/status-run1.json`: 18.7 h, 1268 actions, 521 takes, 113 errors. The counters in
    status.json start again from 06:44.
  - Caspar (pid 109892), the Zoom return and samples.csv continued untouched.
  - **Slip:** stopping the soak unit also killed the Godot GUI. The driver's relaunched GUI lives in the unit's cgroup
    despite `setsid`, so systemd's control-group kill took it too. Run-1's "put the starting look back" step therefore
    failed (`restore-error`, ECONNRESET). The new driver found the listener silent and relaunched the GUI, pid 1076821;
    the first take was at 06:52.
  - Next time, extend without killing the GUI: start the driver with `--property=KillMode=process`, or launch the GUI
    outside the unit.
  - The run-1 driver unit peaked at 975 MB of memory over 18.7 h (WO-1137: 85 MB over 22 h). A driver-side growth,
    perhaps the error streak's retries; not Caspar. Watch it in run 2 (`systemctl --user status highascg-gui-soak`).

## Result (02.12)

- **The soak ended early, at about 07:05 CET 02.12.** The owner loaded `gutmanny_26`, and the load restarted Caspar
  (pid 109892 → 1136745, new channel layout). A soak on the new process would be a different test, so it was stopped
  there (owner: "it doesnt make sense to run the soak now as ive restarted the caspar").
- **Totals:** run 1 18.7 h (1268 actions, 521 takes, 113 errors, `<out>/status-run1.json`) + run 2 ~1.7 h (69 actions,
  31 takes, 0 errors), all on Caspar pid 109892.
  - Arm A (Zoom return only): 4 h.
  - Arm B (Zoom return + 1 Hz `INFO 2` through node): ~15 h, ~50k INFO, 0 poll errors.
- **No leak in either arm.** Hourly Caspar RSS maxima stayed 6.3–7.0 GB; anon floor 2.1–2.7 GB (samples.csv).
  Show days: +15–30 GB within 2–4 h.
- So neither the Zoom STREAM consumer with its feeder reading nor the show-day INFO rate reproduces the leak on its own,
  on this build, with this content. The trigger is still unknown.
- **What WO-1141 fixes anyway.** The return should not have been on at all on days without a call, and its
  feed check still sent ~200 `INFO 2`/h in arm A (393 in 2 h, Caspar log). WO-1141 ties the return to a running Zoom
  client and cuts the check to one INFO, only when the answer can change.

## Cleanup at the end

1. Stop `highascg-soak-errshot`. `POST /api/zoom/audio {"enabled":false}`, and check that `INFO 2` no longer lists 9277.
2. Stop `highascg-info-poll`.
3. Delete SOAK cams.
4. Relaunch the GUI plain.
5. PGM = TŁO BAZWE.

Done 02.12 ~07:30:
- `ended` event written;
- `highascg-soak-errshot`, `highascg-info-poll` and `highascg-gui-soak` stopped;
- Zoom audio `{"enabled":false}`: no 9277 on ch 2, no pw-cat;
- GUI relaunched plain;
- cron check-ins cancelled.

Not done:
- Step 3: the SOAK cams look stays in the inactive `90c_pgrp_hilton_wawer` project. The owner is working in
  `gutmanny_26`; delete it when 90c is next loaded.
- Step 5: not applicable, since the owner's project is on air.

## Follow-ups

- Both done in [WO-1141](./1141_WO_zoom_return_only_while_zoom_runs.md): the return exists only while the Zoom client
  runs; the consumer args were fixed.
