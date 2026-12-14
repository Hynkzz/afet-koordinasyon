"""Kanal sınırları: BLE, LoRa ve uydu için paket boyu, yayın süresi ve menzil.

Sunucudaki server/kanal.py her kanal için en büyük paket boyunu (msgpack, bayt) tutar.
Bu betik o sınırların gerekçesini hesaplar:

- BLE mesh: Bluetooth Mesh Profile'da segmentli mesaj en çok 32 segment x 12 bayt = 384
  bayt üst taşıma PDU'su; 4 baytlık TransMIC çıkınca 380 bayt erişim yükü.
- LoRa: SX1276 yayın süresi formülü (datasheet Rev. 7, s. 31), 125 kHz, CR 4/5, 8 sembol
  önsöz, açık başlık, CRC açık, SF11-12'de LowDataRateOptimize. Hassasiyet Tablo 12 (s. 25)
  ve RFS_L125_LF (s. 21). 868,0-868,6 MHz alt bandında görev çevrimi en çok %1 (KET
  yönetmeliği): T süren paketten sonra kanal 99·T susar.
- Uydu: Iridium SBD, gönderilen mesaj başına 340 bayt (Bilgisayar tarafının değeri).

Kullanım:  python kanal_butcesi.py
"""

import base64
import math
import os
import random
import statistics

import msgpack

import kisa_sos
import mesh_sim as m
from guvenlik import muhurle

BLE_SINIR = 380
LORA_PHY_EN_COK = 255            # SX1276 yük alanı 1-255 bayt (s. 31)
UYDU_SINIR = 340
GOREV_CEVRIMI = 0.01             # 868,0-868,6 MHz
LORA_TX_DBM = 14.0               # 25 mW e.r.p.
LORA_PL0_DB = 20 * math.log10(4 * math.pi / (3e8 / 868e6))  # 1 m serbest alan kaybı, 868 MHz
LORA_HASSASIYET = {7: -125, 8: -128, 9: -131, 10: -134, 11: -136, 12: -137}  # s. 21, 125 kHz
Z_95 = 1.645


def lora_sure_s(yuk_bayt, sf, bw=125e3, cr=1, onsoz=8, crc=True, acik_baslik=True):
    """SX1276 datasheet 4.1.1.7: paketin havada kalma süresi, saniye."""
    ts = 2 ** sf / bw
    de = 1 if ts > 0.016 else 0
    ih = 0 if acik_baslik else 1
    pay = 8 * yuk_bayt - 4 * sf + 28 + 16 * crc - 20 * ih
    n = 8 + max(math.ceil(pay / (4 * (sf - 2 * de))) * (cr + 4), 0)
    return (onsoz + 4.25) * ts + n * ts


def lora_en_cok_bayt(sf, sure_siniri_s):
    """Yayın süresi sınırı içinde kalan en büyük yük."""
    en = 0
    for b in range(1, LORA_PHY_EN_COK + 1):
        if lora_sure_s(b, sf) <= sure_siniri_s:
            en = b
    return en


def lora_menzil_m(sf, engel_db=0.0):
    """%95 alım için menzil; BLE ile aynı log-mesafe modeli (üs 2,5, σ 4 dB)."""
    kayip = LORA_TX_DBM - (LORA_HASSASIYET[sf] + Z_95 * m.GOLGE_DB) - engel_db
    return 10 ** ((kayip - LORA_PL0_DB) / (10 * m.UST))


def sunucu_boyutu(paket):
    """server/kanal.py kodla() ile aynı: sifreli ve imza ham bayt, msgpack."""
    alanlar = dict(paket)
    alanlar["sifreli"] = base64.b64decode(paket["sifreli"])
    alanlar["imza"] = base64.b64decode(paket["imza"])
    return len(msgpack.packb(alanlar))


def ornek_boyutlar(n=500, tohum=1):
    """Hazır mesajlar ve portal benzeri serbest metinlerle uzun ve kısa biçim boyları."""
    rnd = random.Random(tohum)
    anahtar = os.urandom(32)
    uzun, kisa = [], []
    metinler = kisa_sos.KODLAR + ["Babamın bacağı kırık, yürüyemiyor; merdivenden inemiyoruz",
                                  "3. kat, 2 kişi enkaz altında, ses geliyor", "Su ve ilaç lazım, 5 kişiyiz"]
    for i in range(n):
        sayac = 1_765_000_000_000 + i
        gps = {"lat": round(rnd.uniform(39.80, 39.83), 5), "lon": round(rnd.uniform(34.79, 34.83), 5)}
        kaynak = f"d{rnd.randint(1, 84)}"
        p = muhurle({"id": f"{kaynak}-{sayac}", "tur": "SOS", "kaynak": kaynak, "hedef": "merkez", "ttl": 8,
                     "sayac": sayac, "yuk": rnd.choice(metinler), "gps": gps}, anahtar)
        uzun.append(sunucu_boyutu(p))
        kisa.append(len(kisa_sos.kodla(anahtar, "SOS", kaynak, "merkez", 8, sayac, rnd.choice(kisa_sos.KODLAR), gps)))
    return uzun, kisa


def ble_segment(bayt):
    """BLE mesh segment sayısı (segment başına 12 bayt)."""
    return math.ceil((bayt + 4) / 12)


def main():
    uzun, kisa = ornek_boyutlar()
    print(f"Uzun biçim (sunucu paketi, msgpack): ortalama {statistics.mean(uzun):.0f}, en çok {max(uzun)} bayt")
    print(f"Kısa SOS: GPS'li {max(kisa)} bayt, GPS'siz {max(kisa) - 8} bayt\n")
    print("LoRa, 125 kHz, CR 4/5:")
    print(f"  {'SF':>3}{'hassasiyet':>12}{'menzil':>10}{'20 dB':>9}{'38 B süre':>11}{'bekleme':>10}{'222 B süre':>12}")
    for sf in range(7, 13):
        t37, t222 = lora_sure_s(38, sf), lora_sure_s(222, sf)
        print(f"  {sf:>3}{LORA_HASSASIYET[sf]:>9} dBm{lora_menzil_m(sf) / 1000:>8.1f}km{lora_menzil_m(sf, 20) / 1000:>7.1f}km"
              f"{t37 * 1000:>9.0f}ms{t37 * (1 / GOREV_CEVRIMI - 1):>9.0f}s{t222 * 1000:>10.0f}ms")
    print(f"\nBLE: {BLE_SINIR} bayt = {ble_segment(BLE_SINIR)} segment; ortalama paket {ble_segment(statistics.mean(uzun))} segment")


if __name__ == "__main__":
    main()
