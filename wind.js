// Canvas particle overlay, driven by ECMWF U/V components at 10m.
window.createWindOverlay=function(map,status){
 const canvas=document.createElement('canvas');
 Object.assign(canvas.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none',zIndex:'2'});
 map.getCanvasContainer().appendChild(canvas);
 const ctx=canvas.getContext('2d');let active=false,grid=null,frame=0,particles=[],last=0,epoch=0;
 const colors=['#68c8ff','#64dfb2','#c6e564','#ffd05a','#ff804d','#ed66b6'];
 const thresholds=[10,20,35,50,75];
 function color(s){return colors[thresholds.filter(t=>s>=t).length];}
 function resize(){const c=map.getCanvas();canvas.width=c.clientWidth;canvas.height=c.clientHeight;particles=[];}
 function sample(lon,lat){
   const g=grid,x=(lon-g.west)/g.dx,y=(g.north-lat)/g.dy;
   if(x<0||y<0||x>=g.nx-1||y>=g.ny-1)return null;
   const i=Math.floor(x),j=Math.floor(y),a=x-i,b=y-j,k=j*g.nx+i;
   const interp=f=>(f[k]*(1-a)+f[k+1]*a)*(1-b)+(f[k+g.nx]*(1-a)+f[k+g.nx+1]*a)*b;
   return [interp(g.u),interp(g.v)];
 }
 function seed(){const p=map.unproject([Math.random()*canvas.width,Math.random()*canvas.height]);return {lon:p.lng,lat:p.lat,age:Math.random()*100};}
 function draw(t){
   if(!active)return;
   frame=requestAnimationFrame(draw);
   if(t-last<32)return;last=t;
   if(document.hidden||map.isMoving()){ctx.clearRect(0,0,canvas.width,canvas.height);particles=[];return;}
   ctx.globalCompositeOperation='destination-in';ctx.fillStyle='rgba(0,0,0,0.84)';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.globalCompositeOperation='source-over';
   const n=Math.min(2200,Math.max(300,Math.round(canvas.width*canvas.height/650)));
   while(particles.length<n)particles.push(seed());
   ctx.lineWidth=1.2;ctx.globalAlpha=.85;
   for(let i=0;i<particles.length;i++){
     let p=particles[i],w=sample(p.lon,p.lat);
     if(!w||p.age++>100){particles[i]=seed();continue;}
     const a=map.project([p.lon,p.lat]),seconds=90/Math.pow(2,Math.max(0,map.getZoom()-4));
     p.lon+=w[0]*seconds/(111320*Math.max(.2,Math.cos(p.lat*Math.PI/180)));p.lat+=w[1]*seconds/111320;
     const b=map.project([p.lon,p.lat]);
     if(b.x<0||b.y<0||b.x>canvas.width||b.y>canvas.height){particles[i]=seed();continue;}
     ctx.strokeStyle=color(Math.hypot(...w)*3.6);ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
   }ctx.globalAlpha=1;
 }
 const legend=document.createElement('div');Object.assign(legend.style,{position:'absolute',bottom:'35px',left:'12px',zIndex:'3',background:'#152333e8',color:'white',padding:'8px',borderRadius:'8px',fontSize:'12px',display:'none',pointerEvents:'none'});legend.innerHTML='<strong>Vento 10 m · km/h</strong><div style="display:flex;gap:6px;margin-top:5px">'+colors.map((c,i)=>'<span style="border-top:5px solid '+c+';padding-top:2px">'+(['0–10','10–20','20–35','35–50','50–75','75+'][i])+'</span>').join('')+'</div>';map.getContainer().appendChild(legend);
 function stop(){epoch++;active=false;cancelAnimationFrame(frame);ctx.clearRect(0,0,canvas.width,canvas.height);legend.style.display='none';}
 async function start(){
   stop();const token=epoch;status.textContent='Caricamento vento ECMWF…';
   try{
     const r=await fetch('https://raw.githubusercontent.com/dibitontobbit/luccameteo-maps/main/data/wind.json?slot='+Math.floor(Date.now()/300000));if(!r.ok)throw Error('HTTP '+r.status);
     const g=await r.json();if(g.nx*g.ny!==g.u.length||g.u.length!==g.v.length||g.units!=='m/s')throw Error('Grid invalid');
     if(token!==epoch)return;
     grid=g;resize();active=true;legend.style.display='block';
     const fmt=s=>new Date(s).toLocaleString('it-IT',{timeZone:'Europe/Rome',dateStyle:'short',timeStyle:'short'});
     status.textContent='ECMWF IFS · stima modellistica vento a 10 m · validità '+fmt(g.valid)+' · emissione '+fmt(g.run)+' (ora italiana) · CC BY 4.0'+(Date.now()-Date.parse(g.valid)>9*3600000?' · dato non recente':'');
     frame=requestAnimationFrame(draw);
   }catch(e){if(token===epoch)status.textContent='Dati ECMWF non disponibili: prima acquisizione non ancora completata o errore di rete.';}
 }
 map.on('resize',resize);return {start,stop};
};
