"""Probe full-length IFS runs using public index files, without downloading GRIB."""
import os,json,requests
from datetime import datetime,timezone,timedelta
now=datetime.now(timezone.utc)
p=requests.get("https://raw.githubusercontent.com/dibitontobbit/luccameteo-maps/ecmwf-live/latest.json",params={"slot":int(now.timestamp()/60)},timeout=20);p.raise_for_status()
last=datetime.fromisoformat(p.json()["run"])
base=now.replace(hour=now.hour//12*12,minute=0,second=0,microsecond=0)
selected=None
for lag in (0,12,24):
    run=base-timedelta(hours=lag)
    if run<=last:break
    day=run.strftime("%Y%m%d");hour=f"{run.hour:02d}"
    prefix=f"https://data.ecmwf.int/forecasts/{day}/{hour}z/ifs/0p25/oper/{day}{hour}0000-"
    try:
        for step in (0,3,72,120):
            response=requests.get(prefix+f"{step}h-oper-fc.index",timeout=20)
            response.raise_for_status()
            params={json.loads(line).get("param") for line in response.text.splitlines() if line.strip()}
            required={"10u","10v","2t","2d","msl","sd","tcc"}
            if step:required|={"tp","sf","10fg"}
            if not required<=params:raise ValueError(f"Missing fields at {step}: {required-params}")
        selected=run;break
    except (requests.RequestException,ValueError) as e:
        print("IFS candidate unavailable",run,e,flush=True)
with open(os.environ["GITHUB_OUTPUT"],"a") as f:
    f.write("needed="+str(selected is not None).lower()+"\n")
    if selected:f.write("run="+selected.isoformat()+"\n")
with open(os.environ["GITHUB_STEP_SUMMARY"],"a") as f:
    f.write(f"Selected IFS emission: {selected}; retained previous emission: {last}. No new publication unless acquisition succeeds.\n")
print("Selected",selected,"previous",last,flush=True)
