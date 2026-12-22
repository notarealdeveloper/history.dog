import {money,format,personal} from './order-plan.js';

const $ = selector=>document.querySelector(selector);
const shipping=$('#shipping');
const checkout=$('#payment');
const support=$('#support');
const titles={
  queued:'Your edition is in line', building:'Making your book', ready:'Your proof is ready',
  failed:'We couldn’t finish this proof', checkout:'Your checkout', paid:'Payment received',
  printing:'At the printer', shipped:'On the way', refunded:'Payment refunded', problem:'Your order needs attention'
};

function text(tag,content) {
  const el=document.createElement(tag);
  el.textContent=content;
  return el;
}

function receipt(order,catalog) {
  const {config,number,delivery,totalCents,tracking}=order;
  $('#order-number').textContent=number?'Order '+number:'The Russell Dynasty';
  $('#receipt').replaceChildren(text('strong',config.quantity+(config.quantity===1?' copy':' copies')+
    (order.pages?' · '+order.pages+' pages':'')),text('p',format(config)));
  if(Number.isFinite(totalCents)) {
    const sandbox=(order.mode ?? catalog.mode)==='sandbox';
    if(sandbox) $('#receipt').append(text('strong','Test order · No charge or shipment'));
    const label=order.status==='refunded'?'Refunded':order.status==='checkout'?'Total':'Paid';
    $('#receipt').append(text('p',(sandbox?'Simulated total':label)+' '+money(totalCents)));
  }
  if(delivery && order.production!=='DELIVERED') $('#receipt').append(text('p','Estimated delivery '+delivery));
  for(const record of tracking || []){
    const url=typeof record==='string'?record:record.url;
    const title='Track shipment'+(record.id?' · '+record.id:'');
    if(!/^https:\/\//i.test(url)){
      if(record.id) $('#receipt').append(text('p','Tracking number '+record.id));
      continue;
    }
    const link=text('a',title);
    link.className='text-link';
    link.href=url;
    link.rel='noreferrer noopener';
    link.target='_blank';
    $('#receipt').append(link);
  }
  const details=$('#configuration');
  details.replaceChildren();
  function field(label,value) {
    if(!value) return;
    details.append(text('strong',label),text('p',value));
  }
  // Older receipts can omit individual sections of the manuscript.
  const sections={narrative:'The historical narrative',photographs:'Photographs and illustrations',
    diaries:'Diaries and personal correspondence',comics:'Archie’s comics'};
  const parts=Object.keys(sections).filter(k=>config[k]!==false).map(k=>sections[k]);
  field('Contents',parts.join(' · '));
  const names=new Map(catalog.subjects.map(({id,name})=>[id,name]));
  field('Encyclopedia',config.encyclopedia.map(id=>names.get(id) || id).join(', '));
  field('Cover',catalog.covers.find(c=>c.id===config.cover)?.name || config.cover);
  for(const key of personal) field(key[0].toUpperCase()+key.slice(1),config[key]);
  field('Edition date',order.editionDate || order.date);
  if(order.expires) field('Private link expires',new Date(order.expires).toLocaleString());
}

function openProof(order) {
  let current=1;
  const page=$('#page');
  const number=$('#page-number');
  const canvas=$('.canvas');
  const cover=$('#wrap');
  const zoom=$('#zoom');
  const pdf=$('#pdf');
  const count=order.pages;
  const path='/api/order/'+encodeURIComponent(order.token);
  const file=order.files.reading;
  const readable=new URL(file,location.origin);
  pdf.hidden=readable.origin!==location.origin;
  if(!pdf.hidden) pdf.href=readable.href;
  $('#reader').hidden=false;
  cover.hidden=!order.files.cover;
  number.replaceChildren();
  for(let n=1;n<=count;n++)number.add(new Option('Page '+n+' of '+count,n));

  function magnify(enlarge) {
    canvas.classList.toggle('zoomed',enlarge);
    zoom.textContent=enlarge?'Fit page':'Zoom in';
    canvas.scrollLeft=enlarge?(canvas.scrollWidth-canvas.clientWidth)/2:0;
    canvas.scrollTop=0;
  }

  function turn(n) {
    const wrap=n==='cover';
    if(!wrap && (n<1 || n>count))return;
    if(!wrap)current=n;
    page.alt=wrap?'Back cover, spine and front cover':'Page '+n+' of The Russell Dynasty';
    canvas.querySelector('.alert')?.remove();
    page.hidden=false;
    page.src=path+'/page/'+n;
    cover.textContent=wrap?'Back to pages':'See cover & spine';
    cover.setAttribute('aria-pressed',String(wrap));
    $('#previous').disabled=wrap || n===1;
    $('#next').disabled=wrap || n===count;
    number.value=current;
    number.disabled=wrap;
    magnify(false);
  }

  function scrollToPage(n) {
    turn(n);
    $('#reader').scrollIntoView({block:'start'});
  }
  page.onerror=()=>{
    if(!page.hasAttribute('src'))return;
    page.hidden=true;
    const message=text('p','Unable to display this page. Refresh the order or download the PDF.');
    message.className='alert';
    canvas.append(message);
  };
  $('#next').onclick=()=>turn(current+1);
  $('#previous').onclick=()=>turn(current-1);
  number.onchange=()=>turn(Number(number.value));
  zoom.onclick=page.onclick=()=>magnify(!canvas.classList.contains('zoomed'));
  cover.onclick=()=>turn(number.disabled?current:'cover');
  $('#reader').onkeydown=e=>{
    if(e.target===number || number.disabled || canvas.classList.contains('zoomed'))return;
    if(e.key==='ArrowLeft')turn(current-1);
    if(e.key==='ArrowRight')turn(current+1);
  };
  const list=$('#reader .contents');
  list.replaceChildren();
  for(const item of order.toc || []){
    const li=document.createElement('li');
    const button=document.createElement('button');
    button.type='button';
    button.append(text('span',item.title),text('span',item.page));
    button.onclick=()=>scrollToPage(item.page);
    li.append(button);
    list.append(li);
  }
  list.parentElement.hidden=!list.childElementCount;
  turn(order.files.cover && ['paid','printing','shipped','refunded'].includes(order.status)?'cover':1);
}

// ISO 3166-1 alpha-2 codes. Lulu still checks service for the exact address.
const destinations='AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' ');
const territory=new Intl.DisplayNames(['en'],{type:'region'});
const countries=shipping.elements.country_code;
for(const code of destinations.sort((a,b)=>territory.of(a).localeCompare(territory.of(b))))
  countries.add(new Option(territory.of(code),code));
countries.value='US';

function wait(button,title) {
  const previous=button.textContent;
  button.disabled=true;
  button.textContent=title;
  return ()=>{button.disabled=false;button.textContent=previous;};
}

let revision=0;
async function stripeCheckout(api,token,choice) {
  const seq=revision;
  const {url}=await api(token+'/checkout',choice);
  if(seq!==revision)return;
  if(new URL(url).origin!=='https://checkout.stripe.com')throw Error('Please refresh the order before continuing.');
  location.assign(url);
}

function quotes(order,catalog,api) {
  const error=$('#payment-error');
  const token=encodeURIComponent(order.token);
  const send=shipping.querySelector('button');
  const pay=checkout.querySelector('button');
  const {mode}=catalog;
  const sandbox=mode==='sandbox';
  $('#shipping-note').textContent=sandbox?'Sandbox only. Enter a test address and use a Stripe test card.':
    'Lulu uses your address to confirm available delivery methods and the final price.';
  shipping.hidden=false;
  shipping.oninput=()=>{
    revision++;
    checkout.hidden=true;
    checkout.reset();
    error.hidden=true;
  };
  shipping.onsubmit=async event=>{
    event.preventDefault();
    if(send.disabled)return;
    const seq=++revision;
    const {email,...address}=Object.fromEntries(new FormData(shipping));
    const restore=wait(send,'Checking delivery options…');
    error.hidden=true;
    checkout.hidden=true;
    checkout.reset();
    try{
      const {options}=await api(token+'/quote',{address,email,mode});
      if(seq!==revision)return;
      if(!options?.length)throw Error('No shipping methods were found for this address.');
      const rates=$('#rates');
      rates.replaceChildren();
      function update(option) {
        const amounts=$('#amounts');
        amounts.replaceChildren();
        const book=order.config.quantity+(order.config.quantity===1?' book':' books')+' incl. fees';
        for(const [title,cents] of [[book,option.bookCents],['Shipping',option.shippingCents],
          ['Tax',option.taxCents],['Total (USD)',option.totalCents]]){
          amounts.append(text('dt',title),text('dd',money(cents)));
        }
        pay.textContent=(sandbox?'Test checkout · ':'Pay ')+money(option.totalCents)+' with Stripe';
        checkout.querySelector('[type=checkbox]').checked=false;
      }
      for(const [index,option] of options.entries()){
        const radio=document.createElement('input');
        radio.type='radio';
        radio.value=option.id;
        radio.name='method';
        radio.checked=index===0;
        radio.onchange=()=>update(option);
        const label=document.createElement('label');
        label.className='rate';
        const title=text('span',option.name+' · '+money(option.shippingCents));
        if(option.delivery)title.append(text('small','Estimated '+option.delivery));
        label.append(radio,title);
        rates.append(label);
      }
      update(options[0]);
      checkout.hidden=false;
      checkout.scrollIntoView({block:'nearest'});
    }catch(e){
      if(seq===revision){error.hidden=false;error.textContent=e.message;}
    }finally{restore();}
  };
  checkout.onsubmit=async event=>{
    event.preventDefault();
    if(pay.disabled || checkout.hidden)return;
    const option=new FormData(checkout).get('method');
    const restore=wait(pay,'Opening Stripe…');
    const seq=revision;
    error.hidden=true;
    shipping.inert=checkout.inert=true;
    try{
      await stripeCheckout(api,token,{option,mode});
    }catch(e){
      if(seq!==revision)return;
      shipping.inert=checkout.inert=false;
      error.hidden=false;
      error.textContent=e.message;
      restore();
    }
  };
}

function supportMessage(order,api) {
  $('#help').hidden=false;
  support.onsubmit=async event=>{
    event.preventDefault();
    const send=support.querySelector('button');
    if(send.disabled)return;
    const seq=revision;
    const restore=wait(send,'Sending…');
    const result=$('#help-result');
    try{
      await api(encodeURIComponent(order.token)+'/support',{message:support.elements.message.value.trim()});
      if(seq!==revision)return;
      support.reset();
      result.textContent='Your message reached the archive.';
    }catch(e){if(seq===revision)result.textContent=e.message;}
    finally{restore();}
  };
}

export function clearEdition(){
  revision++;
  $('#reader').hidden=true;
  $('#page').removeAttribute('src');
  $('#pdf').removeAttribute('href');
  for(const form of [shipping,checkout,support]){
    form.reset();
    form.inert=false;
    form.querySelector('button').disabled=false;
  }
  shipping.hidden=checkout.hidden=$('#resume').hidden=$('#help').hidden=$('#payment-error').hidden=true;
  countries.value='US';
  $('#help-result').textContent='';
  for(const item of document.querySelectorAll('#edition details')) item.open=false;
}

export function showEdition(order,catalog,api){
  const busy=['queued','building'].includes(order.status);
  const ready=order.status==='ready';
  const title=order.production==='DELIVERED'?'Delivered':titles[order.status] || 'Your order';
  document.title=title+' · history.dog';
  $('#edition-title').textContent=title;
  $('#working').hidden=!busy;
  $('#progress').textContent=ready?'Check the pages, cover and spine before printing. Save your private link to return later.':
    order.message || (busy?'You may return to this page using your private link.':'');
  $('#refresh').hidden=ready;
  $('#change').textContent=busy || ready || order.status==='failed'?'Change choices':'Make another book';
  $('#constraints').textContent=(order.issues || []).join(' ');
  const printable=ready && order.printable && order.files?.reading;
  if(order.files?.reading) openProof(order);
  if(order.config) receipt(order,catalog);
  const open=catalog.ordering && ['sandbox','live'].includes(catalog.mode);
  const resume=$('#resume');
  const previous=order.status==='checkout' && order.mode && order.mode!==catalog.mode;
  resume.hidden=!open || order.status!=='checkout' || !!previous;
  if(previous) $('#progress').textContent=order.mode==='sandbox'?
    'This test checkout has closed. Choose Make another book to place a new order.':
    'Checkout is temporarily unavailable. Please return later or contact the archive.';
  if(!resume.hidden) {
    const {mode}=catalog;
    resume.textContent=mode==='sandbox'?'Resume test checkout':'Resume Stripe checkout';
    resume.disabled=false;
    resume.onclick=async ()=>{
      const seq=revision;
      const restore=wait(resume,'Opening Stripe…');
      const error=$('#payment-error');
      error.hidden=true;
      try{
        await stripeCheckout(api,encodeURIComponent(order.token),{mode});
      }catch(e){
        if(seq!==revision)return;
        error.hidden=false;
        error.textContent=e.message;
        restore();
      }
    };
  }
  if(printable && open) quotes(order,catalog,api);
  else if(ready && !catalog.ordering) $('#constraints').textContent+=' Printed orders are paused. You can download your free reading copy.';
  if(!busy) supportMessage(order,api);
}
