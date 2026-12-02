'use strict'

/**
 * WO-1144 — the Devices rear panel showed "DP 0/1 · DP-0 (no mode)" while DP-0 ran 5760x1536, and "DP 6/7 · DP-6" with
 * nothing on DP-6: the GPU layout prefs saved the label as shown (live suffix included) and the merge applied it as a
 * custom name. A saved auto label must not override the live one; an operator's own name still does.
 * (Godot twin: godot/client/tests/test_devices_gpu_layout.gd test_custom_label_ignores_saved_auto_labels.)
 */

const { describe, it } = require('node:test')
const assert = require('node:assert/strict')

describe('WO-1144: customGpuLabel (web device view)', () => {
	it('drops saved auto labels, keeps operator names', async () => {
		const { customGpuLabel } = await import('../../client/lib/device-view-gpu-port-merge.js')
		const dp01 = ['DP-0', 'DP-1']
		assert.equal(customGpuLabel('DP 0/1 · DP-0 (no mode)', dp01), '')
		assert.equal(customGpuLabel('DP 0/1 · DP-0', dp01), '')
		assert.equal(customGpuLabel('DP 0/1', dp01), '')
		assert.equal(customGpuLabel('DP 6/7 · DP-6', ['DP-6', 'DP-7']), '')
		assert.equal(customGpuLabel('LED left', dp01), 'LED left')
		assert.equal(customGpuLabel('DP 0/1 · LED left half', dp01), 'DP 0/1 · LED left half')
		assert.equal(customGpuLabel('', dp01), '')
		assert.equal(customGpuLabel('Main', []), 'Main')
	})

	it('both merge paths go through it', () => {
		const src = require('fs').readFileSync(require('path').join(__dirname, '../../client/lib/device-view-gpu-port-merge.js'), 'utf8')
		assert.match(src, /label: customGpuLabel\(saved\?\.label, pairs\) \|\| entry\.label,/)
		assert.match(src, /if \(customGpuLabel\(saved\?\.label, inferred\.pairs\)\) inferred\.label = String\(saved\.label\)/)
		assert.doesNotMatch(src, /saved\?\.label \? String\(saved\.label\)/)
	})
})
