"""Haberleşme güvenliği: ChaCha20-Poly1305 şifreleme ve tekrar saldırısı koruması.

Bilgisayar tarafının sunucusuyla (afet-koordinasyon, server/crypto.py ve
shared/README.md) bayt bayt aynı yöntem; sunucu bu modülün ürettiği paketi
kendi anahtarıyla çözer:

- Anahtar: ortak 32 baytlık PSK (sunucuda .env içindeki AFET_PSK, base64).
- Nonce (12 bayt): sha256(kaynak) ilk 4 bayt + sayac 8 bayt big-endian.
- Şifrelenen: {"yuk": ..., "gps": ...} JSON'u (boşluksuz, UTF-8; gps yoksa yazılmaz).
- AAD: [id, tur, kaynak, hedef, sayac] listesinin boşluksuz JSON'u. ttl dahil
  değil; ara düğümler onu her aktarımda azaltıyor.

Havaya çıkan paket shared/paket.schema.json biçimindedir: açık başlık
(id, tur, kaynak, hedef, ttl, sayac), şifreli metin (sifreli) ve 16 baytlık
Poly1305 etiketi (imza), ikisi de base64.

Anahtar paylaşılan anahtardır. Anahtarı ele geçiren düğüm mesajları
okuyabilir; bu koruma dışarıdan gelen saldırıya karşıdır.
"""

import base64
import hashlib
import json
from collections import defaultdict

from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305

PENCERE = 64     # tekrar kontrolünde geriye dönük kabul penceresi (sayaç farkı)
ETIKET_BAYT = 16  # Poly1305 doğrulama etiketi
BASLIK = ("id", "tur", "kaynak", "hedef", "ttl", "sayac")


def anahtar_uret():
    return ChaCha20Poly1305.generate_key()


def _nonce(kaynak, sayac):
    # Tüm düğümler aynı anahtarı kullandığı için nonce (kaynak, sayac) çiftinden:
    # kimliğin özetinden 4 bayt + sayaçtan 8 bayt = 12 bayt
    return hashlib.sha256(kaynak.encode()).digest()[:4] + sayac.to_bytes(8, "big")


def _aad(p):
    return json.dumps([p["id"], p["tur"], p["kaynak"], p["hedef"], p["sayac"]], separators=(",", ":")).encode()


def muhurle(mesaj, anahtar):
    """Açık mesajı (shared/mesaj.schema.json, imzasız) havaya çıkacak pakete çevirir."""
    acik = {"yuk": mesaj["yuk"]}
    if mesaj.get("gps"):
        acik["gps"] = mesaj["gps"]
    gizli = json.dumps(acik, separators=(",", ":"), ensure_ascii=False).encode()
    cikti = ChaCha20Poly1305(anahtar).encrypt(_nonce(mesaj["kaynak"], mesaj["sayac"]), gizli, _aad(mesaj))
    paket = {k: mesaj[k] for k in BASLIK}
    paket["sifreli"] = base64.b64encode(cikti[:-ETIKET_BAYT]).decode()
    paket["imza"] = base64.b64encode(cikti[-ETIKET_BAYT:]).decode()
    return paket


def ac(paket, anahtar):
    """Paketi açık mesaja çevirir. Başlık, metin ya da imza değiştirilmişse InvalidTag fırlatır."""
    cikti = base64.b64decode(paket["sifreli"]) + base64.b64decode(paket["imza"])
    gizli = ChaCha20Poly1305(anahtar).decrypt(_nonce(paket["kaynak"], paket["sayac"]), cikti, _aad(paket))
    veri = json.loads(gizli)
    mesaj = {k: paket[k] for k in BASLIK}
    mesaj["yuk"] = veri["yuk"]
    mesaj["gps"] = veri.get("gps")
    mesaj["imza"] = paket["imza"]
    return mesaj


class TekrarKorumasi:
    """Her gönderen için en yüksek sayacı ve son PENCERE içindeki sayaçları tutar.

    Mesh'te paketler farklı yollardan gelip sırası bozulabildiği için düğümler
    pencere kullanır. Sunucu (Bilgisayar) daha katıdır: aynı ya da küçük sayacı
    reddeder. Yalnızca doğrulaması geçen paket için çağrılmalı; böylece sahte
    paket gerçek düğümün sayacını ileri atamaz.
    """

    def __init__(self):
        self.en_yuksek = {}
        self.gorulen = defaultdict(set)

    def kabul_et(self, kaynak, sayac):
        en = self.en_yuksek.get(kaynak, -1)
        if sayac in self.gorulen[kaynak] or sayac <= en - PENCERE:
            return False
        self.gorulen[kaynak].add(sayac)
        self.en_yuksek[kaynak] = max(en, sayac)
        alt_sinir = self.en_yuksek[kaynak] - PENCERE
        self.gorulen[kaynak] = {s for s in self.gorulen[kaynak] if s > alt_sinir}
        return True
