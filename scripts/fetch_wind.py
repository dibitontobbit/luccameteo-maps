"""Download latest available ECMWF IFS 10m wind and publish a regional grid."""
import json, tempfile, os
from pathlib import Path
from datetime import datetime, timezone, timedelta
import numpy as np
from eccodes import codes_grib_new_from_file, codes_get, codes_get_array, codes_release
from ecmwf.opendata import Client

client = Client(source="aws", model="ifs", resol="0p25")
now = datetime.now(timezone.utc)
with tempfile.TemporaryDirectory() as tmp:
    path = str(Path(tmp)/"wind.grib2")
    # Prefer the newest available valid time not later than now; allow delayed runs.
    base = now.replace(hour=(now.hour//6)*6, minute=0, second=0, microsecond=0)
    error = None
    for lag in (0,6,12,18,24):
        run = base-timedelta(hours=lag)
        step = int((now-run).total_seconds()//10800)*3
        try:
            client.retrieve(date=run.strftime("%Y%m%d"), time=run.hour, stream="oper", type="fc", step=step, param=["10u","10v"], target=path)
            break
        except Exception as exc:
            error=exc
            print(f"Unavailable {run.isoformat()} +{step}: {exc}")
    else:
        raise RuntimeError("No matching ECMWF run") from error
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
