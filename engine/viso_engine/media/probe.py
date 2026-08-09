import json,os,subprocess
def _fps(value):
    a,b=(value or "0/1").split("/");return float(a)/float(b) if float(b) else 0.0
def probe(path):
    if not os.path.isfile(path):raise FileNotFoundError(f"Media file not found: {path}")
    try: result=subprocess.run(["ffprobe","-v","error","-show_entries","format=duration,size:stream=codec_type,codec_name,width,height,r_frame_rate","-of","json","--",path],capture_output=True,text=True,check=True)
    except FileNotFoundError as exc:raise RuntimeError("FFprobe is not installed or unavailable in PATH") from exc
    except subprocess.CalledProcessError as exc:raise RuntimeError(f"FFprobe failed: {exc.stderr.strip()}") from exc
    data=json.loads(result.stdout);video=next((s for s in data.get("streams",[]) if s.get("codec_type")=="video"),None)
    if not video:raise ValueError("No video stream found")
    audio=next((s for s in data["streams"] if s.get("codec_type")=="audio"),None);fmt=data.get("format",{})
    return {"duration":float(fmt.get("duration",0)),"width":int(video.get("width",0)),"height":int(video.get("height",0)),"fps":_fps(video.get("r_frame_rate")),"codec":video.get("codec_name","unknown"),"audioCodec":audio.get("codec_name") if audio else None,"fileSize":int(fmt.get("size",0))}
