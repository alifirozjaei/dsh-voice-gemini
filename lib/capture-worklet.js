/**
 * AudioWorklet entry. The browser supplies mono input at 16 kHz.
 *
 * One message per 1600 samples: 100 ms of audio, small enough that the draft
 * grows phrase by phrase and large enough that the page is not posting a
 * request per render quantum.
 */
class VoiceGeminiCapture extends AudioWorkletProcessor {
	constructor() {
		super()
		this.bytes = new Uint8Array(3200)
		this.view = new DataView(this.bytes.buffer)
		this.used = 0
		this.power = 0
		this.stopped = false
		this.port.onmessage = event => {
			if (event.data !== 'stop' || this.stopped) return
			this.stopped = true
			this.flush()
			this.port.postMessage({ stopped: true })
		}
	}

	flush() {
		if (this.used === 0) return
		const bytes = this.used * 2 === this.bytes.length ? this.bytes : this.bytes.slice(0, this.used * 2)
		this.port.postMessage({ pcm: bytes, level: Math.sqrt(this.power / this.used) }, [bytes.buffer])
		this.bytes = new Uint8Array(3200)
		this.view = new DataView(this.bytes.buffer)
		this.used = 0
		this.power = 0
	}

	process(inputs) {
		if (this.stopped) return false
		const input = inputs[0]?.[0]
		if (!input) return true
		for (const sample of input) {
			const value = Math.max(-1, Math.min(1, sample))
			this.view.setInt16(this.used * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true)
			this.used += 1
			this.power += value * value
			if (this.used * 2 === this.bytes.length) this.flush()
		}
		return true
	}
}

registerProcessor('dvg-pcm-capture', VoiceGeminiCapture)
