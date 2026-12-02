# WO-1143 — Caspar ffmpeg consumer args audit: MJPEG quality, ALSA consumers, stream/record audio modes
**Area:** amcp, audio
**Status: IN PROGRESS (02.12: MJPEG + ALSA fixed and box-tested; stream/record audio none/copy + RTMP static path open)**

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

## What was VERIFIED

- Box tests in the table above (the fixed args, run as ADD on the box).
- Every smoke touching v4l2-bridge / config-generator-audio / compose-preview / vcam passes; lint and file-lines pass.
- Not yet run: the full offline suite and CI for this commit; this commit is not pushed.
- Not tested: pulse (no pulse server on the box); the static `<ffmpeg>` element through a Caspar restart (source
  evidence only); a real snd-aloop virtual mic (module not loaded, needs root).

## Open (next session)

1. Stream + record audio (`src/streaming/streaming-channel-ffmpeg.js`, `src/api/routes-streaming-channel-shared.js`):
   - one shared audio builder with a single `-filter:a` (aformat or pan) and no `-ac`;
   - "none" → silent stereo aac;
   - "copy" → aac, since Caspar only has mixed PCM;
   - update `smoke-wo172-streaming-record-audio` and `smoke-wo249-audio-pair-select`;
   - box-test record + stream in each mode.
2. `src/config/rtmp-output.js`: `<path>${url}</path>` and args without the trailing URL.
3. Compose preview `-r ${fps}`: likely unused too (the fps filter already limits); test, then drop.
4. Godot `stream_record_model.gd:21` still offers "copy". The golden parity fixtures hold `audioCodec: copy` 4×, so
   decide whether to keep it as an alias.
