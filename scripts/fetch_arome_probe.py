"""Probe public Météo-France AROME HD surface package, crop one temperature frame."""
import json, tempfile, os
from datetime import datetime, timezone, timedelta
from pathlib import Path
import requests
import numpy as np
from eccodes import codes_grib_new_from_file, codes_get, codes_get_array, codes_release
now=datetime.now(timezone.utc)
base=now.replace(hour=now.hour//3*3,minute=0,second=0,microsecond=0)
out=Path("data/arome-probe.json")
roots=["https://files.data.gouv.fr/meteofrance-pnt/pnt","https://meteofrance-pnt.s3.rbx.io.cloud.ovh.net/pnt"]
with tempfile.TemporaryDirectory() as tmp:
    path=Path(tmp)/"surface.grib2"
    for lag in (3,6,9,12):
        run=base-timedelta(hours=lag)
        stamp=run.strftime("%Y-%m-%dT%H:00:00Z")
        for root in roots:
            url=f"{root}/{stamp}/arome/001/SP1/arome__001__SP1__00H__{stamp}.grib2"
            print("Probe",url,flush=True)
            try:
                with requests.get(url,stream=True,timeout=(15,45)) as response:
                    response.raise_for_status()
                    with path.open("wb") as target:
                        for chunk in response.iter_content(1024*1024):target.write(chunk)
                inventory=[]
                result=None
                with path.open("rb") as stream:
                    while (gid:=codes_grib_new_from_file(stream)) is not None:
                        try:
                            name=codes_get(gid,"shortName"); level=codes_get(gid,"level"); typ=codes_get(gid,"typeOfLevel")
                            inventory.append([name,typ,level,codes_get(gid,"units")])
                            if result is not None or not(name in ("2t","t") and typ=="heightAboveGround" and level==2):continue
                            lat=codes_get_array(gid,"latitudes");lon=(codes_get_array(gid,"longitudes")+180)%360-180
                            vals=codes_get_array(gid,"values")
                            mask=(lat>=41)&(lat<=46.2)&(lon>=5.5)&(lon<=15)
                            x,y,v=lon[mask],lat[mask],vals[mask]
                            xs=np.unique(np.round(x,6));ys=np.unique(np.round(y,6))[::-1]
                            if len(xs)*len(ys)!=len(v) or not np.isfinite(v).all():raise ValueError("Invalid crop")
                            units=str(codes_get(gid,"units"))
                            ordered=v[np.lexsort((x,-y))]
                            missing=float(codes_get(gid,"missingValue"))
                            print("Temperature metadata",units,"raw range",float(ordered.min()),float(ordered.max()),"missingValue",missing,"grid",len(xs),len(ys),flush=True)
                            valid=np.isfinite(ordered)&(ordered!=missing)&(np.abs(ordered)<1e10)
                            if units in ("K","kelvin"):temp=ordered-273.15
                            elif units in ("C","degC","°C","Celsius"):temp=ordered.copy()
                            else:raise ValueError(f"Unknown temperature unit {units}")
                            valid&=(temp>=-90)&(temp<=65)
                            print("Valid cells",int(valid.sum()),"of",len(valid),flush=True)
                            if not valid.any():raise ValueError("No plausible temperature cells")
                            temp=np.where(valid,temp,np.nan)
                            if not np.isfinite(temp).any():raise ValueError("Unexpected temperature")
                            result=dict(source="Météo-France AROME HD",license="Licence Ouverte 2.0",run=run.isoformat(),west=float(xs[0]),north=float(ys[0]),dx=float(xs[1]-xs[0]),dy=float(ys[0]-ys[1]),nx=len(xs),ny=len(ys),frames=[dict(step=0,valid=run.isoformat(),temperature=[round(float(t),1) if np.isfinite(t) else None for t in temp])])
                        finally:codes_release(gid)
                print("GRIB inventory:",json.dumps(inventory),flush=True)
                if result is None:raise ValueError("2 m temperature not found")
                out.parent.mkdir(exist_ok=True)
                temp=out.with_suffix(".tmp");temp.write_text(json.dumps(result,separators=(",",":"),allow_nan=False));os.replace(temp,out)
                print("Published probe",result["nx"],result["ny"],out.stat().st_size,flush=True)
                raise SystemExit(0)
            except Exception as e:
                print("Probe failed",str(e),flush=True)
                path.unlink(missing_ok=True)
                if isinstance(e,ValueError):raise
raise RuntimeError("No accessible AROME package")
