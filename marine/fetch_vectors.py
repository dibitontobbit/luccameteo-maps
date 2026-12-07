import copernicusmarine as cm
import numpy as np, json, gzip
from pathlib import Path
from datetime import datetime,timezone,timedelta
out=Path("marine-vectors");out.mkdir(exist_ok=True)
now=datetime.now(timezone.utc).replace(minute=0,second=0,microsecond=0)
start=now-timedelta(hours=3);end=now+timedelta(days=5)
manifest={}
specs=[("current","cmems_mod_med_phy-cur_anfc_4.2km-2D_PT1H-m",["uo","vo"]),("wave","cmems_mod_med_wav_anfc_4.2km_PT1H-i",["VMDR","VTM02","VHM0","VMDR_WW","VTM01_WW","VHM0_WW","VMDR_SW1","VTM01_SW1","VHM0_SW1","VMDR_SW2","VTM01_SW2","VHM0_SW2"])]
for kind,dataset,variables in specs:
    ds=cm.open_dataset(dataset_id=dataset,variables=variables,minimum_longitude=-6,maximum_longitude=37,minimum_latitude=30,maximum_latitude=46,start_datetime=start.isoformat(),end_datetime=end.isoformat())
    if "depth" in ds.dims:ds=ds.isel(depth=0)
    ds=ds.sortby("longitude").sortby("latitude",ascending=False)
    # retain approximately 8 km resolution, with native land mask
    ds=ds.isel(longitude=slice(None,None,2),latitude=slice(None,None,2))
    x=ds.longitude.values;y=ds.latitude.values
    assert len(x)>100 and len(y)>100
    dx=float(np.median(np.diff(x)));dy=float(np.median(-np.diff(y)))
    assert np.allclose(np.diff(x),dx,atol=1e-4) and np.allclose(-np.diff(y),dy,atol=1e-4)
    frames={}
    for i,t in enumerate(ds.time.values):
        d=ds.isel(time=i).load()
        fields=[]
        if kind=="current":
            fields=[(d.uo,d.vo)]
        else:
            for suf,period in [("","VTM02"),("_WW","VTM01_WW"),("_SW1","VTM01_SW1"),("_SW2","VTM01_SW2")]:
                direction=np.deg2rad(d["VMDR"+suf]);speed=9.81*d[period]/(4*np.pi)
                valid=d["VHM0"+suf]>0.01
                fields.append(((-np.sin(direction)*speed).where(valid),(-np.cos(direction)*speed).where(valid)))
        packed=[]
        for u,v in fields:
            for a in (u,v):
                a=np.asarray(a.transpose("latitude","longitude").values)
                ok=np.isfinite(a)&(np.abs(a)<100)
                b=np.full(a.shape,-32768,dtype="<i2");b[ok]=np.rint(a[ok]*100).astype("<i2")
                packed.append(b)
        assert np.any(packed[0]!=-32768)
        stamp=np.datetime_as_string(t,unit="s")+"Z";name=kind+"-"+str(i)+".bin.gz"
        with gzip.open(out/name,"wb",compresslevel=5) as f:
            for b in packed:f.write(b.tobytes())
        frames[stamp]=name
    assert len(frames)>=48
    manifest[kind]=dict(nx=len(x),ny=len(y),west=float(x[0]),north=float(y[0]),dx=dx,dy=dy,frames=frames,fields=["current"] if kind=="current" else ["wave","windsea","swell1","swell2"])
    print(kind,len(frames),len(x),len(y),flush=True)
(out/"manifest.json").write_text(json.dumps(manifest,separators=(",",":")))
