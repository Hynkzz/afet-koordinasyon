import asyncio
import logging
import os
import sys
import time
from datetime import datetime
from pathlib import Path

from server.models import Paket, Sinyal
from server.sources.base import Kaynak

KOK = Path(__file__).resolve().parents[2]
# EEE'nin BLE mesh simulatoru (mesh/mesh_sim.py); kendi klasorundeki guvenlik.py'yi duz import eder.
sys.path.insert(0, str(Path(os.environ.get("AFET_SIM_YOLU", KOK / "mesh"))))
import mesh_sim  # noqa: E402

log = logging.getLogger("afet")

MESAJ_ARALIGI_SN = float(os.environ.get("AFET_SIM_ARALIK", "10"))  # mock'taki 8-25 sn'ye yakin
TUR_MESAJ = int(os.environ.get("AFET_SIM_MESAJ", "30"))
ENGEL_DB = float(os.environ.get("AFET_SIM_ENGEL_DB", "5"))
ACIL_SURE_SN = 120


class SimKaynak(Kaynak):
    """Mesh simulatoru kaynagi (AFET_KAYNAK=sim).

    data/dugumler.geojson'daki dugumlerle bir tur simulasyon calistirir: dugumlerden merkeze
    SOS ve hazir mesajlar BLE mesh uzerinden gider (TTL, yeniden yayin, bastirma, carpisma,
    golgeleme). Merkeze ulasan sifreli paketler ve dugumlerin sinyal olcumleri simulasyon
    saatine gore gercek zamanda verilir. Paketler sunucunun PSK'siyla sifrelenir; sunucu
    kendi cozer. Tur bitince yeni yerlesim tohumu ve saatten yeni sayaclarla sonraki tur.
    Kamera ya da mikrofon olayi gelince tum dugumler 2 dakika acil modda raporlanir.
    """

    def __init__(self, psk: bytes, yerlesim: Path = KOK / "data" / "dugumler.geojson"):
        self.psk = psk
        self.yerlesim = yerlesim
        self.sessiz = False
        self.acil_bitis = 0.0
        self.tur = 0

    def sustur(self, sessiz: bool):
        self.sessiz = sessiz

    async def olay_bildir(self, olay):
        self.acil_bitis = time.monotonic() + ACIL_SURE_SN

    def tur_uret(self):
        self.tur += 1
        return mesh_sim.akis_uret(
            anahtar=self.psk, dugumler=mesh_sim.yerlesim_oku(self.yerlesim), engel_db=ENGEL_DB,
            sos_sayisi=TUR_MESAJ, aralik_s=MESAJ_ARALIGI_SN, ttl=16, tohum=self.tur,
            # Sayac mikrosaniye saatinden (gonderim ani), senaryo ve mock gibi: ayni dugum adiyla
            # karisik gelen paketleri sunucu tekrar sanmaz.
            sayac_tabani=time.time_ns() // 1000, baslangic=datetime.now().astimezone(),
        )

    async def calistir(self, olay, paket, sinyal):
        while True:
            paketler, sinyaller = await asyncio.to_thread(self.tur_uret)
            log.info("Mesh simulasyonu tur %d: %d mesajdan %d'i merkeze ulasti", self.tur, TUR_MESAJ, len(paketler))
            akis = sorted([(s["t_s"], "paket", s) for s in paketler] + [(s["t_s"], "sinyal", s) for s in sinyaller],
                          key=lambda x: x[0])
            bas = time.monotonic()
            for t_s, tip, satir in akis:
                bekle = bas + t_s - time.monotonic()
                if bekle > 0:
                    await asyncio.sleep(bekle)
                if tip == "paket":
                    if not self.sessiz:
                        iz = {k: satir[k] for k in ("yol", "lora_gecit") if k in satir}
                        await paket(Paket(**satir["paket"]), iz)
                else:
                    alanlar = {k: v for k, v in satir.items() if k not in ("t_s", "zaman")}
                    if time.monotonic() < self.acil_bitis:
                        alanlar["mod"] = "acil"
                    await sinyal(Sinyal(zaman=datetime.now().astimezone(), **alanlar))
