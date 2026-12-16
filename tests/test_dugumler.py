import base64
import os

import pytest
from fastapi.testclient import TestClient

from server.main import app


@pytest.fixture
def istemci(monkeypatch):
    monkeypatch.setenv("AFET_PSK", base64.b64encode(os.urandom(32)).decode())
    monkeypatch.setenv("AFET_KAYNAK", "yok")
    with TestClient(app) as istemci:
        yield istemci


def dugumler(istemci):
    cevap = istemci.get("/api/dugumler")
    assert cevap.status_code == 200
    return [f["properties"] for f in cevap.json()["features"]]


def test_merkez_rolu_ve_lora_gorunur(istemci):
    merkez = next(d for d in dugumler(istemci) if d["id"] == "merkez")
    assert merkez["rol"] == "merkez"
    assert merkez["lora"] is True


def test_siginak_dugumleri_lora_ile_gelir(istemci):
    siginaklar = [d for d in dugumler(istemci) if d["rol"] == "siginak"]
    assert len(siginaklar) == 29
    assert all(d["lora"] is True for d in siginaklar)


def test_aktarici_dugum_lora_degil(istemci):
    aktaricilar = [d for d in dugumler(istemci) if d["rol"] == "aktarici"]
    assert aktaricilar
    assert all(d["lora"] is False for d in aktaricilar)
