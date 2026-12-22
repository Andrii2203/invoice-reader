// Читач сканів і фото: той самий foto.js, що й на сторінці, без змін, у потоці Node. Тут лише підставки для браузера: полотно, адреса сторінки, читання файлів із диска.
import { parentPort, workerData } from "node:worker_threads";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createCanvas, loadImage, ImageData } from "@napi-rs/canvas";

console.log = console.info = console.debug = console.error;  // stdout належить протоколу MCP
const G = globalThis, { base, threads } = workerData;  // base: file:///…/assets/
G.OffscreenCanvas = class { constructor(w, h) { return createCanvas(w, h); } static [Symbol.hasInstance](v) { return typeof v?.getContext === "function"; } };
G.ImageData ??= ImageData; G.self = G; G.location = { href: base }; G.crossOriginIsolated = threads > 1;
Object.defineProperty(G, "navigator", { value: { hardwareConcurrency: threads * 2 }, configurable: true });
G.fetch = async (u) => {  // лише свої файли з диска: мережі немає навіть випадково
  u = String(u); if (!u.startsWith("file:")) throw new Error("The network is not used: " + u);
  return new Response(await readFile(fileURLToPath(u)), { headers: { "content-type": u.endsWith(".wasm") ? "application/wasm" : "application/octet-stream" } });
};
URL.createObjectURL = () => new URL("foto/ort/ort-wasm-simd-threaded.mjs", base).href;  // для кількох ядер бібліотека хоче blob:, а Node вантажить модулі лише з file:
G.postMessage = (m) => parentPort.postMessage(m); G.onmessage = null;  // foto.js присвоює onmessage: у модулі змінна мусить уже існувати
await import(new URL("foto.js", base).href);

parentPort.on("message", async ({ id, page, path }) => {
  try {
    let bitmap;
    if (page) { bitmap = createCanvas(page.w, page.h); bitmap.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(page.data.buffer, page.data.byteOffset, page.data.byteLength), page.w, page.h), 0, 0); }
    else {  // спершу 1:1 на полотно: зменшення з полотна на полотно збігається з Chrome піксель у піксель, а прямо з файла — ні
      let img; try { img = await loadImage(await readFile(path)); } catch { return parentPort.postMessage({ id, error: "picture" }); }
      bitmap = createCanvas(img.width, img.height); bitmap.getContext("2d").drawImage(img, 0, 0);
    }
    bitmap.close = () => {};
    await G.onmessage({ data: { id, bitmap } });
  } catch (e) { parentPort.postMessage({ id, error: String(e?.message || e) }); }
});
parentPort.postMessage({ ready: true });
