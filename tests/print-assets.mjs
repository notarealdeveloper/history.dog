// Quick integrity check for the publisher. No TeX or PyMuPDF needed in CI.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync} from 'node:fs';
import test from 'node:test';
import catalog from '../site/print/manifest.json' with {type:'json'};

const digest = path => createHash('sha256').update(readFileSync(path)).digest('hex').slice(0,12);
test('The four print previews and their wraps match the current reading edition', () => {
  assert.equal(digest('history-dog.pdf'), catalog.version, 'Run make lulu after changing the reading edition');
  assert.deepEqual(Object.keys(catalog.variants).sort(), ['all','animals','dogs','dynasty']);
  const expected = new Set(['manifest.json']);
  for (const [slug, item] of Object.entries(catalog.variants)) {
    for (const [key, prefix] of [['cover', 'cover-' + item.page_count], ['interior', slug]]) {
      const file = item[key];
      assert.match(file, /^[a-z]+-(?:\d+-)?[0-9a-f]{12}\.pdf$/);
      assert.equal(file, prefix + '-' + digest('site/print/' + file) + '.pdf');
      expected.add(file);
    }
  }
  assert.deepEqual(new Set(readdirSync('site/print')), expected);
});
