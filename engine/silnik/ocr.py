import os
import re
from functools import cache
from math import atan2, tan
from pathlib import Path
from statistics import median

import pypdfium2 as pdfium


@cache
def _silnik():
    from rapidocr import RapidOCR
    # tyle wątków, ile procesor daje temu procesowi: więcej wątków niż rdzeni wielokrotnie spowalnia OCR
    watki = os.process_cpu_count() or os.cpu_count()
    return RapidOCR(params={"Global.log_level": "error", "EngineConfig.onnxruntime.intra_op_num_threads": watki})


def _srodek(ramka) -> tuple[float, float]:
    return sum(p[0] for p in ramka) / len(ramka), sum(p[1] for p in ramka) / len(ramka)


def _grupuj(ramki, teksty, tolerancja: float) -> list[list[int]]:
    """Numery ramek ułożone w wiersze, od góry i od lewej."""
    # skan bywa przekrzywiony: y liczymy wzdłuż nachylenia linii tekstu
    nachylenie = tan(median(atan2(pg[1] - lg[1], pg[0] - lg[0]) for lg, pg, _, _ in ramki))
    elementy = []
    for ramka, tekst in zip(ramki, teksty):
        x, y = _srodek(ramka)
        lg, _, _, ld = ramka
        elementy.append((y - x * nachylenie, ld[1] - lg[1], lg[0], tekst, len(elementy)))
    wiersze = []
    for y, wysokosc, x, tekst, nr in sorted(elementy):
        if wiersze and y - wiersze[-1][0] <= wysokosc * tolerancja:
            wiersze[-1][1].append((x, tekst, nr))
        else:
            wiersze.append((y, [(x, tekst, nr)]))
    return [[nr for *_, nr in sorted(w)] for _, w in wiersze]


def _wiersze(ramki, teksty, tolerancja: float) -> str:
    return "\n".join(" ".join(teksty[nr] for nr in w) for w in _grupuj(ramki, teksty, tolerancja))


def _popraw(tekst: str, poprawki: list) -> str:
    for wzorzec, zamiana in poprawki:
        tekst = re.sub(wzorzec, zamiana, tekst)
    return tekst


def _czytaj(obraz):
    """OCR з виправленням повороту: повторні проходи лише тоді, коли перший виглядає поверненим."""
    import numpy as np
    czytaj = lambda o: _silnik()(o, use_cls=False)
    pewnosc = lambda w: sum(map(len, w.txts)) * sum(w.scores) / len(w.scores) if w.txts else 0
    w = czytaj(obraz)
    if not w.txts:
        return w
    pion = sum(abs(b[1][0] - b[0][0]) < abs(b[2][1] - b[1][1]) for b, t in zip(w.boxes, w.txts) if len(t) > 3)
    if pion * 2 > sum(len(t) > 3 for t in w.txts):
        return max((czytaj(np.ascontiguousarray(np.rot90(obraz, k))) for k in (1, 3)), key=pewnosc)
    if sum(w.scores) / len(w.scores) < 0.8:
        return max((w, czytaj(np.ascontiguousarray(np.rot90(obraz, 2)))), key=pewnosc)
    return w


def tekst_obrazu(plik: Path, ust: dict) -> str:
    import numpy as np
    from PIL import Image, ImageOps
    # EXIF: телефон часто зберігає фото боком і лише позначає поворот
    wynik = _czytaj(np.asarray(ImageOps.exif_transpose(Image.open(plik)).convert("RGB"))[:, :, ::-1])
    tekst = _wiersze(wynik.boxes, wynik.txts, ust["liczby"]["TOLERANCJA_WIERSZA"]) if wynik.txts else ""
    return _popraw(tekst, ust["poprawki_ocr"])


def tekst_skanu(pdf: Path, strony: list[int], ust: dict) -> list[str]:
    liczby = ust["liczby"]
    dokument = pdfium.PdfDocument(pdf)
    try:
        wyniki = []
        for nr in strony:
            obraz = dokument[nr].render(scale=liczby["OCR_DPI"] / liczby["PUNKTY_NA_CAL"]).to_numpy()
            wynik = _czytaj(obraz)
            tekst = _wiersze(wynik.boxes, wynik.txts, liczby["TOLERANCJA_WIERSZA"]) if wynik.txts else ""
            wyniki.append(_popraw(tekst, ust["poprawki_ocr"]))
        return wyniki
    finally:
        dokument.close()
