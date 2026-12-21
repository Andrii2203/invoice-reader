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
const todo = (r) => Object.keys(FIELDS).filter((f) => r.check[f]);

// --- документ: сторінки, рамки, вибір мишкою ---
window.__slowa = () => words;
let words = [], pages = [], boxes = {}, want = null, picked = null, editing = null, turn = 0, ready = null;
function select(row) {
  if (current === row) return;
  current?.tr.classList.remove("on"); current = row; row.tr.classList.add("on"); closePop(); want = null;
  if (!row.text) { $("doc").replaceChildren(row.error); words = []; boxes = {}; return frames(); }
  draw(row);
}
async function draw(row) {
  const my = ++turn; ready = null; $("doc").replaceChildren(); pages = [];
  py.FS.writeFile("/tmp/d.pdf", new Uint8Array(await row.file.arrayBuffer()));
  if (my !== turn) return;
  const d = call("pokaz", "/tmp/d.pdf"); py.FS.unlink("/tmp/d.pdf"); words = d.words; ready = row;
  pages = d.pages.map((q, n) => { const p = document.createElement("div"); p.className = "page"; p.style.aspectRatio = `1 / ${q}`; pointer(p, n); $("doc").append(p); return p; });
  if (d.total > pages.length) $("doc").append(`Only the first ${pages.length} of ${d.total} pages are shown.`);
  frames();
  for (const [n, p] of pages.entries()) {
    const o = call("obraz", n, Math.min(1600, Math.round(p.clientWidth * (devicePixelRatio || 1)))), b = py.FS.readFile("/tmp/p.raw"), im = new ImageData(o.w, o.h), c = document.createElement("canvas");
    for (let y = 0; y < o.h; y++) im.data.set(b.subarray(y * o.stride, y * o.stride + o.w * 4), y * o.w * 4);
    for (let k = 3; k < im.data.length; k += 4) im.data[k] = 255;
    c.width = o.w; c.height = o.h; c.getContext("2d").putImageData(im, 0, 0); p.prepend(c);
    await pause(); if (my !== turn) return;
  }
}
const put = (e, [x0, y0, x1, y1]) => Object.assign(e.style, { left: x0 * 100 + "%", top: y0 * 100 + "%", width: (x1 - x0) * 100 + "%", height: (y1 - y0) * 100 + "%" });
function frames() {
  document.querySelectorAll(".box").forEach((b) => b.remove());
  const row = current, open = row?.text ? todo(row) : []; boxes = {};
  if (row?.text && ready === row) for (const [f, [n, ...r]] of Object.entries(call("gdzie", row.values, row.places))) {
    if (!pages[n]) continue;
    const b = document.createElement("button"), t = document.createElement("span"); b.type = "button"; b.className = "box" + (row.check[f] ? " check" : ""); t.textContent = FIELDS[f]; b.dataset.f = f;
    b.title = `${FIELDS[f]}: ${show(f, row.values[f])}${row.check[f] ? " (" + row.check[f] + ")" : ""}`; b.setAttribute("aria-label", b.title);
    put(b, [r[0] - .003, r[1] - .001, r[2] + .003, r[3] + .001]); b.onclick = () => edit(f); b.append(t); pages[n].append(b); boxes[f] = b;
  }
  const seen = open.filter((f) => boxes[f]), rest = open.filter((f) => !boxes[f]);
  $("all").hidden = !seen.length; $("all").textContent = seen.length === 1 ? "The yellow one is right" : `All ${seen.length} yellow frames are right`;
  const nx = rows.find((r) => r !== row && r.text && todo(r).length); $("next").hidden = !!open.length || !nx; $("next").textContent = nx ? `Next: ${nx.name}` : ""; $("next").onclick = () => select(nx);
  $("missing").replaceChildren(...(rest.length ? ["Not found on the page, click one and then its place: "] : []), ...rest.map((f) => {
    const b = document.createElement("button"); b.type = "button"; b.dataset.f = f; b.textContent = FIELDS[f] + (row.values[f] == null ? "" : ": " + show(f, row.values[f])); b.onclick = () => edit(f); return b; }));
  $("tabs").replaceChildren(...rows.map((r) => { const b = document.createElement("button"), n = r.text ? todo(r).length : 0; b.type = "button"; b.textContent = r.name; b.className = r === row ? "on" : ""; if (n) { const k = document.createElement("b"); k.textContent = n; k.title = `${n} to check`; b.append(k); } b.onclick = () => select(r); return b; }));
}
function closePop() { $("pop").hidden = true; editing = null; picked = null; document.querySelectorAll(".sel").forEach((e) => e.remove()); document.querySelectorAll(".on:is(.box,#missing button)").forEach((e) => e.classList.remove("on")); }
function place(el) {
  const a = el.getBoundingClientRect(), z = $("result").getBoundingClientRect(), p = $("pop"); p.hidden = false;
  p.style.left = Math.max(0, Math.min(a.left - z.left, z.width - p.offsetWidth)) + "px"; p.style.top = a.bottom - z.top + 8 + "px";
}
function edit(f) { // рамка або назва поля, якого не знайдено
  closePop(); editing = f; const b = boxes[f], el = b || $("missing").querySelector(`[data-f=${f}]`); want = b ? null : f;
  el.classList.add("on"); b?.scrollIntoView({ block: "nearest" });
  $("lab").textContent = b ? `${FIELDS[f]}${current.check[f] ? ": " + current.check[f].toLowerCase() : ""}` : `${FIELDS[f]}: click it on the page, type it, or leave empty if there is none`;
  $("val").value = show(f, current.values[f]); $("pick").replaceChildren(); $("ok").hidden = false; place(el); $("val").focus({ preventScroll: true }); $("val").select();
}
function choose(ws, el) { // людина показала місце
  if (!ws.length) return closePop();
  const text = ws.map((w) => w[0]).join(" ").replace(/[\s,;:]+$/, ""), line = ws[0][2], f = want;
  if (f) { closePop(); want = null; return confirm(current, { [f]: call("wartosc", f, text) }, { [f]: line }); }
  closePop(); picked = line; $("ok").hidden = true; $("lab").textContent = "What is this?"; $("val").value = text;
  const open = todo(current);
  $("pick").replaceChildren(...Object.keys(FIELDS).sort((a, b) => open.includes(b) - open.includes(a)).map((k) => { const b = document.createElement("button"); b.type = "button"; b.dataset.f = k; b.textContent = FIELDS[k]; b.className = open.includes(k) ? "todo" : "";
    b.onclick = () => { const v = $("val").value, l = picked; closePop(); confirm(current, { [k]: call("wartosc", k, v) }, { [k]: l }); }; return b; }));
  const s = document.createElement("div"); s.className = "sel"; el.append(s);
  put(s, [Math.min(...ws.map((w) => w[3])), Math.min(...ws.map((w) => w[4])), Math.max(...ws.map((w) => w[5])), Math.max(...ws.map((w) => w[6]))]); place(s); $("pick").firstChild.focus({ preventScroll: true });
}
function pointer(p, n) {
  let a = null, s = null;
  const at = (e) => { const r = p.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  p.onpointerdown = (e) => { if (e.button || e.pointerType === "touch") return; a = at(e); };
  p.onpointermove = (e) => {
    if (!a) return; const b = at(e); if (!s && Math.hypot(b[0] - a[0], b[1] - a[1]) < .006) return;
    if (!s) { p.setPointerCapture(e.pointerId); s = document.createElement("div"); s.className = "sel"; p.append(s); }
    put(s, [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]);
  };
  p.onpointercancel = () => { a = null; s?.remove(); s = null; };
  p.onpointerup = (e) => {
    if (!s) { a = null; return; }
    const b = at(e), [x0, x1] = [a[0], b[0]].sort((x, y) => x - y), [y0, y1] = [a[1], b[1]].sort((x, y) => x - y); a = null; s.remove(); s = null; p.dragged = true; setTimeout(() => { p.dragged = false; });
    choose(words.filter((w) => w[1] === n && (w[3] + w[5]) / 2 >= x0 && (w[3] + w[5]) / 2 <= x1 && (w[4] + w[6]) / 2 >= y0 && (w[4] + w[6]) / 2 <= y1), p);
  };
  p.addEventListener("click", (e) => {
    if (p.dragged) { e.stopPropagation(); return; }
    if (e.target.closest(".box") && !want) return;
    e.stopPropagation(); const [x, y] = at(e); choose(words.filter((w) => w[1] === n && x >= w[3] - .003 && x <= w[5] + .003 && y >= w[4] - .003 && y <= w[6] + .003).slice(0, 1), p);
  }, true);
}
$("pop").onsubmit = (e) => {
  e.preventDefault(); const f = editing; if (!f) return;
  const v = $("val").value, same = v === show(f, current.values[f]); closePop(); want = null;
  confirm(current, { [f]: same ? current.values[f] : call("wartosc", f, v) });
  const n = todo(current).find((k) => boxes[k]) || todo(current)[0]; if (n) edit(n); else if (!$("next").hidden) $("next").focus();
};
$("esc").onclick = () => { closePop(); want = null; };
addEventListener("keydown", (e) => { if (e.key === "Escape") { closePop(); want = null; } });
$("all").onclick = () => { closePop(); confirm(current, Object.fromEntries(todo(current).filter((f) => boxes[f]).map((f) => [f, current.values[f]]))); };

function confirm(row, vals, lines = {}) {
  for (const [f, v] of Object.entries(vals)) {
    if (f in lines) row.places[f] = lines[f]; else if (v !== row.values[f]) delete row.places[f];
    row.values[f] = v; row.inputs[f].dirty = false; row.done.add(f); delete row.check[f];
  }
  const sure = {};
  for (const k in FIELDS) if (!row.check[k]) sure[k] = row.values[k];
  const l = call("naucz", row.text, sure, row.places);
  templates = templates.filter((t) => t.id !== row.id); templates.push({ ...l.template, id: row.id }); templates = templates.slice(-200); save();
  let n = 0;
  for (const o of rows) if (o !== row && o.text) { const before = JSON.stringify([o.values, o.check]); read(o); paint(o); n += before !== JSON.stringify([o.values, o.check]); }
  paint(row); frames();
  const bad = Object.keys(vals).find((f) => l.not_learned.includes(f));
  $("note").textContent = bad ? `Kept, but "${show(bad, vals[bad])}" is not written in this PDF, so it will not be used for other invoices.` : n ? `Learned. Updated ${n} other invoice${n > 1 ? "s" : ""}.` : "Learned.";
}
const fromCell = (row, f) => confirm(row, { [f]: row.inputs[f].dirty ? call("wartosc", f, row.inputs[f].value) : row.values[f] });
function addRow(file, r) {
  const tr = $("rows").insertRow(), row = { name: file.name, id: crypto.randomUUID(), file, places: {}, text: r.text, error: r.error, values: {}, check: {}, done: new Set(), inputs: {}, tr };
  const c = tr.insertCell(); c.textContent = c.title = file.name; tr.onclick = () => select(row); rows.push(row);
  if (r.error) { const e = tr.insertCell(); e.colSpan = 12; e.className = "err"; e.textContent = r.error; return row; }
  for (const f in FIELDS) {
    const td = tr.insertCell(), i = document.createElement("input");
    td.className = f.endsWith("_name") || f === "iban" ? "wide" : f.startsWith("total_") ? "num" : "";
    i.spellcheck = false; i.oninput = () => { i.dirty = true; }; i.onfocus = () => select(row); i.onchange = () => { if (i.dirty) fromCell(row, f); };
    i.onkeydown = (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault(); if (i.dirty || row.check[f]) fromCell(row, f);
      const next = [...document.querySelectorAll("td.check input")]; (next.find((x) => i.compareDocumentPosition(x) & 4) || next[0])?.focus();
    };
    row.inputs[f] = i; td.append(i);
  }
  read(row); paint(row); return row;
}
async function add(files) {
  files = [...files]; if (!files.length || !call) return;
  const pdfs = files.filter((f) => /\.pdf$/i.test(f.name) || f.type === "application/pdf"); let first;
  document.body.classList.add("has"); $("result").hidden = false; $("try").hidden = true;
  for (const [n, f] of pdfs.entries()) {
    $("status").textContent = `Reading ${n + 1} of ${pdfs.length}…`; await pause();
    py.FS.writeFile("/tmp/a.pdf", new Uint8Array(await f.arrayBuffer()));
    const row = addRow(f, call("otworz", "/tmp/a.pdf")); py.FS.unlink("/tmp/a.pdf"); first ??= row;
  }
  if (first) { select(first); frames(); }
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
$("clear").onclick = () => { closePop(); turn++; rows.length = 0; $("rows").replaceChildren(); $("doc").replaceChildren(); current = null; document.body.classList.remove("has"); $("result").hidden = true; $("try").hidden = false; $("note").textContent = ""; };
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
  const raw = (f, ...a) => JSON.parse(js(f, ...a.map((x) => JSON.stringify(x ?? null))));
  call = (f, ...a) => raw(f, ...a, ...(f === "obraz" ? ["/tmp/p.raw"] : []));
  $("status").textContent = "Ready"; $("sample").disabled = false;
} catch (e) { console.error(e); $("status").textContent = "The reader did not load. Reload the page, or try a current Chrome, Edge, Firefox or Safari."; }
