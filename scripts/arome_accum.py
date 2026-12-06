"""Derive complete 24/48 hour liquid accumulations from validated AROME rain grids."""
import json,gzip,os,tempfile
from pathlib import Path
import numpy as np
ROOT=Path("data/arome-rain")
OUT=Path("data/arome-accum")
meta=json.loads((ROOT/"manifest.json").read_text())
n=meta["nx"]*meta["ny"]
assert meta["fields"]==["values","snowfall","graupel"] and len(meta["frames"])==51
def read(frame):
    with gzip.open(ROOT/frame["file"],"rb") as f:a=np.frombuffer(f.read(),dtype="<i2").reshape(3,n)
    return np.where(a==meta["missing"],np.nan,a/np.array(meta["scales"])[:,None]).astype("float32")
def pack(a):
    ok=np.isfinite(a)
    if np.any(a[ok]>3276.7):raise ValueError("Overflow")
    b=np.full(n,-32768,dtype="<i2");b[ok]=np.rint(a[ok]*10).astype("<i2")
    return b
data=np.stack([read(f) for f in meta["frames"]])
with tempfile.TemporaryDirectory() as tmp:
    for hours in (24,48):
        stage=Path(tmp)/str(hours);stage.mkdir()
        frames=[]
        for start in range(len(data)-hours+1):
            block=data[start:start+hours]
            total,snow,graupel=block[:,0],block[:,1],block[:,2]
            liquid=np.maximum(0,total-snow-graupel).sum(axis=0)
            snow_total=snow.sum(axis=0)
            valid=np.isfinite(block).all(axis=(0,1))
            mixed=((total>=.1)&(snow<.8*total)).any(axis=0)
            persistent=np.where(valid,np.where(~mixed & (snow_total>=.1),snow_total,0),np.nan)
            filename=f"{start:02d}.bin.gz"
            with gzip.open(stage/filename,"wb",compresslevel=5) as f:
                for a in (np.where(valid,liquid,np.nan),persistent):f.write(pack(a).tobytes())
            frames.append(dict(step=start,valid=meta["frames"][start+hours-1]["valid"],interval_start=meta["frames"][start]["interval_start"],file=filename))
        out=OUT/str(hours);out.mkdir(parents=True,exist_ok=True)
        for frame in frames:os.replace(stage/frame["file"],out/frame["file"])
        m={**meta,"fields":["values","persistentSnow"],"scales":[10,10],"accHours":hours,"frames":frames}
        (out/"manifest.tmp").write_text(json.dumps(m,separators=(",",":")))
        os.replace(out/"manifest.tmp",out/"manifest.json")
        print("Published",hours,"h",len(frames),"complete windows",flush=True)
