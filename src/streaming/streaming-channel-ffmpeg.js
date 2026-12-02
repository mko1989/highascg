'use strict'

const { joinRtmpServerUrlAndStreamKey } = require('../config/rtmp-url')

/**
 * WO-172 T172.5: layout-aware audio downmix filter chain, shared by RTMP (this file) and record
 * (`src/api/routes-streaming-channel-shared.js`) ffmpeg arg builders.
 *
 * Stereo program buses (the overwhelming common case): identical two-pass filter chain as before this
 * WO — byte-for-byte — so existing stereo streams/records are unaffected (WO-172 smoke asserts this).
 *
 * Discrete multi-channel program buses (e.g. this rig's `discrete-8ch` custom layout — linear pairs
 * c0..c7, NOT ffmpeg/Caspar's stock 7.1 `8ch` surround order — see `src/config/audio-channel-layouts.js`
 * `DISCRETE_8CH_LAYOUT_ID`) need an explicit `pan=` picking the c0/c1 pair (the "PGM 1+2" stereo pair —
 * mirrors `ROUTE_OUTPUT_CHANNELS['1+2']` in `client/lib/audio-routes.js`) instead of a blind
 * `channel_layouts=stereo` remix, which on FFmpeg's default downmixer blends/attenuates the wrong
 * channels for a linear-pair bus (this is the "audio is buggy" complaint for non-stereo program buses).
 *
 * WO-249 T249.2: extend with `audioSourcePair` to select a specific stereo pair from a multichannel
 * program bus. When 'all' (default), uses the first pair (c0/c1); specific pairs ('3+4', etc.) are
 * mapped to their channel indices ('3+4' → [2,3] → c0=c2|c1=c3). If the selected pair exceeds the
 * resolved layout's channel count, logs a warn and falls back to first pair.
 *
 * @param {string} [programLayout] - 'stereo' | '4ch' | '8ch' | '16ch' (i.e. `screen_N_audio_layout` id)
 * @param {string} [audioSourcePair] - 'all' | '1+2' | '3+4' | '5+6' | '7+8' (default: 'all')
 * @param {(msg: string, context?: object) => void} [logWarn] - optional warn logger
 * WO-1143: ONE filter. Caspar keeps consumer options in a map, so of two `-filter:a` only the last ever applied
 * (box 02.12: `pan` first + `aresample` second → aac "Unsupported channel layout 9.1.6"); the old leading
 * `aresample=48000` (channel is 48 kHz) and the `-ac 2` (no `:a` suffix, never read) are gone.
 * @returns {{ filterA: string[] }}
 */
function buildAudioDownmixFilterChain(programLayout, audioSourcePair, logWarn) {
	const layout = String(programLayout || 'stereo').toLowerCase()
	const channels = layout === '16ch' ? 16 : layout === '8ch' ? 8 : layout === '4ch' ? 4 : 2
	if (channels <= 2) {
		return { filterA: ['aformat=channel_layouts=stereo'] }
	}
	const pair = String(audioSourcePair || 'all').trim().toLowerCase()
	if (!pair || pair === 'all') {
		return { filterA: ['pan=stereo|c0=c0|c1=c1'] }
	}
	const match = String(pair).match(/^(\d+)\+(\d+)$/)
	if (!match) {
		return { filterA: ['pan=stereo|c0=c0|c1=c1'] }
	}
	const ch0 = Number(match[1]) - 1
	const ch1 = Number(match[2]) - 1
	if (ch0 < 0 || ch1 < 0 || ch0 >= channels || ch1 >= channels) {
		if (logWarn) {
			logWarn(`audioSourcePair ${pair} exceeds resolved layout channel count ${channels}; falling back to 1+2`, {
				pair,
				channels,
			})
		}
		return { filterA: ['pan=stereo|c0=c0|c1=c1'] }
	}
	if (ch0 === ch1) {
		return { filterA: ['pan=stereo|c0=c0|c1=c1'] }
	}
	return { filterA: [`pan=stereo|c0=c${ch0}|c1=c${ch1}`] }
}

/** Silence on both channels: Caspar cannot leave the audio stream out (see casparAudioArgs). */
const SILENT_STEREO_FILTER = 'pan=stereo|c0=0*c0|c1=0*c1'

/**
 * WO-1143: the audio part of a Caspar FILE / STREAM consumer (RTMP / SRT stream and record share it).
 * - Caspar always adds an audio stream when the container has a default audio codec (flv, mp4, mpegts …), and `-an`
 *   is not an option it reads: it swallowed the next token (`-format`, so streams never started) or was ignored
 *   (record: the default aac got the 16-ch layout and threw — no file, yet 202 ADD OK). So 'none' = a silent stereo
 *   aac track (box: −91 dB).
 * - 'copy' has nothing to copy: Caspar hands the encoder mixed PCM, and `-codec:a copy` is no encoder (threw at
 *   ffmpeg_consumer.cpp:142). It is encoded like 'aac'.
 * @param {{ audioCodec?: string, audioBitrateKbps?: number, programLayout?: string, audioSourcePair?: string, logWarn?: Function }} [opts]
 * @returns {string}
 */
function casparAudioArgs(opts = {}) {
	if (String(opts.audioCodec || 'aac').toLowerCase() === 'none') return `-filter:a ${SILENT_STEREO_FILTER} -codec:a aac -b:a 32k`
	const abrRaw = parseInt(String(opts.audioBitrateKbps ?? ''), 10)
	const abr = Number.isFinite(abrRaw) ? Math.max(32, abrRaw) : 128
	const { filterA } = buildAudioDownmixFilterChain(opts.programLayout, opts.audioSourcePair, opts.logWarn)
	return `-filter:a ${filterA[0]} -codec:a aac -b:a ${abr}k`
}

/**
 * FFmpeg args for Caspar `ADD ch-N STREAM <rtmp_url> <args>` — output URL is first token.
 * Caspar’s ffmpeg map uses **`-name:stream`**-style options; **`-f`** / **`-c:v`** are not forwarded —
 * use **`-format`** and **`-codec:v`** (see `caspar-ffmpeg-setup.js`). Audio: casparAudioArgs (one `-filter:a`).
 *
 * YouTube RTMP requires H.264 in FLV with regular keyframes — always libx264 here (never HEVC).
 */
function buildStreamingRtmpFfmpegArgs(quality, opts = {}) {
	const q = String(quality || 'medium').toLowerCase()
	let preset = 'veryfast'
	let vbr = 4500
	if (q === 'high') {
		preset = 'medium'
		vbr = 8000
	} else if (q === 'low') {
		preset = 'ultrafast'
		vbr = 2500
	}
	// Single-token whitelist — lands verbatim in the AMCP ADD line (src-api §2).
	const customPreset = String(opts.encoderPreset || '').trim().toLowerCase()
	if (/^[a-z0-9_-]{1,32}$/.test(customPreset)) preset = customPreset
	const customBitrate = parseInt(String(opts.videoBitrateKbps ?? ''), 10)
	if (Number.isFinite(customBitrate) && customBitrate >= 200) vbr = customBitrate

	const fps = Math.max(1, parseInt(String(opts.fps ?? '50'), 10) || 50)
	const keyint = Math.max(25, fps * 2)
	const minKeyint = Math.max(1, Math.floor(fps))
	const x264opts = `min-keyint=${minKeyint}:scenecut=0:repeat-headers=1`

	// WO-172 T172.5 / WO-249 T249.2: layout- and pair-aware downmix; WO-1143: none / copy (casparAudioArgs)
	const audioPart = casparAudioArgs(opts)

	// WO-1026: no leading `-format mpegts -i -` — Caspar keeps the LAST -format (options map) and has no input option,
	// so that prefix only produced a `Unused option i=-` warning on every stream start.
	return [
		`-filter:v format=yuv420p`,
		`-codec:v libx264 -preset:v ${preset} -b:v ${vbr}k -tune:v zerolatency -profile:v high`,
		`-g:v ${keyint}`,
		`-x264-params:v ${x264opts}`,
		audioPart,
		`-format ${String(opts.containerFormat || 'flv')}`,
	].join(' ')
}

const SRT_PASSPHRASE_INVALID = 'SRT_PASSPHRASE_INVALID'

/**
 * @param {string} pass trimmed, non-empty passphrase
 * @returns {string} '' when libsrt accepts it, else the operator-facing reason (never contains the passphrase)
 */
function validateSrtPassphrase(pass) {
	const n = String(pass || '').length
	if (n >= 10 && n <= 79) return ''
	return `SRT passphrase must be 10-79 characters (saved one is ${n}) - fix or clear it; the stream was not started because it would go out unencrypted.`
}

/**
 * SRT output URL with ffmpeg/libsrt query options. The bundled Caspar binary links
 * libsrt-gnutls.so.1.5 (verified via ldd 2026-07-21), so `ADD … STREAM srt://…` goes through
 * Caspar's own ffmpeg consumer — no external process.
 *
 * ffmpeg's `latency` option is in MICROSECONDS (libsrt doc), while every SRT UI on earth speaks
 * milliseconds — the owner-facing field is ms and converted here, in one place.
 * @param {string} srtUrl e.g. srt://host:9000 (existing query params are preserved)
 * @param {{ latencyMs?: number|string, streamId?: string, mode?: string }} [opts]
 * @returns {string|null} null when `srtUrl` is not srt://; throws (code SRT_PASSPHRASE_INVALID) on a passphrase libsrt would reject
 */
function buildSrtOutputUrl(srtUrl, opts = {}) {
	const base = String(srtUrl || '').trim()
	if (!base || !/^srt:\/\//i.test(base)) return null
	const params = []
	const latMs = parseInt(String(opts.latencyMs ?? ''), 10)
	if (Number.isFinite(latMs) && latMs > 0) params.push(`latency=${Math.min(8000, latMs) * 1000}`)
	const sid = String(opts.streamId || '').trim()
	if (sid) params.push(`streamid=${encodeURIComponent(sid)}`)
	const mode = String(opts.mode || '').trim().toLowerCase()
	if (mode === 'listener' || mode === 'caller') params.push(`mode=${mode}`)
	// WO-830c: libsrt rejects a passphrase outside 10-79 chars. WO-307 used to DROP it silently, which started the
	// stream UNENCRYPTED while the operator believed it was protected. Refuse instead; the caller surfaces the error.
	const pass = String(opts.passphrase || '').trim()
	if (pass) {
		const bad = validateSrtPassphrase(pass)
		if (bad) throw Object.assign(new Error(bad), { code: SRT_PASSPHRASE_INVALID })
		params.push(`passphrase=${encodeURIComponent(pass)}`, 'pbkeylen=16')
	}
	if (!params.length) return base
	return base + (base.includes('?') ? '&' : '?') + params.join('&')
}

/**
 * SRT variant of {@link buildStreamingRtmpAddParams}: same encoder pipeline, but MPEG-TS container
 * (SRT carries TS, not FLV). `opts.passphrase` — WO-307 — must be resolved server-side from the
 * project credentials (project-stream-credentials.js), the same rule the RTMP stream key already
 * follows: never accept a passphrase from the client body except a freshly-typed, unsaved value as
 * a last resort before the operator hits Save.
 * @param {string} srtUrl
 * @param {'low'|'medium'|'high'} quality
 * @param {object} [opts] encoder opts plus { latencyMs, streamId, mode }
 */
function buildStreamingSrtAddParams(srtUrl, quality, opts = {}) {
	const url = buildSrtOutputUrl(srtUrl, opts)
	if (!url) return null
	return { url, args: buildStreamingRtmpFfmpegArgs(quality, { ...opts, containerFormat: 'mpegts' }) }
}

/**
 * @param {string} serverUrl
 * @param {string} streamKey
 * @param {'low'|'medium'|'high'} quality
 */
function buildStreamingRtmpAddParams(serverUrl, streamKey, quality, opts = {}) {
	const url = joinRtmpServerUrlAndStreamKey(serverUrl, streamKey)
	if (!url) return null
	return { url, args: buildStreamingRtmpFfmpegArgs(quality, opts) }
}

module.exports = {
	buildStreamingRtmpFfmpegArgs,
	buildStreamingRtmpAddParams,
	buildSrtOutputUrl,
	buildStreamingSrtAddParams,
	SRT_PASSPHRASE_INVALID,
	buildAudioDownmixFilterChain,
	casparAudioArgs,
}
