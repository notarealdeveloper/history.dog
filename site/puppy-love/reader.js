'use strict';

const page = document.getElementById('page');
const photo = page.querySelector('img');
const thumbnails = document.getElementById('thumbnails');
const prev = document.getElementById('prev');
const next = document.getElementById('next');
const last = puppyLove.length - 1;
const label = i => i ? 'Page ' + i + ' of ' + last : 'Cover';
let current;

for (const [i, leaf] of puppyLove.entries()) {
  const button = document.createElement('button');
  button.setAttribute('aria-label', label(i));
  const image = new Image(1152, 1536);
  image.src = leaf.file;
  image.alt = '';
  button.append(image);
  button.onclick = () => show(i);
  thumbnails.append(button);
}

function show(i) {
  if (!puppyLove[i] || i === current) return;
  const leaf = puppyLove[i];
  page.querySelector('.turn')?.remove();
  photo.getAnimations().forEach(animation => animation.cancel());
  if (current !== undefined && matchMedia('(prefers-reduced-motion: no-preference)').matches) {
    const turn = photo.cloneNode();
    turn.className = 'turn';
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
  prev.disabled = !i;
  next.disabled = i === last;
  thumbnails.querySelector('[aria-current]')?.removeAttribute('aria-current');
  thumbnails.children[i].setAttribute('aria-current', 'page');
  document.getElementById('number').textContent = label(i);
  document.getElementById('verse').textContent = i ? leaf.text : '';
  document.getElementById('detail').textContent = leaf.detail || '';
  document.title = 'Puppy Love · ' + label(i) + ' — History.dog';
  history.replaceState(null, '', i ? '#page-' + i : location.pathname + location.search);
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
  const i = Number(location.hash.match(/^#page-(\d+)$/)?.[1]);
  show(puppyLove[i] ? i : 0);
}
window.addEventListener('hashchange', openBookmark);
openBookmark();
