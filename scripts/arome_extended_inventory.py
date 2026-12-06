"""Discover native MSL pressure and ground snow in available AROME packages."""
import json, tempfile
from pathlib import Path
from datetime import datetime
import requests
from eccodes import codes_grib_new_from_file,codes_get,codes_release
run=datetime.fromisoformat(json.loads(Path("data/arome/manifest.json").read_text())["run"])
stamp=run.strftime("%Y-%m-%dT%H:00:00Z")
root="https://files.data.gouv.fr/meteofrance-pnt/pnt"
keys=("shortName","name","paramId","discipline","parameterCategory","parameterNumber","typeOfLevel","level","units","stepType","startStep","endStep")
with tempfile.TemporaryDirectory() as tmp, requests.Session() as session:
    for package in ("SP1","SP2","SP3","SP4","SP5","HP1","HP2","IP1","IP2"):
        for step in (0,1,51):
            url=f"{root}/{stamp}/arome/001/{package}/arome__001__{package}__{step:02d}H__{stamp}.grib2"
            with session.get(url,stream=True,timeout=(15,90)) as response:
                if response.status_code==404:
                    print("Unavailable",package,step,flush=True)
                    continue
                response.raise_for_status()
                path=Path(tmp)/"source.grib2"
                with path.open("wb") as target:
                    for chunk in response.iter_content(1024*1024):target.write(chunk)
            with path.open("rb") as stream:
                while (gid:=codes_grib_new_from_file(stream)) is not None:
                    try:
                        meta={}
                        for key in keys:
                            try:meta[key]=codes_get(gid,key)
                            except Exception:pass
                        print(package,step,json.dumps(meta),flush=True)
                    finally:codes_release(gid)
