window.createForecastTimeline=function(map,wind,rain,status,scalar){
 const el=document.createElement('section');el.className='forecast-timeline';
 el.style.cssText='padding:8px 12px;background:white;border-bottom:1px solid #d5e0e0;display:none';
 el.innerHTML='<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><button data-prev aria-label="Indietro">◀</button><button data-play>▶ Play</button><button data-next aria-label="Avanti">▶</button><button data-now>Adesso</button><select data-speed aria-label="Velocità animazione"><option value="2000">0,5×</option><option value="1000" selected>1×</option><option value="500">2×</option><option value="250">4×</option></select><select data-acc aria-label="Periodo di accumulo" style="display:none"><option value="24">24 ore</option><option value="48">48 ore</option><option value="72">72 ore</option></select><strong data-date></strong></div><div data-days style="display:flex;gap:2px;margin-top:8px"></div><input data-range type="range" min="0" max="0" value="0" step="1" aria-label="Orario previsione" style="width:100%;margin:4px 0;accent-color:#176b70"><div data-ticks style="display:flex;justify-content:space-between;font-size:10px"></div>';
 map.getContainer().after(el);
 const q=s=>el.querySelector(s),range=q('[data-range]'),play=q('[data-play]');
 let bundle=null,cache={},index=0,kind=null,timer=null,epoch=0,selectedTime=null,displayGrid=null,gustWind=null,quickHours=null,arome=false,icon=false,renderEpoch=0;
 const geocodeCache=new Map();let geocodeTimer=null,geocodeEpoch=0,geocodeAbort=null,lastGeocode=0;
 function cancelGeocode(){geocodeEpoch++;clearTimeout(geocodeTimer);geocodeAbort?.abort();}
 const pointPopup=new maplibregl.Popup({closeButton:true,closeOnClick:false,maxWidth:'260px'});
 const fmt=(s,opts)=>new Date(s).toLocaleString(window.luccaLocale||'it-IT',{timeZone:'Europe/Rome',...opts});
 function pause(){clearInterval(timer);timer=null;play.textContent='▶ Play';}
 function accumulated(hours){
   const count=hours/3;
   if(index+count>=bundle.frames.length)return null;
   const values=new Float32Array(bundle.nx*bundle.ny),snowTotal=new Float32Array(values.length),rainSeen=new Uint8Array(values.length);
   for(let j=index+1;j<=index+count;j++){
     const f=bundle.frames[j];
     if(!f.values||!f.snowfall||f.values.length!==values.length||f.snowfall.length!==values.length)return null;
     for(let i=0;i<values.length;i++){const total=f.values[i],snow=Math.min(total,Math.max(0,f.snowfall[i]));values[i]+=Math.max(0,total-snow);snowTotal[i]+=snow;if(total>=.1&&snow/total<.8)rainSeen[i]=1;}
   }
   const persistentSnow=Float32Array.from(snowTotal,(v,i)=>!rainSeen[i]&&v>=.1?v:0);
   return {values,snowfall:null,persistentSnow,interval_start:bundle.frames[index].valid,valid:bundle.frames[index+count].valid,accHours:hours,units:'mm/acc'};
 }
 const aromeCache=new Map();
 const aromeRoot='https://raw.githubusercontent.com/dibitontobbit/luccameteo-maps/';
 async function aromeSnapshot(){try{const r=await fetch(aromeRoot+'arome-live/latest.json?slot='+Math.floor(Date.now()/300000));if(!r.ok)throw Error('HTTP '+r.status);const p=await r.json();if(!/^[a-f0-9]{40}$/.test(p.commit)||!Number.isFinite(Date.parse(p.run)))throw Error('Invalid snapshot pointer');return p;}catch(e){console.warn('Live AROME snapshot unavailable; using initial archived dataset',e);return {commit:'main',run:null};}}

 async function iconSnapshot(){const r=await fetch(aromeRoot+'icon-live/latest.json?slot='+Math.floor(Date.now()/300000));if(!r.ok)throw Error('HTTP '+r.status);const p=await r.json();if(!/^[a-f0-9]{40}$/.test(p.commit)||!Number.isFinite(Date.parse(p.run)))throw Error('Invalid ICON snapshot');return p;}
 async function iconManifest(folder){const p=await iconSnapshot();const r=await fetch(aromeRoot+p.commit+'/data/'+folder+'/manifest.json');if(!r.ok)throw Error('HTTP '+r.status);const m=await r.json();if(Date.parse(m.run)!==Date.parse(p.run)||m.encoding!=='gzip-int16-le'||m.frames?.at(-1)?.step!==72||m.frames.length!==(folder==='icon-rain'||folder==='icon-gust'?72:73))throw Error('Invalid ICON manifest');return {...m,snapshot:p.commit,folder};}
 async function aromeFrame(meta,f){
   const folder=meta.folder||(meta.accHours?'arome-accum/'+meta.accHours:meta.fields.includes('graupel')?'arome-rain':meta.fields.includes('gust')?'arome-gust':meta.fields.includes('cloud_low')?'arome-cloud':'arome');const key=meta.snapshot+'/'+folder+'/'+meta.run+'/'+f.file;if(aromeCache.has(key))return aromeCache.get(key);
   const task=(async()=>{const r=await fetch(aromeRoot+meta.snapshot+'/data/'+folder+'/'+f.file+'?run='+encodeURIComponent(meta.run));if(!r.ok)throw Error('HTTP '+r.status);const stream=r.body.pipeThrough(new DecompressionStream('gzip'));const buffer=await new Response(stream).arrayBuffer();const n=meta.nx*meta.ny;if(buffer.byteLength!==n*2*meta.fields.length)throw Error('Invalid binary size');const dv=new DataView(buffer),fields={};meta.fields.forEach((k,j)=>{const a=new Float32Array(n);for(let i=0;i<n;i++){const v=dv.getInt16(2*(j*n+i),true);a[i]=v===meta.missing?NaN:v/meta.scales[j];}fields[k]=a;});return fields;})();aromeCache.set(key,task);while(aromeCache.size>5)aromeCache.delete(aromeCache.keys().next().value);try{return await task;}catch(e){aromeCache.delete(key);throw e;}
 }
 async function render(){
   const token=++renderEpoch,session=epoch;
   const f=bundle.frames[index];if(!f)return;
   if(quickHours===null)selectedTime=Date.parse(f.valid);range.value=index;
   q('[data-date]').textContent=fmt(f.valid,{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' · +'+f.step+'h dal run';
   for(const b of q('[data-days]').children)b.classList.toggle('active',index>=Number(b.dataset.start)&&index<=Number(b.dataset.end));
   displayGrid=null;
   const g={...f,source:bundle.source,license:bundle.license,run:bundle.run,west:bundle.west,north:bundle.north,dx:bundle.dx,dy:bundle.dy,nx:bundle.nx,ny:bundle.ny};
   if(arome||icon){try{Object.assign(g,await aromeFrame(bundle,f));if(token!==renderEpoch||session!==epoch)return;}catch(e){if(token===renderEpoch&&session===epoch){pause();wind.stop();rain.stop();scalar.stop();status.textContent=bundle.source+': errore caricamento scadenza.';}return;}}
   if(kind==='Pioggia accumulata'){wind.stop();const a=arome?{...g,accHours:quickHours,units:'mm/acc'}:accumulated(Number(q('[data-acc]').value));if(a){q('[data-date]').textContent=fmt(a.interval_start,{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' → '+fmt(a.valid,{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});displayGrid={...g,...a};rain.start(displayGrid);}else{rain.stop();status.textContent='Intervallo completo o componente pioggia non disponibile.';}}
   else if(kind==='Vento'){rain.stop();displayGrid=g;wind.start({...g,units:'m/s'});}
   else if(kind==='Raffiche'){rain.stop();if((arome||icon)&&g.gust&&g.u&&g.v){scalar.stop();displayGrid={...g,gustMode:true,nativeGustDirection:arome};wind.start(displayGrid);}else if(!f.gust){wind.stop();scalar.stop();status.textContent='Raffiche: dato non disponibile per questa scadenza.';}else{const w=gustWind?.frames.find(x=>Date.parse(x.valid)===Date.parse(f.valid));const compatible=w&&Date.parse(gustWind.run)===Date.parse(bundle.run)&&['west','north','dx','dy','nx','ny'].every(k=>gustWind[k]===bundle[k])&&w.u?.length===g.nx*g.ny&&w.v?.length===g.nx*g.ny;displayGrid=g;if(compatible){scalar.stop();displayGrid={...g,u:w.u,v:w.v,gustMode:true};wind.start(displayGrid);}else{wind.stop();scalar.start(kind,g);}}}
   else if(['Temperature','Nuvolosità','Pressione','Umidità','Neve al suolo'].includes(kind)){wind.stop();rain.stop();if((kind==='Raffiche'&&!f.gust)){scalar.stop();status.textContent=kind+': dato non disponibile per questa scadenza.';}else{displayGrid=g;scalar.start(kind,g);}}
   else{wind.stop();if(g.values){displayGrid={...g,units:(arome||icon)?'mm/1h':'mm/3h'};rain.start(displayGrid);}else{rain.stop();status.textContent='Precipitazioni: nessun accumulo di 3 ore al passo iniziale.';}}
 }
 function current(){const now=Date.now();let i=0;for(let j=0;j<bundle.frames.length;j++)if(Date.parse(bundle.frames[j].valid)<=now)i=j;return i;}
 function upcomingIndex(){const now=Date.now();return bundle.frames.findIndex(f=>Date.parse(f.valid)>=now);}
 function lastIndex(){if(arome&&kind==='Pioggia accumulata')return bundle.frames.length-1;if(kind==='Raffiche'&&!arome&&!icon)return Math.max(0,bundle.frames.findLastIndex(f=>f.gust));return bundle.frames.length-1-(kind==='Pioggia accumulata'?Number(q('[data-acc]').value)/3:0);}
 function choose(i){cancelGeocode();pointPopup.remove();index=Math.max(0,Math.min(lastIndex(),i));return render();}
 function setup(){
   range.max=lastIndex();
   const days=q('[data-days]');days.replaceChildren();let groups=[];
   bundle.frames.slice(0,lastIndex()+1).forEach((f,i)=>{const key=fmt(f.valid,{year:'numeric',month:'numeric',day:'numeric'});if(!groups.length||groups.at(-1).key!==key)groups.push({key,start:i,end:i});else groups.at(-1).end=i;});
   for(const g of groups){const b=document.createElement('button');b.style.cssText='flex:'+ (g.end-g.start+1)+';padding:3px 1px;font-size:11px;min-width:0';b.textContent=fmt(bundle.frames[g.start].valid,{weekday:'short',day:'numeric'});b.dataset.start=g.start;b.dataset.end=g.end;b.onclick=()=>{pause();choose(g.start);};days.append(b);}
   const ticks=q('[data-ticks]');ticks.replaceChildren();bundle.frames.slice(0,lastIndex()+1).forEach((f,i)=>{const t=document.createElement('span');t.style.cssText='flex:1;text-align:center;border-left:1px solid #aebbbc;min-width:0;overflow:hidden';t.textContent=i%2===0?fmt(f.valid,{hour:'2-digit',hourCycle:'h23'}):'·';t.title=fmt(f.valid,{dateStyle:'short',timeStyle:'short'});ticks.append(t);});
 }
 function toggle(){if(quickHours!==null)return;if(timer){pause();return;}if(!bundle)return;if(index===lastIndex())choose(current());play.textContent='Ⅱ Pausa';let busy=false;timer=setInterval(async()=>{if(busy)return;if(index>=lastIndex()){pause();return;}busy=true;try{await choose(index+1);}finally{busy=false;}},Number(q('[data-speed]').value));}
 q('[data-acc]').onchange=()=>{pause();setup();choose(index);};
 play.onclick=toggle;q('[data-speed]').onchange=()=>{if(timer){pause();toggle();}};range.oninput=()=>{pause();choose(Number(range.value));};q('[data-prev]').onclick=()=>{pause();choose(index-1);};q('[data-next]').onclick=()=>{pause();choose(index+1);};q('[data-now]').onclick=()=>{pause();choose(current());};
 function stop(){renderEpoch++;arome=false;icon=false;cancelGeocode();quickHours=null;displayGrid=null;pointPopup.remove();epoch++;pause();kind=null;el.style.display='none';map.resize();}
 async function start(k,upcomingHours=null,model='ECMWF IFS'){
   stop();kind=k;quickHours=upcomingHours;arome=model==='AROME HD';icon=model==='ICON-2I';const token=epoch;
   try{
     if(icon){status.textContent='Caricamento ICON-2I…';const folder=k==='Pioggia accumulata'||k==='Precipitazioni'?'icon-rain':k==='Raffiche'?'icon-gust':k==='Nuvolosità'?'icon-cloud':['Pressione','Neve al suolo'].includes(k)?'icon-atmosphere':'icon';const m=await iconManifest(folder);if(token!==epoch)return;bundle=m;if(k==='Pioggia accumulata'){const available=m.frames.filter(f=>Date.parse(f.interval_start)>=Date.now());const frames=upcomingHours===72?available:available.slice(0,upcomingHours);if(!frames.length||(upcomingHours!==72&&frames.length!==upcomingHours)){status.textContent='ICON-2I: intervallo futuro completo non disponibile.';return;}const n=m.nx*m.ny,values=new Float32Array(n),snowSum=new Float32Array(n),persistentSnow=new Float32Array(n),mixed=new Uint8Array(n);let previous=Date.parse(frames[0].interval_start);for(const f of frames){if(Date.parse(f.interval_start)!==previous||Date.parse(f.valid)-previous!==3600000)throw Error('Incomplete intervals');previous=Date.parse(f.valid);const fields=await aromeFrame(m,f);if(token!==epoch)return;for(let j=0;j<n;j++){const t=fields.values[j],sn=fields.snowfall[j],gr=fields.graupel[j];if(![t,sn,gr].every(Number.isFinite)){values[j]=NaN;snowSum[j]=NaN;continue;}values[j]+=Math.max(0,t-sn-gr);snowSum[j]+=sn;if(t>=.1&&sn<.8*t)mixed[j]=1;}}for(let j=0;j<n;j++)persistentSnow[j]=Number.isFinite(snowSum[j])?(mixed[j]?0:snowSum[j]):NaN;displayGrid={...m,values,persistentSnow,accHours:frames.length,units:'mm/acc',interval_start:frames[0].interval_start,valid:frames.at(-1).valid};rain.start(displayGrid);return;}el.style.display='block';q('[data-acc]').style.display='none';map.resize();setup();await choose(selectedTime===null?current():m.frames.reduce((best,f,i)=>Math.abs(Date.parse(f.valid)-selectedTime)<Math.abs(Date.parse(m.frames[best].valid)-selectedTime)?i:best,0));return;}
     if(arome){if(k==='Pioggia accumulata'&&![24,48,72].includes(upcomingHours)){status.textContent='AROME HD: 72 ore non disponibili (orizzonte massimo 51 ore).';return;}status.textContent='Caricamento AROME HD…';const isMax=k==='Pioggia accumulata'&&upcomingHours===72;const folder=isMax?'arome-rain':k==='Pioggia accumulata'?'arome-accum/'+upcomingHours:k==='Precipitazioni'?'arome-rain':k==='Raffiche'?'arome-gust':k==='Nuvolosità'?'arome-cloud':'arome';const snapshot=await aromeSnapshot();const r=await fetch(aromeRoot+snapshot.commit+'/data/'+folder+'/manifest.json?slot='+Math.floor(Date.now()/300000));if(!r.ok)throw Error('HTTP '+r.status);const m=await r.json();if(snapshot.run&&Date.parse(m.run)!==Date.parse(snapshot.run))throw Error('Snapshot run mismatch');m.snapshot=snapshot.commit;if(k==='Nuvolosità'&&(m.frames?.length!==51||!['cloud','cloud_low','cloud_mid','cloud_high'].every(x=>m.fields?.includes(x))||m.cloud_method!=='random_overlap_estimate'))throw Error('Invalid AROME cloud manifest');if(!m.frames?.length||m.encoding!=='gzip-int16-le'||(k==='Precipitazioni'&&(m.frames.length!==51||!m.fields.includes('graupel')))||(k==='Raffiche'&&(m.frames.length!==51||!['gust','u','v'].every(x=>m.fields.includes(x)))))throw Error('Invalid AROME manifest');if(token!==epoch)return;bundle=m;if(isMax){el.style.display='none';map.resize();const frames=m.frames.filter(f=>Date.parse(f.interval_start)>=Date.now());if(!frames.length){status.textContent='AROME HD: nessun intervallo futuro completo disponibile.';return;}if(!['values','snowfall','graupel'].every(x=>m.fields.includes(x)))throw Error('Missing precipitation components');const n=m.nx*m.ny,values=new Float32Array(n),snowSum=new Float32Array(n),persistentSnow=new Float32Array(n),mixed=new Uint8Array(n);let previous=Date.parse(frames[0].interval_start);for(let i=0;i<frames.length;i++){const f=frames[i];if(Date.parse(f.interval_start)!==previous||Date.parse(f.valid)-previous!==3600000)throw Error('Incomplete hourly intervals');previous=Date.parse(f.valid);const fields=await aromeFrame(m,f);if(token!==epoch)return;for(let j=0;j<n;j++){const t=fields.values[j],sn=fields.snowfall[j],gr=fields.graupel[j];if(![t,sn,gr].every(Number.isFinite)){values[j]=NaN;snowSum[j]=NaN;continue;}values[j]+=Math.max(0,t-sn-gr);snowSum[j]+=sn;if(t>=.1&&sn<.8*t)mixed[j]=1;}status.textContent='AROME HD · accumulo '+frames.length+' h · caricamento '+(i+1)+'/'+frames.length;}for(let j=0;j<n;j++)persistentSnow[j]=Number.isFinite(snowSum[j])?(mixed[j]?0:snowSum[j]):NaN;displayGrid={...m,values,persistentSnow,accHours:frames.length,units:'mm/acc',interval_start:frames[0].interval_start,valid:frames.at(-1).valid};rain.start(displayGrid);return;}if(k==='Pioggia accumulata'){if(m.accHours!==upcomingHours||!m.fields.includes('persistentSnow'))throw Error('Invalid accumulation manifest');el.style.display='none';map.resize();const next=m.frames.findIndex(f=>Date.parse(f.interval_start)>=Date.now());if(next<0){status.textContent='AROME HD: previsione completa delle prossime '+upcomingHours+' ore non disponibile dal run corrente.';return;}await choose(next);return;}el.style.display='block';q('[data-acc]').style.display='none';map.resize();setup();await choose(selectedTime===null?current():m.frames.reduce((best,f,i)=>Math.abs(Date.parse(f.valid)-selectedTime)<Math.abs(Date.parse(m.frames[best].valid)-selectedTime)?i:best,0));return;}
     const er=await fetch(aromeRoot+'ecmwf-live/latest.json?slot='+Math.floor(Date.now()/300000));if(!er.ok)throw Error('ECMWF pointer HTTP '+er.status);const ep=await er.json();if(!/^[a-f0-9]{40}$/.test(ep.commit))throw Error('Invalid ECMWF pointer');if(token!==epoch)return;const eroot=aromeRoot+ep.commit+'/data/';const file=k==='Raffiche'?'gust':['Pressione','Umidità','Neve al suolo'].includes(k)?'atmosphere':(k==='Temperature'||k==='Nuvolosità')?'thermal':'forecast';const slot=Math.floor(Date.now()/300000);const key=ep.commit+file+slot;
     if(!cache[key]){cache[key]=fetch(eroot+file+'.json?slot='+slot).then(async r=>{if(!r.ok)throw Error('HTTP '+r.status);const g=await r.json();if(g.frames.length!==41||g.frames.at(-1).step!==120)throw Error('Incomplete forecast');return g;}).catch(e=>{delete cache[key];throw e;});}const loaded=await cache[key];
     if(token!==epoch)return;bundle=loaded;
     gustWind=null;if(k==='Raffiche'){try{const wk=ep.commit+'forecast'+slot;if(!cache[wk]){const r=await fetch(eroot+'forecast.json?slot='+slot);if(!r.ok)throw Error('HTTP '+r.status);cache[wk]=await r.json();}if(token!==epoch)return;gustWind=await cache[wk];if(token!==epoch)return;}catch(e){if(token!==epoch)return;console.warn('Wind direction unavailable for gusts',e);}}
     el.style.display=upcomingHours!==null?'none':'block';q('[data-acc]').style.display=k==='Pioggia accumulata'?'inline-block':'none';if(upcomingHours!==null)q('[data-acc]').value=String(upcomingHours);map.resize();setup();
     index=selectedTime===null?current():bundle.frames.reduce((best,f,i)=>Math.abs(Date.parse(f.valid)-selectedTime)<Math.abs(Date.parse(bundle.frames[best].valid)-selectedTime)?i:best,0);
     if(upcomingHours!==null){const next=upcomingIndex();if(next<0||next>lastIndex()){rain.stop();status.textContent='Previsione delle prossime '+upcomingHours+' ore non disponibile integralmente dal run corrente.';return;}choose(next);}else choose(index);
   }catch(e){if(token!==epoch)return;console.warn(e);if(arome||icon){status.textContent='Dati '+model+' non disponibili.';}else if(k==='Vento')wind.start();else if(k==='Precipitazioni')rain.start();else status.textContent='Dati '+k+' non ancora disponibili.';}
 }
 function pointValue(g,field,lon,lat){
   const f=g[field],x=(lon-g.west)/g.dx,y=(g.north-lat)/g.dy;
   if(!f||x<0||y<0||x>=g.nx-1||y>=g.ny-1)return null;
   const i=Math.floor(x),j=Math.floor(y),a=x-i,b=y-j,k=j*g.nx+i;
   const value=(f[k]*(1-a)+f[k+1]*a)*(1-b)+(f[k+g.nx]*(1-a)+f[k+g.nx+1]*a)*b;return Number.isFinite(value)?value:null;
 }
 map.on('click',e=>{
   const g=displayGrid;if(!g||!kind)return;
   pause();
   const lon=e.lngLat.lng,lat=e.lngLat.lat,at=field=>pointValue(g,field,lon,lat);
   const fields={'Temperature':['temperature','°C'],'Nuvolosità':['cloud','%'],'Pressione':['pressure','hPa'],'Umidità':['humidity','%'],'Raffiche':['gust','km/h'],'Neve al suolo':['snow_ground','mm eq. acqua'],'Precipitazioni':['values',g.units==='mm/1h'?'mm / 1 h':'mm / 3 h'],'Pioggia accumulata':['values','mm / '+(g.accHours||24)+' h']};
   let value,unit,detail='';
   if(kind==='Vento'){const u=at('u'),v=at('v');if(u===null||v===null)return;value=Math.hypot(u,v)*3.6;unit='km/h';const deg=(Math.atan2(-u,-v)*180/Math.PI+360)%360;detail='Direzione di provenienza: '+(window.luccaLanguage==='en'?['N','NE','E','SE','S','SW','W','NW']:['N','NE','E','SE','S','SO','O','NO'])[Math.round(deg/45)%8]+' ('+Math.round(deg)+'°)';}
   else{const [key,label]=fields[kind]||[];value=at(key);unit=label;if(kind==='Raffiche'&&g.gustMode){const u=at('u'),v=at('v');if(u!==null&&v!==null&&Math.hypot(u,v)>=.15){const deg=(Math.atan2(-u,-v)*180/Math.PI+360)%360;detail=(g.nativeGustDirection?'Direzione stimata dalle componenti massime AROME: ':'Direzione stimata dal vento: ')+(window.luccaLanguage==='en'?['N','NE','E','SE','S','SW','W','NW']:['N','NE','E','SE','S','SO','O','NO'])[Math.round(deg/45)%8];}}if(kind==='Neve al suolo'&&icon){const depth=at('snow_depth');if(depth!==null)detail='Altezza manto: '+(depth*100).toFixed(0)+' cm';}if(kind==='Nuvolosità'&&arome){const parts=[['Basse','cloud_low'],['Medie','cloud_mid'],['Alte','cloud_high']].map(([label,key])=>{const v=at(key);return label+': '+(v===null?'n.d.':Math.round(v)+'%');});detail='Totale stimato · '+parts.join(' · ');}if(kind==='Precipitazioni'&&value>=.1&&at('snowfall')!==null){const fraction=at('snowfall')/value;const gr=at('graupel');if(gr!==null){const snow=at('snowfall'),liquid=Math.max(0,value-snow-gr);detail='Pioggia: '+liquid.toFixed(1)+' mm · Neve: '+snow.toFixed(1)+' mm eq. acqua · Graupel: '+gr.toFixed(1)+' mm eq. acqua';}else{detail=fraction>=.8?'Neve prevalente':fraction>=.2?'Pioggia e neve miste':'Pioggia prevalente';}}}
   if(value===null||!Number.isFinite(value))return;
   cancelGeocode();
   const token=geocodeEpoch;
   const isWater=map.queryRenderedFeatures(e.point).some(f=>f.sourceLayer==='water'&&f.layer?.type==='fill');
   const distance=xy=>Math.hypot((xy[0]-lon)*Math.cos(lat*Math.PI/180),xy[1]-lat)*111.2;
   const nearby=map.queryRenderedFeatures([[e.point.x-100,e.point.y-100],[e.point.x+100,e.point.y+100]]).filter(f=>f.geometry?.type==='Point'&&f.layer?.type==='symbol'&&(f.properties?.['name:it']||f.properties?.name));
   const candidates=nearby.filter(f=>isWater?['water_name','waterway'].includes(f.sourceLayer):f.sourceLayer==='place'&&['city','town','village','hamlet','suburb','neighbourhood'].includes(f.properties.class)&&distance(f.geometry.coordinates)<=5).sort((a,b)=>distance(a.geometry.coordinates)-distance(b.geometry.coordinates));
   const p=candidates[0]?.properties;
   const fallback=p?(p['name:it']||p.name):isWater?'Punto sull’acqua':lat.toFixed(3)+'° N · '+lon.toFixed(3)+'° E';
   const title=fallback;
   const node=document.createElement('div');node.style.cssText='color:#18323a;font:13px system-ui;line-height:1.5';
   const add=(tag,t)=>{const el=document.createElement(tag);el.textContent=t;node.appendChild(el);return el;};
   const heading=add('strong',title);add('div',lat.toFixed(3)+'° N · '+lon.toFixed(3)+'° E');const big=add('div',value.toLocaleString(window.luccaLocale||'it-IT',{maximumFractionDigits:1})+' '+unit);big.style.cssText='font-size:23px;font-weight:bold';add('div',kind);if(detail)add('div',detail);
   add('div',(g.interval_start&&(kind==='Precipitazioni'||kind==='Pioggia accumulata')?fmt(g.interval_start,{dateStyle:'short',timeStyle:'short'})+' → ':'')+fmt(g.valid,{dateStyle:'short',timeStyle:'short'}));
   add('small','Stima '+(g.source||'ECMWF')+' interpolata, non misurazione locale.');
   pointPopup.setLngLat(e.lngLat).setDOMContent(node).addTo(map);
   if(isWater)return;
   const cacheKey=lat.toFixed(3)+','+lon.toFixed(3);
   function applyName(name){if(token===geocodeEpoch&&pointPopup.isOpen())heading.textContent=name||fallback;}
   if(geocodeCache.has(cacheKey)){applyName(geocodeCache.get(cacheKey));return;}
   geocodeTimer=setTimeout(async()=>{
     if(token!==geocodeEpoch||!pointPopup.isOpen())return;
     geocodeAbort=new AbortController();lastGeocode=Date.now();
     const controller=geocodeAbort;const timeout=setTimeout(()=>controller.abort(),6000);
     try{
       const params=new URLSearchParams({lat:String(lat),lon:String(lon),limit:'1'});
       const r=await fetch('https://photon.komoot.io/reverse?'+params,{signal:controller.signal});
       if(!r.ok)throw Error('HTTP '+r.status);
       const result=(await r.json()).features?.[0],p=result?.properties||{},xy=result?.geometry?.coordinates;
       let name=null;
       if(xy&&Math.hypot((xy[0]-lon)*Math.cos(lat*Math.PI/180),xy[1]-lat)*111.2<=10){
         const city=p.city||p.town||p.village||p.municipality||p.hamlet||(['city','town','village','municipality','hamlet'].includes(p.type)?p.name:null);
         const parts=[city,p.state,p.country].filter(Boolean);name=city?[...new Set(parts)].join(' · '):null;
       }
       if(name){if(geocodeCache.size>=500)geocodeCache.delete(geocodeCache.keys().next().value);geocodeCache.set(cacheKey,name);}
       applyName(name);
     }catch(e){console.warn('Photon reverse lookup failed',e);applyName(null);}finally{clearTimeout(timeout);}
   },Math.max(150,1100-(Date.now()-lastGeocode)));
 });
 async function remainingHours(model='AROME HD'){if(model==='ICON-2I'){const m=await iconManifest('icon-rain');return m.frames.filter(f=>Date.parse(f.interval_start)>=Date.now()).length;}const p=await aromeSnapshot();const r=await fetch(aromeRoot+p.commit+'/data/arome-rain/manifest.json?slot='+Math.floor(Date.now()/300000));if(!r.ok)throw Error('HTTP '+r.status);const m=await r.json();if(p.run&&Date.parse(p.run)!==Date.parse(m.run))throw Error('Snapshot run mismatch');const now=Date.now();const frames=m.frames.filter(f=>Date.parse(f.interval_start)>=now);let end=frames.length?Date.parse(frames[0].interval_start):0;for(const f of frames){if(Date.parse(f.interval_start)!==end||Date.parse(f.valid)-end!==3600000)throw Error('Incomplete hours');end=Date.parse(f.valid);}return frames.length;}
 return {start,stop,remainingHours,resetTime(){selectedTime=null;}};
};