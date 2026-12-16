import math
from pathlib import Path

import pytest

from server.sources import sim  # mesh/ klasörünü import yoluna ekler

mesh_sim = sim.mesh_sim
YERLESIM = Path(__file__).resolve().parents[1] / "data" / "dugumler.geojson"


@pytest.fixture(scope="module")
def tur():
    dugumler = mesh_sim.yerlesim_oku(YERLESIM)
    paketler, _ = mesh_sim.akis_uret(dugumler=dugumler, engel_db=5.0, sos_sayisi=30, aralik_s=10.0, ttl=16,
                                     tohum=1, anahtar=bytes(32))
    return {d.kimlik: d for d in dugumler}, paketler


def test_her_teslim_edilen_paketin_yolu_kaynaktan_merkeze(tur):
    _, paketler = tur
    assert paketler
    for p in paketler:
        assert p["yol"][0] == p["paket"]["kaynak"]
        assert p["yol"][-1] == mesh_sim.MERKEZ
        assert len(p["yol"]) == len(set(p["yol"]))


def test_lora_ile_gelen_paketin_son_atlamasi_gecitten(tur):
    dugumler, paketler = tur
    lora = [p for p in paketler if "lora_gecit" in p]
    assert lora, "bu yerleşimde uzak alanlar LoRa ile gelmeli"
    for p in lora:
        assert p["yol"][-2] == p["lora_gecit"]
        assert dugumler[p["lora_gecit"]].lora


def test_ble_atlamalari_duyulabilir_mesafede(tur):
    dugumler, paketler = tur
    # Gölgelemeyle nadiren uzak alım olur; yine de alıcı hassasiyetinin 3 gölge sapması ötesi olmamalı.
    en_uzak = 10 ** ((mesh_sim.TX_DBM - mesh_sim.PL0_DB - 5.0 + 3 * mesh_sim.GOLGE_DB - mesh_sim.SENS_DBM)
                     / (10 * mesh_sim.UST))
    for p in paketler:
        ble = p["yol"][:-1] if "lora_gecit" in p else p["yol"]
        for a, b in zip(ble, ble[1:]):
            assert math.hypot(dugumler[a].x - dugumler[b].x, dugumler[a].y - dugumler[b].y) <= en_uzak
