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

		// The quick-settings card is an overlay, so it leaves the docked composer
		// through a portal: the composer establishes a containing block, and a
		// fixed card rendered inside it would be clipped. React DOM is part of the
		// page's module table; a page without it gets the card inline instead of a
		// plugin that fails to load.
		let createPortal = null;
		try {
			const reactDom = require('react-dom');
			createPortal = typeof reactDom?.createPortal === 'function' ? reactDom.createPortal : null;
		} catch {
			createPortal = null;
		}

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
		const HOST_API = 5;
		const MEETING_SECONDS = 20 * 60;
		const SYSTEM_DEVICE = 'dvg:system';

		/** Level above which a block counts as speech, for the idle timer. */
		const VOICE_RMS = 0.015;

		/** Recording cap when the Host status has not arrived yet. */
		const FALLBACK_MAX_SECONDS = 120;

		/** DOM id of the quick-settings card, named by the button that opens it. */
		const MENU_ID = 'dvg-voice-menu';

		const CSS = [
			// The idle row holds two 28px buttons and nothing else: every other
			// voice control lives in the card below, styled like the composer's own
			// model dropdown so it reads as the same material.
			'.dvg-anchor { display: inline-flex; align-items: center; gap: 2px; flex: none; }',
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
			'.dvg-mic[data-open="true"] { background: var(--dsw-alias-bg-layer-2, #f2f2f3); color: var(--dsw-alias-label-primary, #111); }',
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
			'.dvg-local { display: flex; flex-direction: column; gap: 6px; padding: 8px 10px; box-sizing: border-box;',
			'  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, .08)); border-radius: 10px;',
			'  background: var(--dsw-alias-bg-layer-2, #f7f7f8); }',
			'.dvg-local-list { display: flex; flex-direction: column; gap: 4px; }',
			'.dvg-local-row { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 10px; }',
			'.dvg-local-row .dvg-check { flex: 1 1 190px; min-width: 0; }',
			'.dvg-local-progress { font-variant-numeric: tabular-nums; }',
			'.dvg-menu { position: fixed; z-index: 1100; box-sizing: border-box; display: flex; flex-direction: column;',
			'  min-width: 240px; max-width: min(420px, calc(100vw - 24px)); max-height: min(360px, calc(100dvh - 96px));',
			'  overflow-x: hidden; overflow-y: auto; padding: 4px; border: 0; border-radius: var(--dsw-radius-lg, 16px);',
			'  --dsw-elevation-stroke-color: var(--dsw-alias-border-l1, rgba(0, 0, 0, .08));',
			'  --dsh-scrollbar-thumb: var(--dsw-alias-scrollbar-bg-l2, rgba(0, 0, 0, .18));',
			'  --dsh-scrollbar-thumb-hover: var(--dsw-alias-scrollbar-hover-l2, rgba(0, 0, 0, .3));',
			'  background: var(--dsw-specific-menu, rgba(252, 253, 254, .7));',
			'  backdrop-filter: var(--dsw-menu-backdrop-filter, blur(20px) saturate(1.4));',
			'  color: var(--dsw-alias-label-primary, #111);',
			'  box-shadow: var(--dsw-elevation-prominent, 0 12px 32px rgba(15, 23, 42, .18));',
			'  font: 400 13px/18px var(--dsw-font-family, system-ui); }',
			'.dvg-menu-list { display: flex; flex-direction: column; min-width: 0; }',
			'.dvg-menu-head { display: flex; align-items: center; gap: 4px; padding: 1px 2px 3px; }',
			'.dvg-menu-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;',
			'  padding: 0 2px; color: var(--dsw-alias-label-secondary, #666); font: 500 12px/18px var(--dsw-font-family, system-ui); }',
			'.dvg-menu-item { display: flex; align-items: center; gap: 6px; width: 100%; min-height: 34px; padding: 5px 7px;',
			'  box-sizing: border-box; border: 0; border-radius: var(--dsw-radius-md, 12px); background: transparent; color: inherit;',
			'  font: inherit; text-align: left; cursor: pointer; outline: none; }',
			'.dvg-menu-item:focus-visible { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, .06));',
			'  box-shadow: 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4f46e5)); }',
			'@media (hover: hover) { .dvg-menu-item:hover:not(:disabled) {',
			'  background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, .06)); } }',
			'.dvg-menu-item:disabled { color: var(--dsw-alias-label-dimmed, #aaa); cursor: default; }',
			'.dvg-menu-label { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
			'.dvg-menu-value { flex: 0 0 auto; max-width: 54%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;',
			'  color: var(--dsw-alias-label-tertiary, #888); }',
			'.dvg-menu-check { flex: 0 0 14px; display: grid; place-items: center; color: var(--dsw-alias-label-primary, #111); }',
			'.dvg-menu-chevron { flex: 0 0 auto; color: var(--dsw-alias-menu-icon, #999); }',
			'.dvg-menu-note { padding: 4px 8px 2px; color: var(--dsw-alias-label-tertiary, #888);',
			'  font: 400 12px/18px var(--dsw-font-family, system-ui); }',
			'.dvg-menu-sep { flex: none; height: 1px; margin: 3px 4px; background: var(--dsw-alias-border-l1, rgba(0, 0, 0, .08)); }',
			// Row actions, stacked text and the progress bar refine `.dvg-menu-item`
			// and friends above: they must stay after those base rules to win.
			'.dvg-menu-row { display: flex; align-items: center; gap: 2px; }',
			'.dvg-menu-row > .dvg-menu-item:first-child { flex: 1 1 auto; width: auto; min-width: 0; }',
			'.dvg-menu-action { flex: 0 0 auto; width: 32px; min-height: 34px; padding: 6px; justify-content: center;',
			'  color: var(--dsw-alias-label-secondary, #666); }',
			'.dvg-menu-action:hover:not(:disabled) { color: var(--dsw-alias-label-primary, #111); }',
			'.dvg-menu-text { display: flex; flex-direction: column; gap: 4px; flex: 1 1 auto; min-width: 0; }',
			'.dvg-menu-progress { display: block; width: 100%; height: 4px; border-radius: 2px; overflow: hidden;',
			'  background: var(--dsw-alias-border-l2, rgba(0, 0, 0, .12)); }',
			'.dvg-menu-progress-fill { display: block; height: 100%; border-radius: 2px;',
			'  background: var(--dsw-alias-state-business-primary, #4176e6); transition: width .25s ease; }',
			'.dvg-menu-item-progress { cursor: default; }',
			'.dvg-menu-item-progress .dvg-menu-label { color: var(--dsw-alias-label-primary, #111); }',
			'.dvg-menu-item-progress .dvg-menu-value { flex: 0 0 auto; max-width: none; white-space: nowrap;',
			'  font-variant-numeric: tabular-nums; }',
			'.dvg-badge-dot { position: absolute; right: 2px; bottom: 2px; width: 5px; height: 5px; border-radius: 50%;',
			'  background: var(--dsw-alias-state-business-primary, #4176e6); }',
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
		async function call(path, { timeoutMs = 135000, signal, ...init } = {}) {
			const deadline = AbortSignal.timeout(timeoutMs);
			const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
			const checkAbort = error => {
				if (signal?.aborted) throw error;
				if (deadline.aborted) throw hostFailure('timeout', 'The Host did not respond in time.', 504);
			};
			let response;
			try {
				response = await fetch(endpoint(path), {
					credentials: 'same-origin',
					headers: { 'content-type': 'application/json' },
					...init,
					signal: combined,
				});
			} catch (error) {
				checkAbort(error);
				throw hostFailure('offline', 'Could not reach the Harness host.', 0);
			}
			let body = null;
			try {
				body = await response.json();
			} catch (error) {
				checkAbort(error);
			}
			if (!response.ok || !body || typeof body !== 'object' || body.ok === false) {
				const code = typeof body?.code === 'string' ? body.code : 'http-' + response.status;
				const message = typeof body?.message === 'string' ? body.message : 'The Host did not return a usable response.';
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
			if (code === 'local-no-translate') return 'Translation uses Gemini. Switch to the Gemini engine or turn translation off.';
			if (code === 'local-not-ready' || code === 'local-language' || code === 'local-download' || code === 'local-engine' || code === 'local-unavailable') {
				return message !== '' ? message : 'On-device transcription could not run. Check Settings → General → Voice input.';
			}
			return message !== '' ? message : 'Something went wrong. Try again.';
		}

		// ------------------------------------------------------------------
		// Status store shared by the composer control and the settings row
		// ------------------------------------------------------------------

		const store = { value: null, listeners: new Set(), loading: null, revision: 0 };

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
			const revision = store.revision;
			const publish = value => {
				if (revision === store.revision) acceptStatus(value);
				return store.value;
			};
			store.loading = call('/status', { timeoutMs: 12000 }).then(
				publish, error => publish({ ok: false, configured: false, error: describe(error) }),
			).finally(() => { store.loading = null; });
			return store.loading;
		}

		function acceptStatus(next) {
			store.revision += 1;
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
		let deviceFallback = null;

		/** The device to capture from: the stored setting, else this page's choice. */
		function chosenDevice(stored) {
			const configured = typeof stored === 'string' ? stored : '';
			return deviceFallback ?? configured;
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

		function writeSample(view, index, sample) {
			const value = Math.max(-1, Math.min(1, sample));
			view.setInt16(index * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true);
		}

		function encodePcm(samples) {
			const pcm = new Uint8Array(samples.length * 2);
			const view = new DataView(pcm.buffer);
			for (let index = 0; index < samples.length; index++) writeSample(view, index, samples[index]);
			return pcm;
		}

		/**
		 * Chunked base64 of a byte array.
		 * @param {Uint8Array} bytes - recording.
		 * @returns {string} base64 without a data-URL prefix.
		 */
		function toBase64(bytes) {
			if (typeof bytes.toBase64 === 'function') return bytes.toBase64();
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
			const polling = new AbortController();
			const post = (path, body, signal) => call(path, { method: 'POST', body: JSON.stringify(body), timeoutMs: 8000, signal });
			const receive = async () => {
				const answer = await post('/system/read', { id }, polling.signal);
				if (ended) return answer.ready;
				const bytes = typeof Uint8Array.fromBase64 === 'function'
					? Uint8Array.fromBase64(answer.audioBase64)
					: Uint8Array.from(atob(answer.audioBase64), char => char.charCodeAt(0));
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
				polling.abort();
				const lease = id;
				id = null;
				if (lease !== null) await post('/system/stop', { id: lease }).catch(() => undefined);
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
			if (audio.numberOfChannels === 1) return encodePcm(audio.getChannelData(0));
			const mix = new OfflineAudioContext(1, audio.length, 16000);
			const source = mix.createBufferSource();
			source.buffer = audio;
			source.connect(mix.destination);
			source.start();
			return encodePcm((await mix.startRendering()).getChannelData(0));
		}

		/** Record PCM off the UI thread when the Host and browser support AudioWorklet. */
		function createLiveCapture(deviceId, onChunk, onError, useWorklet = true) {
			let stream = null;
			let context = null;
			let source = null;
			let processor = null;
			let sink = null;
			let disposed = false;
			let level = 0;
			let worklet = false;
			let drained = null;
			let phase = 0;
			// 1600 samples = 100 ms: the realtime model answers sooner, and a
			// phrase reaches the draft within a tenth of a second instead of a fifth.
			let pending = new Uint8Array(3200);
			let buffer = new DataView(pending.buffer);
			let used = 0;

			const emit = bytes => { if (!disposed) onChunk(bytes); };

			function onAudio({ inputBuffer: input }) {
				if (disposed || input.numberOfChannels === 0) return;
				// The graph downmixes to mono. Its default sample rate is used on
				// clients that cannot create a 16 kHz AudioContext.
				const samples = input.getChannelData(0);
				const step = input.sampleRate / 16000;
				let power = 0;
				for (const sample of samples) power += sample * sample;
				level = samples.length ? Math.sqrt(power / samples.length) : 0;
				let cursor = phase;
				for (; cursor < samples.length; cursor += step) {
					const index = Math.floor(cursor);
					const value = samples[index] + ((samples[index + 1] ?? samples[index]) - samples[index]) * (cursor - index);
					writeSample(buffer, used++, value);
					if (used === pending.byteLength / 2) {
						const bytes = pending;
						pending = new Uint8Array(3200);
						buffer = new DataView(pending.buffer);
						used = 0;
						emit(bytes);
					}
				}
				phase = cursor - samples.length;
			}

			const dispose = async () => {
				if (disposed) return;
				disposed = true;
				drained?.();
				processor?.port?.close();
				processor?.disconnect();
				source?.disconnect();
				sink?.disconnect();
				if (stream !== null && stream !== mic.stream) {
					for (const track of stream.getTracks()) track.stop();
				}
				stream = null;
				const closing = context;
				context = null;
				if (closing && closing.state !== 'closed') await closing.close().catch(() => undefined);
			};

			const start = async () => {
				const shared = await acquireMic(deviceId);
				if (disposed) throw captureFailure('cancelled');
				stream = shared.clone();
				for (const track of stream.getAudioTracks()) {
					track.addEventListener('ended', () => { if (!disposed) onError(captureFailure('device')); }, { once: true });
				}
				try {
					const Audio = window.AudioContext || window.webkitAudioContext;
					if (useWorklet && typeof window.AudioWorkletNode === 'function') {
						try {
							context = new Audio({ sampleRate: 16000 });
							if (context.sampleRate === 16000 && context.audioWorklet) {
								source = context.createMediaStreamSource(stream);
								let timer;
								try {
									await Promise.race([
										context.audioWorklet.addModule(endpoint('/capture-worklet.js'), { credentials: 'same-origin' }),
										new Promise((_, reject) => {
											timer = setTimeout(() => reject(new Error('AudioWorklet startup timed out.')), 3000);
										}),
									]);
								} finally { clearTimeout(timer); }
								if (disposed) throw captureFailure('cancelled');
								processor = new window.AudioWorkletNode(context, 'dvg-pcm-capture', {
									channelCount: 1, channelCountMode: 'explicit', numberOfInputs: 1,
									numberOfOutputs: 1, outputChannelCount: [1],
								});
								processor.port.onmessage = ({ data }) => {
									if (disposed) return;
									if (data.pcm) { level = data.level; emit(data.pcm); }
									if (data.stopped) drained?.();
								};
								processor.addEventListener('processorerror', () => {
									if (!disposed) onError(captureFailure('unavailable'));
								}, { once: true });
								worklet = true;
							}
						} catch (error) {
							if (disposed) throw error;
							source?.disconnect();
							source = null;
							if (context && context.state !== 'closed') await context.close().catch(() => undefined);
							context = null;
						}
					}
					if (disposed) throw captureFailure('cancelled');
					context ??= new Audio();
					source ??= context.createMediaStreamSource(stream);
					if (!worklet) {
						processor = context.createScriptProcessor(4096, 1, 1);
						processor.addEventListener('audioprocess', onAudio);
					}
					sink = context.createGain();
					sink.gain.value = 0;
					source.connect(processor);
					processor.connect(sink);
					sink.connect(context.destination);
					await context.resume();
				} catch (error) {
					await dispose();
					throw error?.kind === 'cancelled' ? error : captureFailure('unavailable');
				}
			};

			const stop = async () => {
				try {
					if (disposed) return;
					if (!worklet) {
						if (used) emit(pending.subarray(0, used * 2));
						return;
					}
					await new Promise(resolve => {
						const timer = setTimeout(() => drained?.(), 400);
						drained = () => { clearTimeout(timer); drained = null; resolve(); };
						try { processor.port.postMessage('stop'); } catch { drained?.(); }
					});
				} finally { await dispose(); }
			};
			return { start, stop, dispose, level: () => level };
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

		/** The quick-settings trigger: three sliders. */
		function slidersIcon(size) {
			return h('svg', {
				width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
				stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
				'aria-hidden': true, focusable: 'false',
			},
			h('path', { d: 'M4 7h9M17 7h3M4 12h3M11 12h9M4 17h7M15 17h5' }),
			h('circle', { cx: 15, cy: 7, r: 2 }),
			h('circle', { cx: 9, cy: 12, r: 2 }),
			h('circle', { cx: 13, cy: 17, r: 2 }));
		}

		function checkIcon(size) {
			return h('svg', {
				width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
				stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round',
				'aria-hidden': true, focusable: 'false',
			},
			h('path', { d: 'M5 12.5l4.5 4.5L19 7' }));
		}

		function chevronRightIcon(size) {
			return h('svg', {
				width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
				stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
				'aria-hidden': true, focusable: 'false',
			},
			h('path', { d: 'M9.5 6l6 6-6 6' }));
		}

		function chevronLeftIcon(size) {
			return h('svg', {
				width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
				stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
				'aria-hidden': true, focusable: 'false',
			},
			h('path', { d: 'M14.5 6l-6 6 6 6' }));
		}

		/** Download arrow into a tray, for a language model not on disk yet. */
		function downloadIcon(size) {
			return h('svg', {
				width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
				stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
				'aria-hidden': true, focusable: 'false',
			},
			h('path', { d: 'M12 4v11M7.5 11l4.5 4.5 4.5-4.5' }),
			h('path', { d: 'M5 19h14' }));
		}

		/** A small bin, for removing a downloaded language model from the disk. */
		function trashIcon(size) {
			return h('svg', {
				width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
				stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
				'aria-hidden': true, focusable: 'false',
			},
			h('path', { d: 'M4 7h16M9 7V5h6v2M6.5 7l1 13h9l1-13' }),
			h('path', { d: 'M10 11v5M14 11v5' }));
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
		 * Quick settings for a dictation, in a card that matches the composer's
		 * own dropdowns.
		 *
		 * Only the choices a dictation needs mid-conversation live here: mode,
		 * audio input, translation and the two switches that belong beside them.
		 * Everything durable — the key, the model, the spoken language, spelling
		 * hints, the noise gate, the device list — stays in
		 * Settings → General → Voice input, so the composer keeps one microphone
		 * and one button.
		 *
		 * The card portals to the document body: the docked composer establishes
		 * a containing block, so a fixed overlay rendered inside it would be
		 * clipped. Surface, radii and row rhythm follow the model dropdown in the
		 * same tool row (`ModelSelect.module.css`): a 4px-padded card on the
		 * elevated surface token, 34px rounded rows, hover only where hover
		 * exists, a trailing check for the chosen value.
		 * @param {object} props - Host status, current choices and their setters.
		 * @returns {object} element tree.
		 */
		function VoiceMenu(props) {
			const {
				anchor, status, mode, onMode, source, onSource, translate, onTranslate,
				target, onTarget, engine: engineChoice, onEngine, shortcutAvailable, shortcutState, onShortcut,
				onImport, onAddKey, onClose,
				localStatus, onLocalDownload, onLocalEnable, onLocalDisable, onLocalRemove,
			} = props;
			const [pane, setPane] = React.useState('root');
			const menu = React.useRef(null);
			const [place, setPlace] = React.useState(null);
			// Escape and the trigger return focus to the trigger; a card closed
			// because focus moved on must not pull it back.
			const restoreFocus = React.useRef(true);
			// The cell that drilled into the current pane, so going back lands the
			// focus where it came from rather than on the pane's first row.
			const [opener, setOpener] = React.useState(null);

			// Anchor the card to the trigger's top-right corner. Measuring beats
			// CSS anchor positioning here: it works on every Chromium the desktop
			// shell ships, and the composer is fixed, so no scroll container moves
			// under it.
			React.useLayoutEffect(() => {
				const element = anchor === null || anchor === undefined ? null : anchor.current;
				if (element === null || element === undefined) return undefined;
				const measure = () => {
					const rect = element.getBoundingClientRect();
					setPlace({
						right: Math.max(12, window.innerWidth - rect.right),
						bottom: Math.max(12, window.innerHeight - rect.top + 8),
						maxHeight: Math.min(360, Math.max(180, rect.top - 24)),
					});
				};
				measure();
				window.addEventListener('resize', measure);
				window.addEventListener('scroll', measure, true);
				return () => {
					window.removeEventListener('resize', measure);
					window.removeEventListener('scroll', measure, true);
				};
			}, [anchor]);

			React.useEffect(() => {
				const onPointerDown = (event) => {
					if (menu.current !== null && menu.current.contains(event.target)) return;
					if (anchor?.current?.contains(event.target)) return;
					onClose();
				};
				const onKeyDown = (event) => {
					if (event.key === 'Escape') {
						event.preventDefault();
						event.stopPropagation();
						if (pane === 'root') onClose();
						else setPane('root');
						return;
					}
					const rows = Array.from(menu.current?.querySelectorAll('[data-dvg-row]') ?? []);
					if (rows.length === 0) return;
					if (event.key === 'Home') {
						event.preventDefault();
						rows[0]?.focus();
						return;
					}
					if (event.key === 'End') {
						event.preventDefault();
						rows[rows.length - 1]?.focus();
						return;
					}
					if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
					event.preventDefault();
					const step = event.key === 'ArrowDown' ? 1 : -1;
					const index = rows.indexOf(document.activeElement);
					const next = index < 0
						? (step === 1 ? 0 : rows.length - 1)
						: (index + step + rows.length) % rows.length;
					rows[next]?.focus();
				};
				document.addEventListener('pointerdown', onPointerDown, true);
				document.addEventListener('keydown', onKeyDown, true);
				return () => {
					document.removeEventListener('pointerdown', onPointerDown, true);
					document.removeEventListener('keydown', onKeyDown, true);
				};
			}, [anchor, onClose, pane]);

			// The card is transient: opening it takes focus into it, closing it hands
			// focus back to the button that opened it. A drilled pane starts on the
			// value it currently holds.
			React.useEffect(() => {
				const card = menu.current;
				if (card === null) return;
				const preferred = pane === 'root' && opener !== null
					? card.querySelector(`[data-dvg-key="${opener}"]`)
					: card.querySelector('[data-dvg-row][aria-checked="true"]');
				(preferred ?? card.querySelector('[data-dvg-row]'))?.focus();
			}, [pane, place !== null, opener]);

			// Tabbing or clicking away closes the card: a menu that outlives its
			// focus would keep aria-expanded true over an editor the person is
			// already using.
			const onLeave = (event) => {
				const next = event.relatedTarget;
				if (next === null || next === undefined) return;
				if (menu.current?.contains(next)) return;
				if (anchor?.current === next) return;
				restoreFocus.current = false;
				onClose();
			};

			React.useEffect(() => () => {
				if (restoreFocus.current) anchor?.current?.focus?.();
			}, [anchor]);

			/**
			 * One row of the card.
			 * @param {object} row - label, value, check state, drill pane or action.
			 * @returns {object} element.
			 */
			const row = (item) => h('button', {
				key: item.key,
				type: 'button',
				className: 'dvg-menu-item',
				'data-dvg-row': true,
				'data-dvg-key': item.key,
				role: item.role ?? 'menuitem',
				'aria-checked': item.checked,
				disabled: item.disabled === true,
				onClick: item.onSelect,
			},
			item.checked === undefined
				? null
				: h('span', { className: 'dvg-menu-check', 'aria-hidden': true }, item.checked ? checkIcon(14) : null),
			h('span', { className: 'dvg-menu-label' }, item.label),
			item.value === undefined ? null : h('span', { className: 'dvg-menu-value' }, item.value),
			item.pane === undefined ? null : h('span', { className: 'dvg-menu-chevron', 'aria-hidden': true }, chevronRightIcon(12)));

			/** A drilled pane starts with the way back and its title. */
			const head = (title, back = 'root') => h('div', { className: 'dvg-menu-head', role: 'group', 'aria-label': title },
				h('button', {
					type: 'button', className: 'dvg-menu-item', 'data-dvg-row': true,
					style: { minHeight: '26px', padding: '2px 4px', width: 'auto' },
					role: 'menuitem', 'aria-label': 'Back', onClick: () => setPane(back),
				}, h('span', { className: 'dvg-menu-chevron', 'aria-hidden': true }, chevronLeftIcon(12))),
				h('span', { className: 'dvg-menu-title', 'aria-hidden': true }, title));

			const language = LANGUAGES.find(([code]) => code === target)?.[1] ?? 'English';
			const modeLabel = mode === 'command' ? 'Voice command' : mode === 'meeting' ? 'Meeting' : 'Dictation';
			const systemAudio = status !== null && status.ok === true && Boolean(status.systemAudioPlatform);
			const sourceLabel = source === SYSTEM_DEVICE ? 'System audio' : 'Microphone';
			const engine = engineChoice === 'local' ? 'local' : 'gemini';
			const needsKey = status === null || status.ok === false ? false : status.configured !== true;
			const localModels = Array.isArray(localStatus?.models) ? localStatus.models : [];
			const enabledLocal = localModels.filter(entry => entry.enabled);
			const spokenLanguage = LANGUAGES.find(([code]) => code === status?.language)?.[1] ?? 'Automatic';
			const percentOf = (entry) => (entry.total > 0 ? Math.min(100, Math.max(0, Math.round(entry.received / entry.total * 100))) : 0);
			const megabytesOf = (bytes) => (bytes / 1048576).toFixed(1);
			const progressText = (entry) => `${percentOf(entry)}% · ${megabytesOf(entry.received)} / ${megabytesOf(entry.total)} MB`;
			const activeDownload = localModels.find(entry => entry.downloading === true);
			const languagesValue = activeDownload !== undefined
				? `${percentOf(activeDownload)}%${enabledLocal.length > 0 ? ` · ${enabledLocal.length} enabled` : ''}`
				: (enabledLocal.length === 0 ? 'None — choose' : `${enabledLocal.length} enabled`);
			const localValue = (entry) => {
				if (entry.downloading) return progressText(entry);
				if (!entry.downloaded) return entry.enabled ? 'Not downloaded — tap' : `${entry.mb} MB · Download`;
				return entry.enabled ? 'Enabled' : 'Ready';
			};
			const statusLine = status === null
				? 'Checking the host…'
				: status.ok === false
					? status.error || 'Host unreachable'
					: engine === 'local'
						? (status.localReady === true ? 'On-device · ready' : 'On-device · choose a language under Languages')
						: needsKey
							? 'No Gemini key yet'
							: `Ready · ${status.model}`;

			// `items` is the menu proper (menuitems, radios, separators, groups). The
			// explanatory line is not a menu child, so it is rendered beside the menu
			// inside the same surface.
			let items;
			let note = null;
			if (pane === 'engine') {
				items = [
					head('Engine'),
					[['gemini', 'Gemini (cloud)'], ['local', 'On-device (tinyasr)']].map(([value, label]) => row({
						key: value, role: 'menuitemradio', checked: engine === value, label,
						onSelect: () => { onEngine(value); setPane('root'); },
					})),
				];
				note = engine === 'local'
					? 'Audio stays on this computer and no key is used. Open Languages in this card to download or enable one (also in Settings → General → Voice input).'
					: 'Audio goes to Google Gemini with your AI Studio key.';
			} else if (pane === 'mode') {
				items = [
					head('Mode'),
					[['dictation', 'Dictation'], ['command', 'Voice command'], ['meeting', 'Meeting']].map(([value, label]) => row({
						key: value, role: 'menuitemradio', checked: mode === value, label,
						onSelect: () => { onMode(value); setPane('root'); },
					})),
				];
			} else if (pane === 'input') {
				items = [
					head('Audio input'),
					[['microphone', 'Microphone'], [SYSTEM_DEVICE, 'System audio']].map(([value, label]) => row({
						key: value, role: 'menuitemradio', checked: value === SYSTEM_DEVICE ? source === SYSTEM_DEVICE : source !== SYSTEM_DEVICE,
						label, onSelect: () => { onSource(value); setPane('root'); },
					})),
				];
				note = 'System audio is what this computer plays. The Host records it without a loopback driver.';
			} else if (pane === 'languages') {
				// One row per family with its own actions: the main row downloads it
				// (or toggles enabled), the trailing button downloads or deletes it.
				const action = (entry, kind) => {
					const removing = kind === 'remove';
					const label = removing ? `Remove ${entry.label} from disk` : `Download ${entry.label}`;
					return h('button', {
						key: kind,
						type: 'button',
						className: 'dvg-menu-item dvg-menu-action',
						'data-dvg-row': true,
						role: 'menuitem',
						'aria-label': label,
						title: `${label}${removing ? '' : ` · ${entry.mb} MB`}`,
						onClick: () => { if (removing) onLocalRemove(entry.id); else onLocalDownload(entry.id); },
					}, removing ? trashIcon(14) : downloadIcon(14));
				};
				const entryRow = (entry) => {
					if (entry.downloading) {
						// A disabled row with a real progress bar under the name and the
						// exact amount beside it: percent, megabytes received and total.
						return h('button', {
							key: entry.id, type: 'button', className: 'dvg-menu-item dvg-menu-item-progress',
							'data-dvg-row': true, role: 'menuitem', disabled: true,
							'aria-label': `${entry.label} — downloading ${progressText(entry)}`,
						},
						h('span', { className: 'dvg-menu-check', 'aria-hidden': true }, entry.enabled ? checkIcon(14) : null),
						h('span', { className: 'dvg-menu-text' },
							h('span', { className: 'dvg-menu-label' }, entry.label),
							h('span', { className: 'dvg-menu-progress', 'aria-hidden': true },
								h('span', { className: 'dvg-menu-progress-fill', style: { width: `${percentOf(entry)}%` } }))),
						h('span', { className: 'dvg-menu-value' }, progressText(entry)));
					}
					return h('div', { key: entry.id, className: 'dvg-menu-row', role: 'none' },
						row({
							key: entry.id,
							role: 'menuitemcheckbox',
							checked: entry.enabled,
							label: entry.label,
							value: localValue(entry),
							onSelect: () => {
								if (!entry.downloaded) onLocalDownload(entry.id);
								else if (entry.enabled) onLocalDisable(entry.id);
								else onLocalEnable(entry.id);
							},
						}),
						entry.downloaded ? action(entry, 'remove') : action(entry, 'download'));
				};
				items = [
					head('On-device languages'),
					localModels.map(entryRow),
				];
				note = localModels.length === 0
					? 'Checking what is on disk…'
					: 'Tap a family to download it (31–39 MB). The download button does the same; the bin deletes its model from the disk. Tap an enabled family to stop using it.'
						+ (status?.language === 'auto'
							? ' Automatic spoken language picks among the enabled families.'
							: ` Spoken language is pinned to ${spokenLanguage} — set Automatic in Settings → General → Voice input, or enable that family.`);
			} else if (pane === 'language') {
				items = [
					head('Translate to'),
					LANGUAGES.filter(([code]) => code !== 'auto').map(([code, label]) => row({
						key: code, role: 'menuitemradio', checked: code === target, label,
						onSelect: () => { onTarget(code); setPane('root'); },
					})),
				];
			} else {
				items = [
					row({ key: 'engine', label: 'Engine', value: engine === 'local' ? 'On-device' : 'Gemini', pane: 'engine', onSelect: () => { setOpener('engine'); setPane('engine') } }),
					row({ key: 'mode', label: 'Mode', value: modeLabel, pane: 'mode', onSelect: () => { setOpener('mode'); setPane('mode') } }),
					systemAudio ? row({ key: 'input', label: 'Input', value: sourceLabel, pane: 'input', onSelect: () => { setOpener('input'); setPane('input') } }) : null,
					engine === 'local'
						? row({ key: 'languages', label: 'Languages', value: languagesValue, pane: 'languages', onSelect: () => { setOpener('languages'); setPane('languages'); } })
						: null,
					mode === 'dictation' && engine !== 'local' ? row({
						key: 'translate', role: 'menuitemcheckbox', checked: translate, label: `Translate to ${language}`,
						onSelect: () => onTranslate(!translate),
					}) : null,
					mode === 'dictation' && translate && engine !== 'local'
						? row({ key: 'target', label: 'Translation language', value: language, pane: 'language', onSelect: () => { setOpener('target'); setPane('language') } })
						: null,
					shortcutAvailable ? row({
						key: 'shortcut', role: 'menuitemcheckbox', checked: shortcutState !== 'off', label: 'System-wide shortcut',
						disabled: shortcutState === 'starting', onSelect: onShortcut,
					}) : null,
					mode === 'meeting' ? row({ key: 'import', label: 'Import a file and summarize', onSelect: onImport }) : null,
					needsKey && engine !== 'local' ? row({ key: 'key', label: 'Add a Gemini key', onSelect: onAddKey }) : null,
					h('div', { key: 'sep', className: 'dvg-menu-sep', role: 'separator' }),
				];
				note = statusLine;
			}

			const card = h('div', {
				ref: menu,
				id: MENU_ID,
				className: 'dvg-menu',
				onBlur: onLeave,
				style: {
					right: place === null ? 12 : place.right,
					bottom: place === null ? 12 : place.bottom,
					maxHeight: place === null ? undefined : place.maxHeight,
					visibility: place === null ? 'hidden' : 'visible',
				},
			},
			h('div', { className: 'dvg-menu-list', role: 'menu', 'aria-label': 'Voice settings' }, items),
			note === null ? null : h('div', { className: 'dvg-menu-note', role: 'status' }, note));

			return createPortal === null ? card : createPortal(card, document.body);
		}

		/**
		 * Accessible names for the two idle-row buttons.
		 *
		 * The microphone keeps the same shape as before — one button that starts
		 * the configured mode — but its name has to say what that mode will
		 * produce: a missing key, an unreachable Host and an active translation all
		 * change the result, and none of them may be silent.
		 * @param {object} options - Host status, mode, translation and target name.
		 * @returns {{ mic: string, menu: string }} the two labels.
		 */
		function composerLabels(options) {
			const { status, mode, translate, modeLabel, targetName } = options;
			const local = status !== null && status.engine === 'local';
			const translating = mode === 'dictation' && translate && !local;
			if (status === null) return { mic: 'Dictate — checking the engine', menu: 'Voice settings' };
			if (status.ok === false) return { mic: 'Dictate — the host is unreachable', menu: 'Voice settings' };
			if (local) {
				if (status.localReady !== true) return { mic: 'On-device transcription is not set up', menu: 'Voice settings — on-device' };
				return translating
					? { mic: `Dictate and translate to ${targetName}`, menu: `Voice settings — translating to ${targetName}` }
					: { mic: `Start ${modeLabel.toLowerCase()} — on-device`, menu: 'Voice settings — on-device' };
			}
			if (status.configured !== true) return { mic: 'Add a Gemini key to dictate', menu: 'Voice settings' };
			return translating
				? { mic: `Dictate and translate to ${targetName}`, menu: `Voice settings — translating to ${targetName}` }
				: { mic: `Start ${modeLabel.toLowerCase()}`, menu: 'Voice settings' };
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
			const gear = React.useRef(null);
			const confirmButton = React.useRef(null);
			const cancelConfirmation = React.useRef(null);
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
			const [menuOpen, setMenuOpen] = React.useState(false);
			const [mode, setMode] = React.useState('dictation');
			const [translate, setTranslate] = React.useState(false);
			const [source, setSource] = React.useState(null);
			const [confirmation, setConfirmation] = React.useState(null);
			const [transcript, setTranscript] = React.useState('');
			const [summary, setSummary] = React.useState('');
			const [rejected, setRejected] = React.useState(0);
			const [shortcutState, setShortcutState] = React.useState('off');
			const [localStatus, setLocalStatus] = React.useState(null);
			const localUsableHint = React.useRef(null);
			const expanded = phase !== 'idle';

			React.useEffect(() => { if (store.value === null) void refresh(); }, []);

			// While the settings card is open, follow the on-device state so downloads
			// and enable switches show up right in the card. When the set of usable
			// local models changes, refresh the shared status (localReady) too.
			React.useEffect(() => {
				if (!menuOpen || status?.api !== HOST_API) return undefined;
				let alive = true;
				const load = () => {
					call('/local/status').then(answer => {
						if (!alive) return;
						setLocalStatus(answer);
						const usable = answer.baseReady === true && answer.models.some(entry => entry.enabled && entry.downloaded);
						if (localUsableHint.current !== usable) {
							localUsableHint.current = usable;
							void refresh();
						}
					}, () => undefined);
				};
				load();
				const timer = setInterval(load, 1200);
				return () => { alive = false; clearInterval(timer); };
			}, [menuOpen, status?.api]);

			React.useLayoutEffect(() => {
				onActiveChange?.(expanded);
				return () => { onActiveChange?.(false); };
			}, [expanded, onActiveChange]);

			const post = (path, body, signal, timeoutMs) => call(path, { method: 'POST', body: JSON.stringify(body), signal, timeoutMs });
			const release = run => {
				if (run?.device !== SYSTEM_DEVICE && (run?.stage === 'starting' || store.value?.holdMic !== true || document.hidden)) releaseMic();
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
				setMenuOpen(false);
				setConfirmation(null);
				setBusy(false);
				setKeyDraft('');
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
				if (phase !== 'confirm' || !document.hasFocus()) return;
				const action = confirmation?.action;
				const initial = action === 'commit' || action === 'send' || locked ? cancelConfirmation : confirmButton;
				initial.current?.focus();
			}, [phase, confirmation, locked]);

			function createRun(current, selectedMode, fromFile = false) {
				const configured = chosenDevice(current.inputDevice);
				const device = source === SYSTEM_DEVICE ? SYSTEM_DEVICE
					: source === 'microphone' && configured === SYSTEM_DEVICE ? '' : configured;
				const bytes = Number.isFinite(current.maxAudioBytes) ? current.maxAudioBytes : 8 * 1024 * 1024;
				const duration = Number.isFinite(current.maxDurationSeconds) ? current.maxDurationSeconds : FALLBACK_MAX_SECONDS;
				const meeting = selectedMode === 'meeting';
				const cap = meeting ? MEETING_SECONDS : Math.max(0, Math.min(duration, (bytes - 44) / 32000));
				return {
					current, selectedMode, device, cap, bytes, duration,
					translate: selectedMode === 'dictation' && translate && current.engine !== 'local',
					fromFile, sessionId: props.sessionId,
					span: inputActions.captureInsertion?.(),
					controller: new AbortController(), stage: 'starting',
					pcm: [], total: 0, chunksInFlight: 0, liveId: null, chain: Promise.resolve(),
					hadDelta: false, receivedText: '', blocked: false, failure: null,
				};
			}

			function adopt(run, startPhase) {
				active.current = run;
				setMenuOpen(false);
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
				run.pcm.length = 0;
				setLivePhrases(count => count + 1);
				if (!run.blocked && insert(run, text)) return;
				run.blocked = true;
				setPending(previous => (previous ?? '') + text);
				setMessage('The draft changed. The remaining transcript is ready to copy or insert.');
			}

			function acceptLiveAnswer(run, answer) {
				if (active.current !== run) return;
				if (answer.sourceSpeech === true) run.sourceSpeech = true;
				// The Host already returns the cumulative transcript. Recover a delta
				// consumed by a response that was lost before reaching the browser.
				const delta = typeof answer.text === 'string' && answer.text.startsWith(run.receivedText)
					? answer.text.slice(run.receivedText.length) : answer.delta;
				if (typeof delta !== 'string' || !delta) return;
				run.receivedText += delta;
				liveDelta(run, delta);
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
				run.open = post('/live/start', {
					streaming: true, model: run.current.model, translate: run.translate,
				}, run.controller.signal, 24000).then(result => {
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
				if (!run.stream || ((run.current.fallbackModel || run.translate) && !run.hadDelta)) run.pcm.push(chunk);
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
					const answer = await post('/live/chunk', { id: run.liveId, ...body }, run.controller.signal, 10000);
					acceptLiveAnswer(run, answer);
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
				if (current.engine === 'local' ? current.localReady !== true : current.configured !== true) {
					if (current.engine === 'local') {
						setMessage('On-device transcription is not set up yet. In Settings → General → Voice input, enable and download a language — or switch the engine back to Gemini.');
						setPhase('note');
						return;
					}
					setPhase('setup');
					return;
				}
				const run = createRun(current, mode);
				run.global = trigger.startsWith('global-');
				const translateActive = mode === 'dictation' && translate && current.engine !== 'local';
				run.stream = current.live && current.realtimeAvailable !== false && mode === 'dictation' && (translateActive || !current.textCommands);
				run.gate = current.noiseGate && mode !== 'meeting' ? createNoiseGate(current.noiseThreshold, bytes => acceptAudio(run, bytes), () => queueRealtime(run, { pause: true })) : null;
				const onAudio = bytes => { if (run.gate) run.gate.push(bytes); else acceptAudio(run, bytes); };
				const onError = error => fail(run, error);
				run.capture = run.device === SYSTEM_DEVICE
					? createSystemCapture(onAudio, onError)
					: createLiveCapture(run.device, onAudio, onError);
				run.stopOnReady = false;
				adopt(run, 'starting');
				// Open the model session while the microphone wakes up: the socket
				// handshake overlaps the permission prompt instead of delaying the
				// first phrase by its whole duration.
				if (run.stream) startRealtime(run);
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
					if (active.current !== run) return;
					release(run);
					run.gate?.finish();
					if (run.selectedMode === 'meeting') {
						const meetingAudio = joinPcm(run.pcm);
						run.pcm.length = 0;
						await finishMeeting(run, meetingAudio);
						return;
					}
					if (run.stream && run.total > 0) {
						await run.chain;
						if (active.current !== run) return;
						if (run.liveId) {
							try {
								const answer = await post('/live/finish', { id: run.liveId }, run.controller.signal, run.translate ? 50000 : 19000);
								run.liveId = null;
								if (active.current !== run) return;
								acceptLiveAnswer(run, answer);
								if (answer.warning) run.failure = new Error(answer.warning);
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
					if (run.total === 0 || (run.stream && !run.failure && (!run.translate || !run.sourceSpeech))) {
						dropLive(run);
						endBatch(run, { text: '' });
						return;
					}
					if (run.failure && !run.current.fallbackModel) throw run.failure;
					if (run.stream && run.failure) dropLive(run);
					const answer = await upload(run, joinPcm(run.pcm), undefined,
						run.stream ? run.current.fallbackModel
							: run.current.live && run.current.realtimeAvailable !== false ? 'gemini-3.5-transcribe' : run.current.model);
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

			/**
			 * Store the translation target from the composer card.
			 *
			 * The value lives in the plugin's preferences file like every other
			 * setting, so the Settings row and this card never disagree.
			 * @param {string} targetLanguage - language code from `LANGUAGES`.
			 */
			async function saveTarget(targetLanguage) {
				try {
					const next = await post('/prefs', { targetLanguage }, undefined, 15000);
					acceptStatus(next);
				} catch (error) {
					setMessage(describe(error));
					setPhase('note');
				}
			}

			/**
			 * Switch between the Gemini and the on-device engine from the composer card.
			 * @param {string} next - 'gemini' or 'local'.
			 */
			async function saveEngine(next) {
				if (next !== 'gemini' && next !== 'local') return;
				try {
					acceptStatus(await post('/prefs', { engine: next }, undefined, 15000));
				} catch (error) {
					setMessage(describe(error));
					setPhase('note');
				}
			}

			const localModelsNow = () => (Array.isArray(status?.localModels) ? status.localModels : []);

			/** Enable one language family and ask the Host to fetch its model. */
			async function downloadLocalModel(id) {
				const next = Array.from(new Set([...localModelsNow(), id]));
				try {
					acceptStatus(await post('/prefs', { localModels: next }, undefined, 15000));
					setLocalStatus(await post('/local/download', { model: id }, undefined, 15000));
				} catch (error) {
					setMessage(describe(error));
					setPhase('note');
				}
			}

			/** Use an already downloaded family. */
			async function enableLocalModel(id) {
				if (localModelsNow().includes(id)) return;
				try {
					acceptStatus(await post('/prefs', { localModels: [...localModelsNow(), id] }, undefined, 15000));
					setLocalStatus(await call('/local/status'));
				} catch (error) {
					setMessage(describe(error));
					setPhase('note');
				}
			}

			/** Stop using a family; its file stays on disk. */
			async function disableLocalModel(id) {
				if (!localModelsNow().includes(id)) return;
				try {
					acceptStatus(await post('/prefs', { localModels: localModelsNow().filter(item => item !== id) }, undefined, 15000));
					setLocalStatus(await call('/local/status'));
				} catch (error) {
					setMessage(describe(error));
					setPhase('note');
				}
			}

			/** Delete a downloaded family and stop using it. */
			async function removeLocalModel(id) {
				try {
					setLocalStatus(await post('/local/remove', { model: id }, undefined, 20000));
					acceptStatus(await call('/status'));
				} catch (error) {
					setMessage(describe(error));
					setPhase('note');
				}
			}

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
				const generation = revision.current;
				setBusy(true);
				setNote('');
				try {
					const next = await call('/key', { method: 'POST', body: JSON.stringify({ value }) });
					acceptStatus(next);
					if (revision.current !== generation) return;
					setKeyDraft('');
					setPhase('idle');
				} catch (error) {
					if (revision.current === generation) setNote(describe(error));
				} finally {
					if (revision.current === generation) setBusy(false);
				}
			};

			const capSeconds = active.current?.cap ?? FALLBACK_MAX_SECONDS;
			const streaming = active.current?.stream === true;
			const globalAvailable = status?.shortcutScope === 'system' && status.shortcutMode !== 'off' && status.systemAudioPlatform;
			const modeLabel = mode === 'command' ? 'Voice command' : mode === 'meeting' ? 'Meeting' : 'Dictation';
			const hostDown = status !== null && status.ok === false;
			const localEngine = status?.engine === 'local';
			const needsKey = status === null || hostDown || (localEngine ? status.localReady !== true : status.configured !== true);

			if (!expanded) {
				// The idle row is the microphone and one settings button. Every other
				// voice control moved into the card `VoiceMenu` draws, so the composer
				// keeps the same single-row rhythm it has without this plugin.
				const targetName = LANGUAGES.find(([code]) => code === (status?.targetLanguage ?? 'en'))?.[1] ?? 'English';
				// Translation changes what the microphone will produce, so it has to
				// be visible without opening the card: the label says it and the
				// settings button carries a small brand dot.
				const translating = mode === 'dictation' && translate && !localEngine;
				const activeSource = source ?? (chosenDevice(status?.inputDevice) === SYSTEM_DEVICE ? SYSTEM_DEVICE : 'microphone');
				const { mic: micLabel, menu: menuLabel } = composerLabels({ status, mode, translate, modeLabel, targetName });
				return h(React.Fragment, null,
					h('span', { className: 'dvg-anchor', ref: root },
						h('button', {
							type: 'button', className: 'dvg-mic', title: micLabel, 'aria-label': micLabel,
							'aria-keyshortcuts': ['hold', 'toggle'].includes(status?.shortcutMode) ? 'Control+Shift+F9' : undefined,
							disabled: locked,
							onMouseDown: event => { event.preventDefault(); },
							onClick: () => { setMenuOpen(false); void start(); },
						}, micIcon(18), needsKey && status?.ok ? h('span', { className: 'dvg-dot', 'aria-hidden': true }) : null),
						h('button', {
							type: 'button', className: 'dvg-mic dvg-gear', ref: gear,
							title: menuLabel, 'aria-label': menuLabel,
							'aria-haspopup': 'menu', 'aria-expanded': menuOpen,
							'aria-controls': menuOpen ? MENU_ID : undefined,
							'data-open': menuOpen, disabled: locked,
							onMouseDown: event => { event.preventDefault(); },
							onClick: () => setMenuOpen(value => !value),
						}, slidersIcon(17), translating ? h('span', { className: 'dvg-badge-dot', 'aria-hidden': true }) : null),
						status?.api === HOST_API && mode === 'meeting'
							? h('input', { key: 'file', type: 'file', hidden: true, ref: fileInput, accept: 'audio/*,video/*',
								onChange: event => {
									const file = event.currentTarget.files?.[0];
									event.currentTarget.value = '';
									void importMeeting(file);
								} })
							: null),
					menuOpen
						? h(VoiceMenu, {
							anchor: gear,
							status,
							mode,
							onMode: setMode,
							source: activeSource,
							onSource: (value) => {
								// Re-picking the current input must not release a held stream:
								// on a shell that asks once, that would prompt again on the
								// next dictation.
								if (value === activeSource) return;
								setSource(value);
								releaseMic();
							},
							engine: status?.engine === 'local' ? 'local' : 'gemini',
							onEngine: (value) => { void saveEngine(value); },
							localStatus,
							onLocalDownload: (id) => { void downloadLocalModel(id); },
							onLocalEnable: (id) => { void enableLocalModel(id); },
							onLocalDisable: (id) => { void disableLocalModel(id); },
							onLocalRemove: (id) => { void removeLocalModel(id); },
							translate,
							onTranslate: setTranslate,
							target: status?.targetLanguage ?? 'en',
							onTarget: (value) => { void saveTarget(value); },
							shortcutAvailable: Boolean(globalAvailable),
							shortcutState,
							onShortcut: () => { void toggleSystemShortcut(); },
							onImport: () => { setMenuOpen(false); fileInput.current?.click(); },
							onAddKey: () => { setMenuOpen(false); setPhase('setup'); },
							onClose: () => setMenuOpen(false),
						})
						: null);
			}
			if (phase === 'setup') {
				return h('div', { className: 'dvg-panel', ref: root, role: 'group', 'aria-label': 'Gemini API key' },
					h('div', { className: 'dvg-panel-head' },
						h('span', { className: 'dvg-title' }, 'Gemini API key'),
						h('button', { type: 'button', className: 'dvg-icon', title: 'Close', 'aria-label': 'Close key setup', onClick: reset }, closeIcon(14))),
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
					h('button', { type: 'button', className: 'dvg-icon', title: 'Cancel', 'aria-label': 'Cancel voice input', onClick: reset }, closeIcon(14)),
					h('span', { className: 'dvg-spinner', 'aria-hidden': true }),
					h('span', { className: 'dvg-status', role: 'status' }, active.current?.device === SYSTEM_DEVICE ? 'Starting system audio…' : 'Waiting for microphone permission…'));
			}

			if (phase === 'recording' || phase === 'sending') {
				const sending = phase === 'sending';
				return h('div', { className: 'dvg-row', ref: root, 'data-voice-phase': phase },
					h('button', { type: 'button', className: 'dvg-icon', title: 'Cancel', 'aria-label': 'Cancel voice input', onClick: reset }, closeIcon(14)),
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
							'aria-hidden': true,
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
					h('button', { type: 'button', className: 'dvg-textbtn', ref: cancelConfirmation, onClick: reset }, 'Cancel'));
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
						: needsKey && !localEngine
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
			const engine = status?.engine === 'local' ? 'local' : 'gemini';
			const localReady = status?.localReady === true;
			const choices = MODELS.filter(name => name !== AUTO_MODEL && !/-live(?:$|-)/u.test(name));
			const silenceStop = status !== null && Number.isFinite(status.silenceStopSeconds) ? status.silenceStopSeconds : 8;
			const [permission, setPermission] = React.useState('unknown');

			const [open, setOpen] = React.useState(false);
			const [keyDraft, setKeyDraft] = React.useState('');
			const [note, setNote] = React.useState('');
			const [tone, setTone] = React.useState('plain');
			const [busy, setBusy] = React.useState(false);
			const [inputs, setInputs] = React.useState([]);
			// On-device engine: catalogue state, download progress and files on disk.
			const [localStatus, setLocalStatus] = React.useState(null);
			const localReadyHint = React.useRef(null);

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

			// While the panel is open, follow the on-device downloads (/local/status is
			// a set of stats on the model folder, so polling it is cheap). When the
			// set of usable local models changes, refresh the shared status too.
			React.useEffect(() => {
				if (!open) return undefined;
				let alive = true;
				const load = () => {
					call('/local/status').then(answer => {
						if (!alive) return;
						setLocalStatus(answer);
						const usable = answer.baseReady === true && answer.models.some(entry => entry.enabled && entry.downloaded);
						if (localReadyHint.current !== usable) {
							localReadyHint.current = usable;
							void refresh();
						}
					}, () => undefined);
				};
				load();
				const timer = setInterval(load, 1200);
				return () => { alive = false; clearInterval(timer); };
			}, [open]);

			const configured = status !== null && status.ok === true && status.configured === true;
			const badge = status === null
				? { state: 'idle', text: 'Checking…' }
				: status.ok === false
					? { state: 'missing', text: 'Host unreachable' }
					: engine === 'local'
						? (localReady ? { state: 'ready', text: 'Ready · on-device' } : { state: 'missing', text: 'On-device not set up' })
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
					if (typeof patch.deviceId === 'string') {
						deviceFallback = null;
						setPendingDevice(null);
					}
					acceptStatus(next);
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

			/** Enable one on-device language: remember it and start the Host's download. */
			const enableLocalModel = async (id) => {
				if (busy) return;
				const current = Array.isArray(status?.localModels) ? status.localModels : [];
				if (current.includes(id)) return;
				await savePref({ localModels: [...current, id] }, 'Downloading the on-device language model…');
				try {
					setLocalStatus(await call('/local/download', { method: 'POST', body: JSON.stringify({ model: id }) }));
				} catch (error) {
					setTone('error');
					setNote(describe(error));
				}
			};

			/** Stop using one on-device language; its file stays until Remove. */
			const disableLocalModel = async (id) => {
				if (busy) return;
				const current = Array.isArray(status?.localModels) ? status.localModels : [];
				if (!current.includes(id)) return;
				await savePref({ localModels: current.filter(item => item !== id) },
					'On-device language disabled. Its file stays on disk until you remove it.');
				try { setLocalStatus(await call('/local/status')); } catch { /* the panel keeps its last snapshot */ }
			};

			/** Delete one model file and disable it. */
			const removeLocalModel = async (id) => {
				if (busy) return;
				setBusy(true);
				setTone('plain');
				setNote('');
				try {
					setLocalStatus(await call('/local/remove', { method: 'POST', body: JSON.stringify({ model: id }) }));
					await refresh();
					setTone('ok');
					setNote('On-device language model removed.');
				} catch (error) {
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
						h('div', { className: 'dvg-settings-title' }, 'Voice input (Gemini & on-device)'),
						h('div', { className: 'dvg-settings-desc' },
							'Transcribe or translate with Google Gemini and your AI Studio key, or transcribe entirely on this computer with tinyasr.')),
					h('div', { className: 'dvg-field' },
						h('span', { className: 'dvg-badge', 'data-state': badge.state }, badge.text),
						h('button', { type: 'button', className: 'dvg-primary', onClick: () => setOpen((value) => !value) },
							open ? 'Done' : 'Configure'))),
				open
					? h('div', { className: 'dvg-settings-body' },
						h('div', { className: 'dvg-field' },
							h('span', { className: 'dvg-field-label' }, 'Engine'),
							h('select', {
								className: 'dvg-select',
								value: engine,
								disabled: busy,
								'aria-label': 'Transcription engine',
								onChange: (event) => {
									const value = event.currentTarget.value;
									void savePref({ engine: value }, value === 'local' ? 'On-device engine selected.' : 'Gemini engine selected.');
								},
							}, [
								h('option', { key: 'gemini', value: 'gemini' }, 'Gemini (cloud, API key)'),
								h('option', { key: 'local', value: 'local' }, 'On-device (tinyasr)'),
							]),
							h('span', { className: 'dvg-note' }, engine === 'local'
								? 'Audio stays on this computer; no Gemini key is used.'
								: 'Audio goes to Google Gemini with your AI Studio key.')),
						engine === 'local'
							? h('div', { className: 'dvg-local' },
								h('div', { className: 'dvg-note' },
									'Only the languages you tick are downloaded — each model is about 31–39 MB, plus ~6.5 MB once for the engine, voice detector and language identifier. Automatic picks among the enabled languages on this computer.'),
								localStatus === null
									? h('div', { className: 'dvg-note' }, 'Checking the on-device models…')
									: [
										h('div', { key: 'models', className: 'dvg-local-list' }, localStatus.models.map(entry => h('div', { key: entry.id, className: 'dvg-local-row' },
											h('label', { className: 'dvg-check' },
												h('input', {
													type: 'checkbox',
													checked: entry.enabled,
													disabled: busy || entry.downloading,
													'aria-label': `Enable ${entry.label}`,
													onChange: (event) => {
														const checked = event.currentTarget.checked;
														void (checked ? enableLocalModel(entry.id) : disableLocalModel(entry.id));
													},
												}),
												h('span', null, `${entry.label} · ${entry.mb} MB`)),
											entry.downloading
												? h('span', { className: 'dvg-note dvg-local-progress', role: 'status' },
													`Downloading ${entry.total > 0 ? Math.round(entry.received / entry.total * 100) : 0}% — ${(entry.received / 1048576).toFixed(1)} of ${(entry.total / 1048576).toFixed(1)} MB`)
												: entry.downloaded
													? h('span', { className: 'dvg-note', 'data-tone': 'ok' }, entry.enabled ? 'Downloaded · enabled' : 'Downloaded')
													: entry.enabled
														? h('span', { className: 'dvg-note', 'data-tone': 'warn' }, 'Not downloaded yet — tick off and on to retry')
														: null,
											entry.error !== null && entry.error !== undefined
												? h('span', { className: 'dvg-note', 'data-tone': 'error' }, String(entry.error))
												: null,
											entry.downloaded
												? h('button', {
													type: 'button', className: 'dvg-textbtn', title: 'Delete this model from the disk', disabled: busy,
													onClick: () => { void removeLocalModel(entry.id); },
												}, 'Remove')
												: null))),
										localStatus.base !== undefined && localStatus.baseReady !== true
											? h('div', { key: 'base', className: 'dvg-note' }, 'The engine files (about 6.5 MB) arrive with the first language you enable.')
											: null,
										h('div', { key: 'foot', className: 'dvg-note' },
											`Stored in ${localStatus.dir || 'the plugin’s model folder'}. Engine: tinyasr (${localStatus.licence || 'GPL-3.0-or-later'}), fetched from its upstream release when you enable a language.`),
									])
							: null,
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
