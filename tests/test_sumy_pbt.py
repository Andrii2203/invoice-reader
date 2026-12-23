"""PBT: правила, що мають бути правдою для БУДЬ-ЯКОЇ фактури. Hypothesis сам вигадує фактури й шукає ту, що ламає правило.
Property-based tests: rules that must hold for ANY invoice. Run: python -m pytest <this folder> -q (PRZYKLADY=20000 for more examples)"""
import os
import sys
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

from hypothesis import example, given, settings, strategies as st

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT if (ROOT / "silnik").exists() else ROOT / "engine"))  # удома silnik/, у публічному репозиторії engine/silnik/
from silnik import pipeline, sumy, szablony  # noqa: E402

TYP = next(t for t in pipeline.wczytaj_typy() if t["typ"] == "faktura")
settings.register_profile("faktury", max_examples=int(os.environ.get("PRZYKLADY", 500)), deadline=None, derandomize=True, database=None)  # те саме зерно щоразу: той самий прогін, той самий результат
settings.load_profile("faktury")


def czytaj(tekst):
    kwoty, zgodne, _ = sumy.znajdz(tekst, TYP["sumy"], TYP["_ust"], TYP["_kwota"])
    return kwoty, zgodne


def zapis(grosze, tys="", dzies="."):
    return ("-" if grosze < 0 else "") + f"{abs(grosze) // 100:,}".replace(",", tys) + dzies + f"{abs(grosze) % 100:02d}"


def podatek(netto, stawka):  # усе в центах, цілими числами
    return int((Decimal(netto) * stawka / 100).quantize(Decimal(1), ROUND_HALF_UP))


def faktura(netto, stawka, znizka=0, brutto=None, z=zapis, kolejnosc=(0, 1, 2, 3)):
    vat = podatek(netto - znizka, stawka)
    brutto = netto - znizka + vat if brutto is None else brutto
    linie = [f"Net amount {z(netto)}", f"Discount {z(znizka)}" if znizka else "", f"VAT {stawka}% {z(vat)}", f"Total {z(brutto)}"]
    return "\n".join(linie[i] for i in kolejnosc if linie[i]), {"netto": netto / 100, "podatek": vat / 100, "brutto": brutto / 100}


NETTO = st.integers(100, 999_999_999)  # від 1,00 до 9 999 999,99
STAWKA = st.sampled_from([5, 7, 8, 10, 19, 20, 21, 22, 23, 25])


@given(NETTO, STAWKA)
def test_0_zwykla_faktura_jest_czytana(netto, stawka):
    tekst, prawda = faktura(netto, stawka)
    assert czytaj(tekst) == (prawda, True)


@given(NETTO, STAWKA, st.integers(0, 50), st.sampled_from([1, -1]))
def test_1_zgodne_znaczy_ze_pokazane_liczby_sie_sumuja(netto, stawka, znizka_proc, znak):
    tekst, _ = faktura(netto, stawka, znizka=netto * znizka_proc // 100, z=lambda g: zapis(znak * g))
    k, zgodne = czytaj(tekst)
    if znizka_proc:
        assert zgodne and k.get("znizka", 0) == znak * (netto * znizka_proc // 100) / 100
    if zgodne:
        n, d, t, g = (round(k.get(x, 0) * 100) for x in ("netto", "znizka", "podatek", "brutto"))
        assert n - d + t == g  # до цента, без допуску


@given(NETTO, STAWKA, st.integers(1, 10_000_000), st.sampled_from([1, -1]))
@example(176, 10, 18, -1)  # знайшов PBT 23.12: «Total» = «Net», податок не додано
@example(104, 5, 5, -1)
def test_2_blad_w_dokumencie_nie_przechodzi(netto, stawka, blad, znak):
    brutto = netto + podatek(netto, stawka) + znak * blad
    if brutto > 0:
        assert czytaj(faktura(netto, stawka, brutto=brutto)[0])[1] is False


@given(NETTO, STAWKA, st.sampled_from([("", ","), (" ", ","), ("\u00a0", ","), ("\u202f", ","), (".", ","), (",", "."), ("'", ".")]))
def test_3_zapis_liczby_nie_zmienia_wyniku(netto, stawka, zn):
    assert czytaj(faktura(netto, stawka, z=lambda g: zapis(g, *zn))[0]) == czytaj(faktura(netto, stawka)[0])


@given(NETTO, STAWKA, st.permutations([0, 1, 2, 3]))
def test_4_kolejnosc_linii_nie_zmienia_wyniku(netto, stawka, kolejnosc):
    assert czytaj(faktura(netto, stawka, kolejnosc=kolejnosc)[0]) == czytaj(faktura(netto, stawka)[0])


MINUS = [lambda s: f"-{s}", lambda s: f"EUR -{s}", lambda s: f"-€{s}", lambda s: f"\u2212{s}", lambda s: f"({s})", lambda s: f"{s}-", lambda s: f"$-{s}"]


@given(NETTO, STAWKA, st.sampled_from(MINUS))
def test_5_korekta_zachowuje_minus(netto, stawka, m):
    tekst, p = faktura(netto, stawka, z=lambda g: m(zapis(g)))
    assert czytaj("Credit note\n" + tekst) == ({k: -v for k, v in p.items()}, True)


@given(NETTO, STAWKA, st.sampled_from([lambda s: f"- {s}", lambda s: f"– EUR {s}"]))
def test_5b_niejasna_kreska_idzie_do_czlowieka(netto, stawka, m):
    k, zgodne = czytaj(faktura(netto, stawka, z=lambda g: m(zapis(g)))[0])
    assert not zgodne and k["brutto"] > 0


@given(NETTO, STAWKA, st.integers(0, 2))
def test_5c_sprzeczne_znaki_nie_przechodza(netto, stawka, ktory):
    nr = iter(range(3))
    assert czytaj(faktura(netto, stawka, z=lambda g: zapis(-g if next(nr) == ktory else g))[0])[1] is False


@given(st.integers(-999_999_999, 999_999_999))
def test_6_kwota_wpisana_przez_czlowieka_zachowuje_znak(grosze):
    assert szablony._dowolna(zapis(grosze)) == grosze / 100
