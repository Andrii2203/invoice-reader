// node test.mjs [шлях до server.mjs] — справжній клієнт MCP запускає сервер як окрему програму (так само, як Claude чи Cursor) і перевіряє обидва інструменти.
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport, getDefaultEnvironment } from "@modelcontextprotocol/client/stdio";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const R = fileURLToPath(new URL("..", import.meta.url)), S = [join(R, "strona/samples"), join(R, "samples")].find(existsSync), T = mkdtempSync(join(tmpdir(), "faktury-mcp-"));
const SERVER = process.argv[2] ?? join(R, "mcp/server.mjs"); let zle = 0; const ok = (n, w, x = "") => { console.log(w ? "ok  " : "ZLE ", n, w ? "" : x); zle += !w; };
const klient = async (sek) => {  // окрема програма-сервер; sek = терпіння відповіді замість 25 с
  const c = new Client({ name: "test", version: "1" }); await c.connect(new StdioClientTransport({ command: process.execPath, args: [SERVER], stderr: sek ? "ignore" : "inherit", env: { ...getDefaultEnvironment(), ...(sek ? { INVOICE_READER_SECONDS: sek } : {}) } }));
  return { c, call: async (name, a) => { const r = await c.callTool({ name, arguments: a }), t = r.content[0].text; return r.isError ? { blad: t } : JSON.parse(t); } };
};
const { c, call } = await klient();
const { tools } = await c.listTools(); ok("два інструменти", tools.map((t) => t.name).join() === "read_invoices,save_invoices", tools);
for (const f of ["sample-1.pdf", "sample-2.pdf", "sample-3.pdf"]) copyFileSync(join(S, f), join(T, f));
writeFileSync(join(T, "zepsuty.PDF"), "to nie jest pdf"); writeFileSync(join(T, "inne.txt"), "x");
let t = performance.now(); const jeden = await call("read_invoices", { path: join(T, "sample-1.pdf") }); const start = performance.now() - t;
const f = jeden.invoices?.[0]; // у зразку номер підписано «Our ref»: рушій його не знає й має сказати про це, а не вигадати
ok("одна фактура: суми й товари, відсутній номер позначено", f?.fields.total_gross === 336 && f.items.length === 2 && f.items_add_up && f.fields.number === null && Object.keys(f.to_check).join() === "number", JSON.stringify(jeden).slice(0, 400));
t = performance.now(); const teka = await call("read_invoices", { path: T, items: false }); ok("тека: 4 PDF, чужий .txt не враховано, зіпсований не спиняє решту", teka.files_found === 4 && teka.invoices.filter((x) => x.error).length === 1, JSON.stringify(teka));
console.log(`перший виклик ${Math.round(start)} мс, далі ${Math.round((performance.now() - t) / 4)} мс на файл`);
for (const e of ["xlsx", "csv", "json"]) { const o = join(T, "wynik." + e), r = await call("save_invoices", { path: T, output: o }); ok("збережено " + e, r.invoices === 3 && r.not_read.length === 1 && existsSync(o), JSON.stringify(r)); }
const przed = readFileSync(join(T, "wynik.csv")); const drugi = await call("save_invoices", { path: T, output: join(T, "wynik.csv") });
ok("наявний файл не перезаписано", /already exists/.test(drugi.blad) && przed.equals(readFileSync(join(T, "wynik.csv"))), JSON.stringify(drugi));
ok("з дозволом перезаписано", (await call("save_invoices", { path: T, output: join(T, "wynik.csv"), overwrite: true })).invoices === 3);
ok("неповний шлях відхилено", /full path/.test((await call("read_invoices", { path: "sample-1.pdf" })).blad)); ok("чужий формат відхилено", /must end/.test((await call("save_invoices", { path: T, output: join(T, "a.exe") })).blad));
ok("немає файлу", /Nothing found/.test((await call("read_invoices", { path: join(T, "nema.pdf") })).blad));
// сторінка без тексту = скан; PDF складено тут
writeFileSync(join(T, "skan.pdf"), "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF");
ok("порожня сторінка: зрозуміла відмова", /No readable text/.test((await call("read_invoices", { path: join(T, "skan.pdf") })).invoices?.[0].error));
// скан і фото з вигаданого зразка sample-1 (zrazky_skan.py): фото лежить боком, з нахилом і тінню; мають вийти ті самі суми й товари, що з PDF
const F = join(R, "mcp/test-files"), DF = join(T, "skany"), W1 = f.fields; mkdirSync(DF);
for (const [n, z] of [["scan.pdf", "a.pdf"], ["photo.jpg", "b.JPG"], ["photo.jpg", "c.jpeg"]]) copyFileSync(join(F, n), join(DF, z)); writeFileSync(join(DF, "d.heic"), "x"); writeFileSync(join(DF, "e.png"), "to nie jest obraz");
t = performance.now(); const sk = await call("read_invoices", { path: DF }), [a1, b1, c1, d1, e1] = sk.invoices ?? []; console.log(`3 скани й фото за ${Math.round(performance.now() - t)} мс`);
for (const [n, x] of [["скан", a1], ["фото боком", b1], ["те саме фото", c1]]) ok(n + ": поля як у PDF, товари сходяться", x?.read_from && JSON.stringify(x.fields) === JSON.stringify(W1) && x.items.length === 2 && x.items_add_up, JSON.stringify(x).slice(0, 500));
ok("HEIC і зіпсована картинка: зрозуміла відмова", /not read. Save it as/.test(d1?.error) && /as a picture/.test(e1?.error), JSON.stringify([d1, e1]));
const zs = await call("save_invoices", { path: DF, output: join(T, "skany.csv") }); ok("таблиця каже, що рядки зі сканів треба звірити", zs.from_scans_or_photos === 3 && zs.not_read?.length === 2 && readFileSync(join(T, "skany.csv"), "utf8").split("Scan or photo: compare").length === 4, JSON.stringify(zs));
// велика тека: сервер із терпінням 2 с замість 25, щоб побачити продовження; у нас фактури jngb (200 PDF), у репозиторії їх немає: 300 копій зразків
let D = join(R, "zrazky/jngb"); if (!existsSync(D)) { mkdirSync(D = join(T, "duzo")); for (let i = 0; i < 300; i++) copyFileSync(join(S, `sample-${i % 3 + 1}.pdf`), join(D, `f${i}.pdf`)); } const ile = readdirSync(D, { recursive: true }).filter((x) => /\.pdf$/i.test(x)).length;
// частини нижче незалежні: у кожної свій сервер, ідуть одночасно
const czytanie = async () => { const { c: c2, call: call2 } = await klient("2"); let off = 0, razem = 0, najw = 0, n = 0, r;
do { r = await call2("read_invoices", { path: D, recursive: true, offset: off }); if (r.blad) break; najw = Math.max(najw, JSON.stringify(r).length); n++; razem += r.files_in_this_answer; off = r.next_offset; } while (off !== undefined && n < 200);
ok(`тека частинами: ${razem} з ${r.files_found}, відповідей ${n}, найбільша ${najw} знаків`, !r.blad && razem === ile && r.files_found === ile && najw < 45000, JSON.stringify(r).slice(0, 300)); await c2.close(); };
const zapis = async () => { const { c: c2, call: call2 } = await klient("2"); let r;
const duzy = join(T, "teka.xlsx"); let razy = 0, przedwczesny = false; do { r = await call2("save_invoices", { path: D, recursive: true, output: duzy }); razy++; if (r.finished === false && existsSync(duzy)) przedwczesny = true; } while (r.finished === false && razy < 60);
ok(`збереження з продовженням: викликів ${razy}, фактур ${r.invoices}, не прочитано ${r.not_read?.length}`, r.finished && razy > 1 && !przedwczesny && r.invoices + r.not_read.length === ile, JSON.stringify(r).slice(0, 300)); await c2.close(); };
// довгий скан: терпіння 0,3 с; відповідь приходить без нього, читання триває, наступний виклик забирає готове
const dlugi = async () => { const { c: c2, call: call2 } = await klient("0.3"); let off = 0, n = 0, r;
let puste = 0; const zebrane = []; do { r = await call2("read_invoices", { path: DF, offset: off }); if (r.blad) break; n++; if (!r.files_in_this_answer) puste += /still being read/.test(r.note); zebrane.push(...r.invoices); off = r.next_offset; } while (off !== undefined && n < 200);
ok(`довгий скан частинами: відповідей ${n}, з них «ще читається» ${puste}`, puste > 0 && zebrane.length === 5 && zebrane[1].fields?.total_gross === 336, JSON.stringify(r).slice(0, 300)); await c2.close(); };
// помічник закрито: програма має завершитись сама, навіть якщо читач фото ще відкритий
const wyjscie = async () => {
const p = spawn(process.execPath, [SERVER], { stdio: ["pipe", "pipe", "ignore"] }), koniec = new Promise((k) => p.on("exit", (kod) => k(kod ?? "зупинено"))); let wyj = ""; p.stdout.on("data", (d) => { wyj += d; });
const wyslij = (o) => p.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...o }) + "\n"); wyslij({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } }); wyslij({ method: "notifications/initialized" });
wyslij({ id: 2, method: "tools/call", params: { name: "read_invoices", arguments: { path: join(DF, "b.JPG") } } }); for (let i = 0; i < 600 && !/"id":2/.test(wyj); i++) await new Promise((k) => setTimeout(k, 100));
p.stdin.end(); const kod = await Promise.race([koniec, new Promise((k) => setTimeout(() => k("не завершилась за 5 с"), 5000))]); if (kod !== 0) p.kill();
ok("після закриття помічника програма завершується сама", kod === 0, kod); ok("у stdout лише повідомлення протоколу", wyj.trim().split("\n").every((l) => { try { return JSON.parse(l).jsonrpc === "2.0"; } catch { return false; } }), wyj.slice(0, 300)); };
await Promise.all([czytanie(), zapis(), dlugi(), wyjscie()]);
await c.close(); console.log("тека:", T); console.log(zle ? `ПОМИЛОК ${zle}` : "УСІ ПРОЙШЛИ"); process.exit(zle ? 1 : 0);
