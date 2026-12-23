// PBT для рядків товарів: однакові товари в кількох рядках не губляться й не склеюються. Запуск: cd testy && npm test
import test from "node:test";
import assert from "node:assert/strict";
import * as fc from "fast-check";
import { existsSync } from "node:fs";
const { pozycje } = await import(existsSync(new URL("../pozycje.js", import.meta.url)) ? "../pozycje.js" : "../strona/pozycje.js");

const ZIARNO = 23122026, RUNS = Number(process.env.PRZYKLADY ?? 500), zl = (g) => (g / 100).toFixed(2);
/** Фактура як її бачить рушій: слова з координатами. items = [назва, кількість, ціна в центах] */
function faktura(items, blad = 0) {
  const words = [], H = 1.414, krok = Math.min(0.022, 0.6 / (items.length + 6)); let y = 0.08, line = 0;
  const put = (...cells) => { for (const [x, t] of cells) { let c = x; for (const w of String(t).split(" ")) { const x1 = c + w.length * 0.009; words.push([w, 0, line, c, y, x1, y + 0.011]); c = x1 + 0.005; } } line++; y += krok; };
  put([0.08, "Invoice 17"]); y += krok;
  put([0.08, "Description"], [0.5, "Quantity"], [0.65, "Unit price"], [0.85, "Amount"]);
  for (const [o, q, p] of items) put([0.08, o], [0.52, q], [0.67, zl(p)], [0.86, zl(q * p)]);
  const net = items.reduce((a, [, q, p]) => a + q * p, 0) + blad, vat = Math.round(net * 0.23); y += krok;
  put([0.6, "Net amount"], [0.86, zl(net)]); put([0.6, "VAT 23%"], [0.86, zl(vat)]); put([0.6, "Total"], [0.86, zl(net + vat)]);
  return pozycje([H], words, false, net / 100, (net + vat) / 100);
}
// назв лише п'ять і кількостей мало, тож повтори трапляються часто
const towar = fc.tuple(fc.constantFrom("Blue pen", "Paper box", "Desk lamp", "Office chair", "Coffee beans"), fc.integer({ min: 1, max: 12 }), fc.integer({ min: 100, max: 50000 }));
const zPowtorka = fc.tuple(fc.array(towar, { minLength: 1, maxLength: 12 }), fc.integer({ min: 1, max: 4 }), fc.nat()).map(([l, ile, gdzie]) => { const w = [...l]; for (let i = 0; i < ile; i++) w.splice(gdzie % (w.length + 1), 0, l[0]); return w; });

test("6. повтори: кожен рядок на місці, штуки й гроші ті самі", () => fc.assert(fc.property(zPowtorka, (items) => {
  const r = faktura(items);
  assert.deepEqual(r.pozycje.map((x) => [x.opis, x.ilosc, Math.round(x.cena * 100), Math.round(x.kwota * 100)]), items.map(([o, q, p]) => [o, q, p, q * p]));
  assert.equal(r.zgodne, true);
}), { numRuns: RUNS, seed: ZIARNO }));

test("7. підсумок відрізняється від суми рядків хоч на цент: не «сходиться»", () => fc.assert(fc.property(zPowtorka, fc.integer({ min: 1, max: 9 }), fc.constantFrom(1, -1), (items, blad, znak) => {
  assert.equal(faktura(items, znak * blad).zgodne, false);
}), { numRuns: RUNS, seed: ZIARNO }));
