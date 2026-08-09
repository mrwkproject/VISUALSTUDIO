# Architecture
VISO is split into four boundaries. React presents state and delegates actions. Zustand owns the versioned project and isolated snapshot history. Typed application services implement timeline, serialization, and render-plan rules. Tauri commands alone invoke FFprobe/FFmpeg and touch native paths. The Python package is an independently testable future analysis boundary.

The source file is immutable. Clips contain source ranges and timeline positions in seconds. Export converts a sorted timeline into an inspectable render plan, then the Rust command builds an argument array and runs FFmpeg without a shell. V0.1 has one video track; transition, audio mixing, proxy, and AI engines can consume the same project representation later.

Project files reference original media paths. Loading checks each path and marks missing assets without discarding edits. A future relink service can update only an asset path.
