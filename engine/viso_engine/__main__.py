import argparse
import json
import sys

from .media.probe import probe
from .transcription.whisper_backend import FasterWhisperBackend


def main() -> int:
    parser = argparse.ArgumentParser(prog="viso_engine")
    commands = parser.add_subparsers(dest="command", required=True)
    probe_command = commands.add_parser("probe", help="Read video metadata with FFprobe")
    probe_command.add_argument("video")
    transcribe = commands.add_parser("transcribe", help="Run local faster-whisper")
    transcribe.add_argument("media")
    transcribe.add_argument("--model-path", required=True)
    transcribe.add_argument("--model", required=True)
    transcribe.add_argument("--language", choices=["auto", "en", "id"], default="auto")
    transcribe.add_argument("--device", choices=["auto", "cpu"], default="auto")
    transcribe.add_argument("--vad", action="store_true")
    args = parser.parse_args()
    try:
        if args.command == "probe":
            result = probe(args.video)
        else:
            result = FasterWhisperBackend().transcribe(
                args.media, args.model_path, args.model, args.language, args.device, args.vad
            )
        print(json.dumps(result, ensure_ascii=False))
    except Exception as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
