/**
 * dsh-voice-gemini — Client half (browser).
 *
 * A microphone control in the composer tool row plus one Settings → General
 * row. Everything else lives on the Host: this bundle records, posts the WAV to
 * `/api/voice-gemini/transcribe`, and inserts the answer into the draft that was
 * active when recording started.
 *
 * Capture converts microphone or system audio to mono 16 kHz PCM. The same
 * samples feed the realtime Gemini session or a WAV for batch processing.
 *
 * Plain JavaScript: no JSX, no imports beyond the module table (`react`).
 */

window.__ModuleLoader__.load({
	id: 'dsh-voice-gemini',
	factory: (require) => {
		const module = { exports: {} };
		const exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });

		const React = require('react');
		const h = React.createElement;

		/** Bundle id; equals the package name. */
		const PACKAGE = 'dsh-voice-gemini';

		/** Loader entry id, which is also the Settings namespace. */
		const NS = 'voice-gemini';

		/** Exact-path prefix the Host registers. */
		const API = '/api/voice-gemini';

		/** Ownership marker for the stylesheet this bundle inserts. */
		const TAG = 'dsh-voice-gemini';

		/** Models offered by the settings row; the Host validates whatever is stored. */
		const AUTO_MODEL = 'auto';
		const MODELS = [
			AUTO_MODEL,
			'gemini-3.5-transcribe-live',
			'gemini-3.5-transcribe',
			'gemini-3.5-flash-lite',
			'gemini-3.6-flash',
			'gemini-3.8-flash',
			'gemini-flash-latest',
		];

		/** Languages the settings row can pin. */
		const LANGUAGES = [
			['auto', 'Automatic'],
			['fa', 'Persian'],
			['en', 'English'],
			['ar', 'Arabic'],
			['de', 'German'],
			['es', 'Spanish'],
			['fr', 'French'],
			['hi', 'Hindi'],
			['it', 'Italian'],
			['ja', 'Japanese'],
			['ko', 'Korean'],
			['nl', 'Dutch'],
			['pl', 'Polish'],
			['pt', 'Portuguese'],
			['ru', 'Russian'],
			['sv', 'Swedish'],
			['tr', 'Turkish'],
			['uk', 'Ukrainian'],
			['ur', 'Urdu'],
			['zh', 'Chinese'],
		];

		/** Host API revision this page needs; an older Host lacks the live routes. */
		const HOST_API = 3;
		const MEETING_SECONDS = 20 * 60;
		const SYSTEM_DEVICE = 'dvg:system';

		/** Level above which a block counts as speech, for the idle timer. */
		const VOICE_RMS = 0.015;

		/** Recording cap when the Host status has not arrived yet. */
		const FALLBACK_MAX_SECONDS = 120;

		const CSS = [
						'.dvg-anchor { position: relative; display: inline-flex; align-items: center; flex-wrap: wrap; gap: 4px; }',
			'.dvg-textbtn[aria-pressed=true] { color: var(--dsw-alias-brand-primary, #4f46e5); box-shadow: inset 0 -2px currentColor; }',
			'.dvg-output { flex-basis: 100%; max-height: 12rem; overflow: auto; margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }',
			'.dvg-mic {',
			'  position: relative; display: inline-flex; align-items: center; justify-content: center;',
			'  width: 28px; height: 28px; padding: 0; border: 0; border-radius: 8px; cursor: pointer;',
			'  background: transparent; color: var(--dsw-alias-label-secondary, #666);',
			'  transition: background-color .12s ease, color .12s ease;',
			'}',
			'.dvg-mic:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2, #f2f2f3); color: var(--dsw-alias-label-primary, #111); }',
			'.dvg-mic:disabled { opacity: .45; cursor: default; }',
			'.dvg-mic:focus-visible, .dvg-icon:focus-visible, .dvg-stop:focus-visible, .dvg-primary:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #4f46e5); outline-offset: 1px; }',
			'.dvg-dot { position: absolute; top: 3px; right: 3px; width: 6px; height: 6px; border-radius: 50%;',
			'  background: var(--dsw-alias-state-warn-primary, #d49245); box-shadow: 0 0 0 2px var(--dsw-alias-bg-layer-1, #fff); }',
			'.dvg-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; row-gap: 2px; min-width: 0; padding: 2px 4px; }',
			'.dvg-panel { display: flex; flex-direction: column; gap: 8px; padding: 8px 10px; box-sizing: border-box;',
			'  width: min(360px, 100%); max-width: 100%;',
			'  border: 1px solid var(--dsw-alias-border-l2, #0000001f); border-radius: 10px;',
			'  background: var(--dsw-alias-bg-layer-1, #fff); box-shadow: 0 8px 24px rgba(0,0,0,.12); }',
			'.dvg-panel-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }',
			'.dvg-title { font: 500 13px/18px var(--dsw-font-family, system-ui); color: var(--dsw-alias-label-primary, #111); }',
			'.dvg-panel-body { display: flex; align-items: center; gap: 8px; }',
			'.dvg-input {',
			'  flex: 1 1 auto; min-width: 0; height: 30px; padding: 0 9px; box-sizing: border-box;',
			'  border: 1px solid var(--dsw-alias-border-l2, #0000001f); border-radius: 8px;',
			'  background: var(--dsw-alias-bg-layer-1, #fff); color: var(--dsw-alias-label-primary, #111);',
			'  font: 400 13px/28px var(--dsw-font-family, system-ui);',
			'}',
			'.dvg-input::placeholder { color: var(--dsw-alias-label-secondary, #888); }',
			'.dvg-primary { height: 30px; padding: 0 12px; border: 1px solid transparent; border-radius: 8px; cursor: pointer;',
			'  background: var(--dsw-alias-label-primary, #111); color: var(--dsw-alias-bg-base, #fff);',
			'  font: 500 12px/28px var(--dsw-font-family, system-ui); white-space: nowrap; }',
			'.dvg-primary:hover:not(:disabled) { opacity: .88; }',
			'.dvg-primary:disabled { background: transparent; border-color: var(--dsw-alias-border-l2, #0000001f);',
			'  color: var(--dsw-alias-label-secondary, #888); opacity: 1; cursor: default; }',
			'.dvg-textbtn { height: 26px; padding: 0 9px; border: 1px solid var(--dsw-alias-border-l2, #0000001f);',
			'  border-radius: 7px; cursor: pointer; background: transparent;',
			'  color: var(--dsw-alias-label-secondary, #666); font: 400 12px/24px var(--dsw-font-family, system-ui); }',
			'.dvg-textbtn:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2, #f2f2f3); color: var(--dsw-alias-label-primary, #111); }',
			'.dvg-textbtn:disabled { opacity: .45; cursor: default; }',
			'.dvg-icon { display: inline-flex; align-items: center; justify-content: center; flex: none;',
			'  width: 24px; height: 24px; padding: 0; border: 0; border-radius: 7px; cursor: pointer;',
			'  background: transparent; color: var(--dsw-alias-label-secondary, #666); }',
			'.dvg-icon:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2, #f2f2f3); color: var(--dsw-alias-label-primary, #111); }',
			'.dvg-stop { display: inline-flex; align-items: center; justify-content: center; flex: none;',
			'  width: 26px; height: 26px; padding: 0; border: 0; border-radius: 8px; cursor: pointer;',
			'  background: var(--dsw-alias-label-primary, #111); color: var(--dsw-alias-bg-base, #fff); }',
			'.dvg-stop:disabled { opacity: .4; cursor: default; }',
			'.dvg-live-dot { flex: none; width: 8px; height: 8px; border-radius: 50%;',
			'  background: var(--dsw-alias-state-error-primary, #ef7272); animation: dvg-pulse 1.1s ease-in-out infinite; }',
			'@keyframes dvg-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .25; } }',
			'.dvg-time { flex: none; font: 500 12px/18px ui-monospace, SFMono-Regular, Menlo, monospace;',
			'  color: var(--dsw-alias-label-primary, #111); font-variant-numeric: tabular-nums; }',
			'.dvg-bars { display: inline-flex; align-items: center; gap: 2px; height: 20px; flex: 1 1 auto; overflow: hidden; }',
			'.dvg-bar { flex: 0 0 2px; width: 2px; min-height: 3px; border-radius: 1px;',
			'  background: var(--dsw-alias-label-primary, #111); transition: height .1s linear, opacity .1s linear; }',
			'.dvg-status { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;',
			'  font: 400 12px/18px var(--dsw-font-family, system-ui); color: var(--dsw-alias-label-secondary, #666); }',
			'.dvg-error { flex: 1 1 170px; min-width: 0; white-space: normal; overflow-wrap: anywhere;',
			'  font: 400 12px/16px var(--dsw-font-family, system-ui); color: var(--dsw-alias-state-error-primary, #c0392b); }',
			'.dvg-hint { font: 400 11px/16px var(--dsw-font-family, system-ui); color: var(--dsw-alias-label-secondary, #777); }',
			'.dvg-spinner { flex: none; width: 14px; height: 14px; border-radius: 50%;',
			'  border: 2px solid var(--dsw-alias-border-l2, #0000001f); border-top-color: var(--dsw-alias-brand-primary, #4f46e5);',
			'  animation: dvg-spin .7s linear infinite; }',
			'@keyframes dvg-spin { to { transform: rotate(360deg); } }',
			'.dvg-settings { display: flex; flex-direction: column; gap: 10px; padding: 12px 0; }',
			'.dvg-settings-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }',
			'.dvg-settings-title { font: 500 14px/20px var(--dsw-font-family, system-ui); color: var(--dsw-alias-label-primary, #111); }',
			'.dvg-settings-desc { font: 400 12px/18px var(--dsw-font-family, system-ui); color: var(--dsw-alias-label-secondary, #666); max-width: 62ch; }',
			'.dvg-settings-body { display: flex; flex-direction: column; gap: 8px; }',
			'.dvg-field { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
			'.dvg-field-label { min-width: 96px; font: 400 12px/18px var(--dsw-font-family, system-ui); color: var(--dsw-alias-label-secondary, #666); }',
			'.dvg-select, .dvg-longinput { height: 30px; padding: 0 9px; box-sizing: border-box;',
			'  border: 1px solid var(--dsw-alias-border-l2, #0000001f); border-radius: 8px;',
			'  background: var(--dsw-alias-bg-layer-1, #fff); color: var(--dsw-alias-label-primary, #111);',
			'  font: 400 12px/28px var(--dsw-font-family, system-ui); }',
			'.dvg-select { min-width: 210px; }',
			'.dvg-longinput { flex: 1 1 260px; min-width: 200px; }',
			'.dvg-badge { display: inline-flex; align-items: center; gap: 6px; padding: 2px 8px; border-radius: 999px;',
			'  border: 1px solid var(--dsw-alias-border-l2, #0000001f); font: 500 11px/18px var(--dsw-font-family, system-ui);',
			'  color: var(--dsw-alias-label-secondary, #666); white-space: nowrap; }',
			'.dvg-badge[data-state="ready"] { color: var(--dsw-alias-state-success-primary, #2f855a); border-color: currentColor; }',
			'.dvg-badge[data-state="missing"] { color: var(--dsw-alias-state-warn-primary, #a16207); border-color: currentColor; }',
			'.dvg-note { font: 400 12px/18px var(--dsw-font-family, system-ui); color: var(--dsw-alias-label-secondary, #666); }',
			'.dvg-check { display: inline-flex; align-items: center; gap: 8px; cursor: pointer;',
			'  font: 400 12px/18px var(--dsw-font-family, system-ui); color: var(--dsw-alias-label-primary, #111); }',
			'.dvg-check input { margin: 0; accent-color: var(--dsw-alias-label-primary, #111); }',
			'.dvg-note[data-tone="error"] { color: var(--dsw-alias-state-error-primary, #c0392b); }',
			'.dvg-note[data-tone="ok"] { color: var(--dsw-alias-state-success-primary, #2f855a); }',
			'.dvg-note[data-tone="warn"] { color: var(--dsw-alias-state-warn-primary, #a16207); }',
		].join('\n');

		/**
		 * Find, update, or create this bundle's style tag. The `data-plugin`
		 * attribute is the ownership marker the client-module system uses to
		 * remove exactly what this row inserted.
		 * @param {string} css - stylesheet text.
		 */
		function writeStyle(css) {
			if (typeof document === 'undefined') return;
			let tag = document.querySelector(`style[data-plugin=${JSON.stringify(TAG)}]`);
			if (tag === null) {
				tag = document.createElement('style');
				tag.dataset.plugin = TAG;
				document.head.appendChild(tag);
			}
			if (tag.textContent !== css) tag.textContent = css;
		}

		// ------------------------------------------------------------------
		// Host calls
		// ------------------------------------------------------------------

		/**
		 * Absolute URL for one route, resolved against the page's own base so a
		 * reverse-proxied or prefixed deployment keeps working.
		 * @param {string} path - route suffix.
		 * @returns {string} URL.
		 */
		function endpoint(path) {
			try {
				return new URL(API + path, document.baseURI).href;
			} catch {
				return API + path;
			}
		}

		/** One failure with a stable code and a readable sentence. */
		function hostFailure(code, message, status) {
			const error = new Error(message);
			error.code = code;
			error.status = status;
			return error;
		}

		/**
		 * Call one authenticated route and decode its JSON answer.
		 * @param {string} path - route suffix.
		 * @param {object} [init] - fetch options.
		 * @returns {Promise<object>} the `ok` payload.
		 */
		async function call(path, init) {
			let response;
			try {
				response = await fetch(endpoint(path), Object.assign({
					credentials: 'same-origin',
					headers: { 'content-type': 'application/json' },
				}, init));
			} catch (error) {
				if (init?.signal?.aborted) throw error;
				throw hostFailure('offline', 'Could not reach the Harness host.', 0);
			}
			let body = null;
			try {
				body = await response.json();
			} catch {
				body = null;
			}
			if (!response.ok || body === null || body.ok === false) {
				const code = body !== null && typeof body.code === 'string' ? body.code : `http-${response.status}`;
				const message = body !== null && typeof body.message === 'string' ? body.message : 'The host refused the request.';
				throw hostFailure(code, message, response.status);
			}
			return body;
		}

		/** Turn a failure into one sentence a person can act on. */
		function describe(error) {
			const code = error !== null && typeof error === 'object' ? error.code : undefined;
			const message = error instanceof Error ? error.message : '';
			if (code === 'http-404' || code === 'http-405') {
				return 'The Host has no such route, so it is still running older plugin code. Restart DeepSeek Harness, then reload this page.';
			}
			if (code === 'http-401' || code === 'http-403') {
				return 'This page is not signed in to the Host any more. Reload the page and try again.';
			}
			if (code === 'not-configured') return 'No Gemini API key is configured yet — add one to start dictating.';
			if (code === 'auth') return 'Gemini rejected the API key. Check the key in Settings → General.';
			if (code === 'rate-limit') return 'Gemini is rate-limiting this key right now. Wait a moment and try again.';
			if (code === 'model') return 'That model is not available to this key. Choose another one in Settings → General.';
			if (code === 'request') return message !== '' ? message : 'Gemini rejected the request.';
			if (code === 'unavailable') return 'Gemini is busy right now. Try again in a moment.';
			if (code === 'network' || code === 'offline') return 'Could not reach Gemini or the Harness host. Check the connection.';
			if (code === 'no-store') return 'This build has no credential store, so the key cannot be saved here.';
			if (code === 'too-long' || code === 'too-large') return message !== '' ? message : 'The recording is too long.';
			if (code === 'bad-audio') return 'The recording could not be encoded. Try again.';
			if (code === 'blocked') return 'Gemini declined to transcribe that recording.';
			if (code === 'bad-key') return 'That does not look like an API key.';
			return message !== '' ? message : 'Something went wrong. Try again.';
		}

		// ------------------------------------------------------------------
		// Status store shared by the composer control and the settings row
		// ------------------------------------------------------------------

		const store = { value: null, listeners: new Set(), loading: null };

		/** Non-fatal problems the settings row can explain (for example a taken slot). */
		const diagnostics = { seatLost: false };

		function emit() {
			for (const listener of store.listeners) listener();
		}

		function subscribe(listener) {
			store.listeners.add(listener);
			return () => { store.listeners.delete(listener); };
		}

		function readStatus() {
			return store.value;
		}

		/** Read the shared status through `useSyncExternalStore`. */
		function useStatus() {
			return React.useSyncExternalStore(subscribe, readStatus, readStatus);
		}

		/** Fetch the Host status once, coalescing concurrent callers. */
		function refresh() {
			if (store.loading !== null) return store.loading;
			store.loading = call('/status').then(
				(value) => { store.value = value; emit(); return value; },
				(error) => { store.value = { ok: false, configured: false, error: describe(error) }; emit(); return store.value; },
			).finally(() => { store.loading = null; });
			return store.loading;
		}

		/** Replace the shared status from a route answer. */
		function acceptStatus(next) {
			store.value = next;
			emit();
		}

		// ------------------------------------------------------------------
		// Capture
		// ------------------------------------------------------------------

		/** Failure kinds the UI localizes. */
		function captureFailure(kind) {
			const error = new Error(kind);
			error.kind = kind;
			return error;
		}

		/** Which desktop this page runs on, for permission guidance. */
		function platformHint() {
			const agent = typeof navigator === 'undefined' ? '' : String(navigator.userAgent);
			if (/Windows/iu.test(agent)) {
				return 'Allow the microphone under Settings → Privacy & security → Microphone for desktop apps, then reload this page.';
			}
			if (/Macintosh|Mac OS X/iu.test(agent)) {
				return 'Allow the microphone under System Settings → Privacy & Security → Microphone for DeepSeek Harness, then reload this page.';
			}
			if (/Linux/iu.test(agent)) {
				return 'Allow microphone access for this page in the browser or desktop settings, then reload this page.';
			}
			return 'Allow microphone access for this page, then reload.';
		}

		/**
		 * One sentence for a failed microphone start, per platform and cause.
		 * @param {string | undefined} kind - failure kind from the capture.
		 * @returns {string} actionable message.
		 */
		function microphoneProblem(kind) {
			if (kind === 'permission') return `Microphone access is blocked. ${platformHint()}`;
			if (kind === 'device') return 'No input device was found. Choose one under Settings → General → Voice input (Gemini).';
			if (kind === 'busy') return 'The microphone is in use by another application. Close it, then press the microphone again.';
			if (kind === 'unavailable') return 'This page cannot capture audio. Reload the page and try again.';
			if (kind === 'decode') return 'The recording could not be decoded. Try again.';
			return '';
		}

		/**
		 * The one microphone stream this page keeps.
		 *
		 * A desktop shell may show its permission prompt for every
		 * `getUserMedia` call, which made each microphone click ask again.
		 * Acquiring once and reusing the live stream is the only behaviour a
		 * page can guarantee on macOS, Windows and Linux alike; the device is
		 * released when the page unloads or the track ends.
		 */
		const mic = { stream: null, generation: 0, deviceId: '', opened: 0, listeners: new Set() };

		/**
		 * Device chosen in this page when the Host could not store it. Chromium
		 * hides device names and ids until the origin holds a microphone grant,
		 * so the picker is refreshed whenever a stream is opened.
		 */
		let deviceFallback = '';

		/** The device to capture from: the stored setting, else this page's choice. */
		function chosenDevice(stored) {
			const configured = typeof stored === 'string' ? stored : '';
			return configured !== '' ? configured : deviceFallback;
		}

		function releaseMic() {
			mic.generation += 1;
			const stream = mic.stream;
			mic.stream = null;
			mic.deviceId = '';
			if (stream !== null) for (const track of stream.getTracks()) track.stop();
		}

		async function acquireMic(deviceId) {
			const want = typeof deviceId === 'string' ? deviceId : '';
			const usable = mic.stream !== null && mic.stream.getAudioTracks().some(track => track.readyState === 'live');
			if (usable && mic.deviceId === want) return mic.stream;
			if (!usable) releaseMic();
			const generation = ++mic.generation;
			const devices = navigator.mediaDevices;
			if (devices === undefined || typeof devices.getUserMedia !== 'function') throw captureFailure('unavailable');
			const chosen = want !== '';
			const mapFailure = (error) => {
				const name = error !== null && typeof error === 'object' ? error.name : '';
				if (name === 'NotAllowedError' || name === 'SecurityError') return captureFailure('permission');
				if (name === 'NotFoundError' || name === 'OverconstrainedError') return captureFailure('device');
				if (name === 'NotReadableError' || name === 'AbortError') return captureFailure('busy');
				return captureFailure('unavailable');
			};
			// Speech processing suits a live microphone; a device the person picked
			// on purpose (a loopback, an interface) is passed through.
			const plain = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
			let stream;
			try {
				stream = await devices.getUserMedia({
					audio: chosen
						? { deviceId: { exact: want }, echoCancellation: false, noiseSuppression: false, autoGainControl: false }
						: plain,
					video: false,
				});
			} catch (error) {
				const name = error !== null && typeof error === 'object' ? error.name : '';
				// A stored id can go stale (Chromium rotates ids, a device is
				// unplugged). Falling back to the default beats a dead end, and the
				// console explains why the chosen device was not used.
				if (!chosen || (name !== 'NotFoundError' && name !== 'OverconstrainedError')) throw mapFailure(error);
				try {
					console.warn('[dsh-voice-gemini] the chosen input is unavailable, using the default device');
					stream = await devices.getUserMedia({ audio: plain, video: false });
				} catch (second) {
					throw mapFailure(second);
				}
			}
			if (generation !== mic.generation) {
				for (const track of stream.getTracks()) track.stop();
				throw captureFailure('cancelled');
			}
			if (mic.stream !== null && mic.stream !== stream) {
				for (const track of mic.stream.getTracks()) track.stop();
			}
			mic.stream = stream;
			mic.deviceId = want;
			mic.opened += 1;
			try {
				console.info(`[dsh-voice-gemini] microphone opened #${mic.opened} (${want === '' ? 'default device' : want})`);
			} catch {
				/* logging is best-effort */
			}
			for (const listener of mic.listeners) {
				try {
					listener();
				} catch {
					/* a refresh failure is not a recording failure */
				}
			}
			for (const track of stream.getAudioTracks()) {
				track.addEventListener('ended', () => { if (mic.stream === stream) releaseMic(); }, { once: true });
			}
			return stream;
		}

		/**
		 * Encode mono floating-point samples as PCM16 WAV.
		 * @param {Float32Array} samples - 16 kHz mono samples.
		 * @returns {Uint8Array} complete WAV bytes.
		 */
		function wrapPcm(pcm) {
			const bytes = new Uint8Array(44 + pcm.length);
			const view = new DataView(bytes.buffer);
			const text = (at, value) => {
				for (let index = 0; index < value.length; index++) bytes[at + index] = value.charCodeAt(index);
			};
			text(0, 'RIFF'); view.setUint32(4, bytes.length - 8, true);
			text(8, 'WAVE'); text(12, 'fmt '); view.setUint32(16, 16, true);
			view.setUint16(20, 1, true); view.setUint16(22, 1, true);
			view.setUint32(24, 16000, true); view.setUint32(28, 32000, true);
			view.setUint16(32, 2, true); view.setUint16(34, 16, true);
			text(36, 'data'); view.setUint32(40, pcm.length, true);
			bytes.set(pcm, 44);
			return bytes;
		}

		function encodeWave(samples) {
			const pcm = new Uint8Array(samples.length * 2);
			const view = new DataView(pcm.buffer);
			for (let index = 0; index < samples.length; index++) {
				const value = Math.max(-1, Math.min(1, samples[index]));
				view.setInt16(index * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true);
			}
			return wrapPcm(pcm);
		}

		/**
		 * Chunked base64 of a byte array.
		 * @param {Uint8Array} bytes - recording.
		 * @returns {string} base64 without a data-URL prefix.
		 */
		function toBase64(bytes) {
			let text = '';
			for (let offset = 0; offset < bytes.length; offset += 8192) {
				text += String.fromCharCode.apply(null, bytes.subarray(offset, offset + 8192));
			}
			return btoa(text);
		}

		function pcmLevel(bytes) {
			const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
			let sum = 0;
			for (let index = 0; index + 1 < bytes.length; index += 2) sum += (view.getInt16(index, true) / 32768) ** 2;
			return bytes.length === 0 ? 0 : Math.sqrt(sum * 2 / bytes.length);
		}

		function joinPcm(chunks, maxBytes = Infinity) {
			const size = Math.min(maxBytes, chunks.reduce((total, chunk) => total + chunk.length, 0));
			const pcm = new Uint8Array(size);
			let offset = 0;
			for (const chunk of chunks) {
				const part = chunk.subarray(0, size - offset);
				pcm.set(part, offset);
				offset += part.length;
				if (offset === size) break;
			}
			return pcm;
		}

		/** Gate 20 ms frames, keeping speech onset and enough release for Gemini's turn boundary. */
		function createNoiseGate(threshold, onAudio, onPause = () => {}) {
			const frameBytes = 640;
			let tail = new Uint8Array(0);
			let pending = [];
			let voiced = 0;
			let quiet = 0;
			let open = false;
			let rejected = 0;
			const emit = frames => { if (frames.length > 0) onAudio(joinPcm(frames)); };
			return {
				push(chunk) {
					const bytes = tail.length ? joinPcm([tail, chunk]) : chunk;
					const accepted = [];
					let offset = 0;
					for (; offset + frameBytes <= bytes.length; offset += frameBytes) {
						const frame = bytes.subarray(offset, offset + frameBytes);
						const speech = pcmLevel(frame) >= threshold;
						quiet = speech ? 0 : quiet + 1;
						if (open) {
							accepted.push(frame);
							if (quiet >= 18) {
								emit(accepted.splice(0));
								onPause();
								open = false;
								quiet = 0;
							}
							continue;
						}
						pending.push(frame);
						if (speech) voiced += 1;
						if (quiet >= 5) {
							rejected += pending.length - 5;
							pending = pending.slice(-5);
							voiced = 0;
						}
						if (voiced >= 15) {
							accepted.push(...pending);
							pending = [];
							voiced = 0;
							open = true;
						}
					}
					tail = bytes.slice(offset);
					emit(accepted);
				},
				finish() {
					if (open && tail.length) emit([tail]);
					rejected += pending.length;
					pending = [];
					tail = new Uint8Array(0);
				},
				rejected: () => rejected,
			};
		}

		/** Native PCM arrives from the authenticated Host through a short-lived capture lease. */
		function createSystemCapture(onChunk, onError) {
			let id = null;
			let ended = false;
			let timer = 0;
			let level = 0;
			let read = Promise.resolve();
			const post = (path, body) => call(path, { method: 'POST', body: JSON.stringify(body) });
			const receive = async () => {
				const answer = await post('/system/read', { id });
				if (ended) return answer.ready;
				const bytes = Uint8Array.from(atob(answer.audioBase64), char => char.charCodeAt(0));
				level = pcmLevel(bytes);
				if (bytes.length > 0) onChunk(bytes);
				return answer.ready;
			};
			const poll = () => {
				timer = window.setTimeout(() => {
					if (ended) return;
					read = receive().then(() => { if (!ended) poll(); }, error => { if (!ended) onError(error); });
				}, 150);
			};
			const dispose = async () => {
				ended = true;
				clearTimeout(timer);
				if (id !== null) await post('/system/stop', { id }).catch(() => undefined);
			};
			const start = async () => {
				const answer = await post('/system/start', {});
				id = answer.id;
				const deadline = Date.now() + 60_000;
				while (!ended && Date.now() < deadline) {
					if (await receive()) { if (!ended) poll(); return; }
					await new Promise(resolve => setTimeout(resolve, 200));
				}
				if (ended) { await dispose(); throw captureFailure('cancelled'); }
				throw new Error('System audio did not start. Check the Host’s audio recording permission and output device.');
			};
			const stop = async () => {
				clearTimeout(timer);
				try {
					await read;
					clearTimeout(timer);
					if (id !== null && !ended) await receive();
				} finally { await dispose(); }
			};
			return { start, stop, dispose, level: () => level };
		}

		function meetingSlices(pcm, threshold, maxSeconds) {
			const frameBytes = 640;
			const limit = Math.max(frameBytes, Math.floor(maxSeconds * 32000 / frameBytes) * frameBytes);
			const slices = [];
			let start = -1;
			let lastVoice = -1;
			let previousEnd = 0;
			for (let offset = 0; offset < pcm.length; offset += frameBytes) {
				const end = Math.min(pcm.length, offset + frameBytes);
				if (pcmLevel(pcm.subarray(offset, end)) >= threshold) {
					if (start === -1) start = Math.max(previousEnd, offset - 5 * frameBytes);
					lastVoice = end;
				}
				if (start === -1) continue;
				const capped = end - start >= limit;
				const pause = end - lastVoice >= (end - start >= 5 * 32000 ? 32 : 60) * frameBytes;
				if (capped || pause || end === pcm.length) {
					previousEnd = capped ? end : Math.min(end, lastVoice + 5 * frameBytes);
					slices.push({ start, bytes: pcm.subarray(start, previousEnd) });
					start = -1;
				}
			}
			return slices;
		}

		async function decodeMeetingFile(file) {
			if (file.size === 0 || file.size > 200 * 1024 * 1024) throw new Error('Choose an audio file smaller than 200 MiB.');
			// Decoding at the target rate avoids retaining the original multichannel sample rate.
			const context = new OfflineAudioContext(1, 1, 16000);
			const audio = await context.decodeAudioData(await file.arrayBuffer());
			if (audio.duration > MEETING_SECONDS) throw new Error('Meeting files may be up to 20 minutes long.');
			if (audio.numberOfChannels === 1) return encodeWave(audio.getChannelData(0)).subarray(44);
			const mix = new OfflineAudioContext(1, audio.length, 16000);
			const source = mix.createBufferSource();
			source.buffer = audio;
			source.connect(mix.destination);
			source.start();
			return encodeWave((await mix.startRendering()).getChannelData(0)).subarray(44);
		}

		/**
		 * Continuous capture for the real-time model: microphone → 16 kHz mono
		 * PCM16, in ~200 ms slices, handed to `onChunk` as they are ready.
		 *
		 * MediaRecorder cannot be used here: this path needs raw samples as they
		 * arrive, not a container that only decodes once. A ScriptProcessor with
		 * linear resampling is the smallest reliable way to get them.
		 * @param {(bytes: Uint8Array) => void} onChunk - one slice of PCM16.
		 * @returns {object} start/stop/dispose/level/seconds.
		 */
		function createLiveCapture(deviceId, onChunk, onError) {
			let stream = null;
			let context = null;
			let source = null;
			let processor = null;
			let sink = null;
			let disposed = false;
			let levelValue = 0;

			// Fractional read position carried across audio blocks so resampling
			// has no drift: 48 kHz needs exactly three input samples per output.
			let phase = 0;
			const pending = [];

			const flush = () => {
				if (pending.length === 0) return;
				const bytes = new Uint8Array(pending.length * 2);
				const view = new DataView(bytes.buffer);
				for (let index = 0; index < pending.length; index++) {
					const value = Math.max(-1, Math.min(1, pending[index]));
					view.setInt16(index * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true);
				}
				pending.length = 0;
				try {
					onChunk(bytes);
				} catch {
					/* the caller reports its own failures */
				}
			};

			const onAudio = (event) => {
				if (disposed) return;
				const input = event.inputBuffer;
				const frames = input.length;
				let mono;
				if (input.numberOfChannels <= 1) {
					mono = input.getChannelData(0);
				} else {
					mono = new Float32Array(frames);
					for (let channel = 0; channel < input.numberOfChannels; channel++) {
						const data = input.getChannelData(channel);
						for (let index = 0; index < frames; index++) mono[index] += data[index] / input.numberOfChannels;
					}
				}
				let sum = 0;
				for (let index = 0; index < frames; index++) sum += mono[index] * mono[index];
				levelValue = Math.sqrt(sum / frames);
				const step = (context === null ? 48000 : context.sampleRate) / 16000;
				let cursor = phase;
				while (cursor < frames) {
					const lower = Math.floor(cursor);
					const fraction = cursor - lower;
					const a = mono[lower] ?? 0;
					const b = mono[Math.min(lower + 1, frames - 1)] ?? a;
					pending.push(a + (b - a) * fraction);
					cursor += step;
				}
				phase = cursor - frames;
				// 200 ms slices: small enough for the draft to grow while speaking,
				// large enough not to flood one HTTP round trip per audio block.
				if (pending.length >= 3200) flush();
			};

			const dispose = async (keepLast = false) => {
				if (disposed) return;
				disposed = true;
				if (keepLast) flush();
				try {
					if (processor !== null) processor.disconnect();
					if (source !== null) source.disconnect();
					if (sink !== null) sink.disconnect();
				} catch {
					/* a disconnected graph is already released */
				}
				processor = null;
				source = null;
				sink = null;
				if (stream !== null && stream !== mic.stream) {
					for (const track of stream.getTracks()) track.stop();
				}
				stream = null;
				const closing = context;
				context = null;
				if (closing !== null && closing.state !== 'closed') {
					try {
						await closing.close();
					} catch {
						/* closing a suspended context is best effort */
					}
				}
			};

			const start = async () => {
				const shared = await acquireMic(deviceId);
				if (disposed) throw captureFailure('cancelled');
				// A clone shares the device without sharing track state: this capture
				// can stop its tracks on dispose while the cached stream stays usable.
				stream = typeof shared.clone === 'function' ? shared.clone() : shared;
				for (const track of stream.getAudioTracks()) {
					track.addEventListener('ended', () => { if (!disposed) onError(captureFailure('device')); }, { once: true });
				}
				try {
					context = new (window.AudioContext || window.webkitAudioContext)();
					source = context.createMediaStreamSource(stream);
					processor = context.createScriptProcessor(4096, 1, 1);
					sink = context.createGain();
					sink.gain.value = 0;
					processor.addEventListener('audioprocess', onAudio);
					source.connect(processor);
					processor.connect(sink);
					sink.connect(context.destination);
					await context.resume();
				} catch (error) {
					await dispose();
					throw captureFailure('unavailable');
				}
			};

			return {
				start,
				stop: () => dispose(true),
				dispose,
				level: () => levelValue,
			};
		}

		// ------------------------------------------------------------------
		// Icons
		// ------------------------------------------------------------------

		function micIcon(size) {
			return h('svg', {
				width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
				stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
				'aria-hidden': true, focusable: 'false',
			},
			h('path', { d: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z' }),
			h('path', { d: 'M5.5 11a6.5 6.5 0 0 0 13 0' }),
			h('path', { d: 'M12 17.5V21M8.5 21h7' }));
		}

		function stopIcon(size) {
			return h('svg', { width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': true, focusable: 'false' },
				h('rect', { x: 6, y: 6, width: 12, height: 12, rx: 2.5, fill: 'currentColor' }));
		}

		function closeIcon(size) {
			return h('svg', {
				width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
				stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round',
				'aria-hidden': true, focusable: 'false',
			},
			h('path', { d: 'M7 7l10 10M17 7L7 17' }));
		}

		// ------------------------------------------------------------------
		// Composer control
		// ------------------------------------------------------------------

		/** `mm:ss` for the recording clock. */
		function clock(seconds, ceil = false) {
			const total = Math.max(0, ceil ? Math.ceil(seconds) : Math.floor(seconds));
			return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
		}

		/**
		 * The tool-row microphone: idle button, live capture row, transcription
		 * row, and the inline key form when no key is configured yet.
		 * @param {object} props - slot props plus this row's inject face.
		 * @returns {object} element tree.
		 */
		function VoiceActivity(props) {
			const status = useStatus();
			const inputActions = props.inputActions;
			const locked = props.locked === true;
			const root = React.useRef(null);
			const active = React.useRef(null);
			const shortcutHeld = React.useRef(false);
			const systemKeys = React.useRef(null);
			const shortcutActions = React.useRef(null);
			const revision = React.useRef(0);
			const fileInput = React.useRef(null);
			const confirmButton = React.useRef(null);
			const onActiveChange = props.onActiveChange;
			const [phase, setPhase] = React.useState('idle');
			const [elapsed, setElapsed] = React.useState(0);
			const [levels, setLevels] = React.useState([]);
			const [livePhrases, setLivePhrases] = React.useState(0);
			const [message, setMessage] = React.useState('');
			const [pending, setPending] = React.useState(null);
			const [keyDraft, setKeyDraft] = React.useState('');
			const [note, setNote] = React.useState('');
			const [busy, setBusy] = React.useState(false);
			const [mode, setMode] = React.useState('dictation');
			const [translate, setTranslate] = React.useState(false);
			const [source, setSource] = React.useState(null);
			const [confirmation, setConfirmation] = React.useState(null);
			const [transcript, setTranscript] = React.useState('');
			const [summary, setSummary] = React.useState('');
			const [rejected, setRejected] = React.useState(0);
			const [shortcutState, setShortcutState] = React.useState('off');
			const expanded = phase !== 'idle';

			React.useEffect(() => { if (store.value === null) void refresh(); }, []);
			React.useLayoutEffect(() => {
				onActiveChange?.(expanded);
				return () => { onActiveChange?.(false); };
			}, [expanded, onActiveChange]);

			const post = (path, body, signal) => call(path, { method: 'POST', body: JSON.stringify(body), signal });
			const release = run => {
				if (run?.device !== SYSTEM_DEVICE && (store.value?.holdMic !== true || document.hidden)) releaseMic();
			};
			const stopTimers = run => {
				clearInterval(run.ticker);
				clearTimeout(run.limit);
			};
			const dropLive = run => {
				if (run.liveId) {
					const id = run.liveId;
					run.liveId = null;
					void post('/live/cancel', { id }).catch(() => undefined);
				}
			};

			const reset = React.useCallback(() => {
				const run = active.current;
				revision.current += 1;
				active.current = null;
				shortcutHeld.current = false;
				if (run) {
					stopTimers(run);
					run.controller.abort();
					void run.capture?.dispose().catch(() => undefined);
					dropLive(run);
					if (run.command?.token) {
						void post('/command', { token: run.command.token, sessionId: run.sessionId, cancel: true }).catch(() => undefined);
					}
					release(run);
				}
				setConfirmation(null);
				setBusy(false);
				setTranscript('');
				setSummary('');
				setPending(null);
				setNote('');
				setMessage('');
				setPhase('idle');
			}, []);

			const disarmShortcut = React.useCallback(() => {
				const listener = systemKeys.current;
				systemKeys.current = null;
				listener?.controller.abort();
				setShortcutState('off');
			}, []);

			React.useLayoutEffect(() => () => {
				reset();
				disarmShortcut();
			}, [props.sessionId, reset, disarmShortcut]);

			React.useEffect(() => {
				if (status?.shortcutScope === 'system' && ['hold', 'toggle'].includes(status.shortcutMode)) return;
				if (active.current?.global) reset();
				disarmShortcut();
			}, [status?.shortcutScope, status?.shortcutMode, disarmShortcut, reset]);
			React.useEffect(() => {
				if (phase === 'confirm') confirmButton.current?.focus();
			}, [phase]);

			function createRun(current, selectedMode, fromFile = false) {
				const device = source === SYSTEM_DEVICE ? SYSTEM_DEVICE : source === 'microphone' && current.inputDevice === SYSTEM_DEVICE
					? '' : chosenDevice(current.inputDevice);
				const bytes = Number.isFinite(current.maxAudioBytes) ? current.maxAudioBytes : 8 * 1024 * 1024;
				const duration = Number.isFinite(current.maxDurationSeconds) ? current.maxDurationSeconds : FALLBACK_MAX_SECONDS;
				const meeting = selectedMode === 'meeting';
				const cap = meeting ? MEETING_SECONDS : Math.max(0, Math.min(duration, (bytes - 44) / 32000));
				return {
					current, selectedMode, device, cap, bytes, duration,
					translate: selectedMode === 'dictation' && translate,
					fromFile, sessionId: props.sessionId,
					span: inputActions.captureInsertion?.(),
					controller: new AbortController(), stage: 'starting',
					pcm: [], total: 0, chunksInFlight: 0, liveId: null, chain: Promise.resolve(),
					hadDelta: false, blocked: false, failure: null,
				};
			}

			function adopt(run, startPhase) {
				active.current = run;
				setPending(null);
				setMessage('');
				setNote('');
				setTranscript('');
				setSummary('');
				setConfirmation(null);
				setElapsed(0);
				setLevels([]);
				setLivePhrases(0);
				setRejected(0);
				setPhase(startPhase);
			}

			function fail(run, error) {
				if (active.current !== run) return;
				reset();
				setMessage(microphoneProblem(error?.kind) || describe(error));
				setPhase('note');
			}

			function insert(run, value) {
				if (!value) return false;
				const accepted = run.span && inputActions.insertText?.(value, run.span) === true;
				if (accepted) run.span = inputActions.captureInsertion?.();
				return accepted;
			}

			function liveDelta(run, delta) {
				if (active.current !== run || typeof delta !== 'string' || delta === '') return;
				const text = run.hadDelta ? delta : delta.trimStart();
				run.hadDelta = true;
				setLivePhrases(count => count + 1);
				if (!run.blocked && insert(run, text)) return;
				run.blocked = true;
				setPending(previous => (previous ?? '') + text);
				setMessage('The draft changed. The remaining transcript is ready to copy or insert.');
			}

			function endBatch(run, answer) {
				const command = answer.command;
				if (command) {
					run.command = command;
					run.stage = 'confirm';
					setConfirmation(command);
					setPhase('confirm');
					return;
				}
				const text = answer.edit ?? answer.text;
				if (!text) {
					setMessage(run.device === SYSTEM_DEVICE
						? 'No speech was recognised. Check playback and the Host’s system audio permission.'
						: run.gate ? `No speech recognised. ${run.gate.rejected()} quiet frames skipped.` : 'No speech was recognised.');
					setPhase('note');
				} else if (insert(run, text)) {
					const fallback = answer.fallbackFrom || run.failure;
					if (fallback) {
						setMessage(`Inserted using fallback model ${answer.model}.`);
						setPhase('note');
					} else setPhase('idle');
				} else {
					setPending(text);
					setMessage('The draft changed. The transcript is ready to copy or insert.');
					setPhase('note');
				}
				active.current = null;
			}

			function upload(run, pcm, mode = run.selectedMode, model) {
				return post('/transcribe', {
					audioBase64: toBase64(wrapPcm(pcm)), translate: run.translate,
					mode, model, sessionId: run.sessionId,
				}, run.controller.signal);
			}

			function startRealtime(run) {
				run.open = post('/live/start', { streaming: true, model: run.current.model }, run.controller.signal).then(result => {
					run.liveId = result.id;
					if (active.current !== run) dropLive(run);
				}).catch(error => { run.failure = error; });
			}

			function acceptAudio(run, bytes) {
				if (active.current !== run) return;
				const remaining = Math.floor(run.cap * 16000) * 2 - run.total;
				const chunk = bytes.subarray(0, Math.max(0, remaining));
				if (!chunk.length) return;
				run.total += chunk.length;
				if (!run.stream || run.current.fallbackModel) run.pcm.push(chunk);
				if (!run.stream || run.failure) return;
				if (!run.open) startRealtime(run);
				queueRealtime(run, { audioBase64: toBase64(chunk) });
			}

			function queueRealtime(run, body) {
				if (active.current !== run || !run.open || run.failure) return;
				if (run.chunksInFlight >= 100) {
					run.failure = new Error('The realtime connection is falling behind.');
					dropLive(run);
					return;
				}
				run.chunksInFlight += 1;
				run.chain = run.chain.then(async () => {
					await run.open;
					if (active.current !== run || run.failure || !run.liveId) return;
					const answer = await post('/live/chunk', { id: run.liveId, ...body }, run.controller.signal);
					liveDelta(run, answer.delta);
				}).catch(error => { run.failure ||= error; }).finally(() => { run.chunksInFlight -= 1; });
			}

			async function getStatus() {
				const snapshot = store.value;
				return snapshot?.ok ? snapshot : refresh();
			}

			async function start(trigger = 'button') {
				if (locked || active.current || phase === 'starting') return;
				const generation = revision.current;
				const current = await getStatus();
				if (generation !== revision.current || locked || active.current || (['hold', 'global-hold'].includes(trigger) && !shortcutHeld.current) || root.current?.isConnected !== true) return;
				if (!current?.ok || current.api !== HOST_API) {
					setMessage(current?.ok ? 'Restart DSH and reload the page to update the Voice Gemini Host.' : current?.error || 'The Host is unreachable.');
					setPhase('note');
					return;
				}
				if (!current.configured) { setPhase('setup'); return; }
				const run = createRun(current, mode);
				run.global = trigger.startsWith('global-');
				run.stream = current.live && mode === 'dictation' && !translate && !current.textCommands;
				run.gate = current.noiseGate && mode !== 'meeting' ? createNoiseGate(current.noiseThreshold, bytes => acceptAudio(run, bytes), () => queueRealtime(run, { pause: true })) : null;
				const onAudio = bytes => { if (run.gate) run.gate.push(bytes); else acceptAudio(run, bytes); };
				const onError = error => fail(run, error);
				run.capture = run.device === SYSTEM_DEVICE
					? createSystemCapture(onAudio, onError)
					: createLiveCapture(run.device, onAudio, onError);
				run.stopOnReady = false;
				adopt(run, 'starting');
				try {
					await run.capture.start();
					if (active.current !== run) { await run.capture.dispose(); return; }
					run.started = Date.now();
					run.lastVoice = run.started;
					run.stage = 'recording';
					setPhase('recording');
					run.ticker = setInterval(() => {
						const now = Date.now();
						const level = run.capture.level();
						setElapsed((now - run.started) / 1000);
						setLevels(history => [...history.slice(-27), level]);
						if (run.gate) setRejected(run.gate.rejected());
						if (run.gate && run.liveId && run.chunksInFlight === 0) queueRealtime(run, {});
						const threshold = run.gate ? run.current.noiseThreshold : VOICE_RMS;
						if (level >= threshold) run.lastVoice = now;
						if (run.selectedMode !== 'meeting' && run.current.silenceStopSeconds > 0 &&
							now - run.lastVoice >= run.current.silenceStopSeconds * 1000) void finish(run);
					}, 120);
					run.limit = setTimeout(() => { void finish(run); }, run.cap * 1000);
					if (run.stopOnReady) void finish(run);
				} catch (error) {
					fail(run, error);
				}
			}

			async function sendSummary(run, markdown) {
				setMessage('Summarizing with the DSH model…');
				const result = await post('/meeting/summary', { sessionId: run.sessionId, markdown }, run.controller.signal);
				if (active.current === run) {
					setSummary(result.summary);
					setMessage('Meeting notes ready.');
				}
			}

			async function finishMeeting(run, pcm, autoSummary = false) {
				const maxPart = Math.min(30, run.duration, (run.bytes - 44) / 32000);
				if (maxPart < 1) throw new Error('The Host audio limit is too low to transcribe a meeting.');
				const segments = meetingSlices(pcm, run.current.noiseGate ? run.current.noiseThreshold : 0.006, maxPart);
				const lines = [];
				for (const [index, segment] of segments.entries()) {
					if (active.current !== run) return;
					setMessage(`Transcribing meeting segment ${index + 1} of ${segments.length}…`);
					try {
						const result = await upload(run, segment.bytes, 'meeting');
						if (active.current !== run) return;
						if (result.text) lines.push(`**[${clock(segment.start / 32000)}–${clock((segment.start + segment.bytes.length) / 32000, true)}]** ${result.text}`);
					} catch (error) {
						if (active.current !== run) return;
						const partial = lines.length ? `# Meeting transcript (partial)\n\n${lines.join('\n\n')}\n` : '';
						setTranscript(partial);
						setMessage(describe(error));
						setPhase(partial ? 'meeting' : 'note');
						active.current = null;
						return;
					}
				}
				if (active.current !== run) return;
				if (!lines.length) { endBatch(run, { text: '' }); return; }
				const markdown = `# Meeting transcript\n\n${lines.join('\n\n')}\n`;
				setTranscript(markdown);
				setMessage('Meeting transcript ready.');
				if (autoSummary) {
					try {
						await sendSummary(run, markdown);
					} catch (error) {
						if (active.current === run) setMessage(describe(error));
					}
				}
				if (active.current !== run) return;
				active.current = null;
				setPhase('meeting');
			}

			async function finish(run = active.current) {
				if (!run || run.stage !== 'recording' || active.current !== run) return;
				run.stage = 'sending';
				stopTimers(run);
				setPhase('sending');
				try {
					await run.capture.stop();
					release(run);
					if (active.current !== run) return;
					run.gate?.finish();
					if (run.selectedMode === 'meeting') {
						await finishMeeting(run, joinPcm(run.pcm));
						return;
					}
					if (run.stream && run.total > 0) {
						await run.chain;
						if (active.current !== run) return;
						if (!run.failure && run.liveId) {
							try {
								const answer = await post('/live/finish', { id: run.liveId }, run.controller.signal);
								run.liveId = null;
								if (active.current !== run) return;
								liveDelta(run, answer.delta);
							} catch (error) { run.failure = error; }
						}
						if (run.hadDelta) {
							dropLive(run);
							active.current = null;
							if (run.failure) setMessage(describe(run.failure));
							setPhase(run.blocked || run.failure ? 'note' : 'idle');
							return;
						}
					}
					if (run.total === 0 || (run.stream && !run.failure)) {
						dropLive(run);
						endBatch(run, { text: '' });
						return;
					}
					if (run.failure && !run.current.fallbackModel) throw run.failure;
					if (run.stream && run.failure) dropLive(run);
					const answer = await upload(run, joinPcm(run.pcm), undefined,
						run.stream ? run.current.fallbackModel : run.current.live ? 'gemini-3.5-transcribe' : run.current.model);
					if (active.current === run) endBatch(run, answer);
				} catch (error) { fail(run, error); }
			}

			async function importMeeting(file) {
				if (!file || locked || active.current) return;
				const generation = revision.current;
				const current = await getStatus();
				if (generation !== revision.current || active.current || root.current?.isConnected !== true) return;
				if (!current?.ok || current.api !== HOST_API) { setMessage('Restart DSH or check the Host connection.'); setPhase('note'); return; }
				if (!current.configured) { setPhase('setup'); return; }
				const run = createRun(current, 'meeting', true);
				run.stage = 'sending';
				adopt(run, 'sending');
				try {
					const pcm = await decodeMeetingFile(file);
					if (active.current === run) await finishMeeting(run, pcm, true);
				} catch (error) { fail(run, error); }
			}

			async function confirm() {
				const run = active.current;
				if (!run || run.stage !== 'confirm' || locked || run.sessionId !== props.sessionId) return;
				const command = run.command;
				run.stage = 'sending';
				setConfirmation(null);
				setPhase('sending');
				try {
					if (command.action === 'send') {
						const span = inputActions.captureInsertion?.();
						if (!span || !run.span || span.draftRev !== run.span.draftRev || typeof inputActions.submit !== 'function') {
							throw new Error('The draft changed. Review it and use the composer Send button.');
						}
						inputActions.submit();
						if (active.current === run) { active.current = null; setPhase('idle'); }
						return;
					}
					const result = await post('/command', { token: command.token, sessionId: run.sessionId, confirmed: true }, run.controller.signal);
					if (active.current !== run) return;
					active.current = null;
					setMessage(result.message);
					setNote(result.output || '');
					setPhase('note');
				} catch (error) { fail(run, error); }
			}

			async function summarize() {
				if (active.current || locked) return;
				const run = { sessionId: props.sessionId, controller: new AbortController() };
				active.current = run;
				setBusy(true);
				try {
					await sendSummary(run, transcript);
				} catch (error) {
					if (active.current === run) setMessage(describe(error));
				} finally {
					if (active.current === run) { active.current = null; setBusy(false); }
				}
			}

			const meetingMarkdown = summary ? `# Meeting notes\n\n${summary}\n\n---\n\n# Timestamped transcript\n${transcript.slice(transcript.indexOf('\n'))}` : transcript;

			function downloadMeeting() {
				const url = URL.createObjectURL(new Blob([meetingMarkdown], { type: 'text/markdown;charset=utf-8' }));
				const link = document.createElement('a');
				link.href = url;
				link.download = summary ? 'meeting-notes.md' : 'meeting-transcript.md';
				link.click();
				window.setTimeout(() => URL.revokeObjectURL(url), 1000);
			}

			function releaseShortcut() {
				if (!shortcutHeld.current) return;
				shortcutHeld.current = false;
				const run = active.current;
				if (run?.stage === 'recording') void finish(run);
				else if (run?.stage === 'starting') run.stopOnReady = true;
			}

			shortcutActions.current = {
				down() {
					const shortcut = status?.shortcutMode;
					if (locked || !['hold', 'toggle'].includes(shortcut)) return;
					const run = active.current;
					if (phase === 'idle') {
						shortcutHeld.current = shortcut === 'hold';
						void start(`global-${shortcut}`);
					} else if (shortcut === 'toggle' && run?.stage === 'recording' && run.global) void finish(run);
					else if (shortcut === 'toggle' && run?.stage === 'starting' && run.global) run.stopOnReady = true;
				},
				up: releaseShortcut,
			};

			async function toggleSystemShortcut() {
				if (systemKeys.current) {
					if (active.current?.global) reset();
					disarmShortcut();
					return;
				}
				const listener = { controller: new AbortController() };
				systemKeys.current = listener;
				setShortcutState('starting');
				const owned = () => systemKeys.current === listener;
				try {
					const response = await fetch(endpoint('/shortcut/listen'), {
						method: 'POST', credentials: 'same-origin', signal: listener.controller.signal,
					});
					if (!response.ok) throw new Error((await response.json()).message || 'The Host could not register the system shortcut.');
					if (!response.body) throw new Error('The system shortcut stream is unavailable.');
					const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
					let buffer = '';
					try {
						while (owned()) {
							const { done, value } = await reader.read();
							if (!owned()) return;
							if (done) throw new Error('The Host closed the system shortcut.');
							buffer += value;
							if (buffer.length > 10000) throw new Error('The shortcut listener sent an invalid event.');
							const lines = buffer.split('\n');
							buffer = lines.pop();
							for (const line of lines) {
								if (!line) continue;
								const event = JSON.parse(line);
								if (event.type === 'error') throw new Error(event.message);
								if (event.type === 'ready') setShortcutState('armed');
								else if (event.type === 'down') shortcutActions.current.down();
								else if (event.type === 'up') shortcutActions.current.up();
							}
						}
					} finally { reader.releaseLock(); }
				} catch (error) {
					if (!owned()) return;
					if (active.current?.global) reset();
					disarmShortcut();
					setMessage(describe(error));
					setPhase('note');
				}
			}

			React.useEffect(() => {
				const inComposer = target => {
					const card = root.current?.closest('[data-composer-card]');
					return card && target instanceof Element && target.closest('[data-composer-card]') === card;
				};
				const trigger = (keys, target, consume) => {
					const shortcut = status?.shortcutMode;
					if (systemKeys.current || !inComposer(target) || !['hold', 'toggle'].includes(shortcut) || locked ||
						keys.defaultPrevented || keys.composing || keys.repeat || keys.code !== 'F9' ||
						!keys.control || !keys.shift || keys.alt || keys.meta) return;
					const run = active.current;
					if (phase === 'idle') {
						consume();
						shortcutHeld.current = shortcut === 'hold';
						void start(shortcut);
					} else if (shortcut === 'toggle' && run?.stage === 'recording') {
						consume();
						void finish(run);
					} else if (shortcut === 'toggle' && run?.stage === 'starting') {
						consume();
						run.stopOnReady = true;
					}
				};
				const shortcuts = props.shortcuts;
				const observesDSH = typeof shortcuts?.observeFixedInput === 'function';
				const disposeShortcut = observesDSH ? shortcuts.observeFixedInput(input => {
					if (input.type === 'keydown' && input.context.modal === null) {
						trigger(input.gesture, input.context.target, input.consume);
					}
				}) : null;
				const onKey = event => {
					if (event.key === 'Escape' && phase !== 'idle' && inComposer(event.target)) {
						event.preventDefault();
						reset();
						return;
					}
					if (!observesDSH) trigger({
						code: event.code, control: event.ctrlKey, shift: event.shiftKey, alt: event.altKey, meta: event.metaKey,
						repeat: event.repeat, composing: event.isComposing || event.getModifierState('AltGraph'),
						defaultPrevented: event.defaultPrevented,
					}, event.target, () => event.preventDefault());
				};
				const onKeyUp = event => {
					if (!systemKeys.current && event.code === 'F9') releaseShortcut();
				};
				const onBlur = () => {
					const run = active.current;
					if (run?.global || systemKeys.current && shortcutHeld.current) return;
					shortcutHeld.current = false;
					const stage = run?.stage;
					if (stage === 'recording' || stage === 'starting' || stage === 'confirm') reset();
					else if (document.hidden && mic.stream !== null) releaseMic();
				};
				const onVisibility = () => { if (document.hidden) onBlur(); };
				document.addEventListener('keydown', onKey);
				document.addEventListener('keyup', onKeyUp, true);
				document.addEventListener('visibilitychange', onVisibility);
				window.addEventListener('blur', onBlur);
				return () => {
					disposeShortcut?.();
					document.removeEventListener('keydown', onKey);
					document.removeEventListener('keyup', onKeyUp, true);
					document.removeEventListener('visibilitychange', onVisibility);
					window.removeEventListener('blur', onBlur);
				};
			}, [phase, locked, status, mode, translate, source, props.sessionId, props.shortcuts]);

			const copyPending = async () => {
				try {
					await navigator.clipboard.writeText(pending);
					setMessage('Transcript copied.');
				} catch {
					setMessage('Could not copy. Use Insert to move the text to the draft.');
				}
			};

			const insertPending = () => {
				if (pending === null) return;
				if (inputActions.insertText?.(pending, inputActions.captureInsertion?.()) === true) {
					setPending(null);
					setMessage('');
					setPhase('idle');
				} else setMessage('The composer is busy. Place the cursor in the draft and try again.');
			};

			const saveKey = async () => {
				const value = keyDraft.trim();
				if (value === '' || busy) return;
				setBusy(true);
				setNote('');
				try {
					const next = await call('/key', { method: 'POST', body: JSON.stringify({ value }) });
					acceptStatus(next);
					setKeyDraft('');
					setPhase('idle');
				} catch (error) {
					setNote(describe(error));
				} finally {
					setBusy(false);
				}
			};

			const capSeconds = active.current?.cap ?? FALLBACK_MAX_SECONDS;
			const streaming = active.current?.stream === true;
			const globalAvailable = status?.shortcutScope === 'system' && status.shortcutMode !== 'off' && status.systemAudioPlatform;
			const modeLabel = mode === 'command' ? 'Voice command' : mode === 'meeting' ? 'Meeting' : 'Dictation';
			const hostDown = status !== null && status.ok === false;
			const needsKey = status === null || hostDown || status.configured !== true;
			const title = status === null
				? 'Dictate — checking for a Gemini key'
				: hostDown
					? 'Dictate — the host is unreachable'
					: needsKey
						? 'Add a key to dictate with Gemini'
						: 'Dictate with Gemini';

			if (!expanded) {
				const target = LANGUAGES.find(([code]) => code === status?.targetLanguage)?.[1] || 'English';
				return h('span', { className: 'dvg-anchor', ref: root },
					h('button', {
						type: 'button', className: 'dvg-mic', title, 'aria-label': `Start ${modeLabel.toLowerCase()}`,
						'aria-keyshortcuts': ['hold', 'toggle'].includes(status?.shortcutMode) ? 'Control+Shift+F9' : undefined,
						disabled: locked,
						onMouseDown: event => { event.preventDefault(); },
						onClick: () => { void start(); },
					}, micIcon(18), needsKey && status?.ok ? h('span', { className: 'dvg-dot', 'aria-hidden': true }) : null),
					status?.api === HOST_API && h('select', {
						className: 'dvg-select', value: mode, disabled: locked, 'aria-label': 'Voice mode',
						onChange: event => setMode(event.currentTarget.value),
					}, [
						h('option', { key: 'dictation', value: 'dictation' }, 'Dictation'),
						h('option', { key: 'command', value: 'command' }, 'Command'),
						h('option', { key: 'meeting', value: 'meeting' }, 'Meeting'),
					]),
					status?.api === HOST_API && status?.systemAudioPlatform && h('select', {
						className: 'dvg-select', 'aria-label': 'Recording source', disabled: locked,
						value: source ?? (status.inputDevice === SYSTEM_DEVICE ? SYSTEM_DEVICE : 'microphone'),
						onChange: event => { setSource(event.currentTarget.value); releaseMic(); },
					}, [
						h('option', { key: 'mic', value: 'microphone' }, 'Microphone'),
						h('option', { key: 'system', value: SYSTEM_DEVICE }, 'System audio'),
					]),
					status?.api === HOST_API && mode === 'dictation' && h('button', {
						type: 'button', className: 'dvg-textbtn', 'aria-pressed': translate,
						disabled: locked, onClick: () => setTranslate(value => !value),
					}, `Translate to ${target}`),
					globalAvailable && h('button', {
						type: 'button', className: 'dvg-textbtn', 'aria-pressed': shortcutState !== 'off',
						'aria-busy': shortcutState === 'starting' || undefined, disabled: locked || needsKey,
						title: 'Arm or disarm the global shortcut for this conversation',
						onClick: () => { void toggleSystemShortcut(); },
					}, 'System shortcut'),
					status?.api === HOST_API && mode === 'meeting' && [
						h('input', { key: 'file', type: 'file', hidden: true, ref: fileInput, accept: 'audio/*,video/*',
							onChange: event => {
								const file = event.currentTarget.files?.[0];
								event.currentTarget.value = '';
								void importMeeting(file);
							} }),
						h('button', { key: 'import', type: 'button', className: 'dvg-textbtn', disabled: locked,
							onClick: () => fileInput.current?.click(),
						}, 'Choose file and summarize with DSH'),
					]);
			}

			if (phase === 'setup') {
				return h('div', { className: 'dvg-panel', ref: root, role: 'group', 'aria-label': 'Gemini API key' },
					h('div', { className: 'dvg-panel-head' },
						h('span', { className: 'dvg-title' }, 'Gemini API key'),
						h('button', { type: 'button', className: 'dvg-icon', title: 'Close', onClick: reset }, closeIcon(14))),
					h('div', { className: 'dvg-panel-body' },
						h('input', {
							className: 'dvg-input',
							type: 'password',
							autoFocus: true,
							value: keyDraft,
							placeholder: 'AI Studio API key',
							spellCheck: false,
							autoComplete: 'off',
							'aria-label': 'Gemini API key',
							onChange: (event) => setKeyDraft(event.currentTarget.value),
							onKeyDown: (event) => { if (event.key === 'Enter') void saveKey(); },
						}),
						h('button', {
							type: 'button',
							className: 'dvg-primary',
							disabled: busy || keyDraft.trim() === '',
							onClick: () => { void saveKey(); },
						}, busy ? 'Saving…' : 'Save')),
					h('div', { className: 'dvg-hint' },
						'A free key comes from aistudio.google.com (Get API key). It is stored in this computer\'s credential file, not in the page.'),
					note !== '' ? h('div', { className: 'dvg-note', 'data-tone': 'error' }, note) : null);
			}

			if (phase === 'starting') {
				return h('div', { className: 'dvg-row', ref: root, 'data-voice-phase': phase },
					h('button', { type: 'button', className: 'dvg-icon', title: 'Cancel', 'aria-label': 'Cancel dictation', onClick: reset }, closeIcon(14)),
					h('span', { className: 'dvg-spinner', 'aria-hidden': true }),
					h('span', { className: 'dvg-status', role: 'status' }, active.current?.device === SYSTEM_DEVICE ? 'Starting system audio…' : 'Waiting for microphone permission…'));
			}

			if (phase === 'recording' || phase === 'sending') {
				const sending = phase === 'sending';
				return h('div', { className: 'dvg-row', ref: root, 'data-voice-phase': phase },
					h('button', { type: 'button', className: 'dvg-icon', title: 'Cancel', 'aria-label': 'Cancel dictation', onClick: reset }, closeIcon(14)),
					sending ? h('span', { className: 'dvg-spinner', 'aria-hidden': true }) : h('span', { className: 'dvg-live-dot', 'aria-hidden': true }),
					h('span', {
						className: 'dvg-time',
						title: `Recording ${clock(elapsed)} of ${clock(capSeconds)}`,
						'aria-label': `Recording ${clock(elapsed)} of ${clock(capSeconds)}`,
					}, clock(elapsed)),
					sending
						? h('span', { className: 'dvg-status', role: 'status' }, message || (streaming ? 'Finishing…' : 'Transcribing…'))
						: h('span', {
							className: 'dvg-bars',
							role: streaming ? 'status' : undefined,
							'aria-label': streaming ? 'Recording level, writing into the draft' : 'Recording level',
						}, Array.from({ length: 28 }, (_, index) => {
							const value = levels[index] ?? 0;
							const height = Math.max(3, Math.min(18, 3 + value * 320));
							return h('span', {
								key: index,
								className: 'dvg-bar',
								style: { height: `${height}px`, opacity: 0.45 + Math.min(0.55, value * 4) },
							});
						})),
					rejected > 0 && !sending ? h('span', { className: 'dvg-note' }, `${rejected} quiet frames skipped`) : null,
					streaming && !sending
						? h('span', { className: 'dvg-status', role: 'status' },
							livePhrases === 0 ? 'listening' : `${livePhrases} phrase${livePhrases === 1 ? '' : 's'}`)
						: null,
					sending
						? null
						: h('button', {
							type: 'button',
							className: 'dvg-stop',
							title: 'Stop and transcribe',
							'aria-label': 'Stop and transcribe',
							disabled: phase !== 'recording',
							onClick: () => { void finish(); },
						}, stopIcon(14)));
			}

			if (phase === 'confirm' && confirmation) {
				return h('div', { className: 'dvg-row', ref: root, role: 'group', 'aria-label': 'Confirm voice command' },
					h('span', { role: 'status' }, confirmation.label),
					h('button', { type: 'button', className: 'dvg-primary', ref: confirmButton, disabled: locked,
						onClick: () => { void confirm(); },
					}, 'Confirm'),
					h('button', { type: 'button', className: 'dvg-textbtn', onClick: reset }, 'Cancel'));
			}

			if (phase === 'meeting') {
				return h('div', { className: 'dvg-panel', ref: root, 'aria-label': 'Meeting transcript', role: 'group' },
					h('div', { className: 'dvg-row' },
						h('button', { type: 'button', className: 'dvg-icon', 'aria-label': 'Close meeting transcript', onClick: reset }, closeIcon(14)),
						h('span', { role: 'status' }, message),
						h('button', { type: 'button', className: 'dvg-textbtn', onClick: downloadMeeting }, 'Download Markdown'),
						h('button', { type: 'button', className: 'dvg-primary', disabled: busy || locked,
							onClick: () => { void summarize(); },
						}, busy ? 'Requesting…' : 'Summarize in DSH')),
					h('pre', { className: 'dvg-output', tabIndex: 0 }, meetingMarkdown));
			}

			return h('div', { className: 'dvg-row', ref: root },
				h('button', { type: 'button', className: 'dvg-icon', title: 'Dismiss', 'aria-label': 'Dismiss', onClick: reset }, closeIcon(14)),
				h('span', { className: 'dvg-error', role: 'status', title: message }, message),
				note ? h('pre', { className: 'dvg-output', tabIndex: 0 }, note) : null,
				pending !== null
					? [
						h('button', { key: 'insert', type: 'button', className: 'dvg-primary', onClick: insertPending }, 'Insert'),
						h('button', { key: 'copy', type: 'button', className: 'dvg-textbtn', title: 'Copy the transcript', onClick: () => { void copyPending(); } }, 'Copy'),
					]
					: hostDown
						? h('button', { type: 'button', className: 'dvg-primary', onClick: () => { void start(); } }, 'Try again')
						: needsKey
							? h('button', { type: 'button', className: 'dvg-primary', onClick: () => { setPhase('setup'); setNote(''); } }, 'Add a key')
							: h('button', { type: 'button', className: 'dvg-icon', title: 'Try again', 'aria-label': 'Try again', disabled: locked, onClick: () => { void start(); } }, micIcon(16)));
		}

		// ------------------------------------------------------------------
		// Settings → General row
		// ------------------------------------------------------------------

		/** Read one config field from a settings snapshot. */
		function fieldText(snapshot, name, fallback) {
			const value = snapshot === null || snapshot === undefined ? undefined : snapshot.value;
			if (value === null || typeof value !== 'object') return fallback;
			return typeof value[name] === 'string' ? value[name] : fallback;
		}

		/** Subscribe to one settings form through `useSyncExternalStore`. */
		function useForm(form) {
			const subscribe = React.useCallback(
				(onChange) => (form === null || form === undefined ? () => {} : form.subscribe(onChange)),
				[form],
			);
			const read = React.useCallback(
				() => (form === null || form === undefined ? null : form.getSnapshot()),
				[form],
			);
			return React.useSyncExternalStore(subscribe, read, read);
		}

		/**
		 * The settings row: key status, key entry, model and language.
		 * @param {object} props - slot props; `form` arrives through inject.
		 * @returns {object} element tree.
		 */
		function SettingsRow(props) {
			const status = useStatus();
			const form = props.form;
			const snapshot = useForm(form);
			const fromStatus = (name, fallback) => (status !== null && typeof status[name] === 'string' && status[name] !== '' ? status[name] : fallback);
			const model = fromStatus('model', fieldText(snapshot, 'model', MODELS[1]));
			const language = fromStatus('language', fieldText(snapshot, 'language', 'auto'));
			const context = status !== null && typeof status.context === 'string' ? status.context : fieldText(snapshot, 'context', '');
			const configuredDevice = fieldText(snapshot, 'inputDevice', '');
			// The Host keeps the chosen input in its own preferences file, so that
			// is the value that survives a restart; the config form is a fallback.
			const inputDevice = status !== null && typeof status.inputDevice === 'string'
				? status.inputDevice
				: configuredDevice;
			const holdMic = status?.holdMic === true;
			const nativePlatform = status?.systemAudioPlatform;
			const targetLanguage = status?.targetLanguage || 'en';
			const noiseGate = status?.noiseGate === true;
			const choices = MODELS.filter(name => name !== AUTO_MODEL && !/-live(?:$|-)/u.test(name));
			const silenceStop = status !== null && Number.isFinite(status.silenceStopSeconds) ? status.silenceStopSeconds : 8;
			const [permission, setPermission] = React.useState('unknown');

			const [open, setOpen] = React.useState(false);
			const [keyDraft, setKeyDraft] = React.useState('');
			const [note, setNote] = React.useState('');
			const [tone, setTone] = React.useState('plain');
			const [busy, setBusy] = React.useState(false);
			const [inputs, setInputs] = React.useState([]);

			// What the browser thinks of this page's microphone grant: "granted"
			// means reopening never asks, "prompt" means the shell asks each time.
			React.useEffect(() => {
				const permissions = navigator.permissions;
				if (permissions === undefined || typeof permissions.query !== 'function') return undefined;
				let alive = true;
				let status = null;
				const read = () => { if (alive && status !== null) setPermission(status.state); };
				permissions.query({ name: 'microphone' }).then((queried) => {
					status = queried;
					read();
					try { queried.addEventListener('change', read); } catch { /* older browser */ }
				}, () => undefined);
				return () => {
					alive = false;
					try { status?.removeEventListener?.('change', read); } catch { /* older browser */ }
				};
			}, []);
			const [micCount, setMicCount] = React.useState(mic.opened);
			// A choice the Host refused still applies here, so the picker keeps
			// showing it instead of snapping back to the old device.
			const [pendingDevice, setPendingDevice] = React.useState(null);
			// Poll the counter while the row is open: acquisitions happen from the
			// composer, not from this component.
			React.useEffect(() => {
				const timer = setInterval(() => setMicCount(current => (current === mic.opened ? current : mic.opened)), 700);
				return () => { clearInterval(timer); };
			}, []);

			React.useEffect(() => {
				const devices = navigator.mediaDevices;
				if (devices === undefined || typeof devices.enumerateDevices !== 'function') return undefined;
				let alive = true;
				const load = () => {
					devices.enumerateDevices().then(all => {
						if (!alive) return;
						setInputs(all.filter(device => device.kind === 'audioinput'
							&& device.deviceId !== '' && device.deviceId !== 'default' && device.deviceId !== 'communications'));
					}, () => undefined);
				};
				void load();
				try { devices.addEventListener('devicechange', load); } catch { /* older browser */ }
				// The names and ids of audio inputs stay hidden until the origin has a
				// grant, so every successful open asks the picker to refresh.
				mic.listeners.add(load);
				return () => {
					alive = false;
					mic.listeners.delete(load);
					try { devices.removeEventListener('devicechange', load); } catch { /* older browser */ }
				};
			}, []);

			React.useEffect(() => { if (store.value === null) void refresh(); }, []);

			const configured = status !== null && status.ok === true && status.configured === true;
			const badge = status === null
				? { state: 'idle', text: 'Checking…' }
				: status.ok === false
					? { state: 'missing', text: 'Host unreachable' }
					: configured
						? { state: 'ready', text: status.source === 'env' ? 'Ready (environment)' : 'Ready' }
						: { state: 'missing', text: 'Add a key' };

			/**
			 * Store the chosen input on the Host and apply it to the next recording.
			 * @param {string} value - device id, or empty for the default input.
			 */
			const pickDevice = async (value) => {
				await savePref({ deviceId: value }, value === '' ? 'Default input selected.' : 'Input saved on the Host.');
			};

			/**
			 * Save one or more settings on the Host and adopt the answer.
			 * @param {object} patch - model, language, context or deviceId.
			 * @param {string} okText - confirmation note.
			 */
			const savePref = async (patch, okText) => {
				setBusy(true);
				setTone('plain');
				setNote('');
				try {
					const next = await call('/prefs', { method: 'POST', body: JSON.stringify(patch) });
					acceptStatus(next);
					setPendingDevice(null);
					setTone('ok');
					setNote(okText);
				} catch (error) {
					if (typeof patch.deviceId === 'string') {
						deviceFallback = patch.deviceId;
						setPendingDevice(patch.deviceId);
					}
					setTone('error');
					setNote(describe(error));
				} finally {
					setBusy(false);
				}
			};

			const saveKey = async () => {
				const value = keyDraft.trim();
				if (value === '' || busy) return;
				setBusy(true);
				setNote('');
				try {
					const next = await call('/key', { method: 'POST', body: JSON.stringify({ value }) });
					acceptStatus(next);
					setKeyDraft('');
					setTone('ok');
					setNote('Key saved.');
				} catch (error) {
					setTone('error');
					setNote(describe(error));
				} finally {
					setBusy(false);
				}
			};

			const clearKey = async () => {
				if (busy) return;
				setBusy(true);
				setNote('');
				try {
					const next = await call('/key', { method: 'POST', body: JSON.stringify({ value: '' }) });
					acceptStatus(next);
					setTone('ok');
					setNote('Key removed.');
				} catch (error) {
					setTone('error');
					setNote(describe(error));
				} finally {
					setBusy(false);
				}
			};

			const test = async () => {
				if (busy) return;
				setBusy(true);
				setNote('Testing…');
				setTone('plain');
				try {
					const answer = await call('/test', { method: 'POST', body: '{}' });
					setTone('ok');
					setNote(answer.modelAvailable === true
						? `Key works. ${answer.models} models visible; ${answer.model} is available.`
						: `Key works, but ${answer.model} is not in the list this key can use.`);
				} catch (error) {
					setTone('error');
					setNote(describe(error));
				} finally {
					setBusy(false);
				}
			};

			const modelOptions = MODELS.includes(model) ? MODELS : MODELS.concat([model]);

			return h('div', { className: 'dvg-settings' },
				h('div', { className: 'dvg-settings-head' },
					h('div', null,
						h('div', { className: 'dvg-settings-title' }, 'Voice input (Gemini)'),
						h('div', { className: 'dvg-settings-desc' },
							'Transcribe or translate microphone and system audio with your Google AI Studio key.')),
					h('div', { className: 'dvg-field' },
						h('span', { className: 'dvg-badge', 'data-state': badge.state }, badge.text),
						h('button', { type: 'button', className: 'dvg-primary', onClick: () => setOpen((value) => !value) },
							open ? 'Done' : 'Configure'))),
				open
					? h('div', { className: 'dvg-settings-body' },
						h('div', { className: 'dvg-field' },
							h('span', { className: 'dvg-field-label' }, 'API key'),
							h('input', {
								className: 'dvg-longinput',
								type: 'password',
								value: keyDraft,
								placeholder: configured ? 'Saved — paste a new key to replace it' : 'AI Studio API key',
								spellCheck: false,
								autoComplete: 'off',
								'aria-label': 'Gemini API key',
								onChange: (event) => setKeyDraft(event.currentTarget.value),
								onKeyDown: (event) => { if (event.key === 'Enter') void saveKey(); },
							}),
							h('button', { type: 'button', className: 'dvg-primary', disabled: busy || keyDraft.trim() === '', onClick: () => { void saveKey(); } }, 'Save'),
							h('button', { type: 'button', className: 'dvg-textbtn', title: 'Test the key', 'aria-label': 'Test the key', disabled: busy || !configured, onClick: () => { void test(); } }, 'Test'),
							configured ? h('button', { type: 'button', className: 'dvg-textbtn', title: 'Remove the key', 'aria-label': 'Remove the key', disabled: busy, onClick: () => { void clearKey(); } }, 'Remove') : null),
						h('div', { className: 'dvg-field' },
							h('span', { className: 'dvg-field-label' }, 'Model'),
							h('select', {
								className: 'dvg-select',
								value: model,
								disabled: busy,
								'aria-label': 'Transcription model',
								onChange: (event) => { void savePref({ model: event.currentTarget.value }, 'Model saved on the Host.'); },
							}, modelOptions.map((name) => h('option', { key: name, value: name }, name === AUTO_MODEL ? 'Automatic (recording length and hints)' : name))),
							h('input', {
								className: 'dvg-longinput',
								defaultValue: '',
								placeholder: 'Or type another model id',
								spellCheck: false,
								'aria-label': 'Custom model id',
								disabled: busy,
								onBlur: (event) => {
									const value = event.currentTarget.value.trim();
									if (value !== '' && value !== model) void savePref({ model: value }, 'Model saved on the Host.');
								},
								onKeyDown: (event) => { if (event.key === 'Enter') event.currentTarget.blur(); },
							})),
						/-live(?:$|-)/u.test(model)
							? h('div', { className: 'dvg-note' },
								'Real-time model: text appears in the draft while you speak — each phrase when you pause, and at least every few seconds if you do not. The other models wait for the whole recording.')
							: null,
						h('div', { className: 'dvg-field' },
							h('span', { className: 'dvg-field-label' }, 'Language'),
							h('select', {
								className: 'dvg-select',
								value: language,
								disabled: busy,
								'aria-label': 'Spoken language',
								onChange: (event) => { void savePref({ language: event.currentTarget.value }, 'Language saved on the Host.'); },
							}, LANGUAGES.map(([value, label]) => h('option', { key: value, value }, label)))),
						h('div', { className: 'dvg-field' },
							h('label', { className: 'dvg-field-label' }, 'Translate to ', h('select', {
								className: 'dvg-select', value: targetLanguage, disabled: busy,
								onChange: event => { void savePref({ targetLanguage: event.currentTarget.value }, 'Translation language saved.'); },
							}, LANGUAGES.filter(([code]) => code !== 'auto').map(([code, label]) => h('option', { key: code, value: code }, label))))),
						h('div', { className: 'dvg-field' },
							h('label', { className: 'dvg-field-label' }, 'Fallback model ', h('select', {
								className: 'dvg-select', value: status?.fallbackModel || '', disabled: busy,
								onChange: event => { void savePref({ fallbackModel: event.currentTarget.value }, 'Fallback model saved.'); },
							}, ['', ...new Set([status?.fallbackModel, ...choices].filter(Boolean))].map(name =>
								h('option', { key: name, value: name }, name || 'Off'))))),
						h('div', { className: 'dvg-field' },
							h('label', { className: 'dvg-field-label' }, 'Ctrl+Shift+F9 ', h('select', {
								className: 'dvg-select', value: status?.shortcutMode || 'off', disabled: busy,
								onChange: event => { void savePref({ shortcutMode: event.currentTarget.value }, 'Voice shortcut saved.'); },
							}, [
								h('option', { key: 'off', value: 'off' }, 'Off'),
								h('option', { key: 'hold', value: 'hold' }, 'Hold to talk'),
								h('option', { key: 'toggle', value: 'toggle' }, 'Toggle recording'),
							]))),
						status?.shortcutMode && status.shortcutMode !== 'off' && h('div', { className: 'dvg-field' },
							h('label', { className: 'dvg-field-label' }, 'Shortcut scope ', h('select', {
								className: 'dvg-select', value: status.shortcutScope || 'composer', disabled: busy,
								onChange: event => { void savePref({ shortcutScope: event.currentTarget.value }, 'Shortcut scope saved.'); },
							}, [
								h('option', { key: 'composer', value: 'composer' }, 'DSH composer'),
								h('option', { key: 'system', value: 'system' }, 'System-wide'),
							]))),
						...[
							['textCommands', 'Spoken text commands (new line, comma, send)'],
							['punctuation', 'Add natural punctuation'],
							['noiseGate', 'Noise gate'],
						].map(([key, label]) => h('label', { key, className: 'dvg-check' },
							h('input', { type: 'checkbox', disabled: busy, checked: status?.[key] === true,
								onChange: event => { void savePref({ [key]: event.currentTarget.checked }, 'Voice preference saved.'); },
							}), h('span', null, label))),
						noiseGate && h('label', { className: 'dvg-field-label' }, 'Noise threshold (RMS) ', h('select', {
							className: 'dvg-select', disabled: busy, value: String(status.noiseThreshold),
							onChange: event => { void savePref({ noiseThreshold: Number(event.currentTarget.value) }, 'Noise threshold saved.'); },
						}, [...new Set([0.005, 0.01, 0.02, 0.03, 0.05, 0.1, status.noiseThreshold])].sort((a, b) => a - b).map(value =>
							h('option', { key: value, value: String(value) }, value)))),
						h('div', { className: 'dvg-field' },
							h('span', { className: 'dvg-field-label' }, 'Audio input'),
							h('select', {
								className: 'dvg-select',
								value: pendingDevice !== null ? pendingDevice : inputDevice,
								disabled: busy,
								'aria-label': 'Audio input device',
								onChange: (event) => { void pickDevice(event.currentTarget.value); },
							}, [
								h('option', { key: 'default', value: '' }, 'Default microphone'),
								nativePlatform || inputDevice === SYSTEM_DEVICE
									? h('option', { key: SYSTEM_DEVICE, value: SYSTEM_DEVICE }, 'System audio (Host)')
									: null,
								...inputs.map((device, index) => h('option', { key: device.deviceId, value: device.deviceId },
									device.label !== '' ? device.label : `Microphone ${index + 1}`)),
							])),
						h('div', { className: 'dvg-field' },
							h('span', { className: 'dvg-field-label' }, 'Permission'),
							h('span', { className: 'dvg-note' },
								permission === 'granted'
									? 'granted for this page — reopening the microphone does not ask'
									: permission === 'denied'
										? 'blocked — allow it in the system settings to dictate'
										: permission === 'prompt'
											? 'this app asks on the next recording; the option below stops it asking'
											: 'state unknown')),
						h('div', { className: 'dvg-field' },
							h('span', { className: 'dvg-field-label' }, 'Microphone'),
							h('span', { className: 'dvg-note' },
								`opened ${micCount} time${micCount === 1 ? '' : 's'} since this page loaded`),
							micCount > 0
								? h('button', {
									type: 'button',
									className: 'dvg-textbtn',
									title: 'Release the microphone now',
									onClick: () => { releaseMic(); setMicCount(mic.opened); },
								}, 'Release')
								: null),
						inputs.length === 0
							? h('div', { className: 'dvg-note', 'data-tone': 'warn' },
								'No input devices are listed yet: the browser reveals their names only after this page has microphone permission. Press the microphone once, then reopen this panel.')
							: null,
						h('label', { className: 'dvg-check' },
							h('input', {
								type: 'checkbox',
								checked: holdMic,
								onChange: (event) => {
									const checked = event.currentTarget.checked;
									void savePref({ holdMic: checked },
										checked
											? 'The microphone stays open between dictations.'
											: 'The microphone is released after each dictation.');
								},
							}),
							h('span', null, 'Keep the microphone open between dictations')),
						h('div', { className: 'dvg-note' },
							holdMic
								? 'On: the device stays reserved (the system indicator stays lit) and this app never asks again while it runs.'
								: 'Off: the device is released right after each dictation; if this app asks for permission every time, turn this on.'),
						h('div', { className: 'dvg-field' },
							h('span', { className: 'dvg-field-label' }, 'Auto-stop'),
							h('select', {
								className: 'dvg-select',
								value: String(silenceStop),
								disabled: busy,
								'aria-label': 'Stop recording after this much silence',
								onChange: (event) => {
									const value = Number(event.currentTarget.value);
									void savePref({ silenceStopSeconds: value },
										value === 0 ? 'Auto-stop is off.' : `Recording stops after ${value} seconds without speech.`);
								},
							}, [0, 5, 8, 15, 30].map(seconds => h('option', { key: seconds, value: String(seconds) },
								seconds === 0 ? 'Off — never stop by itself' : `${seconds} seconds without speech`)))),
						h('div', { className: 'dvg-note' },
							nativePlatform === 'darwin' ? 'System audio uses the Mac Host’s output. Allow System Audio Recording when macOS asks.'
								: nativePlatform === 'win32' ? 'System audio uses the Windows Host’s default output through WASAPI.'
								: nativePlatform === 'linux' ? 'System audio uses the Linux Host’s default output monitor through PipeWire-Pulse or PulseAudio.'
								: 'Native system audio is unavailable on this Host.'),
						h('div', { className: 'dvg-field' },
							h('span', { className: 'dvg-field-label' }, 'Words to spell'),
							h('input', {
								className: 'dvg-longinput',
								defaultValue: context,
								placeholder: 'Names or words to spell exactly, e.g. DeepSeek Harness, Vazirmatn',
								spellCheck: false,
								'aria-label': 'Words to spell exactly',
								disabled: busy,
								onBlur: (event) => {
									const value = event.currentTarget.value.trim();
									if (value !== context) void savePref({ context: value }, 'Hints saved on the Host.');
								},
								onKeyDown: (event) => { if (event.key === 'Enter') event.currentTarget.blur(); },
							})),
						h('div', { className: 'dvg-note' },
							'Free key: aistudio.google.com → Get API key. The audio is sent to Google for this one request and is not stored on this computer afterwards.'),
						note !== '' ? h('div', { className: 'dvg-note', 'data-tone': tone === 'plain' ? undefined : tone }, note) : null)
					: null,
				status !== null && status.ok === true && status.api !== HOST_API
					? h('div', { className: 'dvg-note', 'data-tone': 'warn' },
						'This page is newer than the running Host code. Restart DeepSeek Harness once so the real-time routes exist, then reload this page.')
					: null,
				diagnostics.seatLost
					? h('div', { className: 'dvg-note', 'data-tone': 'error' },
						'Another plugin already fills the composer microphone seat. Disable it (for example the official “Voice input” bundle) to use this one; the settings in this row still work.')
					: null);
		}

		// ------------------------------------------------------------------
		// Plugin
		// ------------------------------------------------------------------

		/**
		 * Services this dynamic client package needs. The facade withholds
		 * `ctx.inject`; declared services appear as properties.
		 */
		exports.inject = ['slots', 'configForms'];

		/**
		 * Mount the stylesheet, the composer control and the settings row.
		 * @param {object} ctx - client Cordis context.
		 */
		exports.apply = function apply(ctx) {
			writeStyle(CSS);
			ctx.effect(() => {
				const onUnload = () => { releaseMic(); };
				window.addEventListener('beforeunload', onUnload);
				return () => { window.removeEventListener('beforeunload', onUnload); releaseMic(); };
			}, 'voice-gemini: microphone lifetime');
			ctx.effect(() => () => {
				const tag = document.querySelector(`style[data-plugin=${JSON.stringify(TAG)}]`);
				if (tag !== null) tag.remove();
			}, 'voice-gemini: stylesheet');

			const shortcuts = ctx.get?.('shortcuts');
			if (typeof shortcuts?.registerFixed === 'function') {
				ctx.effect(() => {
					let release = null;
					const sync = () => {
						const enabled = ['hold', 'toggle'].includes(store.value?.shortcutMode);
						if (enabled && !release) {
							try {
								release = shortcuts.registerFixed({
									id: 'voice-gemini.record', group: 'input', label: () => 'Voice input (Gemini)',
									keys: ['Ctrl', 'Shift', 'F9'], bindings: [{ code: 'F9', modifiers: ['control', 'shift'] }],
								});
							} catch (error) {
								console.warn('[dsh-voice-gemini] the shortcut could not be listed:', error);
							}
						} else if (!enabled && release) {
							release();
							release = null;
						}
					};
					const unsubscribe = subscribe(sync);
					sync();
					return () => { unsubscribe(); release?.(); };
				}, 'voice-gemini: shortcut reference');
			}

			const form = ctx.configForms.get(NS);

			// A single-slot seat can already be taken by another plugin (the
			// official voice-input bundle uses the same one). A refusal must cost
			// only that control, not the settings row beside it.
			const seat = (name, options, Component) => {
				ctx.slots.inject(name, () => {
					try {
						return ctx.slots.register(options, Component);
					} catch (error) {
						try {
							console.warn(`[${PACKAGE}] could not take the ${name} seat:`, error);
						} catch {
							/* logging is best-effort */
						}
						if (name === 'conversation.input.activity') {
							diagnostics.seatLost = true;
							emit();
						}
						return () => {};
					}
				});
			};

			seat('conversation.input.activity', {
				name: 'conversation.input.activity',
				inject: () => ({ shortcuts }),
			}, VoiceActivity);

			seat('settings.general.item', {
				name: 'settings.general.item',
				id: NS,
				order: 13,
				inject: () => ({ form }),
			}, SettingsRow);

			try {
				console.log(`[${PACKAGE}] active — microphone in the composer, key in Settings → General`);
			} catch {
				/* logging is best-effort */
			}
		};

		return module.exports;
	},
});
