"""Try the public download gateway, then the documented object-storage origin."""
from contextlib import contextmanager
import requests
PRIMARY="https://files.data.gouv.fr/meteofrance-pnt/pnt"
ORIGIN="https://meteofrance-pnt.s3.rbx.io.cloud.ovh.net/pnt"
@contextmanager
def open_grib(session,url,**kwargs):
    urls=[url,url.replace(PRIMARY,ORIGIN,1)]
    last=None
    for target in dict.fromkeys(urls):
        try:
            response=session.get(target,**kwargs)
        except requests.RequestException as exc:
            last=exc
            print("AROME transport error",target,type(exc).__name__,flush=True)
            continue
        print("AROME HTTP",response.status_code,target,flush=True)
        if response.ok:
            with response:yield response
            return
        if target==urls[-1]:
            with response:yield response
            return
        response.close()
    raise last or RuntimeError("No accessible AROME transport")
