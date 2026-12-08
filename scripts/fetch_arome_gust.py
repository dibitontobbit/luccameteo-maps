"""Acquire hourly AROME SP1 gust vectors; retain missing cells."""
import gzip, json, os, tempfile
from pathlib import Path
from datetime import datetime, timedelta
import requests
from arome_transport import open_grib
import numpy as np
from eccodes import codes_grib_new_from_file, codes_get, codes_get_array, codes_release

ROOT="https://files.data.gouv.fr/meteofrance-pnt/pnt"
OUT=Path("data/arome-gust")
NAMES=("max_10efg","max_10nfg")
FIELDS=["gust","u","v"]
surface=json.loads(Path("data/arome/manifest.json").read_text())
run=datetime.fromisoformat(surface["run"])
stamp=run.strftime("%Y-%m-%dT%H:00:00Z")
geo={k:surface[k] for k in ("west","north","dx","dy","nx","ny")}
n=geo["nx"]*geo["ny"]

def decode(path,step):
    result={}
    with path.open("rb") as stream:
        while (gid:=codes_grib_new_from_file(stream)) is not None:
            try:
                key=codes_get(gid,"shortName")
                if key not in NAMES:continue
                if key in result:raise ValueError("Duplicate "+key)
                if (codes_get(gid,"units")!="m s**-1" or
                    codes_get(gid,"typeOfLevel")!="heightAboveGround" or int(codes_get(gid,"level"))!=10 or
                    codes_get(gid,"stepType")!="max" or
                    int(codes_get(gid,"startStep"))!=step-1 or int(codes_get(gid,"endStep"))!=step):
                    raise ValueError("Unexpected metadata "+key)
                lat=codes_get_array(gid,"latitudes")
                lon=(codes_get_array(gid,"longitudes")+180)%360-180
                mask=(lat>=41)&(lat<=46.2)&(lon>=5.5)&(lon<=15)
                x,y=lon[mask],lat[mask]
                order=np.lexsort((x,-y))
                xs=np.unique(np.round(x,6));ys=np.unique(np.round(y,6))[::-1]
                if (len(x)!=n or len(xs)!=geo["nx"] or len(ys)!=geo["ny"] or
                    not np.allclose(xs,geo["west"]+np.arange(len(xs))*geo["dx"],atol=1e-6) or
                    not np.allclose(ys,geo["north"]-np.arange(len(ys))*geo["dy"],atol=1e-6)):
                    raise ValueError("Grid mismatch")
                raw=codes_get_array(gid,"values")[mask][order]
                valid=np.isfinite(raw)&(raw!=float(codes_get(gid,"missingValue")))&(np.abs(raw)<=150)
                if not valid.any():raise ValueError("No valid "+key)
                result[key]=np.where(valid,raw,np.nan)
            finally:codes_release(gid)
    if set(result)!=set(NAMES):raise ValueError("Incomplete gust fields")
    return result

def pack(data,scale):
    valid=np.isfinite(data)
    if np.any(np.abs(data[valid])>3276.7):raise ValueError("Out of range")
    a=np.full(n,-32768,dtype="<i2")
    a[valid]=np.rint(data[valid]*scale).astype("<i2")
    return a

with tempfile.TemporaryDirectory() as tmp,requests.Session() as session:
    stage=Path(tmp);source=stage/"source.grib2";frames=[]
    for step in range(1,52):
        url=f"{ROOT}/{stamp}/arome/001/SP1/arome__001__SP1__{step:02d}H__{stamp}.grib2"
        with open_grib(session,url,stream=True,timeout=(15,90)) as response:
            response.raise_for_status()
            with source.open("wb") as target:
                for chunk in response.iter_content(1024*1024):target.write(chunk)
        fields=decode(source,step)
        u,v=(fields[k] for k in NAMES)
        gust=np.hypot(u,v)*3.6
        if not np.isfinite(gust).any():raise ValueError("No paired gust vectors")
        filename=f"{step:02d}.bin.gz"
        with gzip.open(stage/filename,"wb",compresslevel=5) as f:
            for field,scale in ((gust,10),(u,100),(v,100)):f.write(pack(field,scale).tobytes())
        frames.append(dict(step=step,valid=(run+timedelta(hours=step)).isoformat(),gust_interval_start=(run+timedelta(hours=step-1)).isoformat(),file=filename))
        print("Validated gust hour",step,(stage/filename).stat().st_size,flush=True)
    if len(frames)!=51:raise ValueError("Incomplete horizon")
    meta=dict(source="Météo-France AROME HD",license="Licence Ouverte 2.0",run=surface["run"],**geo,encoding="gzip-int16-le",missing=-32768,fields=FIELDS,scales=[10,100,100],frames=frames)
    OUT.mkdir(parents=True,exist_ok=True)
    for frame in frames:os.replace(stage/frame["file"],OUT/frame["file"])
    (OUT/"manifest.tmp").write_text(json.dumps(meta,separators=(",",":")))
    os.replace(OUT/"manifest.tmp",OUT/"manifest.json")
    print("Published",len(frames),"hourly gust frames",flush=True)
