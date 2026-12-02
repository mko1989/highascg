# WO-1143 — Caspar ffmpeg consumer args audit: MJPEG quality, ALSA consumers, stream/record audio modes
**Area:** amcp, audio
**Status: DONE (02.12: every fixed arg string ADDed on the box — no warnings/errors, files probed; offline suite + gates)**

Follow-up of [WO-1142](./1142_WO_fft_channel_tee_consumer_args.md). Owner 02.12: "try testing these and fix them".

## Investigation

How Caspar reads consumer options (`~/caspar-build/src-v2/src/modules/ffmpeg/consumer/ffmpeg_consumer.cpp`):
1. `:517`: every `-name` takes the next token as its value, so a valueless `-vn` / `-an` swallows the next option.
2. Options go into a `std::map`, so a repeated key (two `-filter:a`) keeps only the **last** one.
3. `:100–142`: `-x:v` / `-x:a` become that stream's options, then go to `avcodec_open2`. Leftovers are logged as
   "Unused option", with the suffix wrongly appended to the value (`q:v=10:v`).
4. The container comes only from `-format`; `-f` is never read.
5. An audio stream always exists when the container has a default audio codec. Nothing can turn it off.
6. `shell/server.cpp:503` + `frame_consumer_registry.cpp:191`: an unknown config element throws "No consumer factory
   registered" and is skipped. The registered name is `ffmpeg`.

Box tests (02.12, `scratchpad/cons/try.sh` and `scratchpad/mjpeg/run.sh`: ADD → 4 s → REMOVE on ch 1 / ch 3, scaled down):

| test | args | result |
|---|---|---|
| MJPEG, current | `-q:v:v 10` | 5.7 KB/frame, "Unused option q:v=10:v"; no option at all also gives 5.6 KB, so the setting is ignored |
| MJPEG, `-qmin:v N -qmax:v N` | N = 2 / 10 / 31 | 20.7 / 8.5 / 4.4 KB, no warning, follows N ✔ |
| MJPEG, `-flags:v +qscale -global_quality:v` | 10 / 31 | 20.4 / 21.1 KB: ignores N (Caspar frames have no per-frame quality) ✘ |
| static ALSA, current | `-vn -acodec pcm_s16le -ar 48000 -ac 2 -f alsa -buffer_size 48000` | "Unable to choose an output format", reconnect loop ✘ |
| static ALSA, fixed | `-format alsa -filter:a pan=stereo\|c0=c0\|c1=c1 -codec:a pcm_s16le` on `plug:null` | runs, no warnings ✔ (`-buffer_size` unused, so dropped) |
| virtual mic, current | `ADD … FILE -f alsa plughw:… …` | path parsed as `-f`, consumer throws ✘ |
| virtual mic, fixed | `ADD … FILE plug:null -format alsa -filter:a aformat=… -codec:a pcm_s16le` | runs, no warnings ✔ |
| record, audio none | `… -an` on ch 3 (9.1.6) | `-an` ignored → aac "Unsupported channel layout 9.1.6" → no file, yet `202 ADD OK` ✘ |
| record, audio copy | `-codec:a copy` | throws at :142 (no encoder "copy") ✘ |
| record, filter order | `-filter:a pan=… -filter:a aresample=48000` | pan dropped (rule 2) → 9.1.6 error ✘; today's builders put pan/aformat last, so they work by luck |
| stream, audio none | `… -an -format flv` | `-an` ate `-format` → "Unable to choose an output format" loop ✘ |
| silent track | `-filter:a pan=stereo\|c0=0*c0\|c1=0*c1 -codec:a aac` | stereo aac at −91 dB ✔ (the candidate for "none") |

Other findings:
- Static `<ffmpeg-consumer>` (screen / extra-audio ALSA) was never a registered element.
  `mergeAudioRoutingIntoConfig` forces `screen_N_ffmpeg_audio_*` off, and nothing writes `extra_audio_N_ffmpeg_audio_*`,
  so the path is unreachable today.
- Compose preview `-r ${fps}` (T201.4): box ADD of the real string logged "Unused option r=2". The `fps=` filter
  already sets the rate and clamps it the same way (1…30).
- Static RTMP (`src/config/rtmp-output.js`) writes `<path>-</path>` and appends the URL to `<args>`. Caspar would write a
  file named `-` and ignore the URL. No live config has RTMP outputs.

## What was done (02.12)

- `src/virtual-output/v4l2-bridge-args.js` (jpeg + stream) and `src/preview/compose-preview-ffmpeg-args.js`:
  `-q:v:v N` → `-qmin:v N -qmax:v N`.
- `src/virtual-output/v4l2-bridge-audio-sink.js`, `v4l2-bridge-audio.js`: virtual-mic path `plughw:… -format alsa`
  (was `-f alsa plughw:…`); args without `-ar` / `-ac`.
- `src/config/config-generator-audio-xml.js`: element `<ffmpeg>`; args
  `-format alsa|pulse -filter:a pan=<N ch>|c0=c0… -codec:a pcm_s16le`.
- Smokes: `smoke-compose-preview-ffmpeg-args`, `smoke-compose-preview-consumer` assert the qmin/qmax form.

Second commit (stream / record / RTMP / compose `-r`):
- `src/streaming/streaming-channel-ffmpeg.js`: new `casparAudioArgs(opts)`, the one audio builder for RTMP/SRT stream and
  record. `buildAudioDownmixFilterChain` returns ONE filter (`aformat=channel_layouts=stereo` or the pair `pan=`); the
  leading `aresample=48000` and `-ac 2` are gone (never applied / never read).
  - 'none' → `-filter:a pan=stereo|c0=0*c0|c1=0*c1 -codec:a aac -b:a 32k`: Caspar cannot drop the audio stream of
    flv/mp4, so silence is the only valid "no audio".
  - 'copy' → same as 'aac': Caspar hands the encoder mixed PCM; there is nothing to copy.

  Why one builder: record and stream had copy-pasted the same broken branches.
- `src/api/routes-streaming-channel-shared.js` `recordFfmpegArgs`: uses `casparAudioArgs`.
- `src/config/rtmp-output.js`: `<path>${url}</path>`, args without the URL (the runtime route already did this).
- `src/preview/compose-preview-ffmpeg-args.js`: `-r ${fps}` dropped.
- Smokes repointed (no assertion weakened, each now pins the working form):
  - `smoke-wo172-streaming-record-audio`: one `-filter:a`; none = silent track and `-format flv` survives; copy = aac;
    a new static RTMP `<path>` case.
  - `smoke-wo249-audio-pair-select`: single pan filter.
  - `smoke-config-generator-routing-4`: no `-ac`, one `-filter:a`.
  - `smoke-compose-preview-*`: `fps=` clamps, no `-r`.
- Owner 02.12 "remove the copy option" (third commit):
  - removed from the Godot stream/record panel (`stream_record_model.gd` ACODEC) and from the web inspectors
    (`client/components/device-view-inspector-record.js` / `-stream.js`);
  - `src/api/settings-post.js` accepts only aac / none, so a saved "copy" becomes "aac" on the next save;
  - the builder still encodes a stored "copy" as aac until then;
  - golden `godot/client/tests/golden/devices_output_ports.json`: the option lists lost "copy", and the "record codecs"
    case uses "none" (still a non-default codec through load / start / save).

## What was VERIFIED

- Box tests in the table above (the fixed args, run as ADD on the box).
- Box 02.12, the builders' real output (`recordFfmpegArgs` / `buildStreamingRtmpFfmpegArgs`, video scaled down) on ch 3
  (16-ch PRV):

  | mode | result |
  |---|---|
  | record none | h264 + aac 2 ch, −91 dB; was no file |
  | record copy | h264 + aac 2 ch; was an exception |
  | record aac | h264 + aac 2 ch |
  | stream none (flv → udp, received with ffmpeg) | h264 + aac 2 ch, −91 dB; was a reconnect loop |

  No warnings or errors in the Caspar log for any of them.
  - With GTZAN-ROCK playing on a hidden layer (3-199, opacity 0, then STOP + MIXER CLEAR): record aac −19.8 dB (real
    program audio), record none −91 dB.
  - Compose preview string without `-r`: JPEG written, no "Unused option".
- Every smoke touching v4l2-bridge / config-generator-audio / compose-preview / vcam passes; lint and file-lines pass.
- Gates 02.12: lint (0 errors), format, file-lines, unwired-exports, script-paths, `index.js --no-http` OK;
  require-integrity flags only the 12 local Syncthing sync-conflict files. Curated offline suite (`xvfb-run npm run test:ci`):
  7578 tests, 7569 pass, 0 fail, 6 skipped.
- Not tested: pulse (no pulse server on the box); the static `<ffmpeg>` element through a Caspar restart (source
  evidence only); a real snd-aloop virtual mic (module not loaded, needs root).

## Follow-ups

- Caspar answers `202 ADD OK` before the consumer opens its output, so a consumer that throws later is invisible to
  the API. The record/stream routes could check the Caspar log or the OSC consumer state after an ADD. Not done here.
- Pulse static output and a real snd-aloop virtual mic are untested (no pulse server; the module needs root).
