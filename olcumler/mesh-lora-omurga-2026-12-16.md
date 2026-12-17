# Mesh: 29 gerçek toplanma alanı ve LoRa omurgası (2026-12-16)

Betik: `scripts/mesh_lora_olc.py`. Simülatör: `mesh/mesh_sim.py` (`lora_ilet`), yerleşim: `mesh/yerlesim.py`.
Sığınaklar: Yozgat İRAP (2021) Tablo 1.23'teki 29 toplanma alanı (`data/siginaklar.geojson`), merkez 34.808, 39.8195.

## Sorun

Önceki yerleşim (5 örnek sığınak, 84 düğüm) tüm sığınakları merkeze BLE aktarıcı zinciriyle bağlıyordu.
29 gerçek alan 6 km'ye yayılınca (en uzağı Bozok Üniversitesi futbol sahası, ~5,6 km) aynı yöntem
307 düğüm kuruyor ve uzak alanlardan merkeze 100 civarı atlama gerekiyor; TTL en çok 16 olduğu için
paketler varamıyor. Aktarıcı sıklaştırmak atlama sayısını azaltmaz.

## Çözüm

- 600 m'den kısa ağaç kenarlarına BLE aktarıcı zinciri kurulur, uzun kenarlar LoRa'ya bırakılır.
- Her toplanma alanında LoRa ağ geçidi: merkeze giden paketi BLE'den alır, tek LoRa atlamasıyla iletir.
- Paketi duyan geçitler 0–1 sn rastgele bekler; ilk başlayan iletir, onu duyan ötekiler vazgeçer.
- Toplanma alanındaki geçidin kendi mesajı BLE'ye çıkmadan doğrudan LoRa ile gider.
- LoRa: SF8, SX1276 yayın süresi, hassasiyet −128 dBm, BLE ile aynı log-mesafe + 4 dB gölgeleme;
  aynı kanalda çakışan iletimler ikisi birden kaybolur.
- Bant: 869,40–869,65 MHz. BTK "Frekans Tahsisinden Muaf Telsiz Cihaz ve Sistemlerine İlişkin Teknik
  Ölçütler", Tablo 1 (genel amaçlı KET), satır 21: 500 mW e.r.p., ≤%10 görev çevrimi ya da LBT+AFA,
  TS EN 300 220. Simülasyonda verici 17 dBm (50 mW): bant 500 mW'a izin verir ama SX1276 +20 dBm'de en çok %1
  görev çevrimiyle çalışır, +17 dBm'e kadar sürekli (Rev. 7, s. 83–84; `olcumler/lora-gecit-guc-2026-12-17.md`).
  20 dBm ile alınan ölçüm aynı sonucu verdi.
  868,0–868,6 MHz (satır 19: 25 mW, ≤%1) ile 180 baytlık paketten sonra geçit ~60 sn susuyor; yoğun
  akışta kuyruk birikiyor (aşağıdaki tablo).
  Kaynak: https://www.btk.gov.tr/s3/web-btk-site/7708c26c-5161-4919-8b3d-daa31d4ac8fb/2026/03/0965cb2b-c346-4626-85f6-fa06fb722be5.pdf

## Sonuç

Seçilen yerleşim: 29 alan + 113 aktarıcı + merkez = 143 düğüm, 7 kenar LoRa, merkeze en uzak geçit 5.561 m.

Betik çıktısı:

29 toplanma alanı, merkez [34.808, 39.8195], 3 tohum, TTL 16

30 mesaj, 10.0 sn arayla. Hücre: teslim ortalaması (en az–en çok), gecikme medyanı

| Yerleşim | Düğüm | 0 dB | 5 dB | 10 dB |
|---|---|---|---|---|
| Yalnız BLE zinciri | 307 | %92.2 (83–97), 0.13 sn | %58.9 (40–77), 0.22 sn | %36.7 (23–53), 0.43 sn |
| LoRa omurga (868,0-868,6 MHz, %1, 25 mW, 3 kanal), BLE ≤ 600 m | 143 | %100.0 (100–100), 0.60 sn | %100.0 (100–100), 0.71 sn | %100.0 (100–100), 0.74 sn |
| LoRa omurga (869,4-869,65 MHz, %10, 50 mW, 1 kanal), BLE ≤ 600 m | 143 | %100.0 (100–100), 0.59 sn | %100.0 (100–100), 0.66 sn | %100.0 (100–100), 0.73 sn |
| LoRa omurga (868,0-868,6 MHz, %1, 25 mW, 3 kanal), BLE ≤ 900 m | 183 | %100.0 (100–100), 0.61 sn | %100.0 (100–100), 0.69 sn | %100.0 (100–100), 0.80 sn |
| LoRa omurga (869,4-869,65 MHz, %10, 50 mW, 1 kanal), BLE ≤ 900 m | 183 | %100.0 (100–100), 0.59 sn | %100.0 (100–100), 0.65 sn | %100.0 (100–100), 0.78 sn |

150 mesaj, 2.0 sn arayla. Hücre: teslim ortalaması (en az–en çok), gecikme medyanı

| Yerleşim | Düğüm | 0 dB | 5 dB | 10 dB |
|---|---|---|---|---|
| Yalnız BLE zinciri | 307 | %94.9 (94–97), 0.13 sn | %66.9 (62–72), 0.23 sn | %36.9 (28–44), 0.37 sn |
| LoRa omurga (868,0-868,6 MHz, %1, 25 mW, 3 kanal), BLE ≤ 600 m | 143 | %95.3 (91–99), 29.71 sn | %92.0 (90–95), 30.70 sn | %93.3 (92–95), 31.47 sn |
| LoRa omurga (869,4-869,65 MHz, %10, 50 mW, 1 kanal), BLE ≤ 600 m | 143 | %98.9 (99–99), 0.61 sn | %97.8 (96–99), 0.66 sn | %98.2 (97–99), 0.76 sn |
| LoRa omurga (868,0-868,6 MHz, %1, 25 mW, 3 kanal), BLE ≤ 900 m | 183 | %93.6 (89–97), 26.63 sn | %94.0 (91–96), 29.76 sn | %93.6 (91–96), 35.83 sn |
| LoRa omurga (869,4-869,65 MHz, %10, 50 mW, 1 kanal), BLE ≤ 900 m | 183 | %99.1 (99–100), 0.58 sn | %96.4 (96–97), 0.67 sn | %97.6 (97–99), 0.79 sn |

- Sunucudaki sim kaynağının akışında (30 mesaj, 10 sn arayla) LoRa omurgalı yerleşim 0 / 5 / 10 dB'de
  %100 teslim, medyan gecikme 0,6–0,7 sn. Yalnız BLE zinciri 10 dB'de %36,7.
- Yoğun akışta (150 mesaj, 2 sn arayla) %10 bantta %98–99 ve 0,6–0,8 sn; %1 bantta teslim %92–95,
  gecikme 27–36 sn (görev çevrimi kuyruğu).
- 900 m eşiği 40 düğüm daha ister, normal akışta 600 m ile aynı sonucu verir.
- Gecikmenin çoğu LoRa yayın süresi (180 bayt SF8'de ~0,5 sn) ve 0–1 sn rastgele bekleme; G11'deki
  ≤ 100 ms ölçütü yalnız BLE kümesi içindir.

Sınırlar: geçitler arası LoRa'yı duyma kesin kabul edildi (mesafeler LoRa menzilinin çok altında); LoRa
yolunda merkezden kaynağa ACK yok; geçit yerleri toplanma alanının koordinatı, anten yüksekliği ve
binaların LoRa'ya etkisi ayrıca modellenmedi (engel kaybı her bağlantıya aynı eklendi).
