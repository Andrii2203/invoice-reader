import { loadPyodide } from "./lib/pyodide.mjs";
const $ = (id) => document.getElementById(id), KEY = "invoice-reader-templates";
const FIELDS = { number: "Invoice no.", issue_date: "Issued", due_date: "Due", seller_name: "Seller", seller_vat: "Seller VAT ID", buyer_name: "Buyer",
  buyer_vat: "Buyer VAT ID", iban: "IBAN", currency: "Currency", total_net: "Net", total_tax: "Tax", total_gross: "Total" };
const rows = [];
let templates = [], call, current;
try { templates = JSON.parse(localStorage.getItem(KEY)) || []; } catch { templates = []; }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(templates)); } catch { $("note").textContent = "This browser does not let me remember corrections after you close the page."; } };
const show = (f, v) => v == null ? "" : typeof v === "number" ? v.toFixed(2) : String(v);
const pause = () => new Promise((r) => setTimeout(r));

function read(row) {
  const r = call("czytaj", row.text, templates);
  row.known = r.known;
  for (const f in FIELDS) if (!row.done.has(f)) { row.values[f] = r.values[f]; row.check[f] = r.check[f]; }
  if (!r.invoice && !r.known) for (const f in FIELDS) if (!row.done.has(f)) row.check[f] = "New form: fill it in once";
}
function paint(row) {
  for (const f in FIELDS) {
    const i = row.inputs[f];
    if (i !== document.activeElement || !i.dirty) i.value = show(f, row.values[f]);
    i.parentElement.classList.toggle("check", !!row.check[f]);
    i.title = row.check[f] || "";
    i.setAttribute("aria-label", `${FIELDS[f]}, ${row.name}${row.check[f] ? ", please check: " + row.check[f] : ""}`);
  }
}
function select(row) {
  if (current === row) return;
  current?.tr.classList.remove("on"); current = row; row.tr.classList.add("on");
  $("pdf").src = row.url; $("pdf").hidden = false;
}
function confirm(row, f) {
  const i = row.inputs[f], v = i.dirty ? call("wartosc", f, i.value) : row.values[f];
  i.dirty = false; row.values[f] = v; row.done.add(f); delete row.check[f];
  const sure = {};
  for (const k in FIELDS) if (!row.check[k]) sure[k] = row.values[k];
  const l = call("naucz", row.text, sure);
  templates = templates.filter((t) => t.id !== row.id); templates.push({ ...l.template, id: row.id }); templates = templates.slice(-200); save();
  let n = 0;
  for (const o of rows) if (o !== row && o.text) { const before = JSON.stringify([o.values, o.check]); read(o); paint(o); n += before !== JSON.stringify([o.values, o.check]); }
  paint(row);
  $("note").textContent = l.not_learned.includes(f) ? `Kept, but "${show(f, v)}" is not written in this PDF, so it will not be used for other invoices.`
    : n ? `Learned. Updated ${n} other invoice${n > 1 ? "s" : ""}.` : "Learned.";
}
function addRow(file, r) {
  const tr = $("rows").insertRow(), row = { name: file.name, id: crypto.randomUUID(), url: URL.createObjectURL(file), text: r.text, error: r.error, values: {}, check: {}, done: new Set(), inputs: {}, tr };
  const c = tr.insertCell(); c.textContent = c.title = file.name; tr.onclick = () => select(row); rows.push(row);
  if (r.error) { const e = tr.insertCell(); e.colSpan = 12; e.className = "err"; e.textContent = r.error; return row; }
  for (const f in FIELDS) {
    const td = tr.insertCell(), i = document.createElement("input");
    td.className = f.endsWith("_name") || f === "iban" ? "wide" : f.startsWith("total_") ? "num" : "";
    i.spellcheck = false; i.oninput = () => { i.dirty = true; }; i.onfocus = () => select(row); i.onchange = () => { if (i.dirty) confirm(row, f); };
    i.onkeydown = (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault(); if (i.dirty || row.check[f]) confirm(row, f);
      const next = [...document.querySelectorAll("td.check input")]; (next.find((x) => i.compareDocumentPosition(x) & 4) || next[0])?.focus();
    };
    row.inputs[f] = i; td.append(i);
  }
  read(row); paint(row); return row;
}
async function add(files) {
  files = [...files]; if (!files.length || !call) return;
  const pdfs = files.filter((f) => /\.pdf$/i.test(f.name) || f.type === "application/pdf"); let first;
  $("result").hidden = false; $("try").hidden = true;
  for (const [n, f] of pdfs.entries()) {
    $("status").textContent = `Reading ${n + 1} of ${pdfs.length}…`; await pause();
    py.FS.writeFile("/tmp/a.pdf", new Uint8Array(await f.arrayBuffer()));
    const row = addRow(f, call("otworz", "/tmp/a.pdf")); py.FS.unlink("/tmp/a.pdf"); first ??= row;
  }
  if (first) select(first);
  $("status").textContent = pdfs.length < files.length ? "Only PDF files can be read; the others were skipped." : "Ready";
}
function download(name, type, text) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const good = () => rows.filter((r) => r.text);
// клітинка, що починається з = + - @, в Excel стала б формулою
const cell = (s) => { s = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? "'" + s : s; return /[",;\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
$("csv").onclick = () => download("invoices.csv", "text/csv", "\ufeff" + [["File", ...Object.values(FIELDS), "To check"], ...good().map((r) => [r.name, ...Object.keys(FIELDS).map((f) => show(f, r.values[f])),
  Object.keys(FIELDS).filter((f) => r.check[f]).map((f) => FIELDS[f]).join(" / ")])].map((r) => r.map(cell).join(",")).join("\r\n"));
$("json").onclick = () => download("invoices.json", "application/json", JSON.stringify(good().map((r) => ({ file: r.name, ...r.values, to_check: Object.keys(FIELDS).filter((f) => r.check[f]) })), null, 2));
$("clear").onclick = () => { rows.forEach((r) => URL.revokeObjectURL(r.url)); rows.length = 0; $("rows").replaceChildren(); $("pdf").hidden = true; $("pdf").removeAttribute("src"); current = null; $("result").hidden = true; $("try").hidden = false; $("note").textContent = ""; };
$("forget").onclick = () => { templates = []; localStorage.removeItem(KEY); $("status").textContent = "Forgotten. Invoices will be read from scratch."; };
$("file").onchange = (e) => { add(e.target.files); e.target.value = ""; };
$("sample").onclick = async () => add(await Promise.all([1, 2, 3].map(async (n) => new File([await (await fetch(`samples/sample-${n}.pdf`)).blob()], `sample-${n}.pdf`, { type: "application/pdf" }))));
addEventListener("dragover", (e) => { e.preventDefault(); $("drop").classList.add("over"); });
addEventListener("dragleave", () => $("drop").classList.remove("over"));
addEventListener("drop", (e) => { e.preventDefault(); $("drop").classList.remove("over"); add(e.dataTransfer.files); });
$("head").innerHTML = "<th>File</th>" + Object.values(FIELDS).map((f) => `<th>${f}</th>`).join("");
let py;
try {
  py = await loadPyodide({ indexURL: new URL("./lib/", location.href).href });
  const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r; };
  await py.loadPackage((await (await get("lib/wheels.json")).json()).map((f) => new URL("./lib/" + f, location.href).href));
  py.unpackArchive(await (await get("engine.zip")).arrayBuffer(), "zip", { extractDir: "/app" });
  const js = py.runPython("import sys; sys.path.insert(0, '/app'); import most; most.js");
  call = (f, ...a) => JSON.parse(js(f, ...a.map((x) => JSON.stringify(x ?? null))));
  $("status").textContent = "Ready"; $("sample").disabled = false;
} catch (e) { console.error(e); $("status").textContent = "The reader did not load. Reload the page, or try a current Chrome, Edge, Firefox or Safari."; }
