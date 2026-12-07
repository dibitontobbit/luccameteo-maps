// Canvas particle overlay, driven by ECMWF U/V components at 10m.
window.createWindOverlay=function(map,status){
 const canvas=document.createElement('canvas');
 Object.assign(canvas.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none',zIndex:'2'});
 map.getCanvasContainer().appendChild(canvas);
 const field=document.createElement('canvas');
 Object.assign(field.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none',zIndex:'1',opacity:'.30'});
 // Offscreen raster: inserted inside MapLibre below boundaries and labels.
 const fieldId='lucca-wind-field';
 const fc=field.getContext('2d');
 const ctx=canvas.getContext('2d');let active=false,grid=null,frame=0,particles=[],last=0,epoch=0;
 const colors=['#2869a3','#23a994','#9dc94b','#f4bd38','#f06436','#ba43c4'];
 const thresholds=[10,20,35,50,75];
 function color(s){return colors[thresholds.filter(t=>s>=t).length];}
 function resize(){const c=map.getCanvas();canvas.width=c.clientWidth;canvas.height=c.clientHeight;field.width=Math.max(1,Math.ceil(canvas.width/5));field.height=Math.max(1,Math.ceil(canvas.height/5));particles=[];if(active)paintField();}
 function paintField(){
   if(!grid||!active)return;
   const w=field.width,h=field.height,img=fc.createImageData(w,h);
   const palette=grid.gustMode?['#2869a3','#23a994','#9dc94b','#f4bd38','#f06436','#d54075','#a32fbd']:colors;
   const stops=grid.gustMode?[0,20,40,60,80,100,130]:[0,10,20,35,50,75],rgb=palette.map(c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)));
   // Map is north-up, unpitched Mercator: precompute geographic axes.
   const xs=Array.from({length:w},(_,i)=>map.unproject([(i+.5)*canvas.width/w,0]).lng);
   const ys=Array.from({length:h},(_,j)=>map.unproject([0,(j+.5)*canvas.height/h]).lat);
   for(let j=0;j<h;j++)for(let i=0;i<w;i++){
     const v=sample(xs[i],ys[j],true);if(!v)continue;
     const speed=grid.gustMode?v[0]:Math.hypot(...v)*3.6,k=(j*w+i)*4;
     let a=0;while(a<stops.length-2&&speed>=stops[a+1])a++;
     const t=Math.max(0,Math.min(1,(speed-stops[a])/(stops[a+1]-stops[a])));
     for(let c=0;c<3;c++)img.data[k+c]=Math.round(rgb[a][c]*(1-t)+rgb[a+1][c]*t);
     img.data[k+3]=255;
   }fc.putImageData(img,0,0);
   const corners=[[0,0],[canvas.width,0],[canvas.width,canvas.height],[0,canvas.height]].map(p=>{const q=map.unproject(p);return [q.lng,q.lat];});
   if(map.getSource(fieldId)){map.getSource(fieldId).setCoordinates(corners);map.setLayoutProperty(fieldId,'visibility','visible');}
   else{map.addSource(fieldId,{type:'canvas',canvas:field,coordinates:corners,animate:true});const before=map.getStyle().layers.find(l=>l.id.startsWith('lucca-border-')||l.id==='lucca-coast'||l.type==='symbol'||(l.type==='line'&&(/boundary|admin|border/.test(l.id)||l['source-layer']==='boundary')))?.id;map.addLayer({id:fieldId,type:'raster',source:fieldId,paint:{'raster-opacity':0.30,'raster-fade-duration':0,'raster-resampling':'linear'}},before);}
   map.triggerRepaint();
 }
 function sample(lon,lat,forColor=false){
   const g=grid,x=(lon-g.west)/g.dx,y=(g.north-lat)/g.dy;
   if(x<0||y<0||x>=g.nx-1||y>=g.ny-1)return null;
   const i=Math.floor(x),j=Math.floor(y),a=x-i,b=y-j,k=j*g.nx+i;
   const interp=f=>(f[k]*(1-a)+f[k+1]*a)*(1-b)+(f[k+g.nx]*(1-a)+f[k+g.nx+1]*a)*b;
   if(g.gustMode&&forColor){const speed=interp(g.gust);return Number.isFinite(speed)?[speed]:null;}
   if(!g.u||!g.v)return null;
   const u=interp(g.u),v=interp(g.v);if(!Number.isFinite(u)||!Number.isFinite(v))return null;
   if(g.gustMode){const norm=Math.hypot(u,v);if(norm<0.15)return null;const speed=interp(g.gust)/3.6;if(!Number.isFinite(speed))return null;return [u/norm*speed,v/norm*speed];}
   return [u,v];
 }
 function seed(){const p=map.unproject([Math.random()*canvas.width,Math.random()*canvas.height]);return {lon:p.lng,lat:p.lat,age:Math.random()*100};}
 function draw(t){
   if(!active)return;
   frame=requestAnimationFrame(draw);
   if(t-last<32)return;last=t;
   if(document.hidden||map.isMoving()){ctx.clearRect(0,0,canvas.width,canvas.height);particles=[];return;}
   ctx.globalCompositeOperation='destination-in';ctx.fillStyle='rgba(0,0,0,0.88)';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.globalCompositeOperation='source-over';
   const n=Math.min(3000,Math.max(500,Math.round(canvas.width*canvas.height/420)));
   while(particles.length<n)particles.push(seed());
   ctx.lineWidth=1.1;ctx.lineCap='round';ctx.globalAlpha=.68;
   for(let i=0;i<particles.length;i++){
     let p=particles[i],w=sample(p.lon,p.lat);
     if(!w||p.age++>100){particles[i]=seed();continue;}
     const a=map.project([p.lon,p.lat]),seconds=1400/Math.pow(2,map.getZoom()-4)*(grid.gustMode?0.65+0.35*Math.sin(t/350+p.age*.05)**2:1);
     p.lon+=w[0]*seconds/(111320*Math.max(.2,Math.cos(p.lat*Math.PI/180)));p.lat+=w[1]*seconds/111320;
     const b=map.project([p.lon,p.lat]);
     if(b.x<0||b.y<0||b.x>canvas.width||b.y>canvas.height){particles[i]=seed();continue;}
     ctx.strokeStyle='#f4fbff';ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
   }ctx.globalAlpha=1;
 }
 const legend=document.createElement('div');legend.className='map-legend';Object.assign(legend.style,{position:'absolute',bottom:'35px',left:'12px',zIndex:'3',background:'#152333e8',color:'white',padding:'8px',borderRadius:'8px',fontSize:'12px',display:'none',pointerEvents:'none'});legend.innerHTML='<strong>Vento 10 m · km/h</strong><div style="display:flex;gap:6px;margin-top:5px">'+colors.map((c,i)=>'<span style="border-top:5px solid '+c+';padding-top:2px">'+(['0–10','10–20','20–35','35–50','50–75','75+'][i])+'</span>').join('')+'</div>';map.getContainer().appendChild(legend);
 function stop(){epoch++;active=false;cancelAnimationFrame(frame);ctx.clearRect(0,0,canvas.width,canvas.height);legend.style.display='none';if(map.getLayer(fieldId))map.setLayoutProperty(fieldId,'visibility','none');}
 async function start(supplied=null){
   if(!supplied)stop();const token=++epoch;if(!active)status.textContent='Caricamento vento ECMWF…';
   try{
     let g=supplied;
     if(!g){const r=await fetch('https://raw.githubusercontent.com/dibitontobbit/luccameteo-maps/ecmwf-live/data/wind.json?slot='+Math.floor(Date.now()/300000));if(!r.ok)throw Error('HTTP '+r.status);g=await r.json();}
     if(g.gustMode?g.gust?.length!==g.nx*g.ny||g.u?.length!==g.nx*g.ny||g.v?.length!==g.nx*g.ny:g.nx*g.ny!==g.u?.length||g.u?.length!==g.v?.length||g.units!=='m/s')throw Error('Grid invalid');
     if(token!==epoch)return;
     if(!map.getLayer('lucca-hillshade')){await new Promise(resolve=>map.once('load',resolve));if(token!==epoch)return;}const wasActive=active;grid=g;active=true;if(wasActive)paintField();else resize();legend.style.display='block';
     const palette=g.gustMode?['#2869a3','#23a994','#9dc94b','#f4bd38','#f06436','#d54075','#a32fbd']:colors;
     const labels=g.gustMode?['0–20','20–40','40–60','60–80','80–100','100–130','130+']:['0–10','10–20','20–35','35–50','50–75','75+'];
     legend.innerHTML='<strong>'+(g.gustMode?'Raffiche · km/h':'Vento 10 m · km/h')+'</strong><div style="display:flex;gap:6px;margin-top:5px">'+palette.map((c,i)=>'<span style="border-top:5px solid '+c+';padding-top:2px">'+labels[i]+'</span>').join('')+'</div>'+(g.gustMode?'<div style="margin-top:4px">'+(g.nativeGustDirection?'Intensità e direzione stimate dalle massime componenti orarie':'Direzione stimata dal vento a 10 m')+'</div>':'');
     const fmt=s=>new Date(s).toLocaleString(window.luccaLocale||'it-IT',{timeZone:'Europe/Rome',dateStyle:'short',timeStyle:'short'});
     status.textContent=(g.source||'ECMWF IFS')+' · '+(g.gustMode?'raffica massima · '+(g.nativeGustDirection?'intensità e direzione stimate dalle componenti massime AROME':'direzione stimata dal vento')+' · '+(g.gust_interval_start?fmt(g.gust_interval_start)+' – ':'validità '):'stima modellistica vento a 10 m · validità ')+fmt(g.valid)+' · emissione '+fmt(g.run)+' (ora italiana) · '+(g.license||'CC BY 4.0')+(Date.now()-Date.parse(g.valid)>9*3600000?' · dato non recente':'');
     if(!wasActive)frame=requestAnimationFrame(draw);
   }catch(e){if(token===epoch)status.textContent='Dati '+(supplied?.source||'ECMWF')+' non disponibili: prima acquisizione non ancora completata o errore di rete.';}
 }
 map.on('resize',resize);map.on('movestart',()=>{field.style.visibility='hidden';});map.on('moveend',()=>{if(active){paintField();}});return {start,stop};
};
