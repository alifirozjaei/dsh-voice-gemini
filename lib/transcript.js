/** Persian half-space. */
const HALF_SPACE = '\u200C'

/** Words that begin with the letters «می» but are not a verbal prefix. */
const MI_WORDS = new Set([
	'میز', 'میوه', 'میگو', 'میدان', 'میراث', 'میکا', 'میلی', 'میخ', 'میخک', 'میخانه',
	'میهن', 'میگرن', 'میمون', 'میکرو', 'میکرب', 'میش', 'میل', 'میم', 'میکروبی',
])

/** Verb stems that can follow «می»/«نمی»; a glued prefix is split only before these. */
const VERB_STEMS = [
	'خواه', 'شو', 'شد', 'کن', 'کرد', 'گ', 'رو', 'ری', 'رس', 'ده', 'دم', 'دید', 'بین',
	'گیر', 'زن', 'خور', 'شنو', 'آ', 'فهم', 'تون', 'دون', 'پرس', 'پذیر', 'بخش', 'گو',
	'گفت', 'ساز', 'زد', 'کش', 'مان', 'اندیش', 'افز', 'بر', 'خواب', 'دزد', 'خند',
]

/**
 * Restore the half-spaces a speech model leaves out.
 *
 * Only two shapes are rewritten, both unambiguous: a verbal prefix separated by
 * a plain space («می خواهم»), and a prefix glued to a known verb stem
 * («میخواهم»). Everything else — plurals, comparatives, compounds — is left
 * exactly as the model wrote it, because guessing there produces wrong words
 * more often than it fixes them.
 * @param {string} text - transcript.
 * @returns {string} text with safe half-spaces restored.
 */
export function repairHalfSpaces(text) {
	if (typeof text !== 'string' || text === '') return text
	let value = text.replace(/(^|[\s([«"'\u2014-])(ن?می)[ \t]+(?=[\u0600-\u06FF])/gu, `$1$2${HALF_SPACE}`)
	value = value.replace(/(^|[\s([«"'\u2014-])(ن?می)([\u0621-\u06CC]{3,})/gu, (match, lead, prefix, rest) => {
		const word = `${prefix}${rest}`
		if (MI_WORDS.has(word)) return match
		const stem = VERB_STEMS.find(candidate => rest.startsWith(candidate) && rest.length > candidate.length)
		if (stem === undefined) return match
		return `${lead}${prefix}${HALF_SPACE}${rest}`
	})
	return value
}

/**
 * Clean a model's answer down to insertable draft text.
 *
 * Models occasionally wrap a transcription in quotes or add a newline run; the
 * draft wants the sentence, not the container.
 * @param {unknown} text - raw answer.
 * @returns {string} trimmed text, or an empty string for "no speech".
 */
export function cleanTranscript(text, { translated = false, punctuation = false } = {}) {
	if (typeof text !== 'string') return ''
	let value = text.trim()
	if (translated) {
		value = value.replace(/^```[^\n]*\n([\s\S]*?)\n?```$/u, '$1').trim()
		value = value.replace(/^(?:translation|translated text|english translation):[ \t]*/iu, '').trim()
		value = value.replace(/^<translation>([\s\S]*)<\/translation>$/iu, '$1').trim()
	}
	value = repairHalfSpaces(value)
	const silent = /^\(?\s*(silent|no speech|empty|inaudible)\s*\)?\.?$/iu
	if (silent.test(value)) return ''
	const wrapped = /^(["'`«])([\s\S]*)(["'`»])$/u.exec(value)
	if (wrapped !== null) {
		const closer = wrapped[1] === '«' ? '»' : wrapped[1]
		if (wrapped[3] === closer && wrapped[2].trim() !== '') value = wrapped[2].trim()
	}
	if (punctuation) value = value.replace(/[ \t]+([,.;!?،؛؟。！？])/gu, '$1')
	return value.replace(/\n{3,}/gu, '\n\n').trim()
}
