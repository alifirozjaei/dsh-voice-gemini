import { setImmediate as yieldToLoop } from 'node:timers/promises'
import { LIVE_TRANSCRIPTION_MODEL, liveTranscriptionConfig } from './voice-modes.js'
import { VoiceError, cancellation } from './voice-error.js'
import { cleanTranscript } from './transcript.js'

/**
 * Merge one transcription fragment into the transcript seen so far.
 *
 * Depending on the model, a fragment is either the new text only or the whole
 * utterance again; both shapes arrive from the same socket, so the merge has to
 * recognise a superset and a repetition before appending.
 * @param {string} current - transcript so far.
 * @param {string} fragment - new fragment.
 * @returns {string} merged transcript.
 */
export function mergeTranscript(current, fragment, separator = '') {
	if (fragment === '') return current
	if (current === '') return fragment
	if (fragment.startsWith(current)) return fragment
	if (current.endsWith(fragment)) return current
	return current + separator + fragment
}

/**
 * WebSocket endpoint of the real-time protocol for one API key.
 *
 * The key travels as a query parameter because the platform WebSocket client
 * cannot set headers. That is the documented shape of this endpoint and the
 * connection is TLS-only; the key is never put in a log by this plugin.
 * @param {string} baseUrl - API origin.
 * @param {string} apiKey - Google AI Studio key.
 * @returns {string} wss URL.
 */
function liveSocketUrl(baseUrl, apiKey) {
	const url = new URL(baseUrl)
	url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:'
	url.pathname = '/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent'
	url.search = ''
	url.searchParams.set('key', apiKey)
	return url.toString()
}

function deferred() {
	let resolve, reject
	const promise = new Promise((ok, fail) => { resolve = ok; reject = fail })
	return { promise, resolve, reject }
}

/** Silence that ends a spoken segment, in milliseconds of continuous quiet. */
const SEGMENT_SILENCE_MS = 260

/** Hard cap on one segment, so unbroken speech still yields text while speaking. */
const SEGMENT_MAX_MS = 5000

/** Below this RMS a chunk counts as silence; speech sits far above it. */
const SILENCE_RMS = 0.012

/**
 * Longest a closed segment waits for an answer before the next one opens.
 *
 * A turn that already produced text reopens immediately; this guard only
 * covers a turn that produced nothing observable (room noise, a cough, a
 * dropped answer), so a dictation can never stall behind an empty turn.
 */
const TURN_STALL_MS = 900

const FINISH_TIMEOUT_MS = 10_000

/** One decoder for every frame: the socket hands each message over untouched. */
const FRAME_DECODER = new TextDecoder()

/** Root-mean-square level of one PCM16 chunk. */
function rmsOf(pcm) {
	const count = Math.floor(pcm.byteLength / 2)
	if (count === 0) return 0
	let sum = 0
	for (let index = 0; index < count; index++) {
		const sample = ((pcm[index * 2] | (pcm[index * 2 + 1] << 8)) << 16) >> 16
		const value = sample / 32768
		sum += value * value
	}
	return Math.sqrt(sum / count)
}

/** One in-flight real-time session, held open while the page streams audio. */
export class LiveSession {
	/**
	 * @param {object} options - model, key, prompt and API origin.
	 */
	constructor(options) {
		this.baseUrl = options.baseUrl
		this.model = options.model
		this.apiKey = options.apiKey
		this.prompt = options.prompt ?? ''
		this.translateText = typeof options.translateText === 'function' ? options.translateText : null
		this.transcription = liveTranscriptionConfig(options.language, options.context)
		this.punctuation = options.punctuation === true
		this.transcript = ''
		this.pending = ''
		this.sourceTranscript = ''
		this.sourcePending = ''
		this.translationChain = Promise.resolve()
		this.translationFailure = null
		this.audioBytes = 0
		this.lastActivity = Date.now()
		this.createdAt = this.lastActivity
		this.socket = null
		this.failure = null
		this.finishing = false
		// Manual segmentation: the session owns turn boundaries so a person who
		// never pauses still receives text while speaking.
		this.manual = options.manualSegments === true
		this.segmentOpen = false
		this.waitingForTurn = false
		this.stallTimer = null
		this.silenceMs = 0
		this.openMs = 0
		this.buffer = []
		this.settleTimer = null
		this.ready = deferred()
		this.done = deferred()
		// A rejection nobody awaited yet must not crash the Host.
		this.ready.promise.catch(() => undefined)
		this.done.promise.catch(() => undefined)
	}

	/** Transcript accumulated so far. */
	get text() {
		return this.transcript
	}

	/** Wait for phrase translations already started by completed realtime turns. */
	async waitForTranslations() {
		await this.translationChain
		if (this.translationFailure !== null) throw this.translationFailure
	}

	/**
	 * Open the socket and wait for `setupComplete`.
	 * @returns {Promise<this>} this session, ready for audio.
	 */
	async open() {
		const WebSocketClient = globalThis.WebSocket
		if (typeof WebSocketClient !== 'function') {
			throw new VoiceError(501, 'no-websocket', 'This Host has no WebSocket client, so the real-time model cannot be reached.')
		}
		const socket = new WebSocketClient(liveSocketUrl(this.baseUrl, this.apiKey))
		socket.binaryType = 'arraybuffer'
		this.socket = socket
		socket.addEventListener('open', () => {
			const setup = { model: `models/${this.model}` }
			if (this.model === LIVE_TRANSCRIPTION_MODEL) {
				setup.generationConfig = { responseModalities: ['TEXT'] }
				setup.inputAudioTranscription = this.transcription
			} else if (this.prompt !== '') setup.systemInstruction = { parts: [{ text: this.prompt }] }
			if (this.manual) {
				// The plugin cuts turns itself: the model's detector only ends a turn
				// on silence, so a person who never pauses would see text only after
				// they stop.
				setup.realtimeInputConfig = { automaticActivityDetection: { disabled: true } }
			} else {
				// Replies come back per spoken turn instead of at the end of the
				// recording: a shorter silence threshold ends a turn sooner, so the
				// draft receives text during a pause rather than after the stop.
				setup.realtimeInputConfig = { automaticActivityDetection: { silenceDurationMs: 500, prefixPaddingMs: 200 } }
			}
			this.send({ setup })
		})
		socket.addEventListener('message', event => { if (this.socket === socket) this.onMessage(event.data) })
		socket.addEventListener('error', () => { this.fail(new VoiceError(502, 'network', 'The real-time connection failed.')) })
		socket.addEventListener('close', event => {
			if (this.failure === null && this.socket === socket) {
				const code = event !== null && typeof event === 'object' && Number.isInteger(event.code) ? event.code : 0
				this.fail(new VoiceError(502, 'network', `The real-time model closed the connection (${code}).`))
			}
		})
		const timeout = setTimeout(() => { this.fail(new VoiceError(504, 'timeout', 'The real-time model did not become ready.')) }, 20000)
		try {
			await this.ready.promise
		} finally {
			clearTimeout(timeout)
		}
		if (this.failure !== null) throw this.failure
		return this
	}

	/** Read one socket frame and keep the transcript current. */
	onMessage(data) {
		let parsed
		try {
			const raw = typeof data === 'string' ? data : FRAME_DECODER.decode(data)
			parsed = JSON.parse(raw)
			if (!parsed || typeof parsed !== 'object') return
		} catch { return }
		if (parsed.error !== undefined) {
			this.fail(new VoiceError(400, 'request', 'Gemini rejected the realtime session. Check the selected model and key.'))
			return
		}
		if (parsed.setupComplete !== undefined) {
			this.ready.resolve()
			return
		}
		const content = parsed.serverContent ?? {}
		const fragment = this.translateText
			? content.inputTranscription?.text
			: content.inputTranscription?.text ?? content.outputTranscription?.text
		const speech = cleanTranscript(fragment, { punctuation: this.punctuation })
		if (speech !== '') {
			const current = this.translateText ? this.sourceTranscript : this.transcript
			// A fragment is either the newest text or the whole utterance again;
			// merging both shapes means a repeated (cumulative) frame is never
			// appended twice, whichever model produced it.
			const merged = mergeTranscript(current, speech, ' ')
			if (merged !== current) {
				const delta = merged.slice(current.length)
				if (this.translateText) {
					this.sourcePending += delta
					this.sourceTranscript = merged
				} else {
					this.pending += delta
					this.transcript = merged
				}
			}
		}
		if (this.translateText && content.turnComplete === true && this.sourcePending.trim() !== '') {
			const source = this.sourcePending.trim()
			this.sourcePending = ''
			this.translationChain = this.translationChain.then(async () => {
				if (this.translationFailure !== null) return
				const translated = cleanTranscript(await this.translateText(source), { translated: true, punctuation: this.punctuation })
				if (translated === '') return
				const current = this.transcript
				const merged = mergeTranscript(current, translated, ' ')
				this.pending += merged.slice(current.length)
				this.transcript = merged
			}).catch(error => { this.translationFailure = error })
		}
		if (speech === '' && content.turnComplete !== true) return
		this.lastActivity = Date.now()
		if (this.manual) {
			// The moment a turn says anything, the recording carries on: the next
			// phrase is never held behind a closing frame. That reopening is what
			// keeps a long dictation a phrase behind instead of a turn behind.
			if (this.waitingForTurn) this.releaseTurn()
		} else if (this.finishing) {
			this.settle(400)
		}
	}

	/**
	 * Send one PCM16/16 kHz chunk.
	 * @param {Uint8Array} pcm - raw little-endian samples.
	 */
	push(pcm) {
		if (this.failure !== null) throw this.failure
		const socket = this.socket
		if (socket === null || socket.readyState !== 1) return
		this.lastActivity = Date.now()
		this.audioBytes += pcm.byteLength
		if (!this.manual) {
			this.sendAudio(pcm)
			return
		}
		if (this.waitingForTurn) {
			this.buffer.push(pcm.slice())
			return
		}
		if (!this.segmentOpen) this.startSegment()
		this.sendSegmentAudio(pcm)
	}

	/** Send the audio that waited for the previous turn, then restart the stream. */
	drainSegment() {
		if (this.buffer.length > 0) {
			this.startSegment()
			const pending = this.buffer
			this.buffer = []
			for (const chunk of pending) {
				if (this.segmentOpen && this.failure === null) this.sendSegmentAudio(chunk)
				else if (this.failure === null) this.buffer.push(chunk)
			}
		}
		if (!this.finishing) return
		if (this.segmentOpen) this.endSegment()
		else if (!this.waitingForTurn) this.done.resolve()
	}

	sendSegmentAudio(pcm) {
		this.sendAudio(pcm)
		const milliseconds = pcm.byteLength / 32
		this.openMs += milliseconds
		this.silenceMs = rmsOf(pcm) < SILENCE_RMS ? this.silenceMs + milliseconds : 0
		if (!this.finishing && (this.silenceMs >= SEGMENT_SILENCE_MS || this.openMs >= SEGMENT_MAX_MS)) this.endSegment()
	}

	send(message) {
		if (this.socket?.readyState !== 1) return
		try {
			this.socket.send(JSON.stringify(message))
		} catch {
			this.fail(new VoiceError(502, 'network', 'Could not write to the realtime connection.'))
		}
	}

	sendAudio(pcm) {
		this.send({ realtimeInput: {
			audio: { mimeType: 'audio/pcm;rate=16000', data: Buffer.from(pcm.buffer, pcm.byteOffset, pcm.length).toString('base64') },
		} })
	}

	/**
	 * Close the spoken segment so the model answers it now.
	 *
	 * The audio that arrives while the model is answering is buffered and sent
	 * as soon as this turn answers — which is either the first text frame, the
	 * closing frame, or the stall guard below, whichever comes first.
	 */
	endSegment() {
		if (!this.segmentOpen) return
		this.segmentOpen = false
		this.waitingForTurn = true
		this.silenceMs = 0
		this.openMs = 0
		this.send({ realtimeInput: { activityEnd: {} } })
		if (this.stallTimer !== null) clearTimeout(this.stallTimer)
		this.stallTimer = setTimeout(() => {
			this.stallTimer = null
			this.releaseTurn()
		}, TURN_STALL_MS)
		this.stallTimer.unref?.()
	}

	/** Reopen the stream after this turn answered, sending what waited for it. */
	releaseTurn() {
		if (this.stallTimer !== null) {
			clearTimeout(this.stallTimer)
			this.stallTimer = null
		}
		if (!this.waitingForTurn) return
		this.waitingForTurn = false
		this.drainSegment()
	}

	startSegment() {
		if (this.segmentOpen) return
		this.segmentOpen = true
		this.silenceMs = 0
		this.openMs = 0
		this.send({ realtimeInput: { activityStart: {} } })
	}

	/** Bytes waiting in the socket, for a batch pump that must not flood it. */
	buffered() {
		return this.socket === null ? 0 : this.socket.bufferedAmount
	}

	/**
	 * Read the text added since the previous read, once.
	 * @returns {string} the exact suffix to append to the draft (may start with a space).
	 */
	takeDelta() {
		const delta = this.pending
		this.pending = ''
		return delta
	}

	/** Resolve the completion waiter after a quiet beat so trailing text lands. */
	settle(delay) {
		if (this.settleTimer !== null) clearTimeout(this.settleTimer)
		this.settleTimer = setTimeout(() => {
			this.settleTimer = null
			this.done.resolve()
		}, delay)
	}

	/**
	 * End the audio stream and read the last turn.
	 * @returns {Promise<string>} complete transcript.
	 */
	async finish(timeoutMs = this.translateText ? 45_000 : FINISH_TIMEOUT_MS) {
		this.finishing = true
		if (this.failure === null && this.socket?.readyState === 1) {
			if (this.manual) {
				if (!this.waitingForTurn) this.drainSegment()
			} else {
				this.send({ realtimeInput: { audioStreamEnd: true } })
				// With text already in hand, wait a beat for a trailing phrase. With
				// none, the model still has to answer: giving up here turned a whole
				// recording into "no speech".
				if (this.transcript !== '') this.settle(700)
			}
		} else this.done.resolve()
		const timeout = setTimeout(() => {
			this.fail(new VoiceError(504, 'timeout', 'Gemini did not finish the realtime transcription.'))
		}, timeoutMs)
		try {
			await this.done.promise
			await this.waitForTranslations()
		} finally {
			clearTimeout(timeout)
			if (this.settleTimer !== null) {
				clearTimeout(this.settleTimer)
				this.settleTimer = null
			}
			this.close()
		}
		if (this.failure !== null) throw this.failure
		return this.text
	}

	/** Record a failure and unblock both waiters. */
	fail(error) {
		if (this.failure === null) this.failure = error
		this.ready.reject(this.failure)
		this.done.resolve()
		this.close()
	}

	/** Close the socket once. */
	close() {
		const socket = this.socket
		this.socket = null
		clearTimeout(this.stallTimer)
		this.stallTimer = null
		this.buffer.length = 0
		try {
			socket?.close()
		} catch {
			/* closing a failed socket is not an error */
		}
	}
}

/**
 * Transcribe one finished recording through a real-time model by streaming it
 * as fast as the socket accepts.
 * @param {object} options - model, key, PCM, prompt.
 * @returns {Promise<object>} transcript and timings.
 */
export async function transcribeLive(options) {
	const started = Date.now()
	const signal = options.signal ?? AbortSignal.timeout(90_000)
	const session = new LiveSession(options)
	const onAbort = () => session.fail(cancellation(signal))
	signal.addEventListener('abort', onAbort, { once: true })
	try {
		if (signal.aborted) throw cancellation(signal)
		await session.open()
		for (let offset = 0; offset < options.pcm.length; offset += 3200) {
			while (session.buffered() > 2 * 1024 * 1024) await yieldToLoop()
			session.push(options.pcm.subarray(offset, offset + 3200))
		}
		const cleaned = cleanTranscript(await session.finish(), options)
		if (cleaned === '') throw new VoiceError(422, 'empty-answer', 'The real-time model heard no speech in that recording.')
		return { text: cleaned, model: options.model, elapsedMs: Date.now() - started, audioSeconds: options.audioSeconds, transport: 'live' }
	} finally {
		signal.removeEventListener('abort', onAbort)
		session.close()
	}
}
