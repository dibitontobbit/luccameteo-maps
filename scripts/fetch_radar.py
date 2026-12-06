"""Hourly national Radar-DPC observations, derived PNGs CC BY-SA 4.0."""
import json,tempfile
from pathlib import Path
from datetime import datetime,timezone
import requests,numpy as np,rasterio
from rasterio.warp import calculate_default_transform,reproject,Resampling,transform_bounds
from PIL import Image
API="https://radar-api.protezionecivile.it"
OUT=Path("data/radar");OUT.mkdir(parents=True,exist_ok=True)
PRODUCTS={
"SRI":("Intensità precipitazioni","mm/h",[.1,.5,1,2,5,10,20,40,80],["#a5e5ff","#55abff","#2474ec","#23b95c","#c5e93b","#ffdc38","#ff8b27","#ea3545","#b02bcc"]),
"VMI":("Riflettività massima","dBZ",[5,15,25,35,45,55,65],["#9bd8f8","#4f9be5","#26b961","#c7e632","#ffd337","#f45c31","#b52ac6"]),
"TEMP":("Temperatura osservata interpolata","°C",[-60,-15,-5,0,5,10,15,20,25,30,35,40],["#472e82","#7156c3","#6094ed","#80d7ee","#a8e7c7","#54b987","#b6d84c","#eddf50","#ffb33a","#ef782c","#dd423b","#9a285f"]),
"CUM24":("Pioggia ultime 24 ore","mm",[.1,1,5,10,20,40,80,120,200],["#a5e5ff","#55abff","#2474ec","#23b95c","#c5e93b","#ffdc38","#ff8b27","#ea3545","#b02bcc"]),
"POH":("Probabilità di grandine","%",[1,10,30,50,70,90],["#8bcbfa","#477cdb","#49ba77","#e5d441","#ed7b31","#bb3488"])}
s=requests.Session();s.headers.update({"Origin":"https://radar.protezionecivile.it","Referer":"https://radar.protezionecivile.it/","User-Agent":"LuccaMeteoMaps hourly public data"})
manifest={"source":"Dipartimento della Protezione Civile - Radar-DPC","license":"CC BY-SA 4.0","products":{}}
with tempfile.TemporaryDirectory() as tmp:
    for kind,(label,unit,levels,colors) in PRODUCTS.items():
        try:
            a=s.get(API+"/findLastProductByType",params={"type":kind},timeout=30);a.raise_for_status()
            stamp=int(a.json()["lastProducts"][0]["time"])
            b=s.post(API+"/downloadProduct",json={"productType":kind,"productDate":stamp},timeout=30);b.raise_for_status()
            url=b.json()["url"]
            path=Path(tmp)/"source.tif"
            with requests.get(url,stream=True,timeout=(15,90)) as response:
                response.raise_for_status();size=0
                with path.open("wb") as target:
                    for chunk in response.iter_content(1024*1024):
                        size+=len(chunk)
                        if size>100*1024*1024:raise ValueError("Too large")
                        target.write(chunk)
            with rasterio.open(path) as src:
                if not src.crs or src.count!=1:raise ValueError("Invalid raster")
                raw=src.read(1,masked=True).astype("float32").filled(np.nan)
                raw=raw*src.scales[0]+src.offsets[0]
                raw[(raw<=-999)|(raw>=9999)]=np.nan
                if kind=="TEMP":raw[(raw<-60)|(raw>60)]=np.nan
                elif kind=="POH":raw[(raw<0)|(raw>100)]=np.nan
                elif kind=="VMI":raw[(raw<-40)|(raw>100)]=np.nan
                else:raw[raw<0]=np.nan
                rejected=0
                if kind=="CUM24":
                    # Conservative gross-error flag, not a meteorological estimate.
                    suspect=np.isfinite(raw)&(raw>2000)
                    rejected=int(suspect.sum());raw[suspect]=np.nan
                    print("QUALITY CUM24 excluded",rejected,"cells > 2000 mm/24h",flush=True)
                if not np.isfinite(raw).any():raise ValueError("No valid pixels")
                print("SOURCE",kind,src.shape,src.crs,src.nodata,src.units,src.scales,src.offsets,float(np.nanmin(raw)),float(np.nanmax(raw)),size,flush=True)
                t,w,h=calculate_default_transform(src.crs,"EPSG:3857",src.width,src.height,*src.bounds)
                dst=np.full((h,w),np.nan,dtype="float32")
                reproject(raw,dst,src_transform=src.transform,src_crs=src.crs,src_nodata=np.nan,dst_transform=t,dst_crs="EPSG:3857",dst_nodata=np.nan,resampling=Resampling.nearest)
                from rasterio.transform import array_bounds
                west,south,east,north=transform_bounds("EPSG:3857","EPSG:4326",*array_bounds(h,w,t))
                rgba=np.zeros((h,w,4),dtype=np.uint8)
                for i,(level,color) in enumerate(zip(levels,colors)):
                    mask=np.isfinite(dst)&(dst>=level)
                    rgba[mask]=[int(color[j:j+2],16) for j in (1,3,5)]+[210]
                name=kind+".png";Image.fromarray(rgba).save(OUT/name,optimize=True)
                manifest["products"][kind]=dict(label=label,unit=unit,levels=levels,colors=colors,file=name,time=datetime.fromtimestamp(stamp/1000,timezone.utc).isoformat(),coordinates=[[west,north],[east,north],[east,south],[west,south]],sourceBytes=size,sourceGrid=[src.width,src.height],qualityExcluded=rejected,qualityNote="Valori oltre 2000 mm/24h esclusi per controllo prudenziale; altri artefatti possibili" if kind=="CUM24" else "")
                print("VALIDATED",kind,(OUT/name).stat().st_size,flush=True)
        except Exception as e:print("FAILED",kind,type(e).__name__,str(e).split("?")[0],flush=True)
if len(manifest["products"])!=len(PRODUCTS):raise RuntimeError("Incomplete radar snapshot; previous publication retained")
manifest["run"]=datetime.now(timezone.utc).isoformat()
(OUT/"manifest.json").write_text(json.dumps(manifest,separators=(",",":")))
