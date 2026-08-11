# VISO AI Studio

VISO AI Studio is a local-first desktop video editor built with Tauri 2, React, TypeScript, Zustand, Rust, SQLite, FFmpeg, and a modular Python engine. V0.3 adds optional local Whisper-family transcription and timeline-aware subtitles without cloud services.

## Current capabilities

- Native MP4, MOV, MKV, and WebM import with FFprobe metadata
- Source and timeline preview
- One non-destructive video track
- Move, trim, split, delete, undo, and redo
- Versioned `.viso` save/open and separate recovery autosaves
- Missing-media reporting
- H.264/AAC MP4 export with real FFmpeg progress and cancellation
- Background poster thumbnails, scene detection and scene thumbnails
- Bounded normalized audio waveforms mapped to clip source ranges
- Cache-managed H.264 editing proxies with Auto/Original/Proxy preview modes
- Persistent fingerprinted SQLite analysis cache
- Vertical 1080×1920 and landscape 1920×1080 presets
- Explicitly managed local faster-whisper models with English, Indonesian, and auto detection
- Searchable/correctable source transcripts with word timing
- Timeline captions, styles, preview, SRT/VTT/ASS, and capability-gated burn-in

## V0.1.1 temporal contract

`timelineStart` is authoritative. Clips cannot overlap, but initial and internal gaps are valid. Export reproduces those gaps exactly as black video and silence. Clip duration always equals `sourceOut - sourceIn`, source media remains immutable, and invalid timeline mutations are rejected without changing prior state.

Timeline preview maps time with `sourceIn + (playhead - timelineStart)`, displays black during gaps, and stops at `sourceOut`. Runtime validation rejects malformed or internally inconsistent Version 1 projects before editor state changes.

## V0.2 derived media

Analysis runs in a conservative native background queue. A metadata fingerprint uses canonical path, size, and modification time; changed sources receive a new unreachable cache key. SQLite stores structured indexes while JPEG thumbnails and MP4 proxies live in the platform application cache directory. All artifacts can be deleted and regenerated.

Proxy eligibility is automatic for 4K, HEVC/H.265, AV1, or footage over 60 FPS, and users can request a proxy manually. Proxies never alter timeline source ranges and final export always resolves the original media path.

## Prerequisites

- Node.js 20+
- Rust stable and the [Tauri system prerequisites](https://v2.tauri.app/start/prerequisites/)
- Python 3.9+
- FFmpeg and FFprobe on `PATH` (`brew install ffmpeg` on macOS)

No cloud service, API key, or network server is used.

For transcription, install `engine[transcription]` into the selected local Python and explicitly import a CTranslate2 Whisper model from the Transcript panel. VISO never silently downloads weights. See [local transcription](docs/TRANSCRIPTION.md) and [subtitles](docs/SUBTITLES.md).

## Development

```sh
npm install
npm run tauri dev
```

Frontend-only development is available through `npm run dev`, but native file workflows and rendering require Tauri.

`npm run tauri build` produces the macOS `.app` bundle. DMG signing/notarization and installer packaging remain a release-engineering task.

## Validation

```sh
npm test
npm run lint
npm run format:check
npm run build

cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings

cd engine && python3 -m pytest
```

The Rust suite includes a small FFmpeg integration test. It generates temporary synthetic media and verifies that a 2-second clip, 2-second gap, and 2-second clip produce approximately 6 seconds. It skips only when FFmpeg is unavailable.

## Persistence safety

Source media is referenced and read, never modified or embedded. Project writes use a sibling temporary file, flush it, and rename it into place. Dirty saved projects autosave every 30 seconds to `name.autosave.viso`; autosave never replaces the manual `.viso` file.

## Keyboard controls

- Space: play/pause timeline preview
- Left/Right: seek 0.1 seconds
- Delete/Backspace: delete selected clip
- Cmd/Ctrl+Z: undo
- Cmd/Ctrl+Shift+Z: redo
- Cmd/Ctrl+S: save

Shortcuts are disabled while typing in editable controls.

## Remaining V0.3 limitations

- One video track; no overlap, transition, or ripple editing
- Inspector-based trimming instead of timeline edge handles
- No relink UI; missing media is detected and preserved
- Playback codecs depend on the operating-system webview
- Dynamic asset-protocol access is granted only to imported or reopened referenced media. Tauri's asset protocol is still required for native local playback.
- Analysis uses one conservative worker; per-job priority and parallel light-job lanes are future improvements
- Scene sensitivity uses a fixed deterministic FFmpeg threshold
- No cache size quota or automatic garbage collection yet
- Model download UI is intentionally absent; users import locally obtained models
- Diarization, Whisper translation, semantic search, and advanced karaoke animation are future milestones

See [architecture](docs/ARCHITECTURE.md), [media analysis](docs/MEDIA_ANALYSIS.md), [local transcription](docs/TRANSCRIPTION.md), [subtitles](docs/SUBTITLES.md), [cache](docs/CACHE.md), [project format](docs/PROJECT_FORMAT.md), and [roadmap](docs/ROADMAP.md).
