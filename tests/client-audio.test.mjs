import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
let audio
const anchor = 'return module.exports;'
assert.ok(source.includes(anchor))
runInNewContext(source.replace(anchor, 'return { createNoiseGate, joinPcm, meetingSlices, wrapPcm };'), {
	window: { __ModuleLoader__: { load({ factory }) {
		audio = factory(() => ({ createElement() {} }))
	} } },
})

function signal(milliseconds, value) {
	const bytes = new Uint8Array(milliseconds * 32)
	const view = new DataView(bytes.buffer)
	for (let offset = 0; offset < bytes.length; offset += 2) view.setInt16(offset, value, true)
	return bytes
}

test('a fan-like level and short spikes never open the noise gate', () => {
	let sent = 0
	const gate = audio.createNoiseGate(0.02, bytes => { sent += bytes.length })
	gate.push(signal(1000, 130))
	gate.push(signal(180, 5000))
	gate.push(signal(1000, 130))
	gate.finish()
	assert.equal(sent, 0)
	assert.equal(gate.rejected(), 109)
})

test('the gate preserves speech onset across split PCM chunks and emits the turn-ending quiet', () => {
	const out = []
	const gate = audio.createNoiseGate(0.02, bytes => out.push(bytes))
	gate.push(signal(100, 0))
	gate.push(signal(207, 5000))
	assert.equal(out.length, 0)
	gate.push(signal(93, 5000))
	assert.equal(out.reduce((total, chunk) => total + chunk.length, 0), 400 * 32)
	gate.push(signal(600, 0))
	gate.finish()
	assert.equal(out.reduce((total, chunk) => total + chunk.length, 0), 760 * 32)
	assert.equal(gate.rejected(), 12)
})

test('meeting audio uses source offsets despite skipping silence and stays below its per-request cap', () => {
	const pcm = audio.joinPcm([signal(4000, 0), signal(6500, 5000), signal(2500, 0), signal(5600, 5000)])
	const slices = audio.meetingSlices(pcm, 0.02, 6)
	assert.equal(slices[0].start, 3900 * 32)
	assert.equal(slices[0].bytes.length, 6000 * 32)
	assert.ok([...slices].some(entry => entry.start === 12_900 * 32))
	assert.ok([...slices].every(entry => entry.bytes.length <= 6 * 32000))
	const wav = audio.wrapPcm(slices[0].bytes)
	assert.equal(wav.length, slices[0].bytes.length + 44)
	assert.equal(new DataView(wav.buffer).getUint32(40, true), slices[0].bytes.length)
})

test('AudioWorklet sends PCM16 and retains the partial frame when stopped', async () => {
	const script = await readFile(new URL('../lib/capture-worklet.js', import.meta.url), 'utf8')
	const events = []
	let Capture
	runInNewContext(script, {
		AudioWorkletProcessor: class {
			port = { postMessage: (event, transfers) => events.push({ event, transfers }) }
		},
		registerProcessor(name, implementation) {
			assert.equal(name, 'dvg-pcm-capture')
			Capture = implementation
		},
	})
	const input = new Float32Array(3202)
	input[3200] = 0.5
	input[3201] = -0.5
	const processor = new Capture()
	assert.equal(processor.process([[input]]), true)
	assert.equal(events.length, 1)
	assert.equal(events[0].event.pcm.byteLength, 6400)
	assert.equal(events[0].transfers[0], events[0].event.pcm.buffer)

	processor.port.onmessage({ data: 'stop' })
	assert.equal(events[1].event.pcm.byteLength, 4)
	assert.equal(events[1].event.level, 0.5)
	const tail = new DataView(events[1].event.pcm.buffer)
	assert.equal(tail.getInt16(0, true), 16384)
	assert.equal(tail.getInt16(2, true), -16384)
	assert.equal(events[2].event.stopped, true)
	assert.equal(processor.process([[input]]), false)
})
