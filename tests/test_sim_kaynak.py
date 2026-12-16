import asyncio
import os
import time
from datetime import datetime, timezone

import pytest

from server.crypto import GecersizPaket, Sifreleyici
from server.models import Dugumler, Olay, Paket, Sinyal
from server.sources import sim


@pytest.fixture
def hizli(monkeypatch):
    """Simulasyon saatini beklemeden akitir; tur basina 15 mesaj, 1 sn arayla."""
    monkeypatch.setattr(sim, "TUR_MESAJ", 15)
    monkeypatch.setattr(sim, "MESAJ_ARALIGI_SN", 1.0)

    async def bekleme(_):
        pass

    monkeypatch.setattr(sim.asyncio, "sleep", bekleme)


def bir_tur(kaynak, izler=None):
    paketler, sinyaller = [], []

    async def paket(p, iz=None):
        paketler.append(p)
        if izler is not None:
            izler.append(iz)

    async def sinyal(s):
        sinyaller.append(s)
        if len(sinyaller) >= 200:
            raise asyncio.CancelledError

    async def ana():
        try:
            await kaynak.calistir(None, paket, sinyal)
        except asyncio.CancelledError:
            pass

    asyncio.run(ana())
    return paketler, sinyaller


def test_sunucu_sim_paketlerini_cozer(hizli):
    psk = os.urandom(32)
    paketler, sinyaller = bir_tur(sim.SimKaynak(psk))
    assert paketler and all(isinstance(p, Paket) for p in paketler)
    sunucu = Sifreleyici(psk)
    mesajlar = [sunucu.coz(p) for p in paketler]  # tekrar ya da dogrulama hatasi olursa GecersizPaket
    assert {m.hedef for m in mesajlar} == {"merkez"}
    assert all(m.gps is not None for m in mesajlar)
    assert {m.tur for m in mesajlar} <= {"SOS", "hazir_mesaj"}


def test_baska_anahtarla_reddedilir(hizli):
    paketler, _ = bir_tur(sim.SimKaynak(os.urandom(32)))
    with pytest.raises(GecersizPaket):
        Sifreleyici(os.urandom(32)).coz(paketler[0])


def test_sinyaller_yerlesimdeki_dugumlerden(hizli):
    _, sinyaller = bir_tur(sim.SimKaynak(os.urandom(32)))
    dugumler = Dugumler.model_validate_json((sim.KOK / "data" / "dugumler.geojson").read_text(encoding="utf-8"))
    kimlikler = {f.properties.id for f in dugumler.features if f.properties.tur == "dugum"}
    assert sinyaller and all(isinstance(s, Sinyal) for s in sinyaller)
    assert {s.dugum_id for s in sinyaller} <= kimlikler
    assert {s.mod for s in sinyaller} <= {"dusuk_guc", "acil"}


def test_senaryo_ile_karisik_gonderim_tekrar_sayilmaz(hizli):
    # Senaryo d1 adiyla mikrosaniye sayaciyla gonderir; sim'in sonraki d1 paketi reddedilmemeli.
    from server.models import Taslak

    psk = os.urandom(32)
    sunucu, senaryo = Sifreleyici(psk), Sifreleyici(psk)
    sayac = time.time_ns() // 1000 - 1_000_000
    sunucu.coz(senaryo.sifrele(Taslak(id=f"d1-{sayac}", tur="SOS", kaynak="d1", hedef="merkez", ttl=4,
                                      yuk="x", sayac=sayac)))
    paketler, _ = bir_tur(sim.SimKaynak(psk))
    for p in paketler:
        sunucu.coz(p)


def test_olay_dugumleri_acil_raporlatir(hizli):
    kaynak = sim.SimKaynak(os.urandom(32))
    olay = Olay(olay_id="x", kaynak="mikrofon", etiket="vurus", guven=0.7, zaman=datetime.now(timezone.utc))
    asyncio.run(kaynak.olay_bildir(olay))
    _, sinyaller = bir_tur(kaynak)
    assert {s.mod for s in sinyaller} == {"acil"}


def test_her_pakete_yolu_eslik_eder(hizli):
    izler = []
    paketler, _ = bir_tur(sim.SimKaynak(os.urandom(32)), izler)
    assert len(izler) == len(paketler)
    for p, iz in zip(paketler, izler):
        assert iz["yol"][0] == p.kaynak and iz["yol"][-1] == sim.mesh_sim.MERKEZ
