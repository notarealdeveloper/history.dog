// Phone browsers encode an oriented, resized JPEG. Reject other formats and
// remove embedded metadata again here, including EXIF, comments and thumbnails.
const limit = 1280 * 1024;
const problem = (status, error) => Response.json({error}, {status});

export function cleanJPEG(bytes) {
  if (bytes[0] !== 255 || bytes[1] !== 216) return null;
  const word = i => bytes[i] * 256 + bytes[i+1];
  let pos = 2, out = 2, frame = false, tables = false, codes = false, scans = 0;
  // Parse marker boundaries instead of treating headers or compressed pixels
  // as strings. Compact the allowed segments in place.
  while (pos < bytes.length) {
    if (bytes[pos++] !== 255) return null;
    while (bytes[pos] === 255) pos++;
    const marker = bytes[pos++];
    const from = pos - 2;
    if (marker === 217) {
      if (!scans || pos !== bytes.length) return null;
      bytes[out++] = 255;
      bytes[out++] = 217;
      return bytes.subarray(0, out);
    }
    if (pos + 2 > bytes.length) return null;
    const length = word(pos);
    const end = pos + length;
    if (length < 2 || end > bytes.length) return null;
    if (marker === 254 || (marker >= 224 && marker <= 239)) {
      pos = end;
      continue;
    }
    if (marker === 192 || marker === 194) {
      const height = word(pos+3), width = word(pos+5), components = bytes[pos+7];
      if (frame || bytes[pos+2] !== 8 || ![1,3].includes(components) ||
          length !== 8 + 3*components || !height || !width || height > 2048 || width > 2048) return null;
      frame = true;
    } else if (marker === 219 && length >= 67) tables = true;
    else if (marker === 196 && length >= 20) codes = true;
    else if (marker === 221 && length === 4) { /* Restart interval. */ }
    else if (marker === 218) {
      const components = bytes[pos+2];
      if (!frame || !tables || !codes || ++scans > 64 || components < 1 || components > 3 ||
          length !== 6 + 2*components) return null;
    } else return null;
    pos = end;
    if (marker === 218) {
      // A literal FF in the entropy stream is stuffed with a zero. Restart
      // markers are also part of the stream and must survive reassembly.
      while (pos < bytes.length) {
        pos = bytes.indexOf(255, pos);
        if (pos === -1) return null;
        const next = bytes[pos+1];
        if (next !== 0 && !(next >= 208 && next <= 215)) break;
        pos += 2;
      }
      if (pos === end) return null;
    }
    if (out !== from) bytes.copyWithin(out, from, pos);
    out += pos-from;
  }
  return null;
}

export async function uploadPhoto(request, book) {
  const target = request.headers.get('X-Photo-Target') || '%7B%7D';
  // Up to 24 names of 160 UTF-16 units. A three-byte UTF-8 character
  // takes nine ASCII characters in the percent-encoded JSON header.
  if (target.length > 40 * 1024) return problem(400, 'Please shorten the list of names.');
  const tooLarge = () => problem(413, 'Choose a smaller photo.');
  if (!request.body) return problem(400, 'Choose a photo.');
  if (Number(request.headers.get('Content-Length')) > limit) return tooLarge();
  const data = new Uint8Array(limit);
  let size = 0;
  for await (const chunk of request.body) {
    if (size + chunk.length > limit) return tooLarge();
    data.set(chunk, size);
    size += chunk.length;
  }
  const jpeg = cleanJPEG(data.subarray(0, size));
  if (!jpeg) return problem(400, 'This photo could not be read. Try a different picture.');
  return book.fetch(request.url, {method:'POST', body:jpeg,
    headers:{'Content-Type':'image/jpeg', 'X-Photo-Target':target}});
}
