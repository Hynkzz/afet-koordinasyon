"""BLE mesh simülatörü.

Düğümler 2B alanda rastgele yerleşir. Bir düğüm yeni bir paket alınca
TTL'i 1 azaltıp rastgele gecikmeyle yeniden yayınlar (flooding). Alıcı
olup olmadığı RSSI hesabından çıkar; RSSI log-normal gölgeleme içerir.
Aynı alıcıya zamanı çakışan iki alım birbirini bozar (çarpışma).
Paketler guvenlik.py ile şifrelenir; hedef düğüm doğrular, tekrarları
reddeder ve kaynağa ACK gönderir.

Bilgisayar tarafının sunucusuna iki akış verir (ara rapor 2.3):
  paket   merkez düğümüne (sunucuya bağlı ağ geçidi) ulaşan şifreli SOS'lar,
          shared/paket.schema.json
  sinyal  her düğümün RSSI, paket alma oranı, pil ve modu,
          shared/sinyal.schema.json
Sunucu paketi aynı paylaşılan anahtarla kendisi çözer. Alan adları ve
şifreleme Bilgisayar deposundaki shared/README.md ile birebir aynıdır.

Radyo ve akım değerleri ESP32 Series Datasheet v5.3'ten alındı (sayfa 3:
+9 dBm ve -94 dBm BLE; sayfa 53: 130 mA iletim, 95–100 mA alım).
Engel (beton, enkaz) kaybı henüz İnşaat verisi olmadan 0 bırakıldı.

Kullanım:
  python mesh_sim.py                                   özet
  python mesh_sim.py --akis cikti --anahtar psk.env    sunucu için paket ve sinyal akışı
  python mesh_sim.py --akis cikti --yerlesim dugumler.geojson   aynısı, gerçek düğüm konumlarıyla
"""

import argparse
import base64
import os
import heapq
import json
import math
import random
import statistics
import time
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path

import msgpack
from cryptography.exceptions import InvalidTag

from guvenlik import TekrarKorumasi, ac, anahtar_uret, muhurle

TX_DBM = 9.0                      # ESP32 BLE üst çıkış gücü (datasheet v5.3, sayfa 3)
SENS_DBM = -94.0                  # ESP32 BLE alıcı hassasiyeti (datasheet v5.3, sayfa 3)
PL0_DB = 40.0                     # 1 m'de yol kaybı, 2,4 GHz (serbest alan)
UST = 2.5                         # yol kaybı üssü (yer tutucu, ortama göre değişir)
GOLGE_DB = 4.0                    # log-normal gölgeleme standart sapması (yer tutucu)
ATLAMA_S = 0.002                  # tek atlama sabit gecikmesi (yer tutucu)
BIT_HIZI = 1_000_000              # BLE 1M PHY, bit/s
YENIDEN_YAYIN_S = (0.005, 0.100)  # rastgele yeniden yayın gecikmesi (jitter, yer tutucu). Bastırmanın kopya
                                  # sayabilmesi için pencere geniş tutuldu; 50 ms'de kopyalar çarpışıp sayılamıyor
ESKI_YENIDEN_YAYIN_S = (0.005, 0.050)  # ilk sürümün penceresi, karşılaştırma için
VARSAYILAN_TTL = 8
BASTIRMA_ESIGI = 3                # sayaç tabanlı bastırma: yayın sırası gelene kadar aynı paketi bu kadar kez
                                  # duyan düğüm yeniden yayınlamaz (Ni ve diğerleri, 1999). None: saf flooding
MERKEZ = "merkez"                 # sunucuya bağlı ağ geçidi düğümü
ACIL_SURE_S = 120                 # SOS gönderen ya da aktaran düğüm bu kadar acil modda kalır (sunucudaki mock ile aynı)
OLCUM_ARALIGI_S = {"dusuk_guc": 5, "acil": 1}  # sinyal ölçümü gönderme aralığı (sunucudaki mock ile aynı)

# Akımlar (mA). Kaynak: ESP32 Series Datasheet v5.3, sayfa 53 (BT/BLE) ve sayfa 30 (hafif uyku, 0,8 mA).
# İletim akımı 0 dBm çıkış için verilmiş; +9 dBm'de daha yüksek olabilir.
AKIM_TX_MA = 130.0
AKIM_RX_MA = 97.0                 # 95–100 mA aralığının ortası
AKIM_HAFIF_UYKU_MA = 0.8
PIL_MAH = 2000

# Bilgisayar panelindeki iki düğüm modu. Değerler: (iletim oranı, dinleme oranı), kalan süre hafif uyku.
# Panel şu an 5 mA ve 20 mA varsayımıyla çalışıyor; bu oranlarla hesaplanan akımlar onların yerine geçer.
GUC_MODLARI = {
    "dusuk_guc": (0.01, 0.10),    # döngülü dinleme
    "acil": (0.0, 1.0),           # sürekli dinleme, olay gelince
}
MOD_ADLARI = {"dusuk_guc": "düşük güç: TX %1, RX %10", "acil": "acil: sürekli dinleme (RX %100)"}


def rssi_hesapla(mesafe_m, engel_db=0.0):
    yol_kaybi = PL0_DB + 10 * UST * math.log10(max(mesafe_m, 1.0)) + engel_db
    return TX_DBM - yol_kaybi + random.gauss(0, GOLGE_DB)


def alinir_mi(mesafe_m, engel_db=0.0):
    return rssi_hesapla(mesafe_m, engel_db) >= SENS_DBM


def havada_sure(paket):
    """Paketin kablosuz iletim süresi (s). Boyut, Bilgisayar tarafı gibi msgpack ile ölçülür."""
    return len(msgpack.packb(paket)) * 8 / BIT_HIZI


def ortalama_akim_mA(tx_orani, rx_orani):
    """Zamanın tx_orani kadarı iletim, rx_orani kadarı dinleme, kalanı hafif uyku."""
    uyku_orani = 1.0 - tx_orani - rx_orani
    return tx_orani * AKIM_TX_MA + rx_orani * AKIM_RX_MA + uyku_orani * AKIM_HAFIF_UYKU_MA


def mod_akimi_mA(mod):
    return ortalama_akim_mA(*GUC_MODLARI[mod])


def guc_senaryolari():
    sonuc = []
    for mod in GUC_MODLARI:
        akim = mod_akimi_mA(mod)
        sonuc.append({"mod": mod, "senaryo": MOD_ADLARI[mod], "ortalama_mA": akim, "pil_saat": PIL_MAH / akim})
    return sonuc


@dataclass
class Dugum:
    kimlik: str
    x: float
    y: float
    gorulen: set = field(default_factory=set)              # alınmış paket kimlikleri (id)
    tekrar: TekrarKorumasi = field(default_factory=TekrarKorumasi)
    lat: float | None = None                               # gerçek yerleşimden geldiyse konum
    lon: float | None = None
    lora: bool = False                                     # LoRa ağ geçidi: aldığını merkeze LoRa ile iletir


class Simulasyon:
    """Olay kuyruğunda iki tür olay var: "alim" (paket bir alıcıya ulaştı) ve "yayin"
    (düğümün yeniden yayın sırası geldi). İkisinin arasında rastgele gecikme vardır;
    bastırma bu arada duyulan kopyaları sayar.

    bastirma_esigi: yayın sırası geldiğinde paketi bu kadar ya da daha çok kez duymuş
        düğüm yeniden yayınlamaz. None ise her düğüm yayınlar (saf flooding).
    hedefte_dur: paketin hedefi onu yeniden yayınlamaz (paket yerine ulaştı).
    yeniden_yayin_s: (en az, en çok) yeniden yayın gecikmesi, saniye.
    """

    def __init__(self, dugumler, engel_db=0.0, anahtar=None, merkez=None,
                 bastirma_esigi=BASTIRMA_ESIGI, hedefte_dur=True, yeniden_yayin_s=None, sayac_tabani=None):
        self.dugumler = {d.kimlik: d for d in dugumler}
        self.engel_db = engel_db
        self.anahtar = anahtar or anahtar_uret()
        self.merkez = merkez                  # ağ geçidi düğümünün kimliği (yoksa None)
        self.bastirma_esigi = bastirma_esigi
        self.hedefte_dur = hedefte_dur
        self.yeniden_yayin_s = yeniden_yayin_s or YENIDEN_YAYIN_S
        self.kuyruk = []                      # (zaman, sıra no, olay türü, düğüm, paket)
        self.bekleyen = defaultdict(dict)     # alıcı -> işlenmemiş alımlar (başlangıç, bitiş)
        self.carpisan = set()                 # çakışan alım kimlikleri
        self.carpisma = 0                     # çakışma yüzünden düşen alım sayısı
        self.son_sayac = {}                   # düğüm -> son kullandığı sayaç
        # None: sayaç 0, 1, 2... Sayı verilirse (mikrosaniye saati) sayaç = taban + gönderim anı (µs);
        # sunucudaki senaryo ve mock da sayacı mikrosaniye saatinden aldığı için aynı düğüm adıyla
        # karışık gönderimde sunucu hiçbirini tekrar sanmaz.
        self.sayac_tabani = sayac_tabani
        self.paketler = {}                    # paket kimliği -> havaya çıkan (şifreli) paket
        self.gonderilen = {}                  # paket kimliği -> (gönderim zamanı, hedef, ilk TTL)
        self.ulasan = {}                      # paket kimliği -> (varış zamanı, atlama sayısı)
        self.ack_alindi = {}                  # paket kimliği -> ACK'in kaynağa varış zamanı
        self.bozuk = 0                        # doğrulaması başarısız paket sayısı
        self.tekrar_red = 0                   # tekrar penceresinde reddedilen paket sayısı
        self.sayac = 0
        self.rssi = defaultdict(list)         # düğüm -> duyduğu alımların RSSI değerleri (dBm)
        self.alim_kaydi = defaultdict(list)   # düğüm -> (zaman, RSSI, bozulmadan alındı mı)
        self.sos_yayini = {}                  # düğüm -> SOS'u ilk gönderdiği ya da aktardığı an (acil moda geçer)
        self.merkeze_ulasan = []              # (varış zamanı, şifreli paket): sunucuya gidecek akış
        self.duyma = defaultdict(int)         # (düğüm, paket id) -> bozulmadan duyulan kopya sayısı
        self.yayin = 0                        # havaya çıkan iletim sayısı (ilk gönderimler dahil)
        self.bastirilan = 0                   # bastırma yüzünden yapılmayan yeniden yayın sayısı
        self.son_zaman = 0.0                  # işlenen son olayın zamanı
        # Toplanma alanlarındaki LoRa ağ geçitleri merkeze giden paketi BLE'den alıp LoRa'ya verir.
        self.gecitler = {k for k, d in self.dugumler.items() if d.lora and k != merkez}
        self.gecide_ulasan = []               # (varış zamanı, şifreli paket, geçit kimliği)
        self.alim_gonderen = {}               # alım kimliği -> yayını yapan düğüm
        self.ebeveyn = {}                     # (düğüm, paket id) -> paketi ilk kez kimden aldı (paket yolu için)

    def _sira(self):
        self.sayac += 1
        return self.sayac

    def _planla(self, bitis, alici, paket, baslangic):
        """Alımı planlar. Aynı alıcıda henüz işlenmemiş ve zamanı çakışan alım varsa ikisi de bozulur."""
        rid = self._sira()
        for diger, (s2, e2) in self.bekleyen[alici].items():
            if baslangic < e2 and s2 < bitis:
                self.carpisan.add(rid)
                self.carpisan.add(diger)
        self.bekleyen[alici][rid] = (baslangic, bitis)
        heapq.heappush(self.kuyruk, (bitis, rid, "alim", alici, paket))
        return rid

    def _yayinla(self, gonderen_kimlik, paket, zaman):
        g = self.dugumler[gonderen_kimlik]
        self.yayin += 1
        if paket["tur"] == "SOS":
            self.sos_yayini.setdefault(gonderen_kimlik, zaman)
        sure = havada_sure(paket)
        for d in self.dugumler.values():
            if d.kimlik == gonderen_kimlik:
                continue
            rssi = rssi_hesapla(math.hypot(g.x - d.x, g.y - d.y), self.engel_db)
            if rssi >= SENS_DBM:
                self.rssi[d.kimlik].append(rssi)
                baslangic = zaman + ATLAMA_S
                rid = self._planla(baslangic + sure, d.kimlik, paket, baslangic)
                self.alim_gonderen[rid] = gonderen_kimlik
                self.alim_kaydi[d.kimlik].append((baslangic + sure, rssi, rid))

    def gonder(self, kaynak, hedef, yuk, tur="hazir_mesaj", zaman=0.0, ttl=VARSAYILAN_TTL, gps=None):
        """tur: "SOS", "hazir_mesaj" ya da "ack" (shared/mesaj.schema.json). ack'in yükü onaylanan mesajın id'si."""
        onceki = self.son_sayac.get(kaynak, -1)
        aday = 0 if self.sayac_tabani is None else self.sayac_tabani + int(zaman * 1_000_000)
        sayac = max(onceki + 1, aday)
        self.son_sayac[kaynak] = sayac
        acik = {
            "id": f"{kaynak}-{sayac:06d}",
            "tur": tur,
            "kaynak": kaynak,
            "hedef": hedef,
            "ttl": ttl,
            "sayac": sayac,
            "yuk": yuk,
            "gps": gps,
        }
        paket = muhurle(acik, self.anahtar)
        kimlik = paket["id"]
        self.paketler[kimlik] = paket
        self.gonderilen[kimlik] = (zaman, hedef, ttl)
        self.dugumler[kaynak].gorulen.add(kimlik)
        if kaynak in self.gecitler and hedef == self.merkez:
            self.gecide_ulasan.append((zaman, paket, kaynak))  # geçidin kendi mesajı doğrudan LoRa'ya
        else:
            self._yayinla(kaynak, paket, zaman)
        return kimlik

    def _teslim_et(self, alici, paket, zaman):
        try:
            acik = ac(paket, self.anahtar)
        except InvalidTag:
            self.bozuk += 1
            return
        if not alici.tekrar.kabul_et(paket["kaynak"], paket["sayac"]):
            self.tekrar_red += 1
            return

        if acik["tur"] == "ack":
            hedef_kimlik = acik["yuk"]
            if hedef_kimlik in self.gonderilen and hedef_kimlik not in self.ack_alindi:
                self.ack_alindi[hedef_kimlik] = zaman
            return

        kimlik = paket["id"]
        if alici.kimlik in self.gecitler:
            self.gecide_ulasan.append((zaman, paket, alici.kimlik))
        if kimlik not in self.ulasan:
            _, _, ttl0 = self.gonderilen[kimlik]
            self.ulasan[kimlik] = (zaman, ttl0 - paket["ttl"] + 1)
            if alici.kimlik == self.merkez:
                self.merkeze_ulasan.append((zaman, paket))
            self.gonder(alici.kimlik, paket["kaynak"], kimlik, tur="ack", zaman=zaman)

    def calistir(self):
        while self.kuyruk:
            zaman, rid, olay, dugum_kimlik, paket = heapq.heappop(self.kuyruk)
            self.son_zaman = zaman

            if olay == "yayin":
                esik = self.bastirma_esigi
                if esik is not None and self.duyma[(dugum_kimlik, paket["id"])] >= esik:
                    self.bastirilan += 1  # komşular zaten yeterince yaymış
                else:
                    self._yayinla(dugum_kimlik, paket, zaman)
                continue

            self.bekleyen[dugum_kimlik].pop(rid, None)
            if rid in self.carpisan:
                self.carpisma += 1
                continue

            self.duyma[(dugum_kimlik, paket["id"])] += 1
            alici = self.dugumler[dugum_kimlik]
            if paket["id"] in alici.gorulen:
                continue
            alici.gorulen.add(paket["id"])
            self.ebeveyn[(dugum_kimlik, paket["id"])] = self.alim_gonderen[rid]

            hedefte = paket["hedef"] == alici.kimlik or (paket["hedef"] == self.merkez and alici.kimlik in self.gecitler)
            if hedefte:
                self._teslim_et(alici, paket, zaman)

            if paket["ttl"] > 0 and not (hedefte and self.hedefte_dur):
                yeni = {**paket, "ttl": paket["ttl"] - 1}
                yayin_zamani = zaman + random.uniform(*self.yeniden_yayin_s)
                heapq.heappush(self.kuyruk, (yayin_zamani, self._sira(), "yayin", dugum_kimlik, yeni))

    def yol(self, dugum, paket_id):
        """Paketin kaynaktan bu düğüme ilk kopyasıyla geldiği düğüm zinciri (kaynak başta)."""
        zincir = [dugum]
        while (zincir[-1], paket_id) in self.ebeveyn:
            zincir.append(self.ebeveyn[(zincir[-1], paket_id)])
        return zincir[::-1]

    def mod(self, dugum, t):
        """Düğüm SOS gönderdiği ya da aktardığı andan ACIL_SURE_S boyunca acil moddadır."""
        bas = self.sos_yayini.get(dugum)
        return "acil" if bas is not None and bas <= t < bas + ACIL_SURE_S else "dusuk_guc"

    def sinyal_kayitlari(self, sure_s, pil0=None):
        """Sinyal ölçümleri: (saniye, satır) listesi; satır shared/sinyal.schema.json biçiminde, zaman hariç.

        Düğüm acil moddaysa 1 sn'de, düşük güçteyse 5 sn'de bir ölçüm gönderir (sunucudaki mock gibi).
        Ölçüm son aralıktaki alımlardan çıkar: rssi ortalaması ve paket_alim_orani = bozulmadan alınan /
        alınmaya çalışılan. Aralıkta alım yoksa önceki değer tekrar gönderilir; hiç alım duymamış düğüm
        ölçüm göndermez. Pil, düğümün o aralıktaki modunun akımıyla azalır. pil0: düğüm -> başlangıç yüzdesi.
        """
        pil0 = pil0 or {}
        satirlar = []
        for d in self.dugumler.values():
            alimlar = sorted((z, r, rid not in self.carpisan) for z, r, rid in self.alim_kaydi[d.kimlik])
            pil = pil0.get(d.kimlik, 100.0)
            t, i = 0.0, 0
            rssi = oran = None
            while t < sure_s:
                mod = self.mod(d.kimlik, t)
                son = t + OLCUM_ARALIGI_S[mod]
                acil_bas = self.sos_yayini.get(d.kimlik)
                if mod == "dusuk_guc" and acil_bas is not None and t < acil_bas < son:
                    son = acil_bas  # acile geçince düğüm hemen ölçüm gönderir, sonra sık ölçer
                pencere = []
                while i < len(alimlar) and alimlar[i][0] <= son:
                    pencere.append(alimlar[i])
                    i += 1
                if pencere:
                    rssi = statistics.mean(r for _, r, _ in pencere)
                    oran = sum(ok for _, _, ok in pencere) / len(pencere)
                pil = max(0.0, pil - mod_akimi_mA(mod) * (son - t) / 3600 / PIL_MAH * 100)
                if rssi is not None:
                    satirlar.append((son, {
                        "dugum_id": d.kimlik,
                        "rssi": round(max(-120.0, min(0.0, rssi)), 1),
                        "paket_alim_orani": round(oran, 3),
                        "pil": round(pil, 3),
                        "mod": mod,
                    }))
                t = son
        return sorted(satirlar, key=lambda x: x[0])


def tek_atlama_pdr(mesafe_m, deneme=5000, engel_db=0.0):
    basarili = sum(alinir_mi(mesafe_m, engel_db) for _ in range(deneme))
    return basarili / deneme


def rastgele_dugumler(n, alan_m=100.0, tohum=1):
    rnd = random.Random(tohum)
    return [Dugum(f"d{i + 1}", rnd.uniform(0, alan_m), rnd.uniform(0, alan_m)) for i in range(n)]


def ozet(dugum_sayisi=30, sos_sayisi=50, alan_m=100.0, engel_db=0.0,
         bastirma_esigi=BASTIRMA_ESIGI, hedefte_dur=True, yeniden_yayin_s=None, tohum=1):
    """Simülasyonu çalıştırır ve sonuçları sözlük olarak döner. tohum: yerleşim ve rastgelelik."""
    random.seed(tohum)
    pdr = [(mesafe, tek_atlama_pdr(mesafe, engel_db=engel_db)) for mesafe in (5, 10, 20, 30, 50, 80, 120, 160)]

    dugumler = rastgele_dugumler(dugum_sayisi, alan_m, tohum=tohum)
    sim = Simulasyon(dugumler, engel_db=engel_db, bastirma_esigi=bastirma_esigi, hedefte_dur=hedefte_dur,
                     yeniden_yayin_s=yeniden_yayin_s)
    rnd = random.Random(2)
    kimlikler = []
    for i in range(sos_sayisi):
        kaynak, hedef = rnd.sample(dugumler, 2)
        kimlikler.append(sim.gonder(kaynak.kimlik, hedef.kimlik, "Yardim edin", tur="SOS", zaman=i * 0.5))
    sim.calistir()

    ulasan = [k for k in kimlikler if k in sim.ulasan]
    ack = [k for k in kimlikler if k in sim.ack_alindi]
    gecikme_ms = None
    atlama = None
    if ulasan:
        gecikme_ms = statistics.mean(sim.ulasan[k][0] - sim.gonderilen[k][0] for k in ulasan) * 1000
        atlama = statistics.mean(sim.ulasan[k][1] for k in ulasan)

    return {
        "pdr": pdr,
        "dugum": dugum_sayisi,
        "sos": sos_sayisi,
        "alan_m": alan_m,
        "engel_db": engel_db,
        "teslim_orani": len(ulasan) / len(kimlikler),
        "ack_orani": len(ack) / len(kimlikler),
        "gecikme_ms": gecikme_ms,
        "atlama": atlama,
        "carpisma": sim.carpisma,
        "yayin": sim.yayin,
        "bastirilan": sim.bastirilan,
        "bozuk": sim.bozuk,
        "tekrar_red": sim.tekrar_red,
        "ornek_paket": sim.paketler[kimlikler[0]],
        "guc": guc_senaryolari(),
    }


YUKLER = {"SOS": ["Yardim edin", "Enkaz altindayim"], "hazir_mesaj": ["Yarali var", "Guvendeyim"]}


def yerlesim_oku(yol):
    """dugum.schema.json biçimindeki GeoJSON'dan (Bilgisayar deposunda data/dugumler.geojson) mesh
    düğümlerini okur. Kamera ve mikrofon atlanır. Koordinatlar yerel düzleme (metre) çevrilir."""
    veri = json.loads(Path(yol).read_text(encoding="utf-8"))
    noktalar = [(f["properties"]["id"], *f["geometry"]["coordinates"], f["properties"].get("lora", False))
                for f in veri["features"] if f["properties"].get("tur", "dugum") == "dugum"]
    lat0 = statistics.mean(lat for _, _, lat, _ in noktalar)
    lon0 = statistics.mean(lon for _, lon, _, _ in noktalar)
    kx = 111_320 * math.cos(math.radians(lat0))
    ky = 110_574
    return [Dugum(k, (lon - lon0) * kx, (lat - lat0) * ky, lat=lat, lon=lon, lora=lora)
            for k, lon, lat, lora in noktalar]


def akis_uret(dugum_sayisi=30, sos_sayisi=50, alan_m=600.0, engel_db=0.0, anahtar=None, baslangic=None,
              bastirma_esigi=BASTIRMA_ESIGI, dugumler=None, sayac_tabani=None, ttl=VARSAYILAN_TTL, tohum=1,
              aralik_s=0.5):
    """Düğümlerden merkeze SOS ve hazır mesaj akışı. dugumler verilmezse rastgele yerleşim ve alanın
    ortasında merkez; verilirse içinde kimliği "merkez" olan düğüm bulunmalı.

    Dönüş: (paket satırları, sinyal satırları).
      paket satırı:  {"t_s", "zaman", "paket"}; paket shared/paket.schema.json biçiminde,
                     satırlar merkeze varış sırasında
      sinyal satırı: {"t_s", **sinyal}; sinyal shared/sinyal.schema.json biçiminde
    t_s simülasyon başlangıcından saniye, zaman ise baslangic + t_s (ISO 8601, saat dilimli).
    """
    random.seed(tohum)
    baslangic = baslangic or datetime.now().astimezone()

    def iso(s):
        return (baslangic + timedelta(seconds=s)).isoformat(timespec="milliseconds")

    if dugumler is None:
        dugumler = rastgele_dugumler(dugum_sayisi, alan_m, tohum=tohum)
        dugumler.append(Dugum(MERKEZ, alan_m / 2, alan_m / 2))
    if not any(d.kimlik == MERKEZ for d in dugumler):
        raise ValueError(f'yerleşimde "{MERKEZ}" düğümü yok')
    sim = Simulasyon(dugumler, engel_db=engel_db, anahtar=anahtar, merkez=MERKEZ, bastirma_esigi=bastirma_esigi,
                     sayac_tabani=sayac_tabani)
    kaynaklar = [d for d in dugumler if d.kimlik != MERKEZ]
    rnd = random.Random(tohum + 1)
    for i in range(sos_sayisi):
        kaynak = rnd.choice(kaynaklar)
        tur = "SOS" if rnd.random() < 0.6 else "hazir_mesaj"
        gps = {"lat": round(kaynak.lat, 5), "lon": round(kaynak.lon, 5)} if kaynak.lat is not None else None
        sim.gonder(kaynak.kimlik, MERKEZ, rnd.choice(YUKLER[tur]), tur=tur, zaman=i * aralik_s, ttl=ttl, gps=gps)
    sim.calistir()

    ilk = {}
    for z, p in sim.merkeze_ulasan:
        ilk[p["id"]] = (z, p, {"yol": sim.yol(sim.merkez, p["id"])})
    for z, p, g in lora_ilet(sim, engel_db):
        if p["id"] not in ilk or z < ilk[p["id"]][0]:
            ilk[p["id"]] = (z, p, {"yol": sim.yol(g, p["id"]) + [sim.merkez], "lora_gecit": g})
    paketler = [{"t_s": round(z, 6), "zaman": iso(z), "paket": p, **iz}
                for z, p, iz in sorted(ilk.values(), key=lambda x: x[0])]
    pil0 = {d.kimlik: round(rnd.uniform(40, 100), 1) for d in dugumler}
    sinyaller = [{"t_s": round(z, 6), "zaman": iso(z), **s} for z, s in sim.sinyal_kayitlari(sim.son_zaman, pil0)]
    return paketler, sinyaller


LORA_SF = 8                       # server/kanal.py: 222 bayt SF8'de 615 ms
# Geçitler 869,40-869,65 MHz alt bandında (BTK frekans tahsisinden muaf cihaz ölçütleri Tablo 1 satır 21:
# 500 mW e.r.p., %10 görev çevrimi ya da LBT+AFA, tek kanal).
# 868,0-868,6 MHz'teki %1'de 180 baytlık paketten sonra geçit ~60 sn susuyor; 29 geçitli yerleşimde
# kuyruk dakikalarca birikti (scripts/mesh_lora_olc.py).
LORA_GOREV_CEVRIMI = 0.10
# Bant 500 mW'a izin verir. SX1276 PA_BOOST +20 dBm'de en çok %1 görev çevrimiyle çalışır (Rev. 7, s. 84,
# Tablo 36), +17 dBm'e kadar sürekli (s. 83). %10 bantta 17 dBm; en uzak geçitte 10 dB engelde de 10 dB pay
# kalıyor (mesh/gecit_guc.py).
LORA_TX_DBM = 17.0
LORA_KANAL = 1
LORA_BEKLEME_S = 1.0              # göndermeden önce rastgele bekleme (en çok, sn)


def lora_ilet(sim, engel_db=0.0):
    """Geçitlere ulaşan paketleri merkeze tek LoRa atlamasıyla iletir. Dönüş: [(varış zamanı, paket, geçit)].

    Paketi duyan geçitlerden rastgele beklemesi ilk biten iletir, ötekiler vazgeçer. Yayın süresi SX1276
    formülünden; görev çevrimi d iken T süren paketten sonra geçit T·(1/d - 1) susar, sıradaki paket bekler.
    Alım: kanal_butcesi'ndeki LoRa bağlantı bütçesi, BLE ile aynı log-mesafe + gölgeleme modeli. Aynı
    kanalda zamanı çakışan iki iletim merkezde ikisi birden bozulur (ALOHA).
    """
    import kanal_butcesi as kb  # kanal_butcesi bu modülü içe aktarır; döngü olmasın diye burada

    if not sim.gecide_ulasan or sim.merkez not in sim.dugumler:
        return []
    m = sim.dugumler[sim.merkez]
    # Paketi duyan her geçit rastgele bekler; ilk başlayanın iletimini duyan öteki geçitler vazgeçer
    # (BLE'deki bastırmanın LoRa karşılığı; geçitler arası mesafe LoRa menzilinin çok altında).
    ilk = {}
    for z, paket, g in sim.gecide_ulasan:
        bas = z + random.uniform(0, LORA_BEKLEME_S)
        if paket["id"] not in ilk or bas < ilk[paket["id"]][0]:
            ilk[paket["id"]] = (bas, paket, g)
    sira = {g: i for i, g in enumerate(sorted(sim.gecitler))}
    serbest = defaultdict(float)
    iletimler, gecitler = [], []
    for z, paket, g in sorted(ilk.values(), key=lambda x: x[0]):
        d = sim.dugumler[g]
        sure = kb.lora_sure_s(kb.sunucu_boyutu(paket), LORA_SF)
        bas = max(z, serbest[g])
        serbest[g] = bas + sure / LORA_GOREV_CEVRIMI
        kayip = kb.LORA_PL0_DB + 10 * UST * math.log10(max(math.hypot(d.x - m.x, d.y - m.y), 1.0)) + engel_db
        alindi = LORA_TX_DBM - kayip + random.gauss(0, GOLGE_DB) >= kb.LORA_HASSASIYET[LORA_SF]
        iletimler.append((bas, bas + sure, sira[g] % LORA_KANAL, paket, alindi))
        gecitler.append(g)
    sonuc = []
    for i, (bas, bit, kanal, paket, alindi) in enumerate(iletimler):
        cakisma = any(k == kanal and b < bit and bas < e for j, (b, e, k, _, _) in enumerate(iletimler) if j != i)
        if alindi and not cakisma:
            sonuc.append((bit, paket, gecitler[i]))
    return sonuc


def sunucu_reddeder(paketler):
    """Sunucunun katı tekrar kuralı (aynı ya da küçük sayaç reddedilir) varış sırasındaki akışta kaç paketi düşürür."""
    son, red = {}, 0
    for satir in paketler:
        p = satir["paket"]
        if p["sayac"] <= son.get(p["kaynak"], -1):
            red += 1
        else:
            son[p["kaynak"]] = p["sayac"]
    return red


def anahtar_oku_ya_da_uret(yol="psk.env"):
    """Sunucuyla paylaşılan 32 baytlık anahtar (PSK).

    Önce AFET_PSK ortam değişkeni (base64; sunucunun .env dosyasındakiyle aynı). Yoksa dosya:
    "AFET_PSK=<base64>" satırı, düz base64 ya da 64 haneli onaltılık. Dosya da yoksa anahtar üretilir
    ve "AFET_PSK=<base64>" olarak yazılır; bu satır sunucunun .env dosyasına kopyalanır.
    """
    deger = os.environ.get("AFET_PSK")
    yol = Path(yol)
    if not deger and yol.exists():
        for satir in yol.read_text(encoding="ascii").splitlines():
            satir = satir.strip()
            if satir and not satir.startswith("#"):
                deger = satir.split("=", 1)[1].strip() if satir.startswith("AFET_PSK=") else satir
                break
    if deger:
        anahtar = bytes.fromhex(deger) if len(deger) == 64 else base64.b64decode(deger, validate=True)
        if len(anahtar) != 32:
            raise SystemExit("PSK 32 bayt olmalı")
        return anahtar
    anahtar = anahtar_uret()
    yol.write_text("AFET_PSK=" + base64.b64encode(anahtar).decode() + "\n", encoding="ascii")
    return anahtar


def jsonl_yaz(yol, satirlar):
    with open(yol, "w", encoding="utf-8") as f:
        for s in satirlar:
            f.write(json.dumps(s, ensure_ascii=False) + "\n")


def karsilastir():
    """Saf flooding ile bastırmalı yayını iki alanda aynı düğüm ve SOS dizisiyle karşılaştırır."""
    pencere = f"{YENIDEN_YAYIN_S[1] * 1000:.0f} ms"
    eski = {"bastirma_esigi": None, "hedefte_dur": False}
    yontemler = [
        (f"ilk sürüm: flooding, {ESKI_YENIDEN_YAYIN_S[1] * 1000:.0f} ms", {**eski, "yeniden_yayin_s": ESKI_YENIDEN_YAYIN_S}),
        (f"flooding, {pencere}", eski),
        (f"bastırma (eşik {BASTIRMA_ESIGI}), {pencere}", {}),
    ]
    for alan in (100.0, 600.0):
        print(f"\n{alan:.0f} m x {alan:.0f} m, 30 düğüm, 50 SOS")
        print(f"  {'yöntem':<32}{'teslim':>8}{'ACK':>8}{'gecikme':>10}{'atlama':>8}{'iletim':>8}{'çarpışma':>10}")
        for ad, ayar in yontemler:
            s = ozet(alan_m=alan, **ayar)
            gecikme = f"{s['gecikme_ms']:.1f} ms" if s["gecikme_ms"] is not None else "-"
            atlama = f"{s['atlama']:.2f}" if s["atlama"] is not None else "-"
            print(f"  {ad:<32}{s['teslim_orani']:>8.1%}{s['ack_orani']:>8.1%}{gecikme:>10}{atlama:>8}"
                  f"{s['yayin']:>8}{s['carpisma']:>10}")


def main():
    p = argparse.ArgumentParser(description="BLE mesh simülatörü")
    p.add_argument("--akis", metavar="ONEK", help="ONEK-paket.jsonl ve ONEK-sinyal.jsonl dosyalarını yazar")
    p.add_argument("--anahtar", default="psk.env", help="paylaşılan anahtar dosyası (yoksa üretilir); AFET_PSK önce gelir")
    p.add_argument("--yerlesim", metavar="GEOJSON", help="düğüm konumları (dugum.schema.json); yoksa rastgele")
    p.add_argument("--engel-db", type=float, default=0.0, help="her bağlantıya eklenen engel kaybı, dB")
    p.add_argument("--ttl", type=int, default=VARSAYILAN_TTL, help="ilk TTL (şema en çok 16)")
    p.add_argument("--karsilastir", action="store_true", help="saf flooding ile bastırmalı yayını karşılaştırır")
    args = p.parse_args()

    if args.karsilastir:
        karsilastir()
        return

    if args.akis:
        dugumler = yerlesim_oku(args.yerlesim) if args.yerlesim else None
        sayac_tabani = time.time_ns() // 1000  # mikrosaniye saati; sunucu önceki çalıştırmanın sayacını tekrar sanmasın
        paketler, sinyaller = akis_uret(anahtar=anahtar_oku_ya_da_uret(args.anahtar), dugumler=dugumler,
                                        engel_db=args.engel_db, ttl=args.ttl, sayac_tabani=sayac_tabani)
        jsonl_yaz(f"{args.akis}-paket.jsonl", paketler)
        jsonl_yaz(f"{args.akis}-sinyal.jsonl", sinyaller)
        print(f"{len(paketler)} paket merkeze ulaştı, {len(sinyaller)} sinyal satırı yazıldı. Anahtar: {args.anahtar}")
        print(f"Sunucunun katı tekrar kuralıyla düşecek paket: {sunucu_reddeder(paketler)}")
        return

    s = ozet()
    print("Tek atlama paket alım oranı (PDR):")
    for mesafe, oran in s["pdr"]:
        print(f"  {mesafe:>3} m: {oran:.1%}")
    print(f"\nMesh: {s['dugum']} düğüm, {s['sos']} SOS, {s['alan_m']:.0f} m x {s['alan_m']:.0f} m")
    print(f"  Teslim oranı: {s['teslim_orani']:.1%}")
    print(f"  ACK oranı: {s['ack_orani']:.1%}")
    if s["gecikme_ms"] is not None:
        print(f"  Ortalama gecikme: {s['gecikme_ms']:.1f} ms")
        print(f"  Ortalama atlama: {s['atlama']:.1f}")
    print(f"  Çarpışma ile düşen alım: {s['carpisma']}")
    print(f"  İletim: {s['yayin']}, bastırılan yeniden yayın: {s['bastirilan']} (eşik {BASTIRMA_ESIGI})")
    print(f"  Doğrulaması başarısız: {s['bozuk']}, tekrar olarak reddedilen: {s['tekrar_red']}")
    print("\nGüç (2000 mAh, datasheet akımlarına göre):")
    for g in s["guc"]:
        print(f"  {g['senaryo']}: ortalama {g['ortalama_mA']:.2f} mA, yaklaşık {g['pil_saat']:.0f} saat")


if __name__ == "__main__":
    main()
