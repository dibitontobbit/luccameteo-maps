"""Read-only public-source discovery; no credential or paid API required."""
import requests, json, datetime, xml.etree.ElementTree as ET
from pathlib import Path
run=datetime.datetime.fromisoformat(json.loads(Path("data/arome/manifest.json").read_text())["run"])
model="meteofrance_arome_france_hd"
base="https://openmeteo.s3.amazonaws.com"
s=requests.Session()
for path in (f"data_spatial/{model}/latest.json",f"data_run/{model}/{run:%Y/%m/%d/%H}00Z/meta.json",f"data/{model}/static/meta.json"):
    try:
        r=s.get(f"{base}/{path}",timeout=30)
        print("AWS",path,r.status_code,r.text[:30000],flush=True)
    except requests.RequestException as e: print("AWS error",str(e),flush=True)
prefix=f"data_run/{model}/{run:%Y/%m/%d/%H}00Z/"
try:
    r=s.get(base,params={"list-type":"2","prefix":prefix,"max-keys":100},timeout=30)
    print("AWS inventory",r.status_code,r.text[:30000],flush=True)
except requests.RequestException as e:print("AWS listing error",e,flush=True)
for day in (run.date(),run.date()-datetime.timedelta(days=1)):
    url=f"https://services.data.shom.fr/geonetwork/srv/api/records/METEO_AROME_R1100_EURW1S100-MER_{day:%Y%m%d}.xml"
    try:
        r=s.get(url,timeout=30)
        print("SHOM",url,r.status_code,flush=True)
        if r.ok:
            root=ET.fromstring(r.content)
            for el in root.iter():
                if el.tag.split("}")[-1] in ("URL","linkage","CharacterString") and el.text and ("http" in el.text or ".zip" in el.text):
                    print(el.text.strip(),flush=True)
    except (requests.RequestException,ET.ParseError) as e:print("SHOM error",e,flush=True)
