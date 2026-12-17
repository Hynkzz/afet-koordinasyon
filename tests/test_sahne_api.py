import os

import pytest
from fastapi.testclient import TestClient

from server.main import app

OLAY = {"olay_id": "api-1", "kaynak": "mikrofon", "etiket": "vurus", "guven": 0.6,
        "zaman": "2026-10-29T14:00:00+03:00"}


@pytest.fixture
def istemci(monkeypatch):
    import base64
    monkeypatch.setenv("AFET_PSK", base64.b64encode(os.urandom(32)).decode())
    monkeypatch.setenv("AFET_KAYNAK", "yok")
    with TestClient(app) as istemci:
        yield istemci


def test_sahne_kare_post_get_roundtrip(istemci):
    """Frame POST/GET round trip ve no artisi."""
    jpeg = "base64jpegdata"
    poz = {"yaw": 10.5, "pitch": -2.0}

    # Onceki kayit olmamali
    cevap = istemci.get("/api/sahne/kare/kam1")
    assert cevap.status_code == 404
    assert cevap.json()["detail"] == "kare yok"

    # POST
    cevap = istemci.post("/api/sahne/kare/kam1", json={"jpeg": jpeg, "poz": poz})
    assert cevap.status_code == 200
    assert cevap.json()["no"] == 1

    # GET
    cevap = istemci.get("/api/sahne/kare/kam1")
    assert cevap.status_code == 200
    veri = cevap.json()
    assert veri["jpeg"] == jpeg
    assert veri["poz"] == poz
    assert veri["no"] == 1
    assert "zaman" in veri

    # Ikinci POST no=2 olmali
    cevap = istemci.post("/api/sahne/kare/kam1", json={"jpeg": jpeg + "2"})
    assert cevap.status_code == 200
    assert cevap.json()["no"] == 2

    # Farkli kaynak ayri sayac
    cevap = istemci.post("/api/sahne/kare/kam2", json={"jpeg": jpeg})
    assert cevap.status_code == 200
    assert cevap.json()["no"] == 1


def test_sahne_kare_404(istemci):
    """Kayit yoksa 404 doner."""
    cevap = istemci.get("/api/sahne/kare/yok")
    assert cevap.status_code == 404
    assert cevap.json()["detail"] == "kare yok"


def test_sahne_durum_default_ve_degisim(istemci):
    """Sarsinti durumu default false, POST ile degistirilebiliyor."""
    # Default
    cevap = istemci.get("/api/sahne/durum")
    assert cevap.status_code == 200
    assert cevap.json() == {"sarsinti": False, "zaman": None}

    # Degistir
    cevap = istemci.post("/api/sahne/durum", json={"sarsinti": True})
    assert cevap.status_code == 200
    veri = cevap.json()
    assert veri["sarsinti"] is True
    assert veri["zaman"] is not None

    # GET tekrar
    cevap = istemci.get("/api/sahne/durum")
    assert cevap.json()["sarsinti"] is True

    # False'a don
    cevap = istemci.post("/api/sahne/durum", json={"sarsinti": False})
    assert cevap.json()["sarsinti"] is False


def test_olay_gps_kabul_edilir(istemci):
    """Olay gps alani ile kabul edilmeli, gps olmadan da kabul edilmeli."""
    # GPS ile
    olay_gps = OLAY | {"olay_id": "gps-1", "kaynak": "kamera", "etiket": "insan", "guven": 0.9,
                        "zaman": "2026-10-29T14:01:00+03:00",
                        "gps": {"lat": 39.8195, "lon": 34.8080}}
    cevap = istemci.post("/api/olay", json=olay_gps)
    assert cevap.status_code == 200

    # GPS'siz
    olay_yok = OLAY | {"olay_id": "nogps-1", "kaynak": "kamera", "etiket": "insan", "guven": 0.8,
                       "zaman": "2026-10-29T14:02:00+03:00"}
    cevap = istemci.post("/api/olay", json=olay_yok)
    assert cevap.status_code == 200


def test_olay_gps_farkli_konum_iki_vaka(istemci):
    """Ayni kaynak+etiket ama 100 m farkli gps -> iki farkli vaka acilir."""
    # Ilk konum
    olay1 = {"olay_id": "gps-a-1", "kaynak": "kamera", "etiket": "insan", "guven": 0.9,
             "zaman": "2026-10-29T14:10:00+03:00",
             "gps": {"lat": 39.8195, "lon": 34.8080}}
    istemci.post("/api/olay", json=olay1)

    # ~100 m uzak konum (0.001 derece ~ 111 m)
    olay2 = {"olay_id": "gps-a-2", "kaynak": "kamera", "etiket": "insan", "guven": 0.85,
             "zaman": "2026-10-29T14:11:00+03:00",
             "gps": {"lat": 39.8205, "lon": 34.8080}}
    istemci.post("/api/olay", json=olay2)

    # Kuyrukta iki vaka olmali
    cevap = istemci.get("/api/kuyruk")
    assert cevap.status_code == 200
    vakalar = [v for v in cevap.json()["kuyruk"] if v["kaynak"] == "olay" and v["veri"]["etiket"] == "insan"
               and v["veri"]["anahtar"].startswith("kamera-insan-")]
    assert len(vakalar) == 2
    # Anahtarlar farkli olmali
    anahtarlar = {v["veri"]["anahtar"] for v in vakalar}
    assert len(anahtarlar) == 2
    # Vaka haritada insanin bulundugu yerde gorunur.
    assert {v["konum"]["lat"] for v in vakalar} == {39.8195, 39.8205}


def test_olay_ayni_gps_birlestirilir(istemci):
    """Ayni kaynak+etiket+gps (yaklasik ayni yer) -> tek vaka, tespit sayisi artar."""
    gps = {"lat": 39.8195, "lon": 34.8080}
    olay1 = {"olay_id": "gps-b-1", "kaynak": "kamera", "etiket": "insan", "guven": 0.9,
             "zaman": "2026-10-29T14:20:00+03:00", "gps": gps}
    istemci.post("/api/olay", json=olay1)

    # BIRLESTIRME_SURESI (3 sn) icinde tekrar gelirse ayni vaka
    olay2 = {"olay_id": "gps-b-2", "kaynak": "kamera", "etiket": "insan", "guven": 0.88,
             "zaman": "2026-10-29T14:20:01+03:00", "gps": gps}
    istemci.post("/api/olay", json=olay2)

    cevap = istemci.get("/api/kuyruk")
    assert cevap.status_code == 200
    vakalar = [v for v in cevap.json()["kuyruk"] if v["kaynak"] == "olay" and v["veri"]["etiket"] == "insan"
               and v["veri"]["anahtar"].startswith("kamera-insan-39.8195-34.8080")]
    assert len(vakalar) == 1
    assert vakalar[0]["veri"]["tespit"] == 2


def test_olay_gps_olmayan_ayri_kaynak_ayri_vaka(istemci):
    """GPS'siz olaylarda kaynak+etiket anahtari kullanilir (eski davranis)."""
    olay1 = {"olay_id": "nogps-1", "kaynak": "kamera", "etiket": "insan", "guven": 0.9,
             "zaman": "2026-10-29T14:30:00+03:00"}
    istemci.post("/api/olay", json=olay1)

    olay2 = {"olay_id": "nogps-2", "kaynak": "mikrofon", "etiket": "insan", "guven": 0.85,
             "zaman": "2026-10-29T14:31:00+03:00"}
    istemci.post("/api/olay", json=olay2)

    cevap = istemci.get("/api/kuyruk")
    assert cevap.status_code == 200
    vakalar = [v for v in cevap.json()["kuyruk"] if v["kaynak"] == "olay" and v["veri"]["etiket"] == "insan"]
    # kamera ve mikrofon farkli kaynak -> iki vaka
    assert len(vakalar) == 2
