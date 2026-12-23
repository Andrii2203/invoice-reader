"""Міст між сторінкою і рушієм: читання рядка таблиці, навчання з виправлень. Стану не тримає: шаблони приносить сторінка."""
import ctypes, json, re
from pathlib import Path
import pypdfium2 as pdfium, pypdfium2.raw as raw
from silnik import daty, ocr, pipeline, szablony as S
from silnik.pola import _iban
from silnik.pipeline import klasyfikuj, tekst_pdf, ustawienia, wczytaj_typy, wyciagnij

UST, TYPY = ustawienia(), wczytaj_typy()
KW = re.compile(UST["wzorce"]["KWOTA"])
POLA = ["number", "issue_date", "due_date", "seller_name", "seller_vat", "buyer_name", "buyer_vat", "iban",
        "currency", "total_net", "total_discount", "total_tax", "total_gross"]
POWODY = {"brak": "none", "dwa odczyty": "two", "sumy się nie zgadzają": "sums", "niepewne": "unsure"}  # тексти в lang.js


def otworz(sciezka: str) -> dict:
    try:
        tekst = tekst_pdf(Path(sciezka), UST, ocr=False)
    except Exception as e:
        return {"error": "password" if "assword" in str(e) else "open"}
    return {"text": tekst} if len(tekst.strip()) >= 20 else {"error": "scan"}


def czytaj(tekst: str, szablony: list[dict]) -> dict:
    typ = klasyfikuj(tekst, TYPY, UST)
    ogolne, pewnosc = wyciagnij(tekst, typ) if typ else {}, {}
    # найновіший шаблон першим: при рівній оцінці перемагає останнє виправлення
    sz, _ = S.rozpoznaj(tekst, szablony[::-1], UST, KW)
    ze_szablonu = S.czytaj(tekst, sz, UST, KW, pewnosc) if sz else {}
    w = S.polacz(ze_szablonu, ogolne, pewnosc)
    wlasne = [p for p, v in w.items() if p.startswith("x:") and v is not None]  # поля, які додала людина
    zolte = S.do_sprawdzenia(w, ze_szablonu, ogolne, pewnosc, POLA + wlasne)
    for p in (sz or {}).get("puste", []):  # людина підтвердила, що цього поля на бланку немає
        if w.get(p) is None:
            zolte.pop(p, None)
    n, t, g = (w.get(p) for p in S.SUMY)
    if None not in (n, t, g) and S._centy(n) - S._centy(w.get(S.ZNIZKA) or 0) + S._centy(t) == S._centy(g):  # сходяться між собою, але документ цього не підтверджує
        zolte = {p: "niepewne" if z == "sumy się nie zgadzają" else z for p, z in zolte.items()}
    return {"values": {p: w.get(p) for p in POLA + wlasne}, "check": {p: POWODY[z] for p, z in zolte.items()}, "known": sz is not None, "invoice": bool(typ)}


def wartosc(pole: str, s: str):
    """Те, що ввела чи обвела людина → значення рушія; {"bad": …} — таке поле цим бути не може."""
    s = s.strip()
    if not s:
        return None
    if pole.startswith("x:"):  # власне поле: дата зводиться до одного вигляду, решта як є
        d = daty.normalizuj(s, UST).strip()
        return d if S.DATA.fullmatch(d) else s
    if pole.startswith("total_"):
        x = S._dowolna(s)
        return {"bad": "amount"} if x is None or len(KW.findall(s)) > 1 else x
    if pole.endswith("_date"):
        d = set(S.DATA.findall(daty.normalizuj(s, UST)))
        return d.pop() if len(d) == 1 else {"bad": "date"}
    if pole == "currency":
        mapa = {k.lower(): v for k, v in UST["slowniki"]["waluta"].items()}
        for x in re.findall(r"[^\W\d_]+|[$€£₹]", s.lower()):
            if k := mapa.get(x) or ("PLN" if re.fullmatch(r"z[lł]ot\w*", x) else "EUR" if x == "euro" else None):
                return k
        return s.upper() if re.fullmatch(r"[A-Za-z]{3}", s) else {"bad": "currency"}
    if pole == "number":  # обведено разом із підписом
        return re.sub(r"^(?:(?i:lp|nr|no|numer|number|faktura|invoice|rechnung|facture|factuur)\b[\s.:#°]*)+(?=\S*\d)", "", s)
    if pole.endswith("_vat"):
        return re.sub(r"^(?i:nip|vat(?: ?(?:id|no|nr|reg))*|ust-?id(?:nr)?|btw|tva)\b[\s.:#-]*(?=\S*\d)", "", s)
    return (_iban(UST, s) or s) if pole == "iban" else s


def naucz(tekst: str, pewne: dict, miejsca: dict | None = None) -> dict:
    """pewne — лише перевірене: виправлене, підтверджене або без жовтої позначки. Чого в документі немає, того не вчимо."""
    t = S.naucz(tekst, pewne, UST, KW, miejsca)
    for p in miejsca or {}:  # місце показано, але рядок там інший, ніж у тексті рушія: вчимося без місця
        if p in t["pola"] and not any(k["typ"] != "stala" for k in t["pola"][p]["kotwice"]):
            t["pola"][p] = S.naucz(tekst, {p: pewne[p]}, UST, KW)["pola"][p]
    zwarty, nie = S._z(tekst), []
    for p in list(t["pola"]):
        k = t["pola"][p]["kotwice"]
        if not k or p != "currency" and all(x["typ"] == "stala" for x in k) and S._z(k[0]["wartosc"]) not in zwarty:
            nie.append(p)
            del t["pola"][p]
    t["puste"] = [p for p, v in pewne.items() if v is None]
    return {"template": t, "not_learned": nie}


# --- документ на екрані: слова з місцями, картинка сторінки, де стоїть значення ---
DOK: dict = {}
MAX_STRON = 20


def pokaz(sciezka: str) -> dict:
    """Відкриває документ для показу. Слово: [текст, сторінка, рядок рушія, x0, y0, x1, y1], координати — частки сторінки."""
    if DOK.get("pdf"):
        DOK["pdf"].close()
    pdf = pdfium.PdfDocument(Path(sciezka).read_bytes())
    slowa, strony, linia = [], [], 0
    for nr in range(len(pdf)):
        s = pdf[nr]; tp = s.get_textpage(); szer, wys = s.get_size()
        if nr < MAX_STRON:
            strony.append(round(wys / szer, 5))
        zn, ram = "", []

        def koniec():
            nonlocal zn, ram
            if zn and ram and nr < MAX_STRON:
                slowa.append([zn, nr, linia, *_na_ekran(s, min(r[0] for r in ram), min(r[1] for r in ram), max(r[2] for r in ram), max(r[3] for r in ram))])
            zn, ram = "", []

        for i in range(tp.count_chars()):
            c = chr(raw.FPDFText_GetUnicode(tp, i)).replace("\ufffe", "-")
            if c.isspace() or c == "\0":
                koniec()
                linia += c == "\n"
            else:
                zn += c
                if (r := tp.get_charbox(i, loose=True))[2] > r[0]:
                    ram.append(r)
        koniec()
        linia += 1
    DOK.update(pdf=pdf, slowa=slowa, daty=None)
    return {"pages": strony, "total": len(pdf), "words": slowa}


def zdjecie(strony: list[dict]) -> dict:
    """Рядки, прочитані на фото чи скані → той самий вигляд, що й pokaz(): текст рушія і слова з місцями."""
    wiersze, slowa = [], []
    for nr, s in enumerate(strony):
        k, x2, zostalo = s["lines"], None, 0
        for w in ocr._grupuj([x[0] for x in k], [x[1] for x in k], UST["liczby"]["TOLERANCJA_WIERSZA"]) if k else []:
            linia = []
            for (lg, pg, pd, ld), t in (k[i] for i in w):
                t = ocr._popraw(t, UST["poprawki_ocr"])
                for m in re.finditer(r"\S+", t):
                    a, b = m.start() / len(t), m.end() / len(t)
                    rogi = [(p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u) for p, q in ((lg, pg), (ld, pd)) for u in (a, b)]
                    linia.append((m[0], [f(r[o] for r in rogi) / s[z] for f in (min, max) for o, z in ((0, "w"), (1, "h"))]))
            tekst = " ".join(t for t, _ in linia)
            if m := pipeline.NAGLOWEK.search(tekst + " "):  # dwie kolumny: sprzedawca i nabywca obok siebie, tak samo jak w PDF
                x2, zostalo = linia[len(tekst[:m.end()].split())][1][0] if len(tekst[:m.end()].split()) < len(linia) else None, pipeline.LINII_KOLUMN
            if x2 is not None and zostalo:
                zostalo -= 1
                lewe, prawe = ([t for t, r in linia if (r[0] < x2 - 0.01) == lewa] for lewa in (True, False))
                if prawe:
                    tekst = " ".join(lewe) + "\t" + " ".join(prawe)
            slowa += [[t, nr, len(wiersze), *(round(v, 5) for v in r)] for t, r in linia]
            wiersze.append(tekst)
    return {"text": "\n".join(wiersze), "words": slowa, "pages": [round(s["h"] / s["w"], 5) for s in strony]}


def pokaz_zdjecie(slowa: list) -> None:
    if DOK.get("pdf"):
        DOK["pdf"].close()
    DOK.update(pdf=None, slowa=slowa, daty=None)


def _na_ekran(s, x0, y0, x1, y1) -> list[float]:
    N, p = 100000, []
    for x, y in ((x0, y0), (x1, y1)):
        a, b = ctypes.c_int(), ctypes.c_int()
        raw.FPDF_PageToDevice(s, 0, 0, N, N, 0, x, y, a, b)
        p.append((a.value / N, b.value / N))
    return [round(f(q[k] for q in p), 5) for f, k in ((min, 0), (min, 1), (max, 0), (max, 1))]


def obraz(nr: int, szer: int, plik: str) -> dict:
    s = DOK["pdf"][nr]
    b = s.render(scale=szer / s.get_width(), rev_byteorder=True, force_bitmap_format=raw.FPDFBitmap_BGRx)
    Path(plik).write_bytes(bytes(b.buffer))
    return {"w": b.width, "h": b.height, "stride": b.stride}


def _okna(dl: int):
    sl = DOK["slowa"]
    for a in range(len(sl)):
        for b in range(a + 1, min(a + dl, len(sl)) + 1):
            if sl[b - 1][1:3] != sl[a][1:3]:
                break
            yield a, b, " ".join(w[0] for w in sl[a:b])


def _kandydaci(pole: str, v) -> list[tuple[int, int]]:
    w = []
    if isinstance(v, (int, float)):
        for a, b, t in _okna(3):
            if (not w or a >= w[-1][1]) and re.fullmatch(r"[^\d]{0,4}\d[\d.,' ]*[^\d]{0,4}", t) and (x := S._dowolna(t.strip(" .,"))) is not None and abs(S._centy(x)) == abs(S._centy(v)):
                w.append((a, b))
        return w
    if S.DATA.fullmatch(str(v)):
        if DOK["daty"] is None:
            DOK["daty"] = {}
            for a, b, t in _okna(4):
                if re.search(r"\d", t) and re.search(r"\d\W*$", t) and len(t) < 32:
                    if m := re.fullmatch(r"[^\w]*(?:[^\W\d]+:)?(\d{4}-\d\d-\d\d)\W*", daty.normalizuj(t, UST)):
                        r, x, d = m[1].split("-")
                        DOK["daty"].setdefault(m[1], []).append((a, b))
                        if "/" in t:  # 03/04: порядок видно лише з усього документа
                            DOK["daty"].setdefault(f"{r}-{d}-{x}", []).append((a, b))
        return DOK["daty"].get(v, [])
    z = S._z(v)
    if pole == "iban" and z not in S._z("".join(x[0] for x in DOK["slowa"])):  # на папері рахунок без «PL»
        z = z[2:]
    for a, b, t in _okna(14):
        x = S._z(t)
        if z and (x == z or b == a + 1 and len(z) > 3 and x.endswith(z)) and not (w and w[-1][0] == a):
            w.append((a, b))
    if not w and pole == "currency":  # на папері лише знак: € $ £
        znaki = [k for k, x in UST["slowniki"]["waluta"].items() if x == v]
        w = [(a, b) for a, b, t in _okna(1) if any(k in t for k in znaki)][-1:]
    return w


def gdzie(wartosci: dict, miejsca: dict | None = None) -> dict:
    """{pole: [сторінка, x0, y0, x1, y1]} для значень, які видно на сторінці."""
    wyn, sl = {}, DOK["slowa"]
    for p, v in wartosci.items():
        if v is None or not (k := _kandydaci(p, v)):
            continue
        tu = [x for x in k if miejsca and sl[x[0]][2] == miejsca.get(p)]
        a, b = tu[0] if tu else k[-1 if p.startswith("total_") else 0]  # суми внизу, решта вгорі
        r = sl[a:b]
        wyn[p] = [r[0][1], min(w[3] for w in r), min(w[4] for w in r), max(w[5] for w in r), max(w[6] for w in r)]
    return wyn


def js(funkcja: str, *arg: str) -> str:
    return json.dumps(globals()[funkcja](*map(json.loads, arg)), ensure_ascii=False)
