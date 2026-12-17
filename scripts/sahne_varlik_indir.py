"""3D sahnenin hazir varliklarini indirir: Poly Haven dokulari (CC0) ve insan modelleri.

Varliklar depoya konmaz (web/sahne/varlik/ git disinda); kaynak ve lisans KAYNAKLAR.txt'ye yazilir.
Insan modelleri three.js orneklerinden (Mixamo karakterleri); yalnizca bu gosterim icin kullanilir.
"""
import json
import urllib.request

from server.main import KOK

HEDEF = KOK / "web" / "sahne" / "varlik"
DOKULAR = ["concrete_wall_008", "painted_plaster_wall", "beige_wall_001", "asphalt_02", "gravel_concrete",
           "cracked_concrete"]
HARITALAR = {"Diffuse": "renk", "nor_gl": "normal", "Rough": "puruz"}
THREE_ORNEK = "https://raw.githubusercontent.com/mrdoob/three.js/r187/examples/models/gltf/"
MODELLER = ["Michelle.glb", "Soldier.glb", "Xbot.glb"]
BASLIK = {"User-Agent": "afet-projesi (universite projesi)"}


def indir(url: str, yol) -> None:
    if yol.exists():
        return
    yol.parent.mkdir(parents=True, exist_ok=True)
    with urllib.request.urlopen(urllib.request.Request(url, headers=BASLIK), timeout=60) as c:
        yol.write_bytes(c.read())
    print(f"indirildi: {yol.relative_to(KOK)}")


def main():
    kaynaklar = []
    for ad in DOKULAR:
        with urllib.request.urlopen(urllib.request.Request(f"https://api.polyhaven.com/files/{ad}", headers=BASLIK),
                                    timeout=30) as c:
            dosyalar = json.load(c)
        for anahtar, yerel_ad in HARITALAR.items():
            indir(dosyalar[anahtar]["1k"]["jpg"]["url"], HEDEF / "doku" / ad / f"{yerel_ad}.jpg")
        kaynaklar.append(f"doku/{ad}: https://polyhaven.com/a/{ad} (CC0)")
    for ad in MODELLER:
        indir(THREE_ORNEK + ad, HEDEF / "model" / ad)
        kaynaklar.append(f"model/{ad}: three.js ornekleri r187, Mixamo karakteri")
    (HEDEF / "KAYNAKLAR.txt").write_text("\n".join(kaynaklar) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
