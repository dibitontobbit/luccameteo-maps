// ECMWF three-hour precipitation, geographically aligned below borders and labels.
window.createRainOverlay=function(map,status){
 const id='lucca-rain-field',canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
 const symbols=document.createElement('canvas'),sc=symbols.getContext('2d'),symbolId='lucca-rain-symbols';
 let active=false,grid=null,epoch=0;
 const shortLevels=[0.1,0.5,1,2.5,5,10,20,40,60,80,100,150,200,300],accLevels=[0.1,5,10,25,40,60,80,100,150,200,250,300,400,500],colors=['#86cfff','#348fee','#20c7b5','#52ce5d','#eed34e','#ff922f','#ef4040','#b54bea','#8126c4','#57138e','#dc35b5','#ff8ae8','#ffc7ee','#ffffff'];
 let levels=shortLevels;
 const rgb=colors.map(c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)));
 const legend=document.createElement('div');legend.className='map-legend';
 Object.assign(legend.style,{position:'absolute',bottom:'35px',left:'12px',zIndex:'3',background:'#152333ed',color:'white',padding:'8px',borderRadius:'8px',fontSize:'12px',display:'none',pointerEvents:'none',maxWidth:'95%'});
 function updateLegend(g){legend.innerHTML='<strong>Precipitazioni '+(g.source==='ItaliaMeteo ICON-2I'?'ICON-2I':g.source==='Météo-France AROME HD'?'AROME HD':'ECMWF')+' · mm / '+(g.accHours||(g.units==='mm/1h'?1:3))+' ore</strong><div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:5px">'+levels.map((n,i)=>'<span style="border-top:5px solid '+colors[i]+';padding-top:2px">'+n+(i===levels.length-1?'+':'')+'</span>').join('')+'</div>';}
 map.getContainer().appendChild(legend);
 function sample(lon,lat,field='values'){
   const g=grid,x=(lon-g.west)/g.dx,y=(g.north-lat)/g.dy;
   if(x<0||y<0||x>=g.nx-1||y>=g.ny-1)return null;
   const i=Math.floor(x),j=Math.floor(y),a=x-i,b=y-j,k=j*g.nx+i,f=g[field];if(!f)return null;
   return (f[k]*(1-a)+f[k+1]*a)*(1-b)+(f[k+g.nx]*(1-a)+f[k+g.nx+1]*a)*b;
 }
 function flake(x,y,r){
   sc.beginPath();
   for(let a=0;a<6;a++){
     const t=a*Math.PI/3,dx=Math.cos(t),dy=Math.sin(t);
     sc.moveTo(x,y);sc.lineTo(x+r*dx,y+r*dy);
     for(const side of [-1,1]){
       const u=t+Math.PI+side*Math.PI/4;
       sc.moveTo(x+r*.70*dx,y+r*.70*dy);
       sc.lineTo(x+r*.70*dx+r*.34*Math.cos(u),y+r*.70*dy+r*.34*Math.sin(u));
     }
   }
   sc.strokeStyle='#403052';sc.lineWidth=2.6;sc.stroke();sc.strokeStyle='#ffffff';sc.lineWidth=1.15;sc.stroke();
 }
 function drop(x,y,r){
   sc.beginPath();sc.moveTo(x,y-r);sc.bezierCurveTo(x-r*.35,y-r*.2,x-r*.85,y+r*.2,x-r*.72,y+r*.55);sc.bezierCurveTo(x-r*.45,y+r*1.12,x+r*.45,y+r*1.12,x+r*.72,y+r*.55);sc.bezierCurveTo(x+r*.85,y+r*.2,x+r*.35,y-r*.2,x,y-r);sc.closePath();
   sc.fillStyle='#b9eaff';sc.fill();sc.strokeStyle='#403052';sc.lineWidth=1.15;sc.stroke();
 }
 function paintSymbols(W,H,coordinates){
   const ratio=Math.min(2,window.devicePixelRatio||1);
   const w=Math.round(W*ratio),h=Math.round(H*ratio);
   if(symbols.width!==w)symbols.width=w;if(symbols.height!==h)symbols.height=h;
   sc.setTransform(ratio,0,0,ratio,0,0);sc.clearRect(0,0,W,H);sc.lineCap='round';sc.lineJoin='round';
   if(grid.snowfall||grid.persistentSnow||grid.graupel){
     const spacing=31;
     for(let y=spacing/2;y<H;y+=spacing)for(let x=spacing/2;x<W;x+=spacing){
       const p=map.unproject([x,y]);if(grid.accHours){const snow=sample(p.lng,p.lat,'persistentSnow');if(snow!==null&&snow>=.1)flake(x,y,5.5);continue;}const total=sample(p.lng,p.lat),snow=sample(p.lng,p.lat,'snowfall');
       if(!Number.isFinite(total)||total<0.1)continue;
       const graupel=sample(p.lng,p.lat,'graupel'),hasGraupel=Number.isFinite(graupel)&&graupel>=.1&&graupel/total>=.2;
       if(Number.isFinite(snow)&&snow/total>=.2){if(snow/total>=.8){flake(x,y,5.5);}else{drop(x-4.5,y,4);flake(x+4.5,y,4.5);}}
       if(hasGraupel){const gx=Number.isFinite(snow)&&snow/total>=.2?x+9:x;sc.fillStyle='#f8e6bf';sc.strokeStyle='#403052';sc.lineWidth=1.1;for(const [dx,dy] of [[-2,-2],[2,-2],[0,2]]){sc.beginPath();sc.arc(gx+dx,y+dy,1.8,0,Math.PI*2);sc.fill();sc.stroke();}}
     }
   }
   if(map.getSource(symbolId)){map.getSource(symbolId).setCoordinates(coordinates);map.setLayoutProperty(symbolId,'visibility','visible');}
   else{
     const before=map.getStyle().layers.find(l=>l.id.startsWith('lucca-border-')||l.id==='lucca-coast'||l.type==='symbol'||(l.type==='line'&&(/boundary|admin|border/.test(l.id)||l['source-layer']==='boundary')))?.id;
     map.addSource(symbolId,{type:'canvas',canvas:symbols,coordinates,animate:true});
     map.addLayer({id:symbolId,type:'raster',source:symbolId,paint:{'raster-opacity':1,'raster-fade-duration':0,'raster-resampling':'linear'}},before);
   }
 }
 function paint(){
   if(!active||!grid)return;
   const c=map.getCanvas(),W=c.clientWidth,H=c.clientHeight;if(!W||!H)return;
   const w=Math.ceil(W/4),h=Math.ceil(H/4);if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;const img=ctx.createImageData(w,h);
   const xs=Array.from({length:w},(_,i)=>map.unproject([(i+.5)*W/w,0]).lng),ys=Array.from({length:h},(_,j)=>map.unproject([0,(j+.5)*H/h]).lat);
   for(let j=0;j<h;j++)for(let i=0;i<w;i++){
     const v=sample(xs[i],ys[j]);if(!Number.isFinite(v)||v<levels[0])continue;
     let a=0;while(a<levels.length-1&&v>=levels[a+1])a++;
     const b=Math.min(a+1,levels.length-1),t=b===a?0:(v-levels[a])/(levels[b]-levels[a]),k=(j*w+i)*4;
     for(let q=0;q<3;q++)img.data[k+q]=Math.round(rgb[a][q]*(1-t)+rgb[b][q]*t);
     const snow=sample(xs[i],ys[j],'snowfall');
     if(Number.isFinite(snow)&&v>=0.1){
       const fraction=Math.max(0,Math.min(1,snow/v));
       if(fraction>=0.2){
         const snowColor=fraction>=0.8?[210,173,255]:[247,139,220];
         const mix=Math.min(1,0.65+fraction*.35);
         for(let q=0;q<3;q++)img.data[k+q]=Math.round(img.data[k+q]*(1-mix)+snowColor[q]*mix);
       }
     }
     img.data[k+3]=Math.round(255*Math.min(1,.45+v/.8));
   }
   ctx.putImageData(img,0,0);
   const coordinates=[[0,0],[W,0],[W,H],[0,H]].map(p=>{const q=map.unproject(p);return [q.lng,q.lat];});
   if(map.getSource(id)){map.getSource(id).setCoordinates(coordinates);map.setLayoutProperty(id,'visibility','visible');}
   else{
     const before=map.getStyle().layers.find(l=>l.id.startsWith('lucca-border-')||l.id==='lucca-coast'||l.type==='symbol'||(l.type==='line'&&(/boundary|admin|border/.test(l.id)||l['source-layer']==='boundary')))?.id;
     map.addSource(id,{type:'canvas',canvas,coordinates,animate:true});
     map.addLayer({id,type:'raster',source:id,paint:{'raster-opacity':.78,'raster-fade-duration':0,'raster-resampling':'linear'}},before);
   }
   paintSymbols(W,H,coordinates);
   map.triggerRepaint();
 }
 function hide(){for(const layer of [id,symbolId])if(map.getLayer(layer))map.setLayoutProperty(layer,'visibility','none');}
 function stop(){epoch++;active=false;hide();legend.style.display='none';}
 async function start(supplied=null){
   if(!supplied)stop();const token=++epoch;if(!active)status.textContent='Caricamento precipitazioni '+(supplied?.source||'ECMWF')+'…';
   try{
     let g=supplied;
     if(!g){const r=await fetch('https://raw.githubusercontent.com/dibitontobbit/luccameteo-maps/ecmwf-live/data/rain.json?slot='+Math.floor(Date.now()/300000));if(!r.ok)throw Error('HTTP '+r.status);g=await r.json();}
     if((g.units!=='mm/3h'&&g.units!=='mm/1h'&&g.units!=='mm/acc')||g.nx*g.ny!==g.values.length)throw Error('Grid invalid');
     if(token!==epoch)return;
     if(!map.getLayer('lucca-hillshade')){await new Promise(resolve=>map.once('load',resolve));if(token!==epoch)return;}
     grid=g;levels=g.accHours?accLevels:shortLevels;active=true;paint();updateLegend(g);legend.style.display='block';
     let key=legend.querySelector('.phase-key');if(!key){key=document.createElement('div');key.className='phase-key';key.style.marginTop='5px';legend.appendChild(key);}key.textContent=g.accHours?'Colori: pioggia liquida · ❄ neve prevalente in tutti gli intervalli piovosi':g.snowfall?'Scala colori: pioggia · rosa 💧❄ mista · lilla ❄ neve prevalente'+(g.graupel?' · pallini: graupel significativo':''):'Tipo di precipitazione non disponibile';
     const fmt=s=>new Date(s).toLocaleString(window.luccaLocale||'it-IT',{timeZone:'Europe/Rome',dateStyle:'short',timeStyle:'short'});
     status.textContent=(g.source||'ECMWF IFS')+' · '+(g.accHours?'pioggia cumulata '+g.accHours+' h':'precipitazione modellistica accumulata')+' · '+fmt(g.interval_start)+' – '+fmt(g.valid)+' (ora italiana) · NON radar · '+(g.license||'CC BY 4.0')+(Date.now()-Date.parse(g.valid)>9*3600000?' · dato non recente':'');
   }catch(e){if(token===epoch){active=false;hide();legend.style.display='none';status.textContent='Dati precipitazioni non disponibili.';}console.warn(e);}
 }
 map.on('moveend',paint);map.on('resize',paint);
 return {start,stop};
};
