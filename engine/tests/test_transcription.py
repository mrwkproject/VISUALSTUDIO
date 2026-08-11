import pytest

from viso_engine.transcription.schema import normalize_result


def test_normalizes_word_timestamps_and_preserves_unicode():
    result = normalize_result(
        {
            "segments": [{"index": 0, "start": 0, "end": 3, "text": "Halo 世界"}],
            "words": [
                {"segmentIndex": 0, "start": -0.1, "end": 0.5, "text": " Halo", "probability": 0.9},
                {"segmentIndex": 0, "start": 0.4, "end": 9, "text": "世界", "probability": None},
            ],
        },
        3,
    )
    assert result["words"][0]["start"] == 0
    assert result["words"][1]["start"] == 0.5
    assert result["words"][1]["end"] == 3
    assert result["words"][1]["text"] == "世界"


def test_rejects_segment_output_without_words():
    with pytest.raises(ValueError, match="word timestamps"):
        normalize_result({"segments": [{"text": "speech"}], "words": []}, 3)
