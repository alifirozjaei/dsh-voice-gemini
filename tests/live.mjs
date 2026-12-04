/**
 * Opt-in live check against Gemini, using this module's real transcription path.
 *
 *   GEMINI_API_KEY=… node tests/live.mjs /path/to/16k-mono.wav [model]
 *
 * Nothing here is needed for the unit tests; it exists so a maintainer can prove
 * the request, the prompt, and the parsing still work when Google changes a
 * model. It prints one JSON line: text, model, timings.
 */
import { readFileSync, statSync } from 'node:fs'
import { buildPrompt, needsLive, parseWave, pcmFromWave, transcribe, transcribeLive } from '../lib/index.js'

const key = (process.env.GEMINI_API_KEY ?? '').trim()
const path = process.argv[2]
const model = process.argv[3] ?? 'gemini-3.5-transcribe'
if (key === '' || path === undefined) {
	console.error('usage: GEMINI_API_KEY=… node tests/live.mjs <16k-mono.wav> [model]')
	process.exit(2)
}
if (statSync(path).size > 8 * 1024 * 1024) {
	console.error('Choose an approved WAV fixture smaller than 8 MiB.')
	process.exit(2)
}
const bytes = new Uint8Array(readFileSync(path))
const measured = parseWave(bytes)
if (measured === null || measured.seconds > 120) {
	console.error('Choose a PCM WAV fixture up to 120 seconds long.')
	process.exit(2)
}
const language = process.env.LANGUAGE || 'auto'
const context = process.env.CONTEXT || ''
const request = {
	baseUrl: 'https://generativelanguage.googleapis.com',
	model,
	apiKey: key,
	audioBase64: Buffer.from(bytes).toString('base64'),
	mimeType: 'audio/wav',
	language,
	context,
	prompt: buildPrompt(language, context),
	audioSeconds: Math.round(measured.seconds * 10) / 10,
	signal: AbortSignal.timeout(180000),
	fetchImpl: fetch,
}
const result = needsLive(model)
	? await transcribeLive({ ...request, pcm: pcmFromWave(bytes).pcm })
	: await transcribe(request)
console.log(JSON.stringify({
	model: result.model,
	audioSeconds: result.audioSeconds,
	elapsedMs: result.elapsedMs,
	text: result.text,
}, null, 2))
