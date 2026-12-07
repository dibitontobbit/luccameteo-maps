"""Public WW3 mesh, interpolated only inside native wet triangles."""
import requests,re,tempfile,json,gzip
import numpy as np
import netCDF4 as nc
import matplotlib.tri as tri
from pathlib import Path
from datetime import datetime,timezone
out=Path("marine-vectors");out.mkdir(exist_ok=True)
root="https://meteohub.agenziaitaliameteo.it/nwp/ww3/"
session=requests.Session()
def get(url):
    r=session.get(url,timeout=90);r.raise_for_status();return r
runs=sorted(set(re.findall(r'href=["\'](\d{10})/',get(root).text)))
assert runs
run=runs[-1]
with tempfile.TemporaryDirectory() as tmp:
    def download(field):
        p=Path(tmp)/(field+".nc")
        with session.get(f"{root}{run}/{field}/ww3_{run}_surface-0.nc",stream=True,timeout=90) as r:
            r.raise_for_status()
            with p.open("wb") as f:
                for chunk in r.iter_content(1024*1024):f.write(chunk)
        return nc.Dataset(p)
    def array(a):return np.ma.asarray(a,dtype=float).filled(np.nan)
    with download("LATITUDE") as d:lat=array(d["latitude"][:])
    with download("LONGITUDE") as d:lon=array(d["longitude"][:])
    with download("TRI") as d:
        candidates=[v for v in d.variables.values() if v.ndim==2 and 3 in v.shape]
        assert len(candidates)==1
        faces=np.asarray(candidates[0][:],dtype=int)
        if faces.shape[1]!=3:faces=faces.T
        assert faces.min()==1 and faces.max()<=len(lon)
        faces-=1
    mesh=tri.Triangulation(lon,lat,faces)
    dx=dy=.08;west=-7.12;north=45.84
    xs=np.arange(west,36.3,dx);ys=np.arange(north,30.2,-dy)
    X,Y=np.meshgrid(xs,ys)
    finder=mesh.get_trifinder();idx=finder(X,Y);wet=idx>=0
    nodes=faces[idx[wet]]
    ax,bx,cx=lon[nodes].T;ay,by,cy=lat[nodes].T
    px=X[wet];py=Y[wet];den=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy)
    a=((by-cy)*(px-cx)+(cx-bx)*(py-cy))/den;b=((cy-ay)*(px-cx)+(ax-cx)*(py-cy))/den
    weights=np.stack([a,b,1-a-b],axis=1)
    assert np.isfinite(weights).all()
    def pack(v):
        q=np.full(X.shape,-32768,dtype="<i2")
        values=(v[nodes]*weights).sum(axis=1)
        good=np.isfinite(values)&(np.abs(values)<100)
        q[wet]=np.where(good,np.rint(np.nan_to_num(values)*100),-32768).astype("<i2")
        return q
    frames={}
    with download("HS") as h,download("DIR") as d,download("T01") as p:
        times=array(h["time"][:])
        assert np.array_equal(times,array(d["time"][:])) and np.array_equal(times,array(p["time"][:]))
        assert d["dir"].standard_name=="sea_surface_wave_from_direction"
        for i,t in enumerate(times):
            height=array(h["hs"][i]);direction=np.deg2rad(array(d["dir"][i]));period=array(p["t01"][i])
            speed=9.81*period/(4*np.pi)
            speed[~(height>.01)]=np.nan
            u=pack(-np.sin(direction)*speed);v=pack(-np.cos(direction)*speed)
            assert np.any(u!=-32768)
            name=f"wave-{i}.bin.gz"
            with gzip.open(out/name,"wb",compresslevel=5) as f:f.write(u.tobytes());f.write(v.tobytes())
            frames[datetime.fromtimestamp(t,timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")]=name
    manifest={"wave":dict(nx=len(xs),ny=len(ys),west=west,north=north,dx=dx,dy=dy,frames=frames,fields=["wave"],source="ItaliaMeteo WW3",run=run)}
    (out/"manifest.json").write_text(json.dumps(manifest,separators=(",",":")))
    print("Validated WW3",run,len(frames),int(wet.sum()),flush=True)
