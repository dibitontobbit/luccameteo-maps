"""Find a new complete AROME package before downloading any large files."""
import os
from datetime import datetime, timezone, timedelta
from concurrent.futures import ThreadPoolExecutor
import requests
from arome_transport import PRIMARY, ORIGIN

def available(item):
    stamp, package, step = item
    suffix=f"/{stamp}/arome/001/{package}/arome__001__{package}__{step:02d}H__{stamp}.grib2"
    for host in (PRIMARY, ORIGIN):
        try:
            with requests.get(host+suffix, headers={"Range":"bytes=0-15"}, stream=True, timeout=(5,12)) as res:
                if res.status_code in (200,206) and next(res.iter_content(16),b"").startswith(b"GRIB"):
                    return True
                print("PROBE",stamp,package,step,res.status_code,host,flush=True)
        except requests.RequestException as exc:
            print("PROBE ERROR",stamp,package,step,type(exc).__name__,flush=True)
    return False

def main():
    url="https://raw.githubusercontent.com/dibitontobbit/luccameteo-maps/arome-live/latest.json"
    res=requests.get(url,params={"slot":int(datetime.now(timezone.utc).timestamp()/60)},timeout=20)
    res.raise_for_status()
    last=datetime.fromisoformat(res.json()["run"])
    now=datetime.now(timezone.utc)
    base=now.replace(hour=now.hour//3*3,minute=0,second=0,microsecond=0)
    selected=None
    with ThreadPoolExecutor(max_workers=6) as pool:
        for lag in (0,3,6,9,12):
            run=base-timedelta(hours=lag)
            if run<=last:break
            stamp=run.strftime("%Y-%m-%dT%H:00:00Z")
            edges=[(stamp,"SP1",0),(stamp,"SP1",51),(stamp,"SP2",1),(stamp,"SP2",51)]
            if not all(list(pool.map(available,edges))):continue
            checks=[(stamp,"SP1",i) for i in range(1,51)]+[(stamp,"SP2",i) for i in range(2,51)]
            if all(list(pool.map(available,checks))):
                selected=run
                break
    with open(os.environ["GITHUB_OUTPUT"],"a") as out:
        out.write("needed="+str(selected is not None).lower()+"\n")
        if selected:out.write("run="+selected.isoformat()+"\n")
    print("Selected",selected,"previous",last,flush=True)
    if not selected:
        print("No newer complete package; previous snapshot retained",flush=True)
        with open(os.environ["GITHUB_STEP_SUMMARY"],"a") as out:
            out.write("No newer complete AROME package available. Retained emission "+last.isoformat()+"; this is not a new publication.\n")

if __name__=="__main__":main()
