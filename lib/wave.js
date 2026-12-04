import { VoiceError } from './voice-error.js'

const LIVE_RATE = 16000
const RIFF = 0x52494646
const WAVE = 0x57415645
const FORMAT = 0x666d7420
const DATA = 0x64617461

/** Read and validate RIFF once for duration checks and PCM conversion. */
export function inspectWave(bytes) {
	if (!(bytes instanceof Uint8Array) || bytes.byteLength < 44) return null
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
	if (view.getUint32(0) !== RIFF || view.getUint32(8) !== WAVE) return null
	const end = view.getUint32(4, true) + 8
	if (end < 44 || end > bytes.byteLength) return null

	let format
	let data
	let offset = 12
	while (offset + 8 <= end) {
		const id = view.getUint32(offset)
		const size = view.getUint32(offset + 4, true)
		const start = offset + 8
		offset = start + size + size % 2
		if (offset > end) return null
		if (id === FORMAT) {
			if (format || size < 16 || view.getUint16(start, true) !== 1) return null
			const channels = view.getUint16(start + 2, true)
			const rate = view.getUint32(start + 4, true)
			const byteRate = view.getUint32(start + 8, true)
			const blockAlign = view.getUint16(start + 12, true)
			const bits = view.getUint16(start + 14, true)
			if (channels === 0 || rate === 0 || ![8, 16, 24, 32].includes(bits) ||
				blockAlign !== channels * bits / 8 || byteRate !== rate * blockAlign) return null
			format = { channels, rate, byteRate, blockAlign, bits }
		} else if (id === DATA) {
			if (data || size === 0) return null
			data = { start, size }
		}
	}
	if (offset !== end || !format || !data || data.size % format.blockAlign !== 0) return null
	return { ...format, ...data, seconds: data.size / format.byteRate }
}

/** Measure a linear PCM WAV without decoding its samples. */
export function parseWave(bytes) {
	const wave = inspectWave(bytes)
	return wave === null ? null : { seconds: wave.seconds, byteRate: wave.byteRate }
}

/** Convert a WAV to the mono PCM16 format expected by Gemini Live. */
export function pcmFromWave(bytes, wave = inspectWave(bytes)) {
	if (wave === null) throw new VoiceError(400, 'bad-audio', 'The recording is not a PCM WAV file.')
	const { bits, channels, start, size, rate } = wave
	if (bits !== 16 || rate < 8000 || rate > 384000) {
		throw new VoiceError(400, 'bad-audio', 'Realtime WAV input requires 16-bit PCM at 8–384 kHz.')
	}
	if (channels === 1 && rate === LIVE_RATE) {
		return { pcm: bytes.subarray(start, start + size), seconds: wave.seconds }
	}

	const input = new DataView(bytes.buffer, bytes.byteOffset + start, size)
	const frames = size / (2 * channels)
	const samples = Math.max(1, Math.floor(frames * LIVE_RATE / rate))
	const pcm = new Uint8Array(samples * 2)
	const output = new DataView(pcm.buffer)
	const sampleAt = frame => {
		let sum = 0
		for (let channel = 0; channel < channels; channel++) {
			sum += input.getInt16((frame * channels + channel) * 2, true)
		}
		return sum / channels
	}
	for (let index = 0; index < samples; index++) {
		const source = index * rate / LIVE_RATE
		const lower = Math.floor(source)
		const upper = Math.min(lower + 1, frames - 1)
		const first = sampleAt(lower)
		const value = upper === lower || source === lower ? first : first + (sampleAt(upper) - first) * (source - lower)
		output.setInt16(index * 2, Math.round(value), true)
	}
	return { pcm, seconds: samples / LIVE_RATE }
}
