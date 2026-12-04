/** An actionable failure that can be returned through the authenticated API. */
export class VoiceError extends Error {
	constructor(status, code, message) {
		super(message)
		this.name = 'VoiceError'
		this.status = status
		this.code = code
	}
}

export function cancellation(signal) {
	return signal?.reason?.name === 'TimeoutError'
		? new VoiceError(504, 'timeout', 'The request timed out. Try again.')
		: new VoiceError(499, 'cancelled', 'The request was cancelled.')
}
