"""Skip forecasts whose candidate runs cannot be newer than the live snapshot."""
import sys,re,requests
from datetime import datetime,timezone,timedelta
from pathlib import Path
import json
model=sys.argv[1]
url="https://raw.githubusercontent.com/dibitontobbit/luccameteo-maps/"+model+"-live/latest.json"
try:
    p=requests.get(url,timeout=20);p.raise_for_status()
    last=datetime.fromisoformat(p.json()["run"])
    now=datetime.now(timezone.utc)
    if model=="icon":
        base="https://meteohub.agenziaitaliameteo.it/nwp/ICON-2I_SURFACE_PRESSURE_LEVELS/"
        response=requests.get(base,timeout=30);response.raise_for_status()
        candidates=[datetime.strptime(x,"%Y%m%d%H").replace(tzinfo=timezone.utc) for x in set(re.findall(r'href=["\'](\d{10})/',response.text))]
        if not candidates:raise ValueError("No directory inventory")
        newer=any(x>last for x in candidates)
    else:
        base=now.replace(hour=now.hour//3*3,minute=0,second=0,microsecond=0)
        newer=base-timedelta(hours=3)>last
    print("PROBE",model,last.isoformat(),"newer candidate",newer,flush=True)
except Exception as e:
    print("Probe uncertain; continue normal validation",type(e).__name__,flush=True)
    newer=True
with open(__import__("os").environ["GITHUB_OUTPUT"],"a") as out:
    out.write("needed="+str(newer).lower()+"\n")
