/**
 * tinyasr worker — runs the WebAssembly recogniser off the Host event loop.
 *
 * One long-lived worker_threads Worker loads the engine once and serves small
 * request/response messages from {@link module:local-asr}. The engine is the
 * upstream `web/tinyasr*-wasm` build: its imports are `env.now` (seconds) and
 * its exports are the C API declared in include/tinyasr.h; audio in and out is
 * mono 16 kHz float32, words come back as JSON events.
 *
 * The worker never touches the network or the preference file: it reads the
 * model files the manager already downloaded and verified, and it holds at
 * most one loaded copy of each model.
 */
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { parentPort } from 'node:worker_threads'
import { performance } from 'node:perf_hooks'

/** @type {Record<string, any> | null} wasm exports */
let ex = null
/** uncompressed silero_vad.onnx, needed for every model load and for tinylid */
let vad = null
/** model id → native handle */
const models = new Map()
/** session id → native handle */
const sessions = new Map()
let nextSession = 1
let lid = null

const decoder = new TextDecoder()
const encoder = new TextEncoder()
const u8 = () => new Uint8Array(ex.memory.buffer)

/** Copy bytes into wasm memory. */
function put(bytes) {
	const p = ex.tinyasr_alloc(bytes.byteLength)
	u8().set(bytes, p)
	return { p, n: bytes.byteLength }
}

/** Read a NUL-terminated UTF-8 string from wasm memory, or null for a null pointer. */
function readString(p) {
	if (!p) return null
	const memory = u8()
	let end = p
	while (memory[end] !== 0) end++
	return decoder.decode(memory.subarray(p, end))
}

/** Read and release the error buffer. */
function takeError(p, length) {
	const text = readString(p) ?? ''
	ex.tinyasr_dealloc(p, length)
	return text
}

/** NUL-terminated string in wasm memory. */
function cstr(text) {
	return put(encoder.encode(`${text}\0`))
}

/** Run fn(pointer, length) with a float32 copy of pcm in wasm memory. */
function withPcm(pcm, fn) {
	const p = ex.tinyasr_alloc(pcm.length * 4)
	new Float32Array(ex.memory.buffer, p, pcm.length).set(pcm)
	try {
		return fn(p, pcm.length)
	} finally {
		ex.tinyasr_dealloc(p, pcm.length * 4)
	}
}

/** Parse one JSON string returned by the library; missing/empty is an empty list. */
function parseEvents(pointer) {
	const text = readString(pointer)
	if (text === null || text === '') return []
	try {
		const value = JSON.parse(text)
		return Array.isArray(value) ? value : [value]
	} catch {
		return []
	}
}

function deinit() {
	for (const handle of sessions.values()) ex.tinyasr_session_free(handle)
	sessions.clear()
	for (const handle of models.values()) ex.tinyasr_free(handle)
	models.clear()
	if (lid !== null) {
		ex.tinylid_free(lid)
		lid = null
	}
	ex = null
	vad = null
}

/** Read a gzip-compressed model file and return its uncompressed bytes. */
function readGz(path) {
	const raw = readFileSync(path)
	return raw.length > 2 && raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw
}

const operations = {
	/** Load the wasm engine and the VAD model into the worker. */
	init({ wasmPath, vadPath }) {
		const binary = readFileSync(wasmPath)
		if (!WebAssembly.validate(binary)) throw new Error('This Host runtime cannot run the wasm engine (SIMD is required).')
		const instance = new WebAssembly.Instance(new WebAssembly.Module(binary), {
			env: { now: () => performance.now() / 1000 },
		})
		ex = instance.exports
		vad = readGz(vadPath)
		return { version: ex.tinyasr_version(), wasmBytes: binary.byteLength }
	},

	/** Decompress and load one language model. Returns its tinyasr language codes. */
	load({ model, modelPath }) {
		if (models.has(model)) return languagesOf(model)
		const asr = readGz(modelPath)
		const a = put(asr)
		const v = put(vad)
		const err = ex.tinyasr_alloc(256)
		let handle
		try {
			handle = ex.tinyasr_load(a.p, a.n, v.p, v.n, err, 256)
			const reason = takeError(err, 256)
			if (!handle) throw new Error(reason || `Could not load ${model}.`)
		} finally {
			ex.tinyasr_dealloc(a.p, a.n)
			ex.tinyasr_dealloc(v.p, v.n)
		}
		models.set(model, handle)
		return languagesOf(model)
	},

	unload({ model }) {
		for (const session of sessions.values()) {
			if (session.model === model) throw Object.assign(new Error('The model is in use by a recording.'), { code: 'busy' })
		}
		const handle = models.get(model)
		if (handle !== undefined) {
			ex.tinyasr_free(handle)
			models.delete(model)
		}
		return {}
	},

	/** Load the spoken-language identifier and let it hear only speech (Silero VAD). */
	lid({ lidPath }) {
		const bytes = readGz(lidPath)
		const b = put(bytes)
		let handle
		try {
			handle = ex.tinylid_load(b.p, b.n)
		} finally {
			ex.tinyasr_dealloc(b.p, b.n)
		}
		if (!handle) throw new Error('Could not load the language identification model.')
		const v = put(vad)
		let set
		try {
			set = ex.tinylid_set_vad(handle, v.p, v.n)
		} finally {
			ex.tinyasr_dealloc(v.p, v.n)
		}
		if (set !== 0) {
			ex.tinylid_free(handle)
			throw new Error('Could not attach the voice activity detector to the language identifier.')
		}
		if (lid !== null) ex.tinylid_free(lid)
		lid = handle
		return { languages: ex.tinylid_num_languages(handle) }
	},

	/** Detect which of the candidate languages is spoken; returns null when none is. */
	detect({ pcm, candidates }) {
		if (lid === null) throw Object.assign(new Error('The language identification model is not loaded.'), { code: 'no-lid' })
		const max = 30 * 16000
		const audio = pcm.length > max ? pcm.subarray(0, max) : pcm
		const langs = cstr(candidates)
		const out = ex.tinyasr_alloc(32)
		const prob = ex.tinyasr_alloc(4)
		try {
			return withPcm(audio, (pointer, count) => {
				const status = ex.tinylid_detect(lid, pointer, count, langs.p, out, 32, prob)
				const code = status === 1 ? readString(out) : null
				const p = new Float32Array(ex.memory.buffer, prob, 1)[0]
				return { code, p, status }
			})
		} finally {
			ex.tinyasr_dealloc(langs.p, langs.n)
			ex.tinyasr_dealloc(out, 32)
			ex.tinyasr_dealloc(prob, 4)
		}
	},

	/** Start a streaming recognition session for one model and exactly one language. */
	session({ model, lang }) {
		const handle = models.get(model)
		if (handle === undefined) throw new Error(`The model ${model} is not loaded.`)
		const l = cstr(lang)
		const err = ex.tinyasr_alloc(512)
		let session = 0
		let reason = ''
		try {
			session = ex.tinyasr_session_new(handle, l.p, ex.tinyasr_clock(), 1, 0, err, 512)
			reason = takeError(err, 512)
		} finally {
			ex.tinyasr_dealloc(l.p, l.n)
		}
		if (!session) throw new Error(reason || 'Could not start local recognition.')
		const id = nextSession++
		sessions.set(id, { handle: session, model })
		return { session: id }
	},

	/** Push 16 kHz mono float32 audio; returns the JSON events the library emitted. */
	push({ session, pcm }) {
		const entry = sessions.get(session)
		if (entry === undefined) throw new Error('The local recognition session is closed.')
		const pointer = withPcm(pcm, (p, n) => ex.tinyasr_session_push(entry.handle, p, n))
		return { events: parseEvents(pointer) }
	},

	/** Finish a streaming session, emit its last events and release the native object. */
	finish({ session }) {
		const entry = sessions.get(session)
		if (entry === undefined) return { events: [] }
		sessions.delete(session)
		try {
			const pointer = ex.tinyasr_session_finish(entry.handle)
			return { events: parseEvents(pointer) }
		} finally {
			ex.tinyasr_session_free(entry.handle)
		}
	},

	/** Drop a streaming session without waiting for its last words. */
	free({ session }) {
		const entry = sessions.get(session)
		if (entry !== undefined) {
			sessions.delete(session)
			ex.tinyasr_session_free(entry.handle)
		}
		return {}
	},

	/** Transcribe a complete recording with the file pass (full-context beam search). */
	transcribe({ model, lang, pcm }) {
		const handle = models.get(model)
		if (handle === undefined) throw new Error(`The model ${model} is not loaded.`)
		const l = cstr(lang)
		const err = ex.tinyasr_alloc(512)
		let file = 0
		let reason = ''
		try {
			file = ex.tinyasr_file_new(handle, l.p, 1, err, 512)
			reason = takeError(err, 512)
		} finally {
			ex.tinyasr_dealloc(l.p, l.n)
		}
		if (!file) throw new Error(reason || 'Could not start local recognition.')
		const words = []
		const drain = () => {
			for (let pointer; (pointer = ex.tinyasr_file_next(file));) words.push(...parseEvents(pointer))
		}
		try {
			for (let offset = 0; offset < pcm.length; offset += 80000) {
				const chunk = pcm.subarray(offset, Math.min(offset + 80000, pcm.length))
				withPcm(chunk, (p, n) => ex.tinyasr_file_push(file, p, n))
				drain()
			}
			ex.tinyasr_file_finish(file)
			drain()
			return { words, lang: readString(ex.tinyasr_file_lang(file)) }
		} finally {
			ex.tinyasr_file_free(file)
		}
	},

	shutdown() {
		deinit()
		return {}
	},
}

/** tinyasr language codes of one loaded model. */
function languagesOf(model) {
	const handle = models.get(model)
	const count = ex.tinyasr_lang_count(handle)
	const codes = []
	for (let index = 0; index < count; index++) codes.push(readString(ex.tinyasr_lang(handle, index)))
	return { langs: codes, chunkMs: ex.tinyasr_chunk_ms(handle) }
}

parentPort.on('message', message => {
	const id = message?.id
	const op = message?.op
	try {
		const operation = operations[op]
		if (typeof operation !== 'function') throw new Error(`Unknown local engine operation: ${String(op)}`)
		const result = operation(message)
		parentPort.postMessage({ id, ok: true, ...result })
	} catch (error) {
		parentPort.postMessage({
			id, ok: false,
			code: typeof error?.code === 'string' ? error.code : 'local-engine',
			error: error instanceof Error ? error.message : String(error),
		})
	}
})
