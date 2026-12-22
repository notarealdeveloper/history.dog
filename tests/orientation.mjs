import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import test from 'node:test';
import {cleanJPEG} from '../photos.js';
import {orientImage} from '../orientation.js';
import {jpeg} from './photo-fixture.mjs';

test('Quarter turns preserve every byte of the original JPEG and introduce only orientation metadata', () => {
  const source = jpeg.slice();
  assert.equal(orientImage(source, 0), source);
  for (const [degrees, orientation] of [[90,6], [180,3], [270,8]]) {
    const result = orientImage(source, degrees);
    assert.equal(result.length, jpeg.length + 36);
    assert.equal(result[30], orientation);
    assert.deepEqual(cleanJPEG(result), jpeg);
    assert.deepEqual(source, jpeg);
  }
});

test('Invalid angles and unsupported photo types are rejected', () => {
  for (const angle of [-90, 1, 360, '90', NaN]) {
    assert.throws(() => orientImage(jpeg, angle), RangeError);
  }
  assert.throws(() => orientImage(new Uint8Array(), 90), TypeError);
});

const plates = new URL('../site/plates/', import.meta.url);
const read = name => readFileSync(new URL(name, plates));

test('Every WebP plate can be rotated without changing its compressed image or color profile', () => {
  for (const name of readdirSync(plates).filter(file => file.endsWith('.webp'))) {
    const source = read(name);
    const original = source.toString('base64');
    assert.equal(orientImage(source, 0), source);
    const svg = new TextDecoder().decode(orientImage(source, 90));
    assert.ok(svg.includes(`href="data:image/webp;base64,${original}"`), name);
    assert.ok(source.toString('base64') === original, name);
  }
});

test('Simple and extended WebP pictures rotate about their center and swap dimensions on odd turns', () => {
  for (const [file,width,height] of [['greatest.webp',1536,1024], ['abbey-overalls.webp',1536,1152]]) {
    const source = read(file);
    for (const angle of [90,180,270]) {
      const [w,h] = angle === 180 ? [width,height] : [height,width];
      const svg = new TextDecoder().decode(orientImage(source, angle));
      assert.ok(svg.includes(`width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"`));
      assert.ok(svg.includes(`<image width="${width}" height="${height}"`));
      assert.ok(svg.includes(`transform="translate(${w/2} ${h/2}) rotate(${angle}) translate(${-width/2} ${-height/2})"`));
    }
  }
});
