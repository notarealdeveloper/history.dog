// Both the form and the Worker use these limits.
export const maxText = 1200, maxNote = 300;

export function proposal(catalog, input) {
  const {page, index, before, after, note} = input || {};
  const entry = typeof page === 'string' && Object.hasOwn(catalog, page) && catalog[page];
  const field = entry && Number.isInteger(index) && entry.fields[index];
  if (!field || before !== field.text) throw Error('This passage has changed. Reload the page to see the latest text.');
  if (typeof after !== 'string' || typeof note !== 'string' || after.length > maxText || note.length > maxNote)
    throw Error('Check the length of the suggestion.');
  if (!after.trim() || (before.trim() === after.trim() && !note.trim()))
    throw Error('Change the passage or leave a comment.');
  return {
    page, heading:entry.heading, url:entry.url, source:field.source || entry.source,
    passage:field.label, before, after:after.trim(), note:note.trim()
  };
}
