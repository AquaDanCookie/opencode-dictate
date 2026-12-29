# Changelog

## [0.26.2-dictate.5] (2026-12-29)

### Added

- Dictation works on the questions OpenCode asks. Press Dictate while a question is
  open and it appears in a card that is already recording. Your words become the
  answer, saying an option's name selects it, and with several questions you go
  through them before sending.

### Fixed

- Dictating while a question was open typed into the prompt behind it.

## [0.26.2-dictate.4] (2026-12-28)

### Added

- A new install picks the best dictation model the computer can run and downloads
  it. The Dictate button shows the progress. If you already chose an engine, it
  does not change.

### Fixed

- Every dropdown in **Settings → OpenCode Dictate** opened at the top of the page.
  They now open where you click.
- A download that took more than five minutes reported an error even when it
  finished.

### Changed

- The plugin uses the internet once, to download the dictation model. Read-aloud
  uses the system voice by default instead of Microsoft's online voices, which you
  can still choose in Settings. If you already used them, nothing changes.
- On Windows, new installs dictate with a local model instead of Win+H, which needs
  internet.
- OpenCode Desktop no longer needs `ffmpeg` to dictate.

## [0.26.2-dictate.3] (2026-12-28)

### Added

- Cohere Transcribe 2 Nano, a local dictation model for 14 languages. In
  **Settings → OpenCode Dictate**, choose the engine `Cohere / Nemotron (local)`
  and download it. On recorded English speech it got less than half as many
  words wrong as whisper.cpp `base-q5_1`. It punctuates and leaves out "um" and
  "uh".
- The model starts loading when you start recording.

### Fixed

- whisper.cpp put line breaks in the middle of the dictated text, sometimes
  inside a word.

### Changed

- The engine `Nemotron Streaming (local)` is now `Cohere / Nemotron (local)`, and
  Cohere is its default model. If you used Nemotron without ever changing its
  options, choose your Nemotron model again.
- Cohere and Nemotron run in their own process, so a crash in the GPU driver does
  not close OpenCode. It stops after 10 minutes without dictation.
- transcribe.cpp is updated to 0.6.0.

## [0.26.2-dictate.2] (2026-12-28)

The plugin works the same as in 0.26.2-dictate.1.

### Added

- Separate downloads for Linux and Windows, each with its own install commands
  in the README.

## [0.26.2-dictate.1] (2026-12-28)

First release of this fork, based on opencode-voice-dictation 0.26.2 by evious.

### Changed

- The desktop app shows only the Dictate button above the prompt.
- Vocabulary terms are in **Settings → OpenCode Dictate**. `Ctrl+Shift+L` still
  reads the last response.
- The plugin is called OpenCode Dictate in Settings.
