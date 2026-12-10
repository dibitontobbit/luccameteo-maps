"""Publish pressure, relative humidity, snowfall water equivalent and peak gusts."""
import json, tempfile, os
from pathlib import Path
from datetime import datetime, timezone, timedelta
import numpy as np
from eccodes import codes_grib_new_from_file, codes_get, codes_get_array, codes_release
from ecmwf.opendata import Client

now=datetime.now(timezone.utc)
base=now.replace(hour=(now.hour//12)*12,minute=0,second=0,microsecond=0)
out=Path("data/gust.json")
old=json.loads(out.read_text()) if out.exists() else {}
steps=list(range(0,121,3))
def convert(path, wanted):
    fields={}
    coords=None
    with open(path,"rb") as f:
        while (gid:=codes_grib_new_from_file(f)) is not None:
            try:
                name=codes_get(gid,"shortName")
                if name not in wanted: continue
                end=int(codes_get(gid,"endStep"))
                start=int(codes_get(gid,"startStep"))
                lat=codes_get_array(gid,"latitudes")
                lon=(codes_get_array(gid,"longitudes")+180)%360-180
                val=codes_get_array(gid,"values")
                mask=(lat>=27)&(lat<=50)&(lon>=-8)&(lon<=39)
                x=lon[mask]; y=lat[mask]; v=val[mask]
                xs=np.unique(x); ys=np.unique(y)[::-1]
                if len(xs)*len(ys)!=len(v) or not np.all(np.isfinite(v)): raise ValueError("Invalid grid")
                if coords is None: coords=(xs,ys)
                elif not np.array_equal(xs,coords[0]) or not np.array_equal(ys,coords[1]): raise ValueError("Grid mismatch")
                fields[(name,end)]=(v[np.lexsort((x,-y))],start)
            finally: codes_release(gid)
    return fields,coords
with tempfile.TemporaryDirectory() as tmp:
    path=Path(tmp)/"forecast.grib2"
    selected=os.environ.get('ECMWF_SELECTED_RUN')
    candidates=[datetime.fromisoformat(selected)] if selected else [base-timedelta(hours=lag) for lag in (0,12,24)]
    for run in candidates:
        if old.get("run")==run.isoformat() and old.get("schema")==1:
            print("Forecast already current",flush=True)
            raise SystemExit(0)
        for source in ("azure","google","aws","ecmwf"):
            try:
                print(f"Trying {source} {run.isoformat()}",flush=True)
                client=Client(source=source,model="ifs",resol="0p25",maximum_retries=1,retry_after=3)
                # Probe final step before requesting the full run.
                client.retrieve(date=run.strftime("%Y%m%d"),time=run.hour,stream="oper",type="fc",step=72,param=["10fg"],target=str(path))
                path.unlink(missing_ok=True)
                client.retrieve(date=run.strftime("%Y%m%d"),time=run.hour,stream="oper",type="fc",step=[s for s in steps if 0<s<=72],param=["10fg"],target=str(path))
                fields,coords=convert(path,("10fg",))
                x,y=coords
                frames=[]
                for step in steps:
                    item=dict(step=step,valid=(run+timedelta(hours=step)).isoformat())
                    if ("10fg",step) in fields:
                        gust,start=fields[("10fg",step)]
                        if not 0<=start<step or np.min(gust)<-0.1 or np.max(gust)>150: raise ValueError("Invalid gust")
                        item["gust"]=np.round(np.maximum(gust,0)*3.6,1).tolist()
                        item["gust_interval_start"]=(run+timedelta(hours=start)).isoformat()
                    elif step: print(f"Gust unavailable at +{step}h",flush=True)
                    frames.append(item)
                if not all("gust" in item for item in frames if 0<item["step"]<=72): raise ValueError("Incomplete gust data through 72h")
                data=dict(schema=1,source="ECMWF IFS Open Data",license="CC BY 4.0",run=run.isoformat(),west=float(x[0]),north=float(y[0]),dx=float(x[1]-x[0]),dy=float(y[0]-y[1]),nx=len(x),ny=len(y),frames=frames)
                out.parent.mkdir(exist_ok=True)
                temp=out.with_suffix(".tmp");temp.write_text(json.dumps(data,separators=(",",":"),allow_nan=False));os.replace(temp,out)
                print(f"Published {len(frames)} frames, {out.stat().st_size} bytes",flush=True)
                raise SystemExit(0)
            except Exception as e:
                print(f"Failed {source}: {e}",flush=True)
                if isinstance(e, (ValueError, KeyError)): raise
                path.unlink(missing_ok=True)
    raise RuntimeError("No complete forecast; previous bundle retained")
