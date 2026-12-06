import requests,rasterio,tempfile,numpy as np
from pathlib import Path
s=requests.Session()
s.headers.update({"Origin":"https://radar.protezionecivile.it","Referer":"https://radar.protezionecivile.it/"})
api="https://radar-api.protezionecivile.it"
with tempfile.TemporaryDirectory() as t:
 for kind in ("CUM24","SRI","TEMP","VMI","POH"):
  a=s.get(api+"/findLastProductByType",params={"type":kind},timeout=30);a.raise_for_status()
  stamp=a.json()["lastProducts"][0]["time"]
  b=s.post(api+"/downloadProduct",json={"productType":kind,"productDate":stamp},timeout=30);b.raise_for_status()
  c=s.get(b.json()["url"],timeout=60);c.raise_for_status()
  p=Path(t)/"sample.tif";p.write_bytes(c.content)
  with rasterio.open(p) as d:
   v=d.read(1,masked=True); x=v.compressed(); x=x[np.isfinite(x)]
   print("PRODUCT",kind,"tags",d.tags(),"bandtags",d.tags(1),"dtype",d.dtypes,"nodata",d.nodata,"scale",d.scales,"offset",d.offsets,flush=True)
   print("QUANTILES",kind,np.percentile(x,[0,1,25,50,75,90,95,99,99.9,100]).tolist(),flush=True)
   if kind=="CUM24":
    for cutoff in (100,200,500,1000,2000,5000):
     print("EXTREMES",cutoff,int(np.sum(x>cutoff)),flush=True)
    ids=np.argwhere(np.ma.filled(v>500,False))
    for row,col in ids[:10]:
     print("EXTREME CELL",d.xy(int(row),int(col)),float(v[row,col]),flush=True)
