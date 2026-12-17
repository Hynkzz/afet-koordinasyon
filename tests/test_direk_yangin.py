import sys
import types

import numpy as np

from direk.tespit import ARDISIK_KARE, Kurulum
from direk.yangin import ALEV, DUMAN, YanginBulucu


class _Kutular:
    def __init__(self, kutular):
        self.xyxy = types.SimpleNamespace(tolist=lambda: [k[:4] for k in kutular])
        self.cls = types.SimpleNamespace(tolist=lambda: [k[4] for k in kutular])
        self.conf = types.SimpleNamespace(tolist=lambda: [k[5] for k in kutular])


class _Model:
    # Yalnizca ilk parcada (sutun 0-511) kutu dondurur; parca konumu toplama dogru eklenmeli.
    def __init__(self, yol):
        self.kutular = []

    def predict(self, parcalar, **_):
        return [types.SimpleNamespace(boxes=_Kutular(self.kutular if i == 0 else [])) for i in range(len(parcalar))]


def _bulucu(monkeypatch):
    monkeypatch.setitem(sys.modules, "ultralytics", types.SimpleNamespace(YOLO=_Model))
    etiket = np.full((512, 2048), -1, dtype=np.int64)
    etiket[300:400, 100:200] = 0
    etiket[300:400, 300:400] = 1
    binalar = [{"kimlik": "a", "gorunurluk": 1.0}, {"kimlik": "b", "gorunurluk": 0.5}]
    return YanginBulucu(Kurulum(None, [], etiket, None, binalar), "yok.pt")


def test_alev_binaya_eslenir_ve_ardisik_karede_bildirilir(monkeypatch):
    b = _bulucu(monkeypatch)
    b.model.kutular = [[310, 250, 390, 330, ALEV, 0.8], [100, 100, 200, 200, DUMAN, 0.9]]
    kare = np.zeros((512, 2048, 3), dtype=np.uint8)
    for _ in range(ARDISIK_KARE - 1):
        assert b.isle(kare) == []
    yeni = b.isle(kare)
    assert yeni == [{"kimlik": "b", "durum": "yangin", "guven": 0.8, "gorunurluk": 0.5}]
    assert b.isle(kare) == []


def test_alev_kesilirse_sayac_sifirlanir(monkeypatch):
    b = _bulucu(monkeypatch)
    kare = np.zeros((512, 2048, 3), dtype=np.uint8)
    b.model.kutular = [[110, 250, 190, 330, ALEV, 0.7]]
    for _ in range(ARDISIK_KARE - 1):
        b.isle(kare)
    b.model.kutular = []
    b.isle(kare)
    b.model.kutular = [[110, 250, 190, 330, ALEV, 0.7]]
    assert b.isle(kare) == []


def test_gokyuzundeki_alev_binasiz_kalir(monkeypatch):
    b = _bulucu(monkeypatch)
    assert b.bina_bul({"x1": 1000, "genislik": 50, "y1": 10, "y2": 60}) is None


def test_ortu_dumanli_pikselleri_isaretler_ve_sarar(monkeypatch):
    b = _bulucu(monkeypatch)
    b.son_kutular = [{"x1": 2040, "genislik": 20, "y1": 10, "y2": 20, "sinif": DUMAN, "guven": 0.5}]
    m = b.ortu()
    assert m[15, 2045] and m[15, 5] and not m[15, 100] and not m[30, 2045]


def test_dumanla_ortulen_bina_yikik_sayilmaz():
    from direk.tespit import Tespitci
    etiket = np.full((512, 2048), -1, dtype=np.int64)
    etiket[300:400, 100:200] = 0
    ref = np.full((512, 2048, 3), 120, dtype=np.float32)
    t = Tespitci(Kurulum(None, [], etiket, ref, [{"kimlik": "a", "piksel": 10000, "gorunurluk": 1.0}]))
    kare = ref.copy()
    kare[300:400, 100:200] = 20  # duman binanin onunde: tum pikseller degismis gorunur
    ortu = np.zeros((512, 2048), dtype=bool)
    ortu[280:400, 90:210] = True
    for _ in range(ARDISIK_KARE + 1):
        assert t.isle(kare, ortu) == []
    for _ in range(ARDISIK_KARE - 1):
        t.isle(kare)
    assert t.isle(kare)[0]["durum"] == "yikik"
