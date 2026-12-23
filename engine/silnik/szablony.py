"""Шаблон з прикладу: документ + правильні значення → прив'язки. Мова й вид паперу не важливі: слова порівнюються, а не розуміються.

naucz()     — для кожного поля шукає значення в тексті й запам'ятовує, що стоїть поруч (підпис, сусідній рядок, номер рядка).
rozpoznaj() — сам знаходить найближчий відомий шаблон; документ, не схожий на жоден, → None.
czytaj()    — читає новий документ за прив'язками, з упевненістю для кожного поля.
polacz()    — зводить шаблон із загальними правилами (фактури)."""
import re
from collections import Counter
from difflib import SequenceMatcher

from . import daty
from .pola import _liczba, minus

DATA = re.compile(r"(?<!\d)\d{4}-\d\d-\d\d(?!\d)")
SUMY = ("total_net", "total_tax", "total_gross")
ZNIZKA = "total_discount"  # нетто − знижка + податок = брутто; її відсутність — звичайна річ, а не пропуск
LICZBA = re.compile(r"(?<![\w.,/-])\(?-?[$€£]?\s?\d+(?:[.,' ]\d{3})*(?:[.,]\d+)?\)?(?![\w/-]|[.,]\d)")  # будь-яке число, не лише з копійками
STALE = {"seller_name", "seller_vat", "iban", "currency"}  # в одного постачальника не змінюються
WAGA = {"stala": 9, "po": 4, "przed": 2, "pod": 2, "wiersz": 1}
MOCNE = {"po", "przed", "pod"}
_z = lambda s: re.sub(r"[\W_]", "", str(s)).lower()
_klucz = lambda x: x if isinstance(x, float) else _z(x)  # -123 і 123 — різні голоси
_slowa = lambda s: re.findall(r"[^\W\d_]{2,}", s.lower())
_po = lambda s: " ".join(_slowa(s)[-4:])
_przed = lambda s: " ".join(_slowa(s)[:3])
_wiersz = lambda s: " ".join(_slowa(s)[:6])


def przygotuj(tekst: str, ust: dict) -> list[str]:
    return daty.normalizuj(re.sub(r"[ \t\u00a0\u202f]+", " ", tekst), ust).split("\n")


def rodzaj(v) -> str:
    if isinstance(v, (int, float)):
        return "kwota"
    if DATA.fullmatch(str(v)):
        return "data"
    zw = _z(v)
    return "kod" if zw and sum(c.isdigit() for c in zw) >= max(1, len(zw) * 0.3) and len(str(v).split()) < 9 else "tekst"


def _dowolna(s: str) -> float | None:
    m = re.search(r"\d(?:.*\d)?", s)
    x = _bez_znaku(s)
    return -x if x and m and minus(s, *m.span()) else x


def _bez_znaku(s: str) -> float | None:
    c = re.sub(r"[^\d.,]", "", s)
    if re.fullmatch(r"\d{1,3}(?:[.,]\d{3})+", c):  # 1,234 або 1.234.567 — тисячі
        return float(re.sub(r"\D", "", c))
    i = max(c.rfind("."), c.rfind(","))
    try:
        return float(re.sub(r"\D", "", c[:i]) + "." + c[i + 1:]) if i >= 0 else float(c)
    except ValueError:
        return None


def _wartosci(linia: str, r: str, dl: int, ust: dict, kwota: re.Pattern):
    """Усі значення потрібного виду в рядку: (початок, кінець, значення). dl — довжина коду на прикладі."""
    if r == "kwota":
        return [(m.start(), m.end(), -x if x and minus(linia, *m.span()) else x) for m in kwota.finditer(linia) for x in [abs(_liczba(ust, m[0]))]]
    if r == "liczba":
        return [(m.start(), m.end(), x) for m in LICZBA.finditer(linia) if (x := _dowolna(m[0])) is not None]
    if r == "data":
        return [(m.start(), m.end(), m[0]) for m in DATA.finditer(linia)]
    if r == "kod":
        slowa = [m for m in re.finditer(r"[^\s,;:()]+", linia)]
        w, zajete = [], -1
        for i, m in enumerate(slowa):
            if m.start() < zajete or DATA.fullmatch(m[0]):
                continue
            # довгий код, розбитий пробілами («AT51 7979 0869 …»): склеюється до довжини з прикладу
            if dl >= 9 and len(_z(m[0])) < dl - 2:
                for j in range(i + 1, min(i + 9, len(slowa))):
                    kawalek = linia[m.start():slowa[j].end()]
                    if not re.fullmatch(r"[\dA-Z][\dA-Z /.-]*", kawalek) or len(_z(kawalek)) > dl:
                        break
                    if len(_z(kawalek)) == dl and sum(c.isdigit() for c in kawalek) > dl / 2:
                        w.append((m.start(), slowa[j].end(), kawalek))
                        zajete = slowa[j].end()
                        break
                if zajete > m.start():
                    continue
            if re.search(r"\d", m[0]):
                w.append((m.start(), m.end(), m[0].strip(".,;:")))
        return w
    czysta = linia.strip(" :;,")
    return [(0, len(linia), czysta)] if czysta else []


def _rowne(a, b) -> bool:
    if isinstance(a, float) or isinstance(b, float):
        return isinstance(a, (int, float)) and isinstance(b, (int, float)) and _centy(a) == _centy(b)
    return _z(a) == _z(b)


def odcisk(tekst: str) -> list[str]:
    return sorted(set(_slowa(tekst)))


def poczatki(tekst: str) -> list[str]:
    """Dwa pierwsze słowa każdego wiersza, po kolei: szkielet blankietu, prawie bez danych."""
    return [p for x in tekst.split("\n") if (p := " ".join(_slowa(x)[:2]))]


def _tekst_kotwice(linie: list, i: int, v: str) -> list[dict]:
    """Текстове значення всередині рядка: підпис зліва і те, чим воно закінчується справа («, KRS», «(»)."""
    linia = linie[i]
    a = linia.lower().find(v.lower())
    if a < 0:
        return []
    b = a + len(v)
    prawo = linia[b:].strip()
    koniec = "" if not prawo else prawo[0] if not prawo[0].isalnum() else prawo.split()[0]
    k = []
    if p := _po(linia[:a]):
        k.append({"typ": "po", "podpis": p, "koniec": koniec})
    if not linia[:a].strip(" :"):
        k += [{"typ": "pod", "podpis": p, "skok": s, "koniec": koniec} for s in (1, 2) if i >= s and (p := _wiersz(linie[i - s]))]
        k.append({"typ": "wiersz", "wiersz": i, "koniec": koniec})
    return k


def naucz(tekst: str, wzor: dict, ust: dict, kwota: re.Pattern, miejsca: dict[str, int] | None = None) -> dict:
    """miejsca: {pole: numer wiersza}, коли людина показала місце на сторінці; тоді інші збіги не враховуються."""
    linie = przygotuj(tekst, ust)
    pola = {}
    for pole, v in wzor.items():
        if v is None or pole == "totals_check":
            continue
        r, dl = rodzaj(v), len(_z(v))
        if r == "kwota" and not any(_rowne(x, v) for l in linie for *_, x in _wartosci(l, r, dl, ust, kwota)):
            r = "liczba"
        kotwice = [{"typ": "stala", "wartosc": v}] if pole in STALE else []
        for i, linia in enumerate(linie):
            if miejsca and miejsca.get(pole, i) != i:
                continue
            if r == "tekst":
                kotwice += _tekst_kotwice(linie, i, str(v))
                continue
            w = _wartosci(linia, r, dl, ust, kwota)
            for nr, (a, b, x) in enumerate(w):
                if not (_rowne(x, v) or r == "kod" and _z(x).endswith(_z(v)) and len(_z(x)) <= dl + 3):  # PL + рахунок
                    continue
                if p := _po(linia[:a]):
                    kotwice.append({"typ": "po", "podpis": p, "nr": sum(_po(linia[:q[0]]) == p for q in w[:nr])})
                if p := _przed(linia[b:]):
                    kotwice.append({"typ": "przed", "podpis": p})
                if not _po(linia[:a]):
                    kotwice += [{"typ": "pod", "podpis": p, "skok": s, "nr": nr} for s in (1, 2, 3) if i >= s and (p := _wiersz(linie[i - s]))]
                kotwice.append({"typ": "wiersz", "wiersz": i - len(linie) if i > len(linie) / 2 else i, "nr": nr})
        # лишаються тільки ті, що на самому прикладі повертають правильне значення; однакові — один раз
        dobre, meta = [], {"rodzaj": r, "dl": dl}
        for k in kotwice:
            x = _zastosuj(k, meta, linie, ust, kwota)
            if k not in dobre and x is not None and (_rowne(x, v) or r == "kod" and _z(x).endswith(_z(v))):
                dobre.append(k)
        pola[pole] = {**meta, "kotwice": dobre}
    return {"odcisk": odcisk(tekst), "poczatki": poczatki(tekst), "pola": pola}


def _utnij(s: str, koniec: str) -> str | None:
    s = s.strip(" :;,")
    if koniec:
        i = s.lower().find(koniec.lower() if not koniec[0].isalnum() else " " + koniec.lower())
        s = s[:i] if i > 0 else s
    return s.strip(" :;,") or None


def _zastosuj(k: dict, meta: dict, linie: list, ust: dict, kwota: re.Pattern):
    r, dl = meta["rodzaj"], meta["dl"]
    if k["typ"] == "stala":
        return k["wartosc"]

    def z_wiersza(linia):
        if r == "tekst":
            return _utnij(linia, k.get("koniec", ""))
        w = _wartosci(linia, r, dl, ust, kwota)
        return w[k["nr"]][2] if k["nr"] < len(w) else None

    if k["typ"] == "wiersz":
        return z_wiersza(linie[k["wiersz"]]) if -len(linie) <= k["wiersz"] < len(linie) else None
    if k["typ"] == "po" and r == "tekst":
        wz = re.compile(r"(?i)(?<!\w)" + r"[\W\d_]+(?:\w[\W_]+)?".join(map(re.escape, k["podpis"].split())) + r"(?!\w)[\W_]*(.+)")
        for linia in linie:
            if (m := wz.search(linia)) and (x := _utnij(m[1], k["koniec"])):
                return x
        return None
    for i, linia in enumerate(linie):
        if k["typ"] == "pod":
            if i + k["skok"] < len(linie) and _wiersz(linia) == k["podpis"] and (x := z_wiersza(linie[i + k["skok"]])) is not None:
                return x
            continue
        trafione = 0
        for a, b, x in _wartosci(linia, r, dl, ust, kwota):
            if k["typ"] == "po" and _po(linia[:a]) == k["podpis"]:
                if trafione == k["nr"]:
                    return x
                trafione += 1
            if k["typ"] == "przed" and _przed(linia[b:]) == k["podpis"]:
                return x
    return None


def _jest(wartosc, zwarty: str) -> bool:
    return bool(wartosc) and len(_z(wartosc)) > 3 and _z(wartosc) in zwarty


def ocen(linie: list, zwarty: str, t: dict, ust: dict, kwota: re.Pattern) -> tuple[float, bool]:
    """(частка полів, чиї підписи є в документі; чи є в документі сам постачальник із прикладу).
    Макет і постачальник — різні речі: той самий бланк може мати інша фірма, і та сама фірма — інший бланк."""
    pola = {p: m for p, m in t["pola"].items() if any(x["typ"] in MOCNE for x in m["kotwice"])}
    traf = sum(any(k["typ"] in MOCNE and _zastosuj(k, m, linie, ust, kwota) is not None for k in m["kotwice"]) for m in pola.values())
    firma = any(_jest(k["wartosc"], zwarty) for p in ("seller_name", "seller_vat", "iban") for k in t["pola"].get(p, {"kotwice": []})["kotwice"] if k["typ"] == "stala")
    return traf / (len(pola) or 1), firma


def rozpoznaj(tekst: str, szablony: list[dict], ust: dict, kwota: re.Pattern, prog: float = 0.33, prog_firmy: float = 0.6):
    """(najbliższy znany blankiet albo None = „nie znam", ocena).
    Znany = zgadza się szkielet wierszy ALBO ta sama firma z tymi samymi podpisami pól."""
    linie, zwarty, o, pocz = przygotuj(tekst, ust), _z(tekst), set(odcisk(tekst)), poczatki(tekst)
    naj, wynik = None, -1.0
    for t in szablony:
        uklad, firma = ocen(linie, zwarty, t, ust, kwota)
        szkielet = SequenceMatcher(None, t["poczatki"], pocz, autojunk=False).ratio()
        if not (szkielet >= prog or firma and uklad >= prog_firmy):
            continue
        s = set(t["odcisk"])
        c = (uklad + len(s & o) / (min(len(s), len(o)) or 1)) / 2 + 0.15 * firma + szkielet
        if c > wynik:
            naj, wynik = t, c
    return naj, max(wynik, 0.0)


def czytaj(tekst: str, szablon: dict, ust: dict, kwota: re.Pattern, pewnosc: dict | None = None) -> dict:
    linie, zwarty = przygotuj(tekst, ust), _z(tekst)
    wynik = {}
    for pole, meta in szablon["pola"].items():
        glosy, wartosci = Counter(), {}  # голосують усі прив'язки
        for k in meta["kotwice"]:
            # стале значення (назва фірми, IBAN) — лише коли воно справді є в цьому документі
            if k["typ"] == "stala" and not (_jest(k["wartosc"], zwarty) or pole == "currency" and re.search(rf"(?<![A-Z]){k['wartosc']}(?![A-Z])", tekst)):
                continue
            if (x := _zastosuj(k, meta, linie, ust, kwota)) is not None:
                glosy[_klucz(x)] += 1 if k["typ"] == "stala" and pole == "currency" else WAGA[k["typ"]]
                wartosci.setdefault(_klucz(x), x)
        if glosy:
            naj, g = glosy.most_common(1)[0]
            wynik[pole] = wartosci[naj]
            if meta["rodzaj"] == "kod" and re.fullmatch(r"[A-Z]{2}\d+", str(wynik[pole])) and len(_z(wynik[pole])) == meta["dl"] + 2:
                wynik[pole] = wynik[pole][2:]  # приклад був без коду країни
            if pewnosc is not None:  # частка голосів від найбільшої можливої, мінус голоси за інше значення
                mozliwe = sum(WAGA[k["typ"]] for k in meta["kotwice"] if k["typ"] != "stala") or 1
                pewnosc[pole] = 1.0 if g >= 9 else max(0.0, min(1.0, (2 * g - sum(glosy.values())) / mozliwe))
    return wynik


def _centy(v: float) -> int:
    return round(v * 100)


def _gra(d: dict) -> bool:
    """Нетто − знижка + податок = брутто до цента, без допуску, зі знаком."""
    return bool(all(isinstance(d.get(k), (int, float)) for k in SUMY) and d[SUMY[1]] and _centy(d[SUMY[0]]) - _centy(d.get(ZNIZKA) or 0) + _centy(d[SUMY[1]]) == _centy(d[SUMY[2]]))


def do_sprawdzenia(wynik: dict, szablon: dict, ogolne: dict, pewnosc: dict, pola, prog: float = 0.6) -> dict[str, str]:
    """{pole: powód} — żółte komórki. Bez uwagi zostaje tylko to, co ma drugi dowód:
    dwa sposoby czytania dały to samo, sumy się zgadzają albo pewny szablon bez sprzeciwu."""
    zolte = {}
    for p in pola:
        v, s, o = wynik.get(p), szablon.get(p), ogolne.get(p)
        if v is None and p == ZNIZKA and s is None:
            continue
        if v is None:
            zolte[p] = "brak"
        elif p in (*SUMY, ZNIZKA) and _gra(wynik) or s is not None and o is not None and _rowne(s, o):
            continue
        elif s is not None and o is not None:
            zolte[p] = "dwa odczyty"
        elif p in (*SUMY, ZNIZKA) and all(isinstance(wynik.get(k), (int, float)) for k in SUMY):
            zolte[p] = "sumy się nie zgadzają"
        elif not (s is not None and _rowne(s, v) and pewnosc.get(p, 0) >= prog):
            zolte[p] = "niepewne"
    return zolte


def polacz(szablon: dict, ogolne: dict, pewnosc: dict, prog: float = 0.6) -> dict:
    """Впевнений шаблон переважає загальні правила, невпевнений лише заповнює порожнє.
    Суми беруться трійкою з того джерела, де нетто + податок = брутто."""
    w = dict(ogolne)
    for k, v in szablon.items():
        if v is not None and (w.get(k) is None or pewnosc.get(k, 0) >= prog):
            w[k] = v
    if not _gra(w):
        for d in (szablon, ogolne):
            if _gra(d):
                w.update({k: d.get(k) for k in (*SUMY, ZNIZKA)})
                break
    return w
