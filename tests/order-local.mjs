// Run against local Wrangler with the press enabled. Creates a private PDF
// proof and checks it in Chrome. No shipping quote, checkout or vendor calls.
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {withTab} from '../book/browser.mjs';

const origin='http://127.0.0.1:'+Number(process.argv[2]||8080);
await withTab(async(tab,receive)=>{
  await tab('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  const visit=url=>Promise.all([receive('Page.loadEventFired'),tab('Page.navigate',{url})]);
  const evaluate=async fn=>{
    const {exceptionDetails,result}=await tab('Runtime.evaluate',{
      expression:'('+fn+')()',awaitPromise:true,returnByValue:true});
    if(exceptionDetails)throw Error(exceptionDetails.exception.description);
    return result.value;
  };
  await visit(origin+'/order');
  const expected=await evaluate(async()=>{
    const $=sel=>document.querySelector(sel);
    const start=performance.now();
    while(!$('#customize')?.checkVisibility()){
      if(performance.now()-start>5000)throw Error(document.body.innerText.slice(0,180));
      await new Promise(requestAnimationFrame);
    }
    const buttons=document.querySelectorAll('#groups button[aria-pressed=true]');
    if(buttons.length!==4)throw Error('Expected all four groups selected');
    for(const button of buttons)button.click();
    if(!$('#toc').textContent.includes('Captain Buddy Tillotson'))throw Error('Core profile missing');
    const field=$('[name=dedication]');
    field.value='For Luna,\nSo that you may know your ancestors.';
    field.dispatchEvent(new Event('input',{bubbles:true}));
    const pages=Number($('#length').innerText);
    if($('#generate').disabled)throw Error('Local press unavailable');
    $('#generate').click();
    return pages;
  });
  const start=Date.now();
  let last;
  while(true){
    const status=await evaluate(()=>({
      status:document.querySelector('#edition-title').innerText,
      error:document.querySelector('#build-error:not([hidden]),#offline:not([hidden]) #problem')?.innerText,
      ready:document.querySelector('#reader:not([hidden]) #page')?.naturalWidth
    }));
    if(status.error)throw Error(status.error);
    if(status.status && last!==status.status){console.log(status.status);last=status.status;}
    if(status.ready)break;
    if(Date.now()-start>240000 || last?.includes('couldn’t'))throw Error('Local proof did not finish');
    await wait(750);
  }
  const token=await evaluate(()=>location.hash.slice('#order='.length));
  const path=origin+'/api/order/'+token;
  const receipt=await (await fetch(path,{redirect:'error'})).json();
  assert.equal(receipt.status,'ready');
  assert.equal(receipt.pages,expected);
  assert.ok(receipt.config.dedication.includes('For Luna'));
  const catalog=await (await fetch(origin+'/api/order/catalog')).json();
  const core=catalog.subjects.filter(s=>s.group==='core').map(s=>s.id);
  assert.deepEqual(receipt.config.encyclopedia,core);
  assert.ok(core.includes('buddy') && core.includes('petie'));
  assert.deepEqual([receipt.config.humans,receipt.config.otherAnimals,receipt.config.otherDogs,receipt.config.places],[false,false,false,false]);
  console.log(receipt.pages+' pages. Printable '+receipt.printable+'. '+(receipt.issues||[]).join(' '));
  for(const file of ['reading','interior','cover']){
    const response=await fetch(path+'/'+file+'.pdf',{redirect:'error'});
    assert.equal(response.status,200);
    const bytes=Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
    console.log(file+' PDF '+bytes.length+' bytes');
  }
  const images=await evaluate(async()=>{
    const $=sel=>document.querySelector(sel);
    const image=$('#page'),sizes=[];
    $('#next').click();
    await image.decode();
    sizes.push(image.naturalWidth);
    $('#wrap').click();
    await image.decode();
    sizes.push(image.naturalWidth);
    if(document.documentElement.scrollWidth>innerWidth)throw Error('Overflow on phone');
    return sizes;
  });
  assert.ok(images.every(w=>w>=1000));
  await tab('Emulation.setDeviceMetricsOverride',{width:1366,height:860,deviceScaleFactor:1,mobile:false});
  await visit(origin+'/order?return#order='+token);
  assert.equal(await evaluate(async()=>{
    const start=performance.now();
    while(!document.querySelector('#reader:not([hidden]) #page')?.naturalWidth){
      if(performance.now()-start>5000)throw Error('Reopening a proof failed');
      await new Promise(requestAnimationFrame);
    }
    return document.documentElement.scrollWidth===innerWidth;
  }),true);
  console.log('Passed mobile proof, cover and desktop private link.');
});
