"""Gercek yangin videolarinda modelin kac karede alev ve duman buldugunu sayar (etiket yok, dogruluk degil).

Kullanim (YOLO ortami): python -m scripts.yangin_video_olc --cihaz 0
"""
import argparse
from pathlib import Path

import cv2
from ultralytics import YOLO

KOK = Path(__file__).resolve().parent.parent
VIDEOLAR = ["iskenderun-liman-yangin", "taipo-apartman-yangin", "harkiv-apartman-yangin", "yogyakarta-ev-yangin"]
DUMAN, ALEV = 1, 2


def main():
    ayrac = argparse.ArgumentParser()
    ayrac.add_argument("--model", default=str(Path.home() / "afet-yolo" / "modeller" / "birlesik-yolo11n.pt"))
    ayrac.add_argument("--cihaz", default="cpu")
    ayrac.add_argument("--esik", type=float, default=0.35)
    secim = ayrac.parse_args()
    model = YOLO(secim.model)
    for ad in VIDEOLAR:
        video = cv2.VideoCapture(str(KOK / "data" / "gercek" / "video" / f"{ad}.webm"))
        adim = max(1, round((video.get(cv2.CAP_PROP_FPS) or 25) / 2))  # saniyede iki kare
        i = kare = alev = duman = 0
        while True:
            ok, goruntu = video.read()
            if not ok:
                break
            if i % adim == 0:
                siniflar = model.predict(goruntu, imgsz=640, conf=secim.esik, classes=[DUMAN, ALEV],
                                         device=secim.cihaz, verbose=False)[0].boxes.cls.tolist()
                kare += 1
                alev += ALEV in siniflar
                duman += DUMAN in siniflar
            i += 1
        print(f"{ad:26} {kare:4} kare  alev: {alev}  duman: {duman}")


if __name__ == "__main__":
    main()
