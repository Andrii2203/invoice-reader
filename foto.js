// Reads text on a photo or a scanned page. Runs in a worker, so the page stays usable. Everything is loaded from this site.
import * as ort from "./foto/ort/ort.wasm.bundle.min.mjs";
import { PaddleOcrService } from "./foto/ppu/web/index.js";
const at = (f) => new URL("./foto/" + f, location.href).href, FIND = 1500, READ = 4000, PART = 12;
let start;
const reader = () => start ??= (async () => {
  ort.env.wasm.wasmPaths = at("ort/"); ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(8, Math.max(1, navigator.hardwareConcurrency >> 1)) : 1;
  const s = new PaddleOcrService({ model: { detection: at("models/det.onnx"), recognition: at("models/rec.onnx"), charactersDictionary: at("models/dict.txt") },
    processing: { engine: "canvas-native" }, session: { executionProviders: ["wasm"] }, recognition: { strategy: "per-box", charactersDictionary: [] } });
  await s.initialize(); return s;
})();
const canvas = (w, h) => { const c = new OffscreenCanvas(w, h); return [c, c.getContext("2d", { willReadFrequently: true })]; };
// Lines of text as tilted boxes {x, y: centre, w, h, a: tilt}. The library only gives upright boxes and joins neighbouring lines on a crumpled receipt.
const SURE = .3, SURE_LINE = .5, GROW = 1.6;
async function findLines(s, c) {
  const d = s.detector, q = await d.preprocessDetection(c), p = await d.runInference(q.tensor, q.width, q.height), W = q.width, H = q.height, out = [];
  if (!p) return out;
  const seen = new Uint8Array(W * H), stack = new Int32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    if (seen[i] || p[i] <= SURE) continue;
    let n = 0, top = 0, sum = 0, sx = 0, sy = 0, xx = 0, yy = 0, xy = 0; const px = []; stack[top++] = i; seen[i] = 1;
    while (top) {
      const j = stack[--top], x = j % W, y = (j - x) / W; n++; sum += p[j]; sx += x; sy += y; xx += x * x; yy += y * y; xy += x * y; px.push(x, y);
      for (let v = Math.max(0, y - 1); v <= Math.min(H - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(W - 1, x + 1); u++) { const m = v * W + u; if (!seen[m] && p[m] > SURE) { seen[m] = 1; stack[top++] = m; } }
    }
    if (n < 12 || sum / n < SURE_LINE) continue;
    const mx = sx / n, my = sy / n; let a = Math.atan2(2 * (xy / n - mx * my), xx / n - mx * mx - yy / n + my * my) / 2;
    if (a > Math.PI / 4) a -= Math.PI / 2; else if (a <= -Math.PI / 4) a += Math.PI / 2;
    const span = (a) => { const cos = Math.cos(a), sin = Math.sin(a); let l = 1e9, r = -1e9, o = 1e9, b = -1e9; for (let k = 0; k < px.length; k += 2) { const u = px[k] * cos + px[k + 1] * sin, v = px[k + 1] * cos - px[k] * sin; if (u < l) l = u; if (u > r) r = u; if (v < o) o = v; if (v > b) b = v; } return { l, r, o, b, w: r - l + 1, h: b - o + 1, a }; };
    let f = span(a); if (Math.max(f.w, f.h) < 3 * Math.min(f.w, f.h)) { const g = span(0); if (g.w * g.h <= f.w * f.h * 1.15) f = g; } // the tilt of a short word is not reliable
    if (Math.min(f.w, f.h) < 3) continue;
    const g = f.w * f.h * GROW / (f.w + f.h), u = (f.l + f.r) / 2, v = (f.o + f.b) / 2, z = q.resizeRatio;
    out.push({ x: (u * Math.cos(f.a) - v * Math.sin(f.a) + .5) / z, y: (u * Math.sin(f.a) + v * Math.cos(f.a) + .5) / z, w: (f.w + g) / z, h: (f.h + g) / z, a: f.a });
  }
  return out;
}
const turnPicture = (c, k) => { const [o, x] = k % 2 ? canvas(c.height, c.width) : canvas(c.width, c.height); x.translate(o.width / 2, o.height / 2); x.rotate(k * Math.PI / 2); x.drawImage(c, -c.width / 2, -c.height / 2); return o; }; // k quarter turns clockwise
const turnLine = (b, k, w, h) => k === 1 ? { x: h - b.y, y: b.x, w: b.h, h: b.w, a: b.a } : k === 3 ? { x: b.y, y: w - b.x, w: b.h, h: b.w, a: b.a } : k === 2 ? { ...b, x: w - b.x, y: h - b.y } : b;
const corners = ({ x, y, w, h, a }) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [x + (i * w * Math.cos(a) - j * h * Math.sin(a)) / 2, y + (i * w * Math.sin(a) + j * h * Math.cos(a)) / 2]);
async function readLines(s, c, lines) { // every line is straightened onto a common sheet
  const size = lines.map((b) => { const z = Math.min(1, 64 / b.h); return [z, Math.max(4, Math.round(b.w * z)), Math.max(4, Math.round(b.h * z))]; });
  const [o, x] = canvas(Math.max(...size.map((q) => q[1])), size.reduce((n, q) => n + q[2] + 4, 0)); let y = 0; const boxes = []; x.imageSmoothingQuality = "high";
  for (const [i, b] of lines.entries()) {
    const [z, w, h] = size[i], e = corners(b), l = Math.max(0, Math.floor(Math.min(...e.map((q) => q[0])))), t = Math.max(0, Math.floor(Math.min(...e.map((q) => q[1])))), r = Math.min(c.width, Math.ceil(Math.max(...e.map((q) => q[0])))), d = Math.min(c.height, Math.ceil(Math.max(...e.map((q) => q[1]))));
    x.save(); x.beginPath(); x.rect(0, y, w, h); x.clip(); x.translate(w / 2, y + h / 2); x.scale(z, z); x.rotate(-b.a); if (r > l && d > t) x.drawImage(c, l, t, r - l, d - t, l - b.x, t - b.y, r - l, d - t); x.restore();
    boxes.push({ x: 0, y, width: w, height: h }); y += h + 4;
  }
  return s.recognizeBoxes(o, boxes);
}
async function side(s, c, lines) { // which way is up: read the longest lines each way
  const tall = lines.filter((b) => b.h > b.w * 1.5).length > lines.length / 2, best = [...lines].sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h)).slice(0, 5);
  let top = [-1, 0];
  for (const k of tall ? [1, 3] : [0, 2]) {
    const r = await readLines(s, k ? turnPicture(c, k) : c, best.map((b) => turnLine(b, k, c.width, c.height))), n = r.reduce((a, q) => a + q.text.length, 0);
    const score = r.reduce((a, q) => a + q.confidence * q.text.length, 0) / Math.max(1, n) * Math.min(1, n / 20);
    if (score > top[0]) top = [score, k]; if (!k && score > .9) break;
  }
  return top[1];
}
onmessage = async ({ data: { id, bitmap } }) => {
  if (!bitmap) return void reader().catch(() => { start = null; }); // warm-up
  try {
    const t0 = performance.now(), s = await reader(), t1 = performance.now(), big = Math.max(bitmap.width, bitmap.height);
    const fit = (m) => { const z = Math.min(1, m / big), [c, x] = canvas(Math.round(bitmap.width * z), Math.round(bitmap.height * z)); x.imageSmoothingQuality = "high"; x.drawImage(bitmap, 0, 0, c.width, c.height); return c; };
    let c = fit(READ); const small = fit(FIND), up = c.width / small.width; bitmap.close(); // lines are found on a small copy, letters are read from the full picture
    let found = (await findLines(s, small)).map((b) => ({ x: b.x * up, y: b.y * up, w: b.w * up, h: b.h * up, a: b.a }));
    const t2 = performance.now(), k = found.length ? await side(s, c, found) : 0;
    if (k) { found = found.map((b) => turnLine(b, k, c.width, c.height)); c = turnPicture(c, k); }
    found.sort((a, b) => a.y - b.y || a.x - b.x);
    const w = c.width, h = c.height, part = (b) => { const e = corners(b), v = (i, f) => Math.min(1, Math.max(0, f(...e.map((q) => q[i])) / (i ? h : w))); return [v(0, Math.min), v(1, Math.min), v(0, Math.max), v(1, Math.max)]; };
    postMessage({ id, turn: k, w, h, boxes: found.map(part) });
    const lines = [];
    for (let i = 0; i < found.length; i += PART) { const some = found.slice(i, i + PART); for (const [n, r] of (await readLines(s, c, some)).entries()) if (r.confidence >= .5 && r.text.trim()) lines.push([corners(some[n]), r.text.trim()]); postMessage({ id, done: i + some.length }); }
    postMessage({ id, w, h, lines, find: Math.round(t2 - t1), load: Math.round(t1 - t0), ms: Math.round(performance.now() - t1), threads: ort.env.wasm.numThreads });
  } catch (e) { postMessage({ id, error: String(e?.message || e) }); }
};
