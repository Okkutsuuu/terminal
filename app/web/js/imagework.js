// Not part of the interface. This one function runs in a web view of its own that can reach
// nothing: no network, no files, and no way to talk to Okkutsu except by its return value
// (ImageWorker.swift, D-038). It is where a picture the person pasted, dropped or chose is opened.
// The picture is drawn and written out again as a fresh PNG or JPEG, so what goes on to an agent
// or into a file is never the bytes that came in, and carries none of their metadata.
//
// b64     the picture's bytes
// type    what the host took them for from their first bytes, such as "image/heic"
// limits  { edge: longest side in pixels, bytes: largest result, thumb: longest side of the preview }
//
// Gives { data, type, width, height, sourceWidth, sourceHeight, thumb }, where data and thumb are
// data: addresses, or { error: 'unreadable' | 'tooLarge' }.
async function prepareImage(b64, type, limits) {
  const fail = (error) => ({ error });
  let bitmap;
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    bitmap = await createImageBitmap(new Blob([bytes], { type }));
  } catch (e) { return fail('unreadable'); }
  const sw = bitmap.width, sh = bitmap.height;
  if (!(sw > 0 && sh > 0)) return fail('unreadable');

  const draw = (w, h, matte) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    if (!g) return null;
    // JPEG has no transparency: what was see-through is put on white.
    if (matte) { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); }
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(bitmap, 0, 0, w, h);
    return c;
  };
  const fit = (edge) => {
    const k = Math.min(1, edge / Math.max(sw, sh));
    return [Math.max(1, Math.round(sw * k)), Math.max(1, Math.round(sh * k))];
  };
  const size = (url) => Math.floor((url.length - url.indexOf(',') - 1) * 3 / 4);
  const good = (url, kind) => typeof url === 'string' && url.startsWith(`data:${kind};base64,`) && size(url) > 0 && size(url) <= limits.bytes;

  // PNG keeps every pixel as it is, which is what a screenshot of text wants. A picture too big
  // for that (a photograph) becomes a JPEG, and one too big even so is made smaller.
  let out = null;
  let edge = limits.edge;
  for (let round = 0; round < 6 && !out; round++) {
    const [w, h] = fit(edge);
    const plain = draw(w, h, false);
    if (!plain) return fail('unreadable');
    let url = plain.toDataURL('image/png');
    if (good(url, 'image/png')) out = { data: url, type: 'image/png', width: w, height: h };
    else {
      const matted = draw(w, h, true);
      url = matted ? matted.toDataURL('image/jpeg', 0.85) : '';
      if (good(url, 'image/jpeg')) out = { data: url, type: 'image/jpeg', width: w, height: h };
    }
    edge = Math.floor(Math.max(w, h) * 0.7);
  }
  if (!out) { bitmap.close(); return fail('tooLarge'); }

  const [tw, th] = fit(limits.thumb);
  const small = draw(tw, th, true);
  out.thumb = small ? small.toDataURL('image/jpeg', 0.8) : '';
  out.sourceWidth = sw;
  out.sourceHeight = sh;
  bitmap.close();
  return out;
}
