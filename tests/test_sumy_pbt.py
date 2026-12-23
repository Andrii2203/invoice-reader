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


# ——— правила 7–16 дописано 23.12 після мутантів: перші дев'ять описували лише звичайну фактуру (спіймано 43 % поломок) ———
DWIE = st.lists(STAWKA, min_size=2, max_size=4, unique=True)


def k_(netto, podatek_, brutto):
    return {"netto": netto / 100, "podatek": podatek_ / 100, "brutto": brutto / 100}


@given(DWIE, st.lists(NETTO, min_size=4, max_size=4))
@example([5, 10], [100, 100, 100, 100])  # знайшов PBT 23.12: чек «сходився» з податком лише однієї ставки
@example([5, 22], [100, 100, 100, 100])  # «Total VAT» прочитано як загальну суму
@example([5, 7], [1155, 823, 100, 100])  # однаковий податок за двома ставками рахувався раз
def test_7_kilka_stawek_podatek_sie_dodaje(stawki, netta):
    netta = netta[:len(stawki)]
    vaty = [podatek(n, s) for n, s in zip(netta, stawki)]
    n, t = sum(netta), sum(vaty)
    linie = [f"VAT {s}% {zapis(v)}" for s, v in zip(stawki, vaty)]
    assert czytaj("\n".join([f"Net amount {zapis(n)}", *linie, f"Total {zapis(n + t)}"])) == (k_(n, t, n + t), True)
    # касовий чек: нетто не надруковане, є рядки ставок і загальний податок
    if t > 0:
        assert czytaj("\n".join([*linie, f"Total VAT {zapis(t)}", f"Total {zapis(n + t)}"])) == (k_(n, t, n + t), True)


@given(NETTO, STAWKA, st.integers(1, 10_000_000), st.sampled_from([1, -1]))
def test_8_bez_netta_liczy_sie_je_z_brutta(netto, stawka, blad, znak):
    t = podatek(netto, stawka)
    assert czytaj(f"VAT {stawka}% {zapis(t)}\nTotal {zapis(netto + t)}") == (k_(netto, t, netto + t), True)
    if t + znak * blad > 0:  # податок не відповідає надрукованій ставці
        assert czytaj(f"VAT {stawka}% {zapis(t + znak * blad)}\nTotal {zapis(netto + t)}")[1] is False


@given(NETTO)
def test_9_zero_podatku(netto):
    zero = k_(netto, 0, netto)
    assert czytaj(f"Net amount {zapis(netto)}\nVAT 0% 0.00\nTotal {zapis(netto)}") == (zero, True)
    assert czytaj(f"Net amount {zapis(netto)}\nTotal {zapis(netto)}") == (zero, True)
    # про податок документ мовчить → порожньо, а не 0: art. 106e ust. 5 pkt 3 дозволяє не показувати податок у фактурі до 450 zł, хоча в ціні він є
    assert czytaj(f"Total {zapis(netto)}") == ({"netto": None, "podatek": None, "brutto": netto / 100}, False)


@given(NETTO, STAWKA)
def test_10_cena_z_podatkiem_w_srodku_idzie_do_czlowieka(netto, stawka):
    t = podatek(netto, stawka)
    for tekst in (f"Subtotal {zapis(netto + t)}\nPrices incl. {stawka}% VAT\nTotal {zapis(netto + t)}",
                  f"Subtotal incl. tax {zapis(netto + t)}\nVAT rate {stawka}%\nTotal {zapis(netto + t)}"):
        assert czytaj(tekst) == (k_(netto, t, netto + t), False)  # податок пораховано, а не прочитано
    k, zgodne = czytaj(f"Subtotal incl. tax {zapis(netto + t)}\nTotal {zapis(netto + t)}")  # ставки немає: не вигадуємо
    assert (k["netto"], k["podatek"], zgodne) == (None, None, False)


@given(NETTO, STAWKA, st.integers(1, 10_000_000), st.sampled_from([1, -1]))
def test_11_podpisy_w_naglowku_tabeli(netto, stawka, blad, znak):
    t = podatek(netto, stawka)
    naglowek = f"Net VAT {stawka}% Total\n"
    assert czytaj(naglowek + " ".join(map(zapis, (netto, t, netto + t)))) == (k_(netto, t, netto + t), True)
    if t + znak * blad > 0:
        assert czytaj(naglowek + " ".join(map(zapis, (netto, t + znak * blad, netto + t))))[1] is False


@given(NETTO, STAWKA, st.sampled_from([1, -1]))
def test_12_przy_bledzie_o_cent_pokazuje_to_co_wydrukowano(netto, stawka, cent):
    t = podatek(netto, stawka)
    assert czytaj(faktura(netto, stawka, brutto=netto + t + cent)[0]) == (k_(netto, t, netto + t + cent), False)


@given(NETTO, st.integers(31, 90))
def test_13_niemozliwy_podatek_nie_przechodzi(netto, procent):
    t = podatek(netto, procent)
    k, zgodne = czytaj(f"Net amount {zapis(netto)}\nVAT {zapis(t)}\nTotal {zapis(netto + t)}")
    assert not zgodne


JEZYKI = [("Total excl. VAT", "VAT", "Total incl. VAT"), ("Subtotal", "Sales tax", "Amount due"), ("Zwischensumme", "MwSt", "Gesamtbetrag"),
          ("Nettobetrag", "Umsatzsteuer", "Rechnungsbetrag"), ("Total HT", "TVA", "Total TTC"), ("Subtotaal", "BTW", "Totaal"),
          ("Razem netto", "Kwota VAT", "Do zapłaty")]


@given(NETTO, STAWKA, st.sampled_from(JEZYKI), st.sampled_from([" ", ": ", ":\n", "    "]))
def test_14_jezyk_i_odstep_nie_zmieniaja_wyniku(netto, stawka, podpisy, odstep):
    t = podatek(netto, stawka)
    linie = (f"{p}{odstep}{zapis(v)}" for p, v in zip(podpisy, (netto, t, netto + t)))
    assert czytaj("\n".join(linie)) == (k_(netto, t, netto + t), True)


@given(st.lists(st.integers(100, 9_999_999), min_size=1, max_size=8), STAWKA)
def test_15_pozycje_nad_suma_nie_mieszaja(pozycje, stawka):
    n = sum(pozycje)
    linie = [f"Item {'ABCDEFGH'[i]} {zapis(p)}" for i, p in enumerate(pozycje)]
    assert czytaj("\n".join(linie) + "\n\n" + faktura(n, stawka)[0]) == (faktura(n, stawka)[1], True)


@given(st.integers(0, 10**12), STAWKA)
def test_16_zaokraglenie_podatku_jak_w_decimal(kwota, stawka):
    assert sumy._od_netto(kwota, stawka * 100) == podatek(kwota, stawka)  # половина цента — вгору
    assert sumy._netto_z_brutto(kwota + podatek(kwota, stawka), stawka * 100) == kwota  # туди й назад — той самий цент


# ——— правила просто із закону: ustawa o VAT, art. 106e (ELI DU/2004/535, tekst ujednolicony, stan na 21.12.2026) ———
# ust. 1 pkt 13–15 (нетто, податок за ставками, разом) → 0, 7; ust. 9 (нетто = брутто − податок) → 8, 10; ust. 11 (0,5 гроша вгору) → 16
@given(st.integers(1, 999_999_999), st.sampled_from([5, 8, 23]))
def test_17_ust_7_podatek_od_brutto(brutto, stawka):  # KP = WB × SP / (100 + SP)
    kp = int((Decimal(brutto) * stawka / (100 + stawka)).quantize(Decimal(1), ROUND_HALF_UP))
    assert brutto - sumy._netto_z_brutto(brutto, stawka * 100) == kp


@given(st.lists(NETTO, min_size=2, max_size=20), st.sampled_from([5, 8, 23]))
def test_18_ust_10_podatek_zlozony_z_pozycji(pozycje, stawka):
    n, t = sum(pozycje), sum(podatek(p, stawka) for p in pozycje)  # може відрізнятись від ставка × нетто, і це законно
    assert czytaj(f"Razem netto {zapis(n)}\nKwota VAT {stawka}% {zapis(t)}\nDo zapłaty {zapis(n + t)}") == (k_(n, t, n + t), True)
