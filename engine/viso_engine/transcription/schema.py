import math
from typing import Any, Dict


def normalize_result(result: Dict[str, Any], duration: float) -> Dict[str, Any]:
    words = []
    previous = 0.0
    for index, word in enumerate(result.get("words", [])):
        start = float(word["start"])
        end = float(word["end"])
        text = str(word["text"]).strip()
        if not text or not math.isfinite(start) or not math.isfinite(end):
            continue
        start = min(max(start, previous, 0.0), duration)
        end = min(max(end, start), duration)
        previous = end
        words.append(
            {
                "index": index,
                "segmentIndex": int(word["segmentIndex"]),
                "start": start,
                "end": end,
                "text": text,
                "probability": word.get("probability"),
            }
        )
    if result.get("segments") and not words:
        raise ValueError("Transcription backend returned no word timestamps")
    result["words"] = words
    result["duration"] = duration
    return result
