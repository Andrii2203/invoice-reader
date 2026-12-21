import re
import time
from collections.abc import Callable, Iterable, Iterator
from pathlib import Path

import pypdfium2 as pdfium
import yaml

from . import daty, sumy
from .kontekst import uzupelnij_sprawe
from .ocr import tekst_obrazu, tekst_skanu
from .pola import przygotuj, pusty, ustaw, wypelnij

ROOT = Path(__file__).resolve().parents[1]
KONFIG = ROOT / "config"
USTAWIENIA = "ustawienia.yaml"


def _yaml(p: Path):
    return yaml.safe_load(p.read_text(encoding="utf-8"))


def ustawienia(config: Path = KONFIG) -> dict:
    return _yaml(config / USTAWIENIA)


def przygotuj_typ(t: dict, ust: dict) -> dict:
    t["prog"] = ust["liczby"]["PROG"]
    t["rozdzielnik_cyfr"] = ust["wzorce"]["ROZDZIELNIK_CYFR"]
    wspolne = ust["wykluczenia"] if t.get("wspolne_wykluczenia", True) else []
    t["wykluczenia"] = wspolne + t.get("wykluczenia", [])
    kompiluj = przygotuj(t.setdefault("pola", {}), ust, t.get("wzorce", {}))
    if "sumy" in t:
        t["_kwota"], t["_ust"] = kompiluj("{KWOTA}"), ust
        t["_waluta"] = kompiluj("{WAL}")
    if t.get("daty_iso"):
        t["_ust"] = ust
    t["_zamiany"] = [(kompiluj(a), b) for a, b in t.get("zamiany", [])]
    t["_nowa_linia"] = [kompiluj(w) for w in t.get("nowa_linia", [])]
    return t


def wczytaj_typy(config: Path = KONFIG, dodatkowe: Iterable[str] = ()) -> list[dict]:
    # dodatkowe: teksty YAML nowych typów (GUI, kreator), jak pliki dorzucone do config/typy/
    ust = ustawienia(config)
    typy = {t["typ"]: t for t in [_yaml(p) for p in (config / "typy").glob("*.yaml")] + [yaml.safe_load(d) for d in dodatkowe]}
    return [przygotuj_typ(typy[nazwa], ust) for nazwa in sorted(typy)]


SPRZ, NAB = r"(?:sprzedawca|seller|vendor|supplier|verkäufer|lieferant|vendeur|fournisseur)", r"(?:nabywca|buyer|bill to|käufer|acheteur|kunde)"
NAGLOWEK = re.compile(rf"(?im)^[ \t]*(?:{SPRZ}[ \t]*:?[ \t]+(?={NAB}[ \t]*:?[ \t]*$)|{NAB}[ \t]*:?[ \t]+(?={SPRZ}[ \t]*:?[ \t]*$))")
LINII_KOLUMN = 9


def _kolumny(tp) -> str:
    """Текст сторінки. Під заголовком «Sprzedawca: Nabywca:» проміжок між колонками стає табуляцією (рядки ті самі)."""
    tekst = tp.get_text_range()
    wynik = tekst.replace("\r", "").replace("\ufffe", "-")
    m = NAGLOWEK.search(tekst.replace("\r", " "))
    if not m or tp.count_chars() != len(tekst):
        return wynik
    x2, znaki, poz = tp.get_charbox(m.end())[0], list(tekst), m.end()
    for k in range(LINII_KOLUMN):
        a = m.start() if k == 0 else tekst.find("\n", poz) + 1
        if k and not a:
            break
        b = tekst.find("\n", a)
        b = len(tekst) if b < 0 else b
        ramki = [(i, tp.get_charbox(i)) for i in range(a, b) if not tekst[i].isspace()]
        lewe, prawe = [i for i, r in ramki if r[0] < x2 - 3], [i for i, r in ramki if r[0] >= x2 - 3]
        if lewe and prawe and max(lewe) < min(prawe) and " " in tekst[max(lewe):min(prawe)]:
            znaki[min(prawe) - 1] = "\t"
        elif prawe and not lewe:
            znaki[min(prawe)] = "\t" + znaki[min(prawe)]
        elif lewe and prawe:
            break
        poz = max(a, b)
    return "".join(znaki).replace("\r", "").replace("\ufffe", "-")


def _rozdziel(tekst: str) -> str:
    """Дві колонки з табуляцією → спершу ліва, потім права."""
    linie, i = tekst.split("\n"), 0
    while i < len(linie):
        if "\t" in linie[i] and NAGLOWEK.match(linie[i].replace("\t", " ")):
            j = i
            while j < len(linie) and "\t" in linie[j]:
                j += 1
            pary = [x.split("\t", 1) for x in linie[i:j]]
            linie[i:j] = [s for k in (0, 1) for p in pary if (s := p[k].strip())]
            i = j
        i += 1
    return "\n".join(linie)


def _strony(pdf: Path) -> list[str]:
    # PDFium (двигун Chrome) менше розриває слова, ніж pypdf
    dokument = pdfium.PdfDocument(pdf)
    try:
        return [_kolumny(s.get_textpage()) for s in dokument]
    finally:
        dokument.close()


def tekst_pdf(pdf: Path, ust: dict, ocr: bool = True, dziennik: list | None = None) -> str:
    if pdf.suffix.lower() in {".jpg", ".jpeg", ".png"}:
        return tekst_obrazu(pdf, ust)
    strony = _strony(pdf)
    ostatnia, pierwsze = len(strony) - 1, ust["liczby"]["STRONY_OCR"]
    skany = [nr for nr, tekst in enumerate(strony) if len(tekst.strip()) < ust["liczby"]["MIN_ZNAKOW_STRONY"]
             and (nr < pierwsze or nr == ostatnia)]
    if skany and not ocr:
        if dziennik is not None:
            dziennik.append({"pole": "-", "wartosc": None, "regula": "OCR pominięty: limit czasu", "fragment": ""})
        skany = []
    for nr, tekst in zip(skany, tekst_skanu(pdf, skany, ust) if skany else []):
        strony[nr] = tekst
    # uszkodzona mapa znaków w PDF daje pojedyncze surogaty; bez zamiany zapis UTF-8 kończy się błędem
    return "\n".join(strony).encode("utf-16", "surrogatepass").decode("utf-16", "replace")


def _scisnij(s: str, bez_znakow: dict) -> str:
    # „P E Ł N O M O C N I C T W O” → „pelnomocnictwo”; bez polskich znaków, bo OCR je gubi
    return re.sub(r"\s+", "", s).lower().translate(bez_znakow)


def _jest(znacznik: str | list[str], plaski: str, bez_znakow: dict) -> bool:
    warianty = znacznik if isinstance(znacznik, list) else [znacznik]
    return any(_scisnij(w, bez_znakow) in plaski for w in warianty)


def klasyfikuj(tekst: str, typy: list[dict], ust: dict) -> dict | None:
    bez_znakow = str.maketrans({litera: zamiany[0] for litera, zamiany in ust["warianty_liter"].items()})
    plaski = _scisnij(tekst, bez_znakow)
    najlepszy, najlepszy_wynik = None, 0.0
    for t in typy:
        if any(_jest(w, plaski, bez_znakow) for w in t["wykluczenia"]):
            continue
        znaczniki = t["znaczniki"]
        wynik = sum(_jest(z, plaski, bez_znakow) for z in znaczniki) / len(znaczniki)
        if wynik > najlepszy_wynik:
            najlepszy, najlepszy_wynik = t, wynik
    return najlepszy if najlepszy is not None and najlepszy_wynik >= najlepszy["prog"] else None


def wyciagnij(tekst: str, typ: dict, dziennik: list | None = None) -> dict:
    wynik, zamkniete = pusty(typ["szablon"]), set()
    if typ.get("daty_iso"):
        tekst = _rozdziel(tekst) if "\t" in tekst else tekst
        tekst = daty.normalizuj(re.sub(r"[ \t\u00a0\u202f]+", " ", tekst), typ["_ust"])
    for wzorzec, zamiana in typ["_zamiany"]:
        tekst = wzorzec.sub(zamiana, tekst)
    for wzorzec in typ["_nowa_linia"]:
        tekst = wzorzec.sub("\n", tekst)
    for sciezka, spec in typ["pola"].items():
        wypelnij(wynik, typ["szablon"], sciezka, spec, tekst, zamkniete, dziennik)
    if "sumy" in typ:
        kwoty, zgodne, miejsce = sumy.znajdz(tekst, typ["sumy"], typ["_ust"], typ["_kwota"])
        for rola, v in kwoty.items():
            ustaw(wynik, typ["sumy"]["pola"][rola], v)
        ustaw(wynik, typ["sumy"]["pola"]["zgodne"], zgodne)
        # дві валюти в документі: вирішує та, що стоїть біля брутто
        if miejsce is not None and (m := typ["_waluta"].search(tekst[max(0, miejsce - 6):miejsce])):
            waluta = typ["_ust"]["slowniki"]["waluta"].get(m[0], wynik["currency"])
            if m[0] == "$":  # просто «$»: країну видно з адреси, телефону чи домену
                waluta = next((w for w, wz in typ["sumy"]["dolar"].items() if re.search(wz, tekst)), waluta)
            ustaw(wynik, typ["sumy"]["pola"]["waluta"], waluta)
    return wynik


def dokument_z_tekstu(tekst: str, typy: list[dict], ust: dict, dziennik: list) -> dict:
    typ = klasyfikuj(tekst, typy, ust)
    dane = wyciagnij(tekst, typ, dziennik) if typ else None
    return {"typ": typ and typ["typ"], "tekst": tekst, "dane": dane, "dziennik": dziennik}


def przetworz(pdf: Path, typy: list[dict], ust: dict) -> tuple[str, dict] | None:
    d = dokument_z_tekstu(tekst_pdf(pdf, ust), typy, ust, [])
    return (d["typ"], d["dane"]) if d["typ"] else None


def _dokument(pdf: Path, typy: list[dict], ust: dict, dziennik: list, ocr: bool) -> dict:
    try:
        return {"pdf": pdf, "blad": None, **dokument_z_tekstu(tekst_pdf(pdf, ust, ocr, dziennik), typy, ust, dziennik)}
    except Exception as blad:
        return {"pdf": pdf, "typ": None, "tekst": "", "dane": None, "dziennik": dziennik, "blad": blad}


def kontekst_sprawy(dokumenty: list[dict], po_typie: dict[str, dict], ust: dict) -> None:
    if not ust["etapy"]["kontekst_sprawy"]:
        return
    try:
        uzupelnij_sprawe([d for d in dokumenty if d["typ"]], po_typie)
    except Exception as blad:
        for d in dokumenty:
            d["dziennik"].append({"pole": "-", "wartosc": None, "regula": f"kontekst sprawy: błąd {blad!r}", "fragment": ""})


Wynik = tuple[Path, tuple[str, dict] | None, Exception | None]


def _wynik(d: dict) -> Wynik:
    return d["pdf"], (d["typ"], d["dane"]) if d["typ"] else None, d["blad"]


def przetworz_wszystkie(pdfy: Iterable[Path], typy: list[dict], ust: dict, dzienniki: dict | None = None,
                        zaraz: Callable[..., None] | None = None) -> Iterator[Wynik]:
    koniec_ocr = time.monotonic() + ust["liczby"]["CZAS_OCR_S"]
    sprawy: dict[Path, list[Path]] = {}
    for pdf in pdfy:
        sprawy.setdefault(pdf.parent, []).append(pdf)
    po_typie = {t["typ"]: t for t in typy}
    for pliki in sprawy.values():
        dokumenty = []
        for pdf in pliki:
            dziennik = dzienniki.setdefault(pdf, []) if dzienniki is not None else []
            dokumenty.append(_dokument(pdf, typy, ust, dziennik, time.monotonic() < koniec_ocr))
            if zaraz:
                zaraz(*_wynik(dokumenty[-1]))
        kontekst_sprawy(dokumenty, po_typie, ust)
        yield from map(_wynik, dokumenty)
