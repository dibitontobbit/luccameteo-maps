"""Read-only validation of every AROME dataset and storage footprint."""
from pathlib import Path
import json,gzip,datetime,math
from collections import Counter
import numpy as np
root=Path("data")
expected={"arome":52,"arome-rain":51,"arome-gust":51,"arome-cloud":51,"arome-accum/24":28,"arome-accum/48":4}
runs=set();size=0;failures=[]
for folder,count in expected.items():
    try:
        p=root/folder;m=json.loads((p/"manifest.json").read_text())
        runs.add(m["run"]);assert len(m["frames"])==count
        assert m["encoding"]=="gzip-int16-le" and len(m["fields"])==len(m["scales"])
        n=m["nx"]*m["ny"]; prev=None; compressed=0
        for f in m["frames"]:
            valid=datetime.datetime.fromisoformat(f["valid"])
            if prev is not None:assert (valid-prev).total_seconds()==3600
            prev=valid
            file=p/f["file"];compressed+=file.stat().st_size
            with gzip.open(file,"rb") as stream:a=np.frombuffer(stream.read(),dtype="<i2")
            assert a.size==n*len(m["fields"])
            a=a.reshape(len(m["fields"]),n)
            for i,key in enumerate(m["fields"]):
                v=a[i][a[i]!=m["missing"]]/m["scales"][i]
                assert v.size>0
                if key.startswith("cloud") or key=="humidity":assert v.min()>=0 and v.max()<=100
                if key in ("values","snowfall","graupel","gust","persistentSnow"):assert v.min()>=0
        size+=compressed
        print("PASS",folder,count,"frames",round(compressed/1048576,2),"MiB",flush=True)
    except Exception as exc:
        failures.append(folder);print("FAIL",folder,repr(exc),flush=True)
print("TOTAL AROME current dataset:",round(size/1048576,2),"MiB",flush=True)
print("Naive history growth, two updates/day:",round(size/1048576*60/1024,2),"GiB/month before Git compression/deduplication",flush=True)
print("Run consistency:",runs,flush=True)
assert len(runs)==1 and not failures,failures
