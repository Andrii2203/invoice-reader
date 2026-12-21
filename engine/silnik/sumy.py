"""Нетто, податок, брутто: підпис + перевірка нетто + податок (− знижка) = брутто. Підписи: YAML типу, ключ `sumy`.
Сильніший підпис стоїть у списку раніше. Без збігу суми береться найкращий підпис кожного поля окремо."""
import re

from .pola import _liczba, fraza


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
    """→ суми, чи зійшлися, місце брутто в тексті (за ним визначається валюта)."""
    kwoty = [(m.start(), round(abs(_liczba(ust, m[0])), 2)) for m in kwota.finditer(tekst)]
    if not kwoty:
        return {}, False, None
    pomin = re.compile("(?i)" + "|".join(map(fraza, spec["pomin"])))
    n, t, g, z = (_kandydaci(tekst, kwoty, spec[k], spec["okno"], pomin) for k in ("netto", "podatek", "brutto", "znizka"))
    wszystkie = {v for _, v in kwoty}
    maks_kwota = max(wszystkie)
    dl, maks = max(1, len(tekst)), spec["najwyzsza_stawka"]
    po_n, po_t = {}, {}
    for zb, kand in ((po_n, n), (po_t, t)):
        for p, (o, v, _) in kand.items():
            zb[v] = max(zb.get(v, 0), o + p / dl)
    # кілька ставок: рядки податку додаються («VAT (20%) …», «VAT (10%) …»)
    stawki = list(dict.fromkeys(v for p, (o, v, s) in sorted(t.items()) if re.search(r"\d ?%", tekst[s:p]) and "\n" not in tekst[s:p].strip()
                                and v <= maks * max(x for _, x in kwoty)))
    if 2 <= len(stawki) <= 4:
        po_t.setdefault(round(sum(stawki), 2), 2)
    procenty = [float(x.replace(",", ".")) / 100 for x in re.findall(r"(?<![\d.,])(\d{1,2}(?:[.,]\d{1,2})?) ?%", tekst)]
    z_podatkiem = re.search(spec["netto_z_podatkiem"], tekst)
    znizki = [0] + sorted({v for _, v, _ in z.values() if v})
    najl, trojka = 0, None
    for p, (og, vg, _) in g.items():
        for vn in wszystkie if vg > 0 else ():
            for d in znizki:
                vt = round(vg + d - vn, 2)
                if not 0 < vt <= maks * vn + 0.02:
                    continue
                vt = next((x for x in (vt, round(vt + .01, 2), round(vt - .01, 2)) if x in wszystkie or x in po_t), None)
                if vt is None or not (vn in po_n or vt in po_t) or (d and not (vn in po_n and vt in po_t)):
                    continue
                # підписане лише одне з двох: пару має підтвердити ставка, надрукована в документі
                if z_podatkiem and vt not in po_t:
                    continue
                if not (vn in po_n and vt in po_t) and not any(abs(vn * r - vt) < 0.03 for r in procenty):
                    continue
                ocena = og + p / dl + po_n.get(vn, 0) + po_t.get(vt, 0) - (1 if d else 0)
                if ocena > najl:
                    najl, trojka = ocena, (vn, vt, vg, p)
    if trojka:
        return dict(zip(("netto", "podatek", "brutto"), trojka)), True, trojka[3]
    # підписи відірвані від чисел (заголовок таблиці): три суми поспіль, де нетто + ПДВ = брутто і ПДВ = нетто × надрукована ставка
    for (_, vn), (_, vt), (p, vg) in zip(kwoty[-3::-1], kwoty[-2::-1], kwoty[::-1]):
        if vt > 0 and vg == maks_kwota and abs(vn + vt - vg) < 0.015 and any(r and abs(vn * r - vt) < 0.015 for r in procenty):
            return {"netto": vn, "podatek": vt, "brutto": vg}, True, p
    najp = lambda k: max(k, key=lambda p: k[p][0] + p / dl) if k else None
    pn, pt, pg = map(najp, (n, t, g))
    w = {"netto": n[pn][1] if n else None, "podatek": t[pt][1] if t else None, "brutto": g[pg][1] if g else None}
    # брутто й податок є, нетто не надруковане: ставка з документа мусить підтвердити пару
    for p, (_, vg, _) in sorted(g.items(), key=lambda x: -x[1][0]):
        for _, vt, _ in t.values():
            if 0 < vt < vg and w["netto"] in (None, vg) and any(r and abs(vg - vg / (1 + r) - vt) < 0.02 for r in procenty):
                return {"netto": round(vg - vt, 2), "podatek": vt, "brutto": vg}, True, p
    # касовий чек: рядки ставок у сумі дають надрукований загальний податок
    if g and 2 <= len(stawki) <= 4 and w["netto"] in (None, w["brutto"]) and any(abs(v - sum(stawki)) < 0.005 for _, v, _ in t.values()):
        vt = round(sum(stawki), 2)
        return {"netto": round(w["brutto"] - vt, 2), "podatek": vt, "brutto": w["brutto"]}, True, pg
    # «ціни містять 20% ПДВ», податок не надруковано: рахується з підсумку
    m = re.search(spec["w_cenie"], tekst)
    r = float(next(filter(None, m.groups())).replace(",", ".")) / 100 if m else 0
    if not r and z_podatkiem and len(set(procenty)) == 1:
        r = procenty[0]
    if r and n:
        netto = round(n[pn][1] / (1 + r), 2)
        return {"netto": netto, "podatek": round(n[pn][1] - netto, 2), "brutto": w["brutto"] or n[pn][1]}, False, pg
    if z_podatkiem and w["podatek"] is None:  # ставка не надрукована: не вигадуємо
        return {"netto": None, "podatek": None, "brutto": w["brutto"]}, False, pg
    if 2 <= len(stawki) <= 4:
        w["podatek"] = round(sum(stawki), 2)
    if g and w["brutto"] in {v for _, v, _ in n.values()} and (not any(v > 0 for _, v, _ in t.values()) or procenty and not any(procenty)):
        return {"netto": w["brutto"], "podatek": 0.0, "brutto": w["brutto"]}, True, pg
    if g and not t and not z:  # податку в документі немає взагалі
        return {"netto": w["brutto"], "podatek": 0.0, "brutto": w["brutto"]}, False, pg
    # краще порожньо, ніж неможливе: податок не буває більшим за найвищу ставку
    if w["podatek"] and max(w["brutto"] or 0, w["netto"] or 0) * maks < w["podatek"]:
        w["podatek"] = None
    return w, False, pg
