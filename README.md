# VISO AI Studio

VISO AI Studio is a local-first desktop video editor foundation built with Tauri 2, React, TypeScript, Zustand, Rust, FFmpeg, and a modular Python engine. V0.1 supports native video import and probing, source preview, a real proportional timeline, move/trim/split/delete operations, undo/redo, versioned `.viso` projects, safe companion autosaves, missing-media detection, and H.264 MP4 export.

## Prerequisites

- Node.js 20+
- Rust stable and the [Tauri system prerequisites](https://v2.tauri.app/start/prerequisites/)
- Python 3.9+
- FFmpeg and FFprobe available on `PATH` (`brew install ffmpeg` on macOS)

The app checks both tools at startup and disables export when unavailable. No cloud service, API key, or network server is used.

## Development

```sh
npm install
npm run tauri dev
```

Frontend-only development is available with `npm run dev`, but native import, save, probe, and export require Tauri.

## Validation and builds

```sh
npm test
npm run build
npm run tauri build
cd engine && python3 -m pytest
PYTHONPATH=engine python3 -m viso_engine probe /path/to/video.mp4
```

## Project safety and autosave

Source media is only referenced and read. Editing changes project JSON, never the source. After a project has been manually saved, dirty state is written every 30 seconds to a sibling `name.autosave.viso`; the manual `.viso` file is not overwritten. Opening the autosave explicitly recovers it.

## V0.1 limitations

- One video track; source audio is concatenated to AAC, with silence inserted for clips that have no audio stream.
- Clip movement uses simple drag positioning and permits gaps/overlaps; V0.1 export orders clips and concatenates them without rendering gaps.
- Trimming uses precise inspector fields rather than edge handles.
- FFmpeg progress is represented as running/success/failure; granular percentage parsing is reserved for the next render-worker iteration.
- No thumbnail extraction, waveform, relink UI, transitions, proxy media, GPU selection, or AI functions yet.
- Playback codec support depends on the operating-system webview.

See [architecture](docs/ARCHITECTURE.md), [project format](docs/PROJECT_FORMAT.md), and [roadmap](docs/ROADMAP.md).
# VISUALSTUDIO
