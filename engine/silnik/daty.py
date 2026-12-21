"""Усі дати в тексті → РРРР-ММ-ДД до пошуку полів. Назви місяців: ustawienia.yaml `miesiace_nazwy`."""
import re
from datetime import date


def _iso(r: str, m: int, d: str) -> str | None:
    r = int(r) + (2000 if len(r) == 2 else 0)
    try:
        return date(r, m, int(d)).isoformat() if 1990 <= r <= 2099 else None
    except ValueError:
        return None


def normalizuj(tekst: str, ust: dict) -> str:
    nazwy = {n: i for i, l in enumerate(ust["miesiace_nazwy"], 1) for n in l}
    tekst = re.sub(r"(?<=[ \-])0ct(?=[ \-.]|ober)", "Oct", tekst)  # OCR: нуль замість літери
    alt = "|".join(sorted(map(re.escape, nazwy), key=len, reverse=True))
    pod = lambda f: lambda m: f(m) or m[0]
    t = re.sub(r"(?<!\d)(20\d\d|19\d\d)[/.](\d\d?)[/.](\d\d?)(?!\d)", pod(lambda m: _iso(m[1], int(m[2]), m[3])), tekst)
    t = re.sub(rf"(?i)(?<!\d)(\d\d?)(?:st|nd|rd|th|er|\.)?[ \-]*({alt})\.?,?[ \-]*(\d{{4}}|\d\d(?=\s*$))(?!\d)",
               pod(lambda m: _iso(m[3], nazwy[m[2].lower()], m[1])), t, flags=re.M)
    t = re.sub(rf"(?i)(?<!\w)({alt})\.?\s*(\d\d?)(?:st|nd|rd|th)?,?\s*(\d{{4}})(?!\d)",
               pod(lambda m: _iso(m[3], nazwy[m[1].lower()], m[2])), t)
    num = r"(?<![\d/.\-])(?<!(?i:nr:))(?<!(?i:nr: ))(\d\d?)([/.\-])(\d\d?)\2(\d{4}|\d\d)(?![\d/\-]|\.\d)"
    pary = [(int(m[1]), int(m[3])) for m in re.finditer(num, t) if m[2] == "/"]
    # 03/04/2025: місяць перший лише якщо це видно з інших дат документа або адреса зі США («OH 43220»)
    mdy = any(b > 12 for _, b in pary) or (not any(a > 12 for a, _ in pary) and bool(re.search(r"\b[A-Z]{2},? \d{5}(?:-\d{4})?\b", t))
                                           and not re.search(r"\b(?:DE|AT|FR|IT|ES|PL) \d{5}\b|N\$|\bVAT\b", t))
    def z_liczb(m):
        a, b = (m[3], m[1]) if mdy and m[2] == "/" else (m[1], m[3])
        return _iso(m[4], int(b), a)
    t = re.sub(num, pod(z_liczb), t)
    # рукопис: OCR читає «/» як 1 або 7 («2410712025»)
    return re.sub(r"(?i)(date:?\s*)(\d\d)[17/](\d\d)[17/](20\d\d)(?!\d)", pod(lambda m: (i := _iso(m[4], int(m[3]), m[2])) and m[1] + i), t)
