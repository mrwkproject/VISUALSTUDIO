# VISO AI Studio Development Rules
1. Preserve non-destructive editing; never modify source media.
2. Keep AI separated from the timeline/editor core.
3. Maintain backward-compatible versioned project formats where possible.
4. FFmpeg operations belong in the media/render service layer. React components never construct FFmpeg commands.
5. Do not add cloud dependencies without explicit instruction. Local-first is the default.
6. Avoid heavyweight AI dependencies until their roadmap milestone.
7. Run relevant tests after significant modifications.
8. Update architecture documentation when architectural decisions change.
9. Prefer maintainable production code over quick demos.
