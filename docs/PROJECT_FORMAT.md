# `.viso` Project Format (Version 1)
Projects are UTF-8 JSON and contain `version`, identity/timestamps, output `settings`, `assets`, `tracks`, and `timeline`. Media is never embedded.

An asset records `id`, `originalPath`, `filename`, duration, dimensions, FPS, video/audio codec, file size, and import time. A clip records `id`, `assetId`, `sourceIn`, `sourceOut`, `timelineStart`, derived `duration`, and `trackId`. Times are floating-point seconds. For valid clips, `duration = sourceOut - sourceIn`, ranges are positive, and timeline start is non-negative.

Unknown future fields should be preserved when practical. Schema migrations must explicitly convert older supported versions.
