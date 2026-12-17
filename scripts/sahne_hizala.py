"""3D sahnenin direk panoramasi direk/geometri.py izdusumune oturuyor mu: piksel piksel bina etiketi karsilastirmasi.

Etiket dosyasi tarayicida uretilir: sahne acikken konsolda
  copy(JSON.stringify(ortak.panoramaEtiket("direk5")))
ciktisi bir dosyaya yapistirilir. Sonra:
  python -m scripts.sahne_hizala etiket.json --lat 39.8212179 --lon 34.8090527
Uyum: en az birinde bina olan pikseller icinde iki haritanin ayni binayi (ya da ayni "bina yok"u) gostermesi.
"""
import argparse
import json

import numpy as np

from direk.geometri import Direk, gor, prizmalar
from server.main import KOK


def main():
    ayrac = argparse.ArgumentParser()
    ayrac.add_argument("etiket")
    ayrac.add_argument("--binalar", default=str(KOK / "data" / "binalar.geojson"))
    ayrac.add_argument("--lat", type=float, required=True)
    ayrac.add_argument("--lon", type=float, required=True)
    secim = ayrac.parse_args()

    with open(secim.etiket, encoding="utf-8") as f:
        sahne = json.load(f)
    with open(secim.binalar, encoding="utf-8") as f:
        binalar = json.load(f)
    direk = Direk(secim.lat, secim.lon, 25.0)
    gorus = gor(direk, prizmalar(binalar, direk))

    yuk, gen = gorus.etiket.shape
    ham = np.array(sahne["etiket"], dtype=np.int64).reshape(sahne["yukseklik"], sahne["genislik"])
    if ham.shape != (yuk, gen):
        raise SystemExit(f"boyut farkli: sahne {ham.shape}, geometri {(yuk, gen)}")
    # Iki taraf da bina kimligine cevrilir; "bina yok" bos dize.
    sahne_id = np.where(ham >= 0, np.array(sahne["ids"] + [""], dtype=object)[np.clip(ham, 0, len(sahne["ids"]))], "")
    kimlik = np.array(gorus.kimlikler + [""], dtype=object)
    geo_id = np.where(gorus.etiket >= 0, kimlik[np.clip(gorus.etiket, 0, len(gorus.kimlikler))], "")

    bina_var = (sahne_id != "") | (geo_id != "")
    ayni = (sahne_id == geo_id) & bina_var
    print(f"Bina pikseli (en az birinde): {int(bina_var.sum())}")
    print(f"Uyum: %{100 * ayni.sum() / bina_var.sum():.1f}")
    print(f"Yalniz sahnede bina: {int(((sahne_id != '') & (geo_id == '')).sum())}, "
          f"yalniz geometride: {int(((geo_id != '') & (sahne_id == '')).sum())}, "
          f"farkli bina: {int(((sahne_id != '') & (geo_id != '') & (sahne_id != geo_id)).sum())}")


if __name__ == "__main__":
    main()
