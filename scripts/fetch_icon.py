"""Native-grid ICON-2I acquisition for the current LuccaMeteo map domain."""
import gzip,json,re,tempfile
from pathlib import Path
from datetime import datetime,timedelta,timezone
from urllib.parse import urljoin
import requests,numpy as np
from eccodes import codes_grib_new_from_file,codes_get,codes_get_array,codes_release
BASE="https://meteohub.agenziaitaliameteo.it/nwp/ICON-2I_SURFACE_PRESSURE_LEVELS/"
FIELDS={"T_2M":("temperature","K"),"TD_2M":("dewpoint","K"),"U_10M":("u","m s**-1"),"V_10M":("v","m s**-1"),"VMAX_10M":("gust","m s**-1"),"TOT_PREC":("total","kg m**-2"),"SNOW_CON":("snowc","kg m**-2"),"SNOW_GSP":("snowg","kg m**-2"),"GRAU_GSP":("graupel","kg m**-2"),"CLCT":("cloud","%"),"PMSL":("pressure","Pa"),"H_SNOW":("snow_depth","m"),"W_SNOW":("snow_ground","kg m**-2")}
s=requests.Session()
def links(url):
    resp=s.get(url,timeout=45);resp.raise_for_status()
    return [x for x in re.findall(r'href=["\']([^"\']+)["\']',resp.text) if re.fullmatch(r"[\w.\-/]+",x) and not x.startswith((".","/"))]
def step(g):
    v=str(codes_get(g,"endStep"))
    if v=="0m":return 0
    return int(v.removesuffix("h"))
def acquire(root,tmp):
    allfields={};geo=None;ordering=None;totalbytes=0
    run=datetime.strptime(root.rstrip("/")[-10:],"%Y%m%d%H").replace(tzinfo=timezone.utc)
    for folder,(key,unit) in FIELDS.items():
        url=root+folder+"/"
        names=[x for x in links(url) if x.endswith(".grib")]
        if len(names)!=1:raise ValueError(f"{folder}: expected one GRIB, got {names}")
        file=tmp/"source.grib"
        with s.get(urljoin(url,names[0]),stream=True,timeout=(15,90)) as response:
            response.raise_for_status()
            with file.open("wb") as target:
                for chunk in response.iter_content(1024*1024):target.write(chunk)
        totalbytes+=file.stat().st_size
        frames={}
        with file.open("rb") as stream:
            while (g:=codes_grib_new_from_file(stream)) is not None:
                try:
                    if codes_get(g,"units")!=unit:raise ValueError("Unexpected unit "+folder+":"+codes_get(g,"units"))
                    if codes_get(g,"gridType")!="regular_ll":raise ValueError("Grid not regular")
                    if int(codes_get(g,"dataDate"))!=int(run.strftime("%Y%m%d")) or int(codes_get(g,"dataTime"))!=run.hour*100:raise ValueError("Run mismatch")
                    h=step(g)
                    if h in frames:raise ValueError("Duplicate hour")
                    if key in ("total","snowc","snowg","graupel") and (codes_get(g,"stepType")!="accum" or str(codes_get(g,"startStep")) not in ("0","0m","0h")):raise ValueError("Not run cumulative "+key)
                    lat=codes_get_array(g,"latitudes");lon=(codes_get_array(g,"longitudes")+180)%360-180
                    mask=(lat>=41)&(lat<=46.2)&(lon>=5.5)&(lon<=15)
                    x,y=lon[mask],lat[mask]
                    xs=np.unique(np.round(x,6));ys=np.unique(np.round(y,6))[::-1]
                    if len(xs)*len(ys)!=len(x) or len(xs)<2 or len(ys)<2:raise ValueError("Invalid crop")
                    dx=float(np.median(np.diff(xs)));dy=float(np.median(-np.diff(ys)))
                    grid=dict(west=float(xs[0]),north=float(ys[0]),dx=dx,dy=dy,nx=len(xs),ny=len(ys))
                    if geo is not None and geo!=grid:raise ValueError("Grid mismatch")
                    geo=grid
                    order=np.lexsort((x,-y))
                    raw=codes_get_array(g,"values")[mask][order]
                    valid=np.isfinite(raw)&(raw!=float(codes_get(g,"missingValue")))
                    if not valid.any():raise ValueError("Empty crop")
                    frames[h]=np.where(valid,raw,np.nan).astype("float32")
                finally:codes_release(g)
        file.unlink()
        if set(frames)!=set(range(73)):raise ValueError(f"Incomplete {key}: {sorted(frames)}")
        allfields[key]=frames
        print("Validated",key,73,geo,flush=True)
    return run,geo,allfields,totalbytes
def pack(a,scale):
    v=np.rint(a*scale);ok=np.isfinite(v)
    if np.any((v[ok]<-32767)|(v[ok]>32767)):raise ValueError(f"Packing overflow: scale={scale}, min={float(np.min(a[ok]))}, max={float(np.max(a[ok]))}")
    out=np.full(v.shape,-32768,dtype="<i2");out[ok]=v[ok].astype("<i2");return out
def hourly(data,key,h):
    d=data[key][h]-data[key][h-1]
    if np.any(d[np.isfinite(d)]<-.5):raise ValueError("Negative cumulative difference "+key)
    return np.maximum(d,0)
def write_bundle(out,folder,run,geo,fields,scales,rows):
    dest=out/folder;dest.mkdir(parents=True,exist_ok=True)
    frames=[]
    for h,arrays,start in rows:
        name=f"{h:02d}.bin.gz"
        with gzip.open(dest/name,"wb",compresslevel=5) as f:
            for a,scale in zip(arrays,scales,strict=True):f.write(pack(a,scale).tobytes())
        frame=dict(step=h,valid=(run+timedelta(hours=h)).isoformat(),file=name)
        if start is not None:frame["interval_start"]=(run+timedelta(hours=start)).isoformat()
        frames.append(frame)
    meta=dict(source="ItaliaMeteo ICON-2I",license="CC BY 4.0",run=run.isoformat(),**geo,encoding="gzip-int16-le",missing=-32768,fields=fields,scales=scales,frames=frames)
    (dest/"manifest.json").write_text(json.dumps(meta,separators=(",",":")))
    print("BUNDLE",folder,len(frames),sum(p.stat().st_size for p in dest.iterdir()),flush=True)
with tempfile.TemporaryDirectory() as t:
    tmp=Path(t)
    runs=sorted(x for x in links(BASE) if re.fullmatch(r"\d{10}/",x))
    for candidate in reversed(runs[-3:]):
        try:run,geo,d,rawbytes=acquire(BASE+candidate,tmp);break
        except Exception as e:print("Rejected",candidate,repr(e),flush=True)
    else:raise RuntimeError("No complete ICON run")
    out=Path("data")
    def rh(h):
        t=d["temperature"][h]-273.15;td=d["dewpoint"][h]-273.15
        return np.clip(100*np.exp(17.625*td/(243.04+td)-17.625*t/(243.04+t)),0,100)
    write_bundle(out,"icon",run,geo,["temperature","humidity","u","v"],[10,10,100,100],((h,[d["temperature"][h]-273.15,rh(h),d["u"][h],d["v"][h]],None) for h in range(73)))
    write_bundle(out,"icon-atmosphere",run,geo,["pressure","snow_ground","snow_depth"],[10,1,100],((h,[d["pressure"][h]/100,d["snow_ground"][h],d["snow_depth"][h]],None) for h in range(73)))
    write_bundle(out,"icon-cloud",run,geo,["cloud"],[10],((h,[d["cloud"][h]],None) for h in range(73)))
    write_bundle(out,"icon-gust",run,geo,["gust","u","v"],[10,100,100],((h,[d["gust"][h]*3.6,d["u"][h],d["v"][h]],h-1) for h in range(1,73)))
    write_bundle(out,"icon-rain",run,geo,["values","snowfall","graupel"],[10,10,10],((h,[hourly(d,"total",h),hourly(d,"snowc",h)+hourly(d,"snowg",h),hourly(d,"graupel",h)],h-1) for h in range(1,73)))
    print("SOURCE BYTES",rawbytes,"PACKED BYTES",sum(p.stat().st_size for folder in out.glob("icon*") for p in folder.iterdir()),flush=True)
