import argparse
import asyncio
import itertools
import json
import logging
import os
import time
from collections import deque
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from typing import Annotated

import uvicorn
from fastapi import FastAPI, Header, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from server import llm
from server import portal as portal_modulu
from server import senaryo as senaryo_modulu
from server.crypto import GecersizPaket, Sifreleyici, dugum_sayaci, psk_oku
from server.db import Vakalar
from server.kanal import KANALLAR, Kanallar
from server.models import BinaOlayi, Binalar, Dugumler, DurumIstek, KameraKaresi, KanalIstek, SahneKaresi, SenaryoIstek, Mesaj, MesajIstek, Olay, Paket, Siginaklar, Sinyal, Taslak

KOK = Path(__file__).resolve().parent.parent


def env_oku(yol: Path):
    if not yol.exists():
        return
    for satir in yol.read_text(encoding="utf-8").splitlines():
        satir = satir.strip()
        if satir and not satir.startswith("#") and "=" in satir:
            anahtar, deger = satir.split("=", 1)
            os.environ.setdefault(anahtar.strip(), deger.strip())


# Kaynak modulleri ayarlarini (AFET_SIM_*, AFET_ENERJI_HIZ) ice aktarilirken okur; .env once yuklenmeli.
env_oku(KOK / ".env")

from server.sources.mock import MockKaynak  # noqa: E402
from server.sources.sim import SimKaynak  # noqa: E402

SENARYO_DIZINI = KOK / "scenarios"
YERLESIM_DOSYASI = KOK / "data" / "direk_yerlesim.geojson"
BIRLESTIRME_SURESI = 3.0
RAPOR_ARALIGI = 60
RAPOR_PENCERESI_DK = 10
SON_YAYIN_SAYISI = 300
KAYNAKLAR = {"mock": MockKaynak, "sim": SimKaynak}

log = logging.getLogger("afet")


class Yayinci:
    def __init__(self):
        self.baglantilar: set[WebSocket] = set()
        # Durum raporu icin: yayinlanan her sey son 10 dakikalik pencerede tutulur.
        self.gecmis: deque[tuple[float, str, dict]] = deque()
        self.son_sinyal: dict[str, dict] = {}
        # Panel yeniden yuklenince listeler bos kalmasin; yalnizca bellekte, en son 300 yayin.
        self.son_yayinlar: deque[dict] = deque(maxlen=SON_YAYIN_SAYISI)

    def kaydet(self, tip: str, veri: dict):
        simdi = time.time()
        if tip == "sinyal":
            self.son_sinyal[veri["dugum_id"]] = veri
        elif tip in ("olay", "mesaj", "portal", "bina"):
            self.gecmis.append((simdi, tip, veri))
            if tip not in ("portal", "bina"):
                self.son_yayinlar.append({"tip": tip, "veri": veri, "alindi": datetime.now().astimezone().isoformat()})
        while self.gecmis and simdi - self.gecmis[0][0] > RAPOR_PENCERESI_DK * 60:
            self.gecmis.popleft()

    def ozet(self) -> dict:
        olaylar, mesajlar, portal, binalar = {}, {}, {}, {}
        for _, tip, veri in self.gecmis:
            if tip == "olay":
                olaylar[veri["olay_id"]] = veri
            elif tip == "mesaj":
                mesajlar[veri["id"]] = veri
            elif tip == "portal":
                portal[veri["kod"]] = veri
            elif tip == "bina":
                binalar[veri["bina_id"]] = veri["durum"]
        gecerli = [k for k in portal.values() if not k["asilsiz"]]
        return {
            "dakika": RAPOR_PENCERESI_DK,
            "sos": sum(m["tur"] == "SOS" for m in mesajlar.values()) + sum(k["tur"] == "SOS" for k in gecerli),
            "portal": len(gecerli),
            "oncelik1": sum(k["triyaj"]["oncelik"] == 1 for k in gecerli),
            "insan": sum(o["etiket"] == "insan" for o in olaylar.values()),
            "vurus": sum(o["etiket"] == "vurus" for o in olaylar.values()),
            "yikik_bina": sum(d == "yikik" for d in binalar.values()),
            "hasarli_bina": sum(d == "hasarli" for d in binalar.values()),
            "zayif_dugum": sorted(d for d, s in self.son_sinyal.items() if s["rssi"] <= -85 or s["paket_alim_orani"] <= 0.8),
        }

    async def yayinla(self, tip: str, veri: dict):
        self.kaydet(tip, veri)
        baglantilar = list(self.baglantilar)
        sonuclar = await asyncio.gather(
            *(ws.send_json({"tip": tip, "veri": veri}) for ws in baglantilar), return_exceptions=True
        )
        for ws, sonuc in zip(baglantilar, sonuclar):
            if isinstance(sonuc, Exception):
                self.baglantilar.discard(ws)


class OlayBirlestirici:
    """Ayni etiket `sure` saniye icinde tekrar gelirse yeni olay acilmaz, ilkinin adedi artar.

    Sure son gorulmeden itibaren sayilir; kamerada duran bir kisi her karede
    tespit edilse de tek olay olarak kalir.
    GPS'li kaynaklarda konum da anahtardadir; farkli yerdeki tespitler ayri sayilir.
    """

    def __init__(self, sure: float = BIRLESTIRME_SURESI, saat=time.monotonic):
        self.sure = sure
        self.saat = saat
        self._son: dict[str, tuple[float, dict]] = {}

    def _anahtar(self, olay: Olay) -> str:
        if olay.gps:
            return f"{olay.kaynak}-{olay.etiket}-{olay.gps.lat:.4f}-{olay.gps.lon:.4f}"
        return f"{olay.kaynak}-{olay.etiket}"

    def ekle(self, olay: Olay) -> dict:
        simdi = self.saat()
        anahtar = self._anahtar(olay)
        onceki = self._son.get(anahtar)
        if onceki and simdi - onceki[0] <= self.sure:
            kayit = onceki[1]
            kayit["adet"] += 1
            kayit["guven"] = max(kayit["guven"], olay.guven)
            kayit["zaman"] = olay.model_dump(mode="json")["zaman"]
            if olay.kutu:
                kayit["kutu"] = olay.kutu.model_dump()
        else:
            kayit = olay.model_dump(mode="json", exclude_none=True) | {"adet": 1}
        self._son[anahtar] = (simdi, kayit)
        return kayit


yayinci = Yayinci()
birlestirici = OlayBirlestirici()
# Sayac saatten baslar; sunucu yeniden acilinca alicilar eski sayaci gorup paketi tekrar sanmasin.
merkez_sayac = itertools.count(time.time_ns() // 1_000_000)
portal_sayac = itertools.count(time.time_ns() // 1_000_000)
kanallar = Kanallar()

# 3D sahnenin son karesi bellekte tutulur; tespit programlari buradan ceker, gecmise yazilmaz.
_sahne_kareler: dict[str, dict] = {}
# Sarsinti sirasinda direk kareleri islenmez; kamera sallanirken her bina degismis gorunur.
_sarsinti_durum: dict = {"sarsinti": False, "zaman": None}
# Kamera basina son kare zamani ve bina bazinda bildirilen durumlar; panel ozeti icin bellekte tutulur.
_kameralar: dict[str, dict] = {}


def kamera_al(ad: str) -> dict:
    return _kameralar.setdefault(ad, {"binalar": {}, "son_kare": None})


@asynccontextmanager
async def omur(app: FastAPI):
    app.state.sifreleyici = Sifreleyici(psk_oku())
    app.state.siginaklar = Siginaklar.model_validate_json((KOK / "data" / "siginaklar.geojson").read_text(encoding="utf-8"))
    portal.siginaklar = [(f.properties.ad, f.geometry.coordinates[0], f.geometry.coordinates[1], f.properties.kapasite)
                         for f in app.state.siginaklar.features]
    log.info("%d siginak yuklendi", len(app.state.siginaklar.features))
    app.state.dugumler = Dugumler.model_validate_json((KOK / "data" / "dugumler.geojson").read_text(encoding="utf-8"))
    bina_dosyasi = KOK / "data" / "binalar.geojson"
    app.state.binalar = (Binalar.model_validate_json(bina_dosyasi.read_text(encoding="utf-8")) if bina_dosyasi.exists()
                         else Binalar(type="FeatureCollection", features=[]))
    app.state.bina_sozluk = {f.properties.id: f for f in app.state.binalar.features}
    log.info("%d bina yuklendi", len(app.state.binalar.features))
    global vakalar
    vakalar = Vakalar(os.environ.get("AFET_DB", KOK / "data" / "afet.db"))
    portal.yukle(vakalar)
    log.info("Veritabani: %d acik vaka, %d portal kaydi", len(vakalar.kuyruk()), len(portal.kayitlar))
    kaynak_adi = os.environ.get("AFET_KAYNAK", "yok")
    gorev = None
    app.state.kaynak = None
    if kaynak_adi != "yok":
        kaynak = KAYNAKLAR[kaynak_adi](psk_oku())
        app.state.kaynak = kaynak
        gorev = asyncio.create_task(kaynak.calistir(olay_isle, paket_isle, sinyal_isle))
        gorev.add_done_callback(kaynak_bitti)
    log.info("Veri kaynagi: %s", kaynak_adi)
    log.info("LLM: %s", os.environ.get("AFET_LLM_ADRES") or "tanimli degil, kural tabanli yedek kullanilacak")
    rapor_gorevi = asyncio.create_task(rapor_dongusu())
    rapor_gorevi.add_done_callback(kaynak_bitti)
    yield
    rapor_gorevi.cancel()
    if gorev:
        gorev.cancel()
    for g in list(portal.gorevler):
        g.cancel()
    oynatici.durdur()
    vakalar.kapat()


vakalar: Vakalar | None = None


son_rapor: dict | None = None


async def rapor_dongusu():
    global son_rapor
    while True:
        await asyncio.sleep(RAPOR_ARALIGI)
        ozet = yayinci.ozet()
        metin, yontem = await llm.durum_raporu(ozet)
        son_rapor = {"metin": metin, "yontem": yontem, "zaman": datetime.now().astimezone().isoformat()}
        await yayinci.yayinla("rapor", son_rapor)


def kaynak_bitti(gorev: asyncio.Task):
    if not gorev.cancelled() and gorev.exception():
        log.error("Arka plan gorevi durdu: %r", gorev.exception())


def vaka_konumu(vaka: dict) -> dict | None:
    """Portal ve GPS'li mesaj kendi konumunu tasir; digerleri onu ureten dugumun ya da sensorun konumunda."""
    veri = vaka["veri"]
    if veri.get("gps"):
        return veri["gps"]
    # Drone tespiti gibi konumlu olay: insanin bulundugu yer, sensorun yeri degil.
    if vaka["kaynak"] == "olay" and veri["son_olay"].get("gps"):
        return veri["son_olay"]["gps"]
    if vaka["kaynak"] == "bina":
        return veri.get("merkez")
    if vaka["kaynak"] == "mesaj":
        alan = "id"
    elif vaka["kaynak"] == "olay":
        alan = "tur"
    else:
        return None
    for f in app.state.dugumler.features:
        if getattr(f.properties, alan) == veri["kaynak"]:
            lon, lat = f.geometry.coordinates
            return {"lat": lat, "lon": lon}
    return None


def konumlu(vaka: dict) -> dict:
    return vaka | {"konum": vaka_konumu(vaka)}


async def vaka_kaydet(id: str, kaynak: str, oncelik: int, veri: dict):
    await yayinci.yayinla("vaka", konumlu(vakalar.kaydet(id, kaynak, oncelik, veri)))


async def olay_isle(olay: Olay) -> dict:
    kayit = birlestirici.ekle(olay)
    if app.state.kaynak:
        await app.state.kaynak.olay_bildir(olay)
    await yayinci.yayinla("olay", kayit)
    await olay_vakasi(kayit)
    return kayit


async def olay_vakasi(kayit: dict):
    # Ayni sensorun ayni etiketi, vaka kurtarilana kadar tek vakada toplanir; yoksa her vurus
    # serisi yeni bir vaka acar ve portaldan gelen SOS kuyrukta asagida kalir.
    # Konumu bilinen tespitte (drone) farkli yerler farkli vaka olur; 4 basamak ~11 m.
    gps = kayit.get("gps")
    if gps:
        anahtar = f"{kayit['kaynak']}-{kayit['etiket']}-{gps['lat']:.4f}-{gps['lon']:.4f}"
    else:
        anahtar = f"{kayit['kaynak']}-{kayit['etiket']}"
    acik = vakalar.acik_olay_vakasi(anahtar)
    if acik:
        id, veri = acik["id"], acik["veri"]
        veri["tespit"] += 1
        if kayit["olay_id"] != veri["son_olay"]["olay_id"]:
            veri["seri"] += 1
        veri["en_yuksek_guven"] = max(veri["en_yuksek_guven"], kayit["guven"])
        veri["son_olay"] = kayit
    else:
        id = f"olay-{anahtar}-{time.time_ns() // 1_000_000}"
        veri = {"anahtar": anahtar, "kaynak": kayit["kaynak"], "etiket": kayit["etiket"], "tespit": 1, "seri": 1,
                "en_yuksek_guven": kayit["guven"], "son_olay": kayit}
    # Vurus, enkaz altinda canli biri demek; kamerada gorulen kisi ise cogu zaman ulasilabilir durumda.
    await vaka_kaydet(id, "olay", 1 if kayit["etiket"] == "vurus" else 2, veri)


async def paket_isle(paket: Paket, iz: dict | None = None):
    try:
        mesaj = app.state.sifreleyici.coz(paket)
    except GecersizPaket as hata:
        log.warning("Paket reddedildi: %s", hata)
        return
    veri = mesaj.model_dump(mode="json", exclude_none=True)
    await yayinci.yayinla("mesaj", veri)
    # Yol yalnizca simulasyondan gelir ve paket cozulduyse cizilir; gecmise yazilmaz, anlik gosterim.
    if iz:
        await yayinci.yayinla("iz", {"id": mesaj.id, "tur": mesaj.tur, **iz})
    if mesaj.tur == "SOS":
        await vaka_kaydet(mesaj.id, "mesaj", llm.kural_triyaj(mesaj.yuk, sos=True).oncelik, veri)


async def sinyal_isle(sinyal: Sinyal):
    await yayinci.yayinla("sinyal", sinyal.model_dump(mode="json", exclude_none=True))


app = FastAPI(title="Afet Paneli", lifespan=omur)


@app.websocket("/ws")
async def ws_ucu(ws: WebSocket):
    await ws.accept()
    yayinci.baglantilar.add(ws)
    try:
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        yayinci.baglantilar.discard(ws)


@app.post("/api/kamera/kare")
async def kamera_karesi(kare: KameraKaresi) -> dict:
    # Yalnizca canli goruntu: kaydedilmez, son_yayinlar'a girmez; olaylar ayri /api/olay ile gelir.
    zaman = datetime.now().astimezone().isoformat()
    kamera_al(kare.kaynak)["son_kare"] = zaman
    await yayinci.yayinla("kare", kare.model_dump() | {"zaman": zaman})
    return {"tamam": True}


_sahne_sahibi = {"oturum": None, "zaman": 0.0}
SAHNE_SAHIP_SURE_SN = 5.0


def sahne_sahibi_mi(oturum: str | None) -> bool:
    # Ikinci sekmenin kareleri birinciyle karisinca direkler surekli sarsinti goruyor; ilk sekme
    # susarsa (kapandi, yenilendi) 5 sn sonra yeni sekme devralir. Basliksiz istek (betikler) serbest.
    if oturum is None:
        return True
    simdi = time.monotonic()
    if _sahne_sahibi["oturum"] not in (None, oturum) and simdi - _sahne_sahibi["zaman"] < SAHNE_SAHIP_SURE_SN:
        return False
    _sahne_sahibi.update(oturum=oturum, zaman=simdi)
    return True


@app.post("/api/sahne/kare/{kaynak}")
async def sahne_kare_kaydet(kaynak: str, kare: SahneKaresi,
                            x_sahne_oturum: Annotated[str | None, Header()] = None) -> dict:
    if not sahne_sahibi_mi(x_sahne_oturum):
        raise HTTPException(409, "sahne baska sekmede acik")
    onceki = _sahne_kareler.get(kaynak)
    no = (onceki["no"] + 1) if onceki else 1
    veri = {"jpeg": kare.jpeg, "poz": kare.poz, "zaman": datetime.now().astimezone().isoformat(), "no": no}
    _sahne_kareler[kaynak] = veri
    return {"no": no}


@app.get("/api/sahne/kare/{kaynak}")
async def sahne_kare_al(kaynak: str) -> dict:
    veri = _sahne_kareler.get(kaynak)
    if not veri:
        raise HTTPException(404, "kare yok")
    return veri


@app.post("/api/sahne/durum")
async def sahne_durum_ayarla(govde: dict, x_sahne_oturum: Annotated[str | None, Header()] = None) -> dict:
    if not sahne_sahibi_mi(x_sahne_oturum):
        raise HTTPException(409, "sahne baska sekmede acik")
    sarsinti = bool(govde.get("sarsinti", False))
    _sarsinti_durum["sarsinti"] = sarsinti
    _sarsinti_durum["zaman"] = datetime.now().astimezone().isoformat()
    return _sarsinti_durum


@app.get("/api/sahne/durum")
async def sahne_durum_al() -> dict:
    return _sarsinti_durum


@app.get("/api/kuyruk")
async def kuyruk() -> dict:
    return {"kuyruk": [konumlu(v) for v in vakalar.kuyruk()], "sayilar": vakalar.sayilar()}


@app.post("/api/vaka/{id}/durum")
async def durum_degistir(id: str, istek: DurumIstek) -> dict:
    try:
        vaka = vakalar.durum_degistir(id, istek.durum)
    except KeyError:
        raise HTTPException(404, "vaka yok")
    log.info("Vaka %s: %s", id, istek.durum)
    await yayinci.yayinla("vaka", konumlu(vaka))
    return vaka


@app.get("/api/gecmis")
async def gecmis() -> list[dict]:
    """Panel acilisinda yeniden oynatilacak paketler, eskiden yeniye."""
    portal_kayitlari = sorted(portal.kayitlar.values(), key=lambda k: k["guncellendi"] or k["zaman"])
    return [*yayinci.son_yayinlar,
            *({"tip": "portal", "veri": {a: d for a, d in k.items() if a != "cihaz"}} for k in portal_kayitlari[-SON_YAYIN_SAYISI:])]


@app.get("/api/dugumler")
async def dugumler() -> Dugumler:
    return app.state.dugumler


@app.get("/api/binalar")
async def binalar() -> Binalar:
    return app.state.binalar


@app.get("/api/direk-yerlesim")
async def direk_yerlesim() -> dict:
    # Her istekte dosyadan okunur; analiz betigi dosyayi yeniden yazdiginda panel taze veri gorur.
    if not YERLESIM_DOSYASI.exists():
        raise HTTPException(404, "yerlesim analizi yok")
    return json.loads(YERLESIM_DOSYASI.read_text(encoding="utf-8"))


# Disa aktarilan dosya baska kurumlarla paylasilabilir; cihaz kimligi ve ad gibi kisisel alanlar cikarilir.
DISA_AKTARILMAZ = {"cihaz", "ad"}


@app.get("/api/disa-aktar")
async def disa_aktar():
    ozellikler = []
    for v in vakalar.hepsi():
        konum = vaka_konumu(v)
        veri = {k: d for k, d in v["veri"].items() if k not in DISA_AKTARILMAZ}
        ozellikler.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [konum["lon"], konum["lat"]]} if konum else None,
            "properties": {"id": v["id"], "kaynak": v["kaynak"], "oncelik": v["oncelik"], "durum": v["durum"],
                           "zaman": v["zaman"], "guncellendi": v["guncellendi"], "veri": veri},
        })
    dosya = f"afet-vakalar-{datetime.now():%Y%m%d-%H%M}.geojson"
    return JSONResponse({"type": "FeatureCollection", "features": ozellikler},
                        headers={"Content-Disposition": f'attachment; filename="{dosya}"'})


@app.get("/api/rapor")
async def rapor() -> dict | None:
    return son_rapor


@app.get("/api/siginaklar")
async def siginaklar() -> Siginaklar:
    return app.state.siginaklar


@app.post("/api/olay")
async def olay_al(olay: Olay) -> dict:
    return await olay_isle(olay)


@app.post("/api/bina")
async def bina_al(olay: BinaOlayi) -> dict:
    bina = app.state.bina_sozluk.get(olay.bina_id)
    if bina is None:
        raise HTTPException(404, "bina yok")
    # Merkez poligonun kose noktalarinin ortalamasi; kuyruktaki vakayi haritada nereye koyacagini belirler.
    kose = bina.geometry.coordinates[0]
    merkez = {"lat": sum(k[1] for k in kose) / len(kose), "lon": sum(k[0] for k in kose) / len(kose)}
    p = bina.properties
    veri = olay.model_dump(mode="json") | {"adres": p.adres, "ad": p.ad, "yukseklik_m": p.yukseklik_m, "merkez": merkez}
    kamera = kamera_al(olay.kaynak)
    if olay.durum == "normal":
        kamera["binalar"].pop(olay.bina_id, None)
    else:
        bina_durum = kamera["binalar"].setdefault(olay.bina_id, {"durum": None, "yangin": False})
        if olay.durum == "yangin":
            bina_durum["yangin"] = True
        else:
            bina_durum["durum"] = olay.durum
    if olay.durum != "normal":
        # Yikik en acil; ayni binanin tekrar gelen olayi ayni vakayi gunceller, durumu korunur.
        id = f"bina-{olay.bina_id}"
        eski = vakalar.getir(id)
        eski_veri = eski["veri"] if eski else {}
        if eski:
            veri = eski_veri | veri
        gorenler = sorted(set(eski_veri.get("gorenler", [])) | {olay.kaynak})
        onceki_durum = eski_veri.get("durum")
        yangin = bool(eski_veri.get("yangin")) or olay.durum == "yangin"
        yangin_gorenler = set(eski_veri.get("yangin_gorenler", []))
        if olay.durum == "yangin":
            yangin_gorenler.add(olay.kaynak)
        # Tek direkteki alev, kutunun alt kenari komsu binaya dusunce yanlis binaya baglanabiliyor;
        # ikinci direk ayni binada gorene kadar yangin dogrulanmamis sayilir, vaka yine acilir.
        dogrulandi = len(yangin_gorenler) >= 2
        if olay.durum == "yikik":
            durum = "yikik"
        elif olay.durum == "hasarli":
            durum = "yikik" if onceki_durum == "yikik" else "hasarli"
        else:
            durum = onceki_durum if onceki_durum in ("yikik", "hasarli") else "yangin"
        veri["gorenler"] = gorenler
        veri["yangin"] = yangin
        veri["yangin_gorenler"] = sorted(yangin_gorenler)
        veri["yangin_dogrulandi"] = dogrulandi
        veri["durum"] = durum
        await vaka_kaydet(id, "bina", 1 if durum == "yikik" or dogrulandi else 2, veri)
    await yayinci.yayinla("bina", veri)
    return veri


@app.get("/api/kameralar")
async def kameralar() -> dict:
    liste = []
    for ad, kamera in _kameralar.items():
        yikik = hasarli = yangin = 0
        for durum in kamera["binalar"].values():
            if durum["durum"] == "yikik":
                yikik += 1
            elif durum["durum"] == "hasarli":
                hasarli += 1
            if durum["yangin"]:
                yangin += 1
        liste.append({"ad": ad, "yikik": yikik, "hasarli": hasarli, "yangin": yangin, "son_kare": kamera["son_kare"]})
    liste.sort(key=lambda k: (-(k["yikik"] + k["hasarli"] + k["yangin"]), k["ad"]))
    return {"kameralar": liste}


@app.post("/api/mesaj")
async def mesaj_gonder(istek: MesajIstek) -> dict:
    sayac = next(merkez_sayac)
    taslak = Taslak(id=f"merkez-{sayac}", kaynak="merkez", hedef="*", ttl=5, sayac=sayac, **istek.model_dump())
    paket = app.state.sifreleyici.sifrele(taslak)
    iletim = kanallar.gonder(paket)
    veri = Mesaj(**taslak.model_dump(), imza=paket.imza).model_dump(mode="json", exclude_none=True) | {"iletim": iletim}
    await yayinci.yayinla("mesaj", veri)
    return veri


async def portal_ilet(tur: str, yuk: str, gps: dict | None) -> dict:
    # Portal kaydi merkeze/AFAD'a mesh uzerinden gider; telefon disariya dogrudan ulasamaz.
    def gonder(metin: str) -> dict:
        sayac = next(portal_sayac)
        taslak = Taslak(id=f"portal-{sayac}", tur=tur, kaynak="portal", hedef="*", ttl=5, yuk=metin, gps=gps, sayac=sayac)
        return kanallar.gonder(app.state.sifreleyici.sifrele(taslak))

    iletim = gonder(yuk)
    en_genis = max((s for ad, s in KANALLAR.items() if kanallar.acik[ad]), default=0)
    # Hicbir acik kanala sigmiyorsa metin sondan kirpilir; onemli bilgiler metnin basinda.
    for _ in range(3):
        if iletim["kanal"] or not en_genis or iletim["boyut"] <= en_genis:
            break
        fazla = iletim["boyut"] - en_genis
        yuk = yuk.encode()[: max(len(yuk.encode()) - fazla, 0)].decode(errors="ignore")
        iletim = gonder(yuk) | {"kirpildi": True}
    return iletim


@app.get("/api/kanallar")
async def kanal_listesi() -> list[dict]:
    return kanallar.durum()


@app.post("/api/kanal/{ad}")
async def kanal_ayarla(ad: str, istek: KanalIstek) -> list[dict]:
    try:
        kanallar.ayarla(ad, istek.acik)
    except KeyError:
        raise HTTPException(404, "kanal yok")
    await yayinci.yayinla("kanallar", {"kanallar": kanallar.durum()})
    return kanallar.durum()


portal = portal_modulu.Portal(yayinci.yayinla, portal_ilet)


async def senaryo_mesaj(adim: senaryo_modulu.MesajAdimi):
    # Gercek dugum gibi sifrelenir ve ayni cozme yolundan gecer.
    sayac = dugum_sayaci(adim.dugum)
    taslak = Taslak(id=f"{adim.dugum}-{sayac}", tur=adim.tur, kaynak=adim.dugum, hedef="merkez", ttl=4,
                    yuk=adim.yuk, gps=adim.gps, sayac=sayac)
    await paket_isle(app.state.sifreleyici.sifrele(taslak))


async def senaryo_portal(kimlik: str, adim: senaryo_modulu.PortalAdimi):
    kayit, _ = await portal.cagri(f"senaryo-{kimlik}", adim.durum)
    if adim.kisi or adim.yarali or adim.tarif or adim.mesaj:
        await portal.ayrinti(kayit["kod"], adim.model_dump(include={"kisi", "yarali", "tarif", "mesaj"}, exclude_none=True))


async def senaryo_kanal(ad: str, acik: bool):
    kanallar.ayarla(ad, acik)
    await yayinci.yayinla("kanallar", {"kanallar": kanallar.durum()})


# Yalnizca benzetim: sanal direk kamerasi goruntuyu buna gore uretir. Panel ve tespit bunu okumaz.
sim_yikik: set[str] = set()
sim_yangin: set[str] = set()


async def senaryo_bina(bina_id: str, durum: str):
    if durum == "yikik":
        sim_yikik.add(bina_id)
    elif durum == "yangin":
        sim_yangin.add(bina_id)
    elif durum == "normal":
        sim_yikik.discard(bina_id)
        sim_yangin.discard(bina_id)
    else:
        sim_yikik.discard(bina_id)


@app.get("/api/sim/binalar")
async def sim_binalar() -> dict:
    return {"yikik": sorted(sim_yikik), "yangin": sorted(sim_yangin)}


def kaynagi_sustur(sessiz: bool):
    if app.state.kaynak:
        app.state.kaynak.sustur(sessiz)


oynatici = senaryo_modulu.Oynatici(olay_isle, senaryo_mesaj, senaryo_portal, senaryo_kanal, yayinci.yayinla,
                                   kaynagi_sustur, senaryo_bina)


@app.get("/api/senaryolar")
async def senaryolar() -> dict:
    return {"senaryolar": senaryo_modulu.listele(SENARYO_DIZINI), "durum": oynatici.durum}


@app.post("/api/senaryo/baslat")
async def senaryo_baslat(istek: SenaryoIstek) -> dict:
    try:
        s = senaryo_modulu.yukle(SENARYO_DIZINI, istek.dosya)
    except FileNotFoundError:
        raise HTTPException(404, "senaryo yok")
    if oynatici.gorev and not oynatici.gorev.done():
        raise HTTPException(409, "senaryo zaten calisiyor")
    if istek.temizle:
        # Demo her seferinde ayni ekrandan baslasin: eski vakalar, portal kayitlari ve listeler silinir.
        vakalar.temizle()
        portal.kayitlar.clear()
        portal.son_cagri.clear()
        portal.asilsiz_cihaz.clear()
        yayinci.son_yayinlar.clear()
        sim_yikik.clear()
        sim_yangin.clear()
        _kameralar.clear()
        yayinci.gecmis.clear()
        birlestirici._son.clear()
        log.info("Kuyruk ve portal kayitlari temizlendi")
        await yayinci.yayinla("sifirla", {})
    for ad in kanallar.acik:
        kanallar.ayarla(ad, True)
    await yayinci.yayinla("kanallar", {"kanallar": kanallar.durum()})
    oynatici.baslat(s)
    return {"ad": s.ad, "sure": s.sure}


@app.post("/api/senaryo/durdur")
async def senaryo_durdur() -> dict:
    oynatici.durdur()
    return oynatici.durum
portal_modulu.kur(app, portal)
app.mount("/karolar", StaticFiles(directory=KOK / "data" / "tiles", check_dir=False), name="karolar")
# API yollarindan sonra baglanmali; "/" her yolu yakalar.
app.mount("/", StaticFiles(directory=KOK / "web", html=True, check_dir=False), name="web")


def main():
    ayrac = argparse.ArgumentParser(description="Afet paneli sunucusu")
    ayrac.add_argument("--host", default="127.0.0.1")
    ayrac.add_argument("--port", type=int, default=8000)
    ayrac.add_argument("--kaynak", choices=["yok", *KAYNAKLAR], help="veri kaynagi; verilmezse AFET_KAYNAK, o da yoksa 'yok'")
    secim = ayrac.parse_args()
    if secim.kaynak:
        os.environ["AFET_KAYNAK"] = secim.kaynak
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    uvicorn.run(app, host=secim.host, port=secim.port)


if __name__ == "__main__":
    main()
