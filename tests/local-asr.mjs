/**
 * Opt-in check of the on-device engine: downloads one language model into a
 * throw-away (or chosen) store, transcribes a PCM WAV and prints one JSON line.
 *
 *   node tests/local-asr.mjs /path/to/16k-mono.wav [language] [model-dir]
 *
 * Default language: fa. Without a model dir a temporary store is used and
 * removed afterwards. The first run needs network (engine + VAD + language ID
 * + the model — about 42 MB for Persian) and a Node that can run WebAssembly
 * SIMD (Node.js 20 or newer). Not part of `npm test`: it needs the network and
 * a model download.
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createLocalAsr, floatFromPcm16 } from '../lib/local-asr.js'
import { modelForLanguage } from '../lib/local-catalog.js'
import { inspectWave, pcmFromWave } from '../lib/wave.js'

const [wavPath, language = 'fa', modelDir] = process.argv.slice(2)
if (wavPath === undefined) {
	console.error('usage: node tests/local-asr.mjs <pcm-wav> [language] [model dir]')
	process.exit(2)
}
const hit = modelForLanguage(language)
if (hit === null) {
	console.error(`The on-device catalogue has no model for language "${language}".`)
	process.exit(2)
}
const bytes = new Uint8Array(await readFile(wavPath))
const wave = inspectWave(bytes)
if (wave === null) {
	console.error('The input is not a PCM WAV file.')
	process.exit(2)
}
const dir = modelDir ?? await mkdtemp(join(tmpdir(), 'dvg-local-'))
const manager = createLocalAsr({ dir })
try {
	const started = Date.now()
	await manager.ensure(hit.model.id)
	const downloadMs = Date.now() - started
	const prepared = await manager.planFor({ language, enabled: [hit.model.id] })
	if (prepared.ready !== true) throw new Error(`The model is not ready yet: ${prepared.missing}`)
	const pcm = floatFromPcm16(pcmFromWave(bytes, wave).pcm)
	const result = await manager.transcribe({ plan: prepared.plan, pcm })
	console.log(JSON.stringify({
		...result,
		language,
		code: hit.code,
		audioSeconds: Math.round(wave.seconds * 10) / 10,
		downloadMs,
		dir,
	}, null, 2))
} finally {
	manager.dispose()
	if (modelDir === undefined) await rm(dir, { recursive: true, force: true })
}
