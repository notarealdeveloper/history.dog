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
const petieDates = $('#date').textContent;
const introduction = 'Petie Mahan Clegg was an American Jack Russell Terrier, explorer and founding patriarch of The Russell Dynasty. An early advocate of big stick diplomacy, Clegg was repeatedly asked to leave the stick outside.';
const items = [
  {id:'petie',label:'The patriarch',title:'Petie Mahan|Clegg',category:'The Founding Patriarch',date:petieDates,place:'Waxhaw, North Carolina',action:'Read his story',summary:$('#summary').textContent,alt:'Sepia portrait of Petie Mahan Clegg in a battered campaign hat, neckerchief and monocle, with his name in pencil.'},
  {id:'biography',label:'The biography',title:'The life of|Petie Clegg',category:'From the family papers',date:petieDates,place:'New York City',action:'Read the entry',layout:'tall',summary:'Anyone who heard Petie tell a hunting story would have put his childhood home on a farm near Waxhaw. One lady thought to ask who let him out at five in the morning.',alt:'A fictional Wikipedia entry about Petie Mahan Clegg. Read the entry for a full transcript.'},
  {id:'silent',label:'The Silent Generation',title:'The Silent|Generation',category:'The First World War',date:'1914 – 1918',place:'Western Front',layout:'wide',summary:'Charles Mahan and Michael “Mickey” Mahan Wilkes hunted in the trenches. Famous for their war diaries, this generation endured hardships unknown to future generations.',alt:'Charles Mahan wears round spectacles beside a dugout. Mickey Mahan Wilkes wears a muddy steel helmet in the trenches.'},
  {id:'greatest',label:'The Greatest Generation',title:'The Greatest|Generation',category:'The Second World War',date:'1939 – 1945',place:'Britain and the North Atlantic',layout:'wide',summary:'Whiskers Hancock Mahan took to the air. His brother Yogi Clegg Wilkes went to sea. In 1944 Yogi and Captain Buddy Tillotson set out to rescue Whiskers.',alt:'Whiskers, a wire-haired terrier in a shearling flight jacket, and Yogi, a smooth-haired Jack Russell in a sailor’s cap.'},
  {id:'call',label:'The distress call',title:'The distress|call',category:'Operation Retriever',date:'1944',place:'Scottish coast',layout:'wide',summary:"The Greatest Generation planning Operation Retriever.",alt:'Captain Buddy Tillotson takes a call while Yogi lays a ruler across a sea chart.'},
  {id:'sea',label:'Full speed ahead',title:'Full speed|ahead',category:'Operation Retriever',date:'1944',place:'North Atlantic',layout:'wide',summary:"Yogi C. Wilkes and Captain Buddy Tillotson en route to the retrieval of Whiskers Hancock Mahan.",alt:'Captain Tillotson points out to sea while Yogi steers the rescue launch through heavy spray.'},
  {id:'rescue',label:'The retrieval',title:'The retrieval',category:'Operation Retriever',date:'1944',place:'Scottish coast',layout:'wide',summary:'Mission accomplished. Captain Buddy Tillotson was promoted for leading this mission, granting him the prestigious title of "Golden Retriever."',alt:'Yogi and Captain Tillotson tuck a blanket around a wet but smiling Whiskers Hancock Mahan.'}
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
function select(index,write=true,up=false){
 current=(index+items.length)%items.length;
 const it=items[current],t=tiles[current];
 if(write&&location.hash!=='#'+it.id) history.replaceState(null,'','#'+it.id);
 document.title=title(current)+' — History.dog';
 $('#title').innerHTML=it.title.replace('|',' <br>');
 $('#title').classList.toggle('long',title(current).length>17);
 for(const k of ['category','date','place','summary'])$('#'+k).textContent=it[k];
 $('.facts').classList.toggle('lifespan',it.date===petieDates);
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
const people = Object.entries(family);
const papers = Object.entries(stories);
const withSource = id=>people.filter(([,dog])=>dog.sources.includes(id));
const readingLink = id=>'#'+(stories[id].caption?'story/':'')+id;
const paperLink = id=>'<a href="'+readingLink(id)+'">'+stories[id].title+'</a>';
const wikiLink = ([key,dog])=>'<a href="wiki/'+key+'.html">'+dog.name+'</a>';

// The first paper of each era opens that part of the archive.
const openers=papers.filter(([,paper],i)=>paper.era && paper.era!==papers[i-1]?.[1].era);
$('#eras').innerHTML=openers.map(([id,paper])=>
 '<li><a href="'+readingLink(id)+'">'+paper.era+'</a></li>').join('');

function paperIndex(section){
 const groups=new Map();
 for(const [id,paper] of papers){
  if(paper.caption || (section && paper.section!==section))continue;
  const name=family[paper.owner||id]?.name || paper.section;
  if(!groups.has(name))groups.set(name,{section:paper.section,links:[]});
  groups.get(name).links.push(paperLink(id));
 }
 groups.get(stories.comics.section)?.links.push('<a href="wiki/index.html">The family encyclopedia</a>');
 return [...groups].map(([name,group])=>{
   const label=section?'':'<small>'+(name===group.section?'The Russell Dynasty':group.section)+'</small>';
   return '<div>'+label+'<h3 class="papers-by">'+name+'</h3>'+group.links.join('')+'</div>';
 }).join('');
}
$('#paper-index').innerHTML=paperIndex();
$('#total').textContent=String(items.length).padStart(2,'0');

// The shelf and the reader follow the same page order as the book.
const comicPages=stories.comics?.pages || [];
if(comicPages.length){
 $('#comic-title').textContent=stories.comics.title;
 const grid=$('.comic-grid');
 for(const page of comicPages){
  const link=document.createElement('a');
  link.href='#comics/'+page.id;
  const image=document.createElement('img');
  image.loading='lazy';image.alt='';image.src='comics/'+page.id+'.png';
  if(page.aspectRatio)image.style.aspectRatio=page.aspectRatio;
  const frame=document.createElement('div');
  frame.append(image);
  const name=document.createElement('span');
  name.textContent=page.title;
  link.append(frame,name);grid.append(link);
 }
 $('#comic-shelf').hidden=false;
}

function result(i,heading=title(i),description=items[i].category+' · '+items[i].date){
 return '<button class="result" data-goto="'+i+'"><img src="'+img(i)+'" alt=""><span><strong>'+heading+'</strong><small>'+description+'</small></span></button>'
}
function reading(id){
 const story=stories[id];
 const index=items.findIndex(it=>it.id===id);
 const it=items[index];
 const owner=family[story.owner];
 $('#panel-label').textContent=story.section;
 const era=openers.findIndex(([key])=>key===id);
 let html='';
 if(era>=0){
  $('#panel-label').textContent='The Russell Dynasty';
  html='<div class="era-heading" style="counter-reset:era '+(era+1)+'">'+story.era+'</div>';
 }
 html+='<h2 id="panel-title">'+story.title+'</h2>';
 if(owner && story.owner!==id)html+='<p class="source">'+wikiLink([story.owner,owner])+' · Correspondence</p>';
 if(story.card)html+=story.card;
 if(story.snapshots){
  html+='<div class="snapshots">';
  for(const photo of story.snapshots){
   const path='plates/'+photo.file;
   html+='<a href="'+path+'" target="_blank" rel="noopener"><img src="'+path+'" alt="'+photo.alt+'"></a>';
  }
  html+='</div>';
 }
 if(it)html+='<p class="source">'+it.place+' &nbsp;·&nbsp; '+it.date+'</p><p class="source">'+story.caption+'</p>';
 html+=story.html;
 if(id==='biography'){
  html+='<details><summary>Transcript of the original encyclopedia clipping</summary><p>'+introduction+'</p>';
  for(const [heading,text] of life)html+='<h3>'+heading+'</h3><p>'+text+'</p>';
  html+='</details>';
 }
 if(it)html+=paperIndex(story.section);
 else if(owner){
  html+='<h3 class="papers-by">'+owner.name+'</h3>';
  html+=papers.filter(([key,entry])=>key!==id && entry.owner===story.owner).map(([key])=>paperLink(key)).join('');
 }
 const profiles=withSource(id);
 if(profiles.length)html+='<h3>Family encyclopedia</h3><p>'+profiles.map(wikiLink).join(' · ')+'</p>';
 html+='<div class="story-controls">';
 if(it)html+='<button data-view="'+index+'">'+icon('expand')+'View image</button>';
 else if(story.section===stories.silent.section){
  html+='<a href="#story/silent">The Silent Generation</a>';
  if(id==='charles')html+='<a href="#mickey">Next · '+family.mickey.name+'</a>';
 }
 else if(id==='comics')html+='<a href="wiki/index.html">The family encyclopedia</a>';
 html+='<button data-copy>'+icon('copy')+'Copy link</button></div>';
 if(id==='album')html+=result(0,'Next in the archive',title(0));
 if(it && index+1<items.length)html+=result(index+1,'Next in the archive',title(index+1));
 else if(it || story.snapshots){
  const next=papers[papers.findIndex(([key])=>key===id)+1];
  if(next)html+='<a class="result" href="'+readingLink(next[0])+'">'+icon('book')+'<span><strong>Next · '+next[1].section+'</strong><small>'+next[1].title+'</small></span></a>';
 }
 return html;
}
function openPanel(kind,id){
 closeNav();
 $('#panel-label').textContent='The Russell Dynasty';
 let content='';
 if(kind==='story'){
   content=reading(id);
 }else if(kind==='about'){
   content='<h2 id="panel-title">About the archive</h2><p>'+$('#archive-name').textContent+' is the home of <em>The Russell Dynasty</em>.</p><p>Dogs often change their names to the name of a human for “professional reasons.” This accounts for the six surnames on the door. Every member of the dynasty is a Russell.</p><p>The story begins with Petie, the one member of the family who could reasonably have been mistaken for Theodore Roosevelt.</p><p>Real family dogs inspired these imagined photographs. The uniforms, expeditions and service records are inventions. The <a href="wiki/index.html">family encyclopedia</a> is a parody. The names of the generations follow family tradition.</p><h3>Operation Retriever</h3><p>Three photographs tell the story of a rescue off Scotland in 1944. Start with the phone call and follow the launch out to sea.</p>'+result(items.findIndex(it=>it.id==='call'));
 }else if(kind==='find'){
   content='<h2 id="panel-title">Search the archive</h2><input type="search" id="query" autocomplete="off" placeholder="Try Whiskers, Scotland or big stick" aria-label="Search stories and names"><div id="results" aria-live="polite"></div>';
 }
 inside.innerHTML=content;
 if(!info.open)info.showModal();
 info.scrollTop=0;
 document.title=$('#panel-title').textContent+' — History.dog';
 if(kind==='find'){$('#query').oninput=runSearch;runSearch();$('#query').focus()}
 else info.querySelector('.dismiss').focus({preventScroll:true});
}
function runSearch(){
 const normalize=text=>text.toLowerCase().replace(/[’‘]/g,"'").replace(/[“”"]/g,'');
 const words=normalize($('#query').value).trim().split(/\s+/);
 const matches=text=>words.every(w=>normalize(text).includes(w));
 const named=dog=>matches([dog.name,dog.facts['Also known as']].join(' '));
 let results='';
 for(const [key,dog] of people.slice().sort(([,a],[,b])=>named(b)-named(a))){
  const text=[dog.name,dog.role,...Object.values(dog.facts),dog.lead,...Object.entries(dog.sections).flat()].join(' ');
  if(matches(text))results+='<a class="result" href="wiki/'+key+'.html"><span><strong>'+dog.name+'</strong><small>Family encyclopedia · '+dog.role+'</small></span></a>';
 }
 for(const [id,paper] of papers){
  const plate=items.find(it=>it.id===id);
  const text=[paper.title,paper.era,paper.section,paper.caption,paper.html.replace(/<[^>]*>/g,' '),
   ...(paper.snapshots||[]).map(photo=>photo.alt),...Object.values(plate||{}),...withSource(id).map(([,dog])=>dog.name)].join(' ');
  if(matches(text))results+='<a class="result" href="'+readingLink(id)+'">'+(plate?'<img src="plates/'+id+'.webp" alt="">':icon('book'))+'<span><strong>'+paper.title+'</strong><small>'+paper.section+(plate?' · '+plate.label:'')+'</small></span></a>';
 }
 $('#results').innerHTML=results||'<p>No matches. Try a name, place or year.</p>';
}
function route(){
 const hash=location.hash.slice(1);
 const page=comicPages.findIndex(entry=>hash==='comics/'+entry.id);
 const id=page>=0?'comics':hash.replace(/^story\//,'');
 if(hash==='find'){openPanel('find');return}
 if(page>=0 || (Object.hasOwn(stories,id) && readingLink(id)===location.hash)){
  const paper=stories[id];
  const index=items.findIndex(it=>it.id===id || (!paper.caption && stories[it.id].section===paper.section));
  if(index>=0)select(index,false);
  openPanel('story',id);
  if(page>=0){
   const section=inside.querySelectorAll('.comic-page')[page];
   section.querySelector('a,button').focus({preventScroll:true});
   section.scrollIntoView({block:'start'});
  }
 }else{
  if(info.open)info.close();
  select(Math.max(0,qid()),false);
 }
}
window.addEventListener('hashchange',route);
info.addEventListener('close',()=>{
 if(info.open)return;
 document.title=title(current)+' — History.dog';
 if(qid()<0)history.replaceState(null,'','#'+items[current].id);
});
inside.addEventListener('click',async event=>{
 const b=event.target.closest('button');if(!b)return;
 if('goto' in b.dataset){info.close();select(+b.dataset.goto,true,true)}
 else if('view' in b.dataset){info.close();select(+b.dataset.view,true,true);showViewer()}
 else if(b.matches('.comic-page>button')){
  const dialog=$('#comic-viewer');
  dialog.querySelector('.comic-art').replaceChildren(b.querySelector('img').cloneNode());
  dialog.showModal();
 }
 else if('copy' in b.dataset){
  const u=location.href;
  try{await navigator.clipboard.writeText(u);b.textContent='Link copied'}catch{const field=document.createElement('input');field.value=u;field.readOnly=true;b.replaceWith(field);field.select()}
 }
});
document.querySelectorAll('[data-panel]').forEach(b=>b.onclick=()=>{
 if(b.dataset.panel==='story')location.hash=readingLink(items[current].id);
 else openPanel(b.dataset.panel);
});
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
select(0,false);
route();
