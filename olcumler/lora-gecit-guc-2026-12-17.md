# LoRa ağ geçidi güç bütçesi

Betik: `python mesh/gecit_guc.py`. Yerleşim: `data/dugumler.geojson` (143 düğüm, 29 geçit, merkeze en uzak geçit 5.531 m).

Geçit = ESP32 (BLE mesh) + SX1276 (LoRa, SF8, 869,40–869,65 MHz). Akımlar SX1276 Rev. 7 (s. 14, 19, 83, 84) ve ESP32 v5.3'ten. Pil 3,7 V Li-ion, doğrusal regülatör.

## 1. Veri sayfası sınırı: +20 dBm'de %1

SX1276'nın PA_BOOST çıkışı +17 dBm'e kadar sürekli, +20 dBm'de yalnız görev çevrimli çalışır (s. 83); +20 dBm'de iletim görev çevrimi en çok %1'dir (s. 84, Tablo 36). Bant (869,40–869,65 MHz) %10'a izin verse de geçit 20 dBm'de %1'i aşmamalı. 180 baytlık paket SF8'de 513 ms: %1 ile geçit saatte en çok 70, %10 ile 702 paket iletir.

## 2. Geçitlerin iletim oranı (simülasyon, 5 dB engel, 3 tohum)

| Akış | Geçit başına ortalama | En yüklü geçit | %1'i aşan geçit |
|---|---|---|---|
| Sunucu sim kaynağı: 30 mesaj, 10 sn arayla | %0,16 | %0,6 | %0 |
| Yoğun: 150 mesaj, 2 sn arayla | %0,80 | %2,2 | %36 |

Normal akışta en yüklü geçit %0,6, %1'in altında. Yoğun akışta geçitlerin %36'ı %1'i aşıyor (en yüklü %2,2): 20 dBm'de bu geçitler veri sayfası dışında çalışır ya da susmak zorunda kalır.

## 3. Öneri: geçit 17 dBm (50 mW)

17 dBm'de PA_BOOST sürekli çalışabilir, bandın %10 sınırı geçerli olur. Bedeli 3 dB daha az bağlantı payı ve iletimde 120 yerine 87 mA. Merkeze en uzak geçitte ortalama alım gücünün hassasiyet (−128 dBm) üstündeki payı:

| Engel | 20 dBm | 17 dBm | Teslim 20 dBm (ort., en az) | Teslim 17 dBm (ort., en az) |
|---|---|---|---|---|
| 0 dB | 23,2 dB | 20,2 dB | %100,0, %100 | %100,0, %100 |
| 5 dB | 18,2 dB | 15,2 dB | %100,0, %100 | %100,0, %100 |
| 10 dB | 13,2 dB | 10,2 dB | %100,0, %100 | %100,0, %100 |

Teslim: sunucu sim kaynağının akışı (30 mesaj, 10 sn arayla), 3 tohum. Gölgeleme σ 4 dB olduğu için 10 dB'lik pay %99'dan fazla alım demek.

## 4. Geçidin ortalama akımı ve pil ömrü

| Mod | LoRa iletim oranı | Akım (17 dBm) | Akım (20 dBm) | 2000 mAh | 72 saat için pil |
|---|---|---|---|---|---|
| düşük güç: TX %1, RX %10 | yok (yalnız dinleme) | 12,7 mA | 12,7 mA | 157 saat | 0,9 Ah |
| düşük güç: TX %1, RX %10 | %1 | 13,6 mA | 13,9 mA | 147 saat | 1,0 Ah |
| acil: sürekli dinleme (RX %100) | yok (yalnız dinleme) | 107,3 mA | 107,3 mA | 19 saat | 7,7 Ah |
| acil: sürekli dinleme (RX %100) | %1 | 108,1 mA | 108,4 mA | 19 saat | 7,8 Ah |
| acil: sürekli dinleme (RX %100) | %10 (bant sınırı) | 115,0 mA | izinli değil | 17 saat | 8,3 Ah |

Karşılaştırma: normal düğüm düşük güçte 11,7 mA, acilde 97 mA. Geçidin ek yükü acilde çoğunlukla sürekli LoRa dinleme (10,3 mA); iletim %10'a çıksa bile ~8 mA ekler. Asıl tüketici yine ESP32'nin sürekli BLE dinlemesi.

## 5. Boyutlandırma

En kötü durum (acil, %10 iletim, 17 dBm): 115,0 mA, günde 10,2 Wh.

- **Pil:** 72 saat için 8,3 Ah → 3,7 V **10 Ah** Li-ion paket (ör. 3 × 18650 3,5 Ah paralel). Düğümlerdeki 2000 mAh geçide yetmez: acilde ~18 saat.
- **Güneş paneli:** en kötü ay (1. ay, en kötü yıl 1,28 kWh/m²/gün), sistem verimi 0,75: 10,7 Wp → **15 Wp** panel ve şarj denetleyicisi. Toplanma alanları açık alan olduğu için panel gölgesiz konabilir.
- Panelle geçit acil modda da süresiz çalışır; panelsiz 10 Ah ile acilde 3,6 gün, düşük güçte 31 gün.

Sınırlar: regülatör ve şarj denetleyicisi boşta akımları, soğukta pil kapasite kaybı ve anten/kablo kayıpları hesaba katılmadı. Donanım ölçümü yok; değerler veri sayfası tipik değerleri.
