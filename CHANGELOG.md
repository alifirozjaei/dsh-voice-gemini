# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.2.0] — 2026-12-25

### Added

- **On-device transcription with tinyasr.** A new **Engine** setting switches
  between Gemini (cloud, API key) and **On-device (tinyasr)**, which runs the
  tinyasr WebAssembly recogniser inside a Host worker thread. No API key is
  needed, audio never leaves the machine, and the same live dictation path
  streams text into the draft; Command and Meeting modes run through the batch
  route on the device.
- **Enable only the languages you need.** **Settings → General → Voice input**
  lists twelve language families (31–39 MB each) covering the plugin's spoken
  languages: Persian; English, Russian, Ukrainian; Spanish, Italian, Portuguese;
  French, German; Arabic; Hindi, Marathi, Urdu; Chinese; Japanese; Korean;
  Dutch, Swedish, Norwegian, Danish, Icelandic, Afrikaans; Polish, Czech,
  Slovak; Turkish, Azerbaijani. Ticking a language downloads only its model
  (once per family) plus the ~6.5 MB engine, Silero VAD and language-ID files;
  the panel shows download progress, errors and a Remove button, and the files
  are stored under `<DSH_HOME>/voice-gemini/models`. Every download is verified
  against a pinned SHA-256 digest.
- **The composer card manages it too.** With **Engine → On-device**, the
  **Voice settings** card gains a **Languages** cell; its pane lists the
  families with their state (`35.8 MB · Download`, `Enabled`, `Ready`). Every
  row has its own action button — a **download** arrow while the model is not
  on disk, a **bin** to delete a downloaded model and stop using it — and
  tapping the row downloads it or toggles an installed family. A download in
  progress shows a progress bar with the exact amount (`27% · 10.0 / 37.0 MB`)
  and the Languages cell shows the percentage too. All from the chat page,
  without opening Settings; the panel in Settings keeps the same list with
  errors and the folder path.
- When changes to the on-device engine or its enabled families leave the pinned
  **Spoken language** without its model, the preference falls back to
  **Automatic** (detection among the enabled families); an explicitly chosen
  language is always kept.
- **Automatic or pinned language on the device.** Automatic uses the on-device
  `tinylid` identifier to pick among the enabled languages; a single enabled
  language needs no detection. `zh` is mapped to the model's `zh-Hans` code.
- **Quick card.** The composer card gained an **Engine** row (Gemini /
  On-device); translation rows are hidden while the on-device engine is active.
  The new `/local/status`, `/local/download` and `/local/remove` routes, the
  `/prefs` engine/localModels fields and the local `/live/*` and `/transcribe`
  branches raise the Host API revision to 5.
- Realtime translation now inserts each completed spoken phrase into the draft
  while recording continues. Gemini Live transcribes the phrase and the
  generation model translates it; Hosts without realtime WebSocket support
  keep the existing translate-after-recording flow.

### Changed

- The plugin title is now **Voice input (Gemini & on-device)** in Settings, the
  plugin market and both guides; package description, keywords and locale
  metadata mention on-device transcription.
- On-device models are fetched on demand from the upstream tinyasr release
  (Hugging Face mirror first, pinned GitHub commit as fallback). tinyasr and
  its models are GPL-3.0-or-later and are not part of this MIT package; the
  guides explain the licence and where the files live.
- The local engine covers the same spoken-language list as Gemini. Translation
  needs Gemini (`local-no-translate`); spelling hints, prompt and model
  settings apply to Gemini only.

### Fixed

- The per-row Download/Remove buttons in the Languages pane were styled before
  the base `.dvg-menu-item` rule, so the 32×34 px action button inherited
  `width: 100%` and the rows fell apart. The row/text/progress/action rules now
  follow the base menu rules they refine, with a stylesheet-order test.
- The on-device worker keeps loaded models per worker and reloads them after a
  worker restart; a model in use cannot be removed mid-recording (`busy`).
- PCM16 little-endian audio is converted to float32 and tinyasr word objects
  are joined with the library's own spacing rule (`join` syllables, `\n`
  paragraph breaks).

## [2.1.2] — 2026-12-04

### Documentation

- The badge row keeps only status facts: the download counter and the
  language-guide badges are gone from both guides and from the npm page.

## [2.1.1] — 2026-12-04

### Documentation

- Both guides now open with status badges — published version, monthly
  downloads, license, Node range, the three supported platforms, the DSH
  version — beside links to npm, the changelog and the other language's guide,
  replacing the plain link row. The npm page shows them with this release.
- One wrapped reference link in the guide is on a single line again.

## [2.1.0] — 2026-12-04

### Changed

- **The composer tool row is the microphone and one settings button again.**
  The mode picker, the input picker and the translation toggle moved into a
  quick-settings card that opens from beside the microphone, drawn in the same
  style as the model dropdown in that row: the elevated surface, 34px rows, a
  trailing check, Esc and outside-click to close, portalled so the docked
  composer cannot clip it. The durable preferences — key, model, spoken
  language, vocabulary hints, noise gate, fallback model, permission and
  device list — stay in **Settings → General → Voice input**.
- **Realtime dictation stays a phrase behind, not a turn behind.** A closed
  segment is reopened the moment the model answers it instead of waiting for
  `turnComplete`, and a segment that answers nothing (room noise, a cough)
  releases the recording after 900 ms. The audio that arrived meanwhile is sent
  immediately rather than queued behind the answer.
- Microphone audio is now cut into 100 ms frames instead of 200 ms, and the
  realtime session opens while the microphone wakes up, so the first phrase of
  a dictation arrives sooner.
- A spoken segment closes after 260 ms of silence (was 320 ms) and is capped at
  5 seconds of unbroken speech (was 7), so continuous dictation shows text
  sooner.
- Translation is visible while the card is closed: the microphone is named
  "Dictate and translate to <language>" and the settings button carries a small
  brand dot, so nobody dictates expecting the spoken language and receives a
  translation.

### Fixed

- Realtime fragments are merged defensively for every model: a cumulative frame
  (the whole utterance sent again) is no longer appended a second time, and
  interim text can no longer duplicate in the draft.
- A turn that never answers no longer fails the whole dictation: the stall
  guard reopens the stream, and only a closed socket ends the session.
- Dropped the `audioWorklet` status flag the page cannot verify; the page now
  probes AudioWorklet itself and falls back to the compatible recorder.
- The quick-settings card closes when focus leaves it, keeps Arrow/Home/End
  navigation, and exposes a valid menu tree: its heading and notes are
  presentational, the status line is a live region, and the back button is a
  menu item.
- Re-picking the audio input that is already chosen no longer releases the held
  microphone stream, which could have made the next dictation prompt for
  permission again.
- `npm test` discovers every suite, including the composer test.
- A fresh installation listens in **Automatic**: the bundle patch, the Host
  default and the settings row all keep `auto`, and a test now fails if the
  published patch ever pins a single spoken language.

### Added

- Validate RIFF framing, sample alignment, and actual JSON body sizes before
  forwarding recordings. Preserve existing settings when their file cannot
  be read for an update.
- Recover cumulative transcript text when a chunk response is lost, and keep
  the available text from an interrupted realtime session.
- Prefer AudioWorklet for microphone capture. Retain the compatible recorder
  and select a batch model on Hosts without WebSocket support.
- Release recording and shortcut resources on cancellation and disconnect.
  Clarify setup, privacy, compatibility, and troubleshooting in both guides.
- Tests for the composer contract (two buttons in the row, card panes, mode,
  input, translation, meeting, missing key) and for the realtime turn
  contract (immediate reopen, silent turn, stall guard).

### Documentation

- Both guides describe the two-button composer row, the quick-settings card and
  the new realtime timing.

## [2.0.0] — 2026-12-04

_Prepared as 2.0.0 and superseded by 2.1.0 before publication: the features
below ship in 2.1.0._

- **Translated dictation.** Save a target language and toggle translation in
  the composer. Gemini returns the translated text to the draft.
- **Voice commands.** Recognize fixed multilingual phrases and require
  confirmation before running a workspace command or sending the draft.
- **System audio.** Add macOS Core Audio Taps, Windows WASAPI loopback and
  Linux PipeWire-Pulse/PulseAudio monitors to the microphone flow.
- **Keyboard and text commands.** Add hold and toggle shortcuts in the DSH
  composer, opt-in system-wide hotkeys, and spoken newline, comma and confirm-to-send actions.
- **Text quality.** Add a configurable noise gate, an automatic model option,
  one-shot fallback, and a punctuation preference.
- **Meeting notes.** Transcribe recordings or local files in timestamped
  segments and use the selected DSH model to generate a downloadable Markdown
  summary and transcript.

## [1.7.0] — 2026-12-01

### Added

- **Auto-stop after silence.** A recording ends by itself when nobody has
  spoken for the configured time (8 seconds by default, 5/8/15/30 or off, in
  Settings → General → Voice input). The level meter decides: anything above
  the speech floor restarts the countdown, quiet below it counts as silence.
  The microphone is then released like any other finished recording, so an
  abandoned dictation no longer keeps the device busy.
- The limit is stored in the plugin's preferences file next to the other
  settings, validated on the Host (an integer from 0 to 120), and reported in
  `/status`.

## [1.6.0] — 2026-12-01

### Changed

- The microphone is **released right after each dictation** instead of staying
  reserved for the page lifetime. Holding the device is now an explicit choice:
  a *Keep the microphone open between dictations* switch in the settings row,
  off by default.
- A *Permission* line reports what the browser says about this page's
  microphone grant — `granted`, `asks on the next recording`, or `blocked` —
  which separates a prompt caused by the page's own permission from one caused
  by the desktop shell.

## [1.5.0] — 2026-12-01

### Changed

- Every adjustable setting — model, language, spelling hints and audio input —
  is now saved through `POST /api/voice-gemini/prefs` into the plugin's own
  `<harness home>/voice-gemini.json`, and the settings panel reads those values
  back from `/status`. The Host's projected configuration form refused these
  writes ("the host did not accept that value"), which is why the language
  stayed on Automatic and the model could not be changed.
- The pickers are no longer disabled when that configuration form reports
  itself read-only, since they no longer write through it.
- Validation lives on the Host: a model id must match the model pattern, a
  language must be `auto` or a short code, a hint line is capped at 600
  characters, and a device id is capped at 256.

## [1.4.1] — 2026-12-01

### Fixed

- The real-time capture now runs on a clone of the cached microphone stream
  instead of the stream itself: the two capture kinds no longer share track
  state, so a recording can release its copy while the cached stream stays
  usable for the next one.
- The composer row reports how many phrases the real-time model has returned
  (`listening`, then `2 phrases`), and the console logs each session opening and
  each delta, so a silent live session can be traced without guessing.

## [1.4.0] — 2026-12-01

### Added

- The chosen audio input is stored in the plugin's own file
  (`<harness home>/voice-gemini.json`) through a `POST /device` route, instead
  of the settings form. A Host whose projected config schema lacks the field
  cannot accept a form write, which is why the picker reported that the Host
  could not store the input; this file survives restarts regardless.
- A choice the Host still refuses stays visible in the picker and applies for
  the page, so the selection never silently snaps back.

## [1.3.3] — 2026-12-01

### Fixed

- The **Audio input** list stayed empty, so the picker could only offer the
  default device. Chromium hides the names and ids of audio inputs until the
  origin holds a microphone grant, and the list was read once when the panel
  mounted — before any grant existed. It is now re-read after every successful
  microphone open and on `devicechange`, and an empty list explains why.
- Choosing a device could do nothing when the Host could not store the value
  (an older Host without the `inputDevice` field). The choice now applies for
  the page immediately, with a note that a restart makes it permanent.
- A stored device id that no longer exists (Chromium rotates ids, a device is
  unplugged) fell back to an error; it now falls back to the default input and
  says so in the console.

## [1.3.2] — 2026-12-01

### Added

- The settings row reports how many times the microphone has actually been
  opened since the page loaded, and offers **Release** to give the device back
  without closing the app. If the counter stays at 1 while the system still
  asks for permission, the prompt is not coming from `getUserMedia`.

## [1.3.1] — 2026-12-01

### Fixed

- The permission dialog appeared on every microphone click. The plugin now
  acquires one microphone stream when the first recording starts, keeps it for
  the lifetime of the page, and reuses it — a desktop shell may ask for every
  `getUserMedia` call, and reusing the live stream is the only behaviour a page
  can guarantee on macOS, Windows and Linux alike. Closing the app, reloading,
  unplugging the device or changing the input in Settings releases it.
- Failure messages now name the platform's own switch: System Settings →
  Privacy & Security → Microphone on macOS, Settings → Privacy & security →
  Microphone on Windows, and the page's own permission on Linux. A device held
  by another application ("busy") is reported separately, and a missing device
  points at the input picker.

## [1.3.0] — 2026-12-01

### Added

- An **Audio input** picker in Settings → General. It lists every input device,
  and a loopback device (BlackHole, Soundflower, an aggregate device) shows up
  there as well — choosing it transcribes what the machine plays, which is the
  only way a browser page can hear system audio on macOS. Capture still starts
  only when the microphone button is pressed; nothing listens in the
  background.
- A chosen device bypasses echo cancellation, noise suppression and automatic
  gain: a loopback carrying music or a call should arrive untouched, while the
  default microphone keeps the speech processing.

### Changed

- The settings row explains the loopback requirement when no such device is
  installed, instead of silently offering a picker that cannot do it.

## [1.2.0] — 2026-12-01

### Added

- A live level waveform in the composer row: 28 bars driven by the
  microphone's RMS history, scrolling right to left, in both modes.
- Real-time dictation writes into the draft while you speak. The plugin now
  owns the turn boundaries: the model's own detector is disabled, a segment
  ends after 320 ms of silence (a natural pause) or at a 7-second cap for
  unbroken speech, and the model answers that segment immediately. Measured:
  the phrase for audio at 4.9 s reached the page at 4.9 s, and a 17-second
  dictation produced three deltas whose assembly equals the final text exactly.

### Changed

- The one-shot models are unchanged by design: they still require the finished
  recording and answer once.

### Fixed

- `open` was both the session's method and its segment flag, which made
  `session.open is not a function` at run time.

## [1.1.1] — 2026-12-01

### Fixed

- `session.takeTurns is not a function`: the real-time session's reader was
  renamed to `takeDelta` but the two live routes still called the old name, so
  every transcription answered 500. The Host now returns one `delta` string —
  the exact suffix the page has not appended yet — instead of a turn list.
- A cold start registered no routes at all: the Host read `ctx.connection`
  eagerly during activation, before the service existed, and never retried, so
  every route answered 404 after a restart while the plugin row still showed
  `active`. Registration now waits for the service with `ctx.inject` and falls
  back to an eager mount only when the context has no `inject`.
- Finishing a real-time recording gave up after 700 ms even when no phrase had
  arrived yet, which turned a whole recording into «no speech was recognised».
  It now waits for the first answer, and only uses the short beat when text is
  already in hand.
- Refusals with no JSON body now name the cause: 404 says the Host is running
  older plugin code, 401 says the page lost its session. The status payload
  carries `api: 2`, and the settings row warns when the page is newer than the
  Host.

## [1.1.0] — 2026-12-01

### Added

- `gemini-3.5-transcribe-live` as the default model, with live dictation: one
  `bidiGenerateContent` session stays open per recording, the browser streams
  16 kHz mono PCM in 200 ms slices, and every phrase the model returns is
  inserted into the draft while the person is still speaking. Four new routes:
  `live/start`, `live/chunk`, `live/finish`, `live/cancel`; sessions expire
  after two idle minutes and at most four may be open.
- The browser capture for that path: AudioContext + ScriptProcessor with
  drift-free linear resampling, a 200 ms flush cadence, and serialized uploads
  so phrases arrive in order.
- The model list offers both transcription models, and the settings row
  explains the real-time trade-off when a `-live` model is selected.
- `needsLive()`, `pcmFromWave()`, `mergeTranscript()` and `LiveSession` with
  tests covering stereo/44.1 kHz conversion, cumulative and incremental
  fragments, the live status flag, and every real-time route's validation.

### Fixed

- Half-spaces in the transcript: a verbal prefix that the model split with a
  plain space («می خواهم») or glued to its verb («میخواهم») is restored to the
  Persian half-space, using a verb-stem whitelist and an exception list so
  «میدان», «میگو» and «میز» are left alone. Plurals and comparatives are never
  rewritten.
- Filled buttons were invisible in the dark theme: the brand token is a light
  surface there, so white text on it disappeared. The primary and stop buttons
  now invert the label and base tokens instead.
- The optional "other model id" field duplicated the selected model; it starts
  empty with a placeholder now.
- Error sentences wrap in the composer instead of being clipped to one line.

## [1.0.0] — 2026-12-01

### Added

- A microphone in the composer tool row (`conversation.input.activity`) that
  records with MediaRecorder, resamples to 16 kHz mono in the browser, and
  inserts the transcription at the cursor position captured when recording
  started.
- Host-side transcription through Gemini (`models/<model>:generateContent` with
  inline audio), with one automatic retry on a busy or rate-limited answer.
- `gemini-3.5-transcribe` as the default model; Flash alternatives and a custom
  model id in the settings row.
- Settings → General row: API key (stored in the credential store), model,
  spoken language, spelling hints, and a Test button that checks the key against
  the model list.
- Persian-aware prompt that keeps ZWNJ and does not switch the spoken language.
- Four authenticated Host routes under `/api/voice-gemini`: `status`,
  `transcribe`, `key`, `test`.
- Recording limits of 120 seconds and 8 MiB, enforced on the Host before any
  network call, and a WAV header measurement so the limit is about audio, not
  bytes guessed from base64.
- Cancellation on `Esc`, window blur, hidden tab, or conversation switch, so a
  recording can never land in another draft.
- Host route tests (`node --test tests/`) and an opt-in live check against
  Gemini (`tests/live.mjs`).

[1.0.0]: https://github.com/alifirozjaei/dsh-voice-gemini/releases/tag/v1.0.0
