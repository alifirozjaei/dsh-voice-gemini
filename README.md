# dsh-voice-gemini

Voice input for DeepSeek Harness, powered by Gemini. Use the composer to dictate,
translate, issue a supported voice command, or turn a recording into meeting
notes.

## Install and configure

1. In the DSH profile, install `dsh-voice-gemini`. For a local checkout, use
   **Plugins → Add plugin** and select its directory.
2. Enable **Voice input (Gemini)** and reload the page. Restart the Host when
   upgrading from a version that exposes an older Voice Gemini API.
3. Go to **Settings → General → Voice input (Gemini) → Configure**. Save a
   [Google AI Studio key](https://aistudio.google.com/) and use **Test** to
   check access to the configured model. An existing `GEMINI_API_KEY` environment
   variable also works.

The plugin targets the DSH 0.2 composer. The default real-time mode requires a
Host with a WebSocket client. A one-shot model works with Node 20.3 or later.

## Dictation and translation

Place the cursor in the draft and select **Dictation**. Press the microphone,
speak, and press **Stop**. The default live model inserts phrases as they
arrive. A one-shot result uses the selection and revision captured when recording
started. If the draft no longer accepts that revision, use **Insert** or **Copy**
in the recording row.

To speak Persian, Arabic, Turkish, Chinese, or another language and write in a
different language, choose the target in settings and turn on **Translate to** in
the composer. The plug-in sends the finished recording through Gemini's
one-shot generation path with Gemini 3.6 Flash and inserts the translated text. Toggling translation
off returns to regular dictation.

**Ctrl+Shift+F9** can be enabled in settings for **Hold to talk** or **Toggle
recording**. By default the shortcut works when the DSH composer has focus.
For background use, select **System-wide** under **Shortcut scope** and arm
**System shortcut** in the composer for the conversation you want to use.
The current Host registers the hotkey, so system-wide use requires DSH to run
on the same desktop where you press the key. macOS and Windows register the
combo with the OS. On Linux, use a desktop with the Global Shortcuts portal
and system Python with PyGObject, and approve or edit the binding in the
desktop's dialog. On X11 or Wayland sessions without that portal, use the
composer shortcut.

Release F9 to finish in hold mode. Escape in the composer cancels a recording
or review. Switching conversations cancels recording and disarms the system
shortcut. Only recordings started by the armed system shortcut can continue
when the DSH window loses focus.

Enable **Spoken text commands** to say a standalone “new line”, “comma”, or
“send” in Dictation. For example, «خط جدید»، «ویرگول»، and «ارسال» work in
Persian. The send action requires **Confirm** and checks that the draft revision
still matches. Text commands apply to regular dictation.

## Voice commands

Choose **Command** before recording. Each recording can contain one of the
listed commands. The confirmation shows the exact proposed action. Press
**Enter** on **Confirm** to run it, or **Escape** to cancel. A tool request stays
in the active DSH workspace and respects DSH's tool policies.

| English | Persian | Action |
|---|---|---|
| Run the tests | تست‌ها را اجرا کن | Run `npm test` through the DSH Bash tool |
| Explain this diff | این دیف را توضیح بده | Read tracked changes with the DSH Bash tool and explain them using the conversation's DSH model |
| Explain this file | این فایل را توضیح بده | Ask the current DSH conversation to explain the file already identified in context |
| Commit the changes | تغییرات را کامیت کن | Run `git commit -m "Update project"` on the staged changes after confirmation |

The recognizer also accepts fixed Arabic, Turkish and Chinese phrases.
Unrecognized speech can still be inserted as dictation. Confirmation tokens
are single-use and expire after one minute. Command logs record the action and
its state. Ordinary dictation keeps speech in the draft.

## Capture system audio

Choose **System audio** in the composer, or save it as the default in
**Audio input**. This captures the output of the machine running the DSH Host.
Use a Host on the same computer when recording what you hear on that computer.
The default microphone and previously configured input devices remain available.

| Host | Capture method and requirements |
|---|---|
| macOS 14.4+ | Bundled Universal Core Audio Tap helper for Apple Silicon and Intel. Allow System Audio Recording when macOS prompts. It does not use a virtual audio driver or screen recording. |
| Windows 10/11 | WASAPI loopback of the default multimedia output. Uses the bundled PowerShell/C# helper and the Windows PowerShell 5.1 execution policy. |
| Linux | The default output monitor on PipeWire with PulseAudio compatibility or PulseAudio. The Host needs `pactl` and `parec` from the distribution's PulseAudio utilities. |

On macOS, the source and build script ship in the package. Xcode or the Command
Line Tools are needed to rebuild the helper. The bundled build is ad-hoc signed.
If the Host runs on a different device, **System audio** refers to that remote
device's output.

## Models and text quality

- **Default** is `gemini-3.5-transcribe-live`. Other listed Gemini models and a
  custom model ID are available in settings.
- **Automatic** picks the one-shot transcription model for short recordings.
  It selects Flash for 30 seconds or longer or when glossary hints are present.
  Translation and Meeting use the Flash text-generation path.
- **Fallback model** retries eligible batch failures with a configured one-shot
  model. Realtime can fall back if it fails before delivering any text.
- **Words to spell** supplies names and technical terms to both transcription
  paths. Live transcription passes the terms to Gemini's vocabulary setting.
  **Add natural punctuation** requests punctuation and removes stray
  spaces before punctuation in finished batch text.
- **Noise gate** is opt-in. It requires roughly 300 ms of above-threshold sound
  before sending a phrase and shows a count of the rejected 20 ms frames.
  Adjust RMS sensitivity for your microphone and room. Auto-stop is separately
  configurable. Meeting mode preserves the audio timeline.

## Meeting notes

Choose **Meeting** to record microphone or system audio for up to 20 minutes.
After stopping, DSH displays the timestamped transcript. Choose **Summarize in
DSH** to produce a structured summary using the active conversation's selected
model. You can also choose **Choose file and summarize with DSH** to process a
local audio or video file and generate notes in the same flow. File support
depends on Chromium's available codecs. The file limit is 200 MiB and 20 minutes.

Audio is split at pauses, with a per-request cap. Timestamp ranges are based on
the original recording. The summary includes decisions, actions, and open
questions where the transcript supports them. **Download Markdown** saves the
notes and transcript together. If summarization fails, the transcript stays
available to download or retry.

## Privacy and data flow

- The Gemini key stays in the Host's credential store. The browser sends
  recording audio to the authenticated Host, which sends the audio to Gemini.
- Native capture runs only for an active System Audio recording. It is stopped
  by cancellation, conversation changes, lease expiration, and focus loss when using the composer shortcut.
  Live microphone capture is released after each recording by default.
- Meeting audio stays in memory while it is processed. A summary request sends
  only the transcript to the provider selected in DSH, without the conversation
  history or tools. Exporting Markdown writes the file you choose.
- Ordinary dictation has a default cap of 120 seconds and 8 MiB per recording.
  The same byte cap applies to each meeting segment.

## Development

```sh
npm test
sh native/macos/build.sh
GEMINI_API_KEY=… node tests/live.mjs /path/to/16k-mono.wav [model]
npm pack --dry-run --ignore-scripts
```

The automated tests use fake providers and do not send recordings or execute
workspace voice commands. The live test makes a real network request and is
opt-in. Review the DSH approval prompt and workspace before testing workflows
that run commands or send messages.

## License

MIT © 2026 Ali L Firozjaei. Gemini is a trademark of Google LLC.
