// Always start from the original, so successive edits never recompress a photo.
// Input is a cleanJPEG upload or a bundled WebP plate.
export function orientImage(bytes, degrees) {
  if (degrees === 0) return bytes;
  if (![90, 180, 270].includes(degrees)) throw new RangeError('Expected a quarter turn');
  if (bytes[0] === 255 && bytes[1] === 216) return orientJPEG(bytes, degrees);
  return orientWebP(bytes, degrees);
}

export function jpegHeader(degrees) {
  if (!degrees) return Uint8Array.of(0xff, 0xd8);
  // Insert an APP1 Exif segment right after SOI. Its little-endian TIFF
  // directory contains only the Orientation (0x0112, SHORT) entry.
  const orientation = {90:6, 180:3, 270:8}[degrees];
  if (!orientation) throw new RangeError('Expected a quarter turn');
  return Uint8Array.of(0xff, 0xd8,
    0xff, 0xe1, 0, 34, 69, 120, 105, 102, 0, 0,
    73, 73, 42, 0, 8, 0, 0, 0, 1, 0,
    0x12, 1, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0, 0, 0, 0, 0
  );
}

function orientJPEG(bytes, degrees) {
  const header = jpegHeader(degrees);
  const result = new Uint8Array(bytes.length + header.length - 2);
  result.set(header);
  result.set(bytes.subarray(2), header.length);
  return result;
}

// Browsers can ignore EXIF in WebP. Return image/svg+xml with the original
// plate embedded verbatim. Only numbers and base64 enter the SVG.
function orientWebP(bytes, degrees) {
  const tag = i => String.fromCharCode(...bytes.subarray(i, i + 4));
  if (bytes.length < 30 || tag(0) !== 'RIFF' || tag(8) !== 'WEBP')
    throw new TypeError('Expected a JPEG or WebP photo');
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let width, height;
  if (tag(12) === 'VP8X') {
    // Two little-endian 24-bit canvas dimensions, each stored minus one.
    const dimension = i => 1 + data.getUint16(i, true) + (bytes[i+2] << 16);
    width = dimension(24);
    height = dimension(27);
  } else if (tag(12) === 'VP8 ') {
    width = data.getUint16(26, true) & 0x3fff;
    height = data.getUint16(28, true) & 0x3fff;
  } else throw new TypeError('Unsupported WebP layout');
  const [w,h] = degrees === 180 ? [width,height] : [height,width];
  const transform = `translate(${w/2} ${h/2}) rotate(${degrees}) translate(${-width/2} ${-height/2})`;
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return new TextEncoder().encode(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<image width="${width}" height="${height}" transform="${transform}" href="data:image/webp;base64,${btoa(binary)}"/></svg>`
  );
}
