/**
 * On-device transcription: tinyasr in a worker thread.
 *
 * The Host owns the model store (under `<DSH_HOME>/voice-gemini/models`), the
 * downloads and the recognition worker. The page keeps talking to the same
 * `/live/*` and `/transcribe` routes it already uses for Gemini, so the
 * composer does not need a second streaming protocol: a local live session
 * implements the same small face as the Gemini one (`push`, `takeDelta`,
 * `finish`, `text`, `audioBytes`).
 *
 * Audio never leaves the machine in this mode. The engine and the language
 * models are fetched from the upstream tinyasr publication
 * (GPL-3.0-or-later) and verified against the pinned digests in
 * {@link module:local-catalog} before they are used.
 */
import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { once } from 'node:events'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import {
	TINYASR_BASE, TINYASR_ENGINE_URL, TINYASR_LICENCE, TINYASR_MODEL_URLS, TINYASR_MODELS, TINYASR_REPOSITORY,
	localPlan, planNeedsDetection, tinyasrModel,
} from './local-catalog.js'
import { VoiceError } from './voice-error.js'

/** Download size of the files every local language needs: engine, VAD and language ID. */
export const LOCAL_BASE_BYTES = TINYASR_BASE.wasm[0].bytes + TINYASR_BASE.vad.bytes + TINYASR_BASE.lid.bytes

/** Samples at or below this length are treated as silence by the language detector. */
const MIN_DETECT_SAMPLES = 16000

/**
 * Turn one PCM16 little-endian byte array into float32 samples in [-1, 1].
 * @param {Uint8Array} bytes - 16 kHz mono PCM16 audio.
 * @returns {Float32Array} samples.
 */
export function floatFromPcm16(bytes) {
	const samples = Math.floor(bytes.byteLength / 2)
	const pcm = new Float32Array(samples)
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
	for (let index = 0; index < samples; index++) pcm[index] = view.getInt16(index * 2, true) / 32768
	return pcm
}

/**
 * Join tinyasr word objects into text.
 *
 * The library returns words, not sentences: a space separates two words unless
 * the later one carries `join: true` (Khmer syllables and other scripts that
 * do not use spaces). A word whose text is a newline is a paragraph break.
 * @param {Array<{text: string, join?: boolean}>} words - words in spoken order.
 * @returns {string} the text they form.
 */
export function joinWords(words) {
	let text = ''
	for (const word of words) {
		if (word === null || typeof word !== 'object' || typeof word.text !== 'string') continue
		if (word.text === '\n' || word.text === '\n\n') {
			text += word.text
			continue
		}
		const spaced = text !== '' && !text.endsWith('\n') && word.join !== true
		text += (spaced ? ' ' : '') + word.text
	}
	return text
}

/** Whether a path holds a file of exactly this many bytes. */
async function sizeMatches(path, bytes) {
	try {
		return (await stat(path)).size === bytes
	} catch {
		return false
	}
}

/** `{ size, present }` for a file that must be exactly `bytes` long. */
async function filePresence(path, bytes) {
	try {
		const info = await stat(path)
		return { size: info.size, present: info.size === bytes }
	} catch {
		return { size: 0, present: false }
	}
}

/** Whether the VAD or the language-ID model is on disk. */
async function baseFilePresent(dir, info) {
	return sizeMatches(join(dir, info.file), info.bytes)
}

/** Whether a runnable wasm build is on disk (either the relaxed or the plain one). */
async function wasmPresent(dir) {
	for (const info of TINYASR_BASE.wasm) if (await sizeMatches(join(dir, info.file), info.bytes)) return true
	return false
}

/**
 * Stat-only answer to "can the engine run this plan with what is on disk?".
 * Used by `/status` (which must stay cheap) and by tests.
 * @param {string} dir - the model store.
 * @param {{ language: string, enabled: string[] }} options - spoken language and enabled model ids.
 * @returns {Promise<{ ready: boolean, plan: object }>} readiness and the plan it was computed for.
 */
export async function localReadiness(dir, { language, enabled = [] }) {
	const downloaded = []
	for (const model of TINYASR_MODELS) {
		if (enabled.includes(model.id) && await sizeMatches(join(dir, model.file), model.bytes)) downloaded.push(model.id)
	}
	const plan = localPlan({ language, enabled, downloaded })
	if (plan.kind === 'none') return { ready: false, plan }
	if (!(await wasmPresent(dir)) || !(await baseFilePresent(dir, TINYASR_BASE.vad))) return { ready: false, plan }
	if (planNeedsDetection(plan) && !(await baseFilePresent(dir, TINYASR_BASE.lid))) return { ready: false, plan }
	return { ready: true, plan }
}

/**
 * One actionable failure for a plan that cannot run yet.
 * @param {object} plan - plan returned by `localPlan`.
 * @param {string} language - the language that was asked for.
 * @returns {VoiceError} 409 `local-not-ready` with a sentence naming the next step.
 */
export function localNotReady(plan, language) {
	if (plan !== null && typeof plan === 'object' && plan.kind === 'none') {
		switch (plan.reason) {
			case 'no-model':
				return new VoiceError(409, 'local-not-ready', 'No on-device language is enabled. Enable and download one in Settings → General → Voice input.')
			case 'unsupported-language':
				return new VoiceError(409, 'local-not-ready', `On-device transcription does not offer ${language || plan.language}. Pick another language or Automatic.`)
			case 'language-disabled': {
				const label = tinyasrModel(plan.model)?.plugins.join(', ') || language || plan.language
				return new VoiceError(409, 'local-not-ready', `The on-device model for ${label} is not enabled. Enable and download it in Settings → General → Voice input.`)
			}
			case 'not-downloaded':
				return new VoiceError(409, 'local-not-ready', 'The on-device model is still downloading, or its download stopped. Check Settings → General → Voice input.')
			default:
				return new VoiceError(409, 'local-not-ready', 'On-device transcription is not set up. Choose a language in Settings → General → Voice input.')
		}
	}
	return new VoiceError(409, 'local-not-ready', 'The on-device engine is not ready yet. Try again in a moment.')
}

/** URLs of one model file: the Hugging Face mirror first, the pinned repository second. */
function modelUrls(file) {
	return TINYASR_MODEL_URLS.map(base => base + file)
}

/**
 * Create the Host's on-device manager for one model directory.
 * @param {object} options - `dir` (the model store) and optional `fetchImpl`.
 * @returns {object} the manager used by `lib/index.js`.
 */
export function createLocalAsr({ dir, fetchImpl } = {}) {
	if (typeof dir !== 'string' || dir === '') throw new TypeError('A model directory is required.')
	const fetchFrom = fetchImpl ?? ((url, init) => fetch(url, init))
	const state = {
		dir,
		worker: null,
		init: null,
		pending: new Map(),
		rpcId: 0,
		progress: new Map(),
		tasks: new Map(),
		verified: new Set(),
		wasmPath: null,
		loaded: new Map(),
		lidLoaded: false,
		abort: new AbortController(),
		disposed: false,
	}
	const pathOf = file => join(state.dir, file)

	/** Reject every in-flight worker request; the worker is about to go away. */
	const rejectPending = error => {
		for (const entry of state.pending.values()) entry.reject(error)
		state.pending.clear()
	}

	const onMessage = message => {
		const entry = state.pending.get(message?.id)
		if (entry === undefined) return
		state.pending.delete(message.id)
		if (message.ok === true) {
			entry.resolve(message)
			return
		}
		const code = typeof message.code === 'string' ? message.code : 'local-engine'
		entry.reject(new VoiceError(code === 'busy' ? 409 : 500, code, message.error || 'The on-device engine failed.'))
	}
	/** Forget what the (gone) worker had loaded; the next request starts a fresh one. */
	const resetWorker = () => {
		state.worker = null
		state.init = null
		state.loaded = new Map()
		state.lidLoaded = false
	}
	const onWorkerError = error => {
		resetWorker()
		rejectPending(new VoiceError(500, 'local-engine', error instanceof Error ? error.message : 'The on-device engine stopped.'))
	}
	const onWorkerExit = code => {
		if (state.worker === null) return
		resetWorker()
		rejectPending(new VoiceError(500, 'local-engine', `The on-device engine stopped (exit ${code}).`))
	}

	/** Send one request to the worker; replies are matched by id. */
	const rpc = (op, payload = {}, transfer = []) => new Promise((resolve, reject) => {
		if (state.disposed) {
			reject(new VoiceError(499, 'cancelled', 'The plugin was unloaded.'))
			return
		}
		const worker = state.worker
		if (worker === null) {
			reject(new VoiceError(500, 'local-engine', 'The on-device engine is not running.'))
			return
		}
		const id = ++state.rpcId
		state.pending.set(id, { resolve, reject })
		try {
			worker.postMessage({ id, op, ...payload }, transfer)
		} catch (error) {
			state.pending.delete(id)
			reject(error)
		}
	})

	/** Record a download's progress; deleting the entry means "done, on disk". */
	const progressOf = file => state.progress.get(file)
	const markProgress = (file, value) => {
		if (value === null) state.progress.delete(file)
		else state.progress.set(file, value)
	}

	/**
	 * Stream one file to `<dir>/<file>.part`, verify size and SHA-256, rename.
	 * URLs are tried in order; a failed or mismatched URL leaves no partial file.
	 */
	const download = (info, urls) => {
		const running = state.tasks.get(info.file)
		if (running !== undefined) return running
		const task = (async () => {
			const target = pathOf(info.file)
			const temp = `${target}.part`
			let failure = null
			await mkdir(state.dir, { recursive: true })
			for (const url of urls) {
				markProgress(info.file, { received: 0, total: info.bytes, error: null })
				try {
					const response = await fetchFrom(url, { signal: state.abort.signal, redirect: 'follow' })
					if (!response.ok || response.body === null) throw new Error(`HTTP ${response.status}`)
					const hash = createHash('sha256')
					let received = 0
					const out = createWriteStream(temp)
					try {
						for await (const chunk of response.body) {
							const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk)
							received += bytes.byteLength
							if (received > info.bytes) throw new Error('The file is larger than expected.')
							hash.update(bytes)
							if (!out.write(bytes)) await once(out, 'drain')
							markProgress(info.file, { received, total: info.bytes, error: null })
						}
						await new Promise((resolve, reject) => out.end(error => (error ? reject(error) : resolve())))
					} catch (error) {
						out.destroy()
						throw error
					}
					if (received !== info.bytes || hash.digest('hex') !== info.sha256) {
						throw new Error('The download failed verification.')
					}
					await rename(temp, target)
					markProgress(info.file, null)
					state.verified.add(info.file)
					return
				} catch (error) {
					failure = error
					await rm(temp, { force: true }).catch(() => undefined)
				}
			}
			const reason = failure instanceof Error ? failure.message : 'network error'
			markProgress(info.file, { received: 0, total: info.bytes, error: reason })
			throw new VoiceError(502, 'local-download', `Could not download ${info.file}: ${reason}`)
		})().finally(() => { state.tasks.delete(info.file) })
		state.tasks.set(info.file, task)
		return task
	}

	/** Make sure one catalog file is on disk and verified (hash checked once per process). */
	const ensureFile = async (info, urls) => {
		const target = pathOf(info.file)
		if (state.verified.has(info.file) && await sizeMatches(target, info.bytes)) return target
		if (await sizeMatches(target, info.bytes)) {
			const hash = createHash('sha256').update(await readFile(target)).digest('hex')
			if (hash === info.sha256) {
				state.verified.add(info.file)
				return target
			}
		}
		await download(info, urls)
		return target
	}

	/** Pick a wasm build this V8 can run: relaxed SIMD first, plain SIMD as the fallback. */
	const ensureWasm = async () => {
		if (state.wasmPath !== null) return state.wasmPath
		for (const info of TINYASR_BASE.wasm) {
			const target = await ensureFile(info, [TINYASR_ENGINE_URL + info.file])
			if (WebAssembly.validate(await readFile(target))) {
				state.wasmPath = target
				return target
			}
		}
		state.wasmPath = null
		throw new VoiceError(501, 'local-unavailable', 'This Host runtime cannot run the on-device engine (WebAssembly SIMD is required).')
	}

	const ensureLid = () => ensureFile(TINYASR_BASE.lid, modelUrls(TINYASR_BASE.lid.file))

	/** Start the worker (once) and make sure the engine and the VAD model are loaded. */
	const ensureEngine = () => {
		if (state.init !== null) return state.init
		if (state.disposed) return Promise.reject(new VoiceError(499, 'cancelled', 'The plugin was unloaded.'))
		state.init = (async () => {
			const wasmPath = await ensureWasm()
			const vadPath = await ensureFile(TINYASR_BASE.vad, modelUrls(TINYASR_BASE.vad.file))
			const worker = new Worker(new URL('./local-asr-worker.js', import.meta.url))
			worker.on('message', onMessage)
			worker.on('error', onWorkerError)
			worker.on('exit', onWorkerExit)
			state.worker = worker
			await rpc('init', { wasmPath, vadPath })
		})().catch(error => {
			state.init = null
			throw error
		})
		return state.init
	}

	/** Make one model loadable: engine, VAD, language-ID model and the model itself. */
	const ensure = async modelId => {
		const info = tinyasrModel(modelId)
		if (info === undefined) throw new VoiceError(400, 'bad-request', 'Unknown on-device language model.')
		if (state.disposed) throw new VoiceError(499, 'cancelled', 'The plugin was unloaded.')
		await ensureEngine()
		await Promise.all([
			ensureFile(info, modelUrls(info.file)),
			ensureLid(),
		])
		return { model: modelId }
	}

	/** Load a model into the worker (no-op when it is already loaded). */
	const loadModel = async modelId => {
		const already = state.loaded?.has(modelId) === true
		if (already) return
		const result = await rpc('load', { model: modelId, modelPath: pathOf(tinyasrModel(modelId).file) })
		if (result.langs !== undefined) (state.loaded ??= new Map()).set(modelId, result.langs)
	}

	/** Load the language-ID model into the worker (once). */
	const loadLid = async () => {
		if (state.lidLoaded === true) return
		await rpc('lid', { lidPath: pathOf(TINYASR_BASE.lid.file) })
		state.lidLoaded = true
	}

	/** Delete one model from disk (and from the worker when nothing is using it). */
	const remove = async modelId => {
		const info = tinyasrModel(modelId)
		if (info === undefined) throw new VoiceError(400, 'bad-request', 'Unknown on-device language model.')
		if (state.worker !== null && state.init !== null) {
			try {
				await rpc('unload', { model: modelId })
				state.loaded?.delete(modelId)
			} catch (error) {
				if (error?.code === 'busy') throw new VoiceError(409, 'busy', 'A recording is using this model. Stop it first.')
				/* a worker that is not running holds nothing */
			}
		}
		await rm(pathOf(info.file), { force: true })
		state.verified.delete(info.file)
		state.progress.delete(info.file)
		return { removed: modelId }
	}

	/** Presence, progress and error of one downloaded file. */
	const fileState = async (dir, info, relative = null) => {
		const path = relative === null ? pathOf(info.file) : join(dir, relative)
		const { size, present } = await filePresence(path, info.bytes)
		const progress = progressOf(info.file)
		return {
			present,
			bytes: info.bytes,
			size,
			downloading: progress !== undefined && progress.error === null,
			received: progress?.received ?? 0,
			total: progress?.total ?? info.bytes,
			error: progress?.error ?? null,
		}
	}

	/** Everything `/local/status` needs: per-model and base-file state. */
	const status = async ({ enabled = [] } = {}) => {
		const enabledSet = new Set(enabled)
		const models = []
		for (const model of TINYASR_MODELS) {
			const file = await fileState(state.dir, model)
			models.push({
				id: model.id,
				label: model.label,
				plugins: model.plugins.slice(),
				mb: model.mb,
				bytes: model.bytes,
				enabled: enabledSet.has(model.id),
				downloaded: file.present,
				downloading: file.downloading,
				received: file.received,
				total: file.total,
				error: file.error,
			})
		}
		const base = {
			vad: await fileState(state.dir, TINYASR_BASE.vad),
			lid: await fileState(state.dir, TINYASR_BASE.lid),
		}
		const wasmStates = await Promise.all(TINYASR_BASE.wasm.map(info => fileState(state.dir, info)))
		base.wasm = {
			present: wasmStates.some(entry => entry.present),
			downloading: wasmStates.some(entry => entry.downloading),
			error: wasmStates.find(entry => entry.error !== null)?.error ?? null,
			bytes: TINYASR_BASE.wasm[0].bytes,
		}
		return {
			dir: state.dir,
			licence: TINYASR_LICENCE,
			repository: TINYASR_REPOSITORY,
			baseBytes: LOCAL_BASE_BYTES,
			models,
			base,
			baseReady: base.wasm.present && base.vad.present && base.lid.present,
		}
	}

	/** Model ids among `enabled` whose file is on disk with the pinned size. */
	const downloaded = async enabled => {
		const found = []
		for (const model of TINYASR_MODELS) {
			if (enabled.includes(model.id) && await sizeMatches(pathOf(model.file), model.bytes)) found.push(model.id)
		}
		return found
	}

	/** Work out how a language runs locally and whether every file it needs is present. */
	const planFor = async ({ language, enabled = [] }) => {
		const onDisk = await downloaded(enabled)
		const plan = localPlan({ language, enabled, downloaded: onDisk })
		if (plan.kind === 'none') return { plan, ready: false, missing: 'plan' }
		const wasm = await wasmPresent(state.dir)
		const vad = await baseFilePresent(state.dir, TINYASR_BASE.vad)
		const lid = !planNeedsDetection(plan) || await baseFilePresent(state.dir, TINYASR_BASE.lid)
		return { plan, ready: wasm && vad && lid, missing: !wasm || !vad ? 'base' : (!lid ? 'lid' : null) }
	}

	/** Transcribe one complete recording (float32 16 kHz mono) with a resolved plan. */
	const transcribe = async ({ plan, pcm }) => {
		if (plan === null || typeof plan !== 'object' || plan.kind === 'none') throw localNotReady(plan)
		if (state.disposed) throw new VoiceError(499, 'cancelled', 'The plugin was unloaded.')
		await ensureEngine()
		let model = plan.model
		let code = plan.code
		if (plan.kind === 'auto') {
			await loadLid()
			const sample = pcm.length > 30 * 16000 ? pcm.subarray(0, 30 * 16000) : pcm
			const detection = await rpc('detect', { pcm: sample, candidates: plan.candidates.join(',') })
			if (typeof detection.code === 'string' && plan.byCode[detection.code] !== undefined) {
				model = plan.byCode[detection.code].model
				code = detection.code
			} else if (plan.candidates.length === 1) {
				code = plan.candidates[0]
				model = plan.byCode[code].model
			} else {
				throw new VoiceError(422, 'local-language', 'Could not tell which enabled language is spoken. Pick the language in Settings → General → Voice input.')
			}
		}
		await loadModel(model)
		const started = Date.now()
		const result = await rpc('transcribe', { model, lang: code, pcm }, [pcm.buffer])
		return {
			text: joinWords(result.words),
			model: `tinyasr:${model}`,
			elapsedMs: Date.now() - started,
			transport: 'local',
		}
	}

	/** Start a streaming local session for a resolved plan. */
	const startSession = plan => new LocalLiveSession(manager, plan)

	const dispose = () => {
		state.disposed = true
		try { state.abort.abort() } catch { /* already aborted */ }
		rejectPending(new VoiceError(499, 'cancelled', 'The plugin was unloaded.'))
		const worker = state.worker
		resetWorker()
		state.tasks.clear()
		if (worker !== null) {
			try { worker.terminate() } catch { /* already gone */ }
		}
	}

	const manager = {
		dir: state.dir,
		rpc, ensure, remove, status, downloaded, planFor, transcribe, startSession, dispose, ensureLid,
		/** Make sure a model's bytes are loaded in the worker. */
		load: async modelId => {
			await ensureEngine()
			await loadModel(modelId)
		},
		loadLidModel: async () => {
			await ensureEngine()
			await loadLid()
		},
	}
	return manager
}

/**
 * One streaming dictation recognised on the device.
 *
 * Mirrors the surface `lib/index.js` uses from a Gateways live session:
 * `push(bytes)`, `takeDelta()`, `text`, `finish()`, `fail()`, `close()`,
 * `audioBytes`, `lastActivity`, `createdAt`, `failure`, `finishing`, `model`.
 *
 * With a pinned language the worker session opens immediately. With the
 * language set to Automatic and several languages enabled, audio is buffered
 * until the language-ID model names one of them, then replayed into the new
 * session; when only one language is possible no detection is needed.
 */
export class LocalLiveSession {
	/**
	 * @param {object} manager - from {@link createLocalAsr}.
	 * @param {object} plan - from `localPlan`; `kind` is `fixed` or `auto`.
	 */
	constructor(manager, plan) {
		this.manager = manager
		this.plan = plan
		this.model = plan.kind === 'fixed' ? `tinyasr:${plan.model}` : 'tinyasr'
		this.translateText = null
		this.translationFailure = null
		this.sourceTranscript = ''
		this.transcript = ''
		this.pending = ''
		this.words = []
		this.audioBytes = 0
		this.lastActivity = Date.now()
		this.createdAt = this.lastActivity
		this.failure = null
		this.finishing = false
		this.finished = false
		this.manual = false
		this.maxAudioBytes = 0
		this.stage = plan.kind === 'auto' ? 'detect' : 'stream'
		this.sessionModel = plan.kind === 'fixed' ? plan.model : null
		this.sessionCode = plan.kind === 'fixed' ? plan.code : null
		this.session = null
		this.queue = []
		this.buffer = []
		this.bufferedSamples = 0
		this.nextAttempt = MIN_DETECT_SAMPLES + 16000
		this.attempts = 0
		this.running = false
		this.closed = false
		this.timeout = null
		this.finishPromise = null
		this.finishResolve = null
		this.finishReject = null
	}

	/** Transcript accumulated so far. */
	get text() {
		return this.transcript
	}

	/**
	 * Push PCM16 16 kHz mono audio. Returns nothing: text arrives through
	 * {@link takeDelta} on later requests, exactly like the Gemini session.
	 * @param {Uint8Array} bytes - raw little-endian PCM16.
	 */
	push(bytes) {
		if (this.failure !== null) throw this.failure
		if (this.closed || this.finishing) return
		this.lastActivity = Date.now()
		this.audioBytes += bytes.byteLength
		const pcm = floatFromPcm16(bytes)
		if (this.stage === 'detect') {
			this.buffer.push(pcm)
			this.bufferedSamples += pcm.length
		} else {
			this.queue.push(pcm)
		}
		this.kick()
	}

	/** No socket to push back on: the worker consumes audio as fast as it arrives. */
	buffered() {
		return 0
	}

	/** Take the text that has not been sent to the page yet. */
	takeDelta() {
		const delta = this.pending
		this.pending = ''
		return delta
	}

	/** Begin draining the queue (once). */
	kick() {
		if (this.running || this.finished || this.failure !== null) return
		this.running = true
		void this.drain().catch(error => this.fail(error)).finally(() => {
			this.running = false
			if (this.failure === null && !this.finished && (this.queue.length > 0 || this.finishing)) this.kick()
		})
	}

	/** The buffered samples the language detector may hear (its first 30 s). */
	detectionAudio() {
		const total = Math.min(this.bufferedSamples, 30 * 16000)
		const out = new Float32Array(total)
		let offset = 0
		for (const chunk of this.buffer) {
			const take = Math.min(chunk.length, total - offset)
			out.set(chunk.subarray(0, take), offset)
			offset += take
			if (offset >= total) break
		}
		return out
	}

	/** Ask the language-ID model which candidate is spoken; on a hit start streaming. */
	async tryDetect() {
		const pcm = this.detectionAudio()
		if (pcm.length < MIN_DETECT_SAMPLES) return false
		await this.manager.loadLidModel()
		const result = await this.manager.rpc('detect', { pcm, candidates: this.plan.candidates.join(',') })
		if (typeof result.code === 'string' && this.plan.byCode[result.code] !== undefined) {
			this.sessionModel = this.plan.byCode[result.code].model
			this.sessionCode = result.code
			this.model = `tinyasr:${this.sessionModel}`
			for (const chunk of this.buffer) this.queue.push(chunk)
			this.buffer = []
			this.bufferedSamples = 0
			this.stage = 'stream'
			return true
		}
		return false
	}

	/** Everything the worker loop does: detect, open, push, finish. */
	async drain() {
		while (this.failure === null && !this.finished && !this.closed) {
			if (this.stage === 'detect') {
				if (!this.finishing) {
					if (this.bufferedSamples < this.nextAttempt) return
					if (await this.tryDetect()) continue
					this.attempts += 1
					this.nextAttempt = Math.min(this.bufferedSamples + 16000, 30 * 16000)
					if (this.bufferedSamples >= 30 * 16000) return
					continue
				}
				// The recording ended before a language was found.
				if (this.bufferedSamples === 0) { this.finishEmpty(); return }
				if (await this.tryDetect()) continue
				if (this.plan.candidates.length === 1) {
					this.sessionCode = this.plan.candidates[0]
					this.sessionModel = this.plan.byCode[this.sessionCode].model
					for (const chunk of this.buffer) this.queue.push(chunk)
					this.buffer = []
					this.bufferedSamples = 0
					this.stage = 'stream'
					continue
				}
				if (this.bufferedSamples < MIN_DETECT_SAMPLES) { this.finishEmpty(); return }
				throw new VoiceError(422, 'local-language', 'Could not tell which enabled language is spoken. Pick the language in Settings → General → Voice input.')
			}
			if (this.session === null) {
				await this.manager.load(this.sessionModel)
				const opened = await this.manager.rpc('session', { model: this.sessionModel, lang: this.sessionCode })
				if (this.failure !== null || this.closed) {
					void this.manager.rpc('free', { session: opened.session }).catch(() => undefined)
					return
				}
				this.session = opened.session
				this.model = `tinyasr:${this.sessionModel}`
				continue
			}
			if (this.queue.length > 0) {
				const chunk = this.queue.shift()
				const result = await this.manager.rpc('push', { session: this.session, pcm: chunk }, [chunk.buffer])
				this.applyEvents(result.events)
				continue
			}
			if (this.finishing) {
				const result = await this.manager.rpc('finish', { session: this.session })
				this.session = null
				this.applyEvents(result.events)
				this.finished = true
				this.completeFinish()
			}
			return
		}
	}

	/** Append committed words and turn them into the running transcript. */
	applyEvents(events) {
		if (!Array.isArray(events)) return
		for (const event of events) {
			if (event === null || typeof event !== 'object') continue
			if (event.type !== 'commit' || !Array.isArray(event.words) || event.words.length === 0) continue
			this.words.push(...event.words)
			const text = joinWords(this.words)
			if (text !== this.transcript) {
				this.pending += text.slice(this.transcript.length)
				this.transcript = text
			}
			this.lastActivity = Date.now()
		}
	}

	/** End the recording and resolve with the final transcript. */
	finish(timeoutMs = 12_000) {
		if (this.finishing) return this.finishPromise
		this.finishing = true
		this.finishPromise = new Promise((resolve, reject) => {
			this.finishResolve = resolve
			this.finishReject = reject
		})
		// A finished session nobody awaits must not surface as an unhandled rejection.
		this.finishPromise.catch(() => undefined)
		this.timeout = setTimeout(() => {
			this.fail(new VoiceError(504, 'timeout', 'The on-device transcription did not finish.'))
		}, timeoutMs)
		this.timeout.unref?.()
		this.kick()
		return this.finishPromise
	}

	/** There is nothing to transcribe: complete with an empty text. */
	finishEmpty() {
		this.finished = true
		this.completeFinish()
	}

	/** Resolve the finish waiter with the transcript collected so far. */
	completeFinish() {
		if (this.timeout !== null) {
			clearTimeout(this.timeout)
			this.timeout = null
		}
		this.finishResolve?.(this.transcript)
	}

	/** End the session in failure. */
	fail(error) {
		if (this.failure === null) this.failure = error
		this.closed = true
		if (this.timeout !== null) {
			clearTimeout(this.timeout)
			this.timeout = null
		}
		const session = this.session
		this.session = null
		if (session !== null) void this.manager.rpc('free', { session }).catch(() => undefined)
		this.finishReject?.(this.failure)
	}

	/** Release worker resources without waiting for the transcript. */
	close() {
		if (!this.closed) this.closed = true
		const session = this.session
		this.session = null
		if (session !== null) void this.manager.rpc('free', { session }).catch(() => undefined)
	}
}

