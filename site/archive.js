'use strict';
const $ = s => document.querySelector(s);
const icon = name => '<svg class="ico" aria-hidden="true"><use href="#'+name+'"/></svg>';
const petieDates = $('#date').textContent;
const plates = [
  {id:'petie',label:'The Founding Patriarch',title:'Petie Mahan|Clegg',category:'The Founding Patriarch',date:petieDates,place:'Waxhaw, North Carolina',action:'Read his story',summary:$('#summary').textContent,alt:'Sepia portrait of Petie Mahan Clegg in a battered campaign hat, neckerchief and monocle, with his name in pencil.'},
  {id:'silent',label:'The Silent Generation',title:'The Silent|Generation',category:'The First World War',date:'1914–1918',place:'Western and Eastern Fronts',layout:'wide',summary:'Famous for their war diaries, this generation endured hardships unknown to future generations.\n\nCharles Hancock Mahan was hunting in the trenches around the same time as Michael “Micky” Clegg Wilkes, though historians don’t believe they ever met.',alt:'In a reconstruction, '+family.charles.name+' wears round spectacles beside a dugout. '+family.mickey.name+' wears a muddy steel helmet in the trenches.'},
  {id:'greatest',label:'The Greatest Generation',title:'The Greatest|Generation',category:'The Second World War',date:'1939–1945',place:'Britain and the North Atlantic',layout:'wide',summary:'In those days Yogi had a brother who lived in the country. When the war came, Whiskers Hancock Mahan took to the air. Yogi Clegg Wilkes went to sea.',alt:'Whiskers, a wire-haired terrier in a shearling flight jacket, and Yogi, a smooth-haired Jack Russell in a sailor’s cap.'},
  {id:'call',label:'The distress call',title:'The distress|call',category:'Operation Retriever',date:'1944',place:'Scottish coast',layout:'wide',summary:"A fishing vessel puts a call through to Captain Buddy Tillotson.",alt:'Captain Buddy Tillotson takes a call while Yogi lays a ruler across a sea chart.'},
  {id:'sea',label:'Full speed ahead',title:'Full speed|ahead',category:'Operation Retriever',date:'1944',place:'North Atlantic',layout:'wide',summary:"Yogi Clegg Wilkes and Captain Buddy Tillotson set out in search of Whiskers.",alt:'Captain Tillotson points out to sea while Yogi steers the rescue launch through heavy spray.'},
  {id:'rescue',label:'The retrieval',title:'The retrieval',category:'Operation Retriever',date:'1944',place:'Scottish coast',layout:'wide',summary:'Whiskers is brought aboard. Captain Buddy Tillotson is promoted to Golden Retriever.',alt:'Yogi and Captain Tillotson tuck a blanket around a wet but smiling Whiskers Hancock Mahan.'}
];
const papers = Object.entries(stories);
const spreads = id=>[[id,stories[id]],...Object.entries(stories[id].continuations||{})];
const openers = papers.filter(([,paper],i)=>paper.era && paper.era!==papers[i-1]?.[1].era);
// An era can open with a photograph or a pair of album prints.
const pairs = {
 millenials:{
  category:family.jack.name+' and '+family.archie.name,
  summary:'Jack had a habit of losing his way on walks. Archie drew him a map of their street. It was the only drawing he ever made for an audience of one.'
 }
};
const items = openers.map(([id,{era,snapshots}])=>snapshots
 ? {id,label:era,title:era,layout:'pair',...pairs[id]}
 : plates.find(plate=>plate.id===id));
const picture = id=>'plates/'+id+'.webp';
function photos(item){
 return stories[item.id]?.snapshots?.map(({file,alt})=>({src:'plates/'+file,alt}))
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
 $('.facts').classList.toggle('lifespan',it.id==='petie');
 $('#read-label').textContent=it.action||'Read the story';
 $('#edit-hero').dataset.edit=$('.intro [data-edit]').dataset.edit='hero/'+it.id;
 $('#which').textContent=('0'+(current+1)).slice(-2);
 $('#plate').replaceChildren(...prints(it));
 $('#mount').setAttribute('aria-label','Enlarge '+title(current));
 if(it.layout) $('#display').dataset.layout=it.layout; else delete $('#display').dataset.layout;
 if(write){for(const el of [$('.intro'),$('#plate')]){el.classList.remove('enter');void el.offsetWidth;el.classList.add('enter')}}
 tiles.forEach(a=>a.removeAttribute('aria-current'));t.setAttribute('aria-current','true');
 if(viewer.open)showViewer();
 else if(up&&$('.feature').getBoundingClientRect().top<0)window.scrollTo(0,0);
}
$('#go-collection').onclick=e=>{e.preventDefault();$('#collection').scrollIntoView({block:'nearest'})};
$('.brand').onclick=e=>{e.preventDefault();select(0);window.scrollTo(0,0)};
for(const [key,subject] of Object.entries(family)){
 if(subject.kind==='unidentified')continue;
 const honor=key==='buddy'?'<small>Honorary member of Russell Dynasty for valor in battle.</small>':'';
 biographyList(subject).insertAdjacentHTML('beforeend',
  '<a href="wiki/'+wikiHref(key)+'"><span class="likeness" aria-hidden="true">'+subject.thumbnail+
  '</span><span><strong></strong><small></small>'+honor+'</span></a>');
}
document.querySelectorAll('.biographies').forEach(wikiNames);
const withSource = id=>Object.entries(encyclopedia).filter(([,dog])=>
 Object.values(dog.references).some(sources=>sources.some(key=>key===id || (id==='comics' && key.startsWith('comics/')))));
const readingLink = id=>'#'+(stories[id].caption?'story/':'')+id;
const paperLink = id=>'<a href="'+readingLink(id)+'">'+stories[id].title+'</a>';
const puppyLoveLink = '<a href="puppy-love/">Puppy Love</a>';
const manilaFolderLink = '<a href="manila-folder/">Manila Folder</a>';
const wikiLink = ([key])=>'<a href="wiki/'+wikiHref(key)+'"></a>';

// The album introduces all four eras. Comics have their own shelf.
$('#eras').innerHTML=openers.map(([id,{era}])=>{
 const links=papers.filter(([key,paper])=>paper.era===era && key!=='comics')
                   .map(([key])=>paperLink(key));
 if(id==='silent')links.push(puppyLoveLink,manilaFolderLink);
 return '<li><h3><a href="'+readingLink(id)+'">'+era+'</a></h3><div>'+links.join('')+'</div></li>';
}).join('');

// Inside a story, group its related papers by author.
function paperIndex(section){
 const groups=new Map();
 for(const [id,paper] of papers){
  if(paper.caption || paper.snapshots || paper.section!==section || id==='comics')continue;
  const name=family[paper.owner||id]?.name || paper.section;
  if(!groups.has(name))groups.set(name,[]);
  groups.get(name).push(paperLink(id));
  if(id==='piper')groups.get(name).push(puppyLoveLink);
 }
 return [...groups].map(([name,links])=>
  '<div><h3 class="papers-by">'+name+'</h3>'+links.join('')+'</div>').join('');
}
$('#total').textContent=String(items.length).padStart(2,'0');

// The shelf and the reader follow the same page order as the book.
const comicPages=stories.comics?.pages || [];
const comicHref=page=>'comics/'+page.id+'.html';
if(comicPages.length){
 $('#comic-title').textContent=stories.comics.title;
 const introduction=$('#comic-shelf .comic-introduction');
 if(introduction)introduction.textContent=stories.comics.introduction||'';
 const grid=$('.comic-grid');
 for(const page of comicPages){
  const link=document.createElement('a');
  link.href=comicHref(page);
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
 const owner=family[story.owner];
 $('#panel-label').textContent=story.heading?story.title:story.section;
 let html='';
 if(index>=0){
  $('#panel-label').textContent='The Russell Dynasty';
  html='<div class="era-heading" style="counter-reset:era '+(index+1)+'">'+story.era+'</div>';
 }
 const title=story.card?family[id].name:story.heading||story.title;
 html+='<h2 id="panel-title"'+(story.heading?' class="letter-heading"':'')+'>'+title+'</h2>';
 if(story.introduction)html+='<p class="comic-introduction">'+story.introduction+'</p>';
 let illustration=story.card ? story.card+story.intro : '';
 if(story.snapshots){
  illustration='<div class="snapshots">';
  for(const photo of story.snapshots){
   const path='plates/'+photo.file;
   illustration+='<a href="'+path+'" target="_blank" rel="noopener"><img src="'+path+'" alt="'+photo.alt+'"></a>';
  }
  illustration+='</div>';
 }
 const correspondence=owner && !story.card;
 if(correspondence)html+='<div class="correspondence">';
 for(const [key,part] of spreads(id)){
  const plate=plates.find(item=>item.id===key);
  let art=illustration, text=part.html;
  if(plate){
   const link=document.createElement('a');
   link.href=picture(key);link.className='story-photo';link.target='_blank';link.rel='noopener';
   link.dataset.plate=key;
   link.append(...prints(plate));
   art=link.outerHTML+'<p class="source">'+part.caption+'</p>';
  }
  if(story.card)text='<h3>'+story.title+'</h3>'+text;
  if(id==='album')text='<div class="sittings">'+text+'</div>';
  html+=art ? '<div class="spread"><div class="illustration">'+art+'</div><div class="prose">'+text+'</div></div>' : text;
 }
 // Only the manuscript passages go to the editor. Navigation follows below.
 html=html.replace(/<p(?=[ >])/g,'<p data-passage');
 if(correspondence)html+='<div class="related">';
 if(story.caption && index>=0)html+=paperIndex(story.section);
 else if(owner){
  html+='<nav aria-label="Personal papers"><h3 class="papers-by">'+owner.name+'</h3>';
  html+=papers.filter(([key,entry])=>key!==id && entry.owner===story.owner).map(([key])=>paperLink(key)).join('');
  if(story.owner==='mickey')html+=puppyLoveLink;
  html+='</nav>';
 }
 const profiles=withSource(id);
 if(profiles.length)html+='<h3>The Encyclopedia</h3><p>'+profiles.map(wikiLink).join(' · ')+'</p>';
 if(correspondence)html+='</div></div>';
 html+='<div class="story-controls">';
 if(index<0 && story.section===stories.silent.section){
  html+='<a href="#story/silent">The Silent Generation</a>';
 }
 else if(id==='comics')html+='<a href="wiki/index.html">The Encyclopedia</a>';
 html+='<button data-edit="story/'+id+'">Edit</button><button data-copy>'+icon('copy')+'Copy link</button></div>';
 const next=papers[papers.findIndex(([key])=>key===id)+1];
 if(next){
  const [key,paper]=next;
  const name=paper.card?family[key].name:paper.era&&key==='comics'?'Archie Comics':paper.section;
  html+=storyLink(key,'Next · '+name,paper.introduction||paper.title);
 }
 return html;
}
function openPanel(kind,id){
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
    '<figcaption data-passage>'+bookends.caption.join('<br>')+'</figcaption></figure>'+
    '<p data-passage>'+bookends.surnames+'</p>'+
    storyLink('album',stories.album.title,'The family album')+
   '<blockquote data-passage><p>'+words+'</p><cite>'+credit+'</cite></blockquote><div class="story-controls"><button data-edit="about">Edit</button></div>';
 }else if(kind==='find'){
   content='<h2 id="panel-title">Search the archive</h2><input type="search" id="query" autocomplete="off" placeholder="Try Whiskers, Scotland or big stick" aria-label="Search stories and names"><div id="results" aria-live="polite"></div>';
 }
 info.classList.toggle('paper-reader',kind==='story' && id!=='comics');
 inside.innerHTML=content;
 if(id==='comics')inside.querySelectorAll('.comic-page h3').forEach((heading,i)=>{
  const link=document.createElement('a');
  link.href=comicHref(comicPages[i]);
  link.append(...heading.childNodes);
  heading.append(link);
 });
 inside.dataset.page=kind==='story'?'story/'+id:kind;
 // Keep an edit control beside Close even while reading a long story.
 const edit=inside.querySelector('[data-edit]');
 info.querySelector('.d-top [data-edit]')?.remove();
 if(edit){
  edit.title=kind==='about'?'Edit the archive introduction':'Edit this story';
  edit.setAttribute('aria-label',edit.title);
  info.querySelector('.dismiss').before(edit.cloneNode(true));
  edit.insertAdjacentHTML('afterend','<button data-paper-history>History</button>');
 }
 wikiNames(inside);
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
 if(words[0])for(const page of comicPages){
  if(matches(page.title))results+='<a class="result" href="'+comicHref(page)+'">'+icon('book')+
   '<span><strong>'+page.title+'</strong><small>Archie Comics</small></span></a>';
 }
 for(const [key,dog] of Object.entries(encyclopedia).sort(([,a],[,b])=>named(b)-named(a))){
  if(!galleryOnly.has(key)&&matches(wikiText(dog)))results+='<a class="result" href="wiki/'+wikiHref(key)+'"><span><strong></strong><small></small></span></a>';
 }
 if(typeof puppyLove!=='undefined'){
  const pages=puppyLove.map(leaf=>[leaf.text,leaf.detail,leaf.alt].join(' '));
  if(matches(pages.join(' '))){
   const page=pages.findIndex(text=>matches(pages[0]+' '+text));
   const href='puppy-love/'+(page>0?'#page-'+page:'');
   results+='<a class="result" href="'+href+'"><img src="puppy-love/'+puppyLove[Math.max(0,page)].file+'" alt="">'+
    '<span><strong>Puppy Love</strong><small>Jason &amp; Susie Wilkes'+(page>0?' · Page '+page:'')+'</small></span></a>';
  }
 }
 if(typeof manilaFolder!=='undefined'){
  const title='Manila Folder';
  const heading=title+' Writing Workshop';
  const index=manilaFolder.findIndex(leaf=>matches([heading,leaf.title,leaf.text,leaf.alt].join(' ')));
  if(index>=0){
   const leaf=manilaFolder[index];
   const href='manila-folder/'+(index?'#photo-'+(index+1):'');
   results+='<a class="result" href="'+href+'"><img src="manila-folder/'+leaf.file+'" alt="" style="rotate:'+leaf.rotation+'deg">'+
    '<span><strong>'+title+'</strong><small>'+leaf.title+' · Photo '+(index+1)+'</small></span></a>';
  }
 }
 for(const [id,paper] of papers){
  const plate=plates.find(it=>it.id===id);
  const text=[paper.title,paper.heading,paper.introduction,paper.era,paper.section,(paper.intro||'').replace(/<[^>]*>/g,' '),
   ...spreads(id).flatMap(([key,part])=>[part.caption,part.html.replace(/<[^>]*>/g,' '),...Object.values(plates.find(it=>it.id===key)||{})]),
   ...(paper.snapshots||[]).map(photo=>photo.alt),...withSource(id).map(([,dog])=>dog.name)].join(' ');
  if(matches(text))results+=storyLink(id,paper.title,paper.section+(plate && !paper.continuations?' · '+plate.label:''));
 }
 if(words.length && matches(['About the archive',...bookends.caption,bookends.surnames,...bookends.quote].join(' '))){
  results+='<a class="result" href="#about"><img src="plates/'+bookends.portrait+'" alt=""><span><strong>About the archive</strong><small>Mickey’s portrait and Yogi’s last word</small></span></a>';
 }
 $('#results').innerHTML=results;
 groupCards($('#results'),matches,true);
 if(!$('#results').childElementCount)$('#results').innerHTML='<p>No matches. Try a name, place or year.</p>';
 wikiNames($('#results'));
}
function route(){
 if (location.hash==='#millennials' || location.hash==='#generation/millennials')
  history.replaceState(null,'',location.hash.replace('millennials','millenials'));
 const hash=location.hash.slice(1);
 const page=comicPages.find(entry=>hash==='comics/'+entry.id);
 if(page){location.replace(comicHref(page));return}
 const key=hash.replace(/^story\//,'');
 const parent=papers.find(([,paper])=>Object.hasOwn(paper.continuations||{},key));
 const id=parent?.[0]||key;
 if(id==='biography'){location.replace('wiki/petie.html');return}
 if(hash==='about'){openPanel('about');return}
 if(hash==='find'){openPanel('find');return}
 if(Object.hasOwn(stories,id) && qid()<0){
  const paper=stories[id];
  const index=openers.findIndex(([,entry])=>entry.era===paper.era);
  if(index>=0)select(index,false);
  openPanel('story',id);
  if(parent){
   const section=inside.querySelector('[data-plate="'+key+'"]');
   section.focus({preventScroll:true});
   section.scrollIntoView({block:'start'});
   // The introduction may wrap differently once the italic font loads.
   const position=info.scrollTop;
   document.fonts?.ready.then(()=>{
    if(info.open && section.isConnected && info.scrollTop===position) section.scrollIntoView({block:'start'});
   });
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
 if(b.matches('.comic-page>button')){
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
 $('#v-title').textContent=title(current);$('#v-count').textContent=(current+1)+' / '+items.length;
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
$('#mount').onclick=showViewer;
$('#toggle-zoom').onclick=$('#big').onclick=()=>zoom(!$('.zoomed'));
document.querySelectorAll('dialog').forEach(d=>{d.querySelector('.dismiss').onclick=()=>d.close();d.onclick=e=>{if(e.target===d)d.close()}});
$('.view-area').onclick=e=>{if(e.target===$('.view-area'))viewer.close()};
$('#prev-big').onclick=$('#prev').onclick=()=>select(current-1,true,true);
$('#next-big').onclick=$('#next').onclick=()=>select(current+1,true,true);
document.addEventListener('keydown',e=>{
 if(e.altKey||e.metaKey||e.ctrlKey||$('#wiki-dialog[open],.inline-editor'))return;
 if(info.open){if(e.target.id==='query'&&e.key==='Enter')$('#results .result')?.click();return}
 if($('.zoomed')&&viewer.open)return;
 if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();select(current+(e.key==='ArrowRight'?1:-1))}
 else if(e.key==='/'&&!viewer.open){e.preventDefault();openPanel('find')}
});
for(const el of [$('#display'),$('.view-area')]){
 let start=null,skip=false;
 el.addEventListener('touchstart',e=>{start=e.touches.length===1?e.touches[0]:null;skip=false},{passive:true});
 el.addEventListener('touchend',e=>{
  if(!start||el.classList.contains('zoomed')||$('.inline-editor'))return;
  const end=e.changedTouches[0],dx=start.clientX-end.clientX,dy=start.clientY-end.clientY;start=null;
  if(Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy)*1.8){skip=true;select(current+Math.sign(dx));setTimeout(()=>skip=false,380)}
 },{passive:true});
 el.addEventListener('click',e=>{if(skip){e.preventDefault();e.stopPropagation()}},true);
}
$('#edit-hero').insertAdjacentHTML('afterend','<button data-paper-history>History</button>');
select(0,false);
route();
readWiki(() => { if ($('#query')) runSearch(); });
