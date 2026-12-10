"""Check public IFS indexes across the same mirrors used by acquisition."""
import os,json,requests
from datetime import datetime,timezone,timedelta
from concurrent.futures import ThreadPoolExecutor
ROOTS=(
    "https://data.ecmwf.int/forecasts",
    "https://ecmwf-forecasts.s3.eu-central-1.amazonaws.com",
    "https://storage.googleapis.com/ecmwf-open-data",
    "https://ai4edataeuwest.blob.core.windows.net/ecmwf",
)
def required(step):
    fields={"10u","10v","2t","2d","msl","sd","tcc"}
    if step:fields|={"tp","sf"}
    if 0<step<=72:fields.add("10fg")
    return fields
def probe(root,run):
    day=run.strftime("%Y%m%d");hour=f"{run.hour:02d}"
    prefix=f"{root}/{day}/{hour}z/ifs/0p25/oper/{day}{hour}0000-"
    try:
        for step in (0,3,72,120):
            response=requests.get(prefix+f"{step}h-oper-fc.index",timeout=(8,20))
            response.raise_for_status()
            params={json.loads(line).get("param") for line in response.text.splitlines() if line.strip()}
            missing=required(step)-params
            if missing:raise ValueError(f"Missing fields at {step}: {missing}")
        print("IFS candidate available",run,root,flush=True)
        return True
    except (requests.RequestException,ValueError) as e:
        print("IFS candidate unavailable",run,root,e,flush=True)
        return False
def main():
    now=datetime.now(timezone.utc)
    p=requests.get("https://raw.githubusercontent.com/dibitontobbit/luccameteo-maps/ecmwf-live/latest.json",params={"slot":int(now.timestamp()/60)},timeout=20);p.raise_for_status()
    last=datetime.fromisoformat(p.json()["run"])
    base=now.replace(hour=now.hour//12*12,minute=0,second=0,microsecond=0)
    selected=None
    with ThreadPoolExecutor(max_workers=4) as pool:
        for lag in (0,12,24):
            run=base-timedelta(hours=lag)
            if run<=last:break
            if any(list(pool.map(lambda root:probe(root,run),ROOTS))):
                selected=run;break
    with open(os.environ["GITHUB_OUTPUT"],"a") as f:
        f.write("needed="+str(selected is not None).lower()+"\n")
        if selected:f.write("run="+selected.isoformat()+"\n")
    with open(os.environ["GITHUB_STEP_SUMMARY"],"a") as f:
        f.write(f"Selected IFS emission: {selected}; retained previous emission: {last}. No new publication unless acquisition succeeds.\n")
    print("Selected",selected,"previous",last,flush=True)
if __name__=="__main__":main()
