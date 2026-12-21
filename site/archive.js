'use strict';
const $ = s => document.querySelector(s);
const icon = name => '<svg class="ico" aria-hidden="true"><use href="#'+name+'"/></svg>';
const petieDates = $('#date').textContent;
const plates = [
  {id:'petie',label:'The patriarch',title:'Petie Mahan|Clegg',category:'The Founding Patriarch',date:petieDates,place:'Waxhaw, North Carolina',action:'Read his story',summary:$('#summary').textContent,alt:'Sepia portrait of Petie Mahan Clegg in a battered campaign hat, neckerchief and monocle, with his name in pencil.'},
  {id:'biography',label:'The biography',title:'The life of|Petie Clegg',category:'From the family papers',date:petieDates,place:'New York City',action:'Read his story',layout:'tall',summary:'Anyone who heard Petie tell a hunting story would have put his childhood home on a farm near Waxhaw. One lady thought to ask who let him out at five in the morning.',alt:'Petie Mahan Clegg’s entry in the family encyclopedia.'},
  {id:'silent',label:'The Silent Generation',title:'The Silent|Generation',category:'The First World War',date:'1914 – 1918',place:'Western Front',layout:'wide',summary:'Michael “Mickey” Mahan Wilkes and Charles Hancock Mahan hunted in the trenches at the same time. Historians doubt they ever met. Famous for their war diaries, this generation endured hardships unknown to future generations.',alt:'In a reconstruction, Charles Hancock Mahan wears round spectacles beside a dugout. Mickey Mahan Wilkes wears a muddy steel helmet in the trenches.'},
  {id:'greatest',label:'The Greatest Generation',title:'The Greatest|Generation',category:'The Second World War',date:'1939 – 1945',place:'Britain and the North Atlantic',layout:'wide',summary:'Whiskers Hancock Mahan took to the air. His brother Yogi Clegg Wilkes went to sea. In 1944 Yogi and Captain Buddy Tillotson set out to rescue Whiskers.',alt:'Whiskers, a wire-haired terrier in a shearling flight jacket, and Yogi, a smooth-haired Jack Russell in a sailor’s cap.'},
  {id:'call',label:'The distress call',title:'The distress|call',category:'Operation Retriever',date:'1944',place:'Scottish coast',layout:'wide',summary:"The Greatest Generation planning Operation Retriever.",alt:'Captain Buddy Tillotson takes a call while Yogi lays a ruler across a sea chart.'},
  {id:'sea',label:'Full speed ahead',title:'Full speed|ahead',category:'Operation Retriever',date:'1944',place:'North Atlantic',layout:'wide',summary:"Yogi C. Wilkes and Captain Buddy Tillotson en route to the retrieval of Whiskers Hancock Mahan.",alt:'Captain Tillotson points out to sea while Yogi steers the rescue launch through heavy spray.'},
  {id:'rescue',label:'The retrieval',title:'The retrieval',category:'Operation Retriever',date:'1944',place:'Scottish coast',layout:'wide',summary:'Mission accomplished. Captain Buddy Tillotson was promoted for leading this mission, granting him the prestigious title of "Golden Retriever."',alt:'Yogi and Captain Tillotson tuck a blanket around a wet but smiling Whiskers Hancock Mahan.'}
];
const papers = Object.entries(stories);
const openers = papers.filter(([,paper],i)=>paper.era && paper.era!==papers[i-1]?.[1].era);
// An era can open with a photograph or a pair of album prints.
const pairs = {
 millenials:{
  category:family.jack.name+' and '+family.archie.name,
  summary:'Jack often got lost on long walks. Archie, who drew the family’s adventures in Archie Comics, drew Jack a map of the way home.'
 }
};
const items = openers.map(([id,{era,snapshots}])=>snapshots
 ? {id,label:era,title:era.replace(' ','|'),layout:'pair',...pairs[id]}
 : plates.find(plate=>plate.id===id));
const picture = id=>'plates/'+id+(stories[id].article?'.png':'.webp');
function photos(item){
 return stories[item.id].snapshots?.map(({file,alt})=>({src:'plates/'+file,alt}))
     || [{src:picture(item.id),alt:item.alt}];
}
function prints(item,decorative=false){
 return photos(item).map(({src,alt})=>{
  const image=new Image();
  image.src=src;
  image.alt=decorative?'':alt;
  return image;
 });
}
const title = i=>items[i].title.replace('|',' ');
const fullName=(i)=>'Open '+title(i);
// Keep the original photograph bookmarks and the #millenials story address.
const slideLink = item=>stories[item.id].caption?'#'+item.id:'#generation/'+item.id;
const qid = () => items.findIndex(item=>slideLink(item)===location.hash);
const info=$('#info'),viewer=$('#viewer'),inside=$('#inside'),film=$('#film');
let current=0;
const tiles=items.map((it,i)=>{
 const a=document.createElement('a');
 a.href=slideLink(it); a.className='tile';a.setAttribute('aria-label',fullName(i));
 a.innerHTML='<span class="photo"></span><span class="caption">'+it.label+'</span>';
 a.firstElementChild.append(...prints(it,true));
 a.onclick=e=>{if(!e.ctrlKey&&!e.metaKey&&!e.shiftKey){e.preventDefault();select(i,true,true)}};
 film.append(a);return a
});
function select(index,write=true,up=false){
 current=(index+items.length)%items.length;
 const it=items[current],t=tiles[current];
 if(write&&location.hash!==slideLink(it))history.replaceState(null,'',slideLink(it));
 document.title=title(current)+' — History.dog';
 $('#title').innerHTML=it.title.replace('|',' <br>');
 $('#title').classList.toggle('long',title(current).length>17);
 for(const k of ['category','date','place','summary'])$('#'+k).textContent=it[k]||'';
 $('.facts').hidden=!it.date;
 $('.facts').classList.toggle('lifespan',it.date===petieDates);
 $('#read-label').textContent=it.action||'Read the story';
 $('#which').textContent=('0'+(current+1)).slice(-2);
 $('#plate').replaceChildren(...prints(it));
 $('#mount').setAttribute('aria-label','Enlarge '+title(current));
 if(it.layout) $('#display').dataset.layout=it.layout; else delete $('#display').dataset.layout;
 if(write){for(const el of [$('.intro'),$('#plate')]){el.classList.remove('enter');void el.offsetWidth;el.classList.add('enter')}}
 tiles.forEach(a=>a.removeAttribute('aria-current'));t.setAttribute('aria-current','true');
 if(viewer.open)showViewer();
 else if(up&&$('.feature').getBoundingClientRect().top<0)window.scrollTo(0,0);
}
function closeNav(){$('.menu').setAttribute('aria-expanded','false');$('#primary').classList.remove('open')}
$('.menu').onclick=()=>$('.menu').setAttribute('aria-expanded',String($('#primary').classList.toggle('open')));
document.addEventListener('click',e=>{if(!e.target.closest('.mast'))closeNav()});
$('#go-collection').onclick=e=>{e.preventDefault();closeNav();$('#collection').scrollIntoView({block:'nearest'})};
$('.brand').onclick=e=>{e.preventDefault();closeNav();select(0);window.scrollTo(0,0)};
const people = Object.entries(family);
const withSource = id=>people.filter(([,dog])=>dog.sources.includes(id));
const readingLink = id=>'#'+(stories[id].caption?'story/':'')+id;
const paperLink = id=>'<a href="'+readingLink(id)+'">'+stories[id].title+'</a>';
const wikiLink = ([key,dog])=>'<a href="wiki/'+key+'.html">'+dog.name+'</a>';

// The album comes before the first era, the encyclopedia after the last.
$('#eras').innerHTML=openers.map(([id,{era}],index)=>{
 const links=papers.filter(([key,paper])=>!(paper.caption && key===id) && (paper.era||openers[0][1].era)===era)
                   .map(([key])=>paperLink(key));
 if(index===openers.length-1)links.push('<a href="wiki/index.html">The family encyclopedia</a>');
 return '<li><h3><a href="'+readingLink(id)+'">'+era+'</a></h3><div>'+links.join('')+'</div></li>';
}).join('');

// Inside a story, group its related papers by author.
function paperIndex(section){
 const groups=new Map();
 for(const [id,paper] of papers){
  if(paper.caption || paper.section!==section)continue;
  const name=family[paper.owner||id]?.name || paper.section;
  if(!groups.has(name))groups.set(name,[]);
  groups.get(name).push(paperLink(id));
 }
 return [...groups].map(([name,links])=>
  '<div><h3 class="papers-by">'+name+'</h3>'+links.join('')+'</div>').join('');
}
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

function storyLink(id,heading,description){
 const art=stories[id].caption?'<img src="'+picture(id)+'" alt="">':icon('book');
 return '<a class="result" href="'+readingLink(id)+'">'+art+'<span><strong>'+heading+'</strong><small>'+description+'</small></span></a>';
}
function reading(id){
 const story=stories[id];
 const index=items.findIndex(it=>it.id===id);
 const it=plates.find(plate=>plate.id===id);
 const owner=family[story.owner];
 $('#panel-label').textContent=story.section;
 let html='';
 if(index>=0){
  $('#panel-label').textContent='The Russell Dynasty';
  html='<div class="era-heading" style="counter-reset:era '+(index+1)+'">'+story.era+'</div>';
 }
 html+='<h2 id="panel-title">'+(story.card?family[id].name:story.title)+'</h2>';
 if(owner && story.owner!==id)html+='<p class="source">'+wikiLink([story.owner,owner])+' · Correspondence</p>';
 if(story.card)html+=story.card+story.intro+'<h3>'+story.title+'</h3>';
 if(story.snapshots){
  html+='<div class="snapshots">';
  for(const photo of story.snapshots){
   const path='plates/'+photo.file;
   html+='<a href="'+path+'" target="_blank" rel="noopener"><img src="'+path+'" alt="'+photo.alt+'"></a>';
  }
  html+='</div>';
 }
 if(it && index<0){
  const link=document.createElement('a');
  link.href=picture(id);link.className='story-photo';link.target='_blank';link.rel='noopener';
  link.append(...prints(it));
  html+=link.outerHTML;
 }
 if(it)html+='<p class="source">'+it.place+' &nbsp;·&nbsp; '+it.date+'</p><p class="source">'+story.caption+'</p>';
 if(story.article)html+='<p><a href="wiki/'+story.article+'.html">Read the encyclopedia article</a></p>';
 html+=story.html;
 if(it)html+=paperIndex(story.section);
 else if(owner){
  html+='<nav aria-label="Personal papers"><h3 class="papers-by">'+owner.name+'</h3>';
  html+=papers.filter(([key,entry])=>key!==id && entry.owner===story.owner).map(([key])=>paperLink(key)).join('')+'</nav>';
 }
 const profiles=withSource(id);
 if(profiles.length)html+='<h3>Family encyclopedia</h3><p>'+profiles.map(wikiLink).join(' · ')+'</p>';
 html+='<div class="story-controls">';
 if(index>=0)html+='<button data-view="'+index+'">'+icon('expand')+'View image</button>';
 else if(story.section===stories.silent.section){
  html+='<a href="#story/silent">The Silent Generation</a>';
 }
 else if(id==='comics')html+='<a href="wiki/index.html">The family encyclopedia</a>';
 html+='<button data-copy>'+icon('copy')+'Copy link</button></div>';
 const next=papers[papers.findIndex(([key])=>key===id)+1];
 if(next){
  const [key,paper]=next;
  const name=paper.card?family[key].name:paper.section;
  html+=storyLink(key,'Next · '+name,paper.title);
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
   const [words,credit]=bookends.quote;
   const portrait='plates/'+bookends.portrait;
   content='<h2 id="panel-title">About the archive</h2>'+
    '<p><em>The Russell Dynasty</em><br>'+$('#archive-name').textContent+'</p>'+
    '<figure class="frontispiece"><a href="'+portrait+'" target="_blank" rel="noopener">'+
    '<img src="'+portrait+'" alt="Mickey in his tweed cap, waistcoat and tie"></a>'+
    '<figcaption>'+bookends.caption.join('<br>')+'</figcaption></figure>'+
    '<p>Dogs often change their names to the name of a human for “professional reasons.” This accounts for the six surnames on the door. Every member of the dynasty is a Russell.</p>'+
    '<p>The story begins with Petie, the one member of the family who could reasonably have been mistaken for Theodore Roosevelt.</p>'+
    '<p>Real family dogs inspired these imagined photographs. The uniforms, expeditions and service records are inventions. The <a href="wiki/index.html">family encyclopedia</a> is a parody. The names of the generations follow family tradition.</p>'+
    '<h3>Operation Retriever</h3><p>Three photographs tell the story of a rescue off Scotland in 1944. Start with the phone call and follow the launch out to sea.</p>'+
    storyLink('call',plates.find(it=>it.id==='call').label,stories.call.title)+
    '<blockquote><p>'+words+'</p><cite>'+credit+'</cite></blockquote>';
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
  const plate=plates.find(it=>it.id===id);
  const text=[paper.title,paper.era,paper.section,paper.caption,((paper.intro||'')+paper.html).replace(/<[^>]*>/g,' '),
   ...(paper.snapshots||[]).map(photo=>photo.alt),...Object.values(plate||{}),...withSource(id).map(([,dog])=>dog.name)].join(' ');
  if(matches(text))results+=storyLink(id,paper.title,paper.section+(plate?' · '+plate.label:''));
 }
 if(words.length && matches(['About the archive',...bookends.caption,...bookends.quote].join(' '))){
  results+='<a class="result" href="#about"><img src="plates/'+bookends.portrait+'" alt=""><span><strong>About the archive</strong><small>Mickey’s portrait and Yogi’s last word</small></span></a>';
 }
 $('#results').innerHTML=results||'<p>No matches. Try a name, place or year.</p>';
}
function route(){
 const hash=location.hash.slice(1);
 const page=comicPages.findIndex(entry=>hash==='comics/'+entry.id);
 const id=page>=0?'comics':hash.replace(/^story\//,'');
 if(hash==='about'){openPanel('about');return}
 if(hash==='find'){openPanel('find');return}
 if(page>=0 || (Object.hasOwn(stories,id) && qid()<0)){
  const paper=stories[id];
  const index=openers.findIndex(([,entry])=>entry.era===paper.era);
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
 if(qid()<0)history.replaceState(null,'',slideLink(items[current]));
});
inside.addEventListener('click',async event=>{
 const b=event.target.closest('button');if(!b)return;
 if('view' in b.dataset){info.close();select(+b.dataset.view,true,true);showViewer()}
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
 const item=items[current];
 const pictures=prints(item);
 $('#big').replaceChildren(...pictures);
 $('#save-photo').replaceChildren(...pictures.map(image=>{
  const a=document.createElement('a');
  a.href=image.src;a.download='history-dog-'+image.src.split('/').pop();
  a.textContent=pictures.length===1?'Download':image.alt.split(' ')[0];
  a.setAttribute('aria-label','Download '+image.alt);
  return a;
 }));
 if(!viewer.open)viewer.showModal();zoom(false)
}
$('#expand-photo').onclick=$('#mount').onclick=showViewer;
$('#toggle-zoom').onclick=$('#big').onclick=()=>zoom(!$('.zoomed'));
document.querySelectorAll('dialog').forEach(d=>{d.querySelector('.dismiss').onclick=()=>d.close();d.onclick=e=>{if(e.target===d)d.close()}});
$('.view-area').onclick=e=>{if(e.target===$('.view-area'))viewer.close()};
$('#prev-big').onclick=$('#prev').onclick=()=>select(current-1,true,true);
$('#next-big').onclick=$('#next').onclick=()=>select(current+1,true,true);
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
