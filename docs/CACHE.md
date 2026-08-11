# Analysis Cache

The cache root is resolved through Tauri's platform application cache directory. `viso/analysis.sqlite3` stores schema-versioned metadata. Binary artifacts live below `viso/artifacts/<64-character fingerprint>/` and are never stored as SQLite blobs.

Fingerprint Version 1 hashes canonical path identity, file size, and nanosecond modification timestamp—not video contents. This keeps multi-gigabyte imports fast. A changed source produces a new key; old artifacts may remain for later garbage collection but are unreachable.

SQLite schema Version 2 indexes media fingerprints, artifacts, scenes, waveforms, proxies, transcription runs, transcript segments, and transcript words. Startup transactionally migrates Version 1 to Version 2. A transcription identity includes the media fingerprint, engine contract, model, language, device, word-timestamp flag, and VAD flag. Generated files use temporary outputs and atomic rename after successful completion. Failure or cancellation removes incomplete output. Cache deletion is constrained to validated fingerprint directories and never targets original media.

Cache data is optional. Deleting it never invalidates Version 1 projects, and reopening queues regeneration. Missing original media is still authoritative: cache cannot make export succeed without the source.

Transcript rows are machine-derived and disposable. User corrections and timeline captions live in the project, so clearing the database cannot erase authored work. Model weights live in application data under `viso/models`, never in SQLite, cache artifacts, or `.viso` files.
