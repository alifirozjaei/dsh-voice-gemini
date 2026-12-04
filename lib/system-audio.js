import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { release } from 'node:os'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { MAX_MEETING_SECONDS } from './voice-modes.js'
import { stopHelper } from './helper-process.js'

const exec = promisify(execFile)
const pathTo = name => fileURLToPath(new URL(`../native/${name}`, import.meta.url))
const SUPPORTED = ['darwin', 'win32', 'linux']
const MAX_BACKLOG = 512 * 1024
const LEASE_MS = 15_000

export function systemAudioPlatform() {
	if (process.platform === 'darwin') {
		const [major, minor] = release().split('.').map(Number)
		if (major < 23 || (major === 23 && minor < 4)) return null
	}
	return SUPPORTED.includes(process.platform) ? process.platform : null
}

async function nativeCommand(platform, signal) {
	switch (platform) {
		case 'darwin':
			return [pathTo('macos/dvg-system-audio'), []]
		case 'win32': {
			const root = process.env.SystemRoot || 'C:\\Windows'
			return [`${root}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`, [
				'-NoLogo', '-NoProfile', '-NonInteractive', '-Sta', '-File', pathTo('windows/capture.ps1'),
			]]
		}
		case 'linux': {
			let sink
			try {
				const result = await exec('pactl', ['get-default-sink'], { signal, timeout: 3000 })
				sink = result.stdout.trim()
			} catch {
				throw new Error('System audio needs a running PipeWire-Pulse or PulseAudio server and the pactl and parec utilities.')
			}
			if (!sink || /[\r\n]/u.test(sink)) throw new Error('Could not find the default Linux audio output.')
			return ['parec', [`--device=${sink}.monitor`, '--raw', '--format=s16le', '--channels=1', '--rate=16000', '--latency-msec=100']]
		}
		default:
			throw new Error('System audio capture is unavailable on this Host.')
	}
}

// A lease prevents a crashed page or dropped connection from leaving capture open.
export function createSystemAudio() {
	let current = null
	let disposed = false
	let starting = false
	let retiring = Promise.resolve()
	const stop = id => {
		const state = current
		if (!state || state.id !== id) return false
		current = null
		clearTimeout(state.lease)
		clearTimeout(state.deadline)
		retiring = state.retirement ??= stopHelper(state.child)
		return true
	}
	const renew = state => {
		clearTimeout(state.lease)
		state.lease = setTimeout(() => stop(state.id), LEASE_MS)
		state.lease.unref?.()
	}
	return {
		async start(signal) {
			if (disposed || current || starting) throw new Error('A system audio recording is already open.')
			starting = true
			try {
				await retiring
				signal.throwIfAborted()
				if (disposed) throw new Error('The system audio service was closed.')
				const platform = systemAudioPlatform()
				const [command, args] = await nativeCommand(platform, signal)
				signal.throwIfAborted()
				if (disposed) throw new Error('The system audio service was closed.')
				const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
				const state = { child, id: randomUUID(), chunks: [], bytes: 0, ready: false, error: '', diagnostic: '' }
				current = state
				renew(state)
				state.deadline = setTimeout(() => stop(state.id), MAX_MEETING_SECONDS * 1000 + LEASE_MS)
				state.deadline.unref?.()
				child.stderr.on('data', chunk => {
					state.diagnostic = (state.diagnostic + chunk.toString()).slice(-2048)
					if (/^READY\r?$/mu.test(state.diagnostic)) state.ready = true
				})
				child.stdout.on('data', chunk => {
					state.ready = true
					if (current !== state || state.error) return
					state.bytes += chunk.length
					if (state.bytes > MAX_BACKLOG) {
						state.error = 'The page fell behind while receiving system audio.'
						state.retirement ??= stopHelper(child)
						return
					}
					state.chunks.push(chunk)
				})
				child.stdout.once('error', () => {
					state.error ||= 'The system audio helper output ended unexpectedly.'
					state.retirement ??= stopHelper(child)
				})
				child.stderr.on('error', () => {})
				child.once('error', error => { state.error ||= `Could not launch the system audio helper: ${error.message}` })
				child.once('close', () => {
					state.error ||= state.diagnostic.replace(/^READY\r?$/mu, '').trim() || 'The system audio helper stopped.'
				})
				return state.id
			} finally {
				starting = false
			}
		},
		read(id) {
			const state = current
			if (!state || state.id !== id) throw new Error('This system audio recording has expired.')
			if (state.error) {
				stop(id)
				throw new Error(state.error)
			}
			renew(state)
			const bytes = Buffer.concat(state.chunks, state.bytes)
			const aligned = bytes.length - bytes.length % 2
			state.bytes = bytes.length - aligned
			state.chunks = state.bytes ? [bytes.subarray(aligned)] : []
			return { ready: state.ready, audioBase64: bytes.subarray(0, aligned).toString('base64') }
		},
		stop,
		close() {
			disposed = true
			if (current) stop(current.id)
		},
	}
}
