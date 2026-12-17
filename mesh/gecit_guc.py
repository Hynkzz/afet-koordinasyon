"""Toplanma alanlarındaki LoRa ağ geçitlerinin güç bütçesi (ESP32 + SX1276).

Geçit hem BLE mesh'i dinler (ESP32) hem de merkeze LoRa ile iletir (SX1276). Normal düğümden farkı SX1276'nın
alım ve iletim akımı. Geçitler birbirinin LoRa iletimini duyup vazgeçtiği için (mesh_sim.lora_ilet) acil
modda LoRa alıcısı da sürekli açık kabul edildi.

Kaynaklar:
  SX1276/77/78/79 Datasheet Rev. 7 (Semtech):
    s. 14 güç tüketimi tablosu: iletim +20 dBm (PA_BOOST) 120 mA, +17 dBm 87 mA; uyku 0,2 µA
    s. 19 Tablo 10: LoRa alım, bant 1 (862-1020 MHz), BW 125 kHz, 10,3 mA
    s. 83: PA_BOOST +17 dBm'e kadar sürekli, +20 dBm'e kadar görev çevrimli çalışır
    s. 84 Tablo 36: +20 dBm'de iletim görev çevrimi en çok %1 (VSWR ≤ 3:1)
  ESP32 akımları: mesh_sim.py (ESP32 Series Datasheet v5.3), düşük güç 11,7 mA, acil 97 mA.
  Güneş: PVGIS 5.3 aylık ışınım, önbellek olcumler/pvgis-yozgat.json (direk_enerji.isinim).

Varsayımlar: pil 3,7 V Li-ion, 3,3 V'a doğrusal regülatörle inilir (pil akımı = yük akımı); regülatör
boşta akımı ihmal edildi. Kullanım: python mesh/gecit_guc.py [--cikti olcumler/...md]
"""

import argparse
import random
import statistics
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import direk_enerji as de  # noqa: E402
import kanal_butcesi as kb  # noqa: E402
import mesh_sim as m  # noqa: E402

KOK = Path(__file__).resolve().parents[1]

SX_RX_MA = 10.3                       # s. 19, Tablo 10, bant 1, 125 kHz
SX_TX_MA = {20: 120.0, 17: 87.0}      # s. 14, PA_BOOST
SX_UYKU_MA = 0.0002                   # s. 14
SX_20DBM_GOREV_CEVRIMI = 0.01         # s. 84, Tablo 36
LORA_DUSUK_GUC_DINLEME = 0.10         # düşük güçte LoRa alıcısı da BLE gibi zamanın %10'u açık
PIL_V = 3.7
HEDEF_SAAT = 72                       # G10: düşük güçte en az 72 saat; acilde de hedef alındı


def sayi(x, basamak):
    # Rapor Türkçe: ondalık virgül, binlik nokta.
    return f"{x:,.{basamak}f}".translate(str.maketrans(",.", ".,"))


def gecit_akimi_mA(mod, tx_orani, tx_dbm=20):
    """Geçidin ortalama akımı. tx_orani: zamanın LoRa iletiminde geçen kesri."""
    esp = m.mod_akimi_mA(mod)
    dinleme = 1.0 if mod == "acil" else LORA_DUSUK_GUC_DINLEME
    rx = min(dinleme, 1 - tx_orani)
    uyku = max(0.0, 1 - tx_orani - rx)
    return esp + tx_orani * SX_TX_MA[tx_dbm] + rx * SX_RX_MA + uyku * SX_UYKU_MA


def gecit_yukleri(dugumler, mesaj, aralik_s, engel_db=5.0, tohumlar=(1, 2, 3)):
    """Simülasyonda her geçidin LoRa iletim oranı (iletim süresi / akış süresi).

    akis_uret çalışırken mesh_sim.lora_ilet yakalanır; paketi duyan geçitlerden rastgele beklemesi ilk biten
    iletir (lora_ilet ile aynı kural). Beklemeler burada ayrıca çekildiği için hangi geçidin ilettiği
    simülasyondakiyle birebir aynı değil; oranlar yaklaşık. Dönüş: tüm tohumlardaki geçit oranları ve geçit sayısı.
    """
    asil = m.lora_ilet
    oranlar, gecit_sayisi = [], 0
    for tohum in tohumlar:
        yakalanan = {}

        def yakala(sim, engel=0.0):
            yakalanan["sim"] = sim
            return asil(sim, engel)

        m.lora_ilet = yakala
        try:
            m.akis_uret(dugumler=[m.Dugum(d.kimlik, d.x, d.y, lat=d.lat, lon=d.lon, lora=d.lora) for d in dugumler],
                        engel_db=engel_db, sos_sayisi=mesaj, aralik_s=aralik_s, ttl=16, tohum=tohum,
                        anahtar=bytes(32), sayac_tabani=0)
        finally:
            m.lora_ilet = asil
        sim = yakalanan["sim"]
        rnd = random.Random(tohum)
        ilk = {}
        for z, paket, g in sim.gecide_ulasan:
            bas = z + rnd.uniform(0, m.LORA_BEKLEME_S)
            if paket["id"] not in ilk or bas < ilk[paket["id"]][0]:
                ilk[paket["id"]] = (bas, paket, g)
        sure = defaultdict(float)
        for _, paket, g in ilk.values():
            sure[g] += kb.lora_sure_s(kb.sunucu_boyutu(paket), m.LORA_SF)
        akis_s = mesaj * aralik_s
        gecit_sayisi = len(sim.gecitler)
        oranlar.extend(sure.get(g, 0.0) / akis_s for g in sim.gecitler)
    return oranlar, gecit_sayisi


def lora_teslim(dugumler, tx_dbm, engel_db, mesaj=30, aralik_s=10.0, tohumlar=(1, 2, 3)):
    """Verici gücü değişince merkeze teslim oranı (ortalama, en az)."""
    eski = m.LORA_TX_DBM
    m.LORA_TX_DBM = tx_dbm
    try:
        oran = []
        for tohum in tohumlar:
            p, _ = m.akis_uret(dugumler=[m.Dugum(d.kimlik, d.x, d.y, lat=d.lat, lon=d.lon, lora=d.lora)
                                         for d in dugumler],
                               engel_db=engel_db, sos_sayisi=mesaj, aralik_s=aralik_s, ttl=16, tohum=tohum,
                               anahtar=bytes(32), sayac_tabani=0)
            oran.append(len(p) / mesaj)
    finally:
        m.LORA_TX_DBM = eski
    return statistics.mean(oran), min(oran)


def lora_pay_db(tx_dbm, mesafe_m, engel_db):
    """En uzak geçitte ortalama alım gücünün hassasiyetin üstündeki payı (dB)."""
    import math
    kayip = kb.LORA_PL0_DB + 10 * m.UST * math.log10(mesafe_m) + engel_db
    return tx_dbm - kayip - kb.LORA_HASSASIYET[m.LORA_SF]


def gunes_paneli_wp(akim_mA, gunes=None):
    """En kötü ayın en kötü yılında günlük tüketimi karşılayan panel (Wp), direk_enerji ile aynı yöntem."""
    gunes = gunes or de.isinim(cevrimdisi=True)
    gunluk_wh = akim_mA / 1000 * PIL_V * 24
    en_kotu = min(g[1] for g in gunes.values())
    return gunluk_wh, gunluk_wh / (en_kotu * de.SISTEM_VERIMI)


def rapor(dugum_yolu=KOK / "data" / "dugumler.geojson"):
    dugumler = m.yerlesim_oku(dugum_yolu)
    gecitler = [d for d in dugumler if d.lora and d.kimlik != m.MERKEZ]
    merkez = next(d for d in dugumler if d.kimlik == m.MERKEZ)
    en_uzak = max(((d.x - merkez.x) ** 2 + (d.y - merkez.y) ** 2) ** 0.5 for d in gecitler)
    T = kb.lora_sure_s(180, m.LORA_SF)
    sat = []
    yaz = sat.append

    yaz("# LoRa ağ geçidi güç bütçesi\n")
    yaz("Betik: `python mesh/gecit_guc.py`. Yerleşim: `data/dugumler.geojson` "
        f"({len(dugumler)} düğüm, {len(gecitler)} geçit, merkeze en uzak geçit {sayi(en_uzak, 0)} m).\n")
    yaz("Geçit = ESP32 (BLE mesh) + SX1276 (LoRa, SF8, 869,40–869,65 MHz). Akımlar SX1276 Rev. 7 "
        "(s. 14, 19, 83, 84) ve ESP32 v5.3'ten. Pil 3,7 V Li-ion, doğrusal regülatör.\n")

    yaz("## 1. Veri sayfası sınırı: +20 dBm'de %1\n")
    yaz("SX1276'nın PA_BOOST çıkışı +17 dBm'e kadar sürekli, +20 dBm'de yalnız görev çevrimli çalışır "
        "(s. 83); +20 dBm'de iletim görev çevrimi en çok %1'dir (s. 84, Tablo 36). Bant (869,40–869,65 MHz) "
        "%10'a izin verse de geçit 20 dBm'de %1'i aşmamalı. 180 baytlık paket SF8'de "
        f"{sayi(T * 1000, 0)} ms: %1 ile geçit saatte en çok {sayi(0.01 * 3600 / T, 0)}, %10 ile {sayi(0.10 * 3600 / T, 0)} paket iletir.\n")

    yaz("## 2. Geçitlerin iletim oranı (simülasyon, 5 dB engel, 3 tohum)\n")
    yaz("| Akış | Geçit başına ortalama | En yüklü geçit | %1'i aşan geçit |")
    yaz("|---|---|---|---|")
    yuk = {}
    for ad, mesaj, aralik in (("Sunucu sim kaynağı: 30 mesaj, 10 sn arayla", 30, 10.0),
                              ("Yoğun: 150 mesaj, 2 sn arayla", 150, 2.0)):
        oran, n = gecit_yukleri(dugumler, mesaj, aralik)
        asan = sum(o > SX_20DBM_GOREV_CEVRIMI for o in oran) / len(oran)
        yuk[mesaj] = (max(oran), asan)
        yaz(f"| {ad} | %{sayi(statistics.mean(oran) * 100, 2)} | %{sayi(max(oran) * 100, 1)} | %{sayi(asan * 100, 0)} |")
    yaz("")
    yaz(f"Normal akışta en yüklü geçit %{sayi(yuk[30][0] * 100, 1)}, %1'in altında. Yoğun akışta geçitlerin "
        f"%{sayi(yuk[150][1] * 100, 0)}'ı %1'i aşıyor (en yüklü %{sayi(yuk[150][0] * 100, 1)}): 20 dBm'de bu geçitler "
        "veri sayfası dışında çalışır ya da susmak zorunda kalır.\n")

    yaz("## 3. Öneri: geçit 17 dBm (50 mW)\n")
    yaz("17 dBm'de PA_BOOST sürekli çalışabilir, bandın %10 sınırı geçerli olur. Bedeli 3 dB daha az bağlantı payı "
        "ve iletimde 120 yerine 87 mA. Merkeze en uzak geçitte ortalama alım gücünün hassasiyet (−128 dBm) "
        "üstündeki payı:\n")
    yaz("| Engel | 20 dBm | 17 dBm | Teslim 20 dBm (ort., en az) | Teslim 17 dBm (ort., en az) |")
    yaz("|---|---|---|---|---|")
    for engel in (0.0, 5.0, 10.0):
        t20 = lora_teslim(dugumler, 20.0, engel)
        t17 = lora_teslim(dugumler, 17.0, engel)
        yaz(f"| {sayi(engel, 0)} dB | {sayi(lora_pay_db(20, en_uzak, engel), 1)} dB | {sayi(lora_pay_db(17, en_uzak, engel), 1)} dB | "
            f"%{sayi(t20[0] * 100, 1)}, %{sayi(t20[1] * 100, 0)} | %{sayi(t17[0] * 100, 1)}, %{sayi(t17[1] * 100, 0)} |")
    yaz("")
    yaz("Teslim: sunucu sim kaynağının akışı (30 mesaj, 10 sn arayla), 3 tohum. Gölgeleme σ 4 dB olduğu için "
        "10 dB'lik pay %99'dan fazla alım demek.\n")

    yaz("## 4. Geçidin ortalama akımı ve pil ömrü\n")
    yaz("| Mod | LoRa iletim oranı | Akım (17 dBm) | Akım (20 dBm) | 2000 mAh | 72 saat için pil |")
    yaz("|---|---|---|---|---|---|")
    senaryolar = [("dusuk_guc", 0.0, "yok (yalnız dinleme)"), ("dusuk_guc", 0.01, "%1"),
                  ("acil", 0.0, "yok (yalnız dinleme)"), ("acil", 0.01, "%1"), ("acil", 0.10, "%10 (bant sınırı)")]
    sonuc = {}
    for mod, f, ad in senaryolar:
        a17 = gecit_akimi_mA(mod, f, 17)
        a20 = gecit_akimi_mA(mod, f, 20) if f <= SX_20DBM_GOREV_CEVRIMI else None
        sonuc[(mod, f)] = a17
        a20y = f"{sayi(a20, 1)} mA" if a20 else "izinli değil"
        yaz(f"| {m.MOD_ADLARI[mod]} | {ad} | {sayi(a17, 1)} mA | {a20y} | {sayi(m.PIL_MAH / a17, 0)} saat | "
            f"{sayi(a17 * HEDEF_SAAT / 1000, 1)} Ah |")
    yaz("")
    yaz(f"Karşılaştırma: normal düğüm düşük güçte {sayi(m.mod_akimi_mA('dusuk_guc'), 1)} mA, acilde "
        f"{sayi(m.mod_akimi_mA('acil'), 0)} mA. Geçidin ek yükü acilde çoğunlukla sürekli LoRa dinleme (10,3 mA); "
        "iletim %10'a çıksa bile ~8 mA ekler. Asıl tüketici yine ESP32'nin sürekli BLE dinlemesi.\n")

    yaz("## 5. Boyutlandırma\n")
    gunes = de.isinim(cevrimdisi=True)
    en_kotu_ay = min(gunes, key=lambda a: gunes[a][1])
    acil = gecit_akimi_mA("acil", 0.10, 17)
    wh, wp = gunes_paneli_wp(acil, gunes)
    aku_ah = acil * HEDEF_SAAT / 1000
    yaz(f"En kötü durum (acil, %10 iletim, 17 dBm): {sayi(acil, 1)} mA, günde {sayi(wh, 1)} Wh.\n")
    yaz(f"- **Pil:** 72 saat için {sayi(aku_ah, 1)} Ah → 3,7 V **10 Ah** Li-ion paket (ör. 3 × 18650 3,5 Ah paralel). "
        "Düğümlerdeki 2000 mAh geçide yetmez: acilde ~18 saat.")
    yaz(f"- **Güneş paneli:** en kötü ay ({en_kotu_ay}. ay, en kötü yıl {sayi(gunes[en_kotu_ay][1], 2)} kWh/m²/gün), "
        f"sistem verimi {sayi(de.SISTEM_VERIMI, 2)}: {sayi(wp, 1)} Wp → **{next(x for x in (5, 10, 15, 20, 30, 50) if x >= wp)} Wp** panel ve şarj denetleyicisi. "
        "Toplanma alanları açık alan olduğu için panel gölgesiz konabilir.")
    dusuk = gecit_akimi_mA("dusuk_guc", 0.01, 17)
    yaz(f"- Panelle geçit acil modda da süresiz çalışır; panelsiz 10 Ah ile acilde {sayi(10_000 / acil / 24, 1)} gün, "
        f"düşük güçte {sayi(10_000 / dusuk / 24, 0)} gün.\n")
    yaz("Sınırlar: regülatör ve şarj denetleyicisi boşta akımları, soğukta pil kapasite kaybı ve anten/kablo "
        "kayıpları hesaba katılmadı. Donanım ölçümü yok; değerler veri sayfası tipik değerleri.")
    return "\n".join(sat) + "\n"


def main():
    p = argparse.ArgumentParser(description="LoRa ağ geçidi güç bütçesi")
    p.add_argument("--dugumler", default=KOK / "data" / "dugumler.geojson")
    p.add_argument("--cikti", help="markdown dosyası; verilmezse ekrana")
    a = p.parse_args()
    metin = rapor(Path(a.dugumler))
    if a.cikti:
        Path(a.cikti).write_text(metin, encoding="utf-8")
        print(f"Yazıldı: {a.cikti}")
    else:
        print(metin)


if __name__ == "__main__":
    main()
