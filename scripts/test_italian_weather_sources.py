"""One-off free public data acquisition test, no persistent dataset or paid services."""
import requests, re, json, tempfile
from urllib.parse import urljoin
from pathlib import Path
from eccodes import codes_grib_new_from_file,codes_get,codes_release
s=requests.Session()
s.headers["User-Agent"]="LuccaMeteoMaps/0.40 public-data interoperability test"
base="https://meteohub.agenziaitaliameteo.it/nwp/"
def links(url):
    resp=s.get(url,timeout=35)
    print("INDEX",url,resp.status_code,flush=True)
    resp.raise_for_status()
    return [(x,urljoin(url,x)) for x in re.findall(r'href=["\']([^"\']+)["\']',resp.text,re.I) if not x.startswith(("?","#","/")) and x not in ("../","./")]
try:
    top=links(base);print("NWP ROOT",top[:100],flush=True)
    models=[(name,url) for name,url in top if "icon" in name.lower() and "2i" in name.lower()]
    for name,url in models[:3]:
        children=links(url);print("MODEL",name,children[-40:],flush=True)
        for label,child in children[-3:]:
            if not child.endswith("/"):continue
            entries=links(child);print("RUN",label,entries[:100],flush=True)
            files=[(n,u) for n,u in entries if re.search(r'grib|\.grb',n,re.I)]
            if not files:continue
            with tempfile.TemporaryDirectory() as tmp:
                for n,u in files[:2]:
                    with s.get(u,stream=True,timeout=(15,60)) as response:
                        print("DOWNLOAD",n,response.status_code,response.headers.get("Content-Length"),flush=True)
                        response.raise_for_status()
                        p=Path(tmp)/"sample.grib"
                        size=0
                        with p.open("wb") as target:
                            for chunk in response.iter_content(1024*1024):
                                size+=len(chunk)
                                if size>100*1024*1024:raise ValueError("Sample exceeds 100 MiB")
                                target.write(chunk)
                        print("BYTES",size,flush=True)
                        with p.open("rb") as stream:
                            for _ in range(10):
                                gid=codes_grib_new_from_file(stream)
                                if gid is None:break
                                try:print("GRIB",*[codes_get(gid,k) for k in ("shortName","units","typeOfLevel","stepType","endStep","gridType")],flush=True)
                                finally:codes_release(gid)
            break
except Exception as e:print("ICON TEST ERROR",repr(e),flush=True)
api="https://radar-api.protezionecivile.it"
headers={"Origin":"https://radar.protezionecivile.it","Referer":"https://radar.protezionecivile.it/"}
for kind in ("SRI","VMI","TEMP","CUM24","POH"):
    try:
        resp=s.get(api+"/findLastProductByType",params={"type":kind},headers=headers,timeout=30)
        print("RADAR",kind,resp.status_code,resp.text[:2000],flush=True)
        resp.raise_for_status()
        d=resp.json()
        if kind=="SRI":
            print("RADAR RESPONSE KEYS",list(d) if isinstance(d,dict) else type(d).__name__,flush=True)
            date=next((d[k] for k in ("productDate","lastProductDate","date","timestamp") if k in d),None) if isinstance(d,dict) else None
            if date:
                x=s.post(api+"/downloadProduct",json={"productType":kind,"productDate":date},headers=headers,timeout=30)
                print("RADAR DOWNLOAD RESPONSE",x.status_code,x.text[:2000],flush=True)
    except Exception as e:print("RADAR TEST ERROR",kind,repr(e),flush=True)
