'use strict';

const page = document.getElementById('page');
const photo = page.querySelector('img');
const thumbnails = document.getElementById('thumbnails');
const prev = document.getElementById('prev');
const next = document.getElementById('next');
const folder = typeof manilaFolder !== 'undefined';
const leaves = folder ? manilaFolder : puppyLove;
const last = leaves.length - 1;
const title = document.querySelector('h1').textContent;
const label = i => folder ? 'Photo ' + (i + 1) + ' of ' + leaves.length : i ? 'Page ' + i + ' of ' + last : 'Cover';
const bookmark = i => folder ? '#photo-' + (i + 1) : '#page-' + i;
let current;

for (const [i, leaf] of leaves.entries()) {
  const button = document.createElement('button');
  button.setAttribute('aria-label', leaf.title ? label(i) + ' · ' + leaf.title : label(i));
  if (leaf.title) button.title = leaf.title;
  const image = new Image();
  image.src = leaf.file;
  image.loading = 'lazy';
  if (leaf.rotation) image.style.rotate = leaf.rotation + 'deg';
  image.alt = '';
  button.append(image);
  button.onclick = () => show(i);
  thumbnails.append(button);
}

function show(i) {
  if (!leaves[i] || i === current) return;
  const leaf = leaves[i];
  page.querySelector('.turn')?.remove();
  photo.getAnimations().forEach(animation => animation.cancel());
  if (current !== undefined && matchMedia('(prefers-reduced-motion: no-preference)').matches) {
    const turn = photo.cloneNode();
    turn.classList.add('turn');
    turn.alt = '';
    if (i < current) turn.style.zIndex = '-1';
    page.append(turn);
    const moving = i < current ? photo : turn;
    moving.animate([
      {transform:'perspective(1200px) rotateY(0)', filter:'brightness(1)'},
      {transform:'perspective(1200px) rotateY(-90deg)', filter:'brightness(.6)'}
    ], {duration:320, easing:'ease-in-out', direction:i < current ? 'reverse' : 'normal'})
      .onfinish = () => turn.remove();
  }
  current = i;
  photo.src = page.href = document.getElementById('original').href = leaf.file;
  photo.alt = leaf.alt;
  photo.style.rotate = (leaf.rotation || 0) + 'deg';
  photo.classList.toggle('sideways', Math.abs(leaf.rotation) === 90);
  prev.disabled = !i;
  next.disabled = i === last;
  thumbnails.querySelector('[aria-current]')?.removeAttribute('aria-current');
  const active = thumbnails.children[i];
  active.setAttribute('aria-current', 'page');
  if (folder) thumbnails.scrollLeft = active.offsetLeft - thumbnails.offsetLeft - (thumbnails.clientWidth - active.clientWidth) / 2;
  document.getElementById('number').textContent = label(i);
  document.getElementById('verse').textContent = folder || i ? leaf.text : '';
  if (!folder) document.getElementById('detail').textContent = leaf.detail || '';
  document.title = title + ' · ' + label(i) + ' — History.dog';
  history.replaceState(null, '', i ? bookmark(i) : location.pathname + location.search);
}

prev.onclick = () => show(current - 1);
next.onclick = () => show(current + 1);
document.addEventListener('keydown', event => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === 'ArrowLeft') show(current - 1);
  if (event.key === 'ArrowRight') show(current + 1);
});

let start;
page.addEventListener('touchstart', e => {
  start = e.touches.length === 1 ? e.touches[0] : null;
}, {passive:true});
page.addEventListener('touchend', e => {
  if (!start) return;
  const dx = start.clientX - e.changedTouches[0].clientX;
  const dy = start.clientY - e.changedTouches[0].clientY;
  start = null;
  if (Math.abs(dx) > 40 && Math.abs(dx) > 1.5 * Math.abs(dy)) {
    e.preventDefault();
    show(current + Math.sign(dx));
  }
}, {passive:false});

function openBookmark() {
  const i = leaves.findIndex((_, index) => bookmark(index) === location.hash);
  show(i < 0 ? 0 : i);
}
window.addEventListener('hashchange', openBookmark);
openBookmark();
