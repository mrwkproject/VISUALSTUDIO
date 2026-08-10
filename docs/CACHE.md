# Analysis Cache

The cache root is resolved through Tauri's platform application cache directory. `viso/analysis.sqlite3` stores schema-versioned metadata. Binary artifacts live below `viso/artifacts/<64-character fingerprint>/` and are never stored as SQLite blobs.

Fingerprint Version 1 hashes canonical path identity, file size, and nanosecond modification timestamp—not video contents. This keeps multi-gigabyte imports fast. A changed source produces a new key; old artifacts may remain for later garbage collection but are unreachable.

SQLite tables index media fingerprints, artifacts, scenes, waveforms, and proxies. Generated files use `.tmp` outputs and atomic rename after successful FFmpeg completion. Failure or cancellation removes incomplete proxy/thumbnail output. Cache deletion is constrained to validated fingerprint directories and never targets original media.

Cache data is optional. Deleting it never invalidates Version 1 projects, and reopening queues regeneration. Missing original media is still authoritative: cache cannot make export succeed without the source.
