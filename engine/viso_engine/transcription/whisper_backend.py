from importlib import metadata
from typing import Any, Dict

from .backend import TranscriptionBackend
from .schema import normalize_result


class FasterWhisperBackend(TranscriptionBackend):
    def is_available(self) -> bool:
        try:
            metadata.version("faster-whisper")
            return True
        except metadata.PackageNotFoundError:
            return False

    def transcribe(
        self,
        media_path: str,
        model_path: str,
        model_id: str,
        language: str,
        device: str,
        vad: bool,
    ) -> Dict[str, Any]:
        if not self.is_available():
            raise RuntimeError("faster-whisper is not installed; install the optional transcription dependency")
        from faster_whisper import WhisperModel

        model = WhisperModel(model_path, device=device, compute_type="int8", local_files_only=True)
        segments_iterator, info = model.transcribe(
            media_path,
            language=None if language == "auto" else language,
            word_timestamps=True,
            vad_filter=vad,
        )
        segments = []
        words = []
        for segment_index, segment in enumerate(segments_iterator):
            segments.append({"index": segment_index, "start": segment.start, "end": segment.end, "text": segment.text.strip()})
            for word in segment.words or []:
                words.append({"segmentIndex": segment_index, "start": word.start, "end": word.end, "text": word.word, "probability": word.probability})
        result = {
            "language": info.language,
            "engine": "faster-whisper",
            "engineVersion": metadata.version("faster-whisper"),
            "model": model_id,
            "segments": segments,
            "words": words,
        }
        return normalize_result(result, float(info.duration))
