import asyncio
import base64
import os
import time

import pytest
from fastapi.testclient import TestClient

from server import main
from server.crypto import Sifreleyici
from server.main import app
from server.models import Taslak

IZ = {"yol": ["d1", "d2", "merkez"], "lora_gecit": "d2"}


@pytest.fixture
def yayinlar(monkeypatch):
    monkeypatch.setenv("AFET_PSK", base64.b64encode(os.urandom(32)).decode())
    monkeypatch.setenv("AFET_KAYNAK", "yok")
    giden = []

    async def yayinla(tip, veri):
        giden.append((tip, veri))

    with TestClient(app):
        monkeypatch.setattr(main.yayinci, "yayinla", yayinla)
        yield giden


def taslak():
    sayac = time.time_ns() // 1000
    return Taslak(id=f"d1-{sayac}", tur="SOS", kaynak="d1", hedef="merkez", ttl=4, yuk="x", sayac=sayac)


def test_cozulen_paketin_yolu_yayinlanir(yayinlar):
    asyncio.run(main.paket_isle(app.state.sifreleyici.sifrele(taslak()), IZ))
    iz = [v for t, v in yayinlar if t == "iz"]
    assert iz == [{"id": iz[0]["id"], "tur": "SOS", **IZ}]


def test_cozulemeyen_paketin_yolu_yayinlanmaz(yayinlar):
    asyncio.run(main.paket_isle(Sifreleyici(os.urandom(32)).sifrele(taslak()), IZ))
    assert yayinlar == []


def test_yolsuz_paket_iz_yayinlamaz(yayinlar):
    asyncio.run(main.paket_isle(app.state.sifreleyici.sifrele(taslak())))
    assert "iz" not in [t for t, _ in yayinlar]
