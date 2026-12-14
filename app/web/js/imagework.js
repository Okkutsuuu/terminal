// Not part of the interface. This one function runs in a web view of its own that has nothing:
// no page of Okkutsu's, no message handler, no stored data, and no way to talk to Okkutsu except
// by its return value (ImageWorker.swift, D-038). It is where a picture the person pasted,
// dropped or chose is opened.
//
// It gives back pixels and nothing else. No PNG or JPEG made here is ever used: the host writes
// those itself from the pixels, so what goes on to the interface, a file or an agent has never
// been through this process as a file, and carries none of the picture's metadata.
//
// b64     the picture's bytes
// type    what the host took them for from their first bytes, such as "image/heic"
// limits  { edge: the longest side to give back, in pixels }
//
// Gives { width, height, sourceWidth, sourceHeight, pixels }, where pixels is width * height * 4
// bytes in base64 (red, green, blue, alpha; rows from the top), or { error: 'unreadable' }.
async function prepareImage(b64, type, limits) {
  const fail = (error) => ({ error });
  let bitmap;
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    // Turned the way the picture says it should be seen, as a photograph from a phone needs.
    bitmap = await createImageBitmap(new Blob([bytes], { type }), { imageOrientation: 'from-image' });
  } catch (e) { return fail('unreadable'); }
  const sw = bitmap.width, sh = bitmap.height;
  if (!(sw > 0 && sh > 0)) return fail('unreadable');

  const k = Math.min(1, limits.edge / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k));
  let data;
  try {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(bitmap, 0, 0, w, h);
    data = g.getImageData(0, 0, w, h).data;
  } catch (e) { return fail('unreadable'); } finally { bitmap.close(); }
  if (data.length !== w * h * 4) return fail('unreadable');

  let bin = '';
  for (let i = 0; i < data.length; i += 0x8000) bin += String.fromCharCode.apply(null, data.subarray(i, i + 0x8000));
  return { width: w, height: h, sourceWidth: sw, sourceHeight: sh, pixels: btoa(bin) };
}
