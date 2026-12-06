"""Download all available forecast hours for the selected ICON-2I surface fields.
Keep independent field results in a temporary directory, then report coverage and size.
No paid API, no permanent Git history growth.
"""
import requests, re, json, tempfile, gzip, bz2, hashlib
from urllib.parse import urljoin, urlsplit
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor, as_completed
from eccodes import codes_grib_new_from_file, codes_get, codes_get_array, codes_release
import numpy as np
BASE="https://meteohub.agenziaitaliameteo.it/nwp/ICON-2I_SURFACE_PRESSURE_LEVELS/"
FIELDS=("T_2M","TD_2M","U_10M","V_10M","VMAX_10M","TOT_PREC","RAIN_CON","RAIN_GSP","SNOW_CON","SNOW_GSP","GRAU_GSP","CLCT","PMSL","H_SNOW","W_SNOW")
s=requests.Session()
s.headers["User-Agent"]="LuccaMeteoMaps/0.40 open data acquisition"
def links(url):
    r=s.get(url,timeout=45);r.raise_for_status()
    out=[]
    for href in re.findall(r'href=["\']([^"\']+)["\']',r.text,re.I):
        if href.startswith(("?","#","/")) or href in ("../","./"):continue
        u=urljoin(url,href)
        if urlsplit(u).netloc!=urlsplit(BASE).netloc or not u.startswith(BASE):continue
        out.append((href,u))
    return out
runs=sorted((n,u) for n,u in links(BASE) if re.fullmatch(r"\d{10}/",n))
if not runs:raise RuntimeError("No runs")
# Prefer the newest complete run, not the one still uploading.
run,root=runs[-2] if len(runs)>1 else runs[-1]
print("SELECTED RUN",run,flush=True)
dirs={n.rstrip("/"):u for n,u in links(root) if n.endswith("/")}
print("FIELDS AVAILABLE",sorted(dirs),flush=True)
def files(url,depth=0):
    out=[]
    for n,u in links(url):
        if n.endswith("/") and depth<2:out.extend(files(u,depth+1))
        elif re.search(r'\.(?:grib2?|grb2?)(?:\.(?:gz|bz2))?$',n,re.I):out.append((n,u))
    return out
# First inventory all fields; download independently, no more than 4 requests concurrently.
inventory={}
for key in FIELDS:
    try:
        inventory[key]=files(dirs[key]) if key in dirs else []
        print("INVENTORY",key,len(inventory[key]),inventory[key][:2],flush=True)
    except Exception as e:
        print("INVENTORY ERROR",key,repr(e),flush=True);inventory[key]=[]
def download(key,items,stage):
    result={"field":key,"expected":len(items),"downloaded":0,"bytes":0,"decoded_bytes":0,"steps":[],"errors":[]}
    if not items:return result
    seen=set()
    with requests.Session() as session:
        session.headers.update(s.headers)
        for i,(name,url) in enumerate(items):
            path=stage/f"{key}-{i}.grib"
            try:
                with session.get(url,stream=True,timeout=(15,90)) as response:
                    response.raise_for_status()
                    size=0
                    with path.open("wb") as target:
                        for chunk in response.iter_content(1024*1024):
                            size+=len(chunk)
                            if size>100*1024*1024:raise ValueError("File above safety limit")
                            target.write(chunk)
                result["bytes"]+=size
                opener=gzip.open if name.endswith(".gz") else bz2.open if name.endswith(".bz2") else open
                messages=0
                with opener(path,"rb") as stream:
                    while (gid:=codes_grib_new_from_file(stream)) is not None:
                        try:
                            meta={k:codes_get(gid,k) for k in ("shortName","units","typeOfLevel","stepType","startStep","endStep","gridType","numberOfPoints")}
                            if messages==0 and i==0:print("GRIB",key,json.dumps(meta),flush=True)
                            values=codes_get_array(gid,"values")
                            if values.size!=meta["numberOfPoints"]:raise ValueError("Grid size mismatch")
                            valid=np.isfinite(values)&(values!=float(codes_get(gid,"missingValue")))
                            if not valid.any():raise ValueError("No valid values")
                            seen.add(str(meta["endStep"]))
                            result["decoded_bytes"]+=values.nbytes
                            messages+=1
                        finally:codes_release(gid)
                if not messages:raise ValueError("Empty GRIB")
                result["downloaded"]+=1
            except Exception as e:
                result["errors"].append({"file":name,"error":str(e)})
                print("FAILED",key,name,repr(e),flush=True)
            finally:path.unlink(missing_ok=True)
        result["steps"]=sorted(seen,key=lambda x: float(re.match(r"^\d+(?:\.\d+)?",x).group()) * (1 if x.endswith("m") else 60 if x.endswith("h") or x.isdigit() else 1440))
    return result
with tempfile.TemporaryDirectory() as tmp:
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures=[pool.submit(download,key,items,Path(tmp)) for key,items in inventory.items()]
        results=[]
        for future in as_completed(futures):
            result=future.result();results.append(result)
            print("FIELD RESULT",json.dumps(result),flush=True)
    report={"run":run,"fields":results,"total_download_bytes":sum(x["bytes"] for x in results),"total_files":sum(x["downloaded"] for x in results)}
    Path("icon-acquisition-report.json").write_text(json.dumps(report,indent=2))
    print("TOTAL",json.dumps(report),flush=True)
if not all(x["expected"] and x["downloaded"]==x["expected"] for x in results):
    raise SystemExit("Some fields unavailable or incomplete")
