/**
 * Host-half tests: route contract, validation, retry, and prompt shaping.
 *
 * Run with: node --test tests/
 *
 * No network: the module's `fetch` is replaced per test. The live check against
 * Gemini lives in tests/live.mjs and is opt-in.
 */
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, afterEach, test } from 'node:test'
import {
	apply, buildPrompt, cleanTranscript, decodeAudio, LiveSession, mergeTranscript, needsLive, parseWave, pcmFromWave, readSetting,
} from '../lib/index.js'
import {
	TINYASR_BASE, TINYASR_MODELS, localPlan, modelForLanguage, planNeedsDetection, sanitizeLocalModels,
} from '../lib/local-catalog.js'
import { floatFromPcm16, joinWords, localReadiness } from '../lib/local-asr.js'

const testDirectory = await mkdtemp(join(tmpdir(), 'dvg-host-tests-'))
const previousEnvironment = { DSH_HOME: process.env.DSH_HOME, GEMINI_API_KEY: process.env.GEMINI_API_KEY }
process.env.DSH_HOME = testDirectory
delete process.env.GEMINI_API_KEY
const effects = []
afterEach(() => {
	for (const dispose of effects.splice(0).reverse()) dispose()
})
after(async () => {
	for (const [name, value] of Object.entries(previousEnvironment)) {
		if (value === undefined) delete process.env[name]
		else process.env[name] = value
	}
	await rm(testDirectory, { recursive: true, force: true })
})

/** Build one mono PCM16 WAV of the given length. */
function wave(seconds, rate = 16000) {
	const frames = Math.max(1, Math.floor(seconds * rate))
	const bytes = new Uint8Array(44 + frames * 2)
	const view = new DataView(bytes.buffer)
	const text = (at, value) => { for (let index = 0; index < value.length; index++) bytes[at + index] = value.charCodeAt(index) }
	text(0, 'RIFF'); view.setUint32(4, bytes.length - 8, true); text(8, 'WAVE'); text(12, 'fmt ')
	view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
	view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true)
	view.setUint16(32, 2, true); view.setUint16(34, 16, true)
	text(36, 'data'); view.setUint32(40, frames * 2, true)
	for (let index = 0; index < frames; index++) view.setInt16(44 + index * 2, Math.round(Math.sin(index / 12) * 6000), true)
	return bytes
}

/** Host context stand-in: a credential store, a route registry, and effects. */
function harness({ stored = null, config = {}, connected = true, services = {} } = {}) {
	const routes = new Map()
	const state = { key: stored, writes: [], connected, waiting: [] }
	const credentials = {
		async resolve() { return state.key === null ? undefined : { value: state.key, source: 'store' } },
		async describe() { return { configured: state.key !== null, writable: true, masked: state.key === null ? undefined : 'AIza…9xyz' } },
		async set(_ref, value) { state.key = value; state.writes.push(value) },
		async unset() { state.key = null; state.writes.push('') },
	}
	const connection = { fetch: { register(route) { routes.set(route.path, route); return () => routes.delete(route.path) } } }
	const ctx = {
		get(name) {
			if (name === 'credentials') return credentials
			if (name === 'connection') return state.connected ? connection : undefined
			return services[name]
		},
		effect(register) { const dispose = register(); effects.push(dispose); return dispose },
		// Cordis re-runs an injected callback once the service appears.
		inject(names, callback) {
			const ready = () => names.every(name => ctx.get(name) !== undefined)
			if (ready()) callback(ctx)
			else state.waiting.push(() => { if (ready()) callback(ctx) })
		},
	}
	const connect = () => {
		state.connected = true
		for (const run of state.waiting.splice(0)) run()
	}
	apply(ctx, {
		model: 'gemini-3.5-transcribe',
		language: 'auto',
		context: '',
		apiKeyRef: 'GEMINI_API_KEY',
		baseUrl: 'https://generativelanguage.googleapis.com',
		maxDurationSeconds: 120,
		maxAudioBytes: 8 * 1024 * 1024,
		...config,
	})
	return { ctx, routes, state, credentials, connect }
}

/** One POST request for a registered route. */
function post(path, body) {
	return new Request(`http://127.0.0.1:60727${path}`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: typeof body === 'string' ? body : JSON.stringify(body),
	})
}

/** One GET request for a registered route. */
function get(path) {
	return new Request(`http://127.0.0.1:60727${path}`)
}

/** Replace the process fetch for the duration of one callback. */
async function withFetch(impl, run) {
	const original = globalThis.fetch
	globalThis.fetch = impl
	try {
		return await run()
	} finally {
		globalThis.fetch = original
	}
}

test('reads volatile cells and plain values alike', () => {
	assert.equal(readSetting({ model: 'x' }, 'model', 'y'), 'x')
	assert.equal(readSetting({ model: { get: () => 'live' } }, 'model', 'y'), 'live')
	assert.equal(readSetting({}, 'model', 'y'), 'y')
	assert.equal(readSetting(undefined, 'model', 'y'), 'y')
})

test('prompt names the pinned language and carries the glossary', () => {
	const persian = buildPrompt('fa', 'DeepSeek Harness, Vazirmatn')
	assert.match(persian, /Persian/u)
	assert.match(persian, /DeepSeek Harness, Vazirmatn/u)
	assert.match(persian, /ZWNJ|U\+200C/u)
	const automatic = buildPrompt('auto', '')
	assert.match(automatic, /language that is spoken/u)
	assert.doesNotMatch(automatic, /Spell these words/u)
})

test('measures a PCM WAV by walking its chunks', () => {
	const measured = parseWave(wave(1.5))
	assert.ok(measured !== null)
	assert.ok(Math.abs(measured.seconds - 1.5) < 0.01)
	assert.equal(parseWave(new Uint8Array(10)), null)
	assert.equal(parseWave(new TextEncoder().encode('not a wave file at all, definitely not')), null)
})

test('rejects audio that is not canonical base64', () => {
	const bytes = wave(0.2)
	const canonical = Buffer.from(bytes).toString('base64')
	assert.equal(decodeAudio(canonical, 1024 * 1024).byteLength, bytes.byteLength)
	assert.throws(() => decodeAudio('not base64 at all!', 1024 * 1024), /canonical|base64/u)
	assert.throws(() => decodeAudio('', 1024 * 1024), /no audio/u)
	assert.throws(() => decodeAudio(canonical, 100), /larger than the configured limit/u)
})

test('cleans quotes and silent answers', () => {
	assert.equal(cleanTranscript('  "سلام دنیا"  '), 'سلام دنیا')
	assert.equal(cleanTranscript('(silent)'), '')
	assert.equal(cleanTranscript('no speech'), '')
	assert.equal(cleanTranscript(null), '')
	assert.equal(cleanTranscript('یک\n\n\n\nدو'), 'یک\n\nدو')
})

test('status route reports an unconfigured host', async () => {
	const { routes } = harness()
	assert.equal(routes.has('/api/voice-gemini/status'), true)
	const answer = await (await routes.get('/api/voice-gemini/status').fetch(get('/api/voice-gemini/status'))).json()
	assert.equal(answer.ok, true)
	assert.equal(answer.configured, false)
	assert.equal(answer.model, 'gemini-3.5-transcribe')
	assert.equal(answer.maxDurationSeconds, 120)
	assert.equal(answer.language, 'auto')
})

test('a fresh installation listens in automatic, whatever is spoken', async () => {
	await withTemporaryPrefs(async () => {
		const { routes } = harness({ stored: 'AIzaFRESHKEY1234567890', config: { model: 'gemini-3.5-transcribe-live' } })
		const answer = await (await callRoute(routes, 'status')).json()
		assert.equal(answer.language, 'auto', 'the settings row starts on Automatic')
		assert.equal(answer.live, true, 'the real-time model detects the language while it streams')
		// The prompt must not name a language while the default is in force:
		// naming one would make the model translate an unrequested dictation.
		const prompt = buildPrompt(answer.language, '')
		assert.match(prompt, /language that is spoken/u)
		assert.doesNotMatch(prompt, /Write it in Persian|Write it in English/u)
	})
})

test('the published bundle patch ships automatic as the spoken-language default', async () => {
	const patch = await readFile(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
	assert.match(patch, /^\s*language: auto$/mu, 'installing the package must not pin a spoken language')
	assert.match(patch, /^\s*targetLanguage: en$/mu, 'translation keeps English as its target default')
})

test('transcribe without a key answers 409 not-configured', async () => {
	const { routes } = harness()
	const response = await routes.get('/api/voice-gemini/transcribe').fetch(post('/api/voice-gemini/transcribe', {
		audioBase64: Buffer.from(wave(0.5)).toString('base64'),
	}))
	assert.equal(response.status, 409)
	assert.equal((await response.json()).code, 'not-configured')
})

test('key route stores, reports, and clears', async () => {
	const { routes, state } = harness()
	const saved = await (await routes.get('/api/voice-gemini/key').fetch(post('/api/voice-gemini/key', { value: ' AIzaTESTKEY1234567890 ' }))).json()
	assert.equal(saved.configured, true)
	assert.equal(state.key, 'AIzaTESTKEY1234567890')
	const cleared = await (await routes.get('/api/voice-gemini/key').fetch(post('/api/voice-gemini/key', { value: '' }))).json()
	assert.equal(cleared.configured, false)
	assert.equal(state.key, null)

	const spaces = await routes.get('/api/voice-gemini/key').fetch(post('/api/voice-gemini/key', { value: 'has space in it' }))
	assert.equal(spaces.status, 400)
	assert.equal((await spaces.json()).code, 'bad-key')
})

test('transcribe forwards prompt, model, and audio then returns cleaned text', async () => {
	const { routes } = harness({ stored: 'AIzaSTOREDKEY1234567890', config: { language: 'fa', context: 'DeepSeek Harness' } })
	let seen = null
	const answer = await withFetch(async (url, init) => {
		seen = { url: String(url), headers: init.headers, body: JSON.parse(init.body) }
		return new Response(JSON.stringify({
			candidates: [{ content: { parts: [{ text: '«سلام، این یک آزمایش است.»' }] }, finishReason: 'STOP' }],
		}), { status: 200, headers: { 'content-type': 'application/json' } })
	}, async () => {
		const response = await routes.get('/api/voice-gemini/transcribe').fetch(post('/api/voice-gemini/transcribe', {
			audioBase64: Buffer.from(wave(1)).toString('base64'),
		}))
		return { status: response.status, body: await response.json() }
	})
	assert.equal(answer.status, 200)
	assert.equal(answer.body.text, 'سلام، این یک آزمایش است.')
	assert.equal(answer.body.audioSeconds, 1)
	assert.match(seen.url, /gemini-3\.5-transcribe:generateContent$/u)
	assert.equal(seen.headers['x-goog-api-key'], 'AIzaSTOREDKEY1234567890')
	const parts = seen.body.contents[0].parts
	assert.match(parts[0].text, /Persian/u)
	assert.match(parts[0].text, /DeepSeek Harness/u)
	assert.equal(parts[1].inline_data.mime_type, 'audio/wav')
	assert.equal(seen.body.generationConfig.temperature, 0)
})

test('a busy model is retried once, then succeeds', async () => {
	const { routes } = harness({ stored: 'AIzaSTOREDKEY1234567890' })
	let calls = 0
	const answer = await withFetch(async () => {
		calls++
		if (calls === 1) return new Response(JSON.stringify({ error: { message: 'high demand' } }), { status: 503 })
		return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }), { status: 200 })
	}, async () => (await routes.get('/api/voice-gemini/transcribe').fetch(post('/api/voice-gemini/transcribe', {
		audioBase64: Buffer.from(wave(0.4)).toString('base64'),
	}))).json())
	assert.equal(calls, 2)
	assert.equal(answer.text, 'ok')
})

test('bad audio, overlong audio, and a bad model are refused before the network', async () => {
	const { routes } = harness({ stored: 'AIzaSTOREDKEY1234567890' })
	let called = 0
	await withFetch(async () => { called++; return new Response('{}', { status: 200 }) }, async () => {
		const notWave = await routes.get('/api/voice-gemini/transcribe').fetch(post('/api/voice-gemini/transcribe', {
			audioBase64: Buffer.from('this is not audio').toString('base64'),
		}))
		assert.equal(notWave.status, 400)
		assert.equal((await notWave.json()).code, 'bad-audio')

		const tooLong = await routes.get('/api/voice-gemini/transcribe').fetch(post('/api/voice-gemini/transcribe', {
			audioBase64: Buffer.from(wave(150)).toString('base64'),
		}))
		assert.equal(tooLong.status, 413)
		assert.equal((await tooLong.json()).code, 'too-long')

		const badModel = await routes.get('/api/voice-gemini/transcribe').fetch(post('/api/voice-gemini/transcribe', {
			audioBase64: Buffer.from(wave(0.3)).toString('base64'),
			model: '../secrets',
		}))
		assert.equal(badModel.status, 400)
	})
	assert.equal(called, 0)
})

test('one bad key from Gemini becomes a 401 auth failure with its sentence', async () => {
	const { routes } = harness({ stored: 'AIzaSTOREDKEY1234567890' })
	const response = await withFetch(async () => new Response(JSON.stringify({
		error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' },
	}), { status: 400 }), async () => routes.get('/api/voice-gemini/transcribe').fetch(post('/api/voice-gemini/transcribe', {
		audioBase64: Buffer.from(wave(0.3)).toString('base64'),
	})))
	assert.equal(response.status, 401)
	const body = await response.json()
	assert.equal(body.code, 'auth')
	assert.match(body.message, /API key not valid/u)
})


test('recognises the real-time model family', () => {
	assert.equal(needsLive('gemini-3.5-transcribe-live'), true)
	assert.equal(needsLive('gemini-3.1-flash-live-preview'), true)
	assert.equal(needsLive('gemini-3.5-transcribe'), false)
	assert.equal(needsLive('gemini-3.5-flash'), false)
})

test('merges cumulative, incremental, and repeated fragments once', () => {
	assert.equal(mergeTranscript('', 'سلام'), 'سلام')
	assert.equal(mergeTranscript('سلام', 'سلام دنیا'), 'سلام دنیا')
	assert.equal(mergeTranscript('سلام ', 'دنیا'), 'سلام دنیا')
	assert.equal(mergeTranscript('سلام دنیا', 'دنیا'), 'سلام دنیا')
	assert.equal(mergeTranscript('سلام', ''), 'سلام')
})

test('converts a stereo 44.1 kHz WAV to the 16 kHz mono the socket wants', () => {
	const rate = 44100
	const frames = Math.floor(rate * 0.5)
	const bytes = new Uint8Array(44 + frames * 4)
	const view = new DataView(bytes.buffer)
	const text = (at, value) => { for (let index = 0; index < value.length; index++) bytes[at + index] = value.charCodeAt(index) }
	text(0, 'RIFF'); view.setUint32(4, bytes.length - 8, true); text(8, 'WAVE'); text(12, 'fmt ')
	view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true)
	view.setUint32(24, rate, true); view.setUint32(28, rate * 4, true)
	view.setUint16(32, 4, true); view.setUint16(34, 16, true)
	text(36, 'data'); view.setUint32(40, frames * 4, true)
	for (let frame = 0; frame < frames; frame++) {
		const value = Math.round(Math.sin(frame / 20) * 8000)
		view.setInt16(44 + frame * 4, value, true)
		view.setInt16(44 + frame * 4 + 2, value, true)
	}
	const converted = pcmFromWave(bytes)
	assert.ok(Math.abs(converted.seconds - 0.5) < 0.01)
	assert.equal(converted.pcm.byteLength, 16000 * 2 * 0.5)
	assert.equal(pcmFromWave(wave(0.3)).pcm.byteLength, 16000 * 2 * 0.3)
	assert.throws(() => pcmFromWave(new Uint8Array(50)), /not a PCM WAV/u)
})

test('status marks a real-time model as live', async () => {
	const { routes } = harness({ config: { model: 'gemini-3.5-transcribe-live' } })
	const answer = await (await routes.get('/api/voice-gemini/status').fetch(get('/api/voice-gemini/status'))).json()
	assert.equal(answer.live, true)
	assert.equal(answer.model, 'gemini-3.5-transcribe-live')
})


test('real-time routes validate before opening a socket', async () => {
	const { routes } = harness({ stored: 'AIzaSTOREDKEY1234567890', config: { model: 'gemini-3.5-transcribe' } })
	assert.equal(routes.has('/api/voice-gemini/live/start'), true)

	const wrongModel = await routes.get('/api/voice-gemini/live/start').fetch(post('/api/voice-gemini/live/start', {
		model: 'gemini-3.5-transcribe',
	}))
	assert.equal(wrongModel.status, 400)
	assert.equal((await wrongModel.json()).code, 'not-live')

	const noSession = await routes.get('/api/voice-gemini/live/chunk').fetch(post('/api/voice-gemini/live/chunk', {
		id: 'missing', audioBase64: '',
	}))
	assert.equal(noSession.status, 404)
	assert.equal((await noSession.json()).code, 'no-session')

	const unknown = await routes.get('/api/voice-gemini/live/cancel').fetch(post('/api/voice-gemini/live/cancel', { id: 'missing' }))
	assert.equal(unknown.status, 200)

	const finishMissing = await routes.get('/api/voice-gemini/live/finish').fetch(post('/api/voice-gemini/live/finish', { id: 'missing' }))
	assert.equal(finishMissing.status, 404)
})


test('a cold start registers the routes once the connection service appears', () => {
	const harnessed = harness({ stored: 'AIzaSTOREDKEY1234567890', connected: false })
	assert.equal(harnessed.routes.size, 0, 'nothing may register before the service exists')
	harnessed.connect()
	assert.equal(harnessed.routes.size, 20)
	for (const path of ['status', 'transcribe', 'key', 'test', 'device', 'prefs', 'live/start', 'live/chunk', 'live/finish', 'live/cancel', 'system/start', 'system/read', 'system/stop', 'command', 'meeting/summary', 'shortcut/listen', 'capture-worklet.js', 'local/status', 'local/download', 'local/remove']) {
		assert.equal(harnessed.routes.has(`/api/voice-gemini/${path}`), true, path)
	}
})


test('a new phrase is joined with the separator the caller asks for', () => {
	assert.equal(mergeTranscript('', 'سلام', ' '), 'سلام')
	assert.equal(mergeTranscript('سلام', 'دنیا', ' '), 'سلام دنیا')
	assert.equal(mergeTranscript('سلام', 'سلام دنیا', ' '), 'سلام دنیا')
	assert.equal(mergeTranscript('سلام دنیا', 'دنیا', ' '), 'سلام دنیا')
	assert.equal(mergeTranscript('سلام', 'دنیا'), 'سلامدنیا')
})


test('the chosen input survives in the plugin file, not the config schema', async () => {
	const previous = process.env.DSH_HOME
	const directory = await mkdtemp(join(tmpdir(), 'voice-gemini-prefs-'))
	process.env.DSH_HOME = directory
	try {
		const { routes } = harness()
		const saved = await (await routes.get('/api/voice-gemini/device').fetch(post('/api/voice-gemini/device', { deviceId: 'device-abc' }))).json()
		assert.equal(saved.ok, true)
		assert.equal(saved.inputDevice, 'device-abc')

		// A later status reads the file back, which is what a restart does.
		const later = await (await routes.get('/api/voice-gemini/status').fetch(get('/api/voice-gemini/status'))).json()
		assert.equal(later.inputDevice, 'device-abc')

		const cleared = await (await routes.get('/api/voice-gemini/device').fetch(post('/api/voice-gemini/device', { deviceId: '' }))).json()
		assert.equal(cleared.inputDevice, '')

		const invalid = await routes.get('/api/voice-gemini/device').fetch(post('/api/voice-gemini/device', { deviceId: 'bad\nvalue' }))
		assert.equal(invalid.status, 400)
	} finally {
		if (previous === undefined) delete process.env.DSH_HOME
		else process.env.DSH_HOME = previous
		await rm(directory, { recursive: true, force: true })
	}
})


test('model, language and hints are saved to the preferences file too', async () => {
	const previous = process.env.DSH_HOME
	const directory = await mkdtemp(join(tmpdir(), 'voice-gemini-prefs2-'))
	process.env.DSH_HOME = directory
	try {
		const { routes } = harness({ config: { model: 'gemini-3.5-transcribe', language: 'auto' } })
		const saved = await (await routes.get('/api/voice-gemini/prefs').fetch(post('/api/voice-gemini/prefs', {
			language: 'fa', context: 'DeepSeek Harness',
		}))).json()
		assert.equal(saved.ok, true)
		assert.equal(saved.language, 'fa')
		assert.equal(saved.context, 'DeepSeek Harness')

		const later = await (await routes.get('/api/voice-gemini/status').fetch(get('/api/voice-gemini/status'))).json()
		assert.equal(later.language, 'fa')
		assert.equal(later.context, 'DeepSeek Harness')

		const model = await (await routes.get('/api/voice-gemini/prefs').fetch(post('/api/voice-gemini/prefs', {
			model: 'gemini-3.5-transcribe-live',
		}))).json()
		assert.equal(model.model, 'gemini-3.5-transcribe-live')
		assert.equal(model.live, true)

		const bad = await routes.get('/api/voice-gemini/prefs').fetch(post('/api/voice-gemini/prefs', { language: 'Klingon!' }))
		assert.equal(bad.status, 400)

		const silence = await (await routes.get('/api/voice-gemini/prefs').fetch(post('/api/voice-gemini/prefs', { silenceStopSeconds: 15 }))).json()
		assert.equal(silence.silenceStopSeconds, 15)
		const tooLong = await routes.get('/api/voice-gemini/prefs').fetch(post('/api/voice-gemini/prefs', { silenceStopSeconds: 500 }))
		assert.equal(tooLong.status, 400)
		const off = await (await routes.get('/api/voice-gemini/prefs').fetch(post('/api/voice-gemini/prefs', { silenceStopSeconds: 0 }))).json()
		assert.equal(off.silenceStopSeconds, 0)

		const hold = await (await routes.get('/api/voice-gemini/prefs').fetch(post('/api/voice-gemini/prefs', { holdMic: true }))).json()
		assert.equal(hold.holdMic, true)
		const released = await (await routes.get('/api/voice-gemini/prefs').fetch(post('/api/voice-gemini/prefs', { holdMic: false }))).json()
		assert.equal(released.holdMic, false)
	} finally {
		if (previous === undefined) delete process.env.DSH_HOME
		else process.env.DSH_HOME = previous
		await rm(directory, { recursive: true, force: true })
	}
})

test('translation asks for destination-only output and stays off for old clients', () => {
	const prompt = buildPrompt('fa', 'DeepSeek Harness', { targetLanguage: 'en', punctuation: true })
	assert.match(prompt, /Translate everything spoken into English/u)
	assert.match(prompt, /only the translated text/u)
	assert.match(prompt, /no quotes, headings, language labels, tags, or commentary/u)
	assert.match(prompt, /DeepSeek Harness/u)
	assert.doesNotMatch(buildPrompt('fa', ''), /Translate everything/u)
	assert.doesNotMatch(buildPrompt('fa', '', { targetLanguage: '__proto__' }), /Translate everything/u)
	assert.equal(cleanTranscript('<translation>Hello.</translation>', { translated: true }), 'Hello.')
})

async function withTemporaryPrefs(run) {
	const home = await mkdtemp(join(tmpdir(), 'dvg-test-'))
	const previous = process.env.DSH_HOME
	process.env.DSH_HOME = home
	try { return await run() } finally {
		if (previous === undefined) delete process.env.DSH_HOME
		else process.env.DSH_HOME = previous
		await rm(home, { recursive: true, force: true })
	}
}

function callRoute(routes, suffix, body) {
	const path = `/api/voice-gemini/${suffix}`
	return routes.get(path).fetch(body === undefined ? get(path) : post(path, body))
}

function geminiAnswer(text) {
	return Response.json({ candidates: [{ content: { parts: [{ text: 'internal plan', thought: true }, { text }] } }] })
}

test('translation settings persist and translate on the generation model', async () => {
	await withTemporaryPrefs(async () => {
		const { routes } = harness({ stored: 'test-key', config: { model: 'gemini-3.5-transcribe-live' } })
		const rejected = await callRoute(routes, 'prefs', { targetLanguage: 'auto' })
		assert.equal(rejected.status, 400)
		const writes = await Promise.all([
			callRoute(routes, 'prefs', { targetLanguage: 'tr' }),
			callRoute(routes, 'prefs', { context: 'DeepSeek Harness', noiseGate: true, noiseThreshold: 0.03 }),
		])
		assert.ok(writes.every(reply => reply.ok))
		const status = await (await callRoute(routes, 'status')).json()
		assert.equal(status.targetLanguage, 'tr')
		assert.equal(status.noiseThreshold, 0.03)
		assert.equal(status.context, 'DeepSeek Harness')
		await withFetch(async (url, init) => {
			assert.match(String(url), /gemini-3\.6-flash:generateContent$/u)
			assert.match(JSON.parse(init.body).contents[0].parts[0].text, /Translate everything spoken into Turkish/u)
			return geminiAnswer('Translation: Merhaba!')
		}, async () => {
			const result = await (await callRoute(routes, 'transcribe', { ...audioBody(), translate: true })).json()
			assert.equal(result.text, 'Merhaba!')
		})
	})
})

function audioBody(seconds = 1) {
	return { audioBase64: Buffer.from(wave(seconds)).toString('base64') }
}

test('voice commands use one-time confirmation and the exact DSH workspace tool', async () => {
	await withTemporaryPrefs(async () => {
		const agent = { id: 'test-session' }
		const calls = []
		const { routes } = harness({
			stored: 'test-key',
			services: {
				agents: { get: id => id === agent.id ? agent : undefined },
				tools: { async execute(input) {
					calls.push(input)
					return { results: [{ callId: input.calls[0].id, result: {
						isError: false, value: { exitCode: 0 }, content: [{ type: 'text', text: 'All tests passed' }],
					} }] }
				} },
			},
		})
		await withFetch(async () => geminiAnswer('تست‌ها را اجرا کن.'), async () => {
			const dictation = await (await callRoute(routes, 'transcribe', audioBody())).json()
			assert.equal(dictation.command, undefined)
			const body = { ...audioBody(), mode: 'command', sessionId: agent.id }
			const pending = await (await callRoute(routes, 'transcribe', body)).json()
			assert.equal(pending.command.action, 'test')
			assert.equal(calls.length, 0)
			const other = await callRoute(routes, 'command', { token: pending.command.token, sessionId: 'other', confirmed: true })
			assert.equal(other.status, 409)
			const confirm = { token: pending.command.token, sessionId: agent.id, confirmed: true }
			const result = await (await callRoute(routes, 'command', confirm)).json()
			assert.match(result.output, /All tests passed/u)
			assert.equal(calls[0].agent, agent)
			assert.equal(calls[0].calls[0].name, 'bash')
			assert.equal(JSON.parse(calls[0].calls[0].arguments).command, 'npm test')
			assert.equal((await callRoute(routes, 'command', confirm)).status, 409)
			assert.equal(calls.length, 1)
			const next = await (await callRoute(routes, 'transcribe', body)).json()
			const cancel = { token: next.command.token, sessionId: agent.id }
			assert.ok((await callRoute(routes, 'command', { ...cancel, cancel: true })).ok)
			assert.equal((await callRoute(routes, 'command', { ...cancel, confirmed: true })).status, 409)
			assert.equal(calls.length, 1)
		})
	})
})

test('literal command words stay text unless text commands are enabled', async () => {
	await withTemporaryPrefs(async () => {
		const { routes } = harness({ stored: 'test-key' })
		await withFetch(async () => geminiAnswer('خط جدید'), async () => {
			assert.equal((await (await callRoute(routes, 'transcribe', audioBody())).json()).edit, null)
			await callRoute(routes, 'prefs', { textCommands: true })
			assert.equal((await (await callRoute(routes, 'transcribe', audioBody())).json()).edit, '\n')
			const translated = await (await callRoute(routes, 'transcribe', { ...audioBody(), translate: true })).json()
			assert.equal(translated.edit, null)
		})
		await withFetch(async () => geminiAnswer('send'), async () => {
			const result = await (await callRoute(routes, 'transcribe', audioBody())).json()
			assert.equal(result.command.action, 'send')
			assert.equal(result.command.token, undefined)
		})
	})
})

test('the fallback model is used for model availability, with the original audio and glossary', async () => {
	await withTemporaryPrefs(async () => {
		const { routes } = harness({ stored: 'test-key' })
		await callRoute(routes, 'prefs', { fallbackModel: 'gemini-3.5-flash-lite', context: 'Vazirmatn', punctuation: true })
		const requests = []
		await withFetch(async (url, init) => {
			requests.push({ url: String(url), body: init.body })
			return requests.length === 1 ? Response.json({}, { status: 404 }) : geminiAnswer('Vazirmatn !')
		}, async () => {
			const result = await (await callRoute(routes, 'transcribe', audioBody())).json()
			assert.equal(result.text, 'Vazirmatn!')
			assert.equal(result.model, 'gemini-3.5-flash-lite')
			assert.equal(result.fallbackFrom, 'gemini-3.5-transcribe')
			assert.equal(requests[0].body, requests[1].body)
			assert.match(requests[1].body, /Vazirmatn/u)
		})
	})
})

test('meeting summaries use the active DSH model with no tools or conversation history', async () => {
	const agent = { model: { current: () => ({ provider: 'deepseek', model: 'selected-model' }) } }
	const { routes } = harness({ services: {
		agents: { get: id => id === 'meeting-session' ? agent : undefined },
		llm: { async *stream(options) {
			assert.equal(options.provider, 'deepseek')
			assert.equal(options.model, 'selected-model')
			assert.deepEqual(options.tools, [])
			assert.equal(options.messages.length, 1)
			assert.match(options.system, /timestamps/u)
			assert.equal(JSON.parse(options.messages[0].content[0].text), '**[00:00–00:07]** We approved the design.')
			yield { type: 'text-delta', index: 0, text: '## Decisions\n' }
			yield { type: 'block-end', index: 0, block: { type: 'text', text: '## Decisions\n- Design approved (00:00).' } }
			yield { type: 'finish', reason: { kind: 'stop' } }
		} },
	} })
	const response = await callRoute(routes, 'meeting/summary', {
		sessionId: 'meeting-session', markdown: '**[00:00–00:07]** We approved the design.',
	})
	assert.equal(response.status, 200)
	assert.equal((await response.json()).summary, '## Decisions\n- Design approved (00:00).')
})

test('system audio leases reject stale capture identifiers', async () => {
	const { routes } = harness()
	assert.equal((await callRoute(routes, 'system/read', { id: 'missing' })).status, 409)
	assert.equal((await callRoute(routes, 'system/stop', { id: 'missing' })).status, 200)
})

test('live Gemini uses dedicated glossary fields and one manual end signal', async () => {
	const OriginalSocket = globalThis.WebSocket
	const frames = []
	class FakeSocket extends EventTarget {
		readyState = 1
		bufferedAmount = 0

		constructor() {
			super()
			queueMicrotask(() => this.dispatchEvent(new Event('open')))
		}

		message(content) {
			this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(content) }))
		}

		send(encoded) {
			const frame = JSON.parse(encoded)
			frames.push(frame)
			if (frame.setup) queueMicrotask(() => this.message({ setupComplete: {} }))
			if (frame.realtimeInput?.activityEnd) queueMicrotask(() => {
				this.message({ serverContent: { inputTranscription: { text: 'Vazirmatn !' }, turnComplete: true } })
			})
		}

		close() { this.readyState = 3 }
	}
	globalThis.WebSocket = FakeSocket
	try {
		const session = await new LiveSession({
			baseUrl: 'https://gemini.example', apiKey: 'secret', model: 'gemini-3.5-transcribe-live',
			language: 'fa', context: 'Vazirmatn، DeepSeek Harness', punctuation: true, manualSegments: true,
		}).open()
		session.push(pcmFromWave(wave(0.5)).pcm)
		assert.equal(await session.finish(700), 'Vazirmatn!')
		assert.deepEqual(frames[0].setup.inputAudioTranscription, {
			mode: 'VERBATIM', languageCodes: ['fa-IR'], customVocabulary: ['Vazirmatn', 'DeepSeek Harness'],
		})
		assert.deepEqual(frames[0].setup.generationConfig.responseModalities, ['TEXT'])
		assert.equal(frames.filter(frame => frame.realtimeInput?.activityEnd).length, 1)
		assert.equal(frames.some(frame => frame.realtimeInput?.audioStreamEnd), false)
	} finally { globalThis.WebSocket = OriginalSocket }
})

test('explain diff reads Git through DSH and passes the result as notes data', async () => {
	const agent = { model: { current: () => ({ provider: 'deepseek', model: 'selected-model' }) } }
	const { routes } = harness({
		stored: 'test-key',
		services: {
			agents: { get: () => agent },
			tools: { async execute({ calls }) {
				assert.equal(calls[0].name, 'bash')
				assert.equal(JSON.parse(calls[0].arguments).command, 'git diff --no-ext-diff --no-textconv HEAD --')
				return { results: [{ callId: calls[0].id, result: {
					isError: false, value: { exitCode: 0, stdout: { text: 'diff --git a/index.js b/index.js' } },
				} }] }
			} },
			llm: { async *stream(options) {
				assert.equal(options.messages[0].content[0].text, '"diff --git a/index.js b/index.js"')
				assert.deepEqual(options.tools, [])
				yield { type: 'text-delta', index: 0, text: 'The change affects index.js.' }
				yield { type: 'finish', reason: { kind: 'stop' } }
			} },
		},
	})
	await withFetch(async () => geminiAnswer('این دیف را توضیح بده.'), async () => {
		const sessionId = 'diff-workspace'
		const recorded = await callRoute(routes, 'transcribe', { ...audioBody(), mode: 'command', sessionId })
		const { command } = await recorded.json()
		assert.equal(command.action, 'diff')
		const response = await callRoute(routes, 'command', { token: command.token, sessionId, confirmed: true })
		assert.equal((await response.json()).output, 'The change affects index.js.')
	})
})

test('system-wide shortcuts require the explicit system preference', async () => {
	await withTemporaryPrefs(async () => {
		const { routes } = harness()
		assert.equal((await callRoute(routes, 'shortcut/listen', {})).status, 409)
		assert.equal((await callRoute(routes, 'prefs', { shortcutScope: 'background' })).status, 400)
		const settings = await (await callRoute(routes, 'prefs', { shortcutMode: 'hold', shortcutScope: 'system' })).json()
		assert.equal(settings.shortcutScope, 'system')
		assert.equal(settings.shortcutMode, 'hold')
	})
})

test('validates RIFF framing, declared byte rate and whole sample frames', () => {
	for (const change of [
		view => view.setUint32(4, view.byteLength, true),
		view => view.setUint32(28, 64000, true),
		view => view.setUint16(32, 4, true),
		view => view.setUint32(40, 100000, true),
		view => view.setUint16(20, 3, true),
	]) {
		const bytes = wave(0.1)
		change(new DataView(bytes.buffer))
		assert.equal(parseWave(bytes), null)
	}
	const truncated = wave(0.2).subarray(0, 100)
	assert.equal(parseWave(truncated), null)
})

test('canonical microphone WAV is streamed without copying the sample buffer', () => {
	const padded = new Uint8Array(32 + wave(0.1).length)
	padded.set(wave(0.1), 32)
	const output = pcmFromWave(padded.subarray(32))
	assert.equal(output.pcm.buffer, padded.buffer)
	assert.equal(output.pcm.byteOffset, 32 + 44)
	assert.equal(output.seconds, 0.1)
})

test('key routes enforce UTF-8 byte caps and preserve the existing key on invalid input', async () => {
	const { routes, state } = harness({ stored: 'original-key' })
	for (const invalid of [{}, { value: null }, { value: ' \t ' }]) {
		const response = await callRoute(routes, 'key', invalid)
		assert.equal(response.status, 400)
	}
	const multibyte = await callRoute(routes, 'key', { value: 'é'.repeat(5000) })
	assert.equal(multibyte.status, 413)
	assert.equal(state.key, 'original-key')
	assert.deepEqual(state.writes, [])
})

test('preserves unreadable preference data instead of replacing it on a settings write', async () => {
	await withTemporaryPrefs(async () => {
		const file = join(process.env.DSH_HOME, 'voice-gemini.json')
		await writeFile(file, '{invalid')
		const { routes } = harness()
		assert.equal((await callRoute(routes, 'status')).status, 200)
		const result = await callRoute(routes, 'prefs', { language: 'en' })
		assert.equal(result.status, 409)
		assert.equal(await readFile(file, 'utf8'), '{invalid')
	})
})

test('a Node host without WebSocket transparently accepts a batch recording', async () => {
	const original = globalThis.WebSocket
	globalThis.WebSocket = undefined
	try {
		const { routes } = harness({ stored: 'test-key', config: { model: 'gemini-3.5-transcribe-live' } })
		const status = await (await callRoute(routes, 'status')).json()
		assert.equal(status.live, true)
		assert.equal(status.realtimeAvailable, false)
		await withFetch(async url => {
			assert.match(String(url), /gemini-3\.5-transcribe:generateContent$/u)
			return geminiAnswer('Batch result')
		}, async () => {
			const result = await (await callRoute(routes, 'transcribe', audioBody())).json()
			assert.equal(result.text, 'Batch result')
		})
	} finally { globalThis.WebSocket = original }
})

test('truncated model output never produces a voice command', async () => {
	const { routes } = harness({ stored: 'test-key' })
	const partial = Response.json({
		candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: 'commit changes' }] } }],
	})
	await withFetch(async () => partial, async () => {
		const result = await callRoute(routes, 'transcribe', { ...audioBody(), mode: 'command', sessionId: 'test-session' })
		assert.equal(result.status, 422)
		assert.equal((await result.json()).code, 'incomplete')
	})
})

test('a realtime turn reopens the stream as soon as it says anything', async () => {
	const OriginalSocket = globalThis.WebSocket
	const frames = []
	let socket
	class TurnSocket extends EventTarget {
		readyState = 1
		bufferedAmount = 0

		constructor() {
			super()
			socket = this
			queueMicrotask(() => this.dispatchEvent(new Event('open')))
		}

		message(value) {
			const data = new TextEncoder().encode(JSON.stringify(value)).buffer
			this.dispatchEvent(new MessageEvent('message', { data }))
		}

		send(encoded) {
			const frame = JSON.parse(encoded)
			frames.push(frame)
			if (frame.setup) queueMicrotask(() => this.message({ setupComplete: {} }))
		}

		close() { this.readyState = 3 }
	}
	globalThis.WebSocket = TurnSocket
	try {
		const session = await new LiveSession({
			baseUrl: 'https://gemini.example', apiKey: 'secret', model: 'gemini-3.5-transcribe-live', manualSegments: true,
		}).open()
		const starts = () => frames.filter(frame => frame.realtimeInput?.activityStart).length
		const audio = () => frames.filter(frame => frame.realtimeInput?.audio).length
		const pcm = pcmFromWave(wave(0.5)).pcm
		session.push(pcm)
		session.endSegment()
		// Audio spoken while the model answers waits for that turn.
		session.push(pcm)
		assert.equal(starts(), 1)
		assert.equal(audio(), 1)
		// The first fragment of the answer reopens the stream, so a long
		// dictation never falls a whole turn behind.
		socket.message({ serverContent: { inputTranscription: { text: 'First phrase' } } })
		assert.equal(starts(), 2)
		assert.equal(audio(), 2)
		// The same phrase arriving again in cumulative form is not appended twice.
		socket.message({ serverContent: { inputTranscription: { text: 'First phrase and more' } } })
		assert.equal(session.text, 'First phrase and more')
		const finished = session.finish(3000)
		socket.message({ serverContent: { turnComplete: true } })
		assert.equal(await finished, 'First phrase and more')
		assert.equal(session.takeDelta(), 'First phrase and more')
	} finally { globalThis.WebSocket = OriginalSocket }
})

test('a silent turn releases the phrase that waited for it', async () => {
	const OriginalSocket = globalThis.WebSocket
	const frames = []
	let socket
	class QuietSocket extends EventTarget {
		readyState = 1
		bufferedAmount = 0

		constructor() {
			super()
			socket = this
			queueMicrotask(() => this.dispatchEvent(new Event('open')))
		}

		message(value) {
			this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(value) }))
		}

		send(encoded) {
			const frame = JSON.parse(encoded)
			frames.push(frame)
			if (frame.setup) queueMicrotask(() => this.message({ setupComplete: {} }))
		}

		close() { this.readyState = 3 }
	}
	globalThis.WebSocket = QuietSocket
	try {
		const session = await new LiveSession({
			baseUrl: 'https://gemini.example', apiKey: 'secret', model: 'gemini-3.5-transcribe-live', manualSegments: true,
		}).open()
		const starts = () => frames.filter(frame => frame.realtimeInput?.activityStart).length
		const pcm = pcmFromWave(wave(0.4)).pcm
		session.push(pcm)
		session.endSegment()
		session.push(pcm)
		assert.equal(starts(), 1)
		// A turn with nothing to say (noise, a cough) closes without text and
		// still releases the audio that arrived meanwhile.
		socket.message({ serverContent: { turnComplete: true } })
		assert.equal(starts(), 2)
		const finished = session.finish(3000)
		await new Promise(resolve => setImmediate(resolve))
		socket.message({ serverContent: { turnComplete: true } })
		assert.equal(await finished, '')
	} finally { globalThis.WebSocket = OriginalSocket }
})

test('a turn that never answers cannot wedge the stream', async () => {
	const OriginalSocket = globalThis.WebSocket
	const frames = []
	class MuteSocket extends EventTarget {
		readyState = 1
		bufferedAmount = 0

		constructor() {
			super()
			queueMicrotask(() => this.dispatchEvent(new Event('open')))
		}

		send(encoded) {
			const frame = JSON.parse(encoded)
			frames.push(frame)
			if (frame.setup) queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ setupComplete: {} }) })))
		}

		close() { this.readyState = 3 }
	}
	globalThis.WebSocket = MuteSocket
	try {
		const session = await new LiveSession({
			baseUrl: 'https://gemini.example', apiKey: 'secret', model: 'gemini-3.5-transcribe-live', manualSegments: true,
		}).open()
		const starts = () => frames.filter(frame => frame.realtimeInput?.activityStart).length
		const pcm = pcmFromWave(wave(0.4)).pcm
		session.push(pcm)
		session.endSegment()
		session.push(pcm)
		assert.equal(starts(), 1)
		await new Promise(resolve => setTimeout(resolve, 1100))
		assert.equal(starts(), 2, 'the stall guard reopens the stream')
		session.close()
	} finally { globalThis.WebSocket = OriginalSocket }
})

test('the Host serves the packaged AudioWorklet with a JavaScript content type', async () => {
	const { routes } = harness()
	const response = await callRoute(routes, 'capture-worklet.js')
	assert.equal(response.status, 200)
	assert.match(response.headers.get('content-type'), /text\/javascript/u)
	assert.match(await response.text(), /registerProcessor\('dvg-pcm-capture'/u)
})

test('transcript cleanup preserves line breaks and unmatched literal quotes', () => {
	assert.equal(cleanTranscript('می\nخواهد'), 'می\nخواهد')
	assert.equal(cleanTranscript('"A title ending in an apostrophe\''), '"A title ending in an apostrophe\'')
	assert.equal(cleanTranscript('«سلام»'), 'سلام')
})

test('redacts the configured key from upstream diagnostics', async () => {
	const stored = 'confidential-provider-key'
	const { routes } = harness({ stored })
	await withFetch(async () => Response.json({
		error: { message: 'Upstream rejected the supplied token ' + stored },
	}, { status: 400 }), async () => {
		const response = await callRoute(routes, 'transcribe', audioBody())
		assert.equal(response.status, 400)
		const body = await response.text()
		assert.match(body, /\[redacted\]/u)
		assert.ok(!body.includes(stored))
	})
})


test('the on-device catalogue covers every listed language exactly once', () => {
	const codes = TINYASR_MODELS.flatMap(model => model.plugins)
	assert.equal(codes.length, 19, 'the catalogue offers the same 19 spoken languages as the settings row')
	assert.equal(new Set(codes).size, codes.length, 'no language is offered by two models')
	for (const model of TINYASR_MODELS) {
		assert.match(model.sha256, /^[0-9a-f]{64}$/u, `${model.id}: a pinned SHA-256`)
		assert.ok(model.bytes > 30_000_000 && model.bytes < 40_000_000, `${model.id}: a 30–40 MB model`)
		assert.match(model.file, /\.tzf\.gz$/u)
	}
	for (const code of codes) {
		const hit = modelForLanguage(code)
		assert.ok(hit !== null, `${code} has a model`)
		assert.equal(hit.code, hit.model.map[code])
	}
	assert.equal(modelForLanguage('zh').code, 'zh-Hans', 'Chinese is asked for with the model\'s own code')
	assert.equal(modelForLanguage('xx'), null)
})

test('a local plan needs detection only when several languages are enabled', () => {
	const fixed = localPlan({ language: 'fa', enabled: ['fa'], downloaded: ['fa'] })
	assert.equal(fixed.kind, 'fixed')
	assert.equal(fixed.model, 'fa')
	assert.equal(fixed.code, 'fa')
	assert.equal(localPlan({ language: 'auto', enabled: [], downloaded: [] }).reason, 'no-model')
	assert.equal(localPlan({ language: 'fa', enabled: [], downloaded: [] }).reason, 'language-disabled')
	assert.equal(localPlan({ language: 'fa', enabled: ['en-ru-uk'], downloaded: ['en-ru-uk'] }).reason, 'language-disabled')
	assert.equal(localPlan({ language: 'fa', enabled: ['fa'], downloaded: [] }).reason, 'not-downloaded')

	const auto = localPlan({ language: 'auto', enabled: ['fa', 'en-ru-uk'], downloaded: ['fa', 'en-ru-uk'] })
	assert.equal(auto.kind, 'auto')
	assert.deepEqual(auto.candidates, ['fa', 'en', 'ru', 'uk'])
	assert.deepEqual(auto.byCode.en, { model: 'en-ru-uk', plugin: 'en' })
	assert.equal(planNeedsDetection(auto), true)

	const single = localPlan({ language: 'auto', enabled: ['fa'], downloaded: ['fa'] })
	assert.equal(single.kind, 'fixed', 'one possible language needs no detector')
	assert.equal(single.code, 'fa')
	assert.equal(planNeedsDetection(single), false)

	assert.deepEqual(sanitizeLocalModels(['fa', 'nope', 'fa', 7]), ['fa'])
	assert.deepEqual(sanitizeLocalModels('fa'), [])
})

test('words join with spaces except joined syllables and newlines', () => {
	assert.equal(joinWords([{ text: 'Hello,' }, { text: 'world' }]), 'Hello, world')
	assert.equal(joinWords([{ text: 'سلام' }, { text: 'دنیا' }]), 'سلام دنیا')
	assert.equal(joinWords([{ text: 'ស' }, { text: 'ូ', join: true }]), 'សូ')
	assert.equal(joinWords([{ text: 'one' }, { text: '\n' }, { text: 'two' }]), 'one\ntwo')
	assert.equal(joinWords([{ text: 'a' }, { text: 7 }, null, { text: 'b' }]), 'a b')
	assert.equal(joinWords([]), '')
})

test('PCM16 little-endian bytes become float samples', () => {
	const bytes = new Uint8Array(8)
	new DataView(bytes.buffer).setInt16(0, -32768, true)
	new DataView(bytes.buffer).setInt16(2, 16384, true)
	const pcm = floatFromPcm16(bytes)
	assert.equal(pcm.length, 4)
	assert.equal(pcm[0], -1)
	assert.equal(pcm[1], 0.5)
	assert.equal(pcm[2], 0)
})

test('local readiness needs the engine, the VAD, the detector and the model file', async () => {
	const dir = await mkdtemp(join(tmpdir(), 'dvg-local-ready-'))
	const touch = async (name, bytes) => {
		const file = join(dir, name)
		await writeFile(file, '')
		await truncate(file, bytes)
	}
	const fa = TINYASR_MODELS.find(model => model.id === 'fa')
	const en = TINYASR_MODELS.find(model => model.id === 'en-ru-uk')
	try {
		assert.equal((await localReadiness(dir, { language: 'fa', enabled: ['fa'] })).ready, false, 'an empty store is not ready')
		await touch(fa.file, fa.bytes)
		assert.equal((await localReadiness(dir, { language: 'fa', enabled: ['fa'] })).ready, false, 'the model alone is not enough')
		await touch(TINYASR_BASE.vad.file, TINYASR_BASE.vad.bytes)
		await touch(TINYASR_BASE.wasm[0].file, TINYASR_BASE.wasm[0].bytes)
		assert.equal((await localReadiness(dir, { language: 'fa', enabled: ['fa'] })).ready, true)
		await touch(en.file, en.bytes)
		assert.equal((await localReadiness(dir, { language: 'auto', enabled: ['fa', 'en-ru-uk'] })).ready, false,
			'automatic across two models needs the language-ID model')
		await touch(TINYASR_BASE.lid.file, TINYASR_BASE.lid.bytes)
		assert.equal((await localReadiness(dir, { language: 'auto', enabled: ['fa', 'en-ru-uk'] })).ready, true)
		// A file of the wrong size is not a usable model.
		await truncate(join(dir, fa.file), fa.bytes - 1)
		assert.equal((await localReadiness(dir, { language: 'fa', enabled: ['fa'] })).ready, false)
	} finally {
		await rm(dir, { recursive: true, force: true })
	}
})

test('the engine and the enabled on-device models are saved, validated and reported', async () => {
	await withTemporaryPrefs(async () => {
		const { routes } = harness()
		const badEngine = await callRoute(routes, 'prefs', { engine: 'cloud' })
		assert.equal(badEngine.status, 400)
		const badModel = await callRoute(routes, 'prefs', { localModels: ['not-a-model'] })
		assert.equal(badModel.status, 400)
		const notArray = await callRoute(routes, 'prefs', { localModels: 'fa' })
		assert.equal(notArray.status, 400)

		const saved = await (await callRoute(routes, 'prefs', { engine: 'local', localModels: ['fa', 'fa'] })).json()
		assert.equal(saved.engine, 'local')
		assert.deepEqual(saved.localModels, ['fa'])
		assert.equal(saved.live, true, 'the on-device engine streams without a Gemini WebSocket')
		assert.equal(saved.realtimeAvailable, true)
		const later = await (await callRoute(routes, 'status')).json()
		assert.equal(later.engine, 'local')
		assert.deepEqual(later.localModels, ['fa'])
		assert.equal(later.localReady, false, 'nothing is downloaded yet')
	})
})

test('the on-device status lists the catalogue and refuses unknown model ids', async () => {
	await withTemporaryPrefs(async () => {
		const { routes } = harness()
		const answer = await (await callRoute(routes, 'local/status')).json()
		assert.equal(answer.ok, true)
		assert.equal(answer.models.length, TINYASR_MODELS.length)
		assert.equal(answer.models.find(model => model.id === 'fa').downloaded, false)
		assert.equal(answer.models.find(model => model.id === 'fa').mb, 35.8)
		assert.equal(answer.engine, 'gemini')
		assert.match(answer.dir.replaceAll('\\', '/'), /voice-gemini\/models$/u)
		assert.equal(answer.licence, 'GPL-3.0-or-later')
		assert.equal(answer.baseReady, false)

		const download = await callRoute(routes, 'local/download', { model: 'nope' })
		assert.equal(download.status, 400)
		const remove = await callRoute(routes, 'local/remove', { model: 'nope' })
		assert.equal(remove.status, 400)
	})
})

test('the local engine asks for a downloaded language instead of a Gemini key', async () => {
	await withTemporaryPrefs(async () => {
		const { routes } = harness()
		await callRoute(routes, 'prefs', { engine: 'local', language: 'fa' })
		const status = await (await callRoute(routes, 'status')).json()
		assert.equal(status.configured, false, 'no Gemini key is involved')
		assert.equal(status.localReady, false)

		const start = await callRoute(routes, 'live/start', { streaming: true, model: 'gemini-3.5-transcribe-live' })
		assert.equal(start.status, 409)
		assert.equal((await start.json()).code, 'local-not-ready')

		const translated = await callRoute(routes, 'transcribe', {
			audioBase64: Buffer.from(wave(0.5)).toString('base64'), translate: true,
		})
		assert.equal(translated.status, 409)
		assert.equal((await translated.json()).code, 'local-no-translate')

		const batch = await callRoute(routes, 'transcribe', { audioBase64: Buffer.from(wave(0.5)).toString('base64') })
		assert.equal(batch.status, 409)
		assert.equal((await batch.json()).code, 'local-not-ready')
	})
})


test('a pinned spoken language falls back to Automatic when its local family is not enabled', async () => {
	await withTemporaryPrefs(async () => {
		const { routes } = harness()
		const local = await (await callRoute(routes, 'prefs', { engine: 'local', language: 'fa' })).json()
		assert.equal(local.engine, 'local')
		assert.equal(local.language, 'fa', 'an explicitly sent language is kept')

		const enabled = await (await callRoute(routes, 'prefs', { localModels: ['en-ru-uk'] })).json()
		assert.equal(enabled.language, 'auto', 'enabling a family that cannot speak Persian switches to Automatic')

		const pinned = await (await callRoute(routes, 'prefs', { language: 'fa' })).json()
		assert.equal(pinned.language, 'fa', 'pinning a language explicitly is always kept')

		const covered = await (await callRoute(routes, 'prefs', { language: 'fa', localModels: ['fa'] })).json()
		assert.equal(covered.language, 'fa', 'a pinned language with its family enabled stays pinned')

		const removed = await (await callRoute(routes, 'prefs', { localModels: [] })).json()
		assert.equal(removed.language, 'auto', 'removing the pinned family falls back to Automatic')

		// Switching to the on-device engine does not disturb a Gemini pin when the family is enabled…
		await callRoute(routes, 'prefs', { engine: 'gemini', language: 'fa', localModels: ['fa'] })
		const switched = await (await callRoute(routes, 'prefs', { engine: 'local' })).json()
		assert.equal(switched.language, 'fa')
		// …and the Gemini engine never touches the language.
		const gemini = await (await callRoute(routes, 'prefs', { engine: 'gemini', localModels: [] })).json()
		assert.equal(gemini.language, 'fa')
	})
})
