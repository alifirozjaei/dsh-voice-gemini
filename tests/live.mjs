/**
 * Opt-in live check against Gemini, using this module's real transcription path.
 *
 *   GEMINI_API_KEY=… node tests/live.mjs /path/to/16k-mono.wav [model]
 *
 * Nothing here is needed for the unit tests; it exists so a maintainer can prove
 * the request, the prompt, and the parsing still work when Google changes a
 * model. It prints one JSON line: text, model, timings.
 */
import { readFileSync } from 'node:fs'
import { buildPrompt, parseWave, transcribe } from '../lib/index.js'

const key = (process.env.GEMINI_API_KEY ?? '').trim()
const path = process.argv[2]
const model = process.argv[3] ?? 'gemini-3.5-transcribe'
if (key === '' || path === undefined) {
	console.error('usage: GEMINI_API_KEY=… node tests/live.mjs <16k-mono.wav> [model]')
	process.exit(2)
}
const bytes = new Uint8Array(readFileSync(path))
const measured = parseWave(bytes)
if (measured === null) {
	console.error('that file is not a PCM WAV')
	process.exit(2)
}
const result = await transcribe({
	baseUrl: 'https://generativelanguage.googleapis.com',
	model,
	apiKey: key,
	audioBase64: Buffer.from(bytes).toString('base64'),
	mimeType: 'audio/wav',
	prompt: buildPrompt(process.env.LANGUAGE ?? 'auto', process.env.CONTEXT ?? ''),
	audioSeconds: Math.round(measured.seconds * 10) / 10,
	signal: AbortSignal.timeout(180000),
	fetchImpl: fetch,
})
console.log(JSON.stringify({
	model: result.model,
	audioSeconds: result.audioSeconds,
	elapsedMs: result.elapsedMs,
	text: result.text,
}, null, 2))
