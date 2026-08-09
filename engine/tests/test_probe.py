import json,subprocess,unittest
from tempfile import TemporaryDirectory
from pathlib import Path
from unittest.mock import patch
from viso_engine.media.probe import probe
class ProbeTests(unittest.TestCase):
    def test_probe_maps_ffprobe_data(self):
        with TemporaryDirectory() as folder:
            media=Path(folder)/"sample.mp4";media.write_bytes(b"x")
            payload={"streams":[{"codec_type":"video","codec_name":"h264","width":1920,"height":1080,"r_frame_rate":"30000/1001"},{"codec_type":"audio","codec_name":"aac"}],"format":{"duration":"4.5","size":"100"}}
            with patch("subprocess.run",return_value=subprocess.CompletedProcess([],0,json.dumps(payload),"")):
                result=probe(str(media))
            self.assertEqual(result["codec"],"h264");self.assertEqual(result["audioCodec"],"aac");self.assertEqual(result["duration"],4.5)
