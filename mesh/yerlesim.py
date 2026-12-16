"""Mesh düğüm yerleşimi: sığınakları merkeze bağlayan ESP32 aktarıcı zinciri.

Yöntem:
1. Tasarım menzili bağlantı bütçesinden: tek atlamada en az %95 alım için ortalama RSSI,
   alıcı hassasiyetinin 1,645·σ üstünde olmalı (σ: log-normal gölgeleme). Tasarım engel kaybı
   5 dB (sokak direğinde ağaç, araç, insan kalabalığı); 0 dB'ye göre seyrek yerleşim 10 dB'de
   teslimin %65'e düştüğü görüldüğü için (olcumler/eee-yerlesim-*.md).
2. Sığınaklar ve merkez en küçük yayılan ağaçla (Prim) bağlanır.
3. Ağacın her kenarına aralık en çok menzil/2 olacak şekilde aktarıcı düğüm konur. Böylece
   her düğüm iki komşusunu birden duyar; zincirde bir düğüm bozulsa da ağ kopmaz.

Çıktı Bilgisayar deposundaki data/dugumler.geojson biçimindedir (shared/dugum.schema.json).
Mevcut dosyadaki kamera ve mikrofon noktaları korunur.

Sınırlar: kenarlar düz çizgidir, sokak ağına oturtulmaz; gerçek kurulumda her nokta en
yakın direğe kaydırılır. Sığınak verisi İnşaat'tan gelince betik yeniden çalıştırılır.

Kullanım:
  python yerlesim.py --siginaklar siginaklar.geojson --mevcut dugumler.geojson --cikti dugumler.geojson
"""

import argparse
import json
import math
from pathlib import Path

import mesh_sim as m

Z_95 = 1.645  # tek taraflı %95 için standart normal değer


TASARIM_ENGEL_DB = 5.0
# Bundan uzun kenarda BLE zinciri kurulmaz. 29 gerçek toplanma alanı 6 km'ye yayılınca zincir 100 atlamayı
# aşıyor, TTL 16 ile merkeze varamıyor (olcumler/mesh-lora-omurga-2026-12-16.md). 600 m ~ 11 aktarıcı.
BLE_EN_COK_M = 600.0


def tasarim_menzili_m(engel_db=TASARIM_ENGEL_DB, hedef_pdr=0.95):
    """Ortalama RSSI'nin hassasiyetin Z·σ üstünde kaldığı en uzak mesafe (log-mesafe modeli)."""
    z = {0.95: Z_95, 0.5: 0.0}.get(hedef_pdr, Z_95)
    izin_verilen_kayip = m.TX_DBM - (m.SENS_DBM + z * m.GOLGE_DB) - engel_db
    return 10 ** ((izin_verilen_kayip - m.PL0_DB) / (10 * m.UST))


def mesafe_m(a, b):
    """İki [boylam, enlem] noktası arası (haversine), metre."""
    lon1, lat1, lon2, lat2 = map(math.radians, (*a, *b))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * 6_371_000 * math.asin(math.sqrt(h))


def en_kucuk_agac(noktalar):
    """Prim: ilk noktadan başlayıp her adımda ağaca en yakın noktayı ekler. Kenarlar (i, j)."""
    agacta, kenarlar = {0}, []
    while len(agacta) < len(noktalar):
        i, j = min(((i, j) for i in agacta for j in range(len(noktalar)) if j not in agacta),
                   key=lambda k: mesafe_m(noktalar[k[0]], noktalar[k[1]]))
        agacta.add(j)
        kenarlar.append((i, j))
    return kenarlar


def nokta(lon, lat, ozellik):
    return {"type": "Feature", "geometry": {"type": "Point", "coordinates": [round(lon, 6), round(lat, 6)]},
            "properties": ozellik}


def yerlestir(siginaklar, merkez=None, menzil_m=None, mevcut=None, ble_en_cok_m=BLE_EN_COK_M):
    """siginaklar: siginak.schema.json FeatureCollection. merkez: [boylam, enlem]; verilmezse kapasitesi en
    büyük sığınak. ble_en_cok_m: bundan uzun ağaç kenarına aktarıcı konmaz; o uç LoRa ile bağlanır ve
    her sığınak LoRa ağ geçidi olur. None: her kenar BLE zinciri (eski yerleşim).
    Dönüş: dugum.schema.json FeatureCollection ve özet sözlüğü."""
    menzil_m = menzil_m or tasarim_menzili_m()
    aralik = menzil_m / 2
    sig = siginaklar["features"]
    if merkez is None:
        merkez = max(sig, key=lambda f: f["properties"].get("kapasite", 0))["geometry"]["coordinates"]
    noktalar = [list(merkez)] + [f["geometry"]["coordinates"] for f in sig]
    ozellik = dict(tur="dugum", menzil_m=round(menzil_m), kaynak="hesap")

    lora = {"lora": True} if ble_en_cok_m else {}
    features = [nokta(*merkez, {"id": m.MERKEZ, **ozellik, "rol": "merkez", "ad": "Koordinasyon merkezi", **lora})]
    for k, f in enumerate(sig, start=1):
        features.append(nokta(*f["geometry"]["coordinates"],
                              {"id": f"d{k}", **ozellik, "rol": "siginak", "ad": f["properties"].get("ad"), **lora}))
    no = len(sig)
    toplam_kenar = 0.0
    lora_kenar = 0
    for i, j in en_kucuk_agac(noktalar):
        a, b = noktalar[i], noktalar[j]
        uzunluk = mesafe_m(a, b)
        if ble_en_cok_m and uzunluk > ble_en_cok_m:
            lora_kenar += 1
            continue
        toplam_kenar += uzunluk
        parca = max(1, math.ceil(uzunluk / aralik))
        for s in range(1, parca):
            t = s / parca
            no += 1
            features.append(nokta(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t,
                                  {"id": f"d{no}", **ozellik, "rol": "aktarici"}))
    aktarici = no - len(sig)
    for f in (mevcut or {}).get("features", []):
        if f["properties"].get("tur") in ("kamera", "mikrofon"):
            features.append(f)
    ozet = {"menzil_m": menzil_m, "aralik_m": aralik, "siginak": len(sig), "aktarici": aktarici,
            "dugum": len(sig) + aktarici + 1, "kenar_km": toplam_kenar / 1000, "merkez": merkez,
            "lora_kenar": lora_kenar,
            "lora_en_uzak_m": max(mesafe_m(merkez, f["geometry"]["coordinates"]) for f in sig) if lora else 0}
    return {"type": "FeatureCollection", "features": features}, ozet


def yaz(yol, geojson):
    """Bir satırda bir nokta; Bilgisayar deposundaki dosyanın biçimi."""
    satirlar = [json.dumps(f, ensure_ascii=False) for f in geojson["features"]]
    Path(yol).write_text('{\n  "type": "FeatureCollection",\n  "features": [\n    '
                         + ",\n    ".join(satirlar) + "\n  ]\n}\n", encoding="utf-8")


def main():
    p = argparse.ArgumentParser(description="Mesh düğüm yerleşimi")
    p.add_argument("--siginaklar", required=True, help="siginak.schema.json GeoJSON")
    p.add_argument("--mevcut", help="kamera ve mikrofon noktaları alınacak dugumler.geojson")
    p.add_argument("--merkez", help="boylam,enlem; verilmezse en büyük sığınak")
    p.add_argument("--cikti", default="dugumler.geojson")
    args = p.parse_args()
    siginaklar = json.loads(Path(args.siginaklar).read_text(encoding="utf-8"))
    mevcut = json.loads(Path(args.mevcut).read_text(encoding="utf-8")) if args.mevcut else None
    merkez = [float(v) for v in args.merkez.split(",")] if args.merkez else None
    geojson, ozet = yerlestir(siginaklar, merkez=merkez, mevcut=mevcut)
    yaz(args.cikti, geojson)
    print(f"Tasarım menzili {ozet['menzil_m']:.0f} m (%95 alım, {TASARIM_ENGEL_DB:.0f} dB engel), aralık {ozet['aralik_m']:.0f} m")
    print(f"{ozet['siginak']} sığınak + {ozet['aktarici']} aktarıcı + merkez = {ozet['dugum']} düğüm, "
          f"BLE zinciri {ozet['kenar_km']:.2f} km, LoRa ile bağlanan kenar {ozet['lora_kenar']}, "
          f"merkeze en uzak geçit {ozet['lora_en_uzak_m']:.0f} m. Yazıldı: {args.cikti}")


if __name__ == "__main__":
    main()
