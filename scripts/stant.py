"""Stant demosu: sunucuyu mesh simülatörüyle ağa açık başlatır, varsa kamera benzetimini de.

Kullanım: .venv/bin/python scripts/stant.py          (Windows: .venv\\Scripts\\python scripts\\stant.py)
3D sahne: .venv/bin/python scripts/stant.py --sahne  (9 direk ve drone tespiti; tarayıcıda /sahne/ açık kalmalı)
Durdurmak: Ctrl+C
"""

import argparse
import base64
import json
import os
import subprocess
import sys
import time
import urllib.request
import webbrowser
from pathlib import Path

KOK = Path(__file__).resolve().parents[1]
VIDEO = KOK / "data" / "gercek" / "video" / "hatay-uk-isar.webm"
YOLO_PYTHON = Path.home() / "afet-yolo" / "venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
MODEL = Path.home() / "afet-yolo" / "modeller" / "yolo11n.pt"   # yer seviyesi video için hazır model (README)
# İnsan + duman + alev tek model; yoksa direkler yalnız yıkım arar.
YANGIN_MODEL = Path.home() / "afet-yolo" / "modeller" / "birlesik-yolo11n.pt"
YANGIN_VIDEO = KOK / "data" / "gercek" / "video" / "yogyakarta-ev-yangin.webm"
DIREKLER = KOK / "web" / "sahne" / "direkler.json"
# Koordinasyon merkezinin yanı (mesh/yerlesim.py --merkez); portal en yakın toplanma alanlarını buna göre sıralar.
STANT_KONUMU = "39.8195,34.808"


def anahtar_hazirla():
    env = KOK / ".env"
    metin = env.read_text(encoding="utf-8") if env.exists() else ""
    if "AFET_PSK=" not in metin:
        satir = "AFET_PSK=" + base64.b64encode(os.urandom(32)).decode()
        env.write_text(metin + ("\n" if metin and not metin.endswith("\n") else "") + satir + "\n", encoding="utf-8")
        print(".env içine yeni AFET_PSK yazıldı")


def bekle(adres, sure_s=30):
    son = time.monotonic() + sure_s
    while time.monotonic() < son:
        try:
            urllib.request.urlopen(adres, timeout=1)
            return True
        except OSError:
            time.sleep(0.5)
    return False


def sahne_surecleri(panel, ortam):
    surecler = []
    yangin = ["--yangin-model", str(YANGIN_MODEL)] if YANGIN_MODEL.exists() else []
    if not yangin:
        print("Yangın modeli yok, direkler yalnız yıkım arar: " + str(YANGIN_MODEL))
    for d in json.loads(DIREKLER.read_text(encoding="utf-8")):
        surecler.append(subprocess.Popen([str(YOLO_PYTHON), "-m", "direk", "--kaynak", "sahne", "--sunucu", panel,
                                          "--ad", d["ad"], "--lat", str(d["lat"]), "--lon", str(d["lon"]), "--kare",
                                          *yangin], cwd=KOK, env=ortam))
    # Drone görüntüsünde insanlar küçük; 1280 çözünürlükte hazır model 0,7-0,9 güvenle buldu.
    surecler.append(subprocess.Popen([str(YOLO_PYTHON), "-m", "kamera", "--model", str(MODEL), "--kaynak",
                                      "sahne:drone", "--sunucu", panel, "--kare", "--imgsz", "1280", "--esik", "0.4"],
                                     cwd=KOK, env=ortam))
    # Gercek bina yangini videosu ayri sekmede yangin modeliyle oynasin.
    if not YANGIN_VIDEO.exists() or not YANGIN_MODEL.exists():
        eksik = [str(y) for y in (YANGIN_VIDEO, YANGIN_MODEL) if not y.exists()]
        print("Yangın videosu atlandı, eksik: " + ", ".join(eksik))
    else:
        surecler.append(subprocess.Popen([str(YOLO_PYTHON), "-m", "kamera", "--model", str(YANGIN_MODEL),
                                          "--kaynak", str(YANGIN_VIDEO), "--sunucu", panel, "--kare", "--dongu",
                                          "--siniflar", "insan,duman,alev", "--ad", "yangin-video"],
                                         cwd=KOK, env=ortam))
    return surecler


def main():
    ayrac = argparse.ArgumentParser(description="Stant demosu")
    ayrac.add_argument("--port", type=int, default=8000)
    ayrac.add_argument("--kamerasiz", action="store_true", help="kamera benzetimini başlatma")
    ayrac.add_argument("--sahne", action="store_true", help="video yerine 3D sahnenin direk ve drone görüntüsünü işle")
    args = ayrac.parse_args()

    anahtar_hazirla()
    ortam = {**os.environ, "AFET_AP_KONUM": os.environ.get("AFET_AP_KONUM", STANT_KONUMU), "PYTHONUTF8": "1"}
    panel = f"http://127.0.0.1:{args.port}"
    surecler = [subprocess.Popen([sys.executable, "-m", "server.main", "--kaynak", "sim", "--host", "0.0.0.0",
                                  "--port", str(args.port)], cwd=KOK, env=ortam)]
    try:
        if not bekle(panel):
            print("Sunucu 30 sn içinde açılmadı")
            return 1
        # 3D sahnede video yerine sahnenin kendi görüntüsü işlenir.
        gerekli = (YOLO_PYTHON, MODEL) if args.sahne else (YOLO_PYTHON, MODEL, VIDEO)
        eksik = [str(y) for y in gerekli if not y.exists()]
        if not args.kamerasiz and eksik:
            print("Kamera benzetimi atlandı, eksik: " + ", ".join(eksik) + " (README: Kamera benzetimi)")
        elif args.sahne:
            surecler += sahne_surecleri(panel, ortam)
        elif not args.kamerasiz:
            surecler.append(subprocess.Popen([str(YOLO_PYTHON), "-m", "kamera", "--model", str(MODEL),
                                              "--kaynak", str(VIDEO), "--sunucu", panel, "--kare", "--dongu"],
                                             cwd=KOK, env=ortam))
        webbrowser.open(panel)
        if args.sahne:
            webbrowser.open(panel + "/sahne/")
        print(f"\nPanel: {panel}\nTelefonlar: aynı Wi-Fi'a bağlanıp paneldeki Portal QR kodunu okutun.\n"
              "Sabit akış için panelde senaryo seçip Senaryoyu başlat. Durdurmak: Ctrl+C\n")
        surecler[0].wait()
    except KeyboardInterrupt:
        pass
    finally:
        for s in reversed(surecler):
            s.terminate()
        for s in surecler:
            s.wait()
    return 0


if __name__ == "__main__":
    sys.exit(main())
