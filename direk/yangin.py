"""Direk panoramasinda yangin tespiti: insan/duman/alev modeli parca parca calisir, alev bina etiketine eslenir."""
from dataclasses import dataclass, field

import numpy as np

from direk.tespit import ARDISIK_KARE, Kurulum

DUMAN, ALEV = 1, 2
# Model 640'ta egitildi; 2048x512 panorama tek seferde verilirse uzaktaki alev birkac piksele iner.
PARCA = 512
ADIM = 448


@dataclass
class YanginBulucu:
    kurulum: Kurulum
    model_yolu: str
    cihaz: str = "cpu"
    esik: float = 0.35
    aday: dict[int, int] = field(default_factory=dict)       # sira -> kac ardisik karede alev
    bildirilen: set[int] = field(default_factory=set)
    son_kutular: list[dict] = field(default_factory=list)  # panele cizilecek ham kutular

    def __post_init__(self):
        from ultralytics import YOLO  # yalnizca yangin tespiti aciksa gerekir
        self.model = YOLO(self.model_yolu)

    def kutular(self, kare: np.ndarray) -> list[dict]:
        yuk, gen = kare.shape[:2]
        baslar = list(range(0, gen, ADIM))
        # Panorama 360 derece: son parca basa sarar, dikis yerindeki alev kesilmez.
        parcalar = [np.ascontiguousarray(kare[:, np.arange(x, x + PARCA) % gen, ::-1]) for x in baslar]
        sonuclar = self.model.predict(parcalar, imgsz=640, conf=self.esik, classes=[DUMAN, ALEV],
                                      device=self.cihaz, verbose=False)
        bulunan = []
        for x0, s in zip(baslar, sonuclar):
            for (x1, y1, x2, y2), sinif, guven in zip(s.boxes.xyxy.tolist(), s.boxes.cls.tolist(), s.boxes.conf.tolist()):
                bulunan.append({"x1": (x0 + x1) % gen, "x2": (x0 + x2) % gen, "y1": y1, "y2": y2,
                                "sinif": int(sinif), "guven": guven, "genislik": x2 - x1})
        return bulunan

    def ortu(self) -> np.ndarray:
        """Son karede duman ya da alevin kapattigi pikseller; degisiklik tespiti bunlara bakmaz.

        Alev gorulen binanin tamami da eklenir: yanan cephe zaten degisir, yikim mi yangin mi ayrilamaz.
        """
        yuk, gen = self.kurulum.etiket.shape
        maske = np.isin(self.kurulum.etiket, list(self.bildirilen | set(self.aday)))
        for k in self.son_kutular:
            sutunlar = np.arange(int(k["x1"]), int(k["x1"] + k["genislik"]) + 1) % gen
            maske[int(k["y1"]):int(k["y2"]) + 1, sutunlar] = True
        return maske

    def bina_bul(self, k: dict) -> int | None:
        etiket = self.kurulum.etiket
        yuk, gen = etiket.shape
        sutunlar = np.arange(int(k["x1"]), int(k["x1"] + k["genislik"]) + 1) % gen
        # Alev yandigi binadan yukselir: kutunun alt kenarindaki serit o binaya duser. Kutunun ortasi
        # uzaktan bakinca arkadaki ya da ondeki komsuya da denk gelebildigi icin kullanilmaz.
        orta = sutunlar[len(sutunlar) // 4: max(len(sutunlar) * 3 // 4, len(sutunlar) // 4 + 1)]
        y_alt = int(k["y2"])
        bolge = etiket[max(0, y_alt - 6):min(yuk, y_alt + 6)][:, orta].ravel()
        bolge = bolge[bolge >= 0]
        if not bolge.size:
            return None
        return int(np.bincount(bolge).argmax())

    def isle(self, kare: np.ndarray) -> list[dict]:
        self.son_kutular = self.kutular(kare)
        guvenler: dict[int, float] = {}
        for k in self.son_kutular:
            if k["sinif"] != ALEV:
                continue
            sira = self.bina_bul(k)
            if sira is not None:
                guvenler[sira] = max(guvenler.get(sira, 0.0), k["guven"])
        for sira in list(self.aday):
            if sira not in guvenler:
                del self.aday[sira]
        yeni = []
        for sira, guven in guvenler.items():
            self.aday[sira] = self.aday.get(sira, 0) + 1
            if self.aday[sira] >= ARDISIK_KARE and sira not in self.bildirilen:
                self.bildirilen.add(sira)
                b = self.kurulum.binalar[sira]
                yeni.append({"kimlik": b["kimlik"], "durum": "yangin", "guven": round(guven, 2),
                             "gorunurluk": b["gorunurluk"]})
        return yeni
