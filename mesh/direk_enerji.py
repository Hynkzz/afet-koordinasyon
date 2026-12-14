"""Direk kamerası enerji bütçesi: şebekesiz çalışma süresi, güneş paneli ve akü boyutu.

Direk (Bilgisayar deposunda direk/): 25 m direkte 360° kamera ve Raspberry Pi sınıfı
bilgisayar; bina yıkımını görüntü farkıyla bulur ve olayı merkeze iletir. Deprem şebekeyi
keser; direk aküyle ve güneş paneliyle çalışmalıdır.

Yük değerleri (W):
- Kamera: 12 MP balıkgözü IP kamera, temel 6,5 W; gece kızılötesi aydınlatmayla en çok 13 W
  (Dahua IPC-EBW81242 veri sayfası, 12 V DC).
- Raspberry Pi 5: boşta yaklaşık 2,7 W (Tom's Hardware ölçümü), tam yükte yaklaşık 9 W
  (Jeff Geerling, stress-ng). Tespit kare başına dizüstünde 107 ms; Pi'de 4 kat yavaş varsayıldı.
- Tasarruf modunda Pi gece kapanır, gerçek zaman saatiyle sabah açılır (~0,05 W, Jeff Geerling ölçümü).
- Haberleşme: ESP32 mesh düğümü, bölüm 3.8 akımları, 3,3 V.
- DC-DC dönüştürücü verimi %90.

Güneş: PVGIS 5.3 (Avrupa Komisyonu JRC), Yozgat 39,82 K 34,80 D, SARAH3 2015-2023 aylık
ışınım. Panel 60° eğimle güneye bakar (kış ayları için). Sistem verimi (sıcaklık, kir,
şarj denetleyici, akü gidiş-dönüş) 0,75. Seçilen panel ve akü PVGIS'in şebekesiz sistem
hesabıyla (SHScalc) yıllık olarak denetlenir.

Kullanım:  python direk_enerji.py [--cevrimdisi]
"""

import argparse
import calendar
import json
import math
import statistics
import urllib.parse
import urllib.request
from pathlib import Path

import mesh_sim as m

ENLEM, BOYLAM = 39.82, 34.80
PANEL_EGIM = 60
SISTEM_VERIMI = 0.75
DONUSTURUCU = 0.90
AKU_V = 12.8                    # LiFePO4, 4 hücre
AKU_DOD = 0.80                  # kullanılabilir derinlik
OZERKLIK_SAAT = 72              # güneşsiz dayanma hedefi (düğümlerdeki G10 ile aynı)

KAMERA_W = 6.5
KAMERA_IR_W = 13.0
PI_BOSTA_W = 2.7
PI_YUK_W = 9.0
TESPIT_S = 0.107 * 4            # Pi'de kare başına tespit süresi (varsayım)
PI_KAPALI_W = 0.05              # kapalı, gerçek zaman saati sabah uyandırır (Pi 5, POWER_OFF_ON_HALT=1)
ESP32_V = 3.3

# Modlar: (kare aralığı s, gece kızılötesi açık mı, düğüm modu)
MODLAR = {
    "acil": (2, True, "acil"),            # deprem sonrası ilk günler: sık kare, gece de izleme
    "izleme": (10, True, "dusuk_guc"),    # olağan izleme
    "tasarruf": (10, False, "dusuk_guc"),  # gece kamera kapalı; akü azaldığında
}

ONBELLEK = Path(__file__).resolve().parent.parent / "olcumler" / "pvgis-yozgat.json"
PVGIS = "https://re.jrc.ec.europa.eu/api/v5_3/"


def gun_uzunlugu_saat(ay):
    """Ayın ortasında gün uzunluğu (güneş batımı denklemi)."""
    gun = sum(calendar.monthrange(2021, a)[1] for a in range(1, ay)) + 15
    sapma = math.radians(23.44) * math.sin(2 * math.pi * (284 + gun) / 365)
    x = -math.tan(math.radians(ENLEM)) * math.tan(sapma)
    return 2 * math.degrees(math.acos(max(-1.0, min(1.0, x)))) / 15


def gunluk_enerji_wh(mod, ay):
    aralik, ir, dugum_modu = MODLAR[mod]
    gunduz = gun_uzunlugu_saat(ay)
    gece = 24 - gunduz
    kamera = KAMERA_W * gunduz + (KAMERA_IR_W * gece if ir else 0.0)
    yuk_orani = min(1.0, TESPIT_S / aralik)
    pi_w = PI_BOSTA_W + yuk_orani * (PI_YUK_W - PI_BOSTA_W)
    pi = pi_w * gunduz + (pi_w if ir else PI_KAPALI_W) * gece
    radyo = m.mod_akimi_mA(dugum_modu) / 1000 * ESP32_V * 24
    return (kamera + pi + radyo) / DONUSTURUCU


def pvgis(yol, **param):
    url = PVGIS + yol + "?" + urllib.parse.urlencode({"lat": ENLEM, "lon": BOYLAM, "outputformat": "json", **param})
    with urllib.request.urlopen(url, timeout=60) as yanit:
        return json.load(yanit)


def isinim(cevrimdisi=False):
    """Ay -> (ortalama, en kötü yıl) günlük ışınım, kWh/m², PANEL_EGIM eğimde."""
    if cevrimdisi or ONBELLEK.exists():
        veri = json.loads(ONBELLEK.read_text(encoding="utf-8"))
    else:
        veri = pvgis("MRcalc", selectrad=1, angle=PANEL_EGIM, startyear=2015, endyear=2023)
        ONBELLEK.parent.mkdir(exist_ok=True)
        ONBELLEK.write_text(json.dumps(veri), encoding="utf-8")
    sonuc = {}
    for ay in range(1, 13):
        satir = [x["H(i)_m"] for x in veri["outputs"]["monthly"] if x["month"] == ay]
        gun = calendar.monthrange(2021, ay)[1]
        sonuc[ay] = (statistics.mean(satir) / gun, min(satir) / gun)
    return sonuc


def boyutlandir(mod="acil", gunes=None):
    gunes = gunes or isinim()
    gunluk = {ay: gunluk_enerji_wh(mod, ay) for ay in range(1, 13)}
    # Panel: en kötü yılın en kötü ayında günlük tüketimi karşılasın
    panel = max(gunluk[ay] / (gunes[ay][1] * SISTEM_VERIMI) for ay in range(1, 13))
    ort_w = max(gunluk.values()) / 24
    aku = ort_w * OZERKLIK_SAAT / AKU_DOD
    return {"mod": mod, "gunluk_wh": gunluk, "ortalama_w": ort_w, "panel_wp": panel, "aku_wh": aku,
            "aku_ah": aku / AKU_V}


def shs_denetle(panel_wp, aku_wh, tuketim_wh):
    """PVGIS şebekesiz hesabı: akünün boşaldığı günlerin yüzdesi (yıllık ve aylık)."""
    v = pvgis("SHScalc", peakpower=round(panel_wp), batterysize=round(aku_wh), cutoff=round((1 - AKU_DOD) * 100),
              consumptionday=round(tuketim_wh), angle=PANEL_EGIM, aspect=0)
    aylik = {s["month"]: s for s in v["outputs"]["monthly"]}
    return v["outputs"]["totals"], aylik


def main():
    p = argparse.ArgumentParser(description="Direk kamerası enerji bütçesi")
    p.add_argument("--cevrimdisi", action="store_true", help="yalnızca önbellekteki PVGIS verisi")
    args = p.parse_args()
    gunes = isinim(args.cevrimdisi)
    print(f"Yozgat, {PANEL_EGIM}° eğim, günlük ışınım (kWh/m²): "
          + ", ".join(f"{calendar.month_abbr[a]} {gunes[a][0]:.2f}/{gunes[a][1]:.2f}" for a in (12, 1, 6)))
    for mod in MODLAR:
        b = boyutlandir(mod, gunes)
        aralik_ = max(b["gunluk_wh"].values())
        print(f"{mod:<9} günlük {min(b['gunluk_wh'].values()):.0f}-{aralik_:.0f} Wh, ortalama {b['ortalama_w']:.1f} W, "
              f"panel {b['panel_wp']:.0f} Wp, akü {b['aku_wh']:.0f} Wh ({b['aku_ah']:.0f} Ah), "
              f"yalnız aküyle {b['aku_wh'] * AKU_DOD / b['ortalama_w']:.0f} saat")


if __name__ == "__main__":
    main()
