# Tek model: insan + duman + alev (17 Aralık 2026)

## Ne ölçüldü

Direk kamerasının yangın da bulabilmesi için insan modeline (karisik2, bkz. yolo-egitim-2026-10-29.md)
duman ve alev sınıfları eklendi. Ayrı bir yangın modeli yerine tek model istendi; şart, insan
başarısının düşmemesi (C2A test mAP@0,5 0,781'in belirgin altına inerse yangın bırakılacaktı).

- Veri: karisik2 (insan; C2A CC BY 4.0, COCO CC BY 4.0, MOT17 CC BY-NC-SA 3.0, 9.236 eğitim / 2.693
  doğrulama görüntüsü) + D-Fire (CC0, Hugging Face `badsaarow/d-fire`, resmi bölünme 17.221 eğitim /
  4.306 test). D-Fire eğitiminin %10'u doğrulamaya ayrıldı (sabit tohum): 15.553 / 1.668.
- Sınıflar: 0 insan, 1 duman, 2 alev. D-Fire görüntülerindeki insanlar etiketsizdi; bırakılsa model
  insanı arka plan sanmayı öğrenirdi. Eğitim ve doğrulama görüntülerinde insanlar karisik2 modeliyle
  (güven ≥ 0,5) etiketlendi: 2.480 kutu. Test görüntülerine dokunulmadı.
- Eğitim: karisik2 ağırlıklarından başlayarak yolo11n, 30 tur, 640 piksel, toplu 32, RX 9070 XT,
  9.627 sn (2,7 saat). Betikler AI sunucusunda `/mnt/win/afet-yangin/` (birlestir.py, egit.sh).

## Sonuç (mAP@0,5)

| Test | Görüntü | Sınıf | Kesinlik | Duyarlılık | mAP@0,5 |
|---|---|---|---|---|---|
| C2A test | 2.043 | insan | 0,845 | 0,739 | **0,783** (önceki insan modeli 0,781) |
| D-Fire test, tamamı | 4.306 | duman | 0,767 | 0,681 | **0,753** |
| D-Fire test, tamamı | 4.306 | alev | 0,686 | 0,600 | **0,664** |
| D-Fire test, yalnız güvenlik kamerası (AoF) | 1.661 | duman | 0,689 | 0,595 | 0,681 |
| D-Fire test, yalnız güvenlik kamerası (AoF) | 1.661 | alev | 0,767 | 0,878 | **0,899** |

AoF görüntüleri D-Fire yazarlarının kendi sabit güvenlik kameralarından; bakış açısı direk
kamerasına en yakın alt küme. Bu görüntülerin çoğunda yangın yok; kesinlik bunu da içerir.

```
yolo detect val model=sonuclar/birlesik-yolo11n/weights/best.pt data=/home/floo4s/afet-yolo/c2a.yaml split=test classes=0
yolo detect val model=sonuclar/birlesik-yolo11n/weights/best.pt data=dfire-test.yaml split=val classes=1,2
yolo detect val model=sonuclar/birlesik-yolo11n/weights/best.pt data=aof-test.yaml split=val classes=1,2
```

## Sınırlar

- 3D sahnedeki alev bir görsel efekttir; sahnede modelin alevi bulup bulmaması gerçek başarıyı
  göstermez, yalnızca kamera → model → bina eşleme → panel zincirinin çalıştığını gösterir.
  Sahneden yangın başarı oranı çıkarılmadı.
- Direkte model 2048×512 panoramanın 512×512'lik parçalarında çalışır; uzaktaki küçük alev
  parçada da küçüktür. Gerçek direk kamerasında ölçülmedi.
