# Subtitle Engine

Source transcript timestamps and timeline captions are separate domains. Deterministic segmentation groups ordered words using punctuation, pauses, duration, line-length, and reading-speed bounds. For each clip, source words are clipped to `[sourceIn, sourceOut)` and mapped with `timelineTime = timelineStart + (sourceTime - sourceIn)`.

This derivation handles trims, splits, repeated ranges, and gaps without mutating the transcript. Generated cues become user-authored Version 1 project data so edits survive cache deletion. Text, timing, style, split, merge, delete, regeneration, undo, redo, save, and autosave use existing project history.

Clean, Bold, and basic Karaoke presets share font, size, weight, alignment, position, color, outline, background, and bottom-margin fields. Preview uses a CSS safe-area overlay. ASS uses corresponding values, though WebView and libass font metrics can differ. Arial is requested as a common system font and the renderer may use its platform fallback; no proprietary font is bundled.

SRT, WebVTT, and ASS serializers emit UTF-8 timeline timing. ASS removes override braces and escapes line breaks. Cue text is written to a temporary ASS file and is never interpolated into an FFmpeg command. Burn-in is offered only when `ffmpeg -filters` reports the `subtitles` filter; sidecar exports remain available otherwise. Final MP4 and subtitle writes use temporary files followed by atomic promotion. Final media inputs remain original assets, never proxies.
