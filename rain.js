// ECMWF three-hour precipitation, geographically aligned below borders and labels.
window.createRainOverlay=function(map,status){
 const id='lucca-rain-field',canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
 let active=false,grid=null,epoch=0;
 const levels=[0.1,0.5,1,2.5,5,10,20,40],colors=['#86cfff','#348fee','#20c7b5','#52ce5d','#eed34e','#ff922f','#ef4040','#b54bea'];
 const rgb=colors.map(c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)));
 const legend=document.createElement('div');
 Object.assign(legend.style,{position:'absolute',bottom:'35px',left:'12px',zIndex:'3',background:'#152333ed',color:'white',padding:'8px',borderRadius:'8px',fontSize:'12px',display:'none',pointerEvents:'none',maxWidth:'95%'});
 legend.innerHTML='<strong>Precipitazioni ECMWF · mm / 3 ore</strong><div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:5px">'+levels.map((n,i)=>'<span style="border-top:5px solid '+colors[i]+';padding-top:2px">'+n+(i===levels.length-1?'+':'')+'</span>').join('')+'</div>';
 map.getContainer().appendChild(legend);
 function sample(lon,lat,field='values'){
   const g=grid,x=(lon-g.west)/g.dx,y=(g.north-lat)/g.dy;
   if(x<0||y<0||x>=g.nx-1||y>=g.ny-1)return null;
   const i=Math.floor(x),j=Math.floor(y),a=x-i,b=y-j,k=j*g.nx+i,f=g[field];if(!f)return null;
   return (f[k]*(1-a)+f[k+1]*a)*(1-b)+(f[k+g.nx]*(1-a)+f[k+g.nx+1]*a)*b;
 }
 function paint(){
   if(!active||!grid)return;
   const c=map.getCanvas(),W=c.clientWidth,H=c.clientHeight;if(!W||!H)return;
   const w=Math.ceil(W/4),h=Math.ceil(H/4);if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;const img=ctx.createImageData(w,h);
   const xs=Array.from({length:w},(_,i)=>map.unproject([(i+.5)*W/w,0]).lng),ys=Array.from({length:h},(_,j)=>map.unproject([0,(j+.5)*H/h]).lat);
   for(let j=0;j<h;j++)for(let i=0;i<w;i++){
     const v=sample(xs[i],ys[j]);if(v===null||v<levels[0])continue;
     let a=0;while(a<levels.length-1&&v>=levels[a+1])a++;
     const b=Math.min(a+1,levels.length-1),t=b===a?0:(v-levels[a])/(levels[b]-levels[a]),k=(j*w+i)*4;
     for(let q=0;q<3;q++)img.data[k+q]=Math.round(rgb[a][q]*(1-t)+rgb[b][q]*t);
     const snow=sample(xs[i],ys[j],'snowfall');
     if(snow!==null&&v>=0.1){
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
   map.triggerRepaint();
 }
 function hide(){if(map.getLayer(id))map.setLayoutProperty(id,'visibility','none');}
 function stop(){epoch++;active=false;hide();legend.style.display='none';}
 async function start(supplied=null){
   if(!supplied)stop();const token=++epoch;if(!active)status.textContent='Caricamento precipitazioni ECMWF…';
   try{
     let g=supplied;
     if(!g){const r=await fetch('https://raw.githubusercontent.com/dibitontobbit/luccameteo-maps/main/data/rain.json?slot='+Math.floor(Date.now()/300000));if(!r.ok)throw Error('HTTP '+r.status);g=await r.json();}
     if(g.units!=='mm/3h'||g.nx*g.ny!==g.values.length)throw Error('Grid invalid');
     if(token!==epoch)return;
     if(!active&&!map.isStyleLoaded()){await new Promise(resolve=>map.once('idle',resolve));if(token!==epoch)return;}
     grid=g;active=true;paint();legend.style.display='block';
     let key=legend.querySelector('.phase-key');if(!key){key=document.createElement('div');key.className='phase-key';key.style.marginTop='5px';legend.appendChild(key);}key.textContent=g.snowfall?'Scala colori: pioggia prevalente · rosa: mista · lilla: neve prevalente':'Tipo di precipitazione non disponibile';
     const fmt=s=>new Date(s).toLocaleString('it-IT',{timeZone:'Europe/Rome',dateStyle:'short',timeStyle:'short'});
     status.textContent='ECMWF IFS · precipitazione modellistica accumulata · '+fmt(g.interval_start)+' – '+fmt(g.valid)+' (ora italiana) · NON radar · CC BY 4.0'+(Date.now()-Date.parse(g.valid)>9*3600000?' · dato non recente':'');
   }catch(e){if(token===epoch){active=false;hide();status.textContent='Dati precipitazioni ECMWF non ancora disponibili.';}console.warn(e);}
 }
 map.on('moveend',paint);map.on('resize',paint);
 return {start,stop};
};
