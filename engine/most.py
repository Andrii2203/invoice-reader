"""Міст між сторінкою і рушієм: читання рядка таблиці, навчання з виправлень. Стану не тримає: шаблони приносить сторінка."""
import json, re
from pathlib import Path
from silnik import daty, szablony as S
from silnik.pipeline import klasyfikuj, tekst_pdf, ustawienia, wczytaj_typy, wyciagnij

UST, TYPY = ustawienia(), wczytaj_typy()
KW = re.compile(UST["wzorce"]["KWOTA"])
POLA = ["number", "issue_date", "due_date", "seller_name", "seller_vat", "buyer_name", "buyer_vat", "iban",
        "currency", "total_net", "total_tax", "total_gross"]
POWODY = {"brak": "Not found", "dwa odczyty": "Two readings disagree", "sumy się nie zgadzają": "Net + tax does not equal the total",
          "niepewne": "Not sure"}


def otworz(sciezka: str) -> dict:
    try:
        tekst = tekst_pdf(Path(sciezka), UST, ocr=False)
    except Exception as e:
        return {"error": "Password-protected PDF" if "assword" in str(e) else "Cannot open this PDF"}
    return {"text": tekst} if len(tekst.strip()) >= 20 else {"error": "Scanned PDF: no text inside, cannot be read yet"}


def czytaj(tekst: str, szablony: list[dict]) -> dict:
    typ = klasyfikuj(tekst, TYPY, UST)
    ogolne, pewnosc = wyciagnij(tekst, typ) if typ else {}, {}
    # найновіший шаблон першим: при рівній оцінці перемагає останнє виправлення
    sz, _ = S.rozpoznaj(tekst, szablony[::-1], UST, KW)
    ze_szablonu = S.czytaj(tekst, sz, UST, KW, pewnosc) if sz else {}
    w = S.polacz(ze_szablonu, ogolne, pewnosc)
    zolte = S.do_sprawdzenia(w, ze_szablonu, ogolne, pewnosc, POLA)
    for p in (sz or {}).get("puste", []):  # людина підтвердила, що цього поля на бланку немає
        if w.get(p) is None:
            zolte.pop(p, None)
    return {"values": {p: w.get(p) for p in POLA}, "check": {p: POWODY[z] for p, z in zolte.items()}, "known": sz is not None, "invoice": bool(typ)}


def wartosc(pole: str, s: str):
    """Те, що ввела людина → значення рушія."""
    s = s.strip()
    if not s:
        return None
    if pole.startswith("total_"):
        x = S._dowolna(s)
        return s if x is None else x
    return daty.normalizuj(s, UST) if pole.endswith("_date") else s


def naucz(tekst: str, pewne: dict) -> dict:
    """pewne — лише перевірене: виправлене, підтверджене або без жовтої позначки. Чого в документі немає, того не вчимо."""
    t = S.naucz(tekst, pewne, UST, KW)
    zwarty, nie = S._z(tekst), []
    for p in list(t["pola"]):
        k = t["pola"][p]["kotwice"]
        if not k or p != "currency" and all(x["typ"] == "stala" for x in k) and S._z(k[0]["wartosc"]) not in zwarty:
            nie.append(p)
            del t["pola"][p]
    t["puste"] = [p for p, v in pewne.items() if v is None]
    return {"template": t, "not_learned": nie}


def js(funkcja: str, *arg: str) -> str:
    return json.dumps(globals()[funkcja](*map(json.loads, arg)), ensure_ascii=False)
