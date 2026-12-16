"""Stant demosu: sunucuyu mesh simülatörüyle ağa açık başlatır, varsa kamera benzetimini de.

Kullanım: .venv/bin/python scripts/stant.py          (Windows: .venv\\Scripts\\python scripts\\stant.py)
Durdurmak: Ctrl+C
"""

import argparse
import base64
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


def main():
    ayrac = argparse.ArgumentParser(description="Stant demosu")
    ayrac.add_argument("--port", type=int, default=8000)
    ayrac.add_argument("--kamerasiz", action="store_true", help="kamera benzetimini başlatma")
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
        eksik = [str(y) for y in (YOLO_PYTHON, MODEL, VIDEO) if not y.exists()]
        if not args.kamerasiz and eksik:
            print("Kamera benzetimi atlandı, eksik: " + ", ".join(eksik) + " (README: Kamera benzetimi)")
        elif not args.kamerasiz:
            surecler.append(subprocess.Popen([str(YOLO_PYTHON), "-m", "kamera", "--model", str(MODEL),
                                              "--kaynak", str(VIDEO), "--sunucu", panel, "--kare", "--dongu"],
                                             cwd=KOK, env=ortam))
        webbrowser.open(panel)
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
