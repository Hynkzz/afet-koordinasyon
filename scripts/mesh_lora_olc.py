"""29 gerçek toplanma alanıyla mesh teslim ölçümü: yalnız BLE zinciri ve LoRa omurgalı yerleşim.

Her yerleşim için engel 0 / 5 / 10 dB, 3 tohum; düğümlerden merkeze mesaj akışı (mesh_sim.akis_uret).
Teslim = merkeze ulaşan farklı mesaj / gönderilen. Gecikme = gönderimden merkeze varışa, medyan.

Kullanım: .venv/bin/python scripts/mesh_lora_olc.py
"""

import json
import statistics
import sys
import tempfile
from pathlib import Path

KOK = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(KOK / "mesh"))
import mesh_sim as m  # noqa: E402
import yerlesim as y  # noqa: E402

YUKLER = ((30, 10.0), (150, 2.0))   # (mesaj, aralık sn): sunucudaki sim kaynağının akışı ve yoğun akış
BANTLAR = (("868,0-868,6 MHz, %1, 25 mW, 3 kanal", 0.01, 14.0, 3), ("869,4-869,65 MHz, %10, 100 mW, 1 kanal", 0.10, 20.0, 1))
TOHUMLAR = (1, 2, 3)


def olc(geojson, engel_db, mesaj, aralik_s):
    with tempfile.NamedTemporaryFile("w", suffix=".geojson", delete=False, encoding="utf-8") as f:
        json.dump(geojson, f)
    dugumler = m.yerlesim_oku(f.name)
    Path(f.name).unlink()
    teslim, gecikme = [], []
    for tohum in TOHUMLAR:
        paketler, _ = m.akis_uret(dugumler=[m.Dugum(d.kimlik, d.x, d.y, lat=d.lat, lon=d.lon, lora=d.lora)
                                            for d in dugumler],
                                  engel_db=engel_db, sos_sayisi=mesaj, aralik_s=aralik_s, ttl=16, tohum=tohum,
                                  anahtar=bytes(32), sayac_tabani=0)
        teslim.append(len(paketler) / mesaj)
        # sayac_tabani=0 iken sayaç gönderim anının mikrosaniyesi
        gecikme.extend(p["t_s"] - p["paket"]["sayac"] / 1e6 for p in paketler)
    return statistics.mean(teslim), min(teslim), max(teslim), statistics.median(gecikme) if gecikme else None


def main():
    siginaklar = json.loads((KOK / "data" / "siginaklar.geojson").read_text(encoding="utf-8"))
    merkez = [34.808, 39.8195]
    print(f"{len(siginaklar['features'])} toplanma alanı, merkez {merkez}, {len(TOHUMLAR)} tohum, TTL 16")
    yerlesimler = [("Yalnız BLE zinciri", None, None)] + [(f"LoRa omurga ({bant}), BLE ≤ {esik:.0f} m", esik, (gc, dbm, kanal))
                                                       for esik in (600.0, 900.0) for bant, gc, dbm, kanal in BANTLAR]
    for mesaj, aralik in YUKLER:
        print(f"\n{mesaj} mesaj, {aralik} sn arayla. Hücre: teslim ortalaması (en az–en çok), gecikme medyanı\n")
        print("| Yerleşim | Düğüm | 0 dB | 5 dB | 10 dB |")
        print("|---|---|---|---|---|")
        for ad, esik, bant in yerlesimler:
            geo, ozet = y.yerlestir(siginaklar, merkez=merkez, ble_en_cok_m=esik)
            if bant:
                m.LORA_GOREV_CEVRIMI, m.LORA_TX_DBM, m.LORA_KANAL = bant
            hucreler = []
            for engel in (0.0, 5.0, 10.0):
                ort, en_az, en_cok, medyan = olc(geo, engel, mesaj, aralik)
                hucreler.append(f"%{ort * 100:.1f} ({en_az * 100:.0f}–{en_cok * 100:.0f}), {medyan:.2f} sn")
            print(f"| {ad} | {ozet['dugum']} | " + " | ".join(hucreler) + " |")


if __name__ == "__main__":
    main()
