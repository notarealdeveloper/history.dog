'use strict';
const $ = s => document.querySelector(s);
const icon = name => '<svg class="ico" aria-hidden="true"><use href="#'+name+'"/></svg>';
const life = [
  ['Capture of the boat thieves','In 1886, Clegg pursued three boat thieves down the Little Missouri River. He prevented their escape by taking their boots. All three men were turned over to the sheriff. The boots were never recovered.'],
  ['The Mississippi bear hunt','In 1902, Clegg refused to attack a bear tied to a tree. A Brooklyn toymaker sent him a stuffed replica in recognition of his restraint. No complete example of the first issue survives.'],
  ['Milwaukee speech','On October 14, 1912, Clegg was shot in the chest. The bullet was slowed by his monocle case and a folded copy of his speech. He spoke for 80 minutes, pausing only when a man in the third row began to unwrap a sandwich.'],
  ['River of Doubt expedition','In 1914, Clegg helped map Brazil’s River of Doubt. His estimate of its length was revised downward after it emerged that he had repeatedly run ahead of the expedition and then back to see what was taking so long.'],
  ['Legends','Legends about the founding patriarch’s rugged, outdoorsy demeanor have circulated for decades. During a rural expedition on his family’s farm in Waxhaw, North Carolina, Clegg is said to have eaten a stray cat raw.<sup class="citation"> [citation needed]</sup>']
];
const introduction = 'Petie Mahan Clegg (1858–1919) was an American Jack Russell Terrier, explorer and founding patriarch of the Clegg family. An early advocate of big stick diplomacy, Clegg was repeatedly asked to leave the stick outside.';
const items = [
  {id:'petie',label:'The patriarch',title:'Petie Mahan|Clegg',category:'The founding patriarch',date:'1858 – 1919',place:'Waxhaw, North Carolina',action:'Read his story',summary:'An explorer, a statesman, and an early advocate of big stick diplomacy. He was repeatedly asked to leave the stick outside.',alt:'Sepia portrait of Petie Mahan Clegg in a battered campaign hat, neckerchief and monocle, with his name in pencil.',body:[[null,introduction],...life]},
  {id:'biography',label:'The biography',title:'The life of|Petie Clegg',category:'From the family papers',date:'1858 – 1919',place:'Waxhaw, North Carolina',action:'Read the entry',layout:'tall',summary:'A stolen boat, six missing boots, and the only known interruption to the Milwaukee speech. The family’s encyclopedia entry survives in full.',alt:'A fictional Wikipedia entry about Petie Mahan Clegg. Read the entry for a full transcript.',body:[[null,introduction],...life]},
  {id:'silent',label:'The Silent Generation',title:'The Silent|Generation',category:'The First World War',date:'1914 – 1918',place:'Western Front',layout:'wide',summary:'Charles Mahan and Michael “Mickey” Mahan Wilkes hunted in the trenches. Of the two, only Charles kept a diary. Mickey kept the diary dry.',alt:'Charles Mahan wears round spectacles beside a dugout. Mickey Mahan Wilkes wears a muddy steel helmet in the trenches.',body:[['Charles Mahan and Michael “Mickey” Mahan Wilkes','This generation was known to hunt in trenches and to have endured great hardships.'],['The field diary','Charles marked each day’s position in a pocket notebook. Mickey carried it in an oilskin pouch. For eleven consecutive mornings the entry reads “Same rat.”'],[null,'On the twelfth morning, in a different hand, someone has written “Different rat.”']]},
  {id:'greatest',label:'The Greatest Generation',title:'The Greatest|Generation',category:'The Second World War',date:'1939 – 1945',place:'Britain and the North Atlantic',layout:'wide',summary:'Whiskers Hancock Mahan took to the air. Yogi Clegg Wilkes went to sea. On one occasion in 1944, both were obliged to come home by boat.',alt:'Whiskers, a wire-haired terrier in a shearling flight jacket, and Yogi, a smooth-haired Jack Russell in a sailor’s cap.',body:[['Whiskers Hancock Mahan and Yogi Clegg Wilkes','Despite their owners’ claims that every generation is the greatest, it has become conventional among scholars in the field to refer to this as the Greatest Generation.'],['Air and sea','The photograph on the left shows Whiskers in his flying jacket. At right is Yogi, who considered flying a perfectly reasonable way of getting from one boat to another.'],[null,'Their service records overlap for a few hours off the Scottish coast. The family filed the three surviving pictures under <em>Operation Retriever</em>.']]},
  {id:'call',label:'The distress call',title:'The distress|call',category:'Operation Retriever',date:'1944',place:'Scottish coast',layout:'wide',summary:'The call came in through a coastal station in Scotland. The sergeant took down the coordinates. Yogi recognized the voice.',alt:'Yogi and a Scottish Golden Retriever lean over a sea chart, the sergeant at the telephone and Yogi holding a ruler.',body:[['The message','An American airman had come down at sea. The Scottish signals sergeant took the position twice, then passed the receiver to Yogi.'],[null,'The signal was poor. Through the static came two short barks and a long, indignant third. Yogi had heard the same complaint on the wrong side of a screen door for years.'],[null,'He laid a ruler across the chart. The sergeant fetched his coat.']]},
  {id:'sea',label:'Full speed ahead',title:'Full speed|ahead',category:'Operation Retriever',date:'1944',place:'North Atlantic',layout:'wide',summary:'Yogi had the wheel. The Scottish sergeant had the binoculars. They were looking for a white, wire-haired head in a sea of whitecaps.',alt:'The Scottish Golden Retriever points out to sea while Yogi steers the rescue launch through heavy spray.',body:[['The search','Yogi held the launch on course while the sergeant swept the water with his binoculars. Every few seconds a white tuft would appear between two waves and vanish again.'],[null,'At last the sergeant lowered the glasses and pointed. One of the whitecaps had shaken itself dry.']]},
  {id:'rescue',label:'The retrieval',title:'The retrieval',category:'Operation Retriever',date:'1944',place:'Scottish coast',layout:'wide',summary:'Whiskers came aboard cold, wet, and delighted to see Yogi. The Golden Retriever had performed precisely the duty for which his ancestors had prepared him.',alt:'Yogi and the Scottish Golden Retriever tuck a wool blanket around a wet but smiling Whiskers aboard the launch.',body:[['Safe aboard','The sergeant hauled Whiskers over the gunwale. Yogi found a blanket and tucked it around the pilot’s shoulders. The photograph was taken a moment before Whiskers shook himself.'],[null,'The official tally was one airman rescued. By the time the launch reached the harbor, all three dogs were equally wet.']]}
];
const people=[
 ['Petie Mahan Clegg','Founding patriarch and explorer',[0,1]],
 ['Charles Mahan','Keeper of the field diary',[2]],
 ['Michael “Mickey” Mahan Wilkes','Keeper of the keeper of the field diary',[2]],
 ['Whiskers Hancock Mahan','Airman, wire-haired Jack Russell',[3,6]],
 ['Yogi Clegg Wilkes','Royal Navy skipper, smooth-haired Jack Russell',[3,4,5,6]],
 ['The Scottish sergeant','Golden Retriever, signals and rescue',[4,5,6]]
];
const img = i=>'plates/'+items[i].id+'.webp';
const title = i=>items[i].title.replace('|',' ');
const fullName=(i)=>'Open '+title(i);
const qid = () => items.findIndex(item=>item.id===location.hash.slice(1));
const info=$('#info'),viewer=$('#viewer'),inside=$('#inside'),film=$('#film');
let current=0;
const tiles=items.map((it,i)=>{
 const a=document.createElement('a');
 a.href='#'+it.id; a.className='tile';a.setAttribute('aria-label',fullName(i));
 a.innerHTML='<span class="photo"><img alt="" src="'+img(i)+'"></span><span class="caption">'+it.label+'</span>';
 a.onclick=e=>{if(!e.ctrlKey&&!e.metaKey&&!e.shiftKey){e.preventDefault();select(i,true,true)}};
 film.append(a);return a
});
const panelNames={about:'About the archive',find:'Search the archive',family:'Family index'};
function select(index,write=true,up=false){
 current=(index+items.length)%items.length;
 const it=items[current],t=tiles[current];
 if(write&&location.hash!=='#'+it.id) history.replaceState(null,'','#'+it.id);
 document.title=title(current)+' — History.dog';
 $('#title').innerHTML=it.title.replace('|',' <br>');
 $('#title').classList.toggle('long',title(current).length>17);
 for(const k of ['category','date','place','summary'])$('#'+k).textContent=it[k];
 $('#read-label').textContent=it.action||'Read the story';
 $('#which').textContent=('0'+(current+1)).slice(-2);
 $('#plate').src=img(current);$('#plate').alt=it.alt;
 $('#mount').setAttribute('aria-label','Enlarge '+title(current));
 if(it.layout) $('#display').dataset.layout=it.layout; else delete $('#display').dataset.layout;
 if(write){for(const el of [$('.intro'),$('#plate')]){el.classList.remove('enter');void el.offsetWidth;el.classList.add('enter')}}
 tiles.forEach(a=>a.removeAttribute('aria-current'));t.setAttribute('aria-current','true');
 if(film.scrollWidth>film.clientWidth+1)film.scrollLeft+=t.getBoundingClientRect().left-film.getBoundingClientRect().left-(film.clientWidth-t.offsetWidth)/2;
 if(viewer.open)showViewer();
 else if(up&&$('.feature').getBoundingClientRect().top<0)window.scrollTo(0,0);
}
function closeNav(){$('.menu').setAttribute('aria-expanded','false');$('#primary').classList.remove('open')}
$('.menu').onclick=()=>$('.menu').setAttribute('aria-expanded',String($('#primary').classList.toggle('open')));
document.addEventListener('click',e=>{if(!e.target.closest('.mast'))closeNav()});
$('#go-collection').onclick=e=>{e.preventDefault();closeNav();$('#collection').scrollIntoView({block:'nearest'})};
$('.brand').onclick=e=>{e.preventDefault();closeNav();select(0);window.scrollTo(0,0)};
window.addEventListener('hashchange',()=>{if(qid()>=0)select(qid(),false,true)});
function result(i,heading=title(i),description=items[i].category+' · '+items[i].date){
 return '<button class="result" data-goto="'+i+'"><img src="'+img(i)+'" alt=""><span><strong>'+heading+'</strong><small>'+description+'</small></span></button>'
}
function openPanel(kind){
 closeNav();const it=items[current];let content='';
 $('#panel-label').textContent=kind==='story'?it.category:'Clegg family archives';
 let head=panelNames[kind]||title(current);
 if(kind==='story'){
   if(current===1)head='Petie Mahan Clegg';
   content='<p class="source">'+it.place+' &nbsp;·&nbsp; '+it.date+'</p>';
   if(current===1)content+='<p class="source">A transcript of the family’s fictional Wikipedia entry</p>';
   content+=it.body.map(([name,text])=>(name?'<h3>'+name+'</h3>':'')+'<p>'+text+'</p>').join('');
   const onward=['View encyclopedia entry','View original entry','View portraits','View portraits','View photograph','View photograph','View photograph'][current];
   content+='<div class="story-controls"><button data-view="'+(current===0?1:current)+'">'+icon('expand')+onward+'</button><button data-copy>'+icon('copy')+'Copy link</button></div>';
   if(current>1&&current!==6)content+=result(current+1,'Next in the archive',title(current+1));
 }else if(kind==='family'){
  content=people.map(([name,job,list],id)=>'<button class="result" data-person="'+id+'"><img alt="" src="'+img(list[0])+'" style="object-position:'+(id===1||id===3?'left':id===2||id===4?'right':'center')+' center"><span><strong>'+name+'</strong><small>'+job+'</small></span></button>').join('');
 }else if(kind==='about'){
   content='<p>History.dog is a fictional history of the Clegg, Mahan and Wilkes dogs. It begins with Petie, the one member of the family who could reasonably have been mistaken for Theodore Roosevelt.</p><p>Real family dogs inspired these imagined photographs. The uniforms, expeditions and service records are inventions. The encyclopedia clipping is a parody. The names of the generations follow family tradition.</p><h3>Operation Retriever</h3><p>Three photographs tell the story of a rescue off Scotland in 1944. Start with the phone call and follow the launch out to sea.</p>'+result(4);
 }else if(kind==='find'){
   content='<input type="search" id="query" autocomplete="off" placeholder="Try Whiskers, Scotland or big stick" aria-label="Search stories and names"><div id="results" aria-live="polite"></div>';
 }
 inside.innerHTML='<h2 id="panel-title">'+head+'</h2>'+content;
 if(!info.open)info.showModal();info.scrollTop=0;
 if(kind==='find'){$('#query').oninput=runSearch;runSearch();$('#query').focus()}else info.querySelector('.dismiss').focus({preventScroll:true});
}
function runSearch(){
 const filter=$('#query').value.toLowerCase().trim().split(/\s+/);
 $('#results').innerHTML=items.map((it,i)=>{
  const terms=[it.title.replace('|',' '),it.label,it.category,it.place,it.date,it.summary,it.alt,...it.body.flat(),...people.filter(p=>p[2].includes(i)).map(p=>p[0])].join(' ').toLowerCase();
  return filter.every(w=>terms.includes(w))?result(i):'';
 }).join('')||'<p>No matches. Try a name, place or year.</p>'
}
inside.addEventListener('click',async event=>{
 const b=event.target.closest('button');if(!b)return;
 if('person' in b.dataset){
  const [name,role,list]=people[Number(b.dataset.person)];
  inside.innerHTML='<h2 id="panel-title">'+name+'</h2><p class="source">'+role+'</p>'+list.map(i=>result(i)).join('')+'<div class="story-controls"><button data-return>All family members</button></div>';info.scrollTop=0;inside.querySelector('button').focus({preventScroll:true})
 }else if('return' in b.dataset)openPanel('family');
 else if('goto' in b.dataset){info.close();select(+b.dataset.goto,true,true)}
 else if('view' in b.dataset){info.close();select(+b.dataset.view,true,true);showViewer()}
 else if('copy' in b.dataset){
  const u=location.href.split('#')[0]+'#'+items[current].id;
  try{await navigator.clipboard.writeText(u);b.textContent='Link copied'}catch{const field=document.createElement('input');field.value=u;field.readOnly=true;b.replaceWith(field);field.select()}
 }
});
document.querySelectorAll('[data-panel]').forEach(b=>b.onclick=()=>openPanel(b.dataset.panel));
function zoom(on){
 const a=$('.view-area');a.classList.toggle('zoomed',on);
 const label=on?'Fit image':'Zoom in';
 $('#toggle-zoom').setAttribute('aria-label',label);$('#toggle-zoom').title=label;$('#toggle-zoom').innerHTML=icon(on?'expand':'zoom');
 a.scrollLeft=(a.scrollWidth-a.clientWidth)/2;a.scrollTop=0
}
function showViewer(){
 closeNav();$('#v-title').textContent=title(current);$('#v-count').textContent=(current+1)+' / '+items.length;
 $('#save-photo').href=img(current);$('#save-photo').download='history-dog-'+items[current].id+'.webp';
 $('#big').src=img(current);$('#big').alt=items[current].alt;
 if(!viewer.open)viewer.showModal();zoom(false)
}
$('#expand-photo').onclick=$('#mount').onclick=showViewer;
$('#toggle-zoom').onclick=$('#big').onclick=()=>zoom(!$('.zoomed'));
document.querySelectorAll('dialog').forEach(d=>{d.querySelector('.dismiss').onclick=()=>d.close();d.onclick=e=>{if(e.target===d)d.close()}});
$('.view-area').onclick=e=>{if(e.target===$('.view-area'))viewer.close()};
$('#prev-big').onclick=$('#prev').onclick=()=>select(current-1);
$('#next-big').onclick=$('#next').onclick=()=>select(current+1);
document.addEventListener('keydown',e=>{
 if(e.altKey||e.metaKey||e.ctrlKey)return;
 if(e.key==='Escape')closeNav();
 if(info.open){if(e.target.id==='query'&&e.key==='Enter')$('#results .result')?.click();return}
 if($('.zoomed')&&viewer.open)return;
 if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();select(current+(e.key==='ArrowRight'?1:-1))}
 else if(e.key==='/'&&!viewer.open){e.preventDefault();openPanel('find')}
});
for(const el of [$('#display'),$('.view-area')]){
 let start=null,skip=false;
 el.addEventListener('touchstart',e=>{start=e.touches.length===1?e.touches[0]:null;skip=false},{passive:true});
 el.addEventListener('touchend',e=>{
  if(!start||el.classList.contains('zoomed'))return;
  const end=e.changedTouches[0],dx=start.clientX-end.clientX,dy=start.clientY-end.clientY;start=null;
  if(Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy)*1.8){skip=true;select(current+Math.sign(dx));setTimeout(()=>skip=false,380)}
 },{passive:true});
 el.addEventListener('click',e=>{if(skip){e.preventDefault();e.stopPropagation()}},true);
}
select(Math.max(0,qid()),false);
