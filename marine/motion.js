// Independent marine particle layer; actual vectors, no color-derived directions.
window.createMarineMotion=function(map,notice){
 const canvas=document.createElement('canvas');canvas.id='marine-motion';
 Object.assign(canvas.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none',zIndex:'2'});
 map.getCanvasContainer().appendChild(canvas);
 const ctx=canvas.getContext('2d');let generation=0,grid=null,particles=[],raf=0,last=0;
 const root='https://raw.githubusercontent.com/dibitontobbit/luccameteo-maps/';
 let pointer=null,expires=0;
 async function snapshot(){
  if(pointer&&Date.now()<expires)return pointer;
  const p=await fetch(root+'marine-vectors-live/latest.json?slot='+Math.floor(Date.now()/300000));if(!p.ok)throw Error('Snapshot not available');
  const {commit}=await p.json();if(!/^[a-f0-9]{40}$/.test(commit))throw Error('Invalid snapshot');
  const base=root+commit+'/marine-vectors/';
  const r=await fetch(base+'manifest.json');if(!r.ok)throw Error('Manifest unavailable');
  pointer={base,manifest:await r.json()};expires=Date.now()+300000;return pointer;
 }
 function resize(){canvas.width=map.getCanvas().clientWidth;canvas.height=map.getCanvas().clientHeight;particles=[];}
 function stop(){generation++;grid=null;cancelAnimationFrame(raf);raf=0;particles=[];ctx.clearRect(0,0,canvas.width,canvas.height);notice.textContent='';}
 function sample(lon,lat){
  const g=grid;if(!g)return null;const x=(lon-g.west)/g.dx,y=(g.north-lat)/g.dy;
  if(x<0||y<0||x>=g.nx-1||y>=g.ny-1)return null;
  const i=Math.floor(x),j=Math.floor(y),k=j*g.nx+i,a=x-i,b=y-j,indices=[k,k+1,k+g.nx,k+g.nx+1],weights=[(1-a)*(1-b),a*(1-b),(1-a)*b,a*b];
  let u=0,v=0;for(let q=0;q<4;q++){const m=indices[q];if(g.u[m]===-32768||g.v[m]===-32768)return null;u+=g.u[m]*weights[q];v+=g.v[m]*weights[q];}return [u/100,v/100];
 }
 function seed(){for(let i=0;i<8;i++){const p=map.unproject([Math.random()*canvas.width,Math.random()*canvas.height]);if(sample(p.lng,p.lat))return {lon:p.lng,lat:p.lat,age:Math.random()*70};}return null;}
 function draw(t){if(!grid)return;raf=requestAnimationFrame(draw);if(t-last<32)return;last=t;
  if(document.hidden||map.isMoving()){ctx.clearRect(0,0,canvas.width,canvas.height);particles=[];return;}
  ctx.globalCompositeOperation='destination-in';ctx.fillStyle='rgba(0,0,0,.86)';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.globalCompositeOperation='source-over';ctx.strokeStyle='#e8faff';ctx.lineWidth=1.2;ctx.lineCap='round';
  const n=Math.min(2200,Math.max(300,Math.round(canvas.width*canvas.height/480)));while(particles.length<n)particles.push(seed());
  const factor=(grid.kind==='current'?18000:1800)/2**(map.getZoom()-4);
  for(let i=0;i<particles.length;i++){const p=particles[i],v=p&&sample(p.lon,p.lat);if(!v||p.age++>85){particles[i]=seed();continue;}const a=map.project([p.lon,p.lat]);const speed=Math.hypot(...v);if(speed<.005)continue;
   p.lon+=v[0]*factor/(111320*Math.max(.2,Math.cos(p.lat*Math.PI/180)));p.lat+=v[1]*factor/111320;
   if(!sample(p.lon,p.lat)){particles[i]=seed();continue;}const b=map.project([p.lon,p.lat]);if(b.x<0||b.y<0||b.x>canvas.width||b.y>canvas.height){particles[i]=seed();continue;}
   ctx.globalAlpha=.72;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
  }ctx.globalAlpha=1;
 }
 async function start(field,time){
  stop();const token=generation;
  const kind=['sea_water_velocity','uo','vo'].includes(field)?'current':'wave';
  const group=kind==='current'?'current':field.endsWith('_WW')?'windsea':field.endsWith('_SW1')?'swell1':field.endsWith('_SW2')?'swell2':'wave';
  notice.textContent='Caricamento movimento…';
  try{const p=await snapshot(),g=p.manifest[kind],stamp=new Date(time).toISOString().replace('.000Z','Z'),file=g?.frames[stamp];if(!file)throw Error('No matching forecast hour');
   const r=await fetch(p.base+file);if(!r.ok)throw Error('Frame unavailable');const bytes=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
   const n=g.nx*g.ny,index=g.fields.indexOf(group);if(index<0||bytes.byteLength!==n*4*g.fields.length)throw Error('Invalid vector frame');
   if(token!==generation)return;grid={...g,kind,u:new Int16Array(bytes,index*n*4,n),v:new Int16Array(bytes,index*n*4+n*2,n)};resize();
   notice.textContent=kind==='current'?'Correnti: velocità modellistica, movimento accelerato':(g.source||'Copernicus')+' · Onde: direzione modellistica, velocità di gruppo stimata in acque profonde';raf=requestAnimationFrame(draw);
  }catch(e){if(token===generation)notice.textContent=kind==='current'?'Vettori delle correnti non ancora disponibili':group!=='wave'?'Vettori specifici di mare vivo/lungo non ancora disponibili':'Movimento WW3 non disponibile per questa ora';console.warn(e);}
 }
 map.on('resize',resize);return {start,stop};
};