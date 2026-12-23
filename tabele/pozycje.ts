// Рядки товарів із НАШИХ слів. Розбір таблиць: renanbazinin/invoice-extractor (MIT, коміт 6907bfa), його шари 2–4 без pdf.js і Tesseract.
export { buildXlsx } from './xlsx'
import type { DocumentModel, Word } from './src/model/types'
import type { PageInput, Unit } from './src/read/model'
import { layoutPage, letterDirection } from './src/read/layout'
import { wordClass } from './src/read/units'
import { analyzeStructure } from './src/structure'
import { interpret } from './src/interpret'
import { resolve } from './src/validate'
import { centy, PODSUMOWANIE, razem, srodkowane, wlasne, wyprostuj, type Pozycja } from './suma'

/** [текст, сторінка, рядок рушія, x0, y0, x1, y1], координати — частки сторінки (most.pokaz / most.zdjecie). */
export type Slowo = [string, number, number, number, number, number, number]
const W = 595

export function dokument(pages: number[], words: Slowo[], skan: boolean): DocumentModel {
  const units: Unit[][] = pages.map(() => [])
  words.forEach(([text0, n, , x0, y0, x1, y1], i) => {
    if (!units[n]) return; const text = text0.replace(/\x02/g, '-')
    const h = W * pages[n]!, b = { x0: x0 * W, y0: y0 * h, x1: x1 * W, y1: y1 * h }
    units[n]!.push({ text, bbox: b, baseline: null, fontSize: (b.y1 - b.y0) / (skan ? 1 : 1.15), bold: false, cls: wordClass(text), source: skan ? 'ocr' : 'pdf',
      confidence: skan ? 0.95 : 1, wordKey: `s${i}`, run: -1 - i, visual: false, orient: 0, seq: i })
  })
  const fallbackDir = letterDirection(units.flat()) ?? 'ltr'
  const l = pages.map((q, n) => layoutPage({ number: n + 1, width: W, height: W * q, source: skan ? 'ocr' : 'pdf', units: units[n]!, rules: [] } as PageInput, { fallbackDir }))
  return {
    pages: l.map((x) => x.page), words: l.flatMap((x) => x.words) as Word[], lines: l.flatMap((x) => x.lines), blocks: l.flatMap((x) => x.blocks),
    meta: { fileName: null, mimeType: 'application/pdf', pageCount: pages.length, textLayer: skan ? 'ocr' : 'embedded', scripts: [], producer: null, warnings: [] },
  }
}
const val = (f: any) => { const n = f?.normalized; return !f ? null : !n ? f.rawValue : n.amount ?? n.iso ?? n.code ?? n.value }
const num = (f: any) => { const v = val(f), x = v === null ? NaN : Number(v); return Number.isFinite(x) ? x : null }

function tabela(pages: number[], words: Slowo[], skan: boolean): Pozycja[] {
  const document = dokument(pages, words, skan), i = interpret(document, analyzeStructure(document))
  return resolve({ document, candidates: i.candidates, lineItems: i.lineItems }).lineItems.map((x: any) => {
    const f = [x.description, x.quantity, x.unitPrice, x.amount].flatMap((q) => q?.evidence ?? []).filter((e: any) => e?.bbox && e.page), n = f[0]?.page, b = f.filter((e: any) => e.page === n).map((e: any) => e.bbox), h = W * (pages[n - 1] ?? 1)
    return { opis: val(x.description), ilosc: num(x.quantity), cena: num(x.unitPrice), kwota: num(x.amount),
      miejsce: b.length ? [n - 1, Math.min(...b.map((q: any) => q.x0)) / W, Math.min(...b.map((q: any) => q.y0)) / h, Math.max(...b.map((q: any) => q.x1)) / W, Math.max(...b.map((q: any) => q.y1)) / h] : null } as Pozycja
  })
}
/** Рядки товарів і чи дають вони разом підсумок документа. netto, brutto — з нашого читання полів, можуть бути null. */
export function pozycje(...a: Parameters<typeof czytaj>) {
  const r = czytaj(...a), o = r.pozycje.length ? srodkowane(a[2] ? wyprostuj(a[1]) : a[1], r.pozycje) : null
  if (o) r.pozycje = r.pozycje.map((x, i) => ({ ...x, opis: o[i]! })); return r
}
function czytaj(pages: number[], words0: Slowo[], skan: boolean, netto: number | null = null, brutto: number | null = null) {
  const words = skan ? wyprostuj(words0) : words0, cele = [netto, brutto].filter((x): x is number => typeof x === 'number' && x !== 0)
  const zgodne = (l: Pozycja[] | null) => !!l?.length && l.every((x) => x.kwota !== null) && cele.some((c) => Math.abs(l.reduce((a, x) => a + x.kwota!, 0) - c) <= 0.011 + 0.002 * l.length)
  const rowno = (l: Pozycja[]) => cele.some((c) => razem(l) === centy(c)) // що каже людині «сходиться»: до цента
  let t: Pozycja[] = []; try { t = tabela(pages, words, skan).filter((x) => !(x.ilosc === null && x.opis && PODSUMOWANIE.test(x.opis))) } catch (e) { console.warn(e) }
  if (zgodne(t)) return { pozycje: t, zgodne: rowno(t), skad: 'tabela' }
  const w = wlasne(words, cele)
  if (zgodne(w.razy)) return { pozycje: w.razy, zgodne: rowno(w.razy), skad: 'razy' }
  // у таблиці кожен рядок сам себе підтверджує (кількість × ціна = сума): слабший здогад її не замінює
  const pewna = t.length > 1 && t.every((x) => x.ilosc !== null && x.cena !== null && x.kwota !== null && Math.abs(x.ilosc * x.cena - x.kwota) < 0.011), d = w.domkniete
  if (d && pewna && (d.pod || d.l.length < t.length)) return { pozycje: t, zgodne: d.rowno && razem(t) === razem(d.l), skad: 'tabela' }
  if (d) { // сума сходиться в одного, а кількість, ціну чи точнішу назву може знати інший
    const wolne = [...w.razy, ...t.filter((x) => x.opis)]
    const l = d.l.map((x) => {
      const k = wolne.findIndex((y) => y.kwota !== null && Math.abs(y.kwota - x.kwota!) < 0.005); if (k < 0) return x
      const [y] = wolne.splice(k, 1) as [Pozycja]; return { opis: y.opis ?? x.opis, ilosc: y.ilosc ?? x.ilosc, cena: y.cena ?? x.cena, kwota: x.kwota, miejsce: y.miejsce ?? x.miejsce }
    })
    // знижки документа (без кількості, знак протилежний підсумку) поряд із товарами, перевіреними множенням, — не товари
    const tow = l.filter((x) => !(x.ilosc === null && cele.every((c) => x.kwota! * c < 0)))
    if (tow.length && tow.length < l.length && tow.every((x) => x.ilosc !== null && x.cena !== null && centy(Math.abs(x.ilosc * x.cena)) === centy(Math.abs(x.kwota!)))) return { pozycje: tow, zgodne: false, skad: 'suma' }
    return { pozycje: l, zgodne: d.rowno, skad: 'suma' }
  }
  // нічого не сходиться: з таблиці прибираємо підсумки, що потрапили в товари (рядки без кількості від першого «разом»)
  if (t.some((x) => x.ilosc !== null)) { const k = t.findIndex((x) => x.ilosc === null && x.cena === null && cele.some((c) => x.kwota !== null && Math.abs(x.kwota - c) < 0.011)); t = t.filter((x, i) => k < 0 || i < k || x.ilosc !== null) }
  return t.length >= w.reszta.length ? { pozycje: t, zgodne: false, skad: 'tabela' } : { pozycje: w.reszta.length > w.razy.length * 2 ? w.razy : w.reszta, zgodne: false, skad: 'razy' }
}
