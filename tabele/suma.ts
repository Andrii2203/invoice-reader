// Власний розбір рядків товарів, без заголовка таблиці й без мови: рядки, що разом дають підсумок документа, і рядки «кількість × ціна = сума».
import type { Slowo } from './pozycje'
export interface Pozycja { opis: string | null; ilosc: number | null; cena: number | null; kwota: number | null; miejsce: [number, number, number, number, number] | null }
interface Kom { t: string; w: Slowo[] }
interface Wiersz { n: number; y: number; h: number; kom: Kom[]; t: string; k: { v: number; x: number }[] }
const sy = (w: Slowo) => (w[4] + w[6]) / 2, lit = (s: string) => (s.match(/\p{L}/gu) ?? []).length
const KW = /(?<![\d.,'’])-?\d{1,3}(?:[ .,'’]\d{3})+[.,]\d{2}(?!\d)|(?<![\d.,'’])-?\d+[.,]\d{2}(?!\d|[.,]\d)/g
const LICZBA = String.raw`\d{1,3}(?:[ .,'’]\d{3})+(?:[.,]\d{1,4})?|\d+(?:[.,]\d{1,4})?`, WAL = String.raw`(?:[$€£₹]|\p{Lu}{3}|zł|z[lł]\.?)?`
const RAZY = new RegExp(String.raw`(?<![\d.,])(${LICZBA})(?![.,]?\d)\s*(?:\p{L}{1,8}\.?\s*)?[x×✕*]\s*${WAL}\s*(${LICZBA})(?![.,'’]?\d)\s*${WAL}\s*[=:]?\s*${WAL}\s*(-?(?:${LICZBA}))(?![.,'’]?\d)`, 'iu')
/** Останній роздільник — дробовий, якщо після нього 1, 2 чи 4 цифри; після трьох можливі обидва читання (1,000 = 1 або 1000). */
export function czytania(s: string): number[] {
  const z = s.trim().startsWith('-') ? -1 : 1, m = /^(.*?)[.,](\d+)$/.exec(s.replace(/[-\s'’]/g, '')), c = (x: string) => Number(x.replace(/[.,]/g, ''))
  if (!m) return [z * c(s.replace(/[-\s'’]/g, ''))]
  const u = Number(`${c(m[1]!)}.${m[2]}`), p = c(m[1]! + m[2]!)
  return m[2]!.length === 3 ? [z * u, z * p] : [z * u]
}
/** Підписи підсумків, податку й оплати: такий рядок — не товар, навіть якщо його число складається в суму. */
export const PODSUMOWANIE = /^(?:(?:brutto|netto|positions|rechnungs|zwischen|gesamt|waren|end)-?(?:summe|betrag|beitrag|wert)|summe|offene zahlung|erhaltene anzahlung|anzahlung|(?:zahl|steuer)betrag|(?:umsatz|mehrwert|versicherungs?)-?steuer|mwst|ust\b|(?:(?:statutory|plus|incl\.?|including|zzgl\.?|inkl\.?) )?(?:vat|mwst|ust)\b(?=\.?[\s:]*(?:[\d(%$€£]|amount|total|$))|tva\b|iva\b|btw\b|sub-?\s?total|(?:grand |net |gross |invoice )?total(?: due| amount| net| gross| ttc| ht)?(?=[\s:]*(?:[\d$€£(]|$))|amount (?:due|paid)|balance(?: due)?(?=[\s:]*(?:[\d$€£(]|$))|sales tax|razem|og[oó][lł]em|do zap[lł]aty|suma\b|sprzeda[zżź] (?:opodatk|zwoln)|ptu\b|kwota (?:vat|podatku)|warto[sś][cć] (?:netto|brutto)|w tym\b|zap[lł]acono|got[oó]wka|reszta(?=[\s:]*(?:\d|$))|rozliczenie)/iu
const kwota = (s: string) => czytania(s)[0]!
/** Гроші порівнюємо цілими центами: «сходиться» означає до цента. blisko лише впізнає, де який рядок. */
export const centy = (x: number) => Math.round(x * 100)
export const razem = (l: { kwota: number | null }[]) => l.reduce((a, x) => a + centy(x.kwota!), 0)
const blisko = (a: number, b: number, e = 0.011) => Math.abs(a - b) <= e

/** Фото трохи перекошене: рядки рушія вже зібрано вздовж нахилу, за ними його й міряємо. */
export function wyprostuj(words: Slowo[]): Slowo[] {
  const n: number[] = []
  for (let i = 1; i < words.length; i++) { // сусідні слова одного рядка: нахил видно краще, ніж між далекими колонками
    const a = words[i - 1]!, b = words[i]!; let j = i; if (a[1] !== b[1] || a[2] !== b[2] || b[3] < a[3] || b[3] - a[5] > 0.013) continue
    while (words[j + 1] && words[j + 1]![1] === b[1] && words[j + 1]![2] === b[2] && words[j + 1]![3] > words[j]![3] && words[j + 1]![3] - words[j]![5] < 0.013) j++
    const c = words[j]!, dx = (c[3] + c[5] - a[3] - a[5]) / 2; if (dx > 0.06) n.push((sy(c) - sy(a)) / dx); i = j + 1
  }
  if (n.length < 4) return words
  const k = n.sort((a, b) => a - b)[n.length >> 1]!
  return Math.abs(k) < 0.002 ? words : words.map((w) => { const d = ((w[3] + w[5]) / 2 - 0.5) * k; return [w[0], w[1], w[2], w[3], w[4] - d, w[5], w[6] - d] })
}
function wiersze(words: Slowo[]): Wiersz[] {
  const g: Slowo[][] = []; let y = 0
  for (const w of [...words].sort((a, b) => a[1] - b[1] || sy(a) - sy(b))) {
    const o = g[g.length - 1]
    if (o && o[0]![1] === w[1] && sy(w) - y < 0.5 * (w[6] - w[4])) o.push(w); else { g.push([w]); y = sy(w) }
  }
  const r = g.map((l) => {
    l.sort((a, b) => a[3] - b[3]); const kom: Kom[] = []; let x = -1; const h = l.map((w) => w[6] - w[4]).sort((a, b) => a - b)[l.length >> 1]!
    for (const w of l) { if (x < 0 || w[3] - x > 0.013) kom.push({ t: w[0], w: [w] }); else { const k = kom[kom.length - 1]!; k.t += ' ' + w[0]; k.w.push(w) } x = w[5] }
    return wiersz(l[0]![1], sy(l[0]!), h, kom)
  })
  return r.flatMap((x, i) => { // речення, перенесене на другий рядок: «3 × 27,042.60 = EUR» + «81,127.80»
    const n = r[i + 1], p = r[i - 1]
    if (n && n.n === x.n && n.y - x.y < 3 * x.h && ciete(x, n)) return [wiersz(x.n, x.y, x.h, [...x.kom, ...n.kom])]
    return p && p.n === x.n && x.y - p.y < 3 * p.h && ciete(p, x) ? [] : [x]
  })
}
const ciete = (a: Wiersz, b: Wiersz) => /\d\s*[x×✕*]/.test(a.t) && !RAZY.test(a.t) && !/[x×✕*]\s*\D{0,5}\d/.test(b.t) && RAZY.test(a.t + ' ' + b.t)
function wiersz(n: number, y: number, h: number, kom: Kom[]): Wiersz {
  const t = kom.map((k) => k.t).join('  '), kon: [number, number][] = []; let at = 0
  for (const k of kom) { for (const w of k.w) { at += w[0].length; kon.push([at, w[5]]); at++ } at++ }
  return { n, y, h, kom, t, k: [...t.matchAll(KW)].map((m) => ({ v: kwota(m[0]), x: kon.find(([e]) => e >= m.index + m[0].length)?.[1] ?? 1 })) }
}
const czysty = (s: string) => s.replace(/^[\s:;,.|=–—-]+|[\s:;,|=–—-]+$/g, '').replace(/\s+/g, ' ').trim()
const ramka = (w: Slowo[]): Pozycja['miejsce'] => (w.length ? [w[0]![1], Math.min(...w.map((x) => x[3])), Math.min(...w.map((x) => x[4])), Math.max(...w.map((x) => x[5])), Math.max(...w.map((x) => x[6]))] : null)
const slowa = (r: Wiersz) => r.kom.flatMap((k) => k.w)

/** «2 × 45,00 = 90,00»: множення перевіряє саме себе. */
function razy(r: Wiersz, przed: Wiersz | undefined): Pozycja | null {
  const m = RAZY.exec(r.t); if (!m) return null
  const sumy = [...czytania(m[3]!), ...(/[.,]\d{3}$/.test(m[3]!) ? [kwota(m[3]!.slice(0, -1))] : [])] // чек: літера ставки прочитана цифрою, 5,38C → 5,380
  for (const q of czytania(m[1]!)) for (const p of czytania(m[2]!)) for (const s of sumy) if (s && blisko(q * p, s, Math.max(0.011, q * 0.00501))) {
    let opis = czysty(r.t.slice(0, m.index)), w = slowa(r)
    if (lit(opis) < 2 && przed && przed.n === r.n && r.y - przed.y < 3 * r.h) { opis = czysty(przed.t); w = [...slowa(przed), ...w] }
    const zam = /[.,]\d{2}$/.test(m[1]!) && /^\d+$/.test(m[2]!)
    return { opis: opis.replace(/\s+\d+[.,]\d\d ?%$/, '') || null, ilosc: zam ? p : q, cena: zam ? q : p, kwota: s, miejsce: ramka(w) }
  }
  return null
}
/** Кількість і ціна поряд із сумою: пара чисел, добуток якої — сума рядка. */
function para(ws: Wiersz[], s: number): [number, number] | null {
  const l = ws.flatMap((r) => r.kom.flatMap((k) => [...k.t.matchAll(new RegExp(`(?<![\\p{L}\\d.,])(?:${LICZBA})(?![\\d%]|[.,]\\d| ?%)`, 'gu'))].map((m) => m[0])))
  for (const jeden of [false, true]) for (let i = 0; i < l.length; i++) for (let j = 0; j < l.length; j++) if (i !== j) for (const q of czytania(l[i]!)) for (const p of czytania(l[j]!))
    if (q !== 0 && (q === 1) === jeden && (!jeden || l.filter((x) => blisko(Math.abs(kwota(x)), Math.abs(s))).length > 1) && /[.,]\d{2,4}$/.test(l[j]!) && !/[.,]\d\d$/.test(l[i]!) && blisko(Math.abs(q * p), Math.abs(s), Math.max(0.006, Math.min(Math.abs(q) * 0.000051, 0.05)))) return [s < 0 ? -Math.abs(q) : q, Math.abs(p)]
  return null
}
function opisz(ws: Wiersz[], i: number, od: number, doo: number, kol: number | null): { opis: string | null; w: Slowo[] } {
  const r = ws[i]!, ile = (k: Kom) => lit(k.t), dobra = (k: Kom) => ile(k) >= 3 && !/^\(\S*\)$|^(?:stk|st[üu]ck|szt|pcs|kg|std|hrs?|m²)\.?$|^(?=\S*\d)[\p{Lu}\d./-]+$/iu.test(k.t.trim()) && !/:\s*\S*$/.test(k.t) && (kol === null || Math.abs(k.w[0]![3] - kol) < 0.04)
  const kand: [number, number, Kom][] = []
  for (let j = od; j <= doo; j++) for (const k of ws[j]!.kom) if (dobra(k)) kand.push([Math.abs(ws[j]!.y - r.y) + (ws[j]!.n === r.n ? 0 : 1), j, k])
  if (!kand.length) return kol === null ? { opis: null, w: [] } : opisz(ws, i, od, doo, null)
  const d = Math.min(...kand.map((k) => k[0])), [, j0, k0] = kand.filter((k) => k[0] <= d + 0.4 * r.h).sort((a, b) => ile(b[2]) - ile(a[2]))[0]!
  KW.lastIndex = 0; const c0 = KW.exec(k0.t)?.index ?? -1, przed = c0 > 0 ? k0.t.slice(0, c0) : ''; KW.lastIndex = 0
  let opis = lit(przed) > 5 ? przed.replace(/[\s(]*(?:\p{Lu}{3}|[$€£₹])\s*$/u, '') : k0.t, w = [...k0.w], y = ws[j0]!.y
  for (let j = j0 + 1; j <= doo && ws[j]!.n === ws[j0]!.n; j++) { // продовження назви під нею, у тому самому стовпці
    const k = ws[j]!.kom.find((k) => Math.abs(k.w[0]![3] - k0.w[0]![3]) < 0.008); if (ws[j]!.y - y > 1.6 * r.h) break
    if (!k) continue; if (/:/.test(k.t) || !lit(k.t) || k.t.length > k0.t.length + 6) break
    opis += ' ' + k.t; w.push(...k.w); y = ws[j]!.y
  }
  return { opis: czysty(opis.replace(KW, '')).replace(/^\d{1,3}[.)]?\s+(?=\p{L})/u, '') || null, w }
}
/** Найвища група рядків поспіль, суми яких разом дають підсумок документа. */
function domykane(ws: Wiersz[], cele: number[], kol: number | null): { l: Pozycja[]; pod: boolean; rowno: boolean } | null {
  const tow = ws.map((r) => !r.kom.some((k) => PODSUMOWANIE.test(k.t))) // підсумки лишаються цілями, але не товарами
  const x1 = ws.flatMap((r) => r.k.map((k) => k.x)).sort((a, b) => b - a), stolpce: number[] = []
  for (const x of x1) if (!stolpce.some((s) => Math.abs(s - x) < 0.012) && x1.filter((y) => Math.abs(x - y) < 0.012).length > 1) stolpce.push(x)
  const pelne = ws.flatMap((r, i) => r.k.map((k) => ({ i, k: k.v }))), listy = [...stolpce.map((x) => ws.flatMap((r, i) => { const k = tow[i] && r.k.find((k) => Math.abs(k.x - x) < 0.012); return k ? [{ i, k: k.v }] : [] })), ws.flatMap((r, i) => (tow[i] && r.k.length ? [{ i, k: r.k[r.k.length - 1]!.v }] : []))]
  for (const pod of [false, true]) for (const rowno of [true, false]) for (const a of listy) { const p = grupa(ws, a, pelne, cele, kol, pod, rowno); if (p) return { l: p, pod, rowno } }
  return null
}
function grupa(ws: Wiersz[], a: { i: number; k: number }[], pelne: { i: number; k: number }[], cele: number[], kol: number | null, pod: boolean, rowno: boolean): Pozycja[] | null {
  for (let s = 0; s < a.length; s++) for (let sum = 0, e = s; e < a.length && e < s + 200; e++) {
    sum += a[e]!.k; const tol = 0.011 + 0.002 * (e - s), trafia = (x: number) => rowno ? centy(sum) === centy(x) : blisko(sum, x, tol), cel = pod ? e > s && pelne.filter((x) => x.i > a[e]!.i).slice(0, 3).some((x) => trafia(x.k)) && cele.some((c) => sum * c > 0 && Math.abs(sum) > 0.3 * Math.abs(c)) : cele.some(trafia)
    if (!cel) continue
    if (e > s && a[s]!.k && cele.some((c) => blisko(a[s]!.k, c))) break // «нетто + податок = брутто» — це підсумки, а не товари
    if (e === s && !pelne.some((x) => x.i > a[e]!.i && cele.some((c) => blisko(x.k, c)))) break // єдиний рядок: підсумок має стояти ще раз нижче
    const poz = a.slice(s, e + 1).map((x, j) => {
      const r = razy(ws[x.i]!, ws[x.i - 1]); if (r && blisko(r.kwota!, x.k)) return r
      // рядки цього товару: від середини між сумами сусідів, але не через сторінку
      const pop = j ? a[s + j - 1]!.i : -1, nast = a[s + j + 1]?.i ?? ws.length; let od = x.i, doo = x.i
      while (od - 1 > pop && ws[od - 1]!.n === ws[x.i]!.n && ws[x.i]!.y - ws[od - 1]!.y < 2.2 * ws[x.i]!.h) od--
      while (doo + 1 < nast && ws[doo + 1]!.n === ws[x.i]!.n && ws[doo + 1]!.y - ws[x.i]!.y < 4 * ws[x.i]!.h) doo++
      const o = opisz(ws, x.i, od, doo, kol), pr = para(ws.slice(od, doo + 1), x.k)
      return { opis: o.opis, ilosc: pr?.[0] ?? null, cena: pr?.[1] ?? null, kwota: x.k, miejsce: ramka([...o.w, ...slowa(ws[x.i]!)].filter((w) => w[1] === ws[x.i]!.n)) }
    })
    if (e === s && !(poz[0]!.opis && poz[0]!.ilosc !== null)) break
    if (poz.filter((p) => p.opis).length < 0.6 * poz.length) break
    return poz
  }
  return null
}
const NAZWA = /^(?:bezeichnung|artikelbeschreibung|beschreibung|artikel(?:bezeichnung)?|leistung|description|item|product|nazwa(?: towaru.*| usługi.*)?|opis|d[ée]signation|descripci[oó]n|concepto|descrizione|omschrijving)$/iu
export function wlasne(words0: Slowo[], cele: number[]): { domkniete: { l: Pozycja[]; pod: boolean; rowno: boolean } | null; razy: Pozycja[]; reszta: Pozycja[] } {
  const words = words0.map((w) => [w[0].replace(/\x02/g, '-'), ...w.slice(1)] as Slowo), ws = wiersze(words), n = ws.flatMap((r) => r.kom).find((k) => NAZWA.test(k.t))
  const od = ws.findIndex((r, i) => razy(r, ws[i - 1])), doo = ws.findIndex((r, i) => i > od && r.k.some((k) => cele.some((c) => blisko(k.v, c)))), reszta: Pozycja[] = []
  if (od >= 0 && doo > od) for (let i = od; i < doo; i++) { const r = ws[i]!, x = razy(r, ws[i - 1]); if (x) reszta.push(x); else if (r.k.length && !r.kom.some((k) => PODSUMOWANIE.test(k.t))) { const o = opisz(ws, i, i, i, null); if (o.opis) reszta.push({ opis: o.opis, ilosc: null, cena: null, kwota: r.k[r.k.length - 1]!.v, miejsce: ramka(slowa(r)) }) } }
  return { reszta, domkniete: cele.length ? domykane(ws, cele, n ? n.w[0]![3] : null) : null, razy: ws.map((r, i) => razy(r, ws[i - 1])).filter((x): x is Pozycja => !!x) }
}
const slowaW = (o: string | null) => (o ?? '').split(/\s+/).filter((w) => lit(w) > 1)
/** Клітинки, вирівняні по центру: числа стоять навпроти середини назви з 2–3 рядків. Рядки назви, симетричні до рядка чисел, — одна клітинка. null, якщо таблиця не така. */
export function srodkowane(words: Slowo[], poz: Pozycja[]): string[] | null {
  const ws = wiersze(words), kot: Wiersz[] = []; let od = 0
  for (const p of poz) { const i = ws.findIndex((r, j) => j >= od && r.k.some((k) => p.kwota !== null && blisko(k.v, p.kwota)) && (!p.miejsce || (r.n === p.miejsce[0] && r.y > p.miejsce[2] - r.h && r.y < p.miejsce[4] + r.h))); if (i < 0) return null; kot.push(ws[i]!); od = i + 1 }
  const kol = new Map<number, { r: Wiersz; k: Kom }[]>()
  for (const r of ws) for (const k of r.kom) if (/\S/.test(k.t)) { const x = k.w[0]![3], q = [...kol.keys()].find((z) => Math.abs(z - x) < 0.006) ?? x; kol.set(q, [...(kol.get(q) ?? []), { r, k }]) }
  let naj: string[] | null = null, ile = 0
  for (const l of kol.values()) {
    let ponad = false; const wziete = new Set<number>(), opisy: string[] = []
    for (const a of kot) {
      const swoje = l.flatMap((e, i) => (e.r.n === a.n && !kot.some((b) => b !== a && b.n === e.r.n && Math.abs(b.y - e.r.y) < 0.4 * a.h) && !NAZWA.test(e.k.t) && !/:/.test(e.k.t) && !e.k.t.match(KW) ? [i] : []))
      let g: number[] = []
      for (const i of swoje) for (const j of swoje) { // найдовша суцільна група рядків, середина якої — рядок чисел
        if (j < i || j - i < g.length || j - i > 5 || Math.abs((l[i]!.r.y + l[j]!.r.y) / 2 - a.y) > 0.3 * a.h) continue
        const t = l.slice(i, j + 1), d = t.slice(1).map((e, n) => e.r.y - t[n]!.r.y); if (d.some((x) => x > 1.8 * a.h || x > 1.25 * Math.min(...d))) continue
        if (t.every((_, n) => swoje.includes(i + n))) g = t.map((_, n) => i + n)
      }
      if (!g.length || g.some((i) => wziete.has(i))) { opisy.length = 0; break }
      g.forEach((i) => wziete.add(i)); if (g.length > 1) ponad = true; opisy.push(g.map((i) => l[i]!.k.t).join(' ').replace(/\s+/g, ' ').trim())
    }
    const n = opisy.reduce((a, o) => a + lit(o), 0); if (opisy.length === poz.length && ponad && n > ile && opisy.every((o) => lit(o) > 2) && 2 * poz.filter((p, i) => slowaW(p.opis).some((w) => slowaW(opisy[i]!).includes(w))).length >= poz.length) { naj = opisy; ile = n }
  }
  return naj
}
