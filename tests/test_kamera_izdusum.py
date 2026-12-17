"""kamera.izdusum.yer_noktasi testleri."""
import math

from kamera.izdusum import yer_noktasi


def _mesafe_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Iki nokta arasi yaklasik mesafe (metre, equirectangular)."""
    R = 6_371_000
    d_lat = math.radians(lat2 - lat1)
    d_lon = math.radians(lon2 - lon1)
    lat_ort = math.radians((lat1 + lat2) / 2)
    x = d_lon * R * math.cos(lat_ort)
    y = d_lat * R
    return math.hypot(x, y)


def test_dik_asagi_merkez():
    """Egim -90 (dik asagi), goruntu merkezi -> dronun konumu (0.5 m tolerans)."""
    poz = {
        "lat": 41.0082,
        "lon": 28.9784,
        "yukseklik_m": 50.0,
        "yon_derece": 0.0,
        "egim_derece": -90.0,
        "fov_derece": 60.0,
        "genislik": 1920,
        "yukseklik": 1080,
    }
    lat, lon = yer_noktasi(poz, 0.5, 0.5)
    assert lat is not None and lon is not None
    mesafe = _mesafe_m(poz["lat"], poz["lon"], lat, lon)
    assert mesafe < 0.5, f"beklenen <0.5 m, bulunan {mesafe:.3f} m"


def test_egim_45_ileri():
    """Egim -45, yukseklik 20 m, merkez piksel -> yonunde 20 m ileri (0.5 m tolerans)."""
    # Yon 0 = kuzey
    poz_kuzey = {
        "lat": 41.0082,
        "lon": 28.9784,
        "yukseklik_m": 20.0,
        "yon_derece": 0.0,
        "egim_derece": -45.0,
        "fov_derece": 60.0,
        "genislik": 1920,
        "yukseklik": 1080,
    }
    lat, lon = yer_noktasi(poz_kuzey, 0.5, 0.5)
    assert lat is not None and lon is not None
    mesafe = _mesafe_m(poz_kuzey["lat"], poz_kuzey["lon"], lat, lon)
    assert abs(mesafe - 20.0) < 0.5, f"kuzey: beklenen 20 m, bulunan {mesafe:.3f} m"
    # Enlem artmali (kuzey)
    assert lat > poz_kuzey["lat"]

    # Yon 90 = dogu
    poz_dogu = {**poz_kuzey, "yon_derece": 90.0}
    lat, lon = yer_noktasi(poz_dogu, 0.5, 0.5)
    assert lat is not None and lon is not None
    mesafe = _mesafe_m(poz_dogu["lat"], poz_dogu["lon"], lat, lon)
    assert abs(mesafe - 20.0) < 0.5, f"dogu: beklenen 20 m, bulunan {mesafe:.3f} m"
    # Boylam artmali (dogu)
    assert lon > poz_dogu["lon"]


def test_ufuk_ustu():
    """Ufuk uzeri piksel (egim -20, FOV 60 -> ufuk goruntude ust kisminda) -> None."""
    # Egim -20, FOV 60: ufuk v ~= 0.185. v < 0.185 -> ufuk uzeri (None).
    poz = {
        "lat": 41.0082,
        "lon": 28.9784,
        "yukseklik_m": 20.0,
        "yon_derece": 0.0,
        "egim_derece": -20.0,
        "fov_derece": 60.0,
        "genislik": 1920,
        "yukseklik": 1080,
    }
    # En ust piksel (v=0) ufuk uzeri -> None
    sonuc = yer_noktasi(poz, 0.5, 0.0)
    assert sonuc is None, f"ufuk uzeri icin None bekleniyordu, geld: {sonuc}"

    # v=0.1 da ufuk uzeri olmali
    sonuc2 = yer_noktasi(poz, 0.5, 0.1)
    assert sonuc2 is None, f"ufuk uzeri icin None bekleniyordu, geld: {sonuc2}"

    # v=0.5 (merkez) yere carpmali
    sonuc3 = yer_noktasi(poz, 0.5, 0.5)
    assert sonuc3 is not None, "merkez yere carpmali"
