/**
 * Composer UI tests: the idle row stays two buttons, and the quick-settings
 * card offers exactly the choices the composer is allowed to own.
 *
 * The bundle is a browser artifact, so this file runs its factory in a VM with
 * a small React stand-in that keeps hook slots and can re-render on a setter,
 * then walks the returned element tree. It catches the failures a real click
 * would hit first — an undefined name in a branch, a row that lost its key, a
 * control that crept back into the tool row.
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
const anchor = 'return module.exports;'
assert.ok(source.includes(anchor))
const instrumented = source.replace(anchor, 'return { VoiceMenu, VoiceActivity, composerLabels, apply: exports.apply, __store: store };')

/**
 * React stand-in: element records, hook slots, and a re-render on a setter.
 * Effects run once per slot, which is enough for a component whose effects
 * only attach listeners.
 */
function createHarness() {
	const Fragment = Symbol('Fragment')
	const tree = { element: null }
	let slots = []
	let index = 0
	let props = null
	let component = null
	let seeds = null

	const setSlot = (slot, value) => {
		const changed = !Object.is(slots[slot], value)
		slots[slot] = value
		if (changed) render()
	}

	const React = {
		Fragment,
		createElement(type, elementProps, ...children) {
			return {
				type,
				props: { ...(elementProps ?? {}), children: children.length <= 1 ? children[0] : children },
			}
		},
		useState(initial) {
			const slot = index++
			if (!(slot in slots)) {
				slots[slot] = seeds !== null && Object.hasOwn(seeds, slot)
					? seeds[slot]
					: (typeof initial === 'function' ? initial() : initial)
			}
			return [slots[slot], value => setSlot(slot, typeof value === 'function' ? value(slots[slot]) : value)]
		},
		useRef(initial) {
			const slot = index++
			if (!(slot in slots)) slots[slot] = { current: initial ?? null }
			return slots[slot]
		},
		useEffect() { index++ },
		useLayoutEffect() { index++ },
		useCallback(callback) { index++; return callback },
		useMemo(factory) { index++; return factory() },
		useSyncExternalStore(_subscribe, read) { index++; return read() },
	}

	function render() {
		index = 0
		tree.element = component(props)
		return tree.element
	}

	return {
		React,
		render(nextComponent, nextProps, initialSlots = null) {
			component = nextComponent
			props = nextProps
			slots = []
			seeds = initialSlots
			return render()
		},
		latest() { return tree.element },
	}
}

/** Walk an element tree depth-first. */
function walk(element, visit) {
	if (element === null || element === undefined || typeof element !== 'object') return
	if (Array.isArray(element)) {
		for (const child of element) walk(child, visit)
		return
	}
	visit(element)
	const children = element.props?.children
	if (children !== undefined) walk(children, visit)
}

/** Every string rendered inside one element. */
function textOf(element) {
	const parts = []
	walk(element, node => {
		const children = node.props?.children
		if (typeof children === 'string' || typeof children === 'number') parts.push(String(children))
	})
	return parts.join('')
}

/** Buttons of the card, in order. */
function rows(card) {
	const found = []
	walk(card, node => {
		if (node.type === 'button' && String(node.props?.className ?? '').split(/\s+/u).includes('dvg-menu-item')) found.push(node)
	})
	return found
}

/** The primary text of one row (its value and check mark are not part of it). */
function labelOf(row) {
	let label = ''
	walk(row, node => {
		if (node.props?.className === 'dvg-menu-label') label = textOf(node).trim()
	})
	return label
}

function rowLabels(card) {
	return rows(card).map(labelOf)
}

/** Choice rows of a drilled pane, without its "back" row. */
function options(card) {
	return rows(card)
		.map(row => ({ row, label: labelOf(row) }))
		.filter(option => option.label !== '')
}

function optionLabels(card) {
	return options(card).map(option => option.label)
}

function buttons(tree) {
	const found = []
	walk(tree, node => { if (node.type === 'button') found.push(node) })
	return found
}

/** `LANGUAGES` in the bundle lists 20 codes; the target picker drops `auto`. */
const LANGUAGES_COUNT = 19

const hostStatus = {
	ok: true,
	api: 5,
	engine: 'gemini',
	localModels: [],
	localReady: false,
	configured: true,
	model: 'gemini-3.5-transcribe-live',
	live: true,
	targetLanguage: 'en',
	systemAudioPlatform: 'darwin',
	shortcutScope: 'composer',
	shortcutMode: 'off',
	inputDevice: '',
	holdMic: false,
	silenceStopSeconds: 8,
	maxDurationSeconds: 120,
};

function menuProps(overrides = {}) {
	return {
		anchor: { current: null },
		status: hostStatus,
		mode: 'dictation',
		onMode: () => {},
		source: 'microphone',
		onSource: () => {},
		translate: false,
		onTranslate: () => {},
		target: 'en',
		onTarget: () => {},
		shortcutAvailable: false,
		shortcutState: 'off',
		onShortcut: () => {},
		onImport: () => {},
		onAddKey: () => {},
		onClose: () => {},
		...overrides,
	};
}

/** Style tags the bundle appends through its host-context `apply`. */
const appended = []
const harness = createHarness()
let api
runInNewContext(instrumented, {
	window: {
		__ModuleLoader__: {
			load({ factory }) {
				api = factory(name => (name === 'react' ? harness.React : {}))
			},
		},
		addEventListener() {},
		removeEventListener() {},
		innerWidth: 1280,
		innerHeight: 800,
		setTimeout,
		clearTimeout,
	},
	document: {
		querySelector: () => null,
		createElement: () => ({ dataset: {}, style: {}, textContent: '', remove() {} }),
		head: { appendChild(tag) { appended.push(tag) } },
		body: {},
		addEventListener() {},
		removeEventListener() {},
		hidden: false,
		hasFocus: () => true,
		baseURI: 'http://127.0.0.1:53277/',
	},
	navigator: { userAgent: 'test', mediaDevices: undefined, permissions: undefined },
	console,
	URL,
	fetch: () => Promise.reject(new Error('no network in this test')),
	React: harness.React,
});

/** SettingsRow as registered by the bundle's apply, for the panel tests. */
let settingsRow = null

test('the idle composer row is the microphone and one settings button', () => {
	const tree = harness.render(api.VoiceActivity, {
		inputActions: {},
		locked: false,
		onActiveChange: () => {},
		sessionId: 'session-1',
	})
	const found = buttons(tree)
	assert.equal(found.length, 2, 'no extra control may return to the tool row')
	assert.match(found[0].props.className, /dvg-mic/u)
	// The store has not answered yet in this harness, so the button says so
	// instead of claiming it can dictate.
	assert.equal(found[0].props['aria-label'], 'Dictate — checking the engine')
	assert.match(found[1].props.className, /dvg-gear/u)
	assert.equal(found[1].props['aria-haspopup'], 'menu')
	assert.equal(found[1].props['aria-expanded'], false)
	assert.equal(found[1].props['aria-controls'], undefined, 'aria-controls points at nothing while the card is closed')
	let selects = 0
	walk(tree, node => { if (node.type === 'select') selects++ })
	assert.equal(selects, 0, 'the mode and input pickers belong in the card')
	assert.equal(tree.props.children[1], null, 'the card is closed until asked for')

	// Pressing the settings button opens exactly that card and names it.
	found[1].props.onClick()
	const opened = buttons(harness.latest())
	assert.equal(opened[1].props['aria-expanded'], true)
	assert.equal(opened[1].props['aria-controls'], 'dvg-voice-menu')
	const card = harness.latest().props.children[1]
	assert.equal(card.type, api.VoiceMenu, 'the card is the component, not a copy of its markup')
	opened[1].props.onClick()
	assert.equal(buttons(harness.latest())[1].props['aria-expanded'], false, 'the same button closes it')
})

test('the microphone name states what a press will produce', () => {
	assert.equal(
		api.composerLabels({ status: null, mode: 'dictation', translate: false, modeLabel: 'Dictation', targetName: 'English' }).mic,
		'Dictate — checking the engine')
	assert.equal(
		api.composerLabels({ status: { ok: false }, mode: 'dictation', translate: false, modeLabel: 'Dictation', targetName: 'English' }).mic,
		'Dictate — the host is unreachable')
	assert.equal(
		api.composerLabels({ status: { ok: true, configured: false }, mode: 'dictation', translate: false, modeLabel: 'Dictation', targetName: 'English' }).mic,
		'Add a Gemini key to dictate')
	const translating = api.composerLabels({
		status: { ok: true, configured: true }, mode: 'dictation', translate: true, modeLabel: 'Dictation', targetName: 'English',
	})
	assert.equal(translating.mic, 'Dictate and translate to English')
	assert.equal(translating.menu, 'Voice settings — translating to English', 'translation stays visible when the card is closed')
	const meeting = api.composerLabels({
		status: { ok: true, configured: true }, mode: 'meeting', translate: true, modeLabel: 'Meeting', targetName: 'English',
	})
	assert.equal(meeting.mic, 'Start meeting', 'translation only applies to dictation')
	assert.equal(meeting.menu, 'Voice settings')

	// On-device engine: no Gemini key is needed, the model download decides readiness.
	const localReady = api.composerLabels({
		status: { ok: true, configured: false, engine: 'local', localReady: true }, mode: 'dictation', translate: false, modeLabel: 'Dictation', targetName: 'English',
	})
	assert.equal(localReady.mic, 'Start dictation — on-device')
	assert.equal(localReady.menu, 'Voice settings — on-device')
	const localMissing = api.composerLabels({
		status: { ok: true, configured: true, engine: 'local', localReady: false }, mode: 'dictation', translate: false, modeLabel: 'Dictation', targetName: 'English',
	})
	assert.equal(localMissing.mic, 'On-device transcription is not set up')
	const localTranslate = api.composerLabels({
		status: { ok: true, engine: 'local', localReady: true }, mode: 'dictation', translate: true, modeLabel: 'Dictation', targetName: 'English',
	})
	assert.equal(localTranslate.mic, 'Start dictation — on-device', 'translation is a Gemini feature and does not mark the local microphone')
})

test('applying the bundle registers both seats once and inserts valid CSS', () => {
	const registered = []
	const ctx = {
		effect(callback) { callback(); return () => {} },
		configForms: { get: () => null },
		slots: {
			inject(_name, callback) { callback(); return () => {} },
			register(options, component) { registered.push({ name: options.name, component }); return () => {} },
		},
	}
	api.apply(ctx)
	assert.deepEqual(registered.map(entry => entry.name), ['conversation.input.activity', 'settings.general.item'])
	assert.equal(typeof registered[0].component, 'function')
	assert.equal(registered[0].component.name, 'VoiceActivity')
	assert.equal(registered[1].component.name, 'SettingsRow')

	// The settings row renders its header even before the Host has answered; it
	// now names both engines.
	settingsRow = registered[1].component
	const header = harness.render(settingsRow, { form: null })
	let heading = ''
	walk(header, node => {
		if (node.props?.className === 'dvg-settings-title') heading = textOf(node)
	})
	assert.equal(heading, 'Voice input (Gemini & on-device)')
	let engineField = false
	walk(header, node => { if (node.props?.['aria-label'] === 'Transcription engine') engineField = true })
	assert.equal(engineField, false, 'the engine field lives in the opened panel')
	assert.equal(appended.length, 1, 'one owned stylesheet, not one per render')
	const css = appended[0].textContent
	assert.match(css, /\.dvg-menu \{/u)
	assert.match(css, /\.dvg-mic \{/u)
	assert.equal((css.match(/\{/gu) ?? []).length, (css.match(/\}/gu) ?? []).length, 'every CSS block is closed')
	// Overrides that refine a base rule must come after it in the stylesheet: the
	// per-row action button (32px) is a `.dvg-menu-item` (width: 100%) and would
	// otherwise inherit the full width and break the Languages layout.
	const at = selector => css.indexOf(selector)
	const base = at('.dvg-menu-item {')
	assert.ok(base > 0)
	for (const override of ['.dvg-menu-row {', '.dvg-menu-action {', '.dvg-menu-item-progress {', '.dvg-menu-item-progress .dvg-menu-value {', '.dvg-menu-item-progress .dvg-menu-label {']) {
		assert.ok(at(override) > base, `${override} must follow the base .dvg-menu-item rule`)
	}
	assert.ok(at('.dvg-menu-row > .dvg-menu-item:first-child {') > at('.dvg-menu-row {'))
})

test('the opened settings panel offers the engine choice, languages and a download control', () => {
	const localStatus = {
		ok: true, engine: 'local', baseReady: false, dir: '/home/u/.dsh/voice-gemini/models', licence: 'GPL-3.0-or-later',
		models: [
			{ id: 'fa', label: 'Persian', plugins: ['fa'], mb: 35.8, bytes: 35815690, enabled: true, downloaded: true, downloading: false, received: 0, total: 35815690, error: null },
			{ id: 'en-ru-uk', label: 'English, Russian, Ukrainian', plugins: ['en', 'ru', 'uk'], mb: 33.4, bytes: 33400935, enabled: false, downloaded: false, downloading: true, received: 10485760, total: 33400935, error: null },
		],
		base: { vad: { present: false }, lid: { present: false }, wasm: { present: false } },
	}
	api.__store.value = { ...hostStatus, engine: 'local', localReady: false, localModels: ['fa'] }
	try {
		// SettingsRow hook slots: 4 permission, 5 open, 6 keyDraft, 7 note, 8 tone,
		// 9 busy, 10 inputs, 11 localStatus.
		const tree = harness.render(settingsRow, { form: null }, { 5: true, 11: localStatus })
		let engineSelect = null
		walk(tree, node => { if (node.props?.['aria-label'] === 'Transcription engine') engineSelect = node })
		assert.ok(engineSelect !== null, 'the engine picker is in the opened panel')
		assert.equal(engineSelect.props.value, 'local')
		const options = []
		walk(engineSelect, node => { if (node.type === 'option') options.push(textOf(node)) })
		assert.deepEqual(options, ['Gemini (cloud, API key)', 'On-device (tinyasr)'])

		const text = textOf(tree)
		assert.match(text, /Persian · 35\.8 MB/u, 'each language family is listed with its size')
		assert.match(text, /Downloaded · enabled/u)
		assert.match(text, /Downloading 31%/u, 'an in-flight download shows its progress')
		let boxes = 0
		let remove = 0
		walk(tree, node => {
			if (node.type === 'input' && node.props?.type === 'checkbox' && String(node.props['aria-label']).startsWith('Enable ')) boxes++
			if (node.type === 'button' && String(node.props?.title).startsWith('Delete this model')) remove++
		})
		assert.equal(boxes, 2, 'one checkbox per language family')
		assert.equal(remove, 1, 'only a downloaded model offers Remove')
	} finally {
		api.__store.value = null
	}
})

test('the quick-settings card offers mode, input and translation only', () => {
	const card = harness.render(api.VoiceMenu, menuProps())
	assert.equal(card.props.className, 'dvg-menu')
	assert.equal(card.props.id, 'dvg-voice-menu', 'the trigger names it with aria-controls')
	assert.equal(typeof card.props.onBlur, 'function', 'focus leaving the card closes it')
	// The surface holds the menu proper plus its explanatory line, which may not
	// be a child of role="menu".
	let menu = null
	walk(card, node => { if (node.props?.role === 'menu') menu = node })
	assert.ok(menu !== null, 'the card contains one menu')
	assert.equal(menu.props.className, 'dvg-menu-list')
	assert.equal(menu.props['aria-label'], 'Voice settings')
	let status = 0
	walk(card, node => { if (node.props?.role === 'status') status++ })
	assert.equal(status, 1, 'the status line is a live region beside the menu')
	assert.deepEqual(rowLabels(card), ['Engine', 'Mode', 'Input', 'Translate to English'])
	assert.equal(card.props.style.visibility, 'hidden', 'placed after the first measure')
})

test('the engine cell switches between Gemini and the on-device engine', () => {
	const changes = []
	harness.render(api.VoiceMenu, menuProps({ onEngine: value => changes.push(value) }))
	options(harness.latest()).find(option => option.label === 'Engine').row.props.onClick()
	assert.deepEqual(optionLabels(harness.latest()), ['Gemini (cloud)', 'On-device (tinyasr)'])
	options(harness.latest()).find(option => option.label === 'On-device (tinyasr)').row.props.onClick()
	assert.deepEqual(changes, ['local'])
})

test('the on-device engine hides Gemini-only rows and offers Languages', () => {
	harness.render(api.VoiceMenu, menuProps({ engine: 'local', status: { ...hostStatus, engine: 'local', localReady: false } }))
	assert.deepEqual(rowLabels(harness.latest()), ['Engine', 'Mode', 'Input', 'Languages'])
	harness.render(api.VoiceMenu, menuProps({ engine: 'local', translate: true, status: { ...hostStatus, engine: 'local', localReady: true } }))
	assert.deepEqual(rowLabels(harness.latest()), ['Engine', 'Mode', 'Input', 'Languages'], 'translation and its target belong to Gemini')
})

test('the Languages pane downloads, enables, disables and removes on-device families', () => {
	const calls = []
	const local = {
		ok: true, engine: 'local', dir: '/tmp/x', licence: 'GPL-3.0-or-later', baseReady: false,
		models: [
			{ id: 'fa', label: 'Persian', plugins: ['fa'], mb: 35.8, bytes: 35815690, enabled: true, downloaded: true, downloading: false, received: 0, total: 35815690, error: null },
			{ id: 'en-ru-uk', label: 'English, Russian, Ukrainian', plugins: ['en', 'ru', 'uk'], mb: 33.4, bytes: 33400935, enabled: false, downloaded: false, downloading: false, received: 0, total: 33400935, error: null },
			{ id: 'ja', label: 'Japanese', plugins: ['ja'], mb: 38.8, bytes: 38764152, enabled: true, downloaded: false, downloading: true, received: 10485760, total: 38764152, error: null },
		],
	}
	const props = menuProps({
		engine: 'local',
		status: { ...hostStatus, engine: 'local', localReady: true, language: 'auto' },
		localStatus: local,
		onLocalDownload: id => calls.push(['download', id]),
		onLocalEnable: id => calls.push(['enable', id]),
		onLocalDisable: id => calls.push(['disable', id]),
		onLocalRemove: id => calls.push(['remove', id]),
	})
	harness.render(api.VoiceMenu, props)
	const languagesCell = rows(harness.latest()).find(row => labelOf(row) === 'Languages')
	assert.match(textOf(languagesCell), /2 enabled/, 'the root cell counts the enabled families (the downloading one included)')
	assert.match(textOf(languagesCell), /27%/, 'and shows the running download percent')

	languagesCell.props.onClick()
	const opts = options(harness.latest())
	assert.deepEqual(opts.map(option => option.label), ['Persian', 'English, Russian, Ukrainian', 'Japanese'])
	assert.equal(opts[0].row.props['aria-checked'], true, 'an enabled family is checked')
	assert.match(textOf(opts[0].row), /Enabled/)
	assert.match(textOf(opts[1].row), /33\.4 MB · Download/, 'a missing family advertises its download')

	// The downloading family shows a progress bar and the exact amount fetched.
	const ja = opts[2].row
	assert.equal(ja.props.disabled, true, 'a downloading family cannot be toggled')
	assert.match(textOf(ja), /27% · 10\.0 \/ 37\.0 MB/, 'percent, megabytes received and the total')
	let fill = null
	walk(ja, node => { if (node.props?.className === 'dvg-menu-progress-fill') fill = node })
	assert.ok(fill !== null, 'a progress bar is rendered under the name')
	assert.equal(fill.props.style.width, '27%')

	// Each family carries its own action button: remove when downloaded, download otherwise.
	const actions = rows(harness.latest()).filter(row => labelOf(row) === '' && row.props['aria-label'] !== 'Back')
	assert.deepEqual(actions.map(row => row.props['aria-label']), ['Remove Persian from disk', 'Download English, Russian, Ukrainian'])
	actions[0].props.onClick()
	actions[1].props.onClick()
	assert.deepEqual(calls, [['remove', 'fa'], ['download', 'en-ru-uk']])

	// The main row toggles: an enabled, downloaded family is disabled; a missing one downloads.
	opts[0].row.props.onClick()
	opts[1].row.props.onClick()
	assert.deepEqual(calls.slice(2), [['disable', 'fa'], ['download', 'en-ru-uk']])
})

test('an enabled but missing family offers an explicit download button', () => {
	const calls = []
	const local = {
		ok: true, engine: 'local', dir: '/tmp/x', licence: 'GPL-3.0-or-later', baseReady: false,
		models: [
			{ id: 'fa', label: 'Persian', plugins: ['fa'], mb: 35.8, bytes: 35815690, enabled: true, downloaded: false, downloading: false, received: 0, total: 35815690, error: 'network failed' },
		],
	}
	harness.render(api.VoiceMenu, menuProps({
		engine: 'local',
		status: { ...hostStatus, engine: 'local', localReady: false, language: 'auto' },
		localStatus: local,
		onLocalDownload: id => calls.push(['download', id]),
		onLocalEnable: id => calls.push(['enable', id]),
	}))
	options(harness.latest()).find(option => option.label === 'Languages').row.props.onClick()
	const fa = options(harness.latest()).find(option => option.label === 'Persian')
	assert.match(textOf(fa.row), /Not downloaded — tap/, 'the row says what to do and the download button repeats it')
	const buttons = rows(harness.latest()).filter(row => labelOf(row) === '' && row.props['aria-label'] === 'Download Persian')
	assert.equal(buttons.length, 1)
	buttons[0].props.onClick()
	fa.row.props.onClick()
	assert.deepEqual(calls, [['download', 'fa'], ['download', 'fa']])
})

test('drilling into a choice returns to the card with the new value', () => {
	const changes = []
	harness.render(api.VoiceMenu, menuProps({ onMode: value => changes.push(value) }))
	const modeRow = rows(harness.latest()).find(row => labelOf(row) === 'Mode')
	assert.match(textOf(modeRow), /Dictation/u)

	modeRow.props.onClick()
	assert.deepEqual(optionLabels(harness.latest()), ['Dictation', 'Voice command', 'Meeting'])
	assert.equal(rows(harness.latest())[0].props['aria-label'], 'Back', 'a drilled pane can go back')
	const checked = options(harness.latest()).filter(option => option.row.props['aria-checked'] === true)
	assert.deepEqual(checked.map(option => option.label), ['Dictation'], 'the current mode carries the check')

	options(harness.latest()).find(option => option.label === 'Meeting').row.props.onClick()
	assert.deepEqual(changes, ['meeting'], 'the choice reaches the composer')
	assert.equal(rowLabels(harness.latest()).includes('Mode'), true, 'and the card returns to its root')
})

test('translation adds its target picker only when it is on', () => {
	const plain = harness.render(api.VoiceMenu, menuProps())
	assert.equal(rowLabels(plain).includes('Translation language'), false)

	const translated = harness.render(api.VoiceMenu, menuProps({ translate: true }))
	assert.deepEqual(rowLabels(translated), ['Engine', 'Mode', 'Input', 'Translate to English', 'Translation language'])

	const languageRow = rows(harness.latest()).find(row => labelOf(row) === 'Translation language')
	languageRow.props.onClick()
	const targets = optionLabels(harness.latest())
	assert.ok(targets.includes('Persian'))
	assert.equal(targets.length, LANGUAGES_COUNT, 'every spoken language is a translation target')
	assert.equal(targets.includes('Automatic'), false, 'translation always names a language')
})

test('meeting mode swaps translation for the file import, and a missing key is offered', () => {
	const meeting = harness.render(api.VoiceMenu, menuProps({ mode: 'meeting' }))
	assert.deepEqual(rowLabels(meeting), ['Engine', 'Mode', 'Input', 'Import a file and summarize'])

	const unconfigured = harness.render(api.VoiceMenu, menuProps({ status: { ...hostStatus, configured: false } }))
	assert.ok(rowLabels(unconfigured).includes('Add a Gemini key'))
	assert.match(textOf(unconfigured), /No Gemini key yet/u)
})
