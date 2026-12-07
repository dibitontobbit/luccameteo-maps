import { chromium } from 'playwright';
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const errors=[];
try {
 for(const [width,height] of [[1440,900],[390,844]]){
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:8000/',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.querySelector('#status').textContent!=='Caricamento della cartografia…',null,{timeout:60000});
  for(const [model,layer] of [['ECMWF IFS','Pressione'],['AROME HD','Temperature'],['ICON-2I','Pressione'],['Radar-DPC','TEMP']]){
   if(width<=600){
    await page.locator('#mobile-model').selectOption(model);
    await page.locator('#mobile-layer').selectOption(layer);
   }else{
    await page.locator('[data-model="'+model+'"]').click();
    await page.locator(model==='Radar-DPC'?'#radar-layer':'#layer').selectOption(layer);
   }
   try {
    await page.waitForFunction(({model,layer})=>{
     const status=document.querySelector('#status')?.textContent||'';
     const prefix={'ECMWF IFS':'ECMWF IFS','AROME HD':'Météo-France AROME HD','ICON-2I':'ItaliaMeteo ICON-2I','Radar-DPC':'Radar-DPC'}[model];
     const parameter={'Pressione':'Pressione al livello del mare','Temperature':'Temperatura a 2 m','TEMP':'Temperatura osservata interpolata'}[layer];
     return status.startsWith(prefix)&&status.includes(parameter)&&!(/caricamento|errore|non disponibili/i.test(status));
    },{model,layer},{timeout:45000});
   }catch(e){errors.push(width+' '+model+' did not complete within 45 seconds: '+await page.locator('#status').textContent());}
   await page.waitForTimeout(500);
   const status=await page.locator('#status').textContent();
   console.log('VIEW',width,model,layer,status);
   if(/non disponibili|errore|non ancora|caricamento/i.test(status))errors.push(width+' '+model+' '+status);
   await page.screenshot({path:'test-results/'+width+'-'+model.replaceAll(' ','-')+'.png'});
  }
  if(width<=600){const overlap=await page.evaluate(()=>{const a=document.querySelector('#mobile-controls .marine-link').getBoundingClientRect(),b=document.querySelector('#utility').getBoundingClientRect();return a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;});if(overlap)errors.push('Marine link overlaps utility buttons');}
  const marine=page.locator(width<=600?'#mobile-controls .marine-link':'.toolbar .marine-link');
  await marine.click();
  await page.waitForURL(u=>u.pathname.endsWith('/marine/'));
  await page.waitForFunction(()=>document.querySelector('#time')&&!document.querySelector('#time').disabled,null,{timeout:60000});
  await page.locator('a.back').click();
  await page.waitForURL(u=>u.pathname==='/');
  await page.locator('#language-toggle').click();
  await page.waitForURL(u=>u.searchParams.get('lang')==='en');
  await page.waitForFunction(()=>document.documentElement.lang==='en'&&document.querySelector('#layer option[value="Pressione"]')?.textContent==='Pressure');
  await page.locator(width<=600?'#mobile-controls .marine-link':'.toolbar .marine-link').click();
  await page.waitForURL(u=>u.pathname.endsWith('/marine/')&&u.searchParams.get('lang')==='en');
  await page.waitForFunction(()=>document.querySelector('#layer option')?.textContent==='Significant wave height');
  await page.locator('#language-toggle').click();
  await page.waitForURL(u=>u.searchParams.get('lang')==='it');
  await page.waitForFunction(()=>document.querySelector('#layer option')?.textContent==='Altezza significativa onde');
  await page.locator('a.back').click();
  await page.waitForURL(u=>u.pathname==='/'&&u.searchParams.get('lang')==='it');
  console.log('LANGUAGE PASS',width);
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
  if(overflow)errors.push('Horizontal overflow '+width);
  await page.close();
 }
} finally {await browser.close();}
if(errors.length)throw Error(errors.join('\n'));
