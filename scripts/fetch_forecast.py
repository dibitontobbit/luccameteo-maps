"""Publish an atomic forecast bundle (wind and 3-hour rain) from one IFS run."""
import json, tempfile, os
from pathlib import Path
from datetime import datetime, timezone, timedelta
import numpy as np
from eccodes import codes_grib_new_from_file, codes_get, codes_get_array, codes_release
from ecmwf.opendata import Client

now=datetime.now(timezone.utc)
base=now.replace(hour=(now.hour//12)*12,minute=0,second=0,microsecond=0)
out=Path("data/forecast.json")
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
        if old.get("run")==run.isoformat() and old.get("schema")==2:
            print("Forecast already current",flush=True)
            raise SystemExit(0)
        for source in ("azure","google","aws","ecmwf"):
            try:
                print(f"Trying {source} {run.isoformat()}",flush=True)
                client=Client(source=source,model="ifs",resol="0p25",maximum_retries=1,retry_after=3)
                # Probe final step before requesting the full run.
                client.retrieve(date=run.strftime("%Y%m%d"),time=run.hour,stream="oper",type="fc",step=120,param=["10u"],target=str(path))
                path.unlink(missing_ok=True)
                client.retrieve(date=run.strftime("%Y%m%d"),time=run.hour,stream="oper",type="fc",step=steps,param=["10u","10v"],target=str(path))
                wind,coords=convert(path,("10u","10v"))
                path.unlink(missing_ok=True)
                client.retrieve(date=run.strftime("%Y%m%d"),time=run.hour,stream="oper",type="fc",step=steps[1:],param=["tp","sf"],target=str(path))
                rain,rc=convert(path,("tp","sf"))
                if not np.array_equal(coords[0],rc[0]) or not np.array_equal(coords[1],rc[1]): raise ValueError("Rain grid mismatch")
                x,y=coords
                frames=[]
                for step in steps:
                    u=wind[("10u",step)][0];v=wind[("10v",step)][0]
                    if np.max(np.abs(u))>150 or np.max(np.abs(v))>150: raise ValueError("Invalid wind")
                    item=dict(step=step,valid=(run+timedelta(hours=step)).isoformat(),u=np.round(u,2).tolist(),v=np.round(v,2).tolist())
                    if step:
                        p,start=rain[("tp",step)]
                        if start==0 and step>3:
                            prev,prevstart=rain[("tp",step-3)]
                            if prevstart!=0: raise ValueError(f"Incompatible accumulation at {step}: previous starts {prevstart}")
                            p=p-prev
                        elif start not in (0,step-3): raise ValueError("Unexpected accumulation")
                        negative=np.minimum(p,0)
                        print(f"Rain +{step}h: minimum difference {float(np.min(p))*1000:.3f} mm, negative points {int(np.count_nonzero(negative))}",flush=True)
                        # Quantized cumulative GRIB fields can yield small negative differences.
                        if np.min(p)<-0.001: raise ValueError(f"Accumulation decrease exceeds 1 mm at +{step}h: {float(np.min(p))*1000:.3f} mm")
                        item["values"]=np.round(np.maximum(p,0)*1000,2).tolist()
                        snow,ss=rain[("sf",step)]
                        if ss==0 and step>3:
                            prev,ps=rain[("sf",step-3)]
                            if ps!=0: raise ValueError("Snow accumulation mismatch")
                            snow=snow-prev
                        elif ss not in (0,step-3): raise ValueError("Unexpected snowfall interval")
                        if np.min(snow)<-0.001: raise ValueError("Invalid snowfall accumulation")
                        item["snowfall"]=np.round(np.minimum(np.maximum(snow,0),np.maximum(p,0))*1000,2).tolist()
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
