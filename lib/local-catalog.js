/**
 * tinyasr catalogue — the on-device speech recogniser this plugin can download.
 *
 * tinyasr (https://github.com/dkaraush/tinyasr) ships a WebAssembly build of
 * its C API and one quantised model per language family (30–38 MB gzipped).
 * The engine and the models are NOT part of this package: the Host downloads
 * what the person enables from the upstream release into the plugin's own
 * storage, one language family at a time. The engine and the models are
 * GPL-3.0-or-later; a host that redistributes them carries the GPL.
 *
 * The table below is the tinyasr demo's model manifest
 * (web/index.html → MODELS), restricted to the languages the plugin's
 * spoken-language list offers. Sizes and SHA-256 digests come from the
 * Hugging Face mirror of the same files (api/models/TelegramMessenger/TinyASR,
 * the LFS oid of a `.gz` file is its SHA-256); the engine's digest was taken
 * from the pinned GitHub commit.
 */

/** Upstream repository and the commit the engine and model URLs are pinned to. */
export const TINYASR_REPOSITORY = 'https://github.com/dkaraush/tinyasr'
export const TINYASR_PIN = '39021c5372df3d311c9968583c60331e03ab097b'
export const TINYASR_LICENCE = 'GPL-3.0-or-later'

/** Where the WebAssembly engine is fetched from. */
export const TINYASR_ENGINE_URL = `https://raw.githubusercontent.com/dkaraush/tinyasr/${TINYASR_PIN}/web/`

/** Where model files come from, in order: the Hugging Face mirror, then the pinned repository. */
export const TINYASR_MODEL_URLS = [
	'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/',
	`https://raw.githubusercontent.com/dkaraush/tinyasr/${TINYASR_PIN}/models/`,
]

/**
 * Base files every local transcription needs.
 * `wasm` lists the relaxed-SIMD build first and the SIMD-only build as the
 * fallback for a Host runtime whose V8 predates relaxed SIMD.
 */
export const TINYASR_BASE = {
	wasm: [
		{
			key: 'wasm', file: 'tinyasr-relaxed.wasm',
			bytes: 881201,
			sha256: '02f5b68c069a71596817992adfdfeb1657e979b39fdb9463c48ecbef7acf1e1d',
		},
		{
			key: 'wasm-plain', file: 'tinyasr.wasm',
			bytes: 885977,
			sha256: 'feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7',
		},
	],
	vad: {
		key: 'vad', file: 'silero_vad.onnx.gz',
		bytes: 1936861,
		sha256: '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13',
	},
	lid: {
		key: 'lid', file: 'tinylid.bin.gz',
		bytes: 3877996,
		sha256: '40237963d6012b31ac8a62a3efe887f0a1a1a07ed6dd99bf0b3e48b739029876',
	},
}

/**
 * The language families offered for local transcription.
 *
 * - `map` maps a plugin language code to the code tinyasr recognises; the
 *   plugin list offers `zh`, the model wants `zh-Hans`.
 * - `plugins` is what the settings row lists for this model.
 */
export const TINYASR_MODELS = [
	{
		id: 'fa', label: 'Persian', plugins: ['fa'], map: { fa: 'fa' },
		bytes: 35815690, sha256: '88dce8f9af55e337f325834222808017fe5764a35e5a8ac52375b4779808e71f',
	},
	{
		id: 'en-ru-uk', label: 'English, Russian, Ukrainian', plugins: ['en', 'ru', 'uk'],
		map: { en: 'en', ru: 'ru', uk: 'uk' },
		bytes: 33400935, sha256: '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53',
	},
	{
		id: 'en-es-it-pt', label: 'Spanish, Italian, Portuguese', plugins: ['es', 'it', 'pt'],
		map: { es: 'es', it: 'it', pt: 'pt' },
		bytes: 32201841, sha256: '7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20',
	},
	{
		id: 'fr-de', label: 'French, German', plugins: ['fr', 'de'],
		map: { fr: 'fr', de: 'de' },
		bytes: 32274593, sha256: 'bad824503ae2250abab9004e36e863746e540209e01200a2294314e185a6b226',
	},
	{
		id: 'ar', label: 'Arabic (standard and dialects)', plugins: ['ar'],
		map: { ar: 'ar' },
		bytes: 31288180, sha256: 'ab77dcb6a17fd2b4b0d0ecf1534f6b1147ab28dbabcd6e5a4c4340bdd5eeb4e3',
	},
	{
		id: 'hi-mr-ur', label: 'Hindi, Marathi, Urdu', plugins: ['hi', 'ur'],
		map: { hi: 'hi', ur: 'ur' },
		bytes: 31845582, sha256: 'e3e961db0dfb0fc7508b70015280a1e7aae97d5a458840ca08b7d475e59a94ed',
	},
	{
		id: 'zh', label: 'Chinese (Simplified, Traditional)', plugins: ['zh'],
		map: { zh: 'zh-Hans' },
		bytes: 37248428, sha256: '533cd1ccf30fc6f4e0308dfa81f80f0323bacc51a927c1850a24e7a8e176bb59',
	},
	{
		id: 'ja', label: 'Japanese', plugins: ['ja'],
		map: { ja: 'ja' },
		bytes: 38764152, sha256: 'a45ae9ceefd835f445129186d305162ee40a2c7603b2c8bd762e4a51cbb303d7',
	},
	{
		id: 'ko', label: 'Korean', plugins: ['ko'],
		map: { ko: 'ko' },
		bytes: 37771646, sha256: '90628502ceb88b0d06f7d47a0d01f2a2c5be7ff5df940050c8a58837396a24f0',
	},
	{
		id: 'nl-sv-no-da-is-af', label: 'Dutch, Swedish, Norwegian, Danish, Icelandic, Afrikaans', plugins: ['nl', 'sv'],
		map: { nl: 'nl', sv: 'sv' },
		bytes: 38278216, sha256: 'f3953e13b986071c11fc333ae6d9ca973fc0a67e9364fb5203e4ac7082e8d234',
	},
	{
		id: 'pl-cs-sk', label: 'Polish, Czech, Slovak', plugins: ['pl'],
		map: { pl: 'pl' },
		bytes: 31813763, sha256: '66ecf9a7b787e9dc77e8b1eb56357e38f309101ea8c531825b34961f8da891fd',
	},
	{
		id: 'tr-az', label: 'Turkish, Azerbaijani', plugins: ['tr'],
		map: { tr: 'tr' },
		bytes: 31313496, sha256: '8c24de3262e4615cb0734a32be7ebf9e48eaddf60d9a9bfd4f95d16bb0691a78',
	},
].map(model => ({
	...model,
	file: `${model.id}.tzf.gz`,
	mb: Math.round(model.bytes / 1e5) / 10,
}))

/** All offered model ids. */
export const TINYASR_MODEL_IDS = TINYASR_MODELS.map(model => model.id)

/** Look up one model by id; undefined for an unknown id. */
export function tinyasrModel(id) {
	return TINYASR_MODELS.find(model => model.id === id)
}

/**
 * The model and tinyasr code that recognise one plugin language code.
 * Every plugin language in the local offer maps to exactly one model.
 * @param {string} language - plugin language code such as `fa` or `zh`.
 * @returns {{ model: object, code: string } | null} null when the plugin's
 *   local offer has no model for that language.
 */
export function modelForLanguage(language) {
	for (const model of TINYASR_MODELS) {
		if (Object.hasOwn(model.map, language)) return { model, code: model.map[language] }
	}
	return null
}

/**
 * Normalise a stored `localModels` preference: known ids only, de-duplicated,
 * in catalogue order. Unknown entries are dropped rather than rejected, so an
 * old preference file cannot break a newer plugin.
 * @param {unknown} value - raw preference value.
 * @returns {string[]} valid model ids.
 */
export function sanitizeLocalModels(value) {
	if (!Array.isArray(value)) return []
	const chosen = new Set(value.filter(item => typeof item === 'string'))
	return TINYASR_MODEL_IDS.filter(id => chosen.has(id))
}

/**
 * The plugin language codes a set of enabled models can recognise.
 * @param {Iterable<string>} enabled - model ids.
 * @returns {string[]} plugin language codes, in catalogue order.
 */
export function languagesForEnabled(enabled) {
	const set = new Set(enabled)
	const codes = []
	for (const model of TINYASR_MODELS) if (set.has(model.id)) for (const code of model.plugins) codes.push(code)
	return codes
}

/**
 * Decide how a recording will be recognised on-device.
 *
 * A pinned language needs its model enabled and downloaded. `auto` detects
 * among the enabled and downloaded models; when only one language is possible
 * it is used directly and the language-ID model is not needed.
 *
 * @param {object} options - `language`, `enabled` model ids and `downloaded` model ids.
 * @returns {object} a plan: `{kind:'none', reason, …}` when nothing can run,
 *   `{kind:'fixed', model, code, language}` for one known language, or
 *   `{kind:'auto', candidates, byCode}` when the language must be detected.
 */
export function localPlan({ language, enabled = [], downloaded = enabled }) {
	const on = new Set(enabled)
	const onDisk = new Set(downloaded)
	if (typeof language === 'string' && language !== '' && language !== 'auto') {
		const hit = modelForLanguage(language)
		if (hit === null) return { kind: 'none', reason: 'unsupported-language', language }
		if (!on.has(hit.model.id)) return { kind: 'none', reason: 'language-disabled', language, model: hit.model.id }
		if (!onDisk.has(hit.model.id)) return { kind: 'none', reason: 'not-downloaded', language, model: hit.model.id }
		return { kind: 'fixed', model: hit.model.id, code: hit.code, language }
	}
	const usable = TINYASR_MODELS.filter(model => on.has(model.id) && onDisk.has(model.id))
	if (usable.length === 0) {
		return { kind: 'none', reason: enabled.some(id => TINYASR_MODEL_IDS.includes(id)) ? 'not-downloaded' : 'no-model' }
	}
	const candidates = []
	const byCode = {}
	for (const model of usable) {
		for (const [plugin, code] of Object.entries(model.map)) {
			candidates.push(code)
			byCode[code] = { model: model.id, plugin }
		}
	}
	if (candidates.length === 1) {
		return { kind: 'fixed', model: byCode[candidates[0]].model, code: candidates[0], language: byCode[candidates[0]].plugin }
	}
	return { kind: 'auto', candidates, byCode }
}

/**
 * Whether a plan's language model must be detected rather than known.
 * @param {object} plan - from {@link localPlan}.
 * @returns {boolean} true when the language-ID model is needed.
 */
export function planNeedsDetection(plan) {
	return plan !== null && typeof plan === 'object' && plan.kind === 'auto'
}

/**
 * Build the catalogue entry for a `/local/status` answer.
 * @returns {object[]} public descriptions of the offered models.
 */
export function catalogueEntries() {
	return TINYASR_MODELS.map(model => ({
		id: model.id,
		label: model.label,
		plugins: model.plugins.slice(),
		mb: model.mb,
		bytes: model.bytes,
	}))
}
