// node test.mjs [шлях до server.mjs] — справжній клієнт MCP запускає сервер як окрему програму (так само, як Claude чи Cursor) і перевіряє обидва інструменти.
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport, getDefaultEnvironment } from "@modelcontextprotocol/client/stdio";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const R = fileURLToPath(new URL("..", import.meta.url)), S = [join(R, "strona/samples"), join(R, "samples")].find(existsSync), T = mkdtempSync(join(tmpdir(), "faktury-mcp-"));
const SERVER = process.argv[2] ?? join(R, "mcp/server.mjs"); let zle = 0; const ok = (n, w, x = "") => { console.log(w ? "ok  " : "ZLE ", n, w ? "" : x); zle += !w; };
const c = new Client({ name: "test", version: "1" }); await c.connect(new StdioClientTransport({ command: process.execPath, args: [SERVER], stderr: "inherit" }));
const call = async (name, a) => { const r = await c.callTool({ name, arguments: a }), t = r.content[0].text; return r.isError ? { blad: t } : JSON.parse(t); };
const { tools } = await c.listTools(); ok("два інструменти", tools.map((t) => t.name).join() === "read_invoices,save_invoices", tools);
for (const f of ["sample-1.pdf", "sample-2.pdf", "sample-3.pdf"]) copyFileSync(join(S, f), join(T, f));
writeFileSync(join(T, "zepsuty.PDF"), "to nie jest pdf"); writeFileSync(join(T, "inne.txt"), "x");
let t = performance.now(); const jeden = await call("read_invoices", { path: join(T, "sample-1.pdf") }); const start = performance.now() - t;
const f = jeden.invoices?.[0]; // у зразку номер підписано «Our ref»: рушій його не знає й має сказати про це, а не вигадати
ok("одна фактура: суми й товари, відсутній номер позначено", f?.fields.total_gross === 336 && f.items.length === 2 && f.items_add_up && f.fields.number === null && Object.keys(f.to_check).join() === "number", JSON.stringify(jeden).slice(0, 400));
t = performance.now(); const teka = await call("read_invoices", { path: T, items: false }); ok("тека: 4 PDF, зіпсований не спиняє решту", teka.files_found === 4 && teka.invoices.filter((x) => x.error).length === 1, JSON.stringify(teka));
console.log(`перший виклик ${Math.round(start)} мс, далі ${Math.round((performance.now() - t) / 4)} мс на файл`);
for (const e of ["xlsx", "csv", "json"]) { const o = join(T, "wynik." + e), r = await call("save_invoices", { path: T, output: o }); ok("збережено " + e, r.invoices === 3 && r.not_read.length === 1 && existsSync(o), JSON.stringify(r)); }
const przed = readFileSync(join(T, "wynik.csv")); const drugi = await call("save_invoices", { path: T, output: join(T, "wynik.csv") });
ok("наявний файл не перезаписано", /already exists/.test(drugi.blad) && przed.equals(readFileSync(join(T, "wynik.csv"))), JSON.stringify(drugi));
ok("з дозволом перезаписано", (await call("save_invoices", { path: T, output: join(T, "wynik.csv"), overwrite: true })).invoices === 3);
ok("неповний шлях відхилено", /full path/.test((await call("read_invoices", { path: "sample-1.pdf" })).blad)); ok("чужий формат відхилено", /must end/.test((await call("save_invoices", { path: T, output: join(T, "a.exe") })).blad));
ok("немає файлу", /Nothing found/.test((await call("read_invoices", { path: join(T, "nema.pdf") })).blad));
// сторінка без тексту = скан; PDF складено тут
writeFileSync(join(T, "skan.pdf"), "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF");
ok("скан: зрозуміла відмова", /scan or a photo/.test((await call("read_invoices", { path: join(T, "skan.pdf") })).invoices?.[0].error));
// велика тека: сервер із терпінням 2 с замість 25, щоб побачити продовження; у нас фактури jngb (200 PDF), у репозиторії їх немає: 300 копій зразків
let D = join(R, "zrazky/jngb"); if (!existsSync(D)) { mkdirSync(D = join(T, "duzo")); for (let i = 0; i < 300; i++) copyFileSync(join(S, `sample-${i % 3 + 1}.pdf`), join(D, `f${i}.pdf`)); }
const c2 = new Client({ name: "test", version: "1" }); await c2.connect(new StdioClientTransport({ command: process.execPath, args: [SERVER], stderr: "ignore", env: { ...getDefaultEnvironment(), INVOICE_READER_SECONDS: "2" } }));
const call2 = async (name, a) => { const r = await c2.callTool({ name, arguments: a }), t = r.content[0].text; return r.isError ? { blad: t } : JSON.parse(t); };
let off = 0, razem = 0, najw = 0, n = 0, r;
do { r = await call2("read_invoices", { path: D, recursive: true, offset: off }); if (r.blad) break; najw = Math.max(najw, JSON.stringify(r).length); n++; razem += r.files_in_this_answer; off = r.next_offset; } while (off);
ok(`тека частинами: ${razem} з ${r.files_found}, відповідей ${n}, найбільша ${najw} знаків`, !r.blad && razem === r.files_found && najw < 45000, JSON.stringify(r).slice(0, 300));
await c2.close(); await c2.connect(new StdioClientTransport({ command: process.execPath, args: [SERVER], stderr: "ignore", env: { ...getDefaultEnvironment(), INVOICE_READER_SECONDS: "2" } }));
const duzy = join(T, "teka.xlsx"); let razy = 0, przedwczesny = false; do { r = await call2("save_invoices", { path: D, recursive: true, output: duzy }); razy++; if (r.finished === false && existsSync(duzy)) przedwczesny = true; } while (r.finished === false && razy < 60);
ok(`збереження з продовженням: викликів ${razy}, фактур ${r.invoices}, не прочитано ${r.not_read?.length}`, r.finished && razy > 1 && !przedwczesny && r.invoices + r.not_read.length === razem, JSON.stringify(r).slice(0, 300));
await c2.close(); await c.close(); console.log("тека:", T); console.log(zle ? `ПОМИЛОК ${zle}` : "УСІ ПРОЙШЛИ"); process.exit(zle ? 1 : 0);
