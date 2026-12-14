import base64
import logging

import msgpack

from server.models import Paket

log = logging.getLogger("afet")

# Sirayla denenir: once kisa menzilli ve ucuz olan, en son uydu.
# Sinirlar EEE kanal butcesinden (mesh/kanal_butcesi.py, olcumler/eee-kanal-*.md):
# - BLE mesh: segmentli mesaj en cok 32 segment x 12 bayt = 384 bayt, 4 bayt TransMIC disinda 380.
#   Menzil %95 alimla engelsiz ~181 m, 5 dB engelde ~114 m (ESP32 +9 dBm, -94 dBm).
# - LoRa 868 MHz, SF8, 125 kHz: 222 bayt 615 ms surer; %1 gorev cevriminde (KET, 868,0-868,6 MHz)
#   kanal sonra ~61 sn susar, dakikada bir mesaj. Menzil 20 dB enkaz kaybinda ~2,3 km.
#   SF12'de (en uzun menzil) ancak ~51 bayt sigar: bunun icin mesh/kisa_sos.py 38 baytlik bicim.
# - Uydu: Iridium SBD, gonderilen mesaj basina 340 bayt.
KANALLAR = {
    "BLE": 380,
    "LoRa": 222,
    "Uydu": 340,
}


def kodla(paket: Paket) -> bytes:
    # Sifreli kisim ve imza ham bayt olarak yazilir; base64 metin boyutu ~%33 buyutur.
    alanlar = paket.model_dump()
    alanlar["sifreli"] = base64.b64decode(paket.sifreli)
    alanlar["imza"] = base64.b64decode(paket.imza)
    return msgpack.packb(alanlar)


class Kanallar:
    def __init__(self):
        self.acik = {ad: True for ad in KANALLAR}

    def durum(self) -> list[dict]:
        return [{"ad": ad, "sinir": sinir, "acik": self.acik[ad]} for ad, sinir in KANALLAR.items()]

    def ayarla(self, ad: str, acik: bool):
        if ad not in KANALLAR:
            raise KeyError(ad)
        self.acik[ad] = acik
        log.info("Kanal %s %s", ad, "acildi" if acik else "cokertildi")

    def gonder(self, paket: Paket) -> dict:
        boyut = len(kodla(paket))
        denenen = []
        for ad, sinir in KANALLAR.items():
            if not self.acik[ad]:
                denenen.append(f"{ad}: çökük")
            elif boyut > sinir:
                denenen.append(f"{ad}: {boyut} > {sinir} bayt")
            else:
                denenen.append(f"{ad}: gönderildi")
                log.info("Paket %s %s ile gonderildi, %d bayt", paket.id, ad, boyut)
                return {"kanal": ad, "boyut": boyut, "json_boyut": len(paket.model_dump_json()), "denenen": denenen}
        log.warning("Paket %s gonderilemedi: %s", paket.id, "; ".join(denenen))
        return {"kanal": None, "boyut": boyut, "json_boyut": len(paket.model_dump_json()), "denenen": denenen}
