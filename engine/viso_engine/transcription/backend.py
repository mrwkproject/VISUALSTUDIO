from abc import ABC, abstractmethod
from typing import Any, Dict


class TranscriptionBackend(ABC):
    @abstractmethod
    def is_available(self) -> bool:
        """Return whether the optional local runtime is installed."""

    @abstractmethod
    def transcribe(
        self,
        media_path: str,
        model_path: str,
        model_id: str,
        language: str,
        device: str,
        vad: bool,
    ) -> Dict[str, Any]:
        """Return normalized segments and mandatory word timings."""
