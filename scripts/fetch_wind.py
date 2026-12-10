"""Download latest available ECMWF IFS 10m wind and publish a regional grid."""
import json, tempfile, os
from pathlib import Path
from datetime import datetime, timezone, timedelta
import numpy as np
from eccodes import codes_grib_new_from_file, codes_get, codes_get_array, codes_release
from ecmwf.opendata import Client


now = datetime.now(timezone.utc)
with tempfile.TemporaryDirectory() as tmp:
    path = str(Path(tmp)/"wind.grib2")
    # Prefer the newest available valid time not later than now; allow delayed runs.
    base = now.replace(hour=(now.hour//6)*6, minute=0, second=0, microsecond=0)
    error = None
    found = False
    previous = Path("data/wind.json")
    old = json.loads(previous.read_text()) if previous.exists() else {}
    selected=os.environ.get('ECMWF_SELECTED_RUN')
    candidates=[datetime.fromisoformat(selected)] if selected else [base-timedelta(hours=lag) for lag in (6,12,18,24)]
    for run in candidates:
        step = int((now-run).total_seconds()//10800)*3
        stream = "oper" if run.hour in (0,12) else "scda"
        if old.get("run")==run.isoformat() and old.get("step")==step:
            print("Already published; no download needed", flush=True)
            raise SystemExit(0)
        for source in ("azure","google","aws","ecmwf"):
            try:
                print(f"Trying {source}: {run.isoformat()} +{step} ({stream})",flush=True)
                client = Client(source=source, model="ifs", resol="0p25", maximum_retries=1, retry_after=3)
                Path(path).unlink(missing_ok=True)
                client.retrieve(date=run.strftime("%Y%m%d"), time=run.hour, stream=stream, type="fc", step=step, param=["10u","10v"], target=path)
                if not Path(path).exists() or Path(path).stat().st_size==0: raise ValueError("Empty download")
                found=True
                print(f"Downloaded {Path(path).stat().st_size} bytes from {source}",flush=True)
                break
            except Exception as exc:
                error=exc
                print(f"Unavailable {source}: {exc}",flush=True)
        if found: break
    if not found:
        raise RuntimeError("No matching ECMWF run; previous data retained") from error
    fields={}
    with open(path,"rb") as f:
        while (gid:=codes_grib_new_from_file(f)) is not None:
            try:
                name=codes_get(gid,"shortName")
                if name not in ("10u","10v"): continue
                lat=codes_get_array(gid,"latitudes")
                lon=(codes_get_array(gid,"longitudes")+180)%360-180
                val=codes_get_array(gid,"values")
                mask=(lat>=27)&(lat<=50)&(lon>=-8)&(lon<=39)
                x=lon[mask]; y=lat[mask]; v=val[mask]
                xs=np.unique(x); ys=np.unique(y)[::-1]
                if len(xs)*len(ys)!=len(v): raise ValueError("Nonrectangular grid")
                order=np.lexsort((x,-y))
                if not np.all(np.isfinite(v)) or np.max(np.abs(v))>150: raise ValueError("Invalid wind values")
                fields[name]=(xs,ys,np.round(v[order],2))
            finally: codes_release(gid)
    x,y,u=fields["10u"]; xx,yy,v=fields["10v"]
    if not np.array_equal(x,xx) or not np.array_equal(y,yy): raise ValueError("Component grids differ")
    if len(x)<2 or len(y)<2: raise ValueError("Empty regional grid")
    data=dict(source="ECMWF IFS Open Data",license="CC BY 4.0",units="m/s",run=run.isoformat(),valid=(run+timedelta(hours=step)).isoformat(),step=step,west=float(x[0]),north=float(y[0]),dx=float(x[1]-x[0]),dy=float(y[0]-y[1]),nx=len(x),ny=len(y),u=u.tolist(),v=v.tolist())
    out=Path("data/wind.json");out.parent.mkdir(exist_ok=True)
    temp=out.with_suffix(".tmp");temp.write_text(json.dumps(data,separators=(",",":"),allow_nan=False));os.replace(temp,out)
    print(f"Published {len(x)} x {len(y)} grid, {out.stat().st_size} bytes, valid {data['valid']}")
