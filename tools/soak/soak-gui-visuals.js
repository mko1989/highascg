'use strict'
/**
 * WO-1137 GUI soak, Visuals profile: the operator works the Visuals tab while its canvas and three layer positions
 * play in Caspar as shm rings (`shm://visuals`, `visuals-L2..L4`, the soak look --cams-look 'SOAK visuals' and Send on
 * ch 2 layer 1). Actions:
 * - Swap a layer's visual: select the layer, double-click a scene or shader in Sources ▸ Visuals.
 * - Mute a layer and unmute it.
 * - Move an opacity fader and put it back to 100 %.
 * - Route L2–L4 to Main and back to Own: the ring drains, closes and opens again under Caspar's producer.
 * - Live source off and on: every layer ring closes and reopens.
 * Same rules as soak-gui-actions.js: targets come from a fresh list() and every click goes through the deny list.
 */

const io = require('./soak-gui-io')
const base = require('./soak-gui-actions')

const { sleep, rnd, rint, pick } = io
let ctx = null
const setVisCtx = (c) => (ctx = c)

const snap = () => io.list()
const one = (es, f) => es.find(f) || null
const mainTab = (es, name) => one(es, (e) => e.kind === 'tab' && e.label === name && e.cy < 90 && e.cx > 290)
const srcTab = (es, name) => one(es, (e) => e.kind === 'tab' && e.label === name && e.cx < 300 && e.cy > 90 && e.cy < 130)
const layerLabels = (es) => es.filter((e) => e.kind === 'label' && /^Layer \d+ — /.test(String(e.tip)))
const eyes = (es) => es.filter((e) => e.kind === 'toggle' && /^Show \/ mute this layer/.test(String(e.tip)))
const faders = (es) => es.filter((e) => e.kind === 'control' && e.tip === 'Opacity of this layer')
const liveToggle = (es) => one(es, (e) => e.kind === 'toggle' && /^Live source \(shm:/.test(e.label))
const routeToggles = (es) => es.filter((e) => e.kind === 'toggle' && /^Where layer L[2-4] plays/.test(String(e.tip)))
const isVisual = (e) =>
	e.kind === 'row' && e.cx < 300 && e.cy > 130 && e.cy < 1065 && /double-click replaces the selected layer/.test(String(e.tip)) &&
	(/^Built-in scene/.test(e.tip) || / · (reacts to the audio|no audio)/.test(e.tip))
const isFolder = (e) => e.kind === 'row' && e.cx < 300 && e.cy > 130 && !e.tip && /\s\s\d+$/.test(e.label)
const hold = async (a, b) => {
	const end = Date.now() + rnd(a, b) * 1000
	while (Date.now() < end && !ctx.done()) await sleep(500)
}

async function goVisuals() {
	const es = await base.ensureHome(true)
	await io.clickEntry(mainTab(es, 'Visuals'))
	await sleep(rint(800, 1600))
	ctx.st.phase = `${ctx.st.block}:visuals`
	return snap()
}

async function sources(name) {
	let es = await snap()
	const t = srcTab(es, name)
	if (t && !t.selected) {
		await io.clickEntry(t, { spread: 0.1 })
		await sleep(rint(700, 1400))
		es = await snap()
	}
	return es
}

/** Scroll the Inspector until `pred(list)` holds (the Visuals inspector is taller than the screen). */
async function inspectorFind(pred) {
	let es = await snap()
	for (const dir of ['up', 'down']) {
		for (let i = 0; i < 4 && !pred(es); i++) {
			await io.wheel(rnd(1600, 1830), rnd(400, 800), dir, 6)
			await sleep(600)
			es = await snap()
		}
		if (pred(es)) return es
	}
	throw new Error('Visuals inspector: control not found after scrolling')
}

async function visSwap() {
	await goVisuals()
	let es = await inspectorFind((x) => layerLabels(x).length > 0)
	const L = pick(layerLabels(es))
	const layer = String(L.tip).split(' — ')[0]
	await io.clickEntry(L, { spread: 0.1 })
	await sleep(rnd(0.6, 1.8) * 1000)
	es = await sources('Visuals')
	if (Math.random() < 0.2 && es.some(isFolder)) {
		await io.clickEntry(pick(es.filter(isFolder)), { double: true, spread: 0.05 })
		await sleep(1500)
		es = await snap()
	}
	if (Math.random() < 0.4) {
		await io.wheel(140, rnd(300, 900), pick(['up', 'down']), rint(2, 10))
		await sleep(900)
		es = await snap()
	}
	const vs = es.filter(isVisual)
	if (!vs.length) throw new Error('no visual rows in Sources ▸ Visuals')
	const v = pick(vs)
	const to = v.label.split(' — ')[0]
	await io.clickEntry(v, { double: true, spread: 0.1 })
	ctx.event('vis-swap', { layer, from: L.label, to })
	return { act: 'vis swap', layer, to }
}

async function visMute() {
	await goVisuals()
	const es = await inspectorFind((x) => eyes(x).length > 0)
	const i = rint(0, eyes(es).length - 1)
	const was = eyes(es)[i].pressed
	await io.clickEntry(eyes(es)[i], { spread: 0.1 })
	await hold(3, 30)
	const es2 = await inspectorFind((x) => eyes(x).length > i)
	await io.clickEntry(eyes(es2)[i], { spread: 0.1 })
	await sleep(700)
	const now = eyes(await snap())[i]?.pressed
	if (now !== was) ctx.event('vis-state-mismatch', { what: 'eye', i, was, now })
	return { act: 'vis mute', i }
}

async function visOpacity() {
	await goVisuals()
	const es = await inspectorFind((x) => faders(x).length > 0)
	const i = rint(0, faders(es).length - 1)
	const f = faders(es)[i]
	await io.clickAt(f.x + f.w * rnd(0.25, 0.9), f.cy)
	await hold(4, 40)
	const f2 = faders(await inspectorFind((x) => faders(x).length > i))[i]
	await io.clickAt(f2.x + f2.w - 1, f2.cy)
	return { act: 'vis opacity', i }
}

/** Pick `want` ("Main" or "Own") in a layer row's route menu on Sources ▸ Live. */
async function route(n, want) {
	const es = await sources('Live')
	const t = routeToggles(es).find((e) => String(e.tip).startsWith(`Where layer L${n} plays`))
	if (!t) throw new Error(`no route toggle for L${n}`)
	await io.clickEntry(t, { spread: 0.1 })
	await sleep(rint(600, 1100))
	const m = one(await snap(), (e) => e.kind === 'menuitem' && (want === 'Main' ? /^Main \(/.test(e.label) : e.label === `Own (L${n})`))
	if (!m) {
		io.key('Escape')
		throw new Error(`route menu for L${n} has no ${want}`)
	}
	await io.clickEntry(m, { spread: 0.1 })
	await sleep(rint(800, 1500))
}

/** L2–L4 back to Own when a broken run left them on Main (the soak look plays their rings). */
async function repairRoutes() {
	const es = await sources('Live')
	for (const t of routeToggles(es).filter((e) => e.label !== 'own')) {
		const n = /L(\d)/.exec(t.tip)[1]
		await route(n, 'Own')
		ctx.event('vis-route-repair', { layer: `L${n}`, was: t.label })
	}
}

async function visRoute() {
	await goVisuals()
	await repairRoutes()
	const n = rint(2, 4)
	await route(n, 'Main')
	ctx.event('vis-route', { layer: `L${n}`, to: 'main' })
	await hold(5, 90)
	await route(n, 'Own')
	const t = routeToggles(await snap()).find((e) => String(e.tip).startsWith(`Where layer L${n} plays`))
	if (t?.label !== 'own') ctx.event('vis-state-mismatch', { what: 'route', layer: `L${n}`, now: t?.label })
	return { act: 'vis route main→own', layer: `L${n}` }
}

async function visLive() {
	await goVisuals()
	let es = await inspectorFind((x) => liveToggle(x))
	if (liveToggle(es).pressed !== true) ctx.event('vis-state-mismatch', { what: 'live source', now: liveToggle(es).pressed })
	else {
		await io.clickEntry(liveToggle(es), { spread: 0.1 })
		ctx.event('vis-live', { on: false })
		await hold(5, 40)
		es = await inspectorFind((x) => liveToggle(x))
	}
	await io.clickEntry(liveToggle(es), { spread: 0.1 })
	await sleep(1500)
	const now = liveToggle(await inspectorFind((x) => liveToggle(x))).pressed
	ctx.event('vis-live', { on: now })
	return { act: 'vis live source off→on', now }
}

function weighted(table) {
	const tot = table.reduce((a, [w]) => a + w, 0)
	let r = Math.random() * tot
	for (const [w, fn] of table) if ((r -= w) < 0) return fn
	return table[0][1]
}

const visTable = () => [
	[10, visSwap],
	[4, visMute],
	[3, visOpacity],
	[4, visRoute],
	[1, visLive],
]

/** Busy: 45 % Visuals work, else the WO-1135 operator mix (whose --cams-look takes are the soak look). */
const busyAction = () => (Math.random() < 0.45 ? weighted(visTable())() : base.busyAction())
const showAction = () => (Math.random() < 0.3 ? weighted([[6, visSwap], [2, visRoute], [1, visMute]])() : base.showAction())

module.exports = { setVisCtx, busyAction, showAction, visSwap, visMute, visOpacity, visRoute, visLive, repairRoutes, goVisuals }
