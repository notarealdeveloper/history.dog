// One preference for the archive, wiki and book order form. Keep the original
// key so readers who chose larger controls also get the larger type.
const key = 'history.dog.wiki.accessible';
const root = document.documentElement;
const header = document.querySelector('.mast .utilities') || document.querySelector('.wiki-head, .mast');

if (header && location.protocol !== 'file:') {
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.id = 'accessibility-toggle';
  toggle.setAttribute('aria-label', 'Accessibility mode');
  toggle.innerHTML = `
    <svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
      <circle cx="12" cy="12" r="10.8"/>
      <circle cx="12" cy="6" r="1.65" fill="currentColor" stroke="none"/>
      <path d="M6 9q6 1.6 12 0M12 10v3l-3 6m3-6 3 6" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
  function apply(enabled) {
    root.toggleAttribute('data-accessible', enabled);
    toggle.setAttribute('aria-pressed', String(enabled));
    toggle.title = enabled ? 'Use standard text and compact edit links' : 'Enlarge text and edit buttons';
  }
  function restore() {
    try { apply(localStorage.getItem(key) === 'true'); }
    catch { apply(root.hasAttribute('data-accessible')); }
  }
  toggle.onclick = () => {
    const enabled = !root.hasAttribute('data-accessible');
    apply(enabled);
    try { localStorage.setItem(key, String(enabled)); } catch { /* This page only. */ }
  };
  restore();
  header.append(toggle);
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) restore();
  });
  window.addEventListener('pageshow', event => { if (event.persisted) restore(); });
}
