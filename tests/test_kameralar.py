import base64
import json
import os
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from server import main
from server.main import app


@pytest.fixture
def istemci(monkeypatch, tmp_path):
    monkeypatch.setenv("AFET_PSK", base64.b64encode(os.urandom(32)).decode())
    monkeypatch.setenv("AFET_KAYNAK", "yok")
    monkeypatch.setattr(main, "SENARYO_DIZINI", tmp_path)
    main._kameralar.clear()
    main.sim_yikik.clear()
    main.sim_yangin.clear()
    with TestClient(app) as istemci:
        yield istemci
    main._kameralar.clear()
    main.sim_yikik.clear()
    main.sim_yangin.clear()


def olay(bina_id, durum, kaynak="direk1"):
    return {"bina_id": bina_id, "durum": durum, "guven": 0.87, "gorunurluk": 0.7,
            "kaynak": kaynak, "zaman": datetime.now(timezone.utc).isoformat()}


def bina_ids(istemci):
    return [f["properties"]["id"] for f in istemci.get("/api/binalar").json()["features"]]


def kare(kaynak):
    return {"jpeg": "eA==", "kutular": [], "kaynak": kaynak}


def test_iki_direk_ayni_binayi_bildirir_gorenler_birlesir(istemci):
    id = bina_ids(istemci)[0]
    istemci.post("/api/bina", json=olay(id, "yikik", "direk3"))
    with istemci.websocket_connect("/ws") as ws:
        istemci.post("/api/bina", json=olay(id, "hasarli", "direk1"))
        while True:
            paket = ws.receive_json()
            if paket["tip"] == "bina":
                break
    kuyruk = istemci.get("/api/kuyruk").json()["kuyruk"]
    assert [v["id"] for v in kuyruk] == ["bina-" + id]
    assert kuyruk[0]["veri"]["gorenler"] == ["direk1", "direk3"]
    assert kuyruk[0]["veri"]["durum"] == "yikik"
    assert kuyruk[0]["oncelik"] == 1
    assert paket["veri"]["gorenler"] == ["direk1", "direk3"]


def test_yangin_yikigi_degistirmez(istemci):
    id = bina_ids(istemci)[0]
    istemci.post("/api/bina", json=olay(id, "yikik", "direk1"))
    istemci.post("/api/bina", json=olay(id, "yangin", "direk2"))
    vaka = istemci.get("/api/kuyruk").json()["kuyruk"][0]
    assert vaka["veri"]["durum"] == "yikik"
    assert vaka["veri"]["yangin"] is True
    assert vaka["oncelik"] == 1
    assert vaka["veri"]["gorenler"] == ["direk1", "direk2"]


def test_tek_direkteki_yangin_dogrulanmamis(istemci):
    id = bina_ids(istemci)[0]
    istemci.post("/api/bina", json=olay(id, "yangin", "direk1"))
    vaka = istemci.get("/api/kuyruk").json()["kuyruk"][0]
    assert vaka["veri"]["yangin"] is True and vaka["veri"]["yangin_dogrulandi"] is False
    assert vaka["oncelik"] == 2
    istemci.post("/api/bina", json=olay(id, "yangin", "direk1"))
    assert istemci.get("/api/kuyruk").json()["kuyruk"][0]["veri"]["yangin_dogrulandi"] is False
    istemci.post("/api/bina", json=olay(id, "yangin", "direk2"))
    vaka = istemci.get("/api/kuyruk").json()["kuyruk"][0]
    assert vaka["veri"]["yangin_dogrulandi"] is True and vaka["oncelik"] == 1


def test_kameralar_sayim_siralama_ve_normal_temizler(istemci):
    ids = bina_ids(istemci)
    istemci.post("/api/kamera/kare", json=kare("direkA"))
    istemci.post("/api/kamera/kare", json=kare("direkB"))
    istemci.post("/api/bina", json=olay(ids[0], "yikik", "direkA"))
    istemci.post("/api/bina", json=olay(ids[1], "hasarli", "direkA"))
    istemci.post("/api/bina", json=olay(ids[2], "yangin", "direkA"))
    istemci.post("/api/bina", json=olay(ids[0], "yikik", "direkB"))
    istemci.post("/api/bina", json=olay(ids[3], "yangin", "direkB"))
    istemci.post("/api/bina", json=olay(ids[4], "yangin", "direkC"))

    kameralar = istemci.get("/api/kameralar").json()["kameralar"]
    assert [k["ad"] for k in kameralar] == ["direkA", "direkB", "direkC"]
    assert kameralar[0] | {"son_kare": None} == {
        "ad": "direkA", "yikik": 1, "hasarli": 1, "yangin": 1, "son_kare": None}
    assert kameralar[0]["son_kare"] is not None
    assert kameralar[1]["yikik"] == 1 and kameralar[1]["yangin"] == 1
    assert kameralar[2]["yangin"] == 1 and kameralar[2]["son_kare"] is None

    istemci.post("/api/bina", json=olay(ids[0], "normal", "direkA"))
    istemci.post("/api/bina", json=olay(ids[1], "normal", "direkA"))
    istemci.post("/api/bina", json=olay(ids[2], "normal", "direkA"))
    kameralar = istemci.get("/api/kameralar").json()["kameralar"]
    a = next(k for k in kameralar if k["ad"] == "direkA")
    assert (a["yikik"], a["hasarli"], a["yangin"]) == (0, 0, 0)
    assert [k["ad"] for k in kameralar] == ["direkB", "direkC", "direkA"]


def test_sim_yangin_ve_temizle(istemci, tmp_path):
    import asyncio

    senaryo = {"ad": "uzun", "adimlar": [{"t": 30, "is": {"tip": "kanal", "ad": "BLE", "acik": False}}]}
    (tmp_path / "uzun.json").write_text(json.dumps(senaryo), encoding="utf-8")
    ids = bina_ids(istemci)
    istemci.post("/api/bina", json=olay(ids[0], "yikik", "direkA"))
    asyncio.run(main.senaryo_bina(ids[0], "yangin"))
    asyncio.run(main.senaryo_bina(ids[1], "yikik"))
    veri = istemci.get("/api/sim/binalar").json()
    assert veri["yangin"] == [ids[0]]
    assert veri["yikik"] == [ids[1]]

    assert istemci.post("/api/senaryo/baslat", json={"dosya": "uzun.json", "temizle": True}).status_code == 200
    assert istemci.get("/api/sim/binalar").json() == {"yikik": [], "yangin": []}
    assert istemci.get("/api/kameralar").json()["kameralar"] == []
    istemci.post("/api/senaryo/durdur")
