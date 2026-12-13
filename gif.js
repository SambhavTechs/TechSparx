// Makes a big animated GIF small enough to upload, keeping it moving: every frame is cut
// to the chosen part, shrunk, and written out as a new GIF.

const CLEAR_PIXEL = 255;      // palette slot meaning "same as the frame before"

// area is the part of the picture to keep (in its own pixels); out is [width, height].
// Returns a data: link no bigger than limit, or null if this browser cannot do it.
export async function shrinkGif(file, area, out, limit) {
  if (typeof ImageDecoder === 'undefined') return null;
  const decoder = new ImageDecoder({ data: await file.arrayBuffer(), type: 'image/gif' });
  try {
    await decoder.tracks.ready;
    await decoder.completed;
    const count = decoder.tracks.selectedTrack.frameCount;
    // Smaller and then choppier, until it fits: [size, keep every nth frame].
    for (const [scale, every] of [[1, 1], [0.75, 1], [0.75, 2], [0.55, 2], [0.45, 3], [0.35, 4]]) {
      const step = Math.max(every, Math.ceil(count / 160));
      const w = Math.round(out[0] * scale), h = Math.round(out[1] * scale);
      const frames = await readFrames(decoder, count, step, area, w, h);
      const bytes = encode(frames, w, h, limit);
      if (bytes) return await toDataUrl(new Blob([bytes], { type: 'image/gif' }));
    }
    return null;
  } finally {
    decoder.close();
  }
}

const toDataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(new Error('That file could not be read.'));
  reader.readAsDataURL(blob);
});

async function readFrames(decoder, count, step, area, w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  const frames = [];
  for (let i = 0; i < count; i++) {
    const { image } = await decoder.decode({ frameIndex: i });
    const delay = (image.duration || 100000) / 10000;         // hundredths of a second
    if (i % step === 0) {
      g.clearRect(0, 0, w, h);
      g.drawImage(image, area.left, area.top, area.width, area.height, 0, 0, w, h);
      frames.push({ pixels: g.getImageData(0, 0, w, h).data, delay });
    } else frames[frames.length - 1].delay += delay;          // a skipped frame's time is kept
    image.close();
  }
  return frames;
}

// 255 colours that suit the whole animation (median cut over a sample of its pixels).
function paletteOf(frames) {
  const sample = [];
  const total = frames.reduce((n, f) => n + f.pixels.length / 4, 0);
  const stride = Math.max(1, Math.floor(total / 60000)) * 4;
  for (const { pixels } of frames) {
    for (let i = 0; i < pixels.length; i += stride) sample.push([pixels[i], pixels[i + 1], pixels[i + 2]]);
  }
  const measure = (list) => {
    let channel = 0, range = -1;
    for (let c = 0; c < 3; c++) {
      let lo = 255, hi = 0;
      for (const p of list) { if (p[c] < lo) lo = p[c]; if (p[c] > hi) hi = p[c]; }
      if (hi - lo > range) { range = hi - lo; channel = c; }
    }
    return { list, channel, score: range * Math.sqrt(list.length) };
  };
  const boxes = [measure(sample)];
  while (boxes.length < CLEAR_PIXEL) {
    let best = 0;
    for (let i = 1; i < boxes.length; i++) if (boxes[i].score > boxes[best].score) best = i;
    const box = boxes[best];
    if (box.score <= 0) break;
    box.list.sort((a, b) => a[box.channel] - b[box.channel]);
    const half = box.list.length >> 1;
    boxes.splice(best, 1, measure(box.list.slice(0, half)), measure(box.list.slice(half)));
  }
  return boxes.map(({ list }) => [0, 1, 2].map((c) => Math.round(list.reduce((s, p) => s + p[c], 0) / (list.length || 1))));
}

// The whole GIF as bytes, or null as soon as it grows past limit.
function encode(frames, w, h, limit) {
  const palette = paletteOf(frames);
  const near = new Int16Array(32768).fill(-1);
  const nearest = (r, g, b) => {
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    if (near[key] < 0) {
      let best = 0, bestD = Infinity;
      for (let i = 0; i < palette.length; i++) {
        const [pr, pg, pb] = palette[i];
        const d = 2 * (r - pr) ** 2 + 4 * (g - pg) ** 2 + 3 * (b - pb) ** 2;
        if (d < bestD) { bestD = d; best = i; }
      }
      near[key] = best;
    }
    return near[key];
  };
  const out = [];
  const word = (n) => out.push(n & 255, (n >> 8) & 255);
  const text = (s) => { for (const c of s) out.push(c.charCodeAt(0)); };
  text('GIF89a'); word(w); word(h); out.push(0xf7, 0, 0);
  for (let i = 0; i < 256; i++) out.push(...(palette[i] ?? [0, 0, 0]));
  out.push(0x21, 0xff, 11); text('NETSCAPE2.0'); out.push(3, 1, 0, 0, 0);       // loop for ever
  const before = new Int16Array(w * h).fill(-1);
  const now = new Uint8Array(w * h);
  for (const frame of frames) {
    const p = frame.pixels;
    for (let i = 0; i < now.length; i++) {
      const colour = nearest(p[i * 4], p[i * 4 + 1], p[i * 4 + 2]);
      now[i] = colour === before[i] ? CLEAR_PIXEL : colour;
      before[i] = colour;
    }
    out.push(0x21, 0xf9, 4, 0x05); word(Math.max(2, Math.round(frame.delay))); out.push(CLEAR_PIXEL, 0);
    out.push(0x2c); word(0); word(0); word(w); word(h); out.push(0, 8);
    lzw(now, out);
    if (out.length > limit) return null;
  }
  out.push(0x3b);
  return out.length <= limit ? Uint8Array.from(out) : null;
}

// GIF's LZW packing of one frame, in blocks of up to 255 bytes.
function lzw(pixels, out) {
  const CLEAR = 256, END = 257;
  let size = 9, next = 258, buffer = 0, bits = 0;
  let block = [];
  const flush = () => { if (block.length) { out.push(block.length, ...block); block = []; } };
  const emit = (code) => {
    buffer |= code << bits;
    bits += size;
    while (bits >= 8) {
      block.push(buffer & 255);
      buffer >>>= 8;
      bits -= 8;
      if (block.length === 255) flush();
    }
  };
  const table = new Map();
  emit(CLEAR);
  let prefix = pixels[0];
  for (let i = 1; i < pixels.length; i++) {
    const k = pixels[i];
    const key = (prefix << 8) | k;
    const found = table.get(key);
    if (found !== undefined) { prefix = found; continue; }
    emit(prefix);
    if (next < 4096) {
      if (next === 1 << size) size++;
      table.set(key, next++);
    } else {
      emit(CLEAR);
      table.clear();
      size = 9;
      next = 258;
    }
    prefix = k;
  }
  emit(prefix);
  emit(END);
  if (bits) block.push(buffer & 255);
  flush();
  out.push(0);
}
