# Cohere / Nemotron (local)

This engine runs two families of models with the same runtime. **Cohere
Transcribe 2 Nano** is the default and the most accurate for its 14 languages.
**Nemotron** covers 32 language-locales.

The model runs in a separate process. It starts loading when you start recording
and stops after 10 minutes without dictation, which frees the GPU memory. If it
crashes on the GPU, the same recording is transcribed again on the CPU.

## Cohere

- `cohere-nano`: [Cohere Transcribe 2 Nano](https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano),
  Q8_0, 503 MB, Apache-2.0.
- Languages: English, French, German, Italian, Spanish, Portuguese, Greek, Dutch,
  Polish, Chinese, Japanese, Korean, Vietnamese and Arabic.
- The plugin asks for its "clean" style, which leaves out fillers, repetitions and
  false starts.

## Nemotron

The plugin can use NVIDIA's **Nemotron 3.5 ASR Streaming 0.6B** locally through
[`transcribe.cpp`](https://github.com/handy-computer/transcribe.cpp). It is a
cache-aware FastConformer-RNNT model with native punctuation, capitalization,
language ID and low-latency streaming.

Audio never leaves the computer. The model is downloaded once and then runs
offline.

### Nemotron models

| Model | Size | Notes |
|---|---:|---|
| `Q8_0` | 751 MB | Highest accuracy |
| `Q5_K_M` | 560 MB | Balanced |
| `Q4_K_M` | 496 MB | Smallest and fastest |

The model transcribes 32 language-locales out of the box, including Spanish
(`es-ES`), English (`en-US`), Portuguese (`pt-BR`), Russian (`ru-RU`), Chinese
(`zh-CN`) and French (`fr-FR`). Automatic language detection omits the language
hint; the runtime rejects the literal string `auto`. The plugin asks the loaded
model for its exact language list, so the selector only shows supported locales.

Indonesian is not one of the 32 locales. For Indonesian dictation, use
whisper.cpp or WhisperX.

> Custom vocabulary is not used by Cohere or Nemotron yet. The glossary is applied to
> whisper.cpp and WhisperX only. The current Psychoscript Desktop GUI and the
> TUI transcribe in batch when you stop; the server keeps the streaming RPCs for
> older clients.

## Requirements

- **OpenCode Desktop 2.6.1+** on Windows, Linux or macOS (plugin `0.24.x` for OpenCode 2.5.x or older).
- **ffmpeg**, only to dictate in the terminal. The plugin can install it with `winget` on Windows,
  `pkexec`/`apt-get` on Linux, or Homebrew on macOS.
- **Windows**: Microsoft Visual C++ 2015–2022 Redistributable (x64), version
  14.40 or newer. Without it, a new install uses whisper.cpp.
- **Optional GPU**: the npm build uses the **Vulkan** backend on Windows/Linux
  and **Metal** on Apple Silicon. If neither is available it falls back to CPU.
- **macOS**: microphone permission in **System Settings → Privacy & Security →
  Microphone → OpenCode**.
- **Internet the first time** to download the GGUF from Hugging Face.

## Install from Settings

1. Open **Settings → OpenCode Dictate**.
2. Choose **Cohere / Nemotron (local)** as the dictation engine.
3. Choose the model.
4. Press **Download engine**. The row shows real progress and can be cancelled.
   The GGUF is verified against the Hugging Face SHA-256 metadata.
5. Press **Check Cohere / Nemotron**.
6. Start dictating.

The model is stored in:

```text
Windows: %LOCALAPPDATA%\opencode-voice-dictation\nemotron\
Linux:   ~/.local/share/opencode-voice-dictation/nemotron/
macOS:   ~/Library/Application Support/opencode-voice-dictation/nemotron/
```

## Desktop: batch transcription on stop

OpenCode Desktop **2.6.1+** loads the Psychoscript GUI (`gui/plugin.toml`). That
host captures microphone audio through its supervised `Audio` service, which
returns the recording (16 kHz mono WAV) when you stop. With Nemotron selected,
the Desktop plugin sends that audio to the server's `nemotronTranscribe` RPC and
inserts the text when it finishes, just like whisper.cpp and WhisperX.

Live partial text while speaking is not available with the Psychoscript capture
API, so the old streaming path (`nemotronStart`/`nemotronFeed`/`nemotronStop`)
is no longer used by the Desktop GUI; the server still exposes it for older
clients on plugin `0.24.x`. The `chunkMs` selector remains in Settings for
compatibility but does not change the batch result.

## TUI

The TUI uses Nemotron in **batch** mode: `/dictado` records a WAV, transcribes it
when you stop, and inserts the text. Live partial text in the TUI is a future
improvement.

> The TUI is currently Windows/Linux-only. macOS support is Desktop-only for now.

Open `/ajustes-voz` → **Motor de dictado** → `Cohere / Nemotron (local)` and
install the model there if needed.

## Configuration

Initial values in `opencode.jsonc`:

```jsonc
"plugins": [
  {
    "package": "file:///absolute/path/to/opencode-dictate",
    "options": {
      "dictation": "nemotron",
      "nemotronModel": "cohere-nano",
      "chunkMs": 240,
      "language": "auto"
    }
  }
]
```

## Troubleshooting

| Symptom | Cause / solution |
|---|---|
| “Nemotron is not installed” | Settings → OpenCode Dictate → **Download engine**. |
| “runtime unavailable” | The native `transcribe-cpp` package did not load. Reinstall the plugin and check the OpenCode server log. **For a local checkout, run `npm install` in the plugin folder.** On Windows, install the VC++ 2015–2022 Redistributable. |
| It uses CPU instead of the GPU | The Vulkan driver/loader is missing. Update the GPU driver. CPU still works. |
| The first transcription is slow | The model is loading. Later runs are faster. |
| No text appears | Check the microphone level and `ffmpeg`. In the TUI, run `/ajustes-voz` → **Comprobar Nemotron**. |
| Out of memory | Use `Q4_K_M` or `Q5_K_M` instead of `Q8_0`. |
| Windows blocks the native library | Allow the OpenCode plugin folder in antivirus/SmartScreen if you trust the package. |

## Privacy and license

- Audio is processed locally by `transcribe.cpp`.
- The model comes from Hugging Face; after the first download it works offline.
- Nemotron is licensed under **OpenMDW-1.1** and Cohere Transcribe 2 Nano under
  **Apache-2.0**. The runtime is MIT.
- The plugin does not send audio to Cohere, NVIDIA, Microsoft or any cloud service.
