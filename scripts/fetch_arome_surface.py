"""Acquire hourly AROME HD surface fields as compact, independently loadable grids."""
import json, tempfile, os, gzip
from datetime import datetime, timezone, timedelta
from pathlib import Path
import requests
from arome_transport import open_grib
import numpy as np
from eccodes import codes_grib_new_from_file, codes_get, codes_get_array, codes_release
ROOT="https://files.data.gouv.fr/meteofrance-pnt/pnt"
OUT=Path("data/arome")
FIELDS={"2t":("temperature",273.15,10,-90,65,"K"),"2r":("humidity",0,10,0,100,"%"),"10u":("u",0,100,-150,150,"m s**-1"),"10v":("v",0,100,-150,150,"m s**-1")}
def decode(path):
    result={}; coords=None
    with path.open("rb") as stream:
        while (gid:=codes_grib_new_from_file(stream)) is not None:
            try:
                name=codes_get(gid,"shortName")
                if name not in FIELDS:continue
                key,offset,scale,low,high,unit=FIELDS[name]
                if codes_get(gid,"units")!=unit:raise ValueError("Unexpected units for "+name)
                lat=codes_get_array(gid,"latitudes");lon=(codes_get_array(gid,"longitudes")+180)%360-180
                vals=codes_get_array(gid,"values")
                mask=(lat>=41)&(lat<=46.2)&(lon>=5.5)&(lon<=15)
                x,y,v=lon[mask],lat[mask],vals[mask]
                xs=np.unique(np.round(x,6));ys=np.unique(np.round(y,6))[::-1]
                if len(xs)*len(ys)!=len(v):raise ValueError("Invalid grid")
                geo=dict(west=float(xs[0]),north=float(ys[0]),dx=float(np.median(np.diff(xs))),dy=float(np.median(-np.diff(ys))),nx=len(xs),ny=len(ys))
                if coords is not None and coords!=geo:raise ValueError("Grid mismatch")
                coords=geo
                raw=v[np.lexsort((x,-y))]; data=raw-offset
                valid=np.isfinite(raw)&(raw!=float(codes_get(gid,"missingValue")))&(data>=low)&(data<=high)
                if not valid.any():raise ValueError("No valid "+key)
                packed=np.full(len(raw),-32768,dtype="<i2")
                packed[valid]=np.rint(data[valid]*scale).astype("<i2")
                result[key]=packed
            finally:codes_release(gid)
    if set(result)!={v[0] for v in FIELDS.values()}:raise ValueError("Incomplete fields")
    return coords,result
def fetch(session,run,step,path):
    stamp=run.strftime("%Y-%m-%dT%H:00:00Z")
    url=f"{ROOT}/{stamp}/arome/001/SP1/arome__001__SP1__{step:02d}H__{stamp}.grib2"
    with open_grib(session,url,stream=True,timeout=(15,45)) as response:
        if response.status_code==404:return False
        response.raise_for_status()
        with path.open("wb") as target:
            for chunk in response.iter_content(1024*1024):target.write(chunk)
    return True
now=datetime.now(timezone.utc)
base=now.replace(hour=now.hour//3*3,minute=0,second=0,microsecond=0)
with tempfile.TemporaryDirectory() as tmp, requests.Session() as session:
    path=Path(tmp)/"source.grib2"
    selected=os.environ.get('AROME_SELECTED_RUN')
    candidates=[datetime.fromisoformat(selected)] if selected else [base-timedelta(hours=lag) for lag in (3,6,9,12)]
    for run in candidates:
        print("Trying",run.isoformat(),flush=True)
        if not fetch(session,run,0,path):continue
        # Full hourly horizon; publish only a complete run.
        stage=Path(tmp)/"output";stage.mkdir(exist_ok=True)
        frames=[];geo=None
        for step in range(52):
            if step and not fetch(session,run,step,path):break
            coords,fields=decode(path)
            if geo is not None and coords!=geo:raise ValueError("Time grid mismatch")
            geo=coords
            filename=f"{step:02d}.bin.gz"
            with gzip.open(stage/filename,"wb",compresslevel=5) as stream:
                for key in ("temperature","humidity","u","v"):stream.write(fields[key].tobytes())
            frames.append(dict(step=step,valid=(run+timedelta(hours=step)).isoformat(),file=filename))
            print("Validated hour",step,(stage/filename).stat().st_size,"bytes",flush=True)
        if len(frames)!=52:continue
        meta=dict(source="Météo-France AROME HD",license="Licence Ouverte 2.0",run=run.isoformat(),**geo,encoding="gzip-int16-le",missing=-32768,fields=["temperature","humidity","u","v"],scales=[10,10,100,100],frames=frames)
        OUT.mkdir(parents=True,exist_ok=True)
        for frame in frames:os.replace(stage/frame["file"],OUT/frame["file"])
        manifest=OUT/"manifest.tmp";manifest.write_text(json.dumps(meta,separators=(",",":")));os.replace(manifest,OUT/"manifest.json")
        print("Published",len(frames),"hourly frames",flush=True)
        raise SystemExit(0)
raise RuntimeError("No complete 52-frame forecast; existing data retained")
