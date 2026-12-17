"""3D sahne senaryosundan sonra kuyruktaki bina vakalarini senaryonun dogrusuyla karsilastirir.

Kullanim: stant.py --sahne calisirken senaryo bittikten sonra
    python -m scripts.sahne_puan --port 8731
"""
import argparse
import json
import urllib.request
from pathlib import Path

KOK = Path(__file__).resolve().parent.parent


def main():
    ayrac = argparse.ArgumentParser()
    ayrac.add_argument("--port", type=int, default=8731)
    ayrac.add_argument("--senaryo", default=str(KOK / "scenarios" / "sahne-deprem.json"))
    secim = ayrac.parse_args()

    adimlar = json.load(open(secim.senaryo, encoding="utf-8"))["adimlar"]
    yikik = {a["is"]["bina_id"] for a in adimlar if a["is"].get("tip") == "bina" and a["is"]["durum"] == "yikik"}
    yanan = {a["is"]["bina_id"] for a in adimlar if a["is"].get("tip") == "bina" and a["is"]["durum"] == "yangin"}
    kuyruk = json.load(urllib.request.urlopen(f"http://127.0.0.1:{secim.port}/api/kuyruk"))["kuyruk"]
    vakalar = {v["veri"]["bina_id"]: v["veri"] for v in kuyruk if v["veri"].get("bina_id")}

    for bina, v in sorted(vakalar.items()):
        tur = "yikik" if bina in yikik else "yanan" if bina in yanan else "YANLIS"
        yangin = ("dogrulandi" if v.get("yangin_dogrulandi") else "dogrulanmadi") if v.get("yangin") else "-"
        print(f"{bina:16} {tur:7} durum={v['durum']:8} yangin={yangin:13} gorenler={','.join(v.get('gorenler', []))}")

    yanlis = set(vakalar) - yikik - yanan
    print(f"yikik bulunan: {len(yikik & set(vakalar))}/{len(yikik)}"
          f" (yikik olarak: {sum(vakalar[b]['durum'] == 'yikik' for b in yikik if b in vakalar)})")
    print(f"yangin bulunan: {sum(bool(vakalar.get(b, {}).get('yangin')) for b in yanan)}/{len(yanan)}"
          f" (dogrulanan: {sum(bool(vakalar.get(b, {}).get('yangin_dogrulandi')) for b in yanan)})")
    print(f"yanlis vaka: {len(yanlis)} (yikik/hasarli: {sum(vakalar[b]['durum'] != 'yangin' for b in yanlis)},"
          f" dogrulanmis yangin: {sum(bool(vakalar[b].get('yangin_dogrulandi')) for b in yanlis)})")


if __name__ == "__main__":
    main()
