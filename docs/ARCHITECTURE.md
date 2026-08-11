# Architecture

VISO has four boundaries:

1. React presents editor state and delegates actions.
2. Zustand owns the Version 1 project and bounded snapshot history.
3. Pure TypeScript services validate timeline/project data and create inspectable render plans.
4. Tauri modules perform native file access, media probing, and FFmpeg execution. The Python package remains an independently testable future analysis boundary.

## V0.1.1 temporal model

The single video track does not permit overlap. `timelineStart` is authoritative, gaps are valid, and duration equals `sourceOut - sourceIn`. Timeline validation is shared by mutations, project loading, and render-plan generation. The render plan is a sequential union of media and gap segments covering time zero through project duration.

Media segments retain their timeline time, source time, duration, source path, and audio availability. Gap segments retain timeline time and duration. Rust converts media to normalized video/audio and gaps to FFmpeg black-color and silent-audio sources before concatenation.

## Native render process

Native code is divided into commands, media probing, render graph construction, and process supervision. FFmpeg receives argument arrays without a shell. `-progress pipe:1` provides machine-readable progress; stdout is consumed continuously and stderr is drained concurrently into an 80-line bounded tail. Cancellation is checked without aggressive polling, kills the child, joins drain threads, and clears shared render state through a guard on every exit path.

## Preview mapping

Timeline preview derives the active clip from the playhead. Source time is `sourceIn + (playhead - timelineStart)`. A gap produces a black preview state. Time-update guards prevent seek loops and enforce the `sourceOut` boundary.

## Persistence and security

Project JSON is validated recursively and cross-referenced before Zustand changes. Writes use a flushed temporary sibling and rename strategy. Manual and recovery paths remain separate.

The frontend has only open/save dialog permissions. Project reads/writes, existence checks, probing, and export use narrow native commands with explicit paths chosen by the user or referenced by a validated project. Unused filesystem and opener frontend plugins were removed. Asset-protocol scope begins empty and native code dynamically authorizes only successfully imported or reopened existing media. This protocol remains necessary for Tauri webview playback of arbitrary user-selected local files.

## V0.2 media intelligence

`JobManager` owns a conservative native queue and typed job states. React subscribes to `analysis-job` events and never spawns FFmpeg. `AnalysisCache` owns SQLite and safe artifact paths under Tauri's platform application cache directory. Fingerprints make stale derived data unreachable when size or modification time changes.

The analysis queue produces poster JPEGs, deterministic FFmpeg scene metadata and midpoint thumbnails, bounded 100 Hz waveform peaks reduced to at most 2,000 samples, and WebView-compatible H.264/AAC proxies. Outputs are temporary until successful atomic promotion. Independent job failures do not mutate project or editor state.

Preview chooses original/proxy according to user policy while retaining the same second-based mapping. RenderPlan reads only `MediaAsset.originalPath`; cache or proxy deletion cannot change export semantics.

## V0.3 transcription and subtitles

Rust extends the same `JobManager` with `TRANSCRIPTION`, owns model status/import, launches the modular Python engine, bounds subprocess output, and stores normalized words/segments in SQLite schema Version 2. The Python `TranscriptionBackend` abstraction currently has a local-only faster-whisper implementation with `local_files_only=True`. React receives typed commands/events and never constructs a process invocation.

Pure TypeScript maps immutable source word timing into authoritative timeline timing and serializes UTF-8 SRT, VTT, and ASS. Zustand persists only authored corrections, cues, and styles, keeping them undoable and independent of cache lifetime. Preview uses CSS; burn-in writes ASS to a temporary file and Rust passes only its escaped path to FFmpeg. The completed MP4 is atomically promoted. RenderPlan media segments remain derived exclusively from `MediaAsset.originalPath`.
