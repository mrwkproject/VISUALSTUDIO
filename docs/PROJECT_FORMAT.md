# `.viso` Project Format — Version 1

V0.1.1 remains backward-compatible with valid V0.1 Version 1 files. Projects are UTF-8 JSON containing identity/timestamps, output settings, assets, tracks, and timeline clips. Media is referenced by path and never embedded.

## Runtime invariants

- `version` is exactly `1`.
- Project IDs, names, paths, filenames, track IDs, clip IDs, and codecs are non-empty strings.
- Timestamps parse as valid dates.
- Width, height, FPS, and asset duration are positive finite numbers.
- File size is finite and non-negative.
- Every clip references an existing asset and track.
- `sourceIn`, `sourceOut`, `timelineStart`, and `duration` are finite.
- `sourceIn >= 0`, `sourceOut > sourceIn`, and `timelineStart >= 0`.
- `duration = sourceOut - sourceIn` within a small epsilon.
- `sourceOut` does not exceed source asset duration.
- V0.1.1 contains exactly one video track and clips on that track do not overlap.
- Initial and internal gaps are valid and preserved during export.

Malformed projects are rejected as a whole before any editor state mutation. The optional runtime-only `missing` asset flag may be restored after path checks and does not embed media.

V0.2 does not add required project fields and remains Version 1 compatible. Fingerprints, jobs, scenes, waveforms, thumbnails, and proxies live outside `.viso` in the disposable analysis cache. Removing that cache leaves the project valid and export continues to require original media.

V0.3 also retains `version: 1` and adds only an optional `captions` object. It contains user-authored timeline cues, style records, the active style ID, and transcript correction maps. Cue times must be finite and each timeline end must follow its start. Older files without `captions` open unchanged. Machine transcripts and words remain disposable cache data; deleting them does not remove persisted cues or corrections.
