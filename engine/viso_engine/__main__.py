import argparse,json,sys
from .media.probe import probe
def main():
    parser=argparse.ArgumentParser(prog="viso_engine")
    commands=parser.add_subparsers(dest="command",required=True)
    command=commands.add_parser("probe",help="Read video metadata with FFprobe")
    command.add_argument("video")
    args=parser.parse_args()
    try:
        print(json.dumps(probe(args.video),indent=2))
    except Exception as exc:
        print(json.dumps({"error":str(exc)}),file=sys.stderr);return 1
    return 0
if __name__=="__main__":raise SystemExit(main())
