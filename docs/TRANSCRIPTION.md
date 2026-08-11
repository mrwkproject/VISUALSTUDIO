# Local Transcription

VISO V0.3 uses the optional `faster-whisper` backend because it provides word timestamps, CPU fallback, macOS/Windows support through CTranslate2, structured iteration, and a small Python integration boundary. Rust invokes it with an argument array; React never launches Python or FFmpeg. No hosted API, upload, telemetry, API key, or LLM is involved.

Install the optional runtime into the Python used by VISO (`VISO_PYTHON` may select it):

```sh
python3 -m pip install -e 'engine[transcription]'
```

Models are never fetched at startup. Import a pre-downloaded CTranslate2 Whisper model directory from the Transcript panel. Supported identifiers are `tiny`, `base`, `small`, and `medium`; each directory must contain `config.json` and `model.bin`. VISO copies an explicitly selected directory into platform application data at `viso/models/<model>` using a temporary directory followed by rename. Model binaries must never be committed.

Configuration is intentionally compact: model, auto/English/Indonesian language, auto/CPU device, mandatory word timestamps, and optional VAD. The cache identity hashes source fingerprint, engine/version contract, and serialized config. Identical requests reuse cache; changed media or config creates a distinct entry.

Transcription uses the existing native job manager. Cancellation kills the Python child and joins its drain threads. Stdout is bounded to 64 MiB structured JSON and stderr to 200 lines. `faster-whisper` decodes media incrementally; VISO does not create or retain a giant WAV. Media without audio reports `not-applicable`. Ordinary tests use fixtures and never download weights; a real-model test is manual and optional.

Machine segments and words are disposable SQLite data. Transcript corrections are stored separately in `.viso` caption metadata, retain machine timing, and do not rerun recognition.
