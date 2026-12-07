// Persistent scalar layer, shared by temperature and cloud cover.
window.createScalarOverlay=function(map,status){
 const id='lucca-scalar-field',canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
 let active=false,grid=null,kind=null,epoch=0;
 const configs={
 'Pressione':{key:'pressure',unit:'hPa',name:'Pressione al livello del mare',levels:[960,980,990,1000,1010,1020,1030,1040,1060],colors:['#7026aa','#454ac4','#3987c8','#49b8bd','#75c57b','#e2d457','#ed9c42','#df5350','#a52e70'],opacity:.45},
 'Umidità':{key:'humidity',unit:'%',name:'Umidità relativa a 2 m',levels:[0,20,40,60,80,100],colors:['#c37837','#d9ad54','#c5ce71','#65bd9b','#358fc9','#6456c6'],opacity:.55},
 'Raffiche':{key:'gust',unit:'km/h',name:'Raffica massima nell’intervallo del modello',levels:[0,20,40,60,80,100,130],colors:['#2869a3','#23a994','#9dc94b','#f4bd38','#f06436','#d54075','#a32fbd'],opacity:.50},
 'Neve al suolo':{key:'snow_ground',unit:'mm eq. acqua',name:'Neve al suolo (equivalente in acqua)',levels:[1,10,25,50,100,200,500],colors:['#a7dfff','#6db6f5','#777de8','#ab71e6','#de77dd','#f0b5eb','#ffffff'],opacity:.82},
 'Temperature':{key:'temperature',unit:'°C',name:'Temperatura a 2 m',levels:[-30,-20,-10,0,10,20,30,40,50],colors:['#6428a4','#3648c3','#399be9','#63d7d4','#83cb59','#e7d34e','#f39a35','#dc4435','#a52368'],opacity:.55},
 'Nuvolosità':{key:'cloud',unit:'%',name:'Copertura nuvolosa totale',levels:[0,20,40,60,80,100],colors:['#65788c','#8294a5','#a1b0bd','#c3cdd5','#e2e8ec','#ffffff'],opacity:.83}
 };
 const legend=document.createElement('div');legend.className='map-legend';Object.assign(legend.style,{position:'absolute',bottom:'35px',left:'12px',zIndex:'3',background:'#152333ed',color:'white',padding:'8px',borderRadius:'8px',fontSize:'12px',display:'none',pointerEvents:'none',maxWidth:'95%'});map.getContainer().appendChild(legend);
 function sample(lon,lat){
   const g=grid,x=(lon-g.west)/g.dx,y=(g.north-lat)/g.dy;
   if(x<0||y<0||x>=g.nx-1||y>=g.ny-1)return null;
   const i=Math.floor(x),j=Math.floor(y),a=x-i,b=y-j,k=j*g.nx+i,f=g[configs[kind].key];
   const value=(f[k]*(1-a)+f[k+1]*a)*(1-b)+(f[k+g.nx]*(1-a)+f[k+g.nx+1]*a)*b;return Number.isFinite(value)?value:null;
 }
 function thermalScale(xs,ys,cfg){
   let lo=Infinity,hi=-Infinity;
   for(const y of ys)for(const x of xs){const v=sample(x,y);if(v!==null&&Number.isFinite(v)){lo=Math.min(lo,v);hi=Math.max(hi,v);}}
   if(!Number.isFinite(lo))return cfg;
   const step=[0.5,1,2,2.5,5,10,15,20].find(d=>Math.ceil(hi/d)-Math.floor(lo/d)<=8)||25;
   let first=Math.floor(lo/step)*step,last=Math.ceil(hi/step)*step;
   if(last===first){first-=step;last+=step;}
   const levels=Array.from({length:Math.round((last-first)/step)+1},(_,i)=>Number((first+i*step).toFixed(1)));
   // Stretch the palette locally; legend explicitly indicates the changing scale.
   const anchors=cfg.colors.map(c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)));
   const colors=levels.map((_,i)=>{const z=i/(levels.length-1)*(anchors.length-1),a=Math.floor(z),b=Math.min(a+1,anchors.length-1);return '#'+anchors[a].map((v,j)=>Math.round(v+(anchors[b][j]-v)*(z-a)).toString(16).padStart(2,'0')).join('');});
   return {...cfg,levels,colors,step,lo,hi};
 }
 function updateLegend(cfg){
   legend.innerHTML='<strong>'+(kind==='Nuvolosità'&&grid?.source==='Météo-France AROME HD'?'Copertura totale stimata (sovrapposizione casuale)':cfg.name)+' · '+cfg.unit+(kind==='Temperature'?' · scala locale dinamica':'')+'</strong><div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:5px">'+cfg.levels.map((v,i)=>'<span style="border-top:5px solid '+cfg.colors[i]+';padding-top:2px">'+v.toLocaleString(window.luccaLocale||'it-IT')+'</span>').join('')+'</div>'+(cfg.step?'<div style="margin-top:4px">Area visibile: '+cfg.lo.toFixed(1)+' – '+cfg.hi.toFixed(1)+' °C · passo '+cfg.step+' °C</div>':'');
   legend.style.display='block';
 }
 const contourId='lucca-isobars',centerId='lucca-pressure-centers',ringId='lucca-isobar-ring-labels';
 const pressureColor=['interpolate',['linear'],['get','p'],980,'#55aaff',1000,'#83c8ff',1012,'#ffffff',1024,'#ff9b91',1040,'#ff5555'];
 function contours(){
   if(kind!=='Pressione')return;
   const g=grid, a=g.pressure, features=[];
   let lo=Infinity,hi=-Infinity;for(const v of a){lo=Math.min(lo,v);hi=Math.max(hi,v);}
   for(let p=Math.ceil(lo/4)*4;p<=hi;p+=4){
     for(let j=0;j<g.ny-1;j++)for(let i=0;i<g.nx-1;i++){
       const k=j*g.nx+i,vs=[a[k],a[k+1],a[k+g.nx+1],a[k+g.nx]],xy=[[i,j],[i+1,j],[i+1,j+1],[i,j+1]],hits=[];
       for(let e=0;e<4;e++){const n=(e+1)%4;if((vs[e]<p)===(vs[n]<p))continue;const t=(p-vs[e])/(vs[n]-vs[e]);hits.push([g.west+(xy[e][0]+t*(xy[n][0]-xy[e][0]))*g.dx,g.north-(xy[e][1]+t*(xy[n][1]-xy[e][1]))*g.dy]);}
       if(hits.length===4&&(vs.reduce((s,v)=>s+v,0)/4<p)===(vs[0]<p)){const h=hits.pop();hits.unshift(h);}
       for(let z=0;z+1<hits.length;z+=2)features.push({type:'Feature',properties:{p},geometry:{type:'LineString',coordinates:[hits[z],hits[z+1]]}});
     }
   }
   // Join neighboring segments so labels can follow the contour.
   const byLevel=new Map();for(const f of features){const p=f.properties.p;if(!byLevel.has(p))byLevel.set(p,[]);byLevel.get(p).push(f.geometry.coordinates);}
   const joined=[];for(const [p,segs] of byLevel){
     const key=q=>q.map(v=>v.toFixed(7)).join(','),ends=new Map();
     segs.forEach((s,i)=>s.forEach(q=>{const k=key(q);if(!ends.has(k))ends.set(k,[]);ends.get(k).push(i);}));
     const used=new Set();for(let i=0;i<segs.length;i++){if(used.has(i))continue;used.add(i);const line=segs[i].slice();
       for(const front of [false,true])while(true){const q=front?line[0]:line.at(-1),n=(ends.get(key(q))||[]).find(k=>!used.has(k));if(n===undefined)break;used.add(n);const seg=segs[n],other=key(seg[0])===key(q)?seg[1]:seg[0];if(front)line.unshift(other);else line.push(other);}
       joined.push({type:'Feature',properties:{p},geometry:{type:'LineString',coordinates:line}});
     }
   }
   const ringLabels=[];
   for(const feature of joined){
     const line=feature.geometry.coordinates;
     if(line.length<9||Math.hypot(line[0][0]-line.at(-1)[0],line[0][1]-line.at(-1)[1])>1e-6)continue;
     const pts=line.slice(0,-1);
     const cx=pts.reduce((s,q)=>s+q[0],0)/pts.length,cy=pts.reduce((s,q)=>s+q[1],0)/pts.length;
     const cos=Math.cos(cy*Math.PI/180);
     for(const angle of [0,Math.PI/2,Math.PI,3*Math.PI/2]){
       let best=null,score=-Infinity;
       for(const q of pts){const dx=(q[0]-cx)*cos,dy=q[1]-cy;const n=Math.hypot(dx,dy);if(!n)continue;const v=(dx*Math.cos(angle)+dy*Math.sin(angle))/n;if(v>score){score=v;best=q;}}
       if(best&&!ringLabels.some(f=>f.properties.p===feature.properties.p&&Math.hypot(f.geometry.coordinates[0]-best[0],f.geometry.coordinates[1]-best[1])<.1))ringLabels.push({type:'Feature',properties:{p:feature.properties.p},geometry:{type:'Point',coordinates:best}});
     }
     feature.properties.closed=true;
   }
   const data={type:'FeatureCollection',features:joined};
   if(map.getSource(contourId))map.getSource(contourId).setData(data);
   else{map.addSource(contourId,{type:'geojson',data});const before=map.getStyle().layers.find(l=>l.type==='symbol')?.id;
     map.addLayer({id:contourId,type:'line',source:contourId,paint:{'line-color':'#ffffff','line-opacity':1,'line-width':1.45}},before);
     map.addLayer({id:contourId+'-labels',type:'symbol',source:contourId,filter:['!=',['get','closed'],true],layout:{'symbol-placement':'line','symbol-spacing':105,'text-field':['concat',['to-string',['get','p']],' hPa'],'text-size':13,'text-padding':6,'text-allow-overlap':false,'text-ignore-placement':false,'text-font':(map.getStyle().layers.find(l=>l.type==='symbol'&&Array.isArray(l.layout?.['text-font'])&&l.layout['text-font'].every(x=>typeof x==='string'))?.layout['text-font']||['Noto Sans Regular'])},paint:{'text-color':pressureColor,'text-halo-color':'#111820','text-halo-width':2}});
   }
   const rings={type:'FeatureCollection',features:ringLabels};
   if(map.getSource(ringId))map.getSource(ringId).setData(rings);
   else{
     map.addSource(ringId,{type:'geojson',data:rings});
     const font=map.getStyle().layers.find(l=>l.type==='symbol'&&Array.isArray(l.layout?.['text-font'])&&l.layout['text-font'].every(x=>typeof x==='string'))?.layout['text-font']||['Noto Sans Regular'];
     map.addLayer({id:ringId,type:'symbol',source:ringId,layout:{'text-field':['to-string',['get','p']],'text-font':font,'text-size':13,'text-padding':6,'text-allow-overlap':false,'text-ignore-placement':false},paint:{'text-color':pressureColor,'text-halo-color':'#111820','text-halo-width':2}});
   }
   for(const id of [contourId,contourId+'-labels',ringId])map.setLayoutProperty(id,'visibility','visible');
   // Detect separated pressure extrema, not arbitrary red/blue areas.
   const candidates=[],radius=4;
   for(let j=radius;j<g.ny-radius;j++)for(let i=radius;i<g.nx-radius;i++){
     const v=a[j*g.nx+i];let high=true,low=true,min=v,max=v;
     for(let dy=-radius;dy<=radius;dy++)for(let dx=-radius;dx<=radius;dx++){const n=a[(j+dy)*g.nx+i+dx];if(n>v)high=false;if(n<v)low=false;min=Math.min(min,n);max=Math.max(max,n);}
     if(high&&v-min>=1.5)candidates.push({i,j,v,type:'H',strength:v-min});
     if(low&&max-v>=1.5)candidates.push({i,j,v,type:'L',strength:max-v});
   }
   candidates.sort((a,b)=>b.strength-a.strength);
   const chosen=[];for(const c of candidates){if(chosen.some(x=>Math.hypot(x.i-c.i,x.j-c.j)<10))continue;chosen.push(c);if(chosen.length>=16)break;}
   const centers={type:'FeatureCollection',features:chosen.map(c=>({type:'Feature',properties:{type:c.type,p:Math.round(c.v),color:c.type==='H'?'#ff6464':'#63baff'},geometry:{type:'Point',coordinates:[g.west+c.i*g.dx,g.north-c.j*g.dy]}}))};
   if(map.getSource(centerId))map.getSource(centerId).setData(centers);
   else{
     map.addSource(centerId,{type:'geojson',data:centers});
     const font=map.getStyle().layers.find(l=>l.type==='symbol'&&Array.isArray(l.layout?.['text-font'])&&l.layout['text-font'].every(x=>typeof x==='string'))?.layout['text-font']||['Noto Sans Regular'];
     map.addLayer({id:centerId,type:'symbol',source:centerId,layout:{'text-field':['concat',['case',['==',['get','type'],'H'],'↗ H ↘','↘ L ↗'],'\n',['to-string',['get','p']],' hPa'],'text-font':font,'text-size':30,'text-allow-overlap':false,'text-ignore-placement':false,'text-padding':7},paint:{'text-color':['get','color'],'text-halo-color':'#182027','text-halo-width':2.8}});
   }
   map.setLayoutProperty(centerId,'visibility','visible');
 }
 function paint(){
   if(!active||!grid)return;
   if(kind==='Pressione'){if(map.getLayer('lucca-coast'))map.setLayoutProperty('lucca-coast','visibility','none');if(map.getLayer(id))map.setLayoutProperty(id,'visibility','none');legend.innerHTML='<strong>Pressione al livello del mare · hPa</strong><div>Isobare ogni 4 hPa · valori blu bassi / rossi alti · <span style="color:#ff6464">H alta</span> · <span style="color:#63baff">L bassa</span></div>';legend.style.display='block';return;}
   const c=map.getCanvas(),W=c.clientWidth,H=c.clientHeight;if(!W||!H)return;
   const w=Math.ceil(W/4),h=Math.ceil(H/4);if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;
   const img=ctx.createImageData(w,h);
   const xs=Array.from({length:w},(_,i)=>map.unproject([(i+.5)*W/w,0]).lng),ys=Array.from({length:h},(_,j)=>map.unproject([0,(j+.5)*H/h]).lat);
   const cfg=kind==='Temperature'?thermalScale(xs,ys,configs[kind]):configs[kind],levels=cfg.levels,rgb=cfg.colors.map(c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)));
   for(let j=0;j<h;j++)for(let i=0;i<w;i++){
     const v=sample(xs[i],ys[j]);if(v===null||(kind==='Neve al suolo'&&v<1))continue;
     let a=0;while(a<levels.length-1&&v>=levels[a+1])a++;
     const b=Math.min(a+1,levels.length-1),t=b===a?0:Math.max(0,Math.min(1,(v-levels[a])/(levels[b]-levels[a]))),k=(j*w+i)*4;
     for(let q=0;q<3;q++)img.data[k+q]=Math.round(rgb[a][q]*(1-t)+rgb[b][q]*t);
     img.data[k+3]=kind==='Nuvolosità'?Math.round(255*Math.pow(Math.max(0,Math.min(1,v/100)),1.15)):255;
   }
   ctx.putImageData(img,0,0);
   const coordinates=[[0,0],[W,0],[W,H],[0,H]].map(p=>{const q=map.unproject(p);return [q.lng,q.lat];});
   if(map.getSource(id)){map.getSource(id).setCoordinates(coordinates);map.setPaintProperty(id,'raster-opacity',cfg.opacity);map.setLayoutProperty(id,'visibility','visible');}
   else{
     const before=map.getStyle().layers.find(l=>l.id.startsWith('lucca-border-')||l.id==='lucca-coast'||l.type==='symbol'||(l.type==='line'&&(/boundary|admin|border/.test(l.id)||l['source-layer']==='boundary')))?.id;
     map.addSource(id,{type:'canvas',canvas,coordinates,animate:true});
     map.addLayer({id,type:'raster',source:id,paint:{'raster-opacity':cfg.opacity,'raster-fade-duration':0,'raster-resampling':'linear'}},before);
   }
   updateLegend(cfg);map.triggerRepaint();
 }
 function stop(){epoch++;active=false;if(map.getLayer('lucca-coast'))map.setLayoutProperty('lucca-coast','visibility','visible');if(map.getLayer(id))map.setLayoutProperty(id,'visibility','none');legend.style.display='none';for(const l of [contourId,contourId+'-labels',ringId,centerId])if(map.getLayer(l))map.setLayoutProperty(l,'visibility','none');}
 async function start(k,g){
   const token=++epoch;
   try{
     const cfg=configs[k];if(!cfg||g[cfg.key]?.length!==g.nx*g.ny)throw Error('Invalid scalar grid');
     if(!map.getLayer('lucca-hillshade')){await new Promise(resolve=>map.once('load',resolve));if(token!==epoch)return;}
     kind=k;grid=g;active=true;paint();contours();

     const fmt=s=>new Date(s).toLocaleString(window.luccaLocale||'it-IT',{timeZone:'Europe/Rome',dateStyle:'short',timeStyle:'short'});
     status.textContent=(g.source||'ECMWF IFS')+' · '+(kind==='Nuvolosità'&&g.source==='Météo-France AROME HD'?'Copertura totale stimata':cfg.name)+' · '+(g.gust_interval_start&&kind==='Raffiche'?fmt(g.gust_interval_start)+' – ':'validità ')+fmt(g.valid)+' · emissione '+fmt(g.run)+' (ora italiana) · '+(g.license||'CC BY 4.0');
   }catch(e){if(token===epoch){stop();status.textContent='Dati '+k+' non disponibili.';}console.warn(e);}
 }
 map.on('moveend',paint);map.on('resize',paint);return {start,stop};
};