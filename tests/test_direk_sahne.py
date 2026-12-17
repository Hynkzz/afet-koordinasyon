"""direk sahne modu testleri: sunucuya baglanti gerektirmez."""
import numpy as np
import pytest

from direk.geometri import Direk
from direk.tespit import Kurulum, kur
from direk.__main__ import islenmeli


def _bina_geojson():
    """Test icin kucuk bir bina GeoJSON'u."""
    return {
        "type": "FeatureCollection",
        "features": [{
            "type": "Feature",
            "properties": {"id": "test1", "yukseklik_m": 10.0},
            "geometry": {"type": "Polygon", "coordinates": [[
                [34.8075, 39.8216], [34.8085, 39.8216],
                [34.8085, 39.8226], [34.8075, 39.8226],
                [34.8075, 39.8216]
            ]]}}
        ]}


def test_kur_referans_kullanilir():
    """Explicit referans verildiginde Kurulum.referans aynen o olmali."""
    direk = Direk(lat=39.8216, lon=34.8075, yukseklik_m=25.0, genislik=2048, yukseklik=512)
    referans = np.ones((512, 2048, 3), dtype=np.uint8) * 123
    k = kur(direk, _bina_geojson(), referans=referans)
    assert isinstance(k, Kurulum)
    np.testing.assert_array_equal(k.referans, referans)


def test_kur_referans_yanlis_boyut_hata():
    """Referans boyutu etiket haritasi ile uyusmuyorsa ValueError."""
    direk = Direk(lat=39.8216, lon=34.8075, yukseklik_m=25.0, genislik=2048, yukseklik=512)
    # Yanlis yukseklik
    referans = np.ones((256, 2048, 3), dtype=np.uint8)
    with pytest.raises(ValueError, match="referans boyutu etiket haritasi ile uyusmuyor"):
        kur(direk, _bina_geojson(), referans=referans)
    # Yanlis genislik
    referans = np.ones((512, 1024, 3), dtype=np.uint8)
    with pytest.raises(ValueError, match="referans boyutu etiket haritasi ile uyusmuyor"):
        kur(direk, _bina_geojson(), referans=referans)
    # Yanlis kanal sayisi
    referans = np.ones((512, 2048, 4), dtype=np.uint8)
    with pytest.raises(ValueError, match="referans boyutu etiket haritasi ile uyusmuyor"):
        kur(direk, _bina_geojson(), referans=referans)


def test_islenmeli_yeni_kare_islenir():
    """Yeni kare numarasi gelirse islenmeli True donmeli."""
    assert islenmeli(1, None, False) is True
    assert islenmeli(2, 1, False) is True
    assert islenmeli(5, 3, False) is True


def test_islenmeli_ayni_kare_atlanır():
    """Ayni kare numarasi tekrar gelirse islenmeli False donmeli."""
    assert islenmeli(1, 1, False) is False
    assert islenmeli(5, 5, False) is False


def test_islenmeli_sarsinti_atlanır():
    """Sarsinti varken islenmeli False donmeli (kare numarasindan bagimsiz)."""
    assert islenmeli(1, None, True) is False
    assert islenmeli(2, 1, True) is False
    assert islenmeli(100, 99, True) is False


def test_islenmeli_sarsinti_bittikten_sonra_yeni_kare_islenir():
    """Sarsinti bittiyse ve yeni kare gelirse islenmeli True donmeli."""
    assert islenmeli(2, 1, False) is True