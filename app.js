import { loadPyodide } from "./lib/pyodide.mjs";
import { LANG } from "./lang.js";
const $ = (id) => document.getElementById(id), KEY = "invoice-reader-templates";
let lang = document.documentElement.lang, T = LANG[lang], own = true; const FIELDS = { ...T.f }, OWN = "invoice-reader-fields", why = (c) => T.r[c] || c;
let state = "loading"; const status = (s, text) => { state = s; $("status").textContent = text ?? T[s]; };
const note = (s, warn) => { $("note").textContent = s; $("note").className = warn ? "warn" : ""; };
const rows = [];
let templates = [], call, current, lines;
const learned = () => { try { templates = JSON.parse(localStorage.getItem(KEY)) || []; } catch { templates = []; } }; learned();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(templates)); } catch { note(T.nosave, 1); } };
const show = (f, v) => v == null ? "" : typeof v === "number" ? v.toFixed(2) : String(v);
const pause = () => new Promise((r) => setTimeout(r));

function read(row) {
  const r = call("czytaj", row.text, templates);
  row.known = r.known;
  for (const f in FIELDS) if (!row.done.has(f)) { row.values[f] = r.values[f]; row.check[f] = r.check[f]; }
  if (!r.invoice && !r.known) for (const f in T.f) if (!row.done.has(f)) row.check[f] = "form";
}
function paint(row) {
  for (const f in FIELDS) {
    const i = row.inputs[f];
    if (i !== document.activeElement || !i.dirty) i.value = show(f, row.values[f]);
    i.parentElement.classList.toggle("check", !!row.check[f]);
    i.title = [show(f, row.values[f]), row.check[f] && why(row.check[f])].filter(Boolean).join(" · ");
    i.setAttribute("aria-label", `${FIELDS[f]}, ${row.name}${row.check[f] ? `, ${T.check}: ` + why(row.check[f]) : ""}`);
  }
}
const todo = (r) => Object.keys(FIELDS).filter((f) => r.check[f]);

// --- документ: сторінки, рамки, вибір мишкою ---
window.__slowa = () => words;
let words = [], pages = [], boxes = {}, want = null, picked = null, editing = null, turn = 0, ready = null;
function select(row) {
  if (current === row) return;
  current?.tr.classList.remove("on"); current = row; row.tr.classList.add("on"); closePop(); want = null;
  if (!row.text && !row.photo) { turn++; $("doc").replaceChildren(T.e[row.error]); words = []; boxes = {}; return frames(); }
  row.photo ? drawPhoto(row) : draw(row);
}
const sheet = (q, n) => { const p = document.createElement("div"); p.className = "page"; p.style.aspectRatio = `1 / ${q}`; pointer(p, n); $("doc").append(p); return p; };
function drawPhoto(row) { // фото видно одразу; знайдені рядки з'являються, поки читається
  turn++; ready = null; $("doc").replaceChildren(); words = [];
  pages = row.photo.map((s, n) => { const p = sheet(s.canvas.height / s.canvas.width, n); p.prepend(s.canvas); if (!row.text) for (const [i, b] of (s.boxes || []).entries()) { const e = document.createElement("i"); e.className = i < s.done ? "line read" : "line"; put(e, b); p.append(e); } return p; });
  if (row.text) { words = row.words; call("pokaz_zdjecie", words); ready = row; }
  frames();
}
async function draw(row) {
  const my = ++turn; ready = null; $("doc").replaceChildren(); pages = [];
  py.FS.writeFile("/tmp/d.pdf", new Uint8Array(await row.file.arrayBuffer()));
  if (my !== turn) return;
  const d = call("pokaz", "/tmp/d.pdf"); py.FS.unlink("/tmp/d.pdf"); words = d.words; ready = row;
  pages = d.pages.map(sheet);
  if (d.total > pages.length) $("doc").append(T.pages(pages.length, d.total));
  frames();
  for (const [n, p] of pages.entries()) {
    p.prepend(raster(n, Math.min(1600, Math.round(p.clientWidth * (devicePixelRatio || 1)))));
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
    b.title = `${FIELDS[f]}: ${show(f, row.values[f])}${row.check[f] ? " (" + why(row.check[f]) + ")" : ""}`; b.setAttribute("aria-label", b.title);
    put(b, [r[0] - .003, r[1] - .001, r[2] + .003, r[3] + .001]); b.onclick = () => edit(f); b.append(t); pages[n].append(b); boxes[f] = b;
  }
  const seen = open.filter((f) => boxes[f]);
  $("all").hidden = !seen.length; $("all").textContent = seen.length === 1 ? T.oneok : T.allok(seen.length);
  const nx = rows.find((r) => r !== row && r.text && todo(r).length); $("next").hidden = !!open.length || !nx; $("next").textContent = nx ? T.next(nx.name) : ""; $("next").onclick = () => select(nx);
  fieldList(row);
  $("tabs").replaceChildren(...rows.map((r) => { const b = document.createElement("button"), n = r.text ? todo(r).length : 0; b.type = "button"; b.textContent = r.name; b.className = r === row ? "on" : ""; if (n) { const k = document.createElement("b"); k.textContent = n; k.title = `${T.tocheck}: ${n}`; b.append(k); } b.onclick = () => select(r); return b; }));
  drawItems();
}

// --- список полів поряд із документом: усі назви й значення; власні поля додає людина ---
function fieldList(row) {
  const on = !!row?.text; $("addf").hidden = !on; $("missing").hidden = !on || !Object.keys(FIELDS).some((f) => f !== "total_discount" && row.values[f] == null);
  if (!on) return $("fields").replaceChildren(row?.photo ? T.e.busy : "");
  $("fields").replaceChildren(...Object.keys(FIELDS).map((f) => {
    const d = document.createElement("div"), b = document.createElement("button"), n = document.createElement("span"), v = document.createElement("b"); b.type = "button"; b.dataset.f = f; b.className = row.check[f] ? "check" : "";
    n.textContent = FIELDS[f]; v.textContent = row.values[f] == null ? "—" : typeof row.values[f] === "number" ? money(row.values[f]) : row.values[f]; b.title = row.check[f] ? why(row.check[f]) : ""; b.append(n, v); d.append(b);
    b.onclick = () => edit(f, b); b.onmouseenter = b.onfocus = () => boxes[f]?.classList.add("hi"); b.onmouseleave = b.onblur = () => boxes[f]?.classList.remove("hi");
    if (f.startsWith("x:")) { const x = document.createElement("button"); x.type = "button"; x.className = "quiet x"; x.textContent = "×"; x.title = T.fdel; x.setAttribute("aria-label", `${T.fdel}: ${FIELDS[f]}`); x.onclick = () => dropField(f); d.append(x); }
    return d; }));
}
const saveOwn = () => { try { localStorage.setItem(OWN, JSON.stringify(Object.keys(FIELDS).filter((f) => f.startsWith("x:")).map((f) => f.slice(2)))); } catch { note(T.nosave, 1); } };
const head = () => { $("head").replaceChildren(...[T.file, ...Object.values(FIELDS)].map((t) => Object.assign(document.createElement("th"), { textContent: t, title: t }))); document.querySelectorAll("#rows td.err").forEach((c) => { c.colSpan = Object.keys(FIELDS).length; }); };
function addField(name) { // повертає ключ поля; наявна назва не подвоюється
  name = name.trim().replace(/\s+/g, " "); if (!name) return null;
  const same = Object.keys(FIELDS).find((f) => FIELDS[f].toLowerCase() === name.toLowerCase()); if (same) return same;
  const f = "x:" + name; FIELDS[f] = name; saveOwn(); head(); for (const r of rows) if (r.text) { cellFor(r, f); read(r); paint(r); }
  return f;
}
function dropField(f) { closePop(); delete FIELDS[f]; saveOwn(); for (const r of rows) if (r.text) { r.inputs[f].parentElement.remove(); for (const o of [r.inputs, r.values, r.check, r.places]) delete o[f]; r.done.delete(f); } head(); frames(); }
$("addf").onsubmit = (e) => { e.preventDefault(); const f = addField($("newf").value); if (!f) return $("newf").focus(); $("newf").value = ""; frames(); edit(f, listed(f)); };
const listed = (f) => $("fields").querySelector(`[data-f="${CSS.escape(f)}"]`);

// --- рядки товарів: сума рядків має дати нетто або брутто ---
const cents = (x) => Math.round(x * 100); // гроші порівнюються до цента, без допуску
const fits = (row) => { const s = row.items.reduce((a, x) => a + cents(x.amount ?? NaN), 0) / 100; return !!row.items.length && ["total_net", "total_gross"].some((k) => typeof row.values[k] === "number" && cents(s) === cents(row.values[k])); };
function items(row) { // читаються, коли потрібні; виправлене людиною не перечитується
  const key = `${row.values.total_net}|${row.values.total_gross}`; if (row.key === key) return row.items;
  if (row.mine) row.fit = fits(row);
  else { let r = { pozycje: [] }; try { r = lines.pozycje(row.pages, row.words, !!row.photo, row.values.total_net, row.values.total_gross); } catch (e) { console.warn(e); }
    row.items = r.pozycje.map((x) => ({ description: x.opis ?? "", quantity: x.ilosc, unit_price: x.cena, amount: x.kwota, place: x.miejsce })); row.fit = !!r.zgodne; }
  row.key = key; return row.items;
}
const COLS = ["description", "quantity", "unit_price", "amount"];
const plain = (x) => x == null ? "" : typeof x === "string" ? x : String(x).replace(".", T.dec);
const number = (s) => { s = s.replace(/[\s'’]/g, ""); const d = Math.max(s.lastIndexOf(","), s.lastIndexOf(".")); if (d >= 0) s = s.slice(0, d).replace(/[.,]/g, "") + "." + s.slice(d + 1); return s && /^-?\d*\.?\d*$/.test(s) && Number.isFinite(+s) ? +s : null; };
function sumNote(row) { const n = row.items.length; $("sum").textContent = !n ? T.inone : row.fit ? T.iok : T.ibad; $("sum").className = n && !row.fit ? "warn" : ""; }
function drawItems() {
  const row = current; $("items").hidden = !row?.text || !lines; if ($("items").hidden) return;
  items(row); sumNote(row); $("ihead").replaceChildren(...[...T.i, ""].map((t) => Object.assign(document.createElement("th"), { textContent: t })));
  document.querySelectorAll(".item").forEach((e) => e.remove());
  $("irows").replaceChildren(...row.items.map((it, n) => {
    const p = ready === row && it.place && pages[it.place[0]], r = document.createElement("i"); if (p) { r.className = "item"; put(r, it.place.slice(1)); p.append(r); }
    const tr = document.createElement("tr"), x = document.createElement("button"); x.type = "button"; x.className = "quiet x"; x.textContent = "×"; x.title = T.idel; x.setAttribute("aria-label", `${T.idel}: ${it.description}`);
    x.onclick = () => { row.items.splice(n, 1); row.mine = true; row.fit = fits(row); drawItems(); };
    for (const [k, c] of COLS.entries()) { const td = tr.insertCell(), i = document.createElement("input"); if (k) td.className = "num"; i.spellcheck = false; i.setAttribute("aria-label", `${T.i[k]} ${n + 1}`);
      const text = () => c === "amount" && it.amount != null ? money(it.amount) : plain(it[c]); i.value = text(); i.title = i.value; i.onfocus = () => point(it.place);
      i.onchange = () => { it[c] = k ? number(i.value) : i.value.trim(); i.value = text(); row.mine = true; row.fit = fits(row); sumNote(row); }; td.append(i); }
    tr.onmouseenter = () => r.classList.add("hi"); tr.onmouseleave = () => r.classList.remove("hi");
    tr.insertCell().append(x); return tr; }));
}
const NUM = /^[^\d\w]{0,2}-?\d[\d.,'’]*[^\d\w]{0,2}$/, toNumber = (s) => number(s.replace(/[^\d.,\s'’-]/g, "").trim());
const around = (ws) => [ws[0][1], Math.min(...ws.map((w) => w[3])), Math.min(...ws.map((w) => w[4])), Math.max(...ws.map((w) => w[5])), Math.max(...ws.map((w) => w[6]))];
function itemsChanged() { current.items.sort((a, b) => a.place && b.place ? a.place[0] - b.place[0] || a.place[2] - b.place[2] : 0); current.mine = true; current.fit = fits(current); closePop(); drawItems(); }
function itemAt(ws) { // рядок товару на тій самій висоті сторінки або новий
  const [n, x0, y0, x1, y1] = around(ws), y = (y0 + y1) / 2; let it = current.items.find((i) => i.place?.[0] === n && y >= i.place[2] - .002 && y <= i.place[4] + .002);
  if (!it) current.items.push(it = { description: "", quantity: null, unit_price: null, amount: null, place: [n, x0, y0, x1, y1] });
  it.place = [n, Math.min(x0, it.place[1]), Math.min(y0, it.place[2]), Math.max(x1, it.place[3]), Math.max(y1, it.place[4])]; return it;
}
function itemPart(c, text, ws) { const v = c === "description" ? text.trim() : toNumber(text); if (v == null || v === "") { $("lab").textContent = T.bad.amount; return; } itemAt(ws)[c] = v; itemsChanged(); }
function wholeRows(ws) { // обведено цілий рядок або кілька: назва, кількість × ціна = сума
  const lines = []; for (const w of [...ws].sort((a, b) => a[4] + a[6] - b[4] - b[6])) { const l = lines.at(-1), y = (w[4] + w[6]) / 2; l && y < l[0][6] && y > l[0][4] ? l.push(w) : lines.push([w]); }
  let last = null;
  for (const l of lines) {
    l.sort((a, b) => a[3] - b[3]); let best = null;
    const one = l.map((w, i) => [w[0], i, i + 1]), two = []; for (let i = 0; i < one.length; i++) { const nx = one[i + 1]; if (nx && /^\d{1,3}$/.test(one[i][0]) && /^\d{3}([.,]\d+)?$/.test(nx[0])) { two.push([one[i][0] + nx[0], i, i + 2]); i++; } else two.push(one[i]); } // «1 234,00» — одне число
    for (const t of [one, two]) { const n = t.filter((x) => NUM.test(x[0])).map((x) => [toNumber(x[0]), x[1]]).filter((x) => x[0] != null);
      for (let a = 0; a < n.length && !best; a++) for (let b = a + 1; b < n.length && !best; b++) for (let c = b + 1; c < n.length && !best; c++) if (n[c][0] && Math.abs(n[a][0] * n[b][0] - n[c][0]) <= .011) best = [n[a], n[b], n[c]]; }
    const nums = l.map((w, i) => [NUM.test(w[0]) ? toNumber(w[0]) : null, i]).filter((x) => x[0] != null && x[1]);
    const name = (to) => l.slice(0, to).map((w) => w[0]).join(" ").replace(/^\d{1,3}\.?\s+(?=\S)/, "");
    if (!best && !nums.length) { if (last) { last.description = `${last.description} ${name(l.length)}`.trim(); last.place = [last.place[0], Math.min(last.place[1], around(l)[1]), last.place[2], Math.max(last.place[3], around(l)[3]), Math.max(last.place[4], around(l)[4])]; } continue; }
    last = itemAt(l); if (best) Object.assign(last, { description: name(best[0][1]), quantity: best[0][0], unit_price: best[1][0], amount: best[2][0] }); else Object.assign(last, { description: name(nums.at(-1)[1]), amount: nums.at(-1)[0] });
  }
  if (!last) { $("lab").textContent = T.bad.amount; return; } itemsChanged();
}
function point(b) { document.querySelectorAll(".sel").forEach((e) => e.remove()); if (!b || !pages[b[0]]) return; const s = document.createElement("div"); s.className = "sel"; put(s, b.slice(1)); pages[b[0]].append(s); }
$("iadd").onclick = () => { current.items.push({ description: "", quantity: null, unit_price: null, amount: null }); current.mine = true; current.fit = fits(current); drawItems(); $("irows").lastChild.querySelector("input").focus(); };
function closePop() { $("pop").hidden = true; editing = null; picked = null; document.querySelectorAll(".sel").forEach((e) => e.remove()); document.querySelectorAll(".on:is(.box,#fields button)").forEach((e) => e.classList.remove("on")); }
function place(el) {
  const a = el.getBoundingClientRect(), z = $("result").getBoundingClientRect(), p = $("pop"); p.hidden = false;
  p.style.left = Math.max(0, Math.min(a.left - z.left, z.width - p.offsetWidth)) + "px"; p.style.top = a.bottom - z.top + 8 + "px";
}
function edit(f, from) { // рамка або назва поля в списку; зі списку можна одразу клікнути інше місце
  closePop(); editing = f; const b = boxes[f], el = from || b || listed(f); want = b && !from ? null : f;
  b?.classList.add("on"); listed(f).classList.add("on"); b?.scrollIntoView({ block: "nearest" });
  $("lab").textContent = b ? `${FIELDS[f]}${current.check[f] ? ": " + why(current.check[f]).toLowerCase() : ""}` : `${FIELDS[f]}: ${T.empty}`;
  $("val").value = show(f, current.values[f]); $("pick").replaceChildren(); $("ok").hidden = false; place(el); $("val").focus({ preventScroll: true }); $("val").select();
}
function choose(ws, el) { // людина показала місце
  if (!ws.length) return closePop();
  const text = ws.map((w) => w[0]).join(" ").replace(/[\s,;:]+$/, ""), line = ws[0][2], f = want;
  if (f) { closePop(); want = null; return enter(current, f, text, line); }
  closePop(); picked = line; $("ok").hidden = true; $("lab").textContent = T.what; $("val").value = text;
  const open = todo(current);
  $("pick").replaceChildren(...Object.keys(FIELDS).sort((a, b) => open.includes(b) - open.includes(a)).map((k) => { const b = document.createElement("button"); b.type = "button"; b.dataset.f = k; b.textContent = FIELDS[k]; b.className = open.includes(k) ? "todo" : "";
    b.onclick = () => { const v = $("val").value, l = picked; closePop(); enter(current, k, v, l); }; return b; }));
  const small = (t) => Object.assign(document.createElement("small"), { textContent: t }), btn = (t, go, d) => { const b = document.createElement("button"); b.type = "button"; b.textContent = t; b.dataset.f = d; b.onclick = go; return b; };
  const several = ws.filter((w) => NUM.test(w[0])).length > 1; // кілька чисел поруч: найімовірніше, рядок товару
  if (lines) $("pick")[several ? "prepend" : "append"](small(T.items), ...(several ? [btn(T.whole, () => wholeRows(ws), "item:row")] : []), ...COLS.map((c, k) => btn(T.i[k], () => itemPart(c, $("val").value, ws), "item:" + c)), ...(several ? [small("")] : [btn(T.whole, () => wholeRows(ws), "item:row")]));
  const nf = Object.assign(document.createElement("input"), { placeholder: T.newf, maxLength: 40, id: "newp" }), put1 = () => { const v = $("val").value, l = picked, k = addField(nf.value); if (!k) return nf.focus(); closePop(); enter(current, k, v, l); };
  nf.setAttribute("aria-label", T.newf); nf.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); put1(); } }; $("pick").append(small(""), nf, btn(T.add, put1, "new"));
  const s = document.createElement("div"); s.className = "sel"; el.append(s);
  put(s, [Math.min(...ws.map((w) => w[3])), Math.min(...ws.map((w) => w[4])), Math.max(...ws.map((w) => w[5])), Math.max(...ws.map((w) => w[6]))]); place(s); $("pick").querySelector("button").focus({ preventScroll: true });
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
  if (same) confirm(current, { [f]: current.values[f] }); else if (!enter(current, f, v)) return;
  const n = todo(current).find((k) => boxes[k]) || todo(current)[0]; if (n) edit(n); else if (!$("next").hidden) $("next").focus();
};
$("esc").onclick = () => { closePop(); want = null; };
addEventListener("keydown", (e) => { if (e.key === "Escape") { closePop(); want = null; } });
$("all").onclick = () => { closePop(); confirm(current, Object.fromEntries(todo(current).filter((f) => boxes[f]).map((f) => [f, current.values[f]]))); };

function enter(row, f, s, line) { // те, що ввели чи обвели; false — цим полем воно бути не може
  const v = call("wartosc", f, s); if (v?.bad) { paint(row); edit(f); $("lab").textContent = T.bad[v.bad]; $("val").value = s; $("val").select(); return false; }
  confirm(row, { [f]: v }, line == null ? {} : { [f]: line }); return true;
}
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
  const [a, b, g] = ["total_net", "total_tax", "total_gross"].map((k) => row.values[k]), d = row.values.total_discount || 0, off = [a, b, g].every((x) => typeof x === "number") && cents(a) - cents(d) + cents(b) !== cents(g);
  if (off) note(T.badsum(money(a) + (d ? ` - ${money(d)}` : ""), money(b), money(g)), 1); else note(bad ? T.notin(show(bad, vals[bad])) : n ? T.upd(n) : T.learned);
}
const fromCell = (row, f) => { const i = row.inputs[f]; if (!i.dirty) return confirm(row, { [f]: row.values[f] }); i.dirty = false; enter(row, f, i.value); };
const money = (x) => x.toFixed(2).replace(".", T.dec);
function addRow(file, r) {
  const tr = $("rows").insertRow(), row = { name: file.name, id: crypto.randomUUID(), file, places: {}, text: r.text, error: r.error, values: {}, check: {}, done: new Set(), inputs: {}, tr };
  const c = tr.insertCell(); c.textContent = c.title = file.name; tr.onclick = () => select(row); rows.push(row);
  if (r.error || !r.text) { const e = tr.insertCell(); e.colSpan = Object.keys(FIELDS).length; e.className = "err"; e.dataset.e = r.error || "busy"; e.textContent = T.e[e.dataset.e]; return row; }
  fill(row); return row;
}
function fill(row) { // клітинки прочитаного документа
  for (const f in FIELDS) cellFor(row, f);
  read(row); paint(row);
}
function cellFor(row, f) {
    const td = row.tr.insertCell(), i = document.createElement("input");
    td.className = f.endsWith("_name") || f === "iban" ? "wide" : f.startsWith("total_") ? "num" : "";
    i.spellcheck = false; i.oninput = () => { i.dirty = true; }; i.onfocus = () => select(row); i.onchange = () => { if (i.dirty) fromCell(row, f); };
    i.onkeydown = (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault(); if (i.dirty || row.check[f]) fromCell(row, f);
      const next = [...document.querySelectorAll("td.check input")]; (next.find((x) => i.compareDocumentPosition(x) & 4) || next[0])?.focus();
    };
    row.inputs[f] = i; td.append(i);
}

// --- фото і скани: читає окремий потік, сторінка весь час вільна ---
let eyes, jobs = 0, line = Promise.resolve();
const waiting = new Map();
function look(bitmap, step) {
  open(); return new Promise((yes, no) => { waiting.set(++jobs, { yes, no, step }); eyes.postMessage({ id: jobs, bitmap }, [bitmap]); });
}
function open() {
  if (!eyes) { eyes = new Worker("foto.js", { type: "module" }); eyes.onmessage = ({ data: d }) => { const j = waiting.get(d.id); if (d.lines || d.error) { waiting.delete(d.id); d.error ? j.no(new Error(d.error)) : j.yes(d); } else j.step(d); };
    eyes.onerror = (e) => { eyes = null; for (const j of waiting.values()) j.no(e); waiting.clear(); }; }
}
const copy = (src, w, h, k = 0) => { const c = document.createElement("canvas"), x = c.getContext("2d"); [c.width, c.height] = k % 2 ? [h, w] : [w, h]; x.translate(c.width / 2, c.height / 2); x.rotate(k * Math.PI / 2); x.drawImage(src, -w / 2, -h / 2, w, h); return c; };
function photo(row, canvases) {
  row.photo = canvases.map((canvas) => ({ canvas, boxes: [], done: 0 })); if (current === row) drawPhoto(row);
  line = line.then(async () => {
    const out = [];
    try {
      if (!rows.includes(row)) return;
      for (const s of row.photo) out.push(await look(await createImageBitmap(!/\.pdf$/i.test(row.name) ? row.file : s.canvas), (d) => {
        if (d.turn) s.canvas = copy(s.canvas, s.canvas.width, s.canvas.height, d.turn);
        if (d.boxes) s.boxes = d.boxes; if (d.done) s.done = d.done; if (current === row) drawPhoto(row);
      }));
      const r = call("zdjecie", out); if (r.text.trim().length < 20) throw "blur";
      if (!rows.includes(row)) return;
      Object.assign(row, { text: r.text, words: r.words, pages: r.pages, ms: out.reduce((a, x) => a + x.ms, 0), threads: out[0].threads }); row.tr.deleteCell(1); fill(row); if (current === row) drawPhoto(row); else frames();
    } catch (e) { console.warn(e); row.photo = null; row.error = e === "blur" ? e : "eyes"; const c = row.tr.cells[1]; c.dataset.e = row.error; c.textContent = T.e[row.error]; if (current === row) { current = null; select(row); } }
  });
}
async function openPhoto(row) {
  try { const b = await createImageBitmap(row.file), z = Math.min(1, 2000 / Math.max(b.width, b.height)); photo(row, [copy(b, Math.round(b.width * z), Math.round(b.height * z))]); b.close(); }
  catch { row.error = "photo"; const c = row.tr.cells[1]; c.dataset.e = "photo"; c.textContent = T.e.photo; if (current === row) { current = null; select(row); } }
}
function raster(n, width) { // сторінка PDF як картинка
  const o = call("obraz", n, width), b = py.FS.readFile("/tmp/p.raw"), im = new ImageData(o.w, o.h), c = document.createElement("canvas");
  for (let y = 0; y < o.h; y++) im.data.set(b.subarray(y * o.stride, y * o.stride + o.w * 4), y * o.w * 4);
  for (let k = 3; k < im.data.length; k += 4) im.data[k] = 255;
  c.width = o.w; c.height = o.h; c.getContext("2d").putImageData(im, 0, 0); return c;
}
async function add(files) {
  files = [...files]; if (!files.length || !call) return;
  const pdf = (f) => /\.pdf$/i.test(f.name) || f.type === "application/pdf", pdfs = files.filter(pdf); let first;
  document.body.classList.add("has"); $("result").hidden = false; $("try").hidden = true;
  for (const [n, f] of pdfs.entries()) {
    status("reading", T.reading(n + 1, pdfs.length)); await pause();
    py.FS.writeFile("/tmp/a.pdf", new Uint8Array(await f.arrayBuffer()));
    const r = call("otworz", "/tmp/a.pdf"), row = addRow(f, r.error === "scan" ? {} : r); first ??= row;
    if (r.error === "scan") { turn++; ready = null; const d = call("pokaz", "/tmp/a.pdf"); current = current === row ? null : current; photo(row, d.pages.slice(0, 5).map((_, n) => raster(n, 2000))); }
    else if (r.text) { turn++; ready = null; const d = call("pokaz", "/tmp/a.pdf"); row.words = d.words; row.pages = d.pages; }
    py.FS.unlink("/tmp/a.pdf");
  }
  for (const f of files) if (!pdf(f)) { const image = /^image\//.test(f.type) || /\.(jpe?g|png|heic|webp)$/i.test(f.name), row = addRow(f, image ? {} : { error: "type" }); first ??= row; if (image) await openPhoto(row); }
  if (first) { select(first); frames(); }
  status("ready");
}
function download(name, type, text) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const good = () => rows.filter((r) => r.text);
// клітинка, що починається з = + - @, в Excel стала б формулою
const cell = (s) => { s = /^[=+\-@\t\r]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s) ? "'" + s : s; return s.includes(T.sep) || /["\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
$("csv").onclick = () => download("invoices.csv", "text/csv", "\ufeff" + [[T.file, ...Object.values(FIELDS), T.tocheck], ...good().map((r) => [r.name, ...Object.keys(FIELDS).map((f) => typeof r.values[f] === "number" ? money(r.values[f]) : show(f, r.values[f])),
  Object.keys(FIELDS).filter((f) => r.check[f]).map((f) => FIELDS[f]).join(" / ")])].map((r) => r.map(cell).join(T.sep)).join("\r\n"));
$("json").onclick = () => download("invoices.json", "application/json", JSON.stringify(good().map((r) => ({ file: r.name, ...Object.fromEntries(Object.keys(FIELDS).map((f) => [f.replace(/^x:/, ""), r.values[f] ?? null])), items: items(r).map(({ place, ...x }) => x), items_add_up: r.fit, to_check: Object.keys(FIELDS).filter((f) => r.check[f]).map((f) => f.replace(/^x:/, "")) })), null, 2));
$("xlsx").onclick = () => {
  const text = (s) => ({ text: String(s ?? "") }), num = (x, o) => x == null ? { text: "" } : { text: plain(x), number: x, ...o }, all = good();
  const inv = all.map((r) => [text(r.name), ...Object.keys(FIELDS).map((f) => { const v = r.values[f], c = typeof v === "number" ? num(v) : { ...text(v), ...(/^\d{4}-\d\d-\d\d$/.test(v) ? { date: v } : {}) }; return r.check[f] ? { ...c, mark: 1 } : c; }), text(Object.keys(FIELDS).filter((f) => r.check[f]).map((f) => FIELDS[f]).join(" / "))]);
  const its = all.flatMap((r) => items(r).map((x) => [text(r.name), text(r.values.number), text(r.values.seller_name), text(x.description), num(x.quantity, { plain: true }), num(x.unit_price, { plain: true }), { ...num(x.amount), ...(r.fit ? {} : { mark: 1 }) }, text(r.values.currency), text(r.fit ? "" : T.ibad)]));
  download("invoices.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", lines.buildXlsx([{ name: T.inv, headers: [T.file, ...Object.values(FIELDS), T.tocheck], rows: inv }, { name: T.ino, headers: [T.file, FIELDS.number, FIELDS.seller_name, ...T.i, FIELDS.currency, T.tocheck], rows: its }]));
};
$("clear").onclick = () => { closePop(); turn++; rows.length = 0; $("rows").replaceChildren(); $("doc").replaceChildren(); current = null; document.body.classList.remove("has"); $("result").hidden = true; $("try").hidden = false; note(""); };
$("get").onclick = (e) => { if (e.target.tagName === "BUTTON") $("get").open = false; };
addEventListener("click", (e) => { if (!$("get").contains(e.target)) $("get").open = false; });
$("forget").onclick = () => { for (const f in FIELDS) if (f.startsWith("x:")) dropField(f); templates = []; localStorage.removeItem(KEY); status("forgot"); };
$("file").onchange = (e) => { add(e.target.files); e.target.value = ""; };
$("sample").onclick = async () => add(await Promise.all([1, 2, 3].map(async (n) => new File([await (await fetch(`samples/sample-${n}.pdf`)).blob()], `sample-${n}.pdf`, { type: "application/pdf" }))));
addEventListener("dragover", (e) => { e.preventDefault(); $("drop").classList.add("over"); });
addEventListener("dragleave", () => $("drop").classList.remove("over"));
addEventListener("drop", (e) => { e.preventDefault(); $("drop").classList.remove("over"); add(e.dataTransfer.files); });
function speak(l) { // мова сторінки
  lang = l; T = LANG[l]; Object.assign(FIELDS, T.f); document.documentElement.lang = l;
  if (!own) { document.title = $("h1").textContent = T.title; $("lead").textContent = T.lead; } own = false; // each page has its own title in the HTML
  document.querySelectorAll("[data-t]").forEach((e) => { e.textContent = T[e.dataset.t]; }); document.querySelectorAll("[data-e]").forEach((e) => { e.textContent = T.e[e.dataset.e]; });
  $("steps").replaceChildren(...T.steps.map((s) => Object.assign(document.createElement("li"), { textContent: s }))); $("esc").setAttribute("aria-label", T.close);
  head(); $("newf").placeholder = T.newf; $("newf").setAttribute("aria-label", T.newf);
  for (const a of $("langs").children) { a.lang === l ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current"); a.onclick = (e) => { if (rows.length) { e.preventDefault(); speak(a.lang); } }; } // with invoices open, switch in place: leaving would lose them
  if (state !== "reading") status(state); note(""); closePop();
  for (const r of rows) if (r.text) paint(r);
  if (current) { if (!current.text) $("doc").replaceChildren(T.e[current.error]); frames(); }
}
try { for (const n of JSON.parse(localStorage.getItem(OWN)) || []) FIELDS["x:" + n] = n; } catch { /* немає власних полів */ }
speak(lang);
// кілька ядер для фото: заголовки додає sw.js, тому на першому відвідуванні сторінка один раз перезавантажується
// копія сторінки, яку браузер повернув з пам'яті недовантаженою, має завантажитись до кінця (pageshow нижче)
if ("serviceWorker" in navigator && isSecureContext) try {
  await navigator.serviceWorker.register("sw.js");
  if (!crossOriginIsolated && !sessionStorage.getItem("again")) { sessionStorage.setItem("again", 1); await navigator.serviceWorker.ready; location.reload(); await new Promise((go) => addEventListener("pageshow", (e) => { if (e.persisted) { learned(); go(); } })); }
} catch (e) { console.warn(e); }
let py;
try {
  py = await loadPyodide({ indexURL: new URL("./lib/", document.baseURI).href });
  const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r; };
  await py.loadPackage((await (await get("lib/wheels.json")).json()).map((f) => new URL("./lib/" + f, document.baseURI).href));
  py.unpackArchive(await (await get("engine.zip")).arrayBuffer(), "zip", { extractDir: "/app" });
  const js = py.runPython("import sys; sys.path.insert(0, '/app'); import most; most.js");
  const raw = (f, ...a) => JSON.parse(js(f, ...a.map((x) => JSON.stringify(x ?? null))));
  call = (f, ...a) => raw(f, ...a, ...(f === "obraz" ? ["/tmp/p.raw"] : []));
  lines = await import("./pozycje.js");
  status("ready"); $("sample").disabled = false;
  // хто вже читав фото, тому читач запускається наперед; решті 46 МБ без потреби не вантажимо
  if (self.caches) caches.open("photo-reader-1").then((c) => c.keys()).then((k) => { if (k.length > 3) { open(); eyes.postMessage({}); } }).catch(() => {});
} catch (e) { console.error(e); status("fail"); }
