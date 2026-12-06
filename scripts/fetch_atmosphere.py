"""Publish pressure, relative humidity, snowfall water equivalent and peak gusts."""
import json, tempfile, os
from pathlib import Path
from datetime import datetime, timezone, timedelta
import numpy as np
from eccodes import codes_grib_new_from_file, codes_get, codes_get_array, codes_release
from ecmwf.opendata import Client

now=datetime.now(timezone.utc)
base=now.replace(hour=(now.hour//12)*12,minute=0,second=0,microsecond=0)
out=Path("data/atmosphere.json")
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
    for lag in (0,12,24):
        run=base-timedelta(hours=lag)
        if old.get("run")==run.isoformat() and old.get("schema")==2:
            print("Forecast already current",flush=True)
            raise SystemExit(0)
        for source in ("azure","google","aws","ecmwf"):
            try:
                print(f"Trying {source} {run.isoformat()}",flush=True)
                client=Client(source=source,model="ifs",resol="0p25",maximum_retries=1,retry_after=3)
                # Probe final step before requesting the full run.
                client.retrieve(date=run.strftime("%Y%m%d"),time=run.hour,stream="oper",type="fc",step=120,param=["2t"],target=str(path))
                path.unlink(missing_ok=True)
                client.retrieve(date=run.strftime("%Y%m%d"),time=run.hour,stream="oper",type="fc",step=steps,param=["2t","2d","msl","sd"],target=str(path))
                fields,coords=convert(path,("2t","2d","msl","sd"))
                path.unlink(missing_ok=True)
                client.retrieve(date=run.strftime("%Y%m%d"),time=run.hour,stream="oper",type="fc",step=steps[1:],param=["10fg","sf"],target=str(path))
                extra,ec=convert(path,("10fg","sf"))
                if not np.array_equal(coords[0],ec[0]) or not np.array_equal(coords[1],ec[1]): raise ValueError("Grid mismatch")
                x,y=coords
                frames=[]
                for step in steps:
                    t=fields[("2t",step)][0]-273.15
                    d=fields[("2d",step)][0]-273.15
                    p=fields[("msl",step)][0]/100
                    rh=100*np.exp(17.625*d/(243.04+d)-17.625*t/(243.04+t))
                    if np.min(p)<800 or np.max(p)>1100: raise ValueError("Invalid pressure")
                    item=dict(step=step,valid=(run+timedelta(hours=step)).isoformat(),pressure=np.round(p,1).tolist(),humidity=np.round(np.clip(rh,0,100)).astype(int).tolist(),snow_ground=np.round(np.maximum(fields[("sd",step)][0],0)*1000,1).tolist())
                    if step:
                        gust,start=extra[("10fg",step)]
                        if not 0<=start<step: raise ValueError(f"Unexpected gust interval {start}-{step}")
                        item["gust_interval_start"]=(run+timedelta(hours=start)).isoformat()
                        snow,start=extra[("sf",step)]
                        if start==0 and step>3:
                            prev,ps=extra[("sf",step-3)]
                            if ps!=0: raise ValueError("Snow accumulation mismatch")
                            snow=snow-prev
                        elif start not in (0,step-3): raise ValueError("Unexpected snow interval")
                        if np.min(snow)<-0.001 or np.min(gust)<-0.1 or np.max(gust)>150: raise ValueError("Invalid snow/gust")
                        item["snow"]=np.round(np.maximum(snow,0)*1000,2).tolist()
                        item["gust"]=np.round(np.maximum(gust,0)*3.6,1).tolist()
                        item["interval_start"]=(run+timedelta(hours=step-3)).isoformat()
                    frames.append(item)
                data=dict(schema=2,source="ECMWF IFS Open Data",license="CC BY 4.0",run=run.isoformat(),west=float(x[0]),north=float(y[0]),dx=float(x[1]-x[0]),dy=float(y[0]-y[1]),nx=len(x),ny=len(y),frames=frames)
                out.parent.mkdir(exist_ok=True)
                temp=out.with_suffix(".tmp");temp.write_text(json.dumps(data,separators=(",",":"),allow_nan=False));os.replace(temp,out)
                print(f"Published {len(frames)} frames, {out.stat().st_size} bytes",flush=True)
                raise SystemExit(0)
            except Exception as e:
                print(f"Failed {source}: {e}",flush=True)
                if isinstance(e, ValueError): raise
                path.unlink(missing_ok=True)
    raise RuntimeError("No complete forecast; previous bundle retained")
