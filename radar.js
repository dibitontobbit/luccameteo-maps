window.createRadarOverlay=function(map,status){
 const id='dpc-observation',root='https://raw.githubusercontent.com/dibitontobbit/luccameteo-maps/';
 let epoch=0,legend=null;
 function stop(){epoch++;if(map.getLayer(id))map.removeLayer(id);if(map.getSource(id))map.removeSource(id);legend?.remove();legend=null;}
 async function start(kind){stop();const token=epoch;status.textContent='Caricamento osservazioni Protezione Civile…';
 try{
 const p=await fetch(root+'radar-live/latest.json?hour='+Math.floor(Date.now()/3600000)).then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r.json();});
 if(!/^[a-f0-9]{40}$/.test(p.commit))throw Error('Invalid snapshot');
 const base=root+p.commit+'/data/radar/';
 const m=await fetch(base+'manifest.json').then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r.json();});
 const d=m.products[kind];if(!d)throw Error('Product unavailable');
 if(token!==epoch)return;
 map.addSource(id,{type:'image',url:base+d.file,coordinates:d.coordinates});
 const before=map.getStyle().layers.find(l=>l.id.startsWith('lucca-border-')||l.id==='lucca-coast'||l.type==='symbol')?.id;
 map.addLayer({id,type:'raster',source:id,paint:{'raster-opacity':.85,'raster-fade-duration':0,'raster-resampling':'nearest'}},before);
 legend=document.createElement('div');legend.className='map-legend';legend.style.cssText='position:absolute;bottom:25px;left:8px;max-width:90%;background:rgba(255,255,255,.92);color:#18323a;padding:8px;border-radius:6px;z-index:2;font:12px system-ui;pointer-events:none';
 const title=document.createElement('strong');title.textContent=d.label+' · '+d.unit;legend.append(title);
 const row=document.createElement('div');row.style.cssText='display:flex;flex-wrap:wrap;gap:6px;margin-top:5px';
 d.levels.forEach((v,i)=>{const a=document.createElement('span');a.style.borderTop='5px solid '+d.colors[i];a.textContent=String(v);row.append(a)});legend.append(row);map.getContainer().append(legend);
 if(d.qualityNote){const note=document.createElement('div');note.textContent=d.qualityNote+' · '+d.qualityExcluded+' celle';note.style.cssText='max-width:320px;font-size:10px;margin-top:4px';legend.append(note);}
 const date=new Date(d.time);status.textContent='Radar-DPC · '+d.label+' · rilevazione '+date.toLocaleString(window.luccaLocale||'it-IT',{timeZone:'Europe/Rome'})+' · aggiornamento orario · CC BY-SA 4.0'+(Date.now()-date.getTime()>2*3600000?' · dato non recente':'')+(d.qualityExcluded?' · '+d.qualityExcluded+' celle anomale escluse':'');
 }catch(e){if(token===epoch)status.textContent='Protezione Civile: dati non disponibili o acquisizione non ancora completata.';console.warn(e);}
 }
 return {start,stop};
};