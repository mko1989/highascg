'use strict'

const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const {
	buildComposeFileAddParams,
	COMPOSE_FILE_CONSUMER_INDEX,
} = require('../../src/preview/compose-preview-consumer')

describe('compose-preview-consumer', () => {
	it('buildComposeFileAddParams uses media/ path and image2 mjpeg', () => {
		const params = buildComposeFileAddParams(
			{
				composePreview: {
					fps: 5,
					resolutionScale: 'half',
					jpegQuality: 8,
					basenamePrefix: 'highascg_preview',
				},
			},
			2,
		)
		assert.match(params, /^media\/highascg_preview\/ch2\.jpg /)
		assert.match(params, /-format image2 -update 1/)
		assert.match(params, /format=yuvj420p/)
		assert.match(params, /fps=5/)
		assert.match(params, /-codec:v mjpeg/)
		assert.match(params, /-qmin:v 8 -qmax:v 8/) // WO-1143
	})

	it('buildComposeFileAddParams includes -r argument from fps setting (T201.4)', () => {
		const params = buildComposeFileAddParams(
			{
				composePreview: {
					fps: 25,
					resolutionScale: 'half',
					jpegQuality: 10,
					basenamePrefix: 'highascg_preview',
				},
			},
			2,
		)
		assert.match(params, /fps=25/, 'fps rides in the filter chain')
		assert.doesNotMatch(params, /(^|\s)-r\s/, 'WO-1143: Caspar never read -r (Unused option r=…)')
	})

	it('uses fixed consumer index 701 for direct FILE', () => {
		assert.equal(COMPOSE_FILE_CONSUMER_INDEX, 701)
	})
})
