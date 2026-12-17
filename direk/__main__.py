"""Sanal direk kamerasi: kurulumu yapar, her karede binalari izler, degisen binayi sunucuya bildirir.

Gercek kamera yok; kareler direk.goruntu ile uretilir. Hangi binanin yikildigini yalnizca goruntu
uretimi bilir (sunucudaki /api/sim/binalar, senaryodan beslenir); tespit tarafi yalnizca kareye bakar.
  python -m direk --sunucu http://127.0.0.1:8000 --kare
"""
import argparse
import base64
import json
import logging
import time
import urllib.request
from datetime import datetime
from pathlib import Path

import numpy as np

from direk.geometri import Direk, gor
from direk.goruntu import enkaz_carpani, uret
from direk.tespit import Tespitci, kur

KOK = Path(__file__).resolve().parents[1]
log = logging.getLogger("direk")
KARE_GENISLIK = 1280
DIREK_GENISLIK = 2048
DIREK_YUKSEKLIK = 512


def islenmeli(no: int, son_no: int | None, sarsinti: bool) -> bool:
    return not sarsinti and no != son_no


def istek(sunucu: str, yol: str, veri: dict | None = None) -> dict:
    govde = json.dumps(veri, ensure_ascii=False).encode() if veri is not None else None
    r = urllib.request.Request(sunucu.rstrip("/") + yol, govde, {"Content-Type": "application/json"})
    with urllib.request.urlopen(r, timeout=2) as cevap:
        return json.load(cevap)


def kare_jpeg(kare: np.ndarray, kurulum, bildirilen: dict[int, str], yangin=None) -> str:
    import cv2  # yalnizca panele kare gonderilirken gerekir

    bgr = cv2.cvtColor(kare, cv2.COLOR_RGB2BGR)
    olcek = KARE_GENISLIK / bgr.shape[1]
    bgr = cv2.resize(bgr, (KARE_GENISLIK, int(bgr.shape[0] * olcek)))
    yuk, gen = bgr.shape[:2]
    durumlar = {s: d for s, d in bildirilen.items() if d != "normal"}
    if yangin:
        # Ham model kutulari ince: alev kirmizi, duman gri; bina kutusu yalnizca tespit kesinlesince.
        for k in yangin.son_kutular:
            renk = (60, 60, 230) if k["sinif"] == 2 else (170, 170, 170)
            x1, x2 = int(k["x1"] * olcek), int((k["x1"] + k["genislik"]) * olcek)
            cv2.rectangle(bgr, (x1, int(k["y1"] * olcek)), (x2, int(k["y2"] * olcek)), renk, 1)
        for sira in yangin.bildirilen:
            durumlar[sira] = (durumlar.get(sira, "") + " yangin").strip()
    for sira, durum in durumlar.items():
        k = kurulum.binalar[sira]["kutu"]
        if not k:
            continue
        renk = (40, 150, 240) if durum == "hasarli" else (60, 60, 230)
        x, y = int(k["x"] * gen), int(k["y"] * yuk)
        cv2.rectangle(bgr, (x, y), (x + int(k["w"] * gen), y + int(k["h"] * yuk)), renk, 2)
        cv2.putText(bgr, kurulum.binalar[sira]["kimlik"] + (" yangin" if "yangin" in durum else ""), (x, max(y - 4, 12)),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.45, renk, 1, cv2.LINE_AA)
    _, jpeg = cv2.imencode(".jpg", bgr, [cv2.IMWRITE_JPEG_QUALITY, 70])
    return base64.b64encode(jpeg.tobytes()).decode()


def bildir(sunucu: str, ad: str, degisimler: list[dict]) -> None:
    for d in degisimler:
        log.info("Bina %s: %s (guven %.2f, gorunen %%%d)", d["kimlik"], d["durum"], d["guven"],
                 round(d["gorunurluk"] * 100))
        istek(sunucu, "/api/bina", {"bina_id": d["kimlik"], "durum": d["durum"], "guven": d["guven"],
                                    "gorunurluk": d["gorunurluk"], "kaynak": ad,
                                    "zaman": datetime.now().astimezone().isoformat()})


def kare_cek(sunucu: str, ad: str) -> dict | None:
    try:
        return istek(sunucu, f"/api/sahne/kare/{ad}")
    except OSError:
        return None


def sarsinti_cek(sunucu: str) -> bool:
    try:
        return istek(sunucu, "/api/sahne/durum").get("sarsinti", False)
    except OSError:
        return False


def jpeg_coz(jpeg_b64: str) -> np.ndarray:
    import cv2
    veri = base64.b64decode(jpeg_b64)
    dizi = np.frombuffer(veri, dtype=np.uint8)
    bgr = cv2.imdecode(dizi, cv2.IMREAD_COLOR)
    return cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)


def sahne_kurulum(secim, direk: Direk, binalar_geojson: dict):
    log.info("Sahne modu: kareler bekleniyor (%s)...", secim.ad)
    referans_kareler = []
    son_no = None
    sarsinti_loglandi = False

    while len(referans_kareler) < secim.referans_kare:
        kare_veri = kare_cek(secim.sunucu, secim.ad)
        if kare_veri is None:
            time.sleep(secim.aralik)
            continue
        sarsinti = sarsinti_cek(secim.sunucu)
        if sarsinti:
            if not sarsinti_loglandi:
                log.warning("Sarsinti basladi, referans bekleniyor...")
                sarsinti_loglandi = True
            time.sleep(secim.aralik)
            continue
        if sarsinti_loglandi:
            log.info("Sarsinti bitti, referans toplaniyor...")
            sarsinti_loglandi = False
        if islenmeli(kare_veri["no"], son_no, sarsinti):
            son_no = kare_veri["no"]
            kare = jpeg_coz(kare_veri["jpeg"])
            if kare.shape[:2] != (DIREK_YUKSEKLIK, DIREK_GENISLIK):
                log.warning("Kare boyutu uyusmuyor, yeniden boyutlandiriliyor: %s -> %s",
                            kare.shape[:2], (DIREK_YUKSEKLIK, DIREK_GENISLIK))
                import cv2
                kare = cv2.resize(kare, (DIREK_GENISLIK, DIREK_YUKSEKLIK))
            referans_kareler.append(kare.astype(np.float32))
            log.info("Referans kare %d/%d alindi (no=%d)", len(referans_kareler), secim.referans_kare, son_no)

    referans_ort = np.mean(referans_kareler, axis=0)
    kurulum = kur(direk, binalar_geojson, referans=referans_ort)
    izlenen = sum(b["piksel"] >= 200 for b in kurulum.binalar)
    log.info("Kurulum: menzilde %d bina, %d bina izleniyor", len(kurulum.liste), izlenen)
    tespitci = Tespitci(kurulum)
    sira_no = {p.kimlik: i for i, p in enumerate(kurulum.liste)}
    return kurulum, tespitci, sira_no


def sahne_dongu(secim, direk: Direk, kurulum, tespitci, sira_no: dict, yangin=None):
    son_no = None
    sarsinti_loglandi = False
    while True:
        kare_veri = kare_cek(secim.sunucu, secim.ad)
        if kare_veri is None:
            time.sleep(secim.aralik)
            continue
        sarsinti = sarsinti_cek(secim.sunucu)
        if sarsinti:
            if not sarsinti_loglandi:
                log.warning("Sarsinti basladi, isleme durduruldu")
                sarsinti_loglandi = True
            time.sleep(secim.aralik)
            continue
        if sarsinti_loglandi:
            log.info("Sarsinti bitti, isleme devam ediliyor")
            sarsinti_loglandi = False
        if not islenmeli(kare_veri["no"], son_no, sarsinti):
            time.sleep(secim.aralik)
            continue
        son_no = kare_veri["no"]
        kare = jpeg_coz(kare_veri["jpeg"])
        if kare.shape[:2] != (DIREK_YUKSEKLIK, DIREK_GENISLIK):
            log.warning("Kare boyutu uyusmuyor, yeniden boyutlandiriliyor: %s -> %s",
                        kare.shape[:2], (DIREK_YUKSEKLIK, DIREK_GENISLIK))
            import cv2
            kare = cv2.resize(kare, (DIREK_GENISLIK, DIREK_YUKSEKLIK))
        if yangin:
            yanan = yangin.isle(kare)
            degisimler = tespitci.isle(kare, yangin.ortu()) + yanan
        else:
            degisimler = tespitci.isle(kare)
        if degisimler:
            bildir(secim.sunucu, secim.ad, degisimler)
        if secim.kare:
            istek(secim.sunucu, "/api/kamera/kare", {"jpeg": kare_jpeg(kare, kurulum, tespitci.bildirilen, yangin),
                                                     "kutular": [], "kaynak": secim.ad})
        time.sleep(secim.aralik)


def sentetik_dongu(secim, direk: Direk, binalar_geojson: dict):
    kurulum = kur(direk, binalar_geojson)
    izlenen = sum(b["piksel"] >= 200 for b in kurulum.binalar)
    log.info("Kurulum: menzilde %d bina, %d bina izleniyor", len(kurulum.liste), izlenen)
    tespitci = Tespitci(kurulum)
    sira_no = {p.kimlik: i for i, p in enumerate(kurulum.liste)}

    rng = np.random.default_rng()
    dunya, gorus = None, None
    while True:
        try:
            yikik = {sira_no[k] for k in istek(secim.sunucu, "/api/sim/binalar")["yikik"] if k in sira_no}
        except OSError as hata:
            log.warning("Sunucuya ulasilamadi: %s", hata)
            time.sleep(secim.aralik)
            continue
        if yikik != dunya:
            dunya = yikik
            gorus = gor(direk, kurulum.liste, {s: enkaz_carpani(direk.genislik, s) for s in yikik})
        # Gun icindeki isik degisimi ve bulut: tespit bunu yikim sanmamali.
        kare = uret(gorus, isik=rng.uniform(0.85, 1.15), yikik=yikik)
        degisimler = tespitci.isle(kare)
        if degisimler:
            bildir(secim.sunucu, secim.ad, degisimler)
        if secim.kare:
            istek(secim.sunucu, "/api/kamera/kare", {"jpeg": kare_jpeg(kare, kurulum, tespitci.bildirilen),
                                                     "kutular": [], "kaynak": secim.ad})
        time.sleep(secim.aralik)


def main():
    ayrac = argparse.ArgumentParser()
    ayrac.add_argument("--binalar", default=str(KOK / "data" / "binalar.geojson"))
    # Varsayilan: Yozgat merkez, Cumhuriyet Meydani cevresi; 25 m direk.
    ayrac.add_argument("--lat", type=float, default=39.8216)
    ayrac.add_argument("--lon", type=float, default=34.8075)
    ayrac.add_argument("--yukseklik", type=float, default=25.0)
    ayrac.add_argument("--ad", default="direk1")
    ayrac.add_argument("--sunucu", default="http://127.0.0.1:8000")
    ayrac.add_argument("--aralik", type=float, default=1.0, help="kareler arasi saniye")
    ayrac.add_argument("--kare", action="store_true", help="kareleri panelin canli izleme ekranina gonder")
    ayrac.add_argument("--kaynak", choices=["sentetik", "sahne"], default="sentetik",
                       help="kare kaynagi: sentetik (varsayilan) veya sahne (3D gorus)")
    ayrac.add_argument("--referans-kare", type=int, default=5,
                       help="sahne modunda referans icin kac kare toplanacak")
    ayrac.add_argument("--yangin-model", help="insan/duman/alev YOLO agirliklari; verilirse sahne modunda yangin da aranir")
    ayrac.add_argument("--cihaz", default="cpu", help="yangin modeli icin: cpu ya da 0 (ekran karti)")
    secim = ayrac.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")

    direk = Direk(secim.lat, secim.lon, secim.yukseklik)
    with open(secim.binalar, encoding="utf-8") as f:
        binalar_geojson = json.load(f)

    if secim.kaynak == "sahne":
        kurulum, tespitci, sira_no = sahne_kurulum(secim, direk, binalar_geojson)
        yangin = None
        if secim.yangin_model:
            from direk.yangin import YanginBulucu
            yangin = YanginBulucu(kurulum, secim.yangin_model, secim.cihaz)
        sahne_dongu(secim, direk, kurulum, tespitci, sira_no, yangin)
    else:
        sentetik_dongu(secim, direk, binalar_geojson)


if __name__ == "__main__":
    main()