import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { systemAudioPlatform } from './system-audio.js'
import { stopHelper } from './helper-process.js'

function launcher() {
	const path = name => fileURLToPath(new URL(`../native/${name}`, import.meta.url))
	switch (systemAudioPlatform()) {
		case 'darwin': return [path('macos/dvg-system-audio'), ['--shortcut']]
		case 'win32': {
			const root = process.env.SystemRoot || 'C:\\Windows'
			return [`${root}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`, [
				'-NoLogo', '-NoProfile', '-NonInteractive', '-Sta', '-File', path('windows/shortcut.ps1'),
			]]
		}
		case 'linux': return ['/usr/bin/python3', [path('linux/shortcut.py')]]
		default: throw new Error('The system-wide voice shortcut is unavailable on this Host.')
	}
}

export function createGlobalShortcut() {
	let stopCurrent = null
	let disposed = false
	let retiring = Promise.resolve()
	return {
		async open(signal) {
			await retiring
			if (disposed || signal.aborted) throw new Error('The shortcut listener was closed.')
			if (stopCurrent) throw new Error('A DSH composer already owns the system-wide voice shortcut.')
			const [path, args] = launcher()
			const child = spawn(path, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
			const input = createInterface({ input: child.stdout })
			const encoder = new TextEncoder()
			let controller
			let stderr = ''
			let heartbeat
			let startup
			let ready = false
			const stop = () => {
				if (stopCurrent !== stop) return
				stopCurrent = null
				clearInterval(heartbeat)
				clearTimeout(startup)
				signal.removeEventListener('abort', stop)
				input.close()
				retiring = stopHelper(child)
				try { controller?.close() } catch { /* response already cancelled */ }
			}
			const send = event => {
				if (stopCurrent !== stop) return
				if (controller.desiredSize <= 0) { stop(); return }
				controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
			}
			const fail = cause => {
				send({ type: 'error', message: cause })
				stop()
			}
			stopCurrent = stop
			signal.addEventListener('abort', stop, { once: true })
			input.on('error', () => fail('The desktop shortcut helper output ended unexpectedly.'))
			input.on('line', line => {
				if (line === 'READY') {
					ready = true
					clearTimeout(startup)
					send({ type: 'ready' })
				} else if (ready && (line === 'DOWN' || line === 'UP')) send({ type: line.toLowerCase() })
			})
			child.stderr.setEncoding('utf8')
			child.stderr.on('data', text => { stderr = (stderr + text).slice(-2000) })
			child.stderr.on('error', () => {})
			child.once('error', error => fail(error.message))
			child.once('close', () => fail(stderr.trim() || 'The system-wide shortcut closed.'))
			startup = setTimeout(() => fail('The Host did not register the global voice shortcut. Check the desktop permission prompt.'), 65_000)
			heartbeat = setInterval(() => send({ type: 'ping' }), 5000)
			startup.unref?.()
			heartbeat.unref?.()
			const body = new ReadableStream({
				start(value) { controller = value },
				cancel: stop,
			}, { highWaterMark: 32 })
			return new Response(body, {
				headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' },
			})
		},
		stop() { stopCurrent?.() },
		close() {
			disposed = true
			stopCurrent?.()
		},
	}
}
