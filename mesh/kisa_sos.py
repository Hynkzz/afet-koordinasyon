"""LoRa için kısa SOS biçimi (38 bayt, GPS'siz 30 bayt).

Sunucunun paket biçimi (msgpack ile hazır mesajda ~170, serbest metinde 220 bayta kadar) LoRa'nın
SF12'deki 51 baytlık sınırına sığmaz. Bu biçim aynı anahtar ve aynı nonce kuralıyla
(sha256(kaynak) ilk 4 bayt + sayaç 8 bayt) çalışır, yalnızca alanları ikili yazar:

  bayt  alan
  0     tur          0 SOS, 1 hazir_mesaj, 2 ack
  1-2   kaynak no    "d17" -> 17, "merkez" -> 0
  3-4   hedef no     aynı kural, "*" (herkese) -> 65535
  5     ttl          AAD'ye girmez; ara düğümler azaltır
  6-12  sayaç        56 bit, big-endian; sunucu gibi mikrosaniye saati (yıl 4253'e kadar yeter)
  13-   şifreli      1 bayt hazır mesaj kodu + isteğe bağlı GPS (2 x int32, 1e-7 derece)
  son16 imza         Poly1305 etiketi, kısaltılmaz

AAD: 0-4 ve 6-12 baytları (ttl hariç 12 bayt). Serbest metin taşınmaz; afetzedenin
seçtiği hazır mesajın kodu taşınır. Kod listesi düğümde ve sunucuda aynı olmalıdır.

Dikkat: aynı (kaynak, sayaç) çifti hem uzun hem kısa biçimde kullanılırsa nonce tekrar
eder ve şifre kırılır. Aynı mesaj iki kanaldan gidecekse her gönderim yeni sayaç alır.
"""

import hashlib
import struct

from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305

TURLER = ["SOS", "hazir_mesaj", "ack"]
KODLAR = ["Yardim edin", "Enkaz altindayim", "Yarali var", "Guvendeyim", "Su ve ilac lazim", "Ekip bolgeye ulasti"]
HERKES = 0xFFFF
BASLIK = struct.Struct(">BHHB7s")  # tur, kaynak, hedef, ttl, sayaç
ETIKET = 16


def _no(kimlik):
    if kimlik == "merkez":
        return 0
    if kimlik == "*":
        return HERKES
    if not (kimlik.startswith("d") and kimlik[1:].isdigit() and 0 < int(kimlik[1:]) < HERKES):
        raise ValueError(f"kısa biçimde kimlik d1..d65534, merkez ya da * olmalı: {kimlik}")
    return int(kimlik[1:])


def _kimlik(no):
    return {0: "merkez", HERKES: "*"}.get(no, f"d{no}")


def _nonce(kaynak, sayac):
    return hashlib.sha256(kaynak.encode()).digest()[:4] + sayac.to_bytes(8, "big")


def kodla(anahtar, tur, kaynak, hedef, ttl, sayac, yuk, gps=None):
    """yuk: KODLAR içindeki metin. gps: {"lat", "lon"} ya da None. Dönüş: havaya çıkacak baytlar."""
    baslik = BASLIK.pack(TURLER.index(tur), _no(kaynak), _no(hedef), ttl, sayac.to_bytes(7, "big"))
    acik = bytes([KODLAR.index(yuk)])
    if gps:
        acik += struct.pack(">ii", round(gps["lat"] * 1e7), round(gps["lon"] * 1e7))
    aad = baslik[:5] + baslik[6:]
    return baslik + ChaCha20Poly1305(anahtar).encrypt(_nonce(kaynak, sayac), acik, aad)


def coz(anahtar, veri):
    """Baytları sunucunun mesaj biçimine (shared/mesaj.schema.json alanları) çevirir.
    Bozuk ya da sahte pakette cryptography.exceptions.InvalidTag fırlatır."""
    baslik, govde = veri[:BASLIK.size], veri[BASLIK.size:]
    tur, kaynak_no, hedef_no, ttl, sayac_b = BASLIK.unpack(baslik)
    kaynak, sayac = _kimlik(kaynak_no), int.from_bytes(sayac_b, "big")
    acik = ChaCha20Poly1305(anahtar).decrypt(_nonce(kaynak, sayac), govde, baslik[:5] + baslik[6:])
    mesaj = {"id": f"{kaynak}-{sayac}", "tur": TURLER[tur], "kaynak": kaynak, "hedef": _kimlik(hedef_no),
             "ttl": ttl, "sayac": sayac, "yuk": KODLAR[acik[0]]}
    if len(acik) == 9:
        lat, lon = struct.unpack(">ii", acik[1:])
        mesaj["gps"] = {"lat": lat / 1e7, "lon": lon / 1e7}
    return mesaj
