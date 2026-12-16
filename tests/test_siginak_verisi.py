"""Yozgat IRAP 2021 toplanma alani ve dugum yerlesimi veri kontrolleri."""
import json
from pathlib import Path

import pytest

KOK = Path(__file__).resolve().parent.parent
SIGINAKLAR = KOK / "data" / "siginaklar.geojson"
DUGUMLER = KOK / "data" / "dugumler.geojson"


def oku(yol):
    return json.loads(yol.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def siginaklar():
    return oku(SIGINAKLAR)


@pytest.fixture(scope="module")
def dugumler():
    return oku(DUGUMLER)


def test_siginaklarda_29_alan_var(siginaklar):
    assert len(siginaklar["features"]) == 29


def test_siginak_koordinatlari_yozgat_penceresinde(siginaklar):
    for f in siginaklar["features"]:
        lon, lat = f["geometry"]["coordinates"]
        assert 34.7 <= lon <= 34.9, (f["properties"]["ad"], lon)
        assert 39.7 <= lat <= 39.9, (f["properties"]["ad"], lat)


@pytest.mark.parametrize("f", json.loads(SIGINAKLAR.read_text(encoding="utf-8"))["features"],
                         ids=lambda f: f["properties"]["ad"])
def test_siginak_kapasitesi_alan_bolu_bir_bucuk(f):
    # IRAP tablosundaki alan m2; kapasite = int(alan_m2 / 1.5), yuvarlama degil kirpma.
    p = f["properties"]
    assert p["kapasite"] == int(p["alan_m2"] / 1.5)
    assert p["kaynak"] == "AFAD"
    assert p["adres"]


def test_dugumlerde_29_lora_siginak_dugumu_var(dugumler):
    siginak_dugumleri = [f for f in dugumler["features"]
                         if f["properties"].get("rol") == "siginak"]
    assert len(siginak_dugumleri) == 29
    assert all(f["properties"].get("lora") is True for f in siginak_dugumleri)


def test_merkez_dugumu_de_lora_gecit(dugumler):
    merkez = [f for f in dugumler["features"] if f["properties"].get("rol") == "merkez"]
    assert len(merkez) == 1
    assert merkez[0]["properties"].get("lora") is True
