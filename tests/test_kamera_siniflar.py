import pytest

from kamera.siniflar import sinif_sec


ADLAR = {0: "insan", 1: "duman", 2: "alev"}


def test_varsayilan_insan():
    assert sinif_sec("insan", ADLAR) == [0]


def test_birden_fazla_ve_bosluklu():
    assert sinif_sec("insan, duman ,alev", ADLAR) == [0, 1, 2]


def test_bilinmeyen_sinif_turkce_hata():
    with pytest.raises(ValueError, match="modelde bulunmayan sinif: araba"):
        sinif_sec("insan,araba", ADLAR)


def test_bos_liste_hata():
    with pytest.raises(ValueError, match="en az bir sinif"):
        sinif_sec(" , ", ADLAR)


def test_sunucu_etiketli_kutuyu_kabul_eder():
    from server.models import KareKutusu
    assert KareKutusu(x=0.1, y=0.1, w=0.2, h=0.2, guven=0.5, etiket="alev").etiket == "alev"
    assert KareKutusu(x=0.1, y=0.1, w=0.2, h=0.2, guven=0.5).etiket == "insan"
