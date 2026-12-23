"""Нетто, податок, брутто: підпис + перевірка нетто + податок (− знижка) = брутто. Підписи: YAML типу, ключ `sumy`.
Сильніший підпис стоїть у списку раніше. Без збігу суми береться найкращий підпис кожного поля окремо.
Гроші — цілі центи, ставка — соті частки відсотка (23 % = 2300): жодних дробових чисел і допусків. «Зійшлося» = до цента.
Різниця в 1 цент лише допомагає впізнати, де які суми; така фактура повертається як «не зійшлася»."""
import re
from decimal import Decimal

from .pola import _cyfry, fraza, minus


def _procent(s: str) -> int:
    return int(Decimal(s.replace(",", ".")) * 100)


def _od_netto(netto: int, stawka: int) -> int:
    """Податок від нетто, половина цента — вгору."""
    return (2 * netto * stawka + 10_000) // 20_000


def _netto_z_brutto(brutto: int, stawka: int) -> int:
    return (20_000 * brutto + 10_000 + stawka) // (2 * (10_000 + stawka))


def _kandydaci(tekst, kwoty, etykiety, okno, pomin):
    wynik = {}
    for nr, e in enumerate(etykiety):
        # (?!\w) після дужки чи крапки не потрібен, але й не шкодить
        for m in re.finditer(rf"(?i)(?<![\w-]){fraza(e)}(?!\w)", tekst):
            # «incl. VAT: 120» — це підпис суми з податком, а не самого податку
            if pomin.match(tekst, m.start()) or re.search(r"(?i)\b(?:in|ex)[ck]l\w*\.? ?$", tekst[max(0, m.start() - 12):m.start()]):
                continue
            for p, v in kwoty:
                if p >= m.end():
                    if p - m.end() <= okno and tekst.count("\n", m.end(), p) <= 2:
                        ocena = 3 - 2 * nr / len(etykiety) - (p - m.end()) / okno
                        if p not in wynik or wynik[p][0] < ocena:
                            wynik[p] = (ocena, v, m.start())
                    break
    return wynik


def znajdz(tekst: str, spec: dict, ust: dict, kwota: re.Pattern) -> tuple[dict, bool, int | None]:
    """→ суми, чи зійшлися до цента, місце брутто в тексті (за ним визначається валюта)."""
    kwoty = [(m.start(), int(_cyfry(ust, m[0]))) for m in kwota.finditer(tekst)]  # {KWOTA} завжди має 2 цифри центів
    znaki = {m.start(): minus(tekst, *m.span()) for m in kwota.finditer(tekst)}
    w, zgodne, miejsce = _znajdz(tekst, spec, kwoty)
    w, jeden_znak = _ze_znakiem(w, miejsce, kwoty, znaki)
    return {k: v if v is None else v / 100 for k, v in w.items()}, zgodne and jeden_znak, miejsce


def _ze_znakiem(w: dict, miejsce: int | None, kwoty: list, znaki: dict) -> tuple[dict, bool]:
    """Мінус кредит-ноти → суми зі знаком і чи знак в усіх однаковий. Знак документа задає брутто; суми, чий власний
    знак не видно (пораховані чи надруковані і так, і так), беруть його. Незрозумілий знак — не «зійшлося»."""
    def znak(v):
        z = {znaki[p] for p, x in kwoty if x == v}
        return z.pop() if len(z) == 1 else None
    role = {k: znak(v) for k, v in w.items() if v and k in ("netto", "podatek")}
    glowny = znaki[miejsce] if miejsce is not None else znak(w.get("brutto"))
    if glowny is None:
        glowny = next((z for z in role.values() if z is not None), None)
    role = {k: bool(glowny) if role.get(k) is None else role[k] for k in w}
    return {k: -v if v and role[k] else v for k, v in w.items()}, glowny is not None and len({role[k] for k, v in w.items() if v}) <= 1


def _znajdz(tekst, spec, kwoty):
    if not kwoty:
        return {}, False, None
    pomin = re.compile("(?i)" + "|".join(map(fraza, spec["pomin"])))
    n, t, g, z = (_kandydaci(tekst, kwoty, spec[k], spec["okno"], pomin) for k in ("netto", "podatek", "brutto", "znizka"))
    wszystkie = sorted({v for _, v in kwoty})
    maks_kwota = wszystkie[-1]
    dl, maks = max(1, len(tekst)), _procent(str(spec["najwyzsza_stawka"] * 100))
    po_n, po_t = {}, {}
    for zb, kand in ((po_n, n), (po_t, t)):
        for p, (o, v, _) in kand.items():
            zb[v] = max(zb.get(v, 0), o + p / dl)
    # кілька ставок: рядки податку додаються («VAT (20%) …», «VAT (10%) …»)
    # однаковий податок за різними ставками — два рядки, а не повтор: ключ — ставка разом із сумою
    wiersze = {}
    for p, (_, v, s) in sorted(t.items()):
        r = re.search(r"(\d+(?:[.,]\d+)?) ?%", tekst[s:p])
        if r and "\n" not in tekst[s:p].strip() and v <= _od_netto(maks_kwota, maks):
            wiersze[r[1], v] = v
    stawki = list(wiersze.values())
    if 2 <= len(stawki) <= 4:
        po_t.setdefault(sum(stawki), 2)
    procenty = [_procent(x) for x in re.findall(r"(?<![\d.,])(\d{1,2}(?:[.,]\d{1,2})?) ?%", tekst)]
    z_podatkiem = re.search(spec["netto_z_podatkiem"], tekst)
    znizki = [0] + sorted({v for _, v, _ in z.values() if v})
    najl, trojka = (False, 0), None
    for p, (og, vg, _) in g.items():
        for vn in wszystkie if vg > 0 else ():
            for d in znizki:
                rowno = vg + d - vn
                if not 0 < rowno <= _od_netto(vn, maks) + 1:
                    continue
                vt = next((x for x in (rowno, rowno + 1, rowno - 1) if x in wszystkie or x in po_t), None)
                if vt is None or vt > _od_netto(vn, maks) or (vn in po_t and vn not in po_n) or not (vn in po_n or vt in po_t) or (d and not (vn in po_n and vt in po_t)):
                    continue
                # підписане лише одне з двох: пару має підтвердити ставка, надрукована в документі
                if z_podatkiem and vt not in po_t:
                    continue
                if not (vn in po_n and vt in po_t) and not any(_od_netto(vn, r) == vt for r in procenty):
                    continue
                ocena = (vt == rowno, og + p / dl + po_n.get(vn, 0) + po_t.get(vt, 0) - (1 if d else 0))
                if ocena > najl:
                    najl, trojka = ocena, (vn, vt, vg, p, d)
    if trojka:
        vn, vt, vg, p, d = trojka
        return {"netto": vn, "podatek": vt, "brutto": vg} | ({"znizka": d} if d else {}), najl[0], p
    # підписи відірвані від чисел (заголовок таблиці): три суми поспіль, де нетто + ПДВ = брутто і ПДВ = нетто × надрукована ставка
    for (_, vn), (_, vt), (p, vg) in zip(kwoty[-3::-1], kwoty[-2::-1], kwoty[::-1]):
        if vt > 0 and vg == maks_kwota and vn + vt == vg and any(r and _od_netto(vn, r) == vt for r in procenty):
            return {"netto": vn, "podatek": vt, "brutto": vg}, True, p
    najp = lambda k: max(k, key=lambda p: k[p][0] + p / dl) if k else None
    pn, pt, pg = map(najp, (n, t, g))
    w = {"netto": n[pn][1] if n else None, "podatek": t[pt][1] if t else None, "brutto": g[pg][1] if g else None}
    # касовий чек: рядки ставок у сумі дають надрукований загальний податок
    if g and 2 <= len(stawki) <= 4 and w["netto"] in (None, w["brutto"]) and any(v == sum(stawki) for _, v, _ in t.values()):
        vt = sum(stawki)
        return {"netto": w["brutto"] - vt, "podatek": vt, "brutto": w["brutto"]}, True, pg
    # брутто й податок є, нетто не надруковане: ставка з документа мусить підтвердити пару; кілька ставок — це не один податок, вирішує людина
    for p, (_, vg, _) in sorted(g.items(), key=lambda x: -x[1][0]):
        for _, vt, _ in t.values():
            if 0 < vt < vg and w["netto"] in (None, vg) and any(r and vg - _netto_z_brutto(vg, r) == vt for r in procenty):
                return {"netto": vg - vt, "podatek": vt, "brutto": vg}, w["netto"] is None and len(stawki) < 2, p  # надруковане «нетто» = брутто: документ собі суперечить
    # «ціни містять 20% ПДВ», податок не надруковано: рахується з підсумку
    m = re.search(spec["w_cenie"], tekst)
    r = _procent(next(filter(None, m.groups()))) if m else 0
    if not r and z_podatkiem and len(set(procenty)) == 1:
        r = procenty[0]
    if r and n:
        netto = _netto_z_brutto(n[pn][1], r)
        return {"netto": netto, "podatek": n[pn][1] - netto, "brutto": w["brutto"] or n[pn][1]}, False, pg
    if z_podatkiem and w["podatek"] is None:  # ставка не надрукована: не вигадуємо
        return {"netto": None, "podatek": None, "brutto": w["brutto"]}, False, pg
    if 2 <= len(stawki) <= 4:
        w["podatek"] = sum(stawki)
    if g and w["brutto"] in {v for _, v, _ in n.values()} and (not any(v > 0 for _, v, _ in t.values()) or procenty and not any(procenty)):
        return {"netto": w["brutto"], "podatek": 0, "brutto": w["brutto"]}, True, pg
    if g and not t and not z:  # про податок у документі ні слова: порожньо, а не 0 (у фактурі до 450 zł він може бути в ціні)
        return {"netto": None, "podatek": None, "brutto": w["brutto"]}, False, pg
    # краще порожньо, ніж неможливе: податок не буває більшим за найвищу ставку
    if w["podatek"] and _od_netto(max(w["brutto"] or 0, w["netto"] or 0), maks) < w["podatek"]:
        w["podatek"] = None
    return w, False, pg
