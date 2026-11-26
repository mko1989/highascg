'use strict'
/**
 * WO-1135 GUI soak — operator actions on the real Godot client (:0). Every target comes from a fresh list() of the
 * client's labelled controls and every click goes through io.clickEntry (deny list). Layer drags happen ONLY in the
 * soak's own camera look (--cams-look); other looks are opened, browsed and taken, never edited.
 */

const io = require('./soak-gui-io')

const { sleep, rnd, rint, pick } = io
let ctx = null
const setCtx = (c) => (ctx = c)

const CARD_TIP = 'Click: stage on PRV'
const MAIN_TABS = ['Timeline', 'Visuals', 'Previs', 'Audio', 'Devices', 'Settings']
const SOURCE_TABS = ['Media', 'CGs', 'Live', 'Visuals', 'Timelines']
let lastDecklinkStart = 0

const snap = () => io.list()
const find = (es, f) => es.filter(f)
const one = (es, f) => es.find(f) || null
const mainTab = (es, name) => one(es, (e) => e.kind === 'tab' && e.label === name && e.cy < 90 && e.cx > 290)
const editorLabel = (es) => one(es, (e) => e.kind === 'label' && /^Edit look:/.test(e.label))

/** Look cards with their names (the name label sits inside the card, above the "N layers · …" meta line). */
function cards(es) {
	const out = []
	for (const c of find(es, (e) => e.kind === 'control' && String(e.tip).startsWith(CARD_TIP))) {
		const labels = find(es, (e) => e.kind === 'label' && io.inside(e, c) && !/layers ·|^\d+ layers/.test(e.label))
		labels.sort((a, b) => a.cy - b.cy)
		const meta = one(es, (e) => e.kind === 'label' && io.inside(e, c) && /layers ·/.test(e.label))
		out.push({ ...c, name: labels[0]?.label || '?', onPgm: /· PGM$/.test(meta?.label || '') })
	}
	return out
}

/** The card's thumbnail strip: clicks there never hit its ⧉ ✕ ▶ ⚙ buttons. */
const thumb = (c) => ({ x: c.cx + rnd(-0.3, 0.3) * c.w, y: c.y + rint(10, 38) })

/** Close stray popups, go to the Live tab, optionally close the looks editor. */
async function ensureHome(closeEditor) {
	let s = await io.state()
	const stray = (st) => (st.windows || []).filter((w) => w.title !== 'HighAsCG dock' && w.h > 30)
	if (stray(s).length) {
		io.key('Escape')
		await sleep(500)
		s = await io.state()
		if (stray(s).length) {
			io.key('Escape')
			await sleep(500)
			s = await io.state()
		}
		if (stray(s).length) ctx.event('popup-stuck', { windows: stray(s) })
	}
	let es = await snap()
	if (s.tab !== 'Live') {
		await io.clickEntry(mainTab(es, 'Live'))
		await sleep(rint(600, 1400))
		es = await snap()
	}
	if (closeEditor && editorLabel(es)) {
		await io.clickEntry(one(es, (e) => e.kind === 'button' && e.label === 'Close'))
		await sleep(rint(800, 1600))
		es = await snap()
	}
	return es
}

async function clickTake(where) {
	const es = await snap()
	const take = one(es, (e) => e.kind === 'button' && e.label === 'TAKE')
	if (take && take.enabled === false) return false
	await io.clickEntry(take)
	ctx.st.lookName = where
	ctx.onTake(where)
}

async function stage({ name = null, takeP = 0.7 } = {}) {
	const es = await ensureHome(true)
	// The look already on PGM stages nothing new (TAKE stays disabled), so an operator picks another one.
	const cs = cards(es).filter((c) => (!name || c.name === name) && !(c.onPgm && !name))
	if (!cs.length) throw new Error(`no look card${name ? ` "${name}"` : ''} on screen`)
	const c = pick(cs)
	const p = thumb(c)
	await io.clickAt(p.x, p.y)
	ctx.st.phase = `${ctx.st.block}:stage`
	if (Math.random() >= takeP) return { act: 'stage', look: c.name }
	await sleep(rnd(2, 10) * 1000)
	if ((await clickTake(c.name)) === false) return { act: 'stage (TAKE disabled)', look: c.name }
	return { act: 'stage+take', look: c.name }
}

async function dblTake() {
	const es = await ensureHome(true)
	const c = pick(cards(es))
	const p = thumb(c)
	await io.clickAt(p.x, p.y, { double: true })
	ctx.st.lookName = c.name
	ctx.onTake(c.name)
	return { act: 'double-click take', look: c.name }
}

async function playButton() {
	const es = await ensureHome(true)
	const c = pick(cards(es))
	const b = one(es, (e) => e.kind === 'button' && String(e.tip).startsWith('Take live') && io.inside(e, c))
	await io.clickEntry(b, { spread: 0.1 })
	ctx.st.lookName = c.name
	ctx.onTake(c.name)
	return { act: '▶ take live', look: c.name }
}

async function overlayStop() {
	const es = await ensureHome(true)
	const b = one(es, (e) => e.kind === 'button' && String(e.tip).startsWith('Play out'))
	if (!b) return null
	await io.clickEntry(b, { spread: 0.1 })
	return { act: 'overlay stop' }
}

/** Open a look in the editor, browse its layers (drag only in the soak's camera look), maybe TAKE, close. */
async function editor() {
	let es = await ensureHome(true)
	const cs = cards(es)
	const c = Math.random() < 0.4 ? cs.find((x) => x.name === ctx.opt.camsLook) || pick(cs) : pick(cs)
	await io.clickEntry(one(es, (e) => e.kind === 'button' && e.tip === 'Edit look' && io.inside(e, c)), { spread: 0.1 })
	for (let i = 0; i < 10 && !editorLabel(es); i++) {
		await sleep(500)
		es = await snap()
	}
	if (!editorLabel(es)) throw new Error(`editor did not open for "${c.name}"`)
	ctx.st.phase = `${ctx.st.block}:editor`
	const mine = c.name === ctx.opt.camsLook
	const end = Date.now() + rnd(20, 150) * 1000
	let moves = 0
	while (Date.now() < end && !ctx.done()) {
		await sleep(rnd(4, 15) * 1000)
		es = await snap()
		const hdr = editorLabel(es)
		const close = one(es, (e) => e.kind === 'button' && e.label === 'Close')
		const rm = one(es, (e) => e.kind === 'button' && e.label === 'Remove layer')
		if (!hdr || !close || !rm) throw new Error('editor closed under the soak')
		const canvas = { x: 310, y: hdr.cy + 50, w: close.cx + close.w / 2 - 320, h: rm.cy - hdr.cy - 100 }
		const r = Math.random()
		const rows = find(es, (e) => e.kind === 'item' && e.cy > rm.cy)
		if (r < 0.35 && rows.length) await io.clickEntry(pick(rows), { spread: 0.05 })
		else if (r < 0.7 && mine) {
			const x = canvas.x + canvas.w * pick([0.2, 0.5, 0.8])
			const y = canvas.y + canvas.h * rnd(0.35, 0.65)
			const dx = pick([-1, 1]) * rint(15, 60)
			await io.drag(x, y, x + dx, y + rint(-6, 6))
			await sleep(rnd(1.5, 5) * 1000)
			if (Math.random() < 0.5) io.key('ctrl+z')
			else await io.drag(x + dx, y, x, y)
			moves++
		} else await io.moveTo(canvas.x + canvas.w * rnd(0.1, 0.9), canvas.y + canvas.h * rnd(0.1, 0.9))
	}
	let took = false
	if (Math.random() < 0.3) {
		await clickTake(c.name)
		took = true
	}
	await sleep(rnd(1, 4) * 1000)
	es = await snap()
	const close = one(es, (e) => e.kind === 'button' && e.label === 'Close')
	if (close) await io.clickEntry(close)
	return { act: 'editor', look: c.name, moves, took }
}

async function clearPrv() {
	const es = await ensureHome(true)
	const area = one(es, (e) => e.kind === 'control' && String(e.tip).startsWith('Click empty space'))
	if (!area) return null
	const others = find(es, (e) => e !== area && e.kind !== 'label' && io.inside(e, area) && e.w < area.w)
	for (let i = 0; i < 30; i++) {
		const p = { cx: area.x + rnd(0.05, 0.95) * area.w, cy: area.y + rnd(0.6, 0.97) * area.h }
		const pad = (e) => p.cx >= e.x - 12 && p.cx <= e.x + e.w + 12 && p.cy >= e.y - 12 && p.cy <= e.y + e.h + 12
		if (others.some(pad)) continue
		await io.clickAt(p.cx, p.cy)
		return { act: 'clear PRV (empty deck space)' }
	}
	return null
}

async function hoverAround(n) {
	for (let i = 0; i < n; i++) {
		await io.moveTo(rnd(320, 1480), rnd(110, 1040))
		await sleep(rnd(0.6, 4) * 1000)
	}
}

async function tabVisit() {
	const es0 = await ensureHome(true)
	const name = pick([...MAIN_TABS.slice(0, 5), ...MAIN_TABS.slice(0, 5), 'Settings'])
	await io.clickEntry(mainTab(es0, name))
	ctx.st.phase = `${ctx.st.block}:tab-${name}`
	const end = Date.now() + rnd(15, 150) * 1000
	let extra = null
	await sleep(2000)
	if (name === 'Previs') {
		const n = rint(2, 5)
		const x = rnd(600, 1200)
		const y = rnd(400, 800)
		await io.wheel(x, y, 'up', n)
		await sleep(rnd(2, 6) * 1000)
		await io.wheel(x, y, 'down', n)
	}
	if (name === 'Audio' && Date.now() - lastDecklinkStart > 40 * 60_000 && Math.random() < 0.35) {
		const es = await snap()
		const starts = find(es, (e) => e.kind === 'button' && e.label === 'START' && String(e.tip).startsWith('Start / restart'))
		if (starts.length) {
			const b = pick(starts)
			await io.clickEntry(b, { spread: 0.1 })
			lastDecklinkStart = Date.now()
			extra = `START x=${b.cx}`
			ctx.event('decklink-start', { x: b.cx })
		}
	}
	while (Date.now() < end && !ctx.done()) await hoverAround(1)
	const es = await snap()
	await io.clickEntry(mainTab(es, 'Live'))
	return { act: 'tab visit', tab: name, extra }
}

async function sourcesBrowse() {
	const es = await ensureHome(false)
	const name = pick(SOURCE_TABS)
	const tab = one(es, (e) => e.kind === 'tab' && e.label === name && e.cx < 300 && e.cy > 90)
	await io.clickEntry(tab)
	await sleep(rnd(1, 3) * 1000)
	const es2 = await snap()
	const rows = find(es2, (e) => e.cx < 290 && e.cy > 130 && (e.kind === 'row' || e.kind === 'control'))
	for (let i = 0; i < rint(1, 4) && rows.length; i++) {
		const r = pick(rows)
		await io.moveTo(r.cx + rnd(-30, 30), r.cy)
		await sleep(rnd(1, 4) * 1000)
	}
	if (Math.random() < 0.5) {
		const n = rint(2, 6)
		await io.wheel(140, rnd(300, 700), 'down', n)
		await sleep(rnd(1, 3) * 1000)
		await io.wheel(140, rnd(300, 700), 'up', n + 2)
	}
	return { act: 'sources browse', tab: name }
}

async function inspectorPages() {
	const es = await ensureHome(false)
	const name = pick(['Look presets', 'Layer presets'])
	await io.clickEntry(one(es, (e) => e.kind === 'button' && e.label === name && e.cx > 1450 && e.cy < 90))
	await sleep(rnd(4, 25) * 1000)
	const es2 = await snap()
	await io.clickEntry(one(es2, (e) => e.kind === 'button' && e.label === 'Inspector' && e.cx > 1450 && e.cy < 90))
	return { act: 'inspector pages', page: name }
}

async function hover() {
	await ensureHome(false)
	await hoverAround(rint(2, 6))
	return { act: 'hover' }
}

function weighted(table) {
	const tot = table.reduce((a, [w]) => a + w, 0)
	let r = Math.random() * tot
	for (const [w, fn] of table) if ((r -= w) < 0) return fn
	return table[0][1]
}

const busyAction = () =>
	weighted([
		[22, () => stage()],
		[6, dblTake],
		[5, playButton],
		[9, () => stage({ name: ctx.opt.camsLook, takeP: 1 })],
		[10, editor],
		[2, clearPrv],
		[12, tabVisit],
		[8, sourcesBrowse],
		[4, inspectorPages],
		[10, hover],
		[2, overlayStop],
	])()

const showAction = () =>
	weighted([
		[5, () => stage({ takeP: 1 })],
		[2, () => stage({ name: ctx.opt.camsLook, takeP: 1 })],
		[3, hover],
		[1, sourcesBrowse],
	])()

/** Put the look that was on PGM at the start back on PGM (by its name, through the GUI). */
async function restorePgm(sceneId) {
	const pj = await ctx.api('GET', '/api/project')
	const look = (pj.json?.scenes?.scenes || []).find((s) => s.id === sceneId)
	if (!look) return
	await stage({ name: look.name, takeP: 1 })
	const es = await snap()
	const live = one(es, (e) => e.kind === 'tab' && e.label === 'Live' && e.cx < 300 && e.cy > 90)
	if (live) await io.clickEntry(live)
	await io.moveTo(1450, 905)
}

module.exports = { setCtx, ensureHome, busyAction, showAction, restorePgm, cards, stage, editor, tabVisit, sourcesBrowse, clearPrv, inspectorPages, dblTake, playButton }
