import base64
import os

import pytest
from fastapi.testclient import TestClient

from server import main
from server.main import app

KARE = {"jpeg": "eA==", "poz": {"lat": 39.82, "lon": 34.81, "yukseklik_m": 25.0}}


@pytest.fixture
def istemci(monkeypatch):
    monkeypatch.setenv("AFET_PSK", base64.b64encode(os.urandom(32)).decode())
    monkeypatch.setenv("AFET_KAYNAK", "yok")
    main._sahne_sahibi.update(oturum=None, zaman=0.0)
    with TestClient(app) as c:
        yield c


def test_ikinci_sekme_reddedilir_ilki_susunca_devralir(istemci, monkeypatch):
    saat = [100.0]
    monkeypatch.setattr(main.time, "monotonic", lambda: saat[0])
    a, b = {"X-Sahne-Oturum": "a"}, {"X-Sahne-Oturum": "b"}
    assert istemci.post("/api/sahne/kare/direk1", json=KARE, headers=a).status_code == 200
    assert istemci.post("/api/sahne/kare/direk1", json=KARE, headers=b).status_code == 409
    assert istemci.post("/api/sahne/durum", json={"sarsinti": True}, headers=b).status_code == 409
    assert istemci.post("/api/sahne/kare/direk1", json=KARE).status_code == 200
    saat[0] += main.SAHNE_SAHIP_SURE_SN + 1
    assert istemci.post("/api/sahne/kare/direk1", json=KARE, headers=b).status_code == 200
    assert istemci.post("/api/sahne/kare/direk1", json=KARE, headers=a).status_code == 409
