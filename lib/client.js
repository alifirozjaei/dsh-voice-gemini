/**
 * dsh-voice-gemini — Client half (browser).
 *
 * A microphone control in the composer tool row plus one Settings → General
 * row. Everything else lives on the Host: this bundle records, posts the WAV to
 * `/api/voice-gemini/transcribe`, and inserts the answer into the draft that was
 * active when recording started.
 *
 * Recorder: MediaRecorder → decodeAudioData → OfflineAudioContext at 16 kHz mono
 * → PCM16 WAV. Resampling in the browser means the Host — and Gemini — deal with
 * one small, predictable format instead of whatever container the codec chose.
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
		const MODELS = [
			'gemini-3.5-transcribe-live',
			'gemini-3.5-transcribe',
			'gemini-3.5-flash-lite',
			'gemini-3.5-flash',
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
		const HOST_API = 2;

		/** Whether a model only answers over the real-time protocol. */
		function isLiveModel(model) {
			return /-live(?:$|-)/u.test(String(model ?? ''));
		}

		/** Level above which a block counts as speech, for the idle timer. */
		const VOICE_RMS = 0.015;

		/** Recording cap when the Host status has not arrived yet. */
		const FALLBACK_MAX_SECONDS = 120;

		const CSS = [
			'.dvg-anchor { position: relative; display: inline-flex; align-items: center; }',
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
		const mic = { stream: null, deviceId: '', opened: 0, listeners: new Set() };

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
				mic.deviceId = want;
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
		function encodeWave(samples) {
			const bytes = new Uint8Array(44 + samples.length * 2);
			const view = new DataView(bytes.buffer);
			const text = (at, value) => {
				for (let index = 0; index < value.length; index++) bytes[at + index] = value.charCodeAt(index);
			};
			text(0, 'RIFF'); view.setUint32(4, bytes.length - 8, true);
			text(8, 'WAVE'); text(12, 'fmt ');
			view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
			view.setUint32(24, 16000, true); view.setUint32(28, 32000, true);
			view.setUint16(32, 2, true); view.setUint16(34, 16, true);
			text(36, 'data'); view.setUint32(40, samples.length * 2, true);
			for (let index = 0; index < samples.length; index++) {
				const value = Math.max(-1, Math.min(1, samples[index]));
				view.setInt16(44 + index * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true);
			}
			return bytes;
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

		/**
		 * One microphone operation, from permission to 16 kHz WAV.
		 * @returns {object} start/stop/dispose/level.
		 */
		function createCapture(deviceId) {
			let stream = null;
			let context = null;
			let analyser = null;
			let recorder = null;
			let chunks = [];
			const samples = new Float32Array(512);
			let disposed = false;

			const level = () => {
				if (analyser === null) return 0;
				analyser.getFloatTimeDomainData(samples);
				let sum = 0;
				for (const sample of samples) sum += sample * sample;
				return Math.sqrt(sum / samples.length);
			};

			const dispose = async () => {
				if (disposed) return;
				disposed = true;
				try {
					if (recorder !== null && recorder.state === 'recording') recorder.stop();
				} catch {
					/* a recorder that already stopped needs no stop */
				}
				// The stream is shared with the next recording, so it stays open;
				// only this capture's graph is released.
				stream = null;
				analyser = null;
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
				if (typeof MediaRecorder === 'undefined') throw captureFailure('unavailable');
				const acquired = await acquireMic(deviceId);
				if (disposed) {
					releaseMic();
					throw captureFailure('cancelled');
				}
				stream = acquired;
				try {
					context = new (window.AudioContext || window.webkitAudioContext)();
					analyser = context.createAnalyser();
					analyser.fftSize = samples.length;
					context.createMediaStreamSource(stream).connect(analyser);
					recorder = new MediaRecorder(stream);
					recorder.addEventListener('dataavailable', (event) => {
						if (event.data.size > 0) chunks.push(event.data);
					});
					recorder.start();
				} catch (error) {
					await dispose();
					throw captureFailure('unavailable');
				}
			};

			const stop = async (maxSeconds) => {
				if (recorder === null || context === null || recorder.state === 'inactive') {
					await dispose();
					throw captureFailure('empty');
				}
				await new Promise((resolve) => {
					let settled = false;
					const settle = () => {
						if (settled) return;
						settled = true;
						resolve(undefined);
					};
					recorder.addEventListener('stop', settle, { once: true });
					try {
						recorder.stop();
					} catch {
						settle();
					}
					setTimeout(settle, 2000);
				});
				const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
				if (blob.size === 0) {
					await dispose();
					throw captureFailure('empty');
				}
				let decoded;
				try {
					decoded = await context.decodeAudioData(await blob.arrayBuffer());
				} catch {
					await dispose();
					throw captureFailure('decode');
				}
				const seconds = Math.min(decoded.duration, maxSeconds);
				const frames = Math.max(1, Math.floor(seconds * 16000));
				const offline = new OfflineAudioContext(1, frames, 16000);
				const source = offline.createBufferSource();
				source.buffer = decoded;
				source.connect(offline.destination);
				source.start();
				let rendered;
				try {
					rendered = await offline.startRendering();
				} finally {
					await dispose();
				}
				return encodeWave(rendered.getChannelData(0));
			};

			return { start, stop, dispose, level };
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
		function createLiveCapture(deviceId, onChunk) {
			let stream = null;
			let context = null;
			let source = null;
			let processor = null;
			let sink = null;
			let disposed = false;
			let levelValue = 0;
			let emitted = 0;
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
				emitted += bytes.byteLength;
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

			const dispose = async () => {
				if (disposed) return;
				disposed = true;
				flush();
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
				// The stream is shared with the next recording, so it stays open;
				// only this capture's graph is released.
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
				if (disposed) {
					releaseMic();
					throw captureFailure('cancelled');
				}
				// A clone shares the device without sharing track state: this capture
				// can stop its tracks on dispose while the cached stream stays usable.
				stream = typeof shared.clone === 'function' ? shared.clone() : shared;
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
				stop: dispose,
				dispose,
				level: () => levelValue,
				seconds: () => emitted / 32000,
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
		function clock(seconds) {
			const total = Math.max(0, Math.floor(seconds));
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
			const onActiveChange = props.onActiveChange;

			const [phase, setPhase] = React.useState('idle');
			const [elapsed, setElapsed] = React.useState(0);
			const [levels, setLevels] = React.useState([]);
			const [livePhrases, setLivePhrases] = React.useState(0);
			const [message, setMessage] = React.useState('');
			const [pending, setPending] = React.useState('');
			const [keyDraft, setKeyDraft] = React.useState('');
			const [note, setNote] = React.useState('');
			const [busy, setBusy] = React.useState(false);

			const capture = React.useRef(null);
			const generation = React.useRef(0);
			const span = React.useRef(null);
			const startedAt = React.useRef(0);
			const ticker = React.useRef(0);
			const limitTimer = React.useRef(0);
			const finishRef = React.useRef(null);
			const abort = React.useRef(null);
			const lastVoice = React.useRef(0);
			const stopping = React.useRef(false);
			// Non-null only while a real-time dictation is open: session id, the
			// streaming capture, and the serialized upload chain.
			const live = React.useRef(null);
			const expanded = phase !== 'idle';

			React.useEffect(() => { if (store.value === null) void refresh(); }, []);

			React.useLayoutEffect(() => {
				if (typeof onActiveChange === 'function') onActiveChange(expanded);
				return () => { if (typeof onActiveChange === 'function') onActiveChange(false); };
			}, [expanded, onActiveChange]);

			/**
			 * Give the device back after a recording unless the person asked to keep
			 * it open. Holding it avoids a repeated prompt on shells that ask for
			 * every `getUserMedia`, so it is a choice, not a default.
			 */
			const settleMicrophone = React.useCallback(() => {
				if (store.value !== null && store.value.holdMic === true) return;
				window.setTimeout(() => { if (store.value === null || store.value.holdMic !== true) releaseMic(); }, 600);
			}, []);

			const reset = React.useCallback(() => {
				generation.current += 1;
				stopping.current = false;
				if (ticker.current !== 0) { clearInterval(ticker.current); ticker.current = 0; }
				if (limitTimer.current !== 0) { clearTimeout(limitTimer.current); limitTimer.current = 0; }
				if (abort.current !== null) { try { abort.current.abort(); } catch { /* already settled */ } abort.current = null; }
				const active = capture.current;
				capture.current = null;
				if (active !== null) void active.dispose().catch(() => undefined);
				const streaming = live.current;
				live.current = null;
				if (streaming !== null) {
					if (streaming.capture !== null) void streaming.capture.dispose().catch(() => undefined);
					void call('/live/cancel', { method: 'POST', body: JSON.stringify({ id: streaming.id }) }).catch(() => undefined);
				}
				setPending('');
				setMessage('');
				setNote('');
				setElapsed(0);
				setLevels([]);
				setLivePhrases(0);
				setPhase('idle');
				settleMicrophone();
			}, []);

			const cancelWithNote = React.useCallback((text) => {
				reset();
				if (typeof text === 'string' && text !== '') {
					setMessage(text);
					setPhase('note');
				}
			}, [reset]);

			/**
			 * Append exactly the suffix the Host says is new, at the cursor.
			 *
			 * The Host owns word and phrase separators: a new phrase arrives with
			 * its leading space already attached, so the page never joins two
			 * fragments itself (that is what glued words together).
			 * @param {string} delta - unacknowledged transcript suffix.
			 */
			/** Seconds of quiet the person allows before the recording stops. */
			function silenceLimitSeconds() {
				const value = store.value !== null ? store.value.silenceStopSeconds : undefined;
				return typeof value === 'number' && Number.isFinite(value) ? value : 8;
			}

			/**
			 * Stop the recording when nobody has spoken for the configured time, so
			 * an abandoned microphone does not stay open.
			 * @param {number} level - current input level.
			 */
			function watchSilence(level) {
				if (level > VOICE_RMS) {
					lastVoice.current = Date.now();
					return;
				}
				const limit = silenceLimitSeconds();
				if (limit <= 0 || stopping.current) return;
				if (Date.now() - lastVoice.current < limit * 1000) return;
				stopping.current = true;
				const stop = finishRef.current;
				if (typeof stop === 'function') void stop();
			}

			function insertLiveText(delta) {
				const state = live.current;
				if (state === null || typeof delta !== 'string' || delta === '') return;
				setLivePhrases(count => count + 1);
				if (state.blocked) {
					setPending(current => (current === '' ? delta.trim() : `${current} ${delta.trim()}`));
					return;
				}
				const span = typeof inputActions.captureInsertion === 'function' ? inputActions.captureInsertion() : null;
				const clean = state.insertedAny ? delta : delta.replace(/^\s+/u, '');
				if (typeof inputActions.insertText === 'function' && inputActions.insertText(clean, span) === true) {
					state.insertedAny = true;
				} else {
					state.blocked = true;
					setPending(delta.trim());
					setMessage('The draft stopped accepting text, so the rest is collected here.');
				}
			}

			/**
			 * Open a real-time session and start streaming the microphone into it.
			 * @param {object} currentStatus - Host status that named a live model.
			 */
			async function startLive(currentStatus) {
				const run = ++generation.current;
				setMessage('');
				setPending('');
				setNote('');
				setElapsed(0);
				setLevels([]);
				setLivePhrases(0);
				setPhase('starting');
				try {
					const opened = await call('/live/start', { method: 'POST', body: JSON.stringify({ streaming: true }) });
					try { console.info('[dsh-voice-gemini] live session opened'); } catch { /* best effort */ }
					if (run !== generation.current) {
						await call('/live/cancel', { method: 'POST', body: JSON.stringify({ id: opened.id }) }).catch(() => undefined);
						return;
					}
					const state = { id: opened.id, capture: null, chain: Promise.resolve(), insertedAny: false, blocked: false };
					live.current = state;
					const capture = createLiveCapture(chosenDevice(currentStatus.inputDevice), (bytes) => {
						const encoded = toBase64(bytes);
						state.chain = state.chain.then(async () => {
							if (live.current !== state) return;
							const answer = await call('/live/chunk', { method: 'POST', body: JSON.stringify({ id: state.id, audioBase64: encoded }) });
							if (live.current !== state) return;
							if (typeof answer.delta === 'string' && answer.delta !== '') {
								try { console.info('[dsh-voice-gemini] live delta', JSON.stringify(answer.delta)); } catch { /* best effort */ }
							}
							insertLiveText(answer.delta);
						}).catch((error) => {
							if (live.current !== state) return;
							state.blocked = true;
							setMessage(describe(error));
						});
					});
					state.capture = capture;
					await capture.start();
					if (run !== generation.current) {
						await capture.dispose().catch(() => undefined);
						return;
					}
					startedAt.current = Date.now();
					setPhase('recording');
					lastVoice.current = Date.now();
					stopping.current = false;
					ticker.current = setInterval(() => {
						setElapsed((Date.now() - startedAt.current) / 1000);
						const level = capture.level();
						// 28 samples at 120 ms is the last ~3.4 seconds: a waveform
						// that scrolls rather than one twitching bar.
						setLevels(history => [...history.slice(-27), level]);
						watchSilence(level);
					}, 120);
					const cap = Number.isFinite(currentStatus.maxDurationSeconds) ? currentStatus.maxDurationSeconds : FALLBACK_MAX_SECONDS;
					limitTimer.current = setTimeout(() => {
						const stop = finishRef.current;
						if (typeof stop === 'function') void stop();
					}, cap * 1000);
				} catch (error) {
					const state = live.current;
					live.current = null;
					if (state !== null) void call('/live/cancel', { method: 'POST', body: JSON.stringify({ id: state.id }) }).catch(() => undefined);
					if (run !== generation.current) return;
					const kind = error !== null && typeof error === 'object' ? error.kind : undefined;
					if (kind === 'cancelled') { setPhase('idle'); return; }
					setPhase('note');
					setMessage(microphoneProblem(kind) || describe(error));
				}
			}

			/** Close the stream, then read the phrases that were still in flight. */
			async function finishLive() {
				const state = live.current;
				if (state === null) return;
				const run = generation.current;
				if (ticker.current !== 0) { clearInterval(ticker.current); ticker.current = 0; }
				if (limitTimer.current !== 0) { clearTimeout(limitTimer.current); limitTimer.current = 0; }
				setPhase('sending');
				try {
					await state.capture.stop();
					await state.chain;
					const answer = await call('/live/finish', { method: 'POST', body: JSON.stringify({ id: state.id }) });
					if (run !== generation.current) return;
					insertLiveText(answer.delta);
					live.current = null;
					if (state.insertedAny || state.blocked) { settleMicrophone(); setPhase(state.blocked ? 'note' : 'idle'); return; }
					setPhase('note');
					setMessage('No speech was recognised in that recording.');
				} catch (error) {
					if (run !== generation.current) return;
					live.current = null;
					settleMicrophone();
					setPhase('note');
					setMessage(describe(error));
				}
			}

			// Recording owns the microphone; a hidden tab or a switched window
			// releases it instead of leaving it open behind another app.
			React.useEffect(() => {
				const onKey = (event) => {
					if (event.key === 'Escape' && (phase === 'recording' || phase === 'sending' || phase === 'starting')) {
						event.preventDefault();
						reset();
					}
				};
				const onVisibility = () => {
					if (!document.hidden || phase === 'sending' || phase === 'idle') return;
					cancelWithNote('Recording stopped when the window lost focus. Press the microphone to start again.');
				};
				document.addEventListener('keydown', onKey);
				document.addEventListener('visibilitychange', onVisibility);
				return () => {
					document.removeEventListener('keydown', onKey);
					document.removeEventListener('visibilitychange', onVisibility);
				};
			}, [phase, reset, cancelWithNote]);

			React.useEffect(() => () => { reset(); }, [reset]);

			// Switching conversation must not leave a recording that would insert
			// into the previous draft: the captured span belongs to one Session.
			const sessionRef = React.useRef(props.sessionId);
			React.useEffect(() => {
				if (sessionRef.current !== props.sessionId) {
					sessionRef.current = props.sessionId;
					reset();
				}
			}, [props.sessionId, reset]);

			const start = async () => {
				if (locked) return;
				// A click is also the retry: re-read the Host only when the last
				// read failed or never happened, so a transient Host hiccup does
				// not need a page reload.
				let current = store.value;
				if (current === null || current.ok === false) current = await refresh();
				if (current === null || current.ok === false) {
					setMessage((current !== null && current.error) || 'The host is unreachable.');
					setPhase('note');
					return;
				}
				if (current.configured !== true) {
					setNote('');
					setPhase('setup');
					return;
				}
				const stale = current.api !== HOST_API;
				if (stale && isLiveModel(current.model)) {
					setNote('');
					setPhase('note');
					setMessage('The Host is still running the previous plugin code, so it has no real-time route. Restart DeepSeek Harness once, then reload this page.');
					return;
				}
				if (current.live === true) {
					await startLive(current);
					return;
				}
				const run = ++generation.current;
				const active = createCapture(chosenDevice(current.inputDevice));
				capture.current = active;
				span.current = typeof inputActions.captureInsertion === 'function' ? inputActions.captureInsertion() : null;
				setMessage('');
				setPending('');
				setNote('');
				setElapsed(0);
				setLevels([]);
				setLivePhrases(0);
				setPhase('starting');
				try {
					await active.start();
					if (run !== generation.current) { await active.dispose().catch(() => undefined); return; }
					startedAt.current = Date.now();
					setPhase('recording');
					lastVoice.current = Date.now();
					stopping.current = false;
					ticker.current = setInterval(() => {
						setElapsed((Date.now() - startedAt.current) / 1000);
						const level = active.level();
						setLevels(history => [...history.slice(-27), level]);
						watchSilence(level);
					}, 120);
					// The Host caps the same duration; stopping here keeps the
					// recording instead of losing it to a "too long" refusal.
					const cap = Number.isFinite(current.maxDurationSeconds) ? current.maxDurationSeconds : FALLBACK_MAX_SECONDS;
					limitTimer.current = setTimeout(() => {
						const stop = finishRef.current;
						if (typeof stop === 'function') void stop();
					}, cap * 1000);
				} catch (error) {
					await active.dispose().catch(() => undefined);
					if (run !== generation.current) return;
					capture.current = null;
					const kind = error !== null && typeof error === 'object' ? error.kind : undefined;
					if (kind === 'cancelled') { setPhase('idle'); return; }
					setPhase('note');
					setMessage(microphoneProblem(kind));
				}
			};

			const finish = async () => {
				if (live.current !== null) {
					if (phase !== 'recording') return;
					await finishLive();
					return;
				}
				const active = capture.current;
				if (active === null || phase !== 'recording') return;
				const run = generation.current;
				if (ticker.current !== 0) { clearInterval(ticker.current); ticker.current = 0; }
				if (limitTimer.current !== 0) { clearTimeout(limitTimer.current); limitTimer.current = 0; }
				setPhase('sending');
				const controller = new AbortController();
				abort.current = controller;
				try {
					const maxSeconds = status !== null && Number.isFinite(status.maxDurationSeconds) ? status.maxDurationSeconds : FALLBACK_MAX_SECONDS;
					const bytes = await active.stop(maxSeconds);
					if (run !== generation.current) return;
					const answer = await call('/transcribe', {
						method: 'POST',
						body: JSON.stringify({ audioBase64: toBase64(bytes), mimeType: 'audio/wav' }),
						signal: controller.signal,
					});
					if (run !== generation.current) return;
					const text = typeof answer.text === 'string' ? answer.text.trim() : '';
					if (text === '') {
						setPhase('note');
						setMessage('No speech was recognised in that recording.');
						return;
					}
					if (typeof inputActions.insertText === 'function' && inputActions.insertText(text, span.current) === true) {
						settleMicrophone();
						setPhase('idle');
						setMessage('');
						return;
					}
					setPending(text);
					setMessage('The draft changed while transcribing, so the text was not inserted.');
					setPhase('note');
				} catch (error) {
					if (run !== generation.current) return;
					settleMicrophone();
					setPhase('note');
					setMessage(describe(error));
				} finally {
					if (run === generation.current) { capture.current = null; abort.current = null; }
				}
			};

			finishRef.current = finish;

			const copyPending = async () => {
				try {
					await navigator.clipboard.writeText(pending);
					setMessage('Transcript copied to the clipboard. Press Insert when the message box is free.');
				} catch {
					setMessage('Could not copy. Select the text in the message box instead.');
				}
			};

			const insertPending = () => {
				if (pending === '') return;
				const now = typeof inputActions.captureInsertion === 'function' ? inputActions.captureInsertion() : null;
				if (typeof inputActions.insertText === 'function' && inputActions.insertText(pending, now) === true) {
					setPending('');
					setMessage('');
					setPhase('idle');
				} else {
					setMessage('Still could not insert — click into the message box, then press Insert.');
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
					setPhase('idle');
				} catch (error) {
					setNote(describe(error));
				} finally {
					setBusy(false);
				}
			};

			const capSeconds = status !== null && Number.isFinite(status.maxDurationSeconds) ? status.maxDurationSeconds : FALLBACK_MAX_SECONDS;
			const streaming = live.current !== null;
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
				return h('span', { className: 'dvg-anchor' },
					h('button', {
						type: 'button',
						className: 'dvg-mic',
						title,
						'aria-label': title,
						disabled: locked,
						onMouseDown: (event) => { event.preventDefault(); },
						onClick: () => { void start(); },
					},
					micIcon(18),
					needsKey && status !== null && status.ok !== false ? h('span', { className: 'dvg-dot', 'aria-hidden': true }) : null));
			}

			if (phase === 'setup') {
				return h('div', { className: 'dvg-panel', role: 'group', 'aria-label': 'Gemini API key' },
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
				return h('div', { className: 'dvg-row', 'data-voice-phase': phase },
					h('button', { type: 'button', className: 'dvg-icon', title: 'Cancel', 'aria-label': 'Cancel dictation', onClick: reset }, closeIcon(14)),
					h('span', { className: 'dvg-spinner', 'aria-hidden': true }),
					h('span', { className: 'dvg-status', role: 'status' }, 'Waiting for microphone permission…'));
			}

			if (phase === 'recording' || phase === 'sending') {
				const sending = phase === 'sending';
				return h('div', { className: 'dvg-row', 'data-voice-phase': phase },
					h('button', { type: 'button', className: 'dvg-icon', title: 'Cancel', 'aria-label': 'Cancel dictation', onClick: reset }, closeIcon(14)),
					sending ? h('span', { className: 'dvg-spinner', 'aria-hidden': true }) : h('span', { className: 'dvg-live-dot', 'aria-hidden': true }),
					h('span', {
						className: 'dvg-time',
						title: `Recording ${clock(elapsed)} of ${clock(capSeconds)}`,
						'aria-label': `Recording ${clock(elapsed)} of ${clock(capSeconds)}`,
					}, clock(elapsed)),
					sending
						? h('span', { className: 'dvg-status', role: 'status' }, streaming ? 'Finishing…' : 'Transcribing…')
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

			return h('div', { className: 'dvg-row' },
				h('button', { type: 'button', className: 'dvg-icon', title: 'Dismiss', 'aria-label': 'Dismiss', onClick: reset }, closeIcon(14)),
				h('span', { className: 'dvg-error', role: 'status', title: message }, message),
				pending !== ''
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
			const model = fromStatus('model', fieldText(snapshot, 'model', MODELS[0]));
			const language = fromStatus('language', fieldText(snapshot, 'language', 'auto'));
			const context = status !== null && typeof status.context === 'string' ? status.context : fieldText(snapshot, 'context', '');
			const configuredDevice = fieldText(snapshot, 'inputDevice', '');
			// The Host keeps the chosen input in its own preferences file, so that
			// is the value that survives a restart; the config form is a fallback.
			const inputDevice = status !== null && typeof status.inputDevice === 'string'
				? status.inputDevice
				: configuredDevice;
			const holdMic = status !== null && status.holdMic === true;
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

			// A loopback device is how a Mac lets a page hear what the machine plays.
			const loopback = inputs.find(device => /blackhole|loopback|soundflower|aggregate|parrot/iu.test(device.label));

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
							'Dictate into the message box with a Google AI Studio key. The recording is sent to Gemini for transcription and nothing is written to the draft until you accept it.')),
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
							}, modelOptions.map((name) => h('option', { key: name, value: name }, name))),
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
							h('span', { className: 'dvg-field-label' }, 'Audio input'),
							h('select', {
								className: 'dvg-select',
								value: pendingDevice !== null ? pendingDevice : inputDevice,
								disabled: busy,
								'aria-label': 'Audio input device',
								onChange: (event) => { void pickDevice(event.currentTarget.value); },
							}, [
								h('option', { key: 'default', value: '' }, 'Default microphone'),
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
							loopback !== undefined
								? `System audio: “${loopback.label}” is installed — choosing it transcribes what this Mac plays.`
								: 'Listening to the system needs a loopback device: install BlackHole, then choose it here. A microphone cannot hear what the speakers play.'),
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
				inject: () => ({}),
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
