# WO-1142 — Audio-reactive channel tee (STREAM 9276): drop `-vn` / `-ar` that Caspar never read
**Area:** audio, amcp
**Status: DONE (02.12: smoke + on the box: clean ADD on ch 2 and ch 3, no "Unused option", FFT engine 30 Hz frames, rms 0.226 on a test clip)**

Follow-up of [WO-1141](./1141_WO_zoom_return_only_while_zoom_runs.md), which found the bad args on the Zoom return. The
WO-976 channel-as-FFT-source tee (`src/audio/fft-channel-source.js`) used the same string. The owner (02.12): "this needs to
be fixed. you can run any tests you need now."

## Investigation

- `FFT_CHANNEL_FORMAT_ARGS` was `-vn -codec:a pcm_s16le -ar 48000 -filter:a pan=stereo|c0=c0|c1=c1 -format s16le`.
- Caspar log, every ADD of `<ch>-9276` (7 times in Nov–Dec):
  ```
  [warning] ffmpeg[udp://127.0.0.1:52230?pkt_size=1316] Unused option vn=-codec:a
  [warning] ffmpeg[udp://127.0.0.1:52230?pkt_size=1316] Unused option ar=48000
  ```
- How Caspar parses the options (`ffmpeg_consumer.cpp:517`, regex `-(?<NAME>[^\s]+)(\s+(?<VALUE>[^\s]+))?`):
  - every `-name` takes the next token as its value, so `-vn` swallowed `-codec:a` and `pcm_s16le` was dropped;
  - per-stream options need a `:a` / `:v` suffix (`Stream(…)`, around `:100`); `-ar` has none and is never read;
  - a video stream exists only if the output format has a video codec, and `s16le` has none.
- So the audio was right by accident: s16le's default codec is pcm_s16le, and the channel is already 48 kHz.
- Owner-visible effect: two warnings per ADD.
- Risk: the args did not say what they do. Any edit near `-vn` (e.g. another `-codec:a`) would silently not apply.

## What was done

- `src/audio/fft-channel-source.js`: args are now `-codec:a pcm_s16le -filter:a pan=stereo|c0=c0|c1=c1 -format s16le`,
  with the parsing rule in the header comment.
- `tools/smoke/smoke-wo976-fft-channel-source.test.js`: the exact ADD string is updated.

## What was VERIFIED

- Smoke `smoke-wo976-fft-channel-source` 7/7. Gates 02.12: curated offline suite 7568 pass / 0 fail / 6 skipped; lint, format,
  file-lines, unwired-exports, script-paths, npm-audit, check-wos OK.
- **Box, 02.12** (node restarted 09:40 on the new code). The FFT source was switched with
  `POST /api/audio/live-inputs/config {"audio_fft_source":…}` + `/apply`, the same path the picker uses.
  - **`channel:1:pgm`:**
    - 09:41:24.439 `ADD 2-9276 STREAM udp://127.0.0.1:52230?pkt_size=1316 -codec:a pcm_s16le -filter:a pan=stereo|c0=c0|c1=c1 -format s16le`,
      then `Initialized`, with **no "Unused option" lines**.
    - The WS client got `audio_fft` frames at 29.8/s, `device: udp:52230`. PGM was silent, so rms was 0.
  - **`channel:1:prv`:**
    - `REMOVE 2-9276`, then `ADD 3-9276` with the same clean args.
    - `PLAY 3-199 "BEAT-TESTS/GTZAN-DISCO.00010"` for 5 s gave frames at 30/s, **rms max 0.226**. After STOP: rms 0.
    - Real audio goes through the tee into the FFT engine.
  - **Restored:**
    - `slot:1` and `/apply` gave `REMOVE 3-9276`. `/api/audio/fft-source` = `slot:1`; node listens on :52221 again.
    - `config/caspar_server.json` = the pre-test copy plus two inert keys, `audio_fft_source_dest: 1` and
      `audio_fft_source_bus: "prv"`. Only `kind: channel` reads them.
    - Layer 3-199 was empty before the test (no PLAY / LOAD to it in any Caspar log) and is cleared.
- Test slip, no harm: my first PLAY was rejected on JSON quoting, so STOP / MIXER CLEAR went to the empty 3-199.

## Follow-ups (not fixed: not in use, no safe on-box test now)

- `src/config/config-generator-audio-xml.js` `defaultFfmpegAudioArgs`, the static `<ffmpeg>` ALSA / Pulse consumers,
  builds `-vn -acodec pcm_s16le -ar 48000 -ac N -f alsa -buffer_size B`.
  - By the same rule: `-vn` eats `-acodec`, `-ar` / `-ac` are never read, and `-f` is not `-format`, so the output
    format falls back to a guess from the `alsa://` path.
  - It is not in the live `casparcg.config`: Caspar owns ALSA through its system audio consumers (WO-773).
  - Fix and test it if that path is ever used again.
- The v4l2 virtual-webcam bridge (`ADD 2-710 STREAM udp://127.0.0.1:5555 … -codec:v mjpeg -q:v:v 10`) logs
  `Unused option q:v=10:v` (22 times, last 11.11). Its MJPEG quality setting is not applied.
