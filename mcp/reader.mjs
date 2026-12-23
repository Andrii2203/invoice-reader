// Ядро: той самий випущений рушій, що й на сторінці (engine.zip + pozycje.js), запущений у Node через Pyodide. Мережі не торкається.
import { readFile, readdir, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { availableParallelism } from "node:os";
import { basename, extname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";

const here = fileURLToPath(new URL(".", import.meta.url));
const ASSETS = [join(here, "assets"), join(here, "../strona/wydanie")].find((d) => existsSync(join(d, "engine.zip")));  // assets = тека майбутнього пакета
export const FIELDS = ["number", "issue_date", "due_date", "seller_name", "seller_vat", "buyer_name", "buyer_vat", "iban", "currency", "total_net", "total_discount", "total_tax", "total_gross"];
const WHY = { none: "not found in the document", two: "two different readings", sums: "net + tax does not equal gross" };
// «unsure» рушій ставить майже всьому, поки немає шаблону людини (на прихованих хибних серед таких 2,1 %), тож як позначка воно нічого не каже: про нього — речення в server.mjs.
// Порожні IBAN, термін чи VAT ID здебільшого справді відсутні на бланку (231 з 255), їх видно як null; тривожно, коли немає номера або сум.
const NEEDED = ["number", "total_net", "total_tax", "total_gross"], doubtful = (f, c) => c === "two" || c === "sums" || (c === "none" && NEEDED.includes(f));
const ERRORS = { password: "The PDF is password-protected.", open: "The file could not be opened as a PDF.", picture: "The file could not be opened as a picture.",
  blank: "No readable text was found: the picture may be blurred, too small or empty.", format: "This picture format is not read. Save it as JPG, PNG or PDF and try again." };
const PDF = [".pdf"], PICTURES = [".jpg", ".jpeg", ".png", ".webp"], REFUSED = [".heic", ".heif", ".tif", ".tiff"];  // останні не читаємо, але в теці називаємо, а не мовчки пропускаємо
const SCAN_PAGES = 5, IDLE = 60_000;  // сторінок скану на документ, як на сторінці; потік читача фото займає близько 0,8 ГБ, тож без роботи закривається

let engine;
const start = () => engine ??= (async () => {
  if (!ASSETS) throw new Error("Reader files are missing (engine.zip).");
  const { loadPyodide } = await import(pathToFileURL(join(ASSETS, "lib/pyodide.mjs")).href);
  // stdout належить протоколу MCP: усе, що друкує рушій, іде в stderr
  const py = await loadPyodide({ indexURL: join(ASSETS, "lib/"), stdout: (s) => console.error(s), stderr: (s) => console.error(s) });
  const wheels = JSON.parse(await readFile(join(ASSETS, "lib/wheels.json"), "utf8"));
  for (const w of wheels) py.unpackArchive(new Uint8Array(await readFile(join(ASSETS, "lib", w))), "wheel");  // з пам'яті: loadPackage не розуміє шляхів Windows
  py.unpackArchive(new Uint8Array(await readFile(join(ASSETS, "engine.zip"))), "zip", { extractDir: "/app" });
  const js = py.runPython("import sys; sys.path.insert(0, '/app'); import most; most.js");
  const lines = await import(pathToFileURL(join(ASSETS, "pozycje.js")).href);
  return { py, lines, call: (f, ...a) => JSON.parse(js(f, ...a.map((x) => JSON.stringify(x ?? null)))) };
})();

// Читач сканів і фото: окремий потік, відкривається лише з першим сканом. Більше 4 ядер не прискорюють (заміряно: 1 ядро 5,7 с, 4 — 2,7, 8 — 4,0 на файл).
let eyes;
const open = () => {
  const w = new Worker(new URL("eyes.mjs", import.meta.url), { workerData: { base: pathToFileURL(join(ASSETS, "/")).href, threads: Math.max(1, Math.min(4, availableParallelism() >> 1)) }, stdout: true });  // stdout належить протоколу MCP: потік пише в stderr (eyes.mjs). Не робити w.stdout.pipe(): канал не дає програмі завершитись
  const e = { w, jobs: new Map(), id: 0 }, fail = (x) => { if (eyes === e) eyes = null; for (const j of e.jobs.values()) j.no(x); e.jobs.clear(); };
  w.on("message", (d) => { const j = e.jobs.get(d.id); if (!j || !(d.lines || d.error)) return; e.jobs.delete(d.id); d.error ? j.no(new Error(d.error)) : j.yes(d); });
  w.on("error", (x) => fail(new Error(`the scan reader did not start or stopped (${String(x?.message ?? x).split("\n")[0]}). Digital PDFs are still read.`))); w.on("exit", () => fail(new Error("The scan reader stopped."))); w.unref();
  return e;
};
const look = async (job) => {
  const e = eyes ??= open(); clearTimeout(e.idle); e.w.ref();  // програму тримає лише незакінчене читання
  try { return await new Promise((yes, no) => { e.jobs.set(++e.id, { yes, no }); e.w.postMessage({ id: e.id, ...job }); }); }
  finally { if (!e.jobs.size) { e.w.unref(); e.idle = setTimeout(() => { if (eyes === e) eyes = null; e.w.terminate(); }, IDLE); e.idle.unref(); } }
};
const picture = ({ py, call }, n) => {  // сторінка скану → пікселі, як на сторінці
  const o = call("obraz", n, 2000, "/tmp/p.raw"), b = py.FS.readFile("/tmp/p.raw"), data = new Uint8Array(o.w * o.h * 4);
  for (let y = 0; y < o.h; y++) data.set(b.subarray(y * o.stride, y * o.stride + o.w * 4), y * o.w * 4);
  for (let k = 3; k < data.length; k += 4) data[k] = 255;
  return { page: { w: o.w, h: o.h, data } };
};

/** Один файл за раз: рушій тримає один відкритий документ, а читання скану має паузи, у які міг би влізти інший виклик. */
let line = Promise.resolve();
export const readInvoice = (path) => { const r = line.then(() => readOne(path)); line = r.catch(() => {}); return r; };

/** Один PDF чи фото → поля, сумнівні місця, рядки товарів. Помилка читання повертається як дані, а не як виняток: одна погана фактура не спиняє теку. */
async function readOne(path) {
  const e = await start(), { py, lines, call } = e, file = basename(path), ext = extname(path).toLowerCase();
  if (REFUSED.includes(ext)) return { file, path, error: ERRORS.format };
  let bytes;
  try { bytes = await readFile(path); } catch (e) { return { file, path, error: `The file could not be read (${e.code ?? e.message}).` }; }
  try {
    let text, d, scan = PICTURES.includes(ext), total;
    if (!scan) {
      py.FS.writeFile("/tmp/p.pdf", bytes);
      const o = call("otworz", "/tmp/p.pdf"); scan = o.error === "scan";
      if (o.error && !scan) return { file, path, error: ERRORS[o.error] ?? o.error };
      d = call("pokaz", "/tmp/p.pdf"); text = o.text; total = d.total;
    }
    if (scan) {
      const seen = [];
      if (d) for (let n = 0; n < Math.min(SCAN_PAGES, d.pages.length); n++) seen.push(await look(picture(e, n)));
      else seen.push(await look({ path }));
      d = call("zdjecie", seen); text = d.text;
      if (text.trim().length < 20) return { file, path, error: ERRORS.blank };
    }
    const { values, check, invoice } = call("czytaj", text, []);
    let r = { pozycje: [], zgodne: false };
    try { r = lines.pozycje(d.pages, d.words, scan, values.total_net, values.total_gross); } catch (e) { console.error(file, e); }
    return { file, path, looks_like_invoice: invoice, ...(scan ? { read_from: "scan or photo" } : {}), fields: values,
      to_check: Object.fromEntries(Object.entries(check).filter(([f, c]) => doubtful(f, c)).map(([f, c]) => [f, WHY[c]])),
      items: r.pozycje.map((x) => ({ description: x.opis ?? null, quantity: x.ilosc, unit_price: x.cena, amount: x.kwota })), items_add_up: !!r.zgodne,
      ...(total > d.pages.length ? { note: scan ? `Only the first ${d.pages.length} of ${total} scanned pages were read.` : `Line items were read from the first ${d.pages.length} of ${total} pages.` } : {}) };
  } catch (e) { if (ERRORS[e.message]) return { file, path, error: ERRORS[e.message] }; console.error(file, e); return { file, path, error: `The reader failed on this file: ${String(e.message ?? e).trim().split("\n").pop()}` }; }
}

/** Файл або тека → список PDF і фото. */
export async function listFiles(path, recursive) {
  const s = await stat(path).catch(() => null);
  if (!s) throw new Error(`Nothing found at ${path}`);
  const known = (n) => [...PDF, ...PICTURES, ...REFUSED].includes(extname(n).toLowerCase());
  if (s.isFile()) { if (!known(path)) throw new Error("Only PDF, JPG, PNG and WebP files are read."); return [path]; }
  const all = await readdir(path, { withFileTypes: true, recursive });
  return all.filter((e) => e.isFile() && known(e.name)).map((e) => join(e.parentPath, e.name)).sort();
}

const LABEL = { number: "Invoice number", issue_date: "Issue date", due_date: "Due date", seller_name: "Seller", seller_vat: "Seller VAT ID", buyer_name: "Buyer", buyer_vat: "Buyer VAT ID", iban: "IBAN", currency: "Currency", total_net: "Net", total_discount: "Discount", total_tax: "Tax", total_gross: "Gross" };
const doubts = (r) => r.error ? r.error : [...(r.looks_like_invoice ? [] : ["May not be an invoice"]), ...(r.read_from ? ["Scan or photo: compare with the picture"] : []), ...Object.keys(r.to_check).map((f) => LABEL[f])].join(" / ");

export async function toFile(rows, ext) {
  if (ext === ".json") return JSON.stringify(rows.map(({ path, ...r }) => r), null, 2);
  if (ext === ".csv") {  // лише рядок на фактуру; початок з = + - @ став би в Excel формулою
    const cell = (v) => { let s = String(v ?? ""); if (typeof v !== "number" && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
    return "\ufeff" + [["File", ...Object.values(LABEL), "To check"], ...rows.map((r) => [r.file, ...FIELDS.map((f) => r.fields?.[f]), doubts(r)])].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
  }
  const { lines } = await start(), text = (s) => ({ text: String(s ?? "") }), num = (x, o) => x == null ? { text: "" } : { text: String(x), number: x, ...o };
  const inv = rows.map((r) => [text(r.file), ...FIELDS.map((f) => {
    const v = r.fields?.[f], c = typeof v === "number" ? num(v) : { ...text(v), ...(/^\d{4}-\d\d-\d\d$/.test(v) ? { date: v } : {}) };
    return r.to_check?.[f] ? { ...c, mark: 1 } : c; }), text(doubts(r))]);
  const its = rows.flatMap((r) => (r.items ?? []).map((x) => [text(r.file), text(r.fields.number), text(r.fields.seller_name), text(x.description), num(x.quantity, { plain: true }), num(x.unit_price, { plain: true }),
    { ...num(x.amount), ...(r.items_add_up ? {} : { mark: 1 }) }, text(r.fields.currency), text(r.items_add_up ? "" : "Items do not add up to the total")]));
  return lines.buildXlsx([{ name: "Invoices", headers: ["File", ...Object.values(LABEL), "To check"], rows: inv },
    { name: "Items", headers: ["File", LABEL.number, LABEL.seller_name, "Description", "Quantity", "Unit price", "Amount", LABEL.currency, "To check"], rows: its }]);
}
