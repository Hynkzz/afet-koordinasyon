# 3D sahne: 9 direkle yıkım ve yangın (17 Aralık 2026)

## Ne ölçüldü

Tarayıcıdaki 3D Yozgat sahnesinde (three.js, 508 bina çizili) 9 direk kamerası 360° panoramalarını
direk programına veriyor. Senaryo `scenarios/sahne-deprem.json`: 20. saniyede 12 bina yıkılıyor,
45. saniyede 2 binada yangın çıkıyor. Direk programı yıkımı piksel değişiminden, yangını
insan + duman + alev modeliyle (bkz. yangin-modeli-2026-12-17.md) buluyor; sunucu aynı binayı
gören direkleri tek vakada birleştiriyor.

Bu sahne bir **gösterimdir**. Görüntü sentetik, alev bir görsel efekt; buradaki sayılar zincirin
(kamera → tespit → bina eşleme → tek vaka → panel) çalıştığını gösterir, gerçek kameradaki
doğruluğu göstermez. Modelin yangın başarısı gerçek görüntülerden ölçüldü
(yangin-modeli-2026-12-17.md).

- Direkler: `web/sahne/direkler.json`, 3×3, 200 m aralık, 25 m yükseklik (Yozgat yerleşim
  analizinin 100 m aday ızgarasından).
- Yangın kuralı: tek direğin gördüğü yangın "doğrulanmamış" (öncelik 2), ikinci direk de aynı
  binada alev görünce "doğrulandı" (öncelik 1).

## 1. Senaryo sonucu (scripts/sahne_puan.py)

```
BROWSER=true python scripts/stant.py --sahne --port 8735   # sahne tek sekmede açık
POST /api/senaryo/baslat {"dosya": "sahne-deprem.json", "temizle": true}
python -m scripts.sahne_puan --port 8735                   # senaryo bittikten ~70 sn sonra
```

| Ölçüt | Sonuç |
|---|---|
| Yıkılan bina bulundu | 12 / 12 (11'i yıkık, 1'i hasarlı olarak) |
| Yangın bulundu | 2 / 2, ikisi de doğrulandı (3–4 direk) |
| Bir binayı gören direk sayısı (bulunanlar) | 2–6, çoğu 4 |
| Yanlış yıkık/hasarlı vaka | 0 |
| Yanlış yangın vakası | 4, hepsi tek direkten, hepsi "doğrulanmamış" |
| Yıkık binaya yanlışlıkla eklenen doğrulanmamış yangın | 1 (m9fd1d090e941, direk3) |

Yanlış yangınlar yanan binanın komşularına düşüyor: uzaktan bakan direkte alev kutusunun alt
kenarı arkadaki ya da öndeki binaya denk geliyor.

Aynı gün önceki denemeler (kodu değiştiren adımlar):

| Durum | Yıkık bulundu | Yangın | Yanlış vaka |
|---|---|---|---|
| Yangınsız, 9 direk | 11 / 12 | – | 0 |
| Yangın ışığı 70 m menzilli | – | – | 8 yanlış yıkık (komşu cepheler turuncuya boyanıyordu) |
| Işık 18 m, alev kutusu kutunun ortasıyla eşleniyor | 11 / 12 | 2 / 2 | 2 yangın |
| Alev kutunun alt kenarıyla eşleniyor, yanan bina yıkım değerlendirmesine katılmıyor | 11 / 12 | 2 / 2 | 2 yangın |
| Gerçekçi alev görseli + doğrulanmamış yangın kuralı (yukarıdaki tablo) | 12 / 12 | 2 / 2 | 4 yangın (doğrulanmamış) |

Tek çalıştırmalık sonuçlar; senaryo her çalıştırmada aynı ama tarayıcıdaki kare zamanlaması
değişiyor, 1–2 binalık oynama beklenir.

## 2. Kapsama: her binayı kaç direk görüyor (scripts/sahne_kapsama.py)

```
python -m scripts.sahne_kapsama
```

Direk programının izleme eşiği (2048×512 panoramada en az 200 piksel) kullanıldı.

| Bölge | Bina | 0 direk | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|---|---|---|
| Direklerin oluşturduğu kare (~400×400 m) | 76 | 0 | 3 | 11 | 18 | 33 | 10 | 1 |
| Sahnede çizilen tüm binalar (direklere 300 m) | 511 | 170 | 148 | 107 | 38 | 37 | 10 | 1 |

(Betik 511 sayıyor; sahne içinde direk duran 3 binayı çizmediği için 508 gösteriyor.)

- Direk karesinin içinde her bina en az bir direkten, %82'si (62/76) üç ya da daha fazla
  direkten görülüyor. Dış halka sahneye arka plan olarak çizildi; oradaki binaların üçte biri
  öndeki binaların arkasında kalıyor.
- Senaryodaki 12 yıkık bina, birden fazla direğin iyi gördüğü binalar arasından seçildi.
  Sonuç bu binalar için geçerli; arkada kalan bir binanın yıkımı tek direkten ya da hiç
  görülmeyebilir.

## 3. Yozgat planıyla karşılaştırma

Yozgat merkezi için yerleşim analizi (direk-benzetim-2026-10-30.md): ~3.700 binayı (%81) en az
bir direkten görmek için ~30 direk, direk başına ortalama 120–150 bina. Sahnede direk karesinin
içinde direk başına ~8 bina düşüyor; sahne plandan yaklaşık 15 kat sık. Plan yoğunluğunda
binaların çoğu tek direkten görülür, yangınların çoğu doğrulanmamış kalır ve yanlış binaya
bağlanan alevi düzeltecek ikinci direk olmaz. Bu yoğunlukta ölçülmedi.

## 4. Gerçek yangın videoları

Modelin videoda nasıl davrandığına bakmak için açık lisanslı dört video (`scripts/video_indir.py`,
sayım `python -m scripts.yangin_video_olc --cihaz 0`)
yarım saniyede bir karede (güven ≥ 0,35) çalıştırıldı. Etiket yok; oranlar doğruluk değildir,
videoların bir kısmında yangın görünmüyor (muhabir, ağaçlar).

| Video | Kare | Alev bulunan | Duman bulunan |
|---|---|---|---|
| İskenderun limanı, gece, uzak (VOA, kamu malı) | 96 | 7 | 47 |
| Yogyakarta ev yangını, gündüz, yakın (CC BY-SA 4.0) | 290 | 73 | 158 |
| Tai Po, ağaçların arkasında (CC BY-SA 4.0) | 62 | 0 | 0 |
| Harkiv, uzakta gri duman (CC BY-SA 4.0) | 89 | 0 | 1 |

Yakın ve belirgin yangında alev ve dumanı buluyor; uzak ve hafif dumanı kaçırıyor. Yogyakarta
videosu stantta panelde "yangin-video" sekmesinde döngüde oynatılıyor.
