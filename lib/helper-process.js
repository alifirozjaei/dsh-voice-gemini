/** Request a graceful exit and reclaim a helper blocked in a native call. */
export function stopHelper(child) {
	if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return Promise.resolve()
	return new Promise(resolve => {
		const deadline = setTimeout(() => {
			if (process.platform !== 'win32') child.kill('SIGKILL')
		}, 2000)
		deadline.unref?.()
		child.once('close', () => {
			clearTimeout(deadline)
			resolve()
		})
		child.kill()
	})
}
