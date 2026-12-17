import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "mesh"))
import gecit_guc as g  # noqa: E402
import mesh_sim as m  # noqa: E402

KOK = Path(__file__).resolve().parents[1]


def test_gecit_akimi_veri_sayfasi_degerleri():
    # acil: ESP32 97 mA + sürekli LoRa alım 10,3 mA
    assert g.gecit_akimi_mA("acil", 0.0) == pytest.approx(97 + 10.3)
    # %10 iletim 17 dBm: 97 + 0,1*87 + 0,9*10,3
    assert g.gecit_akimi_mA("acil", 0.10, 17) == pytest.approx(97 + 8.7 + 9.27)
    # düşük güç: ESP32 11,7 mA + LoRa alıcısı %10
    assert g.gecit_akimi_mA("dusuk_guc", 0.0) == pytest.approx(m.mod_akimi_mA("dusuk_guc") + 1.03, abs=0.001)


def test_gecit_dusuk_gucte_72_saat_saglar():
    assert m.PIL_MAH / g.gecit_akimi_mA("dusuk_guc", 0.01, 17) >= g.HEDEF_SAAT


def test_varsayilan_lora_gucu_veri_sayfasi_sinirinda():
    # %1'den büyük görev çevriminde PA_BOOST en çok 17 dBm sürekli çalışır (SX1276 Rev. 7, s. 83-84)
    assert m.LORA_GOREV_CEVRIMI <= g.SX_20DBM_GOREV_CEVRIMI or m.LORA_TX_DBM <= 17


def test_gecit_yukleri_normal_akista_yuzde_biri_asmaz():
    dugumler = m.yerlesim_oku(KOK / "data" / "dugumler.geojson")
    oran, n = g.gecit_yukleri(dugumler, mesaj=30, aralik_s=10.0, tohumlar=(1,))
    assert n == len(oran) > 0
    assert max(oran) < g.SX_20DBM_GOREV_CEVRIMI


def test_gunes_paneli_onbellekten():
    wh, wp = g.gunes_paneli_wp(115.0)
    assert wh == pytest.approx(0.115 * 3.7 * 24)
    assert 5 < wp < 20
