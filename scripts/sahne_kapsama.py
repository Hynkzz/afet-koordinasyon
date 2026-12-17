"""3D sahnedeki her binayi kac direk goruyor: direk programinin izleme esigiyle (200 piksel) sayar.

Kullanim: python -m scripts.sahne_kapsama
"""
import collections
import json
import math
from pathlib import Path

import numpy as np

from direk.geometri import Direk, gor, prizmalar
from direk.tespit import EN_AZ_PIKSEL

KOK = Path(__file__).resolve().parent.parent
SAHNE_MENZIL_M = 300  # web/sahne/sahne.js MENZIL_M: bu mesafedeki binalar cizilir


def mesafe_m(a, b):
    return math.hypot((a[0] - b[0]) * 111320 * math.cos(math.radians(a[1])), (a[1] - b[1]) * 110540)


def dagilim(kimlikler, sayac):
    d = collections.Counter(sayac.get(i, 0) for i in kimlikler)
    return " | ".join(f"{k} direk: {d[k]}" for k in sorted(d))


def main():
    binalar = json.load(open(KOK / "data" / "binalar.geojson", encoding="utf-8"))
    direkler = json.load(open(KOK / "web" / "sahne" / "direkler.json", encoding="utf-8"))
    merkez = {}
    for f in binalar["features"]:
        halka = f["geometry"]["coordinates"][0]
        merkez[f["properties"]["id"]] = (float(np.mean([p[0] for p in halka])), float(np.mean([p[1] for p in halka])))
    sahne = {i for i, m in merkez.items() if any(mesafe_m(m, (d["lon"], d["lat"])) <= SAHNE_MENZIL_M for d in direkler)}
    boylam = [d["lon"] for d in direkler]
    enlem = [d["lat"] for d in direkler]
    ic = {i for i in sahne if min(boylam) <= merkez[i][0] <= max(boylam) and min(enlem) <= merkez[i][1] <= max(enlem)}

    sayac = collections.Counter()
    for d in direkler:
        direk = Direk(d["lat"], d["lon"], 25.0)
        liste = prizmalar(binalar, direk)
        etiket = gor(direk, liste).etiket
        piksel = np.bincount(etiket[etiket >= 0].ravel(), minlength=len(liste))
        for sira, p in enumerate(liste):
            if piksel[sira] >= EN_AZ_PIKSEL and p.kimlik in sahne:
                sayac[p.kimlik] += 1

    print(f"direk karesinin icindeki bina: {len(ic)} -> {dagilim(ic, sayac)}")
    print(f"sahnede cizilen bina: {len(sahne)} -> {dagilim(sahne, sayac)}")


if __name__ == "__main__":
    main()
