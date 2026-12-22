// Ядро: той самий випущений рушій, що й на сторінці (engine.zip + pozycje.js), запущений у Node через Pyodide. Мережі не торкається.
import { readFile, readdir, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const ASSETS = [join(here, "assets"), join(here, "../strona/wydanie")].find((d) => existsSync(join(d, "engine.zip")));  // assets = тека майбутнього пакета
export const FIELDS = ["number", "issue_date", "due_date", "seller_name", "seller_vat", "buyer_name", "buyer_vat", "iban", "currency", "total_net", "total_tax", "total_gross"];
const WHY = { none: "not found in the document", two: "two different readings", sums: "net + tax does not equal gross" };
// «unsure» рушій ставить майже всьому, поки немає шаблону людини (на прихованих хибних серед таких 2,1 %), тож як позначка воно нічого не каже: про нього — речення в server.mjs.
// Порожні IBAN, термін чи VAT ID здебільшого справді відсутні на бланку (231 з 255), їх видно як null; тривожно, коли немає номера або сум.
const NEEDED = ["number", "total_net", "total_tax", "total_gross"], doubtful = (f, c) => c === "two" || c === "sums" || (c === "none" && NEEDED.includes(f));
const ERRORS = { password: "The PDF is password-protected.", open: "The file could not be opened as a PDF.",
  scan: "No text in this PDF: it is a scan or a photo. This version reads only digital PDFs; the web page https://andrii2203.github.io/invoice-reader/ reads scans." };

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

/** Один PDF → поля, сумнівні місця, рядки товарів. Помилка читання повертається як дані, а не як виняток: одна погана фактура не спиняє теку. */
export async function readInvoice(path) {
  const { py, lines, call } = await start(), file = basename(path);
  let bytes;
  try { bytes = await readFile(path); } catch (e) { return { file, path, error: `The file could not be read (${e.code ?? e.message}).` }; }
  try {
    py.FS.writeFile("/tmp/p.pdf", bytes);
    const o = call("otworz", "/tmp/p.pdf");
    if (o.error) return { file, path, error: ERRORS[o.error] ?? o.error };
    const { values, check, invoice } = call("czytaj", o.text, []), d = call("pokaz", "/tmp/p.pdf");
    let r = { pozycje: [], zgodne: false };
    try { r = lines.pozycje(d.pages, d.words, false, values.total_net, values.total_gross); } catch (e) { console.error(file, e); }
    return { file, path, looks_like_invoice: invoice, fields: values,
      to_check: Object.fromEntries(Object.entries(check).filter(([f, c]) => doubtful(f, c)).map(([f, c]) => [f, WHY[c]])),
      items: r.pozycje.map((x) => ({ description: x.opis ?? null, quantity: x.ilosc, unit_price: x.cena, amount: x.kwota })), items_add_up: !!r.zgodne,
      ...(d.total > d.pages.length ? { note: `Line items were read from the first ${d.pages.length} of ${d.total} pages.` } : {}) };
  } catch (e) { console.error(file, e); return { file, path, error: `The reader failed on this file: ${String(e.message ?? e).trim().split("\n").pop()}` }; }
}

/** Файл або тека → список PDF. */
export async function listPdfs(path, recursive) {
  const s = await stat(path).catch(() => null);
  if (!s) throw new Error(`Nothing found at ${path}`);
  if (s.isFile()) { if (extname(path).toLowerCase() !== ".pdf") throw new Error("Only PDF files are read in this version."); return [path]; }
  const all = await readdir(path, { withFileTypes: true, recursive });
  return all.filter((e) => e.isFile() && extname(e.name).toLowerCase() === ".pdf").map((e) => join(e.parentPath, e.name)).sort();
}

const LABEL = { number: "Invoice number", issue_date: "Issue date", due_date: "Due date", seller_name: "Seller", seller_vat: "Seller VAT ID", buyer_name: "Buyer", buyer_vat: "Buyer VAT ID", iban: "IBAN", currency: "Currency", total_net: "Net", total_tax: "Tax", total_gross: "Gross" };
const doubts = (r) => r.error ? r.error : [...(r.looks_like_invoice ? [] : ["May not be an invoice"]), ...Object.keys(r.to_check).map((f) => LABEL[f])].join(" / ");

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
