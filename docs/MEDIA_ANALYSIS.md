# Media Analysis

Import returns after probing, fingerprinting, deduplication, and queue submission. Analysis remains asynchronous and source media is opened read-only.

Jobs run conservatively in dependency order: poster, scene metadata, scene thumbnails, waveform, then optional proxy. Job IDs, type, state, progress, errors, and cache keys are native-owned and emitted as typed Tauri events. Identical queued/running jobs deduplicate, and completed artifacts are reused by fingerprint.

Poster selection seeks to 10% of duration, capped at 30 seconds, and scales the long edge to at most 480 px. Scene cuts use FFmpeg's deterministic `scene > 0.3` signal; boundaries always include zero and source duration. Scene thumbnails use scene midpoints.

Waveforms decode mono audio at 100 Hz in a stream and reduce it to at most 2,000 peak magnitudes in `[0,1]`. Sources without audio store `not-applicable`. Canvas rendering slices peaks using clip `sourceIn/sourceOut`, so trim and split naturally display the correct range.

Proxies use H.264, yuv420p, AAC when present, faststart, and an aspect-preserving 1280×720 envelope. Auto policy covers 4K, HEVC/H.265, AV1, and FPS above 60. Proxy playback uses the same source seconds and cannot affect render plans.
