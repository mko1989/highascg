'use strict'
/**
 * WO-1135 GUI soak — eyes, hands and diagnostics for tools/soak/soak-gui.js.
 *
 * Eyes: the operator's own Godot client on :0, launched with `--e2e=99_remote` (read-only listener on 127.0.0.1:6299,
 * godot/client/e2e/scenarios/99_remote.gd) answers where every labelled control is. Hands: xdotool on :0 with
 * human-paced pointer paths. The test-agent `ui` tool refuses :0 on purpose (test cards run on their own Xvfb); this
 * soak drives the real GUI because the owner asked for it (26.11: "moving the mouse and clicking in gui like i would").
 * Every click goes through clickEntry(), which refuses destructive controls (DENY) whatever the caller asked for.
 */

const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync, spawn } = require('child_process')
const { send } = require('../test-agent/lib/remote')

const PORT = 6299
const X = { ...process.env, DISPLAY: ':0', XAUTHORITY: path.join(os.homedir(), '.Xauthority') }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const rnd = (a, b) => a + Math.random() * (b - a)
const rint = (a, b) => Math.floor(rnd(a, b + 1))
const pick = (a) => a[Math.floor(Math.random() * a.length)]

/** Labels / tooltips a soak click must never land on: show-destroying, network, project and server controls. */
const DENY =
	/delete|remove|new project|^files$|project files|\bftb\b|fade to black|apply|\breset\b|network|static|dhcp|save|overwrite|load project|rename|server|test card|cg studio|quit|shutdown|update|gather|set all|hide this screen|eno\d|wi-?fi|power|reboot|factory|clear all|import|export|download|upload|install/i

function xdo(args) {
	return execFileSync('xdotool', args, { env: X, encoding: 'utf8', timeout: 8000 })
}

function pointer() {
	const o = xdo(['getmouselocation', '--shell'])
	return { x: Number(/X=(\d+)/.exec(o)?.[1] ?? 0), y: Number(/Y=(\d+)/.exec(o)?.[1] ?? 0) }
}

let lastSet = null
/** True when the pointer is not where the soak left it: someone else is using the mouse. */
function foreignPointer() {
	if (!lastSet) return false
	const p = pointer()
	return Math.abs(p.x - lastSet.x) > 4 || Math.abs(p.y - lastSet.y) > 4
}

function rebase() {
	lastSet = pointer()
}

/** Curved, eased pointer path like a hand on a mouse (a bow to one side, slower at both ends). */
async function moveTo(x, y) {
	x = Math.round(Math.max(1, Math.min(1918, x)))
	y = Math.round(Math.max(1, Math.min(1078, y)))
	const p = pointer()
	const dist = Math.hypot(x - p.x, y - p.y)
	const steps = Math.max(6, Math.min(40, Math.round(dist / 35)))
	const bow = rnd(-0.15, 0.15) * dist
	const nx = -(y - p.y) / (dist || 1)
	const ny = (x - p.x) / (dist || 1)
	for (let i = 1; i <= steps; i++) {
		const t = i / steps
		const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
		const b = Math.sin(Math.PI * t) * bow
		const px = Math.max(1, Math.min(1918, Math.round(p.x + (x - p.x) * e + nx * b)))
		const py = Math.max(1, Math.min(1078, Math.round(p.y + (y - p.y) * e + ny * b)))
		xdo(['mousemove', String(px), String(py)])
		await sleep(rint(6, 16))
	}
	xdo(['mousemove', String(x), String(y)])
	lastSet = { x, y }
}

/** A point inside the control, off its exact centre (hands are not pixel-precise). */
function aim(e, spread = 0.2) {
	return { x: e.cx + rnd(-spread, spread) * Math.min(e.w, 120), y: e.cy + rnd(-spread, spread) * Math.min(e.h, 40) }
}

function denied(e) {
	return DENY.test(`${e.label || ''} ${e.tip || ''}`)
}

async function clickAt(x, y, { button = 1, double = false } = {}) {
	await moveTo(x, y)
	await sleep(rint(90, 320))
	xdo(['click', ...(double ? ['--repeat', '2', '--delay', String(rint(90, 150))] : []), String(button)])
	lastSet = pointer()
}

/** Click a control from a fresh list(); refuses DENY matches and disabled controls. */
async function clickEntry(e, opts = {}) {
	if (!e) throw new Error('no such control on screen')
	if (denied(e)) throw new Error(`refused: "${e.label}" / "${String(e.tip).slice(0, 60)}" matches the soak deny list`)
	if (e.enabled === false) throw new Error(`"${e.label}" is disabled`)
	const p = opts.at || aim(e, opts.spread ?? 0.2)
	await clickAt(p.x, p.y, opts)
}

async function drag(x1, y1, x2, y2) {
	await moveTo(x1, y1)
	await sleep(rint(150, 350))
	xdo(['mousedown', '1'])
	await sleep(rint(120, 250))
	const steps = rint(18, 32)
	for (let i = 1; i <= steps; i++) {
		xdo(['mousemove', String(Math.round(x1 + ((x2 - x1) * i) / steps)), String(Math.round(y1 + ((y2 - y1) * i) / steps))])
		await sleep(rint(12, 30))
	}
	await sleep(rint(150, 400))
	xdo(['mouseup', '1'])
	lastSet = pointer()
}

async function wheel(x, y, dir, n) {
	await moveTo(x, y)
	for (let i = 0; i < n; i++) {
		xdo(['click', dir === 'up' ? '4' : '5'])
		await sleep(rint(70, 220))
	}
}

function key(k) {
	xdo(['key', k])
}

// ── eyes

async function list() {
	const r = await send(PORT, { cmd: 'list', kind: 'all', limit: 4000 }, 20000)
	if (!r.ok) throw new Error(r.error || 'list failed')
	return r.result.entries
}

async function state() {
	const r = await send(PORT, { cmd: 'state' }, 10000)
	if (!r.ok) throw new Error(r.error || 'state failed')
	return r.result
}

async function alive() {
	try {
		return (await send(PORT, { cmd: 'ping' }, 5000)).ok === true
	} catch {
		return false
	}
}

const inside = (p, r) => p.cx >= r.x && p.cx <= r.x + r.w && p.cy >= r.y && p.cy <= r.y + r.h

// ── GUI process

function godotPid() {
	try {
		const p = Number(execFileSync('pgrep', ['-xo', 'godot'], { encoding: 'utf8' }).trim())
		return p > 1 ? p : null
	} catch {
		return null
	}
}

/** Start the operator client on :0 (setsid, survives this process). withEyes = the 99_remote listener. */
function launchGui(withEyes, shotsDir) {
	const dir = path.join(os.homedir(), 'highascg', 'godot', 'client')
	const args = ['./run-client.sh', '--autostart']
	if (withEyes) args.push('--e2e=99_remote', `--e2e-remote-port=${PORT}`, `--e2e-out=${shotsDir}`)
	const log = fs.openSync(path.join(os.homedir(), '.highascg', 'log', 'godot-client.log'), 'a')
	const ch = spawn('setsid', args, {
		cwd: dir,
		env: { ...X, GODOT: path.join(os.homedir(), '.local', 'opt', 'godot', 'godot') },
		stdio: ['ignore', log, log],
		detached: true,
	})
	ch.unref()
}

// ── diagnostics

function grabScreen(file) {
	try {
		execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'x11grab', '-video_size', '1920x1080', '-i', ':0+0,0', '-frames:v', '1', '-y', file], {
			env: X,
			timeout: 15000,
		})
		return true
	} catch {
		return false
	}
}

/** Per-thread name + cumulative CPU ticks (utime+stime): two snapshots show which Caspar thread is busy. */
function threadTicks(pid) {
	const out = {}
	try {
		for (const t of fs.readdirSync(`/proc/${pid}/task`)) {
			try {
				const st = fs.readFileSync(`/proc/${pid}/task/${t}/stat`, 'utf8')
				const close = st.lastIndexOf(')')
				const name = st.slice(st.indexOf('(') + 1, close)
				const f = st.slice(close + 2).split(' ')
				out[t] = { name, ticks: Number(f[11]) + Number(f[12]) }
			} catch {
				/* thread gone */
			}
		}
	} catch {
		/* process gone */
	}
	return out
}

function tail(file, lines) {
	try {
		const buf = fs.readFileSync(file, 'utf8').split('\n')
		return buf.slice(-lines).join('\n')
	} catch (e) {
		return String(e.message)
	}
}

function casparLogFile() {
	const d = new Date()
	const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
	return path.join(os.homedir(), 'highascg', 'log', `caspar_${day}.log`)
}

module.exports = {
	PORT,
	X,
	DENY,
	sleep,
	rnd,
	rint,
	pick,
	pointer,
	foreignPointer,
	rebase,
	moveTo,
	aim,
	denied,
	clickAt,
	clickEntry,
	drag,
	wheel,
	key,
	list,
	state,
	alive,
	inside,
	godotPid,
	launchGui,
	grabScreen,
	threadTicks,
	tail,
	casparLogFile,
}
