# Voice input for DeepSeek Harness

[![npm version](https://img.shields.io/npm/v/dsh-voice-gemini?style=flat-square)](https://www.npmjs.com/package/dsh-voice-gemini)
[![license](https://img.shields.io/npm/l/dsh-voice-gemini?style=flat-square)](LICENSE)
[![node](https://img.shields.io/node/v/dsh-voice-gemini?style=flat-square)](package.json)
[![platforms](https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-4f46e5?style=flat-square)](#system-audio-and-global-shortcuts)
[![DeepSeek Harness](https://img.shields.io/badge/DSH-0.2.x-0f1115?style=flat-square)](https://github.com/deepseek-ai/deepseek-harness)
[![changelog](https://img.shields.io/badge/changelog-Keep%20a%20Changelog-6b7280?style=flat-square)](CHANGELOG.md)

Record from the DSH composer, transcribe or translate with your Gemini API key —
or transcribe entirely on your computer with the built-in tinyasr engine — and
insert the result into your draft. The same toolbar supports confirmed workspace
commands, system audio capture and timestamped meeting notes.

## Get started

1. **Install.** Open **Plugins → Add plugin** in DeepSeek Harness, then add
   `dsh-voice-gemini`. If you manage the Web profile from the terminal, run:

   ```sh
   dsh plugin --profile web add dsh-voice-gemini
   ```

2. **Configure.** Open **Settings → General → Voice input (Gemini & on-device) → Configure**.
   For the Gemini engine, add a [Google AI Studio API key](https://aistudio.google.com/apikey)
   and select **Test** to check model availability. A `GEMINI_API_KEY` environment
   variable on the Host is also supported. For the on-device engine, pick
   **Engine → On-device (tinyasr)**, tick the languages you need and wait for
   their downloads — no key is required.
3. **Record.** Open a conversation, place the caret in the composer, and press
   the microphone. Grant microphone access when prompted. Press **Stop and
   transcribe** to finish. The mode, input and translation choices live behind
   the **Voice settings** button beside it.

Use DSH 0.2 with a Chromium-based browser or the DSH desktop app. The Gemini
engine needs outbound access to Gemini from the Host. On-device transcription
needs no network after the first download, only a Host whose Node.js can run
WebAssembly SIMD (Node.js 20 or newer; the relaxed-SIMD build is used where the
runtime supports it). Batch transcription supports Node.js 20.3 or later.
Realtime requires a Host with a global WebSocket implementation, as provided
by Node.js 22 and newer. A Host without WebSocket uses the configured batch
fallback or the one-shot transcription model.

When upgrading, restart the DSH Host and reload the client. If the toolbar slot
is occupied by another voice plugin, its settings page can still open. To use
this microphone in the composer, disable the competing slot provider.

## Composer controls

The composer tool row is two buttons: the microphone and **Voice settings**.
Everything a dictation needs mid-conversation is in the card the second one
opens, drawn in the same style as the model dropdown beside it:

| Row | What it changes |
|---|---|
| **Engine** | Gemini (cloud, API key) or On-device (tinyasr, no key). |
| **Mode** | Dictation, Voice command, or Meeting. |
| **Input** | Microphone or system audio, on a Host that can capture it. |
| **Languages** | On-device only: the language families — tap one to download and enable it, tap again to stop using it, or remove a downloaded model. |
| **Translate to …** | Insert the translation instead of the transcription, and choose its language. |
| **System-wide shortcut** | Arm or disarm the global key for this conversation. |
| **Import a file and summarize** | Meeting mode only. |

With **Engine → On-device**, the same card is also the quick manager for local
transcription: **Languages** lists the families with their state (`35.8 MB ·
Download`, `Enabled`, `Ready`). Every row carries its own button — a **download**
arrow while the model is not on disk, a **bin** once it is downloaded (delete
the file and stop using it) — and tapping the row downloads it, or toggles an
installed family on and off. While a download runs the row shows a progress bar
with the exact amount (`27% · 10.0 / 37.0 MB`) and the Languages cell on the
card shows the percentage too; a downloading family cannot be removed until it
finishes. The Settings panel shows the same list with error text and the folder
path.

The card is transient: **Esc** closes it, clicking anywhere else closes it, and
it never widens the composer. The durable preferences — key, model, spoken
language, vocabulary hints, noise gate, fallback model, permission and device
list — stay in **Settings → General → Voice input**, which remains the single
place to configure the plugin.

## Recording modes

| Mode | Output |
|---|---|
| **Dictation** | Insert spoken text into the draft. The live model inserts finalized phrases as they arrive. One-shot models insert text after Stop. |
| **Dictation + Translate to** | With a realtime model, translate each completed spoken phrase into the selected language and insert it while recording. Other models translate after Stop. |
| **Command** | Recognize a supported standalone phrase and ask for confirmation before taking the action. |
| **Meeting** | Transcribe microphone audio, system audio, or a supported local media file into timestamped segments. Summarize with the selected DSH model and download Markdown. |

Insertion starts at the saved composer selection. If the draft changes before
the result can be applied, use **Insert** or **Copy** to recover the pending
text. Escape cancels the active operation. Switching conversations releases
the recording and any armed system shortcut.

### Keyboard and text commands

Set **Ctrl+Shift+F9** to **Hold to talk** or **Toggle recording**. In hold mode,
release F9 to finish. In toggle mode, press the shortcut again. The composer
scope works while the composer has focus.

For recording outside the DSH window, set **Shortcut scope → System-wide** and
arm **System-wide shortcut** in the voice settings card of the conversation you
want to use. The key is registered on the Host desktop. Disarm it from the same
card when finished.

**Spoken text commands** recognizes standalone phrases such as *new line*,
*comma*, and *send* during ordinary dictation. Persian examples are
«خط جدید»، «ویرگول»، and «ارسال». The Send action requires confirmation and
checks the draft revision again before submitting.

### Workspace commands

The Command mode accepts supported phrases in English, Persian, Arabic,
Turkish, and Chinese. Each proposal displays the action before execution,
and server-side approvals expire after one minute.

| Say | Proposed action |
|---|---|
| “Run the tests” / «تست‌ها را اجرا کن» | Run `npm test` through the DSH Bash tool in the active workspace. |
| “Explain this diff” / «این دیف را توضیح بده» | Read staged and unstaged changes in tracked files and explain the diff using the selected DSH model. |
| “Explain this file” / «این فایل را توضیح بده» | Queue a request to explain the file identified in the current conversation. |
| “Commit the changes” / «تغییرات را کامیت کن» | Commit the staged changes with the message `Update project` through the DSH Bash tool. |

Tool availability and execution policies come from the active DSH composition.
Confirm only after checking the action and workspace. Unrecognized phrases
can be inserted as ordinary text.

## System audio and global shortcuts

**Microphone** uses the device attached to the browser. **System audio** uses
the output of the machine running the DSH Host. The recording source is picked
per conversation in the **Voice settings** card or saved under **Audio input**.

| Host | System audio | System-wide shortcut |
|---|---|---|
| **macOS 14.4+** | Bundled Universal Core Audio Tap helper. Allow System Audio Recording in System Settings if prompted. | Native registration on the Host desktop. |
| **Windows 10/11** | WASAPI loopback of the default multimedia output. Uses Windows PowerShell 5.1 and the bundled C# helper. Local script execution policy applies. | Native Windows registration through the bundled helper. |
| **Linux** | Default output monitor on PipeWire-Pulse or PulseAudio. Requires `pactl` and `parec` on the Host. | Desktop Global Shortcuts portal and system Python with PyGObject. The desktop can prompt for approval or offer a different binding. |

The composer shortcut remains available on systems without a global shortcut
provider. The macOS helper ships with an ad-hoc signature and can be rebuilt
using Xcode or the Command Line Tools.

## Model and audio settings

- **Engine.** **Gemini** transcribes through the Google API with your key;
  **On-device (tinyasr)** transcribes inside the Host with the languages you
  downloaded. The rest of this list describes the Gemini engine unless a bullet
  says otherwise.
- **Realtime.** The default model is `gemini-3.5-transcribe-live`. It receives
  mono 16 kHz PCM in 100 ms frames and returns a phrase as soon as that phrase
  ends. The next phrase starts streaming the moment a phrase arrives, so a long
  dictation stays a phrase behind instead of a turn behind, and a turn that
  answers nothing (a cough, room noise) releases the microphone after 900 ms
  rather than holding the recording. See the [Gemini Live transcription reference](https://aistudio.google.com/docs/live-api/live-transcribe).
- **Automatic.** Short recordings use `gemini-3.5-transcribe`. Recordings of
  30 seconds or longer and recordings with vocabulary hints use
  `gemini-3.6-flash`. Live translation transcribes each completed phrase with
  the realtime model, then translates that phrase with the Flash model while
  recording continues; each phrase uses an additional generation request.
  Batch translation and meeting segments also use Flash.
- **Fallback model.** Choose a one-shot model to retry eligible failures.
  If a live session fails before delivering text, the retained recording can
  be sent to that model. If text has already arrived, the available transcript
  is kept and the interruption is reported.
- **Spoken language.** **Automatic** by default, on a fresh installation and
  after the package is reinstalled: the model keeps whatever is spoken,
  including mixed Persian/English dictation. Pin a language only when a short
  or noisy recording is detected wrongly.
- **Words to spell.** Enter names and technical terms in a comma-separated list.
  The live transcriber receives them as vocabulary hints.
- **Noise gate and auto-stop.** The optional RMS gate suppresses low-level
  input and opens after approximately 300 ms of speech-level frames.
  Auto-stop is separately configurable. The gate is an amplitude filter and
  loud background sounds can still pass it.
- **Recording limits.** Ordinary recordings default to 120 seconds and an
  8 MiB WAV cap. Meeting recordings and imports are limited to 20 minutes.
  Imports are additionally limited to 200 MiB and the browser's media codecs.

## On-device transcription (tinyasr)

Set **Engine** to **On-device (tinyasr)** under **Settings → General → Voice
input** and the DSH Host transcribes on this computer: no API key, no request
to Google. The engine is tinyasr running as WebAssembly in a Host worker
thread; its audio input is the same 16 kHz PCM the Gemini path uses.

- **Only the languages you enable are downloaded.** Enable them from the
  composer's **Voice settings → Engine → On-device → Languages** card, or from
  the settings panel; both show the same list. Twelve language families cover
  the plugin's spoken-language list —
  Persian; English, Russian, Ukrainian; Spanish, Italian, Portuguese; French,
  German; Arabic; Hindi, Marathi, Urdu; Chinese; Japanese; Korean; Dutch,
  Swedish, Norwegian, Danish, Icelandic, Afrikaans; Polish, Czech, Slovak;
  Turkish, Azerbaijani. Each model is 31–39 MB and serves every language in its
  family; enabling any of its languages downloads the model once. The first
  download also fetches about 6.5 MB of engine, voice-activity detector and
  language identifier. Nothing else is fetched.
- **Where it lives.** Files go to `<DSH_HOME>/voice-gemini/models`
  (`~/.dsh/voice-gemini/models` by default), outside the profile and the plugin
  package. Every download is verified against a pinned SHA-256 digest before it
  is used; a version mismatch or a truncated file is discarded. **Remove** in
  the panel deletes one model again.
- **Automatic language.** With **Spoken language → Automatic** the on-device
  language identifier chooses among the enabled languages — it needs the
  enabled models plus the 3.9 MB identifier. With a single enabled language it
  is used directly. Pin a language to skip detection altogether. If the pinned
  language is no longer covered by the enabled families (for example English is
  enabled while Spoken language is Persian), the preference falls back to
  **Automatic** so the next recording still runs; an explicitly chosen language
  is always kept.
- **Streaming.** Dictation uses the same live path as the Gemini realtime
  model: text is committed to the draft while you speak (when you pause or a
  phrase ends), and auto-stop, the noise gate and the 120-second limit apply as
  usual. Command and Meeting modes run their batch route on the device.
- **What still needs Gemini.** **Translate to …** is a Gemini feature; it is
  hidden while the engine is On-device, and a translated request is refused
  with a sentence that says so. Meeting summaries use the DSH model you select,
  not Gemini transcribe. The **API key**, **Model**, **Fallback model** and
  **Words to spell** fields are used by the Gemini engine only; the local
  engine has no prompt, so spelling hints do not apply to it.
- **Licence.** tinyasr and its models are GPL-3.0-or-later. This plugin (MIT)
  does not bundle them: your Host downloads them on demand from the upstream
  release (the [Hugging Face mirror](https://huggingface.co/TelegramMessenger/TinyASR)
  first, the pinned GitHub repository as the fallback). If you redistribute a
  bundle that contains tinyasr or its models, the GPL applies to that
  distribution; the plugin's own code remains MIT.

## Meeting workflow

Choose **Meeting** under **Mode** in the **Voice settings** card and record a
conversation, or pick **Import a file and summarize** there to process a local
media file. Audio is split into
timestamped segments of up to 30 seconds, using shorter limits when configured
by the Host. Timestamps refer to positions in the captured or imported audio, including
silence skipped during transcription.

After recording, select **Summarize in DSH** to generate an overview,
decisions, action items, and open questions. Select **Download Markdown** to
save the notes and transcript together. A failure during summarization leaves
the transcript available. If a later transcription segment fails, completed
segments remain available as a partial transcript.

## Privacy and data flow

| Data | Destination |
|---|---|
| Gemini API key | DSH Host credential store or its environment. The browser does not receive the stored key. |
| Audio (Gemini engine) | The authenticated DSH Host sends it to the Gemini API. Live dictation sends audio while recording. Batch dictation and translation send it after capture. |
| Audio (on-device engine) | Stays inside the DSH Host. The tinyasr worker never opens a network connection and the recording is not written to disk. |
| Model downloads (on-device) | The Host downloads the tinyasr engine and the language models you enable from the upstream Hugging Face mirror or GitHub, verified against pinned SHA-256 digests. |
| Meeting transcript or Git diff | The model provider selected in DSH receives the transcript for summarization or the diff for explanation. Those two requests do not receive the full conversation or access to tools. |
| Meeting Markdown | Held in the client until you download or dismiss it. |

Cancel stops the current operation and further transfers. Audio already
uploaded to Gemini is subject to Google's terms and policies. The microphone
is released by default when capture finishes. **Keep the microphone open**
allows reuse between recordings. System audio capture has a Host-side lease
that expires if the client stops retrieving samples.

Plugin preferences are saved in `voice-gemini.json` in the DSH home
(`DSH_HOME` or `~/.dsh`); on-device models and the engine live under
`voice-gemini/models` beside it. The plugin does not write recorded audio to a
file.

## Troubleshooting

| Symptom | Check |
|---|---|
| The toolbar is missing or says the Host is out of date | Confirm the plugin is enabled. Restart the Host and reload the page. Check for another plugin occupying the composer slot. |
| Microphone capture fails | Use localhost or HTTPS. Allow microphone access for the browser or desktop app and confirm the input device is available. |
| No system audio | Confirm playback on the Host, the active output device, and the OS requirements above. On macOS, check **Privacy & Security → Screen & System Audio Recording**. |
| Realtime stalls or the model is unavailable | Check the key with **Test**, then check outbound HTTPS and WebSocket access from the Host. Select a batch fallback or a one-shot model. |
| A system shortcut cannot register | Check that the key combination is free. Disarm it in any other conversation, or switch to composer scope. |
| A meeting summary fails | Check that the conversation has a configured DSH model. Download the transcript, or retry summarization after the model is available. |
| On-device says the language is not enabled or not downloaded | In **Settings → General → Voice input**, tick that language and wait for **Downloaded · enabled**, or switch **Spoken language** to Automatic. For Automatic, enable the languages you might speak. |
| On-device download fails or the model disappears | The Host must reach Hugging Face or GitHub once per model. Press the checkbox again to retry; the error text under the row names the failed file. Check free disk space (~6.5 MB plus 31–39 MB per model). |
| On-device transcription captures no speech | Pick the spoken language instead of Automatic when the speech is very short or noisy, and confirm the model for that language is enabled and downloaded. |

For a useful bug report, include the plugin and DSH versions, Host OS and
architecture, browser, recording source, selected model, exact error text,
and reproduction steps. Omit API keys, credentials, private transcripts, and
recordings. [Open an issue](https://github.com/alifirozjaei/dsh-voice-gemini/issues)

## Development

```sh
npm test
npm pack --dry-run --ignore-scripts
sh native/macos/build.sh
```

The test suite uses synthetic audio and fake providers. To explicitly run a
live check with an approved PCM WAV, set the Gemini API key on the Host and
run:

```sh
node tests/live.mjs /path/to/16k-mono.wav
```

The on-device engine has its own opt-in check. It needs network on the first
run (it fetches the model for the language plus the ~6.5 MB base files into a
temporary store, or into the directory you pass as the third argument):

```sh
node tests/local-asr.mjs /path/to/16k-mono.wav fa
```

### Components

- `lib/client.js` owns the composer, settings, and recording lifecycle.
  `lib/capture-worklet.js` uses Web Audio's render thread for PCM capture.
  A compatible main-thread recorder is available when AudioWorklet cannot load.
- `lib/index.js` validates authenticated DSH requests, reads preferences,
  resolves credentials, and routes requests to Gemini or DSH.
- `lib/live-session.js` owns the Gemini WebSocket and turn lifecycle.
  `lib/wave.js` validates WAV framing and converts audio for the live protocol.
- `lib/local-catalog.js` pins the tinyasr engine and model catalogue (sizes,
  digests, language mapping); `lib/local-asr.js` owns the model store, verified
  downloads, the worker RPC and the local live session; `lib/local-asr-worker.js`
  runs the WebAssembly engine in a worker thread.
- `native/` and the Host helper modules manage system capture and shortcuts.

[MIT license](LICENSE). Gemini is a trademark of Google LLC.
