#!/usr/bin/env node
'use strict'
/**
 * WO-1135 — Caspar memory-leak soak driven through the operator GUI on :0, the way the owner works: real pointer
 * paths and clicks on look cards, TAKE, the looks editor, tabs, sources and inspector pages, with busy / show / quiet
 * blocks. SDI cameras on DeckLink 1–3 (ch 4/5/6) feed a look (--cams-look) that is taken like any other; the Audio
 * tab's START restarts a DeckLink capture now and then (the WO-1133 next suspect: DeckLink A/V resync).
 *
 * Needs the GUI started with its read-only listener (soak-gui-io.js launchGui(true)); the soak relaunches it that way
 * when it dies. Writes samples.csv / events.jsonl / smaps.jsonl like caspar-leak-soak.js (soak-report.js reads them),
 * plus bursts/<t>/ diagnostics whenever Caspar RSS rises 2 GB above its 30-minute low, and restarts Caspar only when
 * the box is about to OOM (MemAvailable < --valve-gb).
 *
 *   node tools/soak/soak-gui.js --until 2026-11-30T08:00 [--out DIR] [--cams-look 'SOAK cams'] [--sample-s 15]
 *        [--smaps-min 10] [--burst-gb 2] [--valve-gb 5] [--visuals] [--hard]
 *
 * WO-1137: --visuals adds the Visuals tab work (soak-gui-visuals.js: layer swaps, mutes, faders, ring routes, Live source
 * off/on) to the busy and show mixes; --cams-look then names the look that plays the shm rings. --hard shortens the waits
 * (busy 2–12 s, show 30–150 s) and the quiet blocks (5–20 min, rarer).
 */

const fs = require('fs')
const os = require('os')
const path = require('path')
const http = require('http')
const { execFileSync } = require('child_process')
const io = require('./soak-gui-io')
const { sample, SAMPLE_COLUMNS, smapsByMapping } = require('./soak-sample')
const base = require('./soak-gui-actions')

const { sleep, rnd, rint } = io

function parseArgs(argv) {
	const o = { until: null, out: null, camsLook: 'SOAK cams', sampleS: 15, smapsMin: 10, burstGb: 2, valveGb: 5, visuals: false, hard: false }
	for (let i = 2; i < argv.length; i++) {
		const a = argv[i]
		const v = () => argv[++i]
		if (a === '--until') o.until = new Date(v()).getTime()
		else if (a === '--out') o.out = v()
		else if (a === '--cams-look') o.camsLook = v()
		else if (a === '--sample-s') o.sampleS = Number(v())
		else if (a === '--smaps-min') o.smapsMin = Number(v())
		else if (a === '--burst-gb') o.burstGb = Number(v())
		else if (a === '--valve-gb') o.valveGb = Number(v())
		else if (a === '--visuals') o.visuals = true
		else if (a === '--hard') o.hard = true
		else throw new Error(`unknown arg ${a}`)
	}
	if (!Number.isFinite(o.until)) throw new Error('--until <date> is required')
	if (!o.out) o.out = path.join(os.homedir(), '.highascg', 'soak', 'gui-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19))
	return o
}

const opt = parseArgs(process.argv)
const { ensureHome, setCtx } = base
const vis = opt.visuals ? require('./soak-gui-visuals') : null
const busyAction = vis ? vis.busyAction : base.busyAction
const showAction = vis ? vis.showAction : base.showAction
fs.mkdirSync(path.join(opt.out, 'bursts'), { recursive: true })
const csvPath = path.join(opt.out, 'samples.csv')
const evPath = path.join(opt.out, 'events.jsonl')
const smapsPath = path.join(opt.out, 'smaps.jsonl')
const statusPath = path.join(opt.out, 'status.json')
const EXTRA = ['godotPid', 'godotRssKB']
if (!fs.existsSync(csvPath)) fs.writeFileSync(csvPath, ['t', 'phase', 'look', ...SAMPLE_COLUMNS, ...EXTRA].join(',') + '\n')

const st = { phase: 'init', block: null, lookName: null, actions: 0, takes: 0, errors: 0, refusals: 0, stopping: false, bursts: 0, valves: 0, guiRelaunches: 0 }
const t0 = Date.now()
const done = () => st.stopping || Date.now() >= opt.until

function event(type, data = {}) {
	const line = JSON.stringify({ t: new Date().toISOString(), type, phase: st.phase, block: st.block, ...data })
	fs.appendFileSync(evPath, line + '\n')
	if (type !== 'take' && type !== 'action') console.log(line)
}

function api(method, p, body) {
	return new Promise((resolve) => {
		const r = http.request({ host: '127.0.0.1', port: 4200, path: p, method, timeout: 20000, headers: { 'content-type': 'application/json' } }, (res) => {
			let d = ''
			res.on('data', (c) => (d += c))
			res.on('end', () => {
				try {
					resolve({ status: res.statusCode, json: JSON.parse(d) })
				} catch {
					resolve({ status: res.statusCode, json: null, raw: d.slice(0, 300) })
				}
			})
		})
		r.on('error', (e) => resolve({ status: 0, json: null, raw: e.message }))
		r.on('timeout', () => r.destroy(new Error('timeout')))
		r.end(body == null ? undefined : JSON.stringify(body))
	})
}

// ── sampling, bursts, valve

let last = null
let lastPid = null
let lastSmapsAt = 0
const window30 = [] // [t, rssKB]
let burstLevelKB = 0

function procRss(pid) {
	try {
		return Number(/^VmRSS:\s+(\d+)/m.exec(fs.readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1] ?? 0) || null
	} catch {
		return null
	}
}

function doSample() {
	const s = sample()
	last = s
	const gp = io.godotPid()
	if (s.casparPid !== lastPid) {
		if (lastPid != null) event('caspar-pid-change', { from: lastPid, to: s.casparPid })
		lastPid = s.casparPid
		lastSmapsAt = 0
		window30.length = 0
		burstLevelKB = 0
	}
	const row = [new Date().toISOString(), st.phase, JSON.stringify(st.lookName || ''), ...SAMPLE_COLUMNS.map((c) => s[c] ?? ''), gp ?? '', gp ? procRss(gp) ?? '' : '']
	fs.appendFileSync(csvPath, row.join(',') + '\n')
	if (s.casparPid && Date.now() - lastSmapsAt >= opt.smapsMin * 60_000) {
		lastSmapsAt = Date.now()
		const agg = smapsByMapping(s.casparPid)
		if (agg) fs.appendFileSync(smapsPath, JSON.stringify({ t: new Date().toISOString(), pid: s.casparPid, phase: st.phase, look: st.lookName, agg }) + '\n')
	}
	if (s.rssKB) checkBurst(s).catch((e) => event('burst-error', { error: String(e.message).slice(0, 200) }))
	fs.writeFileSync(statusPath, JSON.stringify({ ...st, startedAt: new Date(t0).toISOString(), until: new Date(opt.until).toISOString(), elapsedH: +((Date.now() - t0) / 3600_000).toFixed(2), last: s }, null, 1))
}

let capturing = false
async function checkBurst(s) {
	const now = Date.now()
	window30.push([now, s.rssKB])
	while (window30.length && window30[0][0] < now - 30 * 60_000) window30.shift()
	const low = Math.min(...window30.map((w) => w[1]))
	const step = opt.burstGb * 1024 * 1024
	if (s.memAvailKB != null && s.memAvailKB < opt.valveGb * 1024 * 1024) return valve(s)
	if (s.rssKB - low >= step && s.rssKB >= burstLevelKB + step && !capturing) {
		burstLevelKB = s.rssKB
		await capture('burst', s, low)
	}
}

async function capture(kind, s, lowKB) {
	capturing = true
	try {
		st.bursts++
		const dir = path.join(opt.out, 'bursts', new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + '-' + kind)
		fs.mkdirSync(dir, { recursive: true })
		const pid = s.casparPid
		const ticksA = io.threadTicks(pid)
		event('burst', { kind, rssKB: s.rssKB, lowKB, dir })
		for (const f of ['status', 'smaps']) {
			try {
				fs.copyFileSync(`/proc/${pid}/${f}`, path.join(dir, f))
			} catch (e) {
				fs.writeFileSync(path.join(dir, f + '.err'), String(e.message))
			}
		}
		io.grabScreen(path.join(dir, 'screen.png'))
		const info = []
		for (const c of [1, 2, 3, 4, 5, 6]) {
			const r = await api('POST', '/api/amcp/raw', { cmd: `INFO ${c}` })
			info.push(`=== INFO ${c} (${r.status})\n${r.json?.data ?? r.raw ?? ''}`)
		}
		fs.writeFileSync(path.join(dir, 'amcp-info.xml'), info.join('\n'))
		fs.writeFileSync(path.join(dir, 'caspar-log-tail.txt'), io.tail(io.casparLogFile(), 600))
		fs.writeFileSync(path.join(dir, 'events-tail.jsonl'), io.tail(evPath, 200))
		try {
			fs.writeFileSync(path.join(dir, 'nvidia-smi.txt'), execFileSync('nvidia-smi', { encoding: 'utf8', timeout: 15000 }))
		} catch {
			/* no nvidia-smi */
		}
		await sleep(10_000)
		const ticksB = io.threadTicks(pid)
		const hot = Object.entries(ticksB)
			.map(([tid, b]) => ({ tid, name: b.name, ticks10s: b.ticks - (ticksA[tid]?.ticks ?? b.ticks) }))
			.sort((a, b) => b.ticks10s - a.ticks10s)
		fs.writeFileSync(path.join(dir, 'threads.json'), JSON.stringify({ count: hot.length, hot: hot.slice(0, 40) }, null, 1))
		const s2 = sample()
		fs.writeFileSync(path.join(dir, 'rss-after-10s.txt'), `${s.rssKB} -> ${s2.rssKB} KB\n`)
	} finally {
		capturing = false
	}
}

async function valve(s) {
	if (capturing) return
	await capture('valve', s, null)
	st.valves++
	let out = ''
	try {
		out = execFileSync('sudo', ['-n', '/usr/local/bin/caspar-systemd-control.sh', 'restart'], { encoding: 'utf8', timeout: 120000 })
	} catch (e) {
		out = String(e.message)
	}
	event('valve-restart', { rssKB: s.rssKB, memAvailKB: s.memAvailKB, out: out.slice(0, 300) })
	await sleep(60_000)
}

// ── GUI watchdog

async function guiReady() {
	if (await io.alive()) return true
	event('gui-unreachable', { godot: io.godotPid() })
	for (let i = 0; i < 24 && !done(); i++) {
		await sleep(5000)
		if (await io.alive()) return true
	}
	const gp = io.godotPid()
	if (gp) {
		event('gui-kill', { pid: gp, why: 'listener silent for 2 min' })
		try {
			process.kill(gp, 'SIGTERM')
		} catch {
			/* gone */
		}
		await sleep(5000)
	}
	st.guiRelaunches++
	io.launchGui(true, path.join(opt.out, 'godot-shots'))
	event('gui-relaunch', { n: st.guiRelaunches })
	for (let i = 0; i < 36; i++) {
		await sleep(5000)
		if (await io.alive()) return true
	}
	return false
}

// ── main loop

const BLOCKS = opt.hard
	? [
			{ name: 'busy', w: 5, min: [20, 60] },
			{ name: 'show', w: 3, min: [30, 90] },
			{ name: 'quiet', w: 1, min: [5, 20] },
		]
	: [
			{ name: 'busy', w: 4, min: [15, 50] },
			{ name: 'show', w: 3, min: [30, 90] },
			{ name: 'quiet', w: 2, min: [10, 45] },
		]
const WAIT_S = opt.hard ? { busy: [2, 12], show: [30, 150] } : { busy: [3, 25], show: [60, 300] }

function pickBlock() {
	const tot = BLOCKS.reduce((a, b) => a + b.w, 0)
	let r = Math.random() * tot
	for (const b of BLOCKS) if ((r -= b.w) < 0) return b
	return BLOCKS[0]
}

async function waitMs(ms) {
	const end = Date.now() + ms
	while (!done() && Date.now() < end) await sleep(Math.min(1000, end - Date.now()))
}

async function runAction(fn) {
	if (io.foreignPointer()) {
		event('owner-active', { pointer: io.pointer() })
		await waitMs(10 * 60_000)
		io.rebase()
		return
	}
	if (!(await guiReady())) return event('gui-down', {})
	try {
		const r = await fn()
		st.phase = st.block
		st.actions++
		if (r) event('action', r)
	} catch (e) {
		const msg = String(e.message).slice(0, 240)
		if (/refused/.test(msg)) st.refusals++
		else st.errors++
		st.phase = st.block
		event('action-error', { error: msg })
		try {
			await ensureHome(true)
		} catch {
			/* next action retries */
		}
	}
}

async function main() {
	const pj = await api('GET', '/api/project')
	const sc = pj.json?.scenes
	const originalPgm = sc?.liveSceneIdByMain?.[0] ?? null
	event('start', { opt, project: pj.json?.name, originalPgm, looks: (sc?.scenes || []).map((s) => s.name) })
	const c = { event, api, opt, st, done, onTake: (look) => { st.takes++; event('take', { target: 'program', look, rssKBBefore: last?.rssKB ?? null }) } }
	setCtx(c)
	if (vis) vis.setVisCtx(c)
	doSample()
	const sampler = setInterval(() => {
		try {
			doSample()
		} catch (e) {
			console.log('sample error', e.message)
		}
	}, opt.sampleS * 1000)
	while (!done()) {
		const b = pickBlock()
		const end = Date.now() + rnd(b.min[0], b.min[1]) * 60_000
		st.block = b.name
		st.phase = b.name
		event('phase', { block: b.name, minutes: Math.round((end - Date.now()) / 60_000) })
		while (!done() && Date.now() < end) {
			if (b.name === 'busy') {
				await runAction(busyAction)
				await waitMs(rnd(...WAIT_S.busy) * 1000)
			} else if (b.name === 'show') {
				await runAction(showAction)
				await waitMs(rnd(...WAIT_S.show) * 1000)
			} else {
				await waitMs(end - Date.now())
			}
		}
	}
	clearInterval(sampler)
	return originalPgm
}

async function finish(why, originalPgm) {
	if (finish.ran) return
	finish.ran = true
	st.stopping = true
	st.phase = 'restore'
	try {
		await ensureHome(true)
		if (vis) await vis.repairRoutes()
		if (originalPgm) await base.restorePgm(originalPgm)
	} catch (e) {
		event('restore-error', { error: String(e.message).slice(0, 200) })
	}
	doSample()
	event('end', { why, ...st, hours: +((Date.now() - t0) / 3600_000).toFixed(2) })
	process.exit(0)
}

let orig = null
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => finish(sig, orig))
console.log(`gui soak → ${opt.out} (until ${new Date(opt.until).toISOString()})`)
api('GET', '/api/project')
	.then((r) => (orig = r.json?.scenes?.liveSceneIdByMain?.[0] ?? null))
	.then(main)
	.then(() => finish('deadline', orig))
	.catch((e) => {
		event('crash', { error: String(e?.stack || e).slice(0, 500) })
		return finish('crash', orig)
	})
