# WO-1141 — Zoom return feed only while the Zoom client runs; one INFO per check; consumer args fixed
**Area:** audio, amcp
**Status: DONE (02.12: offline smokes + on the box: no consumer/feeder/INFO without Zoom; attach on Zoom start, clean args, 48 kHz feed; REMOVE on quit)**

Follow-up of [WO-1140](./1140_WO_caspar_leak_soak_zoom_return.md). The owner (02.12): "make sure the info spam doesnt
happen and that the zoom output is NOT enabled when there is no actual zoom output configured."

## Investigation

- **The return ran with no Zoom at all.** `~/.highascg/zoom-audio.json` holds `{enabled, feed}`. `restore()`
  (`src/zoom/zoom-audio.js`) re-applied it on every node start (`restoreZoomOnBoot`, `src/zoom/zoom-session.js`), on
  every `GET /api/zoom/audio` and in `prepareZoomAppLaunch`. Enabled meant:
  - Caspar STREAM consumer `ADD 2-9277 STREAM udp://127.0.0.1:52232 …` on PGM;
  - a `pw-cat --playback` feeder;
  - the feed check's AMCP traffic.

  None of these depended on Zoom running. The WO-1137 Caspar log count shows them on every leak day (10.–20.11), whether or
  not there was a call.
- **INFO load per sync.** `syncFeed()` sent 2 INFOs per pass:
  - `feedHasZoomIn` asked `INFO <feed>` (mix-minus) and recursed into `route://` sources;
  - then a second `INFO <feed>` to look for `port_9277`.

  The skip key held the OSC clip signature of **every** channel, so any take on any channel (PRV, operator compose,
  inputs) re-ran the check. WO-1140 arm A measured 393 `INFO 2` in 2 h (~200/h) from the bridge alone. Before
  WO-1130 it was 3600/h.
- **Consumer args were wrong** (Caspar log 02.12 07:58:45, and on every ADD since WO-1012):
  ```
  [warning] ffmpeg[udp://127.0.0.1:52232?pkt_size=1316] Unused option ar=48000
  [warning] ffmpeg[udp://127.0.0.1:52232?pkt_size=1316] Unused option vn=-codec:a
  ```
  - `ffmpeg_consumer.cpp:517` parses options with `-(?<NAME>[^\s]+)(\s+(?<VALUE>[^\s]+))?`, so the valueless `-vn`
    took `-codec:a` as its value and `pcm_s16le` was lost.
  - `-vn` is not needed: the consumer only makes a video stream when the output format has a video codec, and `s16le`
    has none.
  - `-ar` is not an option the consumer reads; the channel is already 48 kHz.
  - The same `-vn … -ar 48000` string is in the WO-976 FFT tee (`2-9276`); not touched here (see Follow-ups).

## What was done

- `src/zoom/zoom-audio.js`:
  - **Gate on Zoom running.** New dep `zoomRunning` (default `zoomClientRunning()`, `pgrep -x zoom`, the same test as
    `zoom-session.js`). `syncFeed()` checks it on every tick and puts it in the skip key. While Zoom is not running:
    - the consumer is removed if this node run attached it;
    - the feeder stops;
    - no INFO is sent and there is no 60 s backstop either;
    - the status note says "sent only while the Zoom client runs".

    Zoom starting or quitting changes the key, so the return attaches or comes off on the next 2 s tick.
  - **Leftover sweep.** A consumer an earlier node run left on Caspar is looked for once per Caspar connection (epoch),
    with one INFO, and removed.
  - **One INFO per check.** The mix-minus test reuses the feed channel's INFO reply for the `port_9277` test. An echo
    REMOVE uses the same reply, so no extra INFO goes out before it. `route://` sources are still followed two levels.
  - **Narrower key.** `contentSig(channels)` covers only the feed channel and the channels it routed at the last check.
    `oscContentSignature(ctx, channels)` takes the list; with no list it still covers every channel.
  - **Consumer args:**
    `ADD <ch>-9277 STREAM udp://127.0.0.1:52232?pkt_size=1316 -codec:a pcm_s16le -filter:a pan=stereo|c0=c0|c1=c1 -format s16le`.
  - `status()` reports `zoomRunning`.
- `src/zoom/zoom-launch-env.js`: `zoomClientRunning()`. It lives here because zoom-audio.js was at the 500-line limit.
- Kept as before:
  - `enabled` and `feed` stay the operator's choice, and restore at boot still starts the private PipeWire daemon and
    the Zoom → HighAsCG tap. The daemon must be up before Zoom starts, or Zoom binds no sink.
  - Neither touches Caspar.

Why not just stop restoring at boot? An operator who enabled the return and then starts Zoom expects it to work. A
check on the actual Zoom process covers that case, and still keeps Caspar free whenever there is no call.

- Smokes:
  - `tools/smoke/smoke-wo1012-zoom-audio.test.js`:
    - the rig takes a `zoom.up` toggle;
    - exact ADD string;
    - 3 new cases: no Zoom → no consumer, feeder or INFO for 80 s of ticks, and Zoom start / quit attaches and removes
      the return; the leftover sweep runs once per epoch; one INFO per check with the key covering feed + routed
      channels;
    - `oscContentSignature` with a channel list.
  - `smoke-wo1106-zoom-engine-audio.test.js` and `smoke-wo1106-misc-zoom.test.js`: rigs inject
    `zoomRunning: async () => true`. Without it they fell through to the real `pgrep` and saw no Zoom.

## What was VERIFIED

- **Offline:** every Zoom smoke passes: `smoke-wo1012-zoom-audio` (12/12, 3 new), `-zoom`, `-zoom-host`, `-zoom-ui`,
  `smoke-wo1106-*zoom*` (6 files), `smoke-cwc-engine-holes` and `smoke-wo1084-next-show-setup`.
- **Gates 02.12:**
  - curated offline suite (`xvfb-run npm run test:ci`): 7568 pass, 0 fail, 6 skipped;
  - Godot suite: 30126 passed, 0 failed;
  - lint, format, file-lines, unwired-exports, script-paths, `index.js --no-http`, check-wos: all OK;
  - require-integrity flags only local Syncthing sync-conflict files.
- `npm-audit-ci` was red before this change on a new `ws` advisory (GHSA-37g9-w4hg-h9qr, ws ≤ 8.22.2, via osc). ws was
  bumped to ^8.23.1 (dependency + override) in a separate commit. Node restarted on it: API up, no errors in the
  journal, GUI connected.
- **Box, 02.12 (Caspar pid 1136745, gutmanny_26 on air).** Node restarted 08:31:08 (`kill -TERM` MainPID 3314620).
  Then `POST /api/zoom/audio {"enabled":true,"feed":"pgm:1"}`, with Zoom not running.
  - **Zoom not running:**
    - Status: `zoomRunning:false`, note "sent only while the Zoom client runs".
    - Only the tap `pw-cat --record` runs; no feeder.
    - `INFO 2` shows no `port_9277` / `:52232`.
    - Caspar log 08:31:15 → 08:34:28: every `INFO <ch>` sits in node's startup second (08:31:15.9–16.2). The bridge
      sent one more, 08:31:16.723, the leftover check for this Caspar connection. After that, **zero INFO for 3 min**.
  - **Zoom started** (`POST /api/zoom/launch`, 08:34:45):
    - 08:34:47.032 one `INFO 2`, then
      `ADD 2-9277 STREAM udp://127.0.0.1:52232?pkt_size=1316 -codec:a pcm_s16le -filter:a pan=stereo|c0=c0|c1=c1 -format s16le`.
    - ffmpeg `Initialized`, with **no "Unused option" warnings** (before: `ar=48000`, `vn=-codec:a` on every ADD).
    - The feeder `pw-cat --playback` started and read 579 896 bytes in 3 s = 193 kB/s, which is 48 kHz × 2 ch × s16.
    - Status `zoomRunning:true`.
  - **Zoom quit** (`POST /api/zoom/quit`, 08:35:07):
    - 08:35:09.003 `INFO 2`, then `REMOVE 2-9277`, then ffmpeg `Uninitialized`.
    - The feeder is gone, and the status note is back to "sent only while the Zoom client runs".
- Left as found: Zoom audio `{"enabled":false}`, no pw-cat, Zoom not running, GUI up.

## Follow-ups

- The WO-976 FFT tee consumer (`2-9276`, `src/audio/fft-channel-source.js`) carries the same `-vn … -ar 48000` args and logs the same
  "Unused option" warnings. It is in use (DM3 shader FFT), so changing it needs its own on-box check.
