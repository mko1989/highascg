#!/usr/bin/env node
'use strict'
/**
 * WO-1140 — replay the show-day AMCP pattern the Zoom bridge sent before WO-1130: `INFO <ch>` once a second, through
 * node's AMCP connection (never a socket of our own on :5250). Waits until --from, polls until --until, and appends one
 * line per minute (count, errors, mean reply ms) plus start/stop events to <out>/info-poll.jsonl and events.jsonl.
 *
 *   node tools/soak/soak-info-poll.js --out DIR --from 2026-12-01T16:00 --until 2026-12-02T12:00 [--cmd 'INFO 2'] [--hz 1]
 */

const fs = require('fs')
const path = require('path')

const o = { out: null, from: Date.now(), until: null, cmd: 'INFO 2', hz: 1 }
for (let i = 2; i < process.argv.length; i++) {
	const a = process.argv[i]
	const v = () => process.argv[++i]
	if (a === '--out') o.out = v()
	else if (a === '--from') o.from = new Date(v()).getTime()
	else if (a === '--until') o.until = new Date(v()).getTime()
	else if (a === '--cmd') o.cmd = v()
	else if (a === '--hz') o.hz = Number(v())
	else throw new Error(`unknown arg ${a}`)
}
if (!o.out || !Number.isFinite(o.until) || !Number.isFinite(o.from) || !(o.hz > 0)) throw new Error('--out and --until are required')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const line = (file, obj) => fs.appendFileSync(path.join(o.out, file), JSON.stringify({ t: new Date().toISOString(), ...obj }) + '\n')
let stop = false
process.on('SIGTERM', () => (stop = true))
process.on('SIGINT', () => (stop = true))

async function once() {
	const t = Date.now()
	const r = await fetch('http://127.0.0.1:4200/api/amcp/raw', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ cmd: o.cmd }),
		signal: AbortSignal.timeout(10000),
	})
	await r.text()
	if (!r.ok) throw new Error(`HTTP ${r.status}`)
	return Date.now() - t
}

async function main() {
	while (!stop && Date.now() < o.from) await sleep(Math.min(5000, o.from - Date.now()))
	if (stop || Date.now() >= o.until) return
	line('events.jsonl', { type: 'info-poll-start', cmd: o.cmd, hz: o.hz })
	const period = 1000 / o.hz
	let min = { n: 0, err: 0, ms: 0, lastErr: '' }
	let minuteAt = Date.now() + 60000
	let next = Date.now()
	while (!stop && Date.now() < o.until) {
		try {
			min.ms += await once()
			min.n++
		} catch (e) {
			min.err++
			min.lastErr = String(e.message || e)
		}
		if (Date.now() >= minuteAt) {
			line('info-poll.jsonl', { n: min.n, err: min.err, meanMs: min.n ? Math.round(min.ms / min.n) : null, lastErr: min.lastErr || undefined })
			min = { n: 0, err: 0, ms: 0, lastErr: '' }
			minuteAt += 60000
		}
		next += period
		await sleep(Math.max(0, next - Date.now()))
	}
	line('events.jsonl', { type: 'info-poll-stop', why: stop ? 'signal' : 'until' })
}

main().catch((e) => {
	console.error(e)
	process.exit(1)
})
